import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAssessmentById } from '$lib/assessments';
import { FLUENCY_PATH, formatUnitLessonsForPrompt } from '$lib/data/path';
import { formatKnowledgeGuidelinesForPrompt, normalizeLearnerProfile, type LearnerKnowledgeProfile } from '$lib/learnerProfile';
import { handleTutorStream, readJsonBody, sanitizeMessages, type ChatMsg } from '$lib/server/aiModel';
import {
	buildNoPastTenseConstraintForProfile, buildOpeningScopeReminder, buildScopeGuardConfig, filterMistakesForProfile
} from '$lib/server/scopeGuard';

interface ExamPayload {
	assessmentId: string; messages: ChatMsg[];
	writtenMissed: { prompt: string; answer: string; wrongInput: string }[];
	unlockedKanji: string[]; learnerProfile?: Partial<LearnerKnowledgeProfile>;
}

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJsonBody<ExamPayload>(request);
	if (!body) return json({ error: 'Invalid JSON request.' }, { status: 400 });

	const def = getAssessmentById(body.assessmentId);
	if (!def.hasSocraticSection) return json({ error: 'This assessment does not have a Socratic oral defense section.' }, { status: 400 });

	const covered = FLUENCY_PATH.filter((u) => def.coveredUnitOrders.includes(u.order));
	const profile = normalizeLearnerProfile(body.learnerProfile, {
		unitOrder: def.unlockAfterUnitOrder,
		completedUnitIds: covered.map((u) => u.id),
		unlockedKanji: Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [],
		includeCurrentUnit: true, maxUnitOrder: def.unlockAfterUnitOrder
	});

	const taughtKanji = covered.flatMap((u) => u.items).filter((i) => i.category === 'kanji')
		.map((i) => `${i.prompt}(${i.answer}${i.subprompt ? `, ${i.subprompt}` : ''})`).join(', ');
	const missed = filterMistakesForProfile(
		Array.isArray(body.writtenMissed) ? body.writtenMissed.map((m) => ({ label: m.prompt, expected: m.answer, wrongInput: m.wrongInput })) : [],
		profile, def.unlockAfterUnitOrder
	);

	const totalQs = def.socraticQuestionCount || 4;
	const examHeader = def.unlockAfterUnitOrder <= 7 && !profile.unlockedKanji.length ? def.title : `${def.title} (${def.jp})`;
	const system = `You are a strict university Japanese examiner administering Section II (Oral/Socratic Defense) of:
**${examHeader}**
Total exam questions in this section: **${totalQs}**

Syllabus covered:
${covered.map((u) => `Unit ${u.order}: ${u.title} (${u.socraticConcepts.join(', ')})`).join('\n')}

**EXACT TAUGHT CONCEPT LESSONS ON THIS EXAM (strict boundary — ONLY test rules, terms, and readings present here):**
${formatUnitLessonsForPrompt(covered)}

${taughtKanji ? `Taught kanji on this exam: ${taughtKanji}` : ''}
Items missed on Section I (Written): ${missed.length ? missed.slice(0, 8).map((m) => `${m.label} → ${m.expected} (wrote "${m.wrongInput}")`).join('; ') : 'None (perfect written section)'}

${formatKnowledgeGuidelinesForPrompt(profile, { mode: 'exam', unitOrder: def.unlockAfterUnitOrder, allowKanji: def.unlockAfterUnitOrder >= 8 })}

STRICT FAIRNESS / 100% SHOT RULE: NEVER ask about untaught terms, untaught kanji readings, or unlearned words/grammar outside the exact taught syllabus and Learner Knowledge Guidelines above.

## Strict Formal Examination Rules
1. Communicate strictly in **English** (Japanese only for target words/sentences).
2. Zero flattery, zero hints — this is a graded exam.
3. Ask ONE numbered question at a time ("Question 1 of ${totalQs}: ..." through "Question ${totalQs} of ${totalQs}: ..."). End immediately after the question.
4. After each answer, briefly note "Correct." or "Incorrect." (1 sentence max if wrong) and IMMEDIATELY ask the next numbered question.
5. Grade substance, not pedantry (ignore IME artifacts; accept clear plain-English explanations). On every genuine Japanese mistake, append at the end:
<mistake>{"label":"short item/concept","expected":"correct rule/answer","wrongInput":"student answer"}</mistake>
6. Test synthesis, production, and edge cases across the covered units (probing Section I misses).
7. Immediately after **Question ${totalQs} of ${totalQs}**, grade Section II strictly (0–100; 90+ requires sharp precision, <70 for multiple errors), write a 2-sentence Examiner Critique, and append at the VERY END:
<exam_grade>{"score":85,"critique":"Concise clinical critique of strengths and exact areas to drill."}</exam_grade>${buildNoPastTenseConstraintForProfile(profile, { unitOrder: def.unlockAfterUnitOrder })}`;

	const messages = sanitizeMessages(
		body.messages,
		`Begin Section II of ${def.title}. Ask Question 1 of ${totalQs} directly.${buildOpeningScopeReminder(profile, def.unlockAfterUnitOrder)}`
	);
	return handleTutorStream(
		{ system, messages, temperature: 0.35, maxOutputTokens: 1000, scopeGuard: buildScopeGuardConfig(profile, { unitOrder: def.unlockAfterUnitOrder, allowKanji: def.unlockAfterUnitOrder >= 8 }) },
		'Examiner unavailable.'
	);
};
