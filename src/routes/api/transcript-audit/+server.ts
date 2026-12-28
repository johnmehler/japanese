import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { streamTutorResponse } from '$lib/server/aiModel';

interface AuditPayload {
	unitsMastered?: number;
	totalUnits?: number;
	currentUnitTitle?: string;
	examAverage?: number | null;
	examsPassed?: number;
	totalExams?: number;
	examSummary?: string[];
	kanaKnown?: number;
	kanaTotal?: number;
	kanaAccuracy?: number | null;
	vocabKnown?: number;
	vocabTotal?: number;
	vocabAccuracy?: number | null;
	chronicMistakes?: { label: string; expected: string; missCount: number; lastWrongInput: string }[];
}

export const POST: RequestHandler = async ({ request }) => {
	let body: AuditPayload;
	try {
		body = (await request.json()) as AuditPayload;
	} catch {
		return json({ error: 'Invalid JSON request.' }, { status: 400 });
	}

	const unitsMastered = typeof body.unitsMastered === 'number' ? body.unitsMastered : 0;
	const totalUnits = typeof body.totalUnits === 'number' ? body.totalUnits : 12;
	const examsPassed = typeof body.examsPassed === 'number' ? body.examsPassed : 0;
	const totalExams = typeof body.totalExams === 'number' ? body.totalExams : 6;
	const kanaKnown = typeof body.kanaKnown === 'number' ? body.kanaKnown : 0;
	const kanaTotal = typeof body.kanaTotal === 'number' ? body.kanaTotal : 150;
	const vocabKnown = typeof body.vocabKnown === 'number' ? body.vocabKnown : 0;
	const vocabTotal = typeof body.vocabTotal === 'number' ? body.vocabTotal : 716;
	const examAvgStr = typeof body.examAverage === 'number' ? `${body.examAverage}%` : 'No exams taken yet';
	const kanaAccStr = typeof body.kanaAccuracy === 'number' ? `${body.kanaAccuracy}%` : 'untested';
	const vocabAccStr = typeof body.vocabAccuracy === 'number' ? `${body.vocabAccuracy}%` : 'untested';
	const isKanaPhase = unitsMastered < 5;

	const chronicText =
		Array.isArray(body.chronicMistakes) && body.chronicMistakes.length > 0
			? body.chronicMistakes
					.slice(0, 12)
					.map((m) => `${m.label} → ${m.expected} (missed ${m.missCount}x; last wrong: "${m.lastWrongInput}")`)
					.join('\n')
			: 'None recorded yet.';

	const examsText =
		Array.isArray(body.examSummary) && body.examSummary.length > 0
			? body.examSummary.join('\n')
			: 'No graded quizzes or exams taken yet.';

	const phaseNote = isKanaPhase
		? '\n- Curriculum context: This student is still in the Units 1–5 Kana Phase (vocabulary begins in Unit 6 and Quiz 1 unlocks after Unit 3). Evaluate them fairly on Kana mastery & Path progress — do NOT scold them for having 0 vocabulary yet.'
		: '';

	const system = `You are a brutally honest, exacting Japanese language department chair writing a formal Academic Transcript Audit for a student who explicitly demanded ZERO flattery, ZERO softening, and pure clinical truth.

Write a tight, piercing 4-part report in plain English (under 180 words total) using these exact bold headers:
**Actual Standing:** (State bluntly where they truly stand based on their current curriculum phase and real numbers.)
**Biggest Bottleneck:** (Identify the #1 thing holding back real fluency based on their actual numbers.)
**Worst Repeat Habits:** (Call out their specific chronic mistakes by name if any exist; if none yet, call out lack of testing volume.)
**Next 48-Hour Prescription:** (Give 2–3 concrete, measurable drills/exams they must complete before moving forward.)

Rules:
- Never compliment, encourage, or use phrases like "great start", "good effort", "keep it up", or "you're doing well".
- Be surgical, objective, and demanding.${phaseNote}`;

	const userSummary = `Student Record:
- Pathway units mastered: ${unitsMastered}/${totalUnits} (current: ${body.currentUnitTitle || 'Unit 1'})
- Graded exams passed: ${examsPassed}/${totalExams} (average: ${examAvgStr})
- Exam breakdown:
${examsText}
- Kana known: ${kanaKnown}/${kanaTotal} (accuracy: ${kanaAccStr})
- Vocab known: ${vocabKnown}/${vocabTotal} (accuracy: ${vocabAccStr})
- Chronic / repeat mistakes:
${chronicText}`;

	try {
		return await streamTutorResponse({
			system,
			messages: [{ role: 'user', content: userSummary }],
			temperature: 0.3,
			maxOutputTokens: 800
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Audit unavailable.';
		return json({ error: message }, { status: 503 });
	}
};
