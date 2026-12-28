<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { base } from '$app/paths';
	import {
		SYLLABUS_ASSESSMENTS,
		computeCourseAverage,
		computeN5Readiness,
		getAssessmentById,
		isAssessmentUnlocked,
		loadTranscript,
		toLetterGrade,
		type TranscriptState
	} from '$lib/assessments';
	import { FLUENCY_PATH, getAllGrammarItems } from '$lib/data/path';
	import {
		createDefaultPathProgress,
		getMasteredUnitCount,
		getUnlockedKanjiSet,
		loadPathProgress,
		type PathProgress
	} from '$lib/pathStore';
	import { KANJI_LIST } from '$lib/data/kanji';
	import {
		clearMistake,
		getSortedMistakes,
		loadMasteryMap,
		loadMistakeLog,
		type MasteryMap,
		type MistakeEntry
	} from '$lib/masteryStore';
	import { hiragana, hiraganaDakuten, hiraganaYoon, katakana } from '$lib/data/kana';
	import { n5Vocab, n4Vocab } from '$lib/data/vocab';
	import { speakJapanese } from '$lib/audio';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';

	let progress = $state<PathProgress>(createDefaultPathProgress());
	let transcript = $state<TranscriptState>({ attempts: [], bestByAssessment: {} });
	let mastery = $state<MasteryMap>({});
	let mistakeLog = $state<Record<string, MistakeEntry>>({});
	let auditText = $state('');
	let auditing = $state(false);
	let auditError = $state<string | null>(null);
	let auditAbort: AbortController | null = null;

	onDestroy(() => {
		auditAbort?.abort();
	});

	const totalKana = hiragana.length + katakana.length + hiraganaDakuten.length + hiraganaYoon.length;
	const totalN5Vocab = n5Vocab.length;
	const totalN5Kanji = KANJI_LIST.filter((k) => k.jlpt === 'N5').length;
	const totalVocab = n5Vocab.length + n4Vocab.length;
	const allGrammarItems = getAllGrammarItems();

	onMount(() => {
		const loadAll = () => {
			progress = loadPathProgress();
			transcript = loadTranscript();
			mastery = loadMasteryMap();
			mistakeLog = loadMistakeLog();
		};
		loadAll();
		window.addEventListener(SYNC_UPDATED_EVENT, loadAll);
		return () => window.removeEventListener(SYNC_UPDATED_EVENT, loadAll);
	});

	let unitsMastered = $derived(getMasteredUnitCount(progress));
	let currentUnit = $derived(FLUENCY_PATH[progress.currentUnitIndex] ?? FLUENCY_PATH[0]);
	let courseAvg = $derived(computeCourseAverage(transcript));
	let examsPassed = $derived(
		SYLLABUS_ASSESSMENTS.filter((a) => transcript.bestByAssessment[a.id]?.passed).length
	);
	let failedAttempts = $derived(transcript.attempts.filter((a) => !a.passed).length);

	let kanaStats = $derived.by(() => {
		let known = 0;
		let c = 0;
		let w = 0;
		for (const [k, rec] of Object.entries(mastery)) {
			if (!k.startsWith('kana:')) continue;
			if (rec.status === 'known') known++;
			c += rec.correct;
			w += rec.wrong;
		}
		const acc = c + w > 0 ? Math.round((c / (c + w)) * 100) : null;
		return { known, correct: c, wrong: w, accuracy: acc };
	});

	const pathVocabKanaById = new Map(
		FLUENCY_PATH.flatMap((u) => u.items)
			.filter((it) => it.category === 'vocab')
			.map((it) => [it.id, it.prompt])
	);
	const n5KanaSet = new Set(n5Vocab.map((v) => v.kana || v.word));
	const vocabKanaById = new Map([...n5Vocab, ...n4Vocab].map((v) => [v.id, v.kana || v.word]));

	let vocabStats = $derived.by(() => {
		const knownKanas = new Set<string>();
		const knownN5Kanas = new Set<string>();
		let c = 0;
		let w = 0;
		for (const [k, rec] of Object.entries(mastery)) {
			if (!k.startsWith('vocab:')) continue;
			const rawId = k.slice(6);
			if (rec.status === 'known') {
				const kana = pathVocabKanaById.get(rawId) ?? vocabKanaById.get(rawId) ?? rawId;
				knownKanas.add(kana);
				if (k.startsWith('vocab:n5-') || (pathVocabKanaById.has(rawId) && n5KanaSet.has(kana))) {
					knownN5Kanas.add(kana);
				}
			}
			c += rec.correct;
			w += rec.wrong;
		}
		const acc = c + w > 0 ? Math.round((c / (c + w)) * 100) : null;
		return { known: knownKanas.size, n5Known: knownN5Kanas.size, correct: c, wrong: w, accuracy: acc };
	});

	let unlockedKanjiCount = $derived(getUnlockedKanjiSet(progress).size);
	let grammarKnownCount = $derived(
		allGrammarItems.filter(
			(g) => (mastery[`grammar:${g.id}`]?.correct ?? 0) > 0 || Boolean(progress.srsCards[g.id])
		).length
	);
	let n5Readiness = $derived(
		computeN5Readiness({
			kanaKnown: kanaStats.known,
			kanaTotal: totalKana,
			n5VocabKnown: vocabStats.n5Known,
			n5VocabTotal: totalN5Vocab,
			n5KanjiUnlocked: unlockedKanjiCount,
			n5KanjiTotal: totalN5Kanji,
			grammarKnown: grammarKnownCount,
			grammarTotal: allGrammarItems.length,
			examsPassed,
			totalExams: SYLLABUS_ASSESSMENTS.length
		})
	);

	let allMistakes = $derived(getSortedMistakes(mistakeLog));
	let chronicMistakes = $derived(allMistakes.filter((m) => m.missCount >= 2));

	let standing = $derived.by((): {
		label: string;
		tone: 'fail' | 'warn' | 'ok';
		verdict: string;
	} => {
		if (transcript.attempts.length === 0) {
			return {
				label: 'UNPROVEN — NO GRADED EXAMS',
				tone: 'warn',
				verdict:
					'Practice drills do not count as proof of fluency. You have not completed a single graded quiz or exam yet. Complete Units 1–3 and sit Quiz 1 to establish a real academic record.'
			};
		}
		if (courseAvg !== null && courseAvg < 75) {
			return {
				label: 'ACADEMIC PROBATION',
				tone: 'fail',
				verdict: `Your graded exam average is ${courseAvg}% (${toLetterGrade(courseAvg)}). That is below functional retention. Stop unlocking new units and eliminate your ${chronicMistakes.length} repeat mistake(s) before retaking failed checkpoints.`
			};
		}
		if (chronicMistakes.length >= 5) {
			return {
				label: 'PASSING — CHRONIC BLIND SPOTS',
				tone: 'warn',
				verdict: `Exam average is ${courseAvg ?? 0}%, but you have ${chronicMistakes.length} items you have missed multiple times. Repeat errors compound fast in Japanese — clear the chronic list before pushing ahead.`
			};
		}
		if (courseAvg !== null && courseAvg >= 90 && examsPassed >= 2 && chronicMistakes.length === 0) {
			return {
				label: 'HONORS STANDING',
				tone: 'ok',
				verdict: `${courseAvg}% (${toLetterGrade(courseAvg)}) across ${examsPassed} passed checkpoints with zero unresolved chronic errors. Maintain daily vocab volume (${vocabStats.known}/${totalVocab} words known so far).`
			};
		}
		return {
			label: 'SATISFACTORY — VOLUME NEEDED',
			tone: 'warn',
			verdict: `${examsPassed}/${SYLLABUS_ASSESSMENTS.length} checkpoints passed (${courseAvg ?? 0}% avg). You know ${kanaStats.known}/${totalKana} kana and ${vocabStats.known}/${totalVocab} N5–N4 words — fluency requires far more vocabulary reps.`
		};
	});

	async function runBrutalAudit() {
		if (auditing) return;
		auditAbort?.abort();
		const controller = new AbortController();
		auditAbort = controller;
		auditing = true;
		auditError = null;
		auditText = '';

		try {
			const examSummary = SYLLABUS_ASSESSMENTS.map((def) => {
				const best = transcript.bestByAssessment[def.id];
				return best
					? `${def.title}: ${best.passed ? 'PASS' : 'FAIL'} ${best.finalPercent}% (${best.letterGrade})`
					: `${def.title}: Not taken`;
			});

			const res = await fetch(`${base}/api/transcript-audit`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				signal: controller.signal,
				body: JSON.stringify({
					unitsMastered,
					totalUnits: FLUENCY_PATH.length,
					currentUnitTitle: `Unit ${currentUnit.order}: ${currentUnit.title}`,
					examAverage: courseAvg,
					examsPassed,
					totalExams: SYLLABUS_ASSESSMENTS.length,
					examSummary,
					kanaKnown: kanaStats.known,
					kanaTotal: totalKana,
					kanaAccuracy: kanaStats.accuracy,
					vocabKnown: vocabStats.known,
					vocabTotal: totalVocab,
					vocabAccuracy: vocabStats.accuracy,
					chronicMistakes: allMistakes.slice(0, 12)
				})
			});

			if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			while (true) {
				const { value, done } = await reader.read();
				if (done) break;
				auditText += decoder.decode(value, { stream: true });
			}
		} catch (e) {
			if (controller.signal.aborted) return;
			auditError = e instanceof Error ? e.message : 'Unable to generate audit.';
		} finally {
			if (auditAbort === controller) {
				auditing = false;
			}
		}
	}

	function dismissMistake(key: string) {
		mistakeLog = clearMistake(mistakeLog, key);
	}

	function formatAuditLine(line: string): string {
		const escaped = line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
		return escaped.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
	}
</script>

<header class="t-header">
	<div>
		<h1>Academic Transcript <span class="sub-jp">成績証明書</span></h1>
		<p class="t-sub">
			Unfiltered record of graded exams, true kana/vocab retention, and repeat blind spots.
		</p>
	</div>
	<button type="button" class="btn btn-primary" onclick={runBrutalAudit} disabled={auditing}>
		{auditing ? 'Auditing record…' : 'Run Brutal AI Audit'}
	</button>
</header>

<section class="n5-meter card">
	<div class="n5-meter-top">
		<div>
			<span class="m-label">JLPT N5 Readiness Score</span>
			<h2>{n5Readiness.overall}% Ready for JLPT N5</h2>
		</div>
		<span class="mono n5-formula">20% Kana · 30% N5 Vocab · 15% N5 Kanji · 15% Grammar · 20% Exams</span>
	</div>
	<div class="n5-bar">
		<div class="n5-fill" style={`width: ${n5Readiness.overall}%`}></div>
	</div>
	<div class="n5-pillars">
		<span>Kana: <strong>{n5Readiness.kanaPct}%</strong> ({kanaStats.known}/{totalKana})</span>
		<span>N5 Vocab: <strong>{n5Readiness.vocabPct}%</strong> ({vocabStats.n5Known}/{totalN5Vocab})</span>
		<span>N5 Kanji: <strong>{n5Readiness.kanjiPct}%</strong> ({unlockedKanjiCount}/{totalN5Kanji})</span>
		<span>Grammar: <strong>{n5Readiness.grammarPct}%</strong> ({grammarKnownCount}/{allGrammarItems.length})</span>
		<span>Exams: <strong>{n5Readiness.examPct}%</strong> ({examsPassed}/{SYLLABUS_ASSESSMENTS.length})</span>
	</div>
</section>

<section
	class="standing-card card"
	class:tone-fail={standing.tone === 'fail'}
	class:tone-warn={standing.tone === 'warn'}
	class:tone-ok={standing.tone === 'ok'}
>
	<div class="standing-top">
		<span class="standing-label mono">{standing.label}</span>
		<span class="mono standing-grade">
			{#if courseAvg !== null}
				GPA Avg: {courseAvg}% ({toLetterGrade(courseAvg)})
			{:else}
				GPA Avg: N/A
			{/if}
		</span>
	</div>
	<p class="standing-verdict">{standing.verdict}</p>
</section>

{#if auditText || auditing || auditError}
	<section class="audit-card card">
		<div class="audit-head">
			<span class="badge badge-primary">Department Chair Audit</span>
			{#if auditing}<span class="mono audit-live">evaluating…</span>{/if}
		</div>
		{#if auditError}
			<p class="audit-err">{auditError}</p>
		{:else}
			<div class="audit-body">
				{#each auditText.split('\n').filter((l) => l.trim()) as line}
					<p>{@html formatAuditLine(line)}</p>
				{/each}
			</div>
		{/if}
	</section>
{/if}

<div class="metrics-grid">
	<div class="metric card">
		<span class="m-label">Graded Exams Passed</span>
		<strong>{examsPassed} / {SYLLABUS_ASSESSMENTS.length}</strong>
		<span class="m-note">{failedAttempts} failed attempt{failedAttempts === 1 ? '' : 's'} on record</span>
	</div>
	<div class="metric card">
		<span class="m-label">Syllabus Units</span>
		<strong>{unitsMastered} / {FLUENCY_PATH.length}</strong>
		<span class="m-note">Current: Unit {currentUnit.order}</span>
	</div>
	<div class="metric card">
		<span class="m-label">True Kana Mastery</span>
		<strong>{kanaStats.known} / {totalKana}</strong>
		<span class="m-note">
			{kanaStats.accuracy !== null
				? `${kanaStats.accuracy}% accuracy (✓${kanaStats.correct} / ✗${kanaStats.wrong})`
				: 'No kana reps logged yet'}
		</span>
	</div>
	<div class="metric card">
		<span class="m-label">True Vocab Mastery</span>
		<strong>{vocabStats.known} / {totalVocab}</strong>
		<span class="m-note">
			{vocabStats.accuracy !== null
				? `${vocabStats.accuracy}% accuracy (✓${vocabStats.correct} / ✗${vocabStats.wrong})`
				: 'No vocab reps logged yet'}
		</span>
	</div>
</div>

<section class="panel card">
	<div class="panel-head">
		<h2>Official Examination Record</h2>
		<a href={`${base}/exam`} class="btn btn-sm">Exam Room →</a>
	</div>

	<div class="record-table">
		{#each SYLLABUS_ASSESSMENTS as def}
			{@const best = transcript.bestByAssessment[def.id]}
			{@const unlocked = isAssessmentUnlocked(def, progress)}
			<div class="rec-row">
				<div class="rec-main">
					<strong>{def.title}</strong>
					<span class="rec-meta">
						After Unit {def.unlockAfterUnitOrder} · Pass bar {def.passPercent}%
					</span>
				</div>
				<div class="rec-right">
					{#if best}
						<span class="mono rec-breakdown">
							Written {best.writtenPercent}%
							{#if best.socraticPercent !== null}· Oral {best.socraticPercent}%{/if}
						</span>
						<span
							class="badge"
							class:badge-success={best.passed}
							class:badge-primary={!best.passed}
						>
							{best.passed ? 'PASS' : 'FAIL'} · {best.letterGrade} ({best.finalPercent}%)
						</span>
					{:else}
						<span class="badge">{unlocked ? 'DUE' : 'NOT TAKEN'}</span>
					{/if}
					{#if best}
						<a href={`${base}/exam?review=${best.date}`} class="btn btn-ghost btn-xs">
							Review
						</a>
					{/if}
					<a href={`${base}/exam?id=${def.id}`} class="btn btn-xs">
						{best ? 'Retake' : 'Sit'}
					</a>
				</div>
			</div>
		{/each}
	</div>
</section>

<section class="panel card">
	<div class="panel-head">
		<div>
			<h2>Chronic Blind Spots & Failure Ledger</h2>
			<p class="panel-sub">
				{allMistakes.length} active mistakes ·
				<strong class:bad-c={chronicMistakes.length > 0}>{chronicMistakes.length} repeat offenders (2×+)</strong>
			</p>
		</div>
		<a href={`${base}/`} class="btn btn-sm">Drill in Next Lesson →</a>
	</div>

	{#if allMistakes.length === 0}
		<p class="empty-msg">
			No mistakes recorded yet — either you haven't tested yourself hard enough yet, or you've cleared
			every logged error.
		</p>
	{:else}
		<div class="record-table">
			{#each allMistakes as m (m.key)}
				<div class="rec-row" class:chronic-row={m.missCount >= 2}>
					<div class="mistake-left">
						<span class="miss-badge mono" class:is-chronic={m.missCount >= 2}>{m.missCount}×</span>
						{#if m.audioText}
							<button
								type="button"
								class="mini-audio"
								onclick={() => speakJapanese(m.audioText ?? '')}
							>
								🔊
							</button>
						{/if}
						<div>
							<div class="m-line">
								<strong>{m.label}</strong> → <span class="m-exp">{m.expected}</span>
							</div>
							<span class="rec-meta">
								Last wrong: <code>{m.lastWrongInput}</code> · {m.category}
							</span>
						</div>
					</div>
					<button type="button" class="btn btn-ghost btn-xs" onclick={() => dismissMistake(m.key)}>
						Clear
					</button>
				</div>
			{/each}
		</div>
	{/if}
</section>

{#if transcript.attempts.length > 0}
	<section class="panel card">
		<div class="panel-head">
			<h2>Full Attempt Ledger (Unedited)</h2>
		</div>
		<div class="record-table">
			{#each transcript.attempts as att}
				{@const def = getAssessmentById(att.assessmentId)}
				<div class="rec-row">
					<div class="rec-main">
						<strong>{def.title}</strong>
						<span class="rec-meta mono">
							{new Date(att.date).toLocaleString()}
							{#if att.examinerNote} · {att.examinerNote}{/if}
						</span>
					</div>
					<div class="rec-right">
						<span
							class="badge"
							class:badge-success={att.passed}
							class:badge-primary={!att.passed}
						>
							{att.passed ? 'PASS' : 'FAIL'} · {att.letterGrade} ({att.finalPercent}%)
						</span>
						<a href={`${base}/exam?review=${att.date}`} class="btn btn-ghost btn-xs">
							Review →
						</a>
					</div>
				</div>
			{/each}
		</div>
	</section>
{/if}

<style>
	.t-header {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 1.25rem;
	}

	.t-header h1 {
		font-size: 1.7rem;
	}

	.sub-jp {
		font-size: 1.05rem;
		color: var(--primary);
		margin-left: 0.35rem;
	}

	.t-sub {
		font-size: 0.92rem;
		color: var(--text-secondary);
		margin-top: 0.2rem;
	}

	.n5-meter {
		padding: 1.35rem 1.55rem;
		margin-bottom: 1.25rem;
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}

	.n5-meter-top {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.n5-meter-top h2 {
		font-size: 1.45rem;
		margin-top: 0.15rem;
	}

	.n5-formula {
		font-size: 0.74rem;
		color: var(--text-muted);
	}

	.n5-bar {
		height: 10px;
		border-radius: 999px;
		background: var(--surface-alt);
		overflow: hidden;
	}

	.n5-fill {
		height: 100%;
		background: var(--primary);
		transition: width 0.3s ease;
	}

	.n5-pillars {
		display: flex;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
		font-size: 0.84rem;
		color: var(--text-secondary);
	}

	.standing-card {
		padding: 1.35rem 1.55rem;
		margin-bottom: 1.25rem;
		border-left: 4px solid var(--border-strong);
	}

	.standing-card.tone-fail {
		border-left-color: var(--primary);
		background: color-mix(in srgb, var(--primary-soft) 55%, var(--surface));
	}

	.standing-card.tone-warn {
		border-left-color: var(--warn);
		background: color-mix(in srgb, var(--warn-soft) 45%, var(--surface));
	}

	.standing-card.tone-ok {
		border-left-color: var(--success);
		background: color-mix(in srgb, var(--success-soft) 45%, var(--surface));
	}

	.standing-top {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin-bottom: 0.45rem;
	}

	.standing-label {
		font-size: 0.82rem;
		font-weight: 700;
		letter-spacing: 0.05em;
	}

	.standing-grade {
		font-size: 0.86rem;
		font-weight: 700;
	}

	.standing-verdict {
		font-size: 0.96rem;
		line-height: 1.55;
	}

	.audit-card {
		padding: 1.35rem 1.55rem;
		margin-bottom: 1.25rem;
		border-color: var(--primary);
	}

	.audit-head {
		display: flex;
		align-items: center;
		gap: 0.65rem;
		margin-bottom: 0.7rem;
	}

	.audit-live {
		font-size: 0.78rem;
		color: var(--text-muted);
	}

	.audit-body {
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
		font-size: 0.96rem;
		line-height: 1.6;
	}

	.audit-err {
		color: var(--primary);
		font-size: 0.9rem;
	}

	.metrics-grid {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 0.75rem;
		margin-bottom: 1.4rem;
	}

	.metric {
		padding: 1rem 1.1rem;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}

	.m-label {
		font-size: 0.72rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-muted);
		font-weight: 600;
	}

	.metric strong {
		font-size: 1.3rem;
	}

	.m-note {
		font-size: 0.76rem;
		color: var(--text-secondary);
	}

	.panel {
		padding: 1.3rem 1.45rem;
		margin-bottom: 1.25rem;
	}

	.panel-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 0.9rem;
	}

	.panel-head h2 {
		font-size: 1.12rem;
	}

	.panel-sub {
		font-size: 0.82rem;
		color: var(--text-secondary);
		margin-top: 0.15rem;
	}

	.bad-c {
		color: var(--primary);
	}

	.record-table {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}

	.rec-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.85rem;
		padding: 0.7rem 0.9rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		border: 1px solid var(--border);
		flex-wrap: wrap;
	}

	.rec-row.chronic-row {
		border-color: color-mix(in srgb, var(--primary) 50%, var(--border));
		background: color-mix(in srgb, var(--primary-soft) 45%, var(--surface));
	}

	.rec-main {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
	}

	.rec-meta {
		font-size: 0.78rem;
		color: var(--text-muted);
	}

	.rec-right {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		flex-wrap: wrap;
	}

	.rec-breakdown {
		font-size: 0.78rem;
		color: var(--text-secondary);
	}

	.mistake-left {
		display: flex;
		align-items: center;
		gap: 0.65rem;
	}

	.miss-badge {
		min-width: 2.1rem;
		text-align: center;
		padding: 0.18rem 0.4rem;
		border-radius: 6px;
		font-size: 0.78rem;
		font-weight: 700;
		background: var(--surface);
		border: 1px solid var(--border-strong);
	}

	.miss-badge.is-chronic {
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
	}

	.m-line {
		font-size: 0.95rem;
	}

	.m-exp {
		color: var(--primary);
		font-weight: 600;
	}

	.empty-msg {
		font-size: 0.88rem;
		color: var(--text-secondary);
		padding: 0.5rem 0;
	}

	.btn-sm {
		padding: 0.38rem 0.72rem;
		font-size: 0.82rem;
	}

	.btn-xs {
		padding: 0.26rem 0.58rem;
		font-size: 0.76rem;
	}

	@media (max-width: 820px) {
		.metrics-grid {
			grid-template-columns: repeat(2, 1fr);
		}
	}
</style>
