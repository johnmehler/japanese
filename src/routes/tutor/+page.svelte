<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import { page } from '$app/stores';
	import {
		CURRICULUM,
		LEVEL_LABELS,
		getStageById,
		renderAsciiSkillMap,
		type MasteryLevel
	} from '$lib/data/curriculum';
	import {
		OFFLINE_SOCRATIC_BANK,
		createDefaultState,
		exportCompactStateBlock,
		extractSkillUpdates,
		loadSocraticState,
		parseCompactStateBlock,
		saveSocraticState,
		touchStudyStreak,
		type SocraticState,
		type TutorMessage
	} from '$lib/socratic';
	import { speakJapanese } from '$lib/audio';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import {
		createDefaultPathProgress,
		getUnlockedKanjiSet,
		loadPathProgress,
		type PathProgress
	} from '$lib/pathStore';
	import { loadMasteryMap, type MasteryMap } from '$lib/masteryStore';
	import {
		SKILL_CAPABILITIES,
		computeLearnerKnowledgeProfile,
		type SkillCapabilityId
	} from '$lib/learnerProfile';
	import KanaInput from '$lib/components/KanaInput.svelte';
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

	onDestroy(() => {
		streamAbort?.abort();
		if (copiedTimer) clearTimeout(copiedTimer);
	});

	let activeStage = $derived(getStageById(tutorState.activeStageId));
	let messages = $derived(tutorState.sessions[activeStage.id] ?? []);
	let asciiMap = $derived(
		renderAsciiSkillMap(activeStage, tutorState.levels, tutorState.currentSubskillId, tutorState.targetLevel)
	);
	let learnerProfile = $derived(
		computeLearnerKnowledgeProfile(pathProg, masteryMap, {
			overrides: tutorState.knowledgeOverrides
		})
	);
	let hasManualOverrides = $derived(
		Object.keys(tutorState.knowledgeOverrides ?? {}).length > 0
	);
	let knownCapCount = $derived(
		SKILL_CAPABILITIES.filter((c) => learnerProfile.capabilities[c.id]).length
	);

	onMount(() => {
		const loaded = loadSocraticState();
		pathProg = loadPathProgress();
		masteryMap = loadMasteryMap();
		const urlStage = $page.url.searchParams.get('stage');
		const urlPrompt = $page.url.searchParams.get('prompt');

		let stageChangedByUrl = false;
		if (urlStage && CURRICULUM.some((s) => s.id === urlStage) && loaded.activeStageId !== urlStage) {
			loaded.activeStageId = urlStage;
			stageChangedByUrl = true;
		}
		tutorState = loaded;
		// Only save on mount if URL explicitly changed the active stage (never overwrite cloud with empty default on a new device)
		if (stageChangedByUrl) {
			saveSocraticState(tutorState);
		}

		if (urlPrompt && urlPrompt.trim()) {
			sendUserMessage(urlPrompt.trim());
		} else if ((tutorState.sessions[tutorState.activeStageId] ?? []).length === 0) {
			startStageDiagnostic();
		} else {
			scrollToBottom();
		}

		const onSyncUpdate = () => {
			if (!isStreaming) {
				tutorState = loadSocraticState();
				pathProg = loadPathProgress();
				masteryMap = loadMasteryMap();
			}
		};
		window.addEventListener(SYNC_UPDATED_EVENT, onSyncUpdate);
		return () => window.removeEventListener(SYNC_UPDATED_EVENT, onSyncUpdate);
	});

	async function scrollToBottom() {
		await tick();
		if (chatContainer) {
			chatContainer.scrollTop = chatContainer.scrollHeight;
		}
	}

	function persist(next: SocraticState) {
		tutorState = next;
		saveSocraticState(next);
	}

	function appendMessage(stageId: string, msg: TutorMessage) {
		const existing = tutorState.sessions[stageId] ?? [];
		const updated = touchStudyStreak({
			...tutorState,
			sessions: {
				...tutorState.sessions,
				[stageId]: [...existing, msg]
			}
		});
		persist(updated);
		scrollToBottom();
	}

	function selectStage(stageId: string) {
		streamAbort?.abort();
		isStreaming = false;
		streamingText = '';
		errorBanner = null;
		offlineIndex = 0;
		offlineAttempts = 0;
		persist({
			...tutorState,
			activeStageId: stageId,
			currentSubskillId: null
		});
		if ((tutorState.sessions[stageId] ?? []).length === 0) {
			startStageDiagnostic();
		} else {
			scrollToBottom();
		}
	}

	function resetCurrentStageSession() {
		streamAbort?.abort();
		isStreaming = false;
		streamingText = '';
		errorBanner = null;
		offlineIndex = 0;
		offlineAttempts = 0;
		persist({
			...tutorState,
			currentSubskillId: null,
			sessions: {
				...tutorState.sessions,
				[activeStage.id]: []
			}
		});
		startStageDiagnostic();
	}

	function setTargetLevel(level: 4 | 5) {
		persist({ ...tutorState, targetLevel: level });
	}

	function setSubskillFocus(subskillId: string) {
		persist({ ...tutorState, currentSubskillId: subskillId });
	}

	function toggleKnowledgeOverride(capId: SkillCapabilityId) {
		const currentVal = learnerProfile.capabilities[capId];
		const nextOverrides: Partial<Record<SkillCapabilityId, boolean>> = {
			...(tutorState.knowledgeOverrides ?? {}),
			[capId]: !currentVal
		};
		persist({ ...tutorState, knowledgeOverrides: nextOverrides });
	}

	function resetKnowledgeOverrides() {
		persist({ ...tutorState, knowledgeOverrides: {} });
	}

	function handleOfflineTurn(userText?: string) {
		const bank = OFFLINE_SOCRATIC_BANK[activeStage.id] ?? OFFLINE_SOCRATIC_BANK['particles-syntax'];
		const currentPrompt = bank[offlineIndex % bank.length];

		if (!userText) {
			appendMessage(activeStage.id, {
				id: crypto.randomUUID(),
				role: 'assistant',
				timestamp: Date.now(),
				content: `Offline Socratic Mode active for **${activeStage.title} (${activeStage.japaneseTitle})**.\n\nI'll ask you a short sequence of diagnostic questions — one at a time — to test your reasoning.\n\n${currentPrompt.question}`
			});
			persist({ ...tutorState, currentSubskillId: currentPrompt.subskillId });
			return;
		}

		const lower = userText.toLowerCase().trim();
		if (lower === 'just tell me') {
			offlineAttempts = 0;
			offlineIndex = (offlineIndex + 1) % bank.length;
			const nextPrompt = bank[offlineIndex];
			appendMessage(activeStage.id, {
				id: crypto.randomUUID(),
				role: 'assistant',
				timestamp: Date.now(),
				content: `${currentPrompt.explanation}\n\nLet's test the next concept:\n\n${nextPrompt.question}`
			});
			persist({ ...tutorState, currentSubskillId: nextPrompt.subskillId });
			return;
		}

		const isCorrect = currentPrompt.acceptPatterns.some((re) => re.test(userText));
		if (isCorrect) {
			const oldLevel = (tutorState.levels[currentPrompt.subskillId] ?? 0) as MasteryLevel;
			const newLevel = Math.min(5, oldLevel + 1) as MasteryLevel;
			offlineAttempts = 0;
			offlineIndex = (offlineIndex + 1) % bank.length;
			const nextPrompt = bank[offlineIndex];

			const nextLevels = { ...tutorState.levels, [currentPrompt.subskillId]: newLevel };
			const updatedMap = renderAsciiSkillMap(
				activeStage,
				nextLevels,
				nextPrompt.subskillId,
				tutorState.targetLevel
			);

			persist({
				...tutorState,
				levels: nextLevels,
				currentSubskillId: nextPrompt.subskillId
			});

			appendMessage(activeStage.id, {
				id: crypto.randomUUID(),
				role: 'assistant',
				timestamp: Date.now(),
				levelChanges: [{ subskillId: currentPrompt.subskillId, oldLevel, newLevel }],
				content: `Exact. ${currentPrompt.explanation}\n\n\`\`\`\n${updatedMap}\n\`\`\`\n\nNext question:\n\n${nextPrompt.question}`
			});
		} else {
			offlineAttempts += 1;
			if (offlineAttempts >= 2) {
				offlineAttempts = 0;
				appendMessage(activeStage.id, {
					id: crypto.randomUUID(),
					role: 'assistant',
					timestamp: Date.now(),
					content: `${currentPrompt.explanation}\n\nNow re-test this in your own words: why does that distinction matter in Japanese?`
				});
			} else {
				appendMessage(activeStage.id, {
					id: crypto.randomUUID(),
					role: 'assistant',
					timestamp: Date.now(),
					content: `Not quite. ${currentPrompt.probeOnWrong}`
				});
			}
		}
	}

	async function startStageDiagnostic() {
		if (offlineMode) {
			handleOfflineTurn();
			return;
		}
		await streamTutorResponse([]);
	}

	async function sendUserMessage(rawText?: string) {
		const text = (rawText ?? input).trim();
		if (!text || isStreaming) return;
		input = '';
		errorBanner = null;

		const lower = text.toLowerCase();

		// Local instant handling for deterministic Jane Street commands
		if (lower === 'show progress') {
			appendMessage(activeStage.id, {
				id: crypto.randomUUID(),
				role: 'user',
				content: text,
				timestamp: Date.now()
			});
			appendMessage(activeStage.id, {
				id: crypto.randomUUID(),
				role: 'assistant',
				content: `\`\`\`\n${asciiMap}\n\`\`\`\n\nTarget mastery is ${tutorState.targetLevel}/5. Ready to continue with your current focus, or would you like to switch subskills?`,
				timestamp: Date.now()
			});
			return;
		}

		if (lower === 'save state') {
			const block = exportCompactStateBlock(tutorState, activeStage);
			appendMessage(activeStage.id, {
				id: crypto.randomUUID(),
				role: 'user',
				content: text,
				timestamp: Date.now()
			});
			appendMessage(activeStage.id, {
				id: crypto.randomUUID(),
				role: 'assistant',
				content: `Copy this compact state block to resume later with \`resume from:\`:\n\n\`\`\`\n${block}\n\`\`\``,
				timestamp: Date.now()
			});
			return;
		}

		if (lower.startsWith('resume from:')) {
			const parsed = parseCompactStateBlock(text, tutorState);
			appendMessage(activeStage.id, {
				id: crypto.randomUUID(),
				role: 'user',
				content: text,
				timestamp: Date.now()
			});
			if (parsed) {
				persist(parsed.state);
				const restoredStage = getStageById(parsed.stageId);
				const restoredMap = renderAsciiSkillMap(
					restoredStage,
					parsed.state.levels,
					parsed.state.currentSubskillId,
					parsed.state.targetLevel
				);
				appendMessage(restoredStage.id, {
					id: crypto.randomUUID(),
					role: 'assistant',
					content: `State restored for **${restoredStage.title}**.\n\n\`\`\`\n${restoredMap}\n\`\`\`\n\nReady to pick up where we left off?`,
					timestamp: Date.now()
				});
			} else {
				appendMessage(activeStage.id, {
					id: crypto.randomUUID(),
					role: 'assistant',
					timestamp: Date.now(),
					content:
						'Could not parse a saved state block. Make sure it includes `stage:` and `levels:` lines from `save state`.'
				});
			}
			return;
		}

		if (lower === 'harder' || lower === 'easier') {
			persist({ ...tutorState, difficulty: lower });
		}

		const userMsg: TutorMessage = {
			id: crypto.randomUUID(),
			role: 'user',
			content: text,
			timestamp: Date.now()
		};
		const nextHistory = [...messages, userMsg];
		appendMessage(activeStage.id, userMsg);

		if (offlineMode) {
			handleOfflineTurn(text);
			return;
		}

		await streamTutorResponse(nextHistory);
	}

	async function streamTutorResponse(history: TutorMessage[]) {
		streamAbort?.abort();
		const controller = new AbortController();
		streamAbort = controller;
		const targetStageId = activeStage.id;

		isStreaming = true;
		streamingText = '';
		errorBanner = null;

		try {
			const freshPath = loadPathProgress();
			const freshMastery = loadMasteryMap();
			pathProg = freshPath;
			masteryMap = freshMastery;
			const freshProfile = computeLearnerKnowledgeProfile(freshPath, freshMastery, {
				overrides: tutorState.knowledgeOverrides
			});
			const completedUnitIds = freshProfile.completedUnitIds;
			const currentPathUnitOrder = freshProfile.currentUnitOrder;
			const unlockedKanji = [...getUnlockedKanjiSet(freshPath)];

			const res = await fetch(`${base}/api/tutor`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				signal: controller.signal,
				body: JSON.stringify({
					messages: history.map((m) => ({ role: m.role, content: m.content })),
					stageId: targetStageId,
					levels: tutorState.levels,
					currentSubskillId: tutorState.currentSubskillId,
					targetLevel: tutorState.targetLevel,
					difficulty: tutorState.difficulty,
					notes: tutorState.notes,
					completedUnitIds,
					currentPathUnitOrder,
					unlockedKanji,
					learnerProfile: freshProfile
				})
			});

			if (!res.ok || !res.body) {
				const errJson = await res.json().catch(() => ({ error: 'Tutor API unavailable.' }));
				throw new Error(errJson.error || `HTTP ${res.status}`);
			}

			const reader = res.body.getReader();
			const decoder = new TextDecoder();
			let fullRaw = '';

			while (true) {
				const { value, done } = await reader.read();
				if (done) break;
				if (controller.signal.aborted) return;
				fullRaw += decoder.decode(value, { stream: true });
				// Hide partial <skill_update> tag while streaming
				streamingText = fullRaw.replace(/<skill_update>[\s\S]*$/g, '').trim();
				await scrollToBottom();
			}

			if (controller.signal.aborted || activeStage.id !== targetStageId) return;

			const { cleanText, updates, focusSubskillId, note } = extractSkillUpdates(fullRaw);
			const levelChanges: {
				subskillId: string;
				oldLevel: MasteryLevel;
				newLevel: MasteryLevel;
			}[] = [];

			let nextLevels = { ...tutorState.levels };
			for (const u of updates) {
				const oldLevel = (nextLevels[u.subskillId] ?? 0) as MasteryLevel;
				if (oldLevel !== u.level) {
					levelChanges.push({ subskillId: u.subskillId, oldLevel, newLevel: u.level });
					nextLevels[u.subskillId] = u.level;
				}
			}

			const nextNotes = note
				? [...tutorState.notes.filter((n) => n !== note), note].slice(-8)
				: tutorState.notes;

			persist({
				...tutorState,
				levels: nextLevels,
				currentSubskillId: focusSubskillId ?? tutorState.currentSubskillId,
				notes: nextNotes
			});

			appendMessage(targetStageId, {
				id: crypto.randomUUID(),
				role: 'assistant',
				content: cleanText || 'Let’s continue. What is your reasoning?',
				timestamp: Date.now(),
				levelChanges: levelChanges.length > 0 ? levelChanges : undefined
			});
		} catch (err) {
			if (controller.signal.aborted) return;
			const msg = err instanceof Error ? err.message : 'Unable to reach AI Tutor.';
			errorBanner = `Live AI Tutor unavailable (${msg}). Switched to Offline Socratic Mode so you can keep practicing.`;
			offlineMode = true;
			// Start offline mode cleanly by posing the first offline question (never grade a live-AI answer against an unasked offline prompt)
			handleOfflineTurn(undefined);
		} finally {
			if (streamAbort === controller) {
				isStreaming = false;
				streamingText = '';
				await tick();
				textareaEl?.focus();
			}
		}
	}

	async function copyAsciiMap() {
		try {
			await navigator.clipboard.writeText(asciiMap);
			copiedAscii = true;
			if (copiedTimer) clearTimeout(copiedTimer);
			copiedTimer = setTimeout(() => {
				copiedAscii = false;
				copiedTimer = null;
			}, 1500);
		} catch {
			// Ignore clipboard failures
		}
	}

	function applyResumeModal() {
		if (!resumeDraft.trim()) return;
		const payload = resumeDraft.trim().toLowerCase().startsWith('resume from:')
			? resumeDraft.trim()
			: `resume from:\n${resumeDraft.trim()}`;
		showResumeModal = false;
		resumeDraft = '';
		sendUserMessage(payload);
	}

	/**
	 * Extracts Japanese segments from assistant text for optional TTS playback.
	 */
	function extractJapanesePhrase(text: string): string | null {
		const matches = text.match(/[\u3040-\u30ff\u4e00-\u9fafー「」。、？！]+/g);
		if (!matches) return null;
		const joined = matches.filter((m) => m.length >= 2).slice(0, 6).join('、');
		return joined.length >= 2 ? joined : null;
	}

	type Segment = { type: 'text' | 'code'; content: string };
	function parseSegments(content: string): Segment[] {
		const parts: Segment[] = [];
		const regex = /```(?:\w+)?\n?([\s\S]*?)```/g;
		let lastIndex = 0;
		let match: RegExpExecArray | null;
		while ((match = regex.exec(content)) !== null) {
			if (match.index > lastIndex) {
				parts.push({ type: 'text', content: content.slice(lastIndex, match.index) });
			}
			parts.push({ type: 'code', content: match[1].trimEnd() });
			lastIndex = regex.lastIndex;
		}
		if (lastIndex < content.length) {
			parts.push({ type: 'text', content: content.slice(lastIndex) });
		}
		return parts;
	}
</script>

<div class="tutor-layout">
	<section class="chat-panel card">
		<header class="chat-header">
			<div class="stage-picker-wrap">
				<label for="stage-select" class="sr-only">Curriculum Stage</label>
				<select
					id="stage-select"
					class="stage-select"
					value={activeStage.id}
					onchange={(e) => selectStage((e.target as HTMLSelectElement).value)}
					disabled={isStreaming}
				>
					{#each CURRICULUM as stage}
						<option value={stage.id}>
							Stage {stage.number}: {stage.title} ({stage.japaneseTitle})
						</option>
					{/each}
				</select>
				<span class="badge" class:badge-success={!offlineMode} class:badge-primary={offlineMode}>
					{offlineMode ? 'Offline Drill' : 'Live AI Socratic'}
				</span>
			</div>

			<div class="header-controls">
				<div class="target-toggle" role="group" aria-label="Target Mastery">
					<button
						type="button"
						class:active={tutorState.targetLevel === 4}
						onclick={() => setTargetLevel(4)}
					>
						Target 4/5
					</button>
					<button
						type="button"
						class:active={tutorState.targetLevel === 5}
						onclick={() => setTargetLevel(5)}
					>
						Full 5/5
					</button>
				</div>

				{#if offlineMode}
					<button
						type="button"
						class="btn btn-sm"
						onclick={() => {
							offlineMode = false;
							errorBanner = null;
						}}
					>
						Retry Live AI
					</button>
				{/if}

				<button
					type="button"
					class="btn btn-sm"
					onclick={resetCurrentStageSession}
					disabled={isStreaming}
				>
					Restart Stage
				</button>
			</div>
		</header>

		{#if errorBanner}
			<div class="notice-banner" role="status">
				{errorBanner}
			</div>
		{/if}

		<div class="chat-stream" bind:this={chatContainer}>
			{#each messages as msg (msg.id)}
				{@const jpSnippet = msg.role === 'assistant' ? extractJapanesePhrase(msg.content) : null}
				<article class="msg" class:user={msg.role === 'user'} class:assistant={msg.role === 'assistant'}>
					<div class="msg-meta">
						<span class="msg-author">
							{msg.role === 'assistant' ? 'Socratic Tutor' : 'You'}
						</span>
						{#if jpSnippet}
							<button
								type="button"
								class="speak-btn"
								onclick={() => speakJapanese(jpSnippet)}
								title="Pronounce Japanese in this message"
							>
								🔊 Listen
							</button>
						{/if}
					</div>

					<div class="msg-body">
						{#each parseSegments(msg.content) as seg}
							{#if seg.type === 'code'}
								<pre class="code-block mono">{seg.content}</pre>
							{:else}
								<p class="msg-text">{seg.content}</p>
							{/if}
						{/each}
					</div>

					{#if msg.levelChanges && msg.levelChanges.length > 0}
						<div class="level-changes">
							{#each msg.levelChanges as ch}
								<span
									class="badge"
									class:badge-success={ch.newLevel > ch.oldLevel}
									class:badge-primary={ch.newLevel < ch.oldLevel}
								>
									{ch.subskillId}: {ch.oldLevel}/5 → {ch.newLevel}/5
								</span>
							{/each}
						</div>
					{/if}
				</article>
			{/each}

			{#if isStreaming}
				<article class="msg assistant streaming">
					<div class="msg-meta">
						<span class="msg-author">Socratic Tutor</span>
						<span class="typing-indicator">thinking…</span>
					</div>
					<div class="msg-body">
						{#if streamingText}
							{#each parseSegments(streamingText) as seg}
								{#if seg.type === 'code'}
									<pre class="code-block mono">{seg.content}</pre>
								{:else}
									<p class="msg-text">{seg.content}</p>
								{/if}
							{/each}
						{:else}
							<p class="msg-text muted">Formulating next Socratic question…</p>
						{/if}
					</div>
				</article>
			{/if}
		</div>

		<div class="command-bar" aria-label="Socratic Tutor Commands">
			<span class="cmd-label">Commands:</span>
			<button type="button" class="cmd-pill" onclick={() => sendUserMessage('show progress')} disabled={isStreaming}>
				show progress
			</button>
			<button type="button" class="cmd-pill" onclick={() => sendUserMessage('harder')} disabled={isStreaming}>
				harder
			</button>
			<button type="button" class="cmd-pill" onclick={() => sendUserMessage('easier')} disabled={isStreaming}>
				easier
			</button>
			<button type="button" class="cmd-pill" onclick={() => sendUserMessage('just tell me')} disabled={isStreaming}>
				just tell me
			</button>
			<button type="button" class="cmd-pill" onclick={() => sendUserMessage('save state')} disabled={isStreaming}>
				save state
			</button>
			<button type="button" class="cmd-pill" onclick={() => (showResumeModal = true)} disabled={isStreaming}>
				resume from:
			</button>
		</div>

		<form
			class="composer"
			onsubmit={(e) => {
				e.preventDefault();
				sendUserMessage();
			}}
		>
			<KanaInput
				bind:this={textareaEl}
				bind:value={input}
				bind:mode={imeMode}
				multiline
				rows={2}
				onsubmit={() => sendUserMessage()}
				placeholder="Reason through your answer in English or Japanese (Enter to send, Shift+Enter for newline)…"
				disabled={isStreaming}
			/>
			<button type="submit" class="btn btn-primary send-btn" disabled={isStreaming || !input.trim()}>
				Send
			</button>
		</form>
	</section>

	<aside class="sidebar">
		<div class="card sidebar-card">
			<div class="side-head">
				<h3>ASCII Skill Map</h3>
				<button type="button" class="btn btn-ghost btn-xs" onclick={copyAsciiMap}>
					{copiedAscii ? 'Copied ✓' : 'Copy'}
				</button>
			</div>
			<pre class="ascii-box mono">{asciiMap}</pre>
			<p class="scale-legend mono">
				0 unaware · 1 heard · 2 follow · 3 w/ help · 4 independent · 5 teach
			</p>
		</div>

		<div class="card sidebar-card">
			<div class="side-head">
				<h3>Stage {activeStage.number} Subskills</h3>
				<span class="badge badge-indigo">{activeStage.jlpt}</span>
			</div>
			<div class="subskill-cards">
				{#each activeStage.subskills as sub}
					{@const lvl = (tutorState.levels[sub.id] ?? 0) as MasteryLevel}
					{@const isFocus = tutorState.currentSubskillId === sub.id}
					<button
						type="button"
						class="sub-item"
						class:focus={isFocus}
						onclick={() => setSubskillFocus(sub.id)}
					>
						<div class="sub-item-top">
							<strong>{sub.shortName}</strong>
							<span class="mono sub-lvl">{lvl}/5</span>
						</div>
						<div class="mini-bar">
							<div class="mini-fill" style={`width: ${(lvl / 5) * 100}%`}></div>
						</div>
						<span class="sub-status">
							{isFocus ? '← current focus' : LEVEL_LABELS[lvl]}
						</span>
					</button>
				{/each}
			</div>

			{#if activeStage.recommendedDrill}
				<a href={`${base}${activeStage.recommendedDrill}`} class="btn drill-link">
					Open Companion Practice Lab →
				</a>
			{/if}
		</div>

		<div class="card sidebar-card">
			<div class="side-head">
				<h3>Tutor Knowledge Guidelines</h3>
				<div class="side-head-right">
					<span class="badge badge-indigo">Unit {learnerProfile.currentUnitOrder}</span>
					{#if hasManualOverrides}
						<button type="button" class="btn btn-ghost btn-xs" onclick={resetKnowledgeOverrides}>
							Reset
						</button>
					{/if}
				</div>
			</div>
			<p class="scope-hint">
				{knownCapCount}/{SKILL_CAPABILITIES.length} skills active · synced from your Path. Click any skill to tell the tutor what you do or don’t know yet.
			</p>
			{#if learnerProfile.needsPastTenseCatchUp}
				<a href={`${base}/?catchup=past`} class="catchup-inline-link">
					Polite past tense moved to Units 6–7 — take the 2-min catch-up on Path →
				</a>
			{/if}
			<div class="cap-grid">
				{#each SKILL_CAPABILITIES as cap (cap.id)}
					{@const known = learnerProfile.capabilities[cap.id]}
					{@const isOverridden = tutorState.knowledgeOverrides?.[cap.id] !== undefined}
					<button
						type="button"
						class="cap-pill"
						class:known
						class:overridden={isOverridden}
						onclick={() => toggleKnowledgeOverride(cap.id)}
						title={`${known ? 'KNOWN (tutor may quiz)' : 'NOT LEARNED YET (off-limits)'} — ${cap.example}. Click to toggle.`}
					>
						<span class="cap-mark" aria-hidden="true">{known ? '✓' : '✗'}</span>
						<span class="cap-label">{cap.shortLabel}</span>
						<span class="cap-unit mono">U{cap.unitOrder}</span>
					</button>
				{/each}
			</div>
		</div>

		{#if tutorState.notes.length > 0}
			<div class="card sidebar-card">
				<div class="side-head">
					<h3>Misconception Notes</h3>
				</div>
				<ul class="notes-list">
					{#each tutorState.notes as note}
						<li>{note}</li>
					{/each}
				</ul>
			</div>
		{/if}
	</aside>
</div>

{#if showResumeModal}
	<div class="modal-backdrop" role="dialog" aria-modal="true" aria-label="Resume saved state">
		<div class="modal card">
			<h3>Resume from Saved State</h3>
			<p class="modal-desc">
				Paste a compact state block generated by <code>save state</code> to restore your mastery
				levels and focus subskill.
			</p>
			<textarea
				bind:value={resumeDraft}
				rows="7"
				class="mono modal-textarea"
				placeholder="=== SOCRATIC STATE ===&#10;stage: particles-syntax&#10;levels: copula-politeness=3, wa-vs-ga=2..."
			></textarea>
			<div class="modal-actions">
				<button type="button" class="btn" onclick={() => (showResumeModal = false)}>Cancel</button>
				<button type="button" class="btn btn-primary" onclick={applyResumeModal}>
					Restore & Continue
				</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
	}

	.tutor-layout {
		display: grid;
		grid-template-columns: minmax(0, 1.55fr) minmax(300px, 0.9fr);
		gap: 1.15rem;
		align-items: start;
	}

	.chat-panel {
		display: flex;
		flex-direction: column;
		height: calc(100vh - 7.5rem);
		min-height: 540px;
		overflow: hidden;
	}

	.chat-header {
		padding: 0.85rem 1rem;
		border-bottom: 1px solid var(--border);
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
		background: var(--surface);
	}

	.stage-picker-wrap {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		flex-wrap: wrap;
	}

	.stage-select {
		padding: 0.42rem 0.7rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--surface-alt);
		color: var(--text);
		font-size: 0.85rem;
		font-weight: 600;
		max-width: 100%;
	}

	.header-controls {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
	}

	.target-toggle {
		display: inline-flex;
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		overflow: hidden;
		background: var(--surface-alt);
	}

	.target-toggle button {
		padding: 0.34rem 0.6rem;
		border: none;
		background: transparent;
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--text-secondary);
	}

	.target-toggle button.active {
		background: var(--surface);
		color: var(--primary);
		box-shadow: var(--shadow-sm);
	}

	.btn-sm {
		padding: 0.36rem 0.68rem;
		font-size: 0.78rem;
	}

	.btn-xs {
		padding: 0.22rem 0.5rem;
		font-size: 0.74rem;
	}

	.notice-banner {
		padding: 0.55rem 1rem;
		font-size: 0.8rem;
		background: var(--warn-soft);
		color: var(--warn);
		border-bottom: 1px solid var(--border);
	}

	.chat-stream {
		flex: 1;
		overflow-y: auto;
		padding: 1.1rem 1.15rem;
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.msg {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		max-width: 92%;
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
		gap: 0.55rem;
		font-size: 0.74rem;
		color: var(--text-muted);
	}

	.msg.user .msg-meta {
		justify-content: flex-end;
	}

	.msg-author {
		font-weight: 600;
	}

	.speak-btn {
		border: 1px solid var(--border);
		background: var(--surface-alt);
		color: var(--text-secondary);
		font-size: 0.7rem;
		padding: 0.1rem 0.45rem;
		border-radius: 999px;
	}

	.speak-btn:hover {
		color: var(--primary);
		border-color: var(--primary);
	}

	.msg-body {
		padding: 1.05rem 1.25rem;
		border-radius: var(--radius);
		font-size: 1.18rem;
		line-height: 1.6;
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}

	.msg.assistant .msg-body {
		background: var(--surface-alt);
		border: 1px solid var(--border);
		border-top-left-radius: 4px;
	}

	.msg.user .msg-body {
		background: var(--primary);
		color: #fff;
		border-top-right-radius: 4px;
	}

	.msg-text {
		white-space: pre-wrap;
		word-break: break-word;
	}

	.msg-text.muted {
		color: var(--text-muted);
		font-style: italic;
	}

	.code-block {
		background: #141312;
		color: #ece7df;
		padding: 0.75rem 0.85rem;
		border-radius: var(--radius-sm);
		font-size: 0.72rem;
		line-height: 1.45;
		overflow-x: auto;
		white-space: pre;
	}

	.level-changes {
		display: flex;
		gap: 0.35rem;
		flex-wrap: wrap;
	}

	.command-bar {
		padding: 0.5rem 1rem;
		border-top: 1px solid var(--border);
		background: var(--surface-alt);
		display: flex;
		align-items: center;
		gap: 0.38rem;
		flex-wrap: wrap;
	}

	.cmd-label {
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--text-muted);
		margin-right: 0.2rem;
	}

	.cmd-pill {
		padding: 0.22rem 0.58rem;
		border-radius: 999px;
		border: 1px solid var(--border-strong);
		background: var(--surface);
		color: var(--text-secondary);
		font-family: var(--font-mono);
		font-size: 0.72rem;
		transition: border-color 0.15s, color 0.15s;
	}

	.cmd-pill:hover:not(:disabled) {
		border-color: var(--primary);
		color: var(--primary);
	}

	.composer {
		padding: 0.75rem 1rem;
		border-top: 1px solid var(--border);
		display: flex;
		gap: 0.6rem;
		align-items: flex-end;
		background: var(--surface);
	}

	.send-btn {
		padding: 0.65rem 1.2rem;
		height: 100%;
	}

	.sidebar {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.sidebar-card {
		padding: 1rem;
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}

	.side-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.side-head h3 {
		font-size: 0.9rem;
		font-weight: 700;
	}

	.ascii-box {
		background: #141312;
		color: #ece7df;
		padding: 0.7rem 0.75rem;
		border-radius: var(--radius-sm);
		font-size: 0.64rem;
		line-height: 1.45;
		overflow-x: auto;
		white-space: pre;
	}

	.scale-legend {
		font-size: 0.66rem;
		color: var(--text-muted);
		line-height: 1.4;
	}

	.subskill-cards {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}

	.sub-item {
		text-align: left;
		padding: 0.6rem 0.7rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border);
		background: var(--surface-alt);
		color: var(--text);
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
		transition: border-color 0.15s;
	}

	.sub-item.focus {
		border-color: var(--primary);
		background: var(--primary-soft);
	}

	.sub-item-top {
		display: flex;
		justify-content: space-between;
		font-size: 0.82rem;
	}

	.sub-lvl {
		color: var(--text-secondary);
		font-size: 0.75rem;
	}

	.mini-bar {
		height: 5px;
		background: var(--surface);
		border-radius: 999px;
		overflow: hidden;
	}

	.mini-fill {
		height: 100%;
		background: var(--primary);
	}

	.sub-status {
		font-size: 0.72rem;
		color: var(--text-secondary);
	}

	.drill-link {
		width: 100%;
		margin-top: 0.2rem;
	}

	.side-head-right {
		display: flex;
		align-items: center;
		gap: 0.35rem;
	}

	.scope-hint {
		font-size: 0.74rem;
		color: var(--text-secondary);
		line-height: 1.4;
	}

	.catchup-inline-link {
		display: block;
		padding: 0.48rem 0.65rem;
		border-radius: var(--radius-sm);
		background: var(--primary-soft);
		border: 1px solid color-mix(in srgb, var(--primary) 35%, var(--border));
		color: var(--primary);
		font-size: 0.76rem;
		font-weight: 600;
		line-height: 1.35;
	}

	.catchup-inline-link:hover {
		background: color-mix(in srgb, var(--primary-soft) 80%, var(--primary) 12%);
	}

	.cap-grid {
		display: flex;
		flex-direction: column;
		gap: 0.34rem;
	}

	.cap-pill {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		text-align: left;
		padding: 0.38rem 0.55rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border);
		background: var(--surface-alt);
		color: var(--text-muted);
		font-size: 0.75rem;
		transition: border-color 0.15s, background-color 0.15s, color 0.15s;
	}

	.cap-pill:hover {
		border-color: var(--border-strong);
		color: var(--text);
	}

	.cap-pill.known {
		background: color-mix(in srgb, var(--success) 10%, var(--surface));
		border-color: color-mix(in srgb, var(--success) 35%, var(--border));
		color: var(--text);
	}

	.cap-pill.overridden {
		border-style: dashed;
	}

	.cap-mark {
		width: 1rem;
		text-align: center;
		font-weight: 700;
		flex-shrink: 0;
		color: var(--text-muted);
	}

	.cap-pill.known .cap-mark {
		color: var(--success);
	}

	.cap-label {
		flex: 1;
		min-width: 0;
		line-height: 1.25;
	}

	.cap-unit {
		font-size: 0.68rem;
		color: var(--text-muted);
		flex-shrink: 0;
	}

	.notes-list {
		padding-left: 1.1rem;
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		font-size: 0.8rem;
		color: var(--text-secondary);
	}

	.modal-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.55);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 1rem;
		z-index: 60;
	}

	.modal {
		max-width: 520px;
		width: 100%;
		padding: 1.25rem;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.modal-desc {
		font-size: 0.84rem;
		color: var(--text-secondary);
	}

	.modal-textarea {
		width: 100%;
		padding: 0.75rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-strong);
		background: var(--bg);
		color: var(--text);
		font-size: 0.78rem;
	}

	.modal-actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}

	@media (max-width: 960px) {
		.tutor-layout {
			grid-template-columns: 1fr;
		}
		.chat-panel {
			height: 74vh;
		}
	}
</style>
