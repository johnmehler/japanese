import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAssessmentById } from '$lib/assessments';
import { FLUENCY_PATH, formatUnitLessonsForPrompt } from '$lib/data/path';
import {
	formatKnowledgeGuidelinesForPrompt,
	normalizeLearnerProfile,
	type LearnerKnowledgeProfile
} from '$lib/learnerProfile';
import { streamTutorResponse } from '$lib/server/aiModel';
import {
	buildNoPastTenseConstraintForProfile,
	buildOpeningScopeReminder,
	buildScopeGuardConfig,
	filterMistakesForProfile
} from '$lib/server/scopeGuard';

interface ExamPayload {
	assessmentId: string;
	messages: { role: 'user' | 'assistant'; content: string }[];
	writtenMissed: { prompt: string; answer: string; wrongInput: string }[];
	unlockedKanji: string[];
	learnerProfile?: Partial<LearnerKnowledgeProfile>;
}

export const POST: RequestHandler = async ({ request }) => {
	let body: ExamPayload;
	try {
		body = (await request.json()) as ExamPayload;
	} catch {
		return json({ error: 'Invalid JSON request.' }, { status: 400 });
	}

	const def = getAssessmentById(body.assessmentId);
	if (!def.hasSocraticSection) {
		return json({ error: 'This assessment does not have a Socratic oral defense section.' }, { status: 400 });
	}
	const coveredUnitObjs = FLUENCY_PATH.filter((u) => def.coveredUnitOrders.includes(u.order));
	const coveredUnits = coveredUnitObjs
		.map((u) => `Unit ${u.order}: ${u.title} (${u.socraticConcepts.join(', ')})`)
		.join('\n');

	const profile = normalizeLearnerProfile(body.learnerProfile, {
		unitOrder: def.unlockAfterUnitOrder,
		completedUnitIds: coveredUnitObjs.map((u) => u.id),
		unlockedKanji: Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [],
		includeCurrentUnit: true,
		maxUnitOrder: def.unlockAfterUnitOrder
	});

	const taughtLessonsText = formatUnitLessonsForPrompt(coveredUnitObjs);

	const taughtKanji = coveredUnitObjs
		.flatMap((u) => u.items)
		.filter((it) => it.category === 'kanji')
		.map((it) => `${it.prompt}(${it.answer}${it.subprompt ? `, ${it.subprompt}` : ''})`)
		.join(', ');

	const scopedWrittenMissed = filterMistakesForProfile(
		Array.isArray(body.writtenMissed)
			? body.writtenMissed.map((m) => ({
					label: m.prompt,
					expected: m.answer,
					wrongInput: m.wrongInput
				}))
			: [],
		profile,
		def.unlockAfterUnitOrder
	);

	const missedText =
		scopedWrittenMissed.length > 0
			? scopedWrittenMissed
					.slice(0, 8)
					.map((m) => `${m.label} → ${m.expected} (wrote "${m.wrongInput}")`)
					.join('; ')
			: 'None (perfect written section)';

	const guidelinesBlock = formatKnowledgeGuidelinesForPrompt(profile, {
		mode: 'exam',
		unitOrder: def.unlockAfterUnitOrder,
		allowKanji: def.unlockAfterUnitOrder >= 8
	});
	const hardConstraintBlock = buildNoPastTenseConstraintForProfile(profile, {
		unitOrder: def.unlockAfterUnitOrder
	});
	const scopeGuard = buildScopeGuardConfig(profile, {
		unitOrder: def.unlockAfterUnitOrder,
		allowKanji: def.unlockAfterUnitOrder >= 8
	});

	const examHeader =
		def.unlockAfterUnitOrder <= 7 && profile.unlockedKanji.length === 0
			? def.title
			: `${def.title} (${def.jp})`;

	const totalQs = def.socraticQuestionCount || 4;

	const system = `You are a strict university Japanese examiner administering Section II (Oral/Socratic Defense) of:
**${examHeader}**
Total exam questions in this section: **${totalQs}**

Syllabus covered:
${coveredUnits}

**EXACT TAUGHT CONCEPT LESSONS ON THIS EXAM (strict boundary — ONLY test rules, terms, and readings present here):**
${taughtLessonsText}

${taughtKanji ? `Taught kanji on this exam: ${taughtKanji}` : ''}
Items missed on Section I (Written): ${missedText}

${guidelinesBlock}

STRICT FAIRNESS / 100% SHOT RULE: A student who mastered every Taught Concept Lesson and drilled item in the covered units above MUST have a fair shot at scoring 100%. NEVER ask about untaught terms, untaught kanji readings, or unlearned words/grammar outside the exact taught syllabus and Learner Knowledge Guidelines above.

## Strict Formal Examination Rules
1. Communicate strictly in **English** (Japanese only for target words/sentences).
2. Zero flattery, zero softening, zero hints. This is a graded exam — do NOT coach the student to the answer.
3. Ask ONE numbered question at a time ("Question 1 of ${totalQs}: ...", "Question 2 of ${totalQs}: ..."). End immediately after the question.
4. After the student answers a question, briefly note "Correct." or "Incorrect." (1 sentence max on why if wrong — no lecturing) and IMMEDIATELY ask the next numbered question.
5. Grade **substance, not pedantry**: be strict on real Japanese errors (particles, verb forms, readings, meanings), accept clear plain-English conceptual explanations without demanding textbook jargon, and ignore minor keyboard/IME artifacts. On every genuine Japanese mistake, append a single-line mistake tag at the end:
<mistake>{"label":"short item/concept","expected":"correct rule/answer","wrongInput":"student answer"}</mistake>
6. Test synthesis, production, and edge cases across the covered units (and probe anything they missed in Section I).
7. Immediately after the student answers **Question ${totalQs} of ${totalQs}**, grade their overall Section II performance strictly on a 0–100 scale (be demanding: 90+ requires sharp precision, <70 if multiple errors), state a concise 2-sentence Examiner Critique, and append this EXACT single-line XML tag at the VERY END:
<exam_grade>{"score":85,"critique":"Concise clinical critique of strengths and exact areas to drill."}</exam_grade>${hardConstraintBlock}`;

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
			content: `Begin Section II of ${def.title}. Ask Question 1 of ${totalQs} directly.${buildOpeningScopeReminder(profile, def.unlockAfterUnitOrder)}`
		});
	}

	try {
		return await streamTutorResponse({
			system,
			messages,
			temperature: 0.35,
			maxOutputTokens: 1000,
			scopeGuard
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Examiner unavailable.';
		return json({ error: message }, { status: 503 });
	}
};
