import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { formatKnowledgeGuidelinesForPrompt, normalizeLearnerProfile, type LearnerKnowledgeProfile } from '$lib/learnerProfile';
import { handleTutorStream, readJsonBody, sanitizeMessages, type ChatMsg } from '$lib/server/aiModel';
import { buildNoPastTenseConstraintForProfile, buildOpeningScopeReminder, buildScopeGuardConfig } from '$lib/server/scopeGuard';

interface VocabSentencePayload {
	setLabel: string; pathUnitOrder: number; learnerPathUnitOrder?: number;
	targetWords: { kana: string; word: string; meaning: string }[];
	missedWords: { kana: string; word: string; meaning: string }[];
	unlockedKanji: string[]; messages: ChatMsg[]; learnerProfile?: Partial<LearnerKnowledgeProfile>;
}

const PAST_TIME_RE = /^(?:きのう|おととい|せんしゅう|せんげつ|きょねん|ゆうべ|けさ|昨日|一昨日|先週|先月|去年|昨夜|今朝)$/;

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJsonBody<VocabSentencePayload>(request);
	if (!body) return json({ error: 'Invalid JSON request.' }, { status: 400 });

	const fallbackOrder = Math.max(6, typeof body.learnerPathUnitOrder === 'number' ? body.learnerPathUnitOrder : (typeof body.pathUnitOrder === 'number' ? body.pathUnitOrder : 7));
	const rawProfile = normalizeLearnerProfile(body.learnerProfile, {
		unitOrder: fallbackOrder, unlockedKanji: Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [],
		includeCurrentUnit: true, maxUnitOrder: 12
	});
	const profile: LearnerKnowledgeProfile = { ...rawProfile, capabilities: { ...rawProfile.capabilities, copulaPresent: true } };
	const noPast = !profile.capabilities.copulaPast && !profile.capabilities.politeVerbsPast && !profile.capabilities.verbClassesPlain;
	const filterWords = (arr: VocabSentencePayload['targetWords'] | undefined, max: number) => {
		const sliced = Array.isArray(arr) ? arr.slice(0, max) : [];
		return noPast ? sliced.filter((w) => !PAST_TIME_RE.test(w.kana) && !PAST_TIME_RE.test(w.word)) : sliced;
	};
	const rawTargets = Array.isArray(body.targetWords) ? body.targetWords.slice(0, 20) : [];
	const finalTargets = filterWords(rawTargets, 20);
	const targets = finalTargets.length ? finalTargets : rawTargets;
	const missed = filterWords(body.missedWords, 10);
	const effectiveUnit = Math.max(6, profile.currentUnitOrder);

	const system = `You are a direct, high-standards Japanese teacher running **Stage 4: Sentence Use & Active Mastery** for **${body.setLabel || 'N5 Vocab Set'}**.
The student finished Stages 1–3 (List, Recognition, Recall Typing). Lock these words into active memory by making them USE them in sentences — doubling down on missed words.

Target Vocab List: ${targets.map((w) => `${w.kana} (${w.meaning})`).join(', ')}
Words missed in Stages 2–3 (PRIORITY — test FIRST): ${missed.length ? missed.map((w) => `${w.kana} (${w.meaning})`).join(', ') : 'None — all words were answered cleanly.'}

${formatKnowledgeGuidelinesForPrompt(profile, { mode: 'vocab-sentence', unitOrder: effectiveUnit })}

## Rules
1. Speak in **English** (Japanese only for target words/sentences). Crisp, matter-of-fact feedback — no cheerleading or scolding.
2. Run a tight **4-prompt sentence workout** ("Prompt 1 of 4: ..." through "Prompt 4 of 4: ..."). Ask ONE prompt at a time and end immediately after it:
   - Prompt 1: Prioritize a missed word (if any) — ask for a short Japanese sentence using it.
   - Prompt 2: Short English → Japanese translation using 1–2 list words.
   - Prompt 3: Fill-in-the-blank or contrast between 2 list words in a realistic sentence.
   - Prompt 4: Free production combining 2 list words (re-testing any earlier miss).
3. Grade substance, not pedantry: accept natural sentences using the target word accurately; ignore romaji/IME typos.
4. On every genuine vocabulary/grammar error, append at the end:
<mistake>{"label":"short kana/word","expected":"correct meaning or usage","wrongInput":"student answer"}</mistake>
5. Immediately after **Prompt 4 of 4**, give a 1-sentence summary and append at the VERY END:
<vocab_check>{"passed":true,"summary":"One-sentence clinical summary."}</vocab_check>${buildNoPastTenseConstraintForProfile(profile, { unitOrder: effectiveUnit })}`;

	const messages = sanitizeMessages(
		body.messages,
		`Start Stage 4 (Sentence Use) for ${body.setLabel}. Ask Prompt 1 of 4 directly.${buildOpeningScopeReminder(profile, effectiveUnit)}`
	);
	return handleTutorStream(
		{ system, messages, temperature: 0.4, maxOutputTokens: 900, scopeGuard: buildScopeGuardConfig(profile, { unitOrder: effectiveUnit, allowKanji: false }) },
		'Sentence tutor unavailable.'
	);
};
