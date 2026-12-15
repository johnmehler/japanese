import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { streamTutorResponse } from '$lib/server/aiModel';

interface AuditPayload {
	unitsMastered: number;
	totalUnits: number;
	currentUnitTitle: string;
	examAverage: number | null;
	examsPassed: number;
	totalExams: number;
	examSummary: string[];
	kanaKnown: number;
	kanaTotal: number;
	kanaAccuracy: number | null;
	vocabKnown: number;
	vocabTotal: number;
	vocabAccuracy: number | null;
	chronicMistakes: { label: string; expected: string; missCount: number; lastWrongInput: string }[];
}

export const POST: RequestHandler = async ({ request }) => {
	let body: AuditPayload;
	try {
		body = (await request.json()) as AuditPayload;
	} catch {
		return json({ error: 'Invalid JSON request.' }, { status: 400 });
	}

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

	const system = `You are a brutally honest, exacting Japanese language department chair writing a formal Academic Transcript Audit for a student who explicitly demanded ZERO flattery, ZERO softening, and pure clinical truth.

Write a tight, piercing 4-part report in plain English (under 180 words total) using these exact bold headers:
**Actual Standing:** (State bluntly where they truly stand — if they haven't passed exams or have low vocab/kana volume, say so plainly.)
**Biggest Bottleneck:** (Identify the #1 thing holding back real fluency based on their actual numbers.)
**Worst Repeat Habits:** (Call out their specific chronic mistakes by name if any exist; if none yet, call out lack of testing volume.)
**Next 48-Hour Prescription:** (Give 2–3 concrete, measurable drills/exams they must complete before moving forward.)

Rules:
- Never compliment, encourage, or use phrases like "great start", "good effort", "keep it up", or "you're doing well".
- Be surgical, objective, and demanding.`;

	const userSummary = `Student Record:
- Pathway units mastered: ${body.unitsMastered}/${body.totalUnits} (current: ${body.currentUnitTitle})
- Graded exams passed: ${body.examsPassed}/${body.totalExams} (average: ${body.examAverage !== null ? `${body.examAverage}%` : 'No exams taken'})
- Exam breakdown:
${examsText}
- Kana known: ${body.kanaKnown}/${body.kanaTotal} (accuracy: ${body.kanaAccuracy !== null ? `${body.kanaAccuracy}%` : 'untested'})
- Vocab known (N5+N4): ${body.vocabKnown}/${body.vocabTotal} (accuracy: ${body.vocabAccuracy !== null ? `${body.vocabAccuracy}%` : 'untested'})
- Chronic / repeat mistakes:
${chronicText}`;

	try {
		return await streamTutorResponse({
			system,
			messages: [{ role: 'user', content: userSummary }],
			temperature: 0.3,
			maxOutputTokens: 320
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : 'Audit unavailable.';
		return json({ error: message }, { status: 503 });
	}
};
