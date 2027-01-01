<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import {
		ALL_TENSE_FORMS, CORE_PLAIN_FORMS, CORE_POLITE_FORMS, DRILLABLE_FORMS, ESSENTIAL_EXTRA_FORMS,
		GODAN_ROW_TABLE, VERB_FORM_MAP, VERB_LIST, checkConjugationAnswer, conjugateVerb,
		explainClassification, generateConjugationDistractors, getAllConjugations,
		type ConjugatedForm, type VerbEntry, type VerbFormId, type VerbGroup
	} from '$lib/data/verbs';
	import { SRSDeck } from '$lib/srs';
	import { speakJapanese } from '$lib/audio';
	import { loadMistakeLog, logMistake } from '$lib/masteryStore';
	import { getUnlockedKanjiSet, loadPathProgress } from '$lib/pathStore';
	import { canUseKanji } from '$lib/kanjiDisplay';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import { isButtonFocused, shuffle } from '$lib/utils';
	import KanaInput from '$lib/components/KanaInput.svelte';
	import ChoiceGrid from '$lib/components/ChoiceGrid.svelte';
	import type { InputMode } from '$lib/kanaIme';

	type PageTab = 'guide' | 'classify' | 'conjugate';
	interface ConjDrillCard { id: string; verb: VerbEntry; form: VerbFormId; target: ConjugatedForm; choices?: string[]; bakedUseKanji?: boolean; }
	interface MissedRecord { verb: VerbEntry; form?: VerbFormId; expected: string; userInput: string; rule: string; audio: string; }

	let activeTab = $state<PageTab>('guide');
	let showKanji = $state(false);
	let unlockedKanji = $state<Set<string>>(new Set());
	let guideFilter = $state<'all' | 'godan' | 'ichidan' | 'sneaky' | 'irregular'>('all');
	let guideSearch = $state('');
	let selectedVerb = $state<VerbEntry>(VERB_LIST[0]);

	// Classify drill state
	let classifyDeck = $state<SRSDeck | null>(null);
	let classifyPool = $state<'all' | 'tricky-ru' | 'with-irregular'>('all');
	let classifyCount = $state(12);
	let classifyActive = $state(false);
	let classifyQueue = $state<VerbEntry[]>([]);
	let classifyCurrent = $state<VerbEntry | null>(null);
	let classifyChoice = $state<VerbGroup | null>(null);
	let classifyFeedback = $state<'none' | 'correct' | 'wrong'>('none');
	let classifyDone = $state(0);
	let classifyTotal = $state(0);
	let classifyFirstTry = $state(0);
	let classifyStreak = $state(0);
	let classifyBest = $state(0);
	let classifyMissed = $state<MissedRecord[]>([]);
	let classifySeen = $state<Set<string>>(new Set());

	// Conjugation drill state
	let conjDeck = $state<SRSDeck | null>(null);
	let deckVersion = $state(0);
	let selectedForms = $state<VerbFormId[]>([...ALL_TENSE_FORMS]);
	let conjPool = $state<'all' | 'godan' | 'ichidan' | 'tricky'>('all');
	let conjStyle = $state<'type' | 'choice'>('type');
	let conjCount = $state(12);
	let conjActive = $state(false);
	let conjQueue = $state<ConjDrillCard[]>([]);
	let conjCurrent = $state<ConjDrillCard | null>(null);
	let conjTyped = $state('');
	let conjImeMode = $state<InputMode>('hiragana');
	let conjInputEl = $state<KanaInput | null>(null);
	let conjSelectedChoice = $state<string | null>(null);
	let conjFeedback = $state<'none' | 'correct' | 'wrong'>('none');
	let conjShowHint = $state(false);
	let conjDone = $state(0);
	let conjTotal = $state(0);
	let conjFirstTry = $state(0);
	let conjStreak = $state(0);
	let conjBest = $state(0);
	let conjMissed = $state<MissedRecord[]>([]);
	let conjSeen = $state<Set<string>>(new Set());
	let autoTimer: ReturnType<typeof setTimeout> | null = null;

	const clearTimer = () => { if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; } };
	onDestroy(clearTimer);

	const comparisonVerbs = ['taberu', 'kaeru', 'nomu', 'iku', 'suru', 'kuru'].map((id) => VERB_LIST.find((v) => v.id === id)!);
	const comparisonForms: VerbFormId[] = ['polite_present', 'polite_past', 'plain_neg', 'plain_past', 'te_form', 'potential'];
	const sneakyCount = VERB_LIST.filter((v) => v.isSneakyGodan).length;

	let filteredGuideVerbs = $derived.by(() => {
		const q = guideSearch.trim().toLowerCase();
		return VERB_LIST.filter((v) => {
			if (guideFilter === 'godan' && v.group !== 'godan') return false;
			if (guideFilter === 'ichidan' && v.group !== 'ichidan') return false;
			if (guideFilter === 'sneaky' && !v.isSneakyGodan) return false;
			if (guideFilter === 'irregular' && v.group !== 'irregular') return false;
			return !q || v.dictKana.includes(q) || v.dictKanji.includes(q) || v.meaning.toLowerCase().includes(q) || v.id.toLowerCase().includes(q);
		});
	});
	let selectedConjugations = $derived(getAllConjugations(selectedVerb));

	onMount(() => {
		const refreshKanji = () => {
			unlockedKanji = getUnlockedKanjiSet(loadPathProgress());
			if (unlockedKanji.size >= 40) showKanji = true;
		};
		refreshKanji();
		const loadDecks = () => { refreshKanji(); classifyDeck = new SRSDeck('verbs:classify'); conjDeck = new SRSDeck('verbs:conjugation'); deckVersion += 1; };
		loadDecks();
		window.addEventListener(SYNC_UPDATED_EVENT, loadDecks);
		return () => window.removeEventListener(SYNC_UPDATED_EVENT, loadDecks);
	});

	const useKanjiFor = (kanjiStr: string) => showKanji || canUseKanji(kanjiStr, unlockedKanji);
	const displayDict = (v: VerbEntry) => (useKanjiFor(v.dictKanji) ? v.dictKanji : v.dictKana);
	const displayForm = (c: ConjugatedForm) => useKanjiFor(c.kanji) ? { stem: c.stemKanji, ending: c.endingKanji, full: c.kanji } : { stem: c.stemKana, ending: c.endingKana, full: c.kana };
	const groupLabel = (g: VerbGroup, sneaky?: boolean) => g === 'ichidan' ? 'Ichidan (る-verb)' : g === 'irregular' ? 'Irregular' : sneaky ? 'Godan · Trap!' : 'Godan (う-verb)';
	const groupBadge = (g: VerbGroup, sneaky?: boolean) => g === 'ichidan' ? 'badge-indigo' : g === 'irregular' ? 'badge-primary' : sneaky ? 'badge-warn' : 'badge-success';
	const switchTab = (tab: PageTab) => { clearTimer(); activeTab = tab; };
	const sameSet = (a: VerbFormId[], b: VerbFormId[]) => a.length === b.length && b.every((x) => a.includes(x));

	const buildCard = (verb: VerbEntry, form: VerbFormId): ConjDrillCard => {
		const target = conjugateVerb(verb, form);
		const useKanji = useKanjiFor(target.kanji);
		return {
			id: `${verb.id}:${form}`, verb, form, target, bakedUseKanji: useKanji,
			choices: conjStyle === 'choice' ? shuffle([useKanji ? target.kanji : target.kana, ...generateConjugationDistractors(verb, form, useKanji)]) : undefined
		};
	};

	function drillSingleVerb(verb: VerbEntry) {
		switchTab('conjugate');
		launchConj(shuffle(ALL_TENSE_FORMS.filter((f) => !verb.skipForms?.includes(f))).map((f) => buildCard(verb, f)));
	}

	// ── Drill 1: Classify ──
	const classifyPoolVerbs = () =>
		classifyPool === 'tricky-ru' ? VERB_LIST.filter((v) => v.group === 'ichidan' || v.isSneakyGodan)
		: classifyPool === 'with-irregular' ? VERB_LIST.filter((v) => v.group === 'irregular' || v.isSneakyGodan || v.group === 'ichidan')
		: VERB_LIST;

	function startClassify(override?: VerbEntry[]) {
		clearTimer();
		const deck = (classifyDeck ??= new SRSDeck('verbs:classify'));
		let selected: VerbEntry[];
		if (override?.length) selected = shuffle(override);
		else {
			const pool = classifyPoolVerbs();
			const dueSet = new Set(deck.getDueCards(pool.map((v) => v.id)));
			selected = [...shuffle(pool.filter((v) => dueSet.has(v.id))), ...shuffle(pool.filter((v) => !dueSet.has(v.id)))].slice(0, Math.min(classifyCount, pool.length));
		}
		classifyQueue = selected; classifyTotal = selected.length; classifyDone = 0; classifyFirstTry = 0;
		classifyStreak = 0; classifyBest = 0; classifyMissed = []; classifySeen = new Set(); classifyActive = true;
		loadClassify();
	}

	function loadClassify() {
		clearTimer();
		classifyCurrent = classifyQueue[0] ?? null; classifyChoice = null; classifyFeedback = 'none';
	}

	function submitClassify(guess: VerbGroup) {
		if (!classifyCurrent || classifyFeedback !== 'none') return;
		const verb = classifyCurrent;
		classifyChoice = guess;
		const ok = guess === verb.group;
		classifyFeedback = ok ? 'correct' : 'wrong';
		speakJapanese(verb.dictKana);
		const first = !classifySeen.has(verb.id);
		classifySeen = new Set(classifySeen).add(verb.id);
		classifyDeck?.review(verb.id, ok ? 5 : 1);
		if (ok) {
			if (first) classifyFirstTry += 1;
			classifyDone += 1; classifyStreak += 1; classifyBest = Math.max(classifyBest, classifyStreak);
			autoTimer = setTimeout(advanceClassify, 950);
		} else {
			classifyStreak = 0;
			const expected = groupLabel(verb.group, verb.isSneakyGodan), rule = explainClassification(verb);
			if (!classifyMissed.some((m) => m.verb.id === verb.id)) classifyMissed = [...classifyMissed, { verb, expected, userInput: groupLabel(guess), rule, audio: verb.dictKana }];
			logMistake(loadMistakeLog(), { key: `verb-class:${verb.id}`, label: `${verb.dictKana} (${verb.meaning})`, expected, category: 'concept', wrongInput: groupLabel(guess), audioText: verb.dictKana });
		}
	}

	function advanceClassify() {
		clearTimer();
		if (!classifyCurrent) return;
		const rest = classifyQueue.slice(1);
		if (classifyFeedback === 'wrong') rest.splice(Math.min(2, rest.length), 0, classifyCurrent);
		classifyQueue = rest; loadClassify();
	}

	// ── Drill 2: Conjugation ──
	const PRESETS: [string, VerbFormId[]][] = [
		['All Core Tenses (7)', ALL_TENSE_FORMS],
		['Polite Tenses Only (ます/ません/ました/ませんでした)', CORE_POLITE_FORMS],
		['Plain Tenses Only (ない/た/なかった)', CORE_PLAIN_FORMS],
		['Past Tense Focus (4)', ['polite_past', 'polite_past_neg', 'plain_past', 'plain_past_neg']],
		['て-Form, 〜たい, Potential & Volitional', ESSENTIAL_EXTRA_FORMS],
		[`Everything (${DRILLABLE_FORMS.length})`, DRILLABLE_FORMS]
	];

	function toggleForm(id: VerbFormId) {
		selectedForms = selectedForms.includes(id)
			? (selectedForms.length > 1 ? selectedForms.filter((f) => f !== id) : selectedForms)
			: [...selectedForms, id];
	}

	const conjPoolVerbs = () =>
		conjPool === 'godan' ? VERB_LIST.filter((v) => v.group === 'godan')
		: conjPool === 'ichidan' ? VERB_LIST.filter((v) => v.group === 'ichidan')
		: conjPool === 'tricky' ? VERB_LIST.filter((v) => v.isSneakyGodan || v.group === 'irregular' || ['iku', 'aru', 'kau'].includes(v.id))
		: VERB_LIST;

	let conjDueCount = $derived.by(() => {
		void deckVersion;
		if (!conjDeck) return 0;
		let n = 0;
		for (const v of conjPoolVerbs()) for (const f of selectedForms) if (!v.skipForms?.includes(f) && conjDeck.hasReviewed(`${v.id}:${f}`) && conjDeck.isDue(`${v.id}:${f}`)) n++;
		return n;
	});

	function startConjugation() {
		clearTimer();
		const deck = (conjDeck ??= new SRSDeck('verbs:conjugation'));
		const verbs = conjPoolVerbs();
		const pairs = verbs.flatMap((verb) => selectedForms.filter((f) => !verb.skipForms?.includes(f)).map((form) => {
			const id = `${verb.id}:${form}`;
			return { verb, form, id, due: deck.isDue(id), seen: deck.hasReviewed(id) };
		}));
		const ordered = [...shuffle(pairs.filter((p) => p.seen && p.due)), ...shuffle(pairs.filter((p) => !p.seen)), ...shuffle(pairs.filter((p) => p.seen && !p.due))];
		const picked: typeof ordered = [];
		const vc = new Map<string, number>(), fc = new Map<VerbFormId, number>();
		const maxV = verbs.length >= conjCount ? 1 : Math.ceil(conjCount / verbs.length);
		const maxF = Math.max(2, Math.ceil(conjCount / selectedForms.length) + 1);
		for (const p of ordered) {
			if (picked.length >= conjCount) break;
			if ((vc.get(p.verb.id) ?? 0) < maxV && (fc.get(p.form) ?? 0) < maxF) {
				picked.push(p); vc.set(p.verb.id, (vc.get(p.verb.id) ?? 0) + 1); fc.set(p.form, (fc.get(p.form) ?? 0) + 1);
			}
		}
		for (const p of ordered) { if (picked.length >= conjCount) break; if (!picked.some((x) => x.id === p.id)) picked.push(p); }
		launchConj(shuffle(picked).map((p) => buildCard(p.verb, p.form)));
	}

	function launchConj(cards: ConjDrillCard[]) {
		clearTimer();
		conjQueue = cards; conjTotal = cards.length; conjDone = 0; conjFirstTry = 0;
		conjStreak = 0; conjBest = 0; conjMissed = []; conjSeen = new Set(); conjActive = true;
		loadConj();
	}

	function loadConj() {
		clearTimer();
		conjCurrent = conjQueue[0] ?? null; conjTyped = ''; conjSelectedChoice = null; conjFeedback = 'none'; conjShowHint = false;
		if (conjCurrent && conjStyle === 'type') tick().then(() => conjInputEl?.focus());
	}

	function gradeConj(ok: boolean, userInput: string) {
		if (!conjCurrent) return;
		const card = conjCurrent;
		conjFeedback = ok ? 'correct' : 'wrong';
		speakJapanese(card.target.kana);
		const first = !conjSeen.has(card.id);
		conjSeen = new Set(conjSeen).add(card.id);
		conjDeck?.review(card.id, ok ? (conjShowHint ? 4 : 5) : 1);
		deckVersion += 1;
		if (ok) {
			if (first) conjFirstTry += 1;
			conjDone += 1; conjStreak += 1; conjBest = Math.max(conjBest, conjStreak);
			autoTimer = setTimeout(advanceConj, 1050);
		} else {
			conjStreak = 0;
			const fm = VERB_FORM_MAP.get(card.form)!;
			const expected = showKanji ? `${card.target.kanji} (${card.target.kana})` : card.target.kana;
			if (!conjMissed.some((m) => m.verb.id === card.verb.id && m.form === card.form)) {
				conjMissed = [...conjMissed, { verb: card.verb, form: card.form, expected, userInput, rule: card.target.ruleStep, audio: card.target.kana }];
			}
			logMistake(loadMistakeLog(), { key: `verb-conj:${card.id}`, label: `${card.verb.dictKana} → ${fm.shortLabel}`, expected: `${card.target.kana} (${card.target.ruleStep})`, category: 'concept', wrongInput: userInput, audioText: card.target.kana });
		}
	}

	function advanceConj() {
		clearTimer();
		if (!conjCurrent) return;
		const rest = conjQueue.slice(1);
		if (conjFeedback === 'wrong') rest.splice(Math.min(2, rest.length), 0, buildCard(conjCurrent.verb, conjCurrent.form));
		conjQueue = rest; loadConj();
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
		if (activeTab === 'classify' && classifyActive && classifyCurrent) {
			if (classifyFeedback === 'none') {
				const map: Record<string, VerbGroup> = { '1': 'godan', '2': 'ichidan', '3': 'irregular' };
				if (map[e.key]) { e.preventDefault(); submitClassify(map[e.key]); }
			} else if ((e.key === 'Enter' || e.key === ' ') && !isButtonFocused(e)) { e.preventDefault(); advanceClassify(); }
		} else if (activeTab === 'conjugate' && conjActive && conjCurrent) {
			if (conjFeedback !== 'none' && e.key === 'Enter' && !isButtonFocused(e)) { e.preventDefault(); advanceConj(); }
			else if (conjStyle === 'choice' && conjFeedback === 'none' && conjCurrent.choices) {
				const idx = Number(e.key) - 1;
				if (idx >= 0 && idx < conjCurrent.choices.length) {
					e.preventDefault();
					const choice = conjCurrent.choices[idx];
					conjSelectedChoice = choice;
					const useK = conjCurrent.bakedUseKanji ?? showKanji;
					gradeConj(choice === (useK ? conjCurrent.target.kanji : conjCurrent.target.kana), choice);
				}
			}
		}
	}

	const tutorUrl = (v: VerbEntry) =>
		`${base}/tutor?stage=verbs-conjugation&prompt=${encodeURIComponent(`Quiz me Socratically on conjugating ${v.dictKana} (${v.dictKanji}, "${v.meaning}") — test whether it is Godan, Ichidan, or Irregular, and grill me on its polite & plain tenses and て-form.`)}`;
</script>

<svelte:window onkeydown={handleKeydown} />

{#snippet drillProgress(done: number, total: number, streak: number, onBack: () => void)}
	<div class="drill-head">
		<button type="button" class="btn btn-ghost btn-sm" onclick={onBack}>← Setup</button>
		<span class="mono rec-meta">{done} / {total} · Streak: {streak}</span>
	</div>
	<div class="progress-bar"><div class="progress-fill" style={`width: ${Math.round((done / Math.max(1, total)) * 100)}%`}></div></div>
{/snippet}

{#snippet verbPrompt(verb: VerbEntry)}
	<button type="button" class="inline-audio drill-prompt" onclick={() => speakJapanese(verb.dictKana)}>
		<span>{displayDict(verb)}</span><span style="font-size:1.3rem">🔊</span>
	</button>
	{#if showKanji && verb.dictKanji !== verb.dictKana}<span class="rec-meta">{verb.dictKana}</span>{/if}
	<p class="drill-sub">{verb.meaning}</p>
{/snippet}

{#snippet drillSummaryStats(firstTry: number, total: number, best: number, clearedLabel: string)}
	<div class="stat-grid cols-3" style="margin-bottom:0">
		<div class="stat-card card"><span class="stat-label">First-try accuracy</span><strong>{Math.round((firstTry / Math.max(1, total)) * 100)}%</strong></div>
		<div class="stat-card card"><span class="stat-label">{clearedLabel}</span><strong>{total}</strong></div>
		<div class="stat-card card"><span class="stat-label">Best streak</span><strong>{best}</strong></div>
	</div>
{/snippet}

<div class="page-head">
	<div>
		<span class="badge badge-indigo">Stage 3 Companion Lab</span>
		<h1 class="jp-serif">Verb Conjugations <span class="sub-jp">動詞・活用</span></h1>
		<p class="page-desc">Master Godan vs Ichidan verb classes, polite & plain tenses, and core stem rules — then drill classification and conjugation until they become reflex.</p>
	</div>
	<div class="head-actions">
		<button type="button" class="btn btn-sm" style="border-style:dashed" onclick={() => (showKanji = !showKanji)}>{showKanji ? '漢字 Kanji On' : 'かな Kana-First'}</button>
		{#each [['guide', 'Guide & Matrix'], ['classify', 'Godan vs Ichidan'], ['conjugate', 'Conjugation Drills']] as const as [t, lbl]}
			<button type="button" class="btn" class:btn-primary={activeTab === t} onclick={() => switchTab(t)}>{lbl}</button>
		{/each}
		<a href={`${base}/exam?id=quizlet:verbs:N5`} class="btn btn-ghost">Verb Quizlet →</a>
	</div>
</div>

{#if activeTab === 'guide'}
	<section class="rules-grid" aria-label="Verb class rules">
		<article class="card rule-card">
			<div class="panel-head"><span class="badge badge-indigo">Ichidan · 一段 (る-verbs)</span><span class="rec-meta">1 step</span></div>
			<h3>Drop る, attach any ending</h3>
			<p>Always ends in <strong>-iru</strong> or <strong>-eru</strong> (e.g., たべる, みる, おきる, ねる). The stem never changes — just drop the final <strong>る</strong> and glue on the tense ending.</p>
			<div class="mini-formula"><code>たべ<span class="dim">る</span></code> → <code>たべ<b>ます</b></code> · <code>たべ<b>ない</b></code> · <code>たべ<b>た</b></code> · <code>たべ<b>て</b></code></div>
		</article>
		<article class="card rule-card">
			<div class="panel-head"><span class="badge badge-success">Godan · 五段 (う-verbs)</span><span class="rec-meta">5 vowel rows</span></div>
			<h3>Shift the final kana across あ・い・う・え・お</h3>
			<p>Includes <strong>every verb not ending in る</strong> (のむ, いく, かう, はなす), <strong>all -aru / -uru / -oru verbs</strong> (わかる, つくる, とる), plus <strong>sneaky -iru / -eru traps</strong> (かえる, はいる, はしる, しる, きる).</p>
			<div class="mini-formula"><code>の<b>む</b></code> → <code>の<b>ま</b>ない</code> · <code>の<b>み</b>ます</code> · <code>の<b>め</b>る</code> · <code>の<b>も</b>う</code></div>
		</article>
		<article class="card rule-card">
			<div class="panel-head"><span class="badge badge-primary">Irregular · 不規則</span><span class="rec-meta">Only 2 verbs!</span></div>
			<h3>Just する and くる (来る)</h3>
			<p>Japanese has only <strong>two</strong> irregular verb patterns (plus noun+する compounds like べんきょうする). Memorize these two and you can conjugate almost any verb in the language.</p>
			<div class="mini-formula"><code>する</code> → <code>します / しない / した</code><br /><code>くる</code> → <code>きます / <b>こ</b>ない / きた</code></div>
		</article>
	</section>

	<section class="workbench">
		<div class="card picker">
			<h3>Interactive Verb Matrix</h3>
			<input type="search" class="v-search" bind:value={guideSearch} placeholder="Filter verbs (eat, のむ, 帰る…)" />
			<div class="chip-row">
				{#each [['all', `All (${VERB_LIST.length})`], ['godan', 'Godan'], ['ichidan', 'Ichidan'], ['sneaky', `Sneaky Traps (${sneakyCount})`], ['irregular', 'Irregular']] as const as [f, lbl]}
					<button type="button" class="chip" class:active={guideFilter === f} onclick={() => (guideFilter = f)}>{lbl}</button>
				{/each}
			</div>
			<div class="verb-list" role="listbox" aria-label="Select verb to inspect">
				{#each filteredGuideVerbs as v (v.id)}
					<button type="button" class="verb-row" class:selected={selectedVerb.id === v.id} onclick={() => (selectedVerb = v)}>
						<div>
							<strong>{displayDict(v)}</strong>
							{#if showKanji && v.dictKanji !== v.dictKana}<span class="rec-meta" style="margin-left:0.28rem">{v.dictKana}</span>{/if}
							<span class="rec-meta" style="display:block">{v.meaning}</span>
						</div>
						<span class={`badge ${groupBadge(v.group, v.isSneakyGodan)}`}>{v.group === 'ichidan' ? 'Ichidan' : v.group === 'irregular' ? 'Irreg' : v.isSneakyGodan ? 'Trap' : 'Godan'}</span>
					</button>
				{/each}
			</div>
		</div>

		<div class="card panel" style="margin-bottom:0">
			<div class="panel-head">
				<div>
					<button type="button" class="inline-audio big-verb" onclick={() => speakJapanese(selectedVerb.dictKana)} title="Listen">
						<strong>{displayDict(selectedVerb)}</strong> <span>🔊</span>
					</button>
					{#if showKanji && selectedVerb.dictKanji !== selectedVerb.dictKana}<span class="rec-meta" style="margin-left:0.45rem">{selectedVerb.dictKana}</span>{/if}
					<div class="chip-row" style="margin-top:0.3rem">
						<span class={`badge ${groupBadge(selectedVerb.group, selectedVerb.isSneakyGodan)}`}>{groupLabel(selectedVerb.group, selectedVerb.isSneakyGodan)}</span>
						<span class="badge">{selectedVerb.jlpt}</span>
						<span class="panel-sub" style="margin:0">{selectedVerb.meaning}</span>
					</div>
				</div>
				<div class="head-actions">
					<button type="button" class="btn btn-primary btn-sm" onclick={() => drillSingleVerb(selectedVerb)}>Drill This Verb →</button>
					<a href={tutorUrl(selectedVerb)} class="btn btn-sm">Ask Tutor</a>
				</div>
			</div>

			<p class="panel-sub" style="margin:0">{explainClassification(selectedVerb)}</p>
			{#if selectedVerb.specialNote}<p class="lesson-watchout"><strong>Watch out:</strong> {selectedVerb.specialNote}</p>{/if}

			<div class="panel-head"><h4>Core Tenses — Polite vs Plain</h4><span class="rec-meta">Click any form to hear pronunciation · highlighted = inflected ending</span></div>
			<div class="table-scroll">
				<table class="v-table">
					<thead><tr><th>Tense & Polarity</th><th>Polite (丁寧語 · 〜ます)</th><th>Plain / Casual (普通形)</th></tr></thead>
					<tbody>
						{#each [
							['Non-Past Affirmative', `${selectedVerb.baseEnglish} / will ${selectedVerb.baseEnglish}`, 'polite_present', 'dict'],
							['Non-Past Negative', `do not ${selectedVerb.baseEnglish}`, 'polite_neg', 'plain_neg'],
							['Past Affirmative', selectedVerb.pastEnglish, 'polite_past', 'plain_past'],
							['Past Negative', `did not ${selectedVerb.baseEnglish}`, 'polite_past_neg', 'plain_past_neg']
						] as [lbl, sub, pId, cId]}
							{@const p = selectedConjugations[pId as VerbFormId]}
							{@const c = selectedConjugations[cId as VerbFormId]}
							{@const pd = displayForm(p)}
							{@const cd = displayForm(c)}
							<tr>
								<td><strong>{lbl}</strong><span class="rec-meta" style="display:block">{sub}</span></td>
								{#each [[p, pd], [c, cd]] as const as [conj, d]}
									<td>
										<button type="button" class="conj-btn" onclick={() => speakJapanese(conj.kana)}>
											<span class="conj-jp">{d.stem}<span class="conj-end">{d.ending}</span></span>
											{#if showKanji && conj.kanji !== conj.kana}<span class="rec-meta">{conj.kana}</span>{/if}
											<span class="mono rec-meta">{conj.romaji}</span>
											<span class="conj-rule">{conj.ruleStep}</span>
										</button>
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</div>

			<h4>Essential Stems & Forms (N5–N4)</h4>
			<div class="extra-grid">
				{#each ESSENTIAL_EXTRA_FORMS as fId}
					{@const meta = VERB_FORM_MAP.get(fId)!}
					{@const conj = selectedConjugations[fId]}
					{@const d = displayForm(conj)}
					<button type="button" class="conj-btn extra-card" class:muted={selectedVerb.skipForms?.includes(fId)} onclick={() => speakJapanese(conj.kana)}>
						<div class="panel-head" style="width:100%"><strong style="font-size:0.82rem">{meta.label}</strong><span class="rec-meta">{meta.jpLabel}</span></div>
						<span class="conj-jp" style="font-size:1.3rem">{d.stem}<span class="conj-end">{d.ending}</span></span>
						{#if showKanji && conj.kanji !== conj.kana}<span class="rec-meta">{conj.kana}</span>{/if}
						<span class="mono rec-meta">{conj.romaji} · {meta.englishCue(selectedVerb)}</span>
						<span class="conj-rule">{conj.ruleStep}</span>
					</button>
				{/each}
			</div>
		</div>
	</section>

	<section class="card panel" style="margin-top:1.15rem">
		<div class="panel-head">
			<div>
				<h3>Side-by-Side Contrast: Ichidan vs Godan vs Irregular</h3>
				<p class="panel-sub">Notice how <strong>たべる</strong> (Ichidan) drops <code>る</code> cleanly, while <strong>かえる</strong> (Sneaky Godan) shifts <code>る → り / ら / った</code>.</p>
			</div>
			<button type="button" class="btn btn-primary btn-sm" onclick={() => { classifyPool = 'tricky-ru'; switchTab('classify'); startClassify(); }}>Drill Tricky -iru/-eru Traps →</button>
		</div>
		<div class="table-scroll">
			<table class="v-table">
				<thead><tr><th>Verb</th><th>Class</th>{#each comparisonForms as f}<th>{VERB_FORM_MAP.get(f)?.shortLabel}</th>{/each}</tr></thead>
				<tbody>
					{#each comparisonVerbs as v}
						<tr>
							<td><button type="button" class="inline-audio" onclick={() => speakJapanese(v.dictKana)}><strong>{displayDict(v)}</strong><small>{v.baseEnglish}</small></button></td>
							<td><span class={`badge ${groupBadge(v.group, v.isSneakyGodan)}`}>{groupLabel(v.group, v.isSneakyGodan)}</span></td>
							{#each comparisonForms as f}
								{@const c = conjugateVerb(v, f)}{@const d = displayForm(c)}
								<td><button type="button" class="inline-audio" onclick={() => speakJapanese(c.kana)}>{d.stem}<span class="conj-end">{d.ending}</span></button></td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>

	<section class="card panel">
		<div>
			<h3>The 5-Row Godan Engine (五段活用) & て / た Sound Changes</h3>
			<p class="panel-sub">Every Godan verb ends in one of these 9 u-row kana. Shift down the kana chart to build every tense — and learn the 4 sound groups for <strong>て / た</strong>.</p>
		</div>
		<div class="table-scroll">
			<table class="v-table">
				<thead><tr><th>Dict (う)</th><th>あ-row (〜ない)</th><th>い-row (〜ます/たい)</th><th>え-row (Can do)</th><th>お-row (Let’s)</th><th>て / た Form</th><th>Example</th></tr></thead>
				<tbody>
					{#each GODAN_ROW_TABLE as r}
						<tr>
							<td><strong class="badge">{r.dict}</strong></td>
							<td><strong>{r.aRow}</strong>ない</td><td><strong>{r.iRow}</strong>ます</td><td><strong>{r.eRow}</strong>る</td><td><strong>{r.oRow}</strong>う</td>
							<td><span class="conj-end">{r.teEnding}</span> / <span class="conj-end">{r.taEnding}</span></td>
							<td>
								<button type="button" class="inline-audio" onclick={() => speakJapanese(r.exampleKana)}><strong>{showKanji ? r.exampleKanji : r.exampleKana}</strong><small>({r.exampleMeaning})</small></button>
								{#if r.note}<div class="rec-meta">{r.note}</div>{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{:else if activeTab === 'classify'}
	{#if !classifyActive}
		<section class="card panel">
			<div>
				<span class="badge badge-indigo">Drill 1 · Classification Reflex</span>
				<h2 style="margin-top:0.35rem">Godan vs Ichidan vs Irregular Drill</h2>
				<p class="panel-sub">Train instant verb-class recognition — especially sneaky <code>-iru / -eru</code> Godan traps like かえる, はいる, はしる, しる, and きる.</p>
			</div>
			<div class="cols-2">
				<div>
					<span class="stat-label">Verb Pool</span>
					<div class="chip-row" style="margin-top:0.35rem">
						<button type="button" class="chip" class:active={classifyPool === 'all'} onclick={() => (classifyPool = 'all')}>All Verbs ({VERB_LIST.length})</button>
						<button type="button" class="chip" class:active={classifyPool === 'tricky-ru'} onclick={() => (classifyPool = 'tricky-ru')}>Tricky -iru/-eru Traps Only ({VERB_LIST.filter((v) => v.group === 'ichidan' || v.isSneakyGodan).length})</button>
						<button type="button" class="chip" class:active={classifyPool === 'with-irregular'} onclick={() => (classifyPool = 'with-irregular')}>-iru/-eru + Irregulars</button>
					</div>
				</div>
				<div>
					<span class="stat-label">Round Length</span>
					<div class="chip-row" style="margin-top:0.35rem">
						{#each [10, 15, 25] as n}<button type="button" class="chip" class:active={classifyCount === n} onclick={() => (classifyCount = n)}>{n} verbs</button>{/each}
					</div>
				</div>
			</div>
			<div class="head-actions">
				<button type="button" class="btn btn-primary btn-lg" onclick={() => startClassify()}>Start Classification Drill →</button>
				<span class="rec-meta">Keyboard: 1 = Godan · 2 = Ichidan · 3 = Irregular</span>
			</div>
		</section>
	{:else if classifyCurrent}
		{@const pProof = conjugateVerb(classifyCurrent, 'polite_present')}
		{@const nProof = conjugateVerb(classifyCurrent, 'plain_neg')}
		<section class="drill-card card">
			{@render drillProgress(classifyDone, classifyTotal, classifyStreak, () => { clearTimer(); classifyActive = false; })}
			<div class="drill-body">
				<span class="badge">Classify This Verb</span>
				{@render verbPrompt(classifyCurrent)}
			</div>
			<div class="classify-grid">
				{#each [['godan', '1', 'Godan (う-verb)', 'Shifts vowel row (五段)'], ['ichidan', '2', 'Ichidan (る-verb)', 'Drops る cleanly (一段)'], ['irregular', '3', 'Irregular', 'する / くる pattern']] as const as [g, k, t, d]}
					<button type="button" class="choice-btn" class:correct={classifyFeedback !== 'none' && g === classifyCurrent.group} class:wrong={classifyFeedback === 'wrong' && classifyChoice === g}
						disabled={classifyFeedback !== 'none'} onclick={() => submitClassify(g)}>
						<span class="choice-idx mono">{k}</span><strong>{t}</strong><span class="rec-meta" style="display:block">{d}</span>
					</button>
				{/each}
			</div>
			{#if classifyFeedback !== 'none'}
				<div class="fb-banner" class:ok={classifyFeedback === 'correct'}>
					<div>
						<strong>{classifyFeedback === 'correct' ? 'Correct!' : `Actually ${groupLabel(classifyCurrent.group, classifyCurrent.isSneakyGodan)}`}</strong>
						<p>{explainClassification(classifyCurrent)}</p>
						<p class="rec-meta">Proof: <strong>{showKanji ? pProof.kanji : pProof.kana}</strong> (polite) · <strong>{showKanji ? nProof.kanji : nProof.kana}</strong> (plain neg)</p>
					</div>
					{#if classifyFeedback === 'wrong'}<button type="button" class="btn btn-primary btn-sm" onclick={advanceClassify}>Continue (Enter) →</button>{/if}
				</div>
			{/if}
		</section>
	{:else}
		<section class="card panel">
			<span class="badge badge-success" style="align-self:flex-start">Round Complete</span>
			<h2>Classification Results</h2>
			{@render drillSummaryStats(classifyFirstTry, classifyTotal, classifyBest, 'Verbs cleared')}
			{#if classifyMissed.length}
				<h3>Verbs That Tripped You Up</h3>
				<div class="record-table">
					{#each classifyMissed as m}
						<div class="rec-row">
							<div><button type="button" class="inline-audio" onclick={() => speakJapanese(m.audio)}><strong>{displayDict(m.verb)}</strong> ({m.verb.meaning}) 🔊</button><p class="rec-meta">{m.rule}</p></div>
							<span class="badge badge-primary">{m.expected}</span>
						</div>
					{/each}
				</div>
			{/if}
			<div class="head-actions">
				{#if classifyMissed.length}<button type="button" class="btn btn-primary" onclick={() => startClassify(classifyMissed.map((m) => m.verb))}>Retry Missed ({classifyMissed.length})</button>{/if}
				<button type="button" class="btn btn-primary" onclick={() => startClassify()}>New Round</button>
				<button type="button" class="btn" onclick={() => switchTab('conjugate')}>Move to Conjugation Drills →</button>
				<button type="button" class="btn btn-ghost" onclick={() => (classifyActive = false)}>Change Settings</button>
			</div>
		</section>
	{/if}
{:else}
	{#if !conjActive}
		<section class="card panel">
			<div class="panel-head">
				<div>
					<span class="badge badge-primary">Drill 2 · Active Conjugation</span>
					<h2 style="margin-top:0.35rem">Verb Conjugation Practice</h2>
					<p class="panel-sub">Pick tenses and verb groups to hammer. Type in hiragana, kanji, or romaji (built-in IME), or switch to multiple choice with trap distractors.</p>
				</div>
				{#if conjDueCount > 0}<span class="badge badge-warn">{conjDueCount} SM-2 cards due</span>{/if}
			</div>

			<div>
				<span class="stat-label">1. Quick Tense Presets</span>
				<div class="chip-row" style="margin-top:0.35rem">
					{#each PRESETS as [lbl, forms]}
						<button type="button" class="chip" class:active={sameSet(selectedForms, forms)} onclick={() => (selectedForms = [...forms])}>{lbl}</button>
					{/each}
				</div>
			</div>

			<div>
				<span class="stat-label">Custom Form Mix ({selectedForms.length} selected)</span>
				<div class="form-toggle-grid" style="margin-top:0.35rem">
					{#each DRILLABLE_FORMS as fId}
						{@const meta = VERB_FORM_MAP.get(fId)!}
						<button type="button" class="form-pill" class:selected={selectedForms.includes(fId)} onclick={() => toggleForm(fId)}>
							<strong>{meta.shortLabel}</strong><span>{meta.label.replace(/\s*\([^)]*\)/, '')}</span>
						</button>
					{/each}
				</div>
			</div>

			<div class="cols-2">
				<div>
					<span class="stat-label">2. Verb Classes</span>
					<div class="chip-row" style="margin-top:0.35rem">
						{#each [['all', 'All Verbs'], ['godan', 'Godan Only'], ['ichidan', 'Ichidan Only'], ['tricky', 'Traps & Exceptions (帰る/行く/ある/する/来る)']] as const as [p, lbl]}
							<button type="button" class="chip" class:active={conjPool === p} onclick={() => (conjPool = p)}>{lbl}</button>
						{/each}
					</div>
				</div>
				<div>
					<span class="stat-label">3. Practice Style & Session Length</span>
					<div class="chip-row" style="margin-top:0.35rem">
						<button type="button" class="chip" class:active={conjStyle === 'type'} onclick={() => (conjStyle = 'type')}>Type Answer (IME)</button>
						<button type="button" class="chip" class:active={conjStyle === 'choice'} onclick={() => (conjStyle = 'choice')}>Multiple Choice</button>
						<span class="rec-meta">|</span>
						{#each [10, 12, 20] as n}<button type="button" class="chip" class:active={conjCount === n} onclick={() => (conjCount = n)}>{n} cards</button>{/each}
					</div>
				</div>
			</div>

			<div><button type="button" class="btn btn-primary btn-lg" onclick={startConjugation}>Start Conjugation Drill ({conjCount} cards) →</button></div>
		</section>
	{:else if conjCurrent}
		{@const fm = VERB_FORM_MAP.get(conjCurrent.form)!}
		{@const disp = displayForm(conjCurrent.target)}
		<section class="drill-card card">
			{@render drillProgress(conjDone, conjTotal, conjStreak, () => { clearTimer(); conjActive = false; })}
			<div class="drill-body">
				<span class="badge badge-primary">{fm.label}</span>
				<span class="drill-sub">"{fm.englishCue(conjCurrent.verb)}"</span>
				{@render verbPrompt(conjCurrent.verb)}
				{#if conjShowHint && conjFeedback === 'none'}
					<div class="lesson-watchout" style="width:100%;text-align:left">
						<span class={`badge ${groupBadge(conjCurrent.verb.group, conjCurrent.verb.isSneakyGodan)}`}>{groupLabel(conjCurrent.verb.group, conjCurrent.verb.isSneakyGodan)}</span>
						<span style="margin-left:0.4rem">{conjCurrent.verb.group === 'ichidan' ? fm.ichidanRule : conjCurrent.verb.group === 'irregular' ? fm.irregularRule : fm.godanRule}</span>
					</div>
				{/if}
			</div>

			{#if conjStyle === 'type'}
				<form class="type-form" onsubmit={(e) => { e.preventDefault(); if (conjFeedback === 'none' && conjCurrent && conjTyped.trim()) gradeConj(checkConjugationAnswer(conjTyped, conjCurrent.target), conjTyped.trim()); else if (conjFeedback !== 'none') advanceConj(); }}>
					<KanaInput bind:this={conjInputEl} bind:value={conjTyped} bind:mode={conjImeMode} disabled={conjFeedback !== 'none'} placeholder="Type hiragana, kanji, or romaji (e.g. nomimashita → のみました)…" />
					{#if conjFeedback === 'none'}
						<button type="submit" class="btn btn-primary" disabled={!conjTyped.trim()}>Check</button>
					{/if}
				</form>
				{#if conjFeedback === 'none'}
					<div class="chip-row" style="justify-content:center">
						{#if !conjShowHint}<button type="button" class="btn btn-ghost btn-xs" onclick={() => { conjShowHint = true; conjInputEl?.focus(); }}>Hint (Class & Rule)</button>{/if}
						<button type="button" class="btn btn-ghost btn-xs" onclick={() => gradeConj(false, '(skipped)')}>Show Answer</button>
					</div>
				{/if}
			{:else if conjCurrent.choices}
				{@const exp = (conjCurrent.bakedUseKanji ?? showKanji) ? conjCurrent.target.kanji : conjCurrent.target.kana}
				<ChoiceGrid options={conjCurrent.choices} correctValue={exp} selectedValue={conjSelectedChoice} showResult={conjFeedback !== 'none'}
					onSelect={(ch) => { conjSelectedChoice = ch; gradeConj(ch === exp, ch); }} />
				{#if conjFeedback === 'none' && !conjShowHint}
					<div style="text-align:center"><button type="button" class="btn btn-ghost btn-xs" onclick={() => (conjShowHint = true)}>Need a hint? Show class & rule</button></div>
				{/if}
			{/if}

			{#if conjFeedback !== 'none'}
				<div class="fb-banner" class:ok={conjFeedback === 'correct'}>
					<div style="flex:1">
						<div class="panel-head">
							<strong>{conjFeedback === 'correct' ? 'Correct!' : 'Not quite — check the stem rule:'}</strong>
							<button type="button" class="btn btn-ghost btn-xs" onclick={() => speakJapanese(conjCurrent!.target.kana)}>🔊 Replay</button>
						</div>
						<div class="conj-jp" style="font-size:1.45rem">{disp.stem}<span class="conj-end">{disp.ending}</span>
							{#if showKanji && conjCurrent.target.kanji !== conjCurrent.target.kana}<span class="rec-meta" style="font-size:0.9rem;margin-left:0.35rem">({conjCurrent.target.kana})</span>{/if}
							<span class="mono rec-meta" style="font-size:0.85rem;margin-left:0.4rem">{conjCurrent.target.romaji}</span>
						</div>
						<p>{conjCurrent.target.ruleStep}</p>
						{#if conjCurrent.verb.specialNote}<p class="rec-meta">{conjCurrent.verb.specialNote}</p>{/if}
					</div>
					{#if conjFeedback === 'wrong'}<button type="button" class="btn btn-primary btn-sm" onclick={advanceConj}>Continue (Enter) →</button>{/if}
				</div>
			{/if}
		</section>
	{:else}
		<section class="card panel">
			<span class="badge badge-success" style="align-self:flex-start">Session Complete</span>
			<h2>Conjugation Drill Results</h2>
			{@render drillSummaryStats(conjFirstTry, conjTotal, conjBest, 'Forms mastered')}
			{#if conjMissed.length}
				<h3>Missed Conjugations — Review These</h3>
				<div class="record-table">
					{#each conjMissed as m}
						{@const fm = m.form ? VERB_FORM_MAP.get(m.form) : null}
						<div class="rec-row">
							<div>
								<button type="button" class="inline-audio" onclick={() => speakJapanese(m.audio)}>
									<strong>{displayDict(m.verb)}</strong>{#if fm} → <span class="badge">{fm.shortLabel}</span>{/if} = <strong class="conj-end">{m.expected}</strong> 🔊
								</button>
								<p class="rec-meta">{m.rule}{#if m.userInput && m.userInput !== '(skipped)'} · You entered: <code>{m.userInput}</code>{/if}</p>
							</div>
						</div>
					{/each}
				</div>
			{/if}
			<div class="head-actions">
				{#if conjMissed.length}<button type="button" class="btn btn-primary" onclick={() => launchConj(shuffle(conjMissed.filter((m): m is MissedRecord & { form: VerbFormId } => Boolean(m.form)).map((m) => buildCard(m.verb, m.form))))}>Retry Missed Only ({conjMissed.length})</button>{/if}
				<button type="button" class="btn btn-primary" onclick={startConjugation}>New Round ({conjCount} cards)</button>
				<button type="button" class="btn" onclick={() => (conjActive = false)}>Change Tenses / Settings</button>
				<button type="button" class="btn btn-ghost" onclick={() => switchTab('guide')}>Back to Reference Matrix</button>
			</div>
		</section>
	{/if}
{/if}

<style>
	.rules-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.95rem; margin-bottom: 1.25rem; }
	.rule-card { padding: 1.1rem 1.15rem; display: flex; flex-direction: column; gap: 0.5rem; font-size: 0.86rem; }
	.rule-card h3 { font-size: 1rem; }
	.rule-card p { color: var(--text-secondary); flex: 1; }
	.mini-formula { background: var(--surface-alt); padding: 0.5rem 0.68rem; border-radius: var(--radius-sm); border: 1px solid var(--border); line-height: 1.6; }
	.mini-formula b { color: var(--primary); }
	.mini-formula .dim { color: var(--text-muted); text-decoration: line-through; }
	.workbench { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 1.1rem; align-items: start; }
	.picker { padding: 1rem; display: flex; flex-direction: column; gap: 0.65rem; max-height: 760px; }
	.v-search { width: 100%; padding: 0.45rem 0.7rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface-alt); color: var(--text); font-size: 0.86rem; }
	.verb-list { overflow-y: auto; display: flex; flex-direction: column; gap: 0.35rem; padding-right: 0.2rem; }
	.verb-row { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; padding: 0.5rem 0.68rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface-alt); text-align: left; color: var(--text); font-size: 0.86rem; }
	.verb-row:hover, .verb-row.selected { border-color: var(--primary); }
	.verb-row.selected { background: var(--primary-soft); }
	.big-verb { font-size: 1.75rem; font-weight: 700; }
	.conj-btn { width: 100%; text-align: left; padding: 0.5rem 0.65rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface-alt); color: var(--text); display: flex; flex-direction: column; gap: 0.12rem; }
	.conj-btn:hover { border-color: var(--primary); }
	.conj-jp { font-size: 1.12rem; font-weight: 600; }
	.conj-end { color: var(--primary); font-weight: 700; }
	.conj-rule { font-size: 0.72rem; color: var(--text-secondary); }
	.extra-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.65rem; }
	.extra-card.muted { opacity: 0.55; }
	.classify-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.65rem; }
	.form-toggle-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(155px, 1fr)); gap: 0.45rem; }
	.form-pill { text-align: left; padding: 0.5rem 0.68rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface-alt); color: var(--text); display: flex; flex-direction: column; font-size: 0.82rem; }
	.form-pill span { font-size: 0.72rem; color: var(--text-secondary); }
	.form-pill.selected { border-color: var(--primary); background: var(--primary-soft); }
	@media (max-width: 960px) { .rules-grid, .workbench, .extra-grid, .classify-grid { grid-template-columns: 1fr; } .picker { max-height: 360px; } }
</style>
