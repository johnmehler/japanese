<script lang="ts">
	import { goto } from '$app/navigation';
	import { n4Vocab, n5Vocab as n5Data, isReadingCorrect, type VocabItem } from '$lib/data/vocab';

	type Mode = 'select' | 'test';
	type Level = 'n5' | 'n4';
	type MenuStage = 'levels' | 'units' | 'options';
	type StudyMode = 'all' | 'missed';
	type TestType = 'reading' | 'meaning';

	type TestQuestion = {
		item: VocabItem;
		type: TestType;
		choices?: string[];
	};

	type VocabProgress = {
		points: number;
		isMissed: boolean;
	};

	let mode = $state<Mode>('select');
	let menuStage = $state<MenuStage>('levels');
	let selectedLevel = $state<Level>('n5');
	let selectedUnit = $state<number | 'all'>('all');
	let studyMode = $state<StudyMode>('all');

	// Test state
	let testQueue = $state<TestQuestion[]>([]);
	let testCurrent = $state<TestQuestion | null>(null);
	let testInput = $state('');
	let testFeedback = $state<'none' | 'correct' | 'wrong'>('none');
	let testCount = $state(0);
	let testCorrect = $state(0);
	let inputEl = $state<HTMLInputElement | null>(null);

	function getVocab(): VocabItem[] {
		return selectedLevel === 'n4' ? n4Vocab : n5Data;
	}

	function getFilteredVocab(): VocabItem[] {
		const vocab = getVocab();
		if (selectedUnit === 'all') return vocab;
		return vocab.filter(v => v.unit === selectedUnit);
	}

	function selectLevel(level: Level) {
		selectedLevel = level;
		menuStage = 'units';
	}

	function selectUnit(unit: number | 'all') {
		selectedUnit = unit;
		menuStage = 'options';
	}

	function isBackKey(e: KeyboardEvent) {
		const tag = (e.target as HTMLElement | null)?.tagName;
		return e.key === 'Escape' || (e.key.toLowerCase() === 'h' && tag !== 'INPUT' && tag !== 'TEXTAREA');
	}

	function progressKey() {
		return `vocab:levels:${selectedLevel}`;
	}

	function shuffle<T>(arr: T[]): T[] {
		const copy = [...arr];
		for (let i = copy.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[copy[i], copy[j]] = [copy[j], copy[i]];
		}
		return copy;
	}

	function loadProgress(): Record<string, VocabProgress> {
		if (typeof localStorage === 'undefined') return {};
		try {
			const raw = localStorage.getItem(progressKey());
			return raw ? JSON.parse(raw) : {};
		} catch {
			return {};
		}
	}

	function saveProgress(progress: Record<string, VocabProgress>) {
		if (typeof localStorage !== 'undefined') {
			localStorage.setItem(progressKey(), JSON.stringify(progress));
		}
	}

	function recordResult(id: string, correct: boolean) {
		const progress = loadProgress();
		const current = progress[id] ?? { points: 0, isMissed: false };

		if (studyMode === 'all') {
			if (correct) {
				current.points = Math.min(6, current.points + 1);
			} else {
				current.isMissed = true;
			}
		} else {
			// missed mode
			if (correct) {
				current.isMissed = false; // No points gained, just removed from missed
			}
		}

		progress[id] = current;
		saveProgress(progress);
	}

	function getMissedCount(): number {
		const progress = loadProgress();
		return getFilteredVocab().filter((item) => progress[item.id]?.isMissed).length;
	}

	function startStudy(selectedStudyMode: StudyMode) {
		studyMode = selectedStudyMode;
		const progress = loadProgress();
		const vocab = getFilteredVocab();

		let itemsToStudy: VocabItem[] = [];
		if (studyMode === 'all') {
			itemsToStudy = vocab.filter((item) => {
				const p = progress[item.id];
				return !p || p.points < 6;
			});
		} else {
			itemsToStudy = vocab.filter((item) => progress[item.id]?.isMissed);
		}

		itemsToStudy = shuffle(itemsToStudy);

		testQueue = itemsToStudy.map((item) => {
			const p = progress[item.id] ?? { points: 0, isMissed: false };
			const type = p.points < 3 ? 'meaning' : 'reading';
			return {
				item,
				type,
				choices: type === 'meaning' ? makeChoices(item) : undefined
			};
		});

		testCount = 0;
		testCorrect = 0;
		testFeedback = 'none';
		testInput = '';
		mode = 'test';
		nextTestQuestion();
	}

	function makeChoices(item: VocabItem): string[] {
		const others = getVocab().filter((v) => v.id !== item.id && v.meaning !== item.meaning);
		const wrongMeanings: string[] = [];
		for (const v of shuffle(others)) {
			if (!wrongMeanings.includes(v.meaning)) {
				wrongMeanings.push(v.meaning);
			}
			if (wrongMeanings.length === 3) break;
		}
		return shuffle([item.meaning, ...wrongMeanings]);
	}

	function nextTestQuestion() {
		if (testQueue.length === 0) {
			testCurrent = null;
			return;
		}
		testCurrent = testQueue.shift() ?? null;
		testInput = '';
		testFeedback = 'none';
		if (testCurrent?.type === 'reading') {
			requestAnimationFrame(() => inputEl?.focus());
		}
	}

	function submitTest() {
		if (testFeedback !== 'none' || !testCurrent) return;

		let correct: boolean;
		if (testCurrent.type === 'reading') {
			correct = isReadingCorrect(testInput, testCurrent.item.kana, testCurrent.item.romaji);
		} else {
			correct = testInput === testCurrent.item.meaning;
		}

		testFeedback = correct ? 'correct' : 'wrong';
		testCount++;
		if (correct) testCorrect++;
		recordResult(testCurrent.item.id, correct);
	}

	function selectChoice(choice: string) {
		if (testFeedback !== 'none' || !testCurrent) return;
		testInput = choice;
		submitTest();
	}

	function handleTestKey(e: KeyboardEvent) {
		if (isBackKey(e)) {
			e.preventDefault();
			backToSelect();
			return;
		}
		if (testFeedback === 'none' && testCurrent?.type === 'meaning' && e.key >= '1' && e.key <= '4') {
			const choice = testCurrent.choices?.[Number(e.key) - 1];
			if (choice) selectChoice(choice);
			return;
		}
		if (testFeedback !== 'none' && (e.key === 'Enter' || e.key === ' ')) {
			e.preventDefault();
			nextTestQuestion();
		} else if (testFeedback === 'none' && (e.key === 'Enter' || e.key === ' ')) {
			e.preventDefault();
			if (testCurrent?.type === 'reading') submitTest();
		}
	}

	function handleKey(e: KeyboardEvent) {
		if (mode === 'test') return handleTestKey(e);
		if (menuStage === 'levels' && (e.key === '1' || e.key === '2')) {
			e.preventDefault();
			selectLevel(e.key === '1' ? 'n5' : 'n4');
			return;
		}
		if (menuStage === 'units') {
			if (e.key >= '1' && e.key <= '5') {
				e.preventDefault();
				selectUnit(Number(e.key));
				return;
			}
			if (e.key === '6') {
				e.preventDefault();
				selectUnit('all');
				return;
			}
		}
		if (menuStage === 'options' && e.key === '1') {
			e.preventDefault();
			startStudy('all');
			return;
		}
		if (menuStage === 'options' && e.key === '2' && getMissedCount() > 0) {
			e.preventDefault();
			startStudy('missed');
			return;
		}
		if (isBackKey(e)) {
			e.preventDefault();
			if (menuStage === 'options') {
				menuStage = 'units';
			} else if (menuStage === 'units') {
				menuStage = 'levels';
			} else {
				goto('/');
			}
		}
	}

	function backToSelect() {
		mode = 'select';
		menuStage = 'options';
		testQueue = [];
		testCurrent = null;
	}
</script>

<svelte:window onkeydown={handleKey} />

{#if mode === 'select'}
	<div class="select-screen">
		{#if menuStage === 'levels'}
			<h1>Vocab</h1>
			<p class="subtitle">Choose a level</p>
			<button onclick={() => selectLevel('n5')} class="mode-btn">
				<span class="mode-label"><span class="shortcut">1</span> N5 Vocab</span>
				<span class="mode-sample">Basic vocabulary</span>
			</button>
			<button onclick={() => selectLevel('n4')} class="mode-btn">
				<span class="mode-label"><span class="shortcut">2</span> N4 Vocab</span>
				<span class="mode-sample">Intermediate vocabulary</span>
			</button>
			<a href="/" class="back-link">← Home</a>
		{:else if menuStage === 'units'}
			<h1>{selectedLevel.toUpperCase()} Vocab</h1>
			<p class="subtitle">Choose a unit</p>
			{#each [1, 2, 3, 4, 5] as u}
				<button onclick={() => selectUnit(u)} class="mode-btn">
					<span class="mode-label"><span class="shortcut">{u}</span> Unit {u}</span>
					<span class="mode-sample">~140 words</span>
				</button>
			{/each}
			<button onclick={() => selectUnit('all')} class="mode-btn">
				<span class="mode-label"><span class="shortcut">6</span> All Units</span>
				<span class="mode-sample">The whole level</span>
			</button>
			<p class="hint">H / Esc back</p>
		{:else}
			<h1>{selectedLevel.toUpperCase()} {selectedUnit === 'all' ? '' : `Unit ${selectedUnit}`} Vocab</h1>
			<p class="subtitle">Choose study mode</p>
			<button onclick={() => startStudy('all')} class="mode-btn" disabled={getFilteredVocab().length === 0}>
				<span class="mode-label"><span class="shortcut">1</span> All Words</span>
				<span class="mode-sample">Learn & level up your vocabulary</span>
			</button>
			<button onclick={() => startStudy('missed')} class="mode-btn" disabled={getMissedCount() === 0}>
				<span class="mode-label"><span class="shortcut">2</span> Missed Words</span>
				<span class="mode-sample">Review {getMissedCount()} missed words</span>
			</button>
			<p class="hint">H / Esc back</p>
		{/if}
	</div>
{:else if mode === 'test'}
	{#if testCurrent === null}
		<div class="done-screen">
			<h1>Study Complete</h1>
			<p class="score">{testCorrect} / {testCount} correct</p>
			<button onclick={() => startStudy(studyMode)} class="action-btn">Study Again</button>
			<button onclick={backToSelect} class="action-btn secondary">Back</button>
			<a href="/" class="back-link">← Home</a>
		</div>
	{:else}
		<div class="test-screen">
			<div class="quiz-header">
				<button onclick={backToSelect} class="back-btn">←</button>
				<span class="counter">{testCount} done · {testQueue.length} left</span>
				<span class="shortcut-hint">H / Esc back</span>
			</div>

			<div class="test-type-badge">
				{testCurrent.type === 'reading' ? 'Type the reading (kana)' : 'Select the correct meaning'}
			</div>

			<div class="char-display">
				{testCurrent.type === 'reading' 
					? testCurrent.item.meaning
					: testCurrent.item.kana}
			</div>

			{#if testFeedback === 'none'}
				{#if testCurrent.type === 'reading'}
					<input
						bind:this={inputEl}
						bind:value={testInput}
						onkeydown={handleTestKey}
						placeholder="type kana..."
						class="answer-input"
						autocomplete="off"
						autocapitalize="none"
						spellcheck="false"
					/>
					<button onclick={submitTest} class="action-btn" disabled={!testInput.trim()}>
						Check
					</button>
				{:else}
					<div class="choices">
						{#each testCurrent.choices ?? [] as choice, i}
							<button
								onclick={() => selectChoice(choice)}
								class="choice-btn"
							>
								<span class="choice-num">{i + 1}</span>{choice}
							</button>
						{/each}
					</div>
				{/if}
			{:else}
				<div class="feedback {testFeedback}">
					{#if testFeedback === 'correct'}
						✓ Correct!
					{:else}
						✗ {#if testCurrent.type === 'reading'}
							Correct: {testCurrent.item.kana}
						{:else}
							Correct: {testCurrent.item.meaning}
						{/if}
					{/if}
				</div>
				<button onclick={nextTestQuestion} class="action-btn">Next →</button>
			{/if}
		</div>
	{/if}
{/if}

<style>
	.select-screen,
	.done-screen,
	.test-screen {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 1rem;
	}

	h1 {
		font-size: 1.75rem;
		font-weight: 700;
		letter-spacing: -0.02em;
	}

	.subtitle {
		color: var(--text-secondary);
		font-size: 0.9rem;
		margin-bottom: 0.5rem;
	}

	.mode-btn {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.25rem;
		padding: 1.5rem 1.25rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		cursor: pointer;
		transition: border-color 0.15s;
		font-family: inherit;
		width: 100%;
	}

	.mode-btn:hover:not(:disabled) {
		border-color: var(--primary);
	}

	.mode-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.mode-label {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 1.2rem;
		font-weight: 600;
		color: var(--text);
	}

	.shortcut,
	.choice-num {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 1.5rem;
		height: 1.5rem;
		padding: 0 0.25rem;
		border: 1px solid var(--border);
		border-radius: 0.35rem;
		color: var(--text-secondary);
		font-size: 0.8rem;
	}

	.mode-sample {
		font-size: 0.85rem;
		color: var(--text-secondary);
	}

	.back-link {
		color: var(--text-secondary);
		font-size: 0.85rem;
		margin-top: 0.5rem;
	}

	.quiz-header {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.back-btn {
		background: none;
		border: none;
		font-size: 1.2rem;
		cursor: pointer;
		color: var(--text-secondary);
		padding: 0.25rem 0.5rem;
	}

	.counter {
		font-size: 0.8rem;
		color: var(--text-secondary);
	}

	.shortcut-hint,
	.hint {
		font-size: 0.8rem;
		color: var(--text-secondary);
	}

	.card-kanji {
		font-size: 1.5rem;
		color: var(--text-secondary);
	}

	/* Test mode */
	.test-type-badge {
		font-size: 0.8rem;
		color: var(--text-secondary);
		text-align: center;
		padding: 0.4rem 0.75rem;
		background: var(--surface);
		border-radius: 8px;
	}

	.char-display {
		font-size: 4rem;
		line-height: 1.2;
		text-align: center;
		margin: 0.5rem 0;
	}

	.answer-input {
		width: 100%;
		padding: 0.75rem 1rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		font-size: 1.1rem;
		text-align: center;
		background: var(--bg);
		color: var(--text);
		font-family: inherit;
	}

	.answer-input:focus {
		outline: none;
		border-color: var(--primary);
	}

	.choices {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		width: 100%;
	}

	.choice-btn {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		text-align: left;
		padding: 0.75rem 1rem;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		background: var(--surface);
		cursor: pointer;
		font-family: inherit;
		font-size: 1rem;
		color: var(--text);
		transition: border-color 0.15s;
	}

	.choice-btn:hover {
		border-color: var(--primary);
	}

	.action-btn {
		padding: 0.75rem 1.5rem;
		border: none;
		border-radius: var(--radius);
		background: var(--primary);
		color: white;
		font-size: 1rem;
		font-weight: 500;
		cursor: pointer;
		font-family: inherit;
		transition: background 0.15s;
	}

	.action-btn:hover:not(:disabled) {
		background: var(--primary-hover);
	}

	.action-btn:disabled {
		opacity: 0.4;
		cursor: not-allowed;
	}

	.action-btn.secondary {
		background: var(--surface);
		color: var(--text);
		border: 1px solid var(--border);
	}

	.feedback {
		font-size: 1.1rem;
		font-weight: 500;
		text-align: center;
		padding: 0.75rem 1rem;
		border-radius: var(--radius);
		width: 100%;
	}

	.feedback.correct {
		background: #22c55e20;
		color: #22c55e;
	}

	.feedback.wrong {
		background: #ef444420;
		color: #ef4444;
	}

	.score {
		font-size: 1.5rem;
		font-weight: 600;
		color: var(--text);
	}
</style>
