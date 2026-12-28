import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	formatKnowledgeGuidelinesForPrompt,
	normalizeLearnerProfile,
	type LearnerKnowledgeProfile
} from '$lib/learnerProfile';
import { streamTutorResponse } from '$lib/server/aiModel';
import {
	buildNoPastTenseConstraintForProfile,
	buildOpeningScopeReminder,
	buildScopeGuardConfig
} from '$lib/server/scopeGuard';

interface VocabSentencePayload {
	setLabel: string;
	pathUnitOrder: number;
	learnerPathUnitOrder?: number;
	targetWords: { kana: string; word: string; meaning: string }[];
	missedWords: { kana: string; word: string; meaning: string }[];
	unlockedKanji: string[];
	messages: { role: 'user' | 'assistant'; content: string }[];
	learnerProfile?: Partial<LearnerKnowledgeProfile>;
}

const PAST_ONLY_TIME_WORDS_RE =
	/^(?:きのう|おととい|せんしゅう|せんげつ|きょねん|ゆうべ|けさ|昨日|一昨日|先週|先月|去年|昨夜|今朝)$/;

export const POST: RequestHandler = async ({ request }) => {
	let body: VocabSentencePayload;
	try {
		body = (await request.json()) as VocabSentencePayload;
	} catch {
		return json({ error: 'Invalid JSON request.' }, { status: 400 });
	}

	const setUnitOrder = typeof body.pathUnitOrder === 'number' ? body.pathUnitOrder : 7;
	const fallbackOrder =
		typeof body.learnerPathUnitOrder === 'number'
			? Math.max(6, body.learnerPathUnitOrder)
			: Math.max(6, setUnitOrder);

	const rawProfile = normalizeLearnerProfile(body.learnerProfile, {
		unitOrder: fallbackOrder,
		unlockedKanji: Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [],
		includeCurrentUnit: true,
		maxUnitOrder: 12
	});

	// Vocab Stage 4 is explicitly a sentence-use workout; allow basic present copula (A は B です)
	// even if a Unit 1–5 learner visits /vocab early, while keeping all other unlearned tenses/forms locked.
	const profile: LearnerKnowledgeProfile = {
		...rawProfile,
		capabilities: {
			...rawProfile.capabilities,
			copulaPresent: true
		}
	};

	const noPastAllowed =
		!profile.capabilities.copulaPast &&
		!profile.capabilities.politeVerbsPast &&
		!profile.capabilities.verbClassesPlain;

	const rawTargets = Array.isArray(body.targetWords) ? body.targetWords.slice(0, 20) : [];
	const usableTargets = noPastAllowed
		? rawTargets.filter(
				(w) => !PAST_ONLY_TIME_WORDS_RE.test(w.kana) && !PAST_ONLY_TIME_WORDS_RE.test(w.word)
			)
		: rawTargets;
	const finalTargets = usableTargets.length > 0 ? usableTargets : rawTargets;

	const targetList = finalTargets.map((w) => `${w.kana} (${w.meaning})`).join(', ');

	const rawMissed = Array.isArray(body.missedWords) ? body.missedWords.slice(0, 10) : [];
	const usableMissed = noPastAllowed
		? rawMissed.filter(
				(w) => !PAST_ONLY_TIME_WORDS_RE.test(w.kana) && !PAST_ONLY_TIME_WORDS_RE.test(w.word)
			)
		: rawMissed;

	const missedList =
		usableMissed.length > 0
			? usableMissed.map((w) => `${w.kana} (${w.meaning})`).join(', ')
			: 'None — all words were answered cleanly in recognition and recall.';

	const effectiveUnit = Math.max(6, profile.currentUnitOrder);
	const guidelinesBlock = formatKnowledgeGuidelinesForPrompt(profile, {
		mode: 'vocab-sentence',
		unitOrder: effectiveUnit
	});
	const hardConstraintBlock = buildNoPastTenseConstraintForProfile(profile, {
		unitOrder: effectiveUnit
	});
	const scopeGuard = buildScopeGuardConfig(profile, {
		unitOrder: effectiveUnit,
		allowKanji: false
	});

	const system = `You are a direct, high-standards Japanese teacher running **Stage 4: Sentence Use & Active Mastery** for **${body.setLabel || 'N5 Vocab Set'}**.
The student just completed Stage 1 (Vocab List), Stage 2 (Rote Recognition), and Stage 3 (Active Recall Typing). Now your job is to lock these words into real memory by making the student USE them in sentences — especially doubling down on words they missed.

Target Vocab List: ${targetList}
Words missed in Stages 2–3 (PRIORITY — test these FIRST): ${missedList}

${guidelinesBlock}

## Rules
1. Speak in **English** (Japanese only for target words/sentences). Zero cheerleading ("Great job!"), zero scolding — crisp, matter-of-fact feedback ("Correct.", "Close — use で for the venue where an action happens.").
2. Run a tight **4-prompt sentence workout** ("Prompt 1 of 4: ...", through "Prompt 4 of 4: ..."). Ask ONE prompt at a time and end immediately after the prompt.
3. Vary how the student thinks about the words across the 4 prompts:
   - Prompt 1: Prioritize a missed word (if any) — ask them to write a short Japanese sentence using it.
   - Prompt 2: Short English → Japanese sentence translation using 1–2 words from the list.
   - Prompt 3: Fill-in-the-blank or word-choice contrast between 2 words from the list in a realistic sentence.
   - Prompt 4: Free production combining 2 words from the list (re-testing any word they missed earlier if applicable).
4. Grade substance, not pedantry: accept any grammatically natural Japanese sentence that uses the target word accurately; ignore romaji/IME typos.
5. On every genuine vocabulary or grammar error, append at the end:
<mistake>{"label":"short kana/word","expected":"correct meaning or usage","wrongInput":"student answer"}</mistake>
6. Immediately after the student completes **Prompt 4 of 4**, give a 1-sentence summary of what stuck and which words (if any) need another SRS pass, and append at the VERY END:
<vocab_check>{"passed":true,"summary":"One-sentence clinical summary."}</vocab_check>${hardConstraintBlock}`;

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
		messages.push({
			role: 'user',
			content: `Start Stage 4 (Sentence Use) for ${body.setLabel}. Ask Prompt 1 of 4 directly.${buildOpeningScopeReminder(profile, effectiveUnit)}`
		});
	}

	try {
		return await streamTutorResponse({
			system,
			messages,
			temperature: 0.4,
			maxOutputTokens: 900,
			scopeGuard
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Sentence tutor unavailable.';
		return json({ error: message }, { status: 503 });
	}
};
