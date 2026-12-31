<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import { page } from '$app/stores';
	import { speakJapanese } from '$lib/audio';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import {
		FREE_CONVERSATIONS, N4_MANDATORY_CONVERSATIONS, N5_MANDATORY_CONVERSATIONS,
		createDefaultConversationState, extractConversationMeta, getConversationById,
		getNextDueMandatoryConversation, isConversationUnlocked, loadConversationState,
		saveConversationState, type ConversationMessage, type ConversationScenario, type ConversationState
	} from '$lib/conversations';
	import { computeLearnerKnowledgeProfile } from '$lib/learnerProfile';
	import { loadMasteryMap, loadMistakeLog, logMistake, type MasteryMap } from '$lib/masteryStore';
	import { createDefaultPathProgress, getUnlockedKanjiSet, loadPathProgress, type PathProgress } from '$lib/pathStore';
	import { loadSocraticState } from '$lib/socratic';
	import { streamConversationTurn } from '$lib/tutorClient';
	import { extractMistakesAndTag, stripStreamingTags } from '$lib/utils';
	import KanaInput from '$lib/components/KanaInput.svelte';
	import SocraticGrammarCoach from '$lib/components/SocraticGrammarCoach.svelte';
	import type { InputMode } from '$lib/kanaIme';

	let tutorTab = $state<'conversations' | 'grammar'>('conversations');
	let convState = $state<ConversationState>(createDefaultConversationState());
	let pathProg = $state<PathProgress>(createDefaultPathProgress());
	let masteryMap = $state<MasteryMap>({});
	let activeScenarioId = $state<string>(N5_MANDATORY_CONVERSATIONS[0].id);

	let input = $state('');
	let imeMode = $state<InputMode>('hiragana');
	let inputEl = $state<KanaInput | null>(null);
	let chatScrollEl = $state<HTMLDivElement | null>(null);
	let isStreaming = $state(false);
	let streamingText = $state('');
	let offlineActive = $state(false);
	let showStarters = $state(false);
	let revealedGloss = $state<Record<string, boolean>>({});
	let streamAbort: AbortController | null = null;

	onDestroy(() => { streamAbort?.abort(); });

	let activeScenario = $derived(getConversationById(activeScenarioId));
	let messages = $derived(convState.threads[activeScenario.id] ?? []);
	let userTurnCount = $derived(messages.filter((m) => m.role === 'user').length);
	let metObjectives = $derived(new Set(convState.objectivesByScenario[activeScenario.id] ?? []));
	let completion = $derived(convState.completed[activeScenario.id] ?? null);
	let dueMandatory = $derived(getNextDueMandatoryConversation(pathProg, convState));
	let n5CompletedCount = $derived(N5_MANDATORY_CONVERSATIONS.filter((c) => Boolean(convState.completed[c.id])).length);

	function loadAll() {
		convState = loadConversationState();
		pathProg = loadPathProgress();
		masteryMap = loadMasteryMap();
	}

	onMount(() => {
		loadAll();
		const qConv = $page.url.searchParams.get('conv');
		const qStage = $page.url.searchParams.get('stage');
		const qPrompt = $page.url.searchParams.get('prompt');

		if (qStage || qPrompt) {
			tutorTab = 'grammar';
		} else if (qConv) {
			tutorTab = 'conversations';
			activeScenarioId = getConversationById(qConv).id;
		} else {
			tutorTab = 'conversations';
			const due = getNextDueMandatoryConversation(pathProg, convState);
			if (due) activeScenarioId = due.id;
			else {
				const curUnit = pathProg.currentUnitIndex + 1;
				activeScenarioId = curUnit < 6 ? FREE_CONVERSATIONS[0].id : N5_MANDATORY_CONVERSATIONS[0].id;
			}
		}

		if (tutorTab === 'conversations' && !(convState.threads[activeScenarioId] ?? []).length) {
			void runPartnerTurn(activeScenarioId, []);
		} else {
			void scrollToBottom();
		}

		const onSync = () => { if (!isStreaming) loadAll(); };
		window.addEventListener(SYNC_UPDATED_EVENT, onSync);
		return () => window.removeEventListener(SYNC_UPDATED_EVENT, onSync);
	});

	async function scrollToBottom() {
		await tick();
		if (chatScrollEl) chatScrollEl.scrollTop = chatScrollEl.scrollHeight;
	}

	function persist(next: ConversationState) {
		convState = next;
		saveConversationState(next);
	}

	function selectScenario(sc: ConversationScenario) {
		streamAbort?.abort();
		isStreaming = false;
		streamingText = '';
		offlineActive = false;
		showStarters = false;
		activeScenarioId = sc.id;
		if (!(convState.threads[sc.id] ?? []).length) {
			void runPartnerTurn(sc.id, []);
		} else {
			void scrollToBottom();
		}
	}

	function restartScenario() {
		streamAbort?.abort();
		isStreaming = false;
		streamingText = '';
		offlineActive = false;
		const nextThreads = { ...convState.threads, [activeScenario.id]: [] };
		const nextObj = { ...convState.objectivesByScenario, [activeScenario.id]: [] };
		persist({ ...convState, threads: nextThreads, objectivesByScenario: nextObj });
		void runPartnerTurn(activeScenario.id, []);
	}

	async function sendReply(override?: string) {
		const text = (override ?? input).trim();
		if (!text || isStreaming) return;
		input = '';
		showStarters = false;
		const userMsg: ConversationMessage = {
			id: crypto.randomUUID(),
			role: 'user',
			content: text,
			timestamp: Date.now()
		};
		const nextHistory = [...messages, userMsg];
		persist({
			...convState,
			threads: { ...convState.threads, [activeScenario.id]: nextHistory }
		});
		await scrollToBottom();
		await runPartnerTurn(activeScenario.id, nextHistory);
	}

	async function runPartnerTurn(scenarioId: string, history: ConversationMessage[]) {
		streamAbort?.abort();
		const ctrl = new AbortController();
		streamAbort = ctrl;
		isStreaming = true;
		streamingText = '';

		try {
			const sc = getConversationById(scenarioId);
			const freshPath = loadPathProgress();
			const freshMastery = loadMasteryMap();
			pathProg = freshPath;
			masteryMap = freshMastery;

			const targetOrder = sc.requiredAfterUnitOrder > 0 ? sc.requiredAfterUnitOrder : Math.max(6, freshPath.currentUnitIndex + 1);
			const profile = computeLearnerKnowledgeProfile(freshPath, freshMastery, {
				includeUnitOrder: sc.jlpt === 'N4' ? 12 : targetOrder,
				maxUnitOrder: sc.jlpt === 'N4' ? 12 : targetOrder,
				overrides: loadSocraticState().knowledgeOverrides
			});

			const { text: raw, offline } = await streamConversationTurn(
				{
					scenarioId,
					messages: history.map((m) => ({ role: m.role, content: m.content })),
					completedUnitIds: profile.completedUnitIds,
					currentPathUnitOrder: profile.currentUnitOrder,
					unlockedKanji: [...getUnlockedKanjiSet(freshPath)],
					learnerProfile: profile
				},
				(full) => {
					streamingText = stripStreamingTags(full, ['conv_state', 'mistake']);
					void scrollToBottom();
				},
				ctrl.signal
			);

			if (ctrl.signal.aborted || activeScenarioId !== scenarioId) return;
			offlineActive = offline;

			const { clean: withoutMistakes, mistakes } = extractMistakesAndTag<Record<string, unknown>>(raw, 'unused_tag_noop');
			for (const m of mistakes) {
				logMistake(loadMistakeLog(), {
					key: `conv:${m.label.toLowerCase()}`,
					label: m.label,
					expected: m.expected,
					category: 'concept',
					wrongInput: m.wrongInput
				});
			}

			const { cleanJp, meta } = extractConversationMeta(withoutMistakes);
			const replyText = cleanJp || 'はい、わかりました！ もう少し おしえて ください。';
			const botMsg: ConversationMessage = {
				id: crypto.randomUUID(),
				role: 'assistant',
				content: replyText,
				englishGloss: meta?.englishGloss?.trim() || undefined,
				coachTip: meta?.coachTip?.trim() || undefined,
				timestamp: Date.now()
			};

			const prevMet = convState.objectivesByScenario[scenarioId] ?? [];
			const nextMet = Array.isArray(meta?.objectivesMet)
				? [...new Set([...prevMet, ...meta.objectivesMet.filter((n) => typeof n === 'number' && n >= 0 && n < sc.missions.length)])]
				: prevMet;

			const nextHistory = [...history, botMsg];
			const nextUserTurns = nextHistory.filter((m) => m.role === 'user').length;
			const didPass = Boolean(meta?.passed) || (nextUserTurns >= sc.minTurns + 1 && nextMet.length >= Math.max(2, sc.missions.length - 1));

			const nextCompleted = { ...convState.completed };
			if (didPass && !nextCompleted[scenarioId]) {
				nextCompleted[scenarioId] = {
					completedAt: Date.now(),
					turns: nextUserTurns,
					summary: meta?.summary?.trim() || `Completed ${nextUserTurns} natural Japanese turns in ${sc.title}.`,
					objectivesMet: nextMet
				};
			}

			persist({
				...convState,
				completed: nextCompleted,
				threads: { ...convState.threads, [scenarioId]: nextHistory },
				objectivesByScenario: { ...convState.objectivesByScenario, [scenarioId]: nextMet }
			});

			if (convState.autoSpeak) speakJapanese(replyText);
		} finally {
			if (streamAbort === ctrl) {
				isStreaming = false;
				streamingText = '';
				await scrollToBottom();
				await tick();
				inputEl?.focus();
			}
		}
	}

	function toggleGloss(id: string) {
		revealedGloss = { ...revealedGloss, [id]: !revealedGloss[id] };
	}

	function scenarioStatus(sc: ConversationScenario): 'done' | 'due' | 'open' | 'locked' {
		if (convState.completed[sc.id]) return 'done';
		if (sc.kind === 'free') return 'open';
		if (isConversationUnlocked(sc, pathProg)) return 'due';
		return 'locked';
	}
</script>

<svelte:head><title>Conversations · 日本語</title></svelte:head>

<header class="page-head" style="margin-bottom:0.9rem">
	<div>
		<h1>Japanese Conversations <span class="sub-jp">実践会話</span></h1>
		<p class="page-desc">Real back-and-forth Japanese dialogue scoped strictly to what you’ve learned. Mandatory conversations unlock every 2 units on your Fluency Path.</p>
	</div>
	<div class="seg-toggle" role="tablist" aria-label="Tutor Mode">
		<button type="button" role="tab" aria-selected={tutorTab === 'conversations'} class:active={tutorTab === 'conversations'} onclick={() => { tutorTab = 'conversations'; if (!messages.length) void runPartnerTurn(activeScenario.id, []); }}>
			Conversations ({n5CompletedCount}/{N5_MANDATORY_CONVERSATIONS.length} N5)
		</button>
		<button type="button" role="tab" aria-selected={tutorTab === 'grammar'} class:active={tutorTab === 'grammar'} onclick={() => (tutorTab = 'grammar')}>
			Grammar Coach
		</button>
	</div>
</header>

{#if tutorTab === 'grammar'}
	<SocraticGrammarCoach />
{:else}
	{#if dueMandatory && dueMandatory.id !== activeScenario.id}
		<div class="panel card accent-banner" style="padding:0.85rem 1.05rem;margin-bottom:0.95rem">
			<div class="panel-head">
				<div>
					<span class="badge badge-primary">MANDATORY PATH CONVERSATION DUE</span>
					<strong style="margin-left:0.45rem">{dueMandatory.title}</strong>
					<span class="rec-meta" style="margin-left:0.4rem">({dueMandatory.blocksUnitOrder ? `Required before Unit ${dueMandatory.blocksUnitOrder}` : 'Required for N5 completion'})</span>
				</div>
				<button type="button" class="btn btn-primary btn-sm" onclick={() => selectScenario(dueMandatory!)}>Open Required Chat →</button>
			</div>
		</div>
	{/if}

	<div class="conv-layout">
		<!-- Main Back-and-Forth Dialogue Pane -->
		<section class="conv-panel card">
			<header class="conv-header">
				<div>
					<div class="chip-row" style="margin-bottom:0.2rem">
						<span class="badge" class:badge-primary={activeScenario.kind === 'mandatory' && activeScenario.jlpt === 'N5'} class:badge-indigo={activeScenario.jlpt === 'N4'}>
							{activeScenario.kind === 'mandatory' ? `${activeScenario.jlpt} Mandatory` : 'Free Practice'}
						</span>
						<span class="badge" class:badge-success={!offlineActive} class:badge-warn={offlineActive}>
							{offlineActive ? 'Offline Dialogue' : 'Live Japanese Partner'}
						</span>
						<span class="mono rec-meta">Turns: {userTurnCount}/{activeScenario.minTurns}</span>
					</div>
					<h2 class="conv-title">{activeScenario.partnerName} · {activeScenario.title} <span class="sub-jp">{activeScenario.jp}</span></h2>
					<p class="rec-meta">{activeScenario.setting}</p>
				</div>
				<div class="head-actions">
					<button type="button" class="btn btn-ghost btn-xs" class:btn-primary={convState.autoSpeak}
						onclick={() => persist({ ...convState, autoSpeak: !convState.autoSpeak })}>
						{convState.autoSpeak ? '🔊 Auto-Audio On' : '🔇 Auto-Audio Off'}
					</button>
					<button type="button" class="btn btn-ghost btn-xs" class:btn-primary={convState.showGlossDefault}
						onclick={() => persist({ ...convState, showGlossDefault: !convState.showGlossDefault })}>
						{convState.showGlossDefault ? 'English: Shown' : 'English: Tap to Peek'}
					</button>
					<button type="button" class="btn btn-sm" onclick={restartScenario} disabled={isStreaming}>Restart</button>
				</div>
			</header>

			<!-- Mission Objectives Strip -->
			<div class="missions-bar">
				<span class="stat-label" style="margin-right:0.2rem">Goals:</span>
				{#each activeScenario.missions as mission, idx}
					<span class="mission-pill" class:met={metObjectives.has(idx)}>
						<span class="mono">{metObjectives.has(idx) ? '✓' : '○'}</span>
						<span>{mission}</span>
					</span>
				{/each}
			</div>

			<!-- Live Back-and-Forth Message Stream -->
			<div class="chat-stream" bind:this={chatScrollEl}>
				{#each messages as msg (msg.id)}
					<article class="msg" class:user={msg.role === 'user'} class:assistant={msg.role === 'assistant'}>
						<div class="msg-meta">
							<span>{msg.role === 'assistant' ? activeScenario.partnerName : 'You'}</span>
							{#if msg.role === 'assistant'}
								<button type="button" class="speak-pill" onclick={() => speakJapanese(msg.content)} title="Listen to Japanese">🔊 Listen</button>
								{#if msg.englishGloss}
									<button type="button" class="speak-pill" onclick={() => toggleGloss(msg.id)}>
										{convState.showGlossDefault || revealedGloss[msg.id] ? 'Hide English' : 'English'}
									</button>
								{/if}
							{/if}
						</div>
						<div class="msg-bubble conv-bubble">
							<p class="msg-line" class:jp-display={msg.role === 'assistant'}>{msg.content}</p>
							{#if msg.role === 'assistant' && msg.englishGloss && (convState.showGlossDefault || revealedGloss[msg.id])}
								<p class="gloss-line">{msg.englishGloss}</p>
							{/if}
						</div>
						{#if msg.coachTip}
							<div class="coach-tip"><strong>Coach tip:</strong> {msg.coachTip}</div>
						{/if}
					</article>
				{/each}

				{#if isStreaming}
					<article class="msg assistant">
						<div class="msg-meta"><span>{activeScenario.partnerName}</span><span>typing…</span></div>
						<div class="msg-bubble conv-bubble">
							<p class="msg-line jp-display">{streamingText || '…'}</p>
						</div>
					</article>
				{/if}
			</div>

			{#if completion}
				<div class="fb-banner ok" style="margin:0.75rem 1rem 0;border-radius:var(--radius-sm)">
					<div>
						<span class="badge badge-success">Conversation Milestone Complete ✓</span>
						<p style="margin-top:0.25rem;font-size:0.86rem">
							{completion.summary}
							{#if activeScenario.blocksUnitOrder}
								<strong> Unit {activeScenario.blocksUnitOrder} is now unlocked on your Path!</strong>
							{/if}
						</p>
					</div>
					<a href={`${base}/`} class="btn btn-primary btn-sm">Back to Path →</a>
				</div>
			{/if}

			{#if showStarters}
				<div class="starter-drawer">
					<span class="rec-meta" style="font-weight:600">Useful patterns you can adapt:</span>
					<div class="chip-row">
						{#each activeScenario.starterPhrases as ph}
							<button type="button" class="starter-chip" onclick={() => { input = ph; showStarters = false; inputEl?.focus(); }}>{ph}</button>
						{/each}
					</div>
				</div>
			{/if}

			<form class="chat-composer" onsubmit={(e) => { e.preventDefault(); void sendReply(); }}>
				<KanaInput
					bind:this={inputEl}
					bind:value={input}
					bind:mode={imeMode}
					multiline
					rows={2}
					onsubmit={() => void sendReply()}
					placeholder={`Reply to ${activeScenario.partnerName} in Japanese (Hiragana IME active — Enter to send)…`}
					disabled={isStreaming}
				/>
				<div class="head-actions">
					<button type="button" class="btn btn-ghost btn-sm" onclick={() => (showStarters = !showStarters)}>
						{showStarters ? 'Hide Nudge' : 'Need a nudge?'}
					</button>
					<button type="submit" class="btn btn-primary" disabled={isStreaming || !input.trim()}>Send</button>
				</div>
			</form>
		</section>

		<!-- Scenario Sidebar -->
		<aside class="conv-sidebar">
			<div class="card side-card">
				<div class="panel-head">
					<h3>Mandatory N5 Path Chats</h3>
					<span class="badge badge-primary mono">{n5CompletedCount}/{N5_MANDATORY_CONVERSATIONS.length}</span>
				</div>
				<p class="rec-meta">Required back-and-forth conversations spaced every 2 units from Unit 6 onward.</p>
				<div class="sc-list">
					{#each N5_MANDATORY_CONVERSATIONS as sc (sc.id)}
						{@const st = scenarioStatus(sc)}
						<button type="button" class="sc-item" class:selected={activeScenario.id === sc.id} class:done={st === 'done'} class:due={st === 'due'} onclick={() => selectScenario(sc)}>
							<div class="panel-head">
								<strong>{sc.order}. {sc.title}</strong>
								<span class="badge" class:badge-success={st === 'done'} class:badge-primary={st === 'due'}>
									{st === 'done' ? 'Done ✓' : st === 'due' ? 'DUE' : `After U${sc.requiredAfterUnitOrder}`}
								</span>
							</div>
							<span class="rec-meta">{sc.partnerName} · {sc.jp}</span>
						</button>
					{/each}
				</div>
			</div>

			<div class="card side-card">
				<div class="panel-head">
					<h3>Stage 2 · JLPT N4 Chats</h3>
					<span class="badge badge-indigo">N4</span>
				</div>
				<div class="sc-list">
					{#each N4_MANDATORY_CONVERSATIONS as sc (sc.id)}
						{@const st = scenarioStatus(sc)}
						<button type="button" class="sc-item" class:selected={activeScenario.id === sc.id} class:done={st === 'done'} onclick={() => selectScenario(sc)}>
							<div class="panel-head">
								<strong>{sc.title}</strong>
								<span class="badge" class:badge-success={st === 'done'} class:badge-indigo={st !== 'done'}>
									{st === 'done' ? 'Done ✓' : 'N4'}
								</span>
							</div>
							<span class="rec-meta">{sc.partnerName} · {sc.jp}</span>
						</button>
					{/each}
				</div>
			</div>

			<div class="card side-card">
				<h3>Open Free-Talk Scenarios</h3>
				<p class="rec-meta">Chat anytime — automatically stays inside your current learned grammar & script.</p>
				<div class="sc-list">
					{#each FREE_CONVERSATIONS as sc (sc.id)}
						<button type="button" class="sc-item" class:selected={activeScenario.id === sc.id} onclick={() => selectScenario(sc)}>
							<strong>{sc.title}</strong>
							<span class="rec-meta">{sc.partnerName} · {sc.jp}</span>
						</button>
					{/each}
				</div>
			</div>
		</aside>
	</div>
{/if}

<style>
	.conv-layout { display: grid; grid-template-columns: minmax(0, 1.65fr) minmax(300px, 0.9fr); gap: 1.15rem; align-items: start; }
	.conv-panel { display: flex; flex-direction: column; height: calc(100vh - 11.5rem); min-height: 540px; overflow: hidden; }
	.conv-header { padding: 0.85rem 1.05rem; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: flex-start; gap: 0.8rem; flex-wrap: wrap; }
	.conv-title { font-size: 1.08rem; }
	.missions-bar { padding: 0.55rem 1.05rem; background: var(--surface-alt); border-bottom: 1px solid var(--border); display: flex; align-items: center; gap: 0.38rem; flex-wrap: wrap; }
	.mission-pill { display: inline-flex; align-items: center; gap: 0.3rem; padding: 0.18rem 0.56rem; border-radius: 999px; border: 1px solid var(--border-strong); background: var(--surface); font-size: 0.72rem; color: var(--text-secondary); }
	.mission-pill.met { border-color: var(--success); background: var(--success-soft); color: var(--success); font-weight: 600; }
	.conv-bubble { gap: 0.3rem; }
	.gloss-line { font-size: 0.82rem; color: var(--text-secondary); padding-top: 0.28rem; border-top: 1px dashed var(--border-strong); }
	.coach-tip { font-size: 0.78rem; padding: 0.36rem 0.65rem; border-radius: var(--radius-sm); background: color-mix(in srgb, var(--warn-soft) 55%, var(--surface)); border-left: 3px solid var(--warn); color: var(--text); max-width: 92%; }
	.starter-drawer { padding: 0.6rem 1rem; border-top: 1px solid var(--border); background: var(--surface-alt); display: flex; flex-direction: column; gap: 0.4rem; }
	.starter-chip { border: 1px solid var(--border-strong); background: var(--surface); color: var(--text); padding: 0.26rem 0.62rem; border-radius: 999px; font-size: 0.82rem; }
	.starter-chip:hover { border-color: var(--primary); color: var(--primary); }
	.conv-sidebar { display: flex; flex-direction: column; gap: 0.9rem; }
	.side-card { padding: 0.95rem 1rem; display: flex; flex-direction: column; gap: 0.55rem; }
	.side-card h3 { font-size: 0.92rem; font-weight: 700; }
	.sc-list { display: flex; flex-direction: column; gap: 0.4rem; }
	.sc-item { text-align: left; padding: 0.58rem 0.72rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface-alt); color: var(--text); display: flex; flex-direction: column; gap: 0.16rem; font-size: 0.84rem; }
	.sc-item:hover { border-color: var(--primary); }
	.sc-item.selected { border-color: var(--primary); background: var(--primary-soft); }
	.sc-item.done { border-left: 3px solid var(--success); }
	.sc-item.due:not(.selected) { border-color: color-mix(in srgb, var(--primary) 65%, var(--border)); }
	@media (max-width: 960px) { .conv-layout { grid-template-columns: 1fr; } .conv-panel { height: 74vh; } }
</style>
