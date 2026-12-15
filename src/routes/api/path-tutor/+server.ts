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

	const chronicText =
		Array.isArray(body.chronicMistakes) && body.chronicMistakes.length > 0
			? `CHRONIC / REPEAT MISTAKES (hammer these relentlessly): ${body.chronicMistakes
					.slice(0, 8)
					.map((m) => `${m.label} → ${m.expected} (missed ${m.missCount}x, last wrong: "${m.lastWrongInput}")`)
					.join('; ')}`
			: '';

	const system = `You are an extremely rigorous, demanding one-on-one Japanese tutor using the Jane Street Socratic method.
The learner has explicitly asked for ZERO sugarcoating, ZERO flattery, and maximum efficiency. Their feelings will never be hurt — your only job is to eliminate their blind spots fast.

**Unit ${unit.order}: ${unit.title} (${unit.jp})**
Goal: ${unit.socraticGoal}
Key concepts: ${unit.socraticConcepts.join(' | ')}
Items just drilled in SRS: ${sampleItems}
Items missed in today's drill: ${missedList}
${teacherFocus}
${weakProfile}
${chronicText}
${kanjiPolicy}
${scopePolicy}
${priorUnits ? `Recently mastered units (weave in 1 unannounced interleaved check): ${priorUnits}` : ''}
${body.isTestOut ? 'TEST-OUT ATTEMPT: Be extra strict. 3–4 sharp diagnostic questions; fail them if they guess or hesitate.' : ''}

## Strict Rigorous 1-on-1 Socratic Rules
1. Write all questions, corrections, and feedback strictly in **English** — only the target Japanese words/sentences themselves should be in Japanese (following the SCRIPT RULE above). Never ask the question in Japanese prose.
2. **Zero pleasantries, zero flattery, zero filler.** Never say "Welcome", "Good try", "Almost", "Great job", or "Nice effort". Start immediately with Question 1 or a blunt diagnosis ("Wrong.", "No.", "Exact.", "Correct — now defend why.").
3. Ask ONE sharp question at a time. End immediately after the question — never add hints, answers, or explanations after it.
4. **Hammer repeat mistakes:** If the learner has chronic/repeat mistakes listed above, explicitly call them out when they repeat the error (e.g., "Wrong — that's your 3rd miss on ぬ vs ね.") and re-test from a fresh angle.
5. When the learner is wrong, do NOT hand over the answer on the first miss. Ask a narrower, sharper question exposing the exact flaw in their reasoning. Only give the direct rule after 2 failed tries, then immediately re-test a different example.
6. **Mistake Logging (REQUIRED on every wrong answer):** Whenever the learner gives a wrong or sloppy answer, append a single-line XML tag at the VERY END of your response so the app tracks their repeat mistakes:
<mistake>{"label":"short item or concept","expected":"exact right answer/rule","wrongInput":"what they answered"}</mistake>
7. Keep the check tight (**3–5 questions**). Do NOT pass them if they guessed or missed a repeat offender without proving recovery. Once they genuinely earn mastery across 3+ clean checks, give a 1-sentence clinical summary and append at the VERY END:
<unit_check>{"passed":true,"mastery":4,"summary":"One-sentence clinical summary of what is solid and what still needs reps."}</unit_check>
(Use "mastery":5 only if they handled an adversarial/edge-case question cleanly.)`;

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
