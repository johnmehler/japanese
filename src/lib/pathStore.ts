import { updateCard, type CardState } from './srs';
import { FLUENCY_PATH, getAllPathItemsMap, type PathItem, type PathUnit } from './data/path';
import type { MasteryLevel } from './data/curriculum';
import { notifyStoreChanged } from './cloudSync';

export interface PathProgress {
	calibrated: boolean;
	currentUnitIndex: number;
	unitMastery: Record<string, MasteryLevel>; // 0-5 per unit
	lessonsRead: Record<string, boolean>; // unitId -> concept lessons read
	srsCards: Record<string, CardState>;
	showKanjiPeek: boolean;
	streakDays: number;
	lastStudyDate: string | null;
	totalReviews: number;
}

const PATH_STORAGE_KEY = 'nihongo:fluency-path:v1';

export function createDefaultPathProgress(): PathProgress {
	return {
		calibrated: false,
		currentUnitIndex: 0,
		unitMastery: {},
		lessonsRead: {},
		srsCards: {},
		showKanjiPeek: false,
		streakDays: 0,
		lastStudyDate: null,
		totalReviews: 0
	};
}

/**
 * Returns the set of kanji characters the learner has actually unlocked (either mastered
 * in a Kanji unit or already enrolled in their SM-2 SRS deck).
 */
export function getUnlockedKanjiSet(progress: PathProgress): Set<string> {
	const unlocked = new Set<string>();
	for (const unit of FLUENCY_PATH) {
		const isUnitDone = (progress.unitMastery[unit.id] ?? 0) >= 4;
		for (const item of unit.items) {
			if (item.category === 'kanji' && (isUnitDone || Boolean(progress.srsCards[item.id]))) {
				unlocked.add(item.prompt);
			}
		}
	}
	return unlocked;
}

export function loadPathProgress(): PathProgress {
	if (typeof localStorage === 'undefined') return createDefaultPathProgress();
	try {
		const raw = localStorage.getItem(PATH_STORAGE_KEY);
		if (!raw) return createDefaultPathProgress();
		const parsed = JSON.parse(raw) as Partial<PathProgress>;
		return {
			...createDefaultPathProgress(),
			...parsed,
			unitMastery: parsed.unitMastery ?? {},
			lessonsRead: parsed.lessonsRead ?? {},
			srsCards: parsed.srsCards ?? {}
		};
	} catch {
		return createDefaultPathProgress();
	}
}

export function savePathProgress(progress: PathProgress): void {
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.setItem(PATH_STORAGE_KEY, JSON.stringify(progress));
	} catch {
		// ignore quota errors
	}
	notifyStoreChanged('path', progress);
}

function localDateString(offsetDays = 0): string {
	const d = new Date(Date.now() + offsetDays * 86400000);
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

export function touchPathStreak(progress: PathProgress): PathProgress {
	const today = localDateString(0);
	if (progress.lastStudyDate === today) return progress;
	const yesterday = localDateString(-1);
	const streakDays = progress.lastStudyDate === yesterday ? progress.streakDays + 1 : 1;
	return { ...progress, streakDays, lastStudyDate: today };
}

/**
 * Calibrates the learner's starting unit on first visit.
 * Prior units are marked at level 4 (independent) and their SRS cards are seeded with a 6-day interval
 * so they still appear in long-term spaced review without flooding day 1.
 */
export function calibrateStartUnit(startIndex: number): PathProgress {
	const clamped = Math.max(0, Math.min(FLUENCY_PATH.length - 1, startIndex));
	const unitMastery: Record<string, MasteryLevel> = {};
	const lessonsRead: Record<string, boolean> = {};
	const srsCards: Record<string, CardState> = {};
	const sixDaysMs = 6 * 24 * 60 * 60 * 1000;

	for (let i = 0; i < clamped; i++) {
		const unit = FLUENCY_PATH[i];
		unitMastery[unit.id] = 4;
		lessonsRead[unit.id] = true;
		for (const item of unit.items) {
			srsCards[item.id] = {
				id: item.id,
				easeFactor: 2.5,
				interval: 6,
				repetitions: 2,
				dueDate: Date.now() + sixDaysMs
			};
		}
	}

	const next: PathProgress = {
		...createDefaultPathProgress(),
		calibrated: true,
		currentUnitIndex: clamped,
		unitMastery,
		lessonsRead,
		srsCards
	};
	savePathProgress(next);
	return next;
}

/**
 * Returns all SRS items currently due for review across all already-unlocked units.
 */
export function getDueReviewItems(progress: PathProgress, maxItems = 15): PathItem[] {
	const now = Date.now();
	const itemMap = getAllPathItemsMap();
	const due: { item: PathItem; dueDate: number }[] = [];

	for (const [id, card] of Object.entries(progress.srsCards)) {
		if (card.dueDate <= now) {
			const item = itemMap.get(id);
			if (item) due.push({ item, dueDate: card.dueDate });
		}
	}

	due.sort((a, b) => a.dueDate - b.dueDate);
	return due.slice(0, maxItems).map((d) => d.item);
}

/**
 * Records a single SM-2 review for an item and persists progress.
 */
export function recordSrsReview(
	progress: PathProgress,
	itemId: string,
	correct: boolean
): PathProgress {
	const prev: CardState = progress.srsCards[itemId] ?? {
		id: itemId,
		easeFactor: 2.5,
		interval: 0,
		repetitions: 0,
		dueDate: Date.now()
	};
	const updated = updateCard(prev, correct ? 5 : 1);
	const next = touchPathStreak({
		...progress,
		totalReviews: progress.totalReviews + 1,
		srsCards: {
			...progress.srsCards,
			[itemId]: updated
		}
	});
	savePathProgress(next);
	return next;
}

export function markUnitLessonsRead(progress: PathProgress, unitId: string): PathProgress {
	if (progress.lessonsRead[unitId]) return progress;
	const next: PathProgress = {
		...progress,
		lessonsRead: {
			...progress.lessonsRead,
			[unitId]: true
		}
	};
	savePathProgress(next);
	return next;
}

/**
 * Marks a unit as passed after the Socratic Check, ensures all its items are enrolled in SM-2 SRS,
 * and advances currentUnitIndex if this was the frontier unit.
 */
export function completeUnit(
	progress: PathProgress,
	unit: PathUnit,
	mastery: MasteryLevel = 4
): PathProgress {
	const nextCards = { ...progress.srsCards };
	const oneDayMs = 24 * 60 * 60 * 1000;
	for (const item of unit.items) {
		if (!nextCards[item.id]) {
			nextCards[item.id] = {
				id: item.id,
				easeFactor: 2.5,
				interval: 1,
				repetitions: 1,
				dueDate: Date.now() + oneDayMs
			};
		}
	}

	const prevMastery = progress.unitMastery[unit.id] ?? 0;
	const nextUnitMastery: Record<string, MasteryLevel> = {
		...progress.unitMastery,
		[unit.id]: Math.max(prevMastery, mastery) as MasteryLevel
	};

	// Advance frontier to the first unmastered unit (so testing out of a future unit doesn't skip earlier unmastered units)
	const firstUnmastered = FLUENCY_PATH.findIndex((u) => (nextUnitMastery[u.id] ?? 0) < 4);
	const nextIndex = firstUnmastered === -1 ? FLUENCY_PATH.length - 1 : firstUnmastered;

	const next = touchPathStreak({
		...progress,
		currentUnitIndex: nextIndex,
		unitMastery: nextUnitMastery,
		lessonsRead: {
			...progress.lessonsRead,
			[unit.id]: true
		},
		srsCards: nextCards
	});
	savePathProgress(next);
	return next;
}

export function getMasteredUnitCount(progress: PathProgress): number {
	return FLUENCY_PATH.filter((u) => (progress.unitMastery[u.id] ?? 0) >= 4).length;
}

export function renderPathAsciiMap(progress: PathProgress): string {
	const total = FLUENCY_PATH.length * 5;
	const earned = FLUENCY_PATH.reduce((acc, u) => acc + (progress.unitMastery[u.id] ?? 0), 0);
	const pct = Math.round((earned / total) * 100);
	const overallFilled = Math.round(pct / 10);
	const overallBar = '█'.repeat(overallFilled) + '░'.repeat(10 - overallFilled);
	const header = `Japanese Fluency Path${' '.repeat(14)}overall: ${overallBar} ${pct}%`;
	const div = '-'.repeat(header.length);
	const rows = FLUENCY_PATH.map((u, idx) => {
		const lvl = progress.unitMastery[u.id] ?? 0;
		const bar = '█'.repeat(lvl * 2) + '░'.repeat(10 - lvl * 2);
		const label = `${String(u.order).padStart(2, '0')}. ${u.title.slice(0, 26)}`.padEnd(31, ' ');
		const mark =
			idx === progress.currentUnitIndex
				? ' <- up next'
				: lvl >= 4
					? ' * mastered'
					: '';
		return `${label} [${bar}] ${lvl}/5${mark}`;
	});
	return [header, div, ...rows, div].join('\n');
}
