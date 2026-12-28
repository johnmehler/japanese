import type { SupabaseClient } from '@supabase/supabase-js';

export type SyncStatus = 'local-only' | 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncSnapshot {
	status: SyncStatus;
	lastSyncedAt: number | null;
	lastError: string | null;
	pendingCount: number;
}

export const SYNC_UPDATED_EVENT = 'nihongo:sync-updated';

const SYNC_META_KEY = 'nihongo:sync-meta:v1';

interface SyncMeta {
	lastUserId: string | null;
	dirtyKeys: Record<string, number>; // storeKey -> timestamp ms
	lastSyncedAt: number | null;
}

const FIXED_STORES: Record<string, string> = {
	path: 'nihongo:fluency-path:v1',
	mastery: 'nihongo:mastery:v1',
	mistakes: 'nihongo:mistakes:v1',
	transcript: 'nihongo:transcript:v1',
	socratic: 'nihongo:socratic:v1'
};

export function srsPrefixToStoreKey(prefix: string): string {
	return `srs_${prefix.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

function storeKeyToLocalStorageKey(storeKey: string): string | null {
	if (FIXED_STORES[storeKey]) return FIXED_STORES[storeKey];
	if (storeKey === 'srs_kanji_meaning') return 'srs:kanji:meaning';
	if (storeKey === 'srs_kanji_reading') return 'srs:kanji:reading';
	if (storeKey.startsWith('srs_')) {
		return `srs:${storeKey.slice(4).replace(/_/g, ':')}`;
	}
	return null;
}

function discoverAllLocalStoreKeys(): string[] {
	const keys = new Set<string>(Object.keys(FIXED_STORES));
	if (typeof localStorage === 'undefined') return [...keys];
	try {
		for (let i = 0; i < localStorage.length; i++) {
			const lsKey = localStorage.key(i);
			if (lsKey && lsKey.startsWith('srs:')) {
				keys.add(srsPrefixToStoreKey(lsKey.slice(4)));
			}
		}
	} catch {
		// ignore
	}
	return [...keys];
}

function loadSyncMeta(): SyncMeta {
	if (typeof localStorage === 'undefined') {
		return { lastUserId: null, dirtyKeys: {}, lastSyncedAt: null };
	}
	try {
		const raw = localStorage.getItem(SYNC_META_KEY);
		if (!raw) return { lastUserId: null, dirtyKeys: {}, lastSyncedAt: null };
		const parsed = JSON.parse(raw) as Partial<SyncMeta>;
		return {
			lastUserId: typeof parsed.lastUserId === 'string' ? parsed.lastUserId : null,
			dirtyKeys: parsed.dirtyKeys ?? {},
			lastSyncedAt: typeof parsed.lastSyncedAt === 'number' ? parsed.lastSyncedAt : null
		};
	} catch {
		return { lastUserId: null, dirtyKeys: {}, lastSyncedAt: null };
	}
}

function saveSyncMeta(meta: SyncMeta): void {
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
	} catch {
		// ignore
	}
}

function readLocalJson(storeKey: string): unknown | null {
	if (typeof localStorage === 'undefined') return null;
	const lsKey = storeKeyToLocalStorageKey(storeKey);
	if (!lsKey) return null;
	try {
		const raw = localStorage.getItem(lsKey);
		if (!raw) return null;
		return JSON.parse(raw);
	} catch {
		return null;
	}
}

function writeLocalJson(storeKey: string, payload: unknown): void {
	if (typeof localStorage === 'undefined') return;
	const lsKey = storeKeyToLocalStorageKey(storeKey);
	if (!lsKey) return;
	try {
		localStorage.setItem(lsKey, JSON.stringify(payload));
	} catch {
		// ignore quota errors
	}
}

function hasMeaningfulData(storeKey: string, payload: unknown): boolean {
	if (!payload || typeof payload !== 'object') return false;
	const obj = payload as Record<string, unknown>;
	if (storeKey === 'path') {
		return Boolean(
			obj.calibrated ||
				(typeof obj.totalReviews === 'number' && obj.totalReviews > 0) ||
				(obj.unitMastery && Object.keys(obj.unitMastery as object).length > 0) ||
				(obj.srsCards && Object.keys(obj.srsCards as object).length > 0)
		);
	}
	if (storeKey === 'transcript') {
		return Array.isArray(obj.attempts) && obj.attempts.length > 0;
	}
	if (storeKey === 'socratic') {
		const levels = obj.levels as Record<string, unknown> | undefined;
		const sessions = obj.sessions as Record<string, unknown> | undefined;
		return Boolean(
			(levels && Object.keys(levels).length > 0) ||
				(sessions && Object.keys(sessions).length > 0)
		);
	}
	return Object.keys(obj).length > 0;
}

function mergeCardsMap(
	a: Record<string, Record<string, unknown>>,
	b: Record<string, Record<string, unknown>>
): Record<string, Record<string, unknown>> {
	const out: Record<string, Record<string, unknown>> = { ...a };
	for (const [id, bCard] of Object.entries(b)) {
		const aCard = out[id];
		if (!aCard) {
			out[id] = bCard;
			continue;
		}
		const aReps = Number(aCard.repetitions ?? 0);
		const bReps = Number(bCard.repetitions ?? 0);
		const aDue = Number(aCard.dueDate ?? 0);
		const bDue = Number(bCard.dueDate ?? 0);
		if (bReps > aReps || (bReps === aReps && bDue > aDue)) {
			out[id] = bCard;
		}
	}
	return out;
}

function mergePayloads(storeKey: string, localVal: unknown, cloudVal: unknown): unknown {
	if (!localVal || typeof localVal !== 'object') return cloudVal;
	if (!cloudVal || typeof cloudVal !== 'object') return localVal;

	const a = localVal as Record<string, unknown>;
	const b = cloudVal as Record<string, unknown>;

	if (storeKey === 'path') {
		const aMastery = (a.unitMastery ?? {}) as Record<string, number>;
		const bMastery = (b.unitMastery ?? {}) as Record<string, number>;
		const unitMastery: Record<string, number> = { ...aMastery };
		for (const [k, v] of Object.entries(bMastery)) {
			unitMastery[k] = Math.max(unitMastery[k] ?? 0, v ?? 0);
		}

		const aRead = (a.lessonsRead ?? {}) as Record<string, boolean>;
		const bRead = (b.lessonsRead ?? {}) as Record<string, boolean>;
		const lessonsRead: Record<string, boolean> = { ...aRead, ...bRead };
		for (const k of Object.keys(lessonsRead)) {
			lessonsRead[k] = Boolean(aRead[k] || bRead[k]);
		}

		const srsCards = mergeCardsMap(
			(a.srsCards ?? {}) as Record<string, Record<string, unknown>>,
			(b.srsCards ?? {}) as Record<string, Record<string, unknown>>
		);

		const aDate = typeof a.lastStudyDate === 'string' ? a.lastStudyDate : null;
		const bDate = typeof b.lastStudyDate === 'string' ? b.lastStudyDate : null;
		const lastStudyDate = aDate && bDate ? (aDate >= bDate ? aDate : bDate) : (aDate ?? bDate);

		return {
			...b,
			...a,
			calibrated: Boolean(a.calibrated || b.calibrated),
			currentUnitIndex: Math.max(Number(a.currentUnitIndex ?? 0), Number(b.currentUnitIndex ?? 0)),
			unitMastery,
			lessonsRead,
			srsCards,
			showKanjiPeek: Boolean(b.showKanjiPeek ?? a.showKanjiPeek),
			streakDays: Math.max(Number(a.streakDays ?? 0), Number(b.streakDays ?? 0)),
			lastStudyDate,
			totalReviews: Math.max(Number(a.totalReviews ?? 0), Number(b.totalReviews ?? 0))
		};
	}

	if (storeKey === 'mastery') {
		const out: Record<string, Record<string, unknown>> = {
			...(a as Record<string, Record<string, unknown>>)
		};
		for (const [k, bRec] of Object.entries(b as Record<string, Record<string, unknown>>)) {
			const aRec = out[k];
			if (!aRec) {
				out[k] = bRec;
				continue;
			}
			const aSeen = Number(aRec.lastSeen ?? 0);
			const bSeen = Number(bRec.lastSeen ?? 0);
			if (bSeen > aSeen) {
				out[k] = bRec;
			} else if (bSeen === aSeen) {
				const aTot = Number(aRec.correct ?? 0) + Number(aRec.wrong ?? 0);
				const bTot = Number(bRec.correct ?? 0) + Number(bRec.wrong ?? 0);
				if (bTot > aTot) out[k] = bRec;
			}
		}
		return out;
	}

	if (storeKey === 'mistakes') {
		const out: Record<string, Record<string, unknown>> = {
			...(a as Record<string, Record<string, unknown>>)
		};
		for (const [k, bEntry] of Object.entries(b as Record<string, Record<string, unknown>>)) {
			const aEntry = out[k];
			if (!aEntry) {
				out[k] = bEntry;
				continue;
			}
			const aAt = Number(aEntry.lastMissedAt ?? 0);
			const bAt = Number(bEntry.lastMissedAt ?? 0);
			out[k] = {
				...(bAt >= aAt ? bEntry : aEntry),
				missCount: Math.max(Number(aEntry.missCount ?? 0), Number(bEntry.missCount ?? 0))
			};
		}
		return out;
	}

	if (storeKey === 'transcript') {
		const aAttempts = Array.isArray(a.attempts) ? (a.attempts as Record<string, unknown>[]) : [];
		const bAttempts = Array.isArray(b.attempts) ? (b.attempts as Record<string, unknown>[]) : [];
		const bySig = new Map<string, Record<string, unknown>>();
		for (const att of [...aAttempts, ...bAttempts]) {
			const sig = `${String(att.assessmentId ?? '')}:${String(att.date ?? '')}`;
			if (!bySig.has(sig)) bySig.set(sig, att);
		}
		const attempts = [...bySig.values()]
			.sort((x, y) => Number(y.date ?? 0) - Number(x.date ?? 0))
			.slice(0, 50);

		const bestByAssessment: Record<string, Record<string, unknown>> = {
			...((b.bestByAssessment ?? {}) as Record<string, Record<string, unknown>>),
			...((a.bestByAssessment ?? {}) as Record<string, Record<string, unknown>>)
		};
		for (const [id, bBest] of Object.entries(
			(b.bestByAssessment ?? {}) as Record<string, Record<string, unknown>>
		)) {
			const prev = bestByAssessment[id];
			const score = Number(bBest?.finalPercent ?? 0);
			const prevScore = Number(prev?.finalPercent ?? -1);
			if (!prev || score > prevScore || (!prev.passed && Boolean(bBest?.passed))) {
				bestByAssessment[id] = bBest;
			}
		}
		for (const att of [...attempts].reverse()) {
			const id = String(att.assessmentId ?? '');
			if (!id) continue;
			const prev = bestByAssessment[id];
			const score = Number(att.finalPercent ?? 0);
			const prevScore = Number(prev?.finalPercent ?? -1);
			if (!prev || score > prevScore || (!prev.passed && Boolean(att.passed))) {
				bestByAssessment[id] = att;
			}
		}
		return { attempts, bestByAssessment };
	}

	if (storeKey === 'socratic') {
		const aLevels = (a.levels ?? {}) as Record<string, number>;
		const bLevels = (b.levels ?? {}) as Record<string, number>;
		const levels: Record<string, number> = { ...aLevels };
		for (const [k, v] of Object.entries(bLevels)) {
			levels[k] = Math.max(levels[k] ?? 0, v ?? 0);
		}

		const aNotes = Array.isArray(a.notes) ? (a.notes as string[]) : [];
		const bNotes = Array.isArray(b.notes) ? (b.notes as string[]) : [];
		const notes = [...new Set([...bNotes, ...aNotes])].slice(-20);

		const aSess = (a.sessions ?? {}) as Record<string, Record<string, unknown>[]>;
		const bSess = (b.sessions ?? {}) as Record<string, Record<string, unknown>[]>;
		const sessions: Record<string, Record<string, unknown>[]> = { ...aSess };
		for (const [stageId, msgs] of Object.entries(bSess)) {
			const existing = sessions[stageId];
			if (!existing || msgs.length > existing.length) {
				sessions[stageId] = msgs;
			}
		}

		const aDate = typeof a.lastStudyDate === 'string' ? a.lastStudyDate : null;
		const bDate = typeof b.lastStudyDate === 'string' ? b.lastStudyDate : null;
		const lastStudyDate = aDate && bDate ? (aDate >= bDate ? aDate : bDate) : (aDate ?? bDate);

		const knowledgeOverrides = {
			...((b.knowledgeOverrides ?? {}) as Record<string, boolean>),
			...((a.knowledgeOverrides ?? {}) as Record<string, boolean>)
		};

		return {
			...b,
			...a,
			levels,
			notes,
			sessions,
			knowledgeOverrides,
			streakDays: Math.max(Number(a.streakDays ?? 0), Number(b.streakDays ?? 0)),
			totalSessions: Math.max(Number(a.totalSessions ?? 0), Number(b.totalSessions ?? 0)),
			lastStudyDate
		};
	}

	if (storeKey.startsWith('srs_')) {
		return mergeCardsMap(
			a as Record<string, Record<string, unknown>>,
			b as Record<string, Record<string, unknown>>
		);
	}

	return cloudVal;
}

// Runtime singleton state (browser only)
let activeClient: SupabaseClient | null = null;
let activeUserId: string | null = null;
let syncStatus: SyncStatus = 'local-only';
let lastSyncedAt: number | null = null;
let lastError: string | null = null;
let lastPullAt = 0;
let activeSyncPromise: Promise<void> | null = null;

const pendingPayloads = new Map<string, unknown>();
const writeGenerations = new Map<string, number>();
const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Set<(snap: SyncSnapshot) => void>();

function emitSnapshot() {
	const snap: SyncSnapshot = {
		status: syncStatus,
		lastSyncedAt,
		lastError,
		pendingCount: pendingPayloads.size
	};
	for (const fn of listeners) {
		try {
			fn(snap);
		} catch {
			// ignore listener error
		}
	}
}

export function getSyncSnapshot(): SyncSnapshot {
	return {
		status: syncStatus,
		lastSyncedAt,
		lastError,
		pendingCount: pendingPayloads.size
	};
}

export function subscribeSyncStatus(fn: (snap: SyncSnapshot) => void): () => void {
	listeners.add(fn);
	fn(getSyncSnapshot());
	return () => {
		listeners.delete(fn);
	};
}

function dispatchLocalReload() {
	if (typeof window !== 'undefined') {
		window.dispatchEvent(new CustomEvent(SYNC_UPDATED_EVENT));
	}
}

/**
 * Called automatically by localStorage store writers whenever data changes.
 */
export function notifyStoreChanged(storeKey: string, payload: unknown): void {
	if (typeof window === 'undefined') return;

	const meta = loadSyncMeta();
	meta.dirtyKeys[storeKey] = Date.now();
	saveSyncMeta(meta);
	writeGenerations.set(storeKey, (writeGenerations.get(storeKey) ?? 0) + 1);

	if (!activeClient || !activeUserId) {
		return;
	}

	pendingPayloads.set(storeKey, payload);
	const existingTimer = debounceTimers.get(storeKey);
	if (existingTimer) clearTimeout(existingTimer);

	debounceTimers.set(
		storeKey,
		setTimeout(() => {
			debounceTimers.delete(storeKey);
			void pushSingleStore(storeKey);
		}, 350)
	);
	emitSnapshot();
}

async function pushSingleStore(storeKey: string): Promise<boolean> {
	if (!activeClient || !activeUserId) return false;
	const payload = pendingPayloads.get(storeKey);
	if (payload === undefined) return true;

	const pushUserId = activeUserId;
	const pushGen = writeGenerations.get(storeKey) ?? 0;

	pendingPayloads.delete(storeKey);
	syncStatus = 'syncing';
	lastError = null;
	emitSnapshot();

	try {
		const { error } = await activeClient.from('user_sync_state').upsert(
			{
				user_id: pushUserId,
				store_key: storeKey,
				payload
			},
			{ onConflict: 'user_id,store_key' }
		);

		if (error) throw error;

		// Only clear dirty flag if no newer local write occurred while this push was in flight
		if ((writeGenerations.get(storeKey) ?? 0) === pushGen) {
			const meta = loadSyncMeta();
			delete meta.dirtyKeys[storeKey];
			meta.lastUserId = pushUserId;
			meta.lastSyncedAt = Date.now();
			saveSyncMeta(meta);
			lastSyncedAt = meta.lastSyncedAt;
		}

		syncStatus = pendingPayloads.size > 0 ? 'syncing' : 'synced';
		lastError = null;
		emitSnapshot();
		return true;
	} catch (err) {
		// Only re-queue stale payload if no newer write has superseded it and user hasn't signed out
		if (activeUserId === pushUserId && (writeGenerations.get(storeKey) ?? 0) === pushGen) {
			pendingPayloads.set(storeKey, payload);
		}
		const offline = typeof navigator !== 'undefined' && !navigator.onLine;
		syncStatus = offline ? 'offline' : 'error';
		lastError = err instanceof Error ? err.message : 'Sync upload failed.';
		emitSnapshot();
		return false;
	}
}

export async function flushPendingSyncs(): Promise<void> {
	for (const timer of debounceTimers.values()) {
		clearTimeout(timer);
	}
	debounceTimers.clear();

	if (!activeClient || !activeUserId || pendingPayloads.size === 0) return;
	const keys = [...pendingPayloads.keys()];
	await Promise.all(keys.map((k) => pushSingleStore(k)));
}

/**
 * Pulls user sync rows from Supabase and reconciles with localStorage.
 * - mode='initial': runs on sign-in / app boot (imports existing localStorage if cloud is empty, merges if both have data).
 * - mode='refresh': runs on tab focus / manual Sync Now (flushes dirty writes first, then pulls latest from cloud).
 */
export async function syncWithCloud(mode: 'initial' | 'refresh' = 'refresh'): Promise<void> {
	if (typeof window === 'undefined' || !activeClient || !activeUserId) return;
	if (activeSyncPromise) return activeSyncPromise;

	const now = Date.now();
	if (mode === 'refresh' && now - lastPullAt < 10_000 && pendingPayloads.size === 0) {
		return;
	}
	lastPullAt = now;

	activeSyncPromise = runSyncWithCloud(mode).finally(() => {
		activeSyncPromise = null;
	});
	return activeSyncPromise;
}

async function runSyncWithCloud(mode: 'initial' | 'refresh'): Promise<void> {
	if (!activeClient || !activeUserId) return;
	const syncUserId = activeUserId;

	syncStatus = 'syncing';
	lastError = null;
	emitSnapshot();

	try {
		if (mode === 'refresh' && pendingPayloads.size > 0) {
			await flushPendingSyncs();
		}

		const { data, error } = await activeClient
			.from('user_sync_state')
			.select('store_key, payload, updated_at')
			.eq('user_id', syncUserId);

		if (error) throw error;
		if (activeUserId !== syncUserId) return; // User signed out while pulling

		const cloudMap = new Map<string, unknown>();
		for (const row of data ?? []) {
			if (typeof row.store_key === 'string') {
				cloudMap.set(row.store_key, row.payload);
			}
		}

		const meta = loadSyncMeta();
		const isNewDeviceOrAccount = meta.lastUserId !== syncUserId;
		const isDifferentPreviousAccount = Boolean(meta.lastUserId && meta.lastUserId !== syncUserId);
		const allKeys = new Set<string>([...discoverAllLocalStoreKeys(), ...cloudMap.keys()]);

		const toUpload: { user_id: string; store_key: string; payload: unknown }[] = [];
		const syncedKeys: string[] = [];
		let changedLocal = false;

		for (const storeKey of allKeys) {
			if (pendingPayloads.has(storeKey)) continue;

			const cloudVal = cloudMap.get(storeKey);
			const localVal = readLocalJson(storeKey);
			const hasCloud = cloudVal !== undefined && hasMeaningfulData(storeKey, cloudVal);
			const hasLocal = localVal !== null && hasMeaningfulData(storeKey, localVal);
			const isDirty = Boolean(meta.dirtyKeys[storeKey]);

			// If switching to a different signed-in account on the same browser, never bleed the prior account's local state into the new account
			if (isDifferentPreviousAccount) {
				if (cloudVal !== undefined) {
					writeLocalJson(storeKey, cloudVal);
					changedLocal = true;
				}
				syncedKeys.push(storeKey);
				continue;
			}

			// Respect intentional local clears (e.g. clearing all mistakes -> {}) when dirty on the same account
			if (isDirty && localVal !== null && !hasLocal && !isNewDeviceOrAccount) {
				toUpload.push({
					user_id: syncUserId,
					store_key: storeKey,
					payload: localVal
				});
				syncedKeys.push(storeKey);
				continue;
			}

			if (hasCloud && !hasLocal) {
				writeLocalJson(storeKey, cloudVal);
				changedLocal = true;
			} else if (!hasCloud && hasLocal) {
				toUpload.push({
					user_id: syncUserId,
					store_key: storeKey,
					payload: localVal
				});
			} else if (hasCloud && hasLocal) {
				if (isNewDeviceOrAccount) {
					const merged = mergePayloads(storeKey, localVal, cloudVal);
					writeLocalJson(storeKey, merged);
					changedLocal = true;
					toUpload.push({
						user_id: syncUserId,
						store_key: storeKey,
						payload: merged
					});
				} else if (isDirty) {
					// On same account, dirty deletion-capable stores (mistakes / socratic overrides) let local win so cleared entries aren't resurrected
					const resolved =
						storeKey === 'mistakes' || storeKey === 'socratic'
							? localVal
							: mergePayloads(storeKey, localVal, cloudVal);
					if (resolved !== localVal) {
						writeLocalJson(storeKey, resolved);
						changedLocal = true;
					}
					toUpload.push({
						user_id: syncUserId,
						store_key: storeKey,
						payload: resolved
					});
				} else {
					const prevStr = JSON.stringify(localVal);
					const nextStr = JSON.stringify(cloudVal);
					if (prevStr !== nextStr) {
						writeLocalJson(storeKey, cloudVal);
						changedLocal = true;
					}
				}
			} else if (cloudVal !== undefined && localVal === null) {
				writeLocalJson(storeKey, cloudVal);
				changedLocal = true;
			}
			syncedKeys.push(storeKey);
		}

		if (toUpload.length > 0) {
			const { error: upsertErr } = await activeClient
				.from('user_sync_state')
				.upsert(toUpload, { onConflict: 'user_id,store_key' });
			if (upsertErr) throw upsertErr;
		}

		// Clear only dirtyKeys we actually reconciled (never wipe writes made mid-sync!)
		const latestMeta = loadSyncMeta();
		for (const k of syncedKeys) {
			if (!pendingPayloads.has(k)) {
				delete latestMeta.dirtyKeys[k];
			}
		}
		latestMeta.lastUserId = syncUserId;
		latestMeta.lastSyncedAt = Date.now();
		saveSyncMeta(latestMeta);

		lastSyncedAt = latestMeta.lastSyncedAt;
		syncStatus = pendingPayloads.size > 0 ? 'syncing' : 'synced';
		lastError = null;
		emitSnapshot();

		if (changedLocal) {
			dispatchLocalReload();
		}
	} catch (err) {
		const offline = typeof navigator !== 'undefined' && !navigator.onLine;
		syncStatus = offline ? 'offline' : 'error';
		lastError = err instanceof Error ? err.message : 'Unable to sync with cloud.';
		emitSnapshot();
	}
}

export async function forceSyncNow(): Promise<void> {
	lastPullAt = 0;
	await flushPendingSyncs();
	await syncWithCloud('refresh');
}

/**
 * Binds or unbinds the active Supabase browser client + authenticated user ID.
 */
export function bindCloudSync(client: SupabaseClient | null, userId: string | null): void {
	const changed = activeClient !== client || activeUserId !== userId;
	activeClient = client;
	activeUserId = userId;

	if (!client || !userId) {
		for (const timer of debounceTimers.values()) {
			clearTimeout(timer);
		}
		debounceTimers.clear();
		pendingPayloads.clear();
		syncStatus = 'local-only';
		lastError = null;
		emitSnapshot();
		return;
	}

	if (changed) {
		const meta = loadSyncMeta();
		lastSyncedAt = meta.lastSyncedAt;
		lastPullAt = 0;
		void syncWithCloud('initial');
	}
}

export function getLocalDataSummary(): {
	masteredUnits: number;
	srsCards: number;
	masteryItems: number;
	mistakes: number;
	examAttempts: number;
} {
	const path = readLocalJson('path') as Record<string, unknown> | null;
	const mastery = readLocalJson('mastery') as Record<string, unknown> | null;
	const mistakes = readLocalJson('mistakes') as Record<string, unknown> | null;
	const transcript = readLocalJson('transcript') as Record<string, unknown> | null;

	const unitMastery = (path?.unitMastery ?? {}) as Record<string, number>;
	const masteredUnits = Object.values(unitMastery).filter((lvl) => lvl >= 4).length;
	const srsCards = path?.srsCards ? Object.keys(path.srsCards as object).length : 0;
	const masteryItems = mastery ? Object.keys(mastery).length : 0;
	const mistakeCount = mistakes ? Object.keys(mistakes).length : 0;
	const examAttempts = Array.isArray(transcript?.attempts) ? transcript.attempts.length : 0;

	return {
		masteredUnits,
		srsCards,
		masteryItems,
		mistakes: mistakeCount,
		examAttempts
	};
}
