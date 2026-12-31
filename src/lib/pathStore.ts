import { updateCard, type CardState } from './srs';
import { FLUENCY_PATH, getAllPathItemsMap, type PathItem, type PathUnit } from './data/path';
import { KANJI_LIST } from './data/kanji';
import type { MasteryLevel } from './data/curriculum';
import { loadMasteryMap, type MasteryMap } from './masteryStore';
import { notifyStoreChanged } from './cloudSync';
import { asciiBar, nextStudyStreak, readLocalJson, writeLocalJson } from './utils';

export interface PathProgress {
	calibrated: boolean;
	currentUnitIndex: number;
	unitMastery: Record<string, MasteryLevel>;
	lessonsRead: Record<string, boolean>;
	srsCards: Record<string, CardState>;
	showKanjiPeek: boolean;
	streakDays: number;
	lastStudyDate: string | null;
	totalReviews: number;
}

const KEY = 'nihongo:fluency-path:v1';
const DAY_MS = 86_400_000;

export const createDefaultPathProgress = (): PathProgress => ({
	calibrated: false, currentUnitIndex: 0, unitMastery: {}, lessonsRead: {},
	srsCards: {}, showKanjiPeek: false, streakDays: 0, lastStudyDate: null, totalReviews: 0
});

/** Minimum successful SM-2 repetitions before a kanji replaces kana across lessons. */
export const KANJI_MASTERY_MIN_REPS = 2;

export function getUnlockedKanjiSet(progress: PathProgress, mastery?: MasteryMap): Set<string> {
	const unlocked = new Set<string>();
	const masteryMap = mastery ?? (typeof localStorage !== 'undefined' ? loadMasteryMap() : undefined);
	const meaningDeck = typeof localStorage !== 'undefined'
		? readLocalJson<Record<string, Partial<CardState>>>('srs:kanji:meaning') ?? {}
		: {};
	const readingDeck = typeof localStorage !== 'undefined'
		? readLocalJson<Record<string, Partial<CardState>>>('srs:kanji:reading') ?? {}
		: {};

	for (const k of KANJI_LIST) {
		const pathCard = progress.srsCards[`kanji:${k.char}`];
		const pathMastered = (pathCard?.repetitions ?? 0) >= KANJI_MASTERY_MIN_REPS;

		const m1 = masteryMap?.[`kanji:${k.char}`];
		const m2 = masteryMap?.[`kanji:kanji:${k.char}`];
		const masteryKnown =
			m1?.status === 'known' || (m1?.repetitions ?? 0) >= KANJI_MASTERY_MIN_REPS || (m1?.streak ?? 0) >= 3 ||
			m2?.status === 'known' || (m2?.repetitions ?? 0) >= KANJI_MASTERY_MIN_REPS || (m2?.streak ?? 0) >= 3;

		const labMeaningReps = meaningDeck[k.id]?.repetitions ?? 0;
		const labReadingReps = readingDeck[k.id]?.repetitions ?? 0;
		const labMastered =
			labMeaningReps >= KANJI_MASTERY_MIN_REPS ||
			labReadingReps >= KANJI_MASTERY_MIN_REPS ||
			(labMeaningReps >= 1 && labReadingReps >= 1);

		if (pathMastered || masteryKnown || labMastered) {
			unlocked.add(k.char);
		}
	}
	return unlocked;
}

export function loadPathProgress(): PathProgress {
	const p = readLocalJson<Partial<PathProgress>>(KEY);
	if (!p) return createDefaultPathProgress();
	return { ...createDefaultPathProgress(), ...p, unitMastery: p.unitMastery ?? {}, lessonsRead: p.lessonsRead ?? {}, srsCards: p.srsCards ?? {} };
}

export function savePathProgress(progress: PathProgress): void {
	writeLocalJson(KEY, progress);
	if (typeof localStorage !== 'undefined') notifyStoreChanged('path', progress);
}

export function touchPathStreak(progress: PathProgress): PathProgress {
	const s = nextStudyStreak(progress.lastStudyDate, progress.streakDays);
	return s ? { ...progress, ...s } : progress;
}

export function calibrateStartUnit(startIndex: number): PathProgress {
	const clamped = Math.max(0, Math.min(FLUENCY_PATH.length - 1, startIndex));
	const unitMastery: Record<string, MasteryLevel> = {};
	const lessonsRead: Record<string, boolean> = {};
	const srsCards: Record<string, CardState> = {};
	const now = Date.now();
	let itemIdx = 0;
	for (let i = 0; i < clamped; i++) {
		const unit = FLUENCY_PATH[i];
		unitMastery[unit.id] = 4;
		lessonsRead[unit.id] = true;
		for (const item of unit.items) {
			// Stagger calibrated/placed-out items across 14–42 days so they never expire in one avalanche
			const staggerDays = 14 + (itemIdx % 29);
			const interval = 14 + (itemIdx % 15);
			srsCards[item.id] = { id: item.id, easeFactor: 2.5, interval, repetitions: 3, dueDate: now + staggerDays * DAY_MS };
			itemIdx += 1;
		}
	}
	const next: PathProgress = { ...createDefaultPathProgress(), calibrated: true, currentUnitIndex: clamped, unitMastery, lessonsRead, srsCards };
	savePathProgress(next);
	return next;
}

export function getDueReviewItems(progress: PathProgress, maxItems = 15): PathItem[] {
	const now = Date.now();
	const map = getAllPathItemsMap();
	const kanaUnitsMastered =
		progress.currentUnitIndex >= 5 || (progress.unitMastery['u5-katakana-2'] ?? 0) >= 4;

	const tier = (c: CardState) => (c.interval <= 0 ? 0 : c.interval <= 6 ? 1 : 2);

	return Object.entries(progress.srsCards)
		.filter(([id, c]) => {
			if (c.dueDate > now) return false;
			const item = map.get(id);
			if (!item) return false;
			// Once Kana Units 1–5 are mastered, skip clean non-failed kana cards so vocab/grammar aren't buried
			if (kanaUnitsMastered && item.category === 'kana' && c.interval > 0) return false;
			return true;
		})
		.sort((a, b) => {
			const ta = tier(a[1]);
			const tb = tier(b[1]);
			if (ta !== tb) return ta - tb;
			// Within each tier, surface the most recently due/active items first rather than ancient stale backlog
			return b[1].dueDate - a[1].dueDate;
		})
		.slice(0, maxItems)
		.map(([id]) => map.get(id)!);
}

export function recordSrsReview(progress: PathProgress, itemId: string, correct: boolean): PathProgress {
	const prev = progress.srsCards[itemId] ?? { id: itemId, easeFactor: 2.5, interval: 0, repetitions: 0, dueDate: Date.now() };
	const next = touchPathStreak({
		...progress,
		totalReviews: progress.totalReviews + 1,
		srsCards: { ...progress.srsCards, [itemId]: updateCard(prev, correct ? 5 : 1) }
	});
	savePathProgress(next);
	return next;
}

export function markUnitLessonsRead(progress: PathProgress, unitId: string): PathProgress {
	if (progress.lessonsRead[unitId]) return progress;
	const next: PathProgress = { ...progress, lessonsRead: { ...progress.lessonsRead, [unitId]: true } };
	savePathProgress(next);
	return next;
}

export function completeUnit(progress: PathProgress, unit: PathUnit, mastery: MasteryLevel = 4): PathProgress {
	const srsCards = { ...progress.srsCards };
	for (const item of unit.items) {
		srsCards[item.id] ??= { id: item.id, easeFactor: 2.5, interval: 1, repetitions: 1, dueDate: Date.now() + DAY_MS };
	}
	const unitMastery: Record<string, MasteryLevel> = {
		...progress.unitMastery,
		[unit.id]: Math.max(progress.unitMastery[unit.id] ?? 0, mastery) as MasteryLevel
	};
	const firstUnmastered = FLUENCY_PATH.findIndex((u) => (unitMastery[u.id] ?? 0) < 4);
	const next = touchPathStreak({
		...progress,
		currentUnitIndex: firstUnmastered === -1 ? FLUENCY_PATH.length - 1 : firstUnmastered,
		unitMastery,
		lessonsRead: { ...progress.lessonsRead, [unit.id]: true },
		srsCards
	});
	savePathProgress(next);
	return next;
}

export const getMasteredUnitCount = (progress: PathProgress): number =>
	FLUENCY_PATH.filter((u) => (progress.unitMastery[u.id] ?? 0) >= 4).length;

export function renderPathAsciiMap(progress: PathProgress): string {
	const earned = FLUENCY_PATH.reduce((acc, u) => acc + (progress.unitMastery[u.id] ?? 0), 0);
	const pct = Math.round((earned / (FLUENCY_PATH.length * 5)) * 100);
	const header = `Japanese Fluency Path              overall: ${asciiBar(Math.round(pct / 10))} ${pct}%`;
	const div = '-'.repeat(header.length);
	const rows = FLUENCY_PATH.map((u, idx) => {
		const lvl = progress.unitMastery[u.id] ?? 0;
		const label = `${String(u.order).padStart(2, '0')}. ${u.title.slice(0, 26)}`.padEnd(31, ' ');
		const mark = idx === progress.currentUnitIndex ? ' <- up next' : lvl >= 4 ? ' * mastered' : '';
		return `${label} [${asciiBar(lvl * 2)}] ${lvl}/5${mark}`;
	});
	return [header, div, ...rows, div].join('\n');
}
