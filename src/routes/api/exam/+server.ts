import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAssessmentById } from '$lib/assessments';
import { FLUENCY_PATH, formatUnitLessonsForPrompt } from '$lib/data/path';
import { streamTutorResponse } from '$lib/server/aiModel';
import {
	buildNoPastTenseConstraint,
	buildOpeningPresentTenseReminder,
	filterMistakesForUnit
} from '$lib/server/scopeGuard';

interface ExamPayload {
	assessmentId: string;
	messages: { role: 'user' | 'assistant'; content: string }[];
	writtenMissed: { prompt: string; answer: string; wrongInput: string }[];
	unlockedKanji: string[];
}

export const POST: RequestHandler = async ({ request }) => {
	let body: ExamPayload;
	try {
		body = (await request.json()) as ExamPayload;
	} catch {
		return json({ error: 'Invalid JSON request.' }, { status: 400 });
	}

	const def = getAssessmentById(body.assessmentId);
	const coveredUnitObjs = FLUENCY_PATH.filter((u) => def.coveredUnitOrders.includes(u.order));
	const coveredUnits = coveredUnitObjs
		.map((u) => `Unit ${u.order}: ${u.title} (${u.socraticConcepts.join(', ')})`)
		.join('\n');

	const taughtLessonsText = formatUnitLessonsForPrompt(coveredUnitObjs);

	const taughtVocab = coveredUnitObjs
		.flatMap((u) => u.items)
		.filter((it) => it.category === 'vocab')
		.map((it) => `${it.prompt} (${it.answer})`)
		.join(', ');

	const taughtKanji = coveredUnitObjs
		.flatMap((u) => u.items)
		.filter((it) => it.category === 'kanji')
		.map((it) => `${it.prompt}(${it.answer}${it.subprompt ? `, ${it.subprompt}` : ''})`)
		.join(', ');

	const scopedWrittenMissed = filterMistakesForUnit(
		Array.isArray(body.writtenMissed)
			? body.writtenMissed.map((m) => ({
					label: m.prompt,
					expected: m.answer,
					wrongInput: m.wrongInput
				}))
			: [],
		def.unlockAfterUnitOrder
	);

	const missedText =
		scopedWrittenMissed.length > 0
			? scopedWrittenMissed
					.slice(0, 8)
					.map((m) => `${m.label} → ${m.expected} (wrote "${m.wrongInput}")`)
					.join('; ')
			: 'None (perfect written section)';

	const unlockedKanji = Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [];
	const scriptRule =
		def.unlockAfterUnitOrder <= 7 && unlockedKanji.length === 0
			? 'YOUR OUTPUT SCRIPT RULE: Write ALL Japanese in YOUR prompts in hiragana/katakana ONLY (no kanji). Do not fail the student for romaji or minor IME typos if their Japanese answer is clearly right.'
			: `YOUR OUTPUT SCRIPT RULE: Unlocked kanji: ${unlockedKanji.join('・') || 'none'}. Use hiragana or furigana in parentheses for unlearned kanji in YOUR prompts. Do not penalize minor IME typos.`;

	const vocabScopeRule = taughtVocab
		? `STRICT VOCABULARY SCOPE: The student has ONLY been taught these Japanese vocabulary words so far: ${taughtVocab}. You MUST build your exam sentences and questions strictly using words from this list (and grammar from the covered units). NEVER test or expect the student to know unlearned vocabulary.`
		: 'STRICT VOCABULARY SCOPE: Kana phase only — do NOT quiz English vocabulary meanings; only test reading, voicing, glides, and mora timing.';

	const grammarScopeRule =
		def.unlockAfterUnitOrder <= 8
			? 'STRICT GRAMMAR SCOPE (PRESENT TENSE ONLY — NO PAST TENSE): The student has ONLY learned kana, present-tense copula (A は B です/だ and present negative じゃありません/ではありません/じゃない), and core particles (は・が・を・に・で・と) with basic present-tense verbs. They have NOT learned past tense, verb conjugation rules, 〜たい, 〜て form, or adjectives yet. NEVER ask about past tense or use past-tense Japanese forms!'
			: def.unlockAfterUnitOrder <= 9
				? 'STRICT GRAMMAR SCOPE (UNITS 1–9 ONLY): Do NOT test 〜て form, い/な adjective conjugations, or Unit 11 connectors (から/けど/まえに/あとで/ことができる).'
				: 'STRICT GRAMMAR SCOPE: Only test grammar explicitly listed in the covered units above.';

	const noPastTenseBlock = buildNoPastTenseConstraint(def.unlockAfterUnitOrder);

	const totalQs = def.socraticQuestionCount || 4;

	const system = `You are a strict university Japanese examiner administering Section II (Oral/Socratic Defense) of:
**${def.title} (${def.jp})**
Total exam questions in this section: **${totalQs}**

Syllabus covered:
${coveredUnits}

**EXACT TAUGHT CONCEPT LESSONS ON THIS EXAM (strict boundary — ONLY test rules, terms, and readings present here):**
${taughtLessonsText}

${taughtKanji ? `Taught kanji on this exam: ${taughtKanji}` : ''}
Items missed on Section I (Written): ${missedText}
${scriptRule}
${vocabScopeRule}
${grammarScopeRule}
STRICT FAIRNESS / 100% SHOT RULE: A student who mastered every Taught Concept Lesson and drilled item in the covered units above MUST have a fair shot at scoring 100%. NEVER ask about untaught terms, untaught kanji readings, or unlearned words/grammar outside the exact taught syllabus above.

## Strict Formal Examination Rules
1. Communicate strictly in **English** (Japanese only for target words/sentences).
2. Zero flattery, zero softening, zero hints. This is a graded exam — do NOT coach the student to the answer.
3. Ask ONE numbered question at a time ("Question 1 of ${totalQs}: ...", "Question 2 of ${totalQs}: ..."). End immediately after the question.
4. After the student answers a question, briefly note "Correct." or "Incorrect." (1 sentence max on why if wrong — no lecturing) and IMMEDIATELY ask the next numbered question.
5. Grade **substance, not pedantry**: be strict on real Japanese errors (particles, verb forms, readings, meanings), accept clear plain-English conceptual explanations without demanding textbook jargon, and ignore minor keyboard/IME artifacts. On every genuine Japanese mistake, append a single-line mistake tag at the end:
<mistake>{"label":"short item/concept","expected":"correct rule/answer","wrongInput":"student answer"}</mistake>
6. Test synthesis, production, and edge cases across the covered units (and probe anything they missed in Section I).
7. Immediately after the student answers **Question ${totalQs} of ${totalQs}**, grade their overall Section II performance strictly on a 0–100 scale (be demanding: 90+ requires sharp precision, <70 if multiple errors), state a concise 2-sentence Examiner Critique, and append this EXACT single-line XML tag at the VERY END:
<exam_grade>{"score":85,"critique":"Concise clinical critique of strengths and exact areas to drill."}</exam_grade>${noPastTenseBlock}`;

	const messages = Array.isArray(body.messages)
		? body.messages
				.filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim())
				.map((m) => ({ role: m.role, content: m.content }))
		: [];

	if (messages.length === 0) {
		messages.push({
			role: 'user',
			content: `Begin Section II of ${def.title}. Ask Question 1 of ${totalQs} directly.${buildOpeningPresentTenseReminder(def.unlockAfterUnitOrder)}`
		});
	}

	try {
		return await streamTutorResponse({
			system,
			messages,
			temperature: 0.35,
			maxOutputTokens: 360
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Examiner unavailable.';
		return json({ error: message }, { status: 503 });
	}
};
