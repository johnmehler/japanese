<script lang="ts">
	import { PILLAR_LABELS, type UnitLesson } from '$lib/data/path';
	import { applyKanjiToText } from '$lib/kanjiDisplay';
	import { speakJapanese } from '$lib/audio';

	let {
		lessons,
		numbered = false,
		compact = false,
		unlockedKanji
	}: { lessons: UnitLesson[]; numbered?: boolean; compact?: boolean; unlockedKanji?: Set<string> } = $props();

	const formatExample = (jp: string, pillar: UnitLesson['pillar']) =>
		pillar === 'kana' || !unlockedKanji?.size ? jp : applyKanjiToText(jp, unlockedKanji);
</script>

<div class="lesson-stack" class:compact>
	{#each lessons as lesson, idx (lesson.id)}
		<article class="lesson-card">
			<div class="lesson-card-head">
				<span class="badge badge-indigo">
					{#if numbered}Lesson {idx + 1} · {/if}{PILLAR_LABELS[lesson.pillar]}
				</span>
				<h4>{lesson.title}</h4>
			</div>
			<p class="lesson-summary">{lesson.summary}</p>
			<div class="lesson-examples">
				{#each lesson.examples as ex}
					<div class="lesson-ex-row">
						{#if ex.audio}
							<button type="button" class="mini-audio" onclick={() => speakJapanese(ex.audio ?? '')} title="Listen">🔊</button>
						{/if}
						<div class="lesson-ex-text">
							<strong class="ex-jp">{formatExample(ex.jp, lesson.pillar)}</strong>
							{#if ex.reading}<span class="ex-reading mono">{ex.reading}</span>{/if}
							<span class="ex-meaning">— {ex.meaning}</span>
						</div>
					</div>
				{/each}
			</div>
			{#if lesson.watchOut}
				<p class="lesson-watchout"><strong>Watch out:</strong> {lesson.watchOut}</p>
			{/if}
		</article>
	{/each}
</div>
