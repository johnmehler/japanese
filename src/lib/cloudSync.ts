import type { SupabaseClient } from '@supabase/supabase-js';
import { scheduleDesktopSrsPush } from './desktop';
import { readLocalJson, writeLocalJson } from './utils';

export type SyncStatus = 'local-only' | 'syncing' | 'synced' | 'offline' | 'error';
export interface SyncSnapshot { status: SyncStatus; lastSyncedAt: number | null; lastError: string | null; pendingCount: number; }
export const SYNC_UPDATED_EVENT = 'nihongo:sync-updated';

const SYNC_META_KEY = 'nihongo:sync-meta:v1';
interface SyncMeta { lastUserId: string | null; dirtyKeys: Record<string, number>; lastSyncedAt: number | null; }
type Rec = Record<string, unknown>;

const FIXED_STORES: Record<string, string> = {
	path: 'nihongo:fluency-path:v1',
	mastery: 'nihongo:mastery:v1',
	mistakes: 'nihongo:mistakes:v1',
	transcript: 'nihongo:transcript:v1',
	socratic: 'nihongo:socratic:v1',
	conversations: 'nihongo:conversations:v1'
};

export const srsPrefixToStoreKey = (prefix: string) => `srs_${prefix.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

function toLsKey(storeKey: string): string | null {
	if (FIXED_STORES[storeKey]) return FIXED_STORES[storeKey];
	if (storeKey === 'srs_kanji_meaning') return 'srs:kanji:meaning';
	if (storeKey === 'srs_kanji_reading') return 'srs:kanji:reading';
	return storeKey.startsWith('srs_') ? `srs:${storeKey.slice(4).replace(/_/g, ':')}` : null;
}

function discoverStoreKeys(): string[] {
	const keys = new Set(Object.keys(FIXED_STORES));
	if (typeof localStorage === 'undefined') return [...keys];
	try {
		for (let i = 0; i < localStorage.length; i++) {
			const k = localStorage.key(i);
			if (k?.startsWith('srs:')) keys.add(srsPrefixToStoreKey(k.slice(4)));
		}
	} catch { /* ignore */ }
	return [...keys];
}

function loadMeta(): SyncMeta {
	const p = readLocalJson<Partial<SyncMeta>>(SYNC_META_KEY);
	return {
		lastUserId: typeof p?.lastUserId === 'string' ? p.lastUserId : null,
		dirtyKeys: p?.dirtyKeys ?? {},
		lastSyncedAt: typeof p?.lastSyncedAt === 'number' ? p.lastSyncedAt : null
	};
}

const readStore = (k: string): unknown => { const lk = toLsKey(k); return lk ? readLocalJson(lk) : null; };
const writeStore = (k: string, v: unknown) => { const lk = toLsKey(k); if (lk) writeLocalJson(lk, v); };
const maxDate = (a: unknown, b: unknown) => {
	const sa = typeof a === 'string' ? a : null, sb = typeof b === 'string' ? b : null;
	return sa && sb ? (sa >= sb ? sa : sb) : (sa ?? sb);
};
const mergeMaxNum = (a: Record<string, number>, b: Record<string, number>) => {
	const out = { ...a };
	for (const [k, v] of Object.entries(b)) out[k] = Math.max(out[k] ?? 0, v ?? 0);
	return out;
};

function hasData(storeKey: string, payload: unknown): boolean {
	if (!payload || typeof payload !== 'object') return false;
	const o = payload as Rec;
	if (storeKey === 'path') {
		return Boolean(o.calibrated || Number(o.totalReviews ?? 0) > 0 ||
			Object.keys((o.unitMastery as object) ?? {}).length > 0 || Object.keys((o.srsCards as object) ?? {}).length > 0);
	}
	if (storeKey === 'transcript') return Array.isArray(o.attempts) && o.attempts.length > 0;
	if (storeKey === 'socratic') return Object.keys((o.levels as object) ?? {}).length > 0 || Object.keys((o.sessions as object) ?? {}).length > 0;
	if (storeKey === 'conversations') return Object.keys((o.completed as object) ?? {}).length > 0 || Object.keys((o.threads as object) ?? {}).length > 0;
	return Object.keys(o).length > 0;
}

function mergeCards(a: Record<string, Rec>, b: Record<string, Rec>): Record<string, Rec> {
	const out = { ...a };
	for (const [id, bc] of Object.entries(b)) {
		const ac = out[id];
		if (!ac || Number(bc.repetitions ?? 0) > Number(ac.repetitions ?? 0) ||
			(Number(bc.repetitions ?? 0) === Number(ac.repetitions ?? 0) && Number(bc.dueDate ?? 0) > Number(ac.dueDate ?? 0))) {
			out[id] = bc;
		}
	}
	return out;
}

function mergePayloads(storeKey: string, localVal: unknown, cloudVal: unknown): unknown {
	if (!localVal || typeof localVal !== 'object') return cloudVal;
	if (!cloudVal || typeof cloudVal !== 'object') return localVal;
	const a = localVal as Rec, b = cloudVal as Rec;

	if (storeKey === 'path') {
		const aRead = (a.lessonsRead ?? {}) as Record<string, boolean>, bRead = (b.lessonsRead ?? {}) as Record<string, boolean>;
		const lessonsRead = Object.fromEntries([...new Set([...Object.keys(aRead), ...Object.keys(bRead)])].map((k) => [k, Boolean(aRead[k] || bRead[k])]));
		return {
			...b, ...a,
			calibrated: Boolean(a.calibrated || b.calibrated),
			currentUnitIndex: Math.max(Number(a.currentUnitIndex ?? 0), Number(b.currentUnitIndex ?? 0)),
			unitMastery: mergeMaxNum((a.unitMastery ?? {}) as Record<string, number>, (b.unitMastery ?? {}) as Record<string, number>),
			lessonsRead,
			srsCards: mergeCards((a.srsCards ?? {}) as Record<string, Rec>, (b.srsCards ?? {}) as Record<string, Rec>),
			showKanjiPeek: Boolean(b.showKanjiPeek ?? a.showKanjiPeek),
			streakDays: Math.max(Number(a.streakDays ?? 0), Number(b.streakDays ?? 0)),
			lastStudyDate: maxDate(a.lastStudyDate, b.lastStudyDate),
			totalReviews: Math.max(Number(a.totalReviews ?? 0), Number(b.totalReviews ?? 0))
		};
	}
	if (storeKey === 'mastery') {
		const out = { ...(a as Record<string, Rec>) };
		for (const [k, br] of Object.entries(b as Record<string, Rec>)) {
			const ar = out[k];
			if (!ar || Number(br.lastSeen ?? 0) > Number(ar.lastSeen ?? 0) ||
				(Number(br.lastSeen ?? 0) === Number(ar.lastSeen ?? 0) &&
					Number(br.correct ?? 0) + Number(br.wrong ?? 0) > Number(ar.correct ?? 0) + Number(ar.wrong ?? 0))) {
				out[k] = br;
			}
		}
		return out;
	}
	if (storeKey === 'mistakes') {
		const out = { ...(a as Record<string, Rec>) };
		for (const [k, be] of Object.entries(b as Record<string, Rec>)) {
			const ae = out[k];
			out[k] = !ae ? be : {
				...(Number(be.lastMissedAt ?? 0) >= Number(ae.lastMissedAt ?? 0) ? be : ae),
				missCount: Math.max(Number(ae.missCount ?? 0), Number(be.missCount ?? 0))
			};
		}
		return out;
	}
	if (storeKey === 'transcript') {
		const bySig = new Map<string, Rec>();
		for (const att of [...((a.attempts as Rec[]) ?? []), ...((b.attempts as Rec[]) ?? [])]) {
			const sig = `${String(att.assessmentId ?? '')}:${String(att.date ?? '')}`;
			if (!bySig.has(sig)) bySig.set(sig, att);
		}
		const attempts = [...bySig.values()].sort((x, y) => Number(y.date ?? 0) - Number(x.date ?? 0)).slice(0, 50);
		const best: Record<string, Rec> = { ...((b.bestByAssessment as Record<string, Rec>) ?? {}), ...((a.bestByAssessment as Record<string, Rec>) ?? {}) };
		const pickBest = (id: string, cand: Rec) => {
			const prev = best[id];
			if (!prev || Number(cand.finalPercent ?? 0) > Number(prev.finalPercent ?? -1) || (!prev.passed && Boolean(cand.passed))) best[id] = cand;
		};
		for (const [id, bb] of Object.entries((b.bestByAssessment as Record<string, Rec>) ?? {})) pickBest(id, bb);
		for (const att of [...attempts].reverse()) if (att.assessmentId) pickBest(String(att.assessmentId), att);
		return { attempts, bestByAssessment: best };
	}
	if (storeKey === 'socratic') {
		const sessions: Record<string, Rec[]> = { ...((a.sessions as Record<string, Rec[]>) ?? {}) };
		for (const [sid, msgs] of Object.entries((b.sessions as Record<string, Rec[]>) ?? {})) {
			if (!sessions[sid] || msgs.length > sessions[sid].length) sessions[sid] = msgs;
		}
		return {
			...b, ...a,
			levels: mergeMaxNum((a.levels ?? {}) as Record<string, number>, (b.levels ?? {}) as Record<string, number>),
			notes: [...new Set([...((b.notes as string[]) ?? []), ...((a.notes as string[]) ?? [])])].slice(-20),
			sessions,
			knowledgeOverrides: { ...((b.knowledgeOverrides as Record<string, boolean>) ?? {}), ...((a.knowledgeOverrides as Record<string, boolean>) ?? {}) },
			streakDays: Math.max(Number(a.streakDays ?? 0), Number(b.streakDays ?? 0)),
			totalSessions: Math.max(Number(a.totalSessions ?? 0), Number(b.totalSessions ?? 0)),
			lastStudyDate: maxDate(a.lastStudyDate, b.lastStudyDate)
		};
	}
	if (storeKey === 'conversations') {
		const completed = { ...((b.completed as Record<string, Rec>) ?? {}), ...((a.completed as Record<string, Rec>) ?? {}) };
		const threads: Record<string, Rec[]> = { ...((a.threads as Record<string, Rec[]>) ?? {}) };
		for (const [cid, msgs] of Object.entries((b.threads as Record<string, Rec[]>) ?? {})) {
			if (!threads[cid] || msgs.length > threads[cid].length) threads[cid] = msgs;
		}
		const objectivesByScenario: Record<string, number[]> = { ...((b.objectivesByScenario as Record<string, number[]>) ?? {}) };
		for (const [cid, arr] of Object.entries((a.objectivesByScenario as Record<string, number[]>) ?? {})) {
			objectivesByScenario[cid] = [...new Set([...(objectivesByScenario[cid] ?? []), ...(arr ?? [])])];
		}
		return { ...b, ...a, completed, threads, objectivesByScenario };
	}
	if (storeKey.startsWith('srs_')) return mergeCards(a as Record<string, Rec>, b as Record<string, Rec>);
	return cloudVal;
}

let activeClient: SupabaseClient | null = null;
let activeUserId: string | null = null;
let syncStatus: SyncStatus = 'local-only';
let lastSyncedAt: number | null = null;
let lastError: string | null = null;
let lastPullAt = 0;
let activeSyncPromise: Promise<void> | null = null;

const pending = new Map<string, unknown>();
const writeGens = new Map<string, number>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Set<(snap: SyncSnapshot) => void>();

export const getSyncSnapshot = (): SyncSnapshot => ({ status: syncStatus, lastSyncedAt, lastError, pendingCount: pending.size });

function emit() {
	const snap = getSyncSnapshot();
	for (const fn of listeners) try { fn(snap); } catch { /* ignore */ }
}

export function subscribeSyncStatus(fn: (snap: SyncSnapshot) => void): () => void {
	listeners.add(fn);
	fn(getSyncSnapshot());
	return () => { listeners.delete(fn); };
}

export function notifyStoreChanged(storeKey: string, payload: unknown): void {
	if (typeof window === 'undefined') return;
	const meta = loadMeta();
	meta.dirtyKeys[storeKey] = Date.now();
	writeLocalJson(SYNC_META_KEY, meta);
	writeGens.set(storeKey, (writeGens.get(storeKey) ?? 0) + 1);
	scheduleDesktopSrsPush();
	if (!activeClient || !activeUserId) return;

	pending.set(storeKey, payload);
	const t = timers.get(storeKey);
	if (t) clearTimeout(t);
	timers.set(storeKey, setTimeout(() => { timers.delete(storeKey); void pushSingleStore(storeKey); }, 350));
	emit();
}

async function pushSingleStore(storeKey: string): Promise<boolean> {
	if (!activeClient || !activeUserId) return false;
	const payload = pending.get(storeKey);
	if (payload === undefined) return true;
	const uid = activeUserId, gen = writeGens.get(storeKey) ?? 0;

	pending.delete(storeKey);
	syncStatus = 'syncing';
	lastError = null;
	emit();

	try {
		const { error } = await activeClient.from('user_sync_state').upsert({ user_id: uid, store_key: storeKey, payload }, { onConflict: 'user_id,store_key' });
		if (error) throw error;
		if ((writeGens.get(storeKey) ?? 0) === gen) {
			const meta = loadMeta();
			delete meta.dirtyKeys[storeKey];
			meta.lastUserId = uid;
			meta.lastSyncedAt = Date.now();
			writeLocalJson(SYNC_META_KEY, meta);
			lastSyncedAt = meta.lastSyncedAt;
		}
		syncStatus = pending.size > 0 ? 'syncing' : 'synced';
		lastError = null;
		emit();
		return true;
	} catch (err) {
		if (activeUserId === uid && (writeGens.get(storeKey) ?? 0) === gen) pending.set(storeKey, payload);
		syncStatus = typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error';
		lastError = err instanceof Error ? err.message : 'Sync upload failed.';
		emit();
		return false;
	}
}

export async function flushPendingSyncs(): Promise<void> {
	for (const t of timers.values()) clearTimeout(t);
	timers.clear();
	if (!activeClient || !activeUserId || pending.size === 0) return;
	await Promise.all([...pending.keys()].map(pushSingleStore));
}

export async function syncWithCloud(mode: 'initial' | 'refresh' = 'refresh'): Promise<void> {
	if (typeof window === 'undefined' || !activeClient || !activeUserId) return;
	if (activeSyncPromise) return activeSyncPromise;
	const now = Date.now();
	if (mode === 'refresh' && now - lastPullAt < 10_000 && pending.size === 0) return;
	lastPullAt = now;
	activeSyncPromise = runSync(mode).finally(() => { activeSyncPromise = null; });
	return activeSyncPromise;
}

async function runSync(mode: 'initial' | 'refresh'): Promise<void> {
	if (!activeClient || !activeUserId) return;
	const uid = activeUserId;
	syncStatus = 'syncing';
	lastError = null;
	emit();

	try {
		if (mode === 'refresh' && pending.size > 0) await flushPendingSyncs();
		const { data, error } = await activeClient.from('user_sync_state').select('store_key, payload, updated_at').eq('user_id', uid);
		if (error) throw error;
		if (activeUserId !== uid) return;

		const cloudMap = new Map<string, unknown>((data ?? []).filter((r) => typeof r.store_key === 'string').map((r) => [r.store_key, r.payload]));
		const meta = loadMeta();
		const isNewDevice = meta.lastUserId !== uid;
		const switchedAccount = Boolean(meta.lastUserId && meta.lastUserId !== uid);
		const toUpload: { user_id: string; store_key: string; payload: unknown }[] = [];
		const syncedKeys: string[] = [];
		let changedLocal = false;

		for (const k of new Set([...discoverStoreKeys(), ...cloudMap.keys()])) {
			if (pending.has(k)) continue;
			const cloudVal = cloudMap.get(k), localVal = readStore(k);
			const hasCloud = cloudVal !== undefined && hasData(k, cloudVal);
			const hasLocal = localVal !== null && hasData(k, localVal);
			const isDirty = Boolean(meta.dirtyKeys[k]);

			if (switchedAccount) {
				if (cloudVal !== undefined) { writeStore(k, cloudVal); changedLocal = true; }
			} else if (isDirty && localVal !== null && !hasLocal && !isNewDevice) {
				toUpload.push({ user_id: uid, store_key: k, payload: localVal });
			} else if (hasCloud && !hasLocal) {
				writeStore(k, cloudVal); changedLocal = true;
			} else if (!hasCloud && hasLocal) {
				toUpload.push({ user_id: uid, store_key: k, payload: localVal });
			} else if (hasCloud && hasLocal) {
				if (isNewDevice) {
					const merged = mergePayloads(k, localVal, cloudVal);
					writeStore(k, merged); changedLocal = true;
					toUpload.push({ user_id: uid, store_key: k, payload: merged });
				} else if (isDirty) {
					const resolved = k === 'mistakes' || k === 'socratic' ? localVal : mergePayloads(k, localVal, cloudVal);
					if (resolved !== localVal) { writeStore(k, resolved); changedLocal = true; }
					toUpload.push({ user_id: uid, store_key: k, payload: resolved });
				} else if (JSON.stringify(localVal) !== JSON.stringify(cloudVal)) {
					writeStore(k, cloudVal); changedLocal = true;
				}
			} else if (cloudVal !== undefined && localVal === null) {
				writeStore(k, cloudVal); changedLocal = true;
			}
			syncedKeys.push(k);
		}

		if (toUpload.length) {
			const { error: upErr } = await activeClient.from('user_sync_state').upsert(toUpload, { onConflict: 'user_id,store_key' });
			if (upErr) throw upErr;
		}
		const latest = loadMeta();
		for (const k of syncedKeys) if (!pending.has(k)) delete latest.dirtyKeys[k];
		latest.lastUserId = uid;
		latest.lastSyncedAt = Date.now();
		writeLocalJson(SYNC_META_KEY, latest);

		lastSyncedAt = latest.lastSyncedAt;
		syncStatus = pending.size > 0 ? 'syncing' : 'synced';
		lastError = null;
		emit();
		if (changedLocal && typeof window !== 'undefined') {
			window.dispatchEvent(new CustomEvent(SYNC_UPDATED_EVENT));
			scheduleDesktopSrsPush();
		}
	} catch (err) {
		lastPullAt = 0;
		syncStatus = typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error';
		lastError = err instanceof Error ? err.message : 'Unable to sync with cloud.';
		emit();
	}
}

export async function forceSyncNow(): Promise<void> {
	lastPullAt = 0;
	await flushPendingSyncs();
	await syncWithCloud('refresh');
}

export function bindCloudSync(client: SupabaseClient | null, userId: string | null): void {
	const changed = activeClient !== client || activeUserId !== userId;
	activeClient = client;
	activeUserId = userId;
	if (!client || !userId) {
		for (const t of timers.values()) clearTimeout(t);
		timers.clear();
		pending.clear();
		syncStatus = 'local-only';
		lastError = null;
		emit();
		return;
	}
	if (changed) {
		lastSyncedAt = loadMeta().lastSyncedAt;
		lastPullAt = 0;
		void syncWithCloud('initial');
	}
}

export function getLocalDataSummary() {
	const path = readStore('path') as Rec | null;
	const mastery = readStore('mastery') as Rec | null;
	const mistakes = readStore('mistakes') as Rec | null;
	const transcript = readStore('transcript') as Rec | null;
	return {
		masteredUnits: Object.values((path?.unitMastery ?? {}) as Record<string, number>).filter((l) => l >= 4).length,
		srsCards: path?.srsCards ? Object.keys(path.srsCards as object).length : 0,
		masteryItems: mastery ? Object.keys(mastery).length : 0,
		mistakes: mistakes ? Object.keys(mistakes).length : 0,
		examAttempts: Array.isArray(transcript?.attempts) ? transcript.attempts.length : 0
	};
}
