<script lang="ts">
	import { base } from '$app/paths';
	import { n4Vocab, n5Vocab, isReadingCorrect, type VocabItem } from '$lib/data/vocab';
	import { speakJapanese } from '$lib/audio';

	type Level = 'n5' | 'n4';
	type Mode = 'browse' | 'test';
	type StudyMode = 'all' | 'missed';
	type TestType = 'reading' | 'meaning';

	interface TestQuestion {
		item: VocabItem;
		type: TestType;
		choices?: string[];
	}

	interface VocabProgress {
		points: number;
		isMissed: boolean;
	}

	let selectedLevel = $state<Level>('n5');
	let selectedUnit = $state<number | 'all'>(1);
	let search = $state('');
	let mode = $state<Mode>('browse');
	let studyMode = $state<StudyMode>('all');

	// Test state
	let queue = $state<TestQuestion[]>([]);
	let current = $state<TestQuestion | null>(null);
	let input = $state('');
	let feedback = $state<'none' | 'correct' | 'wrong'>('none');
	let selectedChoice = $state<string | null>(null);
	let testTotal = $state(0);
	let testCorrect = $state(0);
	let inputEl = $state<HTMLInputElement | null>(null);

	let levelVocab = $derived(selectedLevel === 'n4' ? n4Vocab : n5Vocab);
	let maxUnit = $derived(Math.max(1, ...levelVocab.map((v) => v.unit)));
	let unitNumbers = $derived(Array.from({ length: maxUnit }, (_, i) => i + 1));

	let filteredVocab = $derived(
		levelVocab.filter((v) => {
			if (selectedUnit !== 'all' && v.unit !== selectedUnit) return false;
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

	function progressKey(level: Level): string {
		return `vocab:levels:${level}`;
	}

	function loadProgress(level: Level): Record<string, VocabProgress> {
		if (typeof localStorage === 'undefined') return {};
		try {
			const raw = localStorage.getItem(progressKey(level));
			return raw ? JSON.parse(raw) : {};
		} catch {
			return {};
		}
	}

	function saveProgress(level: Level, progress: Record<string, VocabProgress>) {
		if (typeof localStorage === 'undefined') return;
		localStorage.setItem(progressKey(level), JSON.stringify(progress));
	}

	function recordResult(id: string, correct: boolean) {
		const progress = loadProgress(selectedLevel);
		const prev = progress[id] ?? { points: 0, isMissed: false };
		if (studyMode === 'all') {
			if (correct) prev.points = Math.min(6, prev.points + 1);
			else prev.isMissed = true;
		} else if (correct) {
			prev.isMissed = false;
		}
		progress[id] = prev;
		saveProgress(selectedLevel, progress);
	}

	function shuffle<T>(arr: T[]): T[] {
		const copy = [...arr];
		for (let i = copy.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[copy[i], copy[j]] = [copy[j], copy[i]];
		}
		return copy;
	}

	function startTest(modeChoice: StudyMode) {
		studyMode = modeChoice;
		const progress = loadProgress(selectedLevel);
		const base =
			selectedUnit === 'all' ? levelVocab : levelVocab.filter((v) => v.unit === selectedUnit);
		const pool =
			modeChoice === 'missed'
				? base.filter((v) => progress[v.id]?.isMissed)
				: base;
		const chosen = shuffle(pool.length > 0 ? pool : base).slice(0, 20);

		const questions: TestQuestion[] = chosen.map((item) => {
			const type: TestType = Math.random() < 0.5 ? 'meaning' : 'reading';
			if (type === 'meaning') {
				const distractors = shuffle(
					levelVocab.filter((v) => v.id !== item.id).map((v) => v.meaning)
				)
					.filter((m, idx, arr) => m !== item.meaning && arr.indexOf(m) === idx)
					.slice(0, 3);
				return { item, type, choices: shuffle([item.meaning, ...distractors]) };
			}
			return { item, type };
		});

		queue = questions;
		testTotal = 0;
		testCorrect = 0;
		mode = 'test';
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
		const ok = isReadingCorrect(input, current.item.kana, current.item.romaji);
		finishAnswer(ok);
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
		if (ok) testCorrect += 1;
		recordResult(current.item.id, ok);
		speakJapanese(current.item.kana || current.item.word);
		if (ok) {
			setTimeout(() => advance(), 550);
		}
	}

	function advance() {
		if (!current) return;
		const rest = queue.slice(1);
		if (feedback === 'wrong') {
			rest.splice(Math.min(3, rest.length), 0, current);
		}
		queue = rest;
		loadQuestion();
	}

	function tutorLink(item: VocabItem): string {
		const prompt = `Drill me Socratically on the word ${item.word} (${item.kana} — "${item.meaning}"): make me use it in a natural Japanese sentence with the right particles and contrast it with a near-synonym or common mistake.`;
		return `${base}/tutor?stage=vocab-context&prompt=${encodeURIComponent(prompt)}`;
	}
</script>

<div class="lab-header">
	<div>
		<span class="badge badge-indigo">Stage 5 Companion Lab</span>
		<h1 class="jp-serif">JLPT Vocabulary SRS <span class="sub-jp">語彙</span></h1>
		<p class="lab-desc">
			{n5Vocab.length} JLPT N5 + {n4Vocab.length} JLPT N4 words with unit progression, audio
			pronunciation, and one-click Socratic nuance drills.
		</p>
	</div>

	<div class="lab-actions">
		<button
			type="button"
			class="btn"
			class:btn-primary={mode === 'browse'}
			onclick={() => (mode = 'browse')}
		>
			Word List
		</button>
		<button
			type="button"
			class="btn"
			class:btn-primary={mode === 'test' && studyMode === 'all'}
			onclick={() => startTest('all')}
		>
			Quiz Unit
		</button>
		<button
			type="button"
			class="btn"
			class:btn-primary={mode === 'test' && studyMode === 'missed'}
			onclick={() => startTest('missed')}
		>
			Review Missed
		</button>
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
	</div>

	{#if mode === 'browse'}
		<input
			type="search"
			class="search-input"
			bind:value={search}
			placeholder="Search kanji, kana, romaji, or English…"
		/>
	{/if}
</div>

{#if mode === 'browse'}
	<div class="vocab-list">
		{#each filteredVocab.slice(0, 80) as item (item.id)}
			<article class="vocab-row card">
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
							<strong class="vocab-word jp-serif">{item.word}</strong>
							{#if item.kana && item.kana !== item.word}
								<span class="vocab-kana">{item.kana}</span>
							{/if}
							<span class="vocab-romaji mono">{item.romaji}</span>
						</div>
						<p class="vocab-meaning">{item.meaning}</p>
					</div>
				</div>

				<a href={tutorLink(item)} class="btn btn-sm">Socratic Drill →</a>
			</article>
		{/each}
		{#if filteredVocab.length > 80}
			<p class="more-note">
				Showing first 80 of {filteredVocab.length} words. Filter by unit or search to narrow down.
			</p>
		{/if}
	</div>
{:else}
	<section class="quiz-card card">
		{#if current}
			<div class="quiz-top">
				<span class="badge badge-primary">
					{selectedLevel.toUpperCase()} · {current.type === 'reading' ? 'Type Reading' : 'Pick Meaning'}
				</span>
				<span class="mono quiz-score">
					{testCorrect}/{testTotal} · {queue.length} left
				</span>
			</div>

			<div class="quiz-prompt">
				<div class="big-word jp-serif">{current.item.word}</div>
				{#if current.type === 'meaning' && current.item.kana !== current.item.word}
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
					<input
						bind:this={inputEl}
						bind:value={input}
						placeholder="Type kana or romaji reading…"
						autocomplete="off"
						disabled={feedback !== 'none'}
					/>
					<button type="submit" class="btn btn-primary" disabled={feedback !== 'none' || !input.trim()}>
						Check
					</button>
				</form>
			{:else if current.choices}
				<div class="choice-grid">
					{#each current.choices as ch}
						<button
							type="button"
							class="choice-btn"
							class:correct={feedback !== 'none' && ch === current.item.meaning}
							class:wrong={feedback === 'wrong' && selectedChoice === ch}
							onclick={() => pickMeaning(ch)}
							disabled={feedback !== 'none'}
						>
							{ch}
						</button>
					{/each}
				</div>
			{/if}

			{#if feedback === 'wrong'}
				<div class="wrong-box">
					<div>
						<strong class="jp-serif">{current.item.word}</strong> ({current.item.kana} ·
						<span class="mono">{current.item.romaji}</span>) — {current.item.meaning}
					</div>
					<button type="button" class="btn btn-primary btn-sm" onclick={advance}>Next →</button>
				</div>
			{/if}
		{:else}
			<div class="done-box">
				<h2 class="jp-serif">Vocabulary Quiz Complete!</h2>
				<p>Score: {testCorrect}/{testTotal}</p>
				<div class="done-actions">
					<button type="button" class="btn btn-primary" onclick={() => startTest(studyMode)}>
						Quiz Again
					</button>
					<a href={`${base}/tutor?stage=vocab-context`} class="btn">Practice in Socratic Tutor →</a>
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

	.controls-bar {
		padding: 0.75rem 1rem;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-bottom: 1.1rem;
	}

	.ctrl-group {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		flex-wrap: wrap;
	}

	.chip {
		padding: 0.32rem 0.7rem;
		border-radius: 999px;
		border: 1px solid var(--border);
		background: var(--surface-alt);
		color: var(--text-secondary);
		font-size: 0.8rem;
		font-weight: 500;
	}

	.chip.active {
		background: var(--primary);
		border-color: var(--primary);
		color: #fff;
	}

	.unit-select,
	.search-input {
		padding: 0.38rem 0.7rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--bg);
		color: var(--text);
		font-size: 0.84rem;
	}

	.search-input {
		min-width: 240px;
	}

	.btn-sm {
		padding: 0.36rem 0.7rem;
		font-size: 0.78rem;
	}

	.vocab-list {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.vocab-row {
		padding: 0.75rem 1rem;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.85rem;
		flex-wrap: wrap;
	}

	.vocab-main {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}

	.audio-btn {
		width: 2.1rem;
		height: 2.1rem;
		border-radius: 999px;
		border: 1px solid var(--border);
		background: var(--surface-alt);
		font-size: 0.9rem;
		flex-shrink: 0;
	}

	.audio-btn:hover {
		border-color: var(--primary);
	}

	.vocab-word-line {
		display: flex;
		align-items: baseline;
		gap: 0.55rem;
		flex-wrap: wrap;
	}

	.vocab-word {
		font-size: 1.15rem;
	}

	.vocab-kana {
		color: var(--primary);
		font-size: 0.88rem;
	}

	.vocab-romaji {
		color: var(--text-muted);
		font-size: 0.76rem;
	}

	.vocab-meaning {
		font-size: 0.86rem;
		color: var(--text-secondary);
		margin-top: 0.1rem;
	}

	.more-note {
		text-align: center;
		font-size: 0.8rem;
		color: var(--text-muted);
		padding: 0.75rem;
	}

	.quiz-card {
		max-width: 580px;
		margin: 0 auto;
		padding: 1.5rem;
		display: flex;
		flex-direction: column;
		gap: 1.2rem;
	}

	.quiz-top {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.quiz-score {
		font-size: 0.82rem;
		color: var(--text-secondary);
	}

	.quiz-prompt {
		text-align: center;
		padding: 1rem 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.4rem;
	}

	.big-word {
		font-size: 3.2rem;
		line-height: 1.2;
	}

	.sub-reading {
		color: var(--primary);
		font-size: 1rem;
	}

	.type-form {
		display: flex;
		gap: 0.55rem;
	}

	.type-form input {
		flex: 1;
		padding: 0.72rem 0.9rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--bg);
		color: var(--text);
		font-size: 1rem;
		text-align: center;
	}

	.choice-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.65rem;
	}

	.choice-btn {
		padding: 0.9rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--surface-alt);
		color: var(--text);
		font-size: 0.9rem;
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

	.wrong-box {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		padding: 0.85rem 1rem;
		border-radius: var(--radius-sm);
		background: var(--primary-soft);
		border: 1px solid var(--primary);
		font-size: 0.86rem;
	}

	.done-box {
		text-align: center;
		padding: 1.5rem 0;
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
		align-items: center;
	}

	.done-actions {
		display: flex;
		gap: 0.55rem;
	}
</style>
