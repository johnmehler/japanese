<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { goto, invalidate } from '$app/navigation';
	import { page } from '$app/stores';
	import { bindCloudSync, flushPendingSyncs, forceSyncNow, getSyncSnapshot, subscribeSyncStatus, syncWithCloud, type SyncSnapshot } from '$lib/cloudSync';
	import { getDaemonStatus, isDesktopApp, listenDesktopEvent, scheduleDesktopSrsPush, type DaemonStatus } from '$lib/desktop';

	let { data, children } = $props();
	let supabase = $derived(data.supabase);
	let user = $derived(data.user);
	let sessionExp = $derived(data.sessionExp);
	let cloudEnabled = $derived(data.cloudEnabled);
	let syncSnap = $state<SyncSnapshot>(getSyncSnapshot());
	let desktopApp = $state(false);
	let daemonStatus = $state<DaemonStatus | null>(null);
	let online = $state(true);

	const navLinks = [
		['/', 'Path'], ['/script', 'Script'], ['/vocab', 'Vocab'], ['/verbs', 'Verbs'],
		['/tutor', 'Conversations'], ['/exam', 'Exams'], ['/transcript', 'Transcript']
	] as const;

	function isActive(href: string, pathname: string): boolean {
		const rel = pathname.startsWith(base) ? pathname.slice(base.length) || '/' : pathname;
		if (href === '/') return rel === '/';
		if (href === '/script') return rel.startsWith('/script') || rel.startsWith('/letters') || rel.startsWith('/kanji');
		return rel.startsWith(href);
	}

	$effect(() => { if (typeof window !== 'undefined') bindCloudSync(supabase, user?.id ?? null); });

	onMount(() => {
		desktopApp = isDesktopApp();
		online = typeof navigator === 'undefined' || navigator.onLine !== false;

		const refreshDaemon = async () => {
			if (!desktopApp) return;
			try { daemonStatus = await getDaemonStatus(); } catch { /* ignore */ }
		};

		if (desktopApp) {
			scheduleDesktopSrsPush(true);
			void refreshDaemon();
		}

		const unsubSync = subscribeSyncStatus((s) => { syncSnap = s; });
		const authSub = supabase?.auth.onAuthStateChange((_ev, s) => {
			if ((s?.expires_at ?? null) !== sessionExp || (s?.user?.id ?? null) !== (user?.id ?? null)) void invalidate('supabase:auth');
		});
		const onVis = () => {
			if (document.visibilityState === 'hidden') void flushPendingSyncs();
			else {
				void syncWithCloud('refresh');
				if (desktopApp) { scheduleDesktopSrsPush(true); void refreshDaemon(); }
			}
		};
		const onHide = () => { void flushPendingSyncs(); };
		const onOnline = () => { online = true; void forceSyncNow(); };
		const onOffline = () => { online = false; };
		document.addEventListener('visibilitychange', onVis);
		window.addEventListener('pagehide', onHide);
		window.addEventListener('online', onOnline);
		window.addEventListener('offline', onOffline);

		let unlistenDue: (() => void) | null = null;
		let unlistenDaemon: (() => void) | null = null;
		let daemonPoll: ReturnType<typeof setInterval> | null = null;

		if (desktopApp) {
			void listenDesktopEvent('nihongo:open-due-reviews', async () => {
				const target = `${base}/`;
				if ($page.url.pathname !== target) await goto(`${base}/?action=due`);
				else window.dispatchEvent(new CustomEvent('nihongo:start-due-review'));
			}).then((fn) => { unlistenDue = fn; });

			void listenDesktopEvent('nihongo:daemon-updated', () => {
				void refreshDaemon();
			}).then((fn) => { unlistenDaemon = fn; });

			daemonPoll = setInterval(() => {
				if (document.visibilityState === 'visible') void refreshDaemon();
			}, 30_000);
		}

		return () => {
			unsubSync();
			authSub?.data.subscription.unsubscribe();
			document.removeEventListener('visibilitychange', onVis);
			window.removeEventListener('pagehide', onHide);
			window.removeEventListener('online', onOnline);
			window.removeEventListener('offline', onOffline);
			unlistenDue?.();
			unlistenDaemon?.();
			if (daemonPoll) clearInterval(daemonPoll);
		};
	});

	function shortEmail(email?: string | null): string {
		if (!email) return 'Account';
		const p = email.split('@')[0];
		return p.length > 14 ? `${p.slice(0, 12)}…` : p;
	}

	let daemonBadgeLabel = $derived.by(() => {
		if (!online) return 'Offline';
		const r = daemonStatus?.readiness;
		if (!r) return 'Daemon';
		if (daemonStatus && !daemonStatus.config.enabled) return 'Paused';
		if (r.optimal_now) return r.due_now_count > 0 ? `${r.due_now_count} due` : 'Optimal';
		if (r.due_now_count > 0) return `${r.due_now_count} due`;
		return `${r.estimated_retention_pct}%`;
	});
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
				{#if desktopApp}
					<a href={`${base}/desktop`} class="daemon-pill" class:active={isActive('/desktop', $page.url.pathname)}
						class:optimal={Boolean(daemonStatus?.readiness.optimal_now && daemonStatus?.config.enabled)}
						title={daemonStatus?.readiness.reason || 'Always-On Study Daemon & Offline Settings'}>
						<span class="daemon-dot" class:optimal={Boolean(daemonStatus?.readiness.optimal_now)} class:paused={!online || !daemonStatus?.config.enabled} aria-hidden="true"></span>
						<span>{daemonBadgeLabel}</span>
					</a>
				{/if}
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
	.topbar-inner { max-width: 1240px; margin: 0 auto; padding: 0.72rem 1.75rem; display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
	.brand { display: flex; align-items: center; gap: 0.55rem; flex-shrink: 0; }
	.hanko { width: 1.85rem; height: 1.85rem; border-radius: 6px; background: var(--primary); color: #fff; display: inline-flex; align-items: center; justify-content: center; font-weight: 700; font-size: 0.95rem; }
	.brand-name { font-size: 1rem; font-weight: 700; letter-spacing: -0.01em; }
	.main-nav { display: flex; align-items: center; gap: 0.25rem; flex-wrap: wrap; justify-content: flex-end; }
	.nav-link { padding: 0.4rem 0.82rem; border-radius: 999px; font-size: 0.88rem; font-weight: 500; color: var(--text-secondary); transition: background-color 0.15s, color 0.15s; }
	.nav-link:hover { background: var(--surface-alt); color: var(--text); }
	.nav-link.active { background: var(--primary); color: #fff; font-weight: 600; }
	.account-pill, .daemon-pill { margin-left: 0.25rem; padding: 0.34rem 0.75rem; border-radius: 999px; border: 1px solid var(--border-strong); background: var(--surface); font-size: 0.82rem; font-weight: 600; display: inline-flex; align-items: center; gap: 0.4rem; }
	.account-pill:hover, .account-pill.active, .daemon-pill:hover, .daemon-pill.active { border-color: var(--primary); background: color-mix(in srgb, var(--primary-soft) 50%, var(--surface)); }
	.daemon-pill.optimal { border-color: var(--warn); background: color-mix(in srgb, var(--warn-soft) 65%, var(--surface)); }
	.sync-dot, .daemon-dot { width: 0.48rem; height: 0.48rem; border-radius: 999px; background: var(--success); flex-shrink: 0; }
	.sync-dot.syncing, .daemon-dot.optimal { background: var(--warn); }
	.sync-dot.err, .daemon-dot.paused { background: var(--text-muted); }
	.main-container { flex: 1; width: 100%; max-width: 1240px; margin: 0 auto; padding: 1.75rem 1.75rem 4rem; }
	@media (max-width: 640px) {
		.topbar-inner { padding: 0.65rem 1rem; }
		.nav-link { padding: 0.32rem 0.6rem; font-size: 0.8rem; }
		.account-pill, .daemon-pill { padding: 0.3rem 0.6rem; font-size: 0.78rem; }
		.main-container { padding: 1.25rem 1rem 3rem; }
	}
</style>
