import { generateText } from 'ai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import type { RequestHandler } from './$types';
import { FLUENCY_PATH, type PathItem } from '$lib/data/path';
import { getKana } from '$lib/data/kana';
import { n5Vocab, n4Vocab } from '$lib/data/vocab';
import {
	formatKnowledgeGuidelinesForPrompt,
	normalizeLearnerProfile,
	type LearnerKnowledgeProfile
} from '$lib/learnerProfile';
import {
	buildNoPastTenseConstraintForProfile,
	filterMistakesForProfile,
	sanitizeSocraticBriefForProfile
} from '$lib/server/scopeGuard';

const DIRECT_GOOGLE_MODEL = 'gemini-3.8-flash';
const GATEWAY_FALLBACK_MODEL = 'google/gemini-2.5-flash-lite';

interface WeakSummary {
	key: string;
	label: string;
	answer: string;
	correct: number;
	wrong: number;
	status: string;
}

interface NextLessonRequest {
	currentUnitIndex: number;
	completedUnitIds: string[];
	weakKana: WeakSummary[];
	weakVocab: WeakSummary[];
	chronicMistakes?: { label: string; expected: string; missCount: number; lastWrongInput: string }[];
	knownKeys: string[];
	dueItemIds: string[];
	unlockedKanji: string[];
	learnerProfile?: Partial<LearnerKnowledgeProfile>;
}

export interface AdaptiveLessonPlan {
	title: string;
	jp: string;
	teacherNote: string;
	unitId: string;
	reviewItems: PathItem[];
	newItems: PathItem[];
	socraticBrief: string;
	generatedBy: 'ai-teacher' | 'local-planner';
}

function buildKanaPathItem(char: string): PathItem | null {
	const all = [...getKana('both'), ...getKana('dakuten'), ...getKana('yoon')];
	const found = all.find((k) => k.char === char);
	if (!found) return null;
	const extraAccept: Record<string, string[]> = {
		shi: ['si'],
		chi: ['ti'],
		tsu: ['tu'],
		fu: ['hu'],
		wo: ['o'],
		ji: ['zi', 'di'],
		zu: ['du']
	};
	return {
		id: `weak-kana:${found.char}`,
		kind: 'type',
		category: 'kana',
		prompt: found.char,
		answer: found.romaji,
		acceptedAnswers: [found.romaji, ...(extraAccept[found.romaji] ?? [])],
		audioText: found.char,
		hint: `Type the romaji for ${found.char}`
	};
}

function buildVocabPathItem(vocabId: string): PathItem | null {
	const all = [...n5Vocab, ...n4Vocab];
	const found = all.find((v) => v.id === vocabId);
	if (!found) return null;
	const distractors = all
		.filter((v) => v.id !== found.id && v.meaning !== found.meaning)
		.sort(() => Math.random() - 0.5)
		.slice(0, 6)
		.map((v) => v.meaning);
	return {
		id: `weak-vocab:${found.id}`,
		kind: 'choice',
		category: 'vocab',
		prompt: found.kana || found.word,
		kanjiPrompt: found.word !== found.kana ? found.word : undefined,
		answer: found.meaning,
		acceptedAnswers: [found.meaning],
		audioText: found.kana || found.word,
		distractors
	};
}

function buildLocalFallbackPlan(body: NextLessonRequest): AdaptiveLessonPlan {
	const unit = FLUENCY_PATH[body.currentUnitIndex] ?? FLUENCY_PATH[0];
	const knownSet = new Set(body.knownKeys ?? []);

	const reviewItems: PathItem[] = [];
	const seenPrompts = new Set<string>();

	for (const wk of (body.weakKana ?? []).slice(0, 5)) {
		const ch = wk.key.replace(/^kana:/, '');
		const item = buildKanaPathItem(ch);
		if (item && !seenPrompts.has(item.prompt)) {
			seenPrompts.add(item.prompt);
			reviewItems.push(item);
		}
	}

	for (const wv of (body.weakVocab ?? []).slice(0, 5)) {
		const id = wv.key.replace(/^vocab:/, '');
		const item = buildVocabPathItem(id);
		if (item && !seenPrompts.has(item.prompt)) {
			seenPrompts.add(item.prompt);
			reviewItems.push(item);
		}
	}

	// Filter out unit items the user already manually marked Known ✓
	const unmasteredUnitItems = unit.items.filter((it) => {
		const mKey = it.category === 'kana' ? `kana:${it.prompt}` : `${it.category}:${it.id}`;
		return !knownSet.has(mKey) && !seenPrompts.has(it.prompt);
	});
	const newItems = unmasteredUnitItems.length > 0 ? unmasteredUnitItems : unit.items;

	const weakSummaryParts: string[] = [];
	if (body.weakKana.length > 0) {
		weakSummaryParts.push(`${Math.min(5, body.weakKana.length)} stubborn kana`);
	}
	if (body.weakVocab.length > 0) {
		weakSummaryParts.push(`${Math.min(5, body.weakVocab.length)} missed vocab words`);
	}

	const teacherNote =
		weakSummaryParts.length > 0
			? `We'll start by drilling ${weakSummaryParts.join(' and ')} that haven't stuck yet, then move into Unit ${unit.order}: ${unit.title}.`
			: `You're clear on recent reviews — let's move straight into Unit ${unit.order}: ${unit.title}.`;

	return {
		title: `Unit ${unit.order}: ${unit.title}`,
		jp: unit.jp,
		teacherNote,
		unitId: unit.id,
		reviewItems,
		newItems,
		socraticBrief: unit.socraticGoal,
		generatedBy: 'local-planner'
	};
}

export const POST: RequestHandler = async ({ request }) => {
	let body: NextLessonRequest;
	try {
		body = (await request.json()) as NextLessonRequest;
	} catch {
		return json({ error: 'Invalid JSON request.' }, { status: 400 });
	}

	const fallback = buildLocalFallbackPlan(body);
	const unit = FLUENCY_PATH[body.currentUnitIndex] ?? FLUENCY_PATH[0];

	const profile = normalizeLearnerProfile(body.learnerProfile, {
		unitOrder: unit.order,
		completedUnitIds: body.completedUnitIds,
		unlockedKanji: body.unlockedKanji,
		includeCurrentUnit: true,
		maxUnitOrder: unit.order
	});

	const weakKanaText =
		body.weakKana.length > 0
			? body.weakKana
					.slice(0, 10)
					.map((w) => `${w.label} (${w.answer}, ✓${w.correct}/✗${w.wrong})`)
					.join(', ')
			: 'None';

	const weakVocabText =
		body.weakVocab.length > 0
			? body.weakVocab
					.slice(0, 10)
					.map((w) => `${w.label} (${w.answer}, ✓${w.correct}/✗${w.wrong})`)
					.join(', ')
			: 'None';

	const scopedChronic = filterMistakesForProfile(body.chronicMistakes, profile, unit.order);
	const chronicText =
		scopedChronic.length > 0
			? scopedChronic
					.slice(0, 8)
					.map((m) => `${m.label} (${m.expected}, missed ${m.missCount}x)`)
					.join(', ')
			: 'None';

	const guidelinesBlock = formatKnowledgeGuidelinesForPrompt(profile, {
		mode: 'planner',
		unitOrder: unit.order
	});
	const noPastRule = buildNoPastTenseConstraintForProfile(profile, { unitOrder: unit.order });

	const prompt = `You are an extremely rigorous, no-nonsense 1-on-1 Japanese tutor planning the learner's very next 5–8 minute lesson for maximum fluency speed. Zero fluff or encouragement.

Learner Profile:
- Next unit on pathway: Unit ${unit.order} — ${unit.title}
- Unit concept lessons taught in this unit: ${unit.lessons.map((l) => l.title).join(' | ')}
- Unit goal: ${unit.socraticGoal}
- Recently mastered units: ${body.completedUnitIds.length} of ${FLUENCY_PATH.length}
- Repeat / chronic mistakes (top priority to eliminate): ${chronicText}
- Weak / not-sticking kana: ${weakKanaText}
- Weak / missed vocab: ${unit.order >= 6 ? weakVocabText : 'Ignore vocab until Unit 6 (kana phase)'}
- Already marked Known: ${body.knownKeys.length} items

${guidelinesBlock}
${noPastRule}

Return ONLY valid JSON with these exact 3 fields (no markdown fences):
{
  "title": "Short crisp lesson title (4-8 words)",
  "teacherNote": "1-2 blunt, direct sentences stating exactly what repeat mistakes we're eliminating first and what new unit lessons/items come next. No cheerleading.",
  "socraticBrief": "1-2 sentences instructing the Socratic Examiner which exact repeat mistakes and concepts from THIS unit's listed lessons to hammer (STRICTLY stay within this unit's lessons and the learner's KNOWN guidelines; never quiz untaught terms, untaught tenses, or unlearned vocab)."
}`;

	try {
		const googleKey = env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
		const model = googleKey
			? createGoogleGenerativeAI({ apiKey: googleKey })(
					env.GOOGLE_MODEL?.trim() || DIRECT_GOOGLE_MODEL
				)
			: GATEWAY_FALLBACK_MODEL;

		const { text } = await generateText({
			model,
			prompt,
			temperature: 0.3,
			maxOutputTokens: 220,
			providerOptions: googleKey
				? { google: { thinkingConfig: { thinkingLevel: 'low' } } }
				: { google: { thinkingConfig: { thinkingBudget: 0 } } }
		});

		const cleaned = text.replace(/```json|```/g, '').trim();
		const parsed = JSON.parse(cleaned) as {
			title?: string;
			teacherNote?: string;
			socraticBrief?: string;
		};

		const safeSocraticBrief = sanitizeSocraticBriefForProfile(parsed.socraticBrief, profile);
		const plan: AdaptiveLessonPlan = {
			...fallback,
			title: parsed.title?.trim() || fallback.title,
			teacherNote: parsed.teacherNote?.trim() || fallback.teacherNote,
			socraticBrief: safeSocraticBrief || fallback.socraticBrief,
			generatedBy: 'ai-teacher'
		};

		return json(plan);
	} catch {
		return json(fallback);
	}
};
