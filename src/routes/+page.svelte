<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import {
		CURRICULUM,
		computeOverallMastery,
		computeStageMastery,
		getStageById,
		renderAsciiSkillMap
	} from '$lib/data/curriculum';
	import { createDefaultState, loadSocraticState, type SocraticState } from '$lib/socratic';

	let socraticState = $state<SocraticState>(createDefaultState());
	let mounted = $state(false);

	onMount(() => {
		socraticState = loadSocraticState();
		mounted = true;
	});

	let overall = $derived(computeOverallMastery(socraticState.levels));
	let activeStage = $derived(getStageById(socraticState.activeStageId));
	let activeStageAscii = $derived(
		renderAsciiSkillMap(
			activeStage,
			socraticState.levels,
			socraticState.currentSubskillId,
			socraticState.targetLevel
		)
	);

	function handleKey(e: KeyboardEvent) {
		const tag = (e.target as HTMLElement | null)?.tagName;
		if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
		const routes: Record<string, string> = {
			'1': '/tutor',
			'2': '/letters',
			'3': '/vocab',
			'4': '/kanji'
		};
		const route = routes[e.key];
		if (!route) return;
		e.preventDefault();
		goto(route);
	}
</script>

<svelte:window onkeydown={handleKey} />

<section class="hero card">
	<div class="hero-copy">
		<div class="hero-badges">
			<span class="badge badge-primary">Jane Street Socratic Tutor</span>
			<span class="badge">JLPT Pre-N5 → N3</span>
			{#if mounted && socraticState.streakDays > 0}
				<span class="badge badge-success">{socraticState.streakDays}-day streak</span>
			{/if}
		</div>
		<h1 class="jp-serif">Methodical Japanese Mastery</h1>
		<p class="hero-lead">
			No passive lectures. Learn Japanese by reasoning, predicting, and producing — one Socratic
			question at a time, backed by a strict 0–5 skill map and spaced-repetition labs.
		</p>
		<div class="hero-actions">
			<a href={`/tutor?stage=${activeStage.id}`} class="btn btn-primary btn-lg">
				<span>Continue Socratic Tutor · Stage {activeStage.number}</span>
				<span aria-hidden="true">→</span>
			</a>
			<a href="/letters" class="btn">Kana Lab</a>
			<a href="/vocab" class="btn">Vocab SRS</a>
			<a href="/kanji" class="btn">Kanji & Radicals</a>
		</div>
		<p class="shortcut-line">
			Shortcuts: <kbd>1</kbd> Tutor · <kbd>2</kbd> Kana · <kbd>3</kbd> Vocab · <kbd>4</kbd> Kanji
		</p>
	</div>

	<div class="hero-telemetry">
		<div class="stat-row">
			<div class="stat-box">
				<span class="stat-label">Overall Mastery</span>
				<strong class="stat-value">{overall.percent}%</strong>
			</div>
			<div class="stat-box">
				<span class="stat-label">Subskills Independent</span>
				<strong class="stat-value">{overall.masteredCount}<small>/{overall.totalSubskills}</small></strong>
			</div>
		</div>
		<div class="ascii-preview">
			<div class="ascii-head">
				<span>LIVE SKILL MAP · STAGE {activeStage.number}</span>
				<span>TARGET {socraticState.targetLevel}/5</span>
			</div>
			<pre class="mono">{activeStageAscii}</pre>
		</div>
	</div>
</section>

<section class="principles">
	<div class="principle card">
		<span class="principle-num mono">01</span>
		<h3>Diagnostic First</h3>
		<p>Every stage begins with 3–5 probing questions to place your true starting level before teaching.</p>
	</div>
	<div class="principle card">
		<span class="principle-num mono">02</span>
		<h3>One Question at a Time</h3>
		<p>No info-dumps. When wrong, you get a narrower question exposing the contradiction—not the answer.</p>
	</div>
	<div class="principle card">
		<span class="principle-num mono">03</span>
		<h3>Earned 0–5 Levels</h3>
		<p>Levels rise only across 2+ independent checks including unprompted recall, never flattery.</p>
	</div>
	<div class="principle card">
		<span class="principle-num mono">04</span>
		<h3>Spaced Interleaving</h3>
		<p>Earlier subskills return unannounced; combine Socratic reasoning with SM-2 Kana, Kanji & Vocab drills.</p>
	</div>
</section>

<section class="roadmap-section">
	<div class="section-header">
		<div>
			<h2 class="jp-serif">Six-Stage Curriculum Tree</h2>
			<p class="section-sub">
				Work sequentially from phonology to real-world reading, or jump straight into any stage’s
				diagnostic.
			</p>
		</div>
	</div>

	<div class="stage-grid">
		{#each CURRICULUM as stage}
			{@const pct = computeStageMastery(stage, socraticState.levels)}
			<article class="stage-card card" class:is-active={stage.id === socraticState.activeStageId}>
				<div class="stage-top">
					<div class="stage-title-wrap">
						<span class="stage-num mono">STAGE 0{stage.number}</span>
						<span class="badge badge-indigo">{stage.jlpt}</span>
					</div>
					<span class="stage-pct mono">{pct}%</span>
				</div>

				<h3 class="stage-title">
					<span>{stage.title}</span>
					<span class="stage-jp jp-serif">{stage.japaneseTitle}</span>
				</h3>
				<p class="stage-summary">{stage.summary}</p>

				<div class="progress-track" aria-label={`Stage ${stage.number} mastery ${pct}%`}>
					<div class="progress-fill" style={`width: ${pct}%`}></div>
				</div>

				<ul class="subskill-list">
					{#each stage.subskills as sub}
						{@const lvl = socraticState.levels[sub.id] ?? 0}
						<li class="subskill-row">
							<span class="subskill-name">{sub.shortName}</span>
							<span class="dots" aria-label={`Level ${lvl} of 5`}>
								{#each [1, 2, 3, 4, 5] as pip}
									<span class="dot" class:filled={lvl >= pip}></span>
								{/each}
								<span class="lvl-num mono">{lvl}/5</span>
							</span>
						</li>
					{/each}
				</ul>

				<div class="stage-actions">
					<a href={`/tutor?stage=${stage.id}`} class="btn btn-primary stage-cta">
						Socratic Session →
					</a>
					{#if stage.recommendedDrill}
						<a href={stage.recommendedDrill} class="btn">Practice Lab</a>
					{/if}
				</div>
			</article>
		{/each}
	</div>
</section>

<style>
	.hero {
		display: grid;
		grid-template-columns: 1.15fr 1fr;
		gap: 1.75rem;
		padding: 1.75rem;
		margin-bottom: 1.5rem;
	}

	.hero-badges {
		display: flex;
		gap: 0.45rem;
		flex-wrap: wrap;
		margin-bottom: 0.85rem;
	}

	.hero h1 {
		font-size: clamp(1.7rem, 2.7vw, 2.3rem);
		line-height: 1.2;
		letter-spacing: -0.02em;
		margin-bottom: 0.75rem;
	}

	.hero-lead {
		color: var(--text-secondary);
		font-size: 0.96rem;
		max-width: 54ch;
		margin-bottom: 1.25rem;
	}

	.hero-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.55rem;
		margin-bottom: 0.9rem;
	}

	.btn-lg {
		padding: 0.65rem 1.15rem;
		font-size: 0.92rem;
	}

	.shortcut-line {
		font-size: 0.78rem;
		color: var(--text-muted);
	}

	kbd {
		display: inline-block;
		padding: 0.08rem 0.38rem;
		font-size: 0.72rem;
		font-family: var(--font-mono);
		border: 1px solid var(--border-strong);
		border-radius: 4px;
		background: var(--surface-alt);
		color: var(--text);
	}

	.hero-telemetry {
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
		justify-content: space-between;
	}

	.stat-row {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.75rem;
	}

	.stat-box {
		background: var(--surface-alt);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 0.8rem 1rem;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}

	.stat-label {
		font-size: 0.74rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-muted);
		font-weight: 600;
	}

	.stat-value {
		font-size: 1.55rem;
		font-weight: 700;
		letter-spacing: -0.02em;
	}

	.stat-value small {
		font-size: 0.95rem;
		color: var(--text-secondary);
		font-weight: 500;
	}

	.ascii-preview {
		background: #141312;
		color: #ece7df;
		border-radius: var(--radius-sm);
		padding: 0.8rem 0.9rem;
		border: 1px solid var(--border-strong);
		overflow-x: auto;
	}

	.ascii-head {
		display: flex;
		justify-content: space-between;
		font-size: 0.68rem;
		letter-spacing: 0.06em;
		color: #a99f93;
		margin-bottom: 0.45rem;
		font-family: var(--font-mono);
	}

	.ascii-preview pre {
		font-size: 0.68rem;
		line-height: 1.45;
		white-space: pre;
	}

	.principles {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 0.85rem;
		margin-bottom: 2rem;
	}

	.principle {
		padding: 1rem 1.05rem;
	}

	.principle-num {
		font-size: 0.72rem;
		color: var(--primary);
		font-weight: 600;
	}

	.principle h3 {
		font-size: 0.92rem;
		margin: 0.2rem 0 0.3rem;
	}

	.principle p {
		font-size: 0.8rem;
		color: var(--text-secondary);
		line-height: 1.45;
	}

	.section-header {
		margin-bottom: 1rem;
	}

	.section-header h2 {
		font-size: 1.35rem;
		margin-bottom: 0.25rem;
	}

	.section-sub {
		font-size: 0.88rem;
		color: var(--text-secondary);
	}

	.stage-grid {
		display: grid;
		grid-template-columns: repeat(2, 1fr);
		gap: 1.1rem;
	}

	.stage-card {
		padding: 1.25rem;
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
		transition: border-color 0.15s, box-shadow 0.15s;
	}

	.stage-card.is-active {
		border-color: color-mix(in srgb, var(--primary) 55%, var(--border));
		box-shadow: var(--shadow-md);
	}

	.stage-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.stage-title-wrap {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.stage-num {
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--text-muted);
		letter-spacing: 0.05em;
	}

	.stage-pct {
		font-size: 0.82rem;
		font-weight: 600;
		color: var(--text-secondary);
	}

	.stage-title {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.5rem;
		font-size: 1.08rem;
	}

	.stage-jp {
		font-size: 0.92rem;
		color: var(--primary);
		font-weight: 500;
	}

	.stage-summary {
		font-size: 0.84rem;
		color: var(--text-secondary);
	}

	.progress-track {
		height: 6px;
		background: var(--surface-alt);
		border-radius: 999px;
		overflow: hidden;
	}

	.progress-fill {
		height: 100%;
		background: var(--primary);
		border-radius: 999px;
		transition: width 0.25s ease;
	}

	.subskill-list {
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 0.42rem;
		padding: 0.35rem 0;
		border-top: 1px solid var(--border);
		border-bottom: 1px solid var(--border);
	}

	.subskill-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		font-size: 0.82rem;
	}

	.subskill-name {
		color: var(--text);
	}

	.dots {
		display: inline-flex;
		align-items: center;
		gap: 0.22rem;
	}

	.dot {
		width: 8px;
		height: 8px;
		border-radius: 2px;
		background: var(--surface-alt);
		border: 1px solid var(--border-strong);
	}

	.dot.filled {
		background: var(--primary);
		border-color: var(--primary);
	}

	.lvl-num {
		font-size: 0.7rem;
		color: var(--text-muted);
		margin-left: 0.3rem;
		min-width: 1.6rem;
		text-align: right;
	}

	.stage-actions {
		display: flex;
		gap: 0.5rem;
		margin-top: auto;
		padding-top: 0.2rem;
	}

	.stage-cta {
		flex: 1;
	}

	@media (max-width: 960px) {
		.hero {
			grid-template-columns: 1fr;
		}
		.principles {
			grid-template-columns: repeat(2, 1fr);
		}
	}

	@media (max-width: 720px) {
		.stage-grid {
			grid-template-columns: 1fr;
		}
		.principles {
			grid-template-columns: 1fr;
		}
		.hero {
			padding: 1.2rem;
		}
	}
</style>
