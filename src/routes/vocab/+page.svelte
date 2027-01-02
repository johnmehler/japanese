<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import { page } from '$app/stores';
	import { getN4VocabChapters, getN5VocabChapters, gradeVocabRecall, n4TopicUnits, n4Vocab, n5TopicUnits, n5Vocab, pickSafeDistractors, type VocabItem, type VocabSet, type VocabTopicUnit } from '$lib/data/vocab';
	import { countByStatus, getRecord, isDueForSrs, isWeakOrFlagged, loadMasteryMap, loadMistakeLog, logMistake, recordAttempt, setManualStatus, weaknessScore, type MasteryMap } from '$lib/masteryStore';
	import { getUnlockedKanjiSet, loadPathProgress } from '$lib/pathStore';
	import { applyKanjiToText, resolveWordDisplay } from '$lib/kanjiDisplay';
	import { computeLearnerKnowledgeProfile } from '$lib/learnerProfile';
	import { loadSocraticState } from '$lib/socratic';
	import { computeN4VocabPacing, computeN5VocabPacing } from '$lib/vocabPacing';
	import { loadTranscript, type TranscriptState } from '$lib/assessments';
	import { speakJapanese } from '$lib/audio';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import { streamVocabSentenceCoach } from '$lib/tutorClient';
	import { extractMistakesAndTag, isButtonFocused, shuffle, stripStreamingTags } from '$lib/utils';
	import KanaInput from '$lib/components/KanaInput.svelte';
	import ChatFeed, { type FeedMessage } from '$lib/components/ChatFeed.svelte';
	import ChoiceGrid from '$lib/components/ChoiceGrid.svelte';
	import type { InputMode } from '$lib/kanaIme';

	type SetStage = 'list' | 'recognition' | 'recall' | 'sentences' | 'done';
	interface DrillCard { item: VocabItem; choices?: string[]; }

	const n5Chapters = getN5VocabChapters();
	const n4Chapters = getN4VocabChapters();
	const allVocabPool = [...n5Vocab, ...n4Vocab];
	const vocabKey = (id: string) => `vocab:${id}`;

	let mastery = $state<MasteryMap>({});
	let transcript = $state<TranscriptState>({ attempts: [], bestByAssessment: {} });
	let unlockedKanji = $state<Set<string>>(new Set());
	let pathCurrentOrder = $state(6);
	let vocabLevel = $state<'n5' | 'n4'>('n5');
	let stageFilter = $state<'all' | number>('all');
	let topicSearch = $state('');
	let showKanji = $state(false);
	let showBrowser = $state(false);
	let browserLevel = $state<'n5' | 'n4'>('n5');
	let browserFilter = $state<'all' | 'weak' | 'known' | 'unseen'>('all');
	let search = $state('');

	let mode = $state<'browse' | 'study-set'>('browse');
	let setStage = $state<SetStage>('list');
	let activeSet = $state<VocabSet | null>(null);
	let activeSetTitle = $state('');
	let activeSetUnitOrder = $state(6);
	let isWeakDoubleDown = $state(false);

	let drillQueue = $state<DrillCard[]>([]);
	let currentCard = $state<DrillCard | null>(null);
	let recallInput = $state('');
	let recallImeMode = $state<InputMode>('hiragana');
	let recallInputEl = $state<KanaInput | null>(null);
	let selectedChoice = $state<string | null>(null);
	let feedback = $state<'none' | 'correct' | 'wrong'>('none');
	let synonymNudge = $state<string | null>(null);
	let shakeInput = $state(false);
	let peekedHint = $state(false);
	let stageTotal = $state(0);
	let stageDone = $state(0);
	let setMissedIds = $state<string[]>([]);

	let sentenceMsgs = $state<FeedMessage[]>([]);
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
	const clearTimer = () => { if (autoAdvanceTimer) { clearTimeout(autoAdvanceTimer); autoAdvanceTimer = null; } };

	onDestroy(() => { clearTimer(); streamAbort?.abort(); });

	onMount(() => {
		const loadAll = () => {
			mastery = loadMasteryMap();
			transcript = loadTranscript();
			const prog = loadPathProgress();
			unlockedKanji = getUnlockedKanjiSet(prog, mastery);
			pathCurrentOrder = prog.currentUnitIndex + 1;
		};
		loadAll();
		const paramLevel = $page.url.searchParams.get('level')?.toLowerCase();
		if (paramLevel === 'n4') {
			vocabLevel = 'n4';
			const paramCh = Number($page.url.searchParams.get('chapter'));
			stageFilter = paramCh >= 1 && paramCh <= 6 ? paramCh : 'all';
		} else {
			const paramUnit = Number($page.url.searchParams.get('pathUnit'));
			stageFilter = paramUnit >= 6 && paramUnit <= 12 ? paramUnit : 'all';
		}

		const onSync = () => { if (mode === 'browse') loadAll(); };
		window.addEventListener(SYNC_UPDATED_EVENT, onSync);

		const paramSet = $page.url.searchParams.get('set');
		const paramTopic = $page.url.searchParams.get('topic');
		if (paramSet) {
			for (const ch of [...n5Chapters, ...n4Chapters]) {
				const found = ch.sets.find((s) => s.id.toLowerCase() === paramSet.toLowerCase());
				if (found) {
					vocabLevel = found.id.toLowerCase().startsWith('n4-') ? 'n4' : 'n5';
					stageFilter = ch.pathUnit;
					openStudySet(found);
					break;
				}
			}
		} else if (paramTopic) {
			const foundTopic = [...n5TopicUnits, ...n4TopicUnits].find((t) => t.id.toLowerCase() === paramTopic.toLowerCase());
			if (foundTopic) {
				vocabLevel = foundTopic.level;
				stageFilter = foundTopic.pathUnit;
				openStudySet(nextSetForTopic(foundTopic));
			}
		} else if ($page.url.searchParams.get('mode') === 'weak') startWeakDoubleDown();

		return () => window.removeEventListener(SYNC_UPDATED_EVENT, onSync);
	});

	let chapters = $derived(vocabLevel === 'n4' ? n4Chapters : n5Chapters);
	let levelTopicUnits = $derived(vocabLevel === 'n4' ? n4TopicUnits : n5TopicUnits);
	let levelWords = $derived(vocabLevel === 'n4' ? n4Vocab : n5Vocab);
	let levelStats = $derived(countByStatus(mastery, levelWords.map((v) => vocabKey(v.id))));
	let pacing = $derived(
		vocabLevel === 'n4'
			? computeN4VocabPacing(mastery, typeof stageFilter === 'number' ? stageFilter : 1)
			: computeN5VocabPacing(mastery, pathCurrentOrder)
	);
	let visibleChapters = $derived.by(() => {
		const baseList = stageFilter === 'all' ? chapters : chapters.filter((c) => c.pathUnit === stageFilter);
		const q = topicSearch.trim().toLowerCase();
		if (!q) return baseList;
		return baseList
			.map((ch) => ({
				...ch,
				topics: ch.topics.filter(
					(t) =>
						t.title.toLowerCase().includes(q) ||
						t.jp.toLowerCase().includes(q) ||
						t.description.toLowerCase().includes(q) ||
						t.words.some((w) => w.kana.includes(q) || w.word.includes(q) || w.romaji.toLowerCase().includes(q) || w.meaning.toLowerCase().includes(q))
				)
			}))
			.filter((ch) => ch.topics.length > 0);
	});
	let masteredTopicCount = $derived(
		levelTopicUnits.filter((t) => t.words.every((w) => getRecord(mastery, vocabKey(w.id)).status === 'known')).length
	);
	let weakAndDueWords = $derived.by(() => {
		const now = Date.now();
		return levelWords.filter((v) => { const r = getRecord(mastery, vocabKey(v.id)); return isWeakOrFlagged(r) || isDueForSrs(r, now); })
			.sort((a, b) => weaknessScore(getRecord(mastery, vocabKey(b.id))) - weaknessScore(getRecord(mastery, vocabKey(a.id))));
	});

	function fillClozeSentence(item: VocabItem): { jp: string; en: string } | null {
		if (!item.cloze) return null;
		const useKanji = showKanji && Boolean(item.cloze.kanji);
		const template = useKanji ? item.cloze.kanji! : item.cloze.jp;
		const target = useKanji ? item.word : (item.kana || item.word);
		return { jp: template.replace(/＿+/g, target), en: item.cloze.en };
	}

	function switchVocabLevel(lvl: 'n5' | 'n4') {
		vocabLevel = lvl;
		stageFilter = 'all';
		topicSearch = '';
	}

	let recommendedNextSet = $derived.by((): VocabSet => {
		if (pacing.earliestUnmastered?.nextSet) return pacing.earliestUnmastered.nextSet;
		for (const ch of chapters) {
			for (const s of ch.sets) if (s.words.some((w) => getRecord(mastery, vocabKey(w.id)).status !== 'known')) return s;
		}
		return chapters[0].sets[0];
	});

	let nextSetAfterActive = $derived.by((): VocabSet => {
		if (activeSet && activeSet.partCount > 1 && activeSet.partIndex < activeSet.partCount) {
			const topic = levelTopicUnits.find((t) => t.id === activeSet?.topicId);
			const nextPart = topic?.sets.find((s) => s.partIndex === (activeSet?.partIndex ?? 0) + 1);
			if (nextPart) return nextPart;
		}
		return recommendedNextSet;
	});

	let filteredBrowserWords = $derived(
		(browserLevel === 'n4' ? n4Vocab : n5Vocab).filter((v) => {
			const r = getRecord(mastery, vocabKey(v.id));
			if (browserFilter === 'weak' && !isWeakOrFlagged(r)) return false;
			if (browserFilter === 'known' && r.status !== 'known') return false;
			if (browserFilter === 'unseen' && r.status !== 'unseen' && r.status !== 'learning') return false;
			const q = search.trim().toLowerCase();
			return !q || v.word.toLowerCase().includes(q) || v.kana.toLowerCase().includes(q) || v.romaji.toLowerCase().includes(q) || v.meaning.toLowerCase().includes(q) || v.topicTitle.toLowerCase().includes(q) || (v.pos?.toLowerCase().includes(q) ?? false) || (v.nuance?.toLowerCase().includes(q) ?? false);
		}).slice(0, 120)
	);

	const displayWord = (item: VocabItem) => resolveWordDisplay(item.kana || item.word, item.word, unlockedKanji, showKanji).text;
	const wordUsesKanji = (item: VocabItem) => displayWord(item) !== (item.kana || item.word);
	const setStats = (s: VocabSet) => countByStatus(mastery, s.words.map((w) => vocabKey(w.id)));
	const topicStats = (t: VocabTopicUnit) => countByStatus(mastery, t.words.map((w) => vocabKey(w.id)));
	const nextSetForTopic = (t: VocabTopicUnit): VocabSet =>
		t.sets.find((s) => s.words.some((w) => getRecord(mastery, vocabKey(w.id)).status !== 'known')) ?? t.sets[0];

	function openStudySet(s: VocabSet) {
		clearTimer(); streamAbort?.abort(); isStreaming = false;
		activeSet = s;
		activeSetTitle = s.label;
		activeSetUnitOrder = vocabLevel === 'n4' ? 12 : s.pathUnit;
		isWeakDoubleDown = false; setMissedIds = []; sentenceMsgs = []; sentenceSummary = null; sentenceError = null;
		setStage = 'list'; mode = 'study-set';
	}

	function markEntireActiveSetKnown() {
		if (!activeSet) return;
		let next = mastery;
		for (const w of activeSet.words) next = setManualStatus(next, vocabKey(w.id), 'known');
		mastery = next;
		setStage = 'done';
	}

	function startWeakDoubleDown() {
		const batch = weakAndDueWords.slice(0, 15);
		if (!batch.length) { openStudySet(recommendedNextSet); return; }
		const fallbackUnit = typeof stageFilter === 'number' ? stageFilter : (vocabLevel === 'n4' ? 1 : 6);
		activeSet = {
			id: 'weak-review',
			label: 'Weak & Due SM-2 Review',
			shortLabel: `${batch.length} words`,
			topicId: 'weak-review',
			topicTitle: 'Weak & Due SM-2 Review',
			topicJp: '弱点復習',
			pathUnit: fallbackUnit,
			partIndex: 1,
			partCount: 1,
			words: batch
		};
		activeSetTitle = `Double Down · ${batch.length} Stubborn & Due Words`;
		activeSetUnitOrder = vocabLevel === 'n4' ? 12 : fallbackUnit; isWeakDoubleDown = true;
		setMissedIds = []; sentenceMsgs = []; sentenceSummary = null; sentenceError = null;
		startRecallStage(batch); mode = 'study-set';
	}

	const buildRecogCards = (words: VocabItem[]): DrillCard[] =>
		shuffle(words).map((item) => ({
			item,
			choices: shuffle([item.meaning, ...pickSafeDistractors(item, levelWords, 3)])
		}));

	function startRecognitionStage() {
		if (!activeSet) return;
		const unm = activeSet.words.filter((w) => getRecord(mastery, vocabKey(w.id)).status !== 'known');
		drillQueue = buildRecogCards(unm.length ? unm : activeSet.words);
		stageTotal = drillQueue.length; stageDone = 0; setStage = 'recognition'; loadNextCard();
	}

	function startRecallStage(wordsOverride?: VocabItem[]) {
		const baseW = wordsOverride ?? activeSet?.words ?? [];
		const unm = wordsOverride ? baseW : baseW.filter((w) => getRecord(mastery, vocabKey(w.id)).status !== 'known');
		drillQueue = shuffle(unm.length ? unm : baseW).map((item) => ({ item }));
		stageTotal = drillQueue.length; stageDone = 0; setStage = 'recall'; loadNextCard();
	}

	function loadNextCard() {
		clearTimer();
		if (!drillQueue.length) {
			currentCard = null;
			if (setStage === 'recognition') startRecallStage();
			else if (setStage === 'recall') { setStage = 'sentences'; sentenceMsgs = []; sentenceSummary = null; sentenceError = null; void streamSentenceTutor([]); }
			return;
		}
		currentCard = drillQueue[0]; recallInput = ''; selectedChoice = null; feedback = 'none'; synonymNudge = null; shakeInput = false; peekedHint = false;
		if (setStage === 'recall') {
			const k = currentCard.item.kana || currentCard.item.word;
			recallImeMode = /^[\u30a0-\u30ffー・\s]+$/.test(k) ? 'katakana' : 'hiragana';
			setTimeout(() => recallInputEl?.focus(), 20);
		}
	}

	async function submitRecallAnswer() {
		if (!currentCard || feedback !== 'none' || !recallInput.trim()) return;
		const res = gradeVocabRecall(recallInput, currentCard.item, allVocabPool);
		if (res.status === 'correct') {
			synonymNudge = null;
			gradeCard(!peekedHint, peekedHint ? '(peeked hint)' : recallInput);
		} else if (res.status === 'synonym') {
			synonymNudge = res.message;
			recallInput = '';
			shakeInput = false;
			await tick();
			shakeInput = true;
			setTimeout(() => recallInputEl?.focus(), 20);
		} else {
			synonymNudge = null;
			gradeCard(false, recallInput);
		}
	}

	function gradeCard(ok: boolean, userInput: string) {
		if (!currentCard) return;
		const item = currentCard.item;
		feedback = ok ? 'correct' : 'wrong';
		mastery = recordAttempt(mastery, vocabKey(item.id), ok);
		speakJapanese(item.kana || item.word);
		if (!ok) {
			if (!setMissedIds.includes(item.id)) setMissedIds = [...setMissedIds, item.id];
			logMistake(loadMistakeLog(), {
				key: vocabKey(item.id), label: item.kana || item.word,
				expected: setStage === 'recall' ? `${item.kana} (${item.meaning})` : item.meaning,
				category: 'vocab', wrongInput: userInput, audioText: item.kana || item.word
			});
		} else {
			stageDone += 1;
			autoAdvanceTimer = setTimeout(advanceCard, 460);
		}
	}

	function advanceCard() {
		clearTimer();
		if (!currentCard) return;
		const rest = drillQueue.slice(1);
		if (feedback === 'wrong') rest.splice(Math.min(2, rest.length), 0, setStage === 'recognition' ? buildRecogCards([currentCard.item])[0] : { item: currentCard.item });
		drillQueue = rest; loadNextCard();
	}

	function markCardKnownAndSkip() {
		if (!currentCard || feedback !== 'none') return;
		clearTimer();
		mastery = setManualStatus(mastery, vocabKey(currentCard.item.id), 'known');
		stageDone += 1; drillQueue = drillQueue.slice(1); loadNextCard();
	}

	async function scrollChat() { await tick(); if (chatScrollEl) chatScrollEl.scrollTop = chatScrollEl.scrollHeight; }

	async function sendSentenceReply() {
		const text = sentenceInput.trim();
		if (!text || isStreaming) return;
		sentenceInput = '';
		const nextHistory: FeedMessage[] = [...sentenceMsgs, { id: crypto.randomUUID(), role: 'user', content: text }];
		sentenceMsgs = nextHistory;
		await scrollChat();
		await streamSentenceTutor(nextHistory);
	}

	async function streamSentenceTutor(history: FeedMessage[]) {
		if (!activeSet) return;
		streamAbort?.abort();
		const ctrl = new AbortController();
		streamAbort = ctrl;
		const targetSetId = activeSet.id;
		isStreaming = true; streamingText = ''; sentenceError = null;

		try {
			const pathProg = loadPathProgress();
			const learnerProfile = computeLearnerKnowledgeProfile(pathProg, mastery, { overrides: loadSocraticState().knowledgeOverrides });
			const full = await streamVocabSentenceCoach({
				setLabel: activeSetTitle, pathUnitOrder: activeSetUnitOrder, learnerPathUnitOrder: pathProg.currentUnitIndex + 1,
				targetWords: activeSet.words.map(({ kana, word, meaning, pos, nuance }) => ({ kana, word, meaning, pos, nuance })),
				missedWords: activeSet.words.filter((w) => setMissedIds.includes(w.id)).map(({ kana, word, meaning, pos, nuance }) => ({ kana, word, meaning, pos, nuance })),
				unlockedKanji: [...unlockedKanji], messages: history.map((m) => ({ role: m.role, content: m.content })), learnerProfile
			}, (txt) => { streamingText = stripStreamingTags(txt, ['vocab_check', 'mistake']); void scrollChat(); }, ctrl.signal);

			if (ctrl.signal.aborted || activeSet?.id !== targetSetId || setStage === 'done') return;
			const { clean, data: check, mistakes } = extractMistakesAndTag<{ passed?: boolean; summary?: string }>(full, 'vocab_check');
			for (const m of mistakes) logMistake(loadMistakeLog(), { key: `vocab-ctx:${m.label.toLowerCase()}`, label: m.label, expected: m.expected, category: 'vocab', wrongInput: m.wrongInput });
			sentenceMsgs = [...sentenceMsgs, { id: crypto.randomUUID(), role: 'assistant', content: clean }];
			if (check?.passed) { sentenceSummary = check.summary?.trim() ?? null; finishStudySet(); }
		} catch {
			if (!ctrl.signal.aborted) sentenceError = 'AI sentence coach is temporarily unavailable. You can finish this set now and review your words via SM-2.';
		} finally {
			if (streamAbort === ctrl) { isStreaming = false; streamingText = ''; await scrollChat(); sentenceInputEl?.focus(); }
		}
	}

	function finishStudySet() {
		if (setStage === 'done') return;
		clearTimer(); streamAbort?.abort(); isStreaming = false;
		if (activeSet) {
			for (const w of activeSet.words) if (!setMissedIds.includes(w.id)) mastery = recordAttempt(mastery, vocabKey(w.id), true);
		}
		setStage = 'done';
	}

	function handleKey(e: KeyboardEvent) {
		if (mode !== 'study-set' || !currentCard || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
		if (setStage !== 'recognition' && setStage !== 'recall') return;
		if (e.key === 'Enter' && feedback === 'wrong' && !isButtonFocused(e)) { e.preventDefault(); advanceCard(); }
		if (setStage === 'recognition' && currentCard.choices && feedback === 'none') {
			const idx = Number(e.key) - 1;
			if (idx >= 0 && idx < currentCard.choices.length) { e.preventDefault(); selectedChoice = currentCard.choices[idx]; gradeCard(currentCard.choices[idx] === currentCard.item.meaning, currentCard.choices[idx]); }
		}
	}

	const stagesOrder: [SetStage, string][] = [['list', '1. Vocab List'], ['recognition', '2. Rote Recognition'], ['recall', '3. Active Recall'], ['sentences', '4. Use in Sentences']];
	const stageRank = (s: SetStage) => ['list', 'recognition', 'recall', 'sentences', 'done'].indexOf(s);
</script>

<svelte:window onkeydown={handleKey} />

{#snippet vocabRow(item: VocabItem, sheet = false)}
	{@const rec = getRecord(mastery, vocabKey(item.id))}
	{@const example = sheet ? fillClozeSentence(item) : null}
	<div class="rec-row" class:row-known={sheet && rec.status === 'known'} class:row-weak={sheet && isWeakOrFlagged(rec)} class:row-has-example={Boolean(example)}>
		<div class="rec-row-main">
			<div class="chip-row" style="min-width:210px">
				<button type="button" class="mini-audio" onclick={() => speakJapanese(item.kana || item.word)}>🔊</button>
				<strong>{displayWord(item)}</strong>
				{#if wordUsesKanji(item) && item.kana}<span class="rec-meta">{item.kana}</span>{/if}
				<span class="mono rec-meta">{item.romaji}</span>
			</div>
			<div style="flex:1;display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap">
				<span style="font-size:0.9rem">{item.meaning}</span>
				{#if item.pos}<span class="pos-pill">{item.pos}</span>{/if}
			</div>
			{#if !sheet && item.topicTitle}<span class="badge">{item.topicTitle}</span>{/if}
			<div class="head-actions">
				<button type="button" class="btn btn-xs" class:btn-primary={rec.status === 'known'} onclick={() => (mastery = setManualStatus(mastery, vocabKey(item.id), 'known'))}>{rec.status === 'known' ? 'Known ✓' : sheet ? 'Already Know' : 'Mark Known'}</button>
				<button type="button" class="btn btn-ghost btn-xs" onclick={() => (mastery = setManualStatus(mastery, vocabKey(item.id), 'flagged'))}>{sheet ? (isWeakOrFlagged(rec) ? 'Flagged ✗' : 'Flag Weak') : 'Flag'}</button>
			</div>
		</div>
		{#if example}
			<div class="row-example">
				<button type="button" class="mini-audio" onclick={() => speakJapanese(example.jp)} title="Listen to example sentence">🔊</button>
				<span class="row-example-jp">{example.jp}</span>
				<span class="row-example-en">— {example.en}</span>
			</div>
		{/if}
	</div>
{/snippet}

{#if mode === 'browse'}
	<header class="page-head">
		<div>
			<h1>JLPT {vocabLevel.toUpperCase()} Topic Units <span class="sub-jp">テーマ別語彙</span></h1>
			<p class="page-desc">All {levelWords.length} JLPT {vocabLevel.toUpperCase()} words grouped into {levelTopicUnits.length} named Topic Units (Colors, Food, Animals, Family, Numbers, etc.). All previously mastered words carry over automatically.</p>
		</div>
		<div class="head-actions">
			<div class="seg-toggle" role="group" aria-label="JLPT Level">
				<button type="button" class:active={vocabLevel === 'n5'} onclick={() => switchVocabLevel('n5')}>JLPT N5 ({n5Vocab.length})</button>
				<button type="button" class:active={vocabLevel === 'n4'} onclick={() => switchVocabLevel('n4')}>JLPT N4 ({n4Vocab.length})</button>
			</div>
			<label class="kanji-toggle" title="Mastered kanji appear automatically; check to preview all kanji"><input type="checkbox" bind:checked={showKanji} /><span>Show All Kanji</span></label>
		</div>
	</header>

	<section class="panel card">
		<div class="panel-head">
			<div>
				<span class="badge" class:badge-primary={vocabLevel === 'n5'} class:badge-indigo={vocabLevel === 'n4'}>JLPT {vocabLevel.toUpperCase()} Vocabulary Mastery · {masteredTopicCount}/{levelTopicUnits.length} Topic Units Complete</span>
				<h2 style="font-size:1.45rem;margin-top:0.35rem">{levelStats.known} <span class="rec-meta" style="font-size:0.96rem">/ {levelWords.length} {vocabLevel.toUpperCase()} words mastered</span></h2>
				<p class="panel-sub">{levelStats.learning} in progress · {levelStats.weak} weak/stubborn · {levelStats.due} due for SM-2 review</p>
			</div>
			<div class="head-actions">
				<button type="button" class="btn btn-primary" onclick={() => openStudySet(recommendedNextSet)}>Study {recommendedNextSet.label} →</button>
				{#if weakAndDueWords.length}<button type="button" class="btn" onclick={startWeakDoubleDown}>Double Down on Weak & Due ({weakAndDueWords.length})</button>{/if}
			</div>
		</div>
		<div class="progress-bar"><div class="progress-fill" style={`width: ${Math.round((levelStats.known / Math.max(1, levelWords.length)) * 100)}%`}></div></div>
	</section>

	{#if pacing.earliestUnmastered && (pacing.isBlockedForCurrent || (vocabLevel === 'n5' && pacing.leadOverEarliest >= 1))}
		{@const b = pacing.earliestUnmastered}
		<section class="panel card" class:accent-banner={pacing.isBlockedForCurrent}>
			<div class="panel-head">
				<div>
					<span class="badge" class:badge-primary={pacing.isBlockedForCurrent} class:badge-warn={!pacing.isBlockedForCurrent}>
						{pacing.isBlockedForCurrent ? `PATH VOCAB HOLD · MAX ${pacing.maxLeadUnits} STAGES AHEAD` : `PATH PACING · ${pacing.leadOverEarliest}/${pacing.maxLeadUnits} STAGES AHEAD`}
					</span>
					<p class="panel-sub" style="margin-top:0.28rem">
						{#if pacing.isBlockedForCurrent}
							<strong>{b.title}</strong> is at <strong>{b.known}/{b.total} ({b.pct}%)</strong> — master <strong>{b.remainingToMaster} more words</strong> (to {pacing.thresholdPct}%) to unlock {vocabLevel === 'n4' ? `N4 Stage ${pacing.maxAllowedUnitOrder + 1}` : `Path Unit ${pacing.maxAllowedUnitOrder + 1}`}. You can still browse and study any topic unit below.
						{:else}
							Finish <strong>{b.remainingToMaster} more words</strong> in <strong>{b.title}</strong> ({b.pct}% / {pacing.thresholdPct}%) before advancing past Path Unit {pacing.maxAllowedUnitOrder}.
						{/if}
					</p>
				</div>
				{#if b.nextSet}
					<button type="button" class="btn btn-primary btn-sm" onclick={() => { stageFilter = b.pathUnit; openStudySet(b.nextSet!); }}>
						Study {b.nextSet.label} →
					</button>
				{/if}
			</div>
		</section>
	{/if}

	<section>
		<div class="topic-toolbar">
			<div class="chapter-tabs" style="margin-bottom:0;flex:1">
				<button type="button" class="chapter-tab" class:active={stageFilter === 'all'} onclick={() => (stageFilter = 'all')}>
					<strong>All Topics ({levelTopicUnits.length})</strong>
					<span class="mono rec-meta">{levelStats.known}/{levelWords.length}</span>
				</button>
				{#each chapters as ch}
					{@const cs = countByStatus(mastery, ch.sets.flatMap((s) => s.words.map((w) => vocabKey(w.id))))}
					{@const paceU = pacing.units.find((u) => u.pathUnit === ch.pathUnit)}
					{@const isEarliest = pacing.earliestUnmastered?.pathUnit === ch.pathUnit}
					<button type="button" class="chapter-tab" class:active={stageFilter === ch.pathUnit} class:ch-done={paceU?.mastered} class:ch-priority={isEarliest && !paceU?.mastered} onclick={() => (stageFilter = ch.pathUnit)}>
						<strong>{vocabLevel === 'n4' ? `S${ch.pathUnit}` : `U${ch.pathUnit}`} · {ch.shortTitle}{#if paceU?.mastered} ✓{/if}</strong>
						<span class="mono rec-meta">{cs.known}/{ch.totalWords} ({paceU?.pct ?? 0}%)</span>
					</button>
				{/each}
			</div>
			<div class="head-actions" style="align-self:flex-start">
				<input type="search" class="search-box topic-filter-input" bind:value={topicSearch} placeholder="Filter topics (e.g. color, food, animal)…" />
				<a href={`${base}/`} class="btn btn-ghost btn-sm">← Core Path</a>
			</div>
		</div>

		{#if !visibleChapters.length}
			<section class="panel card" style="text-align:center;padding:2rem">
				<p class="panel-sub">No topic units match "{topicSearch}".</p>
				<div><button type="button" class="btn btn-sm" onclick={() => { topicSearch = ''; stageFilter = 'all'; }}>Show All Topics</button></div>
			</section>
		{:else}
			<div class="stage-sections">
				{#each visibleChapters as ch (ch.pathUnit)}
					{@const cs = countByStatus(mastery, ch.sets.flatMap((s) => s.words.map((w) => vocabKey(w.id))))}
					{@const paceU = pacing.units.find((u) => u.pathUnit === ch.pathUnit)}
					{@const isPriority = pacing.earliestUnmastered?.pathUnit === ch.pathUnit && !paceU?.mastered}
					<div class="stage-group">
						<div class="stage-group-head">
							<div class="chip-row">
								<h2 style="font-size:1.12rem">{ch.title} <span class="sub-jp">{ch.jp}</span></h2>
								{#if paceU?.mastered}
									<span class="badge badge-success">{paceU.pct}% Stage Goal Met ✓</span>
								{:else if isPriority}
									<span class="badge badge-warn">Priority · {paceU?.remainingToMaster ?? 0} left for {pacing.thresholdPct}%</span>
								{/if}
							</div>
							<span class="mono rec-meta">{cs.known}/{ch.totalWords} words · {ch.topics.length} topic{ch.topics.length === 1 ? '' : 's'}</span>
						</div>

						<div class="sets-grid">
							{#each ch.topics as topic (topic.id)}
								{@const st = topicStats(topic)}
								{@const pct = Math.round((st.known / Math.max(1, topic.words.length)) * 100)}
								{@const nextPart = nextSetForTopic(topic)}
								{@const quizletBest = transcript.bestByAssessment[`quizlet:vocab:${topic.id}`]}
								<article class="set-card card" class:complete={pct === 100}>
									<div class="topic-card-top">
										<div>
											<h3 class="topic-title">{topic.title}</h3>
											<span class="topic-jp">{topic.jp}</span>
										</div>
										<div class="chip-row" style="justify-content:flex-end">
											<span class="badge" class:badge-success={pct === 100} class:badge-indigo={pct > 0 && pct < 100}>
												{st.known}/{topic.words.length}{#if pct === 100} ✓{/if}
											</span>
											{#if st.weak > 0}<span class="badge badge-primary">{st.weak} weak</span>{/if}
										</div>
									</div>
									<p class="topic-desc">{topic.description}</p>
									<div class="chip-row">
										{#each topic.words.slice(0, 6) as w}
											{@const knownWord = getRecord(mastery, vocabKey(w.id)).status === 'known'}
											<span class="word-chip" class:word-known={knownWord}>{displayWord(w)}</span>
										{/each}
										{#if topic.words.length > 6}<span class="word-chip rec-meta">+{topic.words.length - 6} more</span>{/if}
									</div>
									<div class="progress-bar mini"><div class="progress-fill" style={`width: ${pct}%`}></div></div>
									{#if topic.sets.length === 1}
										<div class="chip-row">
											<button type="button" class="btn btn-sm" class:btn-primary={pct < 100} onclick={() => openStudySet(topic.sets[0])}>
												{pct === 100 ? 'Review Unit' : `Study Unit (${topic.words.length} words) →`}
											</button>
											<a href={`${base}/exam?id=quizlet:vocab:${topic.id}`} class="btn btn-sm" class:btn-primary={pct >= 80 && !quizletBest?.passed} class:btn-ghost={pct < 80 || Boolean(quizletBest?.passed)}>
												{quizletBest?.passed ? `Quizlet ${quizletBest.letterGrade} ✓` : 'Quizlet →'}
											</a>
										</div>
									{:else}
										<div class="topic-parts-row">
											<div class="chip-row">
												<button type="button" class="btn btn-sm" class:btn-primary={pct < 100} onclick={() => openStudySet(nextPart)}>
													{pct === 100 ? 'Review Part 1' : `${st.known > 0 ? 'Continue' : 'Study'} ${nextPart.shortLabel} (${nextPart.words.length}) →`}
												</button>
												<a href={`${base}/exam?id=quizlet:vocab:${topic.id}`} class="btn btn-sm" class:btn-primary={pct >= 80 && !quizletBest?.passed} class:btn-ghost={pct < 80 || Boolean(quizletBest?.passed)}>
													{quizletBest?.passed ? `Quizlet ${quizletBest.letterGrade} ✓` : 'Quizlet →'}
												</a>
											</div>
											<div class="chip-row">
												{#each topic.sets as part (part.id)}
													{@const ps = setStats(part)}
													{@const pDone = ps.known >= part.words.length}
													<button type="button" class="part-pill" class:part-done={pDone} onclick={() => openStudySet(part)} title={`Study ${part.label}`}>
														{part.shortLabel} · {ps.known}/{part.words.length}{#if pDone} ✓{/if}
													</button>
												{/each}
											</div>
										</div>
									{/if}
								</article>
							{/each}
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</section>

	<div style="margin-top:1.4rem;text-align:center">
		<button type="button" class="btn btn-ghost" onclick={() => (showBrowser = !showBrowser)}>
			{showBrowser ? 'Hide Full N5 / N4 Dictionary Browser ▲' : 'Search All N5 & N4 Words ▼'}
		</button>
	</div>

	{#if showBrowser}
		<section class="panel card" style="margin-top:0.85rem">
			<div class="chip-row" style="gap:0.6rem">
				{#each [['n5', `N5 (${n5Vocab.length})`], ['n4', `N4 (${n4Vocab.length})`]] as const as [lvl, lbl]}
					<button type="button" class="btn btn-sm" class:btn-primary={browserLevel === lvl} class:btn-ghost={browserLevel !== lvl} onclick={() => (browserLevel = lvl)}>{lbl}</button>
				{/each}
				{#each ['all', 'weak', 'known', 'unseen'] as const as f}
					<button type="button" class="btn btn-sm" class:btn-primary={browserFilter === f} class:btn-ghost={browserFilter !== f} onclick={() => (browserFilter = f)}>{f}</button>
				{/each}
				<input type="search" class="search-box" bind:value={search} placeholder="Search kana, kanji, romaji, English, or topic…" />
			</div>
			<div class="record-table">
				{#each filteredBrowserWords as item (item.id)}{@render vocabRow(item, false)}{/each}
			</div>
		</section>
	{/if}
{:else if mode === 'study-set' && activeSet}
	<div class="session-topbar">
		<button type="button" class="btn btn-ghost btn-sm" onclick={() => { clearTimer(); streamAbort?.abort(); isStreaming = false; mode = 'browse'; }}>← Exit to Topic Units</button>
		<div class="stepper">
			{#each stagesOrder as [st, lbl], i}
				{#if i > 0}<span class="step-sep">›</span>{/if}
				<span class="step-pill" class:active={setStage === st} class:done={stageRank(setStage) > i}>{lbl}</span>
			{/each}
		</div>
	</div>

	{#if setStage === 'list'}
		<section class="panel card">
			<div class="panel-head">
				<div>
					<span class="badge badge-indigo">Stage 1 of 4 · Study Sheet</span>
					<h2>{activeSetTitle} <span class="sub-jp">{activeSet.topicJp}</span> <span class="rec-meta" style="font-size:0.86rem">({activeSet.words.length} words)</span></h2>
					<p class="panel-sub">Read through the list, tap 🔊 to hear each word aloud, and mark any words you already know cold. Next you'll drill recognition, active recall typing, and real Japanese sentences.</p>
				</div>
				<button type="button" class="btn btn-primary" onclick={startRecognitionStage}>Start Stage 2: Rote Recognition →</button>
			</div>
			<div class="record-table">
				{#each activeSet.words as item (item.id)}{@render vocabRow(item, true)}{/each}
			</div>
			<div class="head-actions">
				<button type="button" class="btn btn-primary btn-lg" onclick={startRecognitionStage}>Start Stage 2: Rote Recognition →</button>
				<button type="button" class="btn btn-ghost" onclick={() => startRecallStage()}>Skip to Stage 3 (Active Recall Typing)</button>
				<button type="button" class="btn btn-ghost btn-sm" onclick={markEntireActiveSetKnown}>I already know all {activeSet.words.length} words</button>
			</div>
		</section>
	{:else if setStage === 'recognition' && currentCard}
		<section class="drill-card card">
			<div class="drill-head"><span class="badge badge-indigo">Stage 2 of 4 · Rote Recognition (JP → EN)</span><span class="mono rec-meta">{stageDone} / {stageTotal}</span></div>
			<div class="progress-bar"><div class="progress-fill" style={`width: ${Math.round((stageDone / Math.max(1, stageTotal)) * 100)}%`}></div></div>
			<div class="drill-body">
				<div class="drill-prompt">{displayWord(currentCard.item)}</div>
				{#if currentCard.item.isHomophone && !wordUsesKanji(currentCard.item) && currentCard.item.pos}
					<span class="badge badge-indigo">{currentCard.item.pos}</span>
				{/if}
				<button type="button" class="btn btn-ghost btn-sm" onclick={() => speakJapanese(currentCard?.item.kana || currentCard?.item.word || '')}>🔊 Listen</button>
			</div>
			<ChoiceGrid options={currentCard.choices ?? []} correctValue={currentCard.item.meaning} selectedValue={selectedChoice} showResult={feedback !== 'none'}
				onSelect={(ch) => { selectedChoice = ch; gradeCard(ch === currentCard?.item.meaning, ch); }} />
			{#if feedback === 'wrong'}
				<div class="wrong-banner">
					<span><strong>{currentCard.item.kana}</strong> ({currentCard.item.romaji}) = <strong>{currentCard.item.meaning}</strong> — requeued & flagged for Stage 4 double-down.</span>
					<button type="button" class="btn btn-primary btn-sm" onclick={advanceCard}>Continue (Enter) →</button>
				</div>
			{:else if feedback === 'none'}
				<div style="text-align:center"><button type="button" class="btn btn-ghost btn-xs" onclick={markCardKnownAndSkip}>Already know cold (skip)</button></div>
			{/if}
		</section>
	{:else if setStage === 'recall' && currentCard}
		<section class="drill-card card">
			<div class="drill-head"><span class="badge badge-primary">{isWeakDoubleDown ? 'Double Down · Active Recall (EN → JP)' : 'Stage 3 of 4 · Active Recall (EN → JP)'}</span><span class="mono rec-meta">{stageDone} / {stageTotal}</span></div>
			<div class="progress-bar"><div class="progress-fill" style={`width: ${Math.round((stageDone / Math.max(1, stageTotal)) * 100)}%`}></div></div>
			<div class="drill-body">
				<div class="chip-row" style="justify-content:center">
					<span class="rec-meta">Type the Japanese word for:</span>
					{#if currentCard.item.pos}<span class="badge badge-indigo">{currentCard.item.pos}</span>{/if}
				</div>
				<div class="drill-prompt prompt-concept">{currentCard.item.meaning}</div>
				{#if currentCard.item.cloze}
					<div class="cloze-box">
						<div class="cloze-jp">{showKanji && currentCard.item.cloze.kanji ? currentCard.item.cloze.kanji : applyKanjiToText(currentCard.item.cloze.jp, unlockedKanji)}</div>
						<div class="cloze-en">{currentCard.item.cloze.en}</div>
					</div>
				{:else if currentCard.item.nuance && !currentCard.item.meaning.toLowerCase().includes(currentCard.item.nuance.toLowerCase())}
					<p class="drill-sub">Nuance: <strong>{currentCard.item.nuance}</strong></p>
				{/if}
				{#if peekedHint}<p class="drill-sub">Hint: starts with <strong>{currentCard.item.kana.slice(0, 2)}…</strong> ({currentCard.item.kana.length} kana)</p>{/if}
			</div>
			<form class="type-form" class:soft-shake={shakeInput} onanimationend={() => (shakeInput = false)} onsubmit={(e) => { e.preventDefault(); void submitRecallAnswer(); }}>
				<KanaInput bind:this={recallInputEl} bind:value={recallInput} bind:mode={recallImeMode} placeholder="Type hiragana or romaji + Enter…" disabled={feedback !== 'none'} />
				<button type="submit" class="btn btn-primary" disabled={feedback !== 'none' || !recallInput.trim()}>Check</button>
			</form>
			{#if synonymNudge && feedback === 'none'}
				<div class="synonym-banner" role="status">
					<strong>Close synonym (no penalty):</strong> {synonymNudge}
				</div>
			{/if}
			{#if feedback === 'wrong'}
				<div class="wrong-banner">
					<span>Answer: <strong>{currentCard.item.kana}</strong> ({currentCard.item.romaji}) — requeued & prioritized for Stage 4 sentence practice.</span>
					<button type="button" class="btn btn-primary btn-sm" onclick={advanceCard}>Continue (Enter) →</button>
				</div>
			{:else if feedback === 'none'}
				<div class="chip-row" style="justify-content:center">
					<button type="button" class="btn btn-ghost btn-xs" onclick={() => { if (!currentCard) return; peekedHint = true; speakJapanese(currentCard.item.kana || currentCard.item.word); recallInputEl?.focus(); }}>Peek Hint (marks for review)</button>
					<button type="button" class="btn btn-ghost btn-xs" onclick={() => gradeCard(false, '(gave up)')}>Don't know — show answer</button>
				</div>
			{/if}
		</section>
	{:else if setStage === 'sentences'}
		<section class="panel card" style="padding:0;overflow:hidden">
			<div class="sent-head">
				<div class="panel-head">
					<div>
						<span class="badge badge-primary">Stage 4 of 4 · Use It In a Sentence</span>
						<h2>{activeSetTitle}</h2>
						<p class="panel-sub">{setMissedIds.length ? `Doubling down on the ${setMissedIds.length} word${setMissedIds.length === 1 ? '' : 's'} that didn't stick in Stages 2–3, plus key words from this list.` : 'Clean recognition & recall! Now lock these words into active memory by using them in 4 short Japanese sentences.'}</p>
					</div>
					<button type="button" class="btn btn-ghost btn-sm" onclick={finishStudySet}>Finish Set →</button>
				</div>
				<div class="chip-row">
					{#each activeSet.words as w}
						<button type="button" class="bank-chip" class:missed-chip={setMissedIds.includes(w.id)} onclick={() => speakJapanese(w.kana || w.word)} title={w.meaning}>
							<strong>{displayWord(w)}</strong><span>{w.meaning}</span>
						</button>
					{/each}
				</div>
			</div>
			<div class="sent-stream-wrap">
				<ChatFeed bind:container={chatScrollEl} messages={sentenceMsgs} assistantLabel="Sensei" {isStreaming} {streamingText} thinkingText="Preparing sentence prompt…" showListen={false} jpMaxLen={28} />
				{#if sentenceError}
					<div class="wrong-banner" style="margin:0 1rem 0.75rem"><span>{sentenceError}</span><button type="button" class="btn btn-primary btn-sm" onclick={finishStudySet}>Complete Set →</button></div>
				{/if}
			</div>
			<form class="chat-composer" onsubmit={(e) => { e.preventDefault(); sendSentenceReply(); }}>
				<KanaInput bind:this={sentenceInputEl} bind:value={sentenceInput} bind:mode={sentenceImeMode} multiline rows={2} onsubmit={sendSentenceReply} placeholder="Write your Japanese sentence (Enter to submit)…" disabled={isStreaming} />
				<button type="submit" class="btn btn-primary" disabled={isStreaming || !sentenceInput.trim()}>Submit</button>
			</form>
		</section>
	{:else if setStage === 'done'}
		<section class="panel card">
			<span class="badge badge-success" style="align-self:flex-start">4-Stage Mastery Complete</span>
			<h2>{activeSetTitle}</h2>
			<p class="panel-sub">{sentenceSummary || 'Every word in this set stuck cleanly across recognition, active recall, and sentence production.'}</p>
			{#if setMissedIds.length}
				<div>
					<h3 style="font-size:0.95rem;margin-bottom:0.45rem">Flagged to Double Down via SM-2 ({setMissedIds.length} words)</h3>
					<div class="chip-row">
						{#each activeSet.words.filter((w) => setMissedIds.includes(w.id)) as w}
							<button type="button" class="bank-chip missed-chip" onclick={() => speakJapanese(w.kana || w.word)}><strong>{displayWord(w)}</strong><span>{w.meaning}</span></button>
						{/each}
					</div>
				</div>
			{/if}
			<div class="head-actions">
				{#if activeSet.topicId && !isWeakDoubleDown}
					<a href={`${base}/exam?id=quizlet:vocab:${activeSet.topicId}`} class="btn btn-primary">Take Topic Quizlet (Graded) →</a>
				{/if}
				<button type="button" class="btn" class:btn-primary={!activeSet.topicId || isWeakDoubleDown} onclick={() => openStudySet(nextSetAfterActive)}>Study {nextSetAfterActive.label} →</button>
				{#if setMissedIds.length}<button type="button" class="btn" onclick={startWeakDoubleDown}>Double Down on Weak Words Now</button>{/if}
				<button type="button" class="btn btn-ghost" onclick={() => (mode = 'browse')}>Back to Topic Units</button>
			</div>
		</section>
	{/if}
{/if}

<style>
	.kanji-toggle { display: inline-flex; align-items: center; gap: 0.42rem; font-size: 0.86rem; color: var(--text-secondary); cursor: pointer; }
	.chapter-tabs { display: flex; gap: 0.45rem; flex-wrap: wrap; margin-bottom: 1rem; }
	.chapter-tab { display: flex; flex-direction: column; align-items: flex-start; padding: 0.52rem 0.85rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface); font-size: 0.84rem; }
	.chapter-tab.ch-done { border-left: 3px solid var(--success); }
	.chapter-tab.ch-priority { border-color: color-mix(in srgb, var(--warn) 65%, var(--border)); }
	.chapter-tab.active { border-color: var(--primary); background: var(--primary-soft); opacity: 1; }
	.topic-toolbar { display: flex; justify-content: space-between; align-items: flex-start; gap: 0.75rem; flex-wrap: wrap; margin-bottom: 1.15rem; }
	.topic-filter-input { max-width: 260px; min-width: 190px; }
	.stage-sections { display: flex; flex-direction: column; gap: 1.55rem; }
	.stage-group { display: flex; flex-direction: column; gap: 0.75rem; }
	.stage-group-head { display: flex; justify-content: space-between; align-items: center; gap: 0.6rem; flex-wrap: wrap; padding-bottom: 0.35rem; border-bottom: 1px solid var(--border); }
	.sets-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); gap: 0.85rem; }
	.set-card { padding: 1.02rem 1.12rem; display: flex; flex-direction: column; gap: 0.58rem; }
	.set-card.complete { border-left: 3px solid var(--success); }
	.topic-card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 0.55rem; }
	.topic-title { font-size: 1rem; line-height: 1.25; }
	.topic-jp { font-size: 0.78rem; color: var(--primary); font-weight: 500; }
	.topic-desc { font-size: 0.8rem; color: var(--text-secondary); line-height: 1.42; }
	.word-chip { font-size: 0.77rem; padding: 0.14rem 0.46rem; border-radius: 999px; background: var(--surface-alt); border: 1px solid var(--border); }
	.word-chip.word-known { border-color: color-mix(in srgb, var(--success) 55%, var(--border)); background: var(--success-soft); color: var(--success); }
	.topic-parts-row { display: flex; flex-direction: column; gap: 0.45rem; }
	.part-pill { padding: 0.18rem 0.52rem; border-radius: 999px; border: 1px solid var(--border); background: var(--surface-alt); color: var(--text-secondary); font-size: 0.72rem; font-weight: 600; transition: 0.14s; }
	.part-pill:hover { border-color: var(--primary); color: var(--text); }
	.part-pill.part-done { border-color: color-mix(in srgb, var(--success) 55%, var(--border)); background: var(--success-soft); color: var(--success); }
	.row-known { border-left: 3px solid var(--success); }
	.row-weak { border-left: 3px solid var(--primary); }
	.rec-row-main { display: flex; align-items: center; gap: 0.65rem; flex-wrap: wrap; width: 100%; }
	.row-has-example { flex-direction: column; align-items: stretch; gap: 0.38rem; }
	.row-example { display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap; padding: 0.35rem 0.6rem; border-radius: var(--radius-sm); background: var(--surface-alt); border: 1px solid var(--border); font-size: 0.84rem; }
	.row-example-jp { font-weight: 600; color: var(--text); }
	.row-example-en { color: var(--text-secondary); }
	.sent-head { padding: 1.2rem 1.35rem 0.9rem; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 0.75rem; }
	.sent-stream-wrap { display: flex; flex-direction: column; min-height: 320px; max-height: 460px; overflow: hidden; }
	.bank-chip { display: inline-flex; gap: 0.35rem; align-items: baseline; padding: 0.22rem 0.58rem; border-radius: 999px; border: 1px solid var(--border); background: var(--surface-alt); color: var(--text); font-size: 0.78rem; }
	.bank-chip span { color: var(--text-secondary); font-size: 0.72rem; }
	.bank-chip.missed-chip { border-color: var(--primary); background: var(--primary-soft); }
	.pos-pill { display: inline-flex; align-items: center; padding: 0.1rem 0.44rem; border-radius: 999px; font-size: 0.7rem; font-weight: 600; background: var(--indigo-soft); color: var(--indigo); white-space: nowrap; }
	.cloze-box { margin-top: 0.25rem; padding: 0.65rem 0.95rem; border-radius: var(--radius-sm); background: var(--surface-alt); border: 1px solid var(--border); max-width: 44ch; width: 100%; display: flex; flex-direction: column; gap: 0.18rem; }
	.cloze-jp { font-size: 1.12rem; font-weight: 600; color: var(--text); letter-spacing: 0.02em; }
	.cloze-en { font-size: 0.82rem; color: var(--text-secondary); }
	.synonym-banner { padding: 0.68rem 0.92rem; border-radius: var(--radius-sm); border: 1px solid var(--warn); background: var(--warn-soft); color: var(--text); font-size: 0.85rem; line-height: 1.45; }
	.soft-shake { animation: soft-shake 0.34s ease; }
	@keyframes soft-shake {
		0%, 100% { transform: translateX(0); }
		20% { transform: translateX(-6px); }
		40% { transform: translateX(6px); }
		60% { transform: translateX(-4px); }
		80% { transform: translateX(4px); }
	}
</style>
