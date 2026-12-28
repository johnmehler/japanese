<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import { page } from '$app/stores';
	import {
		getN5VocabChapters,
		isReadingCorrect,
		n4Vocab,
		n5Vocab,
		type VocabItem,
		type VocabSet
	} from '$lib/data/vocab';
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
	import { getUnlockedKanjiSet, loadPathProgress } from '$lib/pathStore';
	import { computeLearnerKnowledgeProfile } from '$lib/learnerProfile';
	import { loadSocraticState } from '$lib/socratic';
	import { speakJapanese } from '$lib/audio';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import KanaInput from '$lib/components/KanaInput.svelte';
	import type { InputMode } from '$lib/kanaIme';

	type ScreenMode = 'browse' | 'study-set';
	type SetStage = 'list' | 'recognition' | 'recall' | 'sentences' | 'done';

	interface DrillCard {
		item: VocabItem;
		choices?: string[];
	}

	interface ChatMsg {
		id: string;
		role: 'user' | 'assistant';
		content: string;
	}

	const chapters = getN5VocabChapters();

	let mastery = $state<MasteryMap>({});
	let unlockedKanji = $state<Set<string>>(new Set());
	let activePathUnit = $state<number>(6);
	let showKanji = $state(false);
	let showBrowser = $state(false);
	let browserLevel = $state<'n5' | 'n4'>('n5');
	let browserFilter = $state<'all' | 'weak' | 'known' | 'unseen'>('all');
	let search = $state('');

	// 4-Stage Vocab Set Study State
	let mode = $state<ScreenMode>('browse');
	let setStage = $state<SetStage>('list');
	let activeSet = $state<VocabSet | null>(null);
	let activeSetTitle = $state('');
	let activeSetUnitOrder = $state(6);
	let isWeakDoubleDown = $state(false);

	// Stage 2 & 3 drill state
	let drillQueue = $state<DrillCard[]>([]);
	let currentCard = $state<DrillCard | null>(null);
	let recallInput = $state('');
	let recallImeMode = $state<InputMode>('hiragana');
	let recallInputEl = $state<KanaInput | null>(null);
	let selectedChoice = $state<string | null>(null);
	let feedback = $state<'none' | 'correct' | 'wrong'>('none');
	let peekedHint = $state(false);
	let stageTotal = $state(0);
	let stageDone = $state(0);
	let setMissedIds = $state<string[]>([]);

	// Stage 4 AI Sentence Practice state
	let sentenceMsgs = $state<ChatMsg[]>([]);
	let sentenceInput = $state('');
	let sentenceImeMode = $state<InputMode>('hiragana');
	let sentenceInputEl = $state<KanaInput | null>(null);
	let chatScrollEl = $state<HTMLDivElement | null>(null);
	let isStreaming = $state(false);
	let streamingText = $state('');
	let sentenceSummary = $state<string | null>(null);
	let sentenceError = $state<string | null>(null);
	let autoAdvanceTimer: ReturnType<typeof setTimeout> | null = null;
	let streamAbort: AbortController | null = null;

	function clearAutoAdvance() {
		if (autoAdvanceTimer) {
			clearTimeout(autoAdvanceTimer);
			autoAdvanceTimer = null;
		}
	}

	onDestroy(() => {
		clearAutoAdvance();
		streamAbort?.abort();
	});

	function vocabKey(id: string): string {
		return `vocab:${id}`;
	}

	onMount(() => {
		mastery = loadMasteryMap();
		const progress = loadPathProgress();
		unlockedKanji = getUnlockedKanjiSet(progress);

		// Default to learner's current path unit (clamped to 6-12) or URL param
		const paramUnit = Number($page.url.searchParams.get('pathUnit'));
		if (paramUnit >= 6 && paramUnit <= 12) {
			activePathUnit = paramUnit;
		} else {
			const currentOrder = progress.currentUnitIndex + 1;
			activePathUnit = Math.max(6, Math.min(12, currentOrder));
		}

		const onSyncUpdate = () => {
			if (mode === 'browse') {
				mastery = loadMasteryMap();
				unlockedKanji = getUnlockedKanjiSet(loadPathProgress());
			}
		};
		window.addEventListener(SYNC_UPDATED_EVENT, onSyncUpdate);

		const paramSet = $page.url.searchParams.get('set');
		if (paramSet) {
			for (const ch of chapters) {
				const found = ch.sets.find((s) => s.id.toLowerCase() === paramSet.toLowerCase());
				if (found) {
					activePathUnit = ch.pathUnit;
					openStudySet(found);
					break;
				}
			}
		} else if ($page.url.searchParams.get('mode') === 'weak') {
			startWeakDoubleDown();
		}

		return () => window.removeEventListener(SYNC_UPDATED_EVENT, onSyncUpdate);
	});

	let activeChapter = $derived(
		chapters.find((c) => c.pathUnit === activePathUnit) ?? chapters[0]
	);

	let n5Stats = $derived(countByStatus(mastery, n5Vocab.map((v) => vocabKey(v.id))));

	let weakAndDueWords = $derived.by(() => {
		const now = Date.now();
		return n5Vocab
			.filter((v) => {
				const rec = getRecord(mastery, vocabKey(v.id));
				return isWeakOrFlagged(rec) || isDueForSrs(rec, now);
			})
			.sort(
				(a, b) =>
					weaknessScore(getRecord(mastery, vocabKey(b.id))) -
					weaknessScore(getRecord(mastery, vocabKey(a.id)))
			);
	});

	let recommendedNextSet = $derived.by((): VocabSet => {
		// Look in activeChapter first, then all chapters 6..12 for first set with unmastered words
		const orderedChapters = [
			activeChapter,
			...chapters.filter((c) => c.pathUnit !== activeChapter.pathUnit)
		];
		for (const ch of orderedChapters) {
			for (const s of ch.sets) {
				const hasUnmastered = s.words.some(
					(w) => getRecord(mastery, vocabKey(w.id)).status !== 'known'
				);
				if (hasUnmastered) return s;
			}
		}
		return chapters[0].sets[0];
	});

	let browserPool = $derived(browserLevel === 'n4' ? n4Vocab : n5Vocab);
	let filteredBrowserWords = $derived(
		browserPool
			.filter((v) => {
				const rec = getRecord(mastery, vocabKey(v.id));
				if (browserFilter === 'weak' && !isWeakOrFlagged(rec)) return false;
				if (browserFilter === 'known' && rec.status !== 'known') return false;
				if (browserFilter === 'unseen' && rec.status !== 'unseen' && rec.status !== 'learning')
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
			.slice(0, 120)
	);

	function shuffle<T>(arr: T[]): T[] {
		const copy = [...arr];
		for (let i = copy.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[copy[i], copy[j]] = [copy[j], copy[i]];
		}
		return copy;
	}

	function displayWord(item: VocabItem): string {
		if (showKanji && item.word) return item.word;
		return item.kana || item.word;
	}

	function toggleWordStatus(id: string, status: 'known' | 'flagged') {
		mastery = setManualStatus(mastery, vocabKey(id), status);
	}

	function setStats(s: VocabSet) {
		return countByStatus(mastery, s.words.map((w) => vocabKey(w.id)));
	}

	function openStudySet(s: VocabSet) {
		clearAutoAdvance();
		streamAbort?.abort();
		isStreaming = false;
		activeSet = s;
		activeSetTitle = `Unit ${s.pathUnit} · ${s.label}`;
		activeSetUnitOrder = s.pathUnit;
		isWeakDoubleDown = false;
		setMissedIds = [];
		sentenceMsgs = [];
		sentenceSummary = null;
		sentenceError = null;
		setStage = 'list';
		mode = 'study-set';
	}

	function startWeakDoubleDown() {
		const batch = weakAndDueWords.slice(0, 15);
		if (batch.length === 0) {
			openStudySet(recommendedNextSet);
			return;
		}
		const synthetic: VocabSet = {
			id: 'weak-review',
			label: 'Weak & Due SM-2 Review',
			pathUnit: activePathUnit,
			words: batch
		};
		activeSet = synthetic;
		activeSetTitle = `Double Down · ${batch.length} Stubborn & Due Words`;
		activeSetUnitOrder = activePathUnit;
		isWeakDoubleDown = true;
		setMissedIds = [];
		sentenceMsgs = [];
		sentenceSummary = null;
		sentenceError = null;
		// Skip rote recognition for weak double-down: jump straight to Active Recall typing!
		startRecallStage(batch);
		mode = 'study-set';
	}

	function buildRecognitionCards(words: VocabItem[]): DrillCard[] {
		return shuffle(words).map((item) => {
			const distractors = shuffle(
				n5Vocab.filter((v) => v.id !== item.id && v.meaning !== item.meaning).map((v) => v.meaning)
			)
				.filter((m, idx, arr) => arr.indexOf(m) === idx)
				.slice(0, 3);
			return {
				item,
				choices: shuffle([item.meaning, ...distractors])
			};
		});
	}

	function startRecognitionStage() {
		if (!activeSet) return;
		const unmastered = activeSet.words.filter(
			(w) => getRecord(mastery, vocabKey(w.id)).status !== 'known'
		);
		const pool = unmastered.length > 0 ? unmastered : activeSet.words;
		drillQueue = buildRecognitionCards(pool);
		stageTotal = drillQueue.length;
		stageDone = 0;
		setStage = 'recognition';
		loadNextCard();
	}

	function startRecallStage(wordsOverride?: VocabItem[]) {
		const baseWords = wordsOverride ?? activeSet?.words ?? [];
		const unmastered = wordsOverride
			? baseWords
			: baseWords.filter((w) => getRecord(mastery, vocabKey(w.id)).status !== 'known');
		const pool = unmastered.length > 0 ? unmastered : baseWords;
		drillQueue = shuffle(pool).map((item) => ({ item }));
		stageTotal = drillQueue.length;
		stageDone = 0;
		setStage = 'recall';
		loadNextCard();
	}

	function loadNextCard() {
		clearAutoAdvance();
		if (drillQueue.length === 0) {
			currentCard = null;
			if (setStage === 'recognition') {
				startRecallStage();
			} else if (setStage === 'recall') {
				enterSentenceStage();
			}
			return;
		}
		currentCard = drillQueue[0];
		recallInput = '';
		selectedChoice = null;
		feedback = 'none';
		peekedHint = false;
		if (setStage === 'recall') {
			const targetKana = currentCard.item.kana || currentCard.item.word;
			const isKatakanaWord = /^[\u30a0-\u30ffー・\s]+$/.test(targetKana);
			recallImeMode = isKatakanaWord ? 'katakana' : 'hiragana';
			setTimeout(() => recallInputEl?.focus(), 20);
		}
	}

	function submitRecognitionChoice(choice: string) {
		if (!currentCard || feedback !== 'none') return;
		selectedChoice = choice;
		gradeCard(choice === currentCard.item.meaning, choice);
	}

	function submitRecallTyping() {
		if (!currentCard || feedback !== 'none' || !recallInput.trim()) return;
		const ok =
			!peekedHint && isReadingCorrect(recallInput, currentCard.item.kana, currentCard.item.romaji);
		gradeCard(ok, peekedHint ? '(peeked hint)' : recallInput);
	}

	function revealRecallHint() {
		if (!currentCard || feedback !== 'none') return;
		peekedHint = true;
		speakJapanese(currentCard.item.kana || currentCard.item.word);
		recallInputEl?.focus();
	}

	function gradeCard(ok: boolean, userInput: string) {
		if (!currentCard) return;
		const item = currentCard.item;
		feedback = ok ? 'correct' : 'wrong';
		mastery = recordAttempt(mastery, vocabKey(item.id), ok);
		speakJapanese(item.kana || item.word);

		if (!ok) {
			if (!setMissedIds.includes(item.id)) {
				setMissedIds = [...setMissedIds, item.id];
			}
			logMistake(loadMistakeLog(), {
				key: vocabKey(item.id),
				label: item.kana || item.word,
				expected: setStage === 'recall' ? `${item.kana} (${item.meaning})` : item.meaning,
				category: 'vocab',
				wrongInput: userInput,
				audioText: item.kana || item.word
			});
		} else {
			stageDone += 1;
			clearAutoAdvance();
			autoAdvanceTimer = setTimeout(() => advanceCard(), 460);
		}
	}

	function advanceCard() {
		clearAutoAdvance();
		if (!currentCard) return;
		const rest = drillQueue.slice(1);
		if (feedback === 'wrong') {
			const cardToRequeue =
				setStage === 'recognition'
					? buildRecognitionCards([currentCard.item])[0]
					: { item: currentCard.item };
			rest.splice(Math.min(2, rest.length), 0, cardToRequeue);
		}
		drillQueue = rest;
		loadNextCard();
	}

	function markCardKnownAndSkip() {
		if (!currentCard || feedback !== 'none') return;
		clearAutoAdvance();
		mastery = setManualStatus(mastery, vocabKey(currentCard.item.id), 'known');
		stageDone += 1;
		drillQueue = drillQueue.slice(1);
		loadNextCard();
	}

	async function enterSentenceStage() {
		setStage = 'sentences';
		sentenceMsgs = [];
		sentenceSummary = null;
		sentenceError = null;
		await streamSentenceTutor([]);
	}

	async function scrollChat() {
		await tick();
		if (chatScrollEl) chatScrollEl.scrollTop = chatScrollEl.scrollHeight;
	}

	function parseSentenceOutput(raw: string): {
		clean: string;
		passed: boolean;
		summary: string | null;
		mistakes: { label: string; expected: string; wrongInput: string }[];
	} {
		let passed = false;
		let summary: string | null = null;
		const mistakes: { label: string; expected: string; wrongInput: string }[] = [];

		const step1 = raw.replace(/<mistake>([\s\S]*?)<\/mistake>/g, (_, jsonStr: string) => {
			try {
				const p = JSON.parse(jsonStr.trim());
				if (typeof p.label === 'string' && typeof p.expected === 'string') {
					mistakes.push({
						label: p.label.trim(),
						expected: p.expected.trim(),
						wrongInput: typeof p.wrongInput === 'string' ? p.wrongInput.trim() : ''
					});
				}
			} catch {
				// ignore
			}
			return '';
		});

		const clean = step1
			.replace(/<vocab_check>([\s\S]*?)<\/vocab_check>/g, (_, jsonStr: string) => {
				try {
					const p = JSON.parse(jsonStr.trim());
					if (p.passed) {
						passed = true;
						summary = typeof p.summary === 'string' ? p.summary.trim() : null;
					}
				} catch {
					// ignore
				}
				return '';
			})
			.trim();

		return { clean, passed, summary, mistakes };
	}

	async function sendSentenceReply() {
		const text = sentenceInput.trim();
		if (!text || isStreaming) return;
		sentenceInput = '';
		const nextHistory: ChatMsg[] = [
			...sentenceMsgs,
			{ id: crypto.randomUUID(), role: 'user', content: text }
		];
		sentenceMsgs = nextHistory;
		await scrollChat();
		await streamSentenceTutor(nextHistory);
	}

	async function streamSentenceTutor(history: ChatMsg[]) {
		if (!activeSet) return;
		streamAbort?.abort();
		const controller = new AbortController();
		streamAbort = controller;
		const targetSetId = activeSet.id;

		isStreaming = true;
		streamingText = '';
		sentenceError = null;

		const missedWords = activeSet.words
			.filter((w) => setMissedIds.includes(w.id))
			.map((w) => ({ kana: w.kana, word: w.word, meaning: w.meaning }));

		try {
			const pathProg = loadPathProgress();
			const learnerPathUnitOrder = pathProg.currentUnitIndex + 1;
			const learnerProfile = computeLearnerKnowledgeProfile(pathProg, mastery, {
				overrides: loadSocraticState().knowledgeOverrides
			});
			const res = await fetch(`${base}/api/vocab-sentence`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				signal: controller.signal,
				body: JSON.stringify({
					setLabel: activeSetTitle,
					pathUnitOrder: activeSetUnitOrder,
					learnerPathUnitOrder,
					targetWords: activeSet.words.map((w) => ({
						kana: w.kana,
						word: w.word,
						meaning: w.meaning
					})),
					missedWords,
					unlockedKanji: [...unlockedKanji],
					messages: history.map((m) => ({ role: m.role, content: m.content })),
					learnerProfile
				})
			});

			if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			let full = '';

			while (true) {
				const { value, done } = await reader.read();
				if (done) break;
				if (controller.signal.aborted) return;
				full += decoder.decode(value, { stream: true });
				streamingText = full
					.replace(/<(?:vocab_check|mistake)>[\s\S]*?<\/(?:vocab_check|mistake)>/g, '')
					.replace(/<(?:vocab_check|mistake)>[\s\S]*$/g, '')
					.trim();
				await scrollChat();
			}

			if (controller.signal.aborted || activeSet?.id !== targetSetId || setStage === 'done') return;

			const { clean, passed, summary, mistakes } = parseSentenceOutput(full);
			for (const m of mistakes) {
				logMistake(loadMistakeLog(), {
					key: `vocab-ctx:${m.label.toLowerCase()}`,
					label: m.label,
					expected: m.expected,
					category: 'vocab',
					wrongInput: m.wrongInput
				});
			}

			sentenceMsgs = [
				...sentenceMsgs,
				{ id: crypto.randomUUID(), role: 'assistant', content: clean }
			];

			if (passed) {
				sentenceSummary = summary;
				finishStudySet();
			}
		} catch {
			if (controller.signal.aborted) return;
			sentenceError =
				'AI sentence coach is temporarily unavailable. You can finish this set now and review your words via SM-2.';
		} finally {
			if (streamAbort === controller) {
				isStreaming = false;
				streamingText = '';
				await scrollChat();
				sentenceInputEl?.focus();
			}
		}
	}

	function finishStudySet() {
		if (setStage === 'done') return;
		clearAutoAdvance();
		streamAbort?.abort();
		isStreaming = false;
		// Promote words that were answered cleanly across Stages 2-3 (not in setMissedIds)
		if (activeSet) {
			for (const w of activeSet.words) {
				if (!setMissedIds.includes(w.id)) {
					mastery = recordAttempt(mastery, vocabKey(w.id), true);
				}
			}
		}
		setStage = 'done';
	}

	function exitToBrowse() {
		clearAutoAdvance();
		streamAbort?.abort();
		isStreaming = false;
		mode = 'browse';
	}

	function handleKey(e: KeyboardEvent) {
		if (mode !== 'study-set' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
		const target = e.target as HTMLElement | null;
		const isButtonFocused = target?.tagName === 'BUTTON' || target?.tagName === 'A';
		if ((setStage === 'recognition' || setStage === 'recall') && currentCard) {
			if (e.key === 'Enter' && feedback === 'wrong' && !isButtonFocused) {
				e.preventDefault();
				advanceCard();
			}
			if (setStage === 'recognition' && currentCard.choices && feedback === 'none') {
				const idx = Number(e.key) - 1;
				if (idx >= 0 && idx < currentCard.choices.length) {
					e.preventDefault();
					submitRecognitionChoice(currentCard.choices[idx]);
				}
			}
		}
	}

	function formatInline(line: string): string {
		const escaped = line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
		return escaped
			.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
			.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
	}

	function splitLines(text: string): { html: string; isJp: boolean }[] {
		return text
			.replace(/\n{2,}/g, '\n')
			.trim()
			.split('\n')
			.map((l) => l.trim())
			.filter(Boolean)
			.map((line) => ({
				html: formatInline(line),
				isJp:
					/^[\u3040-\u30ff\u4e00-\u9fafー\s「」『』・、。？！]+$/.test(line) &&
					line.length <= 28
			}));
	}
</script>

<svelte:window onkeydown={handleKey} />

{#if mode === 'browse'}
	<header class="vocab-header">
		<div>
			<h1>JLPT N5 Vocabulary Classroom <span class="sub-jp">語彙クラス</span></h1>
			<p class="vocab-lead">
				All {n5Vocab.length} JLPT N5 words organized into Genki-aligned chapter lists of 15 words.
				Master each list through 4 stages: Study Sheet → Rote Recognition → Active Recall Typing → Sentence Use.
			</p>
		</div>
		<label class="kanji-toggle">
			<input type="checkbox" bind:checked={showKanji} />
			<span>Show Kanji</span>
		</label>
	</header>

	<!-- Honest N5 Progress + Action Hero -->
	<section class="hero-card card">
		<div class="hero-top">
			<div>
				<span class="badge badge-primary">JLPT N5 Vocabulary Mastery</span>
				<h2>
					{n5Stats.known} <span class="muted-of">/ {n5Vocab.length} N5 words mastered</span>
				</h2>
				<p class="hero-sub">
					{n5Stats.learning} in progress · {n5Stats.weak} weak/stubborn · {n5Stats.due} due for SM-2 review
				</p>
			</div>
			<div class="hero-actions">
				<button
					type="button"
					class="btn btn-primary"
					onclick={() => openStudySet(recommendedNextSet)}
				>
					Study {recommendedNextSet.label} (4 Stages) →
				</button>
				{#if weakAndDueWords.length > 0}
					<button type="button" class="btn" onclick={startWeakDoubleDown}>
						Double Down on Weak & Due ({weakAndDueWords.length})
					</button>
				{/if}
			</div>
		</div>
		<div class="progress-bar">
			<div
				class="progress-fill"
				style={`width: ${Math.round((n5Stats.known / Math.max(1, n5Vocab.length)) * 100)}%`}
			></div>
		</div>
	</section>

	<!-- Chapter Selector (Units 6–12) -->
	<section class="chapters-section">
		<div class="chapter-tabs">
			{#each chapters as ch}
				{@const chStats = countByStatus(
					mastery,
					ch.sets.flatMap((s) => s.words.map((w) => vocabKey(w.id)))
				)}
				<button
					type="button"
					class="chapter-tab"
					class:active={activePathUnit === ch.pathUnit}
					onclick={() => (activePathUnit = ch.pathUnit)}
				>
					<strong>Unit {ch.pathUnit}</strong>
					<span class="mono">{chStats.known}/{ch.totalWords}</span>
				</button>
			{/each}
		</div>

		<div class="chapter-head">
			<div>
				<h2>
					{activeChapter.title}
					<span class="sub-jp">{activeChapter.jp}</span>
				</h2>
				<p class="chapter-sub">
					{activeChapter.totalWords} words split into {activeChapter.sets.length} bite-sized high-school vocab lists.
				</p>
			</div>
			<a href={`${base}/`} class="btn btn-ghost btn-sm">← Back to Core Path</a>
		</div>

		<div class="sets-grid">
			{#each activeChapter.sets as s (s.id)}
				{@const st = setStats(s)}
				{@const pct = Math.round((st.known / Math.max(1, s.words.length)) * 100)}
				<article class="set-card card" class:complete={pct === 100}>
					<div class="set-card-top">
						<div class="set-badges">
							<span class="badge" class:badge-success={pct === 100} class:badge-indigo={pct < 100}>
								{s.label}
							</span>
							<span class="mono set-count">{st.known}/{s.words.length} mastered</span>
							{#if st.weak > 0}
								<span class="badge badge-primary">{st.weak} weak</span>
							{/if}
						</div>
						<div class="set-preview-words">
							{#each s.words.slice(0, 5) as w}
								<span class="word-chip">{displayWord(w)}</span>
							{/each}
							{#if s.words.length > 5}
								<span class="word-chip muted">+{s.words.length - 5} more</span>
							{/if}
						</div>
					</div>
					<div class="progress-bar mini-bar">
						<div class="progress-fill" style={`width: ${pct}%`}></div>
					</div>
					<div class="set-card-actions">
						<button
							type="button"
							class="btn btn-sm"
							class:btn-primary={pct < 100}
							onclick={() => openStudySet(s)}
						>
							{pct === 100 ? 'Review List' : 'Study List (4 Stages) →'}
						</button>
					</div>
				</article>
			{/each}
		</div>
	</section>

	<!-- Collapsible Full N5/N4 Dictionary Browser -->
	<section class="browser-toggle-row">
		<button type="button" class="btn btn-ghost" onclick={() => (showBrowser = !showBrowser)}>
			{showBrowser ? 'Hide Full N5 / N4 Dictionary Browser ▲' : 'Search All N5 & N4 Words ▼'}
		</button>
	</section>

	{#if showBrowser}
		<section class="browser-panel card">
			<div class="browser-controls">
				<div class="filter-pills">
					<button
						type="button"
						class="btn btn-sm"
						class:btn-primary={browserLevel === 'n5'}
						class:btn-ghost={browserLevel !== 'n5'}
						onclick={() => (browserLevel = 'n5')}
					>
						N5 ({n5Vocab.length})
					</button>
					<button
						type="button"
						class="btn btn-sm"
						class:btn-primary={browserLevel === 'n4'}
						class:btn-ghost={browserLevel !== 'n4'}
						onclick={() => (browserLevel = 'n4')}
					>
						N4 ({n4Vocab.length})
					</button>
				</div>
				<div class="filter-pills">
					{#each ['all', 'weak', 'known', 'unseen'] as const as f}
						<button
							type="button"
							class="btn btn-sm"
							class:btn-primary={browserFilter === f}
							class:btn-ghost={browserFilter !== f}
							onclick={() => (browserFilter = f)}
						>
							{f}
						</button>
					{/each}
				</div>
				<input
					type="search"
					class="search-box"
					bind:value={search}
					placeholder="Search kana, kanji, romaji, or English…"
				/>
			</div>

			<div class="sheet-list">
				{#each filteredBrowserWords as item (item.id)}
					{@const rec = getRecord(mastery, vocabKey(item.id))}
					<div class="sheet-row">
						<button
							type="button"
							class="mini-audio"
							onclick={() => speakJapanese(item.kana || item.word)}
						>
							🔊
						</button>
						<div class="sheet-jp">
							<strong>{displayWord(item)}</strong>
							{#if showKanji && item.word !== item.kana}
								<span class="sheet-kana">{item.kana}</span>
							{/if}
							<span class="sheet-romaji mono">{item.romaji}</span>
						</div>
						<span class="sheet-meaning">{item.meaning}</span>
						{#if item.setLabel}
							<span class="badge">{item.setLabel}</span>
						{/if}
						<div class="sheet-actions">
							<button
								type="button"
								class="btn btn-xs"
								class:btn-primary={rec.status === 'known'}
								onclick={() => toggleWordStatus(item.id, 'known')}
							>
								{rec.status === 'known' ? 'Known ✓' : 'Mark Known'}
							</button>
							<button
								type="button"
								class="btn btn-ghost btn-xs"
								onclick={() => toggleWordStatus(item.id, 'flagged')}
							>
								Flag
							</button>
						</div>
					</div>
				{/each}
			</div>
		</section>
	{/if}
{:else if mode === 'study-set' && activeSet}
	<!-- 4-STAGE HIGH-SCHOOL VOCAB FLOW -->
	<div class="study-topbar">
		<button type="button" class="btn btn-ghost btn-sm" onclick={exitToBrowse}>
			← Exit to Chapter Lists
		</button>
		<div class="stepper">
			<span class="step-pill" class:active={setStage === 'list'} class:done={setStage !== 'list'}>
				1. Vocab List
			</span>
			<span class="step-sep">›</span>
			<span
				class="step-pill"
				class:active={setStage === 'recognition'}
				class:done={setStage === 'recall' || setStage === 'sentences' || setStage === 'done'}
			>
				2. Rote Recognition
			</span>
			<span class="step-sep">›</span>
			<span
				class="step-pill"
				class:active={setStage === 'recall'}
				class:done={setStage === 'sentences' || setStage === 'done'}
			>
				3. Active Recall
			</span>
			<span class="step-sep">›</span>
			<span
				class="step-pill"
				class:active={setStage === 'sentences'}
				class:done={setStage === 'done'}
			>
				4. Use in Sentences
			</span>
		</div>
	</div>

	{#if setStage === 'list'}
		<section class="stage-card card">
			<div class="stage-head">
				<div>
					<span class="badge badge-indigo">Stage 1 of 4 · Study Sheet</span>
					<h2>{activeSetTitle} ({activeSet.words.length} words)</h2>
					<p class="stage-desc">
						Read through the list, tap 🔊 to hear each word aloud, and mark any words you already know cold.
						Next you'll drill recognition, active recall typing, and real Japanese sentences.
					</p>
				</div>
				<button type="button" class="btn btn-primary" onclick={startRecognitionStage}>
					Start Stage 2: Rote Recognition →
				</button>
			</div>

			<div class="sheet-list">
				{#each activeSet.words as item (item.id)}
					{@const rec = getRecord(mastery, vocabKey(item.id))}
					<div class="sheet-row" class:is-known={rec.status === 'known'} class:is-weak={isWeakOrFlagged(rec)}>
						<button
							type="button"
							class="mini-audio"
							onclick={() => speakJapanese(item.kana || item.word)}
						>
							🔊
						</button>
						<div class="sheet-jp">
							<strong>{displayWord(item)}</strong>
							{#if showKanji && item.word !== item.kana}
								<span class="sheet-kana">{item.kana}</span>
							{/if}
							<span class="sheet-romaji mono">{item.romaji}</span>
						</div>
						<span class="sheet-meaning">{item.meaning}</span>
						<div class="sheet-actions">
							<button
								type="button"
								class="btn btn-xs"
								class:btn-primary={rec.status === 'known'}
								onclick={() => toggleWordStatus(item.id, 'known')}
							>
								{rec.status === 'known' ? 'Known ✓' : 'Already Know'}
							</button>
							<button
								type="button"
								class="btn btn-ghost btn-xs"
								onclick={() => toggleWordStatus(item.id, 'flagged')}
							>
								{isWeakOrFlagged(rec) ? 'Flagged ✗' : 'Flag Weak'}
							</button>
						</div>
					</div>
				{/each}
			</div>

			<div class="stage-footer">
				<button type="button" class="btn btn-primary btn-lg" onclick={startRecognitionStage}>
					Start Stage 2: Rote Recognition →
				</button>
				<button type="button" class="btn btn-ghost" onclick={() => startRecallStage()}>
					Skip to Stage 3 (Active Recall Typing)
				</button>
			</div>
		</section>
	{:else if setStage === 'recognition' && currentCard}
		<section class="drill-card card">
			<div class="drill-head">
				<span class="badge badge-indigo">Stage 2 of 4 · Rote Recognition (JP → EN)</span>
				<span class="mono">{stageDone} / {stageTotal}</span>
			</div>
			<div class="progress-bar">
				<div
					class="progress-fill"
					style={`width: ${Math.round((stageDone / Math.max(1, stageTotal)) * 100)}%`}
				></div>
			</div>

			<div class="drill-prompt-box">
				<div class="big-prompt">{displayWord(currentCard.item)}</div>
				<button
					type="button"
					class="btn btn-ghost btn-sm"
					onclick={() => speakJapanese(currentCard?.item.kana || currentCard?.item.word || '')}
				>
					🔊 Listen
				</button>
			</div>

			<div class="choice-grid">
				{#each currentCard.choices ?? [] as ch, idx}
					<button
						type="button"
						class="choice-btn"
						class:correct={feedback !== 'none' && ch === currentCard.item.meaning}
						class:wrong={feedback === 'wrong' && selectedChoice === ch}
						onclick={() => submitRecognitionChoice(ch)}
						disabled={feedback !== 'none'}
					>
						<span class="choice-idx mono">{idx + 1}</span>
						<span>{ch}</span>
					</button>
				{/each}
			</div>

			{#if feedback === 'wrong'}
				<div class="wrong-banner">
					<span>
						<strong>{currentCard.item.kana}</strong> ({currentCard.item.romaji}) =
						<strong>{currentCard.item.meaning}</strong> — requeued & flagged for Stage 4 double-down.
					</span>
					<button type="button" class="btn btn-primary btn-sm" onclick={advanceCard}>
						Continue (Enter) →
					</button>
				</div>
			{:else if feedback === 'none'}
				<div class="drill-sub-actions">
					<button type="button" class="btn btn-ghost btn-xs" onclick={markCardKnownAndSkip}>
						Already know cold (skip)
					</button>
				</div>
			{/if}
		</section>
	{:else if setStage === 'recall' && currentCard}
		<section class="drill-card card">
			<div class="drill-head">
				<span class="badge badge-primary">
					{isWeakDoubleDown ? 'Double Down · Active Recall (EN → JP)' : 'Stage 3 of 4 · Active Recall (EN → JP)'}
				</span>
				<span class="mono">{stageDone} / {stageTotal}</span>
			</div>
			<div class="progress-bar">
				<div
					class="progress-fill"
					style={`width: ${Math.round((stageDone / Math.max(1, stageTotal)) * 100)}%`}
				></div>
			</div>

			<div class="drill-prompt-box">
				<span class="recall-label">Type the Japanese word for:</span>
				<div class="big-prompt english-prompt">{currentCard.item.meaning}</div>
				{#if peekedHint}
					<p class="hint-line">
						Hint: starts with <strong>{currentCard.item.kana.slice(0, 2)}…</strong> ({currentCard.item.kana.length} kana)
					</p>
				{/if}
			</div>

			<form
				class="recall-form"
				onsubmit={(e) => {
					e.preventDefault();
					submitRecallTyping();
				}}
			>
				<KanaInput
					bind:this={recallInputEl}
					bind:value={recallInput}
					bind:mode={recallImeMode}
					placeholder="Type hiragana or romaji + Enter…"
					disabled={feedback !== 'none'}
				/>
				<button
					type="submit"
					class="btn btn-primary"
					disabled={feedback !== 'none' || !recallInput.trim()}
				>
					Check
				</button>
			</form>

			{#if feedback === 'wrong'}
				<div class="wrong-banner">
					<span>
						Answer: <strong>{currentCard.item.kana}</strong> ({currentCard.item.romaji}) —
						requeued & prioritized for Stage 4 sentence practice.
					</span>
					<button type="button" class="btn btn-primary btn-sm" onclick={advanceCard}>
						Continue (Enter) →
					</button>
				</div>
			{:else if feedback === 'none'}
				<div class="drill-sub-actions">
					<button type="button" class="btn btn-ghost btn-xs" onclick={revealRecallHint}>
						Peek Hint (marks for review)
					</button>
					<button
						type="button"
						class="btn btn-ghost btn-xs"
						onclick={() => gradeCard(false, '(gave up)')}
					>
						Don't know — show answer
					</button>
				</div>
			{/if}
		</section>
	{:else if setStage === 'sentences'}
		<section class="stage-card card">
			<div class="stage-head">
				<div>
					<span class="badge badge-primary">Stage 4 of 4 · Use It In a Sentence</span>
					<h2>{activeSetTitle}</h2>
					<p class="stage-desc">
						{#if setMissedIds.length > 0}
							Doubling down on the {setMissedIds.length} word{setMissedIds.length === 1 ? '' : 's'} that didn't stick in Stages 2–3, plus key words from this list.
						{:else}
							Clean recognition & recall! Now lock these words into active memory by using them in 4 short Japanese sentences.
						{/if}
					</p>
				</div>
				<button type="button" class="btn btn-ghost btn-sm" onclick={finishStudySet}>
					Finish Set →
				</button>
			</div>

			<div class="word-bank-bar">
				{#each activeSet.words as w}
					<button
						type="button"
						class="bank-chip"
						class:missed-chip={setMissedIds.includes(w.id)}
						onclick={() => speakJapanese(w.kana || w.word)}
						title={w.meaning}
					>
						<strong>{displayWord(w)}</strong>
						<span>{w.meaning}</span>
					</button>
				{/each}
			</div>

			<div class="chat-stream" bind:this={chatScrollEl}>
				{#each sentenceMsgs as msg (msg.id)}
					<article
						class="msg"
						class:user={msg.role === 'user'}
						class:assistant={msg.role === 'assistant'}
					>
						<span class="msg-author">{msg.role === 'assistant' ? 'Sensei' : 'You'}</span>
						<div class="msg-bubble">
							{#each splitLines(msg.content) as line}
								<p class="msg-line" class:jp-big={line.isJp}>{@html line.html}</p>
							{/each}
						</div>
					</article>
				{/each}

				{#if isStreaming}
					<article class="msg assistant">
						<span class="msg-author">Sensei</span>
						<div class="msg-bubble">
							{#if streamingText}
								{#each splitLines(streamingText) as line}
									<p class="msg-line" class:jp-big={line.isJp}>{@html line.html}</p>
								{/each}
							{:else}
								<p class="msg-line">Preparing sentence prompt…</p>
							{/if}
						</div>
					</article>
				{/if}

				{#if sentenceError}
					<div class="wrong-banner">
						<span>{sentenceError}</span>
						<button type="button" class="btn btn-primary btn-sm" onclick={finishStudySet}>
							Complete Set →
						</button>
					</div>
				{/if}
			</div>

			<form
				class="sentence-composer"
				onsubmit={(e) => {
					e.preventDefault();
					sendSentenceReply();
				}}
			>
				<KanaInput
					bind:this={sentenceInputEl}
					bind:value={sentenceInput}
					bind:mode={sentenceImeMode}
					multiline
					rows={2}
					onsubmit={sendSentenceReply}
					placeholder="Write your Japanese sentence (Enter to submit)…"
					disabled={isStreaming}
				/>
				<button
					type="submit"
					class="btn btn-primary"
					disabled={isStreaming || !sentenceInput.trim()}
				>
					Submit
				</button>
			</form>
		</section>
	{:else if setStage === 'done'}
		<section class="stage-card card done-card">
			<span class="badge badge-success">4-Stage Mastery Complete</span>
			<h2>{activeSetTitle}</h2>
			{#if sentenceSummary}
				<p class="stage-desc">{sentenceSummary}</p>
			{/if}

			{#if setMissedIds.length > 0}
				<div class="missed-summary">
					<h3>Flagged to Double Down via SM-2 ({setMissedIds.length} words)</h3>
					<div class="word-bank-bar">
						{#each activeSet.words.filter((w) => setMissedIds.includes(w.id)) as w}
							<button
								type="button"
								class="bank-chip missed-chip"
								onclick={() => speakJapanese(w.kana || w.word)}
							>
								<strong>{displayWord(w)}</strong>
								<span>{w.meaning}</span>
							</button>
						{/each}
					</div>
				</div>
			{:else}
				<p class="stage-desc">
					Every word in this set stuck cleanly across recognition, active recall, and sentence production.
				</p>
			{/if}

			<div class="stage-footer">
				<button
					type="button"
					class="btn btn-primary"
					onclick={() => openStudySet(recommendedNextSet)}
				>
					Study Next List ({recommendedNextSet.label}) →
				</button>
				{#if setMissedIds.length > 0}
					<button type="button" class="btn" onclick={startWeakDoubleDown}>
						Double Down on Weak Words Now
					</button>
				{/if}
				<button type="button" class="btn btn-ghost" onclick={exitToBrowse}>
					Back to Chapter Lists
				</button>
			</div>
		</section>
	{/if}
{/if}

<style>
	.vocab-header {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 1.25rem;
	}

	.vocab-header h1 {
		font-size: 1.65rem;
	}

	.sub-jp {
		font-size: 1rem;
		color: var(--primary);
		margin-left: 0.35rem;
		font-weight: 500;
	}

	.vocab-lead {
		font-size: 0.92rem;
		color: var(--text-secondary);
		max-width: 66ch;
		margin-top: 0.25rem;
	}

	.kanji-toggle {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		font-size: 0.86rem;
		color: var(--text-secondary);
		cursor: pointer;
	}

	.hero-card {
		padding: 1.35rem 1.5rem;
		margin-bottom: 1.5rem;
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
	}

	.hero-top {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.hero-top h2 {
		font-size: 1.45rem;
		margin-top: 0.35rem;
	}

	.muted-of {
		font-size: 0.98rem;
		font-weight: 500;
		color: var(--text-secondary);
	}

	.hero-sub {
		font-size: 0.85rem;
		color: var(--text-secondary);
		margin-top: 0.15rem;
	}

	.hero-actions {
		display: flex;
		gap: 0.55rem;
		flex-wrap: wrap;
	}

	.progress-bar {
		height: 8px;
		border-radius: 999px;
		background: var(--surface-alt);
		overflow: hidden;
	}

	.mini-bar {
		height: 6px;
	}

	.progress-fill {
		height: 100%;
		background: var(--primary);
		border-radius: 999px;
		transition: width 0.25s ease;
	}

	.chapter-tabs {
		display: flex;
		gap: 0.45rem;
		flex-wrap: wrap;
		margin-bottom: 1rem;
	}

	.chapter-tab {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		padding: 0.55rem 0.9rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border);
		background: var(--surface);
		cursor: pointer;
		font-size: 0.85rem;
		transition: border-color 0.15s, background 0.15s;
	}

	.chapter-tab span {
		font-size: 0.74rem;
		color: var(--text-muted);
	}

	.chapter-tab.active {
		border-color: var(--primary);
		background: var(--primary-soft);
	}

	.chapter-head {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 0.9rem;
	}

	.chapter-head h2 {
		font-size: 1.2rem;
	}

	.chapter-sub {
		font-size: 0.85rem;
		color: var(--text-secondary);
		margin-top: 0.15rem;
	}

	.sets-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
		gap: 0.85rem;
	}

	.set-card {
		padding: 1rem 1.15rem;
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}

	.set-card.complete {
		border-left: 3px solid var(--success);
	}

	.set-badges {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
		margin-bottom: 0.5rem;
	}

	.set-count {
		font-size: 0.78rem;
		color: var(--text-muted);
	}

	.set-preview-words {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}

	.word-chip {
		font-size: 0.8rem;
		padding: 0.18rem 0.5rem;
		border-radius: 999px;
		background: var(--surface-alt);
		border: 1px solid var(--border);
	}

	.word-chip.muted {
		color: var(--text-muted);
	}

	.set-card-actions {
		margin-top: auto;
	}

	.browser-toggle-row {
		margin-top: 1.5rem;
		text-align: center;
	}

	.browser-panel {
		margin-top: 0.9rem;
		padding: 1.2rem;
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
	}

	.browser-controls {
		display: flex;
		gap: 0.65rem;
		flex-wrap: wrap;
		align-items: center;
	}

	.filter-pills {
		display: flex;
		gap: 0.3rem;
	}

	.search-box {
		flex: 1;
		min-width: 200px;
		padding: 0.5rem 0.8rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border);
		background: var(--surface-alt);
		color: var(--text);
		font-size: 0.88rem;
	}

	/* 4-Stage Flow */
	.study-topbar {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 1rem;
	}

	.stepper {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		flex-wrap: wrap;
		font-size: 0.8rem;
	}

	.step-pill {
		padding: 0.25rem 0.65rem;
		border-radius: 999px;
		background: var(--surface-alt);
		color: var(--text-muted);
		border: 1px solid var(--border);
	}

	.step-pill.active {
		background: var(--primary-soft);
		color: var(--primary);
		border-color: var(--primary);
		font-weight: 600;
	}

	.step-pill.done {
		background: var(--success-soft);
		color: var(--success);
		border-color: var(--success);
	}

	.step-sep {
		color: var(--text-muted);
	}

	.stage-card,
	.drill-card {
		padding: 1.4rem 1.5rem;
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.stage-head {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.stage-head h2 {
		font-size: 1.25rem;
		margin-top: 0.3rem;
	}

	.stage-desc {
		font-size: 0.88rem;
		color: var(--text-secondary);
		margin-top: 0.2rem;
		max-width: 64ch;
	}

	.sheet-list {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}

	.sheet-row {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.55rem 0.8rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		border: 1px solid var(--border);
		flex-wrap: wrap;
	}

	.sheet-row.is-known {
		border-left: 3px solid var(--success);
	}

	.sheet-row.is-weak {
		border-left: 3px solid var(--primary);
	}

	.mini-audio {
		border: 1px solid var(--border);
		background: var(--surface);
		border-radius: 999px;
		width: 1.85rem;
		height: 1.85rem;
		font-size: 0.78rem;
		cursor: pointer;
	}

	.sheet-jp {
		display: flex;
		align-items: baseline;
		gap: 0.45rem;
		min-width: 170px;
	}

	.sheet-jp strong {
		font-size: 1.05rem;
	}

	.sheet-kana {
		font-size: 0.82rem;
		color: var(--text-secondary);
	}

	.sheet-romaji {
		font-size: 0.76rem;
		color: var(--text-muted);
	}

	.sheet-meaning {
		flex: 1;
		font-size: 0.9rem;
		color: var(--text);
		min-width: 140px;
	}

	.sheet-actions {
		display: flex;
		gap: 0.35rem;
	}

	.stage-footer {
		display: flex;
		gap: 0.65rem;
		flex-wrap: wrap;
		align-items: center;
		padding-top: 0.35rem;
	}

	/* Stage 2 & 3 Drill */
	.drill-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.drill-prompt-box {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.55rem;
		padding: 1.5rem 1rem;
		text-align: center;
	}

	.big-prompt {
		font-size: 2.3rem;
		font-weight: 700;
		line-height: 1.25;
	}

	.english-prompt {
		font-size: 1.7rem;
	}

	.recall-label {
		font-size: 0.82rem;
		color: var(--text-muted);
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}

	.hint-line {
		font-size: 0.88rem;
		color: var(--primary);
	}

	.choice-grid {
		display: grid;
		grid-template-columns: repeat(2, 1fr);
		gap: 0.65rem;
	}

	.choice-btn {
		display: flex;
		align-items: center;
		gap: 0.65rem;
		padding: 0.85rem 1rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border);
		background: var(--surface-alt);
		color: var(--text);
		text-align: left;
		cursor: pointer;
		font-size: 0.92rem;
	}

	.choice-btn:hover:not(:disabled) {
		border-color: var(--primary);
	}

	.choice-btn.correct {
		border-color: var(--success);
		background: var(--success-soft);
	}

	.choice-btn.wrong {
		border-color: var(--primary);
		background: var(--primary-soft);
	}

	.choice-idx {
		font-size: 0.78rem;
		color: var(--text-muted);
	}

	.recall-form {
		display: flex;
		gap: 0.6rem;
		align-items: center;
	}

	.wrong-banner {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.8rem;
		flex-wrap: wrap;
		padding: 0.75rem 1rem;
		border-radius: var(--radius-sm);
		background: var(--primary-soft);
		border: 1px solid color-mix(in srgb, var(--primary) 40%, var(--border));
		font-size: 0.88rem;
	}

	.drill-sub-actions {
		display: flex;
		justify-content: center;
		gap: 0.75rem;
	}

	/* Stage 4 Sentences */
	.word-bank-bar {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}

	.bank-chip {
		display: inline-flex;
		align-items: baseline;
		gap: 0.35rem;
		padding: 0.3rem 0.6rem;
		border-radius: 999px;
		border: 1px solid var(--border);
		background: var(--surface-alt);
		font-size: 0.8rem;
		cursor: pointer;
		color: var(--text);
	}

	.bank-chip span {
		color: var(--text-secondary);
		font-size: 0.74rem;
	}

	.bank-chip.missed-chip {
		border-color: var(--primary);
		background: var(--primary-soft);
	}

	.chat-stream {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		max-height: 420px;
		overflow-y: auto;
		padding: 0.9rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		border: 1px solid var(--border);
	}

	.msg {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}

	.msg.user {
		align-items: flex-end;
	}

	.msg-author {
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--text-muted);
		text-transform: uppercase;
	}

	.msg-bubble {
		max-width: 85%;
		padding: 0.7rem 0.95rem;
		border-radius: var(--radius-sm);
		background: var(--surface);
		border: 1px solid var(--border);
		font-size: 0.9rem;
		line-height: 1.5;
	}

	.msg.user .msg-bubble {
		background: var(--primary-soft);
		border-color: color-mix(in srgb, var(--primary) 35%, var(--border));
	}

	.msg-line + .msg-line {
		margin-top: 0.35rem;
	}

	.jp-big {
		font-size: 1.15rem;
		font-weight: 600;
	}

	.sentence-composer {
		display: flex;
		gap: 0.6rem;
		align-items: flex-end;
	}

	.missed-summary h3 {
		font-size: 0.94rem;
		margin-bottom: 0.5rem;
	}

	@media (max-width: 640px) {
		.choice-grid {
			grid-template-columns: 1fr;
		}
	}
</style>
