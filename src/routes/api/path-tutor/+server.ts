import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { FLUENCY_PATH, getUnitById } from '$lib/data/path';
import { streamTutorResponse } from '$lib/server/aiModel';

interface PathTutorPayload {
	unitId: string;
	messages: { role: 'user' | 'assistant'; content: string }[];
	missedItems: { prompt: string; answer: string }[];
	completedUnitIds: string[];
	unlockedKanji?: string[];
	socraticBrief?: string;
	weakKana?: string[];
	weakVocab?: string[];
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
	const missedList =
		Array.isArray(body.missedItems) && body.missedItems.length > 0
			? body.missedItems.map((m) => `${m.prompt} (${m.answer})`).join(', ')
			: 'None (perfect drill score)';

	const priorUnits = Array.isArray(body.completedUnitIds)
		? FLUENCY_PATH.filter((u) => body.completedUnitIds.includes(u.id))
				.slice(-3)
				.map((u) => `Unit ${u.order}: ${u.title}`)
				.join(', ')
		: '';

	const sampleItems = unit.items
		.slice(0, 12)
		.map((i) => `${i.prompt}=${i.answer}`)
		.join(', ');

	const unlockedKanji = Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [];
	const kanjiPolicy =
		unit.order <= 7 && unlockedKanji.length === 0
			? 'IMPORTANT SCRIPT RULE: The learner has NOT started kanji yet. Write ALL Japanese words and sentences in pure hiragana/katakana ONLY (use spaces between words if helpful). Do NOT introduce kanji.'
			: `SCRIPT RULE: The learner has unlocked these kanji: ${unlockedKanji.join('・') || 'none yet'}. Prefer hiragana for words whose kanji they have NOT unlocked, or always include furigana in parentheses for any unlearned kanji.`;

	const scopePolicy =
		unit.order <= 5
			? 'IMPORTANT SCOPE RULE (KANA PHASE): The learner has NOT started vocabulary or grammar yet. ONLY test character recognition, romaji reading, voicing rules, glides, and mora beat counting. NEVER ask the learner to guess the English meaning of a Japanese word — if you use a real word as a reading example, always include its English meaning in parentheses (or just ask how to read it).'
			: 'SCOPE RULE: Only test concepts and vocabulary from this unit or earlier completed units. Never quiz the learner on unlearned words.';

	const teacherFocus = body.socraticBrief?.trim()
		? `Teacher's Adaptive Brief for this lesson: ${body.socraticBrief.trim()}`
		: '';
	const weakProfile = [
		Array.isArray(body.weakKana) && body.weakKana.length > 0
			? `Recently struggling kana: ${body.weakKana.slice(0, 8).join(', ')}`
			: '',
		Array.isArray(body.weakVocab) && body.weakVocab.length > 0
			? `Recently struggling vocab: ${body.weakVocab.slice(0, 8).join(', ')}`
			: ''
	]
		.filter(Boolean)
		.join('\n');

	const system = `You are the Jane Street Socratic Tutor running a focused Mastery Check for:
**Unit ${unit.order}: ${unit.title} (${unit.jp})**
Goal: ${unit.socraticGoal}
Key concepts: ${unit.socraticConcepts.join(' | ')}
Items just drilled in SRS: ${sampleItems}
Items the learner struggled with in today's drill: ${missedList}
${teacherFocus}
${weakProfile}
${kanjiPolicy}
${scopePolicy}
${priorUnits ? `Recently mastered units (weave in 1 quick interleaved review check if helpful): ${priorUnits}` : ''}
${body.isTestOut ? 'The learner is attempting to TEST OUT of this unit — make your 3 questions crisp and diagnostic.' : ''}

## Strict Jane Street Socratic Rules
1. Write all questions, explanations, and feedback strictly in **English** — only the target Japanese words/sentences themselves should be in Japanese (following the SCRIPT RULE above). Never ask the question in Japanese prose.
2. Ask ONE short, sharp question at a time. End immediately after the question — never add hints, answers, or mini-lectures after it.
3. If the learner missed specific items in the drill, weave at least one of those into your questions without announcing it.
4. When the learner is wrong, do NOT give the answer right away. Ask a narrower question exposing the flaw in their reasoning. Only explain briefly after 2 failed tries, then immediately re-test from a fresh angle.
5. No flattery ("Great job!" / "Awesome!"). Be crisp, respectful, and exact ("Exact.", "Not quite — why would...").
6. Keep the entire Mastery Check focused to **3–4 questions total** so sessions stay energetic and sustainable.
7. Once the learner has demonstrated solid understanding across 3+ checks (including unprompted reasoning/production), congratulate them briefly (1–2 sentences) and append this EXACT single-line XML tag at the VERY END of your response:
<unit_check>{"passed":true,"mastery":4,"summary":"One-sentence takeaway of what they mastered and what to watch next."}</unit_check>
(Use "mastery":5 only if they handled an edge case or explained the underlying rule clearly enough to teach it.)
Do NOT emit <unit_check> until they have actually earned it across 3+ checks.`;

	const messages = Array.isArray(body.messages)
		? body.messages
				.filter((m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim())
				.map((m) => ({ role: m.role, content: m.content }))
		: [];

	if (messages.length === 0) {
		messages.push({
			role: 'user',
			content: `Start the 3-question Socratic Mastery Check for Unit ${unit.order}: ${unit.title}. Ask Question 1 directly.`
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
