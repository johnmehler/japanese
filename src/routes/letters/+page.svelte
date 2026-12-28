<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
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
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';

	type Mode = 'chart' | 'grind';
	type Direction = 'forward' | 'reverse';
	type GrindFilter = 'weak' | 'unmastered' | 'endless' | 'all';
	type ChartFilter = 'all' | 'weak' | 'known' | 'unseen';

	let mastery = $state<MasteryMap>({});
	let mode = $state<Mode>('chart');
	let showManual = $state(false);
	let selectedSet = $state<KanaSet>('hiragana');
	let chartFilter = $state<ChartFilter>('all');
	let direction = $state<Direction>('forward');
	let grindFilter = $state<GrindFilter>('weak');
	let activeLessonLabel = $state('');

	// Grind state
	let queue = $state<KanaChar[]>([]);
	let sessionHits = $state<Record<string, number>>({});
	let current = $state<KanaChar | null>(null);
	let input = $state('');
	let choices = $state<KanaChar[]>([]);
	let selectedChoice = $state<string | null>(null);
	let feedback = $state<'none' | 'correct' | 'wrong'>('none');
	let autoAdvanceTimer: ReturnType<typeof setTimeout> | null = null;

	function clearAutoAdvance() {
		if (autoAdvanceTimer) {
			clearTimeout(autoAdvanceTimer);
			autoAdvanceTimer = null;
		}
	}

	onDestroy(() => {
		clearAutoAdvance();
	});
	let sessionTotal = $state(0);
	let sessionCorrect = $state(0);
	let inputEl = $state<HTMLInputElement | null>(null);

	onMount(() => {
		mastery = loadMasteryMap();
		const onSyncUpdate = () => {
			if (mode === 'chart') {
				mastery = loadMasteryMap();
			}
		};
		window.addEventListener(SYNC_UPDATED_EVENT, onSyncUpdate);
		return () => window.removeEventListener(SYNC_UPDATED_EVENT, onSyncUpdate);
	});

	function kanaKey(char: string): string {
		return `kana:${char}`;
	}

	let setItems = $derived(
		selectedSet === 'hiragana'
			? hiragana
			: selectedSet === 'katakana'
				? katakana
				: selectedSet === 'dakuten'
					? hiraganaDakuten
					: selectedSet === 'yoon'
						? hiraganaYoon
						: [...hiragana, ...katakana]
	);

	let counts = $derived(countByStatus(mastery, setItems.map((k) => kanaKey(k.char))));

	let visibleChartItems = $derived(
		setItems.filter((item) => {
			const rec = getRecord(mastery, kanaKey(item.char));
			if (chartFilter === 'weak') return isWeakOrFlagged(rec);
			if (chartFilter === 'known') return rec.status === 'known';
			if (chartFilter === 'unseen') return rec.status === 'unseen' || rec.status === 'learning';
			return true;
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

	function toggleKnow(char: string, status: 'known' | 'flagged', e?: Event) {
		e?.stopPropagation();
		mastery = setManualStatus(mastery, kanaKey(char), status);
	}

	function pickWeightedNext(pool: KanaChar[], avoidChar?: string): KanaChar {
		const candidates = pool.length > 1 ? pool.filter((k) => k.char !== avoidChar) : pool;
		const weights = candidates.map((k) => {
			const rec = getRecord(mastery, kanaKey(k.char));
			if (rec.status === 'flagged') return 6;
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

	const orderedKanaSets: { id: KanaSet; label: string; items: KanaChar[] }[] = [
		{ id: 'hiragana', label: 'Hiragana', items: hiragana },
		{ id: 'dakuten', label: 'Dakuten', items: hiraganaDakuten },
		{ id: 'yoon', label: 'Yōon Glides', items: hiraganaYoon },
		{ id: 'katakana', label: 'Katakana', items: katakana }
	];

	let nextLessonPreview = $derived.by(() => {
		const allKana = [...hiragana, ...hiraganaDakuten, ...hiraganaYoon, ...katakana];
		const dueAll = allKana.filter((k) => {
			const rec = getRecord(mastery, kanaKey(k.char));
			return isDueForSrs(rec) && !isWeakOrFlagged(rec);
		});
		const weakAll = allKana
			.filter((k) => isWeakOrFlagged(getRecord(mastery, kanaKey(k.char))))
			.sort(
				(a, b) =>
					weaknessScore(getRecord(mastery, kanaKey(b.char))) -
					weaknessScore(getRecord(mastery, kanaKey(a.char)))
			);

		const weakPick = weakAll.slice(0, 5);
		const duePick = dueAll.slice(0, 4);
		const usedChars = new Set([...weakPick, ...duePick].map((k) => k.char));

		const frontier =
			orderedKanaSets.find((s) =>
				s.items.some((k) => getRecord(mastery, kanaKey(k.char)).status !== 'known')
			) ?? orderedKanaSets[0];

		const newPick = frontier.items
			.filter((k) => !usedChars.has(k.char) && getRecord(mastery, kanaKey(k.char)).status !== 'known')
			.slice(0, 8);

		const items = [...weakPick, ...duePick, ...newPick];
		const finalItems = items.length > 0 ? items : shuffle(allKana).slice(0, 10);

		const parts: string[] = [];
		if (weakPick.length > 0) parts.push(`${weakPick.length} weak`);
		if (duePick.length > 0) parts.push(`${duePick.length} due SM-2`);
		if (newPick.length > 0) parts.push(`${newPick.length} new ${frontier.label}`);
		const summary =
			parts.length > 0 ? parts.join(' + ') : `10-card mixed retention review`;

		return {
			frontierSet: frontier.id,
			frontierLabel: frontier.label,
			items: finalItems,
			summary,
			weakCount: weakPick.length,
			newCount: newPick.length
		};
	});

	function startNextLesson() {
		const plan = nextLessonPreview;
		selectedSet = plan.frontierSet;
		grindFilter = plan.weakCount > 0 ? 'weak' : 'unmastered';
		activeLessonLabel = `Next Lesson · ${plan.summary}`;
		queue = shuffle(plan.items);
		sessionHits = {};
		sessionTotal = 0;
		sessionCorrect = 0;
		mode = 'grind';
		loadCard();
	}

	function startGrind(filter: GrindFilter) {
		grindFilter = filter;
		activeLessonLabel = '';
		const all = getKana(selectedSet);
		let pool: KanaChar[] = [];

		if (filter === 'weak') {
			pool = all
				.filter((k) => isWeakOrFlagged(getRecord(mastery, kanaKey(k.char))))
				.sort(
					(a, b) =>
						weaknessScore(getRecord(mastery, kanaKey(b.char))) -
						weaknessScore(getRecord(mastery, kanaKey(a.char)))
				);
			if (pool.length === 0) {
				pool = all.filter((k) => getRecord(mastery, kanaKey(k.char)).status !== 'known');
			}
		} else if (filter === 'unmastered') {
			pool = all.filter((k) => getRecord(mastery, kanaKey(k.char)).status !== 'known');
		} else {
			pool = all;
		}

		if (pool.length === 0) pool = all;

		// In weak-kana grind, repeat each weak kana until 2 clean hits in a row
		queue = filter === 'endless' ? [pickWeightedNext(pool)] : shuffle(pool);
		sessionHits = {};
		sessionTotal = 0;
		sessionCorrect = 0;
		mode = 'grind';
		loadCard();
	}

	function getScriptPoolForChar(ch: string): KanaChar[] {
		if (hiraganaYoon.some((k) => k.char === ch)) return hiraganaYoon;
		if (hiraganaDakuten.some((k) => k.char === ch)) return hiraganaDakuten;
		if (katakana.some((k) => k.char === ch)) return katakana;
		if (hiragana.some((k) => k.char === ch)) return hiragana;
		return getKana(selectedSet);
	}

	function loadCard() {
		clearAutoAdvance();
		if (queue.length === 0) {
			current = null;
			return;
		}
		current = queue[0];
		input = '';
		selectedChoice = null;
		feedback = 'none';

		if (direction === 'reverse') {
			const scriptPool = getScriptPoolForChar(current.char);
			const distractors = shuffle(
				scriptPool.filter((k) => k.char !== current?.char && k.romaji !== current?.romaji)
			).slice(0, 3);
			choices = shuffle([current, ...distractors]);
		} else {
			setTimeout(() => inputEl?.focus(), 20);
		}
	}

	function acceptRomaji(typed: string, expected: string): boolean {
		const clean = typed.trim().toLowerCase();
		if (clean === expected) return true;
		const aliases: Record<string, string[]> = {
			shi: ['si'],
			chi: ['ti'],
			tsu: ['tu'],
			fu: ['hu'],
			wo: ['o'],
			n: ['nn'],
			ji: ['zi', 'di'],
			zu: ['du', 'dzu'],
			sha: ['sya'],
			shu: ['syu'],
			sho: ['syo'],
			cha: ['tya', 'cya'],
			chu: ['tyu', 'cyu'],
			cho: ['tyo', 'cyo'],
			ja: ['zya', 'jya'],
			ju: ['zyu', 'jyu'],
			jo: ['zyo', 'jyo']
		};
		return aliases[expected]?.includes(clean) ?? false;
	}

	function submitForward() {
		if (!current || feedback !== 'none' || !input.trim()) return;
		finishAnswer(acceptRomaji(input, current.romaji));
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
		if (ok) {
			sessionCorrect += 1;
			sessionHits = { ...sessionHits, [current.char]: (sessionHits[current.char] ?? 0) + 1 };
		} else {
			sessionHits = { ...sessionHits, [current.char]: 0 };
			logMistake(loadMistakeLog(), {
				key: kanaKey(current.char),
				label: current.char,
				expected: current.romaji,
				category: 'kana',
				wrongInput: direction === 'forward' ? input : selectedChoice ?? '',
				audioText: current.char
			});
		}
		mastery = recordAttempt(mastery, kanaKey(current.char), ok);
		speakJapanese(current.char);

		if (ok) {
			clearAutoAdvance();
			autoAdvanceTimer = setTimeout(() => advance(), 420);
		}
	}

	function advance() {
		clearAutoAdvance();
		if (!current) return;
		const finished = current;

		if (grindFilter === 'endless') {
			const all = getKana(selectedSet);
			const remaining = queue.slice(1);
			if (feedback === 'wrong') {
				if (remaining.length === 0) {
					remaining.push(pickWeightedNext(all, finished.char));
				}
				remaining.splice(Math.min(1, remaining.length), 0, finished);
			}
			queue = remaining.length > 0 ? remaining : [pickWeightedNext(all, finished.char)];
			loadCard();
			return;
		}

		const rest = queue.slice(1);
		const requiredHits = grindFilter === 'weak' ? 2 : 1;
		const hits = sessionHits[finished.char] ?? 0;

		if (feedback === 'wrong') {
			// Missed kana comes right back 2 cards later AND again further down
			rest.splice(Math.min(2, rest.length), 0, finished);
		} else if (hits < requiredHits) {
			// Needs 2 clean hits in weak-grind mode to stick
			rest.splice(Math.min(3, rest.length), 0, finished);
		}

		queue = rest;
		loadCard();
	}

	function markCurrentKnownAndSkip() {
		if (!current || feedback !== 'none') return;
		clearAutoAdvance();
		mastery = setManualStatus(mastery, kanaKey(current.char), 'known');
		queue = queue.slice(1);
		if (grindFilter === 'endless' && queue.length === 0) {
			queue = [pickWeightedNext(getKana(selectedSet), current.char)];
		}
		loadCard();
	}

	function flagCurrentWeak() {
		if (!current) return;
		mastery = setManualStatus(mastery, kanaKey(current.char), 'flagged');
	}

	function handleQuizKey(e: KeyboardEvent) {
		if (mode !== 'grind' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
		const target = e.target as HTMLElement | null;
		const isButtonFocused = target?.tagName === 'BUTTON' || target?.tagName === 'A';
		if (e.key === 'Enter' && feedback === 'wrong' && !isButtonFocused) {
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
		<h1>Kana <span class="sub-jp">仮名</span></h1>
		<p class="lab-desc">
			High-repetition kana training. Start your next adaptive lesson or pick a specific set below.
		</p>
	</div>
	{#if mode === 'grind'}
		<button
			type="button"
			class="btn"
			onclick={() => {
				clearAutoAdvance();
				mode = 'chart';
			}}
		>
			← Back to Kana
		</button>
	{/if}
</div>

{#if mode === 'chart'}
	<section class="next-lesson-card card">
		<div class="nl-main">
			<span class="badge badge-primary">Recommended Next</span>
			<h2>{nextLessonPreview.frontierLabel} Lesson</h2>
			<p class="nl-summary">
				{nextLessonPreview.summary} · tracked in <code>localStorage</code> with repeat reinforcement on misses.
			</p>
		</div>
		<div class="nl-actions">
			<button type="button" class="btn btn-primary btn-xl" onclick={startNextLesson}>
				Next Lesson →
			</button>
			<button
				type="button"
				class="btn"
				onclick={() => (showManual = !showManual)}
			>
				{showManual ? 'Hide custom options' : 'Choose specific kana'}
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
				<span>Not Sticking ✗</span>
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

		<div class="set-tabs card">
			<div class="tabs-left">
				{#each [
					{ id: 'hiragana', label: 'Hiragana (46)' },
					{ id: 'katakana', label: 'Katakana (46)' },
					{ id: 'dakuten', label: 'Dakuten (25)' },
					{ id: 'yoon', label: 'Yōon (33)' },
					{ id: 'both', label: 'All Hira + Kata' }
				] as tab}
					<button
						type="button"
						class="chip"
						class:active={selectedSet === tab.id}
						onclick={() => (selectedSet = tab.id as KanaSet)}
					>
						{tab.label}
					</button>
				{/each}
			</div>

			<div class="tabs-right">
				<button type="button" class="btn btn-sm btn-primary" onclick={() => startGrind('weak')}>
					Practice Weak ({counts.weak})
				</button>
				<button type="button" class="btn btn-sm" onclick={() => startGrind('unmastered')}>
					Unlearned
				</button>
				<button type="button" class="btn btn-sm" onclick={() => startGrind('endless')}>
					Endless
				</button>
				<div class="dir-toggle" role="group" aria-label="Quiz Direction">
					<button
						type="button"
						class:active={direction === 'forward'}
						onclick={() => (direction = 'forward')}
					>
						Type
					</button>
					<button
						type="button"
						class:active={direction === 'reverse'}
						onclick={() => (direction = 'reverse')}
					>
						Choice
					</button>
				</div>
			</div>
		</div>

		<div class="chart-filter-bar">
			<div class="filter-pills">
				<button type="button" class="chip" class:active={chartFilter === 'all'} onclick={() => (chartFilter = 'all')}>
					All ({setItems.length})
				</button>
				<button type="button" class="chip" class:active={chartFilter === 'weak'} onclick={() => (chartFilter = 'weak')}>
					Not Sticking ({counts.weak})
				</button>
				<button type="button" class="chip" class:active={chartFilter === 'known'} onclick={() => (chartFilter = 'known')}>
					Known ✓ ({counts.known})
				</button>
				<button type="button" class="chip" class:active={chartFilter === 'unseen'} onclick={() => (chartFilter = 'unseen')}>
					Unseen / Learning ({counts.unseen + counts.learning})
				</button>
			</div>
			<span class="chart-hint">Click a kana to hear it · Use ✓ / ✗ to mark what sticks</span>
		</div>

		<section class="kana-grid card">
			{#each visibleChartItems as item (item.char)}
				{@const rec = getRecord(mastery, kanaKey(item.char))}
				{@const isKnown = rec.status === 'known'}
				{@const isWeak = isWeakOrFlagged(rec)}
				<div
					class="kana-tile"
					class:is-known={isKnown}
					class:is-weak={isWeak}
				>
					<button
						type="button"
						class="tile-sound-area"
						onclick={() => speakJapanese(item.char)}
						title={`Listen to ${item.char} (${item.romaji})`}
					>
						<span class="kana-char">{item.char}</span>
						<span class="kana-romaji mono">{item.romaji}</span>
						{#if rec.correct > 0 || rec.wrong > 0}
							<span class="tile-record mono">
								<span class="ok-c">✓{rec.correct}</span>
								<span class="bad-c">✗{rec.wrong}</span>
							</span>
						{/if}
					</button>

					<div class="tile-mark-row">
						<button
							type="button"
							class="mark-btn know"
							class:active={isKnown}
							onclick={(e) => toggleKnow(item.char, 'known', e)}
							title="Mark as Known"
						>
							✓
						</button>
						<button
							type="button"
							class="mark-btn flag"
							class:active={isWeak}
							onclick={(e) => toggleKnow(item.char, 'flagged', e)}
							title="Mark as Not Sticking (Grind)"
						>
							✗
						</button>
					</div>
				</div>
			{/each}
			{#if visibleChartItems.length === 0}
				<p class="empty-note">No kana in this filter. Switch filter or start your Next Lesson!</p>
			{/if}
		</section>
	{/if}
{:else}
	<section class="quiz-card card">
		{#if current}
			{@const rec = getRecord(mastery, kanaKey(current.char))}
			<div class="quiz-top">
				<span class="badge badge-primary">
					{activeLessonLabel ||
						(grindFilter === 'endless'
							? 'Endless Practice'
							: grindFilter === 'weak'
								? 'Weak Kana (2× to clear)'
								: 'Unlearned Kana')}
				</span>
				<span class="mono quiz-score">
					{sessionCorrect}/{sessionTotal} reps
					{#if grindFilter !== 'endless'}· {queue.length} left{/if}
				</span>
			</div>

			<div class="card-record-bar">
				<span class="mono rec-stats">
					History: <strong class="ok-c">✓{rec.correct}</strong> /
					<strong class="bad-c">✗{rec.wrong}</strong>
					{#if rec.status === 'flagged'}· <span class="bad-c">Flagged</span>{/if}
				</span>
				<div class="card-mark-btns">
					<button type="button" class="btn btn-xs" onclick={markCurrentKnownAndSkip}>
						✓ I know this
					</button>
					<button type="button" class="btn btn-xs" onclick={flagCurrentWeak}>
						✗ Flag to grind
					</button>
				</div>
			</div>

			<div class="quiz-display">
				{#if direction === 'forward'}
					<div class="big-char">{current.char}</div>
				{:else}
					<div class="big-romaji mono">{current.romaji}</div>
				{/if}
				<button
					type="button"
					class="btn btn-ghost btn-sm"
					onclick={() => speakJapanese(current?.char ?? '')}
				>
					🔊 Hear Sound
				</button>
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
						placeholder="Type romaji + Enter…"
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
							class="choice-btn"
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
						Answer: <strong>{current.char}</strong> = <strong class="mono">{current.romaji}</strong>
						(re-queued for another rep)
					</span>
					<button type="button" class="btn btn-primary btn-sm" onclick={advance}>
						Next (Enter) →
					</button>
				</div>
			{/if}
		{:else}
			<div class="done-box">
				<h2>Lesson Complete</h2>
				<p>You nailed {sessionCorrect}/{sessionTotal} reps.</p>
				<div class="done-actions">
					<button type="button" class="btn btn-primary" onclick={startNextLesson}>
						Next Lesson →
					</button>
					<button type="button" class="btn" onclick={() => { mode = 'chart'; showManual = true; }}>
						Choose Specific Kana
					</button>
					<a href={`${base}/tutor?stage=kana-phonology`} class="btn">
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
		max-width: 58ch;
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

	.set-tabs {
		padding: 0.75rem 1rem;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-bottom: 1rem;
	}

	.tabs-left,
	.tabs-right,
	.filter-pills {
		display: flex;
		gap: 0.35rem;
		flex-wrap: wrap;
		align-items: center;
	}

	.chip {
		padding: 0.35rem 0.75rem;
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

	.chart-filter-bar {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-bottom: 0.75rem;
	}

	.chart-hint {
		font-size: 0.8rem;
		color: var(--text-muted);
	}

	.kana-grid {
		padding: 1.1rem;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
		gap: 0.65rem;
	}

	.kana-tile {
		display: flex;
		flex-direction: column;
		border-radius: var(--radius-sm);
		border: 1.5px solid var(--border);
		background: var(--surface-alt);
		overflow: hidden;
		transition: border-color 0.15s;
	}

	.kana-tile.is-known {
		border-color: var(--success);
		background: color-mix(in srgb, var(--success-soft) 55%, var(--surface));
	}

	.kana-tile.is-weak {
		border-color: var(--primary);
		background: color-mix(in srgb, var(--primary-soft) 65%, var(--surface));
	}

	.tile-sound-area {
		border: none;
		background: transparent;
		color: var(--text);
		padding: 0.7rem 0.35rem 0.45rem;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.15rem;
	}

	.kana-char {
		font-size: 2rem;
		line-height: 1.15;
		font-weight: 500;
	}

	.kana-romaji {
		font-size: 0.82rem;
		color: var(--text-secondary);
	}

	.tile-record {
		font-size: 0.68rem;
		display: flex;
		gap: 0.35rem;
		margin-top: 0.1rem;
	}

	.ok-c {
		color: var(--success);
	}

	.bad-c {
		color: var(--primary);
	}

	.tile-mark-row {
		display: grid;
		grid-template-columns: 1fr 1fr;
		border-top: 1px solid var(--border);
	}

	.mark-btn {
		border: none;
		background: transparent;
		padding: 0.28rem 0;
		font-size: 0.78rem;
		font-weight: 700;
		color: var(--text-muted);
	}

	.mark-btn:first-child {
		border-right: 1px solid var(--border);
	}

	.mark-btn.know:hover,
	.mark-btn.know.active {
		background: var(--success);
		color: #fff;
	}

	.mark-btn.flag:hover,
	.mark-btn.flag.active {
		background: var(--primary);
		color: #fff;
	}

	.empty-note {
		grid-column: 1 / -1;
		text-align: center;
		color: var(--text-muted);
		padding: 1.5rem;
	}

	.quiz-card {
		max-width: 680px;
		margin: 0 auto;
		padding: 1.75rem 2rem;
		display: flex;
		flex-direction: column;
		gap: 1.15rem;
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
		font-size: 0.8rem;
	}

	.card-mark-btns {
		display: flex;
		gap: 0.35rem;
	}

	.btn-xs {
		padding: 0.26rem 0.55rem;
		font-size: 0.76rem;
	}

	.btn-sm {
		padding: 0.4rem 0.75rem;
		font-size: 0.84rem;
	}

	.quiz-score {
		font-size: 0.84rem;
		color: var(--text-secondary);
	}

	.quiz-display {
		text-align: center;
		padding: 1rem 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
	}

	.big-char {
		font-size: 5.5rem;
		line-height: 1.1;
	}

	.big-romaji {
		font-size: 3.4rem;
		font-weight: 700;
		line-height: 1.15;
	}

	.type-form {
		display: flex;
		gap: 0.6rem;
	}

	.type-form input {
		flex: 1;
		padding: 0.8rem 1rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--bg);
		color: var(--text);
		font-size: 1.2rem;
		text-align: center;
		outline: none;
	}

	.type-form input:focus {
		border-color: var(--primary);
	}

	.choice-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.7rem;
	}

	.choice-btn {
		position: relative;
		padding: 1.2rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--surface-alt);
		color: var(--text);
		font-size: 2rem;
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
		font-size: 0.74rem;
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
		font-size: 0.94rem;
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
