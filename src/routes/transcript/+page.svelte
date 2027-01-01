<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { base } from '$app/paths';
	import {
		ALL_ASSESSMENTS, N4_ASSESSMENTS, SYLLABUS_ASSESSMENTS, computeCourseAverage, computeN5Readiness,
		getAssessmentById, getAssessmentProgress, loadTranscript, toLetterGrade,
		type TranscriptState
	} from '$lib/assessments';
	import { createDefaultConversationState, loadConversationState, type ConversationState } from '$lib/conversations';
	import { createDefaultState as createDefaultSocraticState, loadSocraticState, type SocraticState } from '$lib/socratic';
	import { FLUENCY_PATH, getAllGrammarItems } from '$lib/data/path';
	import { createDefaultPathProgress, getMasteredUnitCount, getUnlockedKanjiSet, loadPathProgress, type PathProgress } from '$lib/pathStore';
	import { KANJI_LIST } from '$lib/data/kanji';
	import { clearMistake, getSortedMistakes, loadMasteryMap, loadMistakeLog, type MasteryMap, type MistakeEntry } from '$lib/masteryStore';
	import { hiragana, hiraganaDakuten, hiraganaYoon, katakana } from '$lib/data/kana';
	import { n5Vocab, n4Vocab } from '$lib/data/vocab';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import { streamTranscriptAudit } from '$lib/tutorClient';
	import { formatInline } from '$lib/utils';
	import MistakeList from '$lib/components/MistakeList.svelte';

	let progress = $state<PathProgress>(createDefaultPathProgress());
	let transcript = $state<TranscriptState>({ attempts: [], bestByAssessment: {} });
	let mastery = $state<MasteryMap>({});
	let mistakeLog = $state<Record<string, MistakeEntry>>({});
	let socraticState = $state<SocraticState>(createDefaultSocraticState());
	let convState = $state<ConversationState>(createDefaultConversationState());
	let auditText = $state('');
	let auditing = $state(false);
	let auditError = $state<string | null>(null);
	let auditAbort: AbortController | null = null;

	onDestroy(() => auditAbort?.abort());

	const totalKana = hiragana.length + katakana.length + hiraganaDakuten.length + hiraganaYoon.length;
	const totalN5Vocab = n5Vocab.length;
	const totalN5Kanji = KANJI_LIST.filter((k) => k.jlpt === 'N5').length;
	const totalVocab = n5Vocab.length + n4Vocab.length;
	const allGrammarItems = getAllGrammarItems();
	const pathVocabKanaById = new Map(FLUENCY_PATH.flatMap((u) => u.items).filter((i) => i.category === 'vocab').map((i) => [i.id, i.prompt]));
	const n5KanaSet = new Set(n5Vocab.map((v) => v.kana || v.word));
	const vocabKanaById = new Map([...n5Vocab, ...n4Vocab].map((v) => [v.id, v.kana || v.word]));

	onMount(() => {
		const loadAll = () => {
			progress = loadPathProgress(); transcript = loadTranscript();
			mastery = loadMasteryMap(); mistakeLog = loadMistakeLog();
			socraticState = loadSocraticState(); convState = loadConversationState();
		};
		loadAll();
		window.addEventListener(SYNC_UPDATED_EVENT, loadAll);
		return () => window.removeEventListener(SYNC_UPDATED_EVENT, loadAll);
	});

	let unitsMastered = $derived(getMasteredUnitCount(progress));
	let currentUnit = $derived(FLUENCY_PATH[progress.currentUnitIndex] ?? FLUENCY_PATH[0]);
	let courseAvg = $derived(computeCourseAverage(transcript));
	let examsPassed = $derived(SYLLABUS_ASSESSMENTS.filter((a) => transcript.bestByAssessment[a.id]?.passed).length);
	let n4ExamsPassed = $derived(N4_ASSESSMENTS.filter((a) => transcript.bestByAssessment[a.id]?.passed).length);
	let quizletBests = $derived(
		Object.entries(transcript.bestByAssessment)
			.filter(([id]) => id.startsWith('quizlet:'))
			.sort(([, a], [, b]) => b.date - a.date)
	);
	let quizletsPassed = $derived(quizletBests.filter(([, a]) => a.passed).length);
	let unlockCtx = $derived({ mastery, socratic: socraticState, conversations: convState });
	let failedAttempts = $derived(transcript.attempts.filter((a) => !a.passed).length);

	let kanaStats = $derived.by(() => {
		let known = 0, c = 0, w = 0;
		for (const [k, r] of Object.entries(mastery)) {
			if (!k.startsWith('kana:')) continue;
			if (r.status === 'known') known++;
			c += r.correct; w += r.wrong;
		}
		return { known, correct: c, wrong: w, accuracy: c + w > 0 ? Math.round((c / (c + w)) * 100) : null };
	});

	let vocabStats = $derived.by(() => {
		const knownKanas = new Set<string>(), knownN5 = new Set<string>();
		let c = 0, w = 0;
		for (const [k, r] of Object.entries(mastery)) {
			if (!k.startsWith('vocab:')) continue;
			const rawId = k.slice(6);
			if (r.status === 'known') {
				const kana = pathVocabKanaById.get(rawId) ?? vocabKanaById.get(rawId) ?? rawId;
				knownKanas.add(kana);
				if (k.startsWith('vocab:n5-') || (pathVocabKanaById.has(rawId) && n5KanaSet.has(kana))) knownN5.add(kana);
			}
			c += r.correct; w += r.wrong;
		}
		return { known: knownKanas.size, n5Known: knownN5.size, correct: c, wrong: w, accuracy: c + w > 0 ? Math.round((c / (c + w)) * 100) : null };
	});

	let unlockedKanjiCount = $derived(getUnlockedKanjiSet(progress).size);
	let grammarKnownCount = $derived(allGrammarItems.filter((g) => (mastery[`grammar:${g.id}`]?.correct ?? 0) > 0 || Boolean(progress.srsCards[g.id])).length);
	let n5Readiness = $derived(computeN5Readiness({
		kanaKnown: kanaStats.known, kanaTotal: totalKana, n5VocabKnown: vocabStats.n5Known, n5VocabTotal: totalN5Vocab,
		n5KanjiUnlocked: unlockedKanjiCount, n5KanjiTotal: totalN5Kanji, grammarKnown: grammarKnownCount,
		grammarTotal: allGrammarItems.length, examsPassed, totalExams: SYLLABUS_ASSESSMENTS.length
	}));
	let allMistakes = $derived(getSortedMistakes(mistakeLog));
	let chronicMistakes = $derived(allMistakes.filter((m) => m.missCount >= 2));

	let standing = $derived.by((): { label: string; tone: 'fail' | 'warn' | 'ok'; verdict: string } => {
		if (!transcript.attempts.length) return { label: 'UNPROVEN — NO GRADED EXAMS', tone: 'warn', verdict: 'Practice drills do not count as proof of fluency. You have not completed a single graded quiz or exam yet. Complete Units 1–3 and sit Quiz 1 to establish a real academic record.' };
		if (courseAvg !== null && courseAvg < 75) return { label: 'ACADEMIC PROBATION', tone: 'fail', verdict: `Your graded exam average is ${courseAvg}% (${toLetterGrade(courseAvg)}). That is below functional retention. Stop unlocking new units and eliminate your ${chronicMistakes.length} repeat mistake(s) before retaking failed checkpoints.` };
		if (chronicMistakes.length >= 5) return { label: 'PASSING — CHRONIC BLIND SPOTS', tone: 'warn', verdict: `Exam average is ${courseAvg ?? 0}%, but you have ${chronicMistakes.length} items you have missed multiple times. Repeat errors compound fast in Japanese — clear the chronic list before pushing ahead.` };
		if (courseAvg !== null && courseAvg >= 90 && examsPassed >= 2 && !chronicMistakes.length) return { label: 'HONORS STANDING', tone: 'ok', verdict: `${courseAvg}% (${toLetterGrade(courseAvg)}) across ${examsPassed} passed checkpoints with zero unresolved chronic errors. Maintain daily vocab volume (${vocabStats.known}/${totalVocab} words known so far).` };
		return { label: 'SATISFACTORY — VOLUME NEEDED', tone: 'warn', verdict: `${examsPassed}/${SYLLABUS_ASSESSMENTS.length} checkpoints passed (${courseAvg ?? 0}% avg). You know ${kanaStats.known}/${totalKana} kana and ${vocabStats.known}/${totalVocab} N5–N4 words — fluency requires far more vocabulary reps.` };
	});

	async function runBrutalAudit() {
		if (auditing) return;
		auditAbort?.abort();
		const ctrl = new AbortController();
		auditAbort = ctrl;
		auditing = true; auditError = null; auditText = '';
		try {
			const examSummary = ALL_ASSESSMENTS.map((d) => {
				const b = transcript.bestByAssessment[d.id];
				return b ? `${d.title}: ${b.passed ? 'PASS' : 'FAIL'} ${b.finalPercent}% (${b.letterGrade})` : `${d.title}: Not taken`;
			});
			await streamTranscriptAudit({
				unitsMastered, totalUnits: FLUENCY_PATH.length, currentUnitTitle: `Unit ${currentUnit.order}: ${currentUnit.title}`,
				examAverage: courseAvg, examsPassed: examsPassed + n4ExamsPassed, totalExams: ALL_ASSESSMENTS.length, examSummary,
				kanaKnown: kanaStats.known, kanaTotal: totalKana, kanaAccuracy: kanaStats.accuracy,
				vocabKnown: vocabStats.known, vocabTotal: totalVocab, vocabAccuracy: vocabStats.accuracy,
				chronicMistakes: allMistakes.slice(0, 12)
			}, (full) => { auditText = full; }, ctrl.signal);
		} catch (e) {
			if (!ctrl.signal.aborted) auditError = e instanceof Error ? e.message : 'Unable to generate audit.';
		} finally {
			if (auditAbort === ctrl) auditing = false;
		}
	}
</script>

<header class="page-head">
	<div>
		<h1>Academic Transcript <span class="sub-jp">成績証明書</span></h1>
		<p class="page-desc">Unfiltered record of graded exams, true kana/vocab retention, and repeat blind spots.</p>
	</div>
	<button type="button" class="btn btn-primary" onclick={runBrutalAudit} disabled={auditing}>{auditing ? 'Auditing record…' : 'Run Brutal AI Audit'}</button>
</header>

<section class="panel card">
	<div class="panel-head">
		<div>
			<span class="stat-label">JLPT N5 Readiness Score</span>
			<h2 style="font-size:1.42rem;margin-top:0.15rem">{n5Readiness.overall}% Ready for JLPT N5</h2>
		</div>
		<span class="mono rec-meta">20% Kana · 30% N5 Vocab · 15% N5 Kanji · 15% Grammar · 20% Exams</span>
	</div>
	<div class="progress-bar"><div class="progress-fill" style={`width: ${n5Readiness.overall}%`}></div></div>
	<div class="pillars-line">
		<span>Kana: <strong>{n5Readiness.kanaPct}%</strong> ({kanaStats.known}/{totalKana})</span>
		<span>N5 Vocab: <strong>{n5Readiness.vocabPct}%</strong> ({vocabStats.n5Known}/{totalN5Vocab})</span>
		<span>N5 Kanji: <strong>{n5Readiness.kanjiPct}%</strong> ({unlockedKanjiCount}/{totalN5Kanji})</span>
		<span>Grammar: <strong>{n5Readiness.grammarPct}%</strong> ({grammarKnownCount}/{allGrammarItems.length})</span>
		<span>N5 Exams: <strong>{n5Readiness.examPct}%</strong> ({examsPassed}/{SYLLABUS_ASSESSMENTS.length})</span>
		{#if n4ExamsPassed > 0}<span>N4 Exams: <strong>{n4ExamsPassed}/{N4_ASSESSMENTS.length}</strong></span>{/if}
		{#if quizletsPassed > 0}<span>Quizlets Passed: <strong>{quizletsPassed}</strong></span>{/if}
	</div>
</section>

<section class="panel card standing" class:tone-fail={standing.tone === 'fail'} class:tone-warn={standing.tone === 'warn'} class:tone-ok={standing.tone === 'ok'}>
	<div class="panel-head">
		<strong class="mono" style="font-size:0.82rem;letter-spacing:0.05em">{standing.label}</strong>
		<strong class="mono" style="font-size:0.85rem">GPA Avg: {courseAvg !== null ? `${courseAvg}% (${toLetterGrade(courseAvg)})` : 'N/A'}</strong>
	</div>
	<p>{standing.verdict}</p>
</section>

{#if auditText || auditing || auditError}
	<section class="panel card" style="border-color:var(--primary)">
		<div class="chip-row">
			<span class="badge badge-primary">Department Chair Audit</span>
			{#if auditing}<span class="mono rec-meta">evaluating…</span>{/if}
		</div>
		{#if auditError}<p class="msg-err">{auditError}</p>
		{:else}
			<div class="audit-body">
				{#each auditText.split('\n').filter((l) => l.trim()) as line}<p>{@html formatInline(line)}</p>{/each}
			</div>
		{/if}
	</section>
{/if}

<div class="stat-grid">
	<div class="stat-card card"><span class="stat-label">Syllabus Checkpoints</span><strong>{examsPassed + n4ExamsPassed} / {ALL_ASSESSMENTS.length}</strong><span class="stat-note">N5: {examsPassed}/{SYLLABUS_ASSESSMENTS.length} · N4: {n4ExamsPassed}/{N4_ASSESSMENTS.length} · {quizletsPassed} quizlets</span></div>
	<div class="stat-card card"><span class="stat-label">Syllabus Units</span><strong>{unitsMastered} / {FLUENCY_PATH.length}</strong><span class="stat-note">Current: Unit {currentUnit.order}</span></div>
	<div class="stat-card card"><span class="stat-label">True Kana Mastery</span><strong>{kanaStats.known} / {totalKana}</strong><span class="stat-note">{kanaStats.accuracy !== null ? `${kanaStats.accuracy}% accuracy (✓${kanaStats.correct} / ✗${kanaStats.wrong})` : 'No kana reps logged yet'}</span></div>
	<div class="stat-card card"><span class="stat-label">True Vocab Mastery</span><strong>{vocabStats.known} / {totalVocab}</strong><span class="stat-note">{vocabStats.accuracy !== null ? `${vocabStats.accuracy}% accuracy (✓${vocabStats.correct} / ✗${vocabStats.wrong})` : 'No vocab reps logged yet'}</span></div>
</div>

<section class="panel card">
	<div class="panel-head">
		<div>
			<h2>Official Examination Record</h2>
			<p class="panel-sub">All {SYLLABUS_ASSESSMENTS.length} JLPT N5 checkpoints (Quarters 1–4) and {N4_ASSESSMENTS.length} JLPT N4 checkpoints (Quarters 1–3).</p>
		</div>
		<div class="head-actions">
			<a href={`${base}/exam?tab=quizlets`} class="btn btn-ghost btn-sm">Quizlets ({quizletsPassed} passed) →</a>
			<a href={`${base}/exam`} class="btn btn-sm">Exam Room →</a>
		</div>
	</div>

	<h3 style="font-size:0.9rem;margin:0.4rem 0 0.35rem;color:var(--text-secondary)">Stage 1 · JLPT N5 Checkpoints ({examsPassed}/{SYLLABUS_ASSESSMENTS.length})</h3>
	<div class="record-table">
		{#each SYLLABUS_ASSESSMENTS as def (def.id)}
			{@const best = transcript.bestByAssessment[def.id]}
			{@const prog = getAssessmentProgress(def, progress, transcript, unlockCtx)}
			{@const unlocked = prog.unlocked}
			<div class="rec-row">
				<div class="rec-main" style="flex:1;min-width:220px">
					<div class="chip-row">
						<span class="badge" style="font-size:0.7rem">{def.tierLabel}</span>
						<strong>{def.title}</strong>
					</div>
					<span class="rec-meta">After Unit {def.unlockAfterUnitOrder} · Pass bar {def.passPercent}%{#if !best?.passed} · Unlock readiness {prog.overallPct}%{/if}</span>
					{#if !best?.passed}
						<div class="progress-bar" style="height:4px;max-width:280px;margin-top:0.2rem"><div class="progress-fill" style={`width: ${prog.overallPct}%`}></div></div>
					{/if}
				</div>
				<div class="rec-right">
					{#if best}
						<span class="mono rec-meta">Written {best.writtenPercent}%{#if best.socraticPercent !== null} · Oral {best.socraticPercent}%{/if}</span>
						<span class="badge" class:badge-success={best.passed} class:badge-primary={!best.passed}>{best.passed ? 'PASS' : 'FAIL'} · {best.letterGrade} ({best.finalPercent}%)</span>
						<a href={`${base}/exam?review=${best.date}`} class="btn btn-ghost btn-xs">Review</a>
					{:else}
						<span class="badge" class:badge-primary={unlocked}>{unlocked ? 'DUE' : `${prog.overallPct}% READY`}</span>
					{/if}
					<a href={best || unlocked ? `${base}/exam?id=${def.id}` : `${base}/exam#${def.id}`} class="btn btn-xs">{best ? 'Retake' : unlocked ? 'Sit' : 'Progress'}</a>
				</div>
			</div>
		{/each}
	</div>

	<h3 style="font-size:0.9rem;margin:1rem 0 0.35rem;color:var(--text-secondary)">Stage 2 · JLPT N4 Checkpoints ({n4ExamsPassed}/{N4_ASSESSMENTS.length})</h3>
	<div class="record-table">
		{#each N4_ASSESSMENTS as def (def.id)}
			{@const best = transcript.bestByAssessment[def.id]}
			{@const prog = getAssessmentProgress(def, progress, transcript, unlockCtx)}
			{@const unlocked = prog.unlocked}
			<div class="rec-row">
				<div class="rec-main" style="flex:1;min-width:220px">
					<div class="chip-row">
						<span class="badge badge-indigo" style="font-size:0.7rem">{def.tierLabel}</span>
						<strong>{def.title}</strong>
					</div>
					<span class="rec-meta">Pass bar {def.passPercent}%{#if !best?.passed} · Unlock readiness {prog.overallPct}%{/if}</span>
					{#if !best?.passed}
						<div class="progress-bar" style="height:4px;max-width:280px;margin-top:0.2rem"><div class="progress-fill" style={`width: ${prog.overallPct}%`}></div></div>
					{/if}
				</div>
				<div class="rec-right">
					{#if best}
						<span class="mono rec-meta">Written {best.writtenPercent}%{#if best.socraticPercent !== null} · Oral {best.socraticPercent}%{/if}</span>
						<span class="badge" class:badge-success={best.passed} class:badge-primary={!best.passed}>{best.passed ? 'PASS' : 'FAIL'} · {best.letterGrade} ({best.finalPercent}%)</span>
						<a href={`${base}/exam?review=${best.date}`} class="btn btn-ghost btn-xs">Review</a>
					{:else}
						<span class="badge" class:badge-primary={unlocked}>{unlocked ? 'DUE' : `${prog.overallPct}% READY`}</span>
					{/if}
					<a href={best || unlocked ? `${base}/exam?id=${def.id}` : `${base}/exam#${def.id}`} class="btn btn-xs">{best ? 'Retake' : unlocked ? 'Sit' : 'Progress'}</a>
				</div>
			</div>
		{/each}
	</div>

	{#if quizletBests.length}
		<h3 style="font-size:0.9rem;margin:1rem 0 0.35rem;color:var(--text-secondary)">Post-Lesson Quizlets ({quizletsPassed} passed)</h3>
		<div class="record-table">
			{#each quizletBests as [id, best] (id)}
				{@const def = getAssessmentById(id)}
				<div class="rec-row">
					<div class="rec-main" style="flex:1;min-width:220px">
						<div class="chip-row">
							<span class="badge" style="font-size:0.7rem">{def.tierLabel}</span>
							<strong>{def.title}</strong>
						</div>
						<span class="rec-meta mono">{new Date(best.date).toLocaleDateString()}</span>
					</div>
					<div class="rec-right">
						<span class="badge" class:badge-success={best.passed} class:badge-primary={!best.passed}>{best.passed ? 'PASS' : 'FAIL'} · {best.letterGrade} ({best.finalPercent}%)</span>
						<a href={`${base}/exam?review=${best.date}`} class="btn btn-ghost btn-xs">Review</a>
						<a href={`${base}/exam?id=${id}`} class="btn btn-xs">Retake</a>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</section>

<section class="panel card">
	<div class="panel-head">
		<div>
			<h2>Chronic Blind Spots & Failure Ledger</h2>
			<p class="panel-sub">{allMistakes.length} active mistakes · <strong class:bad-c={chronicMistakes.length > 0}>{chronicMistakes.length} repeat offenders (2×+)</strong></p>
		</div>
		<a href={`${base}/`} class="btn btn-sm">Drill in Next Lesson →</a>
	</div>
	{#if !allMistakes.length}
		<p class="panel-sub">No mistakes recorded yet — either you haven't tested yourself hard enough yet, or you've cleared every logged error.</p>
	{:else}
		<MistakeList mistakes={allMistakes} onClear={(k) => (mistakeLog = clearMistake(mistakeLog, k))} />
	{/if}
</section>

{#if transcript.attempts.length}
	<section class="panel card">
		<div class="panel-head"><h2>Full Attempt Ledger (Unedited)</h2></div>
		<div class="record-table">
			{#each transcript.attempts as att}
				<div class="rec-row">
					<div class="rec-main">
						<strong>{getAssessmentById(att.assessmentId).title}</strong>
						<span class="rec-meta mono">{new Date(att.date).toLocaleString()}{#if att.examinerNote} · {att.examinerNote}{/if}</span>
					</div>
					<div class="rec-right">
						<span class="badge" class:badge-success={att.passed} class:badge-primary={!att.passed}>{att.passed ? 'PASS' : 'FAIL'} · {att.letterGrade} ({att.finalPercent}%)</span>
						<a href={`${base}/exam?review=${att.date}`} class="btn btn-ghost btn-xs">Review →</a>
					</div>
				</div>
			{/each}
		</div>
	</section>
{/if}

<style>
	.pillars-line { display: flex; justify-content: space-between; gap: 0.7rem; flex-wrap: wrap; font-size: 0.84rem; color: var(--text-secondary); }
	.standing { border-left: 4px solid var(--border-strong); }
	.standing.tone-fail { border-left-color: var(--primary); background: color-mix(in srgb, var(--primary-soft) 55%, var(--surface)); }
	.standing.tone-warn { border-left-color: var(--warn); background: color-mix(in srgb, var(--warn-soft) 45%, var(--surface)); }
	.standing.tone-ok { border-left-color: var(--success); background: color-mix(in srgb, var(--success-soft) 45%, var(--surface)); }
	.audit-body { display: flex; flex-direction: column; gap: 0.5rem; font-size: 0.95rem; }
</style>
