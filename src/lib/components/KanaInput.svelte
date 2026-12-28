<script lang="ts">
	import { tick } from 'svelte';
	import { applyKanaImeAtCursor, type InputMode } from '$lib/kanaIme';

	let {
		value = $bindable(''),
		mode = $bindable<InputMode>('en'),
		multiline = false,
		rows = 2,
		placeholder = '',
		disabled = false,
		compact = false,
		onsubmit,
		onkeydown
	}: {
		value: string; mode?: InputMode; multiline?: boolean; rows?: number;
		placeholder?: string; disabled?: boolean; compact?: boolean;
		onsubmit?: () => void; onkeydown?: (e: KeyboardEvent) => void;
	} = $props();

	let fieldEl = $state<HTMLInputElement | HTMLTextAreaElement | null>(null);
	const uid = $props.id();
	const radioGroupName = `ime-mode-${uid}`;

	export function focus() { fieldEl?.focus(); }

	function setMode(next: InputMode, focusAfter = false) {
		mode = next;
		if (focusAfter) tick().then(() => focus());
	}

	function flushTrailingN() {
		if (mode === 'en') return;
		const nextVal = value.replace(/([\u3040-\u30ff])n$/i, `$1${mode === 'katakana' ? 'ン' : 'ん'}`);
		if (nextVal !== value) value = nextVal;
	}

	function handleInput(e: Event) {
		const target = e.currentTarget as HTMLInputElement | HTMLTextAreaElement;
		const raw = target.value;
		if ((e as InputEvent).isComposing || mode === 'en') { value = raw; return; }
		const res = applyKanaImeAtCursor(raw, target.selectionStart ?? raw.length, mode);
		value = res.value;
		if (res.value !== raw) {
			target.value = res.value;
			try { target.setSelectionRange(res.cursor, res.cursor); } catch { /* ignore */ }
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.isComposing || e.keyCode === 229) return;
		if (e.altKey && !e.ctrlKey && !e.metaKey) {
			const map: Record<string, InputMode> = { '1': 'en', '2': 'hiragana', '3': 'katakana' };
			if (map[e.key]) { e.preventDefault(); setMode(map[e.key], true); return; }
		}
		if (e.key === 'Enter' && !e.shiftKey) {
			flushTrailingN();
			if (multiline && onsubmit) { e.preventDefault(); onsubmit(); return; }
		}
		onkeydown?.(e);
	}

	let activePlaceholder = $derived(
		placeholder || (mode === 'hiragana' ? 'Type romaji → ひらがな (e.g. watashi → わたし)…'
			: mode === 'katakana' ? 'Type romaji → カタカナ (e.g. ko-hi- → コーヒー)…' : 'Type your answer…')
	);
	const modes: [InputMode, string][] = [['en', 'EN'], ['hiragana', 'あ'], ['katakana', 'ア']];
</script>

<div class="kana-input-wrap" class:compact class:mode-hira={mode === 'hiragana'} class:mode-kata={mode === 'katakana'}>
	<div class="ime-bar" role="radiogroup" aria-label="Input script mode">
		<div class="ime-radios">
			{#each modes as [m, lbl]}
				<label class="ime-radio" class:active={mode === m}>
					<input type="radio" name={radioGroupName} value={m} checked={mode === m} onchange={() => setMode(m)} onclick={() => tick().then(() => focus())} {disabled} />
					<span>{lbl}</span>
				</label>
			{/each}
		</div>
		<span class="ime-hint mono">
			{#if mode === 'en'}Alt+1/2/3{:else}nn→{mode === 'katakana' ? 'ン' : 'ん'} · tt→{mode === 'katakana' ? 'ッ' : 'っ'} · -→ー{/if}
		</span>
	</div>

	{#if multiline}
		<textarea bind:this={fieldEl} {value} oninput={handleInput} onkeydown={handleKeydown} onblur={flushTrailingN} placeholder={activePlaceholder} {rows} {disabled} autocomplete="off" autocapitalize="none" spellcheck="false" class="ime-field ime-textarea"></textarea>
	{:else}
		<input bind:this={fieldEl} type="text" {value} oninput={handleInput} onkeydown={handleKeydown} onblur={flushTrailingN} placeholder={activePlaceholder} {disabled} autocomplete="off" autocapitalize="none" spellcheck="false" class="ime-field ime-single" />
	{/if}
</div>

<style>
	.kana-input-wrap { display: flex; flex-direction: column; gap: 0.35rem; flex: 1; min-width: 0; }
	.ime-bar { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; }
	.ime-radios { display: inline-flex; align-items: center; padding: 0.14rem; border-radius: 999px; background: var(--surface-alt); border: 1px solid var(--border); gap: 0.1rem; }
	.ime-radio { position: relative; display: inline-flex; align-items: center; justify-content: center; padding: 0.2rem 0.62rem; border-radius: 999px; font-size: 0.78rem; font-weight: 700; color: var(--text-muted); cursor: pointer; user-select: none; }
	.ime-radio:has(input:focus-visible) { outline: 2px solid var(--indigo); outline-offset: 2px; }
	.ime-radio input { position: absolute; opacity: 0; pointer-events: none; width: 0; height: 0; }
	.ime-radio:hover { color: var(--text); }
	.ime-radio.active { background: var(--surface); color: var(--text); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08); }
	.mode-hira .ime-radio.active { background: var(--indigo); color: #fff; }
	.mode-kata .ime-radio.active { background: var(--primary); color: #fff; }
	.ime-hint { font-size: 0.7rem; color: var(--text-muted); opacity: 0.85; }
	.ime-field { width: 100%; border: 1.5px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg); color: var(--text); font-family: inherit; font-size: 1.05rem; line-height: 1.45; transition: border-color 0.15s, box-shadow 0.15s; }
	.ime-single { padding: 0.68rem 0.9rem; }
	.ime-textarea { padding: 0.65rem 0.85rem; resize: vertical; min-height: 3rem; }
	.ime-field:focus { outline: none; border-color: var(--indigo); box-shadow: 0 0 0 3px rgba(45, 74, 124, 0.12); }
	.mode-hira .ime-field { border-color: rgba(45, 74, 124, 0.45); }
	.mode-kata .ime-field { border-color: rgba(185, 56, 44, 0.45); }
	.mode-kata .ime-field:focus { border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-soft); }
	.ime-field:disabled { opacity: 0.65; cursor: not-allowed; }
	.compact .ime-single { padding: 0.56rem 0.8rem; font-size: 0.98rem; }
</style>
