<script lang="ts">
	import '../app.css';
	import { base } from '$app/paths';
	import { page } from '$app/stores';

	let { children } = $props();

	const navLinks = [
		{ href: '/', label: 'Path' },
		{ href: '/letters', label: 'Kana' },
		{ href: '/vocab', label: 'Vocab' },
		{ href: '/tutor', label: 'Tutor' },
		{ href: '/exam', label: 'Exams' },
		{ href: '/transcript', label: 'Transcript' }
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
			<a href={`${base}/`} class="brand">
				<span class="hanko" aria-hidden="true">道</span>
				<strong class="brand-name">日本語</strong>
			</a>

			<nav class="main-nav" aria-label="Primary">
				{#each navLinks as item}
					<a
						href={item.href === '/' ? `${base}/` : `${base}${item.href}`}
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
		background: color-mix(in srgb, var(--bg) 92%, transparent);
		backdrop-filter: blur(12px);
		border-bottom: 1px solid var(--border);
	}

	.topbar-inner {
		max-width: 1140px;
		margin: 0 auto;
		padding: 0.75rem 1.75rem;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}

	.brand {
		display: flex;
		align-items: center;
		gap: 0.55rem;
	}

	.hanko {
		width: 1.85rem;
		height: 1.85rem;
		border-radius: 6px;
		background: var(--primary);
		color: #fff;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-weight: 700;
		font-size: 0.95rem;
	}

	.brand-name {
		font-size: 1rem;
		font-weight: 700;
		letter-spacing: -0.01em;
	}

	.main-nav {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}

	.nav-link {
		padding: 0.42rem 0.9rem;
		border-radius: 999px;
		font-size: 0.9rem;
		font-weight: 500;
		color: var(--text-secondary);
		transition: background-color 0.15s, color 0.15s;
	}

	.nav-link:hover {
		background: var(--surface-alt);
		color: var(--text);
	}

	.nav-link.active {
		background: var(--primary);
		color: #fff;
		font-weight: 600;
	}

	.main-container {
		flex: 1;
		width: 100%;
		max-width: 1140px;
		margin: 0 auto;
		padding: 2rem 1.75rem 4rem;
	}

	@media (max-width: 640px) {
		.topbar-inner {
			padding: 0.65rem 1rem;
		}
		.nav-link {
			padding: 0.36rem 0.7rem;
			font-size: 0.84rem;
		}
		.main-container {
			padding: 1.25rem 1rem 3rem;
		}
	}
</style>
