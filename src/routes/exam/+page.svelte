<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import { page } from '$app/stores';
	import {
		SYLLABUS_ASSESSMENTS,
		computeCourseAverage,
		generateExamQuestions,
		getAssessmentById,
		getCoveredUnitLessons,
		getUnstudiedCoveredItems,
		isAssessmentUnlocked,
		loadTranscript,
		recordAssessmentAttempt,
		toLetterGrade,
		type AssessmentAttempt,
		type AssessmentDef,
		type ExamQuestion,
		type TranscriptState
	} from '$lib/assessments';
	import { PILLAR_LABELS, resolveItemDisplay, type PathItem } from '$lib/data/path';
	import {
		createDefaultPathProgress,
		getUnlockedKanjiSet,
		loadPathProgress,
		markUnitLessonsRead,
		type PathProgress
	} from '$lib/pathStore';
	import {
		loadMasteryMap,
		loadMistakeLog,
		logMistake,
		recordAttempt,
		type MasteryMap,
		type MistakeEntry
	} from '$lib/masteryStore';
	import { computeLearnerKnowledgeProfile } from '$lib/learnerProfile';
	import { speakJapanese } from '$lib/audio';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import KanaInput from '$lib/components/KanaInput.svelte';
	import type { InputMode } from '$lib/kanaIme';

	type ExamPhase = 'overview' | 'written' | 'socratic' | 'report';

	interface WrittenResult {
		item: ExamQuestion;
		userAnswer: string;
		correct: boolean;
	}

	interface ChatMsg {
		id: string;
		role: 'user' | 'assistant';
		content: string;
	}

	let progress = $state<PathProgress>(createDefaultPathProgress());
	let transcript = $state<TranscriptState>({ attempts: [], bestByAssessment: {} });
	let mastery = $state<MasteryMap>({});
	let mistakeLog = $state<Record<string, MistakeEntry>>({});
	let phase = $state<ExamPhase>('overview');

	// Active exam state
	let activeDef = $state<AssessmentDef>(SYLLABUS_ASSESSMENTS[0]);
	let questions = $state<ExamQuestion[]>([]);
	let qIndex = $state(0);
	let choices = $state<string[]>([]);
	let typedAnswer = $state('');
	let writtenResults = $state<WrittenResult[]>([]);
	let elapsedSec = $state(0);
	let timerHandle: ReturnType<typeof setInterval> | null = null;
	let writtenImeMode = $state<InputMode>('en');
	let socraticImeMode = $state<InputMode>('en');
	let inputEl = $state<KanaInput | null>(null);

	// Socratic Section II state
	let socraticMsgs = $state<ChatMsg[]>([]);
	let socraticInput = $state('');
	let isStreaming = $state(false);
	let streamingText = $state('');
	let chatScrollEl = $state<HTMLDivElement | null>(null);
	let socraticInputEl = $state<KanaInput | null>(null);
	let audioTimer: ReturnType<typeof setTimeout> | null = null;
	let examinerAbort: AbortController | null = null;

	function clearAudioTimer() {
		if (audioTimer) {
			clearTimeout(audioTimer);
			audioTimer = null;
		}
	}

	// Final graded report
	let finalAttempt = $state<AssessmentAttempt | null>(null);
	let reviewFilter = $state<'all' | 'missed'>('all');
	let openGuideId = $state<string | null>(null);

	function toggleExamGuide(def: AssessmentDef) {
		if (openGuideId === def.id) {
			openGuideId = null;
			return;
		}
		openGuideId = def.id;
		let next = progress;
		for (const group of getCoveredUnitLessons(def)) {
			next = markUnitLessonsRead(next, group.unit.id);
		}
		progress = next;
	}

	let unlockedKanji = $derived(getUnlockedKanjiSet(progress));
	let courseAvg = $derived(computeCourseAverage(transcript));
	let passedCount = $derived(
		SYLLABUS_ASSESSMENTS.filter((a) => transcript.bestByAssessment[a.id]?.passed).length
	);
	let currentQ = $derived(questions[qIndex] ?? null);

	onMount(() => {
		progress = loadPathProgress();
		transcript = loadTranscript();
		mastery = loadMasteryMap();
		mistakeLog = loadMistakeLog();

		const onSyncUpdate = () => {
			if (phase === 'overview') {
				progress = loadPathProgress();
				transcript = loadTranscript();
				mastery = loadMasteryMap();
				mistakeLog = loadMistakeLog();
			}
		};
		window.addEventListener(SYNC_UPDATED_EVENT, onSyncUpdate);

		const reviewDate = $page.url.searchParams.get('review');
		if (reviewDate) {
			const match =
				transcript.attempts.find((a) => String(a.date) === reviewDate) ??
				Object.values(transcript.bestByAssessment).find((a) => String(a.date) === reviewDate);
			if (match) {
				openAttemptReview(match);
			}
		} else {
			const startId = $page.url.searchParams.get('id');
			if (startId && SYLLABUS_ASSESSMENTS.some((a) => a.id === startId)) {
				startAssessment(getAssessmentById(startId));
			}
		}

		return () => window.removeEventListener(SYNC_UPDATED_EVENT, onSyncUpdate);
	});

	function openAttemptReview(att: AssessmentAttempt) {
		stopTimer();
		clearAudioTimer();
		examinerAbort?.abort();
		activeDef = getAssessmentById(att.assessmentId);
		finalAttempt = att;
		reviewFilter = 'all';
		phase = 'report';
	}

	onDestroy(() => {
		stopTimer();
		clearAudioTimer();
		examinerAbort?.abort();
	});

	function startTimer() {
		stopTimer();
		elapsedSec = 0;
		timerHandle = setInterval(() => {
			elapsedSec += 1;
		}, 1000);
	}

	function stopTimer() {
		if (timerHandle) {
			clearInterval(timerHandle);
			timerHandle = null;
		}
	}

	function formatTime(sec: number): string {
		const m = Math.floor(sec / 60);
		const s = sec % 60;
		return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
	}

	function shuffle<T>(arr: T[]): T[] {
		const copy = [...arr];
		for (let i = copy.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[copy[i], copy[j]] = [copy[j], copy[i]];
		}
		return copy;
	}

	function startAssessment(def: AssessmentDef) {
		activeDef = def;
		questions = generateExamQuestions(def, mistakeLog);
		qIndex = 0;
		writtenResults = [];
		socraticMsgs = [];
		finalAttempt = null;
		phase = 'written';
		startTimer();
		prepareQuestion(0);
	}

	function prepareQuestion(idx: number) {
		clearAudioTimer();
		const item = questions[idx];
		if (!item) return;
		typedAnswer = '';
		if (item.audioOnly) {
			const clip = item.audioText;
			audioTimer = setTimeout(() => {
				if (phase === 'written') speakJapanese(clip);
			}, 150);
		}
		if (item.kind === 'choice') {
			const pool = (item.distractors ?? []).filter((d) => d !== item.answer);
			choices = shuffle([item.answer, ...shuffle(pool).slice(0, 3)]);
		} else {
			setTimeout(() => inputEl?.focus(), 20);
		}
	}

	function checkTypedOk(raw: string, item: PathItem): boolean {
		const clean = raw.trim().toLowerCase();
		const extra: Record<string, string[]> = {
			shi: ['si'],
			chi: ['ti'],
			tsu: ['tu'],
			fu: ['hu'],
			wo: ['o'],
			ji: ['zi', 'di'],
			zu: ['du']
		};
		const valid = [...item.acceptedAnswers, ...(extra[item.answer] ?? [])];
		return valid.some((a) => a.toLowerCase() === clean);
	}

	function submitWrittenAnswer(answerText: string) {
		if (!currentQ) return;
		const ok =
			currentQ.kind === 'type'
				? checkTypedOk(answerText, currentQ)
				: answerText === currentQ.answer;

		const key =
			currentQ.category === 'kana' ? `kana:${currentQ.prompt}` : `${currentQ.category}:${currentQ.id}`;
		mastery = recordAttempt(mastery, key, ok);
		if (!ok) {
			const readableLabel = currentQ.questionLabel
				? `${currentQ.questionLabel}${currentQ.audioText ? ` (${currentQ.audioText})` : ''}`
				: currentQ.prompt;
			mistakeLog = logMistake(mistakeLog, {
				key,
				label: readableLabel,
				expected: currentQ.answer,
				category: currentQ.category === 'grammar' ? 'concept' : currentQ.category,
				wrongInput: answerText,
				audioText: currentQ.audioText
			});
		}

		writtenResults = [...writtenResults, { item: currentQ, userAnswer: answerText, correct: ok }];

		if (qIndex + 1 < questions.length) {
			qIndex += 1;
			prepareQuestion(qIndex);
		} else if (activeDef.hasSocraticSection) {
			enterSocraticSection();
		} else {
			finalizeExam(null, undefined);
		}
	}

	async function enterSocraticSection() {
		phase = 'socratic';
		socraticMsgs = [];
		finalAttempt = null;
		await streamExaminer([]);
	}

	async function scrollChat() {
		await tick();
		if (chatScrollEl) chatScrollEl.scrollTop = chatScrollEl.scrollHeight;
	}

	function parseExaminerOutput(raw: string): {
		clean: string;
		grade: { score: number; critique: string } | null;
		mistakes: { label: string; expected: string; wrongInput: string }[];
	} {
		let grade: { score: number; critique: string } | null = null;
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
			.replace(/<exam_grade>([\s\S]*?)<\/exam_grade>/g, (_, jsonStr: string) => {
				try {
					const p = JSON.parse(jsonStr.trim());
					if (typeof p.score === 'number') {
						grade = {
							score: Math.max(0, Math.min(100, Math.round(p.score))),
							critique: typeof p.critique === 'string' ? p.critique.trim() : ''
						};
					}
				} catch {
					// ignore
				}
				return '';
			})
			.trim();

		return { clean, grade, mistakes };
	}

	async function sendSocraticAnswer() {
		const text = socraticInput.trim();
		if (!text || isStreaming || finalAttempt) return;
		socraticInput = '';
		const nextHistory: ChatMsg[] = [
			...socraticMsgs,
			{ id: crypto.randomUUID(), role: 'user', content: text }
		];
		socraticMsgs = nextHistory;
		await scrollChat();
		await streamExaminer(nextHistory);
	}

	async function streamExaminer(history: ChatMsg[]) {
		examinerAbort?.abort();
		const controller = new AbortController();
		examinerAbort = controller;
		const targetAssessmentId = activeDef.id;

		isStreaming = true;
		streamingText = '';

		try {
			const writtenMissed = writtenResults
				.filter((r) => !r.correct)
				.map((r) => ({
					prompt: r.item.questionLabel
						? `${r.item.questionLabel} (${r.item.audioText || r.item.prompt})`
						: r.item.prompt,
					answer: r.item.answer,
					wrongInput: r.userAnswer
				}));

			const isChallengeEarly = !isAssessmentUnlocked(activeDef, progress);
			// Formal exams follow official Path syllabus + actual studied progress (not /tutor custom overrides)
			const learnerProfile = computeLearnerKnowledgeProfile(progress, mastery, {
				includeUnitOrder: isChallengeEarly ? activeDef.unlockAfterUnitOrder : undefined,
				maxUnitOrder: activeDef.unlockAfterUnitOrder,
				assumePrerequisitesForInclude: isChallengeEarly
			});

			const res = await fetch(`${base}/api/exam`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				signal: controller.signal,
				body: JSON.stringify({
					assessmentId: targetAssessmentId,
					messages: history.map((m) => ({ role: m.role, content: m.content })),
					writtenMissed,
					unlockedKanji: [...unlockedKanji],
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
					.replace(/<(?:exam_grade|mistake)>[\s\S]*?<\/(?:exam_grade|mistake)>/g, '')
					.replace(/<(?:exam_grade|mistake)>[\s\S]*$/g, '')
					.trim();
				await scrollChat();
			}

			if (controller.signal.aborted || activeDef.id !== targetAssessmentId || phase !== 'socratic') return;

			const { clean, grade, mistakes } = parseExaminerOutput(full);
			for (const m of mistakes) {
				mistakeLog = logMistake(mistakeLog, {
					key: `concept:${m.label.toLowerCase()}`,
					label: m.label,
					expected: m.expected,
					category: 'concept',
					wrongInput: m.wrongInput
				});
			}

			const finalContent = clean || grade?.critique || '';
			if (finalContent) {
				socraticMsgs = [
					...socraticMsgs,
					{ id: crypto.randomUUID(), role: 'assistant', content: finalContent }
				];
			}

			if (grade) {
				finalizeExam(grade.score, grade.critique, false);
			}
		} catch {
			if (controller.signal.aborted) return;
			// Fallback: grade purely on Section I written score if AI examiner is unreachable
			finalizeExam(null, 'Oral defense unavailable — graded on Section I written score.');
		} finally {
			if (examinerAbort === controller) {
				isStreaming = false;
				streamingText = '';
				await scrollChat();
				if (!finalAttempt) {
					socraticInputEl?.focus();
				}
			}
		}
	}

	function finalizeExam(socraticPercent: number | null, critique?: string, openReport = true) {
		stopTimer();
		const writtenCorrect = writtenResults.filter((r) => r.correct).length;
		const writtenTotal = Math.max(1, writtenResults.length);
		const writtenPercent = Math.round((writtenCorrect / writtenTotal) * 100);
		const finalPercent =
			socraticPercent !== null
				? Math.round(writtenPercent * 0.5 + socraticPercent * 0.5)
				: writtenPercent;
		const passed = finalPercent >= activeDef.passPercent;

		const attempt: AssessmentAttempt = {
			assessmentId: activeDef.id,
			date: Date.now(),
			writtenCorrect,
			writtenTotal,
			writtenPercent,
			socraticPercent,
			finalPercent,
			letterGrade: toLetterGrade(finalPercent),
			passed,
			examinerNote: critique,
			elapsedSec,
			writtenItems: writtenResults.map((r) => ({
				prompt: r.item.prompt,
				answer: r.item.answer,
				userAnswer: r.userAnswer,
				correct: r.correct,
				audioText: r.item.audioText,
				questionLabel: r.item.questionLabel,
				passage: r.item.passage,
				audioOnly: r.item.audioOnly
			})),
			socraticTranscript: socraticMsgs.map((m) => ({
				role: m.role,
				content: m.content
			}))
		};

		transcript = recordAssessmentAttempt(transcript, attempt);
		finalAttempt = attempt;
		reviewFilter = 'all';
		if (openReport) {
			phase = 'report';
		}
	}

	function openScoreReport() {
		if (!finalAttempt) return;
		phase = 'report';
		if (typeof window !== 'undefined') {
			window.scrollTo({ top: 0, behavior: 'smooth' });
		}
	}

	function handleWrittenKey(e: KeyboardEvent) {
		if (phase !== 'written' || !currentQ || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
		if (currentQ.kind === 'choice') {
			const idx = Number(e.key) - 1;
			if (idx >= 0 && idx < choices.length) {
				e.preventDefault();
				submitWrittenAnswer(choices[idx]);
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
					line.length <= 24
			}));
	}
</script>

<svelte:window onkeydown={handleWrittenKey} />

{#if phase === 'overview'}
	<header class="exam-header">
		<div>
			<h1>Quizzes & Exams <span class="sub-jp">試験・成績</span></h1>
			<p class="exam-lead">
				Formal graded checkpoints across the 12-unit syllabus. No mid-quiz hints — every missed item
				is logged for repeat drilling.
			</p>
		</div>
		<a href={`${base}/tutor`} class="btn">Open 1-on-1 Socratic Tutor →</a>
	</header>

	<div class="transcript-bar">
		<div class="t-stat card">
			<span class="t-label">Course Average</span>
			<strong>
				{#if courseAvg !== null}
					{courseAvg}% ({toLetterGrade(courseAvg)})
				{:else}
					—
				{/if}
			</strong>
		</div>
		<div class="t-stat card">
			<span class="t-label">Checkpoints Passed</span>
			<strong>{passedCount} / {SYLLABUS_ASSESSMENTS.length}</strong>
		</div>
		<div class="t-stat card">
			<span class="t-label">Total Attempts</span>
			<strong>{transcript.attempts.length}</strong>
		</div>
	</div>

	<section class="syllabus-list">
		{#each SYLLABUS_ASSESSMENTS as def (def.id)}
			{@const unlocked = isAssessmentUnlocked(def, progress)}
			{@const best = transcript.bestByAssessment[def.id]}
			{@const isDue = unlocked && !best?.passed}
			{@const unstudiedCount = unlocked ? getUnstudiedCoveredItems(def, progress).length : 0}
			{@const coveredGroups = getCoveredUnitLessons(def)}
			{@const unreadUnits = coveredGroups.filter(
				(g) => !progress.lessonsRead[g.unit.id] && (progress.unitMastery[g.unit.id] ?? 0) < 4
			)}
			{@const totalLessons = coveredGroups.reduce((acc, g) => acc + g.lessons.length, 0)}
			<article class="exam-row-wrap card" class:due={isDue} class:passed={best?.passed}>
				<div class="exam-row-top">
					<div class="exam-row-main">
						<div class="exam-badges">
							<span class="badge" class:badge-primary={def.kind !== 'quiz'}>
								{def.kind === 'quiz'
									? 'QUIZ'
									: def.kind === 'unit-test'
										? 'UNIT TEST'
										: def.kind === 'midterm'
											? 'MIDTERM'
											: 'MOCK FINAL'}
							</span>
							<span class="unlock-tag">After Unit {def.unlockAfterUnitOrder}</span>
							<span class="unlock-tag">Pass: {def.passPercent}%</span>
							<span class="unlock-tag">{totalLessons} concept lessons covered</span>
							{#if isDue}
								<span class="badge badge-primary">Due Now</span>
							{:else if best?.passed}
								<span class="badge badge-success">
									Passed · {best.letterGrade} ({best.finalPercent}%)
								</span>
							{:else if best && !best.passed}
								<span class="badge badge-primary">
									Failed · {best.finalPercent}% (Retake)
								</span>
							{/if}
						</div>
						<h2>
							{def.title}
							<span class="row-jp">{def.jp}</span>
						</h2>
						<p class="exam-desc">{def.description}</p>
						{#if unreadUnits.length > 0 || unstudiedCount > 0}
							<p class="exam-unstudied">
								{#if unreadUnits.length > 0}
									<strong>{unreadUnits.length} covered unit{unreadUnits.length === 1 ? '' : 's'}</strong> haven’t had their concept notes reviewed yet
									{#if unstudiedCount > 0} · {/if}
								{/if}
								{#if unstudiedCount > 0}
									{unstudiedCount} new item{unstudiedCount === 1 ? '' : 's'} haven’t been drilled yet —
									<a href={`${base}/`}>drill them on the Path first</a>
								{/if}
							</p>
						{/if}
					</div>

					<div class="exam-row-actions">
						<button
							type="button"
							class="btn btn-ghost btn-sm"
							onclick={() => toggleExamGuide(def)}
						>
							{openGuideId === def.id ? 'Hide Study Guide' : 'Study Guide'}
						</button>
						{#if best}
							<button
								type="button"
								class="btn btn-ghost btn-sm"
								onclick={() => openAttemptReview(best)}
							>
								Review
							</button>
						{/if}
						<button
							type="button"
							class="btn"
							class:btn-primary={isDue}
							onclick={() => startAssessment(def)}
						>
							{#if best?.passed}
								Retake
							{:else if unlocked}
								Start {def.kind === 'quiz' ? 'Quiz' : 'Exam'} →
							{:else}
								Challenge Early
							{/if}
						</button>
					</div>
				</div>

				{#if openGuideId === def.id}
					<div class="exam-guide-drawer">
						<div class="exam-guide-head">
							<strong>What’s on This {def.kind === 'quiz' ? 'Quiz' : 'Exam'} (Exact Syllabus Boundary)</strong>
							<span>Every written and Socratic question stays strictly inside these lessons & unit drills.</span>
						</div>
						<div class="exam-guide-groups">
							{#each coveredGroups as group}
								{@const unitDone = (progress.unitMastery[group.unit.id] ?? 0) >= 4}
								<div class="exam-guide-unit">
									<div class="exam-guide-unit-head">
										<span class="mono guide-u-num">Unit {group.unit.order}</span>
										<strong>{group.unit.title}</strong>
										<span class="badge" class:badge-success={unitDone}>
											{unitDone ? 'Mastered ✓' : 'In Progress'}
										</span>
										{#if !unitDone}
											<a href={`${base}/?unit=${group.unit.order}`} class="btn btn-ghost btn-xs">
												Drill Unit →
											</a>
										{/if}
									</div>
									<div class="exam-lesson-list">
										{#each group.lessons as lesson}
											<div class="exam-lesson-item">
												<div class="exam-lesson-title">
													<span class="badge badge-indigo">{PILLAR_LABELS[lesson.pillar]}</span>
													<strong>{lesson.title}</strong>
												</div>
												<p>{lesson.summary}</p>
												<div class="exam-lesson-exs">
													{#each lesson.examples as ex}
														<span class="exam-ex-pill">
															{#if ex.audio}
																<button
																	type="button"
																	class="mini-audio-inline"
																	onclick={() => speakJapanese(ex.audio ?? '')}
																	title="Listen"
																>
																	🔊
																</button>
															{/if}
															<strong>{ex.jp}</strong>
															{#if ex.reading}<span class="mono">({ex.reading})</span>{/if}
															— {ex.meaning}
														</span>
													{/each}
												</div>
												{#if lesson.watchOut}
													<p class="exam-watchout"><strong>Watch out:</strong> {lesson.watchOut}</p>
												{/if}
											</div>
										{/each}
									</div>
								</div>
							{/each}
						</div>
					</div>
				{/if}
			</article>
		{/each}
	</section>

	{#if transcript.attempts.length > 0}
		<section class="history-section card">
			<h3>Academic Transcript</h3>
			<div class="history-table">
				{#each transcript.attempts.slice(0, 15) as att}
					{@const def = getAssessmentById(att.assessmentId)}
					<div class="hist-row">
						<span class="hist-title">{def.title}</span>
						<span class="mono hist-date">{new Date(att.date).toLocaleDateString()}</span>
						<span class="mono hist-score">
							Written {att.writtenPercent}%
							{#if att.socraticPercent !== null}· Oral {att.socraticPercent}%{/if}
						</span>
						<span
							class="badge"
							class:badge-success={att.passed}
							class:badge-primary={!att.passed}
						>
							{att.letterGrade} ({att.finalPercent}%)
						</span>
						<button
							type="button"
							class="btn btn-ghost btn-sm"
							onclick={() => openAttemptReview(att)}
						>
							Review →
						</button>
					</div>
				{/each}
			</div>
		</section>
	{/if}
{:else if phase === 'written'}
	<div class="exam-topbar">
		<button
			type="button"
			class="btn btn-ghost btn-sm"
			onclick={() => {
				stopTimer();
				phase = 'overview';
			}}
		>
			← Abandon Exam
		</button>
		<span class="exam-live-title">
			{activeDef.title} · Section I (Written)
		</span>
		<span class="mono exam-timer">{formatTime(elapsedSec)}</span>
	</div>

	<section class="written-card card">
		{#if currentQ}
			{@const disp = resolveItemDisplay(currentQ, unlockedKanji, progress.showKanjiPeek)}
			<div class="written-head">
				<span class="badge badge-indigo">Question {qIndex + 1} of {questions.length}</span>
				<span class="mono no-hints-tag">Graded · No hints</span>
			</div>

			<div class="progress-bar">
				<div class="progress-fill" style={`width: ${(qIndex / questions.length) * 100}%`}></div>
			</div>

			<div class="written-body">
				{#if currentQ.audioOnly}
					<span class="badge badge-primary">Listening Comprehension (Audio Only)</span>
					<button
						type="button"
						class="btn btn-primary listen-play-btn"
						onclick={() => speakJapanese(currentQ?.audioText ?? '')}
					>
						🔊 Play Audio Clip
					</button>
					{#if currentQ.questionLabel}
						<p class="exam-q-label">{currentQ.questionLabel}</p>
					{/if}
				{:else if currentQ.passage}
					<span class="badge badge-indigo">Reading Comprehension</span>
					<div class="passage-box">{currentQ.passage}</div>
					{#if currentQ.questionLabel}
						<p class="exam-q-label">{currentQ.questionLabel}</p>
					{/if}
				{:else}
					{#if currentQ.category === 'grammar'}
						<span class="badge badge-indigo">Concept & Grammar</span>
					{/if}
					<div
						class="written-prompt"
						class:prompt-concept={currentQ.category === 'grammar'}
					>
						{disp.primary}
					</div>
					{#if currentQ.subprompt && currentQ.category === 'grammar'}
						<p class="written-sub">{currentQ.subprompt}</p>
					{/if}
					{#if currentQ.audioText}
						<button
							type="button"
							class="btn btn-ghost btn-sm"
							onclick={() => speakJapanese(currentQ?.audioText ?? '')}
						>
							🔊 Listen
						</button>
					{/if}
				{/if}
			</div>

			{#if currentQ.kind === 'type'}
				<form
					class="type-form"
					onsubmit={(e) => {
						e.preventDefault();
						if (typedAnswer.trim()) submitWrittenAnswer(typedAnswer);
					}}
				>
					<KanaInput
						bind:this={inputEl}
						bind:value={typedAnswer}
						bind:mode={writtenImeMode}
						placeholder="Type your answer + Enter…"
					/>
					<button type="submit" class="btn btn-primary" disabled={!typedAnswer.trim()}>
						Submit
					</button>
				</form>
			{:else}
				<div class="choice-grid">
					{#each choices as ch, i}
						<button
							type="button"
							class="choice-btn"
							onclick={() => submitWrittenAnswer(ch)}
						>
							<span class="choice-idx mono">{i + 1}</span>
							<span>{ch}</span>
						</button>
					{/each}
				</div>
			{/if}
		{/if}
	</section>
{:else if phase === 'socratic'}
	<div class="exam-topbar">
		<span class="exam-live-title">
			{activeDef.title} · Section II (Graded Oral/Socratic Defense)
		</span>
		<span class="mono exam-timer">{formatTime(elapsedSec)}</span>
	</div>

	<section class="oral-card card">
		<div class="oral-stream" bind:this={chatScrollEl}>
			{#each socraticMsgs as msg (msg.id)}
				<article class="msg" class:user={msg.role === 'user'} class:assistant={msg.role === 'assistant'}>
					<span class="msg-author">{msg.role === 'assistant' ? 'Examiner' : 'You'}</span>
					<div class="msg-bubble">
						{#each splitLines(msg.content) as line}
							<p class="msg-line" class:jp-big={line.isJp}>{@html line.html}</p>
						{/each}
					</div>
				</article>
			{/each}

			{#if isStreaming}
				<article class="msg assistant">
					<span class="msg-author">Examiner</span>
					<div class="msg-bubble">
						{#if streamingText}
							{#each splitLines(streamingText) as line}
								<p class="msg-line" class:jp-big={line.isJp}>{@html line.html}</p>
							{/each}
						{:else}
							<p class="msg-line">Preparing exam question…</p>
						{/if}
					</div>
				</article>
			{/if}
		</div>

		{#if finalAttempt}
			<div class="oral-complete-banner" class:passed={finalAttempt.passed}>
				<div class="oral-complete-info">
					<div class="oral-complete-badges">
						<span
							class="badge"
							class:badge-success={finalAttempt.passed}
							class:badge-primary={!finalAttempt.passed}
						>
							{finalAttempt.passed ? 'PASSED' : 'FAILED'} · {finalAttempt.letterGrade} ({finalAttempt.finalPercent}%)
						</span>
						{#if finalAttempt.socraticPercent !== null}
							<span class="mono oral-complete-meta">
								Oral {finalAttempt.socraticPercent}% · Written {finalAttempt.writtenPercent}%
							</span>
						{/if}
					</div>
					<p class="oral-complete-note">
						Oral defense complete. Take your time reading the examiner’s final response above, then open your score report.
					</p>
				</div>
				<button type="button" class="btn btn-primary" onclick={openScoreReport}>
					View Score Report →
				</button>
			</div>
		{:else}
			<form
				class="oral-composer"
				onsubmit={(e) => {
					e.preventDefault();
					sendSocraticAnswer();
				}}
			>
				<KanaInput
					bind:this={socraticInputEl}
					bind:value={socraticInput}
					bind:mode={socraticImeMode}
					multiline
					rows={2}
					onsubmit={sendSocraticAnswer}
					placeholder="Enter your exam answer (Enter to submit)…"
					disabled={isStreaming}
				/>
				<button type="submit" class="btn btn-primary" disabled={isStreaming || !socraticInput.trim()}>
					Submit Answer
				</button>
			</form>
		{/if}
	</section>
{:else if phase === 'report' && finalAttempt}
	{@const allWritten = finalAttempt.writtenItems ?? []}
	{@const missedWritten = allWritten.filter((r) => !r.correct)}
	{@const displayedWritten = reviewFilter === 'missed' ? missedWritten : allWritten}
	{@const oralLog = finalAttempt.socraticTranscript ?? []}
	<section class="report-card card">
		<div class="report-top">
			<div>
				<span
					class="badge"
					class:badge-success={finalAttempt.passed}
					class:badge-primary={!finalAttempt.passed}
				>
					{finalAttempt.passed
						? `PASSED (Required ${activeDef.passPercent}%)`
						: `FAILED — Retake Required (${activeDef.passPercent}% to pass)`}
				</span>
				<h1>{activeDef.title}</h1>
				<p class="report-date mono">{new Date(finalAttempt.date).toLocaleString()}</p>
			</div>
			<div class="grade-seal" class:pass={finalAttempt.passed}>
				<strong>{finalAttempt.letterGrade}</strong>
				<span class="mono">{finalAttempt.finalPercent}%</span>
			</div>
		</div>

		<div class="report-stats">
			<div class="r-stat">
				<span>Section I (Written)</span>
				<strong>
					{finalAttempt.writtenCorrect}/{finalAttempt.writtenTotal} ({finalAttempt.writtenPercent}%)
				</strong>
			</div>
			{#if finalAttempt.socraticPercent !== null}
				<div class="r-stat">
					<span>Section II (Socratic Defense)</span>
					<strong>{finalAttempt.socraticPercent}%</strong>
				</div>
			{/if}
			{#if finalAttempt.elapsedSec !== undefined}
				<div class="r-stat">
					<span>Time</span>
					<strong class="mono">{formatTime(finalAttempt.elapsedSec)}</strong>
				</div>
			{/if}
		</div>

		{#if finalAttempt.examinerNote}
			<div class="critique-box">
				<span class="critique-label">Examiner Critique</span>
				<p>{finalAttempt.examinerNote}</p>
			</div>
		{/if}

		{#if allWritten.length > 0}
			<div class="missed-review">
				<div class="review-head">
					<h3>Section I (Written) Review</h3>
					<div class="filter-pills">
						<button
							type="button"
							class="btn btn-sm"
							class:btn-primary={reviewFilter === 'all'}
							class:btn-ghost={reviewFilter !== 'all'}
							onclick={() => (reviewFilter = 'all')}
						>
							All ({allWritten.length})
						</button>
						<button
							type="button"
							class="btn btn-sm"
							class:btn-primary={reviewFilter === 'missed'}
							class:btn-ghost={reviewFilter !== 'missed'}
							onclick={() => (reviewFilter = 'missed')}
						>
							Missed ({missedWritten.length})
						</button>
					</div>
				</div>

				{#if displayedWritten.length === 0}
					<p class="review-empty">Perfect Section I — zero missed questions.</p>
				{:else}
					<div class="missed-list">
						{#each displayedWritten as r, i}
							<div class="missed-row" class:ok-row={r.correct}>
								<span class="res-mark mono" class:ok={r.correct}>
									{r.correct ? '✓' : '✗'}
								</span>
								{#if r.audioText}
									<button
										type="button"
										class="mini-audio"
										onclick={() => speakJapanese(r.audioText ?? '')}
									>
										🔊
									</button>
								{/if}
								<div class="review-q-col">
									{#if r.audioOnly}
										<strong>Listening: {r.questionLabel ?? r.prompt}</strong>
										{#if r.audioText}
											<span class="review-sub">Audio: {r.audioText}</span>
										{/if}
									{:else if r.passage}
										<strong>Reading: {r.questionLabel ?? r.prompt}</strong>
										<span class="review-sub">{r.passage}</span>
									{:else}
										<strong>{r.prompt}</strong>
									{/if}
								</div>
								<span class="m-ans">Correct: <strong>{r.answer}</strong></span>
								<span class="m-wrong">
									Your answer: <code class:ans-ok={r.correct}>{r.userAnswer}</code>
								</span>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		{:else}
			<p class="review-empty">
				Question-by-question review is saved for all exams taken from this point forward.
			</p>
		{/if}

		{#if oralLog.length > 0}
			<div class="oral-review">
				<h3>Section II (Oral / Socratic Defense) Transcript</h3>
				<div class="oral-review-list">
					{#each oralLog as entry}
						<article
							class="msg"
							class:user={entry.role === 'user'}
							class:assistant={entry.role === 'assistant'}
						>
							<span class="msg-author">{entry.role === 'assistant' ? 'Examiner' : 'You'}</span>
							<div class="msg-bubble">
								{#each splitLines(entry.content) as line}
									<p class="msg-line" class:jp-big={line.isJp}>{@html line.html}</p>
								{/each}
							</div>
						</article>
					{/each}
				</div>
			</div>
		{/if}

		<div class="report-actions">
			<button
				type="button"
				class="btn"
				class:btn-primary={!finalAttempt.passed}
				onclick={() => startAssessment(activeDef)}
			>
				Retake {activeDef.kind === 'quiz' ? 'Quiz' : 'Exam'}
			</button>
			<a href={`${base}/`} class="btn" class:btn-primary={finalAttempt.passed}>
				Return to Path →
			</a>
			<button type="button" class="btn btn-ghost" onclick={() => (phase = 'overview')}>
				All Exams & Transcript
			</button>
		</div>
	</section>
{/if}

<style>
	.exam-header {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 1.25rem;
	}

	.exam-header h1 {
		font-size: 1.7rem;
	}

	.sub-jp {
		font-size: 1.05rem;
		color: var(--primary);
		margin-left: 0.35rem;
	}

	.exam-lead {
		font-size: 0.94rem;
		color: var(--text-secondary);
		max-width: 60ch;
		margin-top: 0.2rem;
	}

	.transcript-bar {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.75rem;
		margin-bottom: 1.4rem;
	}

	.t-stat {
		padding: 0.85rem 1.1rem;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}

	.t-label {
		font-size: 0.72rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-muted);
		font-weight: 600;
	}

	.t-stat strong {
		font-size: 1.25rem;
	}

	.syllabus-list {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		margin-bottom: 1.75rem;
	}

	.exam-row-wrap {
		padding: 1.2rem 1.35rem;
		display: flex;
		flex-direction: column;
		gap: 0.95rem;
	}

	.exam-row-top {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1.25rem;
		flex-wrap: wrap;
	}

	.exam-row-wrap.due {
		border-color: var(--primary);
		background: color-mix(in srgb, var(--primary-soft) 35%, var(--surface));
	}

	.exam-row-wrap.passed {
		border-left: 3px solid var(--success);
	}

	.exam-badges {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
		margin-bottom: 0.35rem;
	}

	.unlock-tag {
		font-size: 0.76rem;
		color: var(--text-muted);
		font-weight: 500;
	}

	.exam-row-wrap h2 {
		font-size: 1.1rem;
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.row-jp {
		font-size: 0.9rem;
		color: var(--primary);
		font-weight: 500;
	}

	.exam-desc {
		font-size: 0.86rem;
		color: var(--text-secondary);
		margin-top: 0.2rem;
		max-width: 64ch;
	}

	.exam-unstudied {
		font-size: 0.83rem;
		color: var(--primary);
		margin-top: 0.45rem;
		font-weight: 500;
	}

	.exam-unstudied a {
		color: inherit;
		text-decoration: underline;
	}

	.history-section {
		padding: 1.25rem 1.4rem;
	}

	.history-section h3 {
		font-size: 1rem;
		margin-bottom: 0.75rem;
	}

	.history-table {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}

	.hist-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.55rem 0.75rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		font-size: 0.84rem;
		flex-wrap: wrap;
	}

	.hist-title {
		font-weight: 600;
		flex: 1;
		min-width: 180px;
	}

	.hist-date,
	.hist-score {
		color: var(--text-secondary);
		font-size: 0.78rem;
	}

	/* Active exam */
	.exam-topbar {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		margin-bottom: 1.1rem;
		flex-wrap: wrap;
	}

	.exam-live-title {
		font-weight: 600;
		font-size: 0.95rem;
	}

	.exam-timer {
		padding: 0.3rem 0.65rem;
		border-radius: var(--radius-sm);
		background: var(--surface);
		border: 1px solid var(--border);
		font-size: 0.88rem;
		font-weight: 600;
	}

	.written-card {
		max-width: 700px;
		margin: 0 auto;
		padding: 1.85rem 2.1rem;
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
	}

	.written-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.no-hints-tag {
		font-size: 0.78rem;
		color: var(--text-muted);
	}

	.progress-bar {
		height: 6px;
		background: var(--surface-alt);
		border-radius: 999px;
		overflow: hidden;
	}

	.progress-fill {
		height: 100%;
		background: var(--primary);
		transition: width 0.2s ease;
	}

	.written-body {
		text-align: center;
		padding: 1.1rem 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
	}

	.written-prompt {
		font-size: clamp(3.2rem, 7vw, 5rem);
		line-height: 1.15;
	}

	.written-prompt.prompt-concept {
		font-size: clamp(1.25rem, 2.5vw, 1.65rem);
		line-height: 1.45;
		max-width: 38ch;
		font-weight: 600;
	}

	.written-sub {
		font-size: 0.86rem;
		color: var(--text-secondary);
	}

	.exam-guide-drawer {
		padding-top: 0.9rem;
		border-top: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.exam-guide-head {
		display: flex;
		flex-direction: column;
		gap: 0.12rem;
	}

	.exam-guide-head strong {
		font-size: 0.94rem;
	}

	.exam-guide-head span {
		font-size: 0.8rem;
		color: var(--text-secondary);
	}

	.exam-guide-groups {
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}

	.exam-guide-unit {
		padding: 0.8rem 0.95rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		border: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
	}

	.exam-guide-unit-head {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.guide-u-num {
		font-size: 0.74rem;
		font-weight: 700;
		color: var(--primary);
	}

	.exam-lesson-list {
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
	}

	.exam-lesson-item {
		padding: 0.65rem 0.8rem;
		border-radius: var(--radius-sm);
		background: var(--surface);
		border: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		font-size: 0.86rem;
	}

	.exam-lesson-title {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
	}

	.exam-lesson-exs {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		font-size: 0.82rem;
		color: var(--text-secondary);
	}

	.exam-ex-pill {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		flex-wrap: wrap;
	}

	.mini-audio-inline {
		border: 1px solid var(--border);
		background: var(--surface-alt);
		border-radius: 999px;
		width: 1.55rem;
		height: 1.55rem;
		font-size: 0.72rem;
	}

	.exam-watchout {
		font-size: 0.8rem;
		padding: 0.4rem 0.65rem;
		border-radius: var(--radius-sm);
		background: color-mix(in srgb, var(--warn-soft) 55%, var(--surface));
		border-left: 3px solid var(--warn);
	}

	.btn-xs {
		padding: 0.24rem 0.55rem;
		font-size: 0.76rem;
	}

	.listen-play-btn {
		padding: 0.9rem 1.8rem;
		font-size: 1.05rem;
		margin: 0.5rem 0;
	}

	.passage-box {
		text-align: left;
		padding: 1.1rem 1.3rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		border: 1px solid var(--border-strong);
		font-size: 1.25rem;
		line-height: 1.75;
		width: 100%;
		margin: 0.4rem 0;
	}

	.exam-q-label {
		font-size: 1.08rem;
		font-weight: 600;
		margin-top: 0.35rem;
	}

	.type-form {
		display: flex;
		gap: 0.6rem;
		align-items: flex-end;
	}

	.choice-grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.7rem;
	}

	.choice-btn {
		position: relative;
		padding: 1.1rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--surface-alt);
		color: var(--text);
		font-size: 0.98rem;
		font-weight: 500;
	}

	.choice-btn:hover {
		border-color: var(--primary);
	}

	.choice-idx {
		position: absolute;
		top: 0.4rem;
		left: 0.55rem;
		font-size: 0.72rem;
		color: var(--text-muted);
	}

	/* Section II Oral Defense */
	.oral-card {
		max-width: 920px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		height: calc(100vh - 10.5rem);
		min-height: 500px;
		overflow: hidden;
	}

	.oral-stream {
		flex: 1;
		overflow-y: auto;
		padding: 1.25rem 1.4rem;
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.msg {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		max-width: 92%;
	}

	.msg.user {
		align-self: flex-end;
	}

	.msg.assistant {
		align-self: flex-start;
	}

	.msg-author {
		font-size: 0.76rem;
		color: var(--text-muted);
	}

	.msg.user .msg-author {
		text-align: right;
	}

	.msg-bubble {
		padding: 1.1rem 1.35rem;
		border-radius: var(--radius);
		font-size: 1.22rem;
		line-height: 1.55;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.msg.assistant .msg-bubble {
		background: var(--surface-alt);
		border: 1px solid var(--border);
	}

	.msg.user .msg-bubble {
		background: var(--primary);
		color: #fff;
	}

	.msg-line {
		margin: 0;
	}

	.msg-line.jp-big {
		font-size: 2rem;
		letter-spacing: 0.08em;
	}

	.oral-composer {
		padding: 0.85rem 1.1rem;
		border-top: 1px solid var(--border);
		display: flex;
		gap: 0.65rem;
		align-items: flex-end;
	}

	.oral-complete-banner {
		padding: 1rem 1.25rem;
		border-top: 1px solid var(--primary);
		background: var(--primary-soft);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.oral-complete-banner.passed {
		border-top-color: var(--success);
		background: var(--success-soft);
	}

	.oral-complete-info {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
	}

	.oral-complete-badges {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		flex-wrap: wrap;
	}

	.oral-complete-meta {
		font-size: 0.78rem;
		color: var(--text-secondary);
	}

	.oral-complete-note {
		font-size: 0.88rem;
		color: var(--text);
	}

	/* Score Report */
	.report-card {
		max-width: 780px;
		margin: 0 auto;
		padding: 2rem;
		display: flex;
		flex-direction: column;
		gap: 1.35rem;
	}

	.report-top {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.report-top h1 {
		font-size: 1.5rem;
		margin-top: 0.35rem;
	}

	.grade-seal {
		width: 5.5rem;
		height: 5.5rem;
		border-radius: 999px;
		border: 3px solid var(--primary);
		background: var(--primary-soft);
		color: var(--primary);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		line-height: 1.1;
	}

	.grade-seal.pass {
		border-color: var(--success);
		background: var(--success-soft);
		color: var(--success);
	}

	.grade-seal strong {
		font-size: 1.9rem;
	}

	.grade-seal span {
		font-size: 0.8rem;
	}

	.report-stats {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
		gap: 0.75rem;
	}

	.r-stat {
		padding: 0.8rem 1rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		border: 1px solid var(--border);
		display: flex;
		flex-direction: column;
	}

	.r-stat span {
		font-size: 0.74rem;
		color: var(--text-muted);
		text-transform: uppercase;
		font-weight: 600;
	}

	.r-stat strong {
		font-size: 1.05rem;
		margin-top: 0.15rem;
	}

	.critique-box {
		padding: 0.9rem 1.15rem;
		border-left: 3px solid var(--primary);
		background: var(--surface-alt);
		border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
	}

	.critique-label {
		font-size: 0.72rem;
		text-transform: uppercase;
		font-weight: 700;
		color: var(--primary);
	}

	.missed-review h3,
	.oral-review h3 {
		font-size: 0.98rem;
		margin-bottom: 0.65rem;
	}

	.report-date {
		font-size: 0.78rem;
		color: var(--text-muted);
		margin-top: 0.2rem;
	}

	.exam-row-actions {
		display: flex;
		align-items: center;
		gap: 0.45rem;
	}

	.review-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-bottom: 0.65rem;
	}

	.review-head h3 {
		margin-bottom: 0;
	}

	.filter-pills {
		display: flex;
		gap: 0.35rem;
	}

	.review-empty {
		font-size: 0.88rem;
		color: var(--text-secondary);
		padding: 0.75rem 0.9rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		border: 1px solid var(--border);
	}

	.missed-list {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}

	.missed-row {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		padding: 0.6rem 0.85rem;
		border-radius: var(--radius-sm);
		background: var(--primary-soft);
		border: 1px solid color-mix(in srgb, var(--primary) 40%, var(--border));
		font-size: 0.88rem;
		flex-wrap: wrap;
	}

	.missed-row.ok-row {
		background: var(--surface-alt);
		border-color: var(--border);
	}

	.res-mark {
		font-weight: 700;
		color: var(--primary);
		width: 1.1rem;
		text-align: center;
	}

	.res-mark.ok {
		color: var(--success);
	}

	.review-q-col {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		min-width: 120px;
	}

	.review-sub {
		font-size: 0.8rem;
		color: var(--text-secondary);
	}

	.ans-ok {
		color: var(--success);
	}

	.oral-review-list {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		padding: 0.9rem 1rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		border: 1px solid var(--border);
	}

	.mini-audio {
		border: 1px solid var(--border);
		background: var(--surface);
		border-radius: 999px;
		width: 1.8rem;
		height: 1.8rem;
		font-size: 0.78rem;
	}

	.m-wrong {
		color: var(--text-secondary);
		margin-left: auto;
	}

	.report-actions {
		display: flex;
		gap: 0.6rem;
		flex-wrap: wrap;
	}

	@media (max-width: 640px) {
		.transcript-bar {
			grid-template-columns: 1fr;
		}
	}
</style>
