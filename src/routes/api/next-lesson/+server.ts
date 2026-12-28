import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { FLUENCY_PATH, type PathItem } from '$lib/data/path';
import { getKana } from '$lib/data/kana';
import { n5Vocab, n4Vocab } from '$lib/data/vocab';
import { formatKnowledgeGuidelinesForPrompt, normalizeLearnerProfile, type LearnerKnowledgeProfile } from '$lib/learnerProfile';
import { generateTutorTextOnce, readJsonBody } from '$lib/server/aiModel';
import { buildNoPastTenseConstraintForProfile, filterMistakesForProfile, sanitizeSocraticBriefForProfile } from '$lib/server/scopeGuard';
import { shuffle } from '$lib/utils';

interface WeakSummary { key: string; label: string; answer: string; correct: number; wrong: number; status: string; }
interface NextLessonRequest {
	currentUnitIndex: number; completedUnitIds: string[]; weakKana: WeakSummary[]; weakVocab: WeakSummary[];
	chronicMistakes?: { label: string; expected: string; missCount: number; lastWrongInput: string }[];
	knownKeys: string[]; dueItemIds: string[]; unlockedKanji: string[]; learnerProfile?: Partial<LearnerKnowledgeProfile>;
}
export interface AdaptiveLessonPlan {
	title: string; jp: string; teacherNote: string; unitId: string;
	reviewItems: PathItem[]; newItems: PathItem[]; socraticBrief: string;
	generatedBy: 'ai-teacher' | 'local-planner';
}

const KANA_EXTRA: Record<string, string[]> = { shi: ['si'], chi: ['ti'], tsu: ['tu'], fu: ['hu'], wo: ['o'], n: ['nn'], ji: ['zi', 'di'], zu: ['du', 'dzu'] };

function buildKanaItem(char: string): PathItem | null {
	const found = [...getKana('both'), ...getKana('dakuten'), ...getKana('yoon')].find((k) => k.char === char);
	return found ? {
		id: `weak-kana:${found.char}`, kind: 'type', category: 'kana', prompt: found.char, answer: found.romaji,
		acceptedAnswers: [found.romaji, ...(KANA_EXTRA[found.romaji] ?? [])], audioText: found.char, hint: `Type the romaji for ${found.char}`
	} : null;
}

function buildVocabItem(vocabId: string): PathItem | null {
	const pathVocab = FLUENCY_PATH.flatMap((u) => u.items).find((it) => it.category === 'vocab' && it.id === vocabId);
	if (pathVocab) return pathVocab;
	const all = [...n5Vocab, ...n4Vocab];
	const f = all.find((v) => v.id === vocabId);
	if (!f) return null;
	return {
		id: `weak-vocab:${f.id}`, kind: 'choice', category: 'vocab', prompt: f.kana || f.word,
		kanjiPrompt: f.word !== f.kana ? f.word : undefined, answer: f.meaning, acceptedAnswers: [f.meaning],
		audioText: f.kana || f.word,
		distractors: shuffle(all.filter((v) => v.id !== f.id && v.meaning !== f.meaning)).slice(0, 6).map((v) => v.meaning)
	};
}

function buildFallbackPlan(unitIndex: number, weakKana: WeakSummary[], weakVocab: WeakSummary[], knownKeys: string[]): AdaptiveLessonPlan {
	const unit = FLUENCY_PATH[unitIndex] ?? FLUENCY_PATH[0];
	const knownSet = new Set(knownKeys);
	const reviewItems: PathItem[] = [];
	const seen = new Set<string>();
	const push = (it: PathItem | null) => { if (it && !seen.has(it.prompt)) { seen.add(it.prompt); reviewItems.push(it); } };

	for (const wk of weakKana.slice(0, 5)) push(buildKanaItem(wk.key.replace(/^kana:/, '')));
	if (unit.order >= 6) for (const wv of weakVocab.slice(0, 5)) push(buildVocabItem(wv.key.replace(/^vocab:/, '')));

	const unmastered = unit.items.filter((it) => !knownSet.has(it.category === 'kana' ? `kana:${it.prompt}` : `${it.category}:${it.id}`) && !seen.has(it.prompt));
	const parts = [
		weakKana.length ? `${Math.min(5, weakKana.length)} stubborn kana` : '',
		unit.order >= 6 && weakVocab.length ? `${Math.min(5, weakVocab.length)} missed vocab words` : ''
	].filter(Boolean);

	return {
		title: `Unit ${unit.order}: ${unit.title}`, jp: unit.jp, unitId: unit.id,
		teacherNote: parts.length
			? `We'll start by drilling ${parts.join(' and ')} that haven't stuck yet, then move into Unit ${unit.order}: ${unit.title}.`
			: `You're clear on recent reviews — let's move straight into Unit ${unit.order}: ${unit.title}.`,
		reviewItems, newItems: unmastered.length ? unmastered : unit.items,
		socraticBrief: unit.socraticGoal, generatedBy: 'local-planner'
	};
}

export const POST: RequestHandler = async ({ request }) => {
	const body = await readJsonBody<Partial<NextLessonRequest>>(request);
	if (!body) return json({ error: 'Invalid JSON request.' }, { status: 400 });

	const unitIndex = typeof body.currentUnitIndex === 'number' && Number.isFinite(body.currentUnitIndex)
		? Math.max(0, Math.min(FLUENCY_PATH.length - 1, Math.floor(body.currentUnitIndex))) : 0;
	const completedUnitIds = Array.isArray(body.completedUnitIds) ? body.completedUnitIds : [];
	const weakKana = Array.isArray(body.weakKana) ? body.weakKana : [];
	const weakVocab = Array.isArray(body.weakVocab) ? body.weakVocab : [];
	const knownKeys = Array.isArray(body.knownKeys) ? body.knownKeys : [];
	const unlockedKanji = Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [];
	const fallback = buildFallbackPlan(unitIndex, weakKana, weakVocab, knownKeys);
	const unit = FLUENCY_PATH[unitIndex] ?? FLUENCY_PATH[0];

	const profile = normalizeLearnerProfile(body.learnerProfile, {
		unitOrder: unit.order, completedUnitIds, unlockedKanji, includeCurrentUnit: true, maxUnitOrder: unit.order
	});
	const chronic = filterMistakesForProfile(body.chronicMistakes, profile, unit.order);
	const fmtWeak = (arr: WeakSummary[]) => arr.length ? arr.slice(0, 10).map((w) => `${w.label} (${w.answer}, ✓${w.correct}/✗${w.wrong})`).join(', ') : 'None';

	const prompt = `You are an extremely rigorous, no-nonsense 1-on-1 Japanese tutor planning the learner's very next 5–8 minute lesson for maximum fluency speed. Zero fluff or encouragement.

Learner Profile:
- Next unit: Unit ${unit.order} — ${unit.title}
- Unit concept lessons: ${unit.lessons.map((l) => l.title).join(' | ')}
- Unit goal: ${unit.socraticGoal}
- Mastered units: ${completedUnitIds.length} of ${FLUENCY_PATH.length}
- Chronic mistakes (top priority): ${chronic.length ? chronic.slice(0, 8).map((m) => `${m.label} (${m.expected}, missed ${m.missCount}x)`).join(', ') : 'None'}
- Weak kana: ${fmtWeak(weakKana)}
- Weak vocab: ${unit.order >= 6 ? fmtWeak(weakVocab) : 'Ignore vocab until Unit 6 (kana phase)'}
- Known items: ${knownKeys.length}

${formatKnowledgeGuidelinesForPrompt(profile, { mode: 'planner', unitOrder: unit.order, allowKanji: unit.order >= 8 })}
${buildNoPastTenseConstraintForProfile(profile, { unitOrder: unit.order })}

Return ONLY valid JSON with these exact 3 fields (no markdown fences):
{"title":"Short crisp lesson title (4-8 words)","teacherNote":"1-2 blunt sentences on what repeat mistakes we're eliminating first and what new unit lessons come next.","socraticBrief":"1-2 sentences instructing the Socratic Examiner which repeat mistakes and concepts from THIS unit's listed lessons to hammer (STRICTLY stay within this unit's lessons and the learner's KNOWN guidelines)."}`;

	try {
		const { text } = await generateTutorTextOnce({ prompt, temperature: 0.3, maxOutputTokens: 700 });
		const parsed = JSON.parse(text.replace(/```json|```/g, '').trim()) as { title?: string; teacherNote?: string; socraticBrief?: string };
		const opts = { unitOrder: unit.order, allowKanji: unit.order >= 8 };
		return json({
			...fallback,
			title: parsed.title?.trim() || fallback.title,
			teacherNote: sanitizeSocraticBriefForProfile(parsed.teacherNote, profile, opts) || fallback.teacherNote,
			socraticBrief: sanitizeSocraticBriefForProfile(parsed.socraticBrief, profile, opts) || fallback.socraticBrief,
			generatedBy: 'ai-teacher'
		} satisfies AdaptiveLessonPlan);
	} catch {
		return json(fallback);
	}
};
