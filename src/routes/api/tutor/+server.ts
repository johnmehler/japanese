import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getStageById, type MasteryLevel } from '$lib/data/curriculum';
import { FLUENCY_PATH } from '$lib/data/path';
import { normalizeLearnerProfile, type LearnerKnowledgeProfile } from '$lib/learnerProfile';
import { buildSocraticSystemPrompt, getStageTeachableCapabilities } from '$lib/socratic';
import { handleTutorStream, readJsonBody, sanitizeMessages, type ChatMsg } from '$lib/server/aiModel';
import {
	buildNoPastTenseConstraintForProfile, buildOpeningScopeReminder, buildScopeGuardConfig, isMistakeAllowedForProfile
} from '$lib/server/scopeGuard';

interface ChatPayload {
	messages: ChatMsg[]; stageId: string; levels: Record<string, MasteryLevel>;
	currentSubskillId: string | null; targetLevel: 4 | 5; difficulty: 'easier' | 'standard' | 'harder';
	notes: string[]; completedUnitIds?: string[]; currentPathUnitOrder?: number;
	unlockedKanji?: string[]; learnerProfile?: Partial<LearnerKnowledgeProfile>;
}

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJsonBody<ChatPayload>(request);
	if (!body) return json({ error: 'Invalid JSON request body.' }, { status: 400 });

	const stage = getStageById(body.stageId || 'kana-phonology');
	const profile = normalizeLearnerProfile(body.learnerProfile, {
		unitOrder: typeof body.currentPathUnitOrder === 'number' ? body.currentPathUnitOrder : 1,
		completedUnitIds: Array.isArray(body.completedUnitIds) ? body.completedUnitIds : [],
		unlockedKanji: Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [],
		includeCurrentUnit: false
	});

	const studiedUnits = FLUENCY_PATH.filter((u) => profile.completedUnitIds.includes(u.id));
	const studiedUnitsSummary = studiedUnits.length
		? studiedUnits.map((u) => `- Unit ${u.order} (${u.title}): ${u.lessons.map((l) => l.title).join(', ')}`).join('\n')
		: 'None completed yet (early beginner on Unit 1).';

	const teachable = getStageTeachableCapabilities(stage.id, profile.overrides);
	const inStages = (...ids: string[]) => ids.includes(stage.id);
	const stageOpts = {
		allowKanji: stage.id === 'kanji-radicals',
		stageTeachesPastTense: inStages('verbs-conjugation', 'vocab-context', 'reading-nuance') && (teachable.includes('politeVerbsPast') || teachable.includes('verbClassesPlain')),
		stageTeachesPlainPast: inStages('verbs-conjugation', 'reading-nuance') && teachable.includes('verbClassesPlain'),
		stageTeachesTeForm: inStages('verbs-conjugation', 'reading-nuance') && teachable.includes('teFormAdjectives'),
		stageTeachesAdjectives: inStages('verbs-conjugation', 'vocab-context', 'reading-nuance') && teachable.includes('teFormAdjectives'),
		stageTeachesVerbs: inStages('particles-syntax', 'verbs-conjugation', 'vocab-context', 'reading-nuance')
	};

	const system = buildSocraticSystemPrompt({
		stage,
		levels: body.levels ?? {},
		currentSubskillId: body.currentSubskillId ?? null,
		targetLevel: body.targetLevel === 5 ? 5 : 4,
		difficulty: body.difficulty === 'easier' || body.difficulty === 'harder' ? body.difficulty : 'standard',
		notes: (Array.isArray(body.notes) ? body.notes : []).filter((n) => isMistakeAllowedForProfile({ label: n, expected: n }, profile)),
		learnerProfile: profile,
		studiedUnitsSummary,
		hardConstraintBlock: buildNoPastTenseConstraintForProfile(profile, stageOpts)
	});

	const openingReminder = stageOpts.stageTeachesPastTense
		? ' (Check the Learner Knowledge Guidelines — teach any unlearned concept briefly FIRST before quizzing it.)'
		: buildOpeningScopeReminder(profile, undefined, { stageTeachesVerbs: stageOpts.stageTeachesVerbs });

	const messages = sanitizeMessages(
		body.messages,
		`Begin my Socratic tutoring session for "${stage.title}". Start with the diagnostic placement per the Socratic Tutor protocol.${openingReminder}`
	);
	return handleTutorStream(
		{ system, messages, temperature: 0.45, maxOutputTokens: 1200, scopeGuard: buildScopeGuardConfig(profile, stageOpts) },
		'AI Gateway request failed.',
		true
	);
};
