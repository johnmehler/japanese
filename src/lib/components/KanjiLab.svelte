<script lang="ts">
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { page } from '$app/stores';
	import { KANJI_GROUPS, KANJI_LIST, type KanjiItem } from '$lib/data/kanji';
	import { pickSafeMeaningDistractors } from '$lib/data/vocab';
	import { SRSDeck } from '$lib/srs';
	import { speakJapanese } from '$lib/audio';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import { loadMistakeLog, logMistake } from '$lib/masteryStore';
	import { shuffle } from '$lib/utils';
	import ChoiceGrid from '$lib/components/ChoiceGrid.svelte';

	type DrillType = 'meaning' | 'reading';

	let viewMode = $state<'explore' | 'drill'>('explore');
	let selectedGroup = $state<KanjiItem['group'] | 'all'>('all');
	let selectedJlpt = $state<'all' | 'N5' | 'N4'>('all');
	let activeKanji = $state<KanjiItem>(KANJI_LIST[0]);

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
		const qJlpt = $page.url.searchParams.get('jlpt')?.toUpperCase();
		if (qJlpt === 'N5' || qJlpt === 'N4') selectedJlpt = qJlpt;
		const qGroup = $page.url.searchParams.get('group');
		if (qGroup && KANJI_GROUPS.some((g) => g.id === qGroup)) selectedGroup = qGroup as KanjiItem['group'];
		const first = KANJI_LIST.find((k) => (selectedGroup === 'all' || k.group === selectedGroup) && (selectedJlpt === 'all' || k.jlpt === selectedJlpt));
		if (first) activeKanji = first;

		const onSync = () => deck?.reload();
		window.addEventListener(SYNC_UPDATED_EVENT, onSync);
		return () => window.removeEventListener(SYNC_UPDATED_EVENT, onSync);
	});

	let filteredKanji = $derived(
		KANJI_LIST.filter((k) => (selectedGroup === 'all' || k.group === selectedGroup) && (selectedJlpt === 'all' || k.jlpt === selectedJlpt))
	);

	const answerLabel = (item: KanjiItem, type: DrillType) =>
		type === 'meaning' ? item.meaning : ([...item.kunyomi.slice(0, 1), ...item.onyomi.slice(0, 1)].join(' / ') || item.meaning);

	function startDrill(type: DrillType) {
		drillType = type;
		deck = new SRSDeck(`kanji:${type}`);
		const pool = filteredKanji.length ? filteredKanji : KANJI_LIST;
		const dueIds = new Set(deck.getDueCards(pool.map((k) => k.id)));
		const due = pool.filter((k) => dueIds.has(k.id));
		queue = shuffle(due.length ? due : pool);
		sessionTotal = 0; sessionCorrect = 0; viewMode = 'drill';
		loadNextCard();
	}

	function loadNextCard() {
		if (!queue.length) { current = null; return; }
		const item = queue[0];
		current = item; selectedChoice = null; feedback = 'none';
		const correct = answerLabel(item, drillType);
		const distractors =
			drillType === 'meaning'
				? pickSafeMeaningDistractors(correct, KANJI_LIST.filter((k) => k.id !== item.id).map((k) => k.meaning), 3)
				: [...new Set(shuffle(KANJI_LIST.filter((k) => k.id !== item.id).map((k) => answerLabel(k, drillType))).filter((l) => l !== correct))].slice(0, 3);
		choices = shuffle([correct, ...distractors]);
	}

	function pickChoice(choice: string) {
		if (!current || feedback !== 'none') return;
		selectedChoice = choice;
		const correct = answerLabel(current, drillType);
		const ok = choice === correct;
		feedback = ok ? 'correct' : 'wrong';
		sessionTotal += 1;
		const spoken = current.kunyomi[0]?.replace(/[()（）]/g, '') || current.onyomi[0] || current.char;
		speakJapanese(spoken);
		deck?.review(current.id, ok ? 5 : 1);
		if (ok) sessionCorrect += 1;
		else logMistake(loadMistakeLog(), { key: `kanji:${current.char}`, label: current.char, expected: correct, category: 'kanji', wrongInput: choice, audioText: spoken });
	}

	function nextCard() {
		if (!current) return;
		const rest = queue.slice(1);
		if (feedback === 'wrong') rest.splice(Math.min(2, rest.length), 0, current);
		queue = rest;
		loadNextCard();
	}

	const tutorUrl = (k: KanjiItem) =>
		`${base}/tutor?stage=kanji-radicals&prompt=${encodeURIComponent(`Quiz me Socratically on the kanji ${k.char} (${k.meaning}, radical ${k.radical}) — test my ability to distinguish its onyomi vs kunyomi and deduce compound meanings.`)}`;
</script>

<div class="page-head">
	<div>
		<span class="badge badge-indigo">Track B · Parallel From Unit 4+</span>
		<h2>Kanji & Radicals Lab <span class="sub-jp">漢字・部首</span></h2>
		<p class="page-desc">Decompose essential JLPT N5–N4 kanji by semantic radical, Onyomi/Kunyomi readings, and real compounds—then lock them in with SM-2 spaced repetition.</p>
	</div>
	<div class="head-actions">
		<button type="button" class="btn" class:btn-primary={viewMode === 'explore'} onclick={() => (viewMode = 'explore')}>Radical Explorer</button>
		<button type="button" class="btn" class:btn-primary={viewMode === 'drill' && drillType === 'meaning'} onclick={() => startDrill('meaning')}>SRS: Meanings</button>
		<button type="button" class="btn" class:btn-primary={viewMode === 'drill' && drillType === 'reading'} onclick={() => startDrill('reading')}>SRS: Readings</button>
	</div>
</div>

<div class="toolbar card">
	<div class="chip-row">
		<button type="button" class="chip" class:active={selectedGroup === 'all'} onclick={() => (selectedGroup = 'all')}>All ({KANJI_LIST.length})</button>
		{#each KANJI_GROUPS as grp}
			<button type="button" class="chip" class:active={selectedGroup === grp.id} onclick={() => (selectedGroup = grp.id)}>{grp.label}</button>
		{/each}
	</div>
	<div class="chip-row">
		{#each ['all', 'N5', 'N4'] as const as lvl}
			<button type="button" class="chip" class:active={selectedJlpt === lvl} onclick={() => (selectedJlpt = lvl)}>{lvl === 'all' ? 'N5 + N4' : lvl}</button>
		{/each}
	</div>
</div>

{#if viewMode === 'explore'}
	<div class="explorer-layout">
		<div class="kanji-grid card">
			{#each filteredKanji as item (item.id)}
				<button type="button" class="kanji-tile" class:selected={activeKanji.id === item.id} onclick={() => (activeKanji = item)}>
					<span class="tile-char jp-serif">{item.char}</span>
					<span class="tile-meaning">{item.meaning.split(',')[0]}</span>
				</button>
			{/each}
		</div>

		<aside class="inspector card">
			<div class="inspector-top">
				<div class="big-kanji jp-serif">{activeKanji.char}</div>
				<div>
					<div class="chip-row">
						<span class="badge badge-indigo">JLPT {activeKanji.jlpt}</span>
						<span class="badge">{activeKanji.strokes} strokes</span>
					</div>
					<h2 class="k-meaning">{activeKanji.meaning}</h2>
					<p class="panel-sub">Radical: <strong class="jp-serif">{activeKanji.radical}</strong> ({activeKanji.radicalMeaning})</p>
				</div>
			</div>
			<div class="readings-grid">
				<div class="info-box"><span class="stat-label">Onyomi (音読み · Compounds)</span><strong>{activeKanji.onyomi.join('・') || '—'}</strong></div>
				<div class="info-box"><span class="stat-label">Kunyomi (訓読み · Native)</span><strong>{activeKanji.kunyomi.join('・') || '—'}</strong></div>
			</div>
			<div class="info-box"><span class="stat-label">Semantic Decomposition</span><p>{activeKanji.mnemonic}</p></div>
			<div>
				<span class="stat-label">High-Frequency Compounds</span>
				<div class="record-table" style="margin-top: 0.35rem;">
					{#each activeKanji.compounds as comp}
						<button type="button" class="compound-row" onclick={() => speakJapanese(comp.word)} title="Listen">
							<strong class="jp-serif">{comp.word}</strong>
							<span class="bad-c">{comp.reading}</span>
							<span class="comp-mean">{comp.meaning}</span>
							<span>🔊</span>
						</button>
					{/each}
				</div>
			</div>
			<div class="head-actions">
				<button type="button" class="btn" onclick={() => speakJapanese(activeKanji.compounds[0]?.word ?? activeKanji.char)}>🔊 Pronounce</button>
				<a href={tutorUrl(activeKanji)} class="btn btn-primary" style="flex:1">Drill in Socratic Tutor →</a>
			</div>
		</aside>
	</div>
{:else}
	<section class="drill-card card">
		{#if current}
			<div class="drill-head">
				<span class="badge badge-primary">{drillType === 'meaning' ? 'Kanji → Meaning' : 'Kanji → Reading'}</span>
				<span class="mono rec-meta">{sessionCorrect}/{sessionTotal} correct · {queue.length} remaining</span>
			</div>
			<div class="drill-body">
				<div class="drill-prompt jp-serif">{current.char}</div>
				<p class="drill-sub">Radical: <strong>{current.radical}</strong> ({current.radicalMeaning}) · JLPT {current.jlpt}</p>
			</div>
			<ChoiceGrid options={choices} correctValue={answerLabel(current, drillType)} selectedValue={selectedChoice} showResult={feedback !== 'none'} numbered={false} onSelect={pickChoice} />
			{#if feedback !== 'none'}
				<div class="fb-banner" class:ok={feedback === 'correct'}>
					<p><strong>{feedback === 'correct' ? 'Correct!' : 'Not quite.'}</strong> {current.char} — {current.meaning} ({current.mnemonic})</p>
					<div class="head-actions">
						<button type="button" class="btn btn-sm" onclick={() => speakJapanese(current?.compounds[0]?.word ?? current?.char ?? '')}>🔊 Listen</button>
						<button type="button" class="btn btn-primary btn-sm" onclick={nextCard}>Next →</button>
					</div>
				</div>
			{/if}
		{:else}
			<div class="drill-body">
				<h2 class="jp-serif">Session Complete!</h2>
				<p>You scored {sessionCorrect}/{sessionTotal} on this kanji set.</p>
				<div class="head-actions" style="margin-top:0.5rem">
					<button type="button" class="btn btn-primary" onclick={() => startDrill(drillType)}>Drill Again</button>
					<a href={`${base}/tutor?stage=kanji-radicals`} class="btn">Test in Socratic Tutor →</a>
				</div>
			</div>
		{/if}
	</section>
{/if}

<style>
	.explorer-layout { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(320px, 0.95fr); gap: 1.15rem; align-items: start; }
	.kanji-grid { padding: 1rem; display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); gap: 0.55rem; }
	.kanji-tile { display: flex; flex-direction: column; align-items: center; padding: 0.6rem 0.3rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface-alt); color: var(--text); gap: 0.12rem; }
	.kanji-tile:hover, .kanji-tile.selected { border-color: var(--primary); }
	.kanji-tile.selected { background: var(--primary-soft); }
	.tile-char { font-size: 1.7rem; line-height: 1.15; }
	.tile-meaning { font-size: 0.68rem; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
	.inspector { padding: 1.2rem; display: flex; flex-direction: column; gap: 0.95rem; position: sticky; top: 5rem; }
	.inspector-top { display: flex; align-items: center; gap: 1rem; }
	.big-kanji { width: 5rem; height: 5rem; border-radius: var(--radius); background: var(--surface-alt); border: 1px solid var(--border-strong); display: flex; align-items: center; justify-content: center; font-size: 3rem; flex-shrink: 0; }
	.k-meaning { font-size: 1.18rem; text-transform: capitalize; margin-top: 0.25rem; }
	.readings-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem; }
	.info-box { padding: 0.68rem 0.85rem; border-radius: var(--radius-sm); background: var(--surface-alt); border: 1px solid var(--border); display: flex; flex-direction: column; gap: 0.2rem; font-size: 0.86rem; }
	.compound-row { display: grid; grid-template-columns: auto auto 1fr auto; align-items: center; gap: 0.6rem; padding: 0.52rem 0.72rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface-alt); color: var(--text); text-align: left; font-size: 0.84rem; }
	.compound-row:hover { border-color: var(--primary); }
	.comp-mean { color: var(--text-secondary); }
	@media (max-width: 860px) { .explorer-layout { grid-template-columns: 1fr; } .inspector { position: static; } }
</style>
