<script lang="ts">
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { page } from '$app/stores';
	import { KANJI_GROUPS, KANJI_LIST, type KanjiCompound, type KanjiItem } from '$lib/data/kanji';
	import { pickSafeMeaningDistractors } from '$lib/data/vocab';
	import { SRSDeck } from '$lib/srs';
	import { speakJapanese } from '$lib/audio';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import { loadMasteryMap, loadMistakeLog, logMistake, recordAttempt, setManualStatus, type MasteryMap } from '$lib/masteryStore';
	import { createDefaultPathProgress, getUnlockedKanjiSet, KANJI_MASTERY_MIN_REPS, loadPathProgress, type PathProgress } from '$lib/pathStore';
	import { shuffle } from '$lib/utils';
	import ChoiceGrid from '$lib/components/ChoiceGrid.svelte';

	type DrillType = 'meaning' | 'reading';
	type GuidedStage = 'learn' | 'meaning' | 'compounds' | 'done';

	interface GuidedCompoundCard {
		kanji: KanjiItem;
		compound: KanjiCompound;
		reading: string;
		choices: string[];
	}

	let viewMode = $state<'explore' | 'guided' | 'drill'>('explore');
	let selectedGroup = $state<KanjiItem['group'] | 'all'>('all');
	let selectedJlpt = $state<'all' | 'N5' | 'N4'>('all');
	let activeKanji = $state<KanjiItem>(KANJI_LIST[0]);

	let deck = $state<SRSDeck | null>(null);
	let mastery = $state<MasteryMap>({});
	let pathProgress = $state<PathProgress>(createDefaultPathProgress());
	let deckTick = $state(0);

	// Standard SRS drill state
	let drillType = $state<DrillType>('meaning');
	let queue = $state<KanjiItem[]>([]);
	let current = $state<KanjiItem | null>(null);
	let choices = $state<string[]>([]);
	let selectedChoice = $state<string | null>(null);
	let feedback = $state<'none' | 'correct' | 'wrong'>('none');
	let showDrillHint = $state(false);
	let sessionTotal = $state(0);
	let sessionCorrect = $state(0);

	// 4-Stage Guided Lesson (5 kanji at a time)
	let guidedBatch = $state<KanjiItem[]>([]);
	let guidedStage = $state<GuidedStage>('learn');
	let learnIdx = $state(0);
	let guidedMeaningQueue = $state<KanjiItem[]>([]);
	let guidedCurrent = $state<KanjiItem | null>(null);
	let guidedChoices = $state<string[]>([]);
	let guidedCompoundQueue = $state<GuidedCompoundCard[]>([]);
	let guidedCompoundCurrent = $state<GuidedCompoundCard | null>(null);
	let guidedSelected = $state<string | null>(null);
	let guidedFeedback = $state<'none' | 'correct' | 'wrong'>('none');
	let guidedHintOpen = $state(false);
	let guidedStageDone = $state(0);
	let guidedStageTotal = $state(0);
	let guidedMissedChars = $state<string[]>([]);

	onMount(() => {
		const qJlpt = $page.url.searchParams.get('jlpt')?.toUpperCase();
		if (qJlpt === 'N5' || qJlpt === 'N4') selectedJlpt = qJlpt;
		const qGroup = $page.url.searchParams.get('group');
		if (qGroup && KANJI_GROUPS.some((g) => g.id === qGroup)) selectedGroup = qGroup as KanjiItem['group'];
		const first = KANJI_LIST.find((k) => (selectedGroup === 'all' || k.group === selectedGroup) && (selectedJlpt === 'all' || k.jlpt === selectedJlpt));
		if (first) activeKanji = first;

		const refreshMastery = () => {
			mastery = loadMasteryMap();
			pathProgress = loadPathProgress();
			deck?.reload();
			deckTick += 1;
		};
		refreshMastery();
		window.addEventListener(SYNC_UPDATED_EVENT, refreshMastery);
		return () => window.removeEventListener(SYNC_UPDATED_EVENT, refreshMastery);
	});

	let masteredKanji = $derived.by(() => {
		void deckTick;
		return getUnlockedKanjiSet(pathProgress, mastery);
	});

	let filteredKanji = $derived(
		KANJI_LIST.filter((k) => (selectedGroup === 'all' || k.group === selectedGroup) && (selectedJlpt === 'all' || k.jlpt === selectedJlpt))
	);

	let unmasteredCount = $derived(filteredKanji.filter((k) => !masteredKanji.has(k.char)).length);

	const kanjiReps = (k: KanjiItem): number => {
		void deckTick;
		const pReps = pathProgress.srsCards[`kanji:${k.char}`]?.repetitions ?? 0;
		const m1 = mastery[`kanji:${k.char}`]?.repetitions ?? 0;
		const m2 = mastery[`kanji:kanji:${k.char}`]?.repetitions ?? 0;
		return Math.max(pReps, m1, m2);
	};

	const spokenReading = (k: KanjiItem) =>
		k.kunyomi[0]?.replace(/[()（）]/g, '') || k.onyomi[0] || k.compounds[0]?.word || k.char;

	const answerLabel = (item: KanjiItem, type: DrillType) =>
		type === 'meaning' ? item.meaning : ([...item.kunyomi.slice(0, 1), ...item.onyomi.slice(0, 1)].join(' / ') || item.meaning);

	const cleanCompoundReading = (c: KanjiCompound) => c.reading.split('/')[0].trim();

	// ── Guided Lesson (5 kanji: Breakdown → Meaning → Compounds → Complete) ──
	function startGuidedLesson(anchorKanji?: KanjiItem) {
		const pool = filteredKanji.length ? filteredKanji : KANJI_LIST;
		const unmastered = pool.filter((k) => !masteredKanji.has(k.char));
		let batch: KanjiItem[] = [];
		if (anchorKanji) {
			batch.push(anchorKanji);
			for (const k of unmastered) {
				if (batch.length >= 5) break;
				if (k.id !== anchorKanji.id) batch.push(k);
			}
			for (const k of pool) {
				if (batch.length >= 5) break;
				if (!batch.some((b) => b.id === k.id)) batch.push(k);
			}
		} else {
			batch = (unmastered.length ? unmastered : shuffle(pool)).slice(0, 5);
		}
		guidedBatch = batch;
		guidedStage = 'learn';
		learnIdx = 0;
		guidedMissedChars = [];
		guidedHintOpen = false;
		viewMode = 'guided';
	}

	function startGuidedMeaningStage() {
		guidedStage = 'meaning';
		guidedMeaningQueue = shuffle([...guidedBatch]);
		guidedStageTotal = guidedMeaningQueue.length;
		guidedStageDone = 0;
		loadNextGuidedMeaning();
	}

	function loadNextGuidedMeaning() {
		if (!guidedMeaningQueue.length) {
			guidedCurrent = null;
			startGuidedCompoundStage();
			return;
		}
		const item = guidedMeaningQueue[0];
		guidedCurrent = item;
		guidedSelected = null;
		guidedFeedback = 'none';
		guidedHintOpen = false;
		const distractors = pickSafeMeaningDistractors(
			item.meaning,
			KANJI_LIST.filter((k) => k.id !== item.id).map((k) => k.meaning),
			3
		);
		guidedChoices = shuffle([item.meaning, ...distractors]);
	}

	function pickGuidedMeaning(choice: string) {
		if (!guidedCurrent || guidedFeedback !== 'none') return;
		guidedSelected = choice;
		const ok = choice === guidedCurrent.meaning && !guidedHintOpen;
		const rawCorrect = choice === guidedCurrent.meaning;
		guidedFeedback = rawCorrect ? 'correct' : 'wrong';
		speakJapanese(spokenReading(guidedCurrent));
		if (!ok) {
			if (!guidedMissedChars.includes(guidedCurrent.char)) guidedMissedChars = [...guidedMissedChars, guidedCurrent.char];
			if (!rawCorrect) {
				logMistake(loadMistakeLog(), {
					key: `kanji:${guidedCurrent.char}`, label: guidedCurrent.char, expected: guidedCurrent.meaning,
					category: 'kanji', wrongInput: choice, audioText: spokenReading(guidedCurrent)
				});
			}
		} else {
			guidedStageDone += 1;
		}
	}

	function nextGuidedMeaning() {
		if (!guidedCurrent) return;
		const rest = guidedMeaningQueue.slice(1);
		if (guidedFeedback === 'wrong' || guidedHintOpen) {
			rest.splice(Math.min(2, rest.length), 0, guidedCurrent);
		}
		guidedMeaningQueue = rest;
		loadNextGuidedMeaning();
	}

	function startGuidedCompoundStage() {
		const allReadings = [...new Set(KANJI_LIST.flatMap((k) => k.compounds.map(cleanCompoundReading)).filter(Boolean))];
		const cards: GuidedCompoundCard[] = shuffle([...guidedBatch])
			.filter((k) => k.compounds.length > 0)
			.map((k) => {
				const compound = k.compounds[0];
				const reading = cleanCompoundReading(compound);
				const distractors = shuffle(allReadings.filter((r) => r !== reading)).slice(0, 3);
				return { kanji: k, compound, reading, choices: shuffle([reading, ...distractors]) };
			});
		if (!cards.length) {
			finishGuidedLesson();
			return;
		}
		guidedStage = 'compounds';
		guidedCompoundQueue = cards;
		guidedStageTotal = cards.length;
		guidedStageDone = 0;
		loadNextGuidedCompound();
	}

	function loadNextGuidedCompound() {
		if (!guidedCompoundQueue.length) {
			guidedCompoundCurrent = null;
			finishGuidedLesson();
			return;
		}
		guidedCompoundCurrent = guidedCompoundQueue[0];
		guidedSelected = null;
		guidedFeedback = 'none';
		guidedHintOpen = false;
	}

	function pickGuidedCompound(choice: string) {
		if (!guidedCompoundCurrent || guidedFeedback !== 'none') return;
		guidedSelected = choice;
		const rawCorrect = choice === guidedCompoundCurrent.reading;
		const ok = rawCorrect && !guidedHintOpen;
		guidedFeedback = rawCorrect ? 'correct' : 'wrong';
		speakJapanese(guidedCompoundCurrent.compound.word);
		if (!ok) {
			const ch = guidedCompoundCurrent.kanji.char;
			if (!guidedMissedChars.includes(ch)) guidedMissedChars = [...guidedMissedChars, ch];
			if (!rawCorrect) {
				logMistake(loadMistakeLog(), {
					key: `kanji:${ch}`, label: guidedCompoundCurrent.compound.word,
					expected: `${guidedCompoundCurrent.reading} (${guidedCompoundCurrent.compound.meaning})`,
					category: 'kanji', wrongInput: choice, audioText: guidedCompoundCurrent.compound.word
				});
			}
		} else {
			guidedStageDone += 1;
		}
	}

	function nextGuidedCompound() {
		if (!guidedCompoundCurrent) return;
		const rest = guidedCompoundQueue.slice(1);
		if (guidedFeedback === 'wrong' || guidedHintOpen) {
			rest.splice(Math.min(2, rest.length), 0, guidedCompoundCurrent);
		}
		guidedCompoundQueue = rest;
		loadNextGuidedCompound();
	}

	function finishGuidedLesson() {
		const mDeck = new SRSDeck('kanji:meaning');
		const rDeck = new SRSDeck('kanji:reading');
		let nextMastery = loadMasteryMap();
		for (const k of guidedBatch) {
			const clean = !guidedMissedChars.includes(k.char);
			mDeck.review(k.id, clean ? 5 : 3);
			rDeck.review(k.id, clean ? 5 : 3);
			nextMastery = recordAttempt(nextMastery, `kanji:${k.char}`, true);
		}
		mastery = nextMastery;
		deckTick += 1;
		guidedStage = 'done';
	}

	// ── Standard SRS Drills ──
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
		current = item; selectedChoice = null; feedback = 'none'; showDrillHint = false;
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
		const rawOk = choice === correct;
		const ok = rawOk && !showDrillHint;
		feedback = rawOk ? 'correct' : 'wrong';
		sessionTotal += 1;
		const spoken = spokenReading(current);
		speakJapanese(spoken);
		deck?.review(current.id, ok ? 5 : 1);
		mastery = recordAttempt(loadMasteryMap(), `kanji:${current.char}`, ok);
		deckTick += 1;
		if (ok) sessionCorrect += 1;
		else if (!rawOk) logMistake(loadMistakeLog(), { key: `kanji:${current.char}`, label: current.char, expected: correct, category: 'kanji', wrongInput: choice, audioText: spoken });
	}

	function nextCard() {
		if (!current) return;
		const rest = queue.slice(1);
		if (feedback === 'wrong' || showDrillHint) rest.splice(Math.min(2, rest.length), 0, current);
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
		<p class="page-desc">Learn 5 kanji at a time with radical breakdowns, visual mnemonics, and real compound words — once a kanji reaches {KANJI_MASTERY_MIN_REPS} clean reps, it automatically replaces kana across all lessons.</p>
	</div>
	<div class="head-actions">
		<button type="button" class="btn" class:btn-primary={viewMode === 'guided'} onclick={() => startGuidedLesson()}>
			Guided Lesson (Learn 5){unmasteredCount > 0 ? ` · ${unmasteredCount} left` : ''}
		</button>
		<button type="button" class="btn" class:btn-primary={viewMode === 'explore'} onclick={() => (viewMode = 'explore')}>Radical Explorer</button>
		<button type="button" class="btn" class:btn-primary={viewMode === 'drill' && drillType === 'meaning'} onclick={() => startDrill('meaning')}>SRS: Meanings</button>
		<button type="button" class="btn" class:btn-primary={viewMode === 'drill' && drillType === 'reading'} onclick={() => startDrill('reading')}>SRS: Readings</button>
		<a href={`${base}/exam?id=quizlet:kanji:${selectedJlpt === 'N4' ? 'N4' : 'N5'}:${selectedGroup === 'all' ? 'nature-elements' : selectedGroup}`} class="btn btn-ghost">Kanji Quizlet →</a>
	</div>
</div>

{#if viewMode !== 'guided'}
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
{/if}

{#if viewMode === 'explore'}
	<div class="explorer-layout">
		<div class="kanji-grid card">
			{#each filteredKanji as item (item.id)}
				{@const isMastered = masteredKanji.has(item.char)}
				<button type="button" class="kanji-tile" class:selected={activeKanji.id === item.id} class:mastered={isMastered} onclick={() => (activeKanji = item)}>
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
						{#if masteredKanji.has(activeKanji.char)}
							<span class="badge badge-success">Mastered · Replaces Kana</span>
						{:else}
							<span class="badge">{kanjiReps(activeKanji)}/{KANJI_MASTERY_MIN_REPS} reps</span>
						{/if}
					</div>
					<h2 class="k-meaning">{activeKanji.meaning}</h2>
					<p class="panel-sub">Radical: <strong class="jp-serif">{activeKanji.radical}</strong> ({activeKanji.radicalMeaning})</p>
				</div>
			</div>
			<div class="readings-grid">
				<div class="info-box"><span class="stat-label">Onyomi (音読み · Compounds)</span><strong>{activeKanji.onyomi.join('・') || '—'}</strong></div>
				<div class="info-box"><span class="stat-label">Kunyomi (訓読み · Native)</span><strong>{activeKanji.kunyomi.join('・') || '—'}</strong></div>
			</div>
			<div class="info-box"><span class="stat-label">Visual Story & Decomposition</span><p>{activeKanji.mnemonic}</p></div>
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
				<button type="button" class="btn btn-primary" style="flex:1" onclick={() => startGuidedLesson(activeKanji)}>Guided Lesson with 「{activeKanji.char}」 →</button>
				<button
					type="button"
					class="btn"
					onclick={() => {
						mastery = setManualStatus(loadMasteryMap(), `kanji:${activeKanji.char}`, masteredKanji.has(activeKanji.char) ? 'flagged' : 'known');
						deckTick += 1;
					}}
				>
					{masteredKanji.has(activeKanji.char) ? 'Mastered ✓' : 'Mark Known'}
				</button>
			</div>
			<div class="head-actions">
				<button type="button" class="btn btn-ghost btn-sm" onclick={() => speakJapanese(activeKanji.compounds[0]?.word ?? activeKanji.char)}>🔊 Pronounce</button>
				<a href={tutorUrl(activeKanji)} class="btn btn-ghost btn-sm" style="flex:1">Drill in Socratic Tutor →</a>
			</div>
		</aside>
	</div>
{:else if viewMode === 'guided'}
	<div class="session-topbar">
		<button type="button" class="btn btn-ghost btn-sm" onclick={() => (viewMode = 'explore')}>← Exit Guided Lesson</button>
		<div class="stepper">
			<span class="step-pill" class:active={guidedStage === 'learn'} class:done={guidedStage !== 'learn'}>1. Breakdown ({guidedBatch.length})</span>
			<span class="step-sep">›</span>
			<span class="step-pill" class:active={guidedStage === 'meaning'} class:done={guidedStage === 'compounds' || guidedStage === 'done'}>2. Meanings</span>
			<span class="step-sep">›</span>
			<span class="step-pill" class:active={guidedStage === 'compounds'} class:done={guidedStage === 'done'}>3. Real Words</span>
		</div>
		<span class="mono rec-meta">{guidedBatch.map((k) => k.char).join(' ')}</span>
	</div>

	{#if guidedStage === 'learn' && guidedBatch[learnIdx]}
		{@const k = guidedBatch[learnIdx]}
		<section class="guided-card card">
			<div class="drill-head">
				<span class="badge badge-primary">Step 1 of 3 · Learn Breakdown ({learnIdx + 1} / {guidedBatch.length})</span>
				<span class="mono rec-meta">JLPT {k.jlpt} · {k.strokes} strokes</span>
			</div>
			<div class="progress-bar"><div class="progress-fill" style={`width: ${Math.round(((learnIdx + 1) / guidedBatch.length) * 100)}%`}></div></div>

			<div class="guided-hero">
				<div class="guided-char jp-serif">{k.char}</div>
				<div class="guided-meta">
					<h2 class="k-meaning" style="font-size:1.55rem">{k.meaning}</h2>
					<div class="chip-row" style="margin-top:0.3rem">
						<span class="badge badge-indigo">Radical: <strong class="jp-serif" style="margin-left:0.2rem">{k.radical}</strong> ({k.radicalMeaning})</span>
						<button type="button" class="btn btn-ghost btn-xs" onclick={() => speakJapanese(spokenReading(k))}>🔊 Hear Reading</button>
					</div>
				</div>
			</div>

			<div class="story-box">
				<span class="stat-label">Why It Looks Like This (Visual Story)</span>
				<p>{k.mnemonic}</p>
			</div>

			<div class="readings-grid">
				<div class="info-box">
					<span class="stat-label">Onyomi (音読み · used in compounds)</span>
					<strong>{k.onyomi.join('・') || '—'}</strong>
				</div>
				<div class="info-box">
					<span class="stat-label">Kunyomi (訓読み · standalone / verb stem)</span>
					<strong>{k.kunyomi.join('・') || '—'}</strong>
				</div>
			</div>

			{#if k.compounds.length}
				<div>
					<span class="stat-label">See It In Real Words (click to listen)</span>
					<div class="record-table" style="margin-top:0.35rem">
						{#each k.compounds as comp}
							<button type="button" class="compound-row" onclick={() => speakJapanese(comp.word)}>
								<strong class="jp-serif">{comp.word}</strong>
								<span class="bad-c">{comp.reading}</span>
								<span class="comp-mean">{comp.meaning}</span>
								<span>🔊</span>
							</button>
						{/each}
					</div>
				</div>
			{/if}

			<div class="panel-head" style="margin-top:0.25rem">
				<button type="button" class="btn btn-ghost" disabled={learnIdx === 0} onclick={() => (learnIdx -= 1)}>← Previous</button>
				{#if learnIdx < guidedBatch.length - 1}
					<button type="button" class="btn btn-primary btn-lg" onclick={() => (learnIdx += 1)}>Next Kanji ({learnIdx + 2}/{guidedBatch.length}) →</button>
				{:else}
					<button type="button" class="btn btn-primary btn-lg" onclick={startGuidedMeaningStage}>Start Practice: Step 2 (Meanings) →</button>
				{/if}
			</div>
		</section>
	{:else if guidedStage === 'meaning' && guidedCurrent}
		<section class="drill-card card">
			<div class="drill-head">
				<span class="badge badge-indigo">Step 2 of 3 · Meaning Recognition</span>
				<span class="mono rec-meta">{guidedStageDone} / {guidedStageTotal}</span>
			</div>
			<div class="progress-bar"><div class="progress-fill" style={`width: ${Math.round((guidedStageDone / Math.max(1, guidedStageTotal)) * 100)}%`}></div></div>
			<div class="drill-body">
				<div class="drill-prompt jp-serif">{guidedCurrent.char}</div>
				{#if guidedHintOpen}
					<div class="hint-pill">
						<strong>Radical {guidedCurrent.radical} ({guidedCurrent.radicalMeaning}):</strong> {guidedCurrent.mnemonic}
					</div>
				{:else if guidedFeedback === 'none'}
					<button type="button" class="btn btn-ghost btn-xs" onclick={() => (guidedHintOpen = true)}>💡 Hint: Radical & Visual Story</button>
				{/if}
			</div>
			<ChoiceGrid options={guidedChoices} correctValue={guidedCurrent.meaning} selectedValue={guidedSelected} showResult={guidedFeedback !== 'none'} numbered={false} onSelect={pickGuidedMeaning} />
			{#if guidedFeedback !== 'none'}
				<div class="fb-banner" class:ok={guidedFeedback === 'correct' && !guidedHintOpen}>
					<div>
						<p><strong>{guidedFeedback === 'correct' ? (guidedHintOpen ? 'Right (with hint — will re-test cleanly).' : 'Correct!') : 'Not quite — re-queued.'}</strong> {guidedCurrent.char} = <strong>{guidedCurrent.meaning}</strong> · Radical <strong>{guidedCurrent.radical}</strong> ({guidedCurrent.radicalMeaning})</p>
						<p class="rec-meta" style="margin-top:0.2rem">{guidedCurrent.mnemonic}{#if guidedCurrent.compounds[0]} · e.g. <strong>{guidedCurrent.compounds[0].word}</strong> ({guidedCurrent.compounds[0].reading}){/if}</p>
					</div>
					<button type="button" class="btn btn-primary btn-sm" onclick={nextGuidedMeaning}>Next →</button>
				</div>
			{/if}
		</section>
	{:else if guidedStage === 'compounds' && guidedCompoundCurrent}
		<section class="drill-card card">
			<div class="drill-head">
				<span class="badge badge-primary">Step 3 of 3 · Read It In a Real Word</span>
				<span class="mono rec-meta">{guidedStageDone} / {guidedStageTotal}</span>
			</div>
			<div class="progress-bar"><div class="progress-fill" style={`width: ${Math.round((guidedStageDone / Math.max(1, guidedStageTotal)) * 100)}%`}></div></div>
			<div class="drill-body">
				<span class="rec-meta">How do you read this word?</span>
				<div class="drill-prompt jp-serif">{guidedCompoundCurrent.compound.word}</div>
				<p class="drill-sub">Meaning: <strong>{guidedCompoundCurrent.compound.meaning}</strong></p>
				{#if guidedHintOpen}
					<div class="hint-pill">
						<strong>{guidedCompoundCurrent.kanji.char} ({guidedCompoundCurrent.kanji.meaning}):</strong>
						On: {guidedCompoundCurrent.kanji.onyomi.join('・') || '—'} · Kun: {guidedCompoundCurrent.kanji.kunyomi.join('・') || '—'}
					</div>
				{:else if guidedFeedback === 'none'}
					<button type="button" class="btn btn-ghost btn-xs" onclick={() => (guidedHintOpen = true)}>💡 Hint: Kanji Readings</button>
				{/if}
			</div>
			<ChoiceGrid options={guidedCompoundCurrent.choices} correctValue={guidedCompoundCurrent.reading} selectedValue={guidedSelected} showResult={guidedFeedback !== 'none'} numbered={false} onSelect={pickGuidedCompound} />
			{#if guidedFeedback !== 'none'}
				<div class="fb-banner" class:ok={guidedFeedback === 'correct' && !guidedHintOpen}>
					<div>
						<p><strong>{guidedFeedback === 'correct' ? (guidedHintOpen ? 'Right (with hint — will re-test).' : 'Correct!') : 'Not quite — re-queued.'}</strong> <strong class="jp-serif">{guidedCompoundCurrent.compound.word}</strong> = <strong>{guidedCompoundCurrent.reading}</strong> ({guidedCompoundCurrent.compound.meaning})</p>
					</div>
					<div class="head-actions">
						<button type="button" class="btn btn-sm" onclick={() => speakJapanese(guidedCompoundCurrent?.compound.word ?? '')}>🔊 Listen</button>
						<button type="button" class="btn btn-primary btn-sm" onclick={nextGuidedCompound}>Next →</button>
					</div>
				</div>
			{/if}
		</section>
	{:else if guidedStage === 'done'}
		<section class="panel card" style="max-width:740px;margin:0 auto">
			<span class="badge badge-success" style="align-self:flex-start">Guided Kanji Lesson Complete</span>
			<h2>You practiced {guidedBatch.length} kanji across breakdowns, meanings & real words</h2>
			<p class="panel-sub">Each kanji recorded an SM-2 repetition. Once a kanji reaches <strong>{KANJI_MASTERY_MIN_REPS} clean reps</strong>, it automatically replaces kana across your Path, Vocab, Verbs, and AI tutors.</p>
			<div class="record-table">
				{#each guidedBatch as k}
					{@const m = masteredKanji.has(k.char)}
					<div class="rec-row">
						<strong class="jp-serif" style="font-size:1.45rem;min-width:2.2rem;text-align:center">{k.char}</strong>
						<div style="flex:1">
							<strong>{k.meaning}</strong>
							<span class="rec-meta" style="margin-left:0.4rem">Radical {k.radical} ({k.radicalMeaning})</span>
						</div>
						<span class="badge" class:badge-success={m}>{m ? 'Mastered · Replaces Kana ✓' : `${kanjiReps(k)}/${KANJI_MASTERY_MIN_REPS} reps`}</span>
					</div>
				{/each}
			</div>
			<div class="head-actions">
				{#if guidedBatch[0]}
					<a href={`${base}/exam?id=quizlet:kanji:${guidedBatch[0].jlpt}:${guidedBatch[0].group}`} class="btn btn-primary">Take Graded Kanji Quizlet →</a>
				{/if}
				<button type="button" class="btn" onclick={() => startGuidedLesson()}>Learn Next 5 Kanji →</button>
				<button type="button" class="btn btn-ghost" onclick={() => (viewMode = 'explore')}>Back to Explorer</button>
			</div>
		</section>
	{/if}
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
				{#if showDrillHint}
					<div class="hint-pill"><strong>Visual Story:</strong> {current.mnemonic}</div>
				{:else if feedback === 'none'}
					<button type="button" class="btn btn-ghost btn-xs" onclick={() => (showDrillHint = true)}>💡 Show Visual Story Hint</button>
				{/if}
			</div>
			<ChoiceGrid options={choices} correctValue={answerLabel(current, drillType)} selectedValue={selectedChoice} showResult={feedback !== 'none'} numbered={false} onSelect={pickChoice} />
			{#if feedback !== 'none'}
				<div class="fb-banner" class:ok={feedback === 'correct' && !showDrillHint}>
					<div>
						<p><strong>{feedback === 'correct' ? (showDrillHint ? 'Right (with hint — re-queued).' : 'Correct!') : 'Not quite.'}</strong> {current.char} — {current.meaning} ({current.mnemonic})</p>
						{#if current.compounds[0]}
							<p class="rec-meta" style="margin-top:0.18rem">Word: <strong>{current.compounds[0].word}</strong> ({current.compounds[0].reading}) — {current.compounds[0].meaning}</p>
						{/if}
					</div>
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
	.kanji-tile.mastered { border-color: color-mix(in srgb, var(--success) 60%, var(--border)); background: color-mix(in srgb, var(--success-soft) 45%, var(--surface-alt)); }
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
	.guided-card { max-width: 720px; margin: 0 auto; padding: 1.35rem 1.5rem; display: flex; flex-direction: column; gap: 1rem; }
	.guided-hero { display: flex; align-items: center; gap: 1.25rem; flex-wrap: wrap; }
	.guided-char { width: 6.2rem; height: 6.2rem; border-radius: var(--radius); background: var(--surface-alt); border: 1.5px solid var(--border-strong); display: flex; align-items: center; justify-content: center; font-size: 3.8rem; flex-shrink: 0; }
	.guided-meta { flex: 1; min-width: 200px; }
	.story-box { padding: 0.85rem 1rem; border-radius: var(--radius-sm); background: color-mix(in srgb, var(--indigo-soft) 55%, var(--surface)); border: 1px solid color-mix(in srgb, var(--indigo) 35%, var(--border)); display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.92rem; line-height: 1.5; }
	.hint-pill { max-width: 48ch; padding: 0.55rem 0.85rem; border-radius: var(--radius-sm); background: var(--surface-alt); border: 1px solid var(--border-strong); font-size: 0.84rem; color: var(--text); line-height: 1.45; }
	@media (max-width: 860px) { .explorer-layout { grid-template-columns: 1fr; } .inspector { position: static; } }
</style>
