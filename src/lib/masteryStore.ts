import { notifyStoreChanged } from './cloudSync';
import { readLocalJson, writeLocalJson } from './utils';

export type MasteryStatus = 'unseen' | 'learning' | 'flagged' | 'known';

export interface MasteryRecord {
	correct: number;
	wrong: number;
	streak: number;
	status: MasteryStatus;
	lastSeen: number;
	easeFactor: number;
	interval: number;
	repetitions: number;
	dueDate: number;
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
const DAY_MS = 86_400_000;

export const emptyRecord = (): MasteryRecord => ({
	correct: 0, wrong: 0, streak: 0, status: 'unseen', lastSeen: 0,
	easeFactor: 2.5, interval: 0, repetitions: 0, dueDate: 0
});

const hydrate = (raw?: Partial<MasteryRecord>): MasteryRecord => ({ ...emptyRecord(), ...raw });

export function loadMasteryMap(): MasteryMap {
	const parsed = readLocalJson<Record<string, Partial<MasteryRecord>>>(STORAGE_KEY);
	if (parsed) return Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, hydrate(v)]));

	const legacy = readLocalJson<Record<string, { correct?: number; wrong?: number }>>('letters:stats');
	if (!legacy) return {};
	const now = Date.now();
	const migrated: MasteryMap = {};
	for (const [char, stat] of Object.entries(legacy)) {
		const c = stat?.correct ?? 0;
		const w = stat?.wrong ?? 0;
		const known = c >= 3 && w === 0;
		migrated[`kana:${char}`] = {
			correct: c, wrong: w, streak: known ? c : 0,
			status: w > 0 && w >= c ? 'flagged' : known ? 'known' : 'learning',
			lastSeen: now, easeFactor: 2.5, interval: known ? 6 : 1,
			repetitions: known ? 2 : 0, dueDate: known ? now + 6 * DAY_MS : now
		};
	}
	if (Object.keys(migrated).length) saveMasteryMap(migrated);
	return migrated;
}

export function saveMasteryMap(map: MasteryMap): void {
	writeLocalJson(STORAGE_KEY, map);
	if (typeof localStorage !== 'undefined') notifyStoreChanged('mastery', map);
}

export const getRecord = (map: MasteryMap, key: string): MasteryRecord => hydrate(map[key]);

export function recordAttempt(map: MasteryMap, key: string, isCorrect: boolean): MasteryMap {
	const prev = getRecord(map, key);
	const now = Date.now();
	const streak = isCorrect ? prev.streak + 1 : 0;
	let { easeFactor, interval, repetitions } = prev;
	if (!isCorrect) {
		repetitions = 0;
		interval = 0;
	} else {
		interval = repetitions === 0 ? 1 : repetitions === 1 ? 6 : Math.max(1, Math.round(interval * easeFactor));
		repetitions += 1;
	}
	const q = isCorrect ? 5 : 1;
	easeFactor = Math.max(1.3, easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
	const status: MasteryStatus = !isCorrect
		? 'flagged'
		: streak >= 3 && prev.status !== 'known'
			? 'known'
			: prev.status === 'unseen' || prev.status === 'flagged'
				? 'learning'
				: prev.status;

	const next: MasteryMap = {
		...map,
		[key]: {
			correct: prev.correct + (isCorrect ? 1 : 0),
			wrong: prev.wrong + (isCorrect ? 0 : 1),
			streak, status, lastSeen: now, easeFactor, interval, repetitions,
			dueDate: isCorrect ? now + interval * DAY_MS : now
		}
	};
	saveMasteryMap(next);
	if (status === 'known') {
		const log = loadMistakeLog();
		if (log[key]) clearMistake(log, key);
	}
	return next;
}

export function setManualStatus(map: MasteryMap, key: string, status: 'known' | 'flagged'): MasteryMap {
	const prev = getRecord(map, key);
	const now = Date.now();
	const known = status === 'known';
	const interval = known ? Math.max(prev.interval, 6) : 0;
	const next: MasteryMap = {
		...map,
		[key]: {
			...prev, status,
			streak: known ? Math.max(prev.streak, 3) : 0,
			interval,
			repetitions: known ? Math.max(prev.repetitions, 2) : 0,
			dueDate: known ? now + interval * DAY_MS : now,
			lastSeen: now
		}
	};
	saveMasteryMap(next);
	if (known) {
		const log = loadMistakeLog();
		if (log[key]) clearMistake(log, key);
	}
	return next;
}

export const isWeakOrFlagged = (rec: MasteryRecord): boolean =>
	rec.status === 'flagged' || (rec.status !== 'known' && rec.wrong > 0 && rec.streak < 2);

export const isDueForSrs = (rec: MasteryRecord, now = Date.now()): boolean =>
	rec.status !== 'unseen' && rec.lastSeen !== 0 && rec.dueDate > 0 && rec.dueDate <= now;

export function weaknessScore(rec: MasteryRecord): number {
	const total = rec.correct + rec.wrong;
	return (rec.status === 'flagged' ? 10 : 0) + (isDueForSrs(rec) ? 4 : 0) + rec.wrong * 2 + (total > 0 ? (rec.wrong / total) * 5 : 0) - rec.streak;
}

export const loadMistakeLog = (): Record<string, MistakeEntry> => readLocalJson<Record<string, MistakeEntry>>(MISTAKES_KEY) ?? {};

export function saveMistakeLog(log: Record<string, MistakeEntry>): void {
	writeLocalJson(MISTAKES_KEY, log);
	if (typeof localStorage !== 'undefined') notifyStoreChanged('mistakes', log);
}

export function logMistake(
	log: Record<string, MistakeEntry>,
	entry: { key: string; label: string; expected: string; category: MistakeEntry['category']; wrongInput: string; audioText?: string }
): Record<string, MistakeEntry> {
	const prev = log[entry.key];
	const next: Record<string, MistakeEntry> = {
		...log,
		[entry.key]: {
			key: entry.key, label: entry.label, expected: entry.expected, category: entry.category,
			missCount: (prev?.missCount ?? 0) + 1,
			lastWrongInput: entry.wrongInput.trim() || '(blank)',
			lastMissedAt: Date.now(),
			audioText: entry.audioText ?? prev?.audioText
		}
	};
	saveMistakeLog(next);
	return next;
}

export function clearMistake(log: Record<string, MistakeEntry>, key: string): Record<string, MistakeEntry> {
	if (!log[key]) return log;
	const next = { ...log };
	delete next[key];
	saveMistakeLog(next);
	return next;
}

export const getSortedMistakes = (log: Record<string, MistakeEntry>): MistakeEntry[] =>
	Object.values(log).sort((a, b) => b.missCount - a.missCount || b.lastMissedAt - a.lastMissedAt);

export function countByStatus(map: MasteryMap, keys: string[]) {
	let known = 0, weak = 0, due = 0, learning = 0, unseen = 0;
	const now = Date.now();
	for (const k of keys) {
		const r = getRecord(map, k);
		if (isDueForSrs(r, now)) due++;
		if (r.status === 'known') known++;
		else if (isWeakOrFlagged(r)) weak++;
		else if (r.status === 'learning') learning++;
		else unseen++;
	}
	return { known, weak, due, learning, unseen };
}
