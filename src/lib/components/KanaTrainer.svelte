<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { base } from '$app/paths';
	import { getKana, hiragana, hiraganaDakuten, hiraganaYoon, katakana, type KanaChar, type KanaSet } from '$lib/data/kana';
	import { countByStatus, getRecord, isDueForSrs, isWeakOrFlagged, loadMasteryMap, loadMistakeLog, logMistake, recordAttempt, setManualStatus, weaknessScore, type MasteryMap } from '$lib/masteryStore';
	import { speakJapanese } from '$lib/audio';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import { acceptKanaRomaji, isButtonFocused, shuffle } from '$lib/utils';
	import ChoiceGrid from '$lib/components/ChoiceGrid.svelte';

	type GrindFilter = 'weak' | 'unmastered' | 'endless' | 'all';
	let mastery = $state<MasteryMap>({});
	let mode = $state<'chart' | 'grind'>('chart');
	let showManual = $state(false);
	let selectedSet = $state<KanaSet>('hiragana');
	let chartFilter = $state<'all' | 'weak' | 'known' | 'unseen'>('all');
	let direction = $state<'forward' | 'reverse'>('forward');
	let grindFilter = $state<GrindFilter>('weak');
	let activeLessonLabel = $state('');

	let queue = $state<KanaChar[]>([]);
	let sessionHits = $state<Record<string, number>>({});
	let current = $state<KanaChar | null>(null);
	let input = $state('');
	let choices = $state<KanaChar[]>([]);
	let selectedChoice = $state<string | null>(null);
	let feedback = $state<'none' | 'correct' | 'wrong'>('none');
	let sessionTotal = $state(0);
	let sessionCorrect = $state(0);
	let inputEl = $state<HTMLInputElement | null>(null);
	let autoAdvanceTimer: ReturnType<typeof setTimeout> | null = null;

	const clearTimer = () => { if (autoAdvanceTimer) { clearTimeout(autoAdvanceTimer); autoAdvanceTimer = null; } };
	const kanaKey = (char: string) => `kana:${char}`;

	onDestroy(clearTimer);
	onMount(() => {
		mastery = loadMasteryMap();
		const onSync = () => { if (mode === 'chart') mastery = loadMasteryMap(); };
		window.addEventListener(SYNC_UPDATED_EVENT, onSync);
		return () => window.removeEventListener(SYNC_UPDATED_EVENT, onSync);
	});

	let setItems = $derived(getKana(selectedSet));
	let counts = $derived(countByStatus(mastery, setItems.map((k) => kanaKey(k.char))));
	let visibleChartItems = $derived(
		setItems.filter((item) => {
			const r = getRecord(mastery, kanaKey(item.char));
			if (chartFilter === 'weak') return isWeakOrFlagged(r);
			if (chartFilter === 'known') return r.status === 'known';
			if (chartFilter === 'unseen') return r.status === 'unseen' || r.status === 'learning';
			return true;
		})
	);

	const orderedSets: { id: KanaSet; label: string; items: KanaChar[] }[] = [
		{ id: 'hiragana', label: 'Hiragana', items: hiragana },
		{ id: 'dakuten', label: 'Dakuten', items: hiraganaDakuten },
		{ id: 'yoon', label: 'Yōon Glides', items: hiraganaYoon },
		{ id: 'katakana', label: 'Katakana', items: katakana }
	];

	let nextLessonPreview = $derived.by(() => {
		const all = [...hiragana, ...hiraganaDakuten, ...hiraganaYoon, ...katakana];
		const due = all.filter((k) => { const r = getRecord(mastery, kanaKey(k.char)); return isDueForSrs(r) && !isWeakOrFlagged(r); }).slice(0, 4);
		const weak = all.filter((k) => isWeakOrFlagged(getRecord(mastery, kanaKey(k.char))))
			.sort((a, b) => weaknessScore(getRecord(mastery, kanaKey(b.char))) - weaknessScore(getRecord(mastery, kanaKey(a.char)))).slice(0, 5);
		const used = new Set([...weak, ...due].map((k) => k.char));
		const frontier = orderedSets.find((s) => s.items.some((k) => getRecord(mastery, kanaKey(k.char)).status !== 'known')) ?? orderedSets[0];
		const fresh = frontier.items.filter((k) => !used.has(k.char) && getRecord(mastery, kanaKey(k.char)).status !== 'known').slice(0, 8);
		const items = [...weak, ...due, ...fresh];
		const parts = [weak.length && `${weak.length} weak`, due.length && `${due.length} due SM-2`, fresh.length && `${fresh.length} new ${frontier.label}`].filter(Boolean);
		return { frontierSet: frontier.id, frontierLabel: frontier.label, items: items.length ? items : shuffle(all).slice(0, 10), summary: parts.join(' + ') || '10-card mixed retention review', weakCount: weak.length };
	});

	function pickWeighted(pool: KanaChar[], avoid?: string): KanaChar {
		const cands = pool.length > 1 ? pool.filter((k) => k.char !== avoid) : pool;
		const weights = cands.map((k) => {
			const r = getRecord(mastery, kanaKey(k.char));
			return r.status === 'flagged' ? 6 : isWeakOrFlagged(r) ? 5 : r.status === 'known' ? 1 : 3;
		});
		let rand = Math.random() * weights.reduce((a, b) => a + b, 0);
		for (let i = 0; i < cands.length; i++) if ((rand -= weights[i]) <= 0) return cands[i];
		return cands[0];
	}

	function launchQueue(list: KanaChar[], filter: GrindFilter, label = '') {
		grindFilter = filter; activeLessonLabel = label;
		queue = list; sessionHits = {}; sessionTotal = 0; sessionCorrect = 0; mode = 'grind';
		loadCard();
	}

	function startNextLesson() {
		const p = nextLessonPreview;
		selectedSet = p.frontierSet;
		launchQueue(shuffle(p.items), p.weakCount > 0 ? 'weak' : 'unmastered', `Next Lesson · ${p.summary}`);
	}

	function startGrind(filter: GrindFilter) {
		const all = getKana(selectedSet);
		let pool = filter === 'weak'
			? all.filter((k) => isWeakOrFlagged(getRecord(mastery, kanaKey(k.char)))).sort((a, b) => weaknessScore(getRecord(mastery, kanaKey(b.char))) - weaknessScore(getRecord(mastery, kanaKey(a.char))))
			: filter === 'unmastered' ? all.filter((k) => getRecord(mastery, kanaKey(k.char)).status !== 'known') : all;
		if (!pool.length) pool = all.filter((k) => getRecord(mastery, kanaKey(k.char)).status !== 'known');
		if (!pool.length) pool = all;
		launchQueue(filter === 'endless' ? [pickWeighted(pool)] : shuffle(pool), filter);
	}

	function scriptPoolFor(ch: string): KanaChar[] {
		if (hiraganaYoon.some((k) => k.char === ch)) return hiraganaYoon;
		if (hiraganaDakuten.some((k) => k.char === ch)) return hiraganaDakuten;
		if (katakana.some((k) => k.char === ch)) return katakana;
		if (hiragana.some((k) => k.char === ch)) return hiragana;
		return getKana(selectedSet);
	}

	function loadCard() {
		clearTimer();
		if (!queue.length) { current = null; return; }
		current = queue[0]; input = ''; selectedChoice = null; feedback = 'none';
		if (direction === 'reverse') {
			const dist = shuffle(scriptPoolFor(current.char).filter((k) => k.char !== current?.char && k.romaji !== current?.romaji)).slice(0, 3);
			choices = shuffle([current, ...dist]);
		} else setTimeout(() => inputEl?.focus(), 20);
	}

	function finishAnswer(ok: boolean) {
		if (!current) return;
		feedback = ok ? 'correct' : 'wrong';
		sessionTotal += 1;
		if (ok) {
			sessionCorrect += 1;
			sessionHits = { ...sessionHits, [current.char]: (sessionHits[current.char] ?? 0) + 1 };
		} else {
			sessionHits = { ...sessionHits, [current.char]: 0 };
			logMistake(loadMistakeLog(), { key: kanaKey(current.char), label: current.char, expected: current.romaji, category: 'kana', wrongInput: direction === 'forward' ? input : selectedChoice ?? '', audioText: current.char });
		}
		mastery = recordAttempt(mastery, kanaKey(current.char), ok);
		speakJapanese(current.char);
		if (ok) autoAdvanceTimer = setTimeout(advance, 420);
	}

	function advance() {
		clearTimer();
		if (!current) return;
		const finished = current;
		const rest = queue.slice(1);
		if (grindFilter === 'endless') {
			const all = getKana(selectedSet);
			if (feedback === 'wrong') {
				if (!rest.length) rest.push(pickWeighted(all, finished.char));
				rest.splice(Math.min(1, rest.length), 0, finished);
			}
			queue = rest.length ? rest : [pickWeighted(all, finished.char)];
		} else {
			if (feedback === 'wrong') rest.splice(Math.min(2, rest.length), 0, finished);
			else if ((sessionHits[finished.char] ?? 0) < (grindFilter === 'weak' ? 2 : 1)) rest.splice(Math.min(3, rest.length), 0, finished);
			queue = rest;
		}
		loadCard();
	}

	function markCurrentKnown() {
		if (!current || feedback !== 'none') return;
		clearTimer();
		mastery = setManualStatus(mastery, kanaKey(current.char), 'known');
		const rest = queue.slice(1);
		queue = grindFilter === 'endless' && !rest.length ? [pickWeighted(getKana(selectedSet), current.char)] : rest;
		loadCard();
	}

	function handleQuizKey(e: KeyboardEvent) {
		if (mode !== 'grind' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
		if (e.key === 'Enter' && feedback === 'wrong' && !isButtonFocused(e)) { e.preventDefault(); advance(); }
		if (direction === 'reverse' && feedback === 'none') {
			const idx = Number(e.key) - 1;
			if (idx >= 0 && idx < choices.length) { e.preventDefault(); selectedChoice = choices[idx].char; finishAnswer(choices[idx].char === current?.char); }
		}
	}
</script>

<svelte:window onkeydown={handleQuizKey} />

<div class="page-head">
	<div>
		<h2>Kana <span class="sub-jp">仮名</span></h2>
		<p class="page-desc">High-repetition kana training. Start your next adaptive lesson or pick a specific set below.</p>
	</div>
	{#if mode === 'grind'}
		<button type="button" class="btn" onclick={() => { clearTimer(); mode = 'chart'; }}>← Back to Kana</button>
	{/if}
</div>

{#if mode === 'chart'}
	<section class="panel card next-hero">
		<div>
			<span class="badge badge-primary">Recommended Next</span>
			<h2 style="font-size:1.38rem;margin-top:0.35rem">{nextLessonPreview.frontierLabel} Lesson</h2>
			<p class="panel-sub">{nextLessonPreview.summary} · tracked in <code>localStorage</code> with repeat reinforcement on misses.</p>
		</div>
		<div class="head-actions">
			<button type="button" class="btn btn-primary btn-xl" onclick={startNextLesson}>Next Lesson →</button>
			<button type="button" class="btn" onclick={() => (showManual = !showManual)}>{showManual ? 'Hide custom options' : 'Choose specific kana'}</button>
		</div>
	</section>

	{#if showManual}
		<div class="stat-grid">
			<div class="stat-card card"><span class="stat-label">Know ✓</span><strong class="ok-c">{counts.known}</strong></div>
			<div class="stat-card card"><span class="stat-label">Not Sticking ✗</span><strong class="bad-c">{counts.weak}</strong></div>
			<div class="stat-card card"><span class="stat-label">In Progress</span><strong>{counts.learning}</strong></div>
			<div class="stat-card card"><span class="stat-label">Unseen</span><strong>{counts.unseen}</strong></div>
		</div>

		<div class="toolbar card">
			<div class="chip-row">
				{#each [['hiragana', 'Hiragana (46)'], ['katakana', 'Katakana (46)'], ['dakuten', 'Dakuten (25)'], ['yoon', 'Yōon (33)'], ['both', 'All Hira + Kata']] as const as [id, lbl]}
					<button type="button" class="chip" class:active={selectedSet === id} onclick={() => (selectedSet = id)}>{lbl}</button>
				{/each}
			</div>
			<div class="head-actions">
				<button type="button" class="btn btn-sm btn-primary" onclick={() => startGrind('weak')}>Practice Weak ({counts.weak})</button>
				<button type="button" class="btn btn-sm" onclick={() => startGrind('unmastered')}>Unlearned</button>
				<button type="button" class="btn btn-sm" onclick={() => startGrind('endless')}>Endless</button>
				<div class="seg-toggle" role="group" aria-label="Quiz Direction">
					<button type="button" class:active={direction === 'forward'} onclick={() => (direction = 'forward')}>Type</button>
					<button type="button" class:active={direction === 'reverse'} onclick={() => (direction = 'reverse')}>Choice</button>
				</div>
			</div>
		</div>

		<div class="session-topbar" style="margin-top:0.85rem">
			<div class="chip-row">
				{#each [['all', `All (${setItems.length})`], ['weak', `Not Sticking (${counts.weak})`], ['known', `Known ✓ (${counts.known})`], ['unseen', `Unseen / Learning (${counts.unseen + counts.learning})`]] as const as [f, lbl]}
					<button type="button" class="chip" class:active={chartFilter === f} onclick={() => (chartFilter = f)}>{lbl}</button>
				{/each}
			</div>
			<span class="rec-meta">Click a kana to hear it · Use ✓ / ✗ to mark what sticks</span>
		</div>

		<section class="kana-grid card">
			{#each visibleChartItems as item (item.char)}
				{@const rec = getRecord(mastery, kanaKey(item.char))}
				{@const isKnown = rec.status === 'known'}
				{@const isWeak = isWeakOrFlagged(rec)}
				<div class="kana-tile" class:is-known={isKnown} class:is-weak={isWeak}>
					<button type="button" class="tile-sound" onclick={() => speakJapanese(item.char)} title={`Listen to ${item.char} (${item.romaji})`}>
						<span class="kana-char">{item.char}</span>
						<span class="mono rec-meta">{item.romaji}</span>
						{#if rec.correct > 0 || rec.wrong > 0}
							<span class="tile-rec mono"><span class="ok-c">✓{rec.correct}</span> <span class="bad-c">✗{rec.wrong}</span></span>
						{/if}
					</button>
					<div class="tile-marks">
						<button type="button" class="mark-btn know" class:active={isKnown} onclick={() => (mastery = setManualStatus(mastery, kanaKey(item.char), 'known'))} title="Mark as Known">✓</button>
						<button type="button" class="mark-btn flag" class:active={isWeak} onclick={() => (mastery = setManualStatus(mastery, kanaKey(item.char), 'flagged'))} title="Mark as Not Sticking">✗</button>
					</div>
				</div>
			{/each}
			{#if !visibleChartItems.length}<p class="panel-sub" style="grid-column:1/-1">No kana in this filter. Switch filter or start your Next Lesson!</p>{/if}
		</section>
	{/if}
{:else}
	<section class="drill-card card">
		{#if current}
			{@const rec = getRecord(mastery, kanaKey(current.char))}
			<div class="drill-head">
				<span class="badge badge-primary">{activeLessonLabel || (grindFilter === 'endless' ? 'Endless Practice' : grindFilter === 'weak' ? 'Weak Kana (2× to clear)' : 'Unlearned Kana')}</span>
				<span class="mono rec-meta">{sessionCorrect}/{sessionTotal} reps{#if grindFilter !== 'endless'} · {queue.length} left{/if}</span>
			</div>
			<div class="rec-row">
				<span class="mono rec-meta">History: <strong class="ok-c">✓{rec.correct}</strong> / <strong class="bad-c">✗{rec.wrong}</strong>{#if rec.status === 'flagged'} · <span class="bad-c">Flagged</span>{/if}</span>
				<div class="head-actions">
					<button type="button" class="btn btn-xs" onclick={markCurrentKnown}>✓ I know this</button>
					<button type="button" class="btn btn-xs" onclick={() => current && (mastery = setManualStatus(mastery, kanaKey(current.char), 'flagged'))}>✗ Flag to grind</button>
				</div>
			</div>
			<div class="drill-body">
				<div class="drill-prompt" class:mono={direction === 'reverse'}>{direction === 'forward' ? current.char : current.romaji}</div>
				<button type="button" class="btn btn-ghost btn-sm" onclick={() => speakJapanese(current?.char ?? '')}>🔊 Hear Sound</button>
			</div>
			{#if direction === 'forward'}
				<form class="type-form" onsubmit={(e) => { e.preventDefault(); if (current && feedback === 'none' && input.trim()) finishAnswer(acceptKanaRomaji(input, current.romaji)); }}>
					<input bind:this={inputEl} bind:value={input} placeholder="Type romaji + Enter…" autocomplete="off" autocapitalize="none" disabled={feedback !== 'none'} />
					<button type="submit" class="btn btn-primary" disabled={feedback !== 'none' || !input.trim()}>Check</button>
				</form>
			{:else}
				<ChoiceGrid options={choices.map((c) => c.char)} correctValue={current.char} selectedValue={selectedChoice} showResult={feedback !== 'none'}
					onSelect={(ch) => { selectedChoice = ch; finishAnswer(ch === current?.char); }} />
			{/if}
			{#if feedback === 'wrong'}
				<div class="wrong-banner">
					<span>Answer: <strong>{current.char}</strong> = <strong class="mono">{current.romaji}</strong> (re-queued for another rep)</span>
					<button type="button" class="btn btn-primary btn-sm" onclick={advance}>Next (Enter) →</button>
				</div>
			{/if}
		{:else}
			<div class="drill-body">
				<h2>Lesson Complete</h2>
				<p>You nailed {sessionCorrect}/{sessionTotal} reps.</p>
				<div class="head-actions" style="margin-top:0.5rem">
					<button type="button" class="btn btn-primary" onclick={startNextLesson}>Next Lesson →</button>
					<button type="button" class="btn" onclick={() => { mode = 'chart'; showManual = true; }}>Choose Specific Kana</button>
					<a href={`${base}/tutor?stage=kana-phonology`} class="btn">Socratic Exam →</a>
				</div>
			</div>
		{/if}
	</section>
{/if}

<style>
	.next-hero { flex-direction: row; justify-content: space-between; align-items: center; flex-wrap: wrap; border-color: color-mix(in srgb, var(--primary) 45%, var(--border)); padding: 1.6rem 1.8rem; }
	.kana-grid { padding: 1rem; display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 0.55rem; }
	.kana-tile { display: flex; flex-direction: column; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface-alt); overflow: hidden; }
	.kana-tile.is-known { border-color: color-mix(in srgb, var(--success) 55%, var(--border)); background: color-mix(in srgb, var(--success-soft) 45%, var(--surface)); }
	.kana-tile.is-weak { border-color: color-mix(in srgb, var(--primary) 65%, var(--border)); background: color-mix(in srgb, var(--primary-soft) 50%, var(--surface)); }
	.tile-sound { flex: 1; display: flex; flex-direction: column; align-items: center; padding: 0.55rem 0.25rem 0.4rem; border: none; background: transparent; color: var(--text); gap: 0.08rem; }
	.kana-char { font-size: 1.65rem; line-height: 1.15; }
	.tile-rec { font-size: 0.65rem; }
	.tile-marks { display: grid; grid-template-columns: 1fr 1fr; border-top: 1px solid var(--border); }
	.mark-btn { border: none; background: var(--surface); color: var(--text-muted); font-size: 0.74rem; padding: 0.22rem; font-weight: 700; }
	.mark-btn.know.active { background: var(--success); color: #fff; }
	.mark-btn.flag.active { background: var(--primary); color: #fff; }
</style>
