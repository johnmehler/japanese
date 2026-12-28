<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import { page } from '$app/stores';
	import {
		FLUENCY_PATH,
		PILLAR_LABELS,
		getAllGrammarItems,
		resolveItemDisplay,
		type PathItem,
		type PathUnit,
		type UnitLesson
	} from '$lib/data/path';
	import {
		computeLearnerKnowledgeProfile,
		getPastTenseCatchUpBundle
	} from '$lib/learnerProfile';
	import {
		calibrateStartUnit,
		completeUnit,
		createDefaultPathProgress,
		getDueReviewItems,
		getMasteredUnitCount,
		getUnlockedKanjiSet,
		loadPathProgress,
		markUnitLessonsRead,
		recordSrsReview,
		renderPathAsciiMap,
		savePathProgress,
		type PathProgress
	} from '$lib/pathStore';
	import {
		clearMistake,
		getRecord,
		getSortedMistakes,
		isWeakOrFlagged,
		loadMasteryMap,
		loadMistakeLog,
		logMistake,
		recordAttempt,
		setManualStatus,
		weaknessScore,
		type MasteryMap,
		type MistakeEntry
	} from '$lib/masteryStore';
	import { getKana, hiragana, hiraganaDakuten, hiraganaYoon, katakana } from '$lib/data/kana';
	import { KANJI_LIST } from '$lib/data/kanji';
	import { getN5VocabForPathUnit, n4Vocab, n5Vocab } from '$lib/data/vocab';
	import {
		SYLLABUS_ASSESSMENTS,
		getNextDueAssessment,
		isAssessmentUnlocked,
		loadTranscript,
		type TranscriptState
	} from '$lib/assessments';
	import type { AdaptiveLessonPlan } from './api/next-lesson/+server';
	import type { MasteryLevel } from '$lib/data/curriculum';
	import { preloadJapaneseAudio, speakJapanese } from '$lib/audio';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import KanaInput from '$lib/components/KanaInput.svelte';
	import type { InputMode } from '$lib/kanaIme';

	type Screen = 'home' | 'reviews' | 'preview' | 'drill' | 'socratic';

	interface ChatMsg {
		id: string;
		role: 'user' | 'assistant';
		content: string;
	}

	let progress = $state<PathProgress>(createDefaultPathProgress());
	let mastery = $state<MasteryMap>({});
	let mistakeLog = $state<Record<string, MistakeEntry>>({});
	let transcript = $state<TranscriptState>({ attempts: [], bestByAssessment: {} });
	let mounted = $state(false);
	let screen = $state<Screen>('home');
	let showSkillMap = $state(false);
	let showStudyGuide = $state(false);
	let expandedNotesUnitId = $state<string | null>(null);
	let isPastCatchUp = $state(false);
	let catchUpLessons = $state<UnitLesson[]>([]);
	let catchUpItems = $state<PathItem[]>([]);
	let catchUpNotice = $state<string | null>(null);

	const totalKanaCount =
		hiragana.length + katakana.length + hiraganaDakuten.length + hiraganaYoon.length;
	const totalN5KanjiCount = KANJI_LIST.filter((k) => k.jlpt === 'N5').length;
	const allGrammarItems = getAllGrammarItems();

	// Active session state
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

	// Socratic Check state
	let socraticMsgs = $state<ChatMsg[]>([]);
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
	let flaggedCurrent = $state(false);

	function clearAutoAdvance() {
		if (autoAdvanceTimer) {
			clearTimeout(autoAdvanceTimer);
			autoAdvanceTimer = null;
		}
	}

	function exitToPathHome() {
		clearAutoAdvance();
		socraticAbort?.abort();
		isStreaming = false;
		isPastCatchUp = false;
		screen = 'home';
	}

	onDestroy(() => {
		clearAutoAdvance();
		socraticAbort?.abort();
	});

	let currentUnit = $derived(FLUENCY_PATH[progress.currentUnitIndex] ?? FLUENCY_PATH[0]);
	let dueItems = $derived(getDueReviewItems(progress));
	let masteredCount = $derived(getMasteredUnitCount(progress));
	let unlockedKanji = $derived(getUnlockedKanjiSet(progress));
	let asciiMap = $derived(renderPathAsciiMap(progress));
	let homeLearnerProfile = $derived(
		computeLearnerKnowledgeProfile(progress, mastery)
	);
	let sessionLearnerProfile = $derived(
		computeLearnerKnowledgeProfile(progress, mastery, {
			includeUnitOrder: sessionUnit.order,
			maxUnitOrder: sessionUnit.order,
			assumePrerequisitesForInclude: isTestOut
		})
	);
	let sessionScopeBadges = $derived.by(() => {
		const caps = sessionLearnerProfile.capabilities;
		const badges: string[] = [];
		if (sessionUnit.order <= 5) {
			badges.push('Kana reading & mora only');
			badges.push('No vocab meanings or grammar');
		} else {
			if (sessionLearnerProfile.unlockedKanji.length === 0) {
				badges.push('Kana-only output');
			} else {
				badges.push(`${sessionLearnerProfile.unlockedKanji.length} kanji unlocked`);
			}
			if (!caps.copulaPast && !caps.politeVerbsPast && !caps.verbClassesPlain) {
				badges.push('Present tense only (no past)');
			} else if (caps.copulaPast && !caps.politeVerbsPast && !caps.verbClassesPlain) {
				badges.push('Copula present & past (no verbs)');
			} else if (!caps.verbClassesPlain) {
				badges.push('Polite present & past (no plain た-form)');
			} else if (!caps.teFormAdjectives) {
				badges.push('Plain & polite verbs (no て-form/adj)');
			} else {
				badges.push(`Scoped through Unit ${sessionUnit.order}`);
			}
		}
		return badges;
	});

	let kanaKnownCount = $derived(
		Object.entries(mastery).filter(([k, r]) => k.startsWith('kana:') && r.status === 'known').length
	);
	let weakKanaCount = $derived(
		Object.entries(mastery).filter(([k, r]) => k.startsWith('kana:') && isWeakOrFlagged(r)).length
	);
	let weakVocabCount = $derived(
		Object.entries(mastery).filter(([k, r]) => k.startsWith('vocab:') && isWeakOrFlagged(r)).length
	);
	let n5KnownCount = $derived(
		n5Vocab.filter((v) => getRecord(mastery, `vocab:${v.id}`).status === 'known').length
	);
	let grammarKnownCount = $derived(
		allGrammarItems.filter(
			(g) => getRecord(mastery, `grammar:${g.id}`).correct > 0 || Boolean(progress.srsCards[g.id])
		).length
	);
	let lessonsReadCount = $derived(
		FLUENCY_PATH.filter(
			(u) => progress.lessonsRead[u.id] || (progress.unitMastery[u.id] ?? 0) >= 4
		).length
	);
	let examsPassedCount = $derived(
		SYLLABUS_ASSESSMENTS.filter((a) => transcript.bestByAssessment[a.id]?.passed).length
	);
	let runningMistakes = $derived(getSortedMistakes(mistakeLog));
	let repeatMistakeCount = $derived(runningMistakes.filter((m) => m.missCount >= 2).length);
	let dueAssessment = $derived(getNextDueAssessment(progress, transcript));

	function itemMasteryKey(item: PathItem): string {
		if (item.category === 'kana') return `kana:${item.prompt}`;
		return `${item.category}:${item.id}`;
	}

	function toggleKanjiPeek() {
		progress = { ...progress, showKanjiPeek: !progress.showKanjiPeek };
		savePathProgress(progress);
	}

	onMount(() => {
		progress = loadPathProgress();
		mastery = loadMasteryMap();
		mistakeLog = loadMistakeLog();
		transcript = loadTranscript();
		mounted = true;

		const onSyncUpdate = () => {
			if (screen === 'home') {
				progress = loadPathProgress();
				mastery = loadMasteryMap();
				mistakeLog = loadMistakeLog();
				transcript = loadTranscript();
			}
		};
		window.addEventListener(SYNC_UPDATED_EVENT, onSyncUpdate);

		const catchupParam = $page.url.searchParams.get('catchup');
		const unitParam = $page.url.searchParams.get('unit');
		const notesParam = $page.url.searchParams.get('notes');

		if (catchupParam === 'past') {
			startPastTenseCatchUp();
		} else if (unitParam) {
			const orderNum = Number(unitParam);
			const targetUnit = FLUENCY_PATH.find((u) => u.order === orderNum || u.id === unitParam);
			if (targetUnit && progress.calibrated) {
				startGuidedSession(targetUnit, false);
			}
		} else if (notesParam) {
			const targetUnit = FLUENCY_PATH.find(
				(u) => u.id === notesParam || String(u.order) === notesParam
			);
			if (targetUnit) {
				expandedNotesUnitId = targetUnit.id;
			}
		}

		return () => window.removeEventListener(SYNC_UPDATED_EVENT, onSyncUpdate);
	});

	function toggleUnitNotes(unitId: string) {
		if (expandedNotesUnitId === unitId) {
			expandedNotesUnitId = null;
		} else {
			expandedNotesUnitId = unitId;
			progress = markUnitLessonsRead(progress, unitId);
		}
	}

	function dismissMistake(key: string) {
		mistakeLog = clearMistake(mistakeLog, key);
	}

	function shuffle<T>(arr: T[]): T[] {
		const copy = [...arr];
		for (let i = copy.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[copy[i], copy[j]] = [copy[j], copy[i]];
		}
		return copy;
	}

	function pickCalibration(startIndex: number) {
		progress = calibrateStartUnit(startIndex);
		screen = 'home';
	}

	function resetCalibration() {
		progress = { ...progress, calibrated: false };
		savePathProgress(progress);
		screen = 'home';
	}

	function gatherWeakProfile() {
		const allKana = [...getKana('both'), ...getKana('dakuten'), ...getKana('yoon')];
		const kanaLookup = new Map(allKana.map((k) => [k.char, k.romaji]));
		const allVocab = [...n5Vocab, ...n4Vocab];
		const vocabLookup = new Map(allVocab.map((v) => [v.id, { label: v.kana || v.word, meaning: v.meaning }]));
		for (const u of FLUENCY_PATH) {
			for (const it of u.items) {
				if (it.category === 'vocab' && !vocabLookup.has(it.id)) {
					vocabLookup.set(it.id, { label: it.prompt, meaning: it.answer });
				}
			}
		}

		const weakKana = Object.entries(mastery)
			.filter(([k, r]) => k.startsWith('kana:') && isWeakOrFlagged(r))
			.sort(([, a], [, b]) => weaknessScore(b) - weaknessScore(a))
			.slice(0, 10)
			.map(([k, r]) => {
				const ch = k.slice(5);
				return {
					key: k,
					label: ch,
					answer: kanaLookup.get(ch) ?? '',
					correct: r.correct,
					wrong: r.wrong,
					status: r.status
				};
			});

		const weakVocab = Object.entries(mastery)
			.filter(([k, r]) => k.startsWith('vocab:') && isWeakOrFlagged(r))
			.sort(([, a], [, b]) => weaknessScore(b) - weaknessScore(a))
			.slice(0, 10)
			.map(([k, r]) => {
				const id = k.slice(6);
				const v = vocabLookup.get(id);
				return {
					key: k,
					label: v?.label ?? id,
					answer: v?.meaning ?? '',
					correct: r.correct,
					wrong: r.wrong,
					status: r.status
				};
			});

		const knownKeys = Object.entries(mastery)
			.filter(([, r]) => r.status === 'known')
			.map(([k]) => k);

		return { weakKana, weakVocab, knownKeys };
	}

	async function startAdaptiveNextLesson() {
		if (planningLesson) return;
		planningLesson = true;
		try {
			const { weakKana, weakVocab, knownKeys } = gatherWeakProfile();
			const completedIds = FLUENCY_PATH.filter(
				(u) => (progress.unitMastery[u.id] ?? 0) >= 4
			).map((u) => u.id);
			const nextUnitOrder = currentUnit.order;
			const plannerProfile = computeLearnerKnowledgeProfile(progress, mastery, {
				includeUnitOrder: nextUnitOrder,
				maxUnitOrder: nextUnitOrder
			});

			const res = await fetch(`${base}/api/next-lesson`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					currentUnitIndex: progress.currentUnitIndex,
					completedUnitIds: completedIds,
					weakKana,
					weakVocab,
					chronicMistakes: runningMistakes.slice(0, 10),
					knownKeys,
					dueItemIds: dueItems.map((d) => d.id),
					unlockedKanji: [...unlockedKanji],
					learnerProfile: plannerProfile
				})
			});

			if (res.ok) {
				const plan = (await res.json()) as AdaptiveLessonPlan;
				activePlan = plan;
				const unit = FLUENCY_PATH.find((u) => u.id === plan.unitId) ?? currentUnit;
				launchSessionWithPlan(unit, plan);
				return;
			}
		} catch {
			// Fall back to direct unit start
		} finally {
			planningLesson = false;
		}
		activePlan = null;
		startGuidedSession(currentUnit, false);
	}

	function launchSessionWithPlan(unit: PathUnit, plan: AdaptiveLessonPlan) {
		isPastCatchUp = false;
		sessionUnit = unit;
		isTestOut = false;
		missedInSession = [];
		checkPassed = null;
		socraticMsgs = [];
		offlineSocratic = false;
		offlineIdx = 0;
		offlineTries = 0;

		// Combine teacher's weak-item reviews + due SM-2 reviews (deduplicated)
		const seen = new Set<string>();
		const combinedReviews: PathItem[] = [];
		for (const item of [...plan.reviewItems, ...getDueReviewItems(progress, 8)]) {
			if (!seen.has(item.prompt)) {
				seen.add(item.prompt);
				combinedReviews.push(item);
			}
		}

		if (combinedReviews.length > 0) {
			drillQueue = shuffle(combinedReviews.slice(0, 12));
			phaseTotal = drillQueue.length;
			phaseDone = 0;
			screen = 'reviews';
			loadNextDrillItem();
		} else {
			screen = 'preview';
			preloadJapaneseAudio(plan.newItems.map((i) => i.audioText).filter(Boolean));
		}
	}

	function startPastTenseCatchUp() {
		const bundle = getPastTenseCatchUpBundle(homeLearnerProfile.missingPastCatchUpParts);
		if (bundle.items.length === 0) return;
		isPastCatchUp = true;
		catchUpLessons = bundle.lessons;
		catchUpItems = bundle.items;
		activePlan = null;
		isTestOut = false;
		missedInSession = [];
		checkPassed = null;
		socraticMsgs = [];
		screen = 'preview';
		preloadJapaneseAudio([
			...bundle.lessons.flatMap((l) => l.examples.map((e) => e.audio ?? '')),
			...bundle.items.map((i) => i.audioText)
		].filter(Boolean));
	}

	function markPastTenseAlreadyKnown() {
		const bundle = getPastTenseCatchUpBundle(homeLearnerProfile.missingPastCatchUpParts);
		const nextCards = { ...progress.srsCards };
		const sixDaysMs = 6 * 24 * 60 * 60 * 1000;
		let nextMastery = mastery;
		for (const item of bundle.items) {
			nextCards[item.id] = {
				id: item.id,
				easeFactor: 2.5,
				interval: 6,
				repetitions: 2,
				dueDate: Date.now() + sixDaysMs
			};
			nextMastery = setManualStatus(nextMastery, itemMasteryKey(item), 'known');
		}
		mastery = nextMastery;
		progress = { ...progress, srsCards: nextCards };
		savePathProgress(progress);
		catchUpNotice =
			'Polite past tense (でした / 〜ました) is now marked known and unlocked across all Socratic tutors.';
	}

	// Start the unified 3-phase guided session for a specific unit
	function startGuidedSession(unit: PathUnit = currentUnit, testOut = false) {
		isPastCatchUp = false;
		activePlan = null;
		sessionUnit = unit;
		isTestOut = testOut;
		missedInSession = [];
		checkPassed = null;
		socraticMsgs = [];
		offlineSocratic = false;
		offlineIdx = 0;
		offlineTries = 0;

		if (testOut) {
			enterSocraticPhase();
			return;
		}

		const due = getDueReviewItems(progress, 12);
		if (due.length > 0) {
			drillQueue = shuffle(due);
			phaseTotal = due.length;
			phaseDone = 0;
			screen = 'reviews';
			loadNextDrillItem();
		} else {
			screen = 'preview';
			preloadJapaneseAudio(unit.items.map((i) => i.audioText).filter(Boolean));
		}
	}

	function startNewMaterialDrill() {
		if (isPastCatchUp) {
			drillQueue = shuffle(catchUpItems);
			phaseTotal = catchUpItems.length;
			phaseDone = 0;
			screen = 'drill';
			loadNextDrillItem();
			return;
		}
		progress = markUnitLessonsRead(progress, sessionUnit.id);
		const itemsToDrill =
			activePlan && activePlan.newItems.length > 0 ? activePlan.newItems : sessionUnit.items;
		drillQueue = shuffle(itemsToDrill);
		phaseTotal = itemsToDrill.length;
		phaseDone = 0;
		screen = 'drill';
		loadNextDrillItem();
	}

	function loadNextDrillItem() {
		clearAutoAdvance();
		if (drillQueue.length === 0) {
			currentItem = null;
			if (screen === 'reviews') {
				screen = 'preview';
			} else if (screen === 'drill') {
				if (isPastCatchUp) {
					isPastCatchUp = false;
					screen = 'home';
					catchUpNotice =
						'Past tense catch-up complete — polite past tense (でした / 〜ました) is now unlocked across all Socratic tutors.';
				} else {
					enterSocraticPhase();
				}
			}
			return;
		}

		const item = drillQueue[0];
		currentItem = item;
		typedAnswer = '';
		selectedChoice = null;
		feedback = 'none';
		flaggedCurrent = false;

		if (item.kind === 'choice') {
			const pool = (item.distractors ?? []).filter((d) => d !== item.answer);
			choices = shuffle([item.answer, ...shuffle(pool).slice(0, 3)]);
		} else {
			setTimeout(() => inputEl?.focus(), 20);
		}
	}

	function submitTyped() {
		if (!currentItem || feedback !== 'none' || !typedAnswer.trim()) return;
		const clean = typedAnswer.trim().toLowerCase();
		const ok = currentItem.acceptedAnswers.some((a) => a.toLowerCase() === clean);
		gradeDrill(ok);
	}

	function submitChoice(choice: string) {
		if (!currentItem || feedback !== 'none') return;
		selectedChoice = choice;
		gradeDrill(choice === currentItem.answer);
	}

	function gradeDrill(ok: boolean) {
		if (!currentItem) return;
		feedback = ok ? 'correct' : 'wrong';
		progress = recordSrsReview(progress, currentItem.id, ok);
		mastery = recordAttempt(mastery, itemMasteryKey(currentItem), ok);
		if (currentItem.audioText) {
			speakJapanese(currentItem.audioText);
		}

		if (!ok) {
			mistakeLog = logMistake(mistakeLog, {
				key: itemMasteryKey(currentItem),
				label: currentItem.prompt,
				expected: currentItem.answer,
				category: currentItem.category === 'grammar' ? 'concept' : currentItem.category,
				wrongInput: currentItem.kind === 'type' ? typedAnswer : selectedChoice ?? '',
				audioText: currentItem.audioText
			});
			if (!missedInSession.some((m) => m.prompt === currentItem?.prompt)) {
				missedInSession = [
					...missedInSession,
					{ prompt: currentItem.prompt, answer: currentItem.answer }
				];
			}
		} else {
			phaseDone += 1;
			clearAutoAdvance();
			autoAdvanceTimer = setTimeout(() => advanceDrill(), 480);
		}
	}

	function markPathItemKnown() {
		if (!currentItem || feedback !== 'none') return;
		clearAutoAdvance();
		mastery = setManualStatus(mastery, itemMasteryKey(currentItem), 'known');
		progress = recordSrsReview(progress, currentItem.id, true);
		phaseDone += 1;
		drillQueue = drillQueue.slice(1);
		loadNextDrillItem();
	}

	function flagPathItemWeak() {
		if (!currentItem) return;
		mastery = setManualStatus(mastery, itemMasteryKey(currentItem), 'flagged');
		flaggedCurrent = true;
	}

	function advanceDrill() {
		clearAutoAdvance();
		if (!currentItem) return;
		const rest = drillQueue.slice(1);
		if (feedback === 'wrong') {
			rest.splice(Math.min(2, rest.length), 0, currentItem);
		}
		drillQueue = rest;
		loadNextDrillItem();
	}

	function handleDrillKey(e: KeyboardEvent) {
		if ((screen !== 'reviews' && screen !== 'drill') || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
		const target = e.target as HTMLElement | null;
		const isButtonFocused = target?.tagName === 'BUTTON' || target?.tagName === 'A';
		if (e.key === 'Enter' && feedback === 'wrong' && !isButtonFocused) {
			e.preventDefault();
			advanceDrill();
		}
		if (currentItem?.kind === 'choice' && feedback === 'none') {
			const idx = Number(e.key) - 1;
			if (idx >= 0 && idx < choices.length) {
				e.preventDefault();
				submitChoice(choices[idx]);
			}
		}
	}

	// Phase 3: Contextual Jane Street Socratic Mastery Check
	async function enterSocraticPhase() {
		screen = 'socratic';
		socraticMsgs = [];
		checkPassed = null;
		await streamSocratic([]);
	}

	async function scrollChat() {
		await tick();
		if (chatScrollEl) {
			chatScrollEl.scrollTop = chatScrollEl.scrollHeight;
		}
	}

	function parseUnitCheck(raw: string): {
		clean: string;
		result: { passed: boolean; mastery: MasteryLevel; summary: string } | null;
		mistakes: { label: string; expected: string; wrongInput: string }[];
	} {
		let result: { passed: boolean; mastery: MasteryLevel; summary: string } | null = null;
		const mistakes: { label: string; expected: string; wrongInput: string }[] = [];

		const withoutMistakes = raw.replace(/<mistake>([\s\S]*?)<\/mistake>/g, (_, jsonStr: string) => {
			try {
				const parsed = JSON.parse(jsonStr.trim());
				if (typeof parsed.label === 'string' && typeof parsed.expected === 'string') {
					mistakes.push({
						label: parsed.label.trim(),
						expected: parsed.expected.trim(),
						wrongInput: typeof parsed.wrongInput === 'string' ? parsed.wrongInput.trim() : ''
					});
				}
			} catch {
				// ignore malformed mistake tag
			}
			return '';
		});

		const clean = withoutMistakes
			.replace(/<unit_check>([\s\S]*?)<\/unit_check>/g, (_, jsonStr: string) => {
				try {
					const parsed = JSON.parse(jsonStr.trim());
					if (parsed.passed) {
						result = {
							passed: true,
							mastery: (parsed.mastery === 5 ? 5 : 4) as MasteryLevel,
							summary:
								typeof parsed.summary === 'string'
									? parsed.summary
									: 'Solid reasoning demonstrated across this unit.'
						};
					}
				} catch {
					// ignore malformed metadata
				}
				return '';
			})
			.trim();
		return { clean, result, mistakes };
	}

	function runOfflineSocratic(userText?: string) {
		const bank = sessionUnit.offlineQuestions;
		const q = bank[offlineIdx % bank.length];
		if (!userText) {
			socraticMsgs = [
				...socraticMsgs,
				{ id: crypto.randomUUID(), role: 'assistant', content: q.q }
			];
			scrollChat();
			return;
		}

		const ok =
			userText.trim().toLowerCase() === 'just tell me' || q.accept.some((re) => re.test(userText));
		if (ok) {
			offlineTries = 0;
			offlineIdx += 1;
			if (offlineIdx >= bank.length) {
				const summary = q.explain;
				socraticMsgs = [
					...socraticMsgs,
					{
						id: crypto.randomUUID(),
						role: 'assistant',
						content: `Exact. ${q.explain}\n\nYou've cleared the mastery check for Unit ${sessionUnit.order}.`
					}
				];
				finalizeUnitPass(4, summary);
			} else {
				const nextQ = bank[offlineIdx];
				socraticMsgs = [
					...socraticMsgs,
					{
						id: crypto.randomUUID(),
						role: 'assistant',
						content: `Exact. ${q.explain}\n\nNext question: ${nextQ.q}`
					}
				];
			}
		} else {
			offlineTries += 1;
			if (offlineTries >= 2) {
				offlineTries = 0;
				socraticMsgs = [
					...socraticMsgs,
					{
						id: crypto.randomUUID(),
						role: 'assistant',
						content: `${q.explain}\n\nPut that rule in your own words to lock it in:`
					}
				];
			} else {
				socraticMsgs = [
					...socraticMsgs,
					{ id: crypto.randomUUID(), role: 'assistant', content: `Not quite. ${q.probe}` }
				];
			}
		}
		scrollChat();
	}

	async function sendSocraticReply(overrideText?: string) {
		const text = (overrideText ?? socraticInput).trim();
		if (!text || isStreaming || checkPassed) return;
		socraticInput = '';

		const nextHistory: ChatMsg[] = [
			...socraticMsgs,
			{ id: crypto.randomUUID(), role: 'user', content: text }
		];
		socraticMsgs = nextHistory;
		await scrollChat();

		if (offlineSocratic) {
			runOfflineSocratic(text);
			return;
		}
		await streamSocratic(nextHistory);
	}

	async function streamSocratic(history: ChatMsg[]) {
		socraticAbort?.abort();
		const controller = new AbortController();
		socraticAbort = controller;
		const targetUnit = sessionUnit;

		isStreaming = true;
		streamingText = '';

		try {
			const completedIds = FLUENCY_PATH.filter(
				(u) => (progress.unitMastery[u.id] ?? 0) >= 4
			).map((u) => u.id);

			const { weakKana, weakVocab } = gatherWeakProfile();
			const learnerProfile = computeLearnerKnowledgeProfile(progress, mastery, {
				includeUnitOrder: targetUnit.order,
				maxUnitOrder: targetUnit.order,
				assumePrerequisitesForInclude: isTestOut
			});
			const res = await fetch(`${base}/api/path-tutor`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				signal: controller.signal,
				body: JSON.stringify({
					unitId: targetUnit.id,
					messages: history.map((m) => ({ role: m.role, content: m.content })),
					missedItems: missedInSession,
					completedUnitIds: completedIds,
					unlockedKanji: [...unlockedKanji],
					socraticBrief: activePlan?.socraticBrief,
					weakKana: weakKana.map((w) => `${w.label} (${w.answer})`),
					weakVocab: weakVocab.map((w) => `${w.label} (${w.answer})`),
					chronicMistakes: runningMistakes.slice(0, 8),
					isTestOut,
					learnerProfile
				})
			});

			if (!res.ok || !res.body) {
				throw new Error(`HTTP ${res.status}`);
			}

			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			let full = '';

			while (true) {
				const { value, done } = await reader.read();
				if (done) break;
				if (controller.signal.aborted) return;
				full += decoder.decode(value, { stream: true });
				streamingText = full
					.replace(/<(?:unit_check|mistake)>[\s\S]*?<\/(?:unit_check|mistake)>/g, '')
					.replace(/<(?:unit_check|mistake)>[\s\S]*$/g, '')
					.trim();
				await scrollChat();
			}

			if (controller.signal.aborted || sessionUnit.id !== targetUnit.id || screen !== 'socratic') return;

			const { clean, result, mistakes } = parseUnitCheck(full);
			for (const m of mistakes) {
				mistakeLog = logMistake(mistakeLog, {
					key: `concept:${m.label.toLowerCase()}`,
					label: m.label,
					expected: m.expected,
					category: 'concept',
					wrongInput: m.wrongInput
				});
			}
			socraticMsgs = [
				...socraticMsgs,
				{
					id: crypto.randomUUID(),
					role: 'assistant',
					content: clean || result?.summary || 'Let’s test one more angle.'
				}
			];

			if (result?.passed) {
				finalizeUnitPass(result.mastery, result.summary);
			}
		} catch {
			if (controller.signal.aborted) return;
			offlineSocratic = true;
			// Start offline fallback cleanly by posing the first offline question (never grade a live-AI reply against an unasked prompt)
			runOfflineSocratic(undefined);
		} finally {
			if (socraticAbort === controller) {
				isStreaming = false;
				streamingText = '';
				await scrollChat();
				if (!checkPassed) {
					socraticInputEl?.focus();
				}
			}
		}
	}

	function finalizeUnitPass(mastery: MasteryLevel, summary: string) {
		progress = completeUnit(progress, sessionUnit, mastery);
		checkPassed = { mastery, summary };
	}

	function extractJp(text: string): string | null {
		const m = text.match(/[\u3040-\u30ff\u4e00-\u9fafー「」。、？！]+/g);
		if (!m) return null;
		const joined = m.filter((s) => s.length >= 2).slice(0, 5).join('、');
		return joined.length >= 2 ? joined : null;
	}

	function formatInline(line: string): string {
		const escaped = line
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;');
		return escaped
			.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
			.replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
	}

	function splitTutorLines(text: string): { html: string; isJpDisplay: boolean }[] {
		const normalized = text.replace(/\n{2,}/g, '\n').trim();
		return normalized
			.split('\n')
			.map((raw) => raw.trim())
			.filter(Boolean)
			.map((line) => {
				const isJpDisplay =
					/^[\u3040-\u30ff\u4e00-\u9fafー\s「」『』・、。？！]+$/.test(line) &&
					line.length <= 24;
				return { html: formatInline(line), isJpDisplay };
			});
	}
</script>

<svelte:window onkeydown={handleDrillKey} />

{#if mounted && !progress.calibrated}
	<section class="onboard card">
		<span class="badge badge-primary">Step 1 of 1 · Quick Calibration</span>
		<h1 class="jp-serif">Where are you starting in Japanese?</h1>
		<p class="onboard-sub">
			Pick your starting point. The system will guide you one measured step at a time:
			<strong>Spaced Reviews → Small New Batch → Jane Street Socratic Check</strong>.
		</p>

		<div class="onboard-grid">
			<button type="button" class="onboard-choice" onclick={() => pickCalibration(0)}>
				<span class="choice-tag mono">UNIT 01</span>
				<strong>Complete Beginner</strong>
				<p>Start from scratch with Hiragana (あ–こ), pure vowel timing, and build up cleanly.</p>
			</button>

			<button type="button" class="onboard-choice" onclick={() => pickCalibration(5)}>
				<span class="choice-tag mono">UNIT 06</span>
				<strong>I Can Read Kana</strong>
				<p>Skip basic kana drills and start at sentence structure (だ/です), は vs が, and core N5.</p>
			</button>

			<button type="button" class="onboard-choice" onclick={() => pickCalibration(8)}>
				<span class="choice-tag mono">UNIT 09</span>
				<strong>I Know N5 Basics</strong>
				<p>Start at the verb conjugation engine, て-form, kanji radicals, and N4 fluency syntax.</p>
			</button>
		</div>
	</section>
{:else if screen === 'home'}
	<section class="pillars-shell">
		<div class="pillars-head">
			<span class="pillars-title">All 5 Learning Tracks · Covered in Order on This Path</span>
			<span class="pillars-meta mono">
				{masteredCount}/{FLUENCY_PATH.length} Units ·
				<strong class:accent-num={dueItems.length > 0}>{dueItems.length} due</strong>
				{#if weakKanaCount + weakVocabCount > 0}
					· <strong class="accent-num">{weakKanaCount + weakVocabCount} weak</strong>
				{/if}
			</span>
		</div>
		<div class="pillars-grid">
			<a href={`${base}/letters`} class="pillar-card">
				<span class="tele-label">1. Kana</span>
				<strong>{kanaKnownCount} / {totalKanaCount}</strong>
				<span class="pillar-sub">
					{weakKanaCount > 0 ? `${weakKanaCount} weak to grind` : 'Units 1–5 + Lab'}
				</span>
			</a>
			<a href={`${base}/vocab`} class="pillar-card">
				<span class="tele-label">2. N5 Vocab</span>
				<strong>{n5KnownCount} / {n5Vocab.length}</strong>
				<span class="pillar-sub">
					{weakVocabCount > 0 ? `${weakVocabCount} weak to grind` : 'Units 6–12 + Lists'}
				</span>
			</a>
			<a href={`${base}/kanji`} class="pillar-card">
				<span class="tele-label">3. N5 Kanji</span>
				<strong>{unlockedKanji.size} / {totalN5KanjiCount}</strong>
				<span class="pillar-sub">Units 8–12 + Radicals</span>
			</a>
			<button
				type="button"
				class="pillar-card pillar-btn"
				class:active={showStudyGuide}
				onclick={() => (showStudyGuide = !showStudyGuide)}
			>
				<span class="tele-label">4. Grammar & Concepts</span>
				<strong>{lessonsReadCount} / {FLUENCY_PATH.length} Units</strong>
				<span class="pillar-sub">
					{grammarKnownCount}/{allGrammarItems.length} drills · {showStudyGuide ? 'Hide Guide' : 'Open Study Guide'}
				</span>
			</button>
			<a href={`${base}/exam`} class="pillar-card">
				<span class="tele-label">5. Exams & Listening</span>
				<strong>{examsPassedCount} / {SYLLABUS_ASSESSMENTS.length}</strong>
				<span class="pillar-sub">Quizzes, Midterm & Final</span>
			</a>
		</div>
	</section>

	{#if showStudyGuide}
		<section class="study-guide-drawer card">
			<div class="guide-head">
				<div>
					<h2>Grammar & Concept Study Guide</h2>
					<p class="guide-sub">
						Every rule tested in Socratic Checks and Exams lives here. Click any example to hear native audio.
					</p>
				</div>
				<button type="button" class="btn btn-ghost btn-sm" onclick={() => (showStudyGuide = false)}>
					Close
				</button>
			</div>

			<div class="guide-unit-list">
				{#each FLUENCY_PATH as unit}
					{@const isUnlocked = unit.order <= currentUnit.order || (progress.unitMastery[unit.id] ?? 0) >= 4}
					<details class="guide-unit" open={unit.id === currentUnit.id}>
						<summary class="guide-unit-summary">
							<span class="mono guide-unit-num">Unit {String(unit.order).padStart(2, '0')}</span>
							<strong>{unit.title}</strong>
							<span class="guide-unit-tags">
								{#if isUnlocked}
									<span class="badge badge-success">{unit.lessons.length} lessons</span>
								{:else}
									<span class="badge">Upcoming</span>
								{/if}
							</span>
						</summary>
						<div class="lesson-stack compact">
							{#each unit.lessons as lesson}
								<div class="lesson-card">
									<div class="lesson-card-head">
										<span class="badge badge-indigo">{PILLAR_LABELS[lesson.pillar]}</span>
										<h4>{lesson.title}</h4>
									</div>
									<p class="lesson-summary">{lesson.summary}</p>
									<div class="lesson-examples">
										{#each lesson.examples as ex}
											<div class="lesson-ex-row">
												{#if ex.audio}
													<button
														type="button"
														class="mini-audio"
														onclick={() => speakJapanese(ex.audio ?? '')}
														title="Listen"
													>
														🔊
													</button>
												{/if}
												<div class="lesson-ex-text">
													<strong class="ex-jp">{ex.jp}</strong>
													{#if ex.reading}
														<span class="ex-reading mono">{ex.reading}</span>
													{/if}
													<span class="ex-meaning">— {ex.meaning}</span>
												</div>
											</div>
										{/each}
									</div>
									{#if lesson.watchOut}
										<p class="lesson-watchout">
											<strong>Watch out:</strong> {lesson.watchOut}
										</p>
									{/if}
								</div>
							{/each}
						</div>
					</details>
				{/each}
			</div>
		</section>
	{/if}

	{#if catchUpNotice}
		<section class="catchup-done-banner card">
			<span>{catchUpNotice}</span>
			<button type="button" class="btn btn-ghost btn-xs" onclick={() => (catchUpNotice = null)}>
				Dismiss
			</button>
		</section>
	{/if}

	{#if homeLearnerProfile.needsPastTenseCatchUp}
		<section class="catchup-banner card">
			<div class="catchup-copy">
				<span class="badge badge-primary">CURRICULUM UPDATE · UNITS 6–7</span>
				<h2>Polite Past Tense Moved Earlier (でした / 〜ました)</h2>
				<p>
					Polite past tense is now taught in Units 6–7 so it pairs naturally with verbs, particles, and time words like <strong>きのう</strong>. Until you complete this 2-minute catch-up, all Socratic tutors will keep past tense strictly off-limits.
				</p>
			</div>
			<div class="catchup-actions">
				<button type="button" class="btn btn-primary" onclick={startPastTenseCatchUp}>
					Learn & Drill Past Tense (2 min) →
				</button>
				<button type="button" class="btn btn-ghost btn-sm" onclick={markPastTenseAlreadyKnown}>
					I already know polite past
				</button>
			</div>
		</section>
	{/if}

	{#if dueAssessment}
		<section class="exam-due-banner card">
			<div>
				<span class="badge badge-primary">
					{dueAssessment.kind === 'quiz'
						? 'QUIZ DUE'
						: dueAssessment.kind === 'unit-test'
							? 'UNIT TEST DUE'
							: dueAssessment.kind === 'midterm'
								? 'N5 MIDTERM DUE'
								: 'JLPT N5 MOCK FINAL DUE'}
				</span>
				<h2>{dueAssessment.title}</h2>
				<p>{dueAssessment.description}</p>
			</div>
			<a href={`${base}/exam?id=${dueAssessment.id}`} class="btn btn-primary btn-xl">
				Start {dueAssessment.kind === 'quiz' ? 'Quiz' : 'Exam'} →
			</a>
		</section>
	{/if}

	<section class="next-card card">
		<div class="next-top">
			<span class="badge badge-primary">UP NEXT · UNIT {currentUnit.order} OF {FLUENCY_PATH.length}</span>
			<span class="mono est-time">~{currentUnit.estimatedMin} min session</span>
		</div>

		<h1 class="jp-serif">
			{currentUnit.title}
			<span class="next-jp">{currentUnit.jp}</span>
		</h1>
		<p class="next-brief">{currentUnit.brief}</p>

		<div class="pipeline">
			<div class="pipe-step" class:muted={dueItems.length === 0}>
				<span class="pipe-num mono">1</span>
				<div>
					<strong>Spaced Reviews</strong>
					<span>{dueItems.length > 0 ? `${dueItems.length} due cards` : 'None due right now'}</span>
				</div>
			</div>
			<span class="pipe-arrow" aria-hidden="true">→</span>
			<div class="pipe-step">
				<span class="pipe-num mono">2</span>
				<div>
					<strong>Concept Lessons + Drill</strong>
					<span>{currentUnit.lessons.length} lessons · {currentUnit.items.length} recall items</span>
				</div>
			</div>
			<span class="pipe-arrow" aria-hidden="true">→</span>
			<div class="pipe-step">
				<span class="pipe-num mono">3</span>
				<div>
					<strong>Fair Socratic Check</strong>
					<span>Strictly scoped to taught lessons</span>
				</div>
			</div>
		</div>

		<div class="next-actions">
			<button
				type="button"
				class="btn btn-primary btn-xl"
				onclick={startAdaptiveNextLesson}
				disabled={planningLesson}
			>
				{planningLesson ? 'Preparing your lesson…' : 'Next Lesson →'}
			</button>
			<button
				type="button"
				class="btn"
				onclick={() => startGuidedSession(currentUnit, true)}
				disabled={planningLesson}
			>
				Already know this? Test out
			</button>
		</div>
	</section>

	{#if runningMistakes.length > 0}
		<section class="mistakes-section card">
			<div class="mistakes-head">
				<div>
					<h2>Running Mistake Log</h2>
					<p class="mistakes-sub">
						{runningMistakes.length} tracked ·
						<strong class:accent-num={repeatMistakeCount > 0}>{repeatMistakeCount} repeated (2×+)</strong>
						— automatically fed into Next Lesson & Socratic Exams
					</p>
				</div>
				<button
					type="button"
					class="btn btn-primary btn-sm"
					onclick={startAdaptiveNextLesson}
					disabled={planningLesson}
				>
					Drill These Now →
				</button>
			</div>

			<div class="mistakes-list">
				{#each runningMistakes.slice(0, 12) as m (m.key)}
					<div class="mistake-row" class:chronic={m.missCount >= 2}>
						<div class="mistake-left">
							<span class="miss-count mono" class:is-chronic={m.missCount >= 2}>
								{m.missCount}×
							</span>
							{#if m.audioText}
								<button
									type="button"
									class="mini-audio"
									onclick={() => speakJapanese(m.audioText ?? '')}
									title="Listen"
								>
									🔊
								</button>
							{/if}
							<div class="mistake-info">
								<div class="mistake-main-line">
									<strong>{m.label}</strong>
									<span class="mistake-arrow">→</span>
									<span class="mistake-expected">{m.expected}</span>
								</div>
								<span class="mistake-detail">
									Last wrong: <code class="inline-code">{m.lastWrongInput}</code> · {m.category}
								</span>
							</div>
						</div>

						<button
							type="button"
							class="btn btn-ghost btn-xs"
							onclick={() => dismissMistake(m.key)}
							title="Remove from mistake log"
						>
							✓ Clear
						</button>
					</div>
				{/each}
			</div>
		</section>
	{/if}

	<section class="path-section">
		<div class="path-header">
			<div>
				<h2 class="jp-serif">Your Fluency Path</h2>
				<p class="path-sub">Ordered for maximum retention and zero wasted effort. Complete each unit to unlock the next.</p>
			</div>
			<div class="path-header-actions">
				<button
					type="button"
					class="btn btn-sm"
					class:btn-primary={progress.showKanjiPeek}
					onclick={toggleKanjiPeek}
					title="By default, words stay in hiragana until you unlock their kanji in Units 8+."
				>
					{progress.showKanjiPeek ? 'Kanji: Peek On' : 'Kanji: Progressive'}
				</button>
				<button type="button" class="btn btn-sm" onclick={() => (showSkillMap = !showSkillMap)}>
					{showSkillMap ? 'Hide ASCII Map' : 'ASCII Skill Map'}
				</button>
				<button type="button" class="btn btn-ghost btn-sm" onclick={resetCalibration}>
					Recalibrate
				</button>
			</div>
		</div>

		{#if showSkillMap}
			<pre class="ascii-drawer mono">{asciiMap}</pre>
		{/if}

		<div class="unit-list">
			{#each FLUENCY_PATH as unit, idx}
				{@const unitMasteryLvl = progress.unitMastery[unit.id] ?? 0}
				{@const isCurrent = idx === progress.currentUnitIndex}
				{@const isMastered = unitMasteryLvl >= 4}
				{@const isLocked = idx > progress.currentUnitIndex && !isMastered}
				{@const unstudiedCount = isMastered
					? unit.items.filter((it) => !progress.srsCards[it.id]).length
					: 0}
				{@const chVocab = unit.order >= 6 ? getN5VocabForPathUnit(unit.order) : []}
				{@const chKnown =
					chVocab.length > 0
						? chVocab.filter((v) => getRecord(mastery, `vocab:${v.id}`).status === 'known').length
						: 0}
				<article
					class="unit-row-wrap card"
					class:current={isCurrent}
					class:mastered={isMastered}
					class:locked={isLocked}
				>
					<div class="unit-row-main">
						<div class="unit-left">
							<span class="status-dot mono">
								{#if isMastered}✓{:else if isCurrent}●{:else}{unit.order}{/if}
							</span>
							<div>
								<div class="unit-meta">
									<span class="unit-stage">{unit.stageLabel}</span>
									{#if isMastered}
										<span class="badge badge-success">{unitMasteryLvl}/5 Mastered</span>
										{#if unstudiedCount > 0}
											<span class="badge badge-primary">+{unstudiedCount} new items</span>
										{/if}
									{:else if isCurrent}
										<span class="badge badge-primary">Current Focus</span>
									{/if}
								</div>
								<h3 class="unit-title">
									<span>Unit {unit.order}: {unit.title}</span>
									<span class="unit-jp">{unit.jp}</span>
								</h3>
								<div class="unit-pillars-row">
									{#each unit.pillars as p}
										<span class="pillar-chip">{PILLAR_LABELS[p]}</span>
									{/each}
									<span class="unit-lesson-count mono">
										{unit.lessons.length} lesson{unit.lessons.length === 1 ? '' : 's'}
										{#if progress.lessonsRead[unit.id] || isMastered}· read ✓{/if}
									</span>
								</div>
								{#if chVocab.length > 0}
									<p class="unit-vocab-meta mono">
										N5 Vocab Deck: {chKnown} / {chVocab.length} words mastered ({Math.ceil(chVocab.length / 15)} lists)
									</p>
								{/if}
							</div>
						</div>

						<div class="unit-right">
							<button
								type="button"
								class="btn btn-ghost btn-sm"
								onclick={() => toggleUnitNotes(unit.id)}
							>
								{expandedNotesUnitId === unit.id ? 'Hide Notes' : 'Lesson Notes'}
							</button>
							{#if unit.order >= 7 && unit.order <= 10 && !isLocked}
								<a href={`${base}/verbs`} class="btn btn-ghost btn-sm">
									Verb Lab →
								</a>
							{/if}
							{#if chVocab.length > 0 && !isLocked}
								<a href={`${base}/vocab?pathUnit=${unit.order}`} class="btn btn-ghost btn-sm">
									Vocab Lists →
								</a>
							{/if}
							{#if isCurrent}
								<button
									type="button"
									class="btn btn-primary btn-sm"
									onclick={() => startGuidedSession(unit, false)}
									disabled={planningLesson}
								>
									Study →
								</button>
							{:else if isMastered}
								<button
									type="button"
									class="btn btn-sm"
									class:btn-primary={unstudiedCount > 0}
									onclick={() => startGuidedSession(unit, false)}
									disabled={planningLesson}
								>
									{unstudiedCount > 0 ? 'Drill New →' : 'Review'}
								</button>
							{:else}
								<button
									type="button"
									class="btn btn-ghost btn-sm"
									onclick={() => startGuidedSession(unit, true)}
									disabled={planningLesson}
								>
									Test Out
								</button>
							{/if}
						</div>
					</div>

					{#if expandedNotesUnitId === unit.id}
						<div class="unit-notes-drawer">
							<div class="lesson-stack compact">
								{#each unit.lessons as lesson}
									<div class="lesson-card">
										<div class="lesson-card-head">
											<span class="badge badge-indigo">{PILLAR_LABELS[lesson.pillar]}</span>
											<h4>{lesson.title}</h4>
										</div>
										<p class="lesson-summary">{lesson.summary}</p>
										<div class="lesson-examples">
											{#each lesson.examples as ex}
												<div class="lesson-ex-row">
													{#if ex.audio}
														<button
															type="button"
															class="mini-audio"
															onclick={() => speakJapanese(ex.audio ?? '')}
															title="Listen"
														>
															🔊
														</button>
													{/if}
													<div class="lesson-ex-text">
														<strong class="ex-jp">{ex.jp}</strong>
														{#if ex.reading}
															<span class="ex-reading mono">{ex.reading}</span>
														{/if}
														<span class="ex-meaning">— {ex.meaning}</span>
													</div>
												</div>
											{/each}
										</div>
										{#if lesson.watchOut}
											<p class="lesson-watchout">
												<strong>Watch out:</strong> {lesson.watchOut}
											</p>
										{/if}
									</div>
								{/each}
							</div>
						</div>
					{/if}
				</article>
				{@const checkpoint = SYLLABUS_ASSESSMENTS.find((a) => a.unlockAfterUnitOrder === unit.order)}
				{#if checkpoint}
					{@const cpUnlocked = isAssessmentUnlocked(checkpoint, progress)}
					{@const cpBest = transcript.bestByAssessment[checkpoint.id]}
					<article
						class="checkpoint-row card"
						class:cp-due={cpUnlocked && !cpBest?.passed}
						class:cp-passed={cpBest?.passed}
						class:locked={!cpUnlocked && !cpBest}
					>
						<div class="unit-left">
							<span class="cp-icon mono">
								{#if cpBest?.passed}{cpBest.letterGrade}{:else if checkpoint.kind === 'quiz'}Q{:else}★{/if}
							</span>
							<div>
								<div class="unit-meta">
									<span class="badge" class:badge-primary={checkpoint.kind !== 'quiz'}>
										{checkpoint.kind === 'quiz'
											? 'GRADED QUIZ'
											: checkpoint.kind === 'unit-test'
												? 'UNIT TEST'
												: checkpoint.kind === 'midterm'
													? 'N5 MIDTERM'
													: 'JLPT N5 MOCK FINAL'}
									</span>
									{#if cpBest?.passed}
										<span class="badge badge-success">Passed · {cpBest.finalPercent}%</span>
									{:else if cpUnlocked}
										<span class="badge badge-primary">Due Now</span>
									{:else}
										<span class="unit-stage">Pass {checkpoint.passPercent}% required</span>
									{/if}
								</div>
								<h3 class="unit-title">
									<span>{checkpoint.title}</span>
									<span class="unit-jp">{checkpoint.jp}</span>
								</h3>
							</div>
						</div>
						<a
							href={`${base}/exam?id=${checkpoint.id}`}
							class="btn btn-sm"
							class:btn-primary={cpUnlocked && !cpBest?.passed}
						>
							{#if cpBest?.passed}Retake{:else if cpUnlocked}Take {checkpoint.kind === 'quiz' ? 'Quiz' : 'Exam'} →{:else}Preview{/if}
						</a>
					</article>
				{/if}
			{/each}
		</div>
	</section>
{:else}
	<!-- ACTIVE GUIDED SESSION SHELL -->
	<div class="session-topbar">
		<button
			type="button"
			class="btn btn-ghost btn-sm"
			onclick={exitToPathHome}
		>
			← Exit to Path
		</button>

		{#if isPastCatchUp}
			<div class="stepper">
				<span class="step-pill" class:active={screen === 'preview'} class:done={screen === 'drill'}>
					1. Lessons
				</span>
				<span class="step-sep">›</span>
				<span class="step-pill" class:active={screen === 'drill'}>
					2. Quick Drill
				</span>
			</div>
			<span class="mono session-unit-tag">でした・ました</span>
		{:else}
			<div class="stepper">
				<span class="step-pill" class:active={screen === 'reviews'} class:done={screen !== 'reviews'}>
					1. Reviews
				</span>
				<span class="step-sep">›</span>
				<span
					class="step-pill"
					class:active={screen === 'preview' || screen === 'drill'}
					class:done={screen === 'socratic'}
				>
					2. Unit {sessionUnit.order}
				</span>
				<span class="step-sep">›</span>
				<span class="step-pill" class:active={screen === 'socratic'}>
					3. Socratic Check
				</span>
			</div>

			<span class="mono session-unit-tag">{sessionUnit.jp}</span>
		{/if}
	</div>

	{#if activePlan?.teacherNote}
		<div class="teacher-note card">
			<span class="teacher-tag">Teacher</span>
			<p>{activePlan.teacherNote}</p>
		</div>
	{/if}

	{#if screen === 'preview'}
		{@const previewLessons = isPastCatchUp ? catchUpLessons : sessionUnit.lessons}
		{@const previewItems = isPastCatchUp
			? catchUpItems
			: activePlan && activePlan.newItems.length > 0
				? activePlan.newItems
				: sessionUnit.items}
		{@const cardPreviewItems = previewItems.filter((it) => it.category !== 'grammar')}
		{@const conceptDrillCount = previewItems.filter((it) => it.category === 'grammar').length}
		<section class="preview-card card">
			<span class="badge badge-primary">
				{isPastCatchUp
					? 'Past Tense Catch-Up · Units 6–7'
					: 'Step 2 of 3 · Learn Concepts & Preview Cards'}
			</span>
			<h1 class="jp-serif">
				{isPastCatchUp
					? 'Polite Past Tense: でした & 〜ました'
					: (activePlan?.title ?? `Unit ${sessionUnit.order}: ${sessionUnit.title}`)}
			</h1>
			<p class="key-point">
				{isPastCatchUp
					? 'Master the 4-way copula grid (です / じゃありません / でした / じゃありませんでした) and the 4-way polite verb grid (〜ます / 〜ません / 〜ました / 〜ませんでした) in pure kana.'
					: sessionUnit.keyPoint}
			</p>

			<div class="preview-section-head">
				<h2>Concept Lessons ({previewLessons.length})</h2>
				<span class="preview-guarantee">
					{isPastCatchUp
						? 'Completing this short drill unlocks polite past tense across all Socratic tutors.'
						: 'Everything tested in your Socratic Check is taught right here.'}
				</span>
			</div>

			<div class="lesson-stack">
				{#each previewLessons as lesson, idx}
					<article class="lesson-card">
						<div class="lesson-card-head">
							<span class="badge badge-indigo">
								Lesson {idx + 1} · {PILLAR_LABELS[lesson.pillar]}
							</span>
							<h3>{lesson.title}</h3>
						</div>
						<p class="lesson-summary">{lesson.summary}</p>
						<div class="lesson-examples">
							{#each lesson.examples as ex}
								<div class="lesson-ex-row">
									{#if ex.audio}
										<button
											type="button"
											class="mini-audio"
											onclick={() => speakJapanese(ex.audio ?? '')}
											title="Click to hear pronunciation"
										>
											🔊
										</button>
									{/if}
									<div class="lesson-ex-text">
										<strong class="ex-jp">{ex.jp}</strong>
										{#if ex.reading}
											<span class="ex-reading mono">{ex.reading}</span>
										{/if}
										<span class="ex-meaning">— {ex.meaning}</span>
									</div>
								</div>
							{/each}
						</div>
						{#if lesson.watchOut}
							<p class="lesson-watchout">
								<strong>Watch out:</strong> {lesson.watchOut}
							</p>
						{/if}
					</article>
				{/each}
			</div>

			{#if cardPreviewItems.length > 0}
				<div class="preview-section-head">
					<h2>Cards to Drill ({cardPreviewItems.length})</h2>
					<span class="preview-guarantee">Click any tile to hear its pronunciation.</span>
				</div>

				<div class="preview-grid">
					{#each cardPreviewItems as item}
						{@const disp = resolveItemDisplay(item, unlockedKanji, progress.showKanjiPeek)}
						<button
							type="button"
							class="preview-tile"
							onclick={() => item.audioText && speakJapanese(item.audioText)}
							title="Click to hear pronunciation"
						>
							{#if disp.furigana}
								<span class="tile-furi">{disp.furigana}</span>
							{/if}
							<strong class="tile-prompt jp-serif">{disp.primary}</strong>
							<span class="tile-ans">{item.answer}</span>
							{#if item.subprompt}
								<span class="tile-sub">{item.subprompt}</span>
							{/if}
						</button>
					{/each}
				</div>
			{/if}

			{#if conceptDrillCount > 0}
				<p class="concept-drill-note">
					+ <strong>{conceptDrillCount} concept & reading check{conceptDrillCount === 1 ? '' : 's'}</strong> from the lessons above are included in the active-recall drill so you get reps before the Socratic Check.
				</p>
			{/if}

			<div class="preview-footer">
				<button type="button" class="btn btn-primary btn-xl" onclick={startNewMaterialDrill}>
					{isPastCatchUp
						? `I’ve Read the Lessons — Start Quick Drill (${previewItems.length} items) →`
						: `I’ve Read the Lessons — Start Drill (${previewItems.length} items) →`}
				</button>
				{#if !isPastCatchUp}
					<button
						type="button"
						class="btn btn-ghost"
						onclick={() => {
							progress = markUnitLessonsRead(progress, sessionUnit.id);
							enterSocraticPhase();
						}}
					>
						Skip straight to Socratic Check
					</button>
				{/if}
			</div>
		</section>
	{:else if screen === 'reviews' || screen === 'drill'}
		<section class="drill-card card">
			{#if currentItem}
				<div class="drill-head">
					<span class="badge badge-indigo">
						{screen === 'reviews'
							? 'Step 1 · Due SRS Review'
							: isPastCatchUp
								? 'Past Tense Catch-Up Drill'
								: `Step 2 · Unit ${sessionUnit.order} Recall`}
					</span>
					<span class="mono drill-count">
						{phaseDone}/{phaseTotal} · {drillQueue.length} left
					</span>
				</div>

				<div class="drill-progress">
					<div
						class="drill-fill"
						style={`width: ${phaseTotal > 0 ? Math.min(100, (phaseDone / phaseTotal) * 100) : 0}%`}
					></div>
				</div>

				{@const disp = resolveItemDisplay(currentItem, unlockedKanji, progress.showKanjiPeek)}
				{@const rec = getRecord(mastery, itemMasteryKey(currentItem))}
				<div class="drill-mark-row">
					<span class="mono drill-hist">
						✓{rec.correct} / ✗{rec.wrong}
					</span>
					<div class="drill-mark-actions">
						<button
							type="button"
							class="btn btn-xs"
							onclick={markPathItemKnown}
							disabled={feedback !== 'none'}
						>
							✓ I know this
						</button>
						<button
							type="button"
							class="btn btn-xs"
							class:btn-primary={flaggedCurrent}
							onclick={flagPathItemWeak}
						>
							{flaggedCurrent ? '✗ Flagged' : '✗ Flag to grind'}
						</button>
					</div>
				</div>
				<div class="drill-body">
					{#if currentItem.category === 'grammar'}
						<span class="badge badge-indigo">Concept & Grammar Check</span>
					{/if}
					{#if disp.furigana && (progress.showKanjiPeek || feedback !== 'none')}
						<span class="drill-furi">{disp.furigana}</span>
					{/if}
					<div
						class="drill-prompt jp-serif"
						class:prompt-concept={currentItem.category === 'grammar'}
					>
						{disp.primary}
					</div>
					{#if disp.substituted}
						<span class="badge badge-success">Kanji unlocked</span>
					{/if}
					{#if currentItem.subprompt}
						<p class="drill-sub">{currentItem.subprompt}</p>
					{/if}
					{#if currentItem.audioText}
						<button
							type="button"
							class="btn btn-ghost btn-sm"
							onclick={() => speakJapanese(currentItem?.audioText ?? '')}
						>
							🔊 Listen
						</button>
					{/if}
				</div>

				{#if currentItem.kind === 'type'}
					<form
						class="type-form"
						onsubmit={(e) => {
							e.preventDefault();
							submitTyped();
						}}
					>
						<KanaInput
							bind:this={inputEl}
							bind:value={typedAnswer}
							bind:mode={drillImeMode}
							placeholder={currentItem.hint ?? 'Type your answer…'}
							disabled={feedback !== 'none'}
						/>
						<button type="submit" class="btn btn-primary" disabled={feedback !== 'none' || !typedAnswer.trim()}>
							Check
						</button>
					</form>
				{:else}
					<div class="choice-grid">
						{#each choices as ch, i}
							<button
								type="button"
								class="choice-btn"
								class:correct={feedback !== 'none' && ch === currentItem.answer}
								class:wrong={feedback === 'wrong' && selectedChoice === ch}
								onclick={() => submitChoice(ch)}
								disabled={feedback !== 'none'}
							>
								<span class="choice-idx mono">{i + 1}</span>
								<span>{ch}</span>
							</button>
						{/each}
					</div>
				{/if}

				{#if feedback === 'wrong'}
					<div class="wrong-banner">
						<div>
							Correct answer: <strong>{currentItem.answer}</strong>
							{#if currentItem.hint && currentItem.category === 'kanji'}
								<span class="hint-inline"> — {currentItem.hint}</span>
							{:else if currentItem.subprompt && currentItem.category === 'grammar'}
								<span class="hint-inline"> — {currentItem.subprompt}</span>
							{/if}
						</div>
						<button type="button" class="btn btn-primary btn-sm" onclick={advanceDrill}>
							Got it (Enter) →
						</button>
					</div>
				{/if}
			{/if}
		</section>
	{:else if screen === 'socratic'}
		<section class="socratic-card card">
			<div class="socratic-head">
				<div>
					<span class="badge badge-primary">Step 3 of 3 · Jane Street Socratic Mastery Check</span>
					<h2 class="jp-serif">Unit {sessionUnit.order}: {sessionUnit.title}</h2>
					<div class="scope-strip">
						<span class="scope-strip-label">Tutor scope:</span>
						{#each sessionScopeBadges as b}
							<span class="scope-chip">{b}</span>
						{/each}
					</div>
				</div>
				<span class="badge" class:badge-success={!offlineSocratic}>
					{offlineSocratic ? 'Offline Check' : 'Live AI Socratic'}
				</span>
			</div>

			<div class="socratic-stream" bind:this={chatScrollEl}>
				{#each socraticMsgs as msg (msg.id)}
					{@const jp = msg.role === 'assistant' ? extractJp(msg.content) : null}
					<article class="msg" class:user={msg.role === 'user'} class:assistant={msg.role === 'assistant'}>
						<div class="msg-meta">
							<span>{msg.role === 'assistant' ? 'Socratic Tutor' : 'You'}</span>
							{#if jp}
								<button type="button" class="speak-pill" onclick={() => speakJapanese(jp)}>
									🔊 Listen
								</button>
							{/if}
						</div>
						<div class="msg-bubble">
							{#each splitTutorLines(msg.content) as line}
								<p class="msg-line" class:jp-display={line.isJpDisplay}>{@html line.html}</p>
							{/each}
						</div>
					</article>
				{/each}

				{#if isStreaming}
					<article class="msg assistant">
						<div class="msg-meta"><span>Socratic Tutor</span><span>thinking…</span></div>
						<div class="msg-bubble">
							{#if streamingText}
								{#each splitTutorLines(streamingText) as line}
									<p class="msg-line" class:jp-display={line.isJpDisplay}>{@html line.html}</p>
								{/each}
							{:else}
								<p class="msg-line">Formulating your next question…</p>
							{/if}
						</div>
					</article>
				{/if}
			</div>

			{#if checkPassed}
				<div class="pass-banner">
					<div>
						<span class="badge badge-success">Unit {sessionUnit.order} Mastered ({checkPassed.mastery}/5)</span>
						<p class="pass-summary">{checkPassed.summary}</p>
					</div>
					<div class="pass-actions">
						<button type="button" class="btn" onclick={exitToPathHome}>
							Back to Path
						</button>
						{#if sessionUnit.order < FLUENCY_PATH.length}
							<button
								type="button"
								class="btn btn-primary"
								onclick={startAdaptiveNextLesson}
								disabled={planningLesson}
							>
								{planningLesson ? 'Preparing…' : 'Next Lesson →'}
							</button>
						{/if}
					</div>
				</div>
			{:else}
				<form
					class="socratic-composer"
					onsubmit={(e) => {
						e.preventDefault();
						sendSocraticReply();
					}}
				>
					<KanaInput
						bind:this={socraticInputEl}
						bind:value={socraticInput}
						bind:mode={socraticImeMode}
						multiline
						rows={2}
						onsubmit={sendSocraticReply}
						placeholder="Answer in English or Japanese (Enter to send)…"
						disabled={isStreaming}
					/>
					<div class="composer-btns">
						<button
							type="button"
							class="btn btn-ghost btn-sm"
							onclick={() => sendSocraticReply('just tell me')}
							disabled={isStreaming}
						>
							Just tell me
						</button>
						<button type="submit" class="btn btn-primary" disabled={isStreaming || !socraticInput.trim()}>
							Send
						</button>
					</div>
				</form>
			{/if}
		</section>
	{/if}
{/if}

<style>
	.onboard {
		max-width: 760px;
		margin: 1.5rem auto;
		padding: 2rem;
		text-align: center;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.9rem;
	}

	.onboard h1 {
		font-size: clamp(1.5rem, 3vw, 2rem);
	}

	.onboard-sub {
		color: var(--text-secondary);
		max-width: 56ch;
		font-size: 0.94rem;
	}

	.onboard-grid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.85rem;
		width: 100%;
		margin-top: 0.6rem;
	}

	.onboard-choice {
		text-align: left;
		padding: 1.15rem;
		border-radius: var(--radius);
		border: 1px solid var(--border-strong);
		background: var(--surface-alt);
		color: var(--text);
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		transition: border-color 0.15s, transform 0.12s;
	}

	.onboard-choice:hover {
		border-color: var(--primary);
		transform: translateY(-2px);
	}

	.choice-tag {
		font-size: 0.7rem;
		color: var(--primary);
		font-weight: 700;
	}

	.onboard-choice p {
		font-size: 0.82rem;
		color: var(--text-secondary);
		line-height: 1.45;
	}

	.drill-mark-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.5rem;
		padding: 0.45rem 0.7rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		font-size: 0.78rem;
		color: var(--text-secondary);
	}

	.drill-mark-actions {
		display: flex;
		gap: 0.35rem;
	}

	.btn-xs {
		padding: 0.25rem 0.55rem;
		font-size: 0.76rem;
	}

	.pillars-shell {
		margin-bottom: 1.25rem;
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
	}

	.pillars-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.pillars-title {
		font-size: 0.74rem;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		font-weight: 700;
		color: var(--text-muted);
	}

	.pillars-meta {
		font-size: 0.78rem;
		color: var(--text-secondary);
	}

	.pillars-grid {
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: 0.65rem;
	}

	.pillar-card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 0.75rem 0.9rem;
		display: flex;
		flex-direction: column;
		gap: 0.12rem;
		text-align: left;
		color: var(--text);
		transition: border-color 0.15s, background-color 0.15s;
	}

	.pillar-card:hover,
	.pillar-btn.active {
		border-color: var(--primary);
		background: color-mix(in srgb, var(--primary-soft) 35%, var(--surface));
	}

	.pillar-card strong {
		font-size: 1.05rem;
		margin-top: 0.08rem;
	}

	.pillar-sub {
		font-size: 0.72rem;
		color: var(--text-secondary);
	}

	.tele-label {
		font-size: 0.68rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-muted);
		font-weight: 600;
	}

	.study-guide-drawer {
		padding: 1.35rem 1.5rem;
		margin-bottom: 1.4rem;
		border-color: color-mix(in srgb, var(--primary) 45%, var(--border));
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
	}

	.guide-head {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.guide-head h2 {
		font-size: 1.2rem;
	}

	.guide-sub {
		font-size: 0.84rem;
		color: var(--text-secondary);
		margin-top: 0.15rem;
	}

	.guide-unit-list {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.guide-unit {
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		padding: 0.65rem 0.9rem;
	}

	.guide-unit-summary {
		cursor: pointer;
		display: flex;
		align-items: center;
		gap: 0.6rem;
		flex-wrap: wrap;
		list-style: none;
	}

	.guide-unit-summary::-webkit-details-marker {
		display: none;
	}

	.guide-unit-num {
		font-size: 0.74rem;
		font-weight: 700;
		color: var(--primary);
	}

	.guide-unit-tags {
		margin-left: auto;
	}

	.accent-num {
		color: var(--primary);
	}

	.exam-due-banner {
		padding: 1.35rem 1.6rem;
		margin-bottom: 1.25rem;
		border: 1.5px solid var(--primary);
		background: color-mix(in srgb, var(--primary-soft) 55%, var(--surface));
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1.25rem;
		flex-wrap: wrap;
	}

	.exam-due-banner h2 {
		font-size: 1.3rem;
		margin-top: 0.35rem;
	}

	.exam-due-banner p {
		font-size: 0.88rem;
		color: var(--text-secondary);
		max-width: 58ch;
		margin-top: 0.2rem;
	}

	.checkpoint-row {
		padding: 0.95rem 1.15rem;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		border-style: dashed;
		border-color: var(--border-strong);
		background: var(--surface-alt);
	}

	.checkpoint-row.cp-due {
		border-style: solid;
		border-color: var(--primary);
		background: color-mix(in srgb, var(--primary-soft) 45%, var(--surface));
	}

	.checkpoint-row.cp-passed {
		border-style: solid;
		border-color: var(--success);
	}

	.cp-icon {
		width: 1.9rem;
		height: 1.9rem;
		border-radius: 6px;
		background: var(--surface);
		border: 1px solid var(--border-strong);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: 0.78rem;
		font-weight: 700;
		flex-shrink: 0;
		margin-top: 0.15rem;
	}

	.checkpoint-row.cp-passed .cp-icon {
		background: var(--success);
		border-color: var(--success);
		color: #fff;
	}

	.checkpoint-row.cp-due .cp-icon {
		background: var(--primary);
		border-color: var(--primary);
		color: #fff;
	}

	.next-card {
		padding: 2rem 2.2rem;
		margin-bottom: 2.25rem;
		border-color: color-mix(in srgb, var(--primary) 40%, var(--border));
		box-shadow: var(--shadow-md);
		display: flex;
		flex-direction: column;
		gap: 1.1rem;
	}

	.next-top {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.est-time {
		font-size: 0.78rem;
		color: var(--text-muted);
	}

	.next-card h1 {
		font-size: clamp(1.65rem, 2.8vw, 2.15rem);
		display: flex;
		align-items: baseline;
		gap: 0.7rem;
		flex-wrap: wrap;
	}

	.next-jp {
		font-size: 1.15rem;
		color: var(--primary);
		font-weight: 500;
	}

	.next-brief {
		color: var(--text-secondary);
		font-size: 1.02rem;
		max-width: 64ch;
	}

	.pipeline {
		display: flex;
		align-items: center;
		gap: 0.65rem;
		padding: 0.85rem 1rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		border: 1px solid var(--border);
		flex-wrap: wrap;
	}

	.pipe-step {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		flex: 1;
		min-width: 170px;
	}

	.pipe-step.muted {
		opacity: 0.6;
	}

	.pipe-num {
		width: 1.55rem;
		height: 1.55rem;
		border-radius: 999px;
		background: var(--surface);
		border: 1px solid var(--border-strong);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: 0.75rem;
		font-weight: 700;
		flex-shrink: 0;
	}

	.pipe-step div {
		display: flex;
		flex-direction: column;
		line-height: 1.25;
	}

	.pipe-step strong {
		font-size: 0.84rem;
	}

	.pipe-step span {
		font-size: 0.75rem;
		color: var(--text-secondary);
	}

	.pipe-arrow {
		color: var(--text-muted);
		font-weight: 700;
	}

	.next-actions {
		display: flex;
		gap: 0.65rem;
		align-items: center;
		flex-wrap: wrap;
		margin-top: 0.2rem;
	}

	.catchup-done-banner {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.75rem 1.1rem;
		margin-bottom: 1rem;
		border-color: color-mix(in srgb, var(--success) 45%, var(--border));
		background: color-mix(in srgb, var(--success) 10%, var(--surface));
		font-size: 0.86rem;
		font-weight: 500;
	}

	.catchup-banner {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1.25rem;
		flex-wrap: wrap;
		padding: 1.25rem 1.45rem;
		margin-bottom: 1.25rem;
		border-color: color-mix(in srgb, var(--primary) 45%, var(--border));
		background: color-mix(in srgb, var(--primary-soft) 45%, var(--surface));
	}

	.catchup-copy {
		flex: 1;
		min-width: 240px;
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
	}

	.catchup-copy h2 {
		font-size: 1.12rem;
	}

	.catchup-copy p {
		font-size: 0.86rem;
		color: var(--text-secondary);
		line-height: 1.5;
		max-width: 64ch;
	}

	.catchup-actions {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: 0.4rem;
		flex-shrink: 0;
	}

	.scope-strip {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		flex-wrap: wrap;
		margin-top: 0.45rem;
	}

	.scope-strip-label {
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--text-muted);
	}

	.scope-chip {
		padding: 0.14rem 0.5rem;
		border-radius: 999px;
		border: 1px solid var(--border);
		background: var(--surface-alt);
		font-size: 0.72rem;
		color: var(--text-secondary);
	}

	.btn-xl {
		padding: 0.75rem 1.45rem;
		font-size: 0.96rem;
		font-weight: 600;
	}

	.btn-sm {
		padding: 0.36rem 0.72rem;
		font-size: 0.8rem;
	}

	.mistakes-section {
		padding: 1.35rem 1.5rem;
		margin-bottom: 1.75rem;
		display: flex;
		flex-direction: column;
		gap: 0.9rem;
	}

	.mistakes-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.mistakes-head h2 {
		font-size: 1.15rem;
	}

	.mistakes-sub {
		font-size: 0.84rem;
		color: var(--text-secondary);
		margin-top: 0.15rem;
	}

	.mistakes-list {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}

	.mistake-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		padding: 0.65rem 0.85rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border);
		background: var(--surface-alt);
	}

	.mistake-row.chronic {
		border-color: color-mix(in srgb, var(--primary) 55%, var(--border));
		background: color-mix(in srgb, var(--primary-soft) 55%, var(--surface));
	}

	.mistake-left {
		display: flex;
		align-items: center;
		gap: 0.65rem;
	}

	.miss-count {
		min-width: 2.1rem;
		text-align: center;
		padding: 0.18rem 0.4rem;
		border-radius: 6px;
		font-size: 0.78rem;
		font-weight: 700;
		background: var(--surface);
		border: 1px solid var(--border-strong);
		color: var(--text-secondary);
	}

	.miss-count.is-chronic {
		background: var(--primary);
		border-color: var(--primary);
		color: #fff;
	}

	.mini-audio {
		border: 1px solid var(--border);
		background: var(--surface);
		border-radius: 999px;
		width: 1.85rem;
		height: 1.85rem;
		font-size: 0.8rem;
		flex-shrink: 0;
	}

	.mistake-info {
		display: flex;
		flex-direction: column;
		line-height: 1.3;
	}

	.mistake-main-line {
		display: flex;
		align-items: baseline;
		gap: 0.45rem;
		flex-wrap: wrap;
		font-size: 0.96rem;
	}

	.mistake-arrow {
		color: var(--text-muted);
	}

	.mistake-expected {
		color: var(--primary);
		font-weight: 600;
	}

	.mistake-detail {
		font-size: 0.76rem;
		color: var(--text-muted);
		margin-top: 0.1rem;
	}

	.path-header {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 0.9rem;
	}

	.path-header h2 {
		font-size: 1.3rem;
	}

	.path-sub {
		font-size: 0.86rem;
		color: var(--text-secondary);
	}

	.path-header-actions {
		display: flex;
		gap: 0.4rem;
	}

	.ascii-drawer {
		background: #141312;
		color: #ece7df;
		padding: 1rem;
		border-radius: var(--radius-sm);
		font-size: 0.72rem;
		line-height: 1.5;
		overflow-x: auto;
		margin-bottom: 1rem;
	}

	.unit-list {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}

	.unit-row-wrap {
		padding: 1rem 1.15rem;
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
	}

	.unit-row-main {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}

	.unit-row-wrap.current {
		border-color: var(--primary);
		background: color-mix(in srgb, var(--primary-soft) 35%, var(--surface));
	}

	.unit-row-wrap.locked {
		opacity: 0.72;
	}

	.unit-left {
		display: flex;
		align-items: flex-start;
		gap: 0.85rem;
	}

	.unit-pillars-row {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		flex-wrap: wrap;
		margin-top: 0.32rem;
	}

	.pillar-chip {
		font-size: 0.68rem;
		font-weight: 600;
		padding: 0.12rem 0.45rem;
		border-radius: 999px;
		background: var(--surface-alt);
		border: 1px solid var(--border);
		color: var(--text-secondary);
	}

	.unit-lesson-count {
		font-size: 0.72rem;
		color: var(--text-muted);
		margin-left: 0.2rem;
	}

	.unit-notes-drawer {
		padding-top: 0.75rem;
		border-top: 1px solid var(--border);
	}

	.unit-vocab-meta {
		font-size: 0.76rem;
		color: var(--text-secondary);
		margin-top: 0.25rem;
	}

	.unit-right {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
	}

	.status-dot {
		width: 1.9rem;
		height: 1.9rem;
		border-radius: 999px;
		border: 1px solid var(--border-strong);
		background: var(--surface-alt);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: 0.78rem;
		font-weight: 700;
		flex-shrink: 0;
		margin-top: 0.15rem;
	}

	.unit-row-wrap.mastered .status-dot {
		background: var(--success-soft);
		border-color: var(--success);
		color: var(--success);
	}

	.unit-row-wrap.current .status-dot {
		background: var(--primary);
		border-color: var(--primary);
		color: #fff;
	}

	.unit-meta {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		margin-bottom: 0.15rem;
	}

	.unit-stage {
		font-size: 0.72rem;
		color: var(--text-muted);
		font-weight: 600;
	}

	.unit-title {
		font-size: 0.98rem;
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.unit-jp {
		font-size: 0.84rem;
		color: var(--primary);
		font-weight: 500;
	}

	/* Active session shell */
	.teacher-note {
		padding: 0.85rem 1.15rem;
		margin-bottom: 1rem;
		display: flex;
		align-items: baseline;
		gap: 0.75rem;
		border-left: 3px solid var(--primary);
		background: var(--surface);
		font-size: 0.94rem;
	}

	.teacher-tag {
		font-size: 0.72rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--primary);
		flex-shrink: 0;
	}

	.session-topbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-bottom: 1.1rem;
	}

	.stepper {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		font-size: 0.8rem;
	}

	.step-pill {
		padding: 0.25rem 0.65rem;
		border-radius: 999px;
		background: var(--surface-alt);
		color: var(--text-muted);
		border: 1px solid var(--border);
		font-weight: 600;
	}

	.step-pill.active {
		background: var(--primary);
		color: #fff;
		border-color: var(--primary);
	}

	.step-pill.done {
		background: var(--success-soft);
		color: var(--success);
		border-color: transparent;
	}

	.step-sep {
		color: var(--text-muted);
	}

	.session-unit-tag {
		font-size: 0.8rem;
		color: var(--text-secondary);
	}

	.preview-card {
		padding: 2rem 2.2rem;
		display: flex;
		flex-direction: column;
		gap: 1.05rem;
	}

	.key-point {
		padding: 0.75rem 1rem;
		border-left: 3px solid var(--primary);
		background: var(--surface-alt);
		border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
		font-size: 0.9rem;
	}

	.preview-section-head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-top: 0.35rem;
	}

	.preview-section-head h2 {
		font-size: 1.05rem;
	}

	.preview-guarantee {
		font-size: 0.8rem;
		color: var(--text-secondary);
	}

	.lesson-stack {
		display: flex;
		flex-direction: column;
		gap: 0.8rem;
	}

	.lesson-stack.compact {
		margin-top: 0.65rem;
		gap: 0.65rem;
	}

	.lesson-card {
		padding: 1rem 1.15rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--surface);
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
	}

	.lesson-card-head {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		flex-wrap: wrap;
	}

	.lesson-card-head h3,
	.lesson-card-head h4 {
		font-size: 1rem;
		margin: 0;
	}

	.lesson-summary {
		font-size: 0.92rem;
		line-height: 1.55;
		color: var(--text);
	}

	.lesson-examples {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		padding: 0.55rem 0.75rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		border: 1px solid var(--border);
	}

	.lesson-ex-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.lesson-ex-text {
		display: flex;
		align-items: baseline;
		gap: 0.45rem;
		flex-wrap: wrap;
		font-size: 0.88rem;
	}

	.ex-jp {
		font-size: 0.98rem;
		color: var(--text);
	}

	.ex-reading {
		font-size: 0.76rem;
		color: var(--primary);
	}

	.ex-meaning {
		color: var(--text-secondary);
	}

	.lesson-watchout {
		font-size: 0.84rem;
		padding: 0.5rem 0.75rem;
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--warn-soft) 55%, var(--surface));
		border-left: 3px solid var(--warn);
		color: var(--text);
	}

	.concept-drill-note {
		font-size: 0.86rem;
		padding: 0.65rem 0.9rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		border: 1px solid var(--border);
		color: var(--text-secondary);
	}

	.preview-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(165px, 1fr));
		gap: 0.8rem;
		margin: 0.5rem 0;
	}

	.preview-tile {
		padding: 1rem 0.85rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border);
		background: var(--surface-alt);
		color: var(--text);
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: 0.3rem;
	}

	.preview-tile:hover {
		border-color: var(--primary);
	}

	.tile-furi {
		font-size: 0.78rem;
		color: var(--text-muted);
	}

	.tile-prompt {
		font-size: 1.85rem;
		line-height: 1.25;
	}

	.drill-furi {
		font-size: 0.9rem;
		color: var(--primary);
		font-weight: 500;
	}

	.tile-ans {
		font-size: 0.85rem;
		color: var(--primary);
		font-weight: 600;
	}

	.tile-sub {
		font-size: 0.68rem;
		color: var(--text-muted);
	}

	.preview-footer {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-top: 0.4rem;
	}

	.drill-card {
		max-width: 700px;
		margin: 0 auto;
		padding: 2rem 2.2rem;
		display: flex;
		flex-direction: column;
		gap: 1.35rem;
	}

	.drill-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.drill-count {
		font-size: 0.8rem;
		color: var(--text-secondary);
	}

	.drill-progress {
		height: 6px;
		background: var(--surface-alt);
		border-radius: 999px;
		overflow: hidden;
	}

	.drill-fill {
		height: 100%;
		background: var(--primary);
		transition: width 0.2s ease;
	}

	.drill-body {
		text-align: center;
		padding: 1rem 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.45rem;
	}

	.drill-prompt {
		font-size: clamp(3.2rem, 7vw, 5.2rem);
		line-height: 1.15;
	}

	.drill-prompt.prompt-concept {
		font-size: clamp(1.25rem, 2.5vw, 1.65rem);
		line-height: 1.45;
		max-width: 38ch;
		font-weight: 600;
	}

	.drill-sub {
		font-size: 0.84rem;
		color: var(--text-secondary);
	}

	.type-form {
		display: flex;
		gap: 0.55rem;
		align-items: flex-end;
	}

	.choice-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.65rem;
	}

	.choice-btn {
		position: relative;
		padding: 0.95rem 1rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--surface-alt);
		color: var(--text);
		font-size: 0.92rem;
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
		top: 0.35rem;
		left: 0.5rem;
		font-size: 0.7rem;
		color: var(--text-muted);
	}

	.wrong-banner {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		padding: 0.85rem 1rem;
		border-radius: var(--radius-sm);
		background: var(--primary-soft);
		border: 1px solid var(--primary);
		font-size: 0.88rem;
		flex-wrap: wrap;
	}

	.hint-inline {
		color: var(--text-secondary);
		font-size: 0.82rem;
	}

	/* Socratic Check */
	.socratic-card {
		max-width: 960px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		height: calc(100vh - 9.5rem);
		min-height: 540px;
		overflow: hidden;
	}

	.socratic-head {
		padding: 1rem 1.35rem;
		border-bottom: 1px solid var(--border);
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.socratic-head h2 {
		font-size: 1.25rem;
		margin-top: 0.25rem;
	}

	.socratic-stream {
		flex: 1;
		overflow-y: auto;
		padding: 1.25rem 1.4rem;
		display: flex;
		flex-direction: column;
		gap: 1.05rem;
	}

	.msg {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		max-width: 94%;
	}

	.msg.user {
		align-self: flex-end;
	}

	.msg.assistant {
		align-self: flex-start;
	}

	.msg-meta {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.78rem;
		color: var(--text-muted);
	}

	.msg.user .msg-meta {
		justify-content: flex-end;
	}

	.speak-pill {
		border: 1px solid var(--border);
		background: var(--surface-alt);
		color: var(--text-secondary);
		padding: 0.15rem 0.55rem;
		border-radius: 999px;
		font-size: 0.76rem;
	}

	.msg-bubble {
		padding: 1.15rem 1.4rem;
		border-radius: var(--radius);
		font-size: 1.26rem;
		line-height: 1.55;
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
	}

	.msg-line {
		margin: 0;
	}

	.msg-line.jp-display {
		font-size: 2.15rem;
		line-height: 1.3;
		font-weight: 500;
		letter-spacing: 0.08em;
		padding: 0.2rem 0;
	}

	:global(.inline-code) {
		font-family: var(--font-mono);
		font-size: 0.92em;
		padding: 0.08em 0.35em;
		border-radius: 5px;
		background: color-mix(in srgb, var(--text) 8%, transparent);
	}

	.msg.assistant .msg-bubble {
		background: var(--surface-alt);
		border: 1px solid var(--border);
		border-top-left-radius: 4px;
	}

	.msg.user .msg-bubble {
		background: var(--primary);
		color: #fff;
		border-top-right-radius: 4px;
	}

	.socratic-composer {
		padding: 0.8rem 1rem;
		border-top: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
		background: var(--surface);
	}

	.composer-btns {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.pass-banner {
		padding: 1rem 1.2rem;
		border-top: 1px solid var(--success);
		background: var(--success-soft);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.pass-summary {
		font-size: 0.86rem;
		margin-top: 0.3rem;
	}

	.pass-actions {
		display: flex;
		gap: 0.5rem;
	}

	@media (max-width: 900px) {
		.pillars-grid {
			grid-template-columns: repeat(2, 1fr);
		}
	}

	@media (max-width: 720px) {
		.onboard-grid {
			grid-template-columns: 1fr;
		}
		.pipe-arrow {
			display: none;
		}
		.unit-row-main {
			flex-direction: column;
			align-items: stretch;
		}
	}
</style>
