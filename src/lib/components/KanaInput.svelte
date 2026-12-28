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
		value: string;
		mode?: InputMode;
		multiline?: boolean;
		rows?: number;
		placeholder?: string;
		disabled?: boolean;
		compact?: boolean;
		onsubmit?: () => void;
		onkeydown?: (e: KeyboardEvent) => void;
	} = $props();

	let inputEl = $state<HTMLInputElement | null>(null);
	let textareaEl = $state<HTMLTextAreaElement | null>(null);

	const uid = $props.id();
	const radioGroupName = `ime-mode-${uid}`;

	export function focus() {
		if (multiline) {
			textareaEl?.focus();
		} else {
			inputEl?.focus();
		}
	}

	function setMode(next: InputMode, focusInput = false) {
		mode = next;
		if (focusInput) {
			tick().then(() => focus());
		}
	}

	function flushTrailingN(): void {
		if (mode === 'en') return;
		const trailing = mode === 'katakana' ? 'ン' : 'ん';
		const nextVal = value.replace(/([\u3040-\u30ff])n$/i, `$1${trailing}`);
		if (nextVal !== value) {
			value = nextVal;
		}
	}

	function handleInput(e: Event) {
		const inputEvent = e as InputEvent;
		const target = e.currentTarget as HTMLInputElement | HTMLTextAreaElement;
		const raw = target.value;

		// Never interfere while a native OS Japanese/CJK IME composition is active
		if (inputEvent.isComposing || mode === 'en') {
			value = raw;
			return;
		}

		const selStart = target.selectionStart ?? raw.length;
		const result = applyKanaImeAtCursor(raw, selStart, mode);
		value = result.value;
		if (result.value !== raw) {
			target.value = result.value;
			try {
				target.setSelectionRange(result.cursor, result.cursor);
			} catch {
				// ignore selection errors on unsupported inputs
			}
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		// Ignore key events during native OS IME composition (e.g. pressing Enter to commit kanji)
		if (e.isComposing || e.keyCode === 229) return;

		if (e.altKey && !e.ctrlKey && !e.metaKey) {
			if (e.key === '1') {
				e.preventDefault();
				setMode('en', true);
				return;
			}
			if (e.key === '2') {
				e.preventDefault();
				setMode('hiragana', true);
				return;
			}
			if (e.key === '3') {
				e.preventDefault();
				setMode('katakana', true);
				return;
			}
		}

		if (e.key === 'Enter' && !e.shiftKey) {
			flushTrailingN();
			if (multiline && onsubmit) {
				e.preventDefault();
				onsubmit();
				return;
			}
		}

		onkeydown?.(e);
	}

	let activePlaceholder = $derived(
		placeholder ||
			(mode === 'hiragana'
				? 'Type romaji → ひらがな (e.g. watashi → わたし)…'
				: mode === 'katakana'
					? 'Type romaji → カタカナ (e.g. ko-hi- → コーヒー)…'
					: 'Type your answer…')
	);
</script>

<div class="kana-input-wrap" class:compact class:mode-hira={mode === 'hiragana'} class:mode-kata={mode === 'katakana'}>
	<div class="ime-bar" role="radiogroup" aria-label="Input script mode">
		<div class="ime-radios">
			<label class="ime-radio" class:active={mode === 'en'}>
				<input
					type="radio"
					name={radioGroupName}
					value="en"
					checked={mode === 'en'}
					onchange={() => setMode('en', false)}
					onclick={() => tick().then(() => focus())}
					{disabled}
				/>
				<span>EN</span>
			</label>
			<label class="ime-radio" class:active={mode === 'hiragana'}>
				<input
					type="radio"
					name={radioGroupName}
					value="hiragana"
					checked={mode === 'hiragana'}
					onchange={() => setMode('hiragana', false)}
					onclick={() => tick().then(() => focus())}
					{disabled}
				/>
				<span>あ</span>
			</label>
			<label class="ime-radio" class:active={mode === 'katakana'}>
				<input
					type="radio"
					name={radioGroupName}
					value="katakana"
					checked={mode === 'katakana'}
					onchange={() => setMode('katakana', false)}
					onclick={() => tick().then(() => focus())}
					{disabled}
				/>
				<span>ア</span>
			</label>
		</div>

		<span class="ime-hint mono">
			{#if mode === 'en'}
				Alt+1/2/3
			{:else}
				nn→{mode === 'katakana' ? 'ン' : 'ん'} · tt→{mode === 'katakana' ? 'ッ' : 'っ'} · -→ー
			{/if}
		</span>
	</div>

	{#if multiline}
		<textarea
			bind:this={textareaEl}
			{value}
			oninput={handleInput}
			onkeydown={handleKeydown}
			onblur={flushTrailingN}
			placeholder={activePlaceholder}
			{rows}
			{disabled}
			autocomplete="off"
			autocapitalize="none"
			spellcheck="false"
			class="ime-field ime-textarea"
		></textarea>
	{:else}
		<input
			bind:this={inputEl}
			type="text"
			{value}
			oninput={handleInput}
			onkeydown={handleKeydown}
			onblur={flushTrailingN}
			placeholder={activePlaceholder}
			{disabled}
			autocomplete="off"
			autocapitalize="none"
			spellcheck="false"
			class="ime-field ime-single"
		/>
	{/if}
</div>

<style>
	.kana-input-wrap {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		flex: 1;
		min-width: 0;
	}

	.ime-bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.ime-radios {
		display: inline-flex;
		align-items: center;
		padding: 0.16rem;
		border-radius: 999px;
		background: var(--surface-alt);
		border: 1px solid var(--border);
		gap: 0.12rem;
	}

	.ime-radio {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0.22rem 0.65rem;
		border-radius: 999px;
		font-size: 0.8rem;
		font-weight: 700;
		color: var(--text-muted);
		cursor: pointer;
		user-select: none;
		transition: background 0.14s ease, color 0.14s ease;
	}

	.ime-radio:has(input:focus-visible) {
		outline: 2px solid var(--indigo);
		outline-offset: 2px;
	}

	.ime-radio input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
		width: 0;
		height: 0;
	}

	.ime-radio:hover {
		color: var(--text);
	}

	.ime-radio.active {
		background: var(--surface);
		color: var(--text);
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
	}

	.mode-hira .ime-radio.active {
		background: var(--indigo);
		color: #fff;
	}

	.mode-kata .ime-radio.active {
		background: var(--primary);
		color: #fff;
	}

	.ime-hint {
		font-size: 0.72rem;
		color: var(--text-muted);
		opacity: 0.85;
	}

	.ime-field {
		width: 100%;
		border: 1.5px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--bg);
		color: var(--text);
		font-family: inherit;
		font-size: 1.08rem;
		line-height: 1.45;
		transition: border-color 0.15s ease, box-shadow 0.15s ease;
	}

	.ime-single {
		padding: 0.72rem 0.95rem;
	}

	.ime-textarea {
		padding: 0.7rem 0.9rem;
		resize: vertical;
		min-height: 3.1rem;
	}

	.ime-field:focus {
		outline: none;
		border-color: var(--indigo);
		box-shadow: 0 0 0 3px rgba(45, 74, 124, 0.12);
	}

	.mode-hira .ime-field {
		border-color: rgba(45, 74, 124, 0.45);
	}

	.mode-kata .ime-field {
		border-color: rgba(185, 56, 44, 0.45);
	}

	.mode-kata .ime-field:focus {
		border-color: var(--primary);
		box-shadow: 0 0 0 3px var(--primary-soft);
	}

	.ime-field:disabled {
		opacity: 0.65;
		cursor: not-allowed;
	}

	.compact .ime-single {
		padding: 0.6rem 0.85rem;
		font-size: 1rem;
	}
</style>
