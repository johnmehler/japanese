<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import { page } from '$app/stores';
	import {
		ALL_ASSESSMENTS, N4_ASSESSMENTS, SYLLABUS_ASSESSMENTS, buildKanjiGroupQuizlet, buildUnitQuizlet,
		buildVerbQuizlet, buildVocabTopicQuizlet, computeCourseAverage, generateExamQuestions,
		getAssessmentById, getAssessmentProgress, getCoveredN4Topics, getCoveredUnitLessons,
		getCoveredVocabTopicTitles, getRetentionCheckStatus, getUnstudiedCoveredItems, isAssessmentUnlocked,
		isKnownAssessmentId, loadTranscript, recordAssessmentAttempt, toLetterGrade,
		type AssessmentAttempt, type AssessmentDef, type AssessmentProgressSummary, type ExamQuestion,
		type TranscriptState
	} from '$lib/assessments';
	import { FLUENCY_PATH, resolveItemDisplay } from '$lib/data/path';
	import { KANJI_GROUPS } from '$lib/data/kanji';
	import { n4TopicUnits, n5TopicUnits } from '$lib/data/vocab';
	import { createDefaultConversationState, loadConversationState, type ConversationState } from '$lib/conversations';
	import { createDefaultState as createDefaultSocraticState, loadSocraticState, type SocraticState } from '$lib/socratic';
	import { createDefaultPathProgress, getUnlockedKanjiSet, loadPathProgress, markUnitLessonsRead, type PathProgress } from '$lib/pathStore';
	import { loadMasteryMap, loadMistakeLog, logMistake, recordAttempt, type MasteryMap, type MistakeEntry } from '$lib/masteryStore';
	import { computeLearnerKnowledgeProfile } from '$lib/learnerProfile';
	import { speakJapanese } from '$lib/audio';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import { streamExamExaminer } from '$lib/tutorClient';
	import { acceptKanaRomaji, extractMistakesAndTag, formatClock, shuffle, stripStreamingTags } from '$lib/utils';
	import KanaInput from '$lib/components/KanaInput.svelte';
	import LessonList from '$lib/components/LessonList.svelte';
	import ChatFeed, { type FeedMessage } from '$lib/components/ChatFeed.svelte';
	import ChoiceGrid from '$lib/components/ChoiceGrid.svelte';
	import type { InputMode } from '$lib/kanaIme';

	type ExamPhase = 'overview' | 'written' | 'socratic' | 'report';
	interface WrittenResult { item: ExamQuestion; userAnswer: string; correct: boolean; }

	let progress = $state<PathProgress>(createDefaultPathProgress());
	let transcript = $state<TranscriptState>({ attempts: [], bestByAssessment: {} });
	let mastery = $state<MasteryMap>({});
	let mistakeLog = $state<Record<string, MistakeEntry>>({});
	let socraticState = $state<SocraticState>(createDefaultSocraticState());
	let convState = $state<ConversationState>(createDefaultConversationState());
	let phase = $state<ExamPhase>('overview');
	let overviewTab = $state<'syllabus' | 'quizlets'>('syllabus');
	let quizletLane = $state<'vocab-n5' | 'vocab-n4' | 'kanji' | 'units' | 'verbs'>('vocab-n5');

	let activeDef = $state<AssessmentDef>(SYLLABUS_ASSESSMENTS[0]);
	let questions = $state<ExamQuestion[]>([]);
	let qIndex = $state(0);
	let choices = $state<string[]>([]);
	let typedAnswer = $state('');
	let writtenResults = $state<WrittenResult[]>([]);
	let elapsedSec = $state(0);
	let writtenImeMode = $state<InputMode>('en');
	let socraticImeMode = $state<InputMode>('en');
	let inputEl = $state<KanaInput | null>(null);

	let socraticMsgs = $state<FeedMessage[]>([]);
	let socraticInput = $state('');
	let isStreaming = $state(false);
	let streamingText = $state('');
	let chatScrollEl = $state<HTMLDivElement | null>(null);
	let socraticInputEl = $state<KanaInput | null>(null);
	let finalAttempt = $state<AssessmentAttempt | null>(null);
	let reviewFilter = $state<'all' | 'missed'>('all');
	let openGuideId = $state<string | null>(null);

	let timerHandle: ReturnType<typeof setInterval> | null = null;
	let audioTimer: ReturnType<typeof setTimeout> | null = null;
	let examinerAbort: AbortController | null = null;

	const stopTimer = () => { if (timerHandle) { clearInterval(timerHandle); timerHandle = null; } };
	const clearAudio = () => { if (audioTimer) { clearTimeout(audioTimer); audioTimer = null; } };
	const startTimer = () => { stopTimer(); elapsedSec = 0; timerHandle = setInterval(() => { elapsedSec += 1; }, 1000); };

	onDestroy(() => { stopTimer(); clearAudio(); examinerAbort?.abort(); });

	let unlockedKanji = $derived(getUnlockedKanjiSet(progress, mastery));
	let unlockCtx = $derived({ mastery, socratic: socraticState, conversations: convState });
	let courseAvg = $derived(computeCourseAverage(transcript));
	let n5PassedCount = $derived(SYLLABUS_ASSESSMENTS.filter((a) => transcript.bestByAssessment[a.id]?.passed).length);
	let n4PassedCount = $derived(N4_ASSESSMENTS.filter((a) => transcript.bestByAssessment[a.id]?.passed).length);
	let quizletsPassedCount = $derived(
		Object.entries(transcript.bestByAssessment).filter(([id, att]) => id.startsWith('quizlet:') && att.passed).length
	);
	let currentQ = $derived(questions[qIndex] ?? null);

	const kindLabels: Record<AssessmentDef['kind'], string> = {
		quizlet: 'QUIZLET',
		quiz: 'SECTION QUIZ',
		'unit-test': 'QUARTER EXAM',
		midterm: 'MIDTERM',
		final: 'MOCK FINAL'
	};

	const n5Quizlets = n5TopicUnits.map((t) => buildVocabTopicQuizlet(t.id)).filter((q): q is AssessmentDef => Boolean(q));
	const n4Quizlets = n4TopicUnits.map((t) => buildVocabTopicQuizlet(t.id)).filter((q): q is AssessmentDef => Boolean(q));
	const kanjiQuizlets = [
		...KANJI_GROUPS.map((g) => buildKanjiGroupQuizlet('N5', g.id)),
		...KANJI_GROUPS.map((g) => buildKanjiGroupQuizlet('N4', g.id))
	].filter((q): q is AssessmentDef => Boolean(q));
	const unitQuizlets = FLUENCY_PATH.map((u) => buildUnitQuizlet(u.order)).filter((q): q is AssessmentDef => Boolean(q));
	const verbQuizlets = [buildVerbQuizlet('N5'), buildVerbQuizlet('N4')];
	let activeQuizlets = $derived(
		quizletLane === 'vocab-n5' ? n5Quizlets
		: quizletLane === 'vocab-n4' ? n4Quizlets
		: quizletLane === 'kanji' ? kanjiQuizlets
		: quizletLane === 'units' ? unitQuizlets
		: verbQuizlets
	);

	onMount(() => {
		const loadAll = () => {
			progress = loadPathProgress(); transcript = loadTranscript();
			mastery = loadMasteryMap(); mistakeLog = loadMistakeLog();
			socraticState = loadSocraticState(); convState = loadConversationState();
		};
		loadAll();
		const onSync = () => { if (phase === 'overview') loadAll(); };
		window.addEventListener(SYNC_UPDATED_EVENT, onSync);

		const reviewDate = $page.url.searchParams.get('review');
		const startId = $page.url.searchParams.get('id');
		const tabParam = $page.url.searchParams.get('tab');
		if (tabParam === 'quizlets') overviewTab = 'quizlets';
		if (reviewDate) {
			const match = transcript.attempts.find((a) => String(a.date) === reviewDate)
				?? Object.values(transcript.bestByAssessment).find((a) => String(a.date) === reviewDate);
			if (match) openAttemptReview(match);
		} else if (startId && isKnownAssessmentId(startId)) {
			startAssessment(getAssessmentById(startId));
		}
		return () => window.removeEventListener(SYNC_UPDATED_EVENT, onSync);
	});

	function toggleExamGuide(def: AssessmentDef) {
		if (openGuideId === def.id) { openGuideId = null; return; }
		openGuideId = def.id;
		let next = progress;
		for (const g of getCoveredUnitLessons(def)) next = markUnitLessonsRead(next, g.unit.id);
		progress = next;
	}

	function openAttemptReview(att: AssessmentAttempt) {
		stopTimer(); clearAudio(); examinerAbort?.abort();
		activeDef = getAssessmentById(att.assessmentId);
		finalAttempt = att; reviewFilter = 'all'; phase = 'report';
	}

	function startAssessment(def: AssessmentDef) {
		activeDef = def;
		questions = generateExamQuestions(def, mistakeLog);
		qIndex = 0; writtenResults = []; socraticMsgs = []; finalAttempt = null;
		phase = 'written'; startTimer(); prepareQuestion(0);
	}

	function prepareQuestion(idx: number) {
		clearAudio();
		const item = questions[idx];
		if (!item) return;
		typedAnswer = '';
		if (item.audioOnly) {
			const clip = item.audioText;
			audioTimer = setTimeout(() => { if (phase === 'written') speakJapanese(clip); }, 150);
		}
		if (item.kind === 'choice') {
			const pool = (item.distractors ?? []).filter((d) => d !== item.answer);
			choices = shuffle([item.answer, ...shuffle(pool).slice(0, 3)]);
		} else setTimeout(() => inputEl?.focus(), 20);
	}

	function submitWrittenAnswer(answerText: string) {
		if (!currentQ) return;
		const ok = currentQ.kind === 'type'
			? acceptKanaRomaji(answerText, currentQ.answer, currentQ.acceptedAnswers)
			: answerText === currentQ.answer;
		const key = currentQ.category === 'kana' ? `kana:${currentQ.prompt}` : `${currentQ.category}:${currentQ.id}`;
		mastery = recordAttempt(mastery, key, ok);
		if (!ok) {
			const label = currentQ.questionLabel ? `${currentQ.questionLabel}${currentQ.audioText ? ` (${currentQ.audioText})` : ''}` : currentQ.prompt;
			mistakeLog = logMistake(mistakeLog, {
				key, label, expected: currentQ.answer,
				category: currentQ.category === 'grammar' ? 'concept' : currentQ.category,
				wrongInput: answerText, audioText: currentQ.audioText
			});
		}
		writtenResults = [...writtenResults, { item: currentQ, userAnswer: answerText, correct: ok }];
		if (qIndex + 1 < questions.length) { qIndex += 1; prepareQuestion(qIndex); }
		else if (activeDef.hasSocraticSection) { phase = 'socratic'; socraticMsgs = []; finalAttempt = null; void streamExaminer([]); }
		else finalizeExam(null, undefined);
	}

	async function scrollChat() { await tick(); if (chatScrollEl) chatScrollEl.scrollTop = chatScrollEl.scrollHeight; }

	async function sendSocraticAnswer() {
		const text = socraticInput.trim();
		if (!text || isStreaming || finalAttempt) return;
		socraticInput = '';
		const nextHistory: FeedMessage[] = [...socraticMsgs, { id: crypto.randomUUID(), role: 'user', content: text }];
		socraticMsgs = nextHistory;
		await scrollChat();
		await streamExaminer(nextHistory);
	}

	async function streamExaminer(history: FeedMessage[]) {
		examinerAbort?.abort();
		const ctrl = new AbortController();
		examinerAbort = ctrl;
		const targetId = activeDef.id;
		isStreaming = true; streamingText = '';

		try {
			const writtenMissed = writtenResults.filter((r) => !r.correct).map((r) => ({
				prompt: r.item.questionLabel ? `${r.item.questionLabel} (${r.item.audioText || r.item.prompt})` : r.item.prompt,
				answer: r.item.answer, wrongInput: r.userAnswer
			}));
			const isEarly = !isAssessmentUnlocked(activeDef, progress, transcript, unlockCtx);
			const learnerProfile = computeLearnerKnowledgeProfile(progress, mastery, {
				includeUnitOrder: isEarly ? activeDef.unlockAfterUnitOrder : undefined,
				maxUnitOrder: activeDef.unlockAfterUnitOrder,
				assumePrerequisitesForInclude: isEarly
			});

			const full = await streamExamExaminer({
				assessmentId: targetId, messages: history.map((m) => ({ role: m.role, content: m.content })),
				writtenMissed, unlockedKanji: [...unlockedKanji], learnerProfile
			}, (txt) => { streamingText = stripStreamingTags(txt, ['exam_grade', 'mistake']); void scrollChat(); }, ctrl.signal);

			if (ctrl.signal.aborted || activeDef.id !== targetId || phase !== 'socratic') return;
			const { clean, data: grade, mistakes } = extractMistakesAndTag<{ score?: number; critique?: string }>(full, 'exam_grade');
			for (const m of mistakes) {
				mistakeLog = logMistake(mistakeLog, { key: `concept:${m.label.toLowerCase()}`, label: m.label, expected: m.expected, category: 'concept', wrongInput: m.wrongInput });
			}
			const content = clean || grade?.critique || '';
			if (content) socraticMsgs = [...socraticMsgs, { id: crypto.randomUUID(), role: 'assistant', content }];
			if (typeof grade?.score === 'number') {
				finalizeExam(Math.max(0, Math.min(100, Math.round(grade.score))), grade.critique?.trim() ?? '', false);
			}
		} catch {
			if (!ctrl.signal.aborted) {
				socraticMsgs = [...socraticMsgs, { id: crypto.randomUUID(), role: 'assistant', content: 'Oral defense unavailable — graded on Section I written score.' }];
				finalizeExam(null, 'Oral defense unavailable — graded on Section I written score.', false);
			}
		} finally {
			if (examinerAbort === ctrl) { isStreaming = false; streamingText = ''; await scrollChat(); if (!finalAttempt) socraticInputEl?.focus(); }
		}
	}

	function finalizeExam(socraticPercent: number | null, critique?: string, openReport = true) {
		stopTimer();
		const writtenCorrect = writtenResults.filter((r) => r.correct).length;
		const writtenTotal = Math.max(1, writtenResults.length);
		const writtenPercent = Math.round((writtenCorrect / writtenTotal) * 100);
		const finalPercent = socraticPercent !== null ? Math.round(writtenPercent * 0.5 + socraticPercent * 0.5) : writtenPercent;
		const attempt: AssessmentAttempt = {
			assessmentId: activeDef.id, date: Date.now(), writtenCorrect, writtenTotal, writtenPercent, socraticPercent,
			finalPercent, letterGrade: toLetterGrade(finalPercent), passed: finalPercent >= activeDef.passPercent,
			examinerNote: critique, elapsedSec,
			writtenItems: writtenResults.map((r) => ({
				prompt: r.item.prompt, answer: r.item.answer, userAnswer: r.userAnswer, correct: r.correct,
				audioText: r.item.audioText, questionLabel: r.item.questionLabel, passage: r.item.passage, audioOnly: r.item.audioOnly
			})),
			socraticTranscript: socraticMsgs.map((m) => ({ role: m.role, content: m.content }))
		};
		transcript = recordAssessmentAttempt(transcript, attempt);
		finalAttempt = attempt; reviewFilter = 'all';
		if (openReport) phase = 'report';
	}

	function handleWrittenKey(e: KeyboardEvent) {
		if (phase !== 'written' || !currentQ || currentQ.kind !== 'choice' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
		const idx = Number(e.key) - 1;
		if (idx >= 0 && idx < choices.length) { e.preventDefault(); submitWrittenAnswer(choices[idx]); }
	}
</script>

<svelte:window onkeydown={handleWrittenKey} />

{#snippet readinessPanel(prog: AssessmentProgressSummary, passed: boolean)}
	<div class="readiness-box" class:readiness-unlocked={prog.unlocked} class:readiness-passed={passed}>
		<div class="readiness-top">
			<span class="mono" style="font-size:0.78rem;font-weight:700">
				{#if prog.unlocked}
					Unlocked · Readiness {prog.overallPct}% ({prog.metCount}/{prog.totalCount} targets met)
				{:else}
					Unlock Progress · {prog.overallPct}% ({prog.metCount}/{prog.totalCount} targets met)
				{/if}
			</span>
			<span class="mono rec-meta">{prog.overallPct}%</span>
		</div>
		<div class="progress-bar mini"><div class="progress-fill" class:fill-ok={prog.unlocked} style={`width: ${prog.overallPct}%`}></div></div>
		<div class="req-list">
			{#each prog.requirements as req (req.id)}
				<div class="req-row" class:req-met={req.met}>
					<span class="req-icon mono" class:ok-c={req.met}>{req.met ? '✓' : '○'}</span>
					<div class="req-info">
						<div class="req-head-line">
							<strong>{req.label}</strong>
							{#if req.requiredForUnlock && !req.met}<span class="badge badge-primary" style="font-size:0.65rem;padding:0.08rem 0.38rem">REQUIRED TO UNLOCK</span>{/if}
							<span class="mono rec-meta">{req.done}/{req.total} ({req.pct}%)</span>
						</div>
						<span class="rec-meta">{req.detail}</span>
						<div class="progress-bar micro"><div class="progress-fill" class:fill-ok={req.met} style={`width: ${req.pct}%`}></div></div>
					</div>
					{#if !req.met}
						<a href={`${base}${req.href}`} class="btn btn-ghost btn-xs">{req.actionLabel}</a>
					{/if}
				</div>
			{/each}
		</div>
	</div>
{/snippet}

{#if phase === 'overview'}
	<header class="page-head">
		<div>
			<h1>Quizzes, Quizlets & Exams <span class="sub-jp">小テスト・試験</span></h1>
			<p class="page-desc">3-tier retention system: fast Quizlets right after learning a topic, Section Quizzes after each block, and cumulative Quarter Exams, Midterms & Mock Finals with automatic spiral review.</p>
		</div>
		<a href={`${base}/tutor`} class="btn">Open Conversations & Tutor →</a>
	</header>

	<div class="stat-grid cols-4">
		<div class="stat-card card"><span class="stat-label">Course Average</span><strong>{courseAvg !== null ? `${courseAvg}% (${toLetterGrade(courseAvg)})` : '—'}</strong></div>
		<div class="stat-card card"><span class="stat-label">N5 Checkpoints</span><strong>{n5PassedCount} / {SYLLABUS_ASSESSMENTS.length}</strong></div>
		<div class="stat-card card"><span class="stat-label">N4 Checkpoints</span><strong>{n4PassedCount} / {N4_ASSESSMENTS.length}</strong></div>
		<div class="stat-card card"><span class="stat-label">Quizlets Passed</span><strong>{quizletsPassedCount}</strong></div>
	</div>

	<div class="chip-row" style="margin-bottom:1.1rem">
		<button type="button" class="btn" class:btn-primary={overviewTab === 'syllabus'} class:btn-ghost={overviewTab !== 'syllabus'} onclick={() => (overviewTab = 'syllabus')}>
			Syllabus & Quarter Exams ({ALL_ASSESSMENTS.length})
		</button>
		<button type="button" class="btn" class:btn-primary={overviewTab === 'quizlets'} class:btn-ghost={overviewTab !== 'quizlets'} onclick={() => (overviewTab = 'quizlets')}>
			Post-Lesson Quizlets (Vocab · Kanji · Units · Verbs)
		</button>
	</div>

	{#if overviewTab === 'syllabus'}
	<section class="syllabus-list">
		<div class="panel-head" style="margin-top:0.2rem">
			<div>
				<span class="badge badge-primary">STAGE 1 · JLPT N5 SYLLABUS (QUARTERS 1–4)</span>
				<h2 style="font-size:1.18rem;margin-top:0.2rem">N5 Section Quizzes, Quarter Exams, Midterm & Final <span class="sub-jp">N5 試験日程</span></h2>
			</div>
			<a href={`${base}/`} class="btn btn-ghost btn-sm">Open N5 Roadmap →</a>
		</div>
		{#each SYLLABUS_ASSESSMENTS as def (def.id)}
			{@const prog = getAssessmentProgress(def, progress, transcript, unlockCtx)}
			{@const unlocked = prog.unlocked}
			{@const best = transcript.bestByAssessment[def.id]}
			{@const retention = getRetentionCheckStatus(def, transcript, mistakeLog)}
			{@const isDue = unlocked && !best?.passed}
			{@const unstudied = unlocked ? getUnstudiedCoveredItems(def, progress).length : 0}
			{@const groups = getCoveredUnitLessons(def)}
			{@const vocabTopics = getCoveredVocabTopicTitles(def)}
			{@const unread = groups.filter((g) => !progress.lessonsRead[g.unit.id] && (progress.unitMastery[g.unit.id] ?? 0) < 4).length}
			{@const totalLessons = groups.reduce((s, g) => s + g.lessons.length, 0)}
			<article id={def.id} class="panel card exam-row" class:due={isDue} class:passed={best?.passed}>
				<div class="panel-head">
					<div>
						<div class="chip-row" style="margin-bottom:0.35rem">
							<span class="badge" class:badge-primary={def.kind !== 'quiz'}>{def.tierLabel}</span>
							<span class="rec-meta">After Unit {def.unlockAfterUnitOrder} · {def.questionCount} Qs{def.hasSocraticSection ? ` + ${def.socraticQuestionCount} Oral` : ''} · Pass {def.passPercent}% · {Math.round(def.spiralRatio * 100)}% spiral</span>
							{#if isDue}<span class="badge badge-primary">Due Now</span>
							{:else if best?.passed && retention.due}<span class="badge badge-warn">Retention Check ({retention.daysSince}d ago)</span>
							{:else if best?.passed}<span class="badge badge-success">Passed · {best.letterGrade} ({best.finalPercent}%)</span>
							{:else if best}<span class="badge badge-primary">Failed · {best.finalPercent}% (Retake)</span>{/if}
						</div>
						<h2 class="exam-title">{def.title} <span class="sub-jp">{def.jp}</span></h2>
						<p class="panel-sub" style="max-width:68ch">{def.description}</p>
						{#if vocabTopics.length}
							<p class="mono rec-meta" style="margin-top:0.25rem">Vocab Topics ({vocabTopics.length}): {vocabTopics.slice(0, 5).join(' · ')}{vocabTopics.length > 5 ? ` + ${vocabTopics.length - 5} more` : ''}</p>
						{/if}
						{#if retention.due}
							<p class="rec-meta" style="margin-top:0.25rem;color:var(--warn, #b45309);font-weight:500">{retention.reason}</p>
						{/if}
						{#if unread > 0 || unstudied > 0}
							<p class="bad-c" style="font-size:0.83rem;margin-top:0.35rem;font-weight:500">
								{#if unread > 0}<strong>{unread} covered unit{unread === 1 ? '' : 's'}</strong> ({totalLessons} lessons) haven’t had their concept notes reviewed yet{#if unstudied > 0} · {/if}{/if}
								{#if unstudied > 0}{unstudied} new item{unstudied === 1 ? '' : 's'} haven’t been drilled yet — <a href={`${base}/`} style="text-decoration:underline">drill them on the Path first</a>{/if}
							</p>
						{/if}
					</div>
					<div class="head-actions">
						<button type="button" class="btn btn-ghost btn-sm" onclick={() => toggleExamGuide(def)}>{openGuideId === def.id ? 'Hide Study Guide' : 'Study Guide'}</button>
						{#if best}<button type="button" class="btn btn-ghost btn-sm" onclick={() => openAttemptReview(best)}>Review</button>{/if}
						<button type="button" class="btn" class:btn-primary={isDue || retention.due} onclick={() => startAssessment(def)}>
							{best?.passed ? (retention.due ? 'Retention Check →' : 'Retake') : unlocked ? `Start ${def.kind === 'quiz' ? 'Quiz' : 'Exam'} →` : 'Challenge Early'}
						</button>
					</div>
				</div>

				{@render readinessPanel(prog, Boolean(best?.passed))}

				{#if openGuideId === def.id}
					<div class="guide-drawer">
						<div><strong>What’s on This {kindLabels[def.kind]} (Exact Syllabus + Spiral Review)</strong><p class="rec-meta">Covers these units, Vocab Topic Units, and {Math.round(def.spiralRatio * 100)}% spiral review from earlier material + repeat mistakes.</p></div>
						{#if vocabTopics.length}
							<div class="guide-unit">
								<strong style="font-size:0.9rem">Covered N5 Vocab Topic Units</strong>
								<p class="rec-meta" style="margin-top:0.2rem">{vocabTopics.join(' · ')}</p>
							</div>
						{/if}
						{#each groups as g}
							{@const done = (progress.unitMastery[g.unit.id] ?? 0) >= 4}
							<div class="guide-unit">
								<div class="chip-row" style="margin-bottom:0.45rem">
									<span class="mono bad-c" style="font-size:0.75rem;font-weight:700">Unit {g.unit.order}</span>
									<strong>{g.unit.title}</strong>
									<span class="badge" class:badge-success={done}>{done ? 'Mastered ✓' : 'In Progress'}</span>
									{#if !done}<a href={`${base}/?unit=${g.unit.order}`} class="btn btn-ghost btn-xs">Drill Unit →</a>{/if}
								</div>
								<LessonList lessons={g.lessons} compact {unlockedKanji} />
							</div>
						{/each}
					</div>
				{/if}
			</article>
		{/each}
	</section>

	<section class="syllabus-list">
		<div class="panel-head" style="margin-top:0.4rem">
			<div>
				<span class="badge badge-indigo">STAGE 2 · JLPT N4 SYLLABUS (QUARTERS 1–3)</span>
				<h2 style="font-size:1.18rem;margin-top:0.2rem">JLPT N4 Section Quizzes, Midterm & Mock Final <span class="sub-jp">N4 試験日程</span></h2>
			</div>
			<a href={`${base}/?track=N4`} class="btn btn-ghost btn-sm">Open N4 Roadmap →</a>
		</div>
		{#each N4_ASSESSMENTS as def (def.id)}
			{@const prog = getAssessmentProgress(def, progress, transcript, unlockCtx)}
			{@const unlocked = prog.unlocked}
			{@const best = transcript.bestByAssessment[def.id]}
			{@const retention = getRetentionCheckStatus(def, transcript, mistakeLog)}
			{@const isDue = unlocked && !best?.passed}
			{@const n4Topics = getCoveredN4Topics(def)}
			{@const n4VocabTopics = getCoveredVocabTopicTitles(def)}
			<article id={def.id} class="panel card exam-row" class:due={isDue} class:passed={best?.passed}>
				<div class="panel-head">
					<div>
						<div class="chip-row" style="margin-bottom:0.35rem">
							<span class="badge badge-indigo">{def.tierLabel}</span>
							<span class="rec-meta">{def.questionCount} Qs{def.hasSocraticSection ? ` + ${def.socraticQuestionCount} Oral` : ''} · Pass {def.passPercent}% · {Math.round(def.spiralRatio * 100)}% spiral</span>
							{#if isDue}<span class="badge badge-primary">Due Now</span>
							{:else if best?.passed && retention.due}<span class="badge badge-warn">Retention Check ({retention.daysSince}d ago)</span>
							{:else if best?.passed}<span class="badge badge-success">Passed · {best.letterGrade} ({best.finalPercent}%)</span>
							{:else if best}<span class="badge badge-primary">Failed · {best.finalPercent}% (Retake)</span>{/if}
						</div>
						<h2 class="exam-title">{def.title} <span class="sub-jp">{def.jp}</span></h2>
						<p class="panel-sub" style="max-width:68ch">{def.description}</p>
						{#if n4VocabTopics.length}
							<p class="mono rec-meta" style="margin-top:0.25rem">N4 Vocab Topics ({n4VocabTopics.length}): {n4VocabTopics.slice(0, 5).join(' · ')}{n4VocabTopics.length > 5 ? ` + ${n4VocabTopics.length - 5} more` : ''}</p>
						{/if}
					</div>
					<div class="head-actions">
						<button type="button" class="btn btn-ghost btn-sm" onclick={() => toggleExamGuide(def)}>{openGuideId === def.id ? 'Hide Study Guide' : 'Study Guide'}</button>
						{#if best}<button type="button" class="btn btn-ghost btn-sm" onclick={() => openAttemptReview(best)}>Review</button>{/if}
						<button type="button" class="btn" class:btn-primary={isDue || retention.due} onclick={() => startAssessment(def)}>
							{best?.passed ? (retention.due ? 'Retention Check →' : 'Retake') : unlocked ? `Start ${def.kind === 'quiz' ? 'N4 Quiz' : 'N4 Exam'} →` : 'Challenge Early'}
						</button>
					</div>
				</div>

				{@render readinessPanel(prog, Boolean(best?.passed))}

				{#if openGuideId === def.id}
					<div class="guide-drawer">
						<div><strong>N4 Study Guide ({def.tierLabel})</strong><p class="rec-meta">Covers these N4 grammar structures, N4 Vocab Topic Units, and scoped N4 Kanji.</p></div>
						{#if n4VocabTopics.length}
							<div class="guide-unit">
								<strong style="font-size:0.9rem">Covered N4 Vocab Topic Units</strong>
								<p class="rec-meta" style="margin-top:0.2rem">{n4VocabTopics.join(' · ')}</p>
							</div>
						{/if}
						{#each n4Topics as topic}
							<div class="guide-unit">
								<strong>{topic.title} <span class="sub-jp">{topic.jp}</span></strong>
								<p class="panel-sub" style="margin-top:0.2rem">{topic.summary}</p>
								<div style="margin-top:0.35rem;display:flex;flex-direction:column;gap:0.2rem">
									{#each topic.examples as ex}
										<span class="rec-meta"><strong>{ex.jp}</strong> — {ex.meaning}</span>
									{/each}
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</article>
		{/each}
	</section>
	{:else}
	<section class="panel card" style="margin-bottom:1.4rem">
		<div class="panel-head">
			<div>
				<h2 style="font-size:1.15rem">Post-Lesson Quizlets <span class="sub-jp">単元ミニテスト</span></h2>
				<p class="panel-sub">Take a fast 8–10 question no-hints Quizlet right after finishing any topic, kanji group, path unit, or verb set. Every Quizlet mixes 80% new material + 20% spiral review.</p>
			</div>
		</div>
		<div class="chip-row" style="margin:0.5rem 0 1rem">
			<button type="button" class="btn btn-sm" class:btn-primary={quizletLane === 'vocab-n5'} class:btn-ghost={quizletLane !== 'vocab-n5'} onclick={() => (quizletLane = 'vocab-n5')}>N5 Vocab Topics ({n5Quizlets.length})</button>
			<button type="button" class="btn btn-sm" class:btn-primary={quizletLane === 'vocab-n4'} class:btn-ghost={quizletLane !== 'vocab-n4'} onclick={() => (quizletLane = 'vocab-n4')}>N4 Vocab Topics ({n4Quizlets.length})</button>
			<button type="button" class="btn btn-sm" class:btn-primary={quizletLane === 'kanji'} class:btn-ghost={quizletLane !== 'kanji'} onclick={() => (quizletLane = 'kanji')}>Kanji Groups ({kanjiQuizlets.length})</button>
			<button type="button" class="btn btn-sm" class:btn-primary={quizletLane === 'units'} class:btn-ghost={quizletLane !== 'units'} onclick={() => (quizletLane = 'units')}>Path Units 1–12 ({unitQuizlets.length})</button>
			<button type="button" class="btn btn-sm" class:btn-primary={quizletLane === 'verbs'} class:btn-ghost={quizletLane !== 'verbs'} onclick={() => (quizletLane = 'verbs')}>Verb Conjugation ({verbQuizlets.length})</button>
		</div>

		<div class="quizlet-grid">
			{#each activeQuizlets as q (q.id)}
				{@const best = transcript.bestByAssessment[q.id]}
				{@const retention = getRetentionCheckStatus(q, transcript)}
				{@const qProg = getAssessmentProgress(q, progress, transcript, unlockCtx)}
				{@const qReq = qProg.requirements[0]}
				<div class="quizlet-card" class:passed={best?.passed}>
					<div class="chip-row" style="justify-content:space-between">
						<span class="badge">{q.tierLabel}</span>
						{#if best?.passed && retention.due}<span class="badge badge-warn">Refresh ({retention.daysSince}d)</span>
						{:else if best?.passed}<span class="badge badge-success">{best.letterGrade} · {best.finalPercent}% ✓</span>
						{:else if best}<span class="badge badge-primary">{best.finalPercent}%</span>{/if}
					</div>
					<strong style="font-size:0.95rem">{q.title.replace(/^Quizlet:\s*/, '')}</strong>
					<span class="rec-meta">{q.jp} · {q.questionCount} Qs · 85% pass</span>
					{#if qReq}
						<div style="display:flex;flex-direction:column;gap:0.2rem;margin-top:0.15rem">
							<div style="display:flex;justify-content:space-between;font-size:0.74rem" class="mono rec-meta">
								<span>Lesson progress</span>
								<span>{qReq.done}/{qReq.total} ({qReq.pct}%)</span>
							</div>
							<div class="progress-bar micro"><div class="progress-fill" class:fill-ok={qReq.met} style={`width: ${qReq.pct}%`}></div></div>
						</div>
					{/if}
					<div class="chip-row" style="margin-top:auto;padding-top:0.35rem">
						<button type="button" class="btn btn-sm" class:btn-primary={(qReq?.met && !best?.passed) || retention.due} onclick={() => startAssessment(q)}>
							{best?.passed ? (retention.due ? 'Refresh →' : 'Retake') : 'Start Quizlet →'}
						</button>
						{#if qReq && !qReq.met}<a href={`${base}${qReq.href}`} class="btn btn-ghost btn-sm">{qReq.actionLabel}</a>{/if}
						{#if best}<button type="button" class="btn btn-ghost btn-sm" onclick={() => openAttemptReview(best)}>Review</button>{/if}
					</div>
				</div>
			{/each}
		</div>
	</section>
	{/if}

	{#if transcript.attempts.length}
		<section class="panel card">
			<h3>Academic Transcript</h3>
			<div class="record-table">
				{#each transcript.attempts.slice(0, 15) as att}
					<div class="rec-row">
						<strong style="flex:1;min-width:180px">{getAssessmentById(att.assessmentId).title}</strong>
						<span class="mono rec-meta">{new Date(att.date).toLocaleDateString()}</span>
						<span class="mono rec-meta">Written {att.writtenPercent}%{#if att.socraticPercent !== null} · Oral {att.socraticPercent}%{/if}</span>
						<span class="badge" class:badge-success={att.passed} class:badge-primary={!att.passed}>{att.letterGrade} ({att.finalPercent}%)</span>
						<button type="button" class="btn btn-ghost btn-sm" onclick={() => openAttemptReview(att)}>Review →</button>
					</div>
				{/each}
			</div>
		</section>
	{/if}
{:else if phase === 'written'}
	<div class="session-topbar">
		<button type="button" class="btn btn-ghost btn-sm" onclick={() => { stopTimer(); clearAudio(); phase = 'overview'; }}>← Abandon Exam</button>
		<strong>{activeDef.title} · Section I (Written)</strong>
		<span class="mono timer-pill">{formatClock(elapsedSec)}</span>
	</div>

	<section class="drill-card card">
		{#if currentQ}
			{@const disp = resolveItemDisplay(currentQ, unlockedKanji, progress.showKanjiPeek)}
			<div class="drill-head">
				<div class="chip-row">
					<span class="badge badge-indigo">Question {qIndex + 1} of {questions.length}</span>
					{#if currentQ.isSpiralReview}<span class="badge badge-warn">Spiral Retention</span>{/if}
				</div>
				<span class="mono rec-meta">Graded · No hints</span>
			</div>
			<div class="progress-bar"><div class="progress-fill" style={`width: ${(qIndex / questions.length) * 100}%`}></div></div>
			<div class="drill-body">
				{#if currentQ.audioOnly}
					<span class="badge badge-primary">Listening Comprehension (Audio Only)</span>
					<button type="button" class="btn btn-primary btn-lg" onclick={() => speakJapanese(currentQ?.audioText ?? '')}>🔊 Play Audio Clip</button>
					{#if currentQ.questionLabel}<p class="q-label">{currentQ.questionLabel}</p>{/if}
				{:else if currentQ.passage}
					<span class="badge badge-indigo">Reading Comprehension</span>
					<div class="passage-box">{currentQ.passage}</div>
					{#if currentQ.questionLabel}<p class="q-label">{currentQ.questionLabel}</p>{/if}
				{:else}
					{#if currentQ.category === 'grammar'}<span class="badge badge-indigo">Concept & Grammar</span>{/if}
					<div class="drill-prompt" class:prompt-concept={currentQ.category === 'grammar'}>{disp.primary}</div>
					{#if currentQ.subprompt && currentQ.category === 'grammar'}<p class="drill-sub">{currentQ.subprompt}</p>{/if}
					{#if currentQ.audioText}<button type="button" class="btn btn-ghost btn-sm" onclick={() => speakJapanese(currentQ?.audioText ?? '')}>🔊 Listen</button>{/if}
				{/if}
			</div>
			{#if currentQ.kind === 'type'}
				<form class="type-form" onsubmit={(e) => { e.preventDefault(); if (typedAnswer.trim()) submitWrittenAnswer(typedAnswer); }}>
					<KanaInput bind:this={inputEl} bind:value={typedAnswer} bind:mode={writtenImeMode} placeholder="Type your answer + Enter…" />
					<button type="submit" class="btn btn-primary" disabled={!typedAnswer.trim()}>Submit</button>
				</form>
			{:else}
				<ChoiceGrid options={choices} onSelect={submitWrittenAnswer} />
			{/if}
		{/if}
	</section>
{:else if phase === 'socratic'}
	<div class="session-topbar">
		<strong>{activeDef.title} · Section II (Graded Oral/Socratic Defense)</strong>
		<span class="mono timer-pill">{formatClock(elapsedSec)}</span>
	</div>
	<section class="oral-card card">
		<ChatFeed bind:container={chatScrollEl} messages={socraticMsgs} assistantLabel="Examiner" {isStreaming} {streamingText} thinkingText="Preparing exam question…" showListen={false} />
		{#if finalAttempt}
			<div class="fb-banner" class:ok={finalAttempt.passed} style="margin:0.85rem 1rem;border-radius:var(--radius-sm)">
				<div>
					<div class="chip-row">
						<span class="badge" class:badge-success={finalAttempt.passed} class:badge-primary={!finalAttempt.passed}>{finalAttempt.passed ? 'PASSED' : 'FAILED'} · {finalAttempt.letterGrade} ({finalAttempt.finalPercent}%)</span>
						{#if finalAttempt.socraticPercent !== null}<span class="mono rec-meta">Oral {finalAttempt.socraticPercent}% · Written {finalAttempt.writtenPercent}%</span>{/if}
					</div>
					<p class="panel-sub">Oral defense complete. Take your time reading the examiner’s final response above, then open your score report.</p>
				</div>
				<button type="button" class="btn btn-primary" onclick={() => { phase = 'report'; window.scrollTo({ top: 0, behavior: 'smooth' }); }}>View Score Report →</button>
			</div>
		{:else}
			<form class="chat-composer" onsubmit={(e) => { e.preventDefault(); sendSocraticAnswer(); }}>
				<KanaInput bind:this={socraticInputEl} bind:value={socraticInput} bind:mode={socraticImeMode} multiline rows={2} onsubmit={sendSocraticAnswer} placeholder="Enter your exam answer (Enter to submit)…" disabled={isStreaming} />
				<button type="submit" class="btn btn-primary" disabled={isStreaming || !socraticInput.trim()}>Submit Answer</button>
			</form>
		{/if}
	</section>
{:else if phase === 'report' && finalAttempt}
	{@const allWritten = finalAttempt.writtenItems ?? []}
	{@const missedWritten = allWritten.filter((r) => !r.correct)}
	{@const displayed = reviewFilter === 'missed' ? missedWritten : allWritten}
	{@const oralLog = finalAttempt.socraticTranscript ?? []}
	<section class="panel card" style="max-width:860px;margin:0 auto">
		<div class="panel-head">
			<div>
				<span class="badge" class:badge-success={finalAttempt.passed} class:badge-primary={!finalAttempt.passed}>
					{finalAttempt.passed ? `PASSED (Required ${activeDef.passPercent}%)` : `FAILED — Retake Required (${activeDef.passPercent}% to pass)`}
				</span>
				<h1 style="font-size:1.55rem;margin-top:0.35rem">{activeDef.title}</h1>
				<p class="rec-meta mono">{new Date(finalAttempt.date).toLocaleString()}</p>
			</div>
			<div class="grade-seal" class:pass={finalAttempt.passed}>
				<strong>{finalAttempt.letterGrade}</strong>
				<span class="mono">{finalAttempt.finalPercent}%</span>
			</div>
		</div>

		<div class="stat-grid cols-3" style="margin-bottom:0">
			<div class="stat-card card"><span class="stat-label">Section I (Written)</span><strong>{finalAttempt.writtenCorrect}/{finalAttempt.writtenTotal} ({finalAttempt.writtenPercent}%)</strong></div>
			{#if finalAttempt.socraticPercent !== null}<div class="stat-card card"><span class="stat-label">Section II (Socratic Defense)</span><strong>{finalAttempt.socraticPercent}%</strong></div>{/if}
			{#if finalAttempt.elapsedSec !== undefined}<div class="stat-card card"><span class="stat-label">Time</span><strong class="mono">{formatClock(finalAttempt.elapsedSec)}</strong></div>{/if}
		</div>

		{#if finalAttempt.examinerNote}
			<div class="lesson-watchout"><strong>Examiner Critique:</strong> {finalAttempt.examinerNote}</div>
		{/if}

		{#if allWritten.length}
			<div class="panel-head">
				<h3>Section I (Written) Review</h3>
				<div class="chip-row">
					<button type="button" class="btn btn-sm" class:btn-primary={reviewFilter === 'all'} class:btn-ghost={reviewFilter !== 'all'} onclick={() => (reviewFilter = 'all')}>All ({allWritten.length})</button>
					<button type="button" class="btn btn-sm" class:btn-primary={reviewFilter === 'missed'} class:btn-ghost={reviewFilter !== 'missed'} onclick={() => (reviewFilter = 'missed')}>Missed ({missedWritten.length})</button>
				</div>
			</div>
			{#if !displayed.length}
				<p class="panel-sub">Perfect Section I — zero missed questions.</p>
			{:else}
				<div class="record-table">
					{#each displayed as r}
						<div class="rec-row" class:chronic-row={!r.correct}>
							<div class="chip-row" style="flex:1;min-width:220px">
								<strong class="mono" class:ok-c={r.correct} class:bad-c={!r.correct}>{r.correct ? '✓' : '✗'}</strong>
								{#if r.audioText}<button type="button" class="mini-audio" onclick={() => speakJapanese(r.audioText ?? '')}>🔊</button>{/if}
								<div class="rec-main">
									{#if r.audioOnly}<strong>Listening: {r.questionLabel ?? r.prompt}</strong>{#if r.audioText}<span class="rec-meta">Audio: {r.audioText}</span>{/if}
									{:else if r.passage}<strong>Reading: {r.questionLabel ?? r.prompt}</strong><span class="rec-meta">{r.passage}</span>
									{:else}<strong>{r.prompt}</strong>{/if}
								</div>
							</div>
							<span class="rec-meta">Correct: <strong class="ok-c">{r.answer}</strong></span>
							<span class="rec-meta">Yours: <code class="inline-code" class:ok-c={r.correct}>{r.userAnswer}</code></span>
						</div>
					{/each}
				</div>
			{/if}
		{:else}
			<p class="panel-sub">Question-by-question review is saved for all exams taken from this point forward.</p>
		{/if}

		{#if oralLog.length}
			<h3>Section II (Oral / Socratic Defense) Transcript</h3>
			<div class="oral-log-box"><ChatFeed messages={oralLog} assistantLabel="Examiner" showListen={false} /></div>
		{/if}

		<div class="head-actions">
			<button type="button" class="btn" class:btn-primary={!finalAttempt.passed} onclick={() => startAssessment(activeDef)}>Retake {activeDef.kind === 'quiz' ? 'Quiz' : 'Exam'}</button>
			<a href={`${base}/`} class="btn" class:btn-primary={finalAttempt.passed}>Return to Path →</a>
			<button type="button" class="btn btn-ghost" onclick={() => (phase = 'overview')}>All Exams & Transcript</button>
		</div>
	</section>
{/if}

<style>
	.syllabus-list { display: flex; flex-direction: column; gap: 0.75rem; margin-bottom: 1.4rem; }
	.exam-row { margin-bottom: 0; }
	.exam-row.due { border-color: var(--primary); background: color-mix(in srgb, var(--primary-soft) 35%, var(--surface)); }
	.exam-row.passed { border-left: 3px solid var(--success); }
	.exam-title { font-size: 1.1rem; }
	.guide-drawer { padding-top: 0.85rem; border-top: 1px solid var(--border); display: flex; flex-direction: column; gap: 0.75rem; }
	.guide-unit { padding: 0.75rem 0.9rem; border-radius: var(--radius-sm); background: var(--surface-alt); border: 1px solid var(--border); }
	.timer-pill { padding: 0.28rem 0.62rem; border-radius: var(--radius-sm); background: var(--surface); border: 1px solid var(--border); font-size: 0.86rem; font-weight: 600; }
	.passage-box { text-align: left; padding: 1rem 1.2rem; border-radius: var(--radius-sm); background: var(--surface-alt); border: 1px solid var(--border-strong); font-size: 1.2rem; line-height: 1.7; width: 100%; }
	.q-label { font-size: 1.05rem; font-weight: 600; margin-top: 0.25rem; }
	.oral-card { max-width: 920px; margin: 0 auto; display: flex; flex-direction: column; height: calc(100vh - 10.5rem); min-height: 500px; overflow: hidden; }
	.grade-seal { width: 4.5rem; height: 4.5rem; border-radius: 50%; border: 2px solid var(--primary); background: var(--primary-soft); color: var(--primary); display: flex; flex-direction: column; align-items: center; justify-content: center; flex-shrink: 0; }
	.grade-seal.pass { border-color: var(--success); background: var(--success-soft); color: var(--success); }
	.grade-seal strong { font-size: 1.45rem; line-height: 1.05; }
	.grade-seal span { font-size: 0.74rem; }
	.oral-log-box { border: 1px solid var(--border); border-radius: var(--radius-sm); max-height: 420px; overflow-y: auto; }
	.quizlet-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 0.7rem; }
	.quizlet-card { display: flex; flex-direction: column; gap: 0.3rem; padding: 0.85rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface-alt); }
	.quizlet-card.passed { border-left: 3px solid var(--success); }
	.readiness-box { margin-top: 0.65rem; padding: 0.72rem 0.88rem; border-radius: var(--radius-sm); background: var(--surface-alt); border: 1px solid var(--border); display: flex; flex-direction: column; gap: 0.45rem; }
	.readiness-box.readiness-unlocked { border-color: color-mix(in srgb, var(--success) 40%, var(--border)); }
	.readiness-top { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; }
	.req-list { display: flex; flex-direction: column; gap: 0.45rem; margin-top: 0.2rem; }
	.req-row { display: flex; align-items: center; gap: 0.6rem; padding: 0.42rem 0.55rem; border-radius: var(--radius-sm); background: var(--surface); border: 1px solid var(--border); }
	.req-row.req-met { opacity: 0.82; }
	.req-icon { font-size: 0.88rem; font-weight: 700; width: 1.1rem; text-align: center; flex-shrink: 0; color: var(--text-muted); }
	.req-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.16rem; }
	.req-head-line { display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap; font-size: 0.84rem; }
	.progress-bar.mini { height: 6px; }
	.progress-bar.micro { height: 4px; margin-top: 0.12rem; }
	.progress-fill.fill-ok { background: var(--success); }
</style>
