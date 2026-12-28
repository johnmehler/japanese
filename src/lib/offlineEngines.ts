import { getAssessmentById } from '$lib/assessments';
import { FLUENCY_PATH } from '$lib/data/path';
import type { AuditPayload, ExamPayload, VocabSentencePayload } from '$lib/tutorPrompts';

export interface OfflineExamQuestion {
	q: string;
	explain: string;
	accept: RegExp[];
	unitOrder: number;
}

export function buildOfflineExamBank(assessmentId: string): OfflineExamQuestion[] {
	const def = getAssessmentById(assessmentId);
	const totalQs = Math.max(1, def.socraticQuestionCount || 4);
	const covered = FLUENCY_PATH.filter((u) => def.coveredUnitOrders.includes(u.order)).reverse();
	const out: OfflineExamQuestion[] = [];
	for (const u of covered) {
		for (const oq of u.offlineQuestions) {
			out.push({ q: oq.q, explain: oq.explain, accept: oq.accept, unitOrder: u.order });
			if (out.length >= totalQs) return out;
		}
	}
	return out.slice(0, totalQs);
}

/**
 * Stateless turn evaluator for Offline Section II Oral Defense.
 * Returns text compatible with the live `/api/exam` stream format (including `<exam_grade>`).
 */
export function runOfflineExamTurn(payload: ExamPayload): string {
	const bank = buildOfflineExamBank(payload.assessmentId);
	const totalQs = bank.length;
	const userReplies = payload.messages.filter((m) => m.role === 'user').map((m) => m.content.trim());

	if (userReplies.length === 0) {
		return `[Offline Examiner] Question 1 of ${totalQs}: ${bank[0].q}`;
	}

	let correctCount = 0;
	for (let i = 0; i < Math.min(userReplies.length, totalQs); i++) {
		if (bank[i].accept.some((re) => re.test(userReplies[i]))) correctCount++;
	}

	const prevIdx = userReplies.length - 1;
	const prevQ = bank[prevIdx];
	const prevAns = userReplies[prevIdx] ?? '';
	const prevOk = prevQ ? prevQ.accept.some((re) => re.test(prevAns)) : false;

	const feedback = prevOk
		? 'Correct.'
		: `Incorrect. ${prevQ?.explain ?? ''}`;
	const mistakeTag = !prevOk && prevQ
		? `\n<mistake>${JSON.stringify({ label: `Unit ${prevQ.unitOrder} Oral Q${prevIdx + 1}`, expected: prevQ.explain.slice(0, 110), wrongInput: prevAns.slice(0, 80) })}</mistake>`
		: '';

	if (userReplies.length < totalQs) {
		const nextIdx = userReplies.length;
		return `${feedback}\n\nQuestion ${nextIdx + 1} of ${totalQs}: ${bank[nextIdx].q}${mistakeTag}`;
	}

	const score = Math.round((correctCount / Math.max(1, totalQs)) * 100);
	const critique = score >= 85
		? `Solid offline defense (${correctCount}/${totalQs} sharp responses). Keep interleaving spaced reviews to lock retention.`
		: `Answered ${correctCount}/${totalQs} oral defense checks cleanly. Review the missed Unit concepts above before retaking.`;

	return `${feedback}\n\nExaminer Critique: ${critique}${mistakeTag}\n<exam_grade>${JSON.stringify({ score, critique })}</exam_grade>`;
}

/**
 * Stateless 4-prompt offline sentence coach for Vocab Stage 4.
 * Returns text compatible with `/api/vocab-sentence` (including `<vocab_check>` and `<mistake>`).
 */
export function runOfflineVocabSentenceTurn(payload: VocabSentencePayload): string {
	const prioritized = [
		...payload.missedWords,
		...payload.targetWords.filter((w) => !payload.missedWords.some((m) => m.kana === w.kana))
	];
	const words = prioritized.length ? prioritized : payload.targetWords;
	if (!words.length) {
		return `All words reviewed cleanly.\n<vocab_check>{"passed":true,"summary":"Completed offline sentence review."}</vocab_check>`;
	}

	const pick = (i: number) => words[i % words.length];
	const prompts = [
		{ word: pick(0), text: `Prompt 1 of 4: Write a short Japanese sentence (kana or romaji) using **${pick(0).kana}** ("${pick(0).meaning}").` },
		{ word: pick(1), text: `Prompt 2 of 4: Build a polite Japanese phrase or sentence with **${pick(1).kana}** ("${pick(1).meaning}").` },
		{ word: pick(2), text: `Prompt 3 of 4: Use **${pick(2).kana}** ("${pick(2).meaning}") in a natural sentence with a particle (は / を / に / で).` },
		{ word: pick(3), text: `Prompt 4 of 4: Final production — combine **${pick(3).kana}** ("${pick(3).meaning}") with another word from this list (e.g. **${pick(0).kana}**).` }
	];

	const userReplies = payload.messages.filter((m) => m.role === 'user').map((m) => m.content.trim());
	if (userReplies.length === 0) {
		return `[Offline Sentence Coach] ${prompts[0].text}`;
	}

	const prevIdx = userReplies.length - 1;
	const prevTarget = prompts[Math.min(prevIdx, prompts.length - 1)].word;
	const ans = userReplies[prevIdx] ?? '';
	const norm = ans.toLowerCase();
	const usedWord = ans.includes(prevTarget.kana) || (prevTarget.word && ans.includes(prevTarget.word));
	const hasStructure = ans.length >= prevTarget.kana.length + 2 || /は|が|を|に|で|へ|と|の|です|ます|だ|ない/.test(ans) || norm.split(/\s+/).length >= 2;
	const ok = usedWord && hasStructure;

	const feedback = ok
		? `Good — you used **${prevTarget.kana}** (${prevTarget.meaning}) in context.`
		: usedWord
			? `You included **${prevTarget.kana}**, but expand it into a full phrase with a particle or ending (e.g. です / ます).`
			: `Missing target word **${prevTarget.kana}** (${prevTarget.meaning}). Logged for SM-2 follow-up.`;

	const mistakeTag = !ok
		? `\n<mistake>${JSON.stringify({ label: prevTarget.kana, expected: `Sentence using ${prevTarget.kana} (${prevTarget.meaning})`, wrongInput: ans.slice(0, 80) })}</mistake>`
		: '';

	if (userReplies.length < 4) {
		return `${feedback}\n\n${prompts[userReplies.length].text}${mistakeTag}`;
	}

	const summary = `Completed 4-prompt offline sentence production for ${payload.setLabel}.`;
	return `${feedback}\n\n${summary}${mistakeTag}\n<vocab_check>${JSON.stringify({ passed: true, summary })}</vocab_check>`;
}

/**
 * Deterministic 4-part Department Chair audit matching `/api/transcript-audit` verbatim structure.
 */
export function runOfflineTranscriptAudit(b: AuditPayload): string {
	const unitsMastered = b.unitsMastered ?? 0;
	const totalUnits = b.totalUnits ?? 12;
	const examsPassed = b.examsPassed ?? 0;
	const totalExams = b.totalExams ?? 6;
	const kanaKnown = b.kanaKnown ?? 0;
	const kanaTotal = b.kanaTotal ?? 150;
	const vocabKnown = b.vocabKnown ?? 0;
	const vocabTotal = b.vocabTotal ?? 716;
	const chronic = (b.chronicMistakes ?? []).filter((m) => m.missCount >= 2);
	const inKanaPhase = unitsMastered < 5;

	const standing = examsPassed === 0
		? `Unproven academic record at ${unitsMastered}/${totalUnits} units mastered (${b.currentUnitTitle || 'Unit 1'}) with 0/${totalExams} graded exams passed.`
		: (b.examAverage ?? 0) < 80
			? `Below mastery bar: ${examsPassed}/${totalExams} exams passed with a ${b.examAverage}% average across ${unitsMastered}/${totalUnits} mastered units.`
			: `Active progress: ${unitsMastered}/${totalUnits} units mastered, ${examsPassed}/${totalExams} exams passed (${b.examAverage}% avg), ${kanaKnown}/${kanaTotal} kana and ${vocabKnown}/${vocabTotal} vocab locked.`;

	const bottleneck = inKanaPhase
		? `Kana recognition velocity (${kanaKnown}/${kanaTotal} known${b.kanaAccuracy != null ? ` at ${b.kanaAccuracy}% accuracy` : ''}). Do not jump ahead to grammar until reading is automatic.`
		: vocabKnown < 150
			? `Vocabulary volume (${vocabKnown}/${vocabTotal} known). Grammar patterns stall without high-frequency N5 word recall.`
			: examsPassed < Math.min(totalExams, Math.floor(unitsMastered / 2))
				? `Unverified retention — graded exam checkpoints are lagging behind unit progression.`
				: `Long-tail error elimination (${chronic.length} repeat offenders reducing exam consistency).`;

	const habits = chronic.length > 0
		? chronic.slice(0, 4).map((m) => `\`${m.label}\` → ${m.expected} (missed ${m.missCount}×)`).join('; ') + '.'
		: examsPassed === 0
			? 'Insufficient formal testing volume to expose blind spots under zero-hint exam conditions.'
			: 'No severe repeat offenders logged right now; watch for decay on older SM-2 intervals.';

	const prescription = inKanaPhase
		? `1) Clear all due SM-2 kana reviews daily and push Kana mastery past ${Math.min(kanaTotal, kanaKnown + 25)}/${kanaTotal}. 2) Finish ${b.currentUnitTitle || 'your current unit'} and sit Quiz 1 once Unit 3 is mastered.`
		: `1) Eliminate your top ${Math.max(3, Math.min(8, chronic.length || 5))} weak/due items before adding new units. 2) Complete 2 N5 Vocab sets through Stage 3 Active Recall. 3) Sit or retake your next due graded checkpoint in Exam Room.`;

	return [
		`**Actual Standing:** ${standing}`,
		`**Biggest Bottleneck:** ${bottleneck}`,
		`**Worst Repeat Habits:** ${habits}`,
		`**Next 48-Hour Prescription:** ${prescription}`
	].join('\n\n');
}
