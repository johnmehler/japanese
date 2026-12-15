<script lang="ts">
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { n4Vocab, n5Vocab, isReadingCorrect, type VocabItem } from '$lib/data/vocab';
	import {
		countByStatus,
		getRecord,
		isDueForSrs,
		isWeakOrFlagged,
		loadMasteryMap,
		loadMistakeLog,
		logMistake,
		recordAttempt,
		setManualStatus,
		weaknessScore,
		type MasteryMap
	} from '$lib/masteryStore';
	import { speakJapanese } from '$lib/audio';
	import KanaInput from '$lib/components/KanaInput.svelte';
	import type { InputMode } from '$lib/kanaIme';

	type Level = 'n5' | 'n4';
	type Mode = 'browse' | 'grind';
	type GrindMode = 'weak' | 'unmastered' | 'endless';
	type ListFilter = 'all' | 'weak' | 'known' | 'unseen';
	type QuizFormat = 'meaning' | 'reading' | 'mixed';

	interface TestQuestion {
		item: VocabItem;
		type: 'meaning' | 'reading';
		choices?: string[];
	}

	let mastery = $state<MasteryMap>({});
	let selectedLevel = $state<Level>('n5');
	let selectedUnit = $state<number | 'all'>(1);
	let listFilter = $state<ListFilter>('all');
	let search = $state('');
	let showKanji = $state(false);
	let showManual = $state(false);
	let mode = $state<Mode>('browse');
	let grindMode = $state<GrindMode>('weak');
	let quizFormat = $state<QuizFormat>('meaning');
	let activeLessonLabel = $state('');

	// Grind state
	let queue = $state<TestQuestion[]>([]);
	let sessionHits = $state<Record<string, number>>({});
	let current = $state<TestQuestion | null>(null);
	let input = $state('');
	let feedback = $state<'none' | 'correct' | 'wrong'>('none');
	let selectedChoice = $state<string | null>(null);
	let testTotal = $state(0);
	let testCorrect = $state(0);
	let inputMode = $state<InputMode>('hiragana');
	let inputEl = $state<KanaInput | null>(null);

	onMount(() => {
		mastery = loadMasteryMap();
	});

	function vocabKey(id: string): string {
		return `vocab:${id}`;
	}

	let levelVocab = $derived(selectedLevel === 'n4' ? n4Vocab : n5Vocab);
	let maxUnit = $derived(Math.max(1, ...levelVocab.map((v) => v.unit)));
	let unitNumbers = $derived(Array.from({ length: maxUnit }, (_, i) => i + 1));

	let unitVocab = $derived(
		selectedUnit === 'all' ? levelVocab : levelVocab.filter((v) => v.unit === selectedUnit)
	);

	let counts = $derived(countByStatus(mastery, unitVocab.map((v) => vocabKey(v.id))));

	let filteredVocab = $derived(
		unitVocab.filter((v) => {
			const rec = getRecord(mastery, vocabKey(v.id));
			if (listFilter === 'weak' && !isWeakOrFlagged(rec)) return false;
			if (listFilter === 'known' && rec.status !== 'known') return false;
			if (listFilter === 'unseen' && rec.status !== 'unseen' && rec.status !== 'learning')
				return false;

			if (!search.trim()) return true;
			const q = search.trim().toLowerCase();
			return (
				v.word.toLowerCase().includes(q) ||
				v.kana.toLowerCase().includes(q) ||
				v.romaji.toLowerCase().includes(q) ||
				v.meaning.toLowerCase().includes(q)
			);
		})
	);

	function shuffle<T>(arr: T[]): T[] {
		const copy = [...arr];
		for (let i = copy.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[copy[i], copy[j]] = [copy[j], copy[i]];
		}
		return copy;
	}

	function displayPrompt(item: VocabItem): string {
		return showKanji ? item.word : item.kana || item.word;
	}

	function toggleStatus(id: string, status: 'known' | 'flagged') {
		mastery = setManualStatus(mastery, vocabKey(id), status);
	}

	function makeQuestion(item: VocabItem): TestQuestion {
		const type: 'meaning' | 'reading' =
			quizFormat === 'mixed'
				? Math.random() < 0.65
					? 'meaning'
					: 'reading'
				: quizFormat;
		if (type === 'meaning') {
			const distractors = shuffle(
				levelVocab.filter((v) => v.id !== item.id).map((v) => v.meaning)
			)
				.filter((m, idx, arr) => m !== item.meaning && arr.indexOf(m) === idx)
				.slice(0, 3);
			return { item, type, choices: shuffle([item.meaning, ...distractors]) };
		}
		return { item, type };
	}

	function pickWeightedNext(pool: VocabItem[], avoidId?: string): VocabItem {
		const candidates = pool.length > 1 ? pool.filter((v) => v.id !== avoidId) : pool;
		const weights = candidates.map((v) => {
			const rec = getRecord(mastery, vocabKey(v.id));
			if (rec.status === 'flagged') return 7;
			if (isWeakOrFlagged(rec)) return 5;
			if (rec.status === 'unseen' || rec.status === 'learning') return 3;
			return 1;
		});
		const totalW = weights.reduce((a, b) => a + b, 0);
		let r = Math.random() * totalW;
		for (let i = 0; i < candidates.length; i++) {
			r -= weights[i];
			if (r <= 0) return candidates[i];
		}
		return candidates[0];
	}

	let nextVocabPlan = $derived.by(() => {
		const allVocab = [...n5Vocab, ...n4Vocab];
		const dueAll = allVocab.filter((v) => {
			const rec = getRecord(mastery, vocabKey(v.id));
			return isDueForSrs(rec) && !isWeakOrFlagged(rec);
		});
		const weakAll = allVocab
			.filter((v) => isWeakOrFlagged(getRecord(mastery, vocabKey(v.id))))
			.sort(
				(a, b) =>
					weaknessScore(getRecord(mastery, vocabKey(b.id))) -
					weaknessScore(getRecord(mastery, vocabKey(a.id)))
			);
		const weakPick = weakAll.slice(0, 5);
		const duePick = dueAll.slice(0, 5);
		const usedIds = new Set([...weakPick, ...duePick].map((v) => v.id));

		// Find earliest N5 (then N4) unit with unlearned words
		const frontierCandidates: { level: Level; unit: number; items: VocabItem[] }[] = [];
		for (const u of [1, 2, 3, 4, 5]) {
			frontierCandidates.push({
				level: 'n5',
				unit: u,
				items: n5Vocab.filter((v) => v.unit === u)
			});
		}
		for (const u of [1, 2, 3, 4, 5]) {
			frontierCandidates.push({
				level: 'n4',
				unit: u,
				items: n4Vocab.filter((v) => v.unit === u)
			});
		}

		const frontier =
			frontierCandidates.find((c) =>
				c.items.some((v) => getRecord(mastery, vocabKey(v.id)).status !== 'known')
			) ?? frontierCandidates[0];

		const newPick = frontier.items
			.filter((v) => !usedIds.has(v.id) && getRecord(mastery, vocabKey(v.id)).status !== 'known')
			.slice(0, 10);

		const items = [...weakPick, ...duePick, ...newPick];
		const finalItems = items.length > 0 ? items : shuffle(n5Vocab).slice(0, 12);

		const parts: string[] = [];
		if (weakPick.length > 0) parts.push(`${weakPick.length} weak`);
		if (duePick.length > 0) parts.push(`${duePick.length} due SM-2`);
		if (newPick.length > 0)
			parts.push(`${newPick.length} new (${frontier.level.toUpperCase()} Unit ${frontier.unit})`);

		return {
			level: frontier.level,
			unit: frontier.unit,
			items: finalItems,
			summary: parts.length > 0 ? parts.join(' + ') : '12-word retention review',
			weakCount: weakPick.length
		};
	});

	function startNextLesson() {
		const plan = nextVocabPlan;
		selectedLevel = plan.level;
		selectedUnit = plan.unit;
		grindMode = plan.weakCount > 0 ? 'weak' : 'unmastered';
		activeLessonLabel = `Next Lesson · ${plan.summary}`;
		queue = shuffle(plan.items).map(makeQuestion);
		sessionHits = {};
		testTotal = 0;
		testCorrect = 0;
		mode = 'grind';
		loadQuestion();
	}

	function startGrind(modeChoice: GrindMode) {
		grindMode = modeChoice;
		activeLessonLabel = '';
		let pool: VocabItem[] = [];

		if (modeChoice === 'weak') {
			pool = unitVocab
				.filter((v) => isWeakOrFlagged(getRecord(mastery, vocabKey(v.id))))
				.sort(
					(a, b) =>
						weaknessScore(getRecord(mastery, vocabKey(b.id))) -
						weaknessScore(getRecord(mastery, vocabKey(a.id)))
				);
			if (pool.length === 0) {
				pool = unitVocab.filter((v) => getRecord(mastery, vocabKey(v.id)).status !== 'known');
			}
		} else if (modeChoice === 'unmastered') {
			pool = unitVocab.filter((v) => getRecord(mastery, vocabKey(v.id)).status !== 'known');
		} else {
			pool = unitVocab;
		}

		if (pool.length === 0) pool = unitVocab;

		if (modeChoice === 'endless') {
			queue = [makeQuestion(pickWeightedNext(pool))];
		} else {
			const batch = shuffle(pool).slice(0, 15);
			queue = batch.map(makeQuestion);
		}

		sessionHits = {};
		testTotal = 0;
		testCorrect = 0;
		mode = 'grind';
		loadQuestion();
	}

	function loadQuestion() {
		if (queue.length === 0) {
			current = null;
			return;
		}
		current = queue[0];
		input = '';
		feedback = 'none';
		selectedChoice = null;
		if (current.type === 'reading') {
			setTimeout(() => inputEl?.focus(), 20);
		}
	}

	function submitReading() {
		if (!current || feedback !== 'none' || !input.trim()) return;
		finishAnswer(isReadingCorrect(input, current.item.kana, current.item.romaji));
	}

	function pickMeaning(choice: string) {
		if (!current || feedback !== 'none') return;
		selectedChoice = choice;
		finishAnswer(choice === current.item.meaning);
	}

	function finishAnswer(ok: boolean) {
		if (!current) return;
		feedback = ok ? 'correct' : 'wrong';
		testTotal += 1;
		if (ok) {
			testCorrect += 1;
			sessionHits = {
				...sessionHits,
				[current.item.id]: (sessionHits[current.item.id] ?? 0) + 1
			};
		} else {
			sessionHits = { ...sessionHits, [current.item.id]: 0 };
			logMistake(loadMistakeLog(), {
				key: vocabKey(current.item.id),
				label: current.item.kana || current.item.word,
				expected: current.type === 'reading' ? current.item.kana : current.item.meaning,
				category: 'vocab',
				wrongInput: current.type === 'reading' ? input : selectedChoice ?? '',
				audioText: current.item.kana || current.item.word
			});
		}
		mastery = recordAttempt(mastery, vocabKey(current.item.id), ok);
		speakJapanese(current.item.kana || current.item.word);
		if (ok) {
			setTimeout(() => advance(), 460);
		}
	}

	function advance() {
		if (!current) return;
		const finished = current;

		if (grindMode === 'endless') {
			const next = makeQuestion(pickWeightedNext(unitVocab, finished.item.id));
			queue = feedback === 'wrong' ? [next, makeQuestion(finished.item)] : [next];
			loadQuestion();
			return;
		}

		const rest = queue.slice(1);
		const requiredHits = grindMode === 'weak' ? 2 : 1;
		const hits = sessionHits[finished.item.id] ?? 0;

		if (feedback === 'wrong') {
			rest.splice(Math.min(2, rest.length), 0, makeQuestion(finished.item));
		} else if (hits < requiredHits) {
			rest.splice(Math.min(3, rest.length), 0, makeQuestion(finished.item));
		}

		queue = rest;
		loadQuestion();
	}

	function markCurrentKnownAndSkip() {
		if (!current) return;
		mastery = setManualStatus(mastery, vocabKey(current.item.id), 'known');
		queue = queue.slice(1);
		if (grindMode === 'endless' && queue.length === 0) {
			queue = [makeQuestion(pickWeightedNext(unitVocab, current.item.id))];
		}
		loadQuestion();
	}

	function flagCurrentWeak() {
		if (!current) return;
		mastery = setManualStatus(mastery, vocabKey(current.item.id), 'flagged');
	}

	function handleKey(e: KeyboardEvent) {
		if (mode !== 'grind' || !current) return;
		if (e.key === 'Enter' && feedback === 'wrong') {
			e.preventDefault();
			advance();
		}
		if (current.type === 'meaning' && current.choices && feedback === 'none') {
			const idx = Number(e.key) - 1;
			if (idx >= 0 && idx < current.choices.length) {
				e.preventDefault();
				pickMeaning(current.choices[idx]);
			}
		}
	}

	function tutorLink(item: VocabItem): string {
		const prompt = `Test me Socratically on ${item.kana} (${item.meaning}) — make me use it in a short Japanese sentence with the right particles.`;
		return `${base}/tutor?stage=vocab-context&prompt=${encodeURIComponent(prompt)}`;
	}
</script>

<svelte:window onkeydown={handleKey} />

<div class="lab-header">
	<div>
		<h1>Vocabulary <span class="sub-jp">語彙</span></h1>
		<p class="lab-desc">
			{n5Vocab.length} N5 and {n4Vocab.length} N4 words. Hit Next Lesson for automatic progression or choose a specific unit below.
		</p>
	</div>
	{#if mode === 'grind'}
		<button type="button" class="btn" onclick={() => (mode = 'browse')}>
			← Back to Vocab
		</button>
	{/if}
</div>

{#if mode === 'browse'}
	<section class="next-lesson-card card">
		<div class="nl-main">
			<span class="badge badge-primary">Recommended Next</span>
			<h2>{nextVocabPlan.level.toUpperCase()} Unit {nextVocabPlan.unit} Lesson</h2>
			<p class="nl-summary">
				{nextVocabPlan.summary} · weak words repeat until they stick.
			</p>
		</div>
		<div class="nl-actions">
			<button type="button" class="btn btn-primary btn-xl" onclick={startNextLesson}>
				Next Lesson →
			</button>
			<button type="button" class="btn" onclick={() => (showManual = !showManual)}>
				{showManual ? 'Hide custom options' : 'Choose specific vocab'}
			</button>
		</div>
	</section>

	{#if showManual}
		<div class="stats-strip">
			<div class="stat-pill known">
				<span>Know ✓</span>
				<strong>{counts.known}</strong>
			</div>
			<div class="stat-pill weak">
				<span>Don't Know ✗</span>
				<strong>{counts.weak}</strong>
			</div>
			<div class="stat-pill learning">
				<span>In Progress</span>
				<strong>{counts.learning}</strong>
			</div>
			<div class="stat-pill unseen">
				<span>Unseen</span>
				<strong>{counts.unseen}</strong>
			</div>
		</div>

		<div class="controls-bar card">
			<div class="ctrl-group">
				<button
					type="button"
					class="chip"
					class:active={selectedLevel === 'n5'}
					onclick={() => {
						selectedLevel = 'n5';
						selectedUnit = 1;
					}}
				>
					JLPT N5 ({n5Vocab.length})
				</button>
				<button
					type="button"
					class="chip"
					class:active={selectedLevel === 'n4'}
					onclick={() => {
						selectedLevel = 'n4';
						selectedUnit = 1;
					}}
				>
					JLPT N4 ({n4Vocab.length})
				</button>

				<select
					class="unit-select"
					value={selectedUnit}
					onchange={(e) => {
						const v = (e.target as HTMLSelectElement).value;
						selectedUnit = v === 'all' ? 'all' : Number(v);
					}}
					aria-label="Select Vocabulary Unit"
				>
					<option value="all">All Units</option>
					{#each unitNumbers as u}
						<option value={u}>Unit {u}</option>
					{/each}
				</select>

				<button
					type="button"
					class="chip"
					class:active={showKanji}
					onclick={() => (showKanji = !showKanji)}
					title="Toggle between kana-first and kanji display"
				>
					{showKanji ? 'Kanji: Shown' : 'Kana First'}
				</button>
			</div>

			<div class="ctrl-group">
				<button type="button" class="btn btn-sm btn-primary" onclick={() => startGrind('weak')}>
					Practice Weak ({counts.weak})
				</button>
				<button type="button" class="btn btn-sm" onclick={() => startGrind('unmastered')}>
					Batch (15)
				</button>
				<button type="button" class="btn btn-sm" onclick={() => startGrind('endless')}>
					Endless
				</button>
				<input
					type="search"
					class="search-input"
					bind:value={search}
					placeholder="Search kana, kanji, romaji, or English…"
				/>
			</div>
		</div>

		<div class="filter-bar">
			<div class="ctrl-group">
				<button type="button" class="chip" class:active={listFilter === 'all'} onclick={() => (listFilter = 'all')}>
					All ({unitVocab.length})
				</button>
				<button type="button" class="chip" class:active={listFilter === 'weak'} onclick={() => (listFilter = 'weak')}>
					Don't Know / Missed ({counts.weak})
				</button>
				<button type="button" class="chip" class:active={listFilter === 'known'} onclick={() => (listFilter = 'known')}>
					Known ✓ ({counts.known})
				</button>
				<button type="button" class="chip" class:active={listFilter === 'unseen'} onclick={() => (listFilter = 'unseen')}>
					Unseen / Learning ({counts.unseen + counts.learning})
				</button>
			</div>
		</div>

		<div class="vocab-list">
			{#each filteredVocab.slice(0, 100) as item (item.id)}
				{@const rec = getRecord(mastery, vocabKey(item.id))}
				{@const isKnown = rec.status === 'known'}
				{@const isWeak = isWeakOrFlagged(rec)}
				<article class="vocab-row card" class:is-known={isKnown} class:is-weak={isWeak}>
					<div class="vocab-main">
						<button
							type="button"
							class="audio-btn"
							onclick={() => speakJapanese(item.kana || item.word)}
							title="Listen"
						>
							🔊
						</button>
						<div>
							<div class="vocab-word-line">
								<strong class="vocab-word">{displayPrompt(item)}</strong>
								{#if showKanji && item.kana && item.kana !== item.word}
									<span class="vocab-kana">{item.kana}</span>
								{:else if !showKanji && item.word !== item.kana}
									<span class="vocab-kanji-muted">{item.word}</span>
								{/if}
								{#if rec.correct > 0 || rec.wrong > 0}
									<span class="row-record mono">
										<span class="ok-c">✓{rec.correct}</span>
										<span class="bad-c">✗{rec.wrong}</span>
									</span>
								{/if}
							</div>
							<p class="vocab-meaning">{item.meaning}</p>
						</div>
					</div>

					<div class="row-actions">
						<button
							type="button"
							class="mark-pill know"
							class:active={isKnown}
							onclick={() => toggleStatus(item.id, 'known')}
						>
							✓ Know
						</button>
						<button
							type="button"
							class="mark-pill flag"
							class:active={isWeak}
							onclick={() => toggleStatus(item.id, 'flagged')}
						>
							✗ Don't Know
						</button>
						<a href={tutorLink(item)} class="btn btn-ghost btn-sm">Exam →</a>
					</div>
				</article>
			{/each}
			{#if filteredVocab.length === 0}
				<p class="more-note">No words match this filter.</p>
			{:else if filteredVocab.length > 100}
				<p class="more-note">
					Showing first 100 of {filteredVocab.length} words. Filter by unit or search to narrow down.
				</p>
			{/if}
		</div>
	{/if}
{:else}
	<section class="quiz-card card">
		{#if current}
			{@const rec = getRecord(mastery, vocabKey(current.item.id))}
			<div class="quiz-top">
				<span class="badge badge-primary">
					{activeLessonLabel ||
						`${selectedLevel.toUpperCase()} · ${
							grindMode === 'endless'
								? 'Endless Practice'
								: grindMode === 'weak'
									? 'Weak Words (2× to clear)'
									: 'Practice Batch'
						}`}
				</span>
				<span class="mono quiz-score">
					{testCorrect}/{testTotal} reps
					{#if grindMode !== 'endless'}· {queue.length} left{/if}
				</span>
			</div>

			<div class="card-record-bar">
				<span class="mono">
					History: <strong class="ok-c">✓{rec.correct}</strong> /
					<strong class="bad-c">✗{rec.wrong}</strong>
				</span>
				<div class="card-mark-btns">
					<button type="button" class="btn btn-xs" onclick={markCurrentKnownAndSkip}>
						✓ I know this
					</button>
					<button type="button" class="btn btn-xs" onclick={flagCurrentWeak}>
						✗ Flag Don't Know
					</button>
				</div>
			</div>

			<div class="quiz-prompt">
				<div class="big-word">{displayPrompt(current.item)}</div>
				{#if showKanji && current.type === 'meaning' && current.item.kana !== current.item.word}
					<p class="sub-reading">{current.item.kana}</p>
				{/if}
				<button
					type="button"
					class="btn btn-ghost btn-sm"
					onclick={() => speakJapanese(current?.item.kana || current?.item.word || '')}
				>
					🔊 Pronounce
				</button>
			</div>

			{#if current.type === 'reading'}
				<form
					class="type-form"
					onsubmit={(e) => {
						e.preventDefault();
						submitReading();
					}}
				>
					<KanaInput
						bind:this={inputEl}
						bind:value={input}
						bind:mode={inputMode}
						placeholder="Type reading (use あ for hiragana, ア for katakana, EN for romaji)…"
						disabled={feedback !== 'none'}
					/>
					<button type="submit" class="btn btn-primary" disabled={feedback !== 'none' || !input.trim()}>
						Check
					</button>
				</form>
			{:else if current.choices}
				<div class="choice-grid">
					{#each current.choices as ch, i}
						<button
							type="button"
							class="choice-btn"
							class:correct={feedback !== 'none' && ch === current.item.meaning}
							class:wrong={feedback === 'wrong' && selectedChoice === ch}
							onclick={() => pickMeaning(ch)}
							disabled={feedback !== 'none'}
						>
							<span class="choice-idx mono">{i + 1}</span>
							<span>{ch}</span>
						</button>
					{/each}
				</div>
			{/if}

			{#if feedback === 'wrong'}
				<div class="wrong-box">
					<div>
						<strong>{current.item.kana}</strong>
						{#if current.item.word !== current.item.kana}({current.item.word}){/if}
						— <strong>{current.item.meaning}</strong>
					</div>
					<button type="button" class="btn btn-primary btn-sm" onclick={advance}>
						Next (Enter) →
					</button>
				</div>
			{/if}
		{:else}
			<div class="done-box">
				<h2>Lesson Complete</h2>
				<p>Score: {testCorrect}/{testTotal} reps</p>
				<div class="done-actions">
					<button type="button" class="btn btn-primary" onclick={startNextLesson}>
						Next Lesson →
					</button>
					<button type="button" class="btn" onclick={() => { mode = 'browse'; showManual = true; }}>
						Choose Specific Vocab
					</button>
					<a href={`${base}/tutor?stage=vocab-context`} class="btn">
						Socratic Exam →
					</a>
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
		font-size: 1.65rem;
		margin-top: 0.3rem;
	}

	.sub-jp {
		font-size: 1.05rem;
		color: var(--primary);
		margin-left: 0.35rem;
	}

	.lab-desc {
		font-size: 0.92rem;
		color: var(--text-secondary);
		max-width: 60ch;
		margin-top: 0.25rem;
	}

	.next-lesson-card {
		padding: 1.75rem 2rem;
		margin-bottom: 1.25rem;
		border-color: color-mix(in srgb, var(--primary) 45%, var(--border));
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1.5rem;
		flex-wrap: wrap;
	}

	.nl-main h2 {
		font-size: 1.4rem;
		margin-top: 0.4rem;
	}

	.nl-summary {
		font-size: 0.92rem;
		color: var(--text-secondary);
		margin-top: 0.25rem;
	}

	.nl-actions {
		display: flex;
		gap: 0.6rem;
		align-items: center;
		flex-wrap: wrap;
	}

	.btn-xl {
		padding: 0.78rem 1.5rem;
		font-size: 0.98rem;
		font-weight: 600;
	}

	.stats-strip {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 0.65rem;
		margin-bottom: 1rem;
	}

	.stat-pill {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 0.65rem 0.9rem;
		display: flex;
		justify-content: space-between;
		align-items: center;
		font-size: 0.85rem;
	}

	.stat-pill.known strong {
		color: var(--success);
	}

	.stat-pill.weak strong {
		color: var(--primary);
	}

	.controls-bar {
		padding: 0.75rem 1rem;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-bottom: 0.9rem;
	}

	.filter-bar {
		margin-bottom: 0.85rem;
	}

	.ctrl-group {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		flex-wrap: wrap;
	}

	.chip {
		padding: 0.34rem 0.72rem;
		border-radius: 999px;
		border: 1px solid var(--border);
		background: var(--surface-alt);
		color: var(--text-secondary);
		font-size: 0.82rem;
		font-weight: 500;
	}

	.chip.active {
		background: var(--primary);
		border-color: var(--primary);
		color: #fff;
	}

	.dir-toggle {
		display: inline-flex;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		overflow: hidden;
		background: var(--surface-alt);
	}

	.dir-toggle button {
		padding: 0.36rem 0.72rem;
		border: none;
		background: transparent;
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--text-secondary);
	}

	.dir-toggle button.active {
		background: var(--surface);
		color: var(--primary);
	}

	.unit-select,
	.search-input {
		padding: 0.4rem 0.75rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--bg);
		color: var(--text);
		font-size: 0.86rem;
	}

	.search-input {
		min-width: 240px;
	}

	.btn-sm {
		padding: 0.38rem 0.72rem;
		font-size: 0.8rem;
	}

	.btn-xs {
		padding: 0.26rem 0.55rem;
		font-size: 0.76rem;
	}

	.vocab-list {
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
	}

	.vocab-row {
		padding: 0.8rem 1rem;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.85rem;
		flex-wrap: wrap;
		border-left: 3px solid transparent;
	}

	.vocab-row.is-known {
		border-left-color: var(--success);
	}

	.vocab-row.is-weak {
		border-left-color: var(--primary);
		background: color-mix(in srgb, var(--primary-soft) 35%, var(--surface));
	}

	.vocab-main {
		display: flex;
		align-items: center;
		gap: 0.8rem;
	}

	.audio-btn {
		width: 2.2rem;
		height: 2.2rem;
		border-radius: 999px;
		border: 1px solid var(--border);
		background: var(--surface-alt);
		font-size: 0.95rem;
		flex-shrink: 0;
	}

	.audio-btn:hover {
		border-color: var(--primary);
	}

	.vocab-word-line {
		display: flex;
		align-items: baseline;
		gap: 0.6rem;
		flex-wrap: wrap;
	}

	.vocab-word {
		font-size: 1.28rem;
	}

	.vocab-kana {
		color: var(--primary);
		font-size: 0.92rem;
	}

	.vocab-kanji-muted {
		color: var(--text-muted);
		font-size: 0.84rem;
	}

	.row-record {
		font-size: 0.76rem;
		display: inline-flex;
		gap: 0.35rem;
	}

	.ok-c {
		color: var(--success);
	}

	.bad-c {
		color: var(--primary);
	}

	.vocab-meaning {
		font-size: 0.9rem;
		color: var(--text-secondary);
		margin-top: 0.1rem;
	}

	.row-actions {
		display: flex;
		align-items: center;
		gap: 0.38rem;
		flex-wrap: wrap;
	}

	.mark-pill {
		padding: 0.34rem 0.65rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--surface-alt);
		color: var(--text-secondary);
		font-size: 0.78rem;
		font-weight: 600;
	}

	.mark-pill.know:hover,
	.mark-pill.know.active {
		background: var(--success);
		border-color: var(--success);
		color: #fff;
	}

	.mark-pill.flag:hover,
	.mark-pill.flag.active {
		background: var(--primary);
		border-color: var(--primary);
		color: #fff;
	}

	.more-note {
		text-align: center;
		font-size: 0.84rem;
		color: var(--text-muted);
		padding: 1rem;
	}

	.quiz-card {
		max-width: 700px;
		margin: 0 auto;
		padding: 1.75rem 2rem;
		display: flex;
		flex-direction: column;
		gap: 1.2rem;
	}

	.quiz-top,
	.card-record-bar {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.6rem;
		flex-wrap: wrap;
	}

	.card-record-bar {
		padding: 0.5rem 0.75rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		font-size: 0.82rem;
	}

	.card-mark-btns {
		display: flex;
		gap: 0.35rem;
	}

	.quiz-score {
		font-size: 0.84rem;
		color: var(--text-secondary);
	}

	.quiz-prompt {
		text-align: center;
		padding: 1rem 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.45rem;
	}

	.big-word {
		font-size: 3.5rem;
		line-height: 1.2;
	}

	.sub-reading {
		color: var(--primary);
		font-size: 1.05rem;
	}

	.type-form {
		display: flex;
		gap: 0.6rem;
		align-items: flex-end;
	}

	.type-form input {
		flex: 1;
		padding: 0.8rem 1rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--bg);
		color: var(--text);
		font-size: 1.15rem;
		text-align: center;
	}

	.choice-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.7rem;
	}

	.choice-btn {
		position: relative;
		padding: 1.05rem 1.1rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--surface-alt);
		color: var(--text);
		font-size: 0.96rem;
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

	.choice-idx {
		position: absolute;
		top: 0.38rem;
		left: 0.55rem;
		font-size: 0.72rem;
		color: var(--text-muted);
	}

	.wrong-box {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		padding: 0.9rem 1.1rem;
		border-radius: var(--radius-sm);
		background: var(--primary-soft);
		border: 1px solid var(--primary);
		font-size: 0.92rem;
		flex-wrap: wrap;
	}

	.done-box {
		text-align: center;
		padding: 1.5rem 0;
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
		align-items: center;
	}

	.done-actions {
		display: flex;
		gap: 0.55rem;
		flex-wrap: wrap;
		justify-content: center;
	}

	@media (max-width: 640px) {
		.stats-strip {
			grid-template-columns: repeat(2, 1fr);
		}
	}
</style>
