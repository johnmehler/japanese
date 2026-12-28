<script lang="ts">
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { goto, invalidate } from '$app/navigation';
	import { page } from '$app/stores';
	import { SYNC_UPDATED_EVENT, flushPendingSyncs, forceSyncNow, getLocalDataSummary, getSyncSnapshot, subscribeSyncStatus, type SyncSnapshot } from '$lib/cloudSync';
	import { FLUENCY_PATH } from '$lib/data/path';
	import { getWebAuthRedirectUrl, isDesktopApp } from '$lib/desktop';

	let { data } = $props();
	let supabase = $derived(data.supabase);
	let user = $derived(data.user);
	let cloudEnabled = $derived(data.cloudEnabled);

	let authMode = $state<'signin' | 'signup' | 'magic'>('signin');
	let email = $state('');
	let password = $state('');
	let otpCode = $state('');
	let awaitingOtp = $state(false);
	let desktopMode = $state(false);
	let submitting = $state(false);
	let syncingNow = $state(false);
	let statusMsg = $state<string | null>(null);
	let errorMsg = $state<string | null>(null);
	let syncSnap = $state<SyncSnapshot>(getSyncSnapshot());
	let localSummary = $state({ masteredUnits: 0, srsCards: 0, masteryItems: 0, mistakes: 0, examAttempts: 0 });

	const refreshSummary = () => { localSummary = getLocalDataSummary(); };

	$effect(() => { if (user && syncSnap.status === 'synced' && statusMsg?.includes('syncing')) statusMsg = null; });

	onMount(() => {
		desktopMode = isDesktopApp();
		refreshSummary();
		if ($page.url.searchParams.get('error') === 'confirm_failed') {
			errorMsg = 'That confirmation link expired or was already used. Sign in below or request a fresh link.';
		}
		const unsub = subscribeSyncStatus((s) => { syncSnap = s; if (s.status === 'synced') refreshSummary(); });
		window.addEventListener(SYNC_UPDATED_EVENT, refreshSummary);
		return () => { unsub(); window.removeEventListener(SYNC_UPDATED_EVENT, refreshSummary); };
	});

	async function handleSubmit() {
		if (!supabase) return;
		const cleanEmail = email.trim();
		if (!cleanEmail) { errorMsg = 'Enter your email address.'; return; }
		if (authMode !== 'magic' && password.length < 6) { errorMsg = 'Password must be at least 6 characters.'; return; }
		submitting = true; errorMsg = null; statusMsg = null;
		try {
			const emailRedirectTo = getWebAuthRedirectUrl();
			if (authMode === 'signin') {
				const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
				if (error) throw error;
				await invalidate('supabase:auth');
				statusMsg = 'Signed in — syncing your progress now…';
			} else if (authMode === 'signup') {
				const { data: d, error } = await supabase.auth.signUp({ email: cleanEmail, password, options: { emailRedirectTo } });
				if (error) throw error;
				if (d.session) { await invalidate('supabase:auth'); statusMsg = 'Account created & signed in — uploading your local progress now!'; }
				else statusMsg = 'Account created! Check your inbox for a confirmation link (or disable "Confirm email" in Supabase Auth settings for instant login).';
			} else if (desktopMode && awaitingOtp && otpCode.trim()) {
				const { error } = await supabase.auth.verifyOtp({ email: cleanEmail, token: otpCode.trim(), type: 'email' });
				if (error) throw error;
				awaitingOtp = false; otpCode = '';
				await invalidate('supabase:auth');
				statusMsg = 'Signed in — syncing your progress now…';
			} else {
				const { error } = await supabase.auth.signInWithOtp({ email: cleanEmail, options: { emailRedirectTo } });
				if (error) throw error;
				if (desktopMode) {
					awaitingOtp = true;
					statusMsg = 'One-time code sent! Enter the 6-digit code from your email below (or use Sign In with password).';
				} else {
					statusMsg = 'Magic link sent! Open the link from your email on this device to sign in.';
				}
			}
		} catch (err) { errorMsg = err instanceof Error ? err.message : 'Authentication failed.'; }
		finally { submitting = false; }
	}

	async function handleSyncNow() {
		if (syncingNow) return;
		syncingNow = true; errorMsg = null;
		try { await forceSyncNow(); refreshSummary(); } finally { syncingNow = false; }
	}

	async function handleSignOut() {
		if (!supabase || submitting) return;
		submitting = true; errorMsg = null; statusMsg = null;
		try {
			await flushPendingSyncs();
			const { error } = await supabase.auth.signOut();
			if (error) throw error;
			await invalidate('supabase:auth');
			await goto(`${base}/account`);
		} catch (err) { errorMsg = err instanceof Error ? err.message : 'Sign out failed.'; }
		finally { submitting = false; }
	}

	const fmtTime = (ts: number | null) => ts ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'Not yet synced';
	const syncLabels: Record<SyncSnapshot['status'], string> = { syncing: 'Syncing…', synced: 'Synced ✓', offline: 'Offline (will sync when back online)', error: 'Sync error', 'local-only': 'Ready' };
</script>

<svelte:head><title>Account & Cloud Sync · 日本語</title></svelte:head>

<section class="account-shell">
	<header class="page-head">
		<div>
			<h1>Account & Cloud Sync <span class="sub-jp">同期アカウント</span></h1>
			<p class="page-desc">Keep your Fluency Path, SM-2 spaced repetition, Kana/Vocab/Kanji mastery, Mistake Log, and Exam Transcript synced between your phone and laptop.</p>
		</div>
		<a href={`${base}/`} class="btn btn-ghost btn-sm">← Back to Path</a>
	</header>

	{#if !cloudEnabled}
		<div class="card panel">
			<span class="badge badge-primary">Local-Only Mode</span>
			<p>Cloud sync environment variables (<code>PUBLIC_SUPABASE_URL</code> and <code>PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>) are not configured in this environment yet. Progress is currently saved in this browser only.</p>
		</div>
	{:else if user}
		<div class="card panel">
			<div class="panel-head">
				<div>
					<span class="badge badge-success">Signed In · Cloud Sync Active</span>
					<h2 class="user-email">{user.email ?? 'Signed-in account'}</h2>
					<p class="rec-meta mono">
						Status: <strong class:ok-c={syncSnap.status === 'synced'} class:bad-c={syncSnap.status === 'error'}>{syncLabels[syncSnap.status]}</strong>
						· Last sync: {fmtTime(syncSnap.lastSyncedAt)}
					</p>
				</div>
				<div class="head-actions">
					<button type="button" class="btn btn-primary btn-sm" onclick={handleSyncNow} disabled={syncingNow}>{syncingNow ? 'Syncing…' : 'Sync Now'}</button>
					<button type="button" class="btn btn-ghost btn-sm" onclick={handleSignOut} disabled={submitting}>Sign Out</button>
				</div>
			</div>

			{#if syncSnap.lastError}<p class="msg-err">{syncSnap.lastError}</p>{/if}
			{#if errorMsg}<p class="msg-err">{errorMsg}</p>{/if}
			{#if statusMsg}<p class="msg-ok">{statusMsg}</p>{/if}

			<div class="stat-grid">
				<div class="stat-card card"><span class="stat-label">Units Mastered</span><strong>{localSummary.masteredUnits} / {FLUENCY_PATH.length}</strong></div>
				<div class="stat-card card"><span class="stat-label">Path SRS Cards</span><strong>{localSummary.srsCards}</strong></div>
				<div class="stat-card card"><span class="stat-label">Tracked Kana/Vocab</span><strong>{localSummary.masteryItems}</strong></div>
				<div class="stat-card card"><span class="stat-label">Exam Attempts</span><strong>{localSummary.examAttempts}</strong></div>
			</div>
			<p class="panel-sub">Changes save locally right away for instant speed, then sync automatically to Supabase within ~1 second and refresh whenever you switch back to this tab on another device.</p>
		</div>
	{:else}
		<div class="auth-layout">
			<div class="card panel">
				<div class="mode-tabs" role="tablist">
					{#each [['signin', 'Sign In'], ['signup', 'Create Account'], ['magic', 'Magic Link']] as const as [m, lbl]}
						<button type="button" role="tab" aria-selected={authMode === m} class="mode-tab" class:active={authMode === m}
							onclick={() => { authMode = m; errorMsg = null; statusMsg = null; }}>{lbl}</button>
					{/each}
				</div>
				<form class="auth-form" onsubmit={(e) => { e.preventDefault(); handleSubmit(); }}>
					<label class="field">
						<span>Email</span>
						<input type="email" bind:value={email} placeholder="you@example.com" autocomplete="email" required disabled={submitting} />
					</label>
					{#if authMode !== 'magic'}
						<label class="field">
							<span>Password</span>
							<input type="password" bind:value={password} placeholder={authMode === 'signup' ? 'At least 6 characters' : 'Your password'}
								autocomplete={authMode === 'signup' ? 'new-password' : 'current-password'} minlength={6} required disabled={submitting} />
						</label>
					{:else if desktopMode && awaitingOtp}
						<label class="field">
							<span>6-Digit Email Code</span>
							<input type="text" bind:value={otpCode} placeholder="123456" inputmode="numeric" autocomplete="one-time-code" required disabled={submitting} />
						</label>
					{/if}
					{#if errorMsg}<p class="msg-err">{errorMsg}</p>{/if}
					{#if statusMsg}<p class="msg-ok">{statusMsg}</p>{/if}
					<button type="submit" class="btn btn-primary btn-block" disabled={submitting}>
						{submitting ? 'Working…' : authMode === 'signin' ? 'Sign In & Sync →' : authMode === 'signup' ? 'Create Account & Sync →' : desktopMode && awaitingOtp ? 'Verify Code & Sync →' : desktopMode ? 'Send Email Code →' : 'Send Magic Link →'}
					</button>
				</form>
			</div>

			<div class="card panel">
				<span class="badge badge-indigo">Automatic Migration</span>
				<h3>Progress Ready on This Device</h3>
				<p class="panel-sub">When you sign in, everything currently saved in this browser is automatically merged with your cloud account — nothing gets overwritten or lost.</p>
				<div class="import-stats">
					<div><span>Units mastered</span><strong>{localSummary.masteredUnits}</strong></div>
					<div><span>SRS cards scheduled</span><strong>{localSummary.srsCards}</strong></div>
					<div><span>Kana & vocab reps</span><strong>{localSummary.masteryItems}</strong></div>
					<div><span>Mistakes tracked</span><strong>{localSummary.mistakes}</strong></div>
					<div><span>Exam attempts</span><strong>{localSummary.examAttempts}</strong></div>
				</div>
			</div>
		</div>
	{/if}
</section>

<style>
	.account-shell { max-width: 860px; margin: 0 auto; display: flex; flex-direction: column; gap: 1rem; }
	.user-email { font-size: 1.25rem; margin-top: 0.3rem; }
	.auth-layout { display: grid; grid-template-columns: 1.2fr 1fr; gap: 1rem; align-items: start; }
	.mode-tabs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.3rem; padding: 0.22rem; border-radius: var(--radius-sm); background: var(--surface-alt); border: 1px solid var(--border); }
	.mode-tab { padding: 0.42rem; border-radius: 6px; border: none; background: transparent; color: var(--text-secondary); font-size: 0.84rem; font-weight: 600; }
	.mode-tab.active { background: var(--surface); color: var(--text); box-shadow: var(--shadow-sm); }
	.auth-form { display: flex; flex-direction: column; gap: 0.8rem; }
	.field { display: flex; flex-direction: column; gap: 0.28rem; font-size: 0.84rem; font-weight: 600; color: var(--text-secondary); }
	.field input { padding: 0.62rem 0.85rem; border-radius: var(--radius-sm); border: 1px solid var(--border-strong); background: var(--bg); color: var(--text); font-size: 0.95rem; outline: none; }
	.field input:focus { border-color: var(--primary); }
	.import-stats { display: flex; flex-direction: column; gap: 0.38rem; padding-top: 0.4rem; border-top: 1px solid var(--border); font-size: 0.85rem; }
	.import-stats div { display: flex; justify-content: space-between; color: var(--text-secondary); }
	.import-stats strong { color: var(--text); }
	@media (max-width: 720px) { .auth-layout { grid-template-columns: 1fr; } }
</style>
