import { buildNextLessonPrompt, type AdaptiveLessonPlan, type NextLessonRequest } from '$lib/adaptivePlanner';
import { getConversationById, runOfflineConversationTurn } from '$lib/conversations';
import { desktopAiChat, isDesktopApp, loadDesktopSettings, resolveApiUrl } from '$lib/desktop';
import { runOfflineExamTurn, runOfflineTranscriptAudit, runOfflineVocabSentenceTurn } from '$lib/offlineEngines';
import { buildScopeRewriteInstruction, detectScopeViolations, sanitizeSocraticBriefForProfile, type ScopeGuardConfig } from '$lib/scopeGuard';
import {
	buildConversationSpec, buildExamSpec, buildPathTutorSpec, buildTranscriptAuditSpec, buildTutorSpec, buildVocabSentenceSpec,
	type AuditPayload, type BuiltPromptSpec, type ConversationPayload, type ExamPayload, type PathTutorPayload, type TutorPayload, type VocabSentencePayload
} from '$lib/tutorPrompts';
import { streamPostText } from '$lib/utils';

const CONTROL_TAG_RE = /<(unit_check|exam_grade|vocab_check|skill_update|conv_state)>[\s\S]*?<\/\1>/g;

function preserveTags(original: string, rewritten: string): string {
	let out = rewritten.trimEnd();
	for (const m of original.matchAll(CONTROL_TAG_RE)) {
		if (!new RegExp(`<${m[1]}>[\\s\\S]*?<\\/${m[1]}>`).test(out)) out = `${out}\n${m[0]}`;
	}
	return out;
}

const isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;

async function runDesktopGeminiSpec(spec: BuiltPromptSpec): Promise<string> {
	const s = loadDesktopSettings();
	const model = s.geminiModel || 'gemini-3.8-flash';

	const callOnce = (system: string, messages: BuiltPromptSpec['messages'], temperature: number) =>
		desktopAiChat({
			model,
			system,
			messages,
			temperature,
			max_output_tokens: spec.maxOutputTokens
		});

	if (!spec.scopeGuard) {
		return callOnce(spec.system, spec.messages, spec.temperature);
	}

	const guard: ScopeGuardConfig = spec.scopeGuard;
	const guardedSystem = `${spec.system}\n\n${guard.perTurnReminder}`;
	const draft = await callOnce(guardedSystem, spec.messages, spec.temperature);
	let bestText = draft;
	let bestViolations = detectScopeViolations(draft, guard);

	for (let i = 0; i < 2 && bestViolations.length > 0; i++) {
		try {
			const corr = await callOnce(
				guardedSystem,
				[
					...spec.messages,
					{ role: 'assistant', content: bestText },
					{ role: 'user', content: buildScopeRewriteInstruction(bestViolations, guard) }
				],
				Math.min(0.2, spec.temperature)
			);
			if (corr.trim()) {
				const withTags = preserveTags(draft, corr);
				const rem = detectScopeViolations(withTags, guard);
				if (rem.length < bestViolations.length) {
					bestText = withTags;
					bestViolations = rem;
				}
			}
		} catch {
			break;
		}
	}
	return bestText;
}

async function callTutorEndpoint(
	apiPath: string,
	payload: unknown,
	buildSpec: () => BuiltPromptSpec | null,
	onDelta: (fullText: string) => void,
	signal?: AbortSignal
): Promise<string> {
	if (!isDesktopApp()) {
		return streamPostText(resolveApiUrl(apiPath), payload, onDelta, signal);
	}

	const settings = loadDesktopSettings();
	if (settings.aiMode === 'offline-only') {
		throw new Error('Offline-only mode enabled');
	}
	if (!isOnline()) {
		throw new Error('Device is offline');
	}

	const spec = buildSpec();
	if (!spec) throw new Error('Invalid prompt spec');
	const text = await runDesktopGeminiSpec(spec);
	if (!signal?.aborted) onDelta(text);
	return text;
}

export async function requestAdaptiveLessonPlan(payload: NextLessonRequest): Promise<AdaptiveLessonPlan> {
	const { unit, profile, fallback, prompt } = buildNextLessonPrompt(payload);
	const settings = isDesktopApp() ? loadDesktopSettings() : null;

	const parseAiPlan = (text: string): AdaptiveLessonPlan => {
		const parsed = JSON.parse(text.replace(/```json|```/g, '').trim()) as { title?: string; teacherNote?: string; socraticBrief?: string };
		const opts = { unitOrder: unit.order, allowKanji: unit.order >= 8 };
		return {
			...fallback,
			title: parsed.title?.trim() || fallback.title,
			teacherNote: sanitizeSocraticBriefForProfile(parsed.teacherNote, profile, opts) || fallback.teacherNote,
			socraticBrief: sanitizeSocraticBriefForProfile(parsed.socraticBrief, profile, opts) || fallback.socraticBrief,
			generatedBy: 'ai-teacher'
		};
	};

	if (settings) {
		if (settings.aiMode === 'offline-only' || !isOnline()) return fallback;
		try {
			const text = await runDesktopGeminiSpec({
				system: '',
				messages: [{ role: 'user', content: prompt }],
				temperature: 0.3,
				maxOutputTokens: 700
			});
			return parseAiPlan(text);
		} catch {
			return fallback;
		}
	}

	if (!isOnline()) return fallback;

	try {
		const ctrl = new AbortController();
		const timeout = setTimeout(() => ctrl.abort(), 8000);
		try {
			const res = await fetch(resolveApiUrl('/api/next-lesson'), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload),
				signal: ctrl.signal
			});
			if (res.ok) return (await res.json()) as AdaptiveLessonPlan;
		} finally {
			clearTimeout(timeout);
		}
	} catch { /* fall back to identical local adaptive planner */ }

	return fallback;
}

export function streamPathTutor(payload: PathTutorPayload, onDelta: (fullText: string) => void, signal?: AbortSignal): Promise<string> {
	return callTutorEndpoint('/api/path-tutor', payload, () => buildPathTutorSpec(payload), onDelta, signal);
}

export function streamSocraticTutor(payload: TutorPayload, onDelta: (fullText: string) => void, signal?: AbortSignal): Promise<string> {
	return callTutorEndpoint('/api/tutor', payload, () => buildTutorSpec(payload), onDelta, signal);
}

export async function streamExamExaminer(payload: ExamPayload, onDelta: (fullText: string) => void, signal?: AbortSignal): Promise<string> {
	try {
		return await callTutorEndpoint('/api/exam', payload, () => buildExamSpec(payload), onDelta, signal);
	} catch (err) {
		if (signal?.aborted) throw err;
		const offlineText = runOfflineExamTurn(payload);
		onDelta(offlineText);
		return offlineText;
	}
}

export async function streamVocabSentenceCoach(payload: VocabSentencePayload, onDelta: (fullText: string) => void, signal?: AbortSignal): Promise<string> {
	try {
		return await callTutorEndpoint('/api/vocab-sentence', payload, () => buildVocabSentenceSpec(payload), onDelta, signal);
	} catch (err) {
		if (signal?.aborted) throw err;
		const offlineText = runOfflineVocabSentenceTurn(payload);
		onDelta(offlineText);
		return offlineText;
	}
}

export async function streamTranscriptAudit(payload: AuditPayload, onDelta: (fullText: string) => void, signal?: AbortSignal): Promise<string> {
	try {
		return await callTutorEndpoint('/api/transcript-audit', payload, () => buildTranscriptAuditSpec(payload), onDelta, signal);
	} catch (err) {
		if (signal?.aborted) throw err;
		const offlineText = runOfflineTranscriptAudit(payload);
		onDelta(offlineText);
		return offlineText;
	}
}

export async function streamConversationTurn(
	payload: ConversationPayload,
	onDelta: (fullText: string) => void,
	signal?: AbortSignal
): Promise<{ text: string; offline: boolean }> {
	try {
		const text = await callTutorEndpoint('/api/conversation', payload, () => buildConversationSpec(payload), onDelta, signal);
		return { text, offline: false };
	} catch (err) {
		if (signal?.aborted) throw err;
		const scenario = getConversationById(payload.scenarioId);
		const offlineText = runOfflineConversationTurn(scenario, payload.messages);
		onDelta(offlineText);
		return { text: offlineText, offline: true };
	}
}
