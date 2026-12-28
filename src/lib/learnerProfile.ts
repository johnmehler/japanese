import { FLUENCY_PATH, type PathItem, type UnitLesson } from './data/path';
import type { MasteryMap } from './masteryStore';
import { getUnlockedKanjiSet, type PathProgress } from './pathStore';
import { n4Vocab, n5Vocab } from './data/vocab';

export type SkillCapabilityId =
	| 'hiragana'
	| 'voicingMora'
	| 'katakana'
	| 'copulaPresent'
	| 'copulaPast'
	| 'coreParticles'
	| 'politeVerbsPresent'
	| 'politeVerbsPast'
	| 'numbersTimeKanji'
	| 'verbClassesPlain'
	| 'teFormAdjectives'
	| 'n5Connectors'
	| 'existencePassages';

export interface SkillCapabilityMeta {
	id: SkillCapabilityId;
	unitOrder: number;
	shortLabel: string;
	knownRule: string;
	lockedRule: string;
	example: string;
}

export const SKILL_CAPABILITIES: SkillCapabilityMeta[] = [
	{
		id: 'hiragana',
		unitOrder: 3,
		shortLabel: 'Hiragana (あ–ん)',
		knownRule: 'All 46 base hiragana (あ–ん), し/ち/つ shifts, syllabic ん, and particle を pronunciation.',
		lockedRule: 'Full 46 base hiragana (only test kana rows from Units studied so far).',
		example: 'あおい・なつ・にほん'
	},
	{
		id: 'voicingMora',
		unitOrder: 4,
		shortLabel: 'Voicing, Glides & Mora',
		knownRule: 'Dakuten/handakuten (が/ざ/だ/ば/ぱ), small glides (きゃ/しょ/びょ), small っ pause, and long vowel mora beats.',
		lockedRule: 'Dakuten voicing, small ゃ/ゅ/ょ glides, and small っ pause.',
		example: 'びょういん vs びよういん・きって'
	},
	{
		id: 'katakana',
		unitOrder: 5,
		shortLabel: 'Katakana & Loanwords',
		knownRule: 'Katakana reading (ア–ン), long vowel bar ー, and シ/ン vs ツ/ソ distinction.',
		lockedRule: 'Katakana script and loanword decoding.',
		example: 'コーヒー・タクシー・テスト'
	},
	{
		id: 'copulaPresent',
		unitOrder: 6,
		shortLabel: 'Present Copula (です / だ / か)',
		knownRule: 'Present noun sentences: A は B です / だ, yes/no question particle か (ですか), topic particle は ("wa"), subject omission, and present negative (じゃありません / ではありません / じゃない).',
		lockedRule: 'Noun copula sentences (です/だ), topic particle は, question particle か, and English vocabulary meanings.',
		example: 'わたしは がくせいです / じゃありません'
	},
	{
		id: 'copulaPast',
		unitOrder: 6,
		shortLabel: 'Past Copula (でした / だった)',
		knownRule: 'Past tense noun copula: でした / だった ("was") and じゃありませんでした / ではありませんでした / じゃなかった ("was not").',
		lockedRule: 'Past tense copula (NO でした, だった, じゃありませんでした, じゃなかった, or "was / were / was not").',
		example: 'がくせいでした / じゃありませんでした'
	},
	{
		id: 'coreParticles',
		unitOrder: 7,
		shortLabel: 'Core Particles (は・が・を・に・へ・で・と・の)',
		knownRule: 'Topic は vs new-focus が, direct object を, companion/list と, possessive の, destination に / へ ("e"), and action venue/means で.',
		lockedRule: 'Focus が, direct object を, companion と, possessive の, and に/へ vs で action venue/means.',
		example: 'としょかんで わたしの ほんを よみます'
	},
	{
		id: 'politeVerbsPresent',
		unitOrder: 7,
		shortLabel: 'Polite Verbs Present (〜ます / 〜ません)',
		knownRule: 'Polite present/future affirmative (〜ます) and negative (〜ません) on starter N5 verbs (たべる, のむ, いく, くる, みる, よむ, かく, かう, きく, はなす, する, べんきょうする).',
		lockedRule: 'Action verbs and 〜ます / 〜ません conjugations.',
		example: 'ほんを よみます / コーヒーを のみません'
	},
	{
		id: 'politeVerbsPast',
		unitOrder: 7,
		shortLabel: 'Polite Verbs Past (〜ました / 〜ませんでした)',
		knownRule: 'Polite past affirmative (〜ました) and polite past negative (〜ませんでした) on starter N5 verbs.',
		lockedRule: 'Polite past tense verbs (NO 〜ました, 〜ませんでした, or translating English past actions like "went/ate/drank/read/bought/didn’t").',
		example: 'ほんを よみました / いきませんでした'
	},
	{
		id: 'numbersTimeKanji',
		unitOrder: 8,
		shortLabel: 'Numbers, Time & First 20 Kanji',
		knownRule: 'Onyomi vs Kunyomi, numbers, irregular clock/money readings (よじ/しちじ/くじ/さんじはん/さんびゃく/ひゃくえん/一日), time words (いま/きょう/あした/きのう/まいにち), and first 20 kanji (一–万, 日, 月, 本, 時, 半, 円, 毎).',
		lockedRule: 'Onyomi vs Kunyomi terminology, numbers/clock/money readings, and kanji readings.',
		example: '四時(よじ)・三百円・昨日(きのう)'
	},
	{
		id: 'verbClassesPlain',
		unitOrder: 9,
		shortLabel: 'Godan/Ichidan, Plain Past (〜た) & 〜たい',
		knownRule: 'Ichidan vs Godan classification (including sneaky かえる/はいる), plain negative (〜ない), plain past (〜た / 〜なかった, including 行く→行った), 〜ませんか / 〜ましょう / 〜たい, and ともだちに あう.',
		lockedRule: 'Ichidan vs Godan terminology, plain verb negative (〜ない), plain past (〜た / 〜なかった), 〜たい, 〜ましょう, and 〜ませんか.',
		example: 'かえる→かえります・のんだ・いきたいです'
	},
	{
		id: 'teFormAdjectives',
		unitOrder: 10,
		shortLabel: 'て-Form & い/な Adjectives',
		knownRule: 'て-form sound changes (including 行く→行って), てください / ている / てもいい / てはいけません, V-て sequential chaining, and い-adj (including 〜くて chaining) vs な-adj conjugations (including impostor きれい).',
		lockedRule: 'て-form (てください / ている / てもいい / てはいけません / V-て chaining) and い/な adjective conjugations.',
		example: 'かいてください・よんでいます・大きくて 安い・きれいじゃない'
	},
	{
		id: 'n5Connectors',
		unitOrder: 11,
		shortLabel: 'N5 Connectors (から/けど/まえに/あとで/より)',
		knownRule: 'から (because), けど (but), A より B のほうが〜 / いちばん, 〜ことができる, V-る まえに vs V-た あとで, and 〜たり〜たりする.',
		lockedRule: 'Clausal connectors (から/けど), comparisons (より/のほうが/いちばん), ことができる, まえに/あとで, and 〜たり〜たり.',
		example: 'たべるまえに / たべたあとで・話すことができます'
	},
	{
		id: 'existencePassages',
		unitOrder: 12,
		shortLabel: 'Existence (いる / ある) & Passages',
		knownRule: 'Animate いる vs inanimate ある with static に + が, zero-pronoun tracking, and multi-sentence N5 reading/listening comprehension.',
		lockedRule: 'いる vs ある animate/inanimate distinction and multi-sentence passage analysis.',
		example: '駅に 友だちが います / みせが あります'
	}
];

export const COPULA_PAST_ITEM_IDS = ['g:u6-copula-past', 'g:u6-copula-past-neg'] as const;
export const POLITE_VERB_PAST_ITEM_IDS = ['g:u7-verb-past', 'g:u7-verb-past-neg'] as const;
export const PAST_TENSE_CATCHUP_ITEM_IDS = [
	'g:u6-copula-past',
	'g:u6-copula-past-neg',
	'g:u7-verb-pres-neg',
	'g:u7-verb-past',
	'g:u7-verb-past-neg'
] as const;

export interface LearnerKnowledgeProfile {
	currentUnitOrder: number;
	completedUnitIds: string[];
	unlockedKanji: string[];
	capabilities: Record<SkillCapabilityId, boolean>;
	knownVocab: { kana: string; meaning: string }[];
	needsPastTenseCatchUp: boolean;
	missingPastCatchUpParts: ('copula' | 'verbs')[];
	overrides?: Partial<Record<SkillCapabilityId, boolean>>;
}

export interface ComputeProfileOptions {
	/** Include capabilities taught in the unit currently being checked/studied (e.g. Path Socratic Check). */
	includeUnitOrder?: number;
	/** Hard upper ceiling on unit order (e.g. Exam syllabus cap or Path unit check cap). */
	maxUnitOrder?: number;
	/** Optional user overrides from /tutor ("I know this" / "Don't test this yet"). */
	overrides?: Partial<Record<SkillCapabilityId, boolean>>;
	/** When testing out of a future unit or challenging an exam early, assume prerequisite units <= includeUnitOrder are known for that check. */
	assumePrerequisitesForInclude?: boolean;
}

export function computeLearnerKnowledgeProfile(
	progress: PathProgress,
	mastery?: MasteryMap,
	options: ComputeProfileOptions = {}
): LearnerKnowledgeProfile {
	const currentUnit = FLUENCY_PATH[progress.currentUnitIndex] ?? FLUENCY_PATH[0];
	const completedUnitIds = FLUENCY_PATH.filter(
		(u) => (progress.unitMastery[u.id] ?? 0) >= 4
	).map((u) => u.id);
	const completedOrders = new Set(
		FLUENCY_PATH.filter((u) => (progress.unitMastery[u.id] ?? 0) >= 4).map((u) => u.order)
	);

	const maxCap = options.maxUnitOrder ?? 12;
	const includeOrder = options.includeUnitOrder;
	const assumePrereqs = Boolean(options.assumePrerequisitesForInclude && includeOrder !== undefined);

	const hasUnit = (order: number): boolean => {
		if (order > maxCap) return false;
		if (includeOrder !== undefined) {
			if (assumePrereqs && order <= includeOrder) return true;
			if (order === includeOrder) return true;
		}
		return completedOrders.has(order);
	};

	const hasLegacyUnit9 =
		completedOrders.has(9) ||
		completedOrders.has(10) ||
		completedOrders.has(11) ||
		completedOrders.has(12);
	// Require at least 1 correct repetition so failing 1 catch-up card and exiting early does not unlock past tense
	const drilledCopulaPast = COPULA_PAST_ITEM_IDS.some(
		(id) => (progress.srsCards[id]?.repetitions ?? 0) >= 1
	);
	const drilledVerbPast = POLITE_VERB_PAST_ITEM_IDS.some(
		(id) => (progress.srsCards[id]?.repetitions ?? 0) >= 1
	);

	const rawCopulaPast =
		maxCap >= 6 &&
		(includeOrder === 6 ||
			(assumePrereqs && (includeOrder ?? 0) >= 6) ||
			hasLegacyUnit9 ||
			drilledCopulaPast);
	const rawPoliteVerbsPast =
		maxCap >= 7 &&
		(includeOrder === 7 ||
			(assumePrereqs && (includeOrder ?? 0) >= 7) ||
			hasLegacyUnit9 ||
			drilledVerbPast);

	const baseCapabilities: Record<SkillCapabilityId, boolean> = {
		hiragana: hasUnit(3),
		voicingMora: hasUnit(4),
		katakana: hasUnit(5),
		copulaPresent: hasUnit(6),
		copulaPast: rawCopulaPast,
		coreParticles: hasUnit(7),
		politeVerbsPresent: hasUnit(7),
		politeVerbsPast: rawPoliteVerbsPast,
		numbersTimeKanji: hasUnit(8),
		verbClassesPlain: hasUnit(9),
		teFormAdjectives: hasUnit(10),
		n5Connectors: hasUnit(11),
		existencePassages: hasUnit(12)
	};

	// Apply explicit user overrides (never exceeding hard maxUnitOrder ceiling when set)
	const capabilities: Record<SkillCapabilityId, boolean> = { ...baseCapabilities };
	if (options.overrides) {
		for (const meta of SKILL_CAPABILITIES) {
			const ov = options.overrides[meta.id];
			if (typeof ov === 'boolean') {
				if (options.maxUnitOrder !== undefined && meta.unitOrder > options.maxUnitOrder && ov) {
					continue;
				}
				capabilities[meta.id] = ov;
			}
		}
	}

	// Detect returning learners who mastered Unit 6 or 7 BEFORE polite past tense was added there
	const missingPastCatchUpParts: ('copula' | 'verbs')[] = [];
	if (progress.calibrated && !hasLegacyUnit9) {
		if (completedOrders.has(6) && !drilledCopulaPast && options.overrides?.copulaPast !== true) {
			missingPastCatchUpParts.push('copula');
		}
		if (completedOrders.has(7) && !drilledVerbPast && options.overrides?.politeVerbsPast !== true) {
			missingPastCatchUpParts.push('verbs');
		}
	}

	// Unlocked kanji (respecting kana-only ceiling when maxUnitOrder <= 7; including target unit's kanji during Unit 8+ test-out/study)
	let unlockedKanji: string[];
	if (maxCap <= 7) {
		unlockedKanji = [];
	} else {
		const kanjiSet = new Set(getUnlockedKanjiSet(progress));
		if (includeOrder !== undefined && includeOrder >= 8) {
			for (const u of FLUENCY_PATH) {
				if (
					u.order <= Math.min(maxCap, includeOrder) &&
					(u.order === includeOrder || assumePrereqs || completedOrders.has(u.order))
				) {
					for (const item of u.items) {
						if (item.category === 'kanji') kanjiSet.add(item.prompt);
					}
				}
			}
		}
		unlockedKanji = [...kanjiSet];
	}

	// Known vocabulary: all Path vocab from completed/included units (within maxCap)
	// plus any vocab marked known/practiced in MasteryMap (when not in kana-only phase)
	const vocabByKana = new Map<string, string>();
	const vocabUnitLimit = Math.min(
		maxCap,
		Math.max(includeOrder ?? 0, ...[...completedOrders, 0])
	);
	if (vocabUnitLimit >= 6) {
		for (const u of FLUENCY_PATH) {
			if (
				u.order <= vocabUnitLimit &&
				(completedOrders.has(u.order) ||
					u.order === includeOrder ||
					(assumePrereqs && u.order <= (includeOrder ?? 0)))
			) {
				for (const item of u.items) {
					if (item.category === 'vocab' && !vocabByKana.has(item.prompt)) {
						vocabByKana.set(item.prompt, item.answer);
					}
				}
			}
		}

		// Also include N5/N4 vocab words the learner explicitly mastered in /vocab (cap list size cleanly)
		if (mastery && options.maxUnitOrder === undefined) {
			const allVocab = [...n5Vocab, ...n4Vocab];
			for (const v of allVocab) {
				if (vocabByKana.size >= 140) break;
				const rec = mastery[`vocab:${v.id}`];
				if (rec && (rec.status === 'known' || rec.correct >= 2)) {
					const k = v.kana || v.word;
					if (k && !vocabByKana.has(k)) {
						vocabByKana.set(k, v.meaning);
					}
				}
			}
		}
	}

	return {
		currentUnitOrder: currentUnit.order,
		completedUnitIds,
		unlockedKanji,
		capabilities,
		knownVocab: [...vocabByKana.entries()].map(([kana, meaning]) => ({ kana, meaning })),
		needsPastTenseCatchUp: missingPastCatchUpParts.length > 0,
		missingPastCatchUpParts,
		overrides: options.overrides
	};
}

/**
 * Safely hydrates a LearnerKnowledgeProfile sent over HTTP (or synthesizes a conservative fallback
 * if an older client didn't send one).
 */
export function normalizeLearnerProfile(
	raw: Partial<LearnerKnowledgeProfile> | undefined,
	fallback: {
		unitOrder: number;
		completedUnitIds?: string[];
		unlockedKanji?: string[];
		includeCurrentUnit?: boolean;
		maxUnitOrder?: number;
	}
): LearnerKnowledgeProfile {
	const maxCap = fallback.maxUnitOrder ?? 12;
	const effectiveOrder = Math.min(maxCap, fallback.unitOrder);
	const completedSet = new Set(fallback.completedUnitIds ?? []);
	const completedOrders = new Set(
		FLUENCY_PATH.filter((u) => completedSet.has(u.id)).map((u) => u.order)
	);
	const hasOrder = (ord: number): boolean =>
		ord <= maxCap &&
		(completedOrders.has(ord) || (Boolean(fallback.includeCurrentUnit) && ord <= effectiveOrder));

	const defaultCaps: Record<SkillCapabilityId, boolean> = {
		hiragana: hasOrder(3),
		voicingMora: hasOrder(4),
		katakana: hasOrder(5),
		copulaPresent: hasOrder(6),
		copulaPast: hasOrder(6),
		coreParticles: hasOrder(7),
		politeVerbsPresent: hasOrder(7),
		politeVerbsPast: hasOrder(7),
		numbersTimeKanji: hasOrder(8),
		verbClassesPlain: hasOrder(9),
		teFormAdjectives: hasOrder(10),
		n5Connectors: hasOrder(11),
		existencePassages: hasOrder(12)
	};

	const mergedCaps: Record<SkillCapabilityId, boolean> = { ...defaultCaps };
	if (raw?.capabilities && typeof raw.capabilities === 'object') {
		for (const meta of SKILL_CAPABILITIES) {
			const val = raw.capabilities[meta.id];
			if (typeof val === 'boolean') {
				mergedCaps[meta.id] = meta.unitOrder <= maxCap ? val : false;
			}
		}
	}

	const unlockedKanji =
		maxCap <= 7
			? []
			: Array.isArray(raw?.unlockedKanji)
				? raw.unlockedKanji.filter((k): k is string => typeof k === 'string')
				: Array.isArray(fallback.unlockedKanji)
					? fallback.unlockedKanji
					: [];

	const knownVocab =
		maxCap <= 5
			? []
			: Array.isArray(raw?.knownVocab)
				? raw.knownVocab
						.filter(
							(v): v is { kana: string; meaning: string } =>
								Boolean(v) && typeof v.kana === 'string' && typeof v.meaning === 'string'
						)
						.slice(0, 140)
				: FLUENCY_PATH.filter((u) => u.order <= effectiveOrder && u.order >= 6)
						.flatMap((u) => u.items)
						.filter((it) => it.category === 'vocab')
						.map((it) => ({ kana: it.prompt, meaning: it.answer }));

	return {
		currentUnitOrder:
			typeof raw?.currentUnitOrder === 'number' ? raw.currentUnitOrder : fallback.unitOrder,
		completedUnitIds: Array.isArray(raw?.completedUnitIds)
			? raw.completedUnitIds
			: (fallback.completedUnitIds ?? []),
		unlockedKanji,
		capabilities: mergedCaps,
		knownVocab,
		needsPastTenseCatchUp: Boolean(raw?.needsPastTenseCatchUp),
		missingPastCatchUpParts: Array.isArray(raw?.missingPastCatchUpParts)
			? raw.missingPastCatchUpParts
			: [],
		overrides: raw?.overrides
	};
}

/**
 * Returns the Past Tense Catch-Up lessons and drill items for returning learners who passed Unit 6/7
 * before polite past tense was moved earlier into Units 6–7.
 */
export function getPastTenseCatchUpBundle(missingParts: ('copula' | 'verbs')[]): {
	lessons: UnitLesson[];
	items: PathItem[];
} {
	const u6 = FLUENCY_PATH.find((u) => u.id === 'u6-copula-core-vocab');
	const u7 = FLUENCY_PATH.find((u) => u.id === 'u7-particles-core');
	const lessons: UnitLesson[] = [];
	const items: PathItem[] = [];

	const wantCopula = missingParts.length === 0 || missingParts.includes('copula');
	const wantVerbs = missingParts.length === 0 || missingParts.includes('verbs');

	if (wantCopula && u6) {
		const l4 = u6.lessons.find((l) => l.id === 'u6-l4');
		if (l4) lessons.push(l4);
		items.push(
			...u6.items.filter((i) => i.id === 'g:u6-copula-past' || i.id === 'g:u6-copula-past-neg')
		);
	}
	if (wantVerbs && u7) {
		const l4 = u7.lessons.find((l) => l.id === 'u7-l4');
		if (l4) lessons.push(l4);
		items.push(
			...u7.items.filter(
				(i) =>
					i.id === 'g:u7-verb-pres-neg' ||
					i.id === 'g:u7-verb-past' ||
					i.id === 'g:u7-verb-past-neg'
			)
		);
	}

	return { lessons, items };
}

/**
 * Formats an unambiguous, authoritative "WHAT THE LEARNER KNOWS vs DOES NOT KNOW" guideline block
 * for every AI tutor endpoint.
 */
export function formatKnowledgeGuidelinesForPrompt(
	profile: LearnerKnowledgeProfile,
	options: {
		mode: 'path-check' | 'socratic-tutor' | 'exam' | 'vocab-sentence' | 'planner';
		/** For standalone /tutor: capabilities that belong to the selected stage's core topic (teach-first if unknown). */
		stageTeachableCapabilities?: SkillCapabilityId[];
		/** Optional stage ID for /tutor so N4/N3 off-limits lines don't contradict active stage subskills. */
		stageId?: string;
		/** Optional unit ceiling (e.g. Unit 1–5 kana phase). */
		unitOrder?: number;
		/** Allow displaying/teaching kanji even if unlockedKanji is empty (e.g. Unit 8 intro or Stage 4 Kanji). */
		allowKanji?: boolean;
	}
): string {
	const caps = profile.capabilities;
	const teachableSet = new Set(options.stageTeachableCapabilities ?? []);
	const effectiveUnitOrder = options.unitOrder ?? profile.currentUnitOrder;

	const knownLines: string[] = [];
	const lockedLines: string[] = [];
	const teachFirstLines: string[] = [];

	// Precise early-hiragana scoping for Units 1–2 so the tutor never thinks all 46 hiragana are known yet
	if (!caps.hiragana && effectiveUnitOrder === 1) {
		knownLines.push(
			'- [KNOWN] Unit 1 Hiragana ONLY: the 5 pure vowels (あ・い・う・え・お), K-row (か・き・く・け・こ), and mora beat counting.'
		);
	} else if (!caps.hiragana && effectiveUnitOrder === 2) {
		knownLines.push(
			'- [KNOWN] Units 1–2 Hiragana ONLY: vowels + K, S, T, N rows (あ–の), し/ち/つ shifts, and さ/ち & ぬ/ね look-alikes.'
		);
	}

	for (const meta of SKILL_CAPABILITIES) {
		if (caps[meta.id]) {
			knownLines.push(`- [KNOWN] ${meta.shortLabel}: ${meta.knownRule}`);
		} else if (options.mode === 'socratic-tutor' && teachableSet.has(meta.id)) {
			teachFirstLines.push(
				`- [NOT LEARNED YET — TEACH FIRST BEFORE QUIZZING] ${meta.shortLabel}: ${meta.knownRule}`
			);
		} else {
			lockedLines.push(`- [DO NOT TEST / OFF-LIMITS] ${meta.shortLabel}: ${meta.lockedRule}`);
		}
	}

	// Keep beyond-N5 grammar off-limits unless the active standalone /tutor stage explicitly teaches those subskills
	if (options.mode !== 'socratic-tutor') {
		lockedLines.push(
			'- [DO NOT TEST / OFF-LIMITS] N4/N3 Grammar: potential/passive/causative (られる/させる), conditionals (と/ば/たら/なら), keigo, transitive/intransitive pairs, relative clauses, あげる/もらう/くれる, こそあど nominalizer の.'
		);
	} else if (options.stageId !== 'reading-nuance') {
		const extraLocked: string[] = [
			'potential/passive/causative (られる/させる)',
			'conditionals (と/ば/たら/なら)',
			'keigo',
			'relative clauses'
		];
		if (options.stageId !== 'vocab-context') extraLocked.push('transitive/intransitive pairs');
		if (options.stageId !== 'verbs-conjugation') extraLocked.push('あげる/もらう/くれる');
		if (options.stageId !== 'particles-syntax') extraLocked.push('こそあど nominalizer の');
		lockedLines.push(`- [DO NOT TEST / OFF-LIMITS] Advanced N4/N3 Grammar: ${extraLocked.join(', ')}.`);
	}

	// Build positive safe-template guidance so the model stays cleanly in-bounds without pink-elephant drift
	const safeTemplates: string[] = [];
	if (!caps.copulaPresent && !(options.mode === 'socratic-tutor' && teachableSet.has('copulaPresent'))) {
		safeTemplates.push(
			'Kana-only reading, voicing, glide, and mora-beat prompts (always give English gloss in parentheses if showing a real word).'
		);
	} else {
		if (caps.copulaPast) {
			safeTemplates.push(
				'Copula sentences: A は B です / じゃありません / でした / じゃありませんでした / ですか (plain: だ / じゃない / だった / じゃなかった).'
			);
		} else {
			safeTemplates.push(
				'PRESENT-TENSE copula ONLY: A は B です / じゃありません / ではありません / ですか (plain: だ / じゃない). ZERO past tense.'
			);
		}

		if (caps.politeVerbsPresent) {
			if (caps.politeVerbsPast) {
				safeTemplates.push(
					'Polite verb sentences (present & past): 〜ます / 〜ません / 〜ました / 〜ませんでした with particles は・が・を・に・へ・で・と・の.'
				);
			} else {
				safeTemplates.push(
					'PRESENT-TENSE polite verbs ONLY: 〜ます / 〜ません with particles は・が・を・に・へ・で・と・の. ZERO past tense.'
				);
			}
		}

		if (caps.verbClassesPlain) {
			safeTemplates.push(
				'Plain verb forms & desires: 〜ない, 〜た, 〜なかった, 〜ませんか / 〜ましょう / 〜たい.'
			);
		}
	}

	const scriptLine =
		profile.unlockedKanji.length === 0 && !options.allowKanji
			? 'SCRIPT RULE (STRICT KANA ONLY): The learner has NOT unlocked kanji yet. Write ALL Japanese in YOUR messages in hiragana/katakana ONLY (zero kanji characters).'
			: profile.unlockedKanji.length === 0 && options.allowKanji
				? 'SCRIPT RULE (EARLY KANJI INTRO): Only use kanji being taught right now, and ALWAYS include hiragana readings in parentheses like 四時(よじ) or 水(みず) for any unlearned kanji.'
				: `SCRIPT RULE: Unlocked kanji (${profile.unlockedKanji.length}): ${profile.unlockedKanji.join('・')}. For any kanji NOT in this list, write hiragana or add furigana in parentheses like 食(た)べる.`;

	const vocabLine =
		!caps.copulaPresent && effectiveUnitOrder <= 5 && options.mode !== 'vocab-sentence'
			? 'VOCABULARY RULE: Kana phase — NEVER quiz English vocabulary meanings.'
			: profile.knownVocab.length > 0
				? `KNOWN VOCABULARY (${profile.knownVocab.length} words — stick to these words; never quiz unlearned vocabulary): ${profile.knownVocab
						.slice(0, 90)
						.map((v) => `${v.kana}=${v.meaning}`)
						.join(', ')}`
				: 'VOCABULARY RULE: Stick strictly to the basic words taught in the current lesson.';

	const parts: string[] = [
		'## LEARNER KNOWLEDGE GUIDELINES (AUTHORITATIVE BOUNDARY — MUST OBEY)',
		`Learner Fluency Path Frontier: Unit ${profile.currentUnitOrder} of ${FLUENCY_PATH.length}`,
		'',
		'### WHAT THIS LEARNER KNOWS (Authorized to test & use in examples)',
		knownLines.length > 0
			? knownLines.join('\n')
			: '- [KNOWN] Unit 1 beginner (early hiragana vowels & K-row only).',
		'',
		'### SAFE SENTENCE TEMPLATES FOR THIS LEARNER',
		safeTemplates.map((t) => `- ${t}`).join('\n')
	];

	if (teachFirstLines.length > 0) {
		parts.push(
			'',
			'### STAGE TOPICS NOT YET LEARNED ON THE PATH (TEACH FIRST, NEVER BLIND-QUIZ)',
			'The learner selected a stage covering topics they have NOT reached on the Path yet. NEVER fail or blind-quiz them on these during diagnostic or drills — ALWAYS teach the rule cleanly in 2–3 plain English sentences + 1 concrete example FIRST, then ask a focused check question:',
			teachFirstLines.join('\n')
		);
	}

	parts.push(
		'',
		'### WHAT THIS LEARNER DOES NOT KNOW YET (STRICTLY OFF-LIMITS — NEVER ASK, TRANSLATE, OR ASSUME)',
		lockedLines.join('\n'),
		'',
		scriptLine,
		vocabLine
	);

	return parts.join('\n');
}
