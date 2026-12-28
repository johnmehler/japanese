import { updateCard, type CardState } from './srs';
import { FLUENCY_PATH, getAllPathItemsMap, type PathItem, type PathUnit } from './data/path';
import type { MasteryLevel } from './data/curriculum';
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

export function getUnlockedKanjiSet(progress: PathProgress): Set<string> {
	const unlocked = new Set<string>();
	for (const unit of FLUENCY_PATH) {
		const done = (progress.unitMastery[unit.id] ?? 0) >= 4;
		for (const item of unit.items) {
			if (item.category === 'kanji' && (done || Boolean(progress.srsCards[item.id]))) unlocked.add(item.prompt);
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
	const dueDate = Date.now() + 6 * DAY_MS;
	for (let i = 0; i < clamped; i++) {
		const unit = FLUENCY_PATH[i];
		unitMastery[unit.id] = 4;
		lessonsRead[unit.id] = true;
		for (const item of unit.items) {
			srsCards[item.id] = { id: item.id, easeFactor: 2.5, interval: 6, repetitions: 2, dueDate };
		}
	}
	const next: PathProgress = { ...createDefaultPathProgress(), calibrated: true, currentUnitIndex: clamped, unitMastery, lessonsRead, srsCards };
	savePathProgress(next);
	return next;
}

export function getDueReviewItems(progress: PathProgress, maxItems = 15): PathItem[] {
	const now = Date.now();
	const map = getAllPathItemsMap();
	return Object.entries(progress.srsCards)
		.filter(([, c]) => c.dueDate <= now && map.has(c.id))
		.sort((a, b) => a[1].dueDate - b[1].dueDate)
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
