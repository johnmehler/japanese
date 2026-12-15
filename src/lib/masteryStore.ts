/**
 * Shared localStorage mastery tracker for Kana & Vocab.
 * Tracks exact right/wrong counts, streaks, and manual Know / Don't Know overrides
 * so repetitive grinding focuses relentlessly on what isn't sticking.
 */

export type MasteryStatus = 'unseen' | 'learning' | 'flagged' | 'known';

export interface MasteryRecord {
	correct: number;
	wrong: number;
	streak: number;
	status: MasteryStatus;
	lastSeen: number;
}

export type MasteryMap = Record<string, MasteryRecord>;

export interface MistakeEntry {
	key: string;
	label: string;
	expected: string;
	category: 'kana' | 'vocab' | 'kanji' | 'concept';
	missCount: number;
	lastWrongInput: string;
	lastMissedAt: number;
	audioText?: string;
}

const STORAGE_KEY = 'nihongo:mastery:v1';
const MISTAKES_KEY = 'nihongo:mistakes:v1';

export function emptyRecord(): MasteryRecord {
	return {
		correct: 0,
		wrong: 0,
		streak: 0,
		status: 'unseen',
		lastSeen: 0
	};
}

export function loadMasteryMap(): MasteryMap {
	if (typeof localStorage === 'undefined') return {};
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (raw) return JSON.parse(raw) as MasteryMap;
	} catch {
		return {};
	}

	// One-time migration from legacy letters:stats if present
	const migrated: MasteryMap = {};
	try {
		const legacyLetters = localStorage.getItem('letters:stats');
		if (legacyLetters) {
			const parsed = JSON.parse(legacyLetters) as Record<
				string,
				{ total?: number; correct?: number; wrong?: number }
			>;
			for (const [char, stat] of Object.entries(parsed)) {
				const c = stat?.correct ?? 0;
				const w = stat?.wrong ?? 0;
				migrated[`kana:${char}`] = {
					correct: c,
					wrong: w,
					streak: w === 0 && c >= 3 ? c : 0,
					status: w > 0 && w >= c ? 'flagged' : c >= 3 && w === 0 ? 'known' : 'learning',
					lastSeen: Date.now()
				};
			}
		}
	} catch {
		// ignore migration errors
	}
	if (Object.keys(migrated).length > 0) {
		saveMasteryMap(migrated);
	}
	return migrated;
}

export function saveMasteryMap(map: MasteryMap): void {
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
	} catch {
		// ignore quota errors
	}
}

export function getRecord(map: MasteryMap, key: string): MasteryRecord {
	return map[key] ?? emptyRecord();
}

export function recordAttempt(map: MasteryMap, key: string, isCorrect: boolean): MasteryMap {
	const prev = getRecord(map, key);
	const nextStreak = isCorrect ? prev.streak + 1 : 0;
	const nextCorrect = prev.correct + (isCorrect ? 1 : 0);
	const nextWrong = prev.wrong + (isCorrect ? 0 : 1);

	let nextStatus: MasteryStatus = prev.status;
	if (!isCorrect) {
		nextStatus = 'flagged';
	} else if (nextStreak >= 3 && prev.status !== 'known') {
		nextStatus = 'known';
	} else if (prev.status === 'unseen') {
		nextStatus = 'learning';
	}

	const next: MasteryMap = {
		...map,
		[key]: {
			correct: nextCorrect,
			wrong: nextWrong,
			streak: nextStreak,
			status: nextStatus,
			lastSeen: Date.now()
		}
	};
	saveMasteryMap(next);
	return next;
}

export function setManualStatus(
	map: MasteryMap,
	key: string,
	status: 'known' | 'flagged'
): MasteryMap {
	const prev = getRecord(map, key);
	const next: MasteryMap = {
		...map,
		[key]: {
			...prev,
			status,
			streak: status === 'known' ? Math.max(prev.streak, 3) : 0,
			lastSeen: Date.now()
		}
	};
	saveMasteryMap(next);
	return next;
}

export function isWeakOrFlagged(rec: MasteryRecord): boolean {
	if (rec.status === 'flagged') return true;
	if (rec.status === 'known') return false;
	return rec.wrong > 0 && rec.streak < 2;
}

/**
 * Computes a priority score for grinding: flagged & high-miss-rate items rise to the top.
 */
export function weaknessScore(rec: MasteryRecord): number {
	const total = rec.correct + rec.wrong;
	const missRate = total > 0 ? rec.wrong / total : 0;
	const flagBoost = rec.status === 'flagged' ? 10 : 0;
	return flagBoost + rec.wrong * 2 + missRate * 5 - rec.streak;
}

export function loadMistakeLog(): Record<string, MistakeEntry> {
	if (typeof localStorage === 'undefined') return {};
	try {
		const raw = localStorage.getItem(MISTAKES_KEY);
		return raw ? (JSON.parse(raw) as Record<string, MistakeEntry>) : {};
	} catch {
		return {};
	}
}

export function saveMistakeLog(log: Record<string, MistakeEntry>): void {
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.setItem(MISTAKES_KEY, JSON.stringify(log));
	} catch {
		// ignore quota errors
	}
}

export function logMistake(
	log: Record<string, MistakeEntry>,
	entry: {
		key: string;
		label: string;
		expected: string;
		category: MistakeEntry['category'];
		wrongInput: string;
		audioText?: string;
	}
): Record<string, MistakeEntry> {
	const prev = log[entry.key];
	const next: Record<string, MistakeEntry> = {
		...log,
		[entry.key]: {
			key: entry.key,
			label: entry.label,
			expected: entry.expected,
			category: entry.category,
			missCount: (prev?.missCount ?? 0) + 1,
			lastWrongInput: entry.wrongInput.trim() || '(blank)',
			lastMissedAt: Date.now(),
			audioText: entry.audioText ?? prev?.audioText
		}
	};
	saveMistakeLog(next);
	return next;
}

export function clearMistake(
	log: Record<string, MistakeEntry>,
	key: string
): Record<string, MistakeEntry> {
	if (!log[key]) return log;
	const next = { ...log };
	delete next[key];
	saveMistakeLog(next);
	return next;
}

/**
 * Returns running mistakes sorted by chronic repeat misses first (missCount desc),
 * then most recently missed.
 */
export function getSortedMistakes(log: Record<string, MistakeEntry>): MistakeEntry[] {
	return Object.values(log).sort(
		(a, b) => b.missCount - a.missCount || b.lastMissedAt - a.lastMissedAt
	);
}

export function countByStatus(map: MasteryMap, keys: string[]): {
	known: number;
	weak: number;
	learning: number;
	unseen: number;
} {
	let known = 0;
	let weak = 0;
	let learning = 0;
	let unseen = 0;
	for (const k of keys) {
		const rec = getRecord(map, k);
		if (rec.status === 'known') known++;
		else if (isWeakOrFlagged(rec)) weak++;
		else if (rec.status === 'learning') learning++;
		else unseen++;
	}
	return { known, weak, learning, unseen };
}
