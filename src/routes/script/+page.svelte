<script lang="ts">
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { page } from '$app/stores';
	import { hiragana, hiraganaDakuten, hiraganaYoon, katakana } from '$lib/data/kana';
	import { KANJI_LIST } from '$lib/data/kanji';
	import { loadMasteryMap, isWeakOrFlagged, type MasteryMap } from '$lib/masteryStore';
	import { createDefaultPathProgress, getUnlockedKanjiSet, loadPathProgress, type PathProgress } from '$lib/pathStore';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import { readLocalJson } from '$lib/utils';
	import KanaTrainer from '$lib/components/KanaTrainer.svelte';
	import KanjiLab from '$lib/components/KanjiLab.svelte';

	let activeTab = $state<'kana' | 'kanji'>('kana');
	let progress = $state<PathProgress>(createDefaultPathProgress());
	let mastery = $state<MasteryMap>({});
	let kanjiSrsCount = $state(0);

	const totalKana = hiragana.length + katakana.length + hiraganaDakuten.length + hiraganaYoon.length;
	const n5KanjiTotal = KANJI_LIST.filter((k) => k.jlpt === 'N5').length;
	const n4KanjiTotal = KANJI_LIST.filter((k) => k.jlpt === 'N4').length;

	function refreshStats() {
		progress = loadPathProgress();
		mastery = loadMasteryMap();
		const deck = readLocalJson<Record<string, { repetitions?: number }>>('srs:kanji:meaning') ?? {};
		kanjiSrsCount = Object.values(deck).filter((c) => (c?.repetitions ?? 0) >= 1).length;
	}

	onMount(() => {
		refreshStats();
		const t = $page.url.searchParams.get('tab')?.toLowerCase();
		if (t === 'kanji' || $page.url.searchParams.get('jlpt') || $page.url.searchParams.get('group')) {
			activeTab = 'kanji';
		} else if (t === 'kana') {
			activeTab = 'kana';
		} else {
			// Default smartly to Kanji if user already mastered Hiragana & Katakana (Unit 6+), else Kana
			const hiraDone = hiragana.filter((k) => mastery[`kana:${k.char}`]?.status === 'known').length;
			const kataDone = katakana.filter((k) => mastery[`kana:${k.char}`]?.status === 'known').length;
			if (hiraDone >= 40 && kataDone >= 38) activeTab = 'kanji';
		}
		window.addEventListener(SYNC_UPDATED_EVENT, refreshStats);
		return () => window.removeEventListener(SYNC_UPDATED_EVENT, refreshStats);
	});

	let hiraKnown = $derived(hiragana.filter((k) => mastery[`kana:${k.char}`]?.status === 'known').length);
	let kanaKnown = $derived(Object.entries(mastery).filter(([k, r]) => k.startsWith('kana:') && r.status === 'known').length);
	let kanaWeak = $derived(Object.entries(mastery).filter(([k, r]) => k.startsWith('kana:') && isWeakOrFlagged(r)).length);
	let unlockedKanji = $derived(getUnlockedKanjiSet(progress, mastery).size);
	let currentUnitOrder = $derived(progress.currentUnitIndex + 1);
	let hiraganaReady = $derived(hiraKnown >= 36 || (progress.unitMastery['u3-hiragana-3'] ?? 0) >= 4 || currentUnitOrder >= 4);
	let effectiveKanjiCount = $derived(Math.max(unlockedKanji, kanjiSrsCount));
</script>

<svelte:head><title>Script: Kana & Kanji · 日本語</title></svelte:head>

<section class="script-hub">
	<header class="hub-banner card">
		<div class="panel-head">
			<div>
				<span class="badge badge-primary">PARALLEL SCRIPT TRACK · 文字</span>
				<h1>Japanese Writing System <span class="sub-jp">仮名・漢字</span></h1>
				<p class="panel-sub">
					{#if !hiraganaReady}
						<strong>Best-practice order:</strong> Lock in base <strong>Hiragana (Units 1–3)</strong> first so you read kanji readings in kana instead of romaji — then run <strong>Katakana & Kanji Radicals in parallel</strong> from Unit 4 onward.
					{:else}
						<strong>Parallel mode active:</strong> Base Hiragana is ready! Drill remaining Kana/Katakana speed alongside <strong>Kanji Radicals & N5/N4 Kanji</strong> in parallel while Path sentences stay kana-first through Unit 7.
					{/if}
				</p>
			</div>
			<a href={`${base}/`} class="btn btn-ghost btn-sm">← Back to Path</a>
		</div>

		<div class="parallel-tabs" role="tablist" aria-label="Script track switcher">
			<button type="button" role="tab" aria-selected={activeTab === 'kana'} class="script-tab" class:active={activeTab === 'kana'} onclick={() => (activeTab = 'kana')}>
				<div class="panel-head" style="width:100%">
					<div>
						<span class="stat-label">Track A · Phonetic Script</span>
						<h3>Kana <span class="sub-jp">仮名</span></h3>
					</div>
					<strong class="mono">{kanaKnown} / {totalKana}</strong>
				</div>
				<div class="progress-bar mini"><div class="progress-fill" style={`width: ${Math.round((kanaKnown / totalKana) * 100)}%`}></div></div>
				<span class="rec-meta">{kanaWeak > 0 ? `${kanaWeak} weak kana to grind` : 'Hiragana · Dakuten · Yōon · Katakana'}</span>
			</button>

			<button type="button" role="tab" aria-selected={activeTab === 'kanji'} class="script-tab" class:active={activeTab === 'kanji'} onclick={() => (activeTab = 'kanji')}>
				<div class="panel-head" style="width:100%">
					<div>
						<span class="stat-label">Track B · Parallel From Unit 4+</span>
						<h3>Kanji & Radicals <span class="sub-jp">漢字</span></h3>
					</div>
					<strong class="mono">{effectiveKanjiCount} / {n5KanjiTotal} N5</strong>
				</div>
				<div class="progress-bar mini"><div class="progress-fill kanji-fill" style={`width: ${Math.min(100, Math.round((effectiveKanjiCount / n5KanjiTotal) * 100))}%`}></div></div>
				<span class="rec-meta">
					{#if !hiraganaReady}
						Preview radicals now · recommended once Hiragana (U1–3) sticks
					{:else}
						{n5KanjiTotal} N5 + {n4KanjiTotal} N4 kanji · Radicals & SM-2 drills
					{/if}
				</span>
			</button>
		</div>
	</header>

	{#if activeTab === 'kana'}
		<KanaTrainer />
	{:else}
		<KanjiLab />
	{/if}
</section>

<style>
	.script-hub { display: flex; flex-direction: column; gap: 1.15rem; }
	.hub-banner { padding: 1.15rem 1.3rem; display: flex; flex-direction: column; gap: 0.9rem; }
	.hub-banner h1 { font-size: 1.55rem; margin-top: 0.2rem; }
	.parallel-tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
	.script-tab { text-align: left; padding: 0.85rem 1rem; border-radius: var(--radius-sm); border: 1.5px solid var(--border); background: var(--surface-alt); color: var(--text); display: flex; flex-direction: column; gap: 0.35rem; transition: 0.15s; }
	.script-tab:hover { border-color: var(--primary); }
	.script-tab.active { border-color: var(--primary); background: color-mix(in srgb, var(--primary-soft) 38%, var(--surface)); box-shadow: var(--shadow-sm); }
	.script-tab h3 { font-size: 1.08rem; }
	.kanji-fill { background: var(--warn); }
	@media (max-width: 720px) { .parallel-tabs { grid-template-columns: 1fr; } }
</style>
