import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { FLUENCY_PATH, formatUnitLessonsForPrompt, getUnitById } from '$lib/data/path';
import { formatKnowledgeGuidelinesForPrompt, normalizeLearnerProfile, type LearnerKnowledgeProfile } from '$lib/learnerProfile';
import { handleTutorStream, readJsonBody, sanitizeMessages, type ChatMsg } from '$lib/server/aiModel';
import {
	buildNoPastTenseConstraintForProfile, buildOpeningScopeReminder, buildScopeGuardConfig,
	filterMistakesForProfile, sanitizeSocraticBriefForProfile
} from '$lib/server/scopeGuard';

interface PathTutorPayload {
	unitId: string; messages: ChatMsg[]; missedItems: { prompt: string; answer: string }[];
	completedUnitIds: string[]; unlockedKanji?: string[]; socraticBrief?: string;
	weakKana?: string[]; weakVocab?: string[];
	chronicMistakes?: { label: string; expected: string; missCount: number; lastWrongInput: string }[];
	isTestOut?: boolean; learnerProfile?: Partial<LearnerKnowledgeProfile>;
}

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJsonBody<PathTutorPayload>(request);
	if (!body) return json({ error: 'Invalid JSON request.' }, { status: 400 });

	const unit = getUnitById(body.unitId);
	const profile = normalizeLearnerProfile(body.learnerProfile, {
		unitOrder: unit.order,
		completedUnitIds: Array.isArray(body.completedUnitIds) ? body.completedUnitIds : [],
		unlockedKanji: Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [],
		includeCurrentUnit: true, maxUnitOrder: unit.order
	});

	const scopedMissed = filterMistakesForProfile(
		Array.isArray(body.missedItems) ? body.missedItems.map((m) => ({ label: m.prompt, expected: m.answer })) : [],
		profile, unit.order
	);
	const priorUnitObjs = FLUENCY_PATH.filter((u) => profile.completedUnitIds.includes(u.id) && u.order < unit.order);
	const taughtKanji = FLUENCY_PATH.filter((u) => u.order <= unit.order)
		.flatMap((u) => u.items).filter((i) => i.category === 'kanji')
		.map((i) => `${i.prompt}(${i.answer}${i.subprompt ? `, ${i.subprompt}` : ''})`).join(', ');
	const safeBrief = sanitizeSocraticBriefForProfile(body.socraticBrief, profile, { unitOrder: unit.order, allowKanji: unit.order >= 8 });
	const weakProfile = [
		Array.isArray(body.weakKana) && body.weakKana.length ? `Recently struggling kana: ${body.weakKana.slice(0, 8).join(', ')}` : '',
		unit.order >= 6 && Array.isArray(body.weakVocab) && body.weakVocab.length ? `Recently struggling vocab: ${body.weakVocab.slice(0, 8).join(', ')}` : ''
	].filter(Boolean).join('\n');
	const chronic = filterMistakesForProfile(body.chronicMistakes, profile, unit.order);

	const unitHeader = unit.order <= 7 && !profile.unlockedKanji.length ? `Unit ${unit.order}: ${unit.title}` : `Unit ${unit.order}: ${unit.title} (${unit.jp})`;
	const system = `You are a direct, high-standards one-on-one Japanese tutor using the Jane Street Socratic method. Zero coddling or flattery, high momentum toward fluency — sharp on real Japanese errors, never pedantic or scolding.

**${unitHeader}**
Goal: ${unit.socraticGoal}
Key concepts: ${unit.socraticConcepts.join(' | ')}

**EXACT CONCEPT LESSONS TAUGHT IN THIS UNIT (your ONLY authorized source for rules & terms):**
${formatUnitLessonsForPrompt([unit])}

**Prior Completed Unit Lessons:**
${priorUnitObjs.length ? priorUnitObjs.map((u) => `Unit ${u.order} (${u.title}): ${u.lessons.map((l) => l.title).join(', ')}`).join('\n') : 'None yet (first unit)'}

Items just drilled in SRS: ${unit.items.map((i) => `${i.prompt}=${i.answer}`).join(', ')}
${taughtKanji ? `Taught kanji up to Unit ${unit.order}: ${taughtKanji}` : ''}
Items missed in today's drill: ${scopedMissed.length ? scopedMissed.map((m) => `${m.label} (${m.expected})`).join(', ') : 'None (perfect drill score)'}
${safeBrief ? `Teacher's Adaptive Brief for this lesson: ${safeBrief}` : ''}
${weakProfile}
${chronic.length ? `CHRONIC / REPEAT MISTAKES (hammer these relentlessly): ${chronic.slice(0, 8).map((m) => `${m.label} → ${m.expected} (missed ${m.missCount}x, last wrong: "${m.lastWrongInput}")`).join('; ')}` : ''}

${formatKnowledgeGuidelinesForPrompt(profile, { mode: 'path-check', unitOrder: unit.order, allowKanji: unit.order >= 8 })}

STRICT FAIRNESS / 100% SHOT RULE: Only test what is explicitly covered in the Taught Concept Lessons, drilled items, and completed prior units above — never untaught jargon, tenses, readings, or unlearned words.
${priorUnitObjs.length ? `Recently mastered units (at most 1 interleaved check from completed units ONLY): ${priorUnitObjs.slice(-3).map((u) => `Unit ${u.order}: ${u.title}`).join(', ')}` : ''}
${body.isTestOut ? 'TEST-OUT ATTEMPT: Be thorough across 3–4 diagnostic questions; only pass if they genuinely know the material.' : ''}

## Productive Socratic Rules
1. Write questions/feedback in **English** (target Japanese words/sentences in Japanese).
2. Direct, calm, zero-flattery tone — no cheerleading or harsh scolding.
3. Grade substance, not pedantry: strict on real Japanese errors; accept clear plain-English explanations; ignore IME/typing glitches (e.g. stray Latin \`n\`, romaji).
4. Ask **ONE** focused question at a time and end immediately after it (no hints/answers).
5. Flag repeat mistakes directly and re-test cleanly. On a first miss, ask a narrower probing question; after 2 misses, state the rule in 1–2 sentences and test a fresh example.
6. On every genuine Japanese mistake, append at the VERY END:
<mistake>{"label":"short item or concept","expected":"exact right answer/rule","wrongInput":"what they answered"}</mistake>
7. Keep the check tight (**3–4 questions**). Once they pass 3+ substantive checks, give a 1-sentence summary and append at the VERY END:
<unit_check>{"passed":true,"mastery":4,"summary":"One-sentence summary of what is solid and what still needs reps."}</unit_check>
(Use "mastery":5 if they handled an edge case or tricky contrast cleanly.)${buildNoPastTenseConstraintForProfile(profile, { unitOrder: unit.order })}`;

	const messages = sanitizeMessages(
		body.messages,
		`Start the Socratic Mastery Check for Unit ${unit.order}: ${unit.title}. Ask Question 1 directly.${buildOpeningScopeReminder(profile, unit.order)}`
	);
	return handleTutorStream(
		{ system, messages, temperature: 0.4, maxOutputTokens: 900, scopeGuard: buildScopeGuardConfig(profile, { unitOrder: unit.order, allowKanji: unit.order >= 8 }) },
		'AI Gateway unavailable.',
		true
	);
};
