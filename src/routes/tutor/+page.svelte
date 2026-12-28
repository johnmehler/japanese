<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import { page } from '$app/stores';
	import { CURRICULUM, LEVEL_LABELS, getStageById, renderAsciiSkillMap, type MasteryLevel } from '$lib/data/curriculum';
	import {
		OFFLINE_SOCRATIC_BANK, createDefaultState, exportCompactStateBlock, extractSkillUpdates,
		loadSocraticState, parseCompactStateBlock, saveSocraticState, touchStudyStreak, type SocraticState, type TutorMessage
	} from '$lib/socratic';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import { createDefaultPathProgress, getUnlockedKanjiSet, loadPathProgress, type PathProgress } from '$lib/pathStore';
	import { loadMasteryMap, type MasteryMap } from '$lib/masteryStore';
	import { SKILL_CAPABILITIES, computeLearnerKnowledgeProfile, type SkillCapabilityId } from '$lib/learnerProfile';
	import { streamSocraticTutor } from '$lib/tutorClient';
	import { stripStreamingTags } from '$lib/utils';
	import KanaInput from '$lib/components/KanaInput.svelte';
	import ChatFeed from '$lib/components/ChatFeed.svelte';
	import type { InputMode } from '$lib/kanaIme';

	let tutorState = $state<SocraticState>(createDefaultState());
	let pathProg = $state<PathProgress>(createDefaultPathProgress());
	let masteryMap = $state<MasteryMap>({});
	let input = $state('');
	let isStreaming = $state(false);
	let streamingText = $state('');
	let errorBanner = $state<string | null>(null);
	let offlineMode = $state(false);
	let offlineIndex = $state(0);
	let offlineAttempts = $state(0);
	let showResumeModal = $state(false);
	let resumeDraft = $state('');
	let copiedAscii = $state(false);
	let chatContainer = $state<HTMLDivElement | null>(null);
	let imeMode = $state<InputMode>('en');
	let textareaEl = $state<KanaInput | null>(null);
	let streamAbort: AbortController | null = null;
	let copiedTimer: ReturnType<typeof setTimeout> | null = null;

	onDestroy(() => { streamAbort?.abort(); if (copiedTimer) clearTimeout(copiedTimer); });

	let activeStage = $derived(getStageById(tutorState.activeStageId));
	let messages = $derived(tutorState.sessions[activeStage.id] ?? []);
	let asciiMap = $derived(renderAsciiSkillMap(activeStage, tutorState.levels, tutorState.currentSubskillId, tutorState.targetLevel));
	let learnerProfile = $derived(computeLearnerKnowledgeProfile(pathProg, masteryMap, { overrides: tutorState.knowledgeOverrides }));
	let hasManualOverrides = $derived(Object.keys(tutorState.knowledgeOverrides ?? {}).length > 0);
	let knownCapCount = $derived(SKILL_CAPABILITIES.filter((c) => learnerProfile.capabilities[c.id]).length);

	onMount(() => {
		const loaded = loadSocraticState();
		pathProg = loadPathProgress();
		masteryMap = loadMasteryMap();
		const urlStage = $page.url.searchParams.get('stage');
		const urlPrompt = $page.url.searchParams.get('prompt');
		let stageChanged = false;
		if (urlStage && CURRICULUM.some((s) => s.id === urlStage) && loaded.activeStageId !== urlStage) {
			loaded.activeStageId = urlStage;
			stageChanged = true;
		}
		tutorState = loaded;
		if (stageChanged) saveSocraticState(tutorState);

		if (urlPrompt?.trim()) sendUserMessage(urlPrompt.trim());
		else if (!(tutorState.sessions[tutorState.activeStageId] ?? []).length) startStageDiagnostic();
		else scrollToBottom();

		const onSync = () => { if (!isStreaming) { tutorState = loadSocraticState(); pathProg = loadPathProgress(); masteryMap = loadMasteryMap(); } };
		window.addEventListener(SYNC_UPDATED_EVENT, onSync);
		return () => window.removeEventListener(SYNC_UPDATED_EVENT, onSync);
	});

	async function scrollToBottom() { await tick(); if (chatContainer) chatContainer.scrollTop = chatContainer.scrollHeight; }
	function persist(next: SocraticState) { tutorState = next; saveSocraticState(next); }
	function appendMessage(stageId: string, msg: TutorMessage) {
		persist(touchStudyStreak({ ...tutorState, sessions: { ...tutorState.sessions, [stageId]: [...(tutorState.sessions[stageId] ?? []), msg] } }));
		scrollToBottom();
	}

	function abortReset() { streamAbort?.abort(); isStreaming = false; streamingText = ''; errorBanner = null; offlineIndex = 0; offlineAttempts = 0; }

	function selectStage(stageId: string) {
		abortReset();
		persist({ ...tutorState, activeStageId: stageId, currentSubskillId: null });
		if (!(tutorState.sessions[stageId] ?? []).length) startStageDiagnostic(); else scrollToBottom();
	}

	function resetCurrentStageSession() {
		abortReset();
		persist({ ...tutorState, currentSubskillId: null, sessions: { ...tutorState.sessions, [activeStage.id]: [] } });
		startStageDiagnostic();
	}

	function toggleKnowledgeOverride(capId: SkillCapabilityId) {
		persist({ ...tutorState, knowledgeOverrides: { ...(tutorState.knowledgeOverrides ?? {}), [capId]: !learnerProfile.capabilities[capId] } });
	}

	function handleOfflineTurn(userText?: string) {
		const bank = OFFLINE_SOCRATIC_BANK[activeStage.id] ?? OFFLINE_SOCRATIC_BANK['particles-syntax'];
		const cur = bank[offlineIndex % bank.length];
		const post = (content: string, levelChanges?: TutorMessage['levelChanges']) =>
			appendMessage(activeStage.id, { id: crypto.randomUUID(), role: 'assistant', timestamp: Date.now(), content, levelChanges });

		if (!userText) {
			post(`Offline Socratic Mode active for **${activeStage.title} (${activeStage.japaneseTitle})**.\n\nI'll ask you a short sequence of diagnostic questions — one at a time — to test your reasoning.\n\n${cur.question}`);
			persist({ ...tutorState, currentSubskillId: cur.subskillId });
			return;
		}
		if (userText.toLowerCase().trim() === 'just tell me') {
			offlineAttempts = 0; offlineIndex = (offlineIndex + 1) % bank.length;
			const nxt = bank[offlineIndex];
			post(`${cur.explanation}\n\nLet's test the next concept:\n\n${nxt.question}`);
			persist({ ...tutorState, currentSubskillId: nxt.subskillId });
			return;
		}
		if (cur.acceptPatterns.some((re) => re.test(userText))) {
			const oldLevel = (tutorState.levels[cur.subskillId] ?? 0) as MasteryLevel;
			const newLevel = Math.min(5, oldLevel + 1) as MasteryLevel;
			offlineAttempts = 0; offlineIndex = (offlineIndex + 1) % bank.length;
			const nxt = bank[offlineIndex];
			const levels = { ...tutorState.levels, [cur.subskillId]: newLevel };
			persist({ ...tutorState, levels, currentSubskillId: nxt.subskillId });
			post(`Exact. ${cur.explanation}\n\n\`\`\`\n${renderAsciiSkillMap(activeStage, levels, nxt.subskillId, tutorState.targetLevel)}\n\`\`\`\n\nNext question:\n\n${nxt.question}`, [{ subskillId: cur.subskillId, oldLevel, newLevel }]);
		} else if (++offlineAttempts >= 2) {
			offlineAttempts = 0;
			post(`${cur.explanation}\n\nNow re-test this in your own words: why does that distinction matter in Japanese?`);
		} else {
			post(`Not quite. ${cur.probeOnWrong}`);
		}
	}

	async function startStageDiagnostic() { if (offlineMode) handleOfflineTurn(); else await runTutorTurn([]); }

	async function sendUserMessage(rawText?: string) {
		const text = (rawText ?? input).trim();
		if (!text || isStreaming) return;
		input = ''; errorBanner = null;
		const lower = text.toLowerCase();
		const pushUser = () => { const m: TutorMessage = { id: crypto.randomUUID(), role: 'user', content: text, timestamp: Date.now() }; appendMessage(activeStage.id, m); return m; };
		const pushBot = (stageId: string, content: string) => appendMessage(stageId, { id: crypto.randomUUID(), role: 'assistant', content, timestamp: Date.now() });

		if (lower === 'show progress') { pushUser(); pushBot(activeStage.id, `\`\`\`\n${asciiMap}\n\`\`\`\n\nTarget mastery is ${tutorState.targetLevel}/5. Ready to continue with your current focus, or would you like to switch subskills?`); return; }
		if (lower === 'save state') { pushUser(); pushBot(activeStage.id, `Copy this compact state block to resume later with \`resume from:\`:\n\n\`\`\`\n${exportCompactStateBlock(tutorState, activeStage)}\n\`\`\``); return; }
		if (lower.startsWith('resume from:')) {
			pushUser();
			const parsed = parseCompactStateBlock(text, tutorState);
			if (parsed) {
				persist(parsed.state);
				const st = getStageById(parsed.stageId);
				pushBot(st.id, `State restored for **${st.title}**.\n\n\`\`\`\n${renderAsciiSkillMap(st, parsed.state.levels, parsed.state.currentSubskillId, parsed.state.targetLevel)}\n\`\`\`\n\nReady to pick up where we left off?`);
			} else pushBot(activeStage.id, 'Could not parse a saved state block. Make sure it includes `stage:` and `levels:` lines from `save state`.');
			return;
		}
		if (lower === 'harder' || lower === 'easier') persist({ ...tutorState, difficulty: lower });

		const userMsg = pushUser();
		const nextHistory = [...messages.slice(0, -1), userMsg];
		if (offlineMode) handleOfflineTurn(text);
		else await runTutorTurn(nextHistory);
	}

	async function runTutorTurn(history: TutorMessage[]) {
		streamAbort?.abort();
		const ctrl = new AbortController();
		streamAbort = ctrl;
		const targetStageId = activeStage.id;
		isStreaming = true; streamingText = ''; errorBanner = null;

		try {
			pathProg = loadPathProgress();
			masteryMap = loadMasteryMap();
			const freshProfile = computeLearnerKnowledgeProfile(pathProg, masteryMap, { overrides: tutorState.knowledgeOverrides });
			const fullRaw = await streamSocraticTutor({
				messages: history.map((m) => ({ role: m.role, content: m.content })),
				stageId: targetStageId, levels: tutorState.levels, currentSubskillId: tutorState.currentSubskillId,
				targetLevel: tutorState.targetLevel, difficulty: tutorState.difficulty, notes: tutorState.notes,
				completedUnitIds: freshProfile.completedUnitIds, currentPathUnitOrder: freshProfile.currentUnitOrder,
				unlockedKanji: [...getUnlockedKanjiSet(pathProg)], learnerProfile: freshProfile
			}, (full) => { streamingText = stripStreamingTags(full, ['skill_update']); void scrollToBottom(); }, ctrl.signal);

			if (ctrl.signal.aborted || activeStage.id !== targetStageId) return;
			const { cleanText, updates, focusSubskillId, note } = extractSkillUpdates(fullRaw);
			const levelChanges: NonNullable<TutorMessage['levelChanges']> = [];
			const nextLevels = { ...tutorState.levels };
			for (const u of updates) {
				const oldLevel = (nextLevels[u.subskillId] ?? 0) as MasteryLevel;
				if (oldLevel !== u.level) { levelChanges.push({ subskillId: u.subskillId, oldLevel, newLevel: u.level }); nextLevels[u.subskillId] = u.level; }
			}
			persist({
				...tutorState, levels: nextLevels, currentSubskillId: focusSubskillId ?? tutorState.currentSubskillId,
				notes: note ? [...tutorState.notes.filter((n) => n !== note), note].slice(-8) : tutorState.notes
			});
			appendMessage(targetStageId, {
				id: crypto.randomUUID(), role: 'assistant', timestamp: Date.now(),
				content: cleanText || 'Let’s continue. What is your reasoning?',
				levelChanges: levelChanges.length ? levelChanges : undefined
			});
		} catch (err) {
			if (ctrl.signal.aborted) return;
			errorBanner = `Live AI Tutor unavailable (${err instanceof Error ? err.message : 'network error'}). Switched to Offline Socratic Mode so you can keep practicing.`;
			offlineMode = true;
			handleOfflineTurn(undefined);
		} finally {
			if (streamAbort === ctrl) { isStreaming = false; streamingText = ''; await tick(); textareaEl?.focus(); }
		}
	}

	async function copyAsciiMap() {
		try {
			await navigator.clipboard.writeText(asciiMap);
			copiedAscii = true;
			if (copiedTimer) clearTimeout(copiedTimer);
			copiedTimer = setTimeout(() => { copiedAscii = false; copiedTimer = null; }, 1500);
		} catch { /* ignore */ }
	}

	function applyResumeModal() {
		if (!resumeDraft.trim()) return;
		const payload = resumeDraft.trim().toLowerCase().startsWith('resume from:') ? resumeDraft.trim() : `resume from:\n${resumeDraft.trim()}`;
		showResumeModal = false; resumeDraft = '';
		sendUserMessage(payload);
	}
</script>

<div class="tutor-layout">
	<section class="chat-panel card">
		<header class="chat-header">
			<div class="chip-row">
				<label for="stage-select" class="sr-only">Curriculum Stage</label>
				<select id="stage-select" class="stage-select" value={activeStage.id} onchange={(e) => selectStage((e.target as HTMLSelectElement).value)} disabled={isStreaming}>
					{#each CURRICULUM as stage}
						<option value={stage.id}>Stage {stage.number}: {stage.title} ({stage.japaneseTitle})</option>
					{/each}
				</select>
				<span class="badge" class:badge-success={!offlineMode} class:badge-primary={offlineMode}>{offlineMode ? 'Offline Drill' : 'Live AI Socratic'}</span>
			</div>
			<div class="head-actions">
				<div class="seg-toggle" role="group" aria-label="Target Mastery">
					{#each [4, 5] as const as lvl}
						<button type="button" class:active={tutorState.targetLevel === lvl} onclick={() => persist({ ...tutorState, targetLevel: lvl })}>{lvl === 4 ? 'Target 4/5' : 'Full 5/5'}</button>
					{/each}
				</div>
				{#if offlineMode}<button type="button" class="btn btn-sm" onclick={() => { offlineMode = false; errorBanner = null; }}>Retry Live AI</button>{/if}
				<button type="button" class="btn btn-sm" onclick={resetCurrentStageSession} disabled={isStreaming}>Restart Stage</button>
			</div>
		</header>

		{#if errorBanner}<div class="notice-banner" role="status">{errorBanner}</div>{/if}

		<ChatFeed bind:container={chatContainer} {messages} {isStreaming} {streamingText} codeBlocks thinkingText="Formulating next Socratic question…" />

		<div class="command-bar" aria-label="Socratic Tutor Commands">
			<span class="rec-meta" style="font-weight:600">Commands:</span>
			{#each ['show progress', 'harder', 'easier', 'just tell me', 'save state'] as cmd}
				<button type="button" class="cmd-pill mono" onclick={() => sendUserMessage(cmd)} disabled={isStreaming}>{cmd}</button>
			{/each}
			<button type="button" class="cmd-pill mono" onclick={() => (showResumeModal = true)} disabled={isStreaming}>resume from:</button>
		</div>

		<form class="chat-composer" onsubmit={(e) => { e.preventDefault(); sendUserMessage(); }}>
			<KanaInput bind:this={textareaEl} bind:value={input} bind:mode={imeMode} multiline rows={2} onsubmit={() => sendUserMessage()}
				placeholder="Reason through your answer in English or Japanese (Enter to send, Shift+Enter for newline)…" disabled={isStreaming} />
			<button type="submit" class="btn btn-primary" disabled={isStreaming || !input.trim()}>Send</button>
		</form>
	</section>

	<aside class="sidebar">
		<div class="card side-card">
			<div class="panel-head">
				<h3>ASCII Skill Map</h3>
				<button type="button" class="btn btn-ghost btn-xs" onclick={copyAsciiMap}>{copiedAscii ? 'Copied ✓' : 'Copy'}</button>
			</div>
			<pre class="ascii-box mono" style="font-size:0.64rem">{asciiMap}</pre>
			<p class="rec-meta mono" style="font-size:0.66rem">0 unaware · 1 heard · 2 follow · 3 w/ help · 4 independent · 5 teach</p>
		</div>

		<div class="card side-card">
			<div class="panel-head">
				<h3>Stage {activeStage.number} Subskills</h3>
				<span class="badge badge-indigo">{activeStage.jlpt}</span>
			</div>
			<div class="record-table">
				{#each activeStage.subskills as sub}
					{@const lvl = (tutorState.levels[sub.id] ?? 0) as MasteryLevel}
					{@const isFocus = tutorState.currentSubskillId === sub.id}
					<button type="button" class="sub-item" class:focus={isFocus} onclick={() => persist({ ...tutorState, currentSubskillId: sub.id })}>
						<div class="panel-head" style="font-size:0.82rem"><strong>{sub.shortName}</strong><span class="mono rec-meta">{lvl}/5</span></div>
						<div class="progress-bar mini"><div class="progress-fill" style={`width: ${(lvl / 5) * 100}%`}></div></div>
						<span class="rec-meta">{isFocus ? '← current focus' : LEVEL_LABELS[lvl]}</span>
					</button>
				{/each}
			</div>
			{#if activeStage.recommendedDrill}
				<a href={`${base}${activeStage.recommendedDrill}`} class="btn btn-sm" style="width:100%">Open Companion Practice Lab →</a>
			{/if}
		</div>

		<div class="card side-card">
			<div class="panel-head">
				<h3>Tutor Knowledge Guidelines</h3>
				<div class="chip-row">
					<span class="badge badge-indigo">Unit {learnerProfile.currentUnitOrder}</span>
					{#if hasManualOverrides}<button type="button" class="btn btn-ghost btn-xs" onclick={() => persist({ ...tutorState, knowledgeOverrides: {} })}>Reset</button>{/if}
				</div>
			</div>
			<p class="rec-meta">{knownCapCount}/{SKILL_CAPABILITIES.length} skills active · synced from your Path. Click any skill to tell the tutor what you do or don’t know yet.</p>
			{#if learnerProfile.needsPastTenseCatchUp}
				<a href={`${base}/?catchup=past`} class="catchup-link">Polite past tense moved to Units 6–7 — take the 2-min catch-up on Path →</a>
			{/if}
			<div class="cap-grid">
				{#each SKILL_CAPABILITIES as cap (cap.id)}
					{@const known = learnerProfile.capabilities[cap.id]}
					<button type="button" class="cap-pill" class:known class:overridden={tutorState.knowledgeOverrides?.[cap.id] !== undefined}
						onclick={() => toggleKnowledgeOverride(cap.id)} title={`${known ? 'KNOWN (tutor may quiz)' : 'NOT LEARNED YET (off-limits)'} — ${cap.example}. Click to toggle.`}>
						<span class="cap-mark" aria-hidden="true">{known ? '✓' : '✗'}</span>
						<span class="cap-label">{cap.shortLabel}</span>
						<span class="rec-meta mono">U{cap.unitOrder}</span>
					</button>
				{/each}
			</div>
		</div>

		{#if tutorState.notes.length}
			<div class="card side-card">
				<h3>Misconception Notes</h3>
				<ul class="notes-list">{#each tutorState.notes as note}<li>{note}</li>{/each}</ul>
			</div>
		{/if}
	</aside>
</div>

{#if showResumeModal}
	<div class="modal-backdrop" role="dialog" aria-modal="true" aria-label="Resume saved state">
		<div class="modal card">
			<h3>Resume from Saved State</h3>
			<p class="panel-sub">Paste a compact state block generated by <code>save state</code> to restore your mastery levels and focus subskill.</p>
			<textarea bind:value={resumeDraft} rows="7" class="mono modal-textarea" placeholder="=== SOCRATIC STATE ===&#10;stage: particles-syntax&#10;levels: copula-politeness=3, wa-vs-ga=2..."></textarea>
			<div class="modal-actions">
				<button type="button" class="btn" onclick={() => (showResumeModal = false)}>Cancel</button>
				<button type="button" class="btn btn-primary" onclick={applyResumeModal}>Restore & Continue</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.tutor-layout { display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(300px, 0.9fr); gap: 1.15rem; align-items: start; }
	.chat-panel { display: flex; flex-direction: column; height: calc(100vh - 7.5rem); min-height: 540px; overflow: hidden; }
	.chat-header { padding: 0.8rem 1rem; border-bottom: 1px solid var(--border); display: flex; align-items: center; justify-content: space-between; gap: 0.7rem; flex-wrap: wrap; }
	.stage-select { padding: 0.4rem 0.68rem; border-radius: var(--radius-sm); border: 1px solid var(--border-strong); background: var(--surface-alt); color: var(--text); font-size: 0.84rem; font-weight: 600; max-width: 100%; }
	.notice-banner { padding: 0.55rem 1rem; font-size: 0.8rem; background: var(--warn-soft); color: var(--warn); border-bottom: 1px solid var(--border); }
	.command-bar { padding: 0.48rem 1rem; border-top: 1px solid var(--border); background: var(--surface-alt); display: flex; align-items: center; gap: 0.36rem; flex-wrap: wrap; }
	.cmd-pill { padding: 0.2rem 0.56rem; border-radius: 999px; border: 1px solid var(--border-strong); background: var(--surface); color: var(--text-secondary); font-size: 0.72rem; }
	.cmd-pill:hover:not(:disabled) { border-color: var(--primary); color: var(--primary); }
	.sidebar { display: flex; flex-direction: column; gap: 0.95rem; }
	.side-card { padding: 1rem; display: flex; flex-direction: column; gap: 0.65rem; }
	.side-card h3 { font-size: 0.9rem; font-weight: 700; }
	.sub-item { text-align: left; padding: 0.58rem 0.68rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface-alt); color: var(--text); display: flex; flex-direction: column; gap: 0.28rem; }
	.sub-item.focus { border-color: var(--primary); background: var(--primary-soft); }
	.catchup-link { display: block; padding: 0.46rem 0.65rem; border-radius: var(--radius-sm); background: var(--primary-soft); border: 1px solid color-mix(in srgb, var(--primary) 35%, var(--border)); color: var(--primary); font-size: 0.76rem; font-weight: 600; }
	.cap-grid { display: flex; flex-direction: column; gap: 0.32rem; }
	.cap-pill { display: flex; align-items: center; gap: 0.45rem; text-align: left; padding: 0.36rem 0.55rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface-alt); color: var(--text-muted); font-size: 0.75rem; }
	.cap-pill:hover { border-color: var(--border-strong); color: var(--text); }
	.cap-pill.known { background: color-mix(in srgb, var(--success) 10%, var(--surface)); border-color: color-mix(in srgb, var(--success) 35%, var(--border)); color: var(--text); }
	.cap-pill.overridden { border-style: dashed; }
	.cap-mark { width: 1rem; text-align: center; font-weight: 700; flex-shrink: 0; }
	.cap-pill.known .cap-mark { color: var(--success); }
	.cap-label { flex: 1; min-width: 0; line-height: 1.25; }
	.notes-list { padding-left: 1.1rem; display: flex; flex-direction: column; gap: 0.3rem; font-size: 0.8rem; color: var(--text-secondary); }
	.modal-textarea { width: 100%; padding: 0.72rem; border-radius: var(--radius-sm); border: 1px solid var(--border-strong); background: var(--bg); color: var(--text); font-size: 0.78rem; }
	@media (max-width: 960px) { .tutor-layout { grid-template-columns: 1fr; } .chat-panel { height: 74vh; } }
</style>
