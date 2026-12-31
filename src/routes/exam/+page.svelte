<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import { page } from '$app/stores';
	import {
		ALL_ASSESSMENTS, N4_ASSESSMENTS, SYLLABUS_ASSESSMENTS, computeCourseAverage, generateExamQuestions, getAssessmentById,
		getCoveredUnitLessons, getUnstudiedCoveredItems, isAssessmentUnlocked, loadTranscript,
		recordAssessmentAttempt, toLetterGrade, type AssessmentAttempt, type AssessmentDef,
		type ExamQuestion, type TranscriptState
	} from '$lib/assessments';
	import { resolveItemDisplay } from '$lib/data/path';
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
	let phase = $state<ExamPhase>('overview');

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
	let courseAvg = $derived(computeCourseAverage(transcript));
	let passedCount = $derived(SYLLABUS_ASSESSMENTS.filter((a) => transcript.bestByAssessment[a.id]?.passed).length);
	let currentQ = $derived(questions[qIndex] ?? null);

	const kindLabels: Record<AssessmentDef['kind'], string> = { quiz: 'QUIZ', 'unit-test': 'UNIT TEST', midterm: 'MIDTERM', final: 'MOCK FINAL' };

	onMount(() => {
		const loadAll = () => {
			progress = loadPathProgress(); transcript = loadTranscript();
			mastery = loadMasteryMap(); mistakeLog = loadMistakeLog();
		};
		loadAll();
		const onSync = () => { if (phase === 'overview') loadAll(); };
		window.addEventListener(SYNC_UPDATED_EVENT, onSync);

		const reviewDate = $page.url.searchParams.get('review');
		const startId = $page.url.searchParams.get('id');
		if (reviewDate) {
			const match = transcript.attempts.find((a) => String(a.date) === reviewDate)
				?? Object.values(transcript.bestByAssessment).find((a) => String(a.date) === reviewDate);
			if (match) openAttemptReview(match);
		} else if (startId && ALL_ASSESSMENTS.some((a) => a.id === startId)) {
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
			const isEarly = !isAssessmentUnlocked(activeDef, progress, transcript);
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
			if (!ctrl.signal.aborted) finalizeExam(null, 'Oral defense unavailable — graded on Section I written score.');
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

{#if phase === 'overview'}
	<header class="page-head">
		<div>
			<h1>Quizzes & Exams <span class="sub-jp">試験・成績</span></h1>
			<p class="page-desc">Formal graded checkpoints across the 12-unit syllabus. No mid-quiz hints — every missed item is logged for repeat drilling.</p>
		</div>
		<a href={`${base}/tutor`} class="btn">Open 1-on-1 Socratic Tutor →</a>
	</header>

	<div class="stat-grid cols-3">
		<div class="stat-card card"><span class="stat-label">Course Average</span><strong>{courseAvg !== null ? `${courseAvg}% (${toLetterGrade(courseAvg)})` : '—'}</strong></div>
		<div class="stat-card card"><span class="stat-label">Checkpoints Passed</span><strong>{passedCount} / {SYLLABUS_ASSESSMENTS.length}</strong></div>
		<div class="stat-card card"><span class="stat-label">Total Attempts</span><strong>{transcript.attempts.length}</strong></div>
	</div>

	<section class="syllabus-list">
		{#each SYLLABUS_ASSESSMENTS as def (def.id)}
			{@const unlocked = isAssessmentUnlocked(def, progress, transcript)}
			{@const best = transcript.bestByAssessment[def.id]}
			{@const isDue = unlocked && !best?.passed}
			{@const unstudied = unlocked ? getUnstudiedCoveredItems(def, progress).length : 0}
			{@const groups = getCoveredUnitLessons(def)}
			{@const unread = groups.filter((g) => !progress.lessonsRead[g.unit.id] && (progress.unitMastery[g.unit.id] ?? 0) < 4).length}
			{@const totalLessons = groups.reduce((s, g) => s + g.lessons.length, 0)}
			<article class="panel card exam-row" class:due={isDue} class:passed={best?.passed}>
				<div class="panel-head">
					<div>
						<div class="chip-row" style="margin-bottom:0.35rem">
							<span class="badge" class:badge-primary={def.kind !== 'quiz'}>{kindLabels[def.kind]}</span>
							<span class="rec-meta">After Unit {def.unlockAfterUnitOrder} · Pass: {def.passPercent}% · {totalLessons} concept lessons</span>
							{#if isDue}<span class="badge badge-primary">Due Now</span>
							{:else if best?.passed}<span class="badge badge-success">Passed · {best.letterGrade} ({best.finalPercent}%)</span>
							{:else if best}<span class="badge badge-primary">Failed · {best.finalPercent}% (Retake)</span>{/if}
						</div>
						<h2 class="exam-title">{def.title} <span class="sub-jp">{def.jp}</span></h2>
						<p class="panel-sub" style="max-width:64ch">{def.description}</p>
						{#if unread > 0 || unstudied > 0}
							<p class="bad-c" style="font-size:0.83rem;margin-top:0.35rem;font-weight:500">
								{#if unread > 0}<strong>{unread} covered unit{unread === 1 ? '' : 's'}</strong> haven’t had their concept notes reviewed yet{#if unstudied > 0} · {/if}{/if}
								{#if unstudied > 0}{unstudied} new item{unstudied === 1 ? '' : 's'} haven’t been drilled yet — <a href={`${base}/`} style="text-decoration:underline">drill them on the Path first</a>{/if}
							</p>
						{/if}
					</div>
					<div class="head-actions">
						<button type="button" class="btn btn-ghost btn-sm" onclick={() => toggleExamGuide(def)}>{openGuideId === def.id ? 'Hide Study Guide' : 'Study Guide'}</button>
						{#if best}<button type="button" class="btn btn-ghost btn-sm" onclick={() => openAttemptReview(best)}>Review</button>{/if}
						<button type="button" class="btn" class:btn-primary={isDue} onclick={() => startAssessment(def)}>
							{best?.passed ? 'Retake' : unlocked ? `Start ${def.kind === 'quiz' ? 'Quiz' : 'Exam'} →` : 'Challenge Early'}
						</button>
					</div>
				</div>

				{#if openGuideId === def.id}
					<div class="guide-drawer">
						<div><strong>What’s on This {def.kind === 'quiz' ? 'Quiz' : 'Exam'} (Exact Syllabus Boundary)</strong><p class="rec-meta">Every written and Socratic question stays strictly inside these lessons & unit drills.</p></div>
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
				<span class="badge badge-indigo">STAGE 2 · JLPT N4 TRACK</span>
				<h2 style="font-size:1.18rem;margin-top:0.2rem">JLPT N4 Checkpoints <span class="sub-jp">N4 試験</span></h2>
			</div>
			<a href={`${base}/?track=N4`} class="btn btn-ghost btn-sm">Open N4 Roadmap →</a>
		</div>
		{#each N4_ASSESSMENTS as def (def.id)}
			{@const unlocked = isAssessmentUnlocked(def, progress, transcript)}
			{@const best = transcript.bestByAssessment[def.id]}
			{@const isDue = unlocked && !best?.passed}
			<article class="panel card exam-row" class:due={isDue} class:passed={best?.passed}>
				<div class="panel-head">
					<div>
						<div class="chip-row" style="margin-bottom:0.35rem">
							<span class="badge badge-indigo">N4 {kindLabels[def.kind]}</span>
							<span class="rec-meta">Unlocks after JLPT N5 Mock Final · Pass: {def.passPercent}%</span>
							{#if isDue}<span class="badge badge-primary">Due Now</span>
							{:else if best?.passed}<span class="badge badge-success">Passed · {best.letterGrade} ({best.finalPercent}%)</span>
							{:else if best}<span class="badge badge-primary">Failed · {best.finalPercent}% (Retake)</span>{/if}
						</div>
						<h2 class="exam-title">{def.title} <span class="sub-jp">{def.jp}</span></h2>
						<p class="panel-sub" style="max-width:64ch">{def.description}</p>
					</div>
					<div class="head-actions">
						{#if best}<button type="button" class="btn btn-ghost btn-sm" onclick={() => openAttemptReview(best)}>Review</button>{/if}
						<button type="button" class="btn" class:btn-primary={isDue} onclick={() => startAssessment(def)}>
							{best?.passed ? 'Retake' : unlocked ? 'Start N4 Exam →' : 'Challenge Early'}
						</button>
					</div>
				</div>
			</article>
		{/each}
	</section>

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
				<span class="badge badge-indigo">Question {qIndex + 1} of {questions.length}</span>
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
</style>
