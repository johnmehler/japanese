<script lang="ts">
	let {
		options,
		correctValue = '',
		selectedValue = null,
		showResult = false,
		numbered = true,
		onSelect
	}: {
		options: string[];
		correctValue?: string;
		selectedValue?: string | null;
		showResult?: boolean;
		numbered?: boolean;
		onSelect: (choice: string) => void;
	} = $props();
</script>

<div class="choice-grid">
	{#each options as ch, i}
		<button
			type="button"
			class="choice-btn"
			class:correct={showResult && ch === correctValue}
			class:wrong={showResult && selectedValue === ch && ch !== correctValue}
			onclick={() => onSelect(ch)}
			disabled={showResult}
		>
			{#if numbered}<span class="choice-idx mono">{i + 1}</span>{/if}
			<span>{ch}</span>
		</button>
	{/each}
</div>
