<script lang="ts">
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { KANJI_GROUPS, KANJI_LIST, type KanjiItem } from '$lib/data/kanji';
	import { SRSDeck } from '$lib/srs';
	import { speakJapanese } from '$lib/audio';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import { loadMistakeLog, logMistake } from '$lib/masteryStore';

	type ViewMode = 'explore' | 'drill';
	type DrillType = 'meaning' | 'reading';

	let viewMode = $state<ViewMode>('explore');
	let selectedGroup = $state<KanjiItem['group'] | 'all'>('all');
	let selectedJlpt = $state<'all' | 'N5' | 'N4'>('all');
	let activeKanji = $state<KanjiItem>(KANJI_LIST[0]);

	// SRS Drill state
	let deck = $state<SRSDeck | null>(null);
	let drillType = $state<DrillType>('meaning');
	let queue = $state<KanjiItem[]>([]);
	let current = $state<KanjiItem | null>(null);
	let choices = $state<string[]>([]);
	let selectedChoice = $state<string | null>(null);
	let feedback = $state<'none' | 'correct' | 'wrong'>('none');
	let sessionTotal = $state(0);
	let sessionCorrect = $state(0);

	onMount(() => {
		const onSync = () => {
			deck?.reload();
		};
		window.addEventListener(SYNC_UPDATED_EVENT, onSync);
		return () => window.removeEventListener(SYNC_UPDATED_EVENT, onSync);
	});

	let filteredKanji = $derived(
		KANJI_LIST.filter(
			(k) =>
				(selectedGroup === 'all' || k.group === selectedGroup) &&
				(selectedJlpt === 'all' || k.jlpt === selectedJlpt)
		)
	);

	function shuffle<T>(arr: T[]): T[] {
		const copy = [...arr];
		for (let i = copy.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[copy[i], copy[j]] = [copy[j], copy[i]];
		}
		return copy;
	}

	function getAnswerLabel(item: KanjiItem, type: DrillType): string {
		if (type === 'meaning') return item.meaning;
		const readings = [...item.kunyomi.slice(0, 1), ...item.onyomi.slice(0, 1)];
		return readings.join(' / ') || item.meaning;
	}

	function startDrill(type: DrillType) {
		drillType = type;
		deck = new SRSDeck(`kanji:${type}`);
		const pool = filteredKanji.length > 0 ? filteredKanji : KANJI_LIST;
		const dueIds = new Set(deck.getDueCards(pool.map((k) => k.id)));
		const dueItems = pool.filter((k) => dueIds.has(k.id));
		queue = shuffle(dueItems.length > 0 ? dueItems : pool);
		sessionTotal = 0;
		sessionCorrect = 0;
		viewMode = 'drill';
		loadNextCard();
	}

	function loadNextCard() {
		if (queue.length === 0) {
			current = null;
			return;
		}
		const item = queue[0];
		current = item;
		selectedChoice = null;
		feedback = 'none';

		const correct = getAnswerLabel(item, drillType);
		const distractors = shuffle(
			KANJI_LIST.filter((k) => k.id !== item.id).map((k) => getAnswerLabel(k, drillType))
		)
			.filter((label, idx, arr) => label !== correct && arr.indexOf(label) === idx)
			.slice(0, 3);
		choices = shuffle([correct, ...distractors]);
	}

	function pickChoice(choice: string) {
		if (!current || feedback !== 'none') return;
		selectedChoice = choice;
		const correct = getAnswerLabel(current, drillType);
		const isRight = choice === correct;
		feedback = isRight ? 'correct' : 'wrong';
		sessionTotal += 1;
		const spoken = current.kunyomi[0]?.replace(/[()（）]/g, '') || current.onyomi[0] || current.char;
		speakJapanese(spoken);
		if (isRight) {
			sessionCorrect += 1;
			deck?.review(current.id, 5);
		} else {
			deck?.review(current.id, 1);
			logMistake(loadMistakeLog(), {
				key: `kanji:${current.char}`,
				label: current.char,
				expected: correct,
				category: 'kanji',
				wrongInput: choice,
				audioText: spoken
			});
		}
	}

	function nextCard() {
		if (!current) return;
		const rest = queue.slice(1);
		if (feedback === 'wrong') {
			rest.splice(Math.min(2, rest.length), 0, current);
		}
		queue = rest;
		loadNextCard();
	}

	function tutorPromptUrl(k: KanjiItem): string {
		const prompt = `Quiz me Socratically on the kanji ${k.char} (${k.meaning}, radical ${k.radical}) — test my ability to distinguish its onyomi vs kunyomi and deduce compound meanings.`;
		return `${base}/tutor?stage=kanji-radicals&prompt=${encodeURIComponent(prompt)}`;
	}
</script>

<div class="lab-header">
	<div>
		<span class="badge badge-indigo">Stage 4 Companion Lab</span>
		<h1 class="jp-serif">Kanji & Radicals Lab <span class="sub-jp">漢字・部首</span></h1>
		<p class="lab-desc">
			Decompose essential JLPT N5–N4 kanji by semantic radical, Onyomi/Kunyomi readings, and real
			compounds—then lock them in with SM-2 spaced repetition.
		</p>
	</div>

	<div class="lab-actions">
		<button
			type="button"
			class="btn"
			class:btn-primary={viewMode === 'explore'}
			onclick={() => (viewMode = 'explore')}
		>
			Radical Explorer
		</button>
		<button
			type="button"
			class="btn"
			class:btn-primary={viewMode === 'drill' && drillType === 'meaning'}
			onclick={() => startDrill('meaning')}
		>
			SRS: Meanings
		</button>
		<button
			type="button"
			class="btn"
			class:btn-primary={viewMode === 'drill' && drillType === 'reading'}
			onclick={() => startDrill('reading')}
		>
			SRS: Readings
		</button>
	</div>
</div>

<div class="filter-bar card">
	<div class="filter-group">
		<button
			type="button"
			class="chip"
			class:active={selectedGroup === 'all'}
			onclick={() => (selectedGroup = 'all')}
		>
			All ({KANJI_LIST.length})
		</button>
		{#each KANJI_GROUPS as grp}
			<button
				type="button"
				class="chip"
				class:active={selectedGroup === grp.id}
				onclick={() => (selectedGroup = grp.id)}
			>
				{grp.label}
			</button>
		{/each}
	</div>

	<div class="filter-group">
		{#each ['all', 'N5', 'N4'] as lvl}
			<button
				type="button"
				class="chip"
				class:active={selectedJlpt === lvl}
				onclick={() => (selectedJlpt = lvl as 'all' | 'N5' | 'N4')}
			>
				{lvl === 'all' ? 'N5 + N4' : lvl}
			</button>
		{/each}
	</div>
</div>

{#if viewMode === 'explore'}
	<div class="explorer-layout">
		<div class="kanji-grid card">
			{#each filteredKanji as item (item.id)}
				<button
					type="button"
					class="kanji-tile"
					class:selected={activeKanji.id === item.id}
					onclick={() => (activeKanji = item)}
				>
					<span class="tile-char jp-serif">{item.char}</span>
					<span class="tile-meaning">{item.meaning.split(',')[0]}</span>
				</button>
			{/each}
		</div>

		<aside class="inspector card">
			<div class="inspector-top">
				<div class="big-kanji jp-serif">{activeKanji.char}</div>
				<div class="inspector-meta">
					<div class="meta-badges">
						<span class="badge badge-indigo">JLPT {activeKanji.jlpt}</span>
						<span class="badge">{activeKanji.strokes} strokes</span>
					</div>
					<h2>{activeKanji.meaning}</h2>
					<p class="radical-line">
						Radical: <strong class="jp-serif">{activeKanji.radical}</strong> ({activeKanji.radicalMeaning})
					</p>
				</div>
			</div>

			<div class="readings-grid">
				<div class="reading-box">
					<span class="r-label">Onyomi (音読み · Compounds)</span>
					<strong>{activeKanji.onyomi.length ? activeKanji.onyomi.join('・') : '—'}</strong>
				</div>
				<div class="reading-box">
					<span class="r-label">Kunyomi (訓読み · Native)</span>
					<strong>{activeKanji.kunyomi.length ? activeKanji.kunyomi.join('・') : '—'}</strong>
				</div>
			</div>

			<div class="mnemonic-box">
				<span class="r-label">Semantic Decomposition</span>
				<p>{activeKanji.mnemonic}</p>
			</div>

			<div class="compounds-box">
				<span class="r-label">High-Frequency Compounds</span>
				<div class="compound-list">
					{#each activeKanji.compounds as comp}
						<button
							type="button"
							class="compound-row"
							onclick={() => speakJapanese(comp.word)}
							title="Listen"
						>
							<span class="comp-word jp-serif">{comp.word}</span>
							<span class="comp-read">{comp.reading}</span>
							<span class="comp-mean">{comp.meaning}</span>
							<span class="comp-audio">🔊</span>
						</button>
					{/each}
				</div>
			</div>

			<div class="inspector-footer">
				<button
					type="button"
					class="btn"
					onclick={() => speakJapanese(activeKanji.compounds[0]?.word ?? activeKanji.char)}
				>
					🔊 Pronounce
				</button>
				<a href={tutorPromptUrl(activeKanji)} class="btn btn-primary">
					Drill in Socratic Tutor →
				</a>
			</div>
		</aside>
	</div>
{:else}
	<section class="drill-card card">
		{#if current}
			<div class="drill-meta">
				<span class="badge badge-primary">
					{drillType === 'meaning' ? 'Kanji → Meaning' : 'Kanji → Reading'}
				</span>
				<span class="mono drill-score">
					{sessionCorrect}/{sessionTotal} correct · {queue.length} remaining
				</span>
			</div>

			<div class="drill-prompt">
				<div class="drill-char jp-serif">{current.char}</div>
				<p class="drill-hint">
					Radical: <strong>{current.radical}</strong> ({current.radicalMeaning}) · JLPT {current.jlpt}
				</p>
			</div>

			<div class="choice-grid">
				{#each choices as ch}
					{@const correctLabel = getAnswerLabel(current, drillType)}
					<button
						type="button"
						class="choice-btn"
						class:correct={feedback !== 'none' && ch === correctLabel}
						class:wrong={feedback === 'wrong' && selectedChoice === ch}
						onclick={() => pickChoice(ch)}
						disabled={feedback !== 'none'}
					>
						{ch}
					</button>
				{/each}
			</div>

			{#if feedback !== 'none'}
				<div class="drill-feedback" class:is-correct={feedback === 'correct'}>
					<p>
						<strong>{feedback === 'correct' ? 'Correct!' : 'Not quite.'}</strong>
						{current.char} — {current.meaning} ({current.mnemonic})
					</p>
					<div class="feedback-actions">
						<button
							type="button"
							class="btn"
							onclick={() => speakJapanese(current?.compounds[0]?.word ?? current?.char ?? '')}
						>
							🔊 Listen
						</button>
						<button type="button" class="btn btn-primary" onclick={nextCard}>Next →</button>
					</div>
				</div>
			{/if}
		{:else}
			<div class="drill-done">
				<h2 class="jp-serif">Session Complete!</h2>
				<p>You scored {sessionCorrect}/{sessionTotal} on this kanji set.</p>
				<div class="done-actions">
					<button type="button" class="btn btn-primary" onclick={() => startDrill(drillType)}>
						Drill Again
					</button>
					<a href={`${base}/tutor?stage=kanji-radicals`} class="btn">Test in Socratic Tutor →</a>
				</div>
			</div>
		{/if}
	</section>
{/if}

<style>
	.lab-header {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 1rem;
	}

	.lab-header h1 {
		font-size: 1.6rem;
		margin-top: 0.35rem;
	}

	.sub-jp {
		font-size: 1.05rem;
		color: var(--primary);
		margin-left: 0.35rem;
	}

	.lab-desc {
		font-size: 0.88rem;
		color: var(--text-secondary);
		max-width: 60ch;
		margin-top: 0.25rem;
	}

	.lab-actions {
		display: flex;
		gap: 0.45rem;
		flex-wrap: wrap;
	}

	.filter-bar {
		padding: 0.75rem 1rem;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-bottom: 1.1rem;
	}

	.filter-group {
		display: flex;
		gap: 0.35rem;
		flex-wrap: wrap;
	}

	.chip {
		padding: 0.3rem 0.65rem;
		border-radius: 999px;
		border: 1px solid var(--border);
		background: var(--surface-alt);
		color: var(--text-secondary);
		font-size: 0.78rem;
		font-weight: 500;
	}

	.chip.active {
		background: var(--primary);
		border-color: var(--primary);
		color: #fff;
	}

	.explorer-layout {
		display: grid;
		grid-template-columns: minmax(0, 1.2fr) minmax(320px, 0.95fr);
		gap: 1.15rem;
		align-items: start;
	}

	.kanji-grid {
		padding: 1rem;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));
		gap: 0.55rem;
	}

	.kanji-tile {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 0.65rem 0.35rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border);
		background: var(--surface-alt);
		color: var(--text);
		gap: 0.15rem;
		transition: border-color 0.15s, background-color 0.15s;
	}

	.kanji-tile:hover {
		border-color: var(--primary);
	}

	.kanji-tile.selected {
		background: var(--primary-soft);
		border-color: var(--primary);
	}

	.tile-char {
		font-size: 1.7rem;
		line-height: 1.15;
	}

	.tile-meaning {
		font-size: 0.68rem;
		color: var(--text-secondary);
		text-align: center;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		max-width: 100%;
	}

	.inspector {
		padding: 1.25rem;
		display: flex;
		flex-direction: column;
		gap: 1rem;
		position: sticky;
		top: 5rem;
	}

	.inspector-top {
		display: flex;
		align-items: center;
		gap: 1rem;
	}

	.big-kanji {
		width: 5.2rem;
		height: 5.2rem;
		border-radius: var(--radius);
		background: var(--surface-alt);
		border: 1px solid var(--border-strong);
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 3.1rem;
		flex-shrink: 0;
	}

	.meta-badges {
		display: flex;
		gap: 0.4rem;
		margin-bottom: 0.3rem;
	}

	.inspector-meta h2 {
		font-size: 1.2rem;
		text-transform: capitalize;
	}

	.radical-line {
		font-size: 0.84rem;
		color: var(--text-secondary);
		margin-top: 0.15rem;
	}

	.readings-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.65rem;
	}

	.reading-box,
	.mnemonic-box {
		padding: 0.7rem 0.85rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		border: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}

	.r-label {
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-muted);
		font-weight: 600;
	}

	.mnemonic-box p {
		font-size: 0.85rem;
		color: var(--text);
	}

	.compounds-box {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}

	.compound-list {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}

	.compound-row {
		display: grid;
		grid-template-columns: auto auto 1fr auto;
		align-items: center;
		gap: 0.65rem;
		padding: 0.55rem 0.75rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border);
		background: var(--surface-alt);
		color: var(--text);
		text-align: left;
		font-size: 0.84rem;
	}

	.compound-row:hover {
		border-color: var(--primary);
	}

	.comp-word {
		font-size: 1.05rem;
		font-weight: 700;
	}

	.comp-read {
		color: var(--primary);
		font-size: 0.8rem;
	}

	.comp-mean {
		color: var(--text-secondary);
	}

	.inspector-footer {
		display: flex;
		gap: 0.55rem;
	}

	.inspector-footer .btn-primary {
		flex: 1;
	}

	.drill-card {
		max-width: 600px;
		margin: 0 auto;
		padding: 1.5rem;
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
	}

	.drill-meta {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.drill-score {
		font-size: 0.8rem;
		color: var(--text-secondary);
	}

	.drill-prompt {
		text-align: center;
		padding: 1rem 0;
	}

	.drill-char {
		font-size: 5rem;
		line-height: 1.1;
	}

	.drill-hint {
		margin-top: 0.5rem;
		font-size: 0.85rem;
		color: var(--text-secondary);
	}

	.choice-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.65rem;
	}

	.choice-btn {
		padding: 0.9rem 1rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--surface-alt);
		color: var(--text);
		font-size: 0.95rem;
		font-weight: 500;
	}

	.choice-btn:hover:not(:disabled) {
		border-color: var(--primary);
	}

	.choice-btn.correct {
		background: var(--success-soft);
		border-color: var(--success);
		color: var(--success);
	}

	.choice-btn.wrong {
		background: var(--primary-soft);
		border-color: var(--primary);
		color: var(--primary);
	}

	.drill-feedback {
		padding: 0.9rem 1rem;
		border-radius: var(--radius-sm);
		background: var(--primary-soft);
		border: 1px solid var(--primary);
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		font-size: 0.86rem;
	}

	.drill-feedback.is-correct {
		background: var(--success-soft);
		border-color: var(--success);
	}

	.feedback-actions,
	.done-actions {
		display: flex;
		gap: 0.5rem;
		justify-content: flex-end;
	}

	.drill-done {
		text-align: center;
		padding: 1.5rem 0;
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
		align-items: center;
	}

	@media (max-width: 860px) {
		.explorer-layout {
			grid-template-columns: 1fr;
		}
		.inspector {
			position: static;
		}
	}
</style>
