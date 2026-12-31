const KANJI_RE = /[\u4e00-\u9faf]/g;

export function extractKanjiChars(text: string): string[] {
	return [...text.matchAll(KANJI_RE)].map((m) => m[0]);
}

/** True when `kanjiForm` contains at least one kanji and EVERY kanji in it is mastered. */
export function canUseKanji(kanjiForm: string | undefined, masteredKanji: Set<string>): boolean {
	if (!kanjiForm || masteredKanji.size === 0) return false;
	const chars = extractKanjiChars(kanjiForm);
	return chars.length > 0 && chars.every((c) => masteredKanji.has(c));
}

/**
 * Resolves how a single vocab/verb word should be displayed given the user's mastered kanji.
 * Mastered kanji automatically replace kana; `forceKanji` previews unlearned kanji with furigana.
 */
export function resolveWordDisplay(
	kana: string,
	kanjiForm: string | undefined,
	masteredKanji: Set<string>,
	forceKanji = false
): { text: string; furigana: string | null; substituted: boolean } {
	if (kanjiForm && kanjiForm !== kana && canUseKanji(kanjiForm, masteredKanji)) {
		return { text: kanjiForm, furigana: kana, substituted: true };
	}
	if (forceKanji && kanjiForm && kanjiForm !== kana) {
		return { text: kanjiForm, furigana: kana, substituted: false };
	}
	return { text: kana || kanjiForm || '', furigana: null, substituted: false };
}

interface TextSubRule {
	kana: string;
	kanji: string;
	required: string[];
	/** Suffix regex for conjugated verb/adjective stems; if omitted, matches standalone word boundaries. */
	suffixRe?: string;
}

const V_ICHIDAN = '(?:る|ます|ません|ました|ませんでした|ない|た|なかった|て|たい|ましょう|ませんか|たり)';
const V_GODAN_MU = '(?:む|みます|みません|みました|みませんでした|まない|んだ|まなかった|んで|みたい|みましょう|みませんか|んだり)';
const V_GODAN_KU = '(?:く|きます|きません|きました|きませんでした|かない|いた|かなかった|いて|きたい|きましょう|きませんか|いたり)';
const V_GODAN_IKU = '(?:く|きます|きません|きました|きませんでした|かない|った|かなかった|って|きたい|きましょう|きませんか|ったり)';
const V_GODAN_U = '(?:う|います|いません|いました|いませんでした|わない|った|わなかった|って|いたい|いましょう|いませんか|ったり)';
const V_GODAN_SU = '(?:す|します|しません|しました|しませんでした|さない|した|さなかった|して|したい|しましょう|しませんか|したり)';
const V_GODAN_RU = '(?:る|ります|りません|りました|りませんでした|らない|った|らなかった|って|りたい|りましょう|りませんか|ったり)';
const V_KURU = '(?:くる|きます|きません|きました|きませんでした|こない|きた|こなかった|きて|きたい|きましょう|きませんか)';

const mkRule = (kana: string, kanji: string, suffixRe?: string): TextSubRule => ({
	kana,
	kanji,
	required: extractKanjiChars(kanji),
	suffixRe
});

// Ordered longest-first within each group so compounds (にほんじん, にほんご, まいあさ) match before shorter substrings.
const TEXT_SUB_RULES: TextSubRule[] = [
	// Nouns, pronouns, time expressions, adjectives
	mkRule('にほんじん', '日本人'),
	mkRule('にほんご', '日本語'),
	mkRule('さんびゃくえん', '三百円'),
	mkRule('さんじはん', '三時半'),
	mkRule('さんびゃく', '三百'),
	mkRule('ひゃくえん', '百円'),
	mkRule('あたらしい', '新しい'),
	mkRule('べんきょう', '勉強'),
	mkRule('ともだち', '友だち'),
	mkRule('まいにち', '毎日'),
	mkRule('まいあさ', '毎朝'),
	mkRule('おおきい', '大きい'),
	mkRule('ちいさい', '小さい'),
	mkRule('いちばん', '一番'),
	mkRule('わたし', '私'),
	mkRule('がくせい', '学生'),
	mkRule('せんせい', '先生'),
	mkRule('がっこう', '学校'),
	mkRule('かいしゃ', '会社'),
	mkRule('でんしゃ', '電車'),
	mkRule('おんがく', '音楽'),
	mkRule('でんき', '電気'),
	mkRule('てんき', '天気'),
	mkRule('にほん', '日本'),
	mkRule('くるま', '車'),
	mkRule('しごと', '仕事'),
	mkRule('やすみ', '休み'),
	mkRule('すこし', '少し'),
	mkRule('ふるい', '古い'),
	mkRule('たかい', '高い'),
	mkRule('やすい', '安い'),
	mkRule('あした', '明日'),
	mkRule('きょう', '今日'),
	mkRule('しちじ', '七時'),
	mkRule('ろくじ', '六時'),
	mkRule('よじ', '四時'),
	mkRule('くじ', '九時'),
	mkRule('えき', '駅'),
	mkRule('ほん', '本'),
	mkRule('みず', '水'),
	mkRule('ひと', '人'),
	mkRule('いえ', '家'),
	mkRule('みせ', '店'),
	mkRule('あめ', '雨'),
	mkRule('やま', '山'),
	mkRule('かわ', '川'),
	mkRule('うみ', '海'),
	mkRule('はな', '花'),
	mkRule('あさ', '朝'),
	mkRule('よる', '夜'),
	mkRule('いま', '今'),
	// Verbs (stem + conjugated endings)
	mkRule('たべ', '食べ', V_ICHIDAN),
	mkRule('かえ', '帰', V_GODAN_RU),
	mkRule('はい', '入', V_GODAN_RU),
	mkRule('はな', '話', V_GODAN_SU),
	mkRule('つく', '作', V_GODAN_RU),
	mkRule('やす', '休', V_GODAN_MU),
	mkRule('の', '飲', V_GODAN_MU),
	mkRule('よ', '読', V_GODAN_MU),
	mkRule('か', '書', V_GODAN_KU),
	mkRule('き', '聞', V_GODAN_KU),
	mkRule('い', '行', V_GODAN_IKU),
	mkRule('か', '買', V_GODAN_U),
	mkRule('あ', '会', V_GODAN_U),
	mkRule('み', '見', V_ICHIDAN),
	mkRule('で', '出', V_ICHIDAN),
	mkRule('', '来', V_KURU)
];

const LEFT_BOUNDARY = '(^|[\\s「『（(・、。？！/→])';
const RIGHT_WORD_BOUNDARY = '(?=$|[\\s「」『』（）()・、。？！/→はがをにへでとのもかよ])';

const COMPILED_RULES = TEXT_SUB_RULES.map((rule) => {
	if (rule.suffixRe) {
		if (rule.kana === '') {
			// Special case for 来る (くる → 来る, きます → 来ます, etc.)
			return {
				rule,
				re: new RegExp(`${LEFT_BOUNDARY}(?:く(る)|き(ます|ません|ました|ませんでした|た|て|たい|ましょう|ませんか)|こ(ない|なかった))${RIGHT_WORD_BOUNDARY}`, 'g'),
				isKuru: true
			};
		}
		return {
			rule,
			re: new RegExp(`${LEFT_BOUNDARY}${rule.kana}(${rule.suffixRe})${RIGHT_WORD_BOUNDARY}`, 'g'),
			isKuru: false
		};
	}
	return {
		rule,
		re: new RegExp(`${LEFT_BOUNDARY}${rule.kana}${RIGHT_WORD_BOUNDARY}`, 'g'),
		isKuru: false
	};
});

/**
 * Replaces kana words in a Japanese sentence/prompt with their kanji forms
 * whenever ALL required kanji for that word are in `masteredKanji`.
 */
export function applyKanjiToText(text: string, masteredKanji: Set<string>): string {
	if (!text || masteredKanji.size === 0) return text;
	let out = text;
	for (const { rule, re, isKuru } of COMPILED_RULES) {
		if (!rule.required.every((c) => masteredKanji.has(c))) continue;
		if (isKuru) {
			out = out.replace(re, (_m, lead: string, g1?: string, g2?: string, g3?: string) => `${lead}${rule.kanji}${g1 ?? g2 ?? g3 ?? ''}`);
		} else if (rule.suffixRe) {
			out = out.replace(re, (_m, lead: string, suffix: string) => `${lead}${rule.kanji}${suffix}`);
		} else {
			out = out.replace(re, (_m, lead: string) => `${lead}${rule.kanji}`);
		}
	}
	return out;
}
