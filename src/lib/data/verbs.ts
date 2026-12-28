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

type GodanTuple = [string, string, string, string, string, string, string, string, string, string, string?];

export const GODAN_ROW_TABLE: GodanRowInfo[] = (
	[
		['う', 'わ', 'い', 'え', 'お', 'って', 'った', 'かう', '買う', 'buy', 'a-stem shifts to わ (not あ): かわない'],
		['く', 'か', 'き', 'け', 'こ', 'いて', 'いた', 'かく', '書く', 'write', 'Exception: 行く → 行って / 行った'],
		['ぐ', 'が', 'ぎ', 'げ', 'ご', 'いで', 'いだ', 'およぐ', '泳ぐ', 'swim', 'Voiced ぐ keeps dakuten: いで / いだ'],
		['す', 'さ', 'し', 'せ', 'そ', 'して', 'した', 'はなす', '話す', 'speak'],
		['つ', 'た', 'ち', 'て', 'と', 'って', 'った', 'まつ', '待つ', 'wait'],
		['ぬ', 'な', 'に', 'ね', 'の', 'んで', 'んだ', 'しぬ', '死ぬ', 'die', '死ぬ is the only modern ぬ verb'],
		['ぶ', 'ば', 'び', 'べ', 'ぼ', 'んで', 'んだ', 'あそぶ', '遊ぶ', 'play'],
		['む', 'ま', 'み', 'め', 'も', 'んで', 'んだ', 'のむ', '飲む', 'drink'],
		['る', 'ら', 'り', 'れ', 'ろ', 'って', 'った', 'かえる', '帰る', 'return home', 'All -aru/-uru/-oru + sneaky -iru/-eru traps']
	] as GodanTuple[]
).map(([dict, aRow, iRow, eRow, oRow, teEnding, taEnding, exampleKana, exampleKanji, exampleMeaning, note]) => ({
	dict, aRow, iRow, eRow, oRow, teEnding, taEnding, exampleKana, exampleKanji, exampleMeaning,
	...(note ? { note } : {})
}));

const GODAN_MAP = new Map<string, GodanRowInfo>(GODAN_ROW_TABLE.map((r) => [r.dict, r]));

type FormTuple = [
	VerbFormId, string, string, string,
	VerbFormMeta['tier'], VerbFormMeta['register'], VerbFormMeta['tense'], VerbFormMeta['polarity'],
	(v: VerbEntry) => string, string, string, string
];

export const VERB_FORMS: VerbFormMeta[] = (
	[
		['dict', 'Plain Non-Past (Dictionary)', 'Dictionary', '辞書形', 'core-plain', 'plain', 'non-past', 'affirmative',
			(v) => `${v.baseEnglish} / will ${v.baseEnglish} (plain)`, 'Base u-row dictionary form', 'Base -iru / -eru dictionary form', 'する / くる'],
		['polite_present', 'Polite Non-Past (〜ます)', '〜ます', '丁寧・現在', 'core-polite', 'polite', 'non-past', 'affirmative',
			(v) => `${v.baseEnglish} / will ${v.baseEnglish} (polite)`, 'Shift final u-kana → i-row + ます', 'Drop る + ます', 'する → します · くる → きます'],
		['polite_neg', 'Polite Negative (〜ません)', '〜ません', '丁寧・否定', 'core-polite', 'polite', 'non-past', 'negative',
			(v) => `do not ${v.baseEnglish} (polite)`, 'Shift final u-kana → i-row + ません', 'Drop る + ません', 'する → しません · くる → きません'],
		['polite_past', 'Polite Past (〜ました)', '〜ました', '丁寧・過去', 'core-polite', 'polite', 'past', 'affirmative',
			(v) => `${v.pastEnglish} (polite)`, 'Shift final u-kana → i-row + ました', 'Drop る + ました', 'する → しました · くる → きました'],
		['polite_past_neg', 'Polite Past Negative (〜ませんでした)', '〜ませんでした', '丁寧・過去否定', 'core-polite', 'polite', 'past', 'negative',
			(v) => `did not ${v.baseEnglish} (polite)`, 'Shift final u-kana → i-row + ませんでした', 'Drop る + ませんでした', 'する → しませんでした · くる → きませんでした'],
		['plain_neg', 'Plain Negative (〜ない)', '〜ない', 'ない形', 'core-plain', 'plain', 'non-past', 'negative',
			(v) => `do not ${v.baseEnglish} (plain)`, 'Shift u → a-row + ない (う→わ; ある→ない)', 'Drop る + ない', 'する → しない · くる → こない'],
		['plain_past', 'Plain Past (〜た / 〜だ)', '〜た', 'た形', 'core-plain', 'plain', 'past', 'affirmative',
			(v) => `${v.pastEnglish} (plain)`, 'う/つ/る→った · む/ぶ/ぬ→んだ · く→いた (行く→行った) · ぐ→いだ · す→した', 'Drop る + た', 'する → した · くる → きた'],
		['plain_past_neg', 'Plain Past Negative (〜なかった)', '〜なかった', '普通・過去否定', 'core-plain', 'plain', 'past', 'negative',
			(v) => `did not ${v.baseEnglish} (plain)`, 'Take plain 〜ない, drop い + かった', 'Drop る + なかった', 'する → しなかった · くる → こなかった'],
		['te_form', 'て-Form (〜て / 〜で)', '〜て', 'て形', 'essential', 'form', 'form', 'neutral',
			(v) => `${v.baseEnglish} and… / please ${v.baseEnglish}`, 'う/つ/る→って · む/ぶ/ぬ→んで · く→いて (行く→行って) · ぐ→いで · す→して', 'Drop る + て', 'する → して · くる → きて'],
		['tai_form', 'Desire (〜たい)', '〜たい', 'たい形', 'essential', 'form', 'form', 'affirmative',
			(v) => `want to ${v.baseEnglish}`, 'Shift u → i-row (ます-stem) + たい', 'Drop る + たい', 'する → したい · くる → きたい'],
		['potential', 'Potential ("Can Do")', 'Can do', '可能形', 'essential', 'form', 'form', 'affirmative',
			(v) => `can ${v.baseEnglish}`, 'Shift final u-kana → e-row + る', 'Drop る + られる', 'する → できる · くる → こられる'],
		['volitional', 'Volitional ("Let’s")', '〜よう / 〜おう', '意向形', 'essential', 'form', 'form', 'affirmative',
			(v) => `let's ${v.baseEnglish} (plain)`, 'Shift final u-kana → o-row + う', 'Drop る + よう', 'する → しよう · くる → こよう']
	] as FormTuple[]
).map(([id, label, shortLabel, jpLabel, tier, register, tense, polarity, englishCue, godanRule, ichidanRule, irregularRule]) => ({
	id, label, shortLabel, jpLabel, tier, register, tense, polarity, englishCue, godanRule, ichidanRule, irregularRule
}));

export const VERB_FORM_MAP = new Map<VerbFormId, VerbFormMeta>(VERB_FORMS.map((f) => [f.id, f]));

export const CORE_POLITE_FORMS: VerbFormId[] = ['polite_present', 'polite_neg', 'polite_past', 'polite_past_neg'];
export const CORE_PLAIN_FORMS: VerbFormId[] = ['plain_neg', 'plain_past', 'plain_past_neg'];
export const ALL_TENSE_FORMS: VerbFormId[] = [...CORE_POLITE_FORMS, ...CORE_PLAIN_FORMS];
export const ESSENTIAL_EXTRA_FORMS: VerbFormId[] = ['te_form', 'tai_form', 'potential', 'volitional'];
export const DRILLABLE_FORMS: VerbFormId[] = [...ALL_TENSE_FORMS, ...ESSENTIAL_EXTRA_FORMS];

type VerbOpts = { jlpt?: 'N4'; sneaky?: true; note?: string; skip?: VerbFormId[] };
type VerbRow = [string, string, string, string, string, string, VerbOpts?];

const mkVerbs = (group: VerbGroup, rows: VerbRow[]): VerbEntry[] =>
	rows.map(([id, dictKanji, dictKana, meaning, baseEnglish, pastEnglish, o]) => ({
		id, dictKanji, dictKana, meaning, baseEnglish, pastEnglish, group,
		jlpt: o?.jlpt ?? 'N5',
		...(o?.sneaky ? { isSneakyGodan: true } : {}),
		...(o?.note ? { specialNote: o.note } : {}),
		...(o?.skip ? { skipForms: o.skip } : {})
	}));

export const VERB_LIST: VerbEntry[] = [
	...mkVerbs('ichidan', [
		['taberu', '食べる', 'たべる', 'to eat', 'eat', 'ate'],
		['miru', '見る', 'みる', 'to see, watch', 'see', 'saw'],
		['okiru', '起きる', 'おきる', 'to wake up', 'wake up', 'woke up'],
		['neru', '寝る', 'ねる', 'to sleep', 'sleep', 'slept'],
		['deru', '出る', 'でる', 'to leave, exit', 'leave', 'left'],
		['akeru', '開ける', 'あける', 'to open', 'open', 'opened'],
		['shimeru', '閉める', 'しめる', 'to close', 'close', 'closed'],
		['oshieru', '教える', 'おしえる', 'to teach, tell', 'teach', 'taught'],
		['kariru', '借りる', 'かりる', 'to borrow', 'borrow', 'borrowed'],
		['kiru-wear', '着る', 'きる', 'to wear (upper body)', 'wear', 'wore', { note: 'Ichidan きる (wear → きます) vs sneaky Godan 切る きる (cut → きります)!' }],
		['oboeru', '覚える', 'おぼえる', 'to memorize, remember', 'memorize', 'memorized'],
		['wasureru', '忘れる', 'わすれる', 'to forget', 'forget', 'forgot', { skip: ['volitional'] }],
		['iru-exist', 'いる', 'いる', 'to exist, be (animate)', 'be there', 'was there', { note: 'Animate existence verb — Ichidan (います / いない / いた). Do not confuse with 要る (to need, Godan).' }]
	]),
	...mkVerbs('godan', [
		['kau', '買う', 'かう', 'to buy', 'buy', 'bought', { note: 'Final う shifts to わ (not あ) before ない: かわない.' }],
		['au', '会う', 'あう', 'to meet', 'meet', 'met', { note: 'Final う shifts to わ before ない: あわない.' }],
		['tsukau', '使う', 'つかう', 'to use', 'use', 'used', { note: 'Final う shifts to わ before ない: つかわない.' }],
		['iku', '行く', 'いく', 'to go', 'go', 'went', { note: 'Famous exception: て/た form is 行って (いって) / 行った (いった), NEVER いいて/いいた!' }],
		['kaku', '書く', 'かく', 'to write', 'write', 'wrote'],
		['kiku', '聞く', 'きく', 'to listen, ask', 'listen', 'listened'],
		['oyogu', '泳ぐ', 'およぐ', 'to swim', 'swim', 'swam', { note: 'Voiced ぐ becomes いで / いだ (およいで / およいだ).' }],
		['isogu', '急ぐ', 'いそぐ', 'to hurry', 'hurry', 'hurried', { jlpt: 'N4', note: 'Voiced ぐ becomes いで / いだ (いそいで / いそいだ).' }],
		['hanasu', '話す', 'はなす', 'to speak, talk', 'speak', 'spoke'],
		['kesu', '消す', 'けす', 'to turn off, erase', 'turn off', 'turned off'],
		['matsu', '待つ', 'まつ', 'to wait', 'wait', 'waited'],
		['tatsu', '立つ', 'たつ', 'to stand', 'stand', 'stood'],
		['shinu', '死ぬ', 'しぬ', 'to die', 'die', 'died', { note: 'The ONLY modern Japanese verb ending in ぬ (しんで / しんだ).', skip: ['tai_form', 'volitional'] }],
		['asobu', '遊ぶ', 'あそぶ', 'to play, hang out', 'play', 'played'],
		['yobu', '呼ぶ', 'よぶ', 'to call', 'call', 'called'],
		['nomu', '飲む', 'のむ', 'to drink', 'drink', 'drank'],
		['yomu', '読む', 'よむ', 'to read', 'read', 'read'],
		['tsukuru', '作る', 'つくる', 'to make', 'make', 'made', { note: 'Ends in -uru (not -iru/-eru), so it is 100% Godan.' }],
		['wakaru', '分かる', 'わかる', 'to understand', 'understand', 'understood', { note: 'Ends in -aru (not -iru/-eru), so it is 100% Godan.', skip: ['potential', 'volitional'] }],
		['toru', '取る', 'とる', 'to take', 'take', 'took', { note: 'Ends in -oru (not -iru/-eru), so it is 100% Godan.' }],
		['aru', 'ある', 'ある', 'to exist, have (inanimate)', 'exist', 'existed', { note: 'Famous exception: plain negative is simply ない / なかった (NEVER あらない)!', skip: ['tai_form', 'potential', 'volitional'] }],
		['kaeru', '帰る', 'かえる', 'to return home', 'return home', 'returned home', { sneaky: true, note: 'Sneaky Godan! Ends in -eru, yet conjugates with る→り/ら/って: かえります, かえらない, かえった.' }],
		['hairu', '入る', 'はいる', 'to enter', 'enter', 'entered', { sneaky: true, note: 'Sneaky Godan! Ends in -iru, yet conjugates as はいります, はいらない, はいった.' }],
		['hashiru', '走る', 'はしる', 'to run', 'run', 'ran', { sneaky: true, note: 'Sneaky Godan! Ends in -iru, yet conjugates as はしります, はしらない, はしった.' }],
		['shiru', '知る', 'しる', 'to know, find out', 'know', 'found out', { sneaky: true, note: 'Sneaky Godan! Conjugates as しります, しらない, しった, しって.', skip: ['potential', 'volitional'] }],
		['kiru-cut', '切る', 'きる', 'to cut', 'cut', 'cut', { sneaky: true, note: 'Sneaky Godan! きります / きらない / きった — contrast with Ichidan 着る (wear → きます).' }],
		['shaberu', 'しゃべる', 'しゃべる', 'to chat', 'chat', 'chatted', { jlpt: 'N4', sneaky: true, note: 'Sneaky Godan! Ends in -eru, yet conjugates as しゃべります, しゃべらない, しゃべった.' }]
	]),
	...mkVerbs('irregular', [
		['suru', 'する', 'する', 'to do', 'do', 'did', { note: 'One of only 2 irregular verbs in Japanese! Potential is the special verb できる.' }],
		['kuru', '来る', 'くる', 'to come', 'come', 'came', { note: 'Irregular verb whose reading shifts across 3 sounds: くる (dict), き- (ます/て/た), こ- (ない/られる/よう).' }],
		['benkyousuru', '勉強する', 'べんきょうする', 'to study', 'study', 'studied', { note: 'Noun + する compound: conjugates identically to する (べんきょうします / べんきょうしない / べんきょうできる).' }]
	])
];

export function explainClassification(verb: VerbEntry): string {
	if (verb.group === 'irregular') {
		return verb.dictKana.endsWith('する')
			? `${verb.dictKana} is Irregular (する verb) — one of only two irregular verb patterns in Japanese.`
			: `${verb.dictKana} (来る) is Irregular — one of only two irregular verb patterns in Japanese.`;
	}
	if (verb.group === 'ichidan') {
		return `${verb.dictKana} ends in -iru / -eru and drops る cleanly (${verb.dictKana.slice(0, -1)}ます) → Ichidan (る-verb).`;
	}
	const lastChar = verb.dictKana.slice(-1);
	if (lastChar !== 'る') return `${verb.dictKana} ends in ${lastChar} (not る) → 100% guaranteed Godan (う-verb).`;
	if (verb.isSneakyGodan) {
		return `Sneaky Godan trap! Even though ${verb.dictKana} ends in -iru / -eru, it is Godan (${verb.dictKana.slice(0, -1)}ります, not ${verb.dictKana.slice(0, -1)}ます).`;
	}
	return `${verb.dictKana} ends in -aru / -uru / -oru (not -iru / -eru) → 100% guaranteed Godan (う-verb).`;
}

const ICHIDAN_END: Record<Exclude<VerbFormId, 'dict'>, string> = {
	polite_present: 'ます', polite_neg: 'ません', polite_past: 'ました', polite_past_neg: 'ませんでした',
	plain_neg: 'ない', plain_past: 'た', plain_past_neg: 'なかった',
	te_form: 'て', tai_form: 'たい', potential: 'られる', volitional: 'よう'
};

const KURU_STEM: Record<Exclude<VerbFormId, 'dict'>, string> = {
	polite_present: 'き', polite_neg: 'き', polite_past: 'き', polite_past_neg: 'き',
	plain_neg: 'こ', plain_past: 'き', plain_past_neg: 'こ',
	te_form: 'き', tai_form: 'き', potential: 'こ', volitional: 'こ'
};

export function conjugateVerb(verb: VerbEntry, form: VerbFormId): ConjugatedForm {
	const { dictKana, dictKanji } = verb;
	const mk = (
		stemKana: string, endingKana: string, stemKanji: string, endingKanji: string,
		ruleStep: string, altAcceptedKana?: string[]
	): ConjugatedForm => {
		const kana = stemKana + endingKana;
		return {
			form, kana, kanji: stemKanji + endingKanji, romaji: kanaToRomaji(kana),
			stemKana, endingKana, stemKanji, endingKanji, ruleStep, altAcceptedKana
		};
	};

	if (form === 'dict') return mk(dictKana, '', dictKanji, '', 'Base dictionary form (plain non-past).');

	if (verb.group === 'irregular' && dictKana.endsWith('する')) {
		const pKana = dictKana.slice(0, -2);
		const pKanji = dictKanji.slice(0, -2);
		if (form === 'potential') return mk(pKana, 'できる', pKanji, 'できる', 'Irregular する → できる ("can do")');
		const end = ICHIDAN_END[form];
		return mk(pKana + 'し', end, pKanji + 'し', end, `Irregular する → し${end}`);
	}

	if (verb.group === 'irregular' && dictKana === 'くる') {
		const kStem = KURU_STEM[form];
		const end = ICHIDAN_END[form];
		const extra = form === 'plain_neg' ? ' — vowel shifts く→こ!' : '';
		return mk(
			kStem, end, '来', end,
			`Irregular くる → ${kStem}${end} (来${end}${extra})`,
			form === 'potential' ? ['これる', '来れる'] : undefined
		);
	}

	const baseKana = dictKana.slice(0, -1);
	const baseKanji = dictKanji.slice(0, -1);

	if (verb.group === 'ichidan') {
		const end = ICHIDAN_END[form];
		return mk(
			baseKana, end, baseKanji, end,
			`Ichidan: drop る (${baseKana}) + ${end}`,
			form === 'potential' ? [`${baseKana}れる`, `${baseKanji}れる`] : undefined
		);
	}

	const last = dictKana.slice(-1);
	const row = GODAN_MAP.get(last)!;

	if (verb.id === 'aru') {
		if (form === 'plain_neg') return mk('', 'ない', '', 'ない', 'Exception: ある plain negative is simply ない (never あらない).');
		if (form === 'plain_past_neg') return mk('', 'なかった', '', 'なかった', 'Exception: ある plain past negative is なかった (from ない).');
	}
	if (verb.id === 'iku') {
		if (form === 'te_form') return mk(baseKana, 'って', baseKanji, 'って', 'Famous exception: 行く becomes 行って (いって), NOT いいて!');
		if (form === 'plain_past') return mk(baseKana, 'った', baseKanji, 'った', 'Famous exception: 行く becomes 行った (いった), NOT いいた!');
	}

	if (form === 'polite_present' || form === 'polite_neg' || form === 'polite_past' || form === 'polite_past_neg') {
		const end = ICHIDAN_END[form];
		return mk(baseKana + row.iRow, end, baseKanji + row.iRow, end, `Godan (${last}): shift ${last} → ${row.iRow} + ${end}`);
	}
	if (form === 'tai_form') {
		return mk(baseKana + row.iRow, 'たい', baseKanji + row.iRow, 'たい', `Godan (${last}): shift ${last} → ${row.iRow} (ます-stem) + たい`);
	}
	if (form === 'plain_neg') {
		return mk(
			baseKana + row.aRow, 'ない', baseKanji + row.aRow, 'ない',
			last === 'う' ? 'Godan (う): shift う → わ (never あ!) + ない' : `Godan (${last}): shift ${last} → ${row.aRow} + ない`
		);
	}
	if (form === 'plain_past_neg') {
		return mk(
			baseKana + row.aRow, 'なかった', baseKanji + row.aRow, 'なかった',
			last === 'う' ? 'Godan (う): う → わ + なかった (from わない)' : `Godan (${last}): ${last} → ${row.aRow} + なかった (from ${row.aRow}ない)`
		);
	}
	if (form === 'plain_past') return mk(baseKana, row.taEnding, baseKanji, row.taEnding, `Godan (${last}): ${last} → ${row.taEnding}`);
	if (form === 'te_form') return mk(baseKana, row.teEnding, baseKanji, row.teEnding, `Godan (${last}): ${last} → ${row.teEnding}`);
	if (form === 'potential') return mk(baseKana + row.eRow, 'る', baseKanji + row.eRow, 'る', `Godan (${last}): shift ${last} → ${row.eRow} + る`);
	return mk(baseKana + row.oRow, 'う', baseKanji + row.oRow, 'う', `Godan (${last}): shift ${last} → ${row.oRow} + う`);
}

export const getAllConjugations = (verb: VerbEntry): Record<VerbFormId, ConjugatedForm> =>
	Object.fromEntries(VERB_FORMS.map((f) => [f.id, conjugateVerb(verb, f.id)])) as Record<VerbFormId, ConjugatedForm>;

const normalizeAnswer = (raw: string) =>
	raw.replace(/([\u3040-\u30ff])n$/i, '$1ん').trim().toLowerCase().replace(/[。．.！!？?〜～~\s　]/g, '');

const romajiVariants = (romaji: string): string[] => {
	const b = normalizeAnswer(romaji);
	return [...new Set([
		b, b.replace(/shi/g, 'si'), b.replace(/chi/g, 'ti'), b.replace(/tsu/g, 'tu'),
		b.replace(/fu/g, 'hu'), b.replace(/ji/g, 'zi'), b.replace(/zu/g, 'du'),
		b.replace(/ou/g, 'oo'), b.replace(/oo/g, 'ou')
	])];
};

export function checkConjugationAnswer(userInput: string, target: ConjugatedForm): boolean {
	const clean = normalizeAnswer(userInput);
	if (!clean) return false;
	const valid = new Set<string>([normalizeAnswer(target.kana), normalizeAnswer(target.kanji), ...romajiVariants(target.romaji)]);
	for (const alt of target.altAcceptedKana ?? []) {
		valid.add(normalizeAnswer(alt));
		for (const r of romajiVariants(kanaToRomaji(alt))) valid.add(r);
	}
	if (target.form === 'tai_form') {
		valid.add(normalizeAnswer(`${target.kana}です`));
		valid.add(normalizeAnswer(`${target.kanji}です`));
		for (const r of romajiVariants(`${target.romaji}desu`)) valid.add(r);
	}
	return valid.has(clean);
}

export function generateConjugationDistractors(verb: VerbEntry, form: VerbFormId, useKanji: boolean): string[] {
	const target = conjugateVerb(verb, form);
	const correct = useKanji ? target.kanji : target.kana;
	const full = useKanji ? verb.dictKanji : verb.dictKana;
	const s = full.slice(0, -1);
	const last = verb.dictKana.slice(-1);
	const r = GODAN_MAP.get(last);
	const out: string[] = [];
	const add = (x: string) => { if (x && x !== correct && !out.includes(x)) out.push(x); };

	if (verb.group === 'godan' && r) {
		const byForm: Partial<Record<VerbFormId, string[]>> = {
			polite_present: [`${s}ます`, `${full}ます`, `${s}${r.aRow}ます`, `${s}${r.eRow}ます`],
			polite_neg: [`${s}ません`, `${s}${r.iRow}ます`, `${s}${r.aRow}ません`, `${s}${r.iRow}ませんでした`],
			polite_past: [`${s}ました`, `${s}${r.iRow}ます`, `${s}${r.iRow}ませんでした`, `${s}${r.aRow}ました`],
			polite_past_neg: [`${s}${r.iRow}ません`, `${s}${r.iRow}ました`, `${s}ませんでした`, `${s}${r.aRow}なかったです`],
			plain_neg: verb.id === 'aru' ? ['あらない', 'あない', 'ありません']
				: last === 'う' ? [`${s}あない`, `${s}いない`, `${s}ない`]
				: [`${s}ない`, `${s}${r.iRow}ない`, `${full}ない`],
			plain_past: verb.id === 'iku' ? [`${s}いた`, `${s}んだ`, `${s}した`] : [`${s}た`, `${s}った`, `${s}んだ`, `${s}いた`, `${s}した`],
			plain_past_neg: verb.id === 'aru' ? ['あらなかった', 'あなかった', 'ないでした']
				: [`${s}なかった`, `${s}${r.iRow}なかった`, `${s}${r.aRow}ない`, `${s}${r.aRow}た`],
			te_form: verb.id === 'iku' ? [`${s}いて`, `${s}んで`, `${s}して`] : [`${s}て`, `${s}って`, `${s}んで`, `${s}いて`, `${s}して`],
			tai_form: [`${s}たい`, `${full}たい`, `${s}${r.aRow}たい`, `${s}${r.eRow}たい`],
			potential: [`${s}られる`, `${s}${r.iRow}る`, `${s}${r.aRow}れる`, `${full}れる`],
			volitional: [`${s}よう`, `${s}${r.aRow}う`, `${s}${r.iRow}う`, `${full}う`]
		};
		for (const c of byForm[form] ?? []) add(c);
	} else if (verb.group === 'ichidan') {
		const byForm: Partial<Record<VerbFormId, string[]>> = {
			polite_present: [`${s}ります`, `${full}ます`, `${s}ました`],
			polite_neg: [`${s}りません`, `${s}ます`, `${s}ませんでした`],
			polite_past: [`${s}りました`, `${s}ます`, `${s}ませんでした`],
			polite_past_neg: [`${s}ません`, `${s}ました`, `${s}りませんでした`],
			plain_neg: [`${s}らない`, `${full}ない`, `${s}りない`],
			plain_past: [`${s}った`, `${s}んだ`, `${s}て`],
			plain_past_neg: [`${s}らなかった`, `${s}ない`, `${s}た`],
			te_form: [`${s}って`, `${s}んで`, `${s}た`],
			tai_form: [`${s}りたい`, `${full}たい`, `${s}ましょう`],
			potential: [`${s}るる`, `${s}りる`, `${s}らる`],
			volitional: [`${s}ろう`, `${full}よう`, `${s}おう`]
		};
		for (const c of byForm[form] ?? []) add(c);
	} else if (verb.dictKana.endsWith('する')) {
		const p = full.slice(0, -2);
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
		const k = useKanji ? '来' : '';
		const byForm: Partial<Record<VerbFormId, string[]>> = useKanji
			? {
				polite_present: [`${k}ります`, `${k}れます`, `${k}ました`], polite_neg: [`${k}りません`, `${k}ます`, `${k}ませんでした`],
				polite_past: [`${k}りました`, `${k}ます`, `${k}ませんでした`], polite_past_neg: [`${k}ません`, `${k}ました`, `${k}りませんでした`],
				plain_neg: [`${k}らない`, `${k}りない`, `${k}ません`], plain_past: [`${k}った`, `${k}て`, `${k}ない`],
				plain_past_neg: [`${k}らなかった`, `${k}ない`, `${k}た`], te_form: [`${k}って`, `${k}た`, `${k}ます`],
				tai_form: [`${k}りたい`, `${k}よう`, `${k}ます`], potential: [`${k}える`, `${k}りる`, `${k}せる`], volitional: [`${k}ろう`, `${k}たい`, `${k}ます`]
			}
			: {
				polite_present: ['くります', 'こます', 'きました'], polite_neg: ['くりません', 'こません', 'きませんでした'],
				polite_past: ['くりました', 'こました', 'きませんでした'], polite_past_neg: ['きません', 'きました', 'こませんでした'],
				plain_neg: ['きない', 'くらない', 'くない'], plain_past: ['くった', 'こた', 'きて'],
				plain_past_neg: ['きなかった', 'くらなかった', 'こない'], te_form: ['くって', 'こて', 'きた'],
				tai_form: ['こたい', 'くりたい', 'こよう'], potential: ['きられる', 'くれる', 'くられる'], volitional: ['きよう', 'くよう', 'くろう']
			};
		for (const c of byForm[form] ?? []) add(c);
	}

	for (const other of DRILLABLE_FORMS) {
		if (out.length >= 3) break;
		if (other !== form) {
			const alt = conjugateVerb(verb, other);
			add(useKanji ? alt.kanji : alt.kana);
		}
	}
	return out.slice(0, 3);
}
