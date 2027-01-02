<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { FLUENCY_PATH, PILLAR_LABELS, getUnitById, resolveItemDisplay, type PathItem, type PathUnit, type UnitLesson } from '$lib/data/path';
	import { computeLearnerKnowledgeProfile, getPastTenseCatchUpBundle } from '$lib/learnerProfile';
	import {
		calibrateStartUnit, completeUnit, createDefaultPathProgress, getDueReviewItems, getMasteredUnitCount,
		getUnlockedKanjiSet, loadPathProgress, markUnitLessonsRead, recordSrsReview, renderPathAsciiMap,
		savePathProgress, type PathProgress
	} from '$lib/pathStore';
	import {
		clearMistake, getRecord, getSortedMistakes, isWeakOrFlagged, loadMasteryMap, loadMistakeLog,
		logMistake, recordAttempt, setManualStatus, weaknessScore, type MasteryMap, type MistakeEntry
	} from '$lib/masteryStore';
	import { getKana } from '$lib/data/kana';
	import { getKanjiByChar } from '$lib/data/kanji';
	import { getN5VocabForPathUnit, n4Vocab, n5TopicUnits, n5Vocab } from '$lib/data/vocab';
	import { SYLLABUS_ASSESSMENTS, getAssessmentProgress, getNextDueAssessment, isAssessmentUnlocked, loadTranscript, type TranscriptState } from '$lib/assessments';
	import {
		N5_MANDATORY_CONVERSATIONS, createDefaultConversationState, getBlockingConversationForUnit,
		getNextDueMandatoryConversation, isConversationUnlocked, loadConversationState, type ConversationState
	} from '$lib/conversations';
	import { createDefaultState, loadSocraticState, type SocraticState } from '$lib/socratic';
	import { buildFullRoadmap } from '$lib/roadmap';
	import { getVocabHoldHref, isUnitHeldByVocab } from '$lib/vocabPacing';
	import type { AdaptiveLessonPlan } from '$lib/adaptivePlanner';
	import type { MasteryLevel } from '$lib/data/curriculum';
	import { preloadJapaneseAudio, speakJapanese } from '$lib/audio';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import { requestAdaptiveLessonPlan, streamPathTutor } from '$lib/tutorClient';
	import { extractMistakesAndTag, isButtonFocused, shuffle, stripStreamingTags } from '$lib/utils';
	import KanaInput from '$lib/components/KanaInput.svelte';
	import LessonList from '$lib/components/LessonList.svelte';
	import ChatFeed, { type FeedMessage } from '$lib/components/ChatFeed.svelte';
	import MistakeList from '$lib/components/MistakeList.svelte';
	import ChoiceGrid from '$lib/components/ChoiceGrid.svelte';
	import MultiLaneRoadmap from '$lib/components/MultiLaneRoadmap.svelte';
	import type { InputMode } from '$lib/kanaIme';

	type Screen = 'home' | 'reviews' | 'preview' | 'drill' | 'socratic';

	let progress = $state<PathProgress>(createDefaultPathProgress());
	let mastery = $state<MasteryMap>({});
	let mistakeLog = $state<Record<string, MistakeEntry>>({});
	let transcript = $state<TranscriptState>({ attempts: [], bestByAssessment: {} });
	let socraticState = $state<SocraticState>(createDefaultState());
	let convState = $state<ConversationState>(createDefaultConversationState());
	let mounted = $state(false);
	let screen = $state<Screen>('home');
	let activeTrack = $state<'N5' | 'N4'>('N5');
	let pathView = $state<'roadmap' | 'list'>('roadmap');
	let showSkillMap = $state(false);
	let showStudyGuide = $state(false);
	let expandedNotesUnitId = $state<string | null>(null);
	let notesModalUnitId = $state<string | null>(null);
	let isPastCatchUp = $state(false);
	let catchUpLessons = $state<UnitLesson[]>([]);
	let catchUpItems = $state<PathItem[]>([]);
	let catchUpNotice = $state<string | null>(null);

	let sessionUnit = $state<PathUnit>(FLUENCY_PATH[0]);
	let activePlan = $state<AdaptiveLessonPlan | null>(null);
	let planningLesson = $state(false);
	let isTestOut = $state(false);
	let drillQueue = $state<PathItem[]>([]);
	let currentItem = $state<PathItem | null>(null);
	let typedAnswer = $state('');
	let choices = $state<string[]>([]);
	let selectedChoice = $state<string | null>(null);
	let feedback = $state<'none' | 'correct' | 'wrong'>('none');
	let missedInSession = $state<{ prompt: string; answer: string }[]>([]);
	let phaseTotal = $state(0);
	let phaseDone = $state(0);
	let drillImeMode = $state<InputMode>('en');
	let socraticImeMode = $state<InputMode>('en');
	let inputEl = $state<KanaInput | null>(null);
	let flaggedCurrent = $state(false);
	let showKanjiHint = $state(false);
	let previewKanjiView = $state<'walkthrough' | 'grid'>('walkthrough');
	let previewKanjiIdx = $state(0);

	let socraticMsgs = $state<FeedMessage[]>([]);
	let socraticInput = $state('');
	let isStreaming = $state(false);
	let streamingText = $state('');
	let offlineSocratic = $state(false);
	let offlineIdx = $state(0);
	let offlineTries = $state(0);
	let checkPassed = $state<{ mastery: MasteryLevel; summary: string } | null>(null);
	let chatScrollEl = $state<HTMLDivElement | null>(null);
	let socraticInputEl = $state<KanaInput | null>(null);
	let autoAdvanceTimer: ReturnType<typeof setTimeout> | null = null;
	let socraticAbort: AbortController | null = null;

	const clearTimer = () => { if (autoAdvanceTimer) { clearTimeout(autoAdvanceTimer); autoAdvanceTimer = null; } };
	const exitToHome = () => { clearTimer(); socraticAbort?.abort(); isStreaming = false; isPastCatchUp = false; screen = 'home'; };
	const cancelCalibration = () => { progress = { ...progress, calibrated: true }; savePathProgress(progress); screen = 'home'; };
	const handleCalibrateStart = (idx: number) => {
		if (hasExistingProgress && typeof window !== 'undefined') {
			const ok = window.confirm('Recalibrating will reset your Fluency Path unit progress and path SRS schedule. Continue?');
			if (!ok) return;
		}
		progress = calibrateStartUnit(idx);
		screen = 'home';
	};
	const itemMasteryKey = (item: PathItem) => (item.category === 'kana' ? `kana:${item.prompt}` : `${item.category}:${item.id}`);

	onDestroy(() => { clearTimer(); socraticAbort?.abort(); });

	let currentUnit = $derived(FLUENCY_PATH[progress.currentUnitIndex] ?? FLUENCY_PATH[0]);
	let hasExistingProgress = $derived(
		progress.currentUnitIndex > 0 ||
		progress.totalReviews > 0 ||
		Object.keys(progress.unitMastery).length > 0 ||
		Object.keys(progress.srsCards).length > 0
	);
	let dueItems = $derived(getDueReviewItems(progress));
	let masteredCount = $derived(getMasteredUnitCount(progress));
	let unlockedKanji = $derived(getUnlockedKanjiSet(progress, mastery));
	let asciiMap = $derived(renderPathAsciiMap(progress));
	let homeProfile = $derived(computeLearnerKnowledgeProfile(progress, mastery));
	let sessionProfile = $derived(computeLearnerKnowledgeProfile(progress, mastery, { includeUnitOrder: sessionUnit.order, maxUnitOrder: sessionUnit.order, assumePrerequisitesForInclude: isTestOut }));

	let sessionScopeBadges = $derived.by(() => {
		const c = sessionProfile.capabilities;
		if (sessionUnit.order <= 5) return ['Kana reading & mora only', 'No vocab meanings or grammar'];
		return [
			sessionProfile.unlockedKanji.length ? `${sessionProfile.unlockedKanji.length} kanji unlocked` : 'Kana-only output',
			!c.copulaPast && !c.politeVerbsPast && !c.verbClassesPlain ? 'Present tense only (no past)'
				: c.copulaPast && !c.politeVerbsPast && !c.verbClassesPlain ? 'Copula present & past (no verbs)'
				: !c.verbClassesPlain ? 'Polite present & past (no plain た-form)'
				: !c.teFormAdjectives ? 'Plain & polite verbs (no て-form/adj)'
				: `Scoped through Unit ${sessionUnit.order}`
		];
	});

	let weakKanaCount = $derived(Object.entries(mastery).filter(([k, r]) => k.startsWith('kana:') && isWeakOrFlagged(r)).length);
	let weakVocabCount = $derived(Object.entries(mastery).filter(([k, r]) => k.startsWith('vocab:') && isWeakOrFlagged(r)).length);
	let runningMistakes = $derived(getSortedMistakes(mistakeLog));
	let repeatMistakeCount = $derived(runningMistakes.filter((m) => m.missCount >= 2).length);
	let dueAssessment = $derived(getNextDueAssessment(progress, transcript, { mastery, socratic: socraticState, conversations: convState }));
	let roadmap = $derived(buildFullRoadmap(progress, mastery, transcript, socraticState, convState));
	let vocabPacing = $derived(roadmap.n5VocabPacing);
	let blockingVocab = $derived(vocabPacing.isBlockedForCurrent ? vocabPacing.earliestUnmastered : null);
	let dueConversation = $derived(getNextDueMandatoryConversation(progress, convState));
	let blockingConversation = $derived(getBlockingConversationForUnit(currentUnit.order, progress, convState));
	let notesModalUnit = $derived(notesModalUnitId ? getUnitById(notesModalUnitId) : null);

	onMount(() => {
		const loadAll = () => {
			progress = loadPathProgress(); mastery = loadMasteryMap();
			mistakeLog = loadMistakeLog(); transcript = loadTranscript();
			socraticState = loadSocraticState(); convState = loadConversationState();
		};
		loadAll(); mounted = true;
		if (buildFullRoadmap(progress, mastery, transcript, socraticState, convState).n5ReadyForN4) activeTrack = 'N4';
		const onSync = () => { if (screen === 'home') loadAll(); };
		window.addEventListener(SYNC_UPDATED_EVENT, onSync);

		const catchup = $page.url.searchParams.get('catchup');
		const unitParam = $page.url.searchParams.get('unit');
		const notesParam = $page.url.searchParams.get('notes');
		const actionParam = $page.url.searchParams.get('action');
		const trackParam = $page.url.searchParams.get('track');
		if (trackParam?.toUpperCase() === 'N4') activeTrack = 'N4';
		if (catchup === 'past') startPastTenseCatchUp();
		else if (actionParam === 'due' && progress.calibrated) {
			if (getDueReviewItems(progress, 15).length) startDueReviewsOnly();
			else startGuidedSession(currentUnit, false);
		} else if (unitParam && progress.calibrated) {
			const u = FLUENCY_PATH.find((x) => x.order === Number(unitParam) || x.id === unitParam);
			if (u) startGuidedSession(u, false);
		} else if (notesParam) {
			const u = FLUENCY_PATH.find((x) => x.id === notesParam || String(x.order) === notesParam);
			if (u) { expandedNotesUnitId = u.id; notesModalUnitId = u.id; }
		}
		const onOpenDue = () => {
			loadAll();
			if (progress.calibrated) {
				if (getDueReviewItems(progress, 15).length) startDueReviewsOnly();
				else startGuidedSession(FLUENCY_PATH[progress.currentUnitIndex] ?? FLUENCY_PATH[0], false);
			}
		};
		window.addEventListener('nihongo:start-due-review', onOpenDue);
		return () => {
			window.removeEventListener(SYNC_UPDATED_EVENT, onSync);
			window.removeEventListener('nihongo:start-due-review', onOpenDue);
		};
	});

	function toggleUnitNotes(unitId: string) {
		expandedNotesUnitId = expandedNotesUnitId === unitId ? null : unitId;
		if (expandedNotesUnitId) progress = markUnitLessonsRead(progress, unitId);
	}

	function openUnitNotesModal(unitId: string) {
		notesModalUnitId = unitId;
		progress = markUnitLessonsRead(progress, unitId);
	}

	function gatherWeakProfile() {
		const kanaMap = new Map([...getKana('both'), ...getKana('dakuten'), ...getKana('yoon')].map((k) => [k.char, k.romaji]));
		const vocabMap = new Map([...n5Vocab, ...n4Vocab].map((v) => [v.id, { label: v.kana || v.word, meaning: v.meaning }]));
		for (const u of FLUENCY_PATH) for (const i of u.items) if (i.category === 'vocab' && !vocabMap.has(i.id)) vocabMap.set(i.id, { label: i.prompt, meaning: i.answer });

		const pickWeak = (prefix: string, mapRow: (id: string) => { label: string; answer: string }) =>
			Object.entries(mastery)
				.filter(([k, r]) => k.startsWith(prefix) && isWeakOrFlagged(r))
				.sort(([, a], [, b]) => weaknessScore(b) - weaknessScore(a))
				.slice(0, 10)
				.map(([k, r]) => ({ key: k, ...mapRow(k.slice(prefix.length)), correct: r.correct, wrong: r.wrong, status: r.status }));

		return {
			weakKana: pickWeak('kana:', (ch) => ({ label: ch, answer: kanaMap.get(ch) ?? '' })),
			weakVocab: pickWeak('vocab:', (id) => ({ label: vocabMap.get(id)?.label ?? id, answer: vocabMap.get(id)?.meaning ?? '' })),
			knownKeys: Object.entries(mastery).filter(([, r]) => r.status === 'known').map(([k]) => k)
		};
	}

	function initSession(unit: PathUnit, testOut: boolean, plan: AdaptiveLessonPlan | null) {
		isPastCatchUp = false; sessionUnit = unit; activePlan = plan; isTestOut = testOut;
		previewKanjiIdx = 0; previewKanjiView = 'walkthrough'; showKanjiHint = false;
		missedInSession = []; checkPassed = null; socraticMsgs = []; offlineSocratic = false; offlineIdx = 0; offlineTries = 0;
	}

	function startDueReviewsOnly() {
		const due = getDueReviewItems(progress, 15);
		if (!due.length) return;
		initSession(currentUnit, false, null);
		drillQueue = shuffle(due);
		phaseTotal = drillQueue.length;
		phaseDone = 0;
		screen = 'reviews';
		loadNextDrillItem();
	}

	async function startAdaptiveNextLesson() {
		if (planningLesson) return;
		if (blockingConversation && (progress.unitMastery[currentUnit.id] ?? 0) < 4) {
			void goto(`${base}/tutor?conv=${blockingConversation.id}`);
			return;
		}
		if (blockingVocab && (progress.unitMastery[currentUnit.id] ?? 0) < 4) {
			void goto(`${base}${getVocabHoldHref(blockingVocab, 'n5')}`);
			return;
		}
		planningLesson = true;
		try {
			const { weakKana, weakVocab, knownKeys } = gatherWeakProfile();
			const completedUnitIds = FLUENCY_PATH.filter((u) => (progress.unitMastery[u.id] ?? 0) >= 4).map((u) => u.id);
			const plan = await requestAdaptiveLessonPlan({
				currentUnitIndex: progress.currentUnitIndex, completedUnitIds, weakKana, weakVocab,
				chronicMistakes: runningMistakes.slice(0, 10), knownKeys, dueItemIds: dueItems.map((d) => d.id),
				unlockedKanji: [...unlockedKanji],
				learnerProfile: computeLearnerKnowledgeProfile(progress, mastery, { includeUnitOrder: currentUnit.order, maxUnitOrder: currentUnit.order })
			});
			const unit = FLUENCY_PATH.find((u) => u.id === plan.unitId) ?? currentUnit;
			initSession(unit, false, plan);
			const seen = new Set<string>();
			const combined = [...plan.reviewItems, ...getDueReviewItems(progress, 8)].filter((i) => !seen.has(i.prompt) && Boolean(seen.add(i.prompt)));
			if (combined.length) { drillQueue = shuffle(combined.slice(0, 12)); phaseTotal = drillQueue.length; phaseDone = 0; screen = 'reviews'; loadNextDrillItem(); }
			else { screen = 'preview'; preloadJapaneseAudio(plan.newItems.map((i) => i.audioText).filter(Boolean)); }
			return;
		} catch { /* fall through */ } finally { planningLesson = false; }
		startGuidedSession(currentUnit, false);
	}

	function startGuidedSession(unit: PathUnit = currentUnit, testOut = false) {
		if ((progress.unitMastery[unit.id] ?? 0) < 4) {
			const convBlock = getBlockingConversationForUnit(unit.order, progress, convState);
			if (convBlock) {
				void goto(`${base}/tutor?conv=${convBlock.id}`);
				return;
			}
			if (isUnitHeldByVocab(vocabPacing, unit.order) && vocabPacing.earliestUnmastered) {
				void goto(`${base}${getVocabHoldHref(vocabPacing.earliestUnmastered, 'n5')}`);
				return;
			}
		}
		initSession(unit, testOut, null);
		if (testOut) { void enterSocraticPhase(); return; }
		const due = getDueReviewItems(progress, 12);
		if (due.length) { drillQueue = shuffle(due); phaseTotal = due.length; phaseDone = 0; screen = 'reviews'; loadNextDrillItem(); }
		else { screen = 'preview'; preloadJapaneseAudio(unit.items.map((i) => i.audioText).filter(Boolean)); }
	}

	function startPastTenseCatchUp() {
		const b = getPastTenseCatchUpBundle(homeProfile.missingPastCatchUpParts);
		if (!b.items.length) return;
		isPastCatchUp = true; catchUpLessons = b.lessons; catchUpItems = b.items;
		activePlan = null; isTestOut = false; missedInSession = []; checkPassed = null; socraticMsgs = []; screen = 'preview';
		preloadJapaneseAudio([...b.lessons.flatMap((l) => l.examples.map((e) => e.audio ?? '')), ...b.items.map((i) => i.audioText)].filter(Boolean));
	}

	function markPastTenseAlreadyKnown() {
		const b = getPastTenseCatchUpBundle(homeProfile.missingPastCatchUpParts);
		const srsCards = { ...progress.srsCards };
		let nextMastery = mastery;
		for (const item of b.items) {
			srsCards[item.id] = { id: item.id, easeFactor: 2.5, interval: 6, repetitions: 2, dueDate: Date.now() + 6 * 86_400_000 };
			nextMastery = setManualStatus(nextMastery, itemMasteryKey(item), 'known');
		}
		mastery = nextMastery; progress = { ...progress, srsCards }; savePathProgress(progress);
		catchUpNotice = 'Polite past tense (でした / 〜ました) is now marked known and unlocked across all Socratic tutors.';
	}

	function startNewMaterialDrill() {
		const items = isPastCatchUp ? catchUpItems : ((progress = markUnitLessonsRead(progress, sessionUnit.id)), activePlan?.newItems.length ? activePlan.newItems : sessionUnit.items);
		drillQueue = shuffle(items); phaseTotal = items.length; phaseDone = 0; screen = 'drill'; loadNextDrillItem();
	}

	function loadNextDrillItem() {
		clearTimer();
		if (!drillQueue.length) {
			currentItem = null;
			if (screen === 'reviews') {
				if (
					(progress.unitMastery[sessionUnit.id] ?? 0) < 4 &&
					(Boolean(getBlockingConversationForUnit(sessionUnit.order, progress, convState)) || isUnitHeldByVocab(vocabPacing, sessionUnit.order))
				) {
					screen = 'home';
				} else {
					screen = 'preview';
				}
			}
			else if (screen === 'drill') {
				if (isPastCatchUp) { isPastCatchUp = false; screen = 'home'; catchUpNotice = 'Past tense catch-up complete — polite past tense (でした / 〜ました) is now unlocked across all Socratic tutors.'; }
				else void enterSocraticPhase();
			}
			return;
		}
		const item = drillQueue[0];
		currentItem = item; typedAnswer = ''; selectedChoice = null; feedback = 'none'; flaggedCurrent = false; showKanjiHint = false;
		if (item.kind === 'choice') {
			const pool = (item.distractors ?? []).filter((d) => d !== item.answer);
			choices = shuffle([item.answer, ...shuffle(pool).slice(0, 3)]);
		} else setTimeout(() => inputEl?.focus(), 20);
	}

	function gradeDrill(ok: boolean) {
		if (!currentItem) return;
		const cleanOk = ok && !showKanjiHint;
		feedback = ok ? 'correct' : 'wrong';
		progress = recordSrsReview(progress, currentItem.id, cleanOk);
		mastery = recordAttempt(mastery, itemMasteryKey(currentItem), cleanOk);
		if (currentItem.audioText) speakJapanese(currentItem.audioText);
		if (!ok) {
			mistakeLog = logMistake(mistakeLog, {
				key: itemMasteryKey(currentItem), label: currentItem.prompt, expected: currentItem.answer,
				category: currentItem.category === 'grammar' ? 'concept' : currentItem.category,
				wrongInput: currentItem.kind === 'type' ? typedAnswer : selectedChoice ?? '', audioText: currentItem.audioText
			});
			if (!missedInSession.some((m) => m.prompt === currentItem?.prompt)) missedInSession = [...missedInSession, { prompt: currentItem.prompt, answer: currentItem.answer }];
		} else if (showKanjiHint) {
			// Answered correctly with a hint — let them read the confirmation briefly, then re-queue for a clean rep
			autoAdvanceTimer = setTimeout(advanceDrill, 850);
		} else {
			phaseDone += 1;
			autoAdvanceTimer = setTimeout(advanceDrill, 480);
		}
	}

	function advanceDrill() {
		clearTimer();
		if (!currentItem) return;
		const rest = drillQueue.slice(1);
		if (feedback === 'wrong' || showKanjiHint) rest.splice(Math.min(2, rest.length), 0, currentItem);
		drillQueue = rest; loadNextDrillItem();
	}

	function markPathItemKnown() {
		if (!currentItem || feedback !== 'none') return;
		clearTimer();
		mastery = setManualStatus(mastery, itemMasteryKey(currentItem), 'known');
		progress = recordSrsReview(progress, currentItem.id, true);
		phaseDone += 1; drillQueue = drillQueue.slice(1); loadNextDrillItem();
	}

	function handleDrillKey(e: KeyboardEvent) {
		if ((screen !== 'reviews' && screen !== 'drill') || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
		if (e.key === 'Enter' && feedback === 'wrong' && !isButtonFocused(e)) { e.preventDefault(); advanceDrill(); }
		if (currentItem?.kind === 'choice' && feedback === 'none') {
			const idx = Number(e.key) - 1;
			if (idx >= 0 && idx < choices.length) { e.preventDefault(); selectedChoice = choices[idx]; gradeDrill(choices[idx] === currentItem.answer); }
		}
	}

	async function scrollChat() { await tick(); if (chatScrollEl) chatScrollEl.scrollTop = chatScrollEl.scrollHeight; }
	async function enterSocraticPhase() { screen = 'socratic'; socraticMsgs = []; checkPassed = null; await streamSocratic([]); }

	function runOfflineSocratic(userText?: string) {
		const bank = sessionUnit.offlineQuestions;
		const q = bank[offlineIdx % bank.length];
		const post = (content: string) => { socraticMsgs = [...socraticMsgs, { id: crypto.randomUUID(), role: 'assistant', content }]; void scrollChat(); };
		if (!userText) { post(q.q); return; }
		if (userText.trim().toLowerCase() === 'just tell me' || q.accept.some((re) => re.test(userText))) {
			offlineTries = 0; offlineIdx += 1;
			if (offlineIdx >= bank.length) {
				post(`Exact. ${q.explain}\n\nYou've cleared the mastery check for Unit ${sessionUnit.order}.`);
				progress = completeUnit(progress, sessionUnit, 4); checkPassed = { mastery: 4, summary: q.explain };
			} else post(`Exact. ${q.explain}\n\nNext question: ${bank[offlineIdx].q}`);
		} else if (++offlineTries >= 2) { offlineTries = 0; post(`${q.explain}\n\nPut that rule in your own words to lock it in:`); }
		else post(`Not quite. ${q.probe}`);
	}

	async function sendSocraticReply(override?: string) {
		const text = (override ?? socraticInput).trim();
		if (!text || isStreaming || checkPassed) return;
		socraticInput = '';
		const nextHistory: FeedMessage[] = [...socraticMsgs, { id: crypto.randomUUID(), role: 'user', content: text }];
		socraticMsgs = nextHistory;
		await scrollChat();
		if (offlineSocratic) runOfflineSocratic(text);
		else await streamSocratic(nextHistory);
	}

	async function streamSocratic(history: FeedMessage[]) {
		socraticAbort?.abort();
		const ctrl = new AbortController();
		socraticAbort = ctrl;
		const targetUnit = sessionUnit;
		isStreaming = true; streamingText = '';

		try {
			const completedUnitIds = FLUENCY_PATH.filter((u) => (progress.unitMastery[u.id] ?? 0) >= 4).map((u) => u.id);
			const { weakKana, weakVocab } = gatherWeakProfile();
			const learnerProfile = computeLearnerKnowledgeProfile(progress, mastery, { includeUnitOrder: targetUnit.order, maxUnitOrder: targetUnit.order, assumePrerequisitesForInclude: isTestOut });

			const full = await streamPathTutor({
				unitId: targetUnit.id, messages: history.map((m) => ({ role: m.role, content: m.content })),
				missedItems: missedInSession, completedUnitIds, unlockedKanji: [...unlockedKanji],
				socraticBrief: activePlan?.socraticBrief,
				weakKana: weakKana.map((w) => `${w.label} (${w.answer})`), weakVocab: weakVocab.map((w) => `${w.label} (${w.answer})`),
				chronicMistakes: runningMistakes.slice(0, 8), isTestOut, learnerProfile
			}, (txt) => { streamingText = stripStreamingTags(txt, ['unit_check', 'mistake']); void scrollChat(); }, ctrl.signal);

			if (ctrl.signal.aborted || sessionUnit.id !== targetUnit.id || screen !== 'socratic') return;
			const { clean, data: check, mistakes } = extractMistakesAndTag<{ passed?: boolean; mastery?: number; summary?: string }>(full, 'unit_check');
			for (const m of mistakes) mistakeLog = logMistake(mistakeLog, { key: `concept:${m.label.toLowerCase()}`, label: m.label, expected: m.expected, category: 'concept', wrongInput: m.wrongInput });
			socraticMsgs = [...socraticMsgs, { id: crypto.randomUUID(), role: 'assistant', content: clean || check?.summary || 'Let’s test one more angle.' }];
			if (check?.passed) {
				const lvl = (check.mastery === 5 ? 5 : 4) as MasteryLevel;
				progress = completeUnit(progress, sessionUnit, lvl);
				checkPassed = { mastery: lvl, summary: check.summary || 'Solid reasoning demonstrated across this unit.' };
			}
		} catch {
			if (!ctrl.signal.aborted) { offlineSocratic = true; runOfflineSocratic(undefined); }
		} finally {
			if (socraticAbort === ctrl) { isStreaming = false; streamingText = ''; await scrollChat(); if (!checkPassed) socraticInputEl?.focus(); }
		}
	}

	const cpBadgeLabel = (kind: string) => kind === 'quizlet' ? 'QUIZLET' : kind === 'quiz' ? 'SECTION QUIZ' : kind === 'unit-test' ? 'QUARTER EXAM' : kind === 'midterm' ? 'MIDTERM EXAM' : 'MOCK FINAL';
</script>

<svelte:window onkeydown={handleDrillKey} />

{#if mounted && !progress.calibrated}
	<section class="onboard card">
		<span class="badge badge-primary">Step 1 of 1 · Quick Calibration</span>
		<h1 class="jp-serif">Where are you starting in Japanese?</h1>
		<p class="page-desc">Pick your starting point. The system will guide you one measured step at a time: <strong>Spaced Reviews → Small New Batch → Jane Street Socratic Check</strong>.</p>
		{#if hasExistingProgress}
			<div class="onboard-keep">
				<button type="button" class="btn btn-primary" onclick={cancelCalibration}>Cancel — Keep Current Progress</button>
				<p class="rec-meta">You currently have saved progress (Unit {currentUnit.order}: {currentUnit.title}). Choosing a starting point below will reset your Fluency Path progress.</p>
			</div>
		{/if}
		<div class="onboard-grid">
			{#each [[0, 'UNIT 01', 'Complete Beginner', 'Start from scratch with Hiragana (あ–こ), pure vowel timing, and build up cleanly.'], [5, 'UNIT 06', 'I Can Read Kana', 'Skip basic kana drills and start at sentence structure (だ/です), は vs が, and core N5.'], [8, 'UNIT 09', 'I Know N5 Basics', 'Start at the verb conjugation engine, て-form, kanji radicals, and N4 fluency syntax.']] as const as [idx, tag, title, desc]}
				<button type="button" class="onboard-choice" onclick={() => handleCalibrateStart(idx)}>
					<span class="mono bad-c" style="font-size:0.72rem;font-weight:700">{tag}</span><strong>{title}</strong><p>{desc}</p>
				</button>
			{/each}
		</div>
	</section>
{:else if screen === 'home'}
	{#if catchUpNotice}
		<div class="fb-banner ok" style="margin-bottom:1rem">
			<span>{catchUpNotice}</span>
			<button type="button" class="btn btn-ghost btn-xs" onclick={() => (catchUpNotice = null)}>Dismiss</button>
		</div>
	{/if}

	{#if homeProfile.needsPastTenseCatchUp}
		<section class="panel card accent-banner">
			<div class="panel-head">
				<div style="max-width:60ch">
					<span class="badge badge-primary">CURRICULUM UPDATE · UNITS 6–7</span>
					<h2 style="margin-top:0.3rem">Polite Past Tense Moved Earlier (でした / 〜ました)</h2>
					<p class="panel-sub">Polite past tense is now taught in Units 6–7 so it pairs naturally with verbs, particles, and time words like <strong>きのう</strong>. Until you complete this 2-minute catch-up, all Socratic tutors will keep past tense strictly off-limits.</p>
				</div>
				<div class="head-actions">
					<button type="button" class="btn btn-primary" onclick={startPastTenseCatchUp}>Learn & Drill Past Tense (2 min) →</button>
					<button type="button" class="btn btn-ghost btn-sm" onclick={markPastTenseAlreadyKnown}>I already know polite past</button>
				</div>
			</div>
		</section>
	{/if}

	{#if dueAssessment}
		<section class="panel card accent-banner">
			<div class="panel-head">
				<div>
					<span class="badge badge-primary">{cpBadgeLabel(dueAssessment.kind)} DUE</span>
					<h2 style="margin-top:0.25rem">{dueAssessment.title}</h2>
					<p class="panel-sub">{dueAssessment.description}</p>
				</div>
				<a href={`${base}/exam?id=${dueAssessment.id}`} class="btn btn-primary btn-xl">Start {dueAssessment.kind === 'quiz' ? 'Quiz' : 'Exam'} →</a>
			</div>
		</section>
	{/if}

	{#if dueConversation && !blockingConversation}
		<section class="panel card accent-banner">
			<div class="panel-head">
				<div>
					<span class="badge badge-primary">MANDATORY CONVERSATION DUE</span>
					<h2 style="margin-top:0.25rem">{dueConversation.title} <span class="sub-jp">{dueConversation.jp}</span></h2>
					<p class="panel-sub">{dueConversation.summary}</p>
				</div>
				<a href={`${base}/tutor?conv=${dueConversation.id}`} class="btn btn-primary btn-xl">Start Conversation →</a>
			</div>
		</section>
	{/if}

	<!-- Compact Daily Command Strip -->
	<section class="panel card next-hero" class:accent-banner={Boolean(blockingConversation || blockingVocab)}>
		<div class="panel-head">
			<div class="chip-row">
				{#if blockingConversation}
					<span class="badge badge-primary">MANDATORY CONVERSATION · REQUIRED BEFORE UNIT {currentUnit.order}</span>
				{:else if blockingVocab}
					<span class="badge badge-primary">VOCAB PACING HOLD · MAX {vocabPacing.maxLeadUnits} UNITS AHEAD</span>
				{:else}
					<span class="badge badge-primary">UP NEXT · UNIT {currentUnit.order} OF {FLUENCY_PATH.length}</span>
				{/if}
				<span class="mono rec-meta">~{currentUnit.estimatedMin} min · <strong class:accent-num={dueItems.length > 0}>{dueItems.length} due</strong>{#if weakKanaCount + weakVocabCount > 0} · <strong class="accent-num">{weakKanaCount + weakVocabCount} weak</strong>{/if}</span>
			</div>
			<div class="head-actions">
				<button type="button" class="btn btn-ghost btn-xs" class:btn-primary={showStudyGuide} onclick={() => (showStudyGuide = !showStudyGuide)}>{showStudyGuide ? 'Hide Grammar Guide' : 'Grammar Guide'}</button>
				<button type="button" class="btn btn-ghost btn-xs" class:btn-primary={progress.showKanjiPeek} onclick={() => { progress = { ...progress, showKanjiPeek: !progress.showKanjiPeek }; savePathProgress(progress); }}>
					{progress.showKanjiPeek ? 'Kanji: Peek On' : 'Kanji: Progressive'}
				</button>
				<button type="button" class="btn btn-ghost btn-xs" onclick={() => (showSkillMap = !showSkillMap)}>{showSkillMap ? 'Hide ASCII' : 'ASCII Map'}</button>
				<button type="button" class="btn btn-ghost btn-xs" onclick={() => { progress = { ...progress, calibrated: false }; savePathProgress(progress); screen = 'home'; }}>Recalibrate</button>
			</div>
		</div>

		{#if blockingConversation}
			<div class="hero-main-row">
				<div class="hero-text">
					<h1 class="jp-serif" style="font-size:1.48rem">{blockingConversation.title} <span class="sub-jp">{blockingConversation.jp}</span></h1>
					<p class="page-desc" style="margin:0.15rem 0 0">
						Complete a <strong>{blockingConversation.minTurns}-turn Japanese back-and-forth conversation</strong> with <strong>{blockingConversation.partnerName}</strong> to put your Unit {blockingConversation.requiredAfterUnitOrder} Japanese to work and unlock <strong>Unit {currentUnit.order}</strong>.
					</p>
				</div>
				<div class="head-actions">
					<a href={`${base}/tutor?conv=${blockingConversation.id}`} class="btn btn-primary btn-lg">Start Conversation ({blockingConversation.partnerName}) →</a>
					{#if dueItems.length}
						<button type="button" class="btn btn-sm" onclick={startDueReviewsOnly}>Review {dueItems.length} Due Cards</button>
					{/if}
				</div>
			</div>
			<div class="chip-row">
				{#each blockingConversation.missions as m}
					<span class="badge">○ {m}</span>
				{/each}
			</div>
		{:else if blockingVocab}
			<div class="hero-main-row">
				<div class="hero-text">
					<h1 class="jp-serif" style="font-size:1.48rem">Catch Up Unit {blockingVocab.pathUnit} Vocab Before Unit {currentUnit.order}</h1>
					<p class="page-desc" style="margin:0.15rem 0 0">
						To prevent outrunning your vocabulary, Unit {currentUnit.order} stays paused until <strong>Unit {blockingVocab.pathUnit} Vocab</strong> reaches <strong>{vocabPacing.thresholdPct}% mastery</strong>
						(currently <strong>{blockingVocab.known}/{blockingVocab.total}</strong> · <strong>{blockingVocab.remainingToMaster} words left</strong>, ~{Math.max(1, Math.ceil(blockingVocab.remainingToMaster / 15))} study list{Math.ceil(blockingVocab.remainingToMaster / 15) === 1 ? '' : 's'}).
					</p>
				</div>
				<div class="head-actions">
					<a href={`${base}${getVocabHoldHref(blockingVocab, 'n5')}`} class="btn btn-primary btn-lg">
						Study Unit {blockingVocab.pathUnit} Vocab{blockingVocab.nextSet ? ` (${blockingVocab.nextSet.label})` : ''} →
					</a>
					{#if dueItems.length}
						<button type="button" class="btn btn-sm" onclick={startDueReviewsOnly}>Review {dueItems.length} Due Cards</button>
					{/if}
				</div>
			</div>
			<div class="vocab-hold-bar">
				<div class="panel-head" style="font-size:0.78rem">
					<strong>Unit {blockingVocab.pathUnit} Vocab Progress (Target: {blockingVocab.targetKnown}/{blockingVocab.total} = {vocabPacing.thresholdPct}%)</strong>
					<span class="mono">{blockingVocab.known} / {blockingVocab.targetKnown} ({blockingVocab.pct}%)</span>
				</div>
				<div class="progress-bar"><div class="progress-fill" style={`width: ${Math.min(100, Math.round((blockingVocab.known / Math.max(1, blockingVocab.targetKnown)) * 100))}%`}></div></div>
				{#if vocabPacing.laggingUnits.length > 1}
					<div class="chip-row" style="margin-top:0.2rem">
						<span class="rec-meta">Also behind:</span>
						{#each vocabPacing.laggingUnits.slice(1) as lag}
							<a href={`${base}${getVocabHoldHref(lag, 'n5')}`} class="badge">Unit {lag.pathUnit}: {lag.known}/{lag.total} ({lag.pct}%)</a>
						{/each}
					</div>
				{/if}
			</div>
		{:else}
			<div class="hero-main-row">
				<div class="hero-text">
					<h1 class="jp-serif" style="font-size:1.52rem">{currentUnit.title} <span class="sub-jp">{currentUnit.jp}</span></h1>
					<p class="page-desc" style="margin:0.15rem 0 0">{currentUnit.brief}</p>
				</div>
				<div class="head-actions">
					<button type="button" class="btn btn-primary btn-lg" onclick={startAdaptiveNextLesson} disabled={planningLesson}>{planningLesson ? 'Preparing…' : 'Next Lesson →'}</button>
					<button type="button" class="btn btn-sm" onclick={() => startGuidedSession(currentUnit, true)} disabled={planningLesson}>Test Out</button>
				</div>
			</div>
			{#if currentUnit.order >= 6 && vocabPacing.earliestUnmastered && vocabPacing.leadOverEarliest >= 1}
				{@const e = vocabPacing.earliestUnmastered}
				<div class="pacing-cue">
					<span>
						<strong>Vocab Pacing ({vocabPacing.leadOverEarliest}/{vocabPacing.maxLeadUnits} units ahead):</strong>
						Unit {e.pathUnit} Vocab is at <strong>{e.known}/{e.total} ({e.pct}%)</strong> — reach {vocabPacing.thresholdPct}% ({e.remainingToMaster} words left) before Unit {vocabPacing.maxAllowedUnitOrder + 1}.
					</span>
					<a href={`${base}${getVocabHoldHref(e, 'n5')}`} class="btn btn-xs">Study U{e.pathUnit} Vocab →</a>
				</div>
			{/if}
			<div class="pipeline">
				<div class="pipe-step" class:muted={!dueItems.length}><span class="pipe-num mono">1</span><div><strong>Spaced Reviews</strong><span>{dueItems.length ? `${dueItems.length} due cards` : 'None due right now'}</span></div></div>
				<span class="step-sep" aria-hidden="true">→</span>
				<div class="pipe-step"><span class="pipe-num mono">2</span><div><strong>Concept Lessons + Drill</strong><span>{currentUnit.lessons.length} lessons · {currentUnit.items.length} recall items</span></div></div>
				<span class="step-sep" aria-hidden="true">→</span>
				<div class="pipe-step"><span class="pipe-num mono">3</span><div><strong>Fair Socratic Check</strong><span>Strictly scoped to taught lessons</span></div></div>
			</div>
		{/if}
	</section>

	{#if showStudyGuide}
		<section class="panel card">
			<div class="panel-head">
				<div><h2>Grammar & Concept Study Guide</h2><p class="panel-sub">Every rule tested in Socratic Checks and Exams lives here. Click any example to hear native audio.</p></div>
				<button type="button" class="btn btn-ghost btn-sm" onclick={() => (showStudyGuide = false)}>Close</button>
			</div>
			<div class="record-table">
				{#each FLUENCY_PATH as unit}
					{@const unlocked = unit.order <= currentUnit.order || (progress.unitMastery[unit.id] ?? 0) >= 4}
					<details class="guide-unit" open={unit.id === currentUnit.id}>
						<summary class="guide-summary">
							<span class="mono bad-c" style="font-size:0.75rem;font-weight:700">Unit {String(unit.order).padStart(2, '0')}</span>
							<strong style="flex:1">{unit.title}</strong>
							<span class="badge" class:badge-success={unlocked}>{unlocked ? `${unit.lessons.length} lessons` : 'Upcoming'}</span>
						</summary>
						<div style="margin-top:0.65rem"><LessonList lessons={unit.lessons} compact {unlockedKanji} /></div>
					</details>
				{/each}
			</div>
		</section>
	{/if}

	{#if showSkillMap}<pre class="ascii-box mono" style="margin-bottom:1rem">{asciiMap}</pre>{/if}

	<!-- Multi-Lane N5 -> N4 Path Header & View Switcher -->
	<div class="page-head" style="margin-bottom:0.75rem">
		<div>
			<h2 class="jp-serif" style="font-size:1.38rem">Multi-Lane Fluency Roadmap <span class="sub-jp">N5 → N4 進路マップ</span></h2>
			<p class="panel-sub">Track every skill area in parallel — Script (Kana + Kanji), Grammar, Vocab, Mandatory Conversations, and Checkpoints for JLPT N5, then advance into JLPT N4.</p>
		</div>
		<div class="seg-toggle" role="group" aria-label="Path Layout">
			<button type="button" class:active={pathView === 'roadmap'} onclick={() => (pathView = 'roadmap')}>Multi-Lane Map</button>
			<button type="button" class:active={pathView === 'list'} onclick={() => (pathView = 'list')}>Unit List ({masteredCount}/{FLUENCY_PATH.length})</button>
		</div>
	</div>

	{#if pathView === 'roadmap'}
		<MultiLaneRoadmap
			{roadmap}
			bind:activeTrack
			onStartUnit={(unitId, testOut) => startGuidedSession(getUnitById(unitId), testOut)}
			onOpenNotes={(unitId) => openUnitNotesModal(unitId)}
			onOpenStudyGuide={() => (showStudyGuide = true)}
		/>
	{:else}
		<div class="unit-list" style="margin-bottom:1.25rem">
			{#each FLUENCY_PATH as unit, idx}
				{@const lvl = progress.unitMastery[unit.id] ?? 0}
				{@const isCurrent = idx === progress.currentUnitIndex}
				{@const isMastered = lvl >= 4}
				{@const convBlock = !isMastered ? getBlockingConversationForUnit(unit.order, progress, convState) : null}
				{@const vocabHeld = !isMastered && !convBlock && isUnitHeldByVocab(vocabPacing, unit.order)}
				{@const isLocked = (idx > progress.currentUnitIndex && !isMastered) || Boolean(convBlock) || vocabHeld}
				{@const unstudied = isMastered ? unit.items.filter((i) => !progress.srsCards[i.id]).length : 0}
				{@const chVocab = unit.order >= 6 ? getN5VocabForPathUnit(unit.order) : []}
				{@const chTopics = unit.order >= 6 ? n5TopicUnits.filter((t) => t.pathUnit === unit.order) : []}
				{@const chKnown = chVocab.filter((v) => getRecord(mastery, `vocab:${v.id}`).status === 'known').length}
				{@const cp = SYLLABUS_ASSESSMENTS.find((a) => a.unlockAfterUnitOrder === unit.order)}
				{@const convAfter = N5_MANDATORY_CONVERSATIONS.find((c) => c.requiredAfterUnitOrder === unit.order)}

				<article class="panel card unit-card" class:current={isCurrent && !vocabHeld && !convBlock} class:mastered={isMastered} class:locked={isLocked}>
					<div class="panel-head">
						<div class="unit-left">
							<span class="status-dot mono">{isMastered ? '✓' : convBlock || vocabHeld ? '!' : isCurrent ? '●' : unit.order}</span>
							<div>
								<div class="chip-row" style="margin-bottom:0.2rem">
									<span class="rec-meta">{unit.stageLabel}</span>
									{#if isMastered}<span class="badge badge-success">{lvl}/5 Mastered</span>{#if unstudied}<span class="badge badge-primary">+{unstudied} new items</span>{/if}
									{:else if convBlock}<span class="badge badge-primary">Conversation Hold · Finish "{convBlock.title}"</span>
									{:else if vocabHeld && vocabPacing.earliestUnmastered}<span class="badge badge-warn">Vocab Hold · Finish U{vocabPacing.earliestUnmastered.pathUnit} ({vocabPacing.earliestUnmastered.pct}% / {vocabPacing.thresholdPct}%)</span>
									{:else if isCurrent}<span class="badge badge-primary">Current Focus</span>{/if}
								</div>
								<h3 class="unit-title">Unit {unit.order}: {unit.title} <span class="sub-jp">{unit.jp}</span></h3>
								<div class="chip-row" style="margin-top:0.25rem">
									{#each unit.pillars as p}<span class="badge">{PILLAR_LABELS[p]}</span>{/each}
									<span class="mono rec-meta">{unit.lessons.length} lesson{unit.lessons.length === 1 ? '' : 's'}{#if progress.lessonsRead[unit.id] || isMastered} · read ✓{/if}</span>
								</div>
								{#if chVocab.length}<p class="mono rec-meta" style="margin-top:0.2rem">N5 Vocab Topics: {chKnown} / {chVocab.length} words mastered ({chTopics.map((t) => t.title).join(' · ')})</p>{/if}
							</div>
						</div>
						<div class="head-actions">
							<button type="button" class="btn btn-ghost btn-sm" onclick={() => toggleUnitNotes(unit.id)}>{expandedNotesUnitId === unit.id ? 'Hide Notes' : 'Lesson Notes'}</button>
							{#if (isMastered || isCurrent) && !cp}<a href={`${base}/exam?id=quizlet:unit:${unit.order}`} class="btn btn-ghost btn-sm">{transcript.bestByAssessment[`quizlet:unit:${unit.order}`]?.passed ? `Quizlet ${transcript.bestByAssessment[`quizlet:unit:${unit.order}`].letterGrade} ✓` : 'Unit Quizlet →'}</a>{/if}
							{#if unit.order >= 7 && unit.order <= 10 && !isLocked}<a href={`${base}/verbs`} class="btn btn-ghost btn-sm">Verb Lab →</a>{/if}
							{#if chVocab.length && !isLocked}<a href={`${base}/vocab?pathUnit=${unit.order}`} class="btn btn-ghost btn-sm">Vocab Topics →</a>{/if}
							{#if convBlock}<a href={`${base}/tutor?conv=${convBlock.id}`} class="btn btn-primary btn-sm">Start Chat →</a>
							{:else if vocabHeld && vocabPacing.earliestUnmastered}<a href={`${base}${getVocabHoldHref(vocabPacing.earliestUnmastered, 'n5')}`} class="btn btn-primary btn-sm">Finish U{vocabPacing.earliestUnmastered.pathUnit} Vocab →</a>
							{:else if isCurrent}<button type="button" class="btn btn-primary btn-sm" onclick={() => startGuidedSession(unit, false)} disabled={planningLesson}>Study →</button>
							{:else if isMastered}<button type="button" class="btn btn-sm" class:btn-primary={unstudied > 0} onclick={() => startGuidedSession(unit, false)} disabled={planningLesson}>{unstudied ? 'Drill New →' : 'Review'}</button>
							{:else}<button type="button" class="btn btn-ghost btn-sm" onclick={() => startGuidedSession(unit, true)} disabled={planningLesson}>Test Out</button>{/if}
						</div>
					</div>
					{#if expandedNotesUnitId === unit.id}
						<div style="padding-top:0.75rem;border-top:1px solid var(--border)"><LessonList lessons={unit.lessons} compact {unlockedKanji} /></div>
					{/if}
				</article>

				{#if convAfter}
					{@const cUnlocked = isConversationUnlocked(convAfter, progress)}
					{@const cDone = Boolean(convState.completed[convAfter.id])}
					<article class="rec-row card cp-card" class:cp-due={cUnlocked && !cDone} class:cp-passed={cDone} class:locked={!cUnlocked && !cDone}>
						<div class="unit-left">
							<span class="status-dot mono">{cDone ? '✓' : '話'}</span>
							<div>
								<div class="chip-row">
									<span class="badge badge-warn">MANDATORY CONVERSATION</span>
									{#if cDone}<span class="badge badge-success">Completed ✓</span>
									{:else if cUnlocked}<span class="badge badge-primary">Required Now</span>
									{:else}<span class="rec-meta">{convAfter.minTurns} turns · after Unit {convAfter.requiredAfterUnitOrder}</span>{/if}
								</div>
								<strong style="font-size:0.98rem">{convAfter.title} ({convAfter.partnerName}) <span class="sub-jp">{convAfter.jp}</span></strong>
							</div>
						</div>
						<a href={`${base}/tutor?conv=${convAfter.id}`} class="btn btn-sm" class:btn-primary={cUnlocked && !cDone}>
							{cDone ? 'Chat Again' : cUnlocked ? 'Start Conversation →' : 'Preview'}
						</a>
					</article>
				{/if}

				{#if cp}
					{@const cpProg = getAssessmentProgress(cp, progress, transcript, { mastery, socratic: socraticState, conversations: convState })}
					{@const cpUnlocked = cpProg.unlocked}
					{@const cpBest = transcript.bestByAssessment[cp.id]}
					{@const cpNext = cpProg.requirements.find((r) => !r.met)}
					<article class="rec-row card cp-card" class:cp-due={cpUnlocked && !cpBest?.passed} class:cp-passed={cpBest?.passed} class:locked={!cpUnlocked && !cpBest}>
						<div class="unit-left" style="flex:1;min-width:240px">
							<span class="status-dot mono">{cpBest?.passed ? cpBest.letterGrade : cp.kind === 'quiz' ? 'Q' : '★'}</span>
							<div style="flex:1;min-width:0">
								<div class="chip-row">
									<span class="badge" class:badge-primary={cp.kind !== 'quiz'}>{cpBadgeLabel(cp.kind)}</span>
									{#if cpBest?.passed}<span class="badge badge-success">Passed · {cpBest.finalPercent}%</span>
									{:else if cpUnlocked}<span class="badge badge-primary">Due Now · {cpProg.overallPct}% ready</span>
									{:else}<span class="mono rec-meta">Unlock progress: {cpProg.overallPct}% ({cpProg.metCount}/{cpProg.totalCount})</span>{/if}
								</div>
								<strong style="font-size:0.98rem">{cp.title} <span class="sub-jp">{cp.jp}</span></strong>
								{#if !cpBest?.passed}
									<div style="max-width:420px;margin-top:0.28rem">
										<div class="progress-bar" style="height:5px"><div class="progress-fill" style={`width: ${cpProg.overallPct}%`}></div></div>
										{#if cpNext}<span class="rec-meta" style="display:block;margin-top:0.16rem">Next to unlock: {cpNext.label} — {cpNext.detail}</span>{/if}
									</div>
								{/if}
							</div>
						</div>
						<a href={cpBest?.passed || cpUnlocked ? `${base}/exam?id=${cp.id}` : `${base}/exam#${cp.id}`} class="btn btn-sm" class:btn-primary={cpUnlocked && !cpBest?.passed}>
							{cpBest?.passed ? 'Retake' : cpUnlocked ? `Take ${cp.kind === 'quiz' ? 'Quiz' : 'Exam'} →` : 'View Progress →'}
						</a>
					</article>
				{/if}
			{/each}
		</div>
	{/if}

	{#if runningMistakes.length}
		<section class="panel card">
			<div class="panel-head">
				<div>
					<h2>Running Mistake Log</h2>
					<p class="panel-sub">{runningMistakes.length} tracked · <strong class:accent-num={repeatMistakeCount > 0}>{repeatMistakeCount} repeated (2×+)</strong> — automatically fed into Next Lesson & Socratic Exams</p>
				</div>
				<button type="button" class="btn btn-primary btn-sm" onclick={startAdaptiveNextLesson} disabled={planningLesson}>Drill These Now →</button>
			</div>
			<MistakeList mistakes={runningMistakes} limit={12} onClear={(k) => (mistakeLog = clearMistake(mistakeLog, k))} />
		</section>
	{/if}

	{#if notesModalUnit}
		<div class="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Unit ${notesModalUnit.order} lesson notes`}>
			<div class="modal card notes-modal">
				<div class="panel-head">
					<div>
						<span class="badge badge-indigo">Unit {notesModalUnit.order} Concept Lessons</span>
						<h3 style="margin-top:0.2rem">{notesModalUnit.title} <span class="sub-jp">{notesModalUnit.jp}</span></h3>
					</div>
					<button type="button" class="btn btn-ghost btn-sm" onclick={() => (notesModalUnitId = null)}>Close</button>
				</div>
				<div class="notes-modal-body">
					<LessonList lessons={notesModalUnit.lessons} numbered compact {unlockedKanji} />
				</div>
				<div class="modal-actions">
					<button type="button" class="btn btn-ghost btn-sm" onclick={() => (notesModalUnitId = null)}>Close</button>
					<button type="button" class="btn btn-primary btn-sm" onclick={() => { const u = notesModalUnit!; notesModalUnitId = null; startGuidedSession(u, false); }}>Study Unit {notesModalUnit.order} →</button>
				</div>
			</div>
		</div>
	{/if}
{:else}
	<div class="session-topbar">
		<button type="button" class="btn btn-ghost btn-sm" onclick={exitToHome}>← Exit to Path</button>
		{#if isPastCatchUp}
			<div class="stepper">
				<span class="step-pill" class:active={screen === 'preview'} class:done={screen === 'drill'}>1. Lessons</span>
				<span class="step-sep">›</span>
				<span class="step-pill" class:active={screen === 'drill'}>2. Quick Drill</span>
			</div>
			<span class="mono rec-meta">でした・ました</span>
		{:else}
			<div class="stepper">
				<span class="step-pill" class:active={screen === 'reviews'} class:done={screen !== 'reviews'}>1. Reviews</span>
				<span class="step-sep">›</span>
				<span class="step-pill" class:active={screen === 'preview' || screen === 'drill'} class:done={screen === 'socratic'}>2. Unit {sessionUnit.order}</span>
				<span class="step-sep">›</span>
				<span class="step-pill" class:active={screen === 'socratic'}>3. Socratic Check</span>
			</div>
			<span class="mono rec-meta">{sessionUnit.jp}</span>
		{/if}
	</div>

	{#if activePlan?.teacherNote}
		<div class="rec-row card" style="margin-bottom:0.9rem;border-color:var(--indigo)">
			<span class="badge badge-indigo">Teacher</span><p style="flex:1;font-size:0.9rem">{activePlan.teacherNote}</p>
		</div>
	{/if}

	{#if screen === 'preview'}
		{@const previewLessons = isPastCatchUp ? catchUpLessons : sessionUnit.lessons}
		{@const previewItems = isPastCatchUp ? catchUpItems : (activePlan?.newItems.length ? activePlan.newItems : sessionUnit.items)}
		{@const kanjiItems = previewItems.filter((i) => i.category === 'kanji')}
		{@const cardItems = previewItems.filter((i) => i.category !== 'grammar' && i.category !== 'kanji')}
		{@const conceptCount = previewItems.filter((i) => i.category === 'grammar').length}
		<section class="panel card" style="max-width:880px;margin:0 auto">
			<span class="badge badge-primary" style="align-self:flex-start">{isPastCatchUp ? 'Past Tense Catch-Up · Units 6–7' : 'Step 2 of 3 · Learn Concepts & Preview Cards'}</span>
			<h1 class="jp-serif" style="font-size:1.55rem">{isPastCatchUp ? 'Polite Past Tense: でした & 〜ました' : (activePlan?.title ?? `Unit ${sessionUnit.order}: ${sessionUnit.title}`)}</h1>
			<p class="panel-sub">{isPastCatchUp ? 'Master the 4-way copula grid (です / じゃありません / でした / じゃありませんでした) and the 4-way polite verb grid (〜ます / 〜ません / 〜ました / 〜ませんでした) in pure kana.' : sessionUnit.keyPoint}</p>
			<div class="panel-head"><h2>Concept Lessons ({previewLessons.length})</h2><span class="rec-meta">{isPastCatchUp ? 'Completing this short drill unlocks polite past tense across all Socratic tutors.' : 'Everything tested in your Socratic Check is taught right here.'}</span></div>
			<LessonList lessons={previewLessons} numbered {unlockedKanji} />
			{#if kanjiItems.length}
				{@const safeIdx = Math.min(previewKanjiIdx, kanjiItems.length - 1)}
				{@const activeKItem = kanjiItems[safeIdx]}
				{@const activeKInfo = activeKItem ? getKanjiByChar(activeKItem.prompt) : undefined}
				<div class="panel-head" style="margin-top:0.35rem">
					<div>
						<h2>Kanji Breakdowns ({kanjiItems.length})</h2>
						<span class="rec-meta">Step through each kanji’s radical, visual story, readings, and real words before drilling.</span>
					</div>
					<div class="head-actions">
						<div class="seg-toggle" role="group" aria-label="Kanji preview layout">
							<button type="button" class:active={previewKanjiView === 'walkthrough'} onclick={() => (previewKanjiView = 'walkthrough')}>1-by-1 Study</button>
							<button type="button" class:active={previewKanjiView === 'grid'} onclick={() => (previewKanjiView = 'grid')}>All Cards</button>
						</div>
						<a href={`${base}/script?tab=kanji`} class="btn btn-ghost btn-xs">Kanji Lab (Learn 5) →</a>
					</div>
				</div>
				{#if previewKanjiView === 'walkthrough' && activeKItem}
					<div class="kanji-walkthrough">
						<div class="panel-head">
							<span class="badge badge-indigo">Kanji {safeIdx + 1} of {kanjiItems.length}{#if activeKInfo} · {activeKInfo.strokes} strokes{/if}</span>
							<div class="head-actions">
								<button type="button" class="btn btn-ghost btn-xs" disabled={safeIdx === 0} onclick={() => (previewKanjiIdx = Math.max(0, safeIdx - 1))}>← Prev</button>
								<button type="button" class="btn btn-xs" disabled={safeIdx >= kanjiItems.length - 1} onclick={() => (previewKanjiIdx = Math.min(kanjiItems.length - 1, safeIdx + 1))}>Next →</button>
							</div>
						</div>
						<div class="kw-top">
							<button type="button" class="kw-char jp-serif" onclick={() => activeKItem.audioText && speakJapanese(activeKItem.audioText)} title="Click to hear reading">{activeKItem.prompt}</button>
							<div style="flex:1;min-width:200px">
								<h3 style="font-size:1.3rem;text-transform:capitalize">{activeKItem.answer}</h3>
								<div class="chip-row" style="margin-top:0.25rem">
									{#if activeKInfo}<span class="badge">Radical: <strong class="jp-serif" style="margin-left:0.18rem">{activeKInfo.radical}</strong> ({activeKInfo.radicalMeaning})</span>{/if}
									{#if activeKItem.subprompt}<span class="mono rec-meta">{activeKItem.subprompt}</span>{/if}
									{#if activeKItem.audioText}<button type="button" class="btn btn-ghost btn-xs" onclick={() => speakJapanese(activeKItem.audioText)}>🔊 Listen</button>{/if}
								</div>
								{#if activeKInfo?.mnemonic || activeKItem.hint}
									<p class="kw-story"><strong>Visual Story:</strong> {activeKInfo?.mnemonic ?? activeKItem.hint}</p>
								{/if}
							</div>
						</div>
						{#if activeKInfo?.compounds.length}
							<div class="chip-row">
								<span class="rec-meta" style="font-weight:600">Real words:</span>
								{#each activeKInfo.compounds as comp}
									<button type="button" class="kw-comp-pill" onclick={() => speakJapanese(comp.word)} title="Listen">
										<strong class="jp-serif">{comp.word}</strong>
										<span class="bad-c">{comp.reading}</span>
										<span class="rec-meta">— {comp.meaning}</span>
										<span>🔊</span>
									</button>
								{/each}
							</div>
						{/if}
						<div class="kw-strip">
							{#each kanjiItems as ki, i}
								<button type="button" class="kw-dot jp-serif" class:active={i === safeIdx} onclick={() => (previewKanjiIdx = i)}>{ki.prompt}</button>
							{/each}
						</div>
					</div>
				{:else}
					<div class="kanji-study-grid">
						{#each kanjiItems as item}
							{@const info = getKanjiByChar(item.prompt)}
							<button type="button" class="kanji-study-card" onclick={() => item.audioText && speakJapanese(item.audioText)}>
								<div class="ksc-head">
									<strong class="jp-serif ksc-char">{item.prompt}</strong>
									<div style="text-align:left">
										<strong style="font-size:0.95rem;text-transform:capitalize">{item.answer}</strong>
										{#if info}<div class="rec-meta">Radical: <strong class="jp-serif">{info.radical}</strong> ({info.radicalMeaning})</div>{/if}
										{#if item.subprompt}<div class="mono rec-meta">{item.subprompt}</div>{/if}
									</div>
								</div>
								{#if info?.mnemonic || item.hint}<p class="ksc-story">{info?.mnemonic ?? item.hint}</p>{/if}
								{#if info?.compounds[0]}
									<div class="rec-meta">e.g. <strong>{info.compounds[0].word}</strong> ({info.compounds[0].reading}) — {info.compounds[0].meaning}</div>
								{/if}
							</button>
						{/each}
					</div>
				{/if}
			{/if}
			{#if cardItems.length}
				<div class="panel-head"><h2>Vocab & Kana Cards ({cardItems.length})</h2><span class="rec-meta">Click any tile to hear its pronunciation.</span></div>
				<div class="preview-grid">
					{#each cardItems as item}
						{@const d = resolveItemDisplay(item, unlockedKanji, progress.showKanjiPeek)}
						<button type="button" class="preview-tile" onclick={() => item.audioText && speakJapanese(item.audioText)}>
							{#if d.furigana}<span class="rec-meta">{d.furigana}</span>{/if}
							<strong class="jp-serif" style="font-size:1.55rem">{d.primary}</strong>
							<span style="font-size:0.84rem">{item.answer}</span>
							{#if item.subprompt}<span class="rec-meta">{item.subprompt}</span>{/if}
						</button>
					{/each}
				</div>
			{/if}
			{#if conceptCount}<p class="panel-sub">+ <strong>{conceptCount} concept & reading check{conceptCount === 1 ? '' : 's'}</strong> from the lessons above are included in the active-recall drill so you get reps before the Socratic Check.</p>{/if}
			<div class="head-actions">
				<button type="button" class="btn btn-primary btn-xl" onclick={startNewMaterialDrill}>I’ve Read the Lessons — Start {isPastCatchUp ? 'Quick ' : ''}Drill ({previewItems.length} items) →</button>
				{#if !isPastCatchUp}<button type="button" class="btn btn-ghost" onclick={() => { progress = markUnitLessonsRead(progress, sessionUnit.id); void enterSocraticPhase(); }}>Skip straight to Socratic Check</button>{/if}
			</div>
		</section>
	{:else if screen === 'reviews' || screen === 'drill'}
		<section class="drill-card card">
			{#if currentItem}
				{@const disp = resolveItemDisplay(currentItem, unlockedKanji, progress.showKanjiPeek)}
				{@const rec = getRecord(mastery, itemMasteryKey(currentItem))}
				{@const kInfo = currentItem.category === 'kanji' ? getKanjiByChar(currentItem.prompt) : undefined}
				<div class="drill-head">
					<span class="badge badge-indigo">{screen === 'reviews' ? 'Step 1 · Due SRS Review' : isPastCatchUp ? 'Past Tense Catch-Up Drill' : `Step 2 · Unit ${sessionUnit.order} Recall`}</span>
					<span class="mono rec-meta">{phaseDone}/{phaseTotal} · {drillQueue.length} left</span>
				</div>
				<div class="progress-bar"><div class="progress-fill" style={`width: ${phaseTotal ? Math.min(100, (phaseDone / phaseTotal) * 100) : 0}%`}></div></div>
				<div class="rec-row">
					<span class="mono rec-meta">✓{rec.correct} / ✗{rec.wrong}</span>
					<div class="head-actions">
						<button type="button" class="btn btn-xs" onclick={markPathItemKnown} disabled={feedback !== 'none'}>✓ I know this</button>
						<button type="button" class="btn btn-xs" class:btn-primary={flaggedCurrent} onclick={() => { if (!currentItem) return; mastery = setManualStatus(mastery, itemMasteryKey(currentItem), 'flagged'); flaggedCurrent = true; }}>{flaggedCurrent ? '✗ Flagged' : '✗ Flag to grind'}</button>
					</div>
				</div>
				<div class="drill-body">
					{#if currentItem.category === 'grammar'}<span class="badge badge-indigo">Concept & Grammar Check</span>{/if}
					{#if disp.furigana && (progress.showKanjiPeek || feedback !== 'none')}<span class="rec-meta">{disp.furigana}</span>{/if}
					<div class="drill-prompt jp-serif" class:prompt-concept={currentItem.category === 'grammar'}>{disp.primary}</div>
					{#if disp.substituted}<span class="badge badge-success">Kanji unlocked</span>{/if}
					{#if currentItem.subprompt}<p class="drill-sub">{currentItem.subprompt}</p>{/if}
					{#if kInfo}
						{#if showKanjiHint}
							<div class="drill-kanji-hint">
								<strong>Radical {kInfo.radical} ({kInfo.radicalMeaning}):</strong> {kInfo.mnemonic}
							</div>
						{:else if feedback === 'none'}
							<button type="button" class="btn btn-ghost btn-xs" onclick={() => (showKanjiHint = true)}>💡 Hint: Radical & Visual Story</button>
						{/if}
					{/if}
					{#if currentItem.audioText}<button type="button" class="btn btn-ghost btn-sm" onclick={() => speakJapanese(currentItem?.audioText ?? '')}>🔊 Listen</button>{/if}
				</div>
				{#if currentItem.kind === 'type'}
					<form class="type-form" onsubmit={(e) => { e.preventDefault(); if (currentItem && feedback === 'none' && typedAnswer.trim()) gradeDrill(currentItem.acceptedAnswers.some((a) => a.toLowerCase() === typedAnswer.trim().toLowerCase())); }}>
						<KanaInput bind:this={inputEl} bind:value={typedAnswer} bind:mode={drillImeMode} placeholder={currentItem.hint ?? 'Type your answer…'} disabled={feedback !== 'none'} />
						<button type="submit" class="btn btn-primary" disabled={feedback !== 'none' || !typedAnswer.trim()}>Check</button>
					</form>
				{:else}
					<ChoiceGrid options={choices} correctValue={currentItem.answer} selectedValue={selectedChoice} showResult={feedback !== 'none'}
						onSelect={(ch) => { selectedChoice = ch; gradeDrill(ch === currentItem?.answer); }} />
				{/if}
				{#if feedback === 'wrong'}
					<div class="wrong-banner">
						<div>
							Correct answer: <strong>{currentItem.answer}</strong>{#if kInfo} — Radical <strong>{kInfo.radical}</strong> ({kInfo.radicalMeaning}): {kInfo.mnemonic}{#if kInfo.compounds[0]} · Word: <strong>{kInfo.compounds[0].word}</strong> ({kInfo.compounds[0].reading} = {kInfo.compounds[0].meaning}){/if}{:else if currentItem.hint && currentItem.category === 'kanji'} — {currentItem.hint}{:else if currentItem.subprompt && currentItem.category === 'grammar'} — {currentItem.subprompt}{/if}
						</div>
						<button type="button" class="btn btn-primary btn-sm" onclick={advanceDrill}>Got it (Enter) →</button>
					</div>
				{/if}
			{/if}
		</section>
	{:else if screen === 'socratic'}
		<section class="socratic-card card">
			<div class="socratic-head">
				<div>
					<span class="badge badge-primary">Step 3 of 3 · Jane Street Socratic Mastery Check</span>
					<h2 class="jp-serif" style="margin-top:0.25rem">Unit {sessionUnit.order}: {sessionUnit.title}</h2>
					<div class="chip-row" style="margin-top:0.35rem">
						<span class="rec-meta" style="font-weight:600">Tutor scope:</span>
						{#each sessionScopeBadges as b}<span class="badge">{b}</span>{/each}
					</div>
				</div>
				<span class="badge" class:badge-success={!offlineSocratic}>{offlineSocratic ? 'Offline Check' : 'Live AI Socratic'}</span>
			</div>
			<ChatFeed bind:container={chatScrollEl} messages={socraticMsgs} {isStreaming} {streamingText} />
			{#if checkPassed}
				<div class="fb-banner ok" style="margin:0.85rem 1rem;border-radius:var(--radius-sm)">
					<div><span class="badge badge-success">Unit {sessionUnit.order} Mastered ({checkPassed.mastery}/5)</span><p style="margin-top:0.3rem">{checkPassed.summary}</p></div>
					<div class="head-actions">
						<button type="button" class="btn" onclick={exitToHome}>Back to Path</button>
						{#if blockingConversation}
							<a href={`${base}/tutor?conv=${blockingConversation.id}`} class="btn btn-primary">Start Required Chat: {blockingConversation.title} →</a>
						{:else if blockingVocab}
							<a href={`${base}${getVocabHoldHref(blockingVocab, 'n5')}`} class="btn btn-primary">Catch Up Unit {blockingVocab.pathUnit} Vocab →</a>
						{:else if sessionUnit.order < FLUENCY_PATH.length}
							<button type="button" class="btn btn-primary" onclick={startAdaptiveNextLesson} disabled={planningLesson}>{planningLesson ? 'Preparing…' : 'Next Lesson →'}</button>
						{/if}
					</div>
				</div>
			{:else}
				<form class="chat-composer" onsubmit={(e) => { e.preventDefault(); sendSocraticReply(); }}>
					<KanaInput bind:this={socraticInputEl} bind:value={socraticInput} bind:mode={socraticImeMode} multiline rows={2} onsubmit={() => sendSocraticReply()} placeholder="Answer in English or Japanese (Enter to send)…" disabled={isStreaming} />
					<div class="head-actions">
						<button type="button" class="btn btn-ghost btn-sm" onclick={() => sendSocraticReply('just tell me')} disabled={isStreaming}>Just tell me</button>
						<button type="submit" class="btn btn-primary" disabled={isStreaming || !socraticInput.trim()}>Send</button>
					</div>
				</form>
			{/if}
		</section>
	{/if}
{/if}

<style>
	.onboard { max-width: 760px; margin: 1.5rem auto; padding: 2rem; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 0.9rem; }
	.onboard-keep { display: flex; flex-direction: column; align-items: center; gap: 0.45rem; width: 100%; padding: 0.85rem 1rem; border-radius: var(--radius-sm); background: var(--surface-alt); border: 1px solid var(--border-strong); }
	.onboard-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.85rem; width: 100%; margin-top: 0.4rem; }
	.onboard-choice { text-align: left; padding: 1.1rem; border-radius: var(--radius); border: 1px solid var(--border-strong); background: var(--surface-alt); color: var(--text); display: flex; flex-direction: column; gap: 0.3rem; }
	.onboard-choice:hover { border-color: var(--primary); }
	.onboard-choice p { font-size: 0.82rem; color: var(--text-secondary); }
	.guide-unit { padding: 0.72rem 0.9rem; border-radius: var(--radius-sm); background: var(--surface-alt); border: 1px solid var(--border); }
	.guide-summary { display: flex; align-items: center; gap: 0.6rem; cursor: pointer; list-style: none; }
	.next-hero { border-color: color-mix(in srgb, var(--primary) 45%, var(--border)); }
	.hero-main-row { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; }
	.hero-text { flex: 1; min-width: 240px; }
	.vocab-hold-bar { display: flex; flex-direction: column; gap: 0.42rem; padding: 0.72rem 0.88rem; border-radius: var(--radius-sm); background: var(--surface); border: 1px solid var(--border); }
	.pacing-cue { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; padding: 0.52rem 0.78rem; border-radius: var(--radius-sm); background: color-mix(in srgb, var(--warn-soft) 55%, var(--surface)); border: 1px solid color-mix(in srgb, var(--warn) 45%, var(--border)); font-size: 0.8rem; }
	.notes-modal { max-width: 720px; max-height: 85vh; }
	.notes-modal-body { overflow-y: auto; padding-right: 0.2rem; }
	.pipeline { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; padding: 0.7rem 0.85rem; border-radius: var(--radius-sm); background: var(--surface-alt); border: 1px solid var(--border); }
	.pipe-step { display: flex; align-items: center; gap: 0.5rem; font-size: 0.84rem; }
	.pipe-step.muted { opacity: 0.55; }
	.pipe-step span:last-child { display: block; font-size: 0.74rem; color: var(--text-secondary); }
	.pipe-num { width: 1.55rem; height: 1.55rem; border-radius: 50%; background: var(--surface); border: 1px solid var(--border-strong); display: inline-flex; align-items: center; justify-content: center; font-size: 0.75rem; font-weight: 700; flex-shrink: 0; }
	.unit-list { display: flex; flex-direction: column; gap: 0.65rem; }
	.unit-card { margin-bottom: 0; }
	.unit-card.current { border-color: var(--primary); background: color-mix(in srgb, var(--primary-soft) 28%, var(--surface)); }
	.unit-card.mastered { border-left: 3px solid var(--success); }
	.unit-card.locked, .cp-card.locked { opacity: 0.72; }
	.cp-card { padding: 0.85rem 1.15rem; background: var(--surface); }
	.cp-card.cp-due { border-color: var(--primary); background: color-mix(in srgb, var(--primary-soft) 35%, var(--surface)); }
	.cp-card.cp-passed { border-left: 3px solid var(--success); }
	.unit-left { display: flex; align-items: flex-start; gap: 0.8rem; }
	.status-dot { width: 2rem; height: 2rem; border-radius: 50%; background: var(--surface-alt); border: 1px solid var(--border-strong); display: inline-flex; align-items: center; justify-content: center; font-size: 0.78rem; font-weight: 700; flex-shrink: 0; }
	.unit-card.mastered .status-dot, .cp-card.cp-passed .status-dot { background: var(--success-soft); border-color: var(--success); color: var(--success); }
	.unit-card.current .status-dot, .cp-card.cp-due .status-dot { background: var(--primary); border-color: var(--primary); color: #fff; }
	.unit-title { font-size: 1.04rem; }
	.preview-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 0.55rem; }
	.preview-tile { padding: 0.7rem 0.5rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface-alt); color: var(--text); display: flex; flex-direction: column; align-items: center; gap: 0.15rem; text-align: center; }
	.preview-tile:hover { border-color: var(--primary); }
	.kanji-walkthrough { padding: 1rem 1.15rem; border-radius: var(--radius); background: var(--surface-alt); border: 1px solid var(--border-strong); display: flex; flex-direction: column; gap: 0.85rem; }
	.kw-top { display: flex; align-items: flex-start; gap: 1.05rem; flex-wrap: wrap; }
	.kw-char { width: 5.2rem; height: 5.2rem; border-radius: var(--radius); background: var(--surface); border: 1.5px solid var(--border-strong); display: flex; align-items: center; justify-content: center; font-size: 3.1rem; color: var(--text); flex-shrink: 0; }
	.kw-char:hover { border-color: var(--primary); }
	.kw-story { margin-top: 0.45rem; font-size: 0.9rem; line-height: 1.48; color: var(--text); padding: 0.55rem 0.78rem; border-radius: var(--radius-sm); background: color-mix(in srgb, var(--indigo-soft) 50%, var(--surface)); border: 1px solid color-mix(in srgb, var(--indigo) 30%, var(--border)); }
	.kw-comp-pill { display: inline-flex; align-items: center; gap: 0.38rem; padding: 0.28rem 0.62rem; border-radius: 999px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font-size: 0.8rem; }
	.kw-comp-pill:hover { border-color: var(--primary); }
	.kw-strip { display: flex; flex-wrap: wrap; gap: 0.3rem; padding-top: 0.4rem; border-top: 1px solid var(--border); }
	.kw-dot { min-width: 2.1rem; height: 2.1rem; padding: 0 0.35rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface); color: var(--text); font-size: 1rem; display: inline-flex; align-items: center; justify-content: center; }
	.kw-dot:hover, .kw-dot.active { border-color: var(--primary); background: var(--primary-soft); font-weight: 700; }
	.kanji-study-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 0.65rem; }
	.kanji-study-card { padding: 0.8rem 0.9rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface-alt); color: var(--text); display: flex; flex-direction: column; gap: 0.42rem; text-align: left; }
	.kanji-study-card:hover { border-color: var(--primary); }
	.ksc-head { display: flex; align-items: center; gap: 0.7rem; }
	.ksc-char { font-size: 2.2rem; width: 3rem; height: 3rem; border-radius: var(--radius-sm); background: var(--surface); border: 1px solid var(--border); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
	.ksc-story { font-size: 0.82rem; color: var(--text-secondary); line-height: 1.42; }
	.drill-kanji-hint { max-width: 48ch; padding: 0.52rem 0.82rem; border-radius: var(--radius-sm); background: var(--surface-alt); border: 1px solid var(--border-strong); font-size: 0.84rem; color: var(--text); line-height: 1.45; }
	.socratic-card { max-width: 920px; margin: 0 auto; display: flex; flex-direction: column; height: calc(100vh - 10.5rem); min-height: 520px; overflow: hidden; }
	.socratic-head { padding: 0.95rem 1.2rem; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: flex-start; gap: 0.85rem; flex-wrap: wrap; }
	@media (max-width: 920px) { .onboard-grid { grid-template-columns: 1fr; } }
</style>
