<script lang="ts">
	import { speakJapanese } from '$lib/audio';
	import { extractJapanesePhrase, parseCodeSegments, splitMessageLines } from '$lib/utils';

	export interface FeedMessage {
		id?: string;
		role: 'user' | 'assistant';
		content: string;
		levelChanges?: { subskillId: string; oldLevel: number; newLevel: number }[];
	}

	let {
		messages,
		assistantLabel = 'Socratic Tutor',
		isStreaming = false,
		streamingText = '',
		thinkingText = 'Formulating your next question…',
		showListen = true,
		codeBlocks = false,
		jpMaxLen = 24,
		container = $bindable<HTMLDivElement | null>(null)
	}: {
		messages: FeedMessage[];
		assistantLabel?: string;
		isStreaming?: boolean;
		streamingText?: string;
		thinkingText?: string;
		showListen?: boolean;
		codeBlocks?: boolean;
		jpMaxLen?: number;
		container?: HTMLDivElement | null;
	} = $props();
</script>

<div class="chat-stream" bind:this={container}>
	{#each messages as msg, i (msg.id ?? i)}
		{@const jp = showListen && msg.role === 'assistant' ? extractJapanesePhrase(msg.content) : null}
		<article class="msg" class:user={msg.role === 'user'} class:assistant={msg.role === 'assistant'}>
			<div class="msg-meta">
				<span>{msg.role === 'assistant' ? assistantLabel : 'You'}</span>
				{#if jp}
					<button type="button" class="speak-pill" onclick={() => speakJapanese(jp)} title="Listen">🔊 Listen</button>
				{/if}
			</div>
			<div class="msg-bubble">
				{#if codeBlocks}
					{#each parseCodeSegments(msg.content) as seg}
						{#if seg.type === 'code'}
							<pre class="code-block mono">{seg.content}</pre>
						{:else}
							<p class="msg-line">{seg.content}</p>
						{/if}
					{/each}
				{:else}
					{#each splitMessageLines(msg.content, jpMaxLen) as line}
						<p class="msg-line" class:jp-display={line.isJp}>{@html line.html}</p>
					{/each}
				{/if}
			</div>
			{#if msg.levelChanges?.length}
				<div class="chip-row">
					{#each msg.levelChanges as ch}
						<span class="badge" class:badge-success={ch.newLevel > ch.oldLevel} class:badge-primary={ch.newLevel < ch.oldLevel}>
							{ch.subskillId}: {ch.oldLevel}/5 → {ch.newLevel}/5
						</span>
					{/each}
				</div>
			{/if}
		</article>
	{/each}

	{#if isStreaming}
		<article class="msg assistant">
			<div class="msg-meta"><span>{assistantLabel}</span><span>thinking…</span></div>
			<div class="msg-bubble">
				{#if streamingText}
					{#if codeBlocks}
						{#each parseCodeSegments(streamingText) as seg}
							{#if seg.type === 'code'}<pre class="code-block mono">{seg.content}</pre>{:else}<p class="msg-line">{seg.content}</p>{/if}
						{/each}
					{:else}
						{#each splitMessageLines(streamingText, jpMaxLen) as line}
							<p class="msg-line" class:jp-display={line.isJp}>{@html line.html}</p>
						{/each}
					{/if}
				{:else}
					<p class="msg-line muted">{thinkingText}</p>
				{/if}
			</div>
		</article>
	{/if}
</div>
