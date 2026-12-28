import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getStageById, type MasteryLevel } from '$lib/data/curriculum';
import { FLUENCY_PATH } from '$lib/data/path';
import {
	normalizeLearnerProfile,
	type LearnerKnowledgeProfile
} from '$lib/learnerProfile';
import { buildSocraticSystemPrompt, getStageTeachableCapabilities } from '$lib/socratic';
import { streamTutorResponse } from '$lib/server/aiModel';
import {
	buildNoPastTenseConstraintForProfile,
	buildOpeningScopeReminder,
	buildScopeGuardConfig,
	isMistakeAllowedForProfile
} from '$lib/server/scopeGuard';

interface ChatPayload {
	messages: { role: 'user' | 'assistant'; content: string }[];
	stageId: string;
	levels: Record<string, MasteryLevel>;
	currentSubskillId: string | null;
	targetLevel: 4 | 5;
	difficulty: 'easier' | 'standard' | 'harder';
	notes: string[];
	completedUnitIds?: string[];
	currentPathUnitOrder?: number;
	unlockedKanji?: string[];
	learnerProfile?: Partial<LearnerKnowledgeProfile>;
}

export const POST: RequestHandler = async ({ request }) => {
	let body: ChatPayload;
	try {
		body = (await request.json()) as ChatPayload;
	} catch {
		return json({ error: 'Invalid JSON request body.' }, { status: 400 });
	}

	const stage = getStageById(body.stageId || 'kana-phonology');
	const completedIds = Array.isArray(body.completedUnitIds) ? body.completedUnitIds : [];
	const currentPathUnitOrder =
		typeof body.currentPathUnitOrder === 'number' ? body.currentPathUnitOrder : 1;

	const profile = normalizeLearnerProfile(body.learnerProfile, {
		unitOrder: currentPathUnitOrder,
		completedUnitIds: completedIds,
		unlockedKanji: Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [],
		includeCurrentUnit: false
	});

	const studiedUnits = FLUENCY_PATH.filter((u) => profile.completedUnitIds.includes(u.id));
	const studiedUnitsSummary =
		studiedUnits.length > 0
			? studiedUnits
					.map((u) => `- Unit ${u.order} (${u.title}): ${u.lessons.map((l) => l.title).join(', ')}`)
					.join('\n')
			: 'None completed yet (early beginner on Unit 1).';

	const teachable = getStageTeachableCapabilities(stage.id, profile.overrides);
	const stageTeachesPastTense =
		(stage.id === 'verbs-conjugation' ||
			stage.id === 'vocab-context' ||
			stage.id === 'reading-nuance') &&
		(teachable.includes('politeVerbsPast') || teachable.includes('verbClassesPlain'));
	const stageTeachesPlainPast =
		(stage.id === 'verbs-conjugation' || stage.id === 'reading-nuance') &&
		teachable.includes('verbClassesPlain');
	const stageTeachesTeForm =
		(stage.id === 'verbs-conjugation' || stage.id === 'reading-nuance') &&
		teachable.includes('teFormAdjectives');
	const stageTeachesAdjectives =
		(stage.id === 'verbs-conjugation' ||
			stage.id === 'vocab-context' ||
			stage.id === 'reading-nuance') &&
		teachable.includes('teFormAdjectives');
	const stageTeachesVerbs =
		stage.id === 'particles-syntax' ||
		stage.id === 'verbs-conjugation' ||
		stage.id === 'vocab-context' ||
		stage.id === 'reading-nuance';

	const scopeGuard = buildScopeGuardConfig(profile, {
		allowKanji: stage.id === 'kanji-radicals',
		stageTeachesPastTense,
		stageTeachesPlainPast,
		stageTeachesTeForm,
		stageTeachesAdjectives,
		stageTeachesVerbs
	});

	const hardConstraintBlock = buildNoPastTenseConstraintForProfile(profile, {
		stageTeachesPastTense,
		stageTeachesPlainPast,
		stageTeachesVerbs
	});

	const rawNotes = Array.isArray(body.notes) ? body.notes : [];
	const filteredNotes = rawNotes.filter((n) =>
		isMistakeAllowedForProfile({ label: n, expected: n }, profile)
	);

	const system = buildSocraticSystemPrompt({
		stage,
		levels: body.levels ?? {},
		currentSubskillId: body.currentSubskillId ?? null,
		targetLevel: body.targetLevel === 5 ? 5 : 4,
		difficulty:
			body.difficulty === 'easier' || body.difficulty === 'harder'
				? body.difficulty
				: 'standard',
		notes: filteredNotes,
		learnerProfile: profile,
		studiedUnitsSummary,
		hardConstraintBlock
	});

	const messages = Array.isArray(body.messages)
		? body.messages
				.filter(
					(m) =>
						(m.role === 'user' || m.role === 'assistant') &&
						typeof m.content === 'string' &&
						m.content.trim().length > 0
				)
				.map((m) => ({ role: m.role, content: m.content }))
		: [];

	if (messages.length === 0) {
		const openingReminder = stageTeachesPastTense
			? ' (Check the Learner Knowledge Guidelines — teach any unlearned concept briefly FIRST before quizzing it.)'
			: buildOpeningScopeReminder(profile, undefined, { stageTeachesVerbs });
		messages.push({
			role: 'user',
			content: `Begin my Socratic tutoring session for "${stage.title}". Start with the diagnostic placement per the Socratic Tutor protocol.${openingReminder}`
		});
	}

	try {
		return await streamTutorResponse({
			system,
			messages,
			temperature: 0.45,
			maxOutputTokens: 1200,
			scopeGuard
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : 'AI Gateway request failed.';
		return json(
			{
				error: message,
				fallbackAvailable: true
			},
			{ status: 503 }
		);
	}
};
