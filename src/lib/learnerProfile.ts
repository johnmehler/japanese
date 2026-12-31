import { FLUENCY_PATH, type PathItem, type UnitLesson } from './data/path';
import type { MasteryMap } from './masteryStore';
import { getUnlockedKanjiSet, type PathProgress } from './pathStore';
import { n4Vocab, n5Vocab } from './data/vocab';

export type SkillCapabilityId =
	| 'hiragana' | 'voicingMora' | 'katakana'
	| 'copulaPresent' | 'copulaPast'
	| 'coreParticles' | 'politeVerbsPresent' | 'politeVerbsPast'
	| 'numbersTimeKanji' | 'verbClassesPlain' | 'teFormAdjectives' | 'n5Connectors' | 'existencePassages';

export interface SkillCapabilityMeta {
	id: SkillCapabilityId;
	unitOrder: number;
	shortLabel: string;
	knownRule: string;
	lockedRule: string;
	example: string;
}

type CapRow = [SkillCapabilityId, number, string, string, string, string];
export const SKILL_CAPABILITIES: SkillCapabilityMeta[] = (
	[
		['hiragana', 3, 'Hiragana (あ–ん)', 'All 46 base hiragana (あ–ん), し/ち/つ shifts, syllabic ん, and particle を pronunciation.', 'Full 46 base hiragana (only test kana rows from Units studied so far).', 'あおい・なつ・にほん'],
		['voicingMora', 4, 'Voicing, Glides & Mora', 'Dakuten/handakuten (が/ざ/だ/ば/ぱ), small glides (きゃ/しょ/びょ), small っ pause, and long vowel mora beats.', 'Dakuten voicing, small ゃ/ゅ/ょ glides, and small っ pause.', 'びょういん vs びよういん・きって'],
		['katakana', 5, 'Katakana & Loanwords', 'Katakana reading (ア–ン), long vowel bar ー, and シ/ン vs ツ/ソ distinction.', 'Katakana script and loanword decoding.', 'コーヒー・タクシー・テスト'],
		['copulaPresent', 6, 'Present Copula (です / だ / か)', 'Present noun sentences: A は B です / だ, yes/no question particle か (ですか), topic particle は ("wa"), subject omission, and present negative (じゃありません / ではありません / じゃない).', 'Noun copula sentences (です/だ), topic particle は, question particle か, and English vocabulary meanings.', 'わたしは がくせいです / じゃありません'],
		['copulaPast', 6, 'Past Copula (でした / だった)', 'Past tense noun copula: でした / だった ("was") and じゃありませんでした / ではありませんでした / じゃなかった ("was not").', 'Past tense copula (NO でした, だった, じゃありませんでした, じゃなかった, or "was / were / was not").', 'がくせいでした / じゃありませんでした'],
		['coreParticles', 7, 'Core Particles (は・が・を・に・へ・で・と・の)', 'Topic は vs new-focus が, direct object を, companion/list と, possessive の, destination に / へ ("e"), and action venue/means で.', 'Focus が, direct object を, companion と, possessive の, and に/へ vs で action venue/means.', 'としょかんで わたしの ほんを よみます'],
		['politeVerbsPresent', 7, 'Polite Verbs Present (〜ます / 〜ません)', 'Polite present/future affirmative (〜ます) and negative (〜ません) on starter N5 verbs (たべる, のむ, いく, くる, みる, よむ, かく, かう, きく, はなす, する, べんきょうする).', 'Action verbs and 〜ます / 〜ません conjugations.', 'ほんを よみます / コーヒーを のみません'],
		['politeVerbsPast', 7, 'Polite Verbs Past (〜ました / 〜ませんでした)', 'Polite past affirmative (〜ました) and polite past negative (〜ませんでした) on starter N5 verbs.', 'Polite past tense verbs (NO 〜ました, 〜ませんでした, or translating English past actions like "went/ate/drank/read/bought/didn’t").', 'ほんを よみました / いきませんでした'],
		['numbersTimeKanji', 8, 'Numbers, Time & First 20 Kanji', 'Onyomi vs Kunyomi, numbers, irregular clock/money readings (よじ/しちじ/くじ/さんじはん/さんびゃく/ひゃくえん/一日), time words (いま/きょう/あした/きのう/まいにち), and first 20 kanji (一–万, 日, 月, 本, 時, 半, 円, 毎).', 'Onyomi vs Kunyomi terminology, numbers/clock/money readings, and kanji readings.', '四時(よじ)・三百円・昨日(きのう)'],
		['verbClassesPlain', 9, 'Godan/Ichidan, Plain Past (〜た) & 〜たい', 'Ichidan vs Godan classification (including sneaky かえる/はいる), plain negative (〜ない), plain past (〜た / 〜なかった, including 行く→行った), 〜ませんか / 〜ましょう / 〜たい, and ともだちに あう.', 'Ichidan vs Godan terminology, plain verb negative (〜ない), plain past (〜た / 〜なかった), 〜たい, 〜ましょう, and 〜ませんか.', 'かえる→かえります・のんだ・いきたいです'],
		['teFormAdjectives', 10, 'て-Form & い/な Adjectives', 'て-form sound changes (including 行く→行って), てください / ている / てもいい / てはいけません, V-て sequential chaining, and い-adj (including 〜くて chaining) vs な-adj conjugations (including impostor きれい).', 'て-form (てください / ている / てもいい / てはいけません / V-て chaining) and い/な adjective conjugations.', 'かいてください・よんでいます・大きくて 安い・きれいじゃない'],
		['n5Connectors', 11, 'N5 Connectors (から/けど/まえに/あとで/より)', 'から (because), けど (but), A より B のほうが〜 / いちばん, 〜ことができる, V-る まえに vs V-た あとで, and 〜たり〜たりする.', 'Clausal connectors (から/けど), comparisons (より/のほうが/いちばん), ことができる, まえに/あとで, and 〜たり〜たり.', 'たべるまえに / たべたあとで・話すことができます'],
		['existencePassages', 12, 'Existence (いる / ある) & Passages', 'Animate いる vs inanimate ある with static に + が, zero-pronoun tracking, and multi-sentence N5 reading/listening comprehension.', 'いる vs ある animate/inanimate distinction and multi-sentence passage analysis.', '駅に 友だちが います / みせが あります']
	] as CapRow[]
).map(([id, unitOrder, shortLabel, knownRule, lockedRule, example]) => ({ id, unitOrder, shortLabel, knownRule, lockedRule, example }));

export const COPULA_PAST_ITEM_IDS = ['g:u6-copula-past', 'g:u6-copula-past-neg'] as const;
export const POLITE_VERB_PAST_ITEM_IDS = ['g:u7-verb-past', 'g:u7-verb-past-neg'] as const;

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
	includeUnitOrder?: number;
	maxUnitOrder?: number;
	overrides?: Partial<Record<SkillCapabilityId, boolean>>;
	assumePrerequisitesForInclude?: boolean;
}

const buildCapsFromPredicate = (fn: (ord: number) => boolean): Record<SkillCapabilityId, boolean> =>
	Object.fromEntries(SKILL_CAPABILITIES.map((m) => [m.id, fn(m.unitOrder)])) as Record<SkillCapabilityId, boolean>;

export function computeLearnerKnowledgeProfile(
	progress: PathProgress,
	mastery?: MasteryMap,
	options: ComputeProfileOptions = {}
): LearnerKnowledgeProfile {
	const currentUnit = FLUENCY_PATH[progress.currentUnitIndex] ?? FLUENCY_PATH[0];
	const completed = FLUENCY_PATH.filter((u) => (progress.unitMastery[u.id] ?? 0) >= 4);
	const completedUnitIds = completed.map((u) => u.id);
	const completedOrders = new Set(completed.map((u) => u.order));
	const maxCap = options.maxUnitOrder ?? 12;
	const inc = options.includeUnitOrder;
	const assume = Boolean(options.assumePrerequisitesForInclude && inc !== undefined);

	const hasUnit = (o: number): boolean =>
		o <= maxCap && (completedOrders.has(o) || (inc !== undefined && (o === inc || (assume && o <= inc))));

	const hasLegacy9 = [9, 10, 11, 12].some((o) => completedOrders.has(o));
	const drilledCopula = COPULA_PAST_ITEM_IDS.some((id) => (progress.srsCards[id]?.repetitions ?? 0) >= 1);
	const drilledVerbs = POLITE_VERB_PAST_ITEM_IDS.some((id) => (progress.srsCards[id]?.repetitions ?? 0) >= 1);

	const capabilities = buildCapsFromPredicate(hasUnit);
	capabilities.copulaPast = maxCap >= 6 && (inc === 6 || (assume && (inc ?? 0) >= 6) || hasLegacy9 || drilledCopula);
	capabilities.politeVerbsPast = maxCap >= 7 && (inc === 7 || (assume && (inc ?? 0) >= 7) || hasLegacy9 || drilledVerbs);

	if (options.overrides) {
		for (const m of SKILL_CAPABILITIES) {
			const ov = options.overrides[m.id];
			if (typeof ov === 'boolean' && !(options.maxUnitOrder !== undefined && m.unitOrder > options.maxUnitOrder && ov)) {
				capabilities[m.id] = ov;
			}
		}
	}

	const missingPastCatchUpParts: ('copula' | 'verbs')[] = [];
	if (progress.calibrated && !hasLegacy9) {
		if (completedOrders.has(6) && !drilledCopula && options.overrides?.copulaPast !== true) missingPastCatchUpParts.push('copula');
		if (completedOrders.has(7) && !drilledVerbs && options.overrides?.politeVerbsPast !== true) missingPastCatchUpParts.push('verbs');
	}

	let unlockedKanji: string[] = [];
	if (maxCap > 7) {
		const ks = new Set(getUnlockedKanjiSet(progress, mastery));
		if (inc !== undefined && inc >= 8 && assume) {
			for (const u of FLUENCY_PATH) {
				if (u.order <= Math.min(maxCap, inc)) {
					for (const it of u.items) if (it.category === 'kanji') ks.add(it.prompt);
				}
			}
		}
		unlockedKanji = [...ks];
	}

	const vocabByKana = new Map<string, string>();
	const vocabLimit = Math.min(maxCap, Math.max(inc ?? 0, ...completedOrders, 0));
	if (vocabLimit >= 6) {
		for (const u of FLUENCY_PATH) {
			if (u.order <= vocabLimit && (completedOrders.has(u.order) || u.order === inc || (assume && u.order <= (inc ?? 0)))) {
				for (const it of u.items) if (it.category === 'vocab' && !vocabByKana.has(it.prompt)) vocabByKana.set(it.prompt, it.answer);
			}
		}
		if (mastery && options.maxUnitOrder === undefined) {
			for (const v of [...n5Vocab, ...n4Vocab]) {
				if (vocabByKana.size >= 140) break;
				const rec = mastery[`vocab:${v.id}`];
				const k = v.kana || v.word;
				if (rec && (rec.status === 'known' || rec.correct >= 2) && k && !vocabByKana.has(k)) vocabByKana.set(k, v.meaning);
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

export function normalizeLearnerProfile(
	raw: Partial<LearnerKnowledgeProfile> | undefined,
	fallback: { unitOrder: number; completedUnitIds?: string[]; unlockedKanji?: string[]; includeCurrentUnit?: boolean; maxUnitOrder?: number }
): LearnerKnowledgeProfile {
	const maxCap = fallback.maxUnitOrder ?? 12;
	const eff = Math.min(maxCap, fallback.unitOrder);
	const compSet = new Set(fallback.completedUnitIds ?? []);
	const compOrd = new Set(FLUENCY_PATH.filter((u) => compSet.has(u.id)).map((u) => u.order));
	const hasOrder = (ord: number): boolean => ord <= maxCap && (compOrd.has(ord) || (Boolean(fallback.includeCurrentUnit) && ord <= eff));

	const capabilities = buildCapsFromPredicate(hasOrder);
	if (raw?.capabilities && typeof raw.capabilities === 'object') {
		for (const m of SKILL_CAPABILITIES) {
			const val = raw.capabilities[m.id];
			if (typeof val === 'boolean') capabilities[m.id] = m.unitOrder <= maxCap ? val : false;
		}
	}

	const unlockedKanji = maxCap <= 7
		? []
		: Array.isArray(raw?.unlockedKanji)
			? raw.unlockedKanji.filter((k): k is string => typeof k === 'string')
			: (fallback.unlockedKanji ?? []);

	const knownVocab = maxCap <= 5
		? []
		: Array.isArray(raw?.knownVocab)
			? raw.knownVocab.filter((v): v is { kana: string; meaning: string } => Boolean(v && typeof v.kana === 'string' && typeof v.meaning === 'string')).slice(0, 140)
			: FLUENCY_PATH.filter((u) => u.order <= eff && u.order >= 6)
				.flatMap((u) => u.items)
				.filter((i) => i.category === 'vocab')
				.map((i) => ({ kana: i.prompt, meaning: i.answer }));

	return {
		currentUnitOrder: typeof raw?.currentUnitOrder === 'number' ? raw.currentUnitOrder : fallback.unitOrder,
		completedUnitIds: Array.isArray(raw?.completedUnitIds) ? raw.completedUnitIds : (fallback.completedUnitIds ?? []),
		unlockedKanji,
		capabilities,
		knownVocab,
		needsPastTenseCatchUp: Boolean(raw?.needsPastTenseCatchUp),
		missingPastCatchUpParts: Array.isArray(raw?.missingPastCatchUpParts) ? raw.missingPastCatchUpParts : [],
		overrides: raw?.overrides
	};
}

export function getPastTenseCatchUpBundle(missingParts: ('copula' | 'verbs')[]): { lessons: UnitLesson[]; items: PathItem[] } {
	const u6 = FLUENCY_PATH.find((u) => u.id === 'u6-copula-core-vocab');
	const u7 = FLUENCY_PATH.find((u) => u.id === 'u7-particles-core');
	const lessons: UnitLesson[] = [];
	const items: PathItem[] = [];
	const all = missingParts.length === 0;
	if ((all || missingParts.includes('copula')) && u6) {
		const l4 = u6.lessons.find((l) => l.id === 'u6-l4');
		if (l4) lessons.push(l4);
		items.push(...u6.items.filter((i) => i.id === 'g:u6-copula-past' || i.id === 'g:u6-copula-past-neg'));
	}
	if ((all || missingParts.includes('verbs')) && u7) {
		const l4 = u7.lessons.find((l) => l.id === 'u7-l4');
		if (l4) lessons.push(l4);
		items.push(...u7.items.filter((i) => i.id === 'g:u7-verb-pres-neg' || i.id === 'g:u7-verb-past' || i.id === 'g:u7-verb-past-neg'));
	}
	return { lessons, items };
}

export function formatKnowledgeGuidelinesForPrompt(
	profile: LearnerKnowledgeProfile,
	options: {
		mode: 'path-check' | 'socratic-tutor' | 'exam' | 'vocab-sentence' | 'planner';
		stageTeachableCapabilities?: SkillCapabilityId[];
		stageId?: string;
		unitOrder?: number;
		allowKanji?: boolean;
	}
): string {
	const caps = profile.capabilities;
	const teachable = new Set(options.stageTeachableCapabilities ?? []);
	const effOrder = options.unitOrder ?? profile.currentUnitOrder;
	const known: string[] = [], locked: string[] = [], teachFirst: string[] = [];

	if (!caps.hiragana && effOrder === 1) {
		known.push('- [KNOWN] Unit 1 Hiragana ONLY: the 5 pure vowels (あ・い・う・え・お), K-row (か・き・く・け・こ), and mora beat counting.');
	} else if (!caps.hiragana && effOrder === 2) {
		known.push('- [KNOWN] Units 1–2 Hiragana ONLY: vowels + K, S, T, N rows (あ–の), し/ち/つ shifts, and さ/ち & ぬ/ね look-alikes.');
	}

	for (const m of SKILL_CAPABILITIES) {
		if (caps[m.id]) known.push(`- [KNOWN] ${m.shortLabel}: ${m.knownRule}`);
		else if (options.mode === 'socratic-tutor' && teachable.has(m.id)) {
			teachFirst.push(`- [NOT LEARNED YET — TEACH FIRST BEFORE QUIZZING] ${m.shortLabel}: ${m.knownRule}`);
		} else locked.push(`- [DO NOT TEST / OFF-LIMITS] ${m.shortLabel}: ${m.lockedRule}`);
	}

	if (options.mode !== 'socratic-tutor') {
		locked.push('- [DO NOT TEST / OFF-LIMITS] N4/N3 Grammar: potential/passive/causative (られる/させる), conditionals (と/ば/たら/なら), keigo, transitive/intransitive pairs, relative clauses, あげる/もらう/くれる, こそあど nominalizer の.');
	} else if (options.stageId !== 'reading-nuance') {
		const extra = ['potential/passive/causative (られる/させる)', 'conditionals (と/ば/たら/なら)', 'keigo', 'relative clauses'];
		if (options.stageId !== 'vocab-context') extra.push('transitive/intransitive pairs');
		if (options.stageId !== 'verbs-conjugation') extra.push('あげる/もらう/くれる');
		if (options.stageId !== 'particles-syntax') extra.push('こそあど nominalizer の');
		locked.push(`- [DO NOT TEST / OFF-LIMITS] Advanced N4/N3 Grammar: ${extra.join(', ')}.`);
	}

	const safe: string[] = [];
	if (!caps.copulaPresent && !(options.mode === 'socratic-tutor' && teachable.has('copulaPresent'))) {
		safe.push('Kana-only reading, voicing, glide, and mora-beat prompts (always give English gloss in parentheses if showing a real word).');
	} else {
		safe.push(caps.copulaPast
			? 'Copula sentences: A は B です / じゃありません / でした / じゃありませんでした / ですか (plain: だ / じゃない / だった / じゃなかった).'
			: 'PRESENT-TENSE copula ONLY: A は B です / じゃありません / ではありません / ですか (plain: だ / じゃない). ZERO past tense.');
		if (caps.politeVerbsPresent) {
			safe.push(caps.politeVerbsPast
				? 'Polite verb sentences (present & past): 〜ます / 〜ません / 〜ました / 〜ませんでした with particles は・が・を・に・へ・で・と・の.'
				: 'PRESENT-TENSE polite verbs ONLY: 〜ます / 〜ません with particles は・が・を・に・へ・で・と・の. ZERO past tense.');
		}
		if (caps.verbClassesPlain) safe.push('Plain verb forms & desires: 〜ない, 〜た, 〜なかった, 〜ませんか / 〜ましょう / 〜たい.');
	}

	const scriptLine = profile.unlockedKanji.length === 0 && !options.allowKanji
		? 'SCRIPT RULE (STRICT KANA ONLY): The learner has NOT mastered any kanji yet. Write ALL Japanese in YOUR messages in hiragana/katakana ONLY (zero kanji characters).'
		: profile.unlockedKanji.length === 0 && options.allowKanji
			? 'SCRIPT RULE (EARLY KANJI INTRO): Only use kanji being taught right now, and ALWAYS include hiragana readings in parentheses like 四時(よじ) or 水(みず) for any unlearned kanji.'
			: `SCRIPT RULE (PROGRESSIVE KANJI): Mastered kanji (${profile.unlockedKanji.length}): ${profile.unlockedKanji.join('・')}. ALWAYS write words using these mastered kanji instead of hiragana (e.g., write 私 instead of わたし, 日本 instead of にほん, 本 instead of ほん, 食べる instead of たべる whenever every kanji in the word is in this mastered list — do NOT add furigana for mastered kanji). For any kanji NOT in this list, write hiragana or add furigana in parentheses like 食(た)べる.`;

	const vocabLine = !caps.copulaPresent && effOrder <= 5 && options.mode !== 'vocab-sentence'
		? 'VOCABULARY RULE: Kana phase — NEVER quiz English vocabulary meanings.'
		: profile.knownVocab.length > 0
			? `KNOWN VOCABULARY (${profile.knownVocab.length} words — stick to these words; never quiz unlearned vocabulary): ${profile.knownVocab.slice(0, 90).map((v) => `${v.kana}=${v.meaning}`).join(', ')}`
			: 'VOCABULARY RULE: Stick strictly to the basic words taught in the current lesson.';

	return [
		'## LEARNER KNOWLEDGE GUIDELINES (AUTHORITATIVE BOUNDARY — MUST OBEY)',
		`Learner Fluency Path Frontier: Unit ${profile.currentUnitOrder} of ${FLUENCY_PATH.length}`, '',
		'### WHAT THIS LEARNER KNOWS (Authorized to test & use in examples)',
		known.length ? known.join('\n') : '- [KNOWN] Unit 1 beginner (early hiragana vowels & K-row only).', '',
		'### SAFE SENTENCE TEMPLATES FOR THIS LEARNER',
		safe.map((t) => `- ${t}`).join('\n'),
		...(teachFirst.length ? ['', '### STAGE TOPICS NOT YET LEARNED ON THE PATH (TEACH FIRST, NEVER BLIND-QUIZ)',
			'The learner selected a stage covering topics they have NOT reached on the Path yet. NEVER fail or blind-quiz them on these during diagnostic or drills — ALWAYS teach the rule cleanly in 2–3 plain English sentences + 1 concrete example FIRST, then ask a focused check question:',
			teachFirst.join('\n')] : []),
		'', '### WHAT THIS LEARNER DOES NOT KNOW YET (STRICTLY OFF-LIMITS — NEVER ASK, TRANSLATE, OR ASSUME)',
		locked.join('\n'), '', scriptLine, vocabLine
	].join('\n');
}
