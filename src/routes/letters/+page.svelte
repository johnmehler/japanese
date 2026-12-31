<script lang="ts">
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { goto } from '$app/navigation';

	onMount(() => {
		void goto(`${base}/script?tab=kana`, { replaceState: true });
	});
</script>

<p class="panel-sub">Opening Script (Kana & Kanji)…</p>
