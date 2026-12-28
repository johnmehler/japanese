<script lang="ts">
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { goto, invalidate } from '$app/navigation';
	import { page } from '$app/stores';
	import {
		SYNC_UPDATED_EVENT,
		flushPendingSyncs,
		forceSyncNow,
		getLocalDataSummary,
		getSyncSnapshot,
		subscribeSyncStatus,
		type SyncSnapshot
	} from '$lib/cloudSync';
	import { FLUENCY_PATH } from '$lib/data/path';

	let { data } = $props();
	let supabase = $derived(data.supabase);
	let user = $derived(data.user);
	let cloudEnabled = $derived(data.cloudEnabled);

	let authMode = $state<'signin' | 'signup' | 'magic'>('signin');
	let email = $state('');
	let password = $state('');
	let submitting = $state(false);
	let syncingNow = $state(false);
	let statusMsg = $state<string | null>(null);
	let errorMsg = $state<string | null>(null);

	let syncSnap = $state<SyncSnapshot>(getSyncSnapshot());
	let localSummary = $state({
		masteredUnits: 0,
		srsCards: 0,
		masteryItems: 0,
		mistakes: 0,
		examAttempts: 0
	});

	function refreshSummary() {
		localSummary = getLocalDataSummary();
	}

	$effect(() => {
		if (user && syncSnap.status === 'synced' && statusMsg?.includes('syncing')) {
			statusMsg = null;
		}
	});

	onMount(() => {
		refreshSummary();
		if ($page.url.searchParams.get('error') === 'confirm_failed') {
			errorMsg = 'That confirmation link expired or was already used. Sign in below or request a fresh link.';
		}

		const unsub = subscribeSyncStatus((snap) => {
			syncSnap = snap;
			if (snap.status === 'synced') refreshSummary();
		});
		const onSync = () => refreshSummary();
		window.addEventListener(SYNC_UPDATED_EVENT, onSync);

		return () => {
			unsub();
			window.removeEventListener(SYNC_UPDATED_EVENT, onSync);
		};
	});

	async function handleSubmit() {
		if (!supabase) return;
		const cleanEmail = email.trim();
		if (!cleanEmail) {
			errorMsg = 'Enter your email address.';
			return;
		}
		if (authMode !== 'magic' && password.length < 6) {
			errorMsg = 'Password must be at least 6 characters.';
			return;
		}

		submitting = true;
		errorMsg = null;
		statusMsg = null;

		try {
			const redirectUrl = `${window.location.origin}${base}/auth/confirm`;

			if (authMode === 'signin') {
				const { error } = await supabase.auth.signInWithPassword({
					email: cleanEmail,
					password
				});
				if (error) throw error;
				await invalidate('supabase:auth');
				statusMsg = 'Signed in — syncing your progress now…';
			} else if (authMode === 'signup') {
				const { data: signUpData, error } = await supabase.auth.signUp({
					email: cleanEmail,
					password,
					options: {
						emailRedirectTo: redirectUrl
					}
				});
				if (error) throw error;
				if (signUpData.session) {
					await invalidate('supabase:auth');
					statusMsg = 'Account created & signed in — uploading your local progress now!';
				} else {
					statusMsg =
						'Account created! Check your inbox for a confirmation link (or disable "Confirm email" in Supabase Auth settings for instant login).';
				}
			} else {
				const { error } = await supabase.auth.signInWithOtp({
					email: cleanEmail,
					options: {
						emailRedirectTo: redirectUrl
					}
				});
				if (error) throw error;
				statusMsg = 'Magic link sent! Open the link from your email on this device to sign in.';
			}
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Authentication failed.';
		} finally {
			submitting = false;
		}
	}

	async function handleSyncNow() {
		if (syncingNow) return;
		syncingNow = true;
		errorMsg = null;
		try {
			await forceSyncNow();
			refreshSummary();
		} finally {
			syncingNow = false;
		}
	}

	async function handleSignOut() {
		if (!supabase || submitting) return;
		submitting = true;
		errorMsg = null;
		statusMsg = null;
		try {
			await flushPendingSyncs();
			const { error } = await supabase.auth.signOut();
			if (error) throw error;
			await invalidate('supabase:auth');
			await goto(`${base}/account`);
		} catch (err) {
			errorMsg = err instanceof Error ? err.message : 'Sign out failed.';
		} finally {
			submitting = false;
		}
	}

	function formatSyncedTime(ts: number | null): string {
		if (!ts) return 'Not yet synced';
		return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
	}
</script>

<svelte:head>
	<title>Account & Cloud Sync · 日本語</title>
</svelte:head>

<section class="account-shell">
	<header class="account-head">
		<div>
			<h1>Account & Cloud Sync <span class="sub-jp">同期アカウント</span></h1>
			<p class="account-sub">
				Keep your Fluency Path, SM-2 spaced repetition, Kana/Vocab/Kanji mastery, Mistake Log, and Exam Transcript synced between your phone and laptop.
			</p>
		</div>
		<a href={`${base}/`} class="btn btn-ghost btn-sm">← Back to Path</a>
	</header>

	{#if !cloudEnabled}
		<div class="card notice-card">
			<span class="badge badge-primary">Local-Only Mode</span>
			<p>
				Cloud sync environment variables (<code>PUBLIC_SUPABASE_URL</code> and <code>PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>) are not configured in this environment yet. Progress is currently saved in this browser only.
			</p>
		</div>
	{:else if user}
		<div class="card signed-card">
			<div class="signed-top">
				<div>
					<span class="badge badge-success">Signed In · Cloud Sync Active</span>
					<h2 class="user-email">{user.email ?? 'Signed-in account'}</h2>
					<p class="sync-meta mono">
						Status:
						<strong class:status-ok={syncSnap.status === 'synced'} class:status-err={syncSnap.status === 'error'}>
							{syncSnap.status === 'syncing'
								? 'Syncing…'
								: syncSnap.status === 'synced'
									? 'Synced ✓'
									: syncSnap.status === 'offline'
										? 'Offline (will sync when back online)'
										: syncSnap.status === 'error'
											? 'Sync error'
											: 'Ready'}
						</strong>
						· Last sync: {formatSyncedTime(syncSnap.lastSyncedAt)}
					</p>
				</div>

				<div class="signed-actions">
					<button type="button" class="btn btn-primary btn-sm" onclick={handleSyncNow} disabled={syncingNow}>
						{syncingNow ? 'Syncing…' : 'Sync Now'}
					</button>
					<button type="button" class="btn btn-ghost btn-sm" onclick={handleSignOut} disabled={submitting}>
						Sign Out
					</button>
				</div>
			</div>

			{#if syncSnap.lastError}
				<p class="msg-err">{syncSnap.lastError}</p>
			{/if}
			{#if errorMsg}
				<p class="msg-err">{errorMsg}</p>
			{/if}
			{#if statusMsg}
				<p class="msg-ok">{statusMsg}</p>
			{/if}

			<div class="sync-summary-grid">
				<div class="sum-box">
					<span class="sum-label">Units Mastered</span>
					<strong>{localSummary.masteredUnits} / {FLUENCY_PATH.length}</strong>
				</div>
				<div class="sum-box">
					<span class="sum-label">Path SRS Cards</span>
					<strong>{localSummary.srsCards}</strong>
				</div>
				<div class="sum-box">
					<span class="sum-label">Tracked Kana/Vocab</span>
					<strong>{localSummary.masteryItems}</strong>
				</div>
				<div class="sum-box">
					<span class="sum-label">Exam Attempts</span>
					<strong>{localSummary.examAttempts}</strong>
				</div>
			</div>

			<p class="sync-footnote">
				Changes save locally right away for instant speed, then sync automatically to Supabase within ~1 second and refresh whenever you switch back to this tab on another device.
			</p>
		</div>
	{:else}
		<div class="auth-layout">
			<div class="card auth-card">
				<div class="mode-tabs" role="tablist">
					<button
						type="button"
						role="tab"
						aria-selected={authMode === 'signin'}
						class="mode-tab"
						class:active={authMode === 'signin'}
						onclick={() => {
							authMode = 'signin';
							errorMsg = null;
							statusMsg = null;
						}}
					>
						Sign In
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={authMode === 'signup'}
						class="mode-tab"
						class:active={authMode === 'signup'}
						onclick={() => {
							authMode = 'signup';
							errorMsg = null;
							statusMsg = null;
						}}
					>
						Create Account
					</button>
					<button
						type="button"
						role="tab"
						aria-selected={authMode === 'magic'}
						class="mode-tab"
						class:active={authMode === 'magic'}
						onclick={() => {
							authMode = 'magic';
							errorMsg = null;
							statusMsg = null;
						}}
					>
						Magic Link
					</button>
				</div>

				<form
					class="auth-form"
					onsubmit={(e) => {
						e.preventDefault();
						handleSubmit();
					}}
				>
					<label class="field">
						<span>Email</span>
						<input
							type="email"
							bind:value={email}
							placeholder="you@example.com"
							autocomplete="email"
							required
							disabled={submitting}
						/>
					</label>

					{#if authMode !== 'magic'}
						<label class="field">
							<span>Password</span>
							<input
								type="password"
								bind:value={password}
								placeholder={authMode === 'signup' ? 'At least 6 characters' : 'Your password'}
								autocomplete={authMode === 'signup' ? 'new-password' : 'current-password'}
								minlength={6}
								required
								disabled={submitting}
							/>
						</label>
					{/if}

					{#if errorMsg}
						<p class="msg-err">{errorMsg}</p>
					{/if}
					{#if statusMsg}
						<p class="msg-ok">{statusMsg}</p>
					{/if}

					<button type="submit" class="btn btn-primary btn-block" disabled={submitting}>
						{#if submitting}
							Working…
						{:else if authMode === 'signin'}
							Sign In & Sync →
						{:else if authMode === 'signup'}
							Create Account & Sync →
						{:else}
							Send Magic Link →
						{/if}
					</button>
				</form>
			</div>

			<div class="card import-card">
				<span class="badge badge-indigo">Automatic Migration</span>
				<h3>Progress Ready on This Device</h3>
				<p class="import-desc">
					When you sign in, everything currently saved in this browser is automatically merged with your cloud account — nothing gets overwritten or lost.
				</p>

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
	.account-shell {
		max-width: 860px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
	}

	.account-head {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.account-head h1 {
		font-size: 1.65rem;
	}

	.sub-jp {
		font-size: 1rem;
		color: var(--primary);
		margin-left: 0.35rem;
	}

	.account-sub {
		color: var(--text-secondary);
		font-size: 0.92rem;
		max-width: 60ch;
		margin-top: 0.2rem;
	}

	.notice-card,
	.signed-card {
		padding: 1.5rem 1.7rem;
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.signed-top {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.user-email {
		font-size: 1.3rem;
		margin-top: 0.35rem;
	}

	.sync-meta {
		font-size: 0.8rem;
		color: var(--text-secondary);
		margin-top: 0.2rem;
	}

	.status-ok {
		color: var(--success);
	}

	.status-err {
		color: var(--primary);
	}

	.signed-actions {
		display: flex;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.sync-summary-grid {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 0.7rem;
	}

	.sum-box {
		padding: 0.8rem 0.95rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		border: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}

	.sum-label {
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-muted);
		font-weight: 600;
	}

	.sum-box strong {
		font-size: 1.15rem;
	}

	.sync-footnote {
		font-size: 0.84rem;
		color: var(--text-secondary);
	}

	.auth-layout {
		display: grid;
		grid-template-columns: 1.2fr 1fr;
		gap: 1rem;
		align-items: start;
	}

	.auth-card,
	.import-card {
		padding: 1.4rem 1.5rem;
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.mode-tabs {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.35rem;
		padding: 0.25rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		border: 1px solid var(--border);
	}

	.mode-tab {
		padding: 0.45rem 0.5rem;
		border-radius: 6px;
		border: none;
		background: transparent;
		color: var(--text-secondary);
		font-size: 0.84rem;
		font-weight: 600;
	}

	.mode-tab.active {
		background: var(--surface);
		color: var(--text);
		box-shadow: var(--shadow-sm);
	}

	.auth-form {
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		font-size: 0.84rem;
		font-weight: 600;
		color: var(--text-secondary);
	}

	.field input {
		padding: 0.65rem 0.85rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--bg);
		color: var(--text);
		font-size: 0.96rem;
		outline: none;
	}

	.field input:focus {
		border-color: var(--primary);
	}

	.btn-block {
		width: 100%;
		padding: 0.72rem 1rem;
		font-weight: 600;
	}

	.btn-sm {
		padding: 0.38rem 0.75rem;
		font-size: 0.82rem;
	}

	.msg-err {
		padding: 0.6rem 0.8rem;
		border-radius: var(--radius-sm);
		background: var(--primary-soft);
		border: 1px solid var(--primary);
		color: var(--primary);
		font-size: 0.85rem;
	}

	.msg-ok {
		padding: 0.6rem 0.8rem;
		border-radius: var(--radius-sm);
		background: var(--success-soft);
		border: 1px solid var(--success);
		color: var(--success);
		font-size: 0.85rem;
	}

	.import-card h3 {
		font-size: 1.05rem;
	}

	.import-desc {
		font-size: 0.85rem;
		color: var(--text-secondary);
		line-height: 1.5;
	}

	.import-stats {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		padding-top: 0.35rem;
		border-top: 1px solid var(--border);
		font-size: 0.85rem;
	}

	.import-stats div {
		display: flex;
		justify-content: space-between;
		color: var(--text-secondary);
	}

	.import-stats strong {
		color: var(--text);
	}

	@media (max-width: 720px) {
		.auth-layout {
			grid-template-columns: 1fr;
		}
		.sync-summary-grid {
			grid-template-columns: repeat(2, 1fr);
		}
	}
</style>
