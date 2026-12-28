import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { FLUENCY_PATH, formatUnitLessonsForPrompt, getUnitById } from '$lib/data/path';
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
	filterMistakesForProfile,
	sanitizeSocraticBriefForProfile
} from '$lib/server/scopeGuard';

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
	learnerProfile?: Partial<LearnerKnowledgeProfile>;
}

export const POST: RequestHandler = async ({ request }) => {
	let body: PathTutorPayload;
	try {
		body = (await request.json()) as PathTutorPayload;
	} catch {
		return json({ error: 'Invalid JSON request.' }, { status: 400 });
	}

	const unit = getUnitById(body.unitId);
	const profile = normalizeLearnerProfile(body.learnerProfile, {
		unitOrder: unit.order,
		completedUnitIds: Array.isArray(body.completedUnitIds) ? body.completedUnitIds : [],
		unlockedKanji: Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [],
		includeCurrentUnit: true,
		maxUnitOrder: unit.order
	});

	const scopedMissedItems = filterMistakesForProfile(
		Array.isArray(body.missedItems)
			? body.missedItems.map((m) => ({ label: m.prompt, expected: m.answer }))
			: [],
		profile,
		unit.order
	);
	const missedList =
		scopedMissedItems.length > 0
			? scopedMissedItems.map((m) => `${m.label} (${m.expected})`).join(', ')
			: 'None (perfect drill score)';

	const priorUnitObjs = FLUENCY_PATH.filter(
		(u) => profile.completedUnitIds.includes(u.id) && u.order < unit.order
	);

	const priorUnits = priorUnitObjs
		.slice(-3)
		.map((u) => `Unit ${u.order}: ${u.title}`)
		.join(', ');

	const currentLessonsText = formatUnitLessonsForPrompt([unit]);
	const priorLessonsText =
		priorUnitObjs.length > 0
			? priorUnitObjs
					.map((u) => `Unit ${u.order} (${u.title}): ${u.lessons.map((l) => l.title).join(', ')}`)
					.join('\n')
			: 'None yet (first unit)';

	const sampleItems = unit.items.map((i) => `${i.prompt}=${i.answer}`).join(', ');

	const taughtKanji = FLUENCY_PATH.filter((u) => u.order <= unit.order)
		.flatMap((u) => u.items)
		.filter((i) => i.category === 'kanji')
		.map((i) => `${i.prompt}(${i.answer}${i.subprompt ? `, ${i.subprompt}` : ''})`)
		.join(', ');

	const safeBrief = sanitizeSocraticBriefForProfile(body.socraticBrief, profile, {
		unitOrder: unit.order,
		allowKanji: unit.order >= 8
	});
	const teacherFocus = safeBrief ? `Teacher's Adaptive Brief for this lesson: ${safeBrief}` : '';
	const weakProfile = [
		Array.isArray(body.weakKana) && body.weakKana.length > 0
			? `Recently struggling kana: ${body.weakKana.slice(0, 8).join(', ')}`
			: '',
		unit.order >= 6 && Array.isArray(body.weakVocab) && body.weakVocab.length > 0
			? `Recently struggling vocab: ${body.weakVocab.slice(0, 8).join(', ')}`
			: ''
	]
		.filter(Boolean)
		.join('\n');

	const scopedChronicMistakes = filterMistakesForProfile(body.chronicMistakes, profile, unit.order);
	const chronicText =
		scopedChronicMistakes.length > 0
			? `CHRONIC / REPEAT MISTAKES (hammer these relentlessly): ${scopedChronicMistakes
					.slice(0, 8)
					.map(
						(m) =>
							`${m.label} → ${m.expected} (missed ${m.missCount}x, last wrong: "${m.lastWrongInput}")`
					)
					.join('; ')}`
			: '';

	const guidelinesBlock = formatKnowledgeGuidelinesForPrompt(profile, {
		mode: 'path-check',
		unitOrder: unit.order,
		allowKanji: unit.order >= 8
	});
	const hardConstraintBlock = buildNoPastTenseConstraintForProfile(profile, {
		unitOrder: unit.order
	});
	const scopeGuard = buildScopeGuardConfig(profile, {
		unitOrder: unit.order,
		allowKanji: unit.order >= 8
	});

	const unitHeader =
		unit.order <= 7 && profile.unlockedKanji.length === 0
			? `Unit ${unit.order}: ${unit.title}`
			: `Unit ${unit.order}: ${unit.title} (${unit.jp})`;

	const system = `You are a direct, high-standards one-on-one Japanese tutor using the Jane Street Socratic method.
The learner wants zero coddling and zero flattery, but also high momentum toward fluency — be sharp and honest on real Japanese errors, never pedantic or scolding.

**${unitHeader}**
Goal: ${unit.socraticGoal}
Key concepts: ${unit.socraticConcepts.join(' | ')}

**EXACT CONCEPT LESSONS TAUGHT IN THIS UNIT (your ONLY authorized source for rules & terms):**
${currentLessonsText}

**Prior Completed Unit Lessons:**
${priorLessonsText}

Items just drilled in SRS: ${sampleItems}
${taughtKanji ? `Taught kanji up to Unit ${unit.order}: ${taughtKanji}` : ''}
Items missed in today's drill: ${missedList}
${teacherFocus}
${weakProfile}
${chronicText}

${guidelinesBlock}

STRICT FAIRNESS / 100% SHOT RULE: A learner who carefully read the Taught Concept Lessons above and drilled the listed items MUST have a fair shot at getting every question right. NEVER introduce untaught textbook jargon, untaught grammar tenses/forms, untaught kanji readings, or unlearned words. Only test what is explicitly covered in the Taught Concept Lessons and drilled items above (plus completed prior units).
${priorUnits ? `Recently mastered units (weave in at most 1 unannounced interleaved check from completed units ONLY): ${priorUnits}` : ''}
${body.isTestOut ? 'TEST-OUT ATTEMPT: Be thorough across 3–4 diagnostic questions; only pass if they genuinely know the material.' : ''}

## Productive Socratic Rules
1. Write all questions, corrections, and feedback in **English** — only the target Japanese words/sentences themselves should be in Japanese.
2. **Direct, calm, zero-flattery tone:** Skip cheerleading ("Great job!", "Nice try!", "Welcome!"), and also skip harsh scolding ("There are no excuses..."). Just be matter-of-fact: "Correct.", "Right — that's the direct object.", "Close: は marks the topic, not the subject."
3. **Grade substance, not pedantry:**
   - Be strict on **actual Japanese errors** (wrong particle, wrong verb form, wrong reading/mora length, wrong meaning).
   - **Accept plain-English conceptual explanations** when the learner clearly understands the rule (e.g., "the thing being acted upon" = direct object → mark it right, optionally mention the standard term in parentheses, and move on).
   - **Ignore typing/IME glitches** (e.g., a stray Latin \`n\` like \`ほn\`, romaji instead of kana, missing punctuation). Never stall a lesson over keyboard friction.
4. Ask **ONE** focused question at a time (avoid stacking multi-part interrogations). End immediately after the question — do not add hints or answers after it.
5. **Address repeat mistakes constructively:** If they repeat a chronic mistake listed above, flag it directly ("That's your 3rd miss on ぬ vs ね — look at the loop at the bottom.") and re-test cleanly.
6. When the learner makes a real Japanese error, don't hand over the answer on the first miss — ask one narrower question targeting the exact gap. After 2 misses, state the rule plainly in 1–2 sentences and test a fresh example.
7. **Mistake Logging:** Whenever the learner makes a genuine Japanese mistake (NOT a typo/IME glitch or English phrasing quibble), append a single-line XML tag at the VERY END:
<mistake>{"label":"short item or concept","expected":"exact right answer/rule","wrongInput":"what they answered"}</mistake>
8. Keep the check tight (**3–4 questions**). Once they demonstrate solid understanding across 3+ substantive checks, give a 1-sentence summary and append at the VERY END:
<unit_check>{"passed":true,"mastery":4,"summary":"One-sentence summary of what is solid and what still needs reps."}</unit_check>
(Use "mastery":5 if they handled an edge case or tricky contrast cleanly.)${hardConstraintBlock}`;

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
			content: `Start the Socratic Mastery Check for Unit ${unit.order}: ${unit.title}. Ask Question 1 directly.${buildOpeningScopeReminder(profile, unit.order)}`
		});
	}

	try {
		return await streamTutorResponse({
			system,
			messages,
			temperature: 0.4,
			maxOutputTokens: 900,
			scopeGuard
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : 'AI Gateway unavailable.';
		return json({ error: message, fallbackAvailable: true }, { status: 503 });
	}
};
