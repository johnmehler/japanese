<script lang="ts">
	import '../app.css';
	import { page } from '$app/stores';

	let { children } = $props();

	const navItems = [
		{ href: '/', label: 'Roadmap', jp: '道' },
		{ href: '/tutor', label: 'Socratic Tutor', jp: '問', accent: true },
		{ href: '/letters', label: 'Kana', jp: '仮名' },
		{ href: '/vocab', label: 'Vocab', jp: '語彙' },
		{ href: '/kanji', label: 'Kanji', jp: '漢字' }
	];

	function isActive(href: string, pathname: string): boolean {
		if (href === '/') return pathname === '/';
		return pathname.startsWith(href);
	}
</script>

<div class="site-shell">
	<header class="topbar">
		<div class="topbar-inner">
			<a href="/" class="brand">
				<span class="hanko" aria-hidden="true">問</span>
				<span class="brand-text">
					<strong class="jp-serif">日本語 Socratic</strong>
					<span class="brand-sub">Methodical Mastery</span>
				</span>
			</a>

			<nav class="main-nav" aria-label="Primary">
				{#each navItems as item}
					<a
						href={item.href}
						class="nav-link"
						class:active={isActive(item.href, $page.url.pathname)}
						class:accent={item.accent}
					>
						<span class="nav-jp">{item.jp}</span>
						<span>{item.label}</span>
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
		background: color-mix(in srgb, var(--bg) 88%, transparent);
		backdrop-filter: blur(12px);
		border-bottom: 1px solid var(--border);
	}

	.topbar-inner {
		max-width: 1180px;
		margin: 0 auto;
		padding: 0.7rem 1.25rem;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.brand {
		display: flex;
		align-items: center;
		gap: 0.65rem;
	}

	.hanko {
		width: 2rem;
		height: 2rem;
		border-radius: 6px;
		background: var(--primary);
		color: #fff;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-family: var(--font-serif);
		font-weight: 700;
		font-size: 1rem;
		box-shadow: inset 0 0 0 1.5px rgba(255, 255, 255, 0.28);
	}

	.brand-text {
		display: flex;
		flex-direction: column;
		line-height: 1.15;
	}

	.brand-text strong {
		font-size: 0.98rem;
		letter-spacing: -0.01em;
	}

	.brand-sub {
		font-size: 0.7rem;
		color: var(--text-muted);
		letter-spacing: 0.03em;
		text-transform: uppercase;
	}

	.main-nav {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		flex-wrap: wrap;
	}

	.nav-link {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.42rem 0.75rem;
		border-radius: var(--radius-sm);
		font-size: 0.85rem;
		font-weight: 500;
		color: var(--text-secondary);
		transition: background-color 0.15s, color 0.15s, border-color 0.15s;
		border: 1px solid transparent;
	}

	.nav-link:hover {
		background: var(--surface-alt);
		color: var(--text);
	}

	.nav-link.active {
		background: var(--surface);
		color: var(--text);
		border-color: var(--border);
		box-shadow: var(--shadow-sm);
	}

	.nav-link.accent {
		color: var(--primary);
		background: var(--primary-soft);
	}

	.nav-link.accent.active {
		background: var(--primary);
		color: #fff;
		border-color: var(--primary);
	}

	.nav-jp {
		font-size: 0.75rem;
		opacity: 0.78;
		font-family: var(--font-serif);
	}

	.main-container {
		flex: 1;
		width: 100%;
		max-width: 1180px;
		margin: 0 auto;
		padding: 1.5rem 1.25rem 3rem;
	}

	@media (max-width: 640px) {
		.topbar-inner {
			padding: 0.6rem 0.9rem;
		}
		.main-container {
			padding: 1rem 0.9rem 2.5rem;
		}
		.nav-jp {
			display: none;
		}
		.nav-link {
			padding: 0.38rem 0.6rem;
			font-size: 0.8rem;
		}
	}
</style>
