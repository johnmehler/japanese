<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import { FLUENCY_PATH, resolveItemDisplay, type PathItem, type PathUnit } from '$lib/data/path';
	import {
		calibrateStartUnit,
		completeUnit,
		createDefaultPathProgress,
		getDueReviewItems,
		getMasteredUnitCount,
		getUnlockedKanjiSet,
		loadPathProgress,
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
	import { getKana } from '$lib/data/kana';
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
	import KanaInput from '$lib/components/KanaInput.svelte';
	import type { InputMode } from '$lib/kanaIme';

	type Screen = 'home' | 'reviews' | 'preview' | 'drill' | 'socratic' | 'complete';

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

	let currentUnit = $derived(FLUENCY_PATH[progress.currentUnitIndex] ?? FLUENCY_PATH[0]);
	let dueItems = $derived(getDueReviewItems(progress));
	let masteredCount = $derived(getMasteredUnitCount(progress));
	let unlockedKanji = $derived(getUnlockedKanjiSet(progress));
	let asciiMap = $derived(renderPathAsciiMap(progress));

	let weakKanaCount = $derived(
		Object.entries(mastery).filter(([k, r]) => k.startsWith('kana:') && isWeakOrFlagged(r)).length
	);
	let weakVocabCount = $derived(
		Object.entries(mastery).filter(([k, r]) => k.startsWith('vocab:') && isWeakOrFlagged(r)).length
	);
	let n5KnownCount = $derived(
		n5Vocab.filter((v) => getRecord(mastery, `vocab:${v.id}`).status === 'known').length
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
	});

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
		const vocabLookup = new Map(allVocab.map((v) => [v.id, v]));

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
					label: v ? v.kana || v.word : id,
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
					unlockedKanji: [...unlockedKanji]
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
			preloadJapaneseAudio(plan.newItems.map((i) => i.audioText));
		}
	}

	// Start the unified 3-phase guided session for a specific unit
	function startGuidedSession(unit: PathUnit = currentUnit, testOut = false) {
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
			preloadJapaneseAudio(unit.items.map((i) => i.audioText));
		}
	}

	function startNewMaterialDrill() {
		const itemsToDrill =
			activePlan && activePlan.newItems.length > 0 ? activePlan.newItems : sessionUnit.items;
		drillQueue = shuffle(itemsToDrill);
		phaseTotal = itemsToDrill.length;
		phaseDone = 0;
		screen = 'drill';
		loadNextDrillItem();
	}

	function loadNextDrillItem() {
		if (drillQueue.length === 0) {
			currentItem = null;
			if (screen === 'reviews') {
				screen = 'preview';
			} else if (screen === 'drill') {
				enterSocraticPhase();
			}
			return;
		}

		const item = drillQueue[0];
		currentItem = item;
		typedAnswer = '';
		selectedChoice = null;
		feedback = 'none';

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
		speakJapanese(currentItem.audioText);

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
			setTimeout(() => advanceDrill(), 480);
		}
	}

	function markPathItemKnown() {
		if (!currentItem) return;
		mastery = setManualStatus(mastery, itemMasteryKey(currentItem), 'known');
		progress = recordSrsReview(progress, currentItem.id, true);
		phaseDone += 1;
		drillQueue = drillQueue.slice(1);
		loadNextDrillItem();
	}

	function flagPathItemWeak() {
		if (!currentItem) return;
		mastery = setManualStatus(mastery, itemMasteryKey(currentItem), 'flagged');
	}

	function advanceDrill() {
		if (!currentItem) return;
		const rest = drillQueue.slice(1);
		if (feedback === 'wrong') {
			rest.splice(Math.min(2, rest.length), 0, currentItem);
		}
		drillQueue = rest;
		loadNextDrillItem();
	}

	function handleDrillKey(e: KeyboardEvent) {
		if (screen !== 'reviews' && screen !== 'drill') return;
		if (e.key === 'Enter' && feedback === 'wrong') {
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
		if (!text || isStreaming) return;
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
		isStreaming = true;
		streamingText = '';

		try {
			const completedIds = FLUENCY_PATH.filter(
				(u) => (progress.unitMastery[u.id] ?? 0) >= 4
			).map((u) => u.id);

			const { weakKana, weakVocab } = gatherWeakProfile();
			const res = await fetch(`${base}/api/path-tutor`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					unitId: sessionUnit.id,
					messages: history.map((m) => ({ role: m.role, content: m.content })),
					missedItems: missedInSession,
					completedUnitIds: completedIds,
					unlockedKanji: [...unlockedKanji],
					socraticBrief: activePlan?.socraticBrief,
					weakKana: weakKana.map((w) => `${w.label} (${w.answer})`),
					weakVocab: weakVocab.map((w) => `${w.label} (${w.answer})`),
					chronicMistakes: runningMistakes.slice(0, 8),
					isTestOut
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
				full += decoder.decode(value, { stream: true });
				streamingText = full
					.replace(/<(?:unit_check|mistake)>[\s\S]*$/g, '')
					.replace(/<mistake>[\s\S]*?<\/mistake>/g, '')
					.trim();
				await scrollChat();
			}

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
					content: clean || 'Let’s test one more angle.'
				}
			];

			if (result?.passed) {
				finalizeUnitPass(result.mastery, result.summary);
			}
		} catch {
			offlineSocratic = true;
			runOfflineSocratic(history.length > 0 ? history[history.length - 1].content : undefined);
		} finally {
			isStreaming = false;
			streamingText = '';
			await scrollChat();
			socraticInputEl?.focus();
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
	<div class="telemetry-bar">
		<div class="tele-item">
			<span class="tele-label">Progress</span>
			<strong>{masteredCount} / {FLUENCY_PATH.length} Units</strong>
		</div>
		<div class="tele-item">
			<span class="tele-label">Due Reviews</span>
			<strong class:accent-num={dueItems.length > 0}>{dueItems.length}</strong>
		</div>
		<a href={`${base}/letters`} class="tele-item tele-link">
			<span class="tele-label">Weak Kana</span>
			<strong class:accent-num={weakKanaCount > 0}>{weakKanaCount}</strong>
		</a>
		<a href={`${base}/vocab`} class="tele-item tele-link">
			<span class="tele-label">N5 Vocab</span>
			<strong>{n5KnownCount} / {n5Vocab.length}</strong>
		</a>
		<a href={`${base}/vocab?mode=weak`} class="tele-item tele-link">
			<span class="tele-label">Weak Vocab</span>
			<strong class:accent-num={weakVocabCount > 0}>{weakVocabCount}</strong>
		</a>
	</div>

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
					<strong>New Lesson Batch</strong>
					<span>{currentUnit.items.length} items + audio drill</span>
				</div>
			</div>
			<span class="pipe-arrow" aria-hidden="true">→</span>
			<div class="pipe-step">
				<span class="pipe-num mono">3</span>
				<div>
					<strong>Socratic Check</strong>
					<span>3–4 active reasoning Qs</span>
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
					class="unit-row card"
					class:current={isCurrent}
					class:mastered={isMastered}
					class:locked={isLocked}
				>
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
								<span class="unit-jp jp-serif">{unit.jp}</span>
							</h3>
							{#if chVocab.length > 0}
								<p class="unit-vocab-meta mono">
									N5 Vocab Deck: {chKnown} / {chVocab.length} words mastered ({Math.ceil(chVocab.length / 15)} lists)
								</p>
							{/if}
						</div>
					</div>

					<div class="unit-right">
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
							>
								Study →
							</button>
						{:else if isMastered}
							<button
								type="button"
								class="btn btn-sm"
								class:btn-primary={unstudiedCount > 0}
								onclick={() => startGuidedSession(unit, false)}
							>
								{unstudiedCount > 0 ? 'Drill New →' : 'Review'}
							</button>
						{:else}
							<button
								type="button"
								class="btn btn-ghost btn-sm"
								onclick={() => startGuidedSession(unit, true)}
							>
								Test Out
							</button>
						{/if}
					</div>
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
		<button type="button" class="btn btn-ghost btn-sm" onclick={() => (screen = 'home')}>
			← Exit to Path
		</button>

		<div class="stepper">
			<span class="step-pill" class:active={screen === 'reviews'} class:done={screen !== 'reviews'}>
				1. Reviews
			</span>
			<span class="step-sep">›</span>
			<span
				class="step-pill"
				class:active={screen === 'preview' || screen === 'drill'}
				class:done={screen === 'socratic' || screen === 'complete'}
			>
				2. Unit {sessionUnit.order}
			</span>
			<span class="step-sep">›</span>
			<span class="step-pill" class:active={screen === 'socratic'}>
				3. Socratic Check
			</span>
		</div>

		<span class="mono session-unit-tag">{sessionUnit.jp}</span>
	</div>

	{#if activePlan?.teacherNote}
		<div class="teacher-note card">
			<span class="teacher-tag">Teacher</span>
			<p>{activePlan.teacherNote}</p>
		</div>
	{/if}

	{#if screen === 'preview'}
		{@const previewItems = activePlan && activePlan.newItems.length > 0 ? activePlan.newItems : sessionUnit.items}
		<section class="preview-card card">
			<span class="badge badge-primary">Step 2 of 3 · Preview New Material</span>
			<h1 class="jp-serif">{activePlan?.title ?? `Unit ${sessionUnit.order}: ${sessionUnit.title}`}</h1>
			<p class="key-point">{sessionUnit.keyPoint}</p>
			<p class="preview-instruction">
				Click any card below to hear it. When you’ve glanced through them, start the quick active-recall drill.
			</p>

			<div class="preview-grid">
				{#each previewItems as item}
					{@const disp = resolveItemDisplay(item, unlockedKanji, progress.showKanjiPeek)}
					<button
						type="button"
						class="preview-tile"
						onclick={() => speakJapanese(item.audioText)}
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

			<div class="preview-footer">
				<button type="button" class="btn btn-primary btn-xl" onclick={startNewMaterialDrill}>
					Start Active Recall Drill ({previewItems.length} items) →
				</button>
				<button type="button" class="btn btn-ghost" onclick={enterSocraticPhase}>
					Skip straight to Socratic Check
				</button>
			</div>
		</section>
	{:else if screen === 'reviews' || screen === 'drill'}
		<section class="drill-card card">
			{#if currentItem}
				<div class="drill-head">
					<span class="badge badge-indigo">
						{screen === 'reviews' ? 'Step 1 · Due SRS Review' : `Step 2 · Unit ${sessionUnit.order} Recall`}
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
						<button type="button" class="btn btn-xs" onclick={markPathItemKnown}>
							✓ I know this
						</button>
						<button type="button" class="btn btn-xs" onclick={flagPathItemWeak}>
							✗ Flag to grind
						</button>
					</div>
				</div>
				<div class="drill-body">
					{#if disp.furigana && (progress.showKanjiPeek || feedback !== 'none')}
						<span class="drill-furi">{disp.furigana}</span>
					{/if}
					<div class="drill-prompt jp-serif">{disp.primary}</div>
					{#if disp.substituted}
						<span class="badge badge-success">Kanji unlocked</span>
					{/if}
					{#if currentItem.subprompt}
						<p class="drill-sub">{currentItem.subprompt}</p>
					{/if}
					<button
						type="button"
						class="btn btn-ghost btn-sm"
						onclick={() => speakJapanese(currentItem?.audioText ?? '')}
					>
						🔊 Listen
					</button>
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
						<button type="button" class="btn" onclick={() => (screen = 'home')}>
							Back to Path
						</button>
						{#if progress.currentUnitIndex < FLUENCY_PATH.length}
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

	.tele-link {
		transition: border-color 0.15s;
	}

	.tele-link:hover {
		border-color: var(--primary);
	}

	.telemetry-bar {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 0.7rem;
		margin-bottom: 1.15rem;
	}

	.tele-item {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 0.7rem 0.95rem;
		display: flex;
		flex-direction: column;
	}

	.tele-label {
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-muted);
		font-weight: 600;
	}

	.tele-item strong {
		font-size: 1.15rem;
		margin-top: 0.1rem;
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

	.unit-row {
		padding: 1rem 1.15rem;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}

	.unit-row.current {
		border-color: var(--primary);
		background: color-mix(in srgb, var(--primary-soft) 35%, var(--surface));
	}

	.unit-row.locked {
		opacity: 0.72;
	}

	.unit-left {
		display: flex;
		align-items: flex-start;
		gap: 0.85rem;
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

	.unit-row.mastered .status-dot {
		background: var(--success-soft);
		border-color: var(--success);
		color: var(--success);
	}

	.unit-row.current .status-dot {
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

	.preview-instruction {
		font-size: 0.84rem;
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

	.drill-sub {
		font-size: 0.84rem;
		color: var(--text-secondary);
	}

	.type-form {
		display: flex;
		gap: 0.55rem;
		align-items: flex-end;
	}

	.type-form input {
		flex: 1;
		padding: 0.75rem 0.9rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--bg);
		color: var(--text);
		font-size: 1.05rem;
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

	.socratic-composer textarea {
		width: 100%;
		resize: none;
		padding: 0.8rem 1rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--bg);
		color: var(--text);
		font-size: 1.12rem;
		outline: none;
	}

	.socratic-composer textarea:focus {
		border-color: var(--primary);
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

	@media (max-width: 720px) {
		.onboard-grid {
			grid-template-columns: 1fr;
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

	.tele-link {
		transition: border-color 0.15s;
	}

	.tele-link:hover {
		border-color: var(--primary);
	}

	.telemetry-bar {
			grid-template-columns: repeat(2, 1fr);
		}
		.pipe-arrow {
			display: none;
		}
		.unit-row {
			flex-direction: column;
			align-items: stretch;
		}
	}
</style>
