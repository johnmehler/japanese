<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { base } from '$app/paths';
	import { goto } from '$app/navigation';
	import {
		clearSnoozeAndMute, clearTtsCache, getCoreOfflineAudioClips, getDaemonStatus, getTtsCacheStats,
		isDesktopApp, listenDesktopEvent, loadDesktopSettings, pauseNudgesToday, playChimePreview,
		prefetchOfflineAudioPack, saveDesktopSettings, saveLocalGeminiKey, scheduleDesktopSrsPush,
		sendTestNudge, setAutostart, smoothOverdueBacklog, snoozeNudges, testOllamaConnection, updateDaemonConfig,
		type ChimePreset, type DaemonConfig, type DaemonStatus, type DesktopAiMode, type DesktopSettings
	} from '$lib/desktop';

	let desktop = $state(false);
	let online = $state(true);
	let status = $state<DaemonStatus | null>(null);
	let config = $state<DaemonConfig | null>(null);
	let settings = $state<DesktopSettings>(loadDesktopSettings());
	let loading = $state(true);
	let saving = $state(false);
	let notice = $state<string | null>(null);
	let errorMsg = $state<string | null>(null);

	let geminiKeyInput = $state('');
	let ollamaTestMsg = $state<string | null>(null);
	let ollamaModels = $state<string[]>([]);
	let testingOllama = $state(false);

	let cachingPack = $state(false);
	let cacheDone = $state(0);
	let cacheTotal = $state(getCoreOfflineAudioClips().length);
	let cacheAbort: AbortController | null = null;
	let unlistenDaemon: (() => void) | null = null;

	const CHIMES: { id: ChimePreset; title: string; subtitle: string; tones: string }[] = [
		{ id: 'temple_bell', title: 'Bronze Orin (おりん)', subtitle: 'Warm Japanese singing bowl with gentle acoustic shimmer', tones: 'D3 147 Hz → A3 220 Hz' },
		{ id: 'warm_fifth', title: 'Low Wooden Fifth', subtitle: 'Sonorous baritone cello & marimba fifth bloom', tones: 'C3 131 Hz → G3 196 Hz' },
		{ id: 'deep_gong', title: 'Deep Temple Resonance', subtitle: 'Grounding low-frequency meditative drone chord', tones: 'A2 110 Hz + E3 165 Hz' }
	];

	const AI_MODES: { id: DesktopAiMode; label: string; desc: string }[] = [
		{ id: 'auto', label: 'Auto (Recommended)', desc: 'Calls Vercel /api/* when online; automatically uses Local Ollama or Built-in Offline Coach when offline.' },
		{ id: 'vercel', label: 'Vercel Cloud API', desc: 'Always calls your Vercel deployment /japanese/api/*.' },
		{ id: 'local-llm', label: 'Local AI (Ollama / LM Studio)', desc: '100% offline live Socratic tutor running on your PC — zero internet or Vercel needed.' },
		{ id: 'gemini-direct', label: 'Direct Gemini API (BYOK)', desc: 'Calls Google Gemini directly from this desktop app using your own API key — bypasses Vercel.' },
		{ id: 'offline-only', label: 'Built-in Offline Only', desc: 'Pure zero-network airplane mode using built-in Socratic checks, local planner & disk audio cache.' }
	];

	async function refresh() {
		if (!desktop) return;
		try {
			scheduleDesktopSrsPush(true);
			const s = await getDaemonStatus();
			status = s;
			if (s) config = { ...s.config };
		} catch (e) {
			errorMsg = e instanceof Error ? e.message : 'Unable to reach desktop daemon.';
		} finally {
			loading = false;
		}
	}

	onMount(() => {
		desktop = isDesktopApp();
		online = typeof navigator === 'undefined' || navigator.onLine !== false;
		const onOn = () => { online = true; };
		const onOff = () => { online = false; };
		window.addEventListener('online', onOn);
		window.addEventListener('offline', onOff);

		if (desktop) {
			void refresh();
			void listenDesktopEvent('nihongo:daemon-updated', () => { void refresh(); }).then((fn) => { unlistenDaemon = fn; });
		} else {
			loading = false;
		}

		return () => {
			window.removeEventListener('online', onOn);
			window.removeEventListener('offline', onOff);
			unlistenDaemon?.();
		};
	});

	onDestroy(() => {
		cacheAbort?.abort();
	});

	async function persistDaemonConfig(next: DaemonConfig) {
		saving = true; errorMsg = null; notice = null;
		try {
			const updated = await updateDaemonConfig(next);
			if (updated) { status = updated; config = { ...updated.config }; }
		} catch (e) {
			errorMsg = e instanceof Error ? e.message : 'Failed to save daemon settings.';
		} finally {
			saving = false;
		}
	}

	async function toggleAutostart(checked: boolean) {
		errorMsg = null;
		try {
			const enabled = await setAutostart(checked);
			if (status) status = { ...status, autostart_enabled: enabled };
			notice = enabled ? 'Nihongo Path will launch silently in your system tray at Windows login.' : 'Windows login autostart disabled.';
		} catch (e) {
			errorMsg = e instanceof Error ? e.message : 'Failed to update Windows startup setting.';
		}
	}

	async function previewPreset(preset: ChimePreset) {
		if (!config) return;
		const next = { ...config, chime_preset: preset };
		config = next;
		void playChimePreview(preset, next.chime_volume);
		await persistDaemonConfig(next);
	}

	async function handleTestNudge() {
		errorMsg = null; notice = null;
		try {
			await sendTestNudge();
			notice = 'Sent a silent Windows notification + low-pitch sonorous chime.';
		} catch (e) {
			errorMsg = e instanceof Error ? e.message : 'Could not trigger test notification.';
		}
	}

	async function handleSnooze(mins: number) {
		const updated = await snoozeNudges(mins);
		if (updated) { status = updated; config = { ...updated.config }; notice = `Nudges snoozed for ${mins >= 60 ? `${mins / 60}h` : `${mins}m`}.`; }
	}

	async function handlePauseToday() {
		const updated = await pauseNudgesToday();
		if (updated) { status = updated; config = { ...updated.config }; notice = 'Nudges paused for the rest of today.'; }
	}

	async function handleResumeNudges() {
		const updated = await clearSnoozeAndMute();
		if (updated) { status = updated; config = { ...updated.config }; notice = 'Nudges resumed — optimal recall monitoring active.'; }
	}

	async function handleSmoothBacklog() {
		errorMsg = null; notice = null;
		const keep = config?.max_session_due ?? 20;
		const res = smoothOverdueBacklog(keep, 5);
		await refresh();
		notice = res.rescheduled > 0
			? `Smoothed ${res.rescheduled} overdue cards evenly across the next 5 days (${res.keptToday} kept in today's focus queue). Zero mastery lost.`
			: 'Your review queue is already balanced — no excess backlog to smooth.';
	}

	function persistFrontendSettings() {
		saveDesktopSettings(settings);
		notice = 'Desktop connection & AI preferences saved.';
		errorMsg = null;
	}

	async function handleSaveGeminiKey() {
		errorMsg = null; notice = null;
		try {
			const hasKey = await saveLocalGeminiKey(geminiKeyInput);
			geminiKeyInput = '';
			if (status) status = { ...status, has_gemini_key: hasKey };
			notice = hasKey ? 'Gemini API key stored locally on this PC (never synced to cloud).' : 'Local Gemini API key removed.';
		} catch (e) {
			errorMsg = e instanceof Error ? e.message : 'Failed to save key.';
		}
	}

	async function handleTestOllama() {
		testingOllama = true; ollamaTestMsg = null; ollamaModels = [];
		try {
			const res = await testOllamaConnection(settings.ollamaUrl);
			if (res.ok) {
				ollamaModels = res.models;
				if (res.models.length && !res.models.includes(settings.ollamaModel)) {
					settings = { ...settings, ollamaModel: res.models[0] };
					saveDesktopSettings(settings);
				}
				ollamaTestMsg = res.models.length
					? `Connected! Found ${res.models.length} local model(s).`
					: 'Connected to local AI server (no models listed yet — pull one with `ollama pull qwen2.5:7b`).';
			} else {
				ollamaTestMsg = res.error || 'Could not connect to local AI server.';
			}
		} finally {
			testingOllama = false;
		}
	}

	async function handleDownloadOfflineAudio() {
		if (cachingPack) {
			cacheAbort?.abort();
			cachingPack = false;
			return;
		}
		cachingPack = true; errorMsg = null; notice = null;
		cacheAbort = new AbortController();
		try {
			const res = await prefetchOfflineAudioPack((done, total) => {
				cacheDone = done;
				cacheTotal = total;
			}, cacheAbort.signal);
			const stats = await getTtsCacheStats();
			if (status && stats) status = { ...status, tts_cache_count: stats.count, tts_cache_bytes: stats.bytes };
			notice = `Offline audio pack ready (${res.done}/${res.total} clips verified, ${res.newlyCached} newly downloaded).`;
		} catch (e) {
			errorMsg = e instanceof Error ? e.message : 'Audio caching interrupted.';
		} finally {
			cachingPack = false;
			cacheAbort = null;
		}
	}

	async function handleClearAudioCache() {
		await clearTtsCache();
		const stats = await getTtsCacheStats();
		if (status && stats) status = { ...status, tts_cache_count: stats.count, tts_cache_bytes: stats.bytes };
		notice = 'Local pronunciation cache cleared.';
	}

	const fmtBytes = (b: number) => b < 1024 ? `${b} B` : b < 1_048_576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1_048_576).toFixed(2)} MB`;
	const fmtClock = (ms: number | null) => {
		if (!ms) return 'After your next study session';
		const diffMin = Math.round((ms - Date.now()) / 60_000);
		const time = new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
		if (diffMin <= 1) return `Optimal right now (${time})`;
		if (diffMin < 60) return `In ${diffMin} min (${time})`;
		const h = Math.floor(diffMin / 60), m = diffMin % 60;
		return `In ${h}h ${m}m (${time})`;
	};
	const fmtHour = (h: number) => `${String(h).padStart(2, '0')}:00`;
</script>

<svelte:head><title>Desktop Study Daemon & Offline · 日本語</title></svelte:head>

<section class="desktop-shell">
	<header class="page-head">
		<div>
			<span class="badge badge-indigo">Tauri v2 Native Desktop</span>
			<h1>Study Rhythm Daemon & Offline Mode <span class="sub-jp">学習リズム</span></h1>
			<p class="page-desc">Always-on spaced-repetition daemon that monitors your forgetting curve in the system tray and nudges you with warm, low-pitch sonorous chimes at peak memory-consolidation moments.</p>
		</div>
		<div class="head-actions">
			<span class="badge" class:badge-success={online} class:badge-warn={!online}>{online ? 'Online' : 'Offline Mode'}</span>
			<a href={`${base}/`} class="btn btn-ghost btn-sm">← Back to Path</a>
		</div>
	</header>

	{#if !desktop}
		<div class="card panel">
			<span class="badge badge-primary">Web Browser Session</span>
			<p>You are viewing Nihongo Path in a web browser. Build and launch the Tauri desktop app (<code>npm run desktop:build</code>) to run the always-on system tray daemon, low-pitch sonorous chimes, persistent disk audio cache, and 100% offline local AI.</p>
		</div>
	{:else if loading || !status || !config}
		<div class="card panel"><p class="panel-sub">Loading study daemon telemetry…</p></div>
	{:else}
		{@const r = status.readiness}
		{#if notice}<div class="msg-ok">{notice}</div>{/if}
		{#if errorMsg}<div class="msg-err">{errorMsg}</div>{/if}

		<!-- 1. Optimal SRS Readiness Telemetry -->
		<section class="card panel" class:accent-banner={r.optimal_now}>
			<div class="panel-head">
				<div>
					<div class="chip-row" style="margin-bottom:0.35rem">
						<span class="badge" class:badge-primary={r.optimal_now} class:badge-success={!r.optimal_now && config.enabled} class:badge-warn={!config.enabled}>
							{!config.enabled ? 'Daemon Paused' : r.optimal_now ? 'Optimal Review Window Open' : r.snoozed ? 'Snoozed' : r.muted_today ? 'Paused Today' : r.in_quiet_hours ? 'Quiet Hours' : 'Monitoring Forgetting Curve'}
						</span>
						<span class="mono rec-meta">Urgency: {r.urgency_score}/100</span>
					</div>
					<h2>{r.reason}</h2>
					<p class="rec-meta mono">Next optimal window: {fmtClock(r.next_optimal_at_ms)}</p>
				</div>
				<div class="head-actions">
					{#if r.consolidation_count > 0}
						<button type="button" class="btn btn-primary" onclick={() => goto(`${base}/?action=due`)}>Consolidate {r.consolidation_count} Missed →</button>
					{:else if r.due_now_count > 0}
						<button type="button" class="btn btn-primary" onclick={() => goto(`${base}/?action=due`)}>Start Review Batch ({r.due_now_count}) →</button>
					{/if}
					{#if r.backlog_count > 0}
						<button type="button" class="btn btn-sm" onclick={handleSmoothBacklog} title="Spread excess overdue cards evenly across the next 5 days without losing progress">Smooth +{r.backlog_count} Backlog (5d)</button>
					{/if}
					<button type="button" class="btn btn-sm" onclick={refresh}>Refresh</button>
				</div>
			</div>

			<div class="stat-grid" style="margin-bottom:0">
				<div class="stat-card card"><span class="stat-label">Estimated Retention</span><strong>{r.estimated_retention_pct}%</strong><span class="stat-note">{r.total_tracked_cards} deduplicated SM-2 cards</span></div>
				<div class="stat-card card"><span class="stat-label">Session Queue (Cap {config.max_session_due})</span><strong class:bad-c={r.due_now_count > 0}>{r.due_now_count}</strong><span class="stat-note">{r.backlog_count > 0 ? `+${r.backlog_count} paced in backlog` : `Path ${r.due_path_count} · Kana ${r.due_kana_count} · Vocab ${r.due_vocab_count}`}</span></div>
				<div class="stat-card card"><span class="stat-label">20-Min Consolidation</span><strong class:bad-c={r.consolidation_count > 0}>{r.consolidation_count}</strong><span class="stat-note">Unrecovered misses in last 20m–2h (max 8)</span></div>
				<div class="stat-card card"><span class="stat-label">24h Decay Frontier</span><strong>{r.fresh_interval_due_count}</strong><span class="stat-note">{r.overdue_hours_max > 0 ? `Max overdue ${r.overdue_hours_max}h` : 'Zero overdue backlog'}</span></div>
			</div>

			<div class="chip-row" style="padding-top:0.35rem">
				<span class="rec-meta" style="font-weight:600">Quick Snooze:</span>
				<button type="button" class="btn btn-xs" onclick={() => handleSnooze(30)}>30m</button>
				<button type="button" class="btn btn-xs" onclick={() => handleSnooze(60)}>1 hour</button>
				<button type="button" class="btn btn-xs" onclick={() => handleSnooze(180)}>3 hours</button>
				<button type="button" class="btn btn-xs" onclick={handlePauseToday}>Pause Today</button>
				{#if r.snoozed || r.muted_today}
					<button type="button" class="btn btn-primary btn-xs" onclick={handleResumeNudges}>Resume Nudges</button>
				{/if}
			</div>
		</section>

		<!-- 2. Sonorous Chime & Daemon Schedule -->
		<section class="card panel">
			<div class="panel-head">
				<div>
					<h2>Sonorous Alerts & Always-On Daemon</h2>
					<p class="panel-sub">Custom-synthesized low-pitch resonant chimes (110–220 Hz) paired with silent Windows notifications — pleasant and grounding, never shrill.</p>
				</div>
				<div class="head-actions">
					<button type="button" class="btn btn-sm" onclick={() => playChimePreview(config!.chime_preset, config!.chime_volume)}>🔊 Preview Chime</button>
					<button type="button" class="btn btn-primary btn-sm" onclick={handleTestNudge}>Send Test Nudge</button>
				</div>
			</div>

			<div class="chime-grid">
				{#each CHIMES as ch}
					<button type="button" class="chime-card" class:selected={config.chime_preset === ch.id} onclick={() => previewPreset(ch.id)}>
						<div class="panel-head"><strong>{ch.title}</strong><span class="badge mono">{ch.tones}</span></div>
						<p class="rec-meta">{ch.subtitle}</p>
					</button>
				{/each}
			</div>

			<div class="controls-grid">
				<label class="toggle-row">
					<input type="checkbox" checked={config.enabled} onchange={(e) => persistDaemonConfig({ ...config!, enabled: (e.target as HTMLInputElement).checked })} />
					<span><strong>Enable Optimal SRS Nudges</strong><small>Monitors due cards & missed items every 45s in background</small></span>
				</label>
				<label class="toggle-row">
					<input type="checkbox" checked={config.minimize_to_tray} onchange={(e) => persistDaemonConfig({ ...config!, minimize_to_tray: (e.target as HTMLInputElement).checked })} />
					<span><strong>Keep Daemon Alive on Close</strong><small>Closing the window keeps the forgetting-curve monitor running</small></span>
				</label>
				<label class="toggle-row">
					<input type="checkbox" checked={config.keep_in_taskbar} onchange={(e) => persistDaemonConfig({ ...config!, keep_in_taskbar: (e.target as HTMLInputElement).checked })} />
					<span><strong>Keep App Visible in Windows Taskbar</strong><small>Minimizes to the taskbar with a live due-card badge instead of hiding to tray</small></span>
				</label>
				<label class="toggle-row">
					<input type="checkbox" checked={status.autostart_enabled} onchange={(e) => toggleAutostart((e.target as HTMLInputElement).checked)} />
					<span><strong>Start Minimized at Windows Login</strong><small>Launches minimized in your taskbar/tray on boot</small></span>
				</label>
				<label class="toggle-row">
					<input type="checkbox" checked={config.sound_enabled} onchange={(e) => persistDaemonConfig({ ...config!, sound_enabled: (e.target as HTMLInputElement).checked })} />
					<span><strong>Play Low-Pitch Sonorous Chime</strong><small>Native stereo bronze resonance (zero OS ding)</small></span>
				</label>
				<label class="toggle-row">
					<input type="checkbox" checked={config.toast_enabled} onchange={(e) => persistDaemonConfig({ ...config!, toast_enabled: (e.target as HTMLInputElement).checked })} />
					<span><strong>Show Silent Windows Toast Banner</strong><small>Click the toast anytime to jump straight into due reviews</small></span>
				</label>
				<label class="toggle-row">
					<input type="checkbox" checked={config.quiet_hours_enabled} onchange={(e) => persistDaemonConfig({ ...config!, quiet_hours_enabled: (e.target as HTMLInputElement).checked })} />
					<span><strong>Quiet Hours ({fmtHour(config.quiet_start_hour)} – {fmtHour(config.quiet_end_hour)})</strong><small>Never chimes or notifies during sleep hours</small></span>
				</label>
			</div>

			<div class="sliders-grid">
				<label class="field-box">
					<span>Chime Volume ({Math.round(config.chime_volume * 100)}%)</span>
					<input type="range" min="0.1" max="1" step="0.05" bind:value={config.chime_volume}
						onchange={() => { if (config) { void playChimePreview(config.chime_preset, config.chime_volume); void persistDaemonConfig(config); } }} />
				</label>
				<label class="field-box">
					<span>Min Due Batch ({config.min_due_batch} cards)</span>
					<input type="range" min="1" max="20" step="1" bind:value={config.min_due_batch}
						onchange={() => config && persistDaemonConfig(config)} />
				</label>
				<label class="field-box">
					<span>Max Session Due Cap ({config.max_session_due} cards)</span>
					<input type="range" min="10" max="50" step="5" bind:value={config.max_session_due}
						onchange={() => config && persistDaemonConfig(config)} />
				</label>
				<label class="field-box">
					<span>Cooldown ({config.cooldown_minutes} min)</span>
					<select bind:value={config.cooldown_minutes} onchange={() => config && persistDaemonConfig(config)}>
						{#each [30, 60, 90, 120, 180, 240] as m}<option value={m}>{m >= 60 ? `${m / 60} hour${m === 60 ? '' : 's'}` : `${m} min`}</option>{/each}
					</select>
				</label>
				<label class="field-box">
					<span>Quiet Hours Window</span>
					<div class="chip-row">
						<select bind:value={config.quiet_start_hour} onchange={() => config && persistDaemonConfig(config)}>
							{#each Array.from({ length: 24 }, (_, i) => i) as h}<option value={h}>{fmtHour(h)}</option>{/each}
						</select>
						<span class="rec-meta">to</span>
						<select bind:value={config.quiet_end_hour} onchange={() => config && persistDaemonConfig(config)}>
							{#each Array.from({ length: 24 }, (_, i) => i) as h}<option value={h}>{fmtHour(h)}</option>{/each}
						</select>
					</div>
				</label>
			</div>
		</section>

		<!-- 3. Offline Pronunciation Cache -->
		<section class="card panel">
			<div class="panel-head">
				<div>
					<h2>Offline Tokyo Japanese Pronunciation Cache</h2>
					<p class="panel-sub">Every spoken word is permanently saved to disk in AppData so pronunciation plays instantaneously with zero internet or Vercel calls.</p>
				</div>
				<span class="badge badge-indigo mono">{status.tts_cache_count} clips · {fmtBytes(status.tts_cache_bytes)}</span>
			</div>
			{#if cachingPack}
				<div class="progress-bar"><div class="progress-fill" style={`width: ${Math.round((cacheDone / Math.max(1, cacheTotal)) * 100)}%`}></div></div>
				<p class="rec-meta mono">Caching core kana & 12-unit path audio: {cacheDone} / {cacheTotal}…</p>
			{/if}
			<div class="head-actions">
				<button type="button" class="btn btn-primary btn-sm" onclick={handleDownloadOfflineAudio} disabled={!online && !cachingPack}>
					{cachingPack ? 'Cancel Download' : `Download Offline Audio Pack (${cacheTotal} Kana & Path Clips)`}
				</button>
				{#if status.tts_cache_count > 0}
					<button type="button" class="btn btn-ghost btn-sm" onclick={handleClearAudioCache} disabled={cachingPack}>Clear Audio Cache</button>
				{/if}
			</div>
		</section>

		<!-- 4. AI Backend & Offline / Zero-Vercel Mode -->
		<section class="card panel">
			<div>
				<h2>AI Tutor Backend & Zero-Vercel / Offline Mode</h2>
				<p class="panel-sub">By default, this app calls your Vercel <code>/api/*</code> when online and degrades smoothly offline. Switch to Local AI (Ollama) or Direct Gemini if you want live Socratic tutoring without Vercel or without internet.</p>
			</div>

			<div class="mode-list">
				{#each AI_MODES as m}
					<label class="mode-row" class:selected={settings.aiMode === m.id}>
						<input type="radio" name="ai-mode" value={m.id} checked={settings.aiMode === m.id}
							onchange={() => { settings = { ...settings, aiMode: m.id }; persistFrontendSettings(); }} />
						<div><strong>{m.label}</strong><span class="rec-meta" style="display:block">{m.desc}</span></div>
					</label>
				{/each}
			</div>

			<div class="cols-2">
				<div class="sub-box">
					<span class="stat-label">Vercel Cloud API Origin</span>
					<input type="url" class="text-in" bind:value={settings.apiOrigin} placeholder="https://japanese-orcin.vercel.app" />
					<button type="button" class="btn btn-sm" onclick={persistFrontendSettings}>Save API Origin</button>
				</div>

				<div class="sub-box">
					<span class="stat-label">Local AI Server (Ollama / LM Studio — 100% Offline)</span>
					<input type="url" class="text-in" bind:value={settings.ollamaUrl} placeholder="http://localhost:11434" />
					<div class="chip-row">
						<input type="text" class="text-in" style="flex:1" bind:value={settings.ollamaModel} placeholder="qwen2.5:7b" />
						<button type="button" class="btn btn-sm" onclick={handleTestOllama} disabled={testingOllama}>{testingOllama ? 'Testing…' : 'Test'}</button>
						<button type="button" class="btn btn-primary btn-sm" onclick={persistFrontendSettings}>Save</button>
					</div>
					{#if ollamaModels.length}
						<div class="chip-row">
							{#each ollamaModels.slice(0, 6) as mdl}
								<button type="button" class="chip" class:active={settings.ollamaModel === mdl} onclick={() => { settings = { ...settings, ollamaModel: mdl }; persistFrontendSettings(); }}>{mdl}</button>
							{/each}
						</div>
					{/if}
					{#if ollamaTestMsg}<p class="rec-meta">{ollamaTestMsg}</p>{/if}
				</div>
			</div>

			<div class="sub-box">
				<div class="panel-head">
					<span class="stat-label">Direct Gemini API Key (Optional · Stored Locally Only · No Vercel Required)</span>
					<span class="badge" class:badge-success={status.has_gemini_key}>{status.has_gemini_key ? 'Key Saved Locally ✓' : 'Not Set'}</span>
				</div>
				<div class="chip-row">
					<input type="password" class="text-in" style="flex:1" bind:value={geminiKeyInput} placeholder={status.has_gemini_key ? 'Enter new key to replace (or save empty to remove)' : 'AIza...'} />
					<input type="text" class="text-in" style="width:185px" bind:value={settings.geminiModel} placeholder="gemini-3.8-flash" />
					<button type="button" class="btn btn-sm" onclick={() => { persistFrontendSettings(); void handleSaveGeminiKey(); }}>Save Key</button>
				</div>
			</div>
		</section>
	{/if}
</section>

<style>
	.desktop-shell { max-width: 960px; margin: 0 auto; display: flex; flex-direction: column; gap: 1rem; }
	.chime-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.7rem; }
	.chime-card { text-align: left; padding: 0.85rem 0.95rem; border-radius: var(--radius-sm); border: 1.5px solid var(--border); background: var(--surface-alt); color: var(--text); display: flex; flex-direction: column; gap: 0.35rem; transition: 0.15s; }
	.chime-card:hover, .chime-card.selected { border-color: var(--primary); }
	.chime-card.selected { background: var(--primary-soft); }
	.controls-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.55rem; }
	.toggle-row { display: flex; align-items: flex-start; gap: 0.6rem; padding: 0.65rem 0.8rem; border-radius: var(--radius-sm); background: var(--surface-alt); border: 1px solid var(--border); cursor: pointer; font-size: 0.86rem; }
	.toggle-row input { margin-top: 0.2rem; accent-color: var(--primary); }
	.toggle-row span { display: flex; flex-direction: column; gap: 0.1rem; }
	.toggle-row small { font-size: 0.75rem; color: var(--text-secondary); }
	.sliders-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.75rem; padding-top: 0.25rem; }
	.field-box { display: flex; flex-direction: column; gap: 0.32rem; font-size: 0.82rem; font-weight: 600; color: var(--text-secondary); }
	.field-box select, .text-in { padding: 0.48rem 0.72rem; border-radius: var(--radius-sm); border: 1px solid var(--border-strong); background: var(--bg); color: var(--text); font-size: 0.86rem; }
	.mode-list { display: flex; flex-direction: column; gap: 0.42rem; }
	.mode-row { display: flex; align-items: flex-start; gap: 0.6rem; padding: 0.65rem 0.85rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface-alt); cursor: pointer; font-size: 0.88rem; }
	.mode-row.selected { border-color: var(--primary); background: var(--primary-soft); }
	.mode-row input { margin-top: 0.22rem; accent-color: var(--primary); }
	.sub-box { display: flex; flex-direction: column; gap: 0.5rem; padding: 0.85rem; border-radius: var(--radius-sm); background: var(--surface-alt); border: 1px solid var(--border); }
	@media (max-width: 780px) { .chime-grid, .controls-grid, .sliders-grid { grid-template-columns: 1fr; } }
</style>
