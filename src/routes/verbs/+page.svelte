<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { base } from '$app/paths';
	import {
		ALL_TENSE_FORMS,
		CORE_PLAIN_FORMS,
		CORE_POLITE_FORMS,
		DRILLABLE_FORMS,
		ESSENTIAL_EXTRA_FORMS,
		GODAN_ROW_TABLE,
		VERB_FORM_MAP,
		VERB_FORMS,
		VERB_LIST,
		checkConjugationAnswer,
		conjugateVerb,
		explainClassification,
		generateConjugationDistractors,
		getAllConjugations,
		type ConjugatedForm,
		type VerbEntry,
		type VerbFormId,
		type VerbGroup
	} from '$lib/data/verbs';
	import { SRSDeck } from '$lib/srs';
	import { speakJapanese } from '$lib/audio';
	import { loadMistakeLog, logMistake } from '$lib/masteryStore';
	import { getUnlockedKanjiSet, loadPathProgress } from '$lib/pathStore';
	import { SYNC_UPDATED_EVENT } from '$lib/cloudSync';
	import KanaInput from '$lib/components/KanaInput.svelte';
	import type { InputMode } from '$lib/kanaIme';

	type PageTab = 'guide' | 'classify' | 'conjugate';
	type GuideFilter = 'all' | 'godan' | 'ichidan' | 'sneaky' | 'irregular';
	type DrillPoolFilter = 'all' | 'godan' | 'ichidan' | 'tricky';
	type ClassifyPoolFilter = 'all' | 'tricky-ru' | 'with-irregular';
	type DrillStyle = 'type' | 'choice';

	interface ConjDrillCard {
		id: string;
		verb: VerbEntry;
		form: VerbFormId;
		target: ConjugatedForm;
		choices?: string[];
		bakedUseKanji?: boolean;
	}

	interface MissedRecord {
		verb: VerbEntry;
		form?: VerbFormId;
		expected: string;
		userInput: string;
		rule: string;
		audio: string;
	}

	// Global page state
	let activeTab = $state<PageTab>('guide');
	let showKanji = $state(false);

	// ── Guide & Matrix State ──
	let guideFilter = $state<GuideFilter>('all');
	let guideSearch = $state('');
	let selectedVerb = $state<VerbEntry>(VERB_LIST[0]);

	// ── Classify Drill State (Godan vs Ichidan vs Irregular) ──
	let classifyDeck = $state<SRSDeck | null>(null);
	let classifyPool = $state<ClassifyPoolFilter>('all');
	let classifyCount = $state<number>(12);
	let classifyActive = $state(false);
	let classifyQueue = $state<VerbEntry[]>([]);
	let classifyCurrent = $state<VerbEntry | null>(null);
	let classifyChoice = $state<VerbGroup | null>(null);
	let classifyFeedback = $state<'none' | 'correct' | 'wrong'>('none');
	let classifyDone = $state(0);
	let classifyTotal = $state(0);
	let classifyFirstTryCorrect = $state(0);
	let classifyStreak = $state(0);
	let classifyBestStreak = $state(0);
	let classifyMissed = $state<MissedRecord[]>([]);
	let classifySeenIds = $state<Set<string>>(new Set());

	// ── Conjugation Drill State ──
	let conjDeck = $state<SRSDeck | null>(null);
	let deckVersion = $state(0);
	let selectedForms = $state<VerbFormId[]>([...ALL_TENSE_FORMS]);
	let conjPool = $state<DrillPoolFilter>('all');
	let conjStyle = $state<DrillStyle>('type');
	let conjCount = $state<number>(12);
	let conjActive = $state(false);
	let conjQueue = $state<ConjDrillCard[]>([]);
	let conjCurrent = $state<ConjDrillCard | null>(null);
	let conjTyped = $state('');
	let conjImeMode = $state<InputMode>('hiragana');
	let conjInputEl = $state<KanaInput | null>(null);
	let conjSelectedChoice = $state<string | null>(null);
	let conjFeedback = $state<'none' | 'correct' | 'wrong'>('none');
	let conjShowHint = $state(false);
	let conjDone = $state(0);
	let conjTotal = $state(0);
	let conjFirstTryCorrect = $state(0);
	let conjStreak = $state(0);
	let conjBestStreak = $state(0);
	let conjMissed = $state<MissedRecord[]>([]);
	let conjSeenIds = $state<Set<string>>(new Set());
	let autoAdvanceTimer: ReturnType<typeof setTimeout> | null = null;

	// Derived data for Guide
	let filteredGuideVerbs = $derived.by(() => {
		const q = guideSearch.trim().toLowerCase();
		return VERB_LIST.filter((v) => {
			if (guideFilter === 'godan' && v.group !== 'godan') return false;
			if (guideFilter === 'ichidan' && v.group !== 'ichidan') return false;
			if (guideFilter === 'sneaky' && !v.isSneakyGodan) return false;
			if (guideFilter === 'irregular' && v.group !== 'irregular') return false;
			if (!q) return true;
			return (
				v.dictKana.includes(q) ||
				v.dictKanji.includes(q) ||
				v.meaning.toLowerCase().includes(q) ||
				v.id.toLowerCase().includes(q)
			);
		});
	});

	let selectedConjugations = $derived(getAllConjugations(selectedVerb));

	const comparisonVerbs = [
		VERB_LIST.find((v) => v.id === 'taberu')!,
		VERB_LIST.find((v) => v.id === 'kaeru')!,
		VERB_LIST.find((v) => v.id === 'nomu')!,
		VERB_LIST.find((v) => v.id === 'iku')!,
		VERB_LIST.find((v) => v.id === 'suru')!,
		VERB_LIST.find((v) => v.id === 'kuru')!
	];

	const comparisonForms: VerbFormId[] = [
		'polite_present',
		'polite_past',
		'plain_neg',
		'plain_past',
		'te_form',
		'potential'
	];

	const sneakyVerbs = VERB_LIST.filter((v) => v.isSneakyGodan);

	onMount(() => {
		const progress = loadPathProgress();
		const unlocked = getUnlockedKanjiSet(progress);
		// Default to kana-first (Units 1-7); auto-enable kanji if learner reached Unit 9+ action kanji
		showKanji = unlocked.size >= 20;
		classifyDeck = new SRSDeck('verbs:classify');
		conjDeck = new SRSDeck('verbs:conjugation');

		const onSyncUpdate = () => {
			classifyDeck = new SRSDeck('verbs:classify');
			conjDeck = new SRSDeck('verbs:conjugation');
		};
		window.addEventListener(SYNC_UPDATED_EVENT, onSyncUpdate);
		return () => {
			if (autoAdvanceTimer) clearTimeout(autoAdvanceTimer);
			window.removeEventListener(SYNC_UPDATED_EVENT, onSyncUpdate);
		};
	});

	function clearAutoAdvance() {
		if (autoAdvanceTimer) {
			clearTimeout(autoAdvanceTimer);
			autoAdvanceTimer = null;
		}
	}

	function shuffle<T>(arr: T[]): T[] {
		const copy = [...arr];
		for (let i = copy.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[copy[i], copy[j]] = [copy[j], copy[i]];
		}
		return copy;
	}

	function displayDict(v: VerbEntry): string {
		return showKanji ? v.dictKanji : v.dictKana;
	}

	function displayForm(c: ConjugatedForm): { stem: string; ending: string; full: string } {
		return showKanji
			? { stem: c.stemKanji, ending: c.endingKanji, full: c.kanji }
			: { stem: c.stemKana, ending: c.endingKana, full: c.kana };
	}

	function groupLabel(group: VerbGroup, isSneaky?: boolean): string {
		if (group === 'ichidan') return 'Ichidan (る-verb)';
		if (group === 'irregular') return 'Irregular';
		return isSneaky ? 'Godan · Trap!' : 'Godan (う-verb)';
	}

	function groupBadgeClass(group: VerbGroup, isSneaky?: boolean): string {
		if (group === 'ichidan') return 'badge-indigo';
		if (group === 'irregular') return 'badge-primary';
		return isSneaky ? 'badge-warn' : 'badge-success';
	}

	function switchTab(tab: PageTab) {
		clearAutoAdvance();
		activeTab = tab;
	}

	// ── Quick-launch conjugation drill for a single inspected verb ──
	function drillSingleVerb(verb: VerbEntry) {
		clearAutoAdvance();
		activeTab = 'conjugate';
		const forms = ALL_TENSE_FORMS.filter((f) => !verb.skipForms?.includes(f));
		const cards: ConjDrillCard[] = shuffle(forms).map((form) => {
			const target = conjugateVerb(verb, form);
			return {
				id: `${verb.id}:${form}`,
				verb,
				form,
				target,
				choices:
					conjStyle === 'choice'
						? shuffle([
								showKanji ? target.kanji : target.kana,
								...generateConjugationDistractors(verb, form, showKanji)
							])
						: undefined
			};
		});
		launchConjugationCards(cards);
	}

	// ══════════════════════════════════════════════════
	// DRILL 1: GODAN VS ICHIDAN VS IRREGULAR CLASSIFIER
	// ══════════════════════════════════════════════════

	function getClassifyCandidates(): VerbEntry[] {
		if (classifyPool === 'tricky-ru') {
			return VERB_LIST.filter((v) => v.group === 'ichidan' || v.isSneakyGodan);
		}
		if (classifyPool === 'with-irregular') {
			return VERB_LIST.filter(
				(v) => v.group === 'irregular' || v.isSneakyGodan || v.group === 'ichidan'
			);
		}
		return VERB_LIST;
	}

	function startClassifyDrill(overrideVerbs?: VerbEntry[]) {
		clearAutoAdvance();
		const deck = classifyDeck ?? new SRSDeck('verbs:classify');
		classifyDeck = deck;

		let selected: VerbEntry[];
		if (overrideVerbs && overrideVerbs.length > 0) {
			selected = shuffle(overrideVerbs);
		} else {
			const pool = getClassifyCandidates();
			const dueSet = new Set(deck.getDueCards(pool.map((v) => v.id)));
			const due = shuffle(pool.filter((v) => dueSet.has(v.id)));
			const rest = shuffle(pool.filter((v) => !dueSet.has(v.id)));
			selected = [...due, ...rest].slice(0, Math.min(classifyCount, pool.length));
		}

		classifyQueue = selected;
		classifyTotal = selected.length;
		classifyDone = 0;
		classifyFirstTryCorrect = 0;
		classifyStreak = 0;
		classifyBestStreak = 0;
		classifyMissed = [];
		classifySeenIds = new Set();
		classifyActive = true;
		loadNextClassifyCard();
	}

	function loadNextClassifyCard() {
		clearAutoAdvance();
		if (classifyQueue.length === 0) {
			classifyCurrent = null;
			return;
		}
		classifyCurrent = classifyQueue[0];
		classifyChoice = null;
		classifyFeedback = 'none';
	}

	function submitClassifyChoice(guess: VerbGroup) {
		if (!classifyCurrent || classifyFeedback !== 'none') return;
		const verb = classifyCurrent;
		classifyChoice = guess;
		const ok = guess === verb.group;
		classifyFeedback = ok ? 'correct' : 'wrong';
		speakJapanese(verb.dictKana);

		const isFirstTry = !classifySeenIds.has(verb.id);
		const nextSeen = new Set(classifySeenIds);
		nextSeen.add(verb.id);
		classifySeenIds = nextSeen;

		classifyDeck?.review(verb.id, ok ? 5 : 1);

		if (ok) {
			if (isFirstTry) classifyFirstTryCorrect += 1;
			classifyDone += 1;
			classifyStreak += 1;
			if (classifyStreak > classifyBestStreak) classifyBestStreak = classifyStreak;
			autoAdvanceTimer = setTimeout(() => advanceClassifyCard(), 950);
		} else {
			classifyStreak = 0;
			const expectedLabel = groupLabel(verb.group, verb.isSneakyGodan);
			const rule = explainClassification(verb);
			if (!classifyMissed.some((m) => m.verb.id === verb.id)) {
				classifyMissed = [
					...classifyMissed,
					{
						verb,
						expected: expectedLabel,
						userInput: groupLabel(guess),
						rule,
						audio: verb.dictKana
					}
				];
			}
			logMistake(loadMistakeLog(), {
				key: `verb-class:${verb.id}`,
				label: `${verb.dictKana} (${verb.meaning})`,
				expected: expectedLabel,
				category: 'concept',
				wrongInput: groupLabel(guess),
				audioText: verb.dictKana
			});
		}
	}

	function advanceClassifyCard() {
		clearAutoAdvance();
		if (!classifyCurrent) return;
		const rest = classifyQueue.slice(1);
		if (classifyFeedback === 'wrong') {
			rest.splice(Math.min(2, rest.length), 0, classifyCurrent);
		}
		classifyQueue = rest;
		loadNextClassifyCard();
	}

	// ══════════════════════════════════════════════════
	// DRILL 2: CONJUGATION ENGINE DRILL
	// ══════════════════════════════════════════════════

	function applyFormPreset(preset: 'all-tenses' | 'polite' | 'plain' | 'past' | 'extra' | 'everything') {
		if (preset === 'all-tenses') selectedForms = [...ALL_TENSE_FORMS];
		else if (preset === 'polite') selectedForms = [...CORE_POLITE_FORMS];
		else if (preset === 'plain') selectedForms = [...CORE_PLAIN_FORMS];
		else if (preset === 'past')
			selectedForms = ['polite_past', 'polite_past_neg', 'plain_past', 'plain_past_neg'];
		else if (preset === 'extra') selectedForms = [...ESSENTIAL_EXTRA_FORMS];
		else selectedForms = [...DRILLABLE_FORMS];
	}

	function toggleFormSelection(id: VerbFormId) {
		if (selectedForms.includes(id)) {
			if (selectedForms.length > 1) {
				selectedForms = selectedForms.filter((f) => f !== id);
			}
		} else {
			selectedForms = [...selectedForms, id];
		}
	}

	function getConjVerbCandidates(): VerbEntry[] {
		if (conjPool === 'godan') return VERB_LIST.filter((v) => v.group === 'godan');
		if (conjPool === 'ichidan') return VERB_LIST.filter((v) => v.group === 'ichidan');
		if (conjPool === 'tricky')
			return VERB_LIST.filter(
				(v) => v.isSneakyGodan || v.group === 'irregular' || v.id === 'iku' || v.id === 'aru' || v.id === 'kau'
			);
		return VERB_LIST;
	}

	let conjDueCount = $derived.by(() => {
		void deckVersion;
		if (!conjDeck) return 0;
		const verbs = getConjVerbCandidates();
		let count = 0;
		for (const v of verbs) {
			for (const f of selectedForms) {
				if (v.skipForms?.includes(f)) continue;
				const cardId = `${v.id}:${f}`;
				if (conjDeck.hasReviewed(cardId) && conjDeck.isDue(cardId)) count += 1;
			}
		}
		return count;
	});

	function buildConjugationCard(verb: VerbEntry, form: VerbFormId): ConjDrillCard {
		const target = conjugateVerb(verb, form);
		const useKanji = showKanji;
		return {
			id: `${verb.id}:${form}`,
			verb,
			form,
			target,
			bakedUseKanji: useKanji,
			choices:
				conjStyle === 'choice'
					? shuffle([
							useKanji ? target.kanji : target.kana,
							...generateConjugationDistractors(verb, form, useKanji)
						])
					: undefined
		};
	}

	function startConjugationDrill() {
		clearAutoAdvance();
		const deck = conjDeck ?? new SRSDeck('verbs:conjugation');
		conjDeck = deck;

		const verbs = getConjVerbCandidates();
		const allPairs: { verb: VerbEntry; form: VerbFormId; id: string; due: boolean; seen: boolean }[] = [];

		for (const v of verbs) {
			for (const f of selectedForms) {
				if (v.skipForms?.includes(f)) continue;
				const id = `${v.id}:${f}`;
				allPairs.push({
					verb: v,
					form: f,
					id,
					due: deck.isDue(id),
					seen: deck.hasReviewed(id)
				});
			}
		}

		// Prioritize due reviewed cards, then unseen pairs spread across distinct verbs & forms
		const dueReviewed = shuffle(allPairs.filter((p) => p.seen && p.due));
		const fresh = shuffle(allPairs.filter((p) => !p.seen));
		const notDueYet = shuffle(allPairs.filter((p) => p.seen && !p.due));
		const ordered = [...dueReviewed, ...fresh, ...notDueYet];

		// Pick cards while balancing across verbs and forms so we don't repeat the same verb 5 times in a row
		const picked: typeof ordered = [];
		const verbCounts = new Map<string, number>();
		const formCounts = new Map<VerbFormId, number>();

		for (const p of ordered) {
			if (picked.length >= conjCount) break;
			const vc = verbCounts.get(p.verb.id) ?? 0;
			const fc = formCounts.get(p.form) ?? 0;
			const maxPerVerb = verbs.length >= conjCount ? 1 : Math.ceil(conjCount / verbs.length);
			const maxPerForm = Math.max(2, Math.ceil(conjCount / selectedForms.length) + 1);
			if (vc < maxPerVerb && fc < maxPerForm) {
				picked.push(p);
				verbCounts.set(p.verb.id, vc + 1);
				formCounts.set(p.form, fc + 1);
			}
		}

		for (const p of ordered) {
			if (picked.length >= conjCount) break;
			if (!picked.some((x) => x.id === p.id)) picked.push(p);
		}

		const cards = shuffle(picked).map((p) => buildConjugationCard(p.verb, p.form));
		launchConjugationCards(cards);
	}

	function retryMissedConjugations() {
		if (conjMissed.length === 0) return;
		const cards = shuffle(
			conjMissed
				.filter((m): m is MissedRecord & { form: VerbFormId } => Boolean(m.form))
				.map((m) => buildConjugationCard(m.verb, m.form))
		);
		launchConjugationCards(cards);
	}

	function launchConjugationCards(cards: ConjDrillCard[]) {
		clearAutoAdvance();
		conjQueue = cards;
		conjTotal = cards.length;
		conjDone = 0;
		conjFirstTryCorrect = 0;
		conjStreak = 0;
		conjBestStreak = 0;
		conjMissed = [];
		conjSeenIds = new Set();
		conjActive = true;
		loadNextConjCard();
	}

	function loadNextConjCard() {
		clearAutoAdvance();
		if (conjQueue.length === 0) {
			conjCurrent = null;
			return;
		}
		conjCurrent = conjQueue[0];
		conjTyped = '';
		conjSelectedChoice = null;
		conjFeedback = 'none';
		conjShowHint = false;
		if (conjStyle === 'type') {
			tick().then(() => conjInputEl?.focus());
		}
	}

	function submitTypedConjugation() {
		if (!conjCurrent || conjFeedback !== 'none' || !conjTyped.trim()) return;
		const ok = checkConjugationAnswer(conjTyped, conjCurrent.target);
		gradeConjugation(ok, conjTyped.trim());
	}

	function submitChoiceConjugation(choice: string) {
		if (!conjCurrent || conjFeedback !== 'none') return;
		conjSelectedChoice = choice;
		const useKanji = conjCurrent.bakedUseKanji ?? showKanji;
		const expected = useKanji ? conjCurrent.target.kanji : conjCurrent.target.kana;
		gradeConjugation(choice === expected, choice);
	}

	function revealConjugationAnswer() {
		if (!conjCurrent || conjFeedback !== 'none') return;
		gradeConjugation(false, '(skipped)');
	}

	function gradeConjugation(ok: boolean, userInput: string) {
		if (!conjCurrent) return;
		const card = conjCurrent;
		conjFeedback = ok ? 'correct' : 'wrong';
		speakJapanese(card.target.kana);

		const isFirstTry = !conjSeenIds.has(card.id);
		const nextSeen = new Set(conjSeenIds);
		nextSeen.add(card.id);
		conjSeenIds = nextSeen;

		conjDeck?.review(card.id, ok ? (conjShowHint ? 4 : 5) : 1);
		deckVersion += 1;

		if (ok) {
			if (isFirstTry) conjFirstTryCorrect += 1;
			conjDone += 1;
			conjStreak += 1;
			if (conjStreak > conjBestStreak) conjBestStreak = conjStreak;
			autoAdvanceTimer = setTimeout(() => advanceConjCard(), 1050);
		} else {
			conjStreak = 0;
			const formMeta = VERB_FORM_MAP.get(card.form)!;
			const expectedDisplay = showKanji
				? `${card.target.kanji} (${card.target.kana})`
				: card.target.kana;
			if (!conjMissed.some((m) => m.verb.id === card.verb.id && m.form === card.form)) {
				conjMissed = [
					...conjMissed,
					{
						verb: card.verb,
						form: card.form,
						expected: expectedDisplay,
						userInput,
						rule: card.target.ruleStep,
						audio: card.target.kana
					}
				];
			}
			logMistake(loadMistakeLog(), {
				key: `verb-conj:${card.id}`,
				label: `${card.verb.dictKana} → ${formMeta.shortLabel}`,
				expected: `${card.target.kana} (${card.target.ruleStep})`,
				category: 'concept',
				wrongInput: userInput,
				audioText: card.target.kana
			});
		}
	}

	function advanceConjCard() {
		clearAutoAdvance();
		if (!conjCurrent) return;
		const rest = conjQueue.slice(1);
		if (conjFeedback === 'wrong') {
			const requeued = buildConjugationCard(conjCurrent.verb, conjCurrent.form);
			rest.splice(Math.min(2, rest.length), 0, requeued);
		}
		conjQueue = rest;
		loadNextConjCard();
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
		const target = e.target as HTMLElement | null;
		const isButtonFocused = target?.tagName === 'BUTTON' || target?.tagName === 'A';

		if (activeTab === 'classify' && classifyActive && classifyCurrent) {
			if (classifyFeedback === 'none') {
				if (e.key === '1') {
					e.preventDefault();
					submitClassifyChoice('godan');
				} else if (e.key === '2') {
					e.preventDefault();
					submitClassifyChoice('ichidan');
				} else if (e.key === '3') {
					e.preventDefault();
					submitClassifyChoice('irregular');
				}
			} else if ((e.key === 'Enter' || e.key === ' ') && !isButtonFocused) {
				e.preventDefault();
				advanceClassifyCard();
			}
			return;
		}

		if (activeTab === 'conjugate' && conjActive && conjCurrent) {
			if (conjFeedback !== 'none' && e.key === 'Enter' && !isButtonFocused) {
				e.preventDefault();
				advanceConjCard();
				return;
			}
			if (conjStyle === 'choice' && conjFeedback === 'none' && conjCurrent.choices) {
				const idx = Number(e.key) - 1;
				if (idx >= 0 && idx < conjCurrent.choices.length) {
					e.preventDefault();
					submitChoiceConjugation(conjCurrent.choices[idx]);
				}
			}
		}
	}

	function tutorPromptUrl(v: VerbEntry): string {
		const prompt = `Quiz me Socratically on conjugating ${v.dictKana} (${v.dictKanji}, "${v.meaning}") — test whether it is Godan, Ichidan, or Irregular, and grill me on its polite & plain tenses and て-form.`;
		return `${base}/tutor?stage=verbs-conjugation&prompt=${encodeURIComponent(prompt)}`;
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class="lab-header">
	<div>
		<span class="badge badge-indigo">Stage 3 Companion Lab</span>
		<h1 class="jp-serif">Verb Conjugations <span class="sub-jp">動詞・活用</span></h1>
		<p class="lab-desc">
			Master Godan vs Ichidan verb classes, polite & plain tenses, and core stem rules — then drill
			classification and conjugation until they become reflex.
		</p>
	</div>

	<div class="lab-actions">
		<button
			type="button"
			class="btn script-toggle"
			onclick={() => (showKanji = !showKanji)}
			title="Toggle between Kana-first and Kanji display"
		>
			{showKanji ? '漢字 Kanji On' : 'かな Kana-First'}
		</button>
		<button
			type="button"
			class="btn"
			class:btn-primary={activeTab === 'guide'}
			onclick={() => switchTab('guide')}
		>
			Guide & Matrix
		</button>
		<button
			type="button"
			class="btn"
			class:btn-primary={activeTab === 'classify'}
			onclick={() => switchTab('classify')}
		>
			Godan vs Ichidan
		</button>
		<button
			type="button"
			class="btn"
			class:btn-primary={activeTab === 'conjugate'}
			onclick={() => switchTab('conjugate')}
		>
			Conjugation Drills
		</button>
	</div>
</div>

<!-- ══════════════════════════════════════════════════ -->
<!-- TAB 1: GUIDE & INTERACTIVE CONJUGATION MATRIX      -->
<!-- ══════════════════════════════════════════════════ -->
{#if activeTab === 'guide'}
	<!-- Godan vs Ichidan vs Irregular 3-card cheat sheet -->
	<section class="rules-grid" aria-label="Verb class rules">
		<article class="card rule-card ichidan-card">
			<div class="rule-head">
				<span class="badge badge-indigo">Ichidan · 一段 (る-verbs)</span>
				<span class="rule-tag">1 step</span>
			</div>
			<h2>Drop る, attach any ending</h2>
			<p>
				Always ends in <strong>-iru</strong> or <strong>-eru</strong> (e.g., たべる, みる, おきる,
				ねる). The stem never changes — just drop the final <strong>る</strong> and glue on the tense
				ending.
			</p>
			<div class="mini-formula">
				<code>たべ<span class="dim">る</span></code> → <code>たべ<b>ます</b></code> ·
				<code>たべ<b>ない</b></code> · <code>たべ<b>た</b></code> · <code>たべ<b>て</b></code>
			</div>
		</article>

		<article class="card rule-card godan-card">
			<div class="rule-head">
				<span class="badge badge-success">Godan · 五段 (う-verbs)</span>
				<span class="rule-tag">5 vowel rows</span>
			</div>
			<h2>Shift the final kana across あ・い・う・え・お</h2>
			<p>
				Includes <strong>every verb not ending in る</strong> (のむ, いく, かう, はなす),
				<strong>all -aru / -uru / -oru verbs</strong> (わかる, つくる, とる), plus a small set of
				<strong>sneaky -iru / -eru traps</strong> (かえる, はいる, はしる, しる, きる).
			</p>
			<div class="mini-formula">
				<code>の<b>む</b></code> → <code>の<b>ま</b>ない</code> · <code>の<b>み</b>ます</code> ·
				<code>の<b>め</b>る</code> · <code>の<b>も</b>う</code>
			</div>
		</article>

		<article class="card rule-card irreg-card">
			<div class="rule-head">
				<span class="badge badge-primary">Irregular · 不規則</span>
				<span class="rule-tag">Only 2 verbs!</span>
			</div>
			<h2>Just する and くる (来る)</h2>
			<p>
				Japanese has only <strong>two</strong> irregular verb patterns (plus noun+する compounds like
				べんきょうする). Memorize these two and you can conjugate almost any verb in the language.
			</p>
			<div class="mini-formula">
				<code>する</code> → <code>します / しない / した</code><br />
				<code>くる</code> → <code>きます / <b>こ</b>ない / きた</code>
			</div>
		</article>
	</section>

	<!-- Interactive Verb Conjugation Workbench -->
	<section class="workbench">
		<div class="verb-picker card">
			<div class="picker-top">
				<h3>Interactive Verb Matrix</h3>
				<input
					type="search"
					class="search-input"
					bind:value={guideSearch}
					placeholder="Filter verbs (eat, のむ, 帰る…)"
				/>
				<div class="filter-chips">
					<button
						type="button"
						class="chip"
						class:active={guideFilter === 'all'}
						onclick={() => (guideFilter = 'all')}
					>
						All ({VERB_LIST.length})
					</button>
					<button
						type="button"
						class="chip"
						class:active={guideFilter === 'godan'}
						onclick={() => (guideFilter = 'godan')}
					>
						Godan
					</button>
					<button
						type="button"
						class="chip"
						class:active={guideFilter === 'ichidan'}
						onclick={() => (guideFilter = 'ichidan')}
					>
						Ichidan
					</button>
					<button
						type="button"
						class="chip"
						class:active={guideFilter === 'sneaky'}
						onclick={() => (guideFilter = 'sneaky')}
					>
						Sneaky Traps ({sneakyVerbs.length})
					</button>
					<button
						type="button"
						class="chip"
						class:active={guideFilter === 'irregular'}
						onclick={() => (guideFilter = 'irregular')}
					>
						Irregular
					</button>
				</div>
			</div>

			<div class="verb-list" role="listbox" aria-label="Select verb to inspect">
				{#each filteredGuideVerbs as v (v.id)}
					<button
						type="button"
						class="verb-row"
						class:selected={selectedVerb.id === v.id}
						onclick={() => (selectedVerb = v)}
					>
						<div class="verb-row-main">
							<strong class="verb-jp">{displayDict(v)}</strong>
							{#if showKanji && v.dictKanji !== v.dictKana}
								<span class="verb-furi">{v.dictKana}</span>
							{/if}
							<span class="verb-mean">{v.meaning}</span>
						</div>
						<span class={`badge mini-badge ${groupBadgeClass(v.group, v.isSneakyGodan)}`}>
							{v.group === 'ichidan'
								? 'Ichidan'
								: v.group === 'irregular'
									? 'Irreg'
									: v.isSneakyGodan
										? 'Trap'
										: 'Godan'}
						</span>
					</button>
				{/each}
			</div>
		</div>

		<!-- Inspector Panel -->
		<div class="inspector card">
			<div class="inspector-header">
				<div class="inspector-title">
					<button
						type="button"
						class="big-verb-btn"
						onclick={() => speakJapanese(selectedVerb.dictKana)}
						title="Listen to dictionary form"
					>
						<span class="big-verb">{displayDict(selectedVerb)}</span>
						<span class="speaker-pill">🔊</span>
					</button>
					{#if showKanji && selectedVerb.dictKanji !== selectedVerb.dictKana}
						<span class="inspector-kana">{selectedVerb.dictKana}</span>
					{/if}
					<div class="inspector-sub">
						<span class={`badge ${groupBadgeClass(selectedVerb.group, selectedVerb.isSneakyGodan)}`}>
							{groupLabel(selectedVerb.group, selectedVerb.isSneakyGodan)}
						</span>
						<span class="badge">{selectedVerb.jlpt}</span>
						<span class="meaning-text">{selectedVerb.meaning}</span>
					</div>
				</div>

				<div class="inspector-ctas">
					<button
						type="button"
						class="btn btn-primary"
						onclick={() => drillSingleVerb(selectedVerb)}
					>
						Drill This Verb →
					</button>
					<a href={tutorPromptUrl(selectedVerb)} class="btn"> Ask Tutor </a>
				</div>
			</div>

			<p class="why-line">{explainClassification(selectedVerb)}</p>

			{#if selectedVerb.specialNote}
				<div class="trap-callout">
					<strong>Watch out:</strong>
					{selectedVerb.specialNote}
				</div>
			{/if}

			<!-- Core Tenses Matrix: Polite vs Plain across 4 Tense/Polarity quadrants -->
			<div class="matrix-section">
				<div class="matrix-section-head">
					<h4>Core Tenses — Polite vs Plain</h4>
					<span class="hint-text">Click any form to hear pronunciation · highlighted = inflected ending</span>
				</div>

				<div class="tense-table-wrap">
					<table class="tense-table">
						<thead>
							<tr>
								<th>Tense & Polarity</th>
								<th>Polite (丁寧語 · 〜ます)</th>
								<th>Plain / Casual (普通形)</th>
							</tr>
						</thead>
						<tbody>
							{#each [
								{
									label: 'Non-Past Affirmative',
									sub: `${selectedVerb.baseEnglish} / will ${selectedVerb.baseEnglish}`,
									politeId: 'polite_present' as VerbFormId,
									plainId: 'dict' as VerbFormId
								},
								{
									label: 'Non-Past Negative',
									sub: `do not ${selectedVerb.baseEnglish}`,
									politeId: 'polite_neg' as VerbFormId,
									plainId: 'plain_neg' as VerbFormId
								},
								{
									label: 'Past Affirmative',
									sub: selectedVerb.pastEnglish,
									politeId: 'polite_past' as VerbFormId,
									plainId: 'plain_past' as VerbFormId
								},
								{
									label: 'Past Negative',
									sub: `did not ${selectedVerb.baseEnglish}`,
									politeId: 'polite_past_neg' as VerbFormId,
									plainId: 'plain_past_neg' as VerbFormId
								}
							] as row}
								{@const polite = selectedConjugations[row.politeId]}
								{@const plain = selectedConjugations[row.plainId]}
								{@const pDisp = displayForm(polite)}
								{@const cDisp = displayForm(plain)}
								<tr>
									<td class="row-label-cell">
										<strong>{row.label}</strong>
										<span>{row.sub}</span>
									</td>
									<td>
										<button
											type="button"
											class="conj-cell-btn"
											onclick={() => speakJapanese(polite.kana)}
										>
											<span class="conj-jp">
												{pDisp.stem}<span class="conj-end">{pDisp.ending}</span>
											</span>
											{#if showKanji && polite.kanji !== polite.kana}
												<span class="conj-furi">{polite.kana}</span>
											{/if}
											<span class="conj-romaji">{polite.romaji}</span>
											<span class="conj-rule">{polite.ruleStep}</span>
										</button>
									</td>
									<td>
										<button
											type="button"
											class="conj-cell-btn"
											onclick={() => speakJapanese(plain.kana)}
										>
											<span class="conj-jp">
												{cDisp.stem}<span class="conj-end">{cDisp.ending}</span>
											</span>
											{#if showKanji && plain.kanji !== plain.kana}
												<span class="conj-furi">{plain.kana}</span>
											{/if}
											<span class="conj-romaji">{plain.romaji}</span>
											<span class="conj-rule">{plain.ruleStep}</span>
										</button>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</div>

			<!-- Essential Forms -->
			<div class="matrix-section">
				<div class="matrix-section-head">
					<h4>Essential Stems & Forms (N5–N4)</h4>
				</div>
				<div class="extra-forms-grid">
					{#each ESSENTIAL_EXTRA_FORMS as formId}
						{@const meta = VERB_FORM_MAP.get(formId)!}
						{@const skipped = selectedVerb.skipForms?.includes(formId)}
						{@const conj = selectedConjugations[formId]}
						{@const disp = displayForm(conj)}
						<button
							type="button"
							class="extra-form-card"
							class:muted-card={skipped}
							onclick={() => speakJapanese(conj.kana)}
						>
							<div class="extra-top">
								<span class="extra-label">{meta.label}</span>
								<span class="extra-jp-tag">{meta.jpLabel}</span>
							</div>
							<div class="conj-jp big-extra">
								{disp.stem}<span class="conj-end">{disp.ending}</span>
							</div>
							{#if showKanji && conj.kanji !== conj.kana}
								<span class="conj-furi">{conj.kana}</span>
							{/if}
							<span class="conj-romaji">{conj.romaji} · {meta.englishCue(selectedVerb)}</span>
							<span class="conj-rule">{conj.ruleStep}</span>
						</button>
					{/each}
				</div>
			</div>
		</div>
	</section>

	<!-- Side-by-Side Comparison: Ichidan vs Sneaky Godan vs Regular Godan vs Irregular -->
	<section class="card ref-block">
		<div class="ref-head">
			<div>
				<h3>Side-by-Side Contrast: Ichidan vs Godan vs Irregular</h3>
				<p>
					Notice how <strong>たべる</strong> (Ichidan) drops <code>る</code> cleanly, while
					<strong>かえる</strong> (Sneaky Godan) shifts <code>る → り / ら / った</code> just like every
					other Godan verb.
				</p>
			</div>
			<button
				type="button"
				class="btn btn-primary"
				onclick={() => {
					classifyPool = 'tricky-ru';
					switchTab('classify');
					startClassifyDrill();
				}}
			>
				Drill Tricky -iru/-eru Traps →
			</button>
		</div>

		<div class="table-scroll">
			<table class="compare-table">
				<thead>
					<tr>
						<th>Verb</th>
						<th>Class</th>
						{#each comparisonForms as fId}
							<th>{VERB_FORM_MAP.get(fId)?.shortLabel}</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each comparisonVerbs as v}
						<tr>
							<td>
								<button
									type="button"
									class="inline-audio"
									onclick={() => speakJapanese(v.dictKana)}
								>
									<strong>{displayDict(v)}</strong>
									<small>{v.baseEnglish}</small>
								</button>
							</td>
							<td>
								<span class={`badge mini-badge ${groupBadgeClass(v.group, v.isSneakyGodan)}`}>
									{groupLabel(v.group, v.isSneakyGodan)}
								</span>
							</td>
							{#each comparisonForms as fId}
								{@const c = conjugateVerb(v, fId)}
								{@const d = displayForm(c)}
								<td>
									<button
										type="button"
										class="inline-audio"
										onclick={() => speakJapanese(c.kana)}
									>
										{d.stem}<span class="conj-end">{d.ending}</span>
									</button>
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>

	<!-- The 5-Row Godan Transformation Chart -->
	<section class="card ref-block">
		<div class="ref-head">
			<div>
				<h3>The 5-Row Godan Engine (五段活用) & て / た Sound Changes</h3>
				<p>
					Every Godan verb ends in one of these 9 u-row kana. Shift down the kana chart to build every
					tense — and learn the 4 sound groups for <strong>て / た</strong>.
				</p>
			</div>
		</div>

		<div class="table-scroll">
			<table class="compare-table godan-chart">
				<thead>
					<tr>
						<th>Dict (う)</th>
						<th>あ-row (〜ない)</th>
						<th>い-row (〜ます/たい)</th>
						<th>え-row (Can do)</th>
						<th>お-row (Let’s)</th>
						<th>て / た Form</th>
						<th>Example</th>
					</tr>
				</thead>
				<tbody>
					{#each GODAN_ROW_TABLE as row}
						<tr>
							<td><strong class="kana-pill">{row.dict}</strong></td>
							<td><strong>{row.aRow}</strong>ない</td>
							<td><strong>{row.iRow}</strong>ます</td>
							<td><strong>{row.eRow}</strong>る</td>
							<td><strong>{row.oRow}</strong>う</td>
							<td>
								<span class="conj-end">{row.teEnding}</span> /
								<span class="conj-end">{row.taEnding}</span>
							</td>
							<td>
								<button
									type="button"
									class="inline-audio"
									onclick={() => speakJapanese(row.exampleKana)}
								>
									<strong>{showKanji ? row.exampleKanji : row.exampleKana}</strong>
									<small>({row.exampleMeaning})</small>
								</button>
								{#if row.note}
									<div class="row-note">{row.note}</div>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{/if}

<!-- ══════════════════════════════════════════════════ -->
<!-- TAB 2: GODAN VS ICHIDAN CLASSIFIER DRILL           -->
<!-- ══════════════════════════════════════════════════ -->
{#if activeTab === 'classify'}
	{#if !classifyActive}
		<section class="card setup-panel">
			<div class="setup-head">
				<div>
					<span class="badge badge-indigo">Drill 1 · Classification Reflex</span>
					<h2>Godan vs Ichidan vs Irregular Drill</h2>
					<p>
						Before you can conjugate accurately at speed, your brain must instantly spot the verb
						class — especially the sneaky <code>-iru / -eru</code> Godan traps like かえる, はいる,
						はしる, しる, and きる.
					</p>
				</div>
			</div>

			<div class="setup-grid">
				<div class="setup-group">
					<span class="setup-label">Verb Pool</span>
					<div class="chip-row">
						<button
							type="button"
							class="chip"
							class:active={classifyPool === 'all'}
							onclick={() => (classifyPool = 'all')}
						>
							All Verbs ({VERB_LIST.length})
						</button>
						<button
							type="button"
							class="chip"
							class:active={classifyPool === 'tricky-ru'}
							onclick={() => (classifyPool = 'tricky-ru')}
						>
							Tricky -iru/-eru Traps Only ({VERB_LIST.filter(
								(v) => v.group === 'ichidan' || v.isSneakyGodan
							).length})
						</button>
						<button
							type="button"
							class="chip"
							class:active={classifyPool === 'with-irregular'}
							onclick={() => (classifyPool = 'with-irregular')}
						>
							-iru/-eru + Irregulars
						</button>
					</div>
				</div>

				<div class="setup-group">
					<span class="setup-label">Round Length</span>
					<div class="chip-row">
						{#each [10, 15, 25] as n}
							<button
								type="button"
								class="chip"
								class:active={classifyCount === n}
								onclick={() => (classifyCount = n)}
							>
								{n} verbs
							</button>
						{/each}
					</div>
				</div>
			</div>

			<div class="setup-actions">
				<button type="button" class="btn btn-primary btn-lg" onclick={() => startClassifyDrill()}>
					Start Classification Drill →
				</button>
				<span class="shortcut-note">Keyboard: press 1 = Godan · 2 = Ichidan · 3 = Irregular</span>
			</div>
		</section>
	{:else if classifyCurrent}
		{@const politeProof = conjugateVerb(classifyCurrent, 'polite_present')}
		{@const negProof = conjugateVerb(classifyCurrent, 'plain_neg')}
		<section class="drill-shell card">
			<div class="drill-topbar">
				<button
					type="button"
					class="btn btn-ghost"
					onclick={() => {
						clearAutoAdvance();
						classifyActive = false;
					}}
				>
					← Setup
				</button>
				<div class="drill-progress-wrap">
					<div class="progress-track">
						<div
							class="progress-fill"
							style={`width: ${Math.round((classifyDone / Math.max(1, classifyTotal)) * 100)}%`}
						></div>
					</div>
					<span class="progress-label">{classifyDone} / {classifyTotal}</span>
				</div>
				<span class="streak-pill">Streak: {classifyStreak}</span>
			</div>

			<div class="drill-body">
				<span class="badge">Classify This Verb</span>
				<button
					type="button"
					class="drill-verb-btn"
					onclick={() => speakJapanese(classifyCurrent!.dictKana)}
					title="Play pronunciation"
				>
					<span class="drill-verb">{displayDict(classifyCurrent)}</span>
					<span class="speaker-pill">🔊</span>
				</button>
				{#if showKanji && classifyCurrent.dictKanji !== classifyCurrent.dictKana}
					<div class="drill-furi">{classifyCurrent.dictKana}</div>
				{/if}
				<p class="drill-meaning">{classifyCurrent.meaning}</p>

				<div class="classify-choices">
					{#each [
						{ group: 'godan' as VerbGroup, key: '1', title: 'Godan (う-verb)', desc: 'Shifts vowel row (五段)' },
						{ group: 'ichidan' as VerbGroup, key: '2', title: 'Ichidan (る-verb)', desc: 'Drops る cleanly (一段)' },
						{ group: 'irregular' as VerbGroup, key: '3', title: 'Irregular', desc: 'する / くる pattern' }
					] as opt}
						<button
							type="button"
							class="classify-btn"
							class:is-correct={classifyFeedback !== 'none' && opt.group === classifyCurrent.group}
							class:is-wrong={classifyFeedback === 'wrong' && classifyChoice === opt.group}
							disabled={classifyFeedback !== 'none'}
							onclick={() => submitClassifyChoice(opt.group)}
						>
							<span class="kbd-key">{opt.key}</span>
							<strong>{opt.title}</strong>
							<small>{opt.desc}</small>
						</button>
					{/each}
				</div>

				{#if classifyFeedback !== 'none'}
					<div
						class="feedback-box"
						class:fb-correct={classifyFeedback === 'correct'}
						class:fb-wrong={classifyFeedback === 'wrong'}
					>
						<div class="fb-title">
							{classifyFeedback === 'correct'
								? 'Correct!'
								: `Actually ${groupLabel(classifyCurrent.group, classifyCurrent.isSneakyGodan)}`}
						</div>
						<p class="fb-rule">{explainClassification(classifyCurrent)}</p>
						<div class="fb-proof">
							Proof: <strong>{showKanji ? politeProof.kanji : politeProof.kana}</strong> (polite) ·
							<strong>{showKanji ? negProof.kanji : negProof.kana}</strong> (plain neg)
						</div>
						{#if classifyFeedback === 'wrong'}
							<button type="button" class="btn btn-primary" onclick={advanceClassifyCard}>
								Continue (Enter) →
							</button>
						{/if}
					</div>
				{/if}
			</div>
		</section>
	{:else}
		<!-- Classify Summary -->
		<section class="card summary-panel">
			<span class="badge badge-success">Round Complete</span>
			<h2>Classification Results</h2>
			<div class="summary-stats">
				<div class="stat-box">
					<strong>{Math.round((classifyFirstTryCorrect / Math.max(1, classifyTotal)) * 100)}%</strong>
					<span>First-try accuracy</span>
				</div>
				<div class="stat-box">
					<strong>{classifyTotal}</strong>
					<span>Verbs cleared</span>
				</div>
				<div class="stat-box">
					<strong>{classifyBestStreak}</strong>
					<span>Best streak</span>
				</div>
			</div>

			{#if classifyMissed.length > 0}
				<div class="missed-review">
					<h3>Verbs That Tripped You Up</h3>
					{#each classifyMissed as m}
						<div class="missed-row">
							<div>
								<button
									type="button"
									class="inline-audio"
									onclick={() => speakJapanese(m.audio)}
								>
									<strong>{displayDict(m.verb)}</strong> ({m.verb.meaning}) 🔊
								</button>
								<p class="missed-rule">{m.rule}</p>
							</div>
							<span class="badge badge-primary">{m.expected}</span>
						</div>
					{/each}
				</div>
			{/if}

			<div class="summary-actions">
				{#if classifyMissed.length > 0}
					<button
						type="button"
						class="btn btn-primary"
						onclick={() => startClassifyDrill(classifyMissed.map((m) => m.verb))}
					>
						Retry Missed ({classifyMissed.length})
					</button>
				{/if}
				<button type="button" class="btn btn-primary" onclick={() => startClassifyDrill()}>
					New Round
				</button>
				<button type="button" class="btn" onclick={() => switchTab('conjugate')}>
					Move to Conjugation Drills →
				</button>
				<button type="button" class="btn btn-ghost" onclick={() => (classifyActive = false)}>
					Change Settings
				</button>
			</div>
		</section>
	{/if}
{/if}

<!-- ══════════════════════════════════════════════════ -->
<!-- TAB 3: CONJUGATION PRACTICE DRILLS                 -->
<!-- ══════════════════════════════════════════════════ -->
{#if activeTab === 'conjugate'}
	{#if !conjActive}
		<section class="card setup-panel">
			<div class="setup-head">
				<div>
					<span class="badge badge-primary">Drill 2 · Active Conjugation</span>
					<h2>Verb Conjugation Practice</h2>
					<p>
						Pick the tenses and verb groups you want to hammer. Type answers in hiragana, kanji, or
						romaji (with built-in romaji → ひらがな IME), or switch to multiple choice with realistic
						trap distractors.
					</p>
				</div>
				{#if conjDueCount > 0}
					<span class="badge badge-warn">{conjDueCount} SM-2 cards due</span>
				{/if}
			</div>

			<div class="setup-group">
				<span class="setup-label">1. Quick Tense Presets</span>
				<div class="chip-row">
					<button
						type="button"
						class="chip"
						class:active={selectedForms.length === ALL_TENSE_FORMS.length &&
							ALL_TENSE_FORMS.every((f) => selectedForms.includes(f))}
						onclick={() => applyFormPreset('all-tenses')}
					>
						All Core Tenses (7)
					</button>
					<button
						type="button"
						class="chip"
						class:active={selectedForms.length === CORE_POLITE_FORMS.length &&
							CORE_POLITE_FORMS.every((f) => selectedForms.includes(f))}
						onclick={() => applyFormPreset('polite')}
					>
						Polite Tenses Only (ます/ません/ました/ませんでした)
					</button>
					<button
						type="button"
						class="chip"
						class:active={selectedForms.length === CORE_PLAIN_FORMS.length &&
							CORE_PLAIN_FORMS.every((f) => selectedForms.includes(f))}
						onclick={() => applyFormPreset('plain')}
					>
						Plain Tenses Only (ない/た/なかった)
					</button>
					<button
						type="button"
						class="chip"
						class:active={selectedForms.length === 4 &&
							['polite_past', 'polite_past_neg', 'plain_past', 'plain_past_neg'].every((f) =>
								selectedForms.includes(f as VerbFormId)
							)}
						onclick={() => applyFormPreset('past')}
					>
						Past Tense Focus (4)
					</button>
					<button
						type="button"
						class="chip"
						class:active={selectedForms.length === ESSENTIAL_EXTRA_FORMS.length &&
							ESSENTIAL_EXTRA_FORMS.every((f) => selectedForms.includes(f))}
						onclick={() => applyFormPreset('extra')}
					>
						て-Form, 〜たい, Potential & Volitional
					</button>
					<button
						type="button"
						class="chip"
						class:active={selectedForms.length === DRILLABLE_FORMS.length}
						onclick={() => applyFormPreset('everything')}
					>
						Everything ({DRILLABLE_FORMS.length})
					</button>
				</div>
			</div>

			<div class="setup-group">
				<span class="setup-label">Custom Form Mix ({selectedForms.length} selected)</span>
				<div class="form-toggle-grid">
					{#each DRILLABLE_FORMS as fId}
						{@const meta = VERB_FORM_MAP.get(fId)!}
						{@const on = selectedForms.includes(fId)}
						<button
							type="button"
							class="form-toggle-pill"
							class:selected={on}
							onclick={() => toggleFormSelection(fId)}
						>
							<strong>{meta.shortLabel}</strong>
							<span>{meta.label.replace(/\s*\([^)]*\)/, '')}</span>
						</button>
					{/each}
				</div>
			</div>

			<div class="setup-grid">
				<div class="setup-group">
					<span class="setup-label">2. Verb Classes</span>
					<div class="chip-row">
						<button
							type="button"
							class="chip"
							class:active={conjPool === 'all'}
							onclick={() => (conjPool = 'all')}
						>
							All Verbs
						</button>
						<button
							type="button"
							class="chip"
							class:active={conjPool === 'godan'}
							onclick={() => (conjPool = 'godan')}
						>
							Godan Only
						</button>
						<button
							type="button"
							class="chip"
							class:active={conjPool === 'ichidan'}
							onclick={() => (conjPool = 'ichidan')}
						>
							Ichidan Only
						</button>
						<button
							type="button"
							class="chip"
							class:active={conjPool === 'tricky'}
							onclick={() => (conjPool = 'tricky')}
						>
							Traps & Exceptions (帰る/行く/ある/する/来る)
						</button>
					</div>
				</div>

				<div class="setup-group">
					<span class="setup-label">3. Practice Style & Session Length</span>
					<div class="chip-row">
						<button
							type="button"
							class="chip"
							class:active={conjStyle === 'type'}
							onclick={() => (conjStyle = 'type')}
						>
							Type Answer (IME)
						</button>
						<button
							type="button"
							class="chip"
							class:active={conjStyle === 'choice'}
							onclick={() => (conjStyle = 'choice')}
						>
							Multiple Choice
						</button>
						<span class="chip-sep">|</span>
						{#each [10, 12, 20] as n}
							<button
								type="button"
								class="chip"
								class:active={conjCount === n}
								onclick={() => (conjCount = n)}
							>
								{n} cards
							</button>
						{/each}
					</div>
				</div>
			</div>

			<div class="setup-actions">
				<button type="button" class="btn btn-primary btn-lg" onclick={startConjugationDrill}>
					Start Conjugation Drill ({conjCount} cards) →
				</button>
			</div>
		</section>
	{:else if conjCurrent}
		{@const formMeta = VERB_FORM_MAP.get(conjCurrent.form)!}
		{@const disp = displayForm(conjCurrent.target)}
		<section class="drill-shell card">
			<div class="drill-topbar">
				<button
					type="button"
					class="btn btn-ghost"
					onclick={() => {
						clearAutoAdvance();
						conjActive = false;
					}}
				>
					← Setup
				</button>
				<div class="drill-progress-wrap">
					<div class="progress-track">
						<div
							class="progress-fill"
							style={`width: ${Math.round((conjDone / Math.max(1, conjTotal)) * 100)}%`}
						></div>
					</div>
					<span class="progress-label">{conjDone} / {conjTotal}</span>
				</div>
				<span class="streak-pill">Streak: {conjStreak}</span>
			</div>

			<div class="drill-body">
				<div class="target-banner">
					<span class="target-form-badge">{formMeta.label}</span>
					<span class="target-cue">"{formMeta.englishCue(conjCurrent.verb)}"</span>
				</div>

				<button
					type="button"
					class="drill-verb-btn"
					onclick={() => speakJapanese(conjCurrent!.verb.dictKana)}
					title="Hear dictionary form"
				>
					<span class="drill-verb">{displayDict(conjCurrent.verb)}</span>
					<span class="speaker-pill">🔊</span>
				</button>
				{#if showKanji && conjCurrent.verb.dictKanji !== conjCurrent.verb.dictKana}
					<div class="drill-furi">{conjCurrent.verb.dictKana}</div>
				{/if}
				<p class="drill-meaning">{conjCurrent.verb.meaning}</p>

				{#if conjShowHint && conjFeedback === 'none'}
					<div class="hint-banner">
						<span class={`badge ${groupBadgeClass(conjCurrent.verb.group, conjCurrent.verb.isSneakyGodan)}`}>
							{groupLabel(conjCurrent.verb.group, conjCurrent.verb.isSneakyGodan)}
						</span>
						<span>
							{conjCurrent.verb.group === 'ichidan'
								? formMeta.ichidanRule
								: conjCurrent.verb.group === 'irregular'
									? formMeta.irregularRule
									: formMeta.godanRule}
						</span>
					</div>
				{/if}

				{#if conjStyle === 'type'}
					<form
						class="type-form"
						onsubmit={(e) => {
							e.preventDefault();
							if (conjFeedback === 'none') submitTypedConjugation();
							else advanceConjCard();
						}}
					>
						<KanaInput
							bind:this={conjInputEl}
							bind:value={conjTyped}
							bind:mode={conjImeMode}
							disabled={conjFeedback !== 'none'}
							placeholder="Type hiragana, kanji, or romaji (e.g. nomimashita → のみました)…"
						/>
						<div class="type-actions">
							{#if conjFeedback === 'none'}
								<button
									type="submit"
									class="btn btn-primary"
									disabled={!conjTyped.trim()}
								>
									Check Answer
								</button>
								{#if !conjShowHint}
									<button
										type="button"
										class="btn"
										onclick={() => {
											conjShowHint = true;
											conjInputEl?.focus();
										}}
									>
										Hint (Class & Rule)
									</button>
								{/if}
								<button type="button" class="btn btn-ghost" onclick={revealConjugationAnswer}>
									Show Answer
								</button>
							{/if}
						</div>
					</form>
				{:else if conjCurrent.choices}
					<div class="mc-grid">
						{#each conjCurrent.choices as choice, i}
							{@const useKanji = conjCurrent.bakedUseKanji ?? showKanji}
							{@const expected = useKanji ? conjCurrent.target.kanji : conjCurrent.target.kana}
							<button
								type="button"
								class="mc-btn"
								class:is-correct={conjFeedback !== 'none' && choice === expected}
								class:is-wrong={conjFeedback === 'wrong' && conjSelectedChoice === choice}
								disabled={conjFeedback !== 'none'}
								onclick={() => submitChoiceConjugation(choice)}
							>
								<span class="kbd-key">{i + 1}</span>
								<span class="mc-text">{choice}</span>
							</button>
						{/each}
					</div>
					{#if conjFeedback === 'none' && !conjShowHint}
						<div class="hint-row">
							<button type="button" class="btn btn-ghost" onclick={() => (conjShowHint = true)}>
								Need a hint? Show class & rule
							</button>
						</div>
					{/if}
				{/if}

				{#if conjFeedback !== 'none'}
					<div
						class="feedback-box"
						class:fb-correct={conjFeedback === 'correct'}
						class:fb-wrong={conjFeedback === 'wrong'}
					>
						<div class="fb-header-row">
							<div class="fb-title">
								{conjFeedback === 'correct' ? 'Correct!' : 'Not quite — check the stem rule:'}
							</div>
							<button
								type="button"
								class="btn btn-ghost mini-play"
								onclick={() => speakJapanese(conjCurrent!.target.kana)}
							>
								🔊 Replay
							</button>
						</div>

						<div class="fb-answer-line">
							<span class="conj-jp fb-big">
								{disp.stem}<span class="conj-end">{disp.ending}</span>
							</span>
							{#if showKanji && conjCurrent.target.kanji !== conjCurrent.target.kana}
								<span class="fb-kana">({conjCurrent.target.kana})</span>
							{/if}
							<span class="fb-romaji">{conjCurrent.target.romaji}</span>
						</div>

						<p class="fb-rule">{conjCurrent.target.ruleStep}</p>
						{#if conjCurrent.verb.specialNote}
							<p class="fb-note">{conjCurrent.verb.specialNote}</p>
						{/if}

						{#if conjFeedback === 'wrong'}
							<button type="button" class="btn btn-primary" onclick={advanceConjCard}>
								Continue (Enter) →
							</button>
						{/if}
					</div>
				{/if}
			</div>
		</section>
	{:else}
		<!-- Conjugation Summary -->
		<section class="card summary-panel">
			<span class="badge badge-success">Session Complete</span>
			<h2>Conjugation Drill Results</h2>
			<div class="summary-stats">
				<div class="stat-box">
					<strong>{Math.round((conjFirstTryCorrect / Math.max(1, conjTotal)) * 100)}%</strong>
					<span>First-try accuracy</span>
				</div>
				<div class="stat-box">
					<strong>{conjTotal}</strong>
					<span>Forms mastered</span>
				</div>
				<div class="stat-box">
					<strong>{conjBestStreak}</strong>
					<span>Best streak</span>
				</div>
			</div>

			{#if conjMissed.length > 0}
				<div class="missed-review">
					<h3>Missed Conjugations — Review These</h3>
					{#each conjMissed as m}
						{@const fm = m.form ? VERB_FORM_MAP.get(m.form) : null}
						<div class="missed-row">
							<div>
								<button
									type="button"
									class="inline-audio"
									onclick={() => speakJapanese(m.audio)}
								>
									<strong>{displayDict(m.verb)}</strong>
									{#if fm}
										→ <span class="badge">{fm.shortLabel}</span>
									{/if}
									= <strong class="conj-end">{m.expected}</strong> 🔊
								</button>
								<p class="missed-rule">
									{m.rule}
									{#if m.userInput && m.userInput !== '(skipped)'}
										· You entered: <code>{m.userInput}</code>
									{/if}
								</p>
							</div>
						</div>
					{/each}
				</div>
			{/if}

			<div class="summary-actions">
				{#if conjMissed.length > 0}
					<button type="button" class="btn btn-primary" onclick={retryMissedConjugations}>
						Retry Missed Only ({conjMissed.length})
					</button>
				{/if}
				<button type="button" class="btn btn-primary" onclick={startConjugationDrill}>
					New Round ({conjCount} cards)
				</button>
				<button type="button" class="btn" onclick={() => (conjActive = false)}>
					Change Tenses / Settings
				</button>
				<button type="button" class="btn btn-ghost" onclick={() => switchTab('guide')}>
					Back to Reference Matrix
				</button>
			</div>
		</section>
	{/if}
{/if}

<style>
	.lab-header {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 1.25rem;
		margin-bottom: 1.5rem;
		flex-wrap: wrap;
	}

	.lab-header h1 {
		font-size: 1.85rem;
		line-height: 1.2;
		margin-top: 0.4rem;
		letter-spacing: -0.02em;
	}

	.sub-jp {
		font-size: 1.1rem;
		font-weight: 500;
		color: var(--text-muted);
		margin-left: 0.35rem;
	}

	.lab-desc {
		color: var(--text-secondary);
		margin-top: 0.35rem;
		max-width: 58ch;
		font-size: 0.94rem;
	}

	.lab-actions {
		display: flex;
		gap: 0.45rem;
		flex-wrap: wrap;
		align-items: center;
	}

	.script-toggle {
		font-size: 0.85rem;
		border-style: dashed;
	}

	.badge-warn {
		background: var(--warn-soft);
		color: var(--warn);
		border-color: transparent;
	}

	/* ── Rules Grid ── */
	.rules-grid {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 1rem;
		margin-bottom: 1.4rem;
	}

	.rule-card {
		padding: 1.15rem 1.2rem;
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
	}

	.rule-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.rule-tag {
		font-size: 0.74rem;
		color: var(--text-muted);
		font-weight: 600;
	}

	.rule-card h2 {
		font-size: 1.02rem;
		line-height: 1.3;
	}

	.rule-card p {
		font-size: 0.86rem;
		color: var(--text-secondary);
		line-height: 1.55;
		flex: 1;
	}

	.mini-formula {
		font-size: 0.84rem;
		background: var(--surface-alt);
		padding: 0.55rem 0.7rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border);
		line-height: 1.6;
	}

	.mini-formula code {
		font-family: var(--font-sans);
		font-weight: 500;
	}

	.mini-formula b {
		color: var(--primary);
	}

	.mini-formula .dim {
		color: var(--text-muted);
		text-decoration: line-through;
	}

	/* ── Workbench (Picker + Inspector) ── */
	.workbench {
		display: grid;
		grid-template-columns: 310px minmax(0, 1fr);
		gap: 1.2rem;
		margin-bottom: 1.4rem;
		align-items: start;
	}

	.verb-picker {
		display: flex;
		flex-direction: column;
		overflow: hidden;
		max-height: 760px;
	}

	.picker-top {
		padding: 1rem;
		border-bottom: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}

	.picker-top h3 {
		font-size: 0.96rem;
	}

	.search-input {
		width: 100%;
		padding: 0.48rem 0.7rem;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--bg);
		color: var(--text);
		font-size: 0.86rem;
	}

	.filter-chips,
	.chip-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		align-items: center;
	}

	.chip {
		padding: 0.28rem 0.65rem;
		border-radius: 999px;
		font-size: 0.78rem;
		font-weight: 500;
		border: 1px solid var(--border);
		background: var(--surface);
		color: var(--text-secondary);
		transition: all 0.14s;
	}

	.chip:hover {
		border-color: var(--border-strong);
		color: var(--text);
	}

	.chip.active {
		background: var(--primary);
		border-color: var(--primary);
		color: #fff;
		font-weight: 600;
	}

	.chip-sep {
		color: var(--border-strong);
		margin: 0 0.15rem;
	}

	.verb-list {
		overflow-y: auto;
		display: flex;
		flex-direction: column;
		padding: 0.4rem;
		gap: 0.2rem;
	}

	.verb-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
		padding: 0.55rem 0.7rem;
		border-radius: var(--radius-sm);
		border: 1px solid transparent;
		background: transparent;
		text-align: left;
		transition: background-color 0.12s, border-color 0.12s;
	}

	.verb-row:hover {
		background: var(--surface-alt);
	}

	.verb-row.selected {
		background: var(--primary-soft);
		border-color: color-mix(in srgb, var(--primary) 40%, transparent);
	}

	.verb-row-main {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.35rem;
		min-width: 0;
	}

	.verb-jp {
		font-size: 0.98rem;
		color: var(--text);
	}

	.verb-furi {
		font-size: 0.76rem;
		color: var(--text-muted);
	}

	.verb-mean {
		font-size: 0.8rem;
		color: var(--text-secondary);
	}

	.mini-badge {
		font-size: 0.67rem;
		padding: 0.12rem 0.45rem;
		flex-shrink: 0;
	}

	/* ── Inspector ── */
	.inspector {
		padding: 1.35rem 1.45rem;
		display: flex;
		flex-direction: column;
		gap: 1.05rem;
	}

	.inspector-header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.inspector-title {
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
	}

	.big-verb-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.55rem;
		background: none;
		border: none;
		padding: 0;
		color: var(--text);
		text-align: left;
	}

	.big-verb {
		font-size: 2rem;
		font-weight: 700;
		line-height: 1.15;
	}

	.speaker-pill {
		font-size: 1rem;
		padding: 0.2rem 0.45rem;
		border-radius: 999px;
		background: var(--surface-alt);
		border: 1px solid var(--border);
	}

	.inspector-kana {
		font-size: 0.9rem;
		color: var(--text-muted);
	}

	.inspector-sub {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		flex-wrap: wrap;
		margin-top: 0.15rem;
	}

	.meaning-text {
		font-size: 0.98rem;
		font-weight: 600;
		color: var(--text);
	}

	.inspector-ctas {
		display: flex;
		gap: 0.45rem;
		flex-wrap: wrap;
	}

	.why-line {
		font-size: 0.88rem;
		color: var(--text-secondary);
		background: var(--surface-alt);
		padding: 0.55rem 0.8rem;
		border-radius: var(--radius-sm);
		border-left: 3px solid var(--indigo);
	}

	.trap-callout {
		font-size: 0.86rem;
		background: var(--warn-soft);
		color: var(--text);
		padding: 0.6rem 0.85rem;
		border-radius: var(--radius-sm);
		border: 1px solid color-mix(in srgb, var(--warn) 35%, transparent);
	}

	.matrix-section {
		display: flex;
		flex-direction: column;
		gap: 0.55rem;
	}

	.matrix-section-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: wrap;
	}

	.matrix-section-head h4 {
		font-size: 0.94rem;
		letter-spacing: 0.01em;
	}

	.hint-text {
		font-size: 0.77rem;
		color: var(--text-muted);
	}

	.tense-table-wrap,
	.table-scroll {
		overflow-x: auto;
	}

	.tense-table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.88rem;
	}

	.tense-table th {
		text-align: left;
		padding: 0.55rem 0.7rem;
		font-size: 0.77rem;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-muted);
		border-bottom: 1px solid var(--border);
	}

	.tense-table td {
		padding: 0.45rem 0.5rem;
		border-bottom: 1px solid var(--border);
		vertical-align: top;
	}

	.row-label-cell {
		width: 24%;
		padding-top: 0.75rem !important;
	}

	.row-label-cell strong {
		display: block;
		font-size: 0.84rem;
		color: var(--text);
	}

	.row-label-cell span {
		font-size: 0.76rem;
		color: var(--text-muted);
	}

	.conj-cell-btn {
		width: 100%;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.12rem;
		padding: 0.5rem 0.65rem;
		border-radius: var(--radius-sm);
		border: 1px solid transparent;
		background: var(--bg);
		text-align: left;
		transition: border-color 0.14s, background-color 0.14s;
	}

	.conj-cell-btn:hover {
		border-color: var(--primary);
		background: var(--surface-alt);
	}

	.conj-jp {
		font-size: 1.1rem;
		font-weight: 700;
		color: var(--text);
		line-height: 1.3;
	}

	.conj-end {
		color: var(--primary);
	}

	.conj-furi {
		font-size: 0.76rem;
		color: var(--text-secondary);
	}

	.conj-romaji {
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.conj-rule {
		font-size: 0.72rem;
		color: var(--indigo);
		margin-top: 0.1rem;
	}

	.extra-forms-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.65rem;
	}

	.extra-form-card {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.15rem;
		padding: 0.75rem 0.85rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border);
		background: var(--bg);
		text-align: left;
		transition: border-color 0.14s, background-color 0.14s;
	}

	.extra-form-card:hover {
		border-color: var(--primary);
		background: var(--surface-alt);
	}

	.extra-form-card.muted-card {
		opacity: 0.6;
	}

	.extra-top {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.extra-label {
		font-size: 0.78rem;
		font-weight: 600;
		color: var(--text-secondary);
	}

	.extra-jp-tag {
		font-size: 0.72rem;
		color: var(--text-muted);
	}

	.big-extra {
		font-size: 1.18rem;
		margin-top: 0.1rem;
	}

	/* ── Reference Tables ── */
	.ref-block {
		padding: 1.35rem 1.45rem;
		margin-bottom: 1.4rem;
	}

	.ref-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 1rem;
		flex-wrap: wrap;
	}

	.ref-head h3 {
		font-size: 1.05rem;
	}

	.ref-head p {
		font-size: 0.86rem;
		color: var(--text-secondary);
		margin-top: 0.25rem;
		max-width: 68ch;
	}

	.compare-table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.88rem;
	}

	.compare-table th {
		text-align: left;
		padding: 0.55rem 0.65rem;
		font-size: 0.76rem;
		color: var(--text-muted);
		border-bottom: 1px solid var(--border);
		white-space: nowrap;
	}

	.compare-table td {
		padding: 0.55rem 0.65rem;
		border-bottom: 1px solid var(--border);
		white-space: nowrap;
	}

	.inline-audio {
		background: none;
		border: none;
		padding: 0.12rem 0.25rem;
		border-radius: 5px;
		color: var(--text);
		font-size: inherit;
		display: inline-flex;
		align-items: baseline;
		gap: 0.3rem;
		transition: background-color 0.12s;
	}

	.inline-audio:hover {
		background: var(--surface-alt);
	}

	.inline-audio small {
		color: var(--text-muted);
		font-size: 0.76rem;
	}

	.kana-pill {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.8rem;
		height: 1.8rem;
		border-radius: 6px;
		background: var(--surface-alt);
		border: 1px solid var(--border);
	}

	.row-note {
		font-size: 0.73rem;
		color: var(--text-muted);
		margin-top: 0.15rem;
		white-space: normal;
	}

	/* ── Setup Panel ── */
	.setup-panel {
		padding: 1.5rem 1.65rem;
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
	}

	.setup-head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.setup-head h2 {
		font-size: 1.3rem;
		margin-top: 0.35rem;
	}

	.setup-head p {
		font-size: 0.9rem;
		color: var(--text-secondary);
		margin-top: 0.25rem;
		max-width: 65ch;
	}

	.setup-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1.1rem;
	}

	.setup-group {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.setup-label {
		font-size: 0.78rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-muted);
	}

	.form-toggle-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(175px, 1fr));
		gap: 0.45rem;
	}

	.form-toggle-pill {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		padding: 0.5rem 0.7rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border);
		background: var(--bg);
		text-align: left;
		transition: all 0.14s;
	}

	.form-toggle-pill strong {
		font-size: 0.88rem;
		color: var(--text);
	}

	.form-toggle-pill span {
		font-size: 0.73rem;
		color: var(--text-muted);
	}

	.form-toggle-pill.selected {
		border-color: var(--primary);
		background: var(--primary-soft);
	}

	.form-toggle-pill.selected strong {
		color: var(--primary);
	}

	.setup-actions {
		display: flex;
		align-items: center;
		gap: 1rem;
		flex-wrap: wrap;
		padding-top: 0.35rem;
	}

	.btn-lg {
		padding: 0.75rem 1.35rem;
		font-size: 0.98rem;
		font-weight: 600;
	}

	.shortcut-note {
		font-size: 0.82rem;
		color: var(--text-muted);
	}

	/* ── Active Drill Card ── */
	.drill-shell {
		max-width: 720px;
		margin: 0 auto;
		padding: 1.25rem 1.5rem 1.75rem;
	}

	.drill-topbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.8rem;
		padding-bottom: 1rem;
		border-bottom: 1px solid var(--border);
	}

	.drill-progress-wrap {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 0.65rem;
	}

	.progress-track {
		flex: 1;
		height: 7px;
		border-radius: 999px;
		background: var(--surface-alt);
		overflow: hidden;
	}

	.progress-fill {
		height: 100%;
		background: var(--primary);
		border-radius: 999px;
		transition: width 0.25s ease;
	}

	.progress-label {
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--text-secondary);
		min-width: 3.2rem;
		text-align: right;
	}

	.streak-pill {
		font-size: 0.78rem;
		font-weight: 600;
		padding: 0.22rem 0.6rem;
		border-radius: 999px;
		background: var(--success-soft);
		color: var(--success);
	}

	.drill-body {
		padding-top: 1.35rem;
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: 0.65rem;
	}

	.target-banner {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.2rem;
		margin-bottom: 0.35rem;
	}

	.target-form-badge {
		padding: 0.3rem 0.85rem;
		border-radius: 999px;
		background: var(--primary-soft);
		color: var(--primary);
		font-size: 0.9rem;
		font-weight: 700;
	}

	.target-cue {
		font-size: 0.86rem;
		color: var(--text-secondary);
	}

	.drill-verb-btn {
		display: inline-flex;
		align-items: center;
		gap: 0.55rem;
		background: none;
		border: none;
		color: var(--text);
	}

	.drill-verb {
		font-size: 2.55rem;
		font-weight: 700;
		line-height: 1.15;
	}

	.drill-furi {
		font-size: 0.92rem;
		color: var(--text-muted);
	}

	.drill-meaning {
		font-size: 1.02rem;
		color: var(--text-secondary);
		margin-bottom: 0.4rem;
	}

	.hint-banner {
		display: inline-flex;
		align-items: center;
		gap: 0.55rem;
		flex-wrap: wrap;
		justify-content: center;
		padding: 0.5rem 0.85rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		border: 1px solid var(--border);
		font-size: 0.84rem;
		color: var(--text-secondary);
	}

	.classify-choices {
		width: 100%;
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.7rem;
		margin-top: 0.5rem;
	}

	.classify-btn {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.2rem;
		padding: 1rem 0.75rem;
		border-radius: var(--radius);
		border: 1.5px solid var(--border-strong);
		background: var(--bg);
		color: var(--text);
		transition: all 0.14s;
	}

	.classify-btn:hover:not(:disabled) {
		border-color: var(--primary);
		background: var(--surface-alt);
		transform: translateY(-1px);
	}

	.classify-btn strong {
		font-size: 0.96rem;
	}

	.classify-btn small {
		font-size: 0.76rem;
		color: var(--text-muted);
	}

	.kbd-key {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.45rem;
		height: 1.45rem;
		border-radius: 5px;
		background: var(--surface-alt);
		border: 1px solid var(--border);
		font-size: 0.74rem;
		font-weight: 700;
		color: var(--text-muted);
		flex-shrink: 0;
	}

	.type-form {
		width: 100%;
		max-width: 520px;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		margin-top: 0.4rem;
		text-align: left;
	}

	.type-actions {
		display: flex;
		gap: 0.5rem;
		justify-content: center;
		flex-wrap: wrap;
	}

	.mc-grid {
		width: 100%;
		max-width: 560px;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.65rem;
		margin-top: 0.4rem;
	}

	.mc-btn {
		display: flex;
		align-items: center;
		gap: 0.65rem;
		padding: 0.85rem 1rem;
		border-radius: var(--radius-sm);
		border: 1.5px solid var(--border-strong);
		background: var(--bg);
		color: var(--text);
		font-size: 1.08rem;
		font-weight: 600;
		text-align: left;
		transition: all 0.14s;
	}

	.mc-btn:hover:not(:disabled) {
		border-color: var(--primary);
		background: var(--surface-alt);
	}

	.classify-btn.is-correct,
	.mc-btn.is-correct {
		border-color: var(--success);
		background: var(--success-soft);
		color: var(--text);
	}

	.classify-btn.is-wrong,
	.mc-btn.is-wrong {
		border-color: var(--primary);
		background: var(--primary-soft);
	}

	.hint-row {
		margin-top: 0.25rem;
	}

	/* ── Feedback Box ── */
	.feedback-box {
		width: 100%;
		margin-top: 0.8rem;
		padding: 1rem 1.15rem;
		border-radius: var(--radius);
		text-align: left;
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}

	.fb-correct {
		background: var(--success-soft);
		border: 1px solid color-mix(in srgb, var(--success) 45%, transparent);
	}

	.fb-wrong {
		background: var(--primary-soft);
		border: 1px solid color-mix(in srgb, var(--primary) 45%, transparent);
	}

	.fb-header-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem;
	}

	.fb-title {
		font-weight: 700;
		font-size: 0.94rem;
	}

	.mini-play {
		padding: 0.25rem 0.55rem;
		font-size: 0.8rem;
	}

	.fb-answer-line {
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.fb-big {
		font-size: 1.45rem;
	}

	.fb-kana {
		font-size: 0.95rem;
		color: var(--text-secondary);
	}

	.fb-romaji {
		font-size: 0.86rem;
		color: var(--text-muted);
	}

	.fb-rule {
		font-size: 0.88rem;
		color: var(--text);
	}

	.fb-proof,
	.fb-note {
		font-size: 0.84rem;
		color: var(--text-secondary);
	}

	/* ── Summary Panel ── */
	.summary-panel {
		max-width: 720px;
		margin: 0 auto;
		padding: 1.65rem;
		display: flex;
		flex-direction: column;
		gap: 1.1rem;
	}

	.summary-panel h2 {
		font-size: 1.4rem;
	}

	.summary-stats {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.8rem;
	}

	.stat-box {
		padding: 0.9rem;
		border-radius: var(--radius-sm);
		background: var(--surface-alt);
		border: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.stat-box strong {
		font-size: 1.55rem;
		line-height: 1.2;
	}

	.stat-box span {
		font-size: 0.78rem;
		color: var(--text-muted);
	}

	.missed-review {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.missed-review h3 {
		font-size: 0.95rem;
	}

	.missed-row {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.65rem 0.8rem;
		border-radius: var(--radius-sm);
		background: var(--bg);
		border: 1px solid var(--border);
	}

	.missed-rule {
		font-size: 0.8rem;
		color: var(--text-secondary);
		margin-top: 0.2rem;
	}

	.summary-actions {
		display: flex;
		gap: 0.55rem;
		flex-wrap: wrap;
		padding-top: 0.35rem;
	}

	@media (max-width: 900px) {
		.rules-grid {
			grid-template-columns: 1fr;
		}
		.workbench {
			grid-template-columns: 1fr;
		}
		.verb-picker {
			max-height: 300px;
		}
		.setup-grid {
			grid-template-columns: 1fr;
		}
	}

	@media (max-width: 640px) {
		.extra-forms-grid,
		.classify-choices,
		.mc-grid,
		.summary-stats {
			grid-template-columns: 1fr;
		}
		.drill-verb {
			font-size: 2rem;
		}
		.drill-shell {
			padding: 1rem 1rem 1.4rem;
		}
	}
</style>
