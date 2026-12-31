import { base } from '$app/paths';
import { getNextDueAssessment, loadTranscript } from '$lib/assessments';
import { notifyStoreChanged, srsPrefixToStoreKey } from '$lib/cloudSync';
import { FLUENCY_PATH } from '$lib/data/path';
import { hiragana, hiraganaDakuten, hiraganaYoon, katakana } from '$lib/data/kana';
import { readLocalJson, writeLocalJson } from '$lib/utils';

export type DesktopAiMode = 'auto' | 'vercel' | 'local-llm' | 'gemini-direct' | 'offline-only';
export type ChimePreset = 'temple_bell' | 'warm_fifth' | 'deep_gong';

export interface DesktopSettings {
	apiOrigin: string;
	apiBasePath: string;
	aiMode: DesktopAiMode;
	ollamaUrl: string;
	ollamaModel: string;
	geminiModel: string;
}

export interface DaemonConfig {
	enabled: boolean;
	chime_preset: ChimePreset;
	chime_volume: number;
	sound_enabled: boolean;
	toast_enabled: boolean;
	quiet_hours_enabled: boolean;
	quiet_start_hour: number;
	quiet_end_hour: number;
	min_due_batch: number;
	max_session_due: number;
	cooldown_minutes: number;
	snooze_until_ms: number | null;
	muted_date: string | null;
	minimize_to_tray: boolean;
	keep_in_taskbar: boolean;
}

export interface DaemonReadiness {
	total_tracked_cards: number;
	due_now_count: number;
	raw_due_count: number;
	backlog_count: number;
	due_path_count: number;
	due_kana_count: number;
	due_vocab_count: number;
	due_other_count: number;
	consolidation_count: number;
	consolidation_raw_count: number;
	fresh_interval_due_count: number;
	overdue_hours_max: number;
	estimated_retention_pct: number;
	urgency_score: number;
	optimal_now: boolean;
	in_quiet_hours: boolean;
	snoozed: boolean;
	muted_today: boolean;
	next_optimal_at_ms: number | null;
	reason: string;
	last_nudge_at_ms: number | null;
	consecutive_ignored: number;
}

export interface DaemonStatus {
	config: DaemonConfig;
	readiness: DaemonReadiness;
	autostart_enabled: boolean;
	tts_cache_count: number;
	tts_cache_bytes: number;
	has_gemini_key: boolean;
}

export interface SrsCardSnapshot {
	id: string;
	label: string;
	category: string;
	due_at_ms: number;
	interval_days: number;
	ease_factor: number;
	repetitions: number;
	wrong: number;
	status: string;
	last_seen_ms: number;
}

export interface SrsScheduleSnapshot {
	cards: SrsCardSnapshot[];
	streak_days: number;
	last_study_date: string | null;
	total_reviews: number;
	current_unit_title: string;
	due_assessment_title: string | null;
	chronic_mistakes_count: number;
	updated_at_ms: number;
}

export interface DesktopTtsResult {
	bytes: number[];
	mime_type: string;
	source: 'disk-cache' | 'vercel' | 'google-direct';
}

export interface DesktopAiChatRequest {
	provider: 'ollama' | 'gemini';
	endpoint: string;
	model: string;
	system: string;
	messages: { role: 'user' | 'assistant'; content: string }[];
	temperature: number;
	max_output_tokens: number;
}

const SETTINGS_KEY = 'nihongo:desktop-settings:v1';
const DEFAULT_API_ORIGIN =
	(typeof __NIH_API_ORIGIN__ === 'string' && __NIH_API_ORIGIN__.trim()) ||
	'https://japanese-orcin.vercel.app';

export const DEFAULT_DESKTOP_SETTINGS: DesktopSettings = {
	apiOrigin: DEFAULT_API_ORIGIN,
	apiBasePath: '/japanese',
	aiMode: 'auto',
	ollamaUrl: 'http://localhost:11434',
	ollamaModel: 'qwen2.5:7b',
	geminiModel: 'gemini-3.8-flash'
};

export function isDesktopApp(): boolean {
	if (typeof window === 'undefined') return false;
	return '__TAURI_INTERNALS__' in window;
}

export function getBuildSupabaseEnv(): { url: string; key: string } {
	const url = typeof __NIH_PUBLIC_SUPABASE_URL__ === 'string' ? __NIH_PUBLIC_SUPABASE_URL__.trim() : '';
	const key = typeof __NIH_PUBLIC_SUPABASE_KEY__ === 'string' ? __NIH_PUBLIC_SUPABASE_KEY__.trim() : '';
	return { url, key };
}

export function loadDesktopSettings(): DesktopSettings {
	const saved = readLocalJson<Partial<DesktopSettings>>(SETTINGS_KEY);
	if (!saved) return { ...DEFAULT_DESKTOP_SETTINGS };
	return {
		...DEFAULT_DESKTOP_SETTINGS,
		...saved,
		apiOrigin: (saved.apiOrigin || DEFAULT_API_ORIGIN).trim().replace(/\/+$/, ''),
		apiBasePath: typeof saved.apiBasePath === 'string' ? saved.apiBasePath.trim().replace(/\/+$/, '') : '/japanese',
		ollamaUrl: (saved.ollamaUrl || DEFAULT_DESKTOP_SETTINGS.ollamaUrl).trim().replace(/\/+$/, ''),
		ollamaModel: (saved.ollamaModel || DEFAULT_DESKTOP_SETTINGS.ollamaModel).trim(),
		geminiModel: (saved.geminiModel || DEFAULT_DESKTOP_SETTINGS.geminiModel).trim()
	};
}

export function saveDesktopSettings(next: DesktopSettings): void {
	writeLocalJson(SETTINGS_KEY, next);
}

export function resolveApiUrl(apiPath: string): string {
	const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
	if (!isDesktopApp()) return `${base}${cleanPath}`;
	const s = loadDesktopSettings();
	const prefix = s.apiBasePath ? (s.apiBasePath.startsWith('/') ? s.apiBasePath : `/${s.apiBasePath}`) : '';
	return `${s.apiOrigin.replace(/\/+$/, '')}${prefix}${cleanPath}`;
}

export function getWebAuthRedirectUrl(): string {
	if (!isDesktopApp() && typeof window !== 'undefined') {
		return `${window.location.origin}${base}/auth/confirm`;
	}
	const s = loadDesktopSettings();
	const prefix = s.apiBasePath ? (s.apiBasePath.startsWith('/') ? s.apiBasePath : `/${s.apiBasePath}`) : '';
	return `${s.apiOrigin.replace(/\/+$/, '')}${prefix}/auth/confirm`;
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
	const { invoke } = await import('@tauri-apps/api/core');
	return invoke<T>(cmd, args);
}

export async function listenDesktopEvent<T>(eventName: string, handler: (payload: T) => void): Promise<() => void> {
	if (!isDesktopApp()) return () => {};
	const { listen } = await import('@tauri-apps/api/event');
	return listen<T>(eventName, (ev) => handler(ev.payload));
}

export async function getDaemonStatus(): Promise<DaemonStatus | null> {
	if (!isDesktopApp()) return null;
	return tauriInvoke<DaemonStatus>('get_daemon_status');
}

export async function updateDaemonConfig(config: DaemonConfig): Promise<DaemonStatus | null> {
	if (!isDesktopApp()) return null;
	return tauriInvoke<DaemonStatus>('update_daemon_config', { config });
}

export async function playChimePreview(preset: ChimePreset, volume: number): Promise<void> {
	if (!isDesktopApp()) return;
	await tauriInvoke<void>('play_chime_preview', { preset, volume });
}

export async function sendTestNudge(): Promise<void> {
	if (!isDesktopApp()) return;
	await tauriInvoke<void>('send_test_nudge');
}

export async function snoozeNudges(minutes: number): Promise<DaemonStatus | null> {
	if (!isDesktopApp()) return null;
	return tauriInvoke<DaemonStatus>('snooze_nudges', { minutes });
}

export async function clearSnoozeAndMute(): Promise<DaemonStatus | null> {
	if (!isDesktopApp()) return null;
	return tauriInvoke<DaemonStatus>('clear_snooze_and_mute');
}

export async function pauseNudgesToday(): Promise<DaemonStatus | null> {
	if (!isDesktopApp()) return null;
	return tauriInvoke<DaemonStatus>('pause_nudges_today');
}

export async function setAutostart(enabled: boolean): Promise<boolean> {
	if (!isDesktopApp()) return false;
	return tauriInvoke<boolean>('set_autostart', { enabled });
}

export async function fetchDesktopTtsAudio(text: string): Promise<DesktopTtsResult | null> {
	if (!isDesktopApp()) return null;
	const s = loadDesktopSettings();
	const offlineOnly = s.aiMode === 'offline-only' || (typeof navigator !== 'undefined' && !navigator.onLine);
	const apiUrl = resolveApiUrl(`/api/tts?v=3&text=${encodeURIComponent(text)}`);
	return tauriInvoke<DesktopTtsResult | null>('get_tts_audio', {
		text,
		apiUrl,
		offlineOnly
	});
}

export async function getTtsCacheStats(): Promise<{ count: number; bytes: number } | null> {
	if (!isDesktopApp()) return null;
	return tauriInvoke<{ count: number; bytes: number }>('get_tts_cache_stats');
}

export async function clearTtsCache(): Promise<void> {
	if (!isDesktopApp()) return;
	await tauriInvoke<void>('clear_tts_cache');
}

export async function saveLocalGeminiKey(apiKey: string): Promise<boolean> {
	if (!isDesktopApp()) return false;
	return tauriInvoke<boolean>('save_local_gemini_key', { apiKey });
}

export async function desktopAiChat(request: DesktopAiChatRequest): Promise<string> {
	return tauriInvoke<string>('desktop_ai_chat', { request });
}

export async function testOllamaConnection(endpoint: string): Promise<{ ok: boolean; models: string[]; error?: string }> {
	if (!isDesktopApp()) return { ok: false, models: [], error: 'Desktop app required.' };
	return tauriInvoke<{ ok: boolean; models: string[]; error?: string }>('test_ollama_connection', { endpoint });
}

/**
 * Collects a compact SRS snapshot across all localStorage decks (Path, Kana, Vocab, Kanji, Verbs)
 * so the Rust always-on background daemon can compute the exact optimal review timing even when minimized.
 */
export function collectSrsScheduleSnapshot(): SrsScheduleSnapshot {
	const cardsMap = new Map<string, SrsCardSnapshot>();

	const path = readLocalJson<{
		currentUnitIndex?: number;
		unitMastery?: Record<string, number>;
		srsCards?: Record<string, { id?: string; easeFactor?: number; interval?: number; repetitions?: number; dueDate?: number }>;
		streakDays?: number;
		lastStudyDate?: string | null;
		totalReviews?: number;
	}>('nihongo:fluency-path:v1');

	const mastery = readLocalJson<Record<string, {
		correct?: number; wrong?: number; streak?: number; status?: string;
		lastSeen?: number; easeFactor?: number; interval?: number; repetitions?: number; dueDate?: number;
	}>>('nihongo:mastery:v1') ?? {};

	const mistakes = readLocalJson<Record<string, { missCount?: number }>>('nihongo:mistakes:v1') ?? {};

	const pathItemsById = new Map(FLUENCY_PATH.flatMap((u) => u.items.map((it) => [it.id, it])));
	const unitIdx = Math.max(0, Math.min(FLUENCY_PATH.length - 1, Number(path?.currentUnitIndex ?? 0)));
	const kanaUnitsMastered = unitIdx >= 5 || Number(path?.unitMastery?.['u5-katakana-2'] ?? 0) >= 4;

	const mergeCanonicalCard = (canonKey: string, incoming: SrsCardSnapshot) => {
		const prev = cardsMap.get(canonKey);
		if (!prev) {
			cardsMap.set(canonKey, incoming);
			return;
		}
		// Keep the fresher review across duplicated path/mastery/srs stores so reviewing in one view clears both
		const incomingFresher =
			incoming.last_seen_ms > prev.last_seen_ms ||
			(incoming.last_seen_ms === prev.last_seen_ms && incoming.due_at_ms >= prev.due_at_ms);
		const fresher = incomingFresher ? incoming : prev;
		const older = incomingFresher ? prev : incoming;
		cardsMap.set(canonKey, {
			id: prev.id.startsWith('path:') ? prev.id : incoming.id,
			label: fresher.label || older.label,
			category: fresher.category || older.category,
			due_at_ms: Math.max(prev.due_at_ms, incoming.due_at_ms),
			interval_days: fresher.interval_days > 0 ? Math.max(fresher.interval_days, older.interval_days) : 0,
			ease_factor: fresher.ease_factor,
			repetitions: Math.max(prev.repetitions, incoming.repetitions),
			wrong: fresher.interval_days > 0 ? Math.min(prev.wrong, incoming.wrong) : Math.max(prev.wrong, incoming.wrong),
			status: fresher.interval_days > 0 && fresher.status === 'flagged' ? 'learning' : fresher.status,
			last_seen_ms: Math.max(prev.last_seen_ms, incoming.last_seen_ms)
		});
	};

	if (path?.srsCards) {
		for (const [id, c] of Object.entries(path.srsCards)) {
			if (!c || typeof c.dueDate !== 'number') continue;
			const item = pathItemsById.get(id);
			const category = item?.category ?? 'path';
			const intervalDays = Number(c.interval ?? 0);
			// Once Kana Units 1–5 are mastered, skip clean already-known kana from inflating overdue backlog
			if (kanaUnitsMastered && category === 'kana' && intervalDays > 0) continue;
			const canonKey = item
				? (item.category === 'kana' ? `kana:${item.prompt}` : `${item.category}:${item.id}`)
				: `path:${id}`;
			mergeCanonicalCard(canonKey, {
				id: `path:${id}`,
				label: item?.prompt ?? id,
				category,
				due_at_ms: Math.round(c.dueDate),
				interval_days: intervalDays,
				ease_factor: Number(c.easeFactor ?? 2.5),
				repetitions: Number(c.repetitions ?? 0),
				wrong: 0,
				status: intervalDays === 0 ? 'learning' : 'known',
				last_seen_ms: Math.round(c.dueDate - intervalDays * 86_400_000)
			});
		}
	}

	for (const [k, rec] of Object.entries(mastery)) {
		if (!rec || rec.status === 'unseen' || !rec.lastSeen) continue;
		const category = k.startsWith('kana:') ? 'kana' : k.startsWith('vocab:') ? 'vocab' : k.startsWith('kanji:') ? 'kanji' : 'grammar';
		const intervalDays = Number(rec.interval ?? 0);
		const wrong = Number(rec.wrong ?? 0);
		const normalizedStatus = intervalDays > 0 && rec.status === 'flagged' ? 'learning' : (rec.status ?? 'learning');
		// Once Kana Units 1–5 are mastered, only keep actively weak/failed kana in the SRS daemon queue
		if (kanaUnitsMastered && category === 'kana' && intervalDays > 0 && wrong === 0 && normalizedStatus !== 'flagged') continue;
		const label = k.includes(':') ? k.slice(k.indexOf(':') + 1) : k;
		mergeCanonicalCard(k, {
			id: `mastery:${k}`,
			label,
			category,
			due_at_ms: Math.round(rec.dueDate && rec.dueDate > 0 ? rec.dueDate : rec.lastSeen),
			interval_days: intervalDays,
			ease_factor: Number(rec.easeFactor ?? 2.5),
			repetitions: Number(rec.repetitions ?? 0),
			wrong,
			status: normalizedStatus,
			last_seen_ms: Math.round(rec.lastSeen)
		});
	}

	if (typeof localStorage !== 'undefined') {
		try {
			for (let i = 0; i < localStorage.length; i++) {
				const lsKey = localStorage.key(i);
				if (!lsKey?.startsWith('srs:')) continue;
				const deck = readLocalJson<Record<string, { easeFactor?: number; interval?: number; repetitions?: number; dueDate?: number }>>(lsKey);
				if (!deck) continue;
				const category = lsKey.startsWith('srs:kanji') ? 'kanji' : lsKey.startsWith('srs:verbs') ? 'verbs' : 'other';
				for (const [cardId, c] of Object.entries(deck)) {
					if (!c || typeof c.dueDate !== 'number') continue;
					const intervalDays = Number(c.interval ?? 0);
					const canonKey = `${category}:${cardId}`;
					mergeCanonicalCard(canonKey, {
						id: `${lsKey}:${cardId}`,
						label: cardId,
						category,
						due_at_ms: Math.round(c.dueDate),
						interval_days: intervalDays,
						ease_factor: Number(c.easeFactor ?? 2.5),
						repetitions: Number(c.repetitions ?? 0),
						wrong: 0,
						status: intervalDays === 0 ? 'learning' : 'known',
						last_seen_ms: Math.round(c.dueDate - intervalDays * 86_400_000)
					});
				}
			}
		} catch { /* ignore */ }
	}

	const currentUnit = FLUENCY_PATH[unitIdx] ?? FLUENCY_PATH[0];
	const transcript = loadTranscript();
	const dueAssessment = path
		? getNextDueAssessment(
			{
				calibrated: true,
				currentUnitIndex: unitIdx,
				unitMastery: (path.unitMastery ?? {}) as Record<string, 0 | 1 | 2 | 3 | 4 | 5>,
				lessonsRead: {},
				srsCards: {},
				showKanjiPeek: false,
				streakDays: Number(path.streakDays ?? 0),
				lastStudyDate: path.lastStudyDate ?? null,
				totalReviews: Number(path.totalReviews ?? 0)
			},
			transcript
		)
		: null;

	const chronicCount = Object.values(mistakes).filter((m) => Number(m?.missCount ?? 0) >= 2).length;

	return {
		cards: [...cardsMap.values()],
		streak_days: Number(path?.streakDays ?? 0),
		last_study_date: path?.lastStudyDate ?? null,
		total_reviews: Number(path?.totalReviews ?? 0),
		current_unit_title: `Unit ${currentUnit.order}: ${currentUnit.title}`,
		due_assessment_title: dueAssessment ? dueAssessment.title : null,
		chronic_mistakes_count: chronicCount,
		updated_at_ms: Date.now()
	};
}

let srsPushTimer: ReturnType<typeof setTimeout> | null = null;

export function scheduleDesktopSrsPush(immediate = false): void {
	if (!isDesktopApp()) return;
	if (srsPushTimer) {
		clearTimeout(srsPushTimer);
		srsPushTimer = null;
	}
	const run = () => {
		const snapshot = collectSrsScheduleSnapshot();
		void tauriInvoke<DaemonStatus>('sync_srs_schedule', { snapshot }).catch(() => {});
	};
	if (immediate) run();
	else srsPushTimer = setTimeout(run, 400);
}

/**
 * Smoothly redistributes an overdue SRS backlog across the next `spreadDays` days while keeping up to
 * `keepDueToday` highest-priority cards due right now. Preserves every card's interval, ease factor,
 * and repetitions — preventing review-avalanche burnout after time away or initial sync.
 */
export function smoothOverdueBacklog(keepDueToday = 20, spreadDays = 5): { rescheduled: number; keptToday: number } {
	if (typeof localStorage === 'undefined') return { rescheduled: 0, keptToday: 0 };
	const now = Date.now();
	const DAY_MS = 86_400_000;
	const keep = Math.max(5, Math.min(60, Math.round(keepDueToday)));
	const days = Math.max(2, Math.min(14, Math.round(spreadDays)));
	let rescheduled = 0;
	let keptToday = 0;

	// 1. Path SRS cards
	const path = readLocalJson<Record<string, unknown> & { srsCards?: Record<string, { dueDate?: number; interval?: number; easeFactor?: number; repetitions?: number }> }>('nihongo:fluency-path:v1');
	if (path?.srsCards) {
		const overdueEntries = Object.entries(path.srsCards)
			.filter(([, c]) => c && typeof c.dueDate === 'number' && c.dueDate <= now)
			.sort((a, b) => {
				const ia = Number(a[1].interval ?? 0) <= 0 ? 0 : 1;
				const ib = Number(b[1].interval ?? 0) <= 0 ? 0 : 1;
				if (ia !== ib) return ia - ib;
				return Number(b[1].dueDate ?? 0) - Number(a[1].dueDate ?? 0);
			});
		const keepPath = Math.min(overdueEntries.length, Math.ceil(keep * 0.6));
		keptToday += keepPath;
		let pathDirty = false;
		overdueEntries.slice(keepPath).forEach(([id, c], idx) => {
			const dayOffset = 1 + (idx % days);
			const jitterMs = (idx % 6) * 3_600_000;
			path.srsCards![id] = { ...c, dueDate: now + dayOffset * DAY_MS + jitterMs };
			rescheduled += 1;
			pathDirty = true;
		});
		if (pathDirty) {
			writeLocalJson('nihongo:fluency-path:v1', path);
			notifyStoreChanged('path', path);
		}
	}

	// 2. Mastery store (kana / vocab / kanji / grammar)
	const mastery = readLocalJson<Record<string, { status?: string; lastSeen?: number; dueDate?: number; interval?: number; wrong?: number }>>('nihongo:mastery:v1');
	if (mastery) {
		const overdueMastery = Object.entries(mastery)
			.filter(([, r]) => r && r.status !== 'unseen' && r.lastSeen && typeof r.dueDate === 'number' && r.dueDate > 0 && r.dueDate <= now)
			.sort((a, b) => {
				const ia = Number(a[1].interval ?? 0) <= 0 ? 0 : 1;
				const ib = Number(b[1].interval ?? 0) <= 0 ? 0 : 1;
				if (ia !== ib) return ia - ib;
				return Number(b[1].dueDate ?? 0) - Number(a[1].dueDate ?? 0);
			});
		const keepMastery = Math.max(0, keep - keptToday);
		keptToday += Math.min(overdueMastery.length, keepMastery);
		let masteryDirty = false;
		overdueMastery.slice(keepMastery).forEach(([k, r], idx) => {
			const dayOffset = 1 + (idx % days);
			const jitterMs = (idx % 6) * 3_600_000;
			const normalizedStatus = Number(r.interval ?? 0) > 0 && r.status === 'flagged' ? 'learning' : r.status;
			mastery[k] = { ...r, status: normalizedStatus, dueDate: now + dayOffset * DAY_MS + jitterMs };
			rescheduled += 1;
			masteryDirty = true;
		});
		if (masteryDirty) {
			writeLocalJson('nihongo:mastery:v1', mastery);
			notifyStoreChanged('mastery', mastery);
		}
	}

	// 3. Standalone srs:* decks (kanji / verbs)
	try {
		for (let i = 0; i < localStorage.length; i++) {
			const lsKey = localStorage.key(i);
			if (!lsKey?.startsWith('srs:')) continue;
			const deck = readLocalJson<Record<string, { dueDate?: number; interval?: number }>>(lsKey);
			if (!deck) continue;
			const overdue = Object.entries(deck).filter(([, c]) => c && typeof c.dueDate === 'number' && c.dueDate <= now);
			if (overdue.length <= 4) continue;
			let dirty = false;
			overdue.slice(4).forEach(([cardId, c], idx) => {
				const dayOffset = 1 + (idx % days);
				deck[cardId] = { ...c, dueDate: now + dayOffset * DAY_MS + (idx % 4) * 3_600_000 };
				rescheduled += 1;
				dirty = true;
			});
			if (dirty) {
				writeLocalJson(lsKey, deck);
				notifyStoreChanged(srsPrefixToStoreKey(lsKey.slice(4)), deck);
			}
		}
	} catch { /* ignore */ }

	scheduleDesktopSrsPush(true);
	return { rescheduled, keptToday };
}

export function getCoreOfflineAudioClips(): string[] {
	const set = new Set<string>();
	for (const k of [...hiragana, ...katakana, ...hiraganaDakuten, ...hiraganaYoon]) {
		if (k.char.trim()) set.add(k.char.trim());
	}
	for (const u of FLUENCY_PATH) {
		for (const item of u.items) {
			if (item.audioText?.trim()) set.add(item.audioText.trim().slice(0, 160));
		}
		for (const lesson of u.lessons) {
			for (const ex of lesson.examples) {
				if (ex.audio?.trim()) set.add(ex.audio.trim().slice(0, 160));
			}
		}
	}
	return [...set];
}

export async function prefetchOfflineAudioPack(
	onProgress: (done: number, total: number, cachedNow: number) => void,
	signal?: AbortSignal
): Promise<{ done: number; total: number; newlyCached: number }> {
	const clips = getCoreOfflineAudioClips();
	let idx = 0;
	let done = 0;
	let newlyCached = 0;
	onProgress(0, clips.length, 0);

	const worker = async () => {
		while (idx < clips.length) {
			if (signal?.aborted) return;
			const text = clips[idx++];
			try {
				const res = await fetchDesktopTtsAudio(text);
				if (res && res.source !== 'disk-cache') newlyCached++;
			} catch { /* continue best-effort */ }
			done++;
			onProgress(done, clips.length, newlyCached);
		}
	};

	await Promise.all(Array.from({ length: 4 }, () => worker()));
	return { done, total: clips.length, newlyCached };
}
