import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { handleTutorStream, readJsonBody } from '$lib/server/aiModel';

interface AuditPayload {
	unitsMastered?: number; totalUnits?: number; currentUnitTitle?: string;
	examAverage?: number | null; examsPassed?: number; totalExams?: number; examSummary?: string[];
	kanaKnown?: number; kanaTotal?: number; kanaAccuracy?: number | null;
	vocabKnown?: number; vocabTotal?: number; vocabAccuracy?: number | null;
	chronicMistakes?: { label: string; expected: string; missCount: number; lastWrongInput: string }[];
}

export const POST: RequestHandler = async ({ request }) => {
	const b = await readJsonBody<AuditPayload>(request);
	if (!b) return json({ error: 'Invalid JSON request.' }, { status: 400 });

	const num = (v: number | undefined, d: number) => (typeof v === 'number' ? v : d);
	const pct = (v: number | null | undefined, fb: string) => (typeof v === 'number' ? `${v}%` : fb);
	const unitsMastered = num(b.unitsMastered, 0);
	const phaseNote = unitsMastered < 5
		? '\n- Curriculum context: Still in Units 1–5 Kana Phase (vocab begins Unit 6, Quiz 1 unlocks after Unit 3). Evaluate fairly on Kana & Path — do NOT scold for 0 vocab yet.'
		: '';

	const system = `You are a brutally honest, exacting Japanese department chair writing a formal Academic Transcript Audit with ZERO flattery or softening.

Write a tight 4-part report in plain English (under 180 words) using these exact bold headers:
**Actual Standing:** (Bluntly state where they stand given their curriculum phase and numbers.)
**Biggest Bottleneck:** (#1 factor holding back fluency.)
**Worst Repeat Habits:** (Name specific chronic mistakes, or call out low testing volume.)
**Next 48-Hour Prescription:** (2–3 concrete measurable drills/exams.)

Never compliment or encourage. Be surgical, objective, and demanding.${phaseNote}`;

	const userSummary = `Student Record:
- Pathway units mastered: ${unitsMastered}/${num(b.totalUnits, 12)} (current: ${b.currentUnitTitle || 'Unit 1'})
- Graded exams passed: ${num(b.examsPassed, 0)}/${num(b.totalExams, 6)} (average: ${pct(b.examAverage, 'No exams taken yet')})
- Exam breakdown:\n${b.examSummary?.length ? b.examSummary.join('\n') : 'No graded quizzes or exams taken yet.'}
- Kana known: ${num(b.kanaKnown, 0)}/${num(b.kanaTotal, 150)} (accuracy: ${pct(b.kanaAccuracy, 'untested')})
- Vocab known: ${num(b.vocabKnown, 0)}/${num(b.vocabTotal, 716)} (accuracy: ${pct(b.vocabAccuracy, 'untested')})
- Chronic mistakes:\n${b.chronicMistakes?.length ? b.chronicMistakes.slice(0, 12).map((m) => `${m.label} → ${m.expected} (missed ${m.missCount}x; last wrong: "${m.lastWrongInput}")`).join('\n') : 'None recorded yet.'}`;

	return handleTutorStream({ system, messages: [{ role: 'user', content: userSummary }], temperature: 0.3, maxOutputTokens: 800 }, 'Audit unavailable.');
};
