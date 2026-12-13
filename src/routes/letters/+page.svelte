<script lang="ts">
	import { base } from '$app/paths';
	import {
		getKana,
		hiragana,
		hiraganaDakuten,
		hiraganaYoon,
		katakana,
		type KanaChar,
		type KanaSet
	} from '$lib/data/kana';
	import { SRSDeck } from '$lib/srs';
	import { speakJapanese } from '$lib/audio';

	type Mode = 'chart' | 'quiz';
	type Direction = 'forward' | 'reverse';

	let mode = $state<Mode>('chart');
	let chartTab = $state<'hiragana' | 'katakana' | 'dakuten' | 'yoon'>('hiragana');
	let selectedSet = $state<KanaSet>('hiragana');
	let direction = $state<Direction>('forward');
	let missedOnly = $state(false);

	// Quiz state
	let deck = $state<SRSDeck | null>(null);
	let queue = $state<KanaChar[]>([]);
	let current = $state<KanaChar | null>(null);
	let input = $state('');
	let choices = $state<KanaChar[]>([]);
	let selectedChoice = $state<string | null>(null);
	let feedback = $state<'none' | 'correct' | 'wrong'>('none');
	let sessionTotal = $state(0);
	let sessionCorrect = $state(0);
	let inputEl = $state<HTMLInputElement | null>(null);

	let chartItems = $derived(
		chartTab === 'hiragana'
			? hiragana
			: chartTab === 'katakana'
				? katakana
				: chartTab === 'dakuten'
					? hiraganaDakuten
					: hiraganaYoon
	);

	function shuffle<T>(arr: T[]): T[] {
		const copy = [...arr];
		for (let i = copy.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[copy[i], copy[j]] = [copy[j], copy[i]];
		}
		return copy;
	}

	function getMissMap(): Record<string, number> {
		if (typeof localStorage === 'undefined') return {};
		try {
			const raw = localStorage.getItem('letters:stats');
			if (!raw) return {};
			const parsed = JSON.parse(raw) as Record<string, { wrong?: number }>;
			const out: Record<string, number> = {};
			for (const [k, v] of Object.entries(parsed)) {
				if (v?.wrong) out[k] = v.wrong;
			}
			return out;
		} catch {
			return {};
		}
	}

	function recordStat(char: string, correct: boolean) {
		if (typeof localStorage === 'undefined') return;
		try {
			const raw = localStorage.getItem('letters:stats');
			const stats = raw ? JSON.parse(raw) : {};
			const prev = stats[char] ?? { total: 0, correct: 0, wrong: 0 };
			stats[char] = {
				total: prev.total + 1,
				correct: prev.correct + (correct ? 1 : 0),
				wrong: prev.wrong + (correct ? 0 : 1)
			};
			localStorage.setItem('letters:stats', JSON.stringify(stats));
		} catch {
			// ignore
		}
	}

	function startQuiz(set: KanaSet, dir: Direction, onlyMissed = false) {
		selectedSet = set;
		direction = dir;
		missedOnly = onlyMissed;
		deck = new SRSDeck(`letters:${set}`);
		const all = getKana(set);

		let pool = all;
		if (onlyMissed) {
			const misses = getMissMap();
			const missed = all.filter((k) => (misses[k.char] ?? 0) > 0);
			pool = missed.length > 0 ? missed : all;
		} else {
			const dueSet = new Set(deck.getDueCards(all.map((k) => k.char)));
			const due = all.filter((k) => dueSet.has(k.char));
			pool = due.length > 0 ? due : all;
		}

		queue = shuffle(pool);
		sessionTotal = 0;
		sessionCorrect = 0;
		mode = 'quiz';
		loadCard();
	}

	function loadCard() {
		if (queue.length === 0) {
			current = null;
			return;
		}
		current = queue[0];
		input = '';
		selectedChoice = null;
		feedback = 'none';

		if (direction === 'reverse') {
			const all = getKana(selectedSet);
			const distractors = shuffle(all.filter((k) => k.char !== current?.char && k.romaji !== current?.romaji)).slice(0, 3);
			choices = shuffle([current, ...distractors]);
		} else {
			setTimeout(() => inputEl?.focus(), 20);
		}
	}

	function acceptRomaji(typed: string, expected: string): boolean {
		const clean = typed.trim().toLowerCase();
		if (clean === expected) return true;
		if (expected === 'shi' && clean === 'si') return true;
		if (expected === 'chi' && clean === 'ti') return true;
		if (expected === 'tsu' && clean === 'tu') return true;
		if (expected === 'fu' && clean === 'hu') return true;
		if (expected === 'wo' && clean === 'o') return true;
		if (expected === 'ji' && (clean === 'zi' || clean === 'di')) return true;
		if (expected === 'zu' && clean === 'du') return true;
		return false;
	}

	function submitForward() {
		if (!current || feedback !== 'none' || !input.trim()) return;
		const ok = acceptRomaji(input, current.romaji);
		finishAnswer(ok);
	}

	function pickReverse(choice: KanaChar) {
		if (!current || feedback !== 'none') return;
		selectedChoice = choice.char;
		finishAnswer(choice.char === current.char);
	}

	function finishAnswer(ok: boolean) {
		if (!current) return;
		feedback = ok ? 'correct' : 'wrong';
		sessionTotal += 1;
		if (ok) sessionCorrect += 1;
		recordStat(current.char, ok);
		deck?.review(current.char, ok ? 5 : 1);
		speakJapanese(current.char);

		if (ok) {
			setTimeout(() => advance(), 480);
		}
	}

	function advance() {
		if (!current) return;
		const rest = queue.slice(1);
		if (feedback === 'wrong') {
			rest.splice(Math.min(3, rest.length), 0, current);
		}
		queue = rest;
		loadCard();
	}

	function handleQuizKey(e: KeyboardEvent) {
		if (mode !== 'quiz') return;
		if (e.key === 'Enter' && feedback !== 'none') {
			e.preventDefault();
			advance();
		}
		if (direction === 'reverse' && feedback === 'none') {
			const idx = Number(e.key) - 1;
			if (idx >= 0 && idx < choices.length) {
				e.preventDefault();
				pickReverse(choices[idx]);
			}
		}
	}
</script>

<svelte:window onkeydown={handleQuizKey} />

<div class="lab-header">
	<div>
		<span class="badge badge-indigo">Stage 1 Companion Lab</span>
		<h1 class="jp-serif">Kana Mastery Lab <span class="sub-jp">仮名</span></h1>
		<p class="lab-desc">
			Click any character to hear native pronunciation, or drill Hiragana, Katakana, Dakuten, and
			Yōon with SM-2 spaced repetition.
		</p>
	</div>

	<div class="lab-actions">
		<button
			type="button"
			class="btn"
			class:btn-primary={mode === 'chart'}
			onclick={() => (mode = 'chart')}
		>
			Audio Chart
		</button>
		<button
			type="button"
			class="btn"
			class:btn-primary={mode === 'quiz' && direction === 'forward' && !missedOnly}
			onclick={() => startQuiz(chartTab, 'forward')}
		>
			SRS Type Quiz
		</button>
		<button
			type="button"
			class="btn"
			class:btn-primary={mode === 'quiz' && direction === 'reverse'}
			onclick={() => startQuiz(chartTab, 'reverse')}
		>
			Reverse Choice
		</button>
		<button
			type="button"
			class="btn"
			class:btn-primary={mode === 'quiz' && missedOnly}
			onclick={() => startQuiz(chartTab, 'forward', true)}
		>
			Missed Only
		</button>
	</div>
</div>

<div class="set-tabs card">
	<div class="tabs-left">
		{#each [
			{ id: 'hiragana', label: 'Hiragana (あ–ん)' },
			{ id: 'katakana', label: 'Katakana (ア–ン)' },
			{ id: 'dakuten', label: 'Dakuten (が・ぱ)' },
			{ id: 'yoon', label: 'Yōon Glides (きゃ)' }
		] as tab}
			<button
				type="button"
				class="chip"
				class:active={chartTab === tab.id}
				onclick={() => {
					chartTab = tab.id as typeof chartTab;
					if (mode === 'quiz') startQuiz(chartTab, direction, missedOnly);
				}}
			>
				{tab.label}
			</button>
		{/each}
	</div>
	<a href={`${base}/tutor?stage=kana-phonology`} class="btn btn-sm">
		Test Phonology in Socratic Tutor →
	</a>
</div>

{#if mode === 'chart'}
	<section class="kana-grid card">
		{#each chartItems as item}
			<button
				type="button"
				class="kana-tile"
				onclick={() => speakJapanese(item.char)}
				title={`Listen to ${item.char} (${item.romaji})`}
			>
				<span class="kana-char jp-serif">{item.char}</span>
				<span class="kana-romaji mono">{item.romaji}</span>
			</button>
		{/each}
	</section>
{:else}
	<section class="quiz-card card">
		{#if current}
			<div class="quiz-top">
				<span class="badge badge-primary">
					{selectedSet.toUpperCase()} · {direction === 'forward' ? 'Type Romaji' : 'Pick Kana'}
					{missedOnly ? ' · Missed' : ''}
				</span>
				<span class="mono quiz-score">
					{sessionCorrect}/{sessionTotal} · {queue.length} left
				</span>
			</div>

			<div class="quiz-display">
				{#if direction === 'forward'}
					<div class="big-char jp-serif">{current.char}</div>
					<button type="button" class="btn btn-ghost btn-sm" onclick={() => speakJapanese(current?.char ?? '')}>
						🔊 Hear Sound
					</button>
				{:else}
					<div class="big-romaji mono">{current.romaji}</div>
					<button type="button" class="btn btn-ghost btn-sm" onclick={() => speakJapanese(current?.char ?? '')}>
						🔊 Hear Sound
					</button>
				{/if}
			</div>

			{#if direction === 'forward'}
				<form
					class="type-form"
					onsubmit={(e) => {
						e.preventDefault();
						submitForward();
					}}
				>
					<input
						bind:this={inputEl}
						bind:value={input}
						placeholder="Type romaji and press Enter…"
						autocomplete="off"
						autocapitalize="none"
						disabled={feedback !== 'none'}
					/>
					<button type="submit" class="btn btn-primary" disabled={feedback !== 'none' || !input.trim()}>
						Check
					</button>
				</form>
			{:else}
				<div class="choice-grid">
					{#each choices as ch, i}
						<button
							type="button"
							class="choice-btn jp-serif"
							class:correct={feedback !== 'none' && ch.char === current.char}
							class:wrong={feedback === 'wrong' && selectedChoice === ch.char}
							onclick={() => pickReverse(ch)}
							disabled={feedback !== 'none'}
						>
							<span class="choice-idx mono">{i + 1}</span>
							<span>{ch.char}</span>
						</button>
					{/each}
				</div>
			{/if}

			{#if feedback === 'wrong'}
				<div class="wrong-box">
					<span>
						Answer: <strong class="jp-serif">{current.char}</strong> = <strong class="mono">{current.romaji}</strong>
					</span>
					<button type="button" class="btn btn-primary btn-sm" onclick={advance}>
						Continue (Enter) →
					</button>
				</div>
			{/if}
		{:else}
			<div class="done-box">
				<h2 class="jp-serif">Kana Session Complete!</h2>
				<p>Score: {sessionCorrect}/{sessionTotal}</p>
				<div class="done-actions">
					<button type="button" class="btn btn-primary" onclick={() => startQuiz(selectedSet, direction, missedOnly)}>
						Practice Again
					</button>
					<a href={`${base}/tutor?stage=kana-phonology`} class="btn">Socratic Phonology Check →</a>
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

	.set-tabs {
		padding: 0.75rem 1rem;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-bottom: 1.1rem;
	}

	.tabs-left {
		display: flex;
		gap: 0.35rem;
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

	.btn-sm {
		padding: 0.36rem 0.7rem;
		font-size: 0.8rem;
	}

	.kana-grid {
		padding: 1.15rem;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
		gap: 0.6rem;
	}

	.kana-tile {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 0.8rem 0.4rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border);
		background: var(--surface-alt);
		color: var(--text);
		gap: 0.2rem;
		transition: border-color 0.15s, transform 0.1s;
	}

	.kana-tile:hover {
		border-color: var(--primary);
		transform: translateY(-1px);
	}

	.kana-char {
		font-size: 1.75rem;
		line-height: 1.15;
	}

	.kana-romaji {
		font-size: 0.76rem;
		color: var(--text-secondary);
	}

	.quiz-card {
		max-width: 560px;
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

	.quiz-display {
		text-align: center;
		padding: 1.2rem 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
	}

	.big-char {
		font-size: 5rem;
		line-height: 1.1;
	}

	.big-romaji {
		font-size: 3.2rem;
		font-weight: 700;
		line-height: 1.15;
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
		outline: none;
	}

	.type-form input:focus {
		border-color: var(--primary);
	}

	.choice-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.65rem;
	}

	.choice-btn {
		position: relative;
		padding: 1.1rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--surface-alt);
		color: var(--text);
		font-size: 1.8rem;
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
		top: 0.45rem;
		left: 0.6rem;
		font-size: 0.72rem;
		color: var(--text-muted);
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
		font-size: 0.9rem;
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
