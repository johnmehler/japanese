import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { streamTutorResponse } from '$lib/server/aiModel';
import {
	buildNoPastTenseConstraint,
	buildOpeningPresentTenseReminder
} from '$lib/server/scopeGuard';

interface VocabSentencePayload {
	setLabel: string;
	pathUnitOrder: number;
	learnerPathUnitOrder?: number;
	targetWords: { kana: string; word: string; meaning: string }[];
	missedWords: { kana: string; word: string; meaning: string }[];
	unlockedKanji: string[];
	messages: { role: 'user' | 'assistant'; content: string }[];
}

export const POST: RequestHandler = async ({ request }) => {
	let body: VocabSentencePayload;
	try {
		body = (await request.json()) as VocabSentencePayload;
	} catch {
		return json({ error: 'Invalid JSON request.' }, { status: 400 });
	}

	const setUnitOrder = typeof body.pathUnitOrder === 'number' ? body.pathUnitOrder : 7;
	const unitOrder =
		typeof body.learnerPathUnitOrder === 'number'
			? Math.min(setUnitOrder, body.learnerPathUnitOrder)
			: setUnitOrder;
	const targetList = (body.targetWords ?? [])
		.slice(0, 20)
		.map((w) => `${w.kana} (${w.meaning})`)
		.join(', ');

	const missedList =
		Array.isArray(body.missedWords) && body.missedWords.length > 0
			? body.missedWords
					.slice(0, 10)
					.map((w) => `${w.kana} (${w.meaning})`)
					.join(', ')
			: 'None — all words were answered cleanly in recognition and recall.';

	const unlockedKanji = Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [];
	const scriptRule =
		unitOrder <= 7 && unlockedKanji.length === 0
			? 'SCRIPT RULE: Write ALL Japanese in YOUR messages in hiragana/katakana ONLY (no kanji). Accept romaji or minor IME typos from the student without scolding.'
			: `SCRIPT RULE: Unlocked kanji: ${unlockedKanji.join('・') || 'none'}. Use hiragana or furigana in parentheses for unlearned kanji in YOUR prompts. Ignore minor IME typos.`;

	const grammarRule =
		unitOrder <= 7
			? 'GRAMMAR SCOPE (UNITS 1–7 PRESENT TENSE ONLY): Use ONLY present-tense copula (A は B です/だ, present negative じゃありません/ではありません/じゃない) and core particles (は・が・を・に・で・と) with basic present-tense verbs. NEVER require or use past tense, 〜たい, 〜て form, or unlearned grammar!'
			: unitOrder === 8
				? 'GRAMMAR SCOPE (UNITS 1–8 PRESENT TENSE ONLY — NO PAST TENSE): Use ONLY present-tense copula, core particles, basic present-tense verbs, and numbers/time expressions. Past tense and verb conjugation are NOT taught until Unit 9 — NEVER require or use past tense, 〜たい, 〜ましょう, 〜て form, or adjectives!'
				: unitOrder === 9
					? 'GRAMMAR SCOPE (UNITS 1–9): Present/past polite & plain verbs, copula, core particles, numbers/time, 〜たい/〜ましょう. Do NOT require 〜て form or Unit 11 connectors.'
					: 'GRAMMAR SCOPE: JLPT N5 grammar (particles, polite/plain verbs, 〜て form, adjectives, connectors).';

	const noPastTenseBlock = buildNoPastTenseConstraint(unitOrder);

	const system = `You are a direct, high-standards Japanese teacher running **Stage 4: Sentence Use & Active Mastery** for **${body.setLabel || 'N5 Vocab Set'}**.
The student just completed Stage 1 (Vocab List), Stage 2 (Rote Recognition), and Stage 3 (Active Recall Typing). Now your job is to lock these words into real memory by making the student USE them in sentences — especially doubling down on words they missed.

Target Vocab List: ${targetList}
Words missed in Stages 2–3 (PRIORITY — test these FIRST): ${missedList}
${scriptRule}
${grammarRule}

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
<vocab_check>{"passed":true,"summary":"One-sentence clinical summary."}</vocab_check>${noPastTenseBlock}`;

	const messages = Array.isArray(body.messages)
		? body.messages
				.filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim())
				.map((m) => ({ role: m.role, content: m.content }))
		: [];

	if (messages.length === 0) {
		messages.push({
			role: 'user',
			content: `Start Stage 4 (Sentence Use) for ${body.setLabel}. Ask Prompt 1 of 4 directly.${buildOpeningPresentTenseReminder(unitOrder)}`
		});
	}

	try {
		return await streamTutorResponse({
			system,
			messages,
			temperature: 0.4,
			maxOutputTokens: 320
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Sentence tutor unavailable.';
		return json({ error: message }, { status: 503 });
	}
};
