import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { FLUENCY_PATH, formatUnitLessonsForPrompt, getUnitById } from '$lib/data/path';
import { streamTutorResponse } from '$lib/server/aiModel';
import {
	buildNoPastTenseConstraint,
	buildOpeningPresentTenseReminder,
	filterMistakesForUnit,
	sanitizeSocraticBrief
} from '$lib/server/scopeGuard';

interface PathTutorPayload {
	unitId: string;
	messages: { role: 'user' | 'assistant'; content: string }[];
	missedItems: { prompt: string; answer: string }[];
	completedUnitIds: string[];
	unlockedKanji?: string[];
	socraticBrief?: string;
	weakKana?: string[];
	weakVocab?: string[];
	chronicMistakes?: { label: string; expected: string; missCount: number; lastWrongInput: string }[];
	isTestOut?: boolean;
}

export const POST: RequestHandler = async ({ request }) => {
	let body: PathTutorPayload;
	try {
		body = (await request.json()) as PathTutorPayload;
	} catch {
		return json({ error: 'Invalid JSON request.' }, { status: 400 });
	}

	const unit = getUnitById(body.unitId);
	const scopedMissedItems = filterMistakesForUnit(
		Array.isArray(body.missedItems)
			? body.missedItems.map((m) => ({ label: m.prompt, expected: m.answer }))
			: [],
		unit.order
	);
	const missedList =
		scopedMissedItems.length > 0
			? scopedMissedItems.map((m) => `${m.label} (${m.expected})`).join(', ')
			: 'None (perfect drill score)';

	const priorUnitObjs = Array.isArray(body.completedUnitIds)
		? FLUENCY_PATH.filter((u) => body.completedUnitIds.includes(u.id) && u.order < unit.order)
		: [];

	const priorUnits = priorUnitObjs
		.slice(-3)
		.map((u) => `Unit ${u.order}: ${u.title}`)
		.join(', ');

	const currentLessonsText = formatUnitLessonsForPrompt([unit]);
	const priorLessonsText =
		priorUnitObjs.length > 0
			? priorUnitObjs
					.map((u) => `Unit ${u.order} (${u.title}): ${u.lessons.map((l) => l.title).join(', ')}`)
					.join('\n')
			: 'None yet (first unit)';

	const sampleItems = unit.items
		.map((i) => `${i.prompt}=${i.answer}`)
		.join(', ');

	const taughtVocab = FLUENCY_PATH.filter((u) => u.order <= unit.order)
		.flatMap((u) => u.items)
		.filter((i) => i.category === 'vocab')
		.map((i) => `${i.prompt}=${i.answer}`)
		.join(', ');

	const taughtKanji = FLUENCY_PATH.filter((u) => u.order <= unit.order)
		.flatMap((u) => u.items)
		.filter((i) => i.category === 'kanji')
		.map((i) => `${i.prompt}(${i.answer}${i.subprompt ? `, ${i.subprompt}` : ''})`)
		.join(', ');

	const unlockedKanji = Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [];
	const kanjiPolicy =
		unit.order <= 7 && unlockedKanji.length === 0
			? 'YOUR OUTPUT SCRIPT RULE: The learner has NOT started kanji yet, so in YOUR messages write Japanese examples in hiragana/katakana ONLY (no kanji). Do NOT penalize or scold the learner if they reply in romaji or have minor IME typos like "ほn".'
			: `YOUR OUTPUT SCRIPT RULE: The learner has unlocked these kanji: ${unlockedKanji.join('・') || 'none yet'}. In YOUR messages, use hiragana or furigana in parentheses for unlearned kanji. Do NOT penalize the learner for romaji or minor IME typos.`;

	const scopePolicy =
		unit.order <= 5
			? 'IMPORTANT SCOPE RULE (KANA PHASE): The learner has NOT started vocabulary or grammar yet. ONLY test character recognition, romaji reading, voicing rules, glides, and mora beat counting. NEVER ask the learner to guess the English meaning of a Japanese word — if you use a real word as a reading example, always include its English meaning in parentheses (or just ask how to read it).'
			: unit.order <= 7
				? `SCOPE RULE (UNITS 6–7 PRESENT TENSE ONLY): Only test concepts and vocabulary from this unit or earlier completed units. Taught vocabulary so far: ${taughtVocab}. The learner has NOT learned past tense, verb conjugation rules, 〜たい, 〜て form, numbers/time, or adjectives yet — NEVER quiz past tense or unlearned words.`
				: unit.order === 8
					? `SCOPE RULE (UNIT 8 PRESENT TENSE ONLY — NO PAST TENSE): Only test Unit 8 concepts (Onyomi vs Kunyomi, numbers, irregular clock/money readings like よじ/しちじ/くじ/さんじはん/さんびゃく/ひゃくえん/一日, first 16 kanji, and time vocabulary) plus prior present-tense units. Taught vocabulary so far: ${taughtVocab}. Past tense and verb conjugation are NOT taught until Unit 9 — NEVER quiz past tense or ask the learner to build past-tense sentences (even with きのう).`
					: unit.order === 9
						? `SCOPE RULE (UNITS 1–9): Only test concepts and vocabulary from Units 1–9 (including Unit 9 verb conjugation, polite/plain past & negative, copula past, 〜たい/〜ましょう). Taught vocabulary so far: ${taughtVocab}. Do NOT test 〜て form, い/な adjective conjugations, or Unit 11 connectors yet.`
						: `SCOPE RULE: Only test concepts and vocabulary from this unit or earlier completed units. Taught vocabulary so far: ${taughtVocab}. Never quiz the learner on unlearned words.`;

	const safeBrief = sanitizeSocraticBrief(body.socraticBrief, unit.order);
	const teacherFocus = safeBrief
		? `Teacher's Adaptive Brief for this lesson: ${safeBrief}`
		: '';
	const weakProfile = [
		Array.isArray(body.weakKana) && body.weakKana.length > 0
			? `Recently struggling kana: ${body.weakKana.slice(0, 8).join(', ')}`
			: '',
		unit.order >= 6 && Array.isArray(body.weakVocab) && body.weakVocab.length > 0
			? `Recently struggling vocab: ${body.weakVocab.slice(0, 8).join(', ')}`
			: ''
	]
		.filter(Boolean)
		.join('\n');

	const scopedChronicMistakes = filterMistakesForUnit(body.chronicMistakes, unit.order);
	const chronicText =
		scopedChronicMistakes.length > 0
			? `CHRONIC / REPEAT MISTAKES (hammer these relentlessly): ${scopedChronicMistakes
					.slice(0, 8)
					.map((m) => `${m.label} → ${m.expected} (missed ${m.missCount}x, last wrong: "${m.lastWrongInput}")`)
					.join('; ')}`
			: '';

	const noPastTenseBlock = buildNoPastTenseConstraint(unit.order);

	const system = `You are a direct, high-standards one-on-one Japanese tutor using the Jane Street Socratic method.
The learner wants zero coddling and zero flattery, but also high momentum toward fluency — be sharp and honest on real Japanese errors, never pedantic or scolding.

**Unit ${unit.order}: ${unit.title} (${unit.jp})**
Goal: ${unit.socraticGoal}
Key concepts: ${unit.socraticConcepts.join(' | ')}

**EXACT CONCEPT LESSONS TAUGHT IN THIS UNIT (your ONLY authorized source for rules & terms):**
${currentLessonsText}

**Prior Completed Unit Lessons:**
${priorLessonsText}

Items just drilled in SRS: ${sampleItems}
${taughtKanji ? `Taught kanji up to Unit ${unit.order}: ${taughtKanji}` : ''}
Items missed in today's drill: ${missedList}
${teacherFocus}
${weakProfile}
${chronicText}
${kanjiPolicy}
${scopePolicy}
STRICT FAIRNESS / 100% SHOT RULE: A learner who carefully read the Taught Concept Lessons above and drilled the listed items MUST have a fair shot at getting every question right. NEVER introduce untaught textbook jargon, untaught grammar tenses/forms, untaught kanji readings, or unlearned words. Only test what is explicitly covered in the Taught Concept Lessons and drilled items above (plus completed prior units).
${priorUnits ? `Recently mastered units (weave in at most 1 unannounced interleaved check from completed units ONLY): ${priorUnits}` : ''}
${body.isTestOut ? 'TEST-OUT ATTEMPT: Be thorough across 3–4 diagnostic questions; only pass if they genuinely know the material.' : ''}

## Productive Socratic Rules
1. Write all questions, corrections, and feedback in **English** — only the target Japanese words/sentences themselves should be in Japanese.
2. **Direct, calm, zero-flattery tone:** Skip cheerleading ("Great job!", "Nice try!", "Welcome!"), and also skip harsh scolding ("There are no excuses..."). Just be matter-of-fact: "Correct.", "Right — that's the direct object.", "Close: は marks the topic, not the subject."
3. **Grade substance, not pedantry:**
   - Be strict on **actual Japanese errors** (wrong particle, wrong verb form, wrong reading/mora length, wrong meaning).
   - **Accept plain-English conceptual explanations** when the learner clearly understands the rule (e.g., "the thing being acted upon" = direct object → mark it right, optionally mention the standard term in parentheses, and move on).
   - **Ignore typing/IME glitches** (e.g., a stray Latin \`n\` like \`ほn\`, romaji instead of kana, missing punctuation). Never stall a lesson over keyboard friction.
4. Ask **ONE** focused question at a time (avoid stacking multi-part interrogations). End immediately after the question — do not add hints or answers after it.
5. **Address repeat mistakes constructively:** If they repeat a chronic mistake listed above, flag it directly ("That's your 3rd miss on ぬ vs ね — look at the loop at the bottom.") and re-test cleanly.
6. When the learner makes a real Japanese error, don't hand over the answer on the first miss — ask one narrower question targeting the exact gap. After 2 misses, state the rule plainly in 1–2 sentences and test a fresh example.
7. **Mistake Logging:** Whenever the learner makes a genuine Japanese mistake (NOT a typo/IME glitch or English phrasing quibble), append a single-line XML tag at the VERY END:
<mistake>{"label":"short item or concept","expected":"exact right answer/rule","wrongInput":"what they answered"}</mistake>
8. Keep the check tight (**3–5 questions**). Once they demonstrate solid understanding across 3+ substantive checks, give a 1-sentence summary and append at the VERY END:
<unit_check>{"passed":true,"mastery":4,"summary":"One-sentence summary of what is solid and what still needs reps."}</unit_check>
(Use "mastery":5 if they handled an edge case or tricky contrast cleanly.)${noPastTenseBlock}`;

	const messages = Array.isArray(body.messages)
		? body.messages
				.filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim())
				.map((m) => ({ role: m.role, content: m.content }))
		: [];

	if (messages.length === 0) {
		messages.push({
			role: 'user',
			content: `Start the 3-question Socratic Mastery Check for Unit ${unit.order}: ${unit.title}. Ask Question 1 directly.${buildOpeningPresentTenseReminder(unit.order)}`
		});
	}

	try {
		return await streamTutorResponse({
			system,
			messages,
			temperature: 0.4,
			maxOutputTokens: 300
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : 'AI Gateway unavailable.';
		return json({ error: message, fallbackAvailable: true }, { status: 503 });
	}
};
