import { kanaToRomaji } from './vocab';

export type VerbGroup = 'godan' | 'ichidan' | 'irregular';

export type VerbFormId =
	| 'dict'
	| 'polite_present'
	| 'polite_neg'
	| 'polite_past'
	| 'polite_past_neg'
	| 'plain_neg'
	| 'plain_past'
	| 'plain_past_neg'
	| 'te_form'
	| 'tai_form'
	| 'potential'
	| 'volitional';

export interface VerbFormMeta {
	id: VerbFormId;
	label: string;
	shortLabel: string;
	jpLabel: string;
	tier: 'core-polite' | 'core-plain' | 'essential';
	register: 'polite' | 'plain' | 'form';
	tense: 'non-past' | 'past' | 'form';
	polarity: 'affirmative' | 'negative' | 'neutral';
	englishCue: (verb: VerbEntry) => string;
	godanRule: string;
	ichidanRule: string;
	irregularRule: string;
}

export interface VerbEntry {
	id: string;
	dictKanji: string;
	dictKana: string;
	meaning: string;
	baseEnglish: string;
	pastEnglish: string;
	group: VerbGroup;
	jlpt: 'N5' | 'N4';
	isSneakyGodan?: boolean;
	specialNote?: string;
	skipForms?: VerbFormId[];
}

export interface ConjugatedForm {
	form: VerbFormId;
	kana: string;
	kanji: string;
	romaji: string;
	stemKana: string;
	endingKana: string;
	stemKanji: string;
	endingKanji: string;
	ruleStep: string;
	altAcceptedKana?: string[];
}

export interface GodanRowInfo {
	dict: string;
	aRow: string;
	iRow: string;
	eRow: string;
	oRow: string;
	teEnding: string;
	taEnding: string;
	exampleKana: string;
	exampleKanji: string;
	exampleMeaning: string;
	note?: string;
}

export const GODAN_ROW_TABLE: GodanRowInfo[] = [
	{
		dict: 'う',
		aRow: 'わ',
		iRow: 'い',
		eRow: 'え',
		oRow: 'お',
		teEnding: 'って',
		taEnding: 'った',
		exampleKana: 'かう',
		exampleKanji: '買う',
		exampleMeaning: 'buy',
		note: 'a-stem shifts to わ (not あ): かわない'
	},
	{
		dict: 'く',
		aRow: 'か',
		iRow: 'き',
		eRow: 'け',
		oRow: 'こ',
		teEnding: 'いて',
		taEnding: 'いた',
		exampleKana: 'かく',
		exampleKanji: '書く',
		exampleMeaning: 'write',
		note: 'Exception: 行く → 行って / 行った'
	},
	{
		dict: 'ぐ',
		aRow: 'が',
		iRow: 'ぎ',
		eRow: 'げ',
		oRow: 'ご',
		teEnding: 'いで',
		taEnding: 'いだ',
		exampleKana: 'およぐ',
		exampleKanji: '泳ぐ',
		exampleMeaning: 'swim',
		note: 'Voiced ぐ keeps dakuten: いで / いだ'
	},
	{
		dict: 'す',
		aRow: 'さ',
		iRow: 'し',
		eRow: 'せ',
		oRow: 'そ',
		teEnding: 'して',
		taEnding: 'した',
		exampleKana: 'はなす',
		exampleKanji: '話す',
		exampleMeaning: 'speak'
	},
	{
		dict: 'つ',
		aRow: 'た',
		iRow: 'ち',
		eRow: 'て',
		oRow: 'と',
		teEnding: 'って',
		taEnding: 'った',
		exampleKana: 'まつ',
		exampleKanji: '待つ',
		exampleMeaning: 'wait'
	},
	{
		dict: 'ぬ',
		aRow: 'な',
		iRow: 'に',
		eRow: 'ね',
		oRow: 'の',
		teEnding: 'んで',
		taEnding: 'んだ',
		exampleKana: 'しぬ',
		exampleKanji: '死ぬ',
		exampleMeaning: 'die',
		note: '死ぬ is the only modern ぬ verb'
	},
	{
		dict: 'ぶ',
		aRow: 'ば',
		iRow: 'び',
		eRow: 'べ',
		oRow: 'ぼ',
		teEnding: 'んで',
		taEnding: 'んだ',
		exampleKana: 'あそぶ',
		exampleKanji: '遊ぶ',
		exampleMeaning: 'play'
	},
	{
		dict: 'む',
		aRow: 'ま',
		iRow: 'み',
		eRow: 'め',
		oRow: 'も',
		teEnding: 'んで',
		taEnding: 'んだ',
		exampleKana: 'のむ',
		exampleKanji: '飲む',
		exampleMeaning: 'drink'
	},
	{
		dict: 'る',
		aRow: 'ら',
		iRow: 'り',
		eRow: 'れ',
		oRow: 'ろ',
		teEnding: 'って',
		taEnding: 'った',
		exampleKana: 'かえる',
		exampleKanji: '帰る',
		exampleMeaning: 'return home',
		note: 'All -aru/-uru/-oru + sneaky -iru/-eru traps'
	}
];

const GODAN_MAP = new Map<string, GodanRowInfo>(GODAN_ROW_TABLE.map((r) => [r.dict, r]));

export const VERB_FORMS: VerbFormMeta[] = [
	{
		id: 'dict',
		label: 'Plain Non-Past (Dictionary)',
		shortLabel: 'Dictionary',
		jpLabel: '辞書形',
		tier: 'core-plain',
		register: 'plain',
		tense: 'non-past',
		polarity: 'affirmative',
		englishCue: (v) => `${v.baseEnglish} / will ${v.baseEnglish} (plain)`,
		godanRule: 'Base u-row dictionary form',
		ichidanRule: 'Base -iru / -eru dictionary form',
		irregularRule: 'する / くる'
	},
	{
		id: 'polite_present',
		label: 'Polite Non-Past (〜ます)',
		shortLabel: '〜ます',
		jpLabel: '丁寧・現在',
		tier: 'core-polite',
		register: 'polite',
		tense: 'non-past',
		polarity: 'affirmative',
		englishCue: (v) => `${v.baseEnglish} / will ${v.baseEnglish} (polite)`,
		godanRule: 'Shift final u-kana → i-row + ます',
		ichidanRule: 'Drop る + ます',
		irregularRule: 'する → します · くる → きます'
	},
	{
		id: 'polite_neg',
		label: 'Polite Negative (〜ません)',
		shortLabel: '〜ません',
		jpLabel: '丁寧・否定',
		tier: 'core-polite',
		register: 'polite',
		tense: 'non-past',
		polarity: 'negative',
		englishCue: (v) => `do not ${v.baseEnglish} (polite)`,
		godanRule: 'Shift final u-kana → i-row + ません',
		ichidanRule: 'Drop る + ません',
		irregularRule: 'する → しません · くる → きません'
	},
	{
		id: 'polite_past',
		label: 'Polite Past (〜ました)',
		shortLabel: '〜ました',
		jpLabel: '丁寧・過去',
		tier: 'core-polite',
		register: 'polite',
		tense: 'past',
		polarity: 'affirmative',
		englishCue: (v) => `${v.pastEnglish} (polite)`,
		godanRule: 'Shift final u-kana → i-row + ました',
		ichidanRule: 'Drop る + ました',
		irregularRule: 'する → しました · くる → きました'
	},
	{
		id: 'polite_past_neg',
		label: 'Polite Past Negative (〜ませんでした)',
		shortLabel: '〜ませんでした',
		jpLabel: '丁寧・過去否定',
		tier: 'core-polite',
		register: 'polite',
		tense: 'past',
		polarity: 'negative',
		englishCue: (v) => `did not ${v.baseEnglish} (polite)`,
		godanRule: 'Shift final u-kana → i-row + ませんでした',
		ichidanRule: 'Drop る + ませんでした',
		irregularRule: 'する → しませんでした · くる → きませんでした'
	},
	{
		id: 'plain_neg',
		label: 'Plain Negative (〜ない)',
		shortLabel: '〜ない',
		jpLabel: 'ない形',
		tier: 'core-plain',
		register: 'plain',
		tense: 'non-past',
		polarity: 'negative',
		englishCue: (v) => `do not ${v.baseEnglish} (plain)`,
		godanRule: 'Shift u → a-row + ない (う→わ; ある→ない)',
		ichidanRule: 'Drop る + ない',
		irregularRule: 'する → しない · くる → こない'
	},
	{
		id: 'plain_past',
		label: 'Plain Past (〜た / 〜だ)',
		shortLabel: '〜た',
		jpLabel: 'た形',
		tier: 'core-plain',
		register: 'plain',
		tense: 'past',
		polarity: 'affirmative',
		englishCue: (v) => `${v.pastEnglish} (plain)`,
		godanRule: 'う/つ/る→った · む/ぶ/ぬ→んだ · く→いた (行く→行った) · ぐ→いだ · す→した',
		ichidanRule: 'Drop る + た',
		irregularRule: 'する → した · くる → きた'
	},
	{
		id: 'plain_past_neg',
		label: 'Plain Past Negative (〜なかった)',
		shortLabel: '〜なかった',
		jpLabel: '普通・過去否定',
		tier: 'core-plain',
		register: 'plain',
		tense: 'past',
		polarity: 'negative',
		englishCue: (v) => `did not ${v.baseEnglish} (plain)`,
		godanRule: 'Take plain 〜ない, drop い + かった',
		ichidanRule: 'Drop る + なかった',
		irregularRule: 'する → しなかった · くる → こなかった'
	},
	{
		id: 'te_form',
		label: 'て-Form (〜て / 〜で)',
		shortLabel: '〜て',
		jpLabel: 'て形',
		tier: 'essential',
		register: 'form',
		tense: 'form',
		polarity: 'neutral',
		englishCue: (v) => `${v.baseEnglish} and… / please ${v.baseEnglish}`,
		godanRule: 'う/つ/る→って · む/ぶ/ぬ→んで · く→いて (行く→行って) · ぐ→いで · す→して',
		ichidanRule: 'Drop る + て',
		irregularRule: 'する → して · くる → きて'
	},
	{
		id: 'tai_form',
		label: 'Desire (〜たい)',
		shortLabel: '〜たい',
		jpLabel: 'たい形',
		tier: 'essential',
		register: 'form',
		tense: 'form',
		polarity: 'affirmative',
		englishCue: (v) => `want to ${v.baseEnglish}`,
		godanRule: 'Shift u → i-row (ます-stem) + たい',
		ichidanRule: 'Drop る + たい',
		irregularRule: 'する → したい · くる → きたい'
	},
	{
		id: 'potential',
		label: 'Potential ("Can Do")',
		shortLabel: 'Can do',
		jpLabel: '可能形',
		tier: 'essential',
		register: 'form',
		tense: 'form',
		polarity: 'affirmative',
		englishCue: (v) => `can ${v.baseEnglish}`,
		godanRule: 'Shift final u-kana → e-row + る',
		ichidanRule: 'Drop る + られる',
		irregularRule: 'する → できる · くる → こられる'
	},
	{
		id: 'volitional',
		label: 'Volitional ("Let’s")',
		shortLabel: '〜よう / 〜おう',
		jpLabel: '意向形',
		tier: 'essential',
		register: 'form',
		tense: 'form',
		polarity: 'affirmative',
		englishCue: (v) => `let's ${v.baseEnglish} (plain)`,
		godanRule: 'Shift final u-kana → o-row + う',
		ichidanRule: 'Drop る + よう',
		irregularRule: 'する → しよう · くる → こよう'
	}
];

export const VERB_FORM_MAP = new Map<VerbFormId, VerbFormMeta>(VERB_FORMS.map((f) => [f.id, f]));

export const DRILLABLE_FORMS: VerbFormId[] = [
	'polite_present',
	'polite_neg',
	'polite_past',
	'polite_past_neg',
	'plain_neg',
	'plain_past',
	'plain_past_neg',
	'te_form',
	'tai_form',
	'potential',
	'volitional'
];

export const CORE_POLITE_FORMS: VerbFormId[] = [
	'polite_present',
	'polite_neg',
	'polite_past',
	'polite_past_neg'
];

export const CORE_PLAIN_FORMS: VerbFormId[] = ['plain_neg', 'plain_past', 'plain_past_neg'];

export const ALL_TENSE_FORMS: VerbFormId[] = [...CORE_POLITE_FORMS, ...CORE_PLAIN_FORMS];

export const ESSENTIAL_EXTRA_FORMS: VerbFormId[] = [
	'te_form',
	'tai_form',
	'potential',
	'volitional'
];

export const VERB_LIST: VerbEntry[] = [
	// ── Ichidan (る-verbs) ──
	{
		id: 'taberu',
		dictKanji: '食べる',
		dictKana: 'たべる',
		meaning: 'to eat',
		baseEnglish: 'eat',
		pastEnglish: 'ate',
		group: 'ichidan',
		jlpt: 'N5'
	},
	{
		id: 'miru',
		dictKanji: '見る',
		dictKana: 'みる',
		meaning: 'to see, watch',
		baseEnglish: 'see',
		pastEnglish: 'saw',
		group: 'ichidan',
		jlpt: 'N5'
	},
	{
		id: 'okiru',
		dictKanji: '起きる',
		dictKana: 'おきる',
		meaning: 'to wake up',
		baseEnglish: 'wake up',
		pastEnglish: 'woke up',
		group: 'ichidan',
		jlpt: 'N5'
	},
	{
		id: 'neru',
		dictKanji: '寝る',
		dictKana: 'ねる',
		meaning: 'to sleep',
		baseEnglish: 'sleep',
		pastEnglish: 'slept',
		group: 'ichidan',
		jlpt: 'N5'
	},
	{
		id: 'deru',
		dictKanji: '出る',
		dictKana: 'でる',
		meaning: 'to leave, exit',
		baseEnglish: 'leave',
		pastEnglish: 'left',
		group: 'ichidan',
		jlpt: 'N5'
	},
	{
		id: 'akeru',
		dictKanji: '開ける',
		dictKana: 'あける',
		meaning: 'to open',
		baseEnglish: 'open',
		pastEnglish: 'opened',
		group: 'ichidan',
		jlpt: 'N5'
	},
	{
		id: 'shimeru',
		dictKanji: '閉める',
		dictKana: 'しめる',
		meaning: 'to close',
		baseEnglish: 'close',
		pastEnglish: 'closed',
		group: 'ichidan',
		jlpt: 'N5'
	},
	{
		id: 'oshieru',
		dictKanji: '教える',
		dictKana: 'おしえる',
		meaning: 'to teach, tell',
		baseEnglish: 'teach',
		pastEnglish: 'taught',
		group: 'ichidan',
		jlpt: 'N5'
	},
	{
		id: 'kariru',
		dictKanji: '借りる',
		dictKana: 'かりる',
		meaning: 'to borrow',
		baseEnglish: 'borrow',
		pastEnglish: 'borrowed',
		group: 'ichidan',
		jlpt: 'N5'
	},
	{
		id: 'kiru-wear',
		dictKanji: '着る',
		dictKana: 'きる',
		meaning: 'to wear (upper body)',
		baseEnglish: 'wear',
		pastEnglish: 'wore',
		group: 'ichidan',
		jlpt: 'N5',
		specialNote: 'Ichidan きる (wear → きます) vs sneaky Godan 切る きる (cut → きります)!'
	},
	{
		id: 'oboeru',
		dictKanji: '覚える',
		dictKana: 'おぼえる',
		meaning: 'to memorize, remember',
		baseEnglish: 'memorize',
		pastEnglish: 'memorized',
		group: 'ichidan',
		jlpt: 'N5'
	},
	{
		id: 'wasureru',
		dictKanji: '忘れる',
		dictKana: 'わすれる',
		meaning: 'to forget',
		baseEnglish: 'forget',
		pastEnglish: 'forgot',
		group: 'ichidan',
		jlpt: 'N5',
		skipForms: ['volitional']
	},
	{
		id: 'iru-exist',
		dictKanji: 'いる',
		dictKana: 'いる',
		meaning: 'to exist, be (animate)',
		baseEnglish: 'be there',
		pastEnglish: 'was there',
		group: 'ichidan',
		jlpt: 'N5',
		specialNote: 'Animate existence verb — Ichidan (います / いない / いた). Do not confuse with 要る (to need, Godan).'
	},

	// ── Regular Godan (う-verbs across all 9 endings) ──
	{
		id: 'kau',
		dictKanji: '買う',
		dictKana: 'かう',
		meaning: 'to buy',
		baseEnglish: 'buy',
		pastEnglish: 'bought',
		group: 'godan',
		jlpt: 'N5',
		specialNote: 'Final う shifts to わ (not あ) before ない: かわない.'
	},
	{
		id: 'au',
		dictKanji: '会う',
		dictKana: 'あう',
		meaning: 'to meet',
		baseEnglish: 'meet',
		pastEnglish: 'met',
		group: 'godan',
		jlpt: 'N5',
		specialNote: 'Final う shifts to わ before ない: あわない.'
	},
	{
		id: 'tsukau',
		dictKanji: '使う',
		dictKana: 'つかう',
		meaning: 'to use',
		baseEnglish: 'use',
		pastEnglish: 'used',
		group: 'godan',
		jlpt: 'N5',
		specialNote: 'Final う shifts to わ before ない: つかわない.'
	},
	{
		id: 'iku',
		dictKanji: '行く',
		dictKana: 'いく',
		meaning: 'to go',
		baseEnglish: 'go',
		pastEnglish: 'went',
		group: 'godan',
		jlpt: 'N5',
		specialNote: 'Famous exception: て/た form is 行って (いって) / 行った (いった), NEVER いいて/いいた!'
	},
	{
		id: 'kaku',
		dictKanji: '書く',
		dictKana: 'かく',
		meaning: 'to write',
		baseEnglish: 'write',
		pastEnglish: 'wrote',
		group: 'godan',
		jlpt: 'N5'
	},
	{
		id: 'kiku',
		dictKanji: '聞く',
		dictKana: 'きく',
		meaning: 'to listen, ask',
		baseEnglish: 'listen',
		pastEnglish: 'listened',
		group: 'godan',
		jlpt: 'N5'
	},
	{
		id: 'oyogu',
		dictKanji: '泳ぐ',
		dictKana: 'およぐ',
		meaning: 'to swim',
		baseEnglish: 'swim',
		pastEnglish: 'swam',
		group: 'godan',
		jlpt: 'N5',
		specialNote: 'Voiced ぐ becomes いで / いだ (およいで / およいだ).'
	},
	{
		id: 'isogu',
		dictKanji: '急ぐ',
		dictKana: 'いそぐ',
		meaning: 'to hurry',
		baseEnglish: 'hurry',
		pastEnglish: 'hurried',
		group: 'godan',
		jlpt: 'N4',
		specialNote: 'Voiced ぐ becomes いで / いだ (いそいで / いそいだ).'
	},
	{
		id: 'hanasu',
		dictKanji: '話す',
		dictKana: 'はなす',
		meaning: 'to speak, talk',
		baseEnglish: 'speak',
		pastEnglish: 'spoke',
		group: 'godan',
		jlpt: 'N5'
	},
	{
		id: 'kesu',
		dictKanji: '消す',
		dictKana: 'けす',
		meaning: 'to turn off, erase',
		baseEnglish: 'turn off',
		pastEnglish: 'turned off',
		group: 'godan',
		jlpt: 'N5'
	},
	{
		id: 'matsu',
		dictKanji: '待つ',
		dictKana: 'まつ',
		meaning: 'to wait',
		baseEnglish: 'wait',
		pastEnglish: 'waited',
		group: 'godan',
		jlpt: 'N5'
	},
	{
		id: 'tatsu',
		dictKanji: '立つ',
		dictKana: 'たつ',
		meaning: 'to stand',
		baseEnglish: 'stand',
		pastEnglish: 'stood',
		group: 'godan',
		jlpt: 'N5'
	},
	{
		id: 'shinu',
		dictKanji: '死ぬ',
		dictKana: 'しぬ',
		meaning: 'to die',
		baseEnglish: 'die',
		pastEnglish: 'died',
		group: 'godan',
		jlpt: 'N5',
		specialNote: 'The ONLY modern Japanese verb ending in ぬ (しんで / しんだ).',
		skipForms: ['tai_form', 'volitional']
	},
	{
		id: 'asobu',
		dictKanji: '遊ぶ',
		dictKana: 'あそぶ',
		meaning: 'to play, hang out',
		baseEnglish: 'play',
		pastEnglish: 'played',
		group: 'godan',
		jlpt: 'N5'
	},
	{
		id: 'yobu',
		dictKanji: '呼ぶ',
		dictKana: 'よぶ',
		meaning: 'to call',
		baseEnglish: 'call',
		pastEnglish: 'called',
		group: 'godan',
		jlpt: 'N5'
	},
	{
		id: 'nomu',
		dictKanji: '飲む',
		dictKana: 'のむ',
		meaning: 'to drink',
		baseEnglish: 'drink',
		pastEnglish: 'drank',
		group: 'godan',
		jlpt: 'N5'
	},
	{
		id: 'yomu',
		dictKanji: '読む',
		dictKana: 'よむ',
		meaning: 'to read',
		baseEnglish: 'read',
		pastEnglish: 'read',
		group: 'godan',
		jlpt: 'N5'
	},
	{
		id: 'tsukuru',
		dictKanji: '作る',
		dictKana: 'つくる',
		meaning: 'to make',
		baseEnglish: 'make',
		pastEnglish: 'made',
		group: 'godan',
		jlpt: 'N5',
		specialNote: 'Ends in -uru (not -iru/-eru), so it is 100% Godan.'
	},
	{
		id: 'wakaru',
		dictKanji: '分かる',
		dictKana: 'わかる',
		meaning: 'to understand',
		baseEnglish: 'understand',
		pastEnglish: 'understood',
		group: 'godan',
		jlpt: 'N5',
		specialNote: 'Ends in -aru (not -iru/-eru), so it is 100% Godan.',
		skipForms: ['potential', 'volitional']
	},
	{
		id: 'toru',
		dictKanji: '取る',
		dictKana: 'とる',
		meaning: 'to take',
		baseEnglish: 'take',
		pastEnglish: 'took',
		group: 'godan',
		jlpt: 'N5',
		specialNote: 'Ends in -oru (not -iru/-eru), so it is 100% Godan.'
	},
	{
		id: 'aru',
		dictKanji: 'ある',
		dictKana: 'ある',
		meaning: 'to exist, have (inanimate)',
		baseEnglish: 'exist',
		pastEnglish: 'existed',
		group: 'godan',
		jlpt: 'N5',
		specialNote: 'Famous exception: plain negative is simply ない / なかった (NEVER あらない)!',
		skipForms: ['tai_form', 'potential', 'volitional']
	},

	// ── Sneaky Godan (-iru / -eru impostors!) ──
	{
		id: 'kaeru',
		dictKanji: '帰る',
		dictKana: 'かえる',
		meaning: 'to return home',
		baseEnglish: 'return home',
		pastEnglish: 'returned home',
		group: 'godan',
		jlpt: 'N5',
		isSneakyGodan: true,
		specialNote: 'Sneaky Godan! Ends in -eru, yet conjugates with る→り/ら/って: かえります, かえらない, かえった.'
	},
	{
		id: 'hairu',
		dictKanji: '入る',
		dictKana: 'はいる',
		meaning: 'to enter',
		baseEnglish: 'enter',
		pastEnglish: 'entered',
		group: 'godan',
		jlpt: 'N5',
		isSneakyGodan: true,
		specialNote: 'Sneaky Godan! Ends in -iru, yet conjugates as はいります, はいらない, はいった.'
	},
	{
		id: 'hashiru',
		dictKanji: '走る',
		dictKana: 'はしる',
		meaning: 'to run',
		baseEnglish: 'run',
		pastEnglish: 'ran',
		group: 'godan',
		jlpt: 'N5',
		isSneakyGodan: true,
		specialNote: 'Sneaky Godan! Ends in -iru, yet conjugates as はしります, はしらない, はしった.'
	},
	{
		id: 'shiru',
		dictKanji: '知る',
		dictKana: 'しる',
		meaning: 'to know, find out',
		baseEnglish: 'know',
		pastEnglish: 'found out',
		group: 'godan',
		jlpt: 'N5',
		isSneakyGodan: true,
		specialNote: 'Sneaky Godan! Conjugates as しります, しらない, しった, しって.',
		skipForms: ['potential', 'volitional']
	},
	{
		id: 'kiru-cut',
		dictKanji: '切る',
		dictKana: 'きる',
		meaning: 'to cut',
		baseEnglish: 'cut',
		pastEnglish: 'cut',
		group: 'godan',
		jlpt: 'N5',
		isSneakyGodan: true,
		specialNote: 'Sneaky Godan! きります / きらない / きった — contrast with Ichidan 着る (wear → きます).'
	},
	{
		id: 'shaberu',
		dictKanji: 'しゃべる',
		dictKana: 'しゃべる',
		meaning: 'to chat',
		baseEnglish: 'chat',
		pastEnglish: 'chatted',
		group: 'godan',
		jlpt: 'N4',
		isSneakyGodan: true,
		specialNote: 'Sneaky Godan! Ends in -eru, yet conjugates as しゃべります, しゃべらない, しゃべった.'
	},

	// ── Irregular (不規則動詞) ──
	{
		id: 'suru',
		dictKanji: 'する',
		dictKana: 'する',
		meaning: 'to do',
		baseEnglish: 'do',
		pastEnglish: 'did',
		group: 'irregular',
		jlpt: 'N5',
		specialNote: 'One of only 2 irregular verbs in Japanese! Potential is the special verb できる.'
	},
	{
		id: 'kuru',
		dictKanji: '来る',
		dictKana: 'くる',
		meaning: 'to come',
		baseEnglish: 'come',
		pastEnglish: 'came',
		group: 'irregular',
		jlpt: 'N5',
		specialNote: 'Irregular verb whose reading shifts across 3 sounds: くる (dict), き- (ます/て/た), こ- (ない/られる/よう).'
	},
	{
		id: 'benkyousuru',
		dictKanji: '勉強する',
		dictKana: 'べんきょうする',
		meaning: 'to study',
		baseEnglish: 'study',
		pastEnglish: 'studied',
		group: 'irregular',
		jlpt: 'N5',
		specialNote: 'Noun + する compound: conjugates identically to する (べんきょうします / べんきょうしない / べんきょうできる).'
	}
];

export function explainClassification(verb: VerbEntry): string {
	if (verb.group === 'irregular') {
		if (verb.dictKana.endsWith('する')) {
			return `${verb.dictKana} is Irregular (する verb) — one of only two irregular verb patterns in Japanese.`;
		}
		return `${verb.dictKana} (来る) is Irregular — one of only two irregular verb patterns in Japanese.`;
	}
	if (verb.group === 'ichidan') {
		return `${verb.dictKana} ends in -iru / -eru and drops る cleanly (${verb.dictKana.slice(0, -1)}ます) → Ichidan (る-verb).`;
	}
	const lastChar = verb.dictKana.slice(-1);
	if (lastChar !== 'る') {
		return `${verb.dictKana} ends in ${lastChar} (not る) → 100% guaranteed Godan (う-verb).`;
	}
	if (verb.isSneakyGodan) {
		return `Sneaky Godan trap! Even though ${verb.dictKana} ends in -iru / -eru, it is Godan (${verb.dictKana.slice(0, -1)}ります, not ${verb.dictKana.slice(0, -1)}ます).`;
	}
	return `${verb.dictKana} ends in -aru / -uru / -oru (not -iru / -eru) → 100% guaranteed Godan (う-verb).`;
}

export function conjugateVerb(verb: VerbEntry, form: VerbFormId): ConjugatedForm {
	const dictKana = verb.dictKana;
	const dictKanji = verb.dictKanji;

	const makeResult = (
		stemKana: string,
		endingKana: string,
		stemKanji: string,
		endingKanji: string,
		ruleStep: string,
		altAcceptedKana?: string[]
	): ConjugatedForm => {
		const kana = stemKana + endingKana;
		const kanji = stemKanji + endingKanji;
		return {
			form,
			kana,
			kanji,
			romaji: kanaToRomaji(kana),
			stemKana,
			endingKana,
			stemKanji,
			endingKanji,
			ruleStep,
			altAcceptedKana
		};
	};

	if (form === 'dict') {
		return makeResult(dictKana, '', dictKanji, '', 'Base dictionary form (plain non-past).');
	}

	// ── Irregular: する & 〜する compounds ──
	if (verb.group === 'irregular' && dictKana.endsWith('する')) {
		const pKana = dictKana.slice(0, -2);
		const pKanji = dictKanji.slice(0, -2);
		const map: Record<Exclude<VerbFormId, 'dict'>, [string, string, string]> = {
			polite_present: ['し', 'ます', 'Irregular する → します'],
			polite_neg: ['し', 'ません', 'Irregular する → しません'],
			polite_past: ['し', 'ました', 'Irregular する → しました'],
			polite_past_neg: ['し', 'ませんでした', 'Irregular する → しませんでした'],
			plain_neg: ['し', 'ない', 'Irregular する → しない'],
			plain_past: ['し', 'た', 'Irregular する → した'],
			plain_past_neg: ['し', 'なかった', 'Irregular する → しなかった'],
			te_form: ['し', 'て', 'Irregular する → して'],
			tai_form: ['し', 'たい', 'Irregular する → したい'],
			potential: ['', 'できる', 'Irregular する → できる ("can do")'],
			volitional: ['し', 'よう', 'Irregular する → しよう']
		};
		const [mid, end, rule] = map[form];
		return makeResult(pKana + mid, end, pKanji + mid, end, rule);
	}

	// ── Irregular: 来る (くる) ──
	if (verb.group === 'irregular' && dictKana === 'くる') {
		const map: Record<Exclude<VerbFormId, 'dict'>, [string, string, string, string]> = {
			polite_present: ['き', 'ます', '来', 'Irregular くる → きます (来ます)'],
			polite_neg: ['き', 'ません', '来', 'Irregular くる → きません (来ません)'],
			polite_past: ['き', 'ました', '来', 'Irregular くる → きました (来ました)'],
			polite_past_neg: ['き', 'ませんでした', '来', 'Irregular くる → きませんでした (来ませんでした)'],
			plain_neg: ['こ', 'ない', '来', 'Irregular くる → こない (来ない — vowel shifts く→こ!)'],
			plain_past: ['き', 'た', '来', 'Irregular くる → きた (来た)'],
			plain_past_neg: ['こ', 'なかった', '来', 'Irregular くる → こなかった (来なかった)'],
			te_form: ['き', 'て', '来', 'Irregular くる → きて (来て)'],
			tai_form: ['き', 'たい', '来', 'Irregular くる → きたい (来たい)'],
			potential: ['こ', 'られる', '来', 'Irregular くる → こられる (来られる)'],
			volitional: ['こ', 'よう', '来', 'Irregular くる → こよう (来よう)']
		};
		const [kStem, end, kjStem, rule] = map[form];
		const alts = form === 'potential' ? ['これる', '来れる'] : undefined;
		return makeResult(kStem, end, kjStem, end, rule, alts);
	}

	// ── Ichidan (る-verbs): drop final る ──
	if (verb.group === 'ichidan') {
		const stemKana = dictKana.slice(0, -1);
		const stemKanji = dictKanji.slice(0, -1);
		const map: Record<Exclude<VerbFormId, 'dict'>, [string, string]> = {
			polite_present: ['ます', `Ichidan: drop る (${stemKana}) + ます`],
			polite_neg: ['ません', `Ichidan: drop る (${stemKana}) + ません`],
			polite_past: ['ました', `Ichidan: drop る (${stemKana}) + ました`],
			polite_past_neg: ['ませんでした', `Ichidan: drop る (${stemKana}) + ませんでした`],
			plain_neg: ['ない', `Ichidan: drop る (${stemKana}) + ない`],
			plain_past: ['た', `Ichidan: drop る (${stemKana}) + た`],
			plain_past_neg: ['なかった', `Ichidan: drop る (${stemKana}) + なかった`],
			te_form: ['て', `Ichidan: drop る (${stemKana}) + て`],
			tai_form: ['たい', `Ichidan: drop る (${stemKana}) + たい`],
			potential: ['られる', `Ichidan: drop る (${stemKana}) + られる`],
			volitional: ['よう', `Ichidan: drop る (${stemKana}) + よう`]
		};
		const [end, rule] = map[form];
		const alts = form === 'potential' ? [`${stemKana}れる`, `${stemKanji}れる`] : undefined;
		return makeResult(stemKana, end, stemKanji, end, rule, alts);
	}

	// ── Godan (う-verbs) ──
	const lastChar = dictKana.slice(-1);
	const baseKana = dictKana.slice(0, -1);
	const baseKanji = dictKanji.slice(0, -1);
	const row = GODAN_MAP.get(lastChar)!;

	// Special exception: ある plain negative / plain past negative
	if (verb.id === 'aru') {
		if (form === 'plain_neg') {
			return makeResult('', 'ない', '', 'ない', 'Exception: ある plain negative is simply ない (never あらない).');
		}
		if (form === 'plain_past_neg') {
			return makeResult('', 'なかった', '', 'なかった', 'Exception: ある plain past negative is なかった (from ない).');
		}
	}

	// Special exception: 行く (いく) te-form & plain past
	if (verb.id === 'iku') {
		if (form === 'te_form') {
			return makeResult(
				baseKana,
				'って',
				baseKanji,
				'って',
				'Famous exception: 行く becomes 行って (いって), NOT いいて!'
			);
		}
		if (form === 'plain_past') {
			return makeResult(
				baseKana,
				'った',
				baseKanji,
				'った',
				'Famous exception: 行く becomes 行った (いった), NOT いいた!'
			);
		}
	}

	switch (form) {
		case 'polite_present':
			return makeResult(
				baseKana + row.iRow,
				'ます',
				baseKanji + row.iRow,
				'ます',
				`Godan (${lastChar}): shift ${lastChar} → ${row.iRow} + ます`
			);
		case 'polite_neg':
			return makeResult(
				baseKana + row.iRow,
				'ません',
				baseKanji + row.iRow,
				'ません',
				`Godan (${lastChar}): shift ${lastChar} → ${row.iRow} + ません`
			);
		case 'polite_past':
			return makeResult(
				baseKana + row.iRow,
				'ました',
				baseKanji + row.iRow,
				'ました',
				`Godan (${lastChar}): shift ${lastChar} → ${row.iRow} + ました`
			);
		case 'polite_past_neg':
			return makeResult(
				baseKana + row.iRow,
				'ませんでした',
				baseKanji + row.iRow,
				'ませんでした',
				`Godan (${lastChar}): shift ${lastChar} → ${row.iRow} + ませんでした`
			);
		case 'plain_neg':
			return makeResult(
				baseKana + row.aRow,
				'ない',
				baseKanji + row.aRow,
				'ない',
				lastChar === 'う'
					? `Godan (う): shift う → わ (never あ!) + ない`
					: `Godan (${lastChar}): shift ${lastChar} → ${row.aRow} + ない`
			);
		case 'plain_past':
			return makeResult(
				baseKana,
				row.taEnding,
				baseKanji,
				row.taEnding,
				`Godan (${lastChar}): ${lastChar} → ${row.taEnding}`
			);
		case 'plain_past_neg':
			return makeResult(
				baseKana + row.aRow,
				'なかった',
				baseKanji + row.aRow,
				'なかった',
				lastChar === 'う'
					? `Godan (う): う → わ + なかった (from わない)`
					: `Godan (${lastChar}): ${lastChar} → ${row.aRow} + なかった (from ${row.aRow}ない)`
			);
		case 'te_form':
			return makeResult(
				baseKana,
				row.teEnding,
				baseKanji,
				row.teEnding,
				`Godan (${lastChar}): ${lastChar} → ${row.teEnding}`
			);
		case 'tai_form':
			return makeResult(
				baseKana + row.iRow,
				'たい',
				baseKanji + row.iRow,
				'たい',
				`Godan (${lastChar}): shift ${lastChar} → ${row.iRow} (ます-stem) + たい`
			);
		case 'potential':
			return makeResult(
				baseKana + row.eRow,
				'る',
				baseKanji + row.eRow,
				'る',
				`Godan (${lastChar}): shift ${lastChar} → ${row.eRow} + る`
			);
		case 'volitional':
			return makeResult(
				baseKana + row.oRow,
				'う',
				baseKanji + row.oRow,
				'う',
				`Godan (${lastChar}): shift ${lastChar} → ${row.oRow} + う`
			);
	}
}

export function getAllConjugations(verb: VerbEntry): Record<VerbFormId, ConjugatedForm> {
	const out = {} as Record<VerbFormId, ConjugatedForm>;
	for (const f of VERB_FORMS) {
		out[f.id] = conjugateVerb(verb, f.id);
	}
	return out;
}

function normalizeAnswer(raw: string): string {
	return raw
		.replace(/([\u3040-\u30ff])n$/i, '$1ん')
		.trim()
		.toLowerCase()
		.replace(/[。．.！!？?〜～~\s　]/g, '');
}

function romajiVariants(romaji: string): string[] {
	const base = normalizeAnswer(romaji);
	const out = new Set<string>([base]);
	out.add(base.replace(/shi/g, 'si'));
	out.add(base.replace(/chi/g, 'ti'));
	out.add(base.replace(/tsu/g, 'tu'));
	out.add(base.replace(/fu/g, 'hu'));
	out.add(base.replace(/ji/g, 'zi'));
	out.add(base.replace(/zu/g, 'du'));
	out.add(base.replace(/ou/g, 'oo'));
	out.add(base.replace(/oo/g, 'ou'));
	return [...out];
}

export function checkConjugationAnswer(
	userInput: string,
	target: ConjugatedForm
): boolean {
	const clean = normalizeAnswer(userInput);
	if (!clean) return false;

	const validStrings = new Set<string>([
		normalizeAnswer(target.kana),
		normalizeAnswer(target.kanji),
		...romajiVariants(target.romaji)
	]);

	if (target.altAcceptedKana) {
		for (const alt of target.altAcceptedKana) {
			validStrings.add(normalizeAnswer(alt));
			for (const r of romajiVariants(kanaToRomaji(alt))) {
				validStrings.add(r);
			}
		}
	}

	// Allow polite です after 〜たい (e.g. たべたいです)
	if (target.form === 'tai_form') {
		validStrings.add(normalizeAnswer(`${target.kana}です`));
		validStrings.add(normalizeAnswer(`${target.kanji}です`));
		for (const r of romajiVariants(`${target.romaji}desu`)) {
			validStrings.add(r);
		}
	}

	return validStrings.has(clean);
}

/**
 * Builds pedagogically realistic wrong choices targeting the exact mistakes learners make
 * (confusing Godan vs Ichidan, forgetting う→わ, 行く→行って, wrong て/た group, wrong tense ending).
 */
export function generateConjugationDistractors(
	verb: VerbEntry,
	form: VerbFormId,
	useKanji: boolean
): string[] {
	const target = conjugateVerb(verb, form);
	const correctStr = useKanji ? target.kanji : target.kana;
	const stem = useKanji ? verb.dictKanji.slice(0, -1) : verb.dictKana.slice(0, -1);
	const fullDict = useKanji ? verb.dictKanji : verb.dictKana;
	const lastChar = verb.dictKana.slice(-1);
	const row = GODAN_MAP.get(lastChar);

	const candidates: string[] = [];

	const add = (s: string) => {
		if (s && s !== correctStr && !candidates.includes(s)) {
			candidates.push(s);
		}
	};

	if (verb.group === 'godan' && row) {
		if (form === 'polite_present') {
			add(`${stem}ます`); // Treating Godan as Ichidan!
			add(`${fullDict}ます`);
			add(`${stem}${row.aRow}ます`);
			add(`${stem}${row.eRow}ます`);
		} else if (form === 'polite_neg') {
			add(`${stem}ません`);
			add(`${stem}${row.iRow}ます`);
			add(`${stem}${row.aRow}ません`);
			add(`${stem}${row.iRow}ませんでした`);
		} else if (form === 'polite_past') {
			add(`${stem}ました`);
			add(`${stem}${row.iRow}ます`);
			add(`${stem}${row.iRow}ませんでした`);
			add(`${stem}${row.aRow}ました`);
		} else if (form === 'polite_past_neg') {
			add(`${stem}${row.iRow}ません`);
			add(`${stem}${row.iRow}ました`);
			add(`${stem}ませんでした`);
			add(`${stem}${row.aRow}なかったです`);
		} else if (form === 'plain_neg') {
			if (verb.id === 'aru') {
				add('あらない');
				add('あない');
				add('ありません');
			} else if (lastChar === 'う') {
				add(`${stem}あない`); // Classic う→あ mistake!
				add(`${stem}いない`);
				add(`${stem}ない`);
			} else {
				add(`${stem}ない`); // Treating Godan as Ichidan!
				add(`${stem}${row.iRow}ない`);
				add(`${fullDict}ない`);
			}
		} else if (form === 'plain_past') {
			if (verb.id === 'iku') {
				add(`${stem}いた`); // Classic 行く mistake!
				add(`${stem}んだ`);
				add(`${stem}した`);
			} else {
				add(`${stem}た`); // Treating Godan as Ichidan!
				add(`${stem}った`);
				add(`${stem}んだ`);
				add(`${stem}いた`);
				add(`${stem}した`);
			}
		} else if (form === 'plain_past_neg') {
			if (verb.id === 'aru') {
				add('あらなかった');
				add('あなかった');
				add('ないでした');
			} else {
				add(`${stem}なかった`);
				add(`${stem}${row.iRow}なかった`);
				add(`${stem}${row.aRow}ない`);
				add(`${stem}${row.aRow}た`);
			}
		} else if (form === 'te_form') {
			if (verb.id === 'iku') {
				add(`${stem}いて`); // Classic 行く mistake!
				add(`${stem}んで`);
				add(`${stem}して`);
			} else {
				add(`${stem}て`);
				add(`${stem}って`);
				add(`${stem}んで`);
				add(`${stem}いて`);
				add(`${stem}して`);
			}
		} else if (form === 'tai_form') {
			add(`${stem}たい`);
			add(`${fullDict}たい`);
			add(`${stem}${row.aRow}たい`);
			add(`${stem}${row.eRow}たい`);
		} else if (form === 'potential') {
			add(`${stem}られる`); // Treating Godan as Ichidan!
			add(`${stem}${row.iRow}る`);
			add(`${stem}${row.aRow}れる`);
			add(`${fullDict}れる`);
		} else if (form === 'volitional') {
			add(`${stem}よう`); // Treating Godan as Ichidan!
			add(`${stem}${row.aRow}う`);
			add(`${stem}${row.iRow}う`);
			add(`${fullDict}う`);
		}
	} else if (verb.group === 'ichidan') {
		if (form === 'polite_present') {
			add(`${stem}ります`); // Treating Ichidan as Godan!
			add(`${fullDict}ます`);
			add(`${stem}ました`);
		} else if (form === 'polite_neg') {
			add(`${stem}りません`);
			add(`${stem}ます`);
			add(`${stem}ませんでした`);
		} else if (form === 'polite_past') {
			add(`${stem}りました`);
			add(`${stem}ます`);
			add(`${stem}ませんでした`);
		} else if (form === 'polite_past_neg') {
			add(`${stem}ません`);
			add(`${stem}ました`);
			add(`${stem}りませんでした`);
		} else if (form === 'plain_neg') {
			add(`${stem}らない`); // Treating Ichidan as Godan!
			add(`${fullDict}ない`);
			add(`${stem}りない`);
		} else if (form === 'plain_past') {
			add(`${stem}った`); // Treating Ichidan as Godan!
			add(`${stem}んだ`);
			add(`${stem}て`);
		} else if (form === 'plain_past_neg') {
			add(`${stem}らなかった`);
			add(`${stem}ない`);
			add(`${stem}た`);
		} else if (form === 'te_form') {
			add(`${stem}って`); // Treating Ichidan as Godan!
			add(`${stem}んで`);
			add(`${stem}た`);
		} else if (form === 'tai_form') {
			add(`${stem}りたい`);
			add(`${fullDict}たい`);
			add(`${stem}ましょう`);
		} else if (form === 'potential') {
			add(`${stem}れる`); // Wait: colloquial ら抜き — avoid as distractor since we accept it!
			add(`${stem}るる`);
			add(`${stem}りる`);
			add(`${stem}らる`);
		} else if (form === 'volitional') {
			add(`${stem}ろう`); // Treating Ichidan as Godan!
			add(`${fullDict}よう`);
			add(`${stem}おう`);
		}
		// Remove colloquial ら抜き from distractors for Ichidan potential
		if (form === 'potential') {
			const idx = candidates.indexOf(`${stem}れる`);
			if (idx >= 0) candidates.splice(idx, 1);
		}
	} else {
		// Irregular (する / 来る / 勉強する)
		const isSuru = verb.dictKana.endsWith('する');
		const p = isSuru ? (useKanji ? verb.dictKanji.slice(0, -2) : verb.dictKana.slice(0, -2)) : '';
		if (isSuru) {
			const byForm: Partial<Record<VerbFormId, string[]>> = {
				polite_present: [`${p}すます`, `${p}すります`, `${p}しました`],
				polite_neg: [`${p}すません`, `${p}します`, `${p}しませんでした`],
				polite_past: [`${p}すました`, `${p}します`, `${p}しませんでした`],
				polite_past_neg: [`${p}しません`, `${p}しました`, `${p}すませんでした`],
				plain_neg: [`${p}すない`, `${p}さない`, `${p}しらない`],
				plain_past: [`${p}すった`, `${p}すた`, `${p}して`],
				plain_past_neg: [`${p}すなかった`, `${p}さなかった`, `${p}しない`],
				te_form: [`${p}すって`, `${p}すて`, `${p}した`],
				tai_form: [`${p}すたい`, `${p}しりたい`, `${p}しよう`],
				potential: [`${p}しられる`, `${p}すれる`, `${p}せる`],
				volitional: [`${p}すよう`, `${p}しろう`, `${p}そう`]
			};
			for (const c of byForm[form] ?? []) add(c);
		} else {
			const byForm: Partial<Record<VerbFormId, string[]>> = useKanji
				? {
						polite_present: ['来ります', '来れます', '来ました'],
						polite_neg: ['来りません', '来ます', '来ませんでした'],
						polite_past: ['来りました', '来ます', '来ませんでした'],
						polite_past_neg: ['来ません', '来ました', '来りませんでした'],
						plain_neg: ['来らない', '来りない', '来ません'],
						plain_past: ['来った', '来て', '来ない'],
						plain_past_neg: ['来らなかった', '来ない', '来た'],
						te_form: ['来って', '来た', '来ます'],
						tai_form: ['来りたい', '来よう', '来ます'],
						potential: ['来える', '来りる', '来せる'],
						volitional: ['来ろう', '来たい', '来ます']
					}
				: {
						polite_present: ['くります', 'こます', 'きました'],
						polite_neg: ['くりません', 'こません', 'きませんでした'],
						polite_past: ['くりました', 'こました', 'きませんでした'],
						polite_past_neg: ['きません', 'きました', 'こませんでした'],
						plain_neg: ['きない', 'くらない', 'くない'],
						plain_past: ['くった', 'こた', 'きて'],
						plain_past_neg: ['きなかった', 'くらなかった', 'こない'],
						te_form: ['くって', 'こて', 'きた'],
						tai_form: ['こたい', 'くりたい', 'こよう'],
						potential: ['きられる', 'くれる', 'くられる'],
						volitional: ['きよう', 'くよう', 'くろう']
					};
			for (const c of byForm[form] ?? []) add(c);
		}
	}

	// Ensure at least 3 distractors using other forms of the same verb
	for (const otherForm of DRILLABLE_FORMS) {
		if (candidates.length >= 3) break;
		if (otherForm === form) continue;
		const alt = conjugateVerb(verb, otherForm);
		add(useKanji ? alt.kanji : alt.kana);
	}

	return candidates.slice(0, 3);
}
