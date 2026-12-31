<script lang="ts">
	import { onMount } from 'svelte';
	import { base } from '$app/paths';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';

	onMount(() => {
		const params = new URLSearchParams($page.url.searchParams);
		params.set('tab', 'kanji');
		void goto(`${base}/script?${params.toString()}`, { replaceState: true });
	});
</script>

<p class="panel-sub">Opening Script (Kana & Kanji)…</p>
