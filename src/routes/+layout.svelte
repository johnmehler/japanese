<script lang="ts">
	import '../app.css';
	import { base } from '$app/paths';
	import { page } from '$app/stores';

	let { children } = $props();

	const secondaryLinks = [
		{ href: '/tutor', label: 'Free Tutor' },
		{ href: '/letters', label: 'Kana' },
		{ href: '/vocab', label: 'Vocab' },
		{ href: '/kanji', label: 'Kanji' }
	];

	function isActive(href: string, pathname: string): boolean {
		const rel = pathname.startsWith(base) ? pathname.slice(base.length) || '/' : pathname;
		if (href === '/') return rel === '/';
		return rel.startsWith(href);
	}
</script>

<div class="site-shell">
	<header class="topbar">
		<div class="topbar-inner">
			<div class="left-group">
				<a href={`${base}/`} class="brand">
					<span class="hanko" aria-hidden="true">道</span>
					<span class="brand-text">
						<strong class="jp-serif">日本語 Path</strong>
						<span class="brand-sub">SRS + Socratic</span>
					</span>
				</a>

				<a href={`${base}/`} class="primary-tab" class:active={isActive('/', $page.url.pathname)}>
					Study Path
				</a>
			</div>

			<nav class="secondary-nav" aria-label="Free Practice">
				<span class="nav-label">Free Practice:</span>
				{#each secondaryLinks as item}
					<a
						href={`${base}${item.href}`}
						class="nav-link"
						class:active={isActive(item.href, $page.url.pathname)}
					>
						{item.label}
					</a>
				{/each}
			</nav>
		</div>
	</header>

	<main class="main-container">
		{@render children()}
	</main>
</div>

<style>
	.site-shell {
		min-height: 100vh;
		display: flex;
		flex-direction: column;
	}

	.topbar {
		position: sticky;
		top: 0;
		z-index: 40;
		background: color-mix(in srgb, var(--bg) 90%, transparent);
		backdrop-filter: blur(12px);
		border-bottom: 1px solid var(--border);
	}

	.topbar-inner {
		max-width: 1140px;
		margin: 0 auto;
		padding: 0.8rem 1.75rem;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.left-group {
		display: flex;
		align-items: center;
		gap: 1rem;
	}

	.brand {
		display: flex;
		align-items: center;
		gap: 0.6rem;
	}

	.hanko {
		width: 1.95rem;
		height: 1.95rem;
		border-radius: 6px;
		background: var(--primary);
		color: #fff;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-family: var(--font-serif);
		font-weight: 700;
		font-size: 0.98rem;
		box-shadow: inset 0 0 0 1.5px rgba(255, 255, 255, 0.25);
	}

	.brand-text {
		display: flex;
		flex-direction: column;
		line-height: 1.15;
	}

	.brand-text strong {
		font-size: 0.95rem;
	}

	.brand-sub {
		font-size: 0.66rem;
		color: var(--text-muted);
		letter-spacing: 0.04em;
		text-transform: uppercase;
	}

	.primary-tab {
		padding: 0.42rem 0.85rem;
		border-radius: 999px;
		font-size: 0.85rem;
		font-weight: 600;
		background: var(--primary-soft);
		color: var(--primary);
		border: 1px solid transparent;
	}

	.primary-tab.active {
		background: var(--primary);
		color: #fff;
	}

	.secondary-nav {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		flex-wrap: wrap;
	}

	.nav-label {
		font-size: 0.72rem;
		color: var(--text-muted);
		margin-right: 0.25rem;
	}

	.nav-link {
		padding: 0.34rem 0.62rem;
		border-radius: var(--radius-sm);
		font-size: 0.8rem;
		font-weight: 500;
		color: var(--text-secondary);
		border: 1px solid transparent;
		transition: background-color 0.15s, color 0.15s;
	}

	.nav-link:hover {
		background: var(--surface-alt);
		color: var(--text);
	}

	.nav-link.active {
		background: var(--surface);
		color: var(--text);
		border-color: var(--border);
	}

	.main-container {
		flex: 1;
		width: 100%;
		max-width: 1140px;
		margin: 0 auto;
		padding: 2rem 1.75rem 4rem;
	}

	@media (max-width: 640px) {
		.nav-label {
			display: none;
		}
		.topbar-inner {
			padding: 0.6rem 0.9rem;
		}
		.main-container {
			padding: 1rem 0.9rem 2.5rem;
		}
	}
</style>
