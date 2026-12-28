<script lang="ts">
	import type { MistakeEntry } from '$lib/masteryStore';
	import { speakJapanese } from '$lib/audio';

	let {
		mistakes,
		limit,
		onClear
	}: {
		mistakes: MistakeEntry[];
		limit?: number;
		onClear: (key: string) => void;
	} = $props();

	let items = $derived(limit ? mistakes.slice(0, limit) : mistakes);
</script>

<div class="record-table">
	{#each items as m (m.key)}
		<div class="rec-row" class:chronic-row={m.missCount >= 2}>
			<div class="m-left">
				<span class="miss-badge mono" class:is-chronic={m.missCount >= 2}>{m.missCount}×</span>
				{#if m.audioText}
					<button type="button" class="mini-audio" onclick={() => speakJapanese(m.audioText ?? '')} title="Listen">🔊</button>
				{/if}
				<div>
					<div class="m-line"><strong>{m.label}</strong> → <span class="m-exp">{m.expected}</span></div>
					<span class="rec-meta">Last wrong: <code class="inline-code">{m.lastWrongInput}</code> · {m.category}</span>
				</div>
			</div>
			<button type="button" class="btn btn-ghost btn-xs" onclick={() => onClear(m.key)}>✓ Clear</button>
		</div>
	{/each}
</div>

<style>
	.m-left { display: flex; align-items: center; gap: 0.6rem; }
	.miss-badge { min-width: 2rem; text-align: center; padding: 0.16rem 0.38rem; border-radius: 6px; font-size: 0.76rem; font-weight: 700; background: var(--surface); border: 1px solid var(--border-strong); }
	.miss-badge.is-chronic { background: var(--primary); border-color: var(--primary); color: #fff; }
	.m-line { font-size: 0.94rem; }
	.m-exp { color: var(--primary); font-weight: 600; }
</style>
