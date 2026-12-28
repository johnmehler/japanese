/**
 * Shared localStorage mastery + SM-2 spaced repetition tracker for Kana, Vocab, and Kanji.
 * Tracks exact right/wrong counts, streaks, manual Know / Don't Know overrides,
 * SM-2 review intervals (1d -> 6d -> 15d...), and a persistent Running Mistake Log.
 */

import { notifyStoreChanged } from './cloudSync';

export type MasteryStatus = 'unseen' | 'learning' | 'flagged' | 'known';

export interface MasteryRecord {
	correct: number;
	wrong: number;
	streak: number;
	status: MasteryStatus;
	lastSeen: number;
	// SM-2 spaced repetition fields
	easeFactor: number;
	interval: number; // days
	repetitions: number;
	dueDate: number; // timestamp ms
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
const DAY_MS = 24 * 60 * 60 * 1000;

export function emptyRecord(): MasteryRecord {
	return {
		correct: 0,
		wrong: 0,
		streak: 0,
		status: 'unseen',
		lastSeen: 0,
		easeFactor: 2.5,
		interval: 0,
		repetitions: 0,
		dueDate: 0
	};
}

function hydrateRecord(raw: Partial<MasteryRecord> | undefined): MasteryRecord {
	if (!raw) return emptyRecord();
	return {
		correct: raw.correct ?? 0,
		wrong: raw.wrong ?? 0,
		streak: raw.streak ?? 0,
		status: raw.status ?? 'unseen',
		lastSeen: raw.lastSeen ?? 0,
		easeFactor: typeof raw.easeFactor === 'number' ? raw.easeFactor : 2.5,
		interval: typeof raw.interval === 'number' ? raw.interval : 0,
		repetitions: typeof raw.repetitions === 'number' ? raw.repetitions : 0,
		dueDate: typeof raw.dueDate === 'number' ? raw.dueDate : 0
	};
}

export function loadMasteryMap(): MasteryMap {
	if (typeof localStorage === 'undefined') return {};
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (raw) {
			const parsed = JSON.parse(raw) as Record<string, Partial<MasteryRecord>>;
			const hydrated: MasteryMap = {};
			for (const [k, v] of Object.entries(parsed)) {
				hydrated[k] = hydrateRecord(v);
			}
			return hydrated;
		}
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
				const known = c >= 3 && w === 0;
				migrated[`kana:${char}`] = {
					correct: c,
					wrong: w,
					streak: known ? c : 0,
					status: w > 0 && w >= c ? 'flagged' : known ? 'known' : 'learning',
					lastSeen: Date.now(),
					easeFactor: 2.5,
					interval: known ? 6 : 1,
					repetitions: known ? 2 : 0,
					dueDate: known ? Date.now() + 6 * DAY_MS : Date.now()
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
	notifyStoreChanged('mastery', map);
}

export function getRecord(map: MasteryMap, key: string): MasteryRecord {
	return hydrateRecord(map[key]);
}

/**
 * Records an attempt and updates true SM-2 spaced repetition scheduling.
 */
export function recordAttempt(map: MasteryMap, key: string, isCorrect: boolean): MasteryMap {
	const prev = getRecord(map, key);
	const now = Date.now();
	const nextStreak = isCorrect ? prev.streak + 1 : 0;
	const nextCorrect = prev.correct + (isCorrect ? 1 : 0);
	const nextWrong = prev.wrong + (isCorrect ? 0 : 1);

	const quality = isCorrect ? 5 : 1;
	let { easeFactor, interval, repetitions } = prev;

	if (!isCorrect) {
		repetitions = 0;
		interval = 0;
	} else {
		if (repetitions === 0) interval = 1;
		else if (repetitions === 1) interval = 6;
		else interval = Math.max(1, Math.round(interval * easeFactor));
		repetitions += 1;
	}

	easeFactor = Math.max(
		1.3,
		easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))
	);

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
			lastSeen: now,
			easeFactor,
			interval,
			repetitions,
			dueDate: isCorrect ? now + interval * DAY_MS : now
		}
	};
	saveMasteryMap(next);
	// Automatically resolve a tracked mistake once the item reaches Known status (3+ streak)
	if (nextStatus === 'known') {
		const log = loadMistakeLog();
		if (log[key]) {
			clearMistake(log, key);
		}
	}
	return next;
}

export function setManualStatus(
	map: MasteryMap,
	key: string,
	status: 'known' | 'flagged'
): MasteryMap {
	const prev = getRecord(map, key);
	const now = Date.now();
	const next: MasteryMap = {
		...map,
		[key]: {
			...prev,
			status,
			streak: status === 'known' ? Math.max(prev.streak, 3) : 0,
			interval: status === 'known' ? Math.max(prev.interval, 6) : 0,
			repetitions: status === 'known' ? Math.max(prev.repetitions, 2) : 0,
			dueDate: status === 'known' ? now + Math.max(prev.interval, 6) * DAY_MS : now,
			lastSeen: now
		}
	};
	saveMasteryMap(next);
	if (status === 'known') {
		const log = loadMistakeLog();
		if (log[key]) {
			clearMistake(log, key);
		}
	}
	return next;
}

export function isWeakOrFlagged(rec: MasteryRecord): boolean {
	if (rec.status === 'flagged') return true;
	if (rec.status === 'known') return false;
	return rec.wrong > 0 && rec.streak < 2;
}

/**
 * True if an already-studied item's SM-2 spaced repetition review timer is now due.
 */
export function isDueForSrs(rec: MasteryRecord, now = Date.now()): boolean {
	if (rec.status === 'unseen' || rec.lastSeen === 0) return false;
	return rec.dueDate > 0 && rec.dueDate <= now;
}

/**
 * Computes a priority score for grinding: flagged & high-miss-rate items rise to the top.
 */
export function weaknessScore(rec: MasteryRecord): number {
	const total = rec.correct + rec.wrong;
	const missRate = total > 0 ? rec.wrong / total : 0;
	const flagBoost = rec.status === 'flagged' ? 10 : 0;
	const dueBoost = isDueForSrs(rec) ? 4 : 0;
	return flagBoost + dueBoost + rec.wrong * 2 + missRate * 5 - rec.streak;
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
	notifyStoreChanged('mistakes', log);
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

export function countByStatus(
	map: MasteryMap,
	keys: string[]
): {
	known: number;
	weak: number;
	due: number;
	learning: number;
	unseen: number;
} {
	let known = 0;
	let weak = 0;
	let due = 0;
	let learning = 0;
	let unseen = 0;
	const now = Date.now();
	for (const k of keys) {
		const rec = getRecord(map, k);
		if (isDueForSrs(rec, now)) due++;
		if (rec.status === 'known') known++;
		else if (isWeakOrFlagged(rec)) weak++;
		else if (rec.status === 'learning') learning++;
		else unseen++;
	}
	return { known, weak, due, learning, unseen };
}
