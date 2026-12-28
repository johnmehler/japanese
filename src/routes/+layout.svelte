<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { invalidate } from '$app/navigation';
	import { page } from '$app/stores';
	import { bindCloudSync, flushPendingSyncs, getSyncSnapshot, subscribeSyncStatus, syncWithCloud, type SyncSnapshot } from '$lib/cloudSync';

	let { data, children } = $props();
	let supabase = $derived(data.supabase);
	let user = $derived(data.user);
	let sessionExp = $derived(data.sessionExp);
	let cloudEnabled = $derived(data.cloudEnabled);
	let syncSnap = $state<SyncSnapshot>(getSyncSnapshot());

	const navLinks = [
		['/', 'Path'], ['/letters', 'Kana'], ['/vocab', 'Vocab'], ['/verbs', 'Verbs'],
		['/kanji', 'Kanji'], ['/tutor', 'Tutor'], ['/exam', 'Exams'], ['/transcript', 'Transcript']
	] as const;

	function isActive(href: string, pathname: string): boolean {
		const rel = pathname.startsWith(base) ? pathname.slice(base.length) || '/' : pathname;
		return href === '/' ? rel === '/' : rel.startsWith(href);
	}

	$effect(() => { if (typeof window !== 'undefined') bindCloudSync(supabase, user?.id ?? null); });

	onMount(() => {
		const unsubSync = subscribeSyncStatus((s) => { syncSnap = s; });
		const authSub = supabase?.auth.onAuthStateChange((_ev, s) => {
			if ((s?.expires_at ?? null) !== sessionExp || (s?.user?.id ?? null) !== (user?.id ?? null)) void invalidate('supabase:auth');
		});
		const onVis = () => { if (document.visibilityState === 'hidden') void flushPendingSyncs(); else void syncWithCloud('refresh'); };
		const onHide = () => { void flushPendingSyncs(); };
		const onOnline = () => { void flushPendingSyncs().then(() => syncWithCloud('refresh')); };
		document.addEventListener('visibilitychange', onVis);
		window.addEventListener('pagehide', onHide);
		window.addEventListener('online', onOnline);
		return () => {
			unsubSync();
			authSub?.data.subscription.unsubscribe();
			document.removeEventListener('visibilitychange', onVis);
			window.removeEventListener('pagehide', onHide);
			window.removeEventListener('online', onOnline);
		};
	});

	function shortEmail(email?: string | null): string {
		if (!email) return 'Account';
		const p = email.split('@')[0];
		return p.length > 14 ? `${p.slice(0, 12)}…` : p;
	}
</script>

<div class="site-shell">
	<header class="topbar">
		<div class="topbar-inner">
			<a href={`${base}/`} class="brand">
				<span class="hanko" aria-hidden="true">道</span>
				<strong class="brand-name">日本語</strong>
			</a>
			<nav class="main-nav" aria-label="Primary">
				{#each navLinks as [href, label]}
					<a href={href === '/' ? `${base}/` : `${base}${href}`} class="nav-link" class:active={isActive(href, $page.url.pathname)}>{label}</a>
				{/each}
				{#if cloudEnabled}
					<a href={`${base}/account`} class="account-pill" class:active={isActive('/account', $page.url.pathname)}
						title={user ? `Signed in as ${user.email ?? 'user'} (${syncSnap.status})` : 'Sign in to sync between phone and laptop'}>
						{#if user}
							<span class="sync-dot" class:syncing={syncSnap.status === 'syncing'} class:err={syncSnap.status === 'error' || syncSnap.status === 'offline'} aria-hidden="true"></span>
							<span>{syncSnap.status === 'syncing' ? 'Syncing' : shortEmail(user.email)}</span>
						{:else}
							<span>Sign In</span>
						{/if}
					</a>
				{/if}
			</nav>
		</div>
	</header>
	<main class="main-container">{@render children()}</main>
</div>

<style>
	.site-shell { min-height: 100vh; display: flex; flex-direction: column; }
	.topbar { position: sticky; top: 0; z-index: 40; background: color-mix(in srgb, var(--bg) 92%, transparent); backdrop-filter: blur(12px); border-bottom: 1px solid var(--border); }
	.topbar-inner { max-width: 1140px; margin: 0 auto; padding: 0.72rem 1.75rem; display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
	.brand { display: flex; align-items: center; gap: 0.55rem; flex-shrink: 0; }
	.hanko { width: 1.85rem; height: 1.85rem; border-radius: 6px; background: var(--primary); color: #fff; display: inline-flex; align-items: center; justify-content: center; font-weight: 700; font-size: 0.95rem; }
	.brand-name { font-size: 1rem; font-weight: 700; letter-spacing: -0.01em; }
	.main-nav { display: flex; align-items: center; gap: 0.25rem; flex-wrap: wrap; justify-content: flex-end; }
	.nav-link { padding: 0.4rem 0.82rem; border-radius: 999px; font-size: 0.88rem; font-weight: 500; color: var(--text-secondary); transition: background-color 0.15s, color 0.15s; }
	.nav-link:hover { background: var(--surface-alt); color: var(--text); }
	.nav-link.active { background: var(--primary); color: #fff; font-weight: 600; }
	.account-pill { margin-left: 0.25rem; padding: 0.34rem 0.75rem; border-radius: 999px; border: 1px solid var(--border-strong); background: var(--surface); font-size: 0.82rem; font-weight: 600; display: inline-flex; align-items: center; gap: 0.4rem; }
	.account-pill:hover, .account-pill.active { border-color: var(--primary); background: color-mix(in srgb, var(--primary-soft) 50%, var(--surface)); }
	.sync-dot { width: 0.48rem; height: 0.48rem; border-radius: 999px; background: var(--success); flex-shrink: 0; }
	.sync-dot.syncing { background: var(--warn); }
	.sync-dot.err { background: var(--primary); }
	.main-container { flex: 1; width: 100%; max-width: 1140px; margin: 0 auto; padding: 2rem 1.75rem 4rem; }
	@media (max-width: 640px) {
		.topbar-inner { padding: 0.65rem 1rem; }
		.nav-link { padding: 0.32rem 0.6rem; font-size: 0.8rem; }
		.account-pill { padding: 0.3rem 0.6rem; font-size: 0.78rem; }
		.main-container { padding: 1.25rem 1rem 3rem; }
	}
</style>
