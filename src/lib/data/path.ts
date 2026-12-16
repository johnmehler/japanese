import { hiragana, hiraganaDakuten, hiraganaYoon, katakana } from './kana';
import { KANJI_LIST } from './kanji';

export type DrillKind = 'type' | 'choice';

export interface PathItem {
	id: string;
	kind: DrillKind;
	category: 'kana' | 'vocab' | 'kanji' | 'grammar';
	prompt: string;
	kanjiPrompt?: string;
	requiredKanji?: string[];
	subprompt?: string;
	answer: string;
	acceptedAnswers: string[];
	audioText: string;
	hint?: string;
	distractors?: string[];
}

export function resolveItemDisplay(
	item: PathItem,
	unlockedKanji: Set<string>,
	peekKanji: boolean
): { primary: string; furigana: string | null; substituted: boolean } {
	if (!item.kanjiPrompt) {
		return { primary: item.prompt, furigana: null, substituted: false };
	}
	const req = item.requiredKanji ?? [];
	const isUnlocked = req.length > 0 && req.every((k) => unlockedKanji.has(k));
	if (isUnlocked) {
		return { primary: item.kanjiPrompt, furigana: item.prompt, substituted: true };
	}
	if (peekKanji) {
		return { primary: item.kanjiPrompt, furigana: item.prompt, substituted: false };
	}
	return { primary: item.prompt, furigana: null, substituted: false };
}

export interface PathUnit {
	id: string;
	order: number;
	title: string;
	jp: string;
	stageLabel: string;
	estimatedMin: number;
	brief: string;
	keyPoint: string;
	items: PathItem[];
	socraticGoal: string;
	socraticConcepts: string[];
	offlineQuestions: {
		q: string;
		probe: string;
		explain: string;
		accept: RegExp[];
	}[];
}

function kanaItems(
	slice: { char: string; romaji: string }[],
	prefix: string
): PathItem[] {
	const extraAccept: Record<string, string[]> = {
		shi: ['si'],
		chi: ['ti'],
		tsu: ['tu'],
		fu: ['hu'],
		wo: ['o'],
		ji: ['zi', 'di'],
		zu: ['du']
	};
	return slice.map((k) => ({
		id: `${prefix}:${k.char}`,
		kind: 'type',
		category: 'kana',
		prompt: k.char,
		answer: k.romaji,
		acceptedAnswers: [k.romaji, ...(extraAccept[k.romaji] ?? [])],
		audioText: k.char,
		hint: `Type the romaji sound for ${k.char}`
	}));
}

function katakanaToHiragana(str: string): string {
	let out = '';
	for (let i = 0; i < str.length; i++) {
		const code = str.charCodeAt(i);
		if (code >= 0x30a1 && code <= 0x30f6) {
			out += String.fromCharCode(code - 0x60);
		} else {
			out += str[i];
		}
	}
	return out;
}

/**
 * Preferred spoken standalone reading (pure hiragana) for kanji whose primary
 * everyday spoken form is on'yomi or a specific counting reading (numbers, etc.).
 */
const KANJI_PRIMARY_AUDIO: Record<string, string> = {
	一: 'いち',
	二: 'に',
	三: 'さん',
	四: 'よん',
	五: 'ご',
	六: 'ろく',
	七: 'なな',
	八: 'はち',
	九: 'きゅう',
	十: 'じゅう',
	百: 'ひゃく',
	千: 'せん',
	万: 'まん',
	本: 'ほん',
	円: 'えん',
	半: 'はん',
	週: 'しゅう',
	毎: 'まい',
	午: 'ご',
	駅: 'えき',
	電: 'でん',
	語: 'ご',
	校: 'こう',
	学: 'がく',
	天: 'てん'
};

function kanjiPrimaryAudio(k: (typeof KANJI_LIST)[number]): string {
	if (KANJI_PRIMARY_AUDIO[k.char]) return KANJI_PRIMARY_AUDIO[k.char];
	if (k.kunyomi.length > 0) {
		return k.kunyomi[0].replace(/[()（）]/g, '');
	}
	if (k.onyomi.length > 0) {
		return katakanaToHiragana(k.onyomi[0]);
	}
	return k.char;
}

function kanjiReadingLabel(k: (typeof KANJI_LIST)[number]): string {
	const primary = KANJI_PRIMARY_AUDIO[k.char];
	const parts: string[] = [];
	if (primary) {
		parts.push(primary);
		const kun = k.kunyomi[0];
		if (kun && kun.replace(/[()（）]/g, '') !== primary) {
			parts.push(kun);
		}
	} else {
		if (k.kunyomi[0]) parts.push(k.kunyomi[0]);
		if (k.onyomi[0]) parts.push(katakanaToHiragana(k.onyomi[0]));
	}
	return [...new Set(parts)].join(' · ');
}

function pickKanji(chars: string[]): PathItem[] {
	const allMeanings = KANJI_LIST.map((k) => k.meaning);
	return chars
		.map((c) => KANJI_LIST.find((k) => k.char === c))
		.filter((k): k is NonNullable<typeof k> => Boolean(k))
		.map((k) => ({
			id: `kanji:${k.char}`,
			kind: 'choice' as const,
			category: 'kanji' as const,
			prompt: k.char,
			subprompt: kanjiReadingLabel(k),
			answer: k.meaning,
			acceptedAnswers: [k.meaning],
			audioText: kanjiPrimaryAudio(k),
			hint: k.mnemonic,
			distractors: allMeanings.filter((m) => m !== k.meaning)
		}));
}

export const FLUENCY_PATH: PathUnit[] = [
	{
		id: 'u1-hiragana-1',
		order: 1,
		title: 'Hiragana Foundations (あ–こ)',
		jp: 'ひらがな①',
		stageLabel: 'Phase 1 · Sound & Script',
		estimatedMin: 5,
		brief: 'Learn the 5 Japanese vowels and the K-row. Every Japanese syllable is built from these 5 crisp vowel sounds.',
		keyPoint: 'Every kana takes one equal rhythmic beat (mora). Vowels never glide like English.',
		items: kanaItems(hiragana.slice(0, 10), 'hira'),
		socraticGoal: 'Verify instant vowel + K-row reading and test mora timing intuition (e.g., あ vs ああ, いけ vs いえ).',
		socraticConcepts: ['5 pure vowels (a, i, u, e, o)', 'K-row (ka–ko)', 'Reading simple words like あお, いけ, かお, こえ'],
		offlineQuestions: [
			{
				q: 'You just drilled あ–こ. Read this real Japanese word aloud in romaji: 「あおい」 (blue). How many equal beats (morae) does it have?',
				probe: 'Break it character by character: あ + お + い. Each kana is one full beat.',
				explain: 'あおい = a-o-i (3 morae). Japanese vowels stay pure and never slur into one syllable.',
				accept: [/a-?o-?i|3|three/i]
			},
			{
				q: 'Look at 「こえ」 (voice) vs 「ここ」 (here). What does each read as in romaji?',
				probe: 'Recall the K-row: か(ka), き(ki), く(ku), け(ke), こ(ko). And え is "e".',
				explain: 'こえ = koe (voice), ここ = koko (here).',
				accept: [/koe.*koko|koko.*koe/i]
			}
		]
	},
	{
		id: 'u2-hiragana-2',
		order: 2,
		title: 'Hiragana S, T & N Rows (さ–の)',
		jp: 'ひらがな②',
		stageLabel: 'Phase 1 · Sound & Script',
		estimatedMin: 6,
		brief: 'Master the next 15 hiragana, including the three consonant shifts: し (shi), ち (chi), and つ (tsu).',
		keyPoint: 'Notice the phonetic shifts: there is no "si", "ti", or "tu" in native Japanese — they shift to shi, chi, tsu.',
		items: kanaItems(hiragana.slice(10, 25), 'hira'),
		socraticGoal: 'Test recognition of S/T/N rows, especially look-alikes (さ vs ち, ぬ vs ね) and shi/chi/tsu.',
		socraticConcepts: ['shi/chi/tsu consonant shifts', 'Reading words like した, なつ, いぬ, ねこ, とけい'],
		offlineQuestions: [
			{
				q: 'Read 「なつ」 (summer) and 「いぬ」 (dog) in romaji. Which kana in 「なつ」 breaks the regular t-row pattern?',
				probe: 'The T-row starts ta, chi, tsu, te, to. Which one is つ?',
				explain: 'なつ = natsu, いぬ = inu. つ is "tsu" rather than "tu".',
				accept: [/natsu|tsu/i]
			}
		]
	},
	{
		id: 'u3-hiragana-3',
		order: 3,
		title: 'Complete Hiragana (は–ん)',
		jp: 'ひらがな③',
		stageLabel: 'Phase 1 · Sound & Script',
		estimatedMin: 7,
		brief: 'Finish the remaining 21 base hiragana (H, M, Y, R, W, and syllabic ん) so you can read any basic hiragana word.',
		keyPoint: 'ん (n) is a full rhythmic beat on its own, and を (wo) is used almost exclusively as the object particle (pronounced "o").',
		items: kanaItems(hiragana.slice(25), 'hira'),
		socraticGoal: 'Verify look-alike pairs (わ/れ/ね, ぬ/め, は/ほ, る/ろ) and syllabic ん timing.',
		socraticConcepts: ['Look-alike discrimination (わ/れ/ね, ぬ/め)', 'Particle を vs お', 'Syllabic ん as 1 full mora'],
		offlineQuestions: [
			{
				q: 'How many rhythmic beats (morae) are in 「にほん」 (Japan: に-ほ-ん), and why is ん different from an English trailing "n"?',
				probe: 'Count each kana: に, ほ, ん. Does ん get its own beat?',
				explain: 'にほん has 3 morae (ni-ho-n). Unlike English, ん holds a full rhythmic beat.',
				accept: [/3|three|beat|mora/i]
			}
		]
	},
	{
		id: 'u4-voicing-timing',
		order: 4,
		title: 'Voicing, Glides & Mora Timing',
		jp: '濁音・拗音・促音',
		stageLabel: 'Phase 1 · Sound & Script',
		estimatedMin: 6,
		brief: 'Learn systematic dakuten voicing (か→が, は→ば/ぱ), small yōon glides (きゃ・しょ), and why doubled vowels/っ change meaning.',
		keyPoint: 'Two dots (゛) voice a consonant; small ゃ/ゅ/ょ blend into 1 beat; small っ pauses for 1 beat before the next consonant.',
		items: [
			...kanaItems(hiraganaDakuten.slice(0, 10), 'dak'),
			...kanaItems(hiraganaYoon.slice(0, 6), 'yoo')
		],
		socraticGoal: 'Test voicing rules (か→が, は→ば/ぱ), small glide vs full kana pronunciation (きゃ vs きや, びょ vs びよ), and mora beat counting with っ and long vowels. Do NOT quiz vocabulary meanings.',
		socraticConcepts: ['Dakuten systematic voicing (k→g, s→z, t→d, h→b/p)', 'Small ゃ/ゅ/ょ (1 beat) vs full や/ゆ/よ (2 beats)', 'Small っ pause & long vowel timing'],
		offlineQuestions: [
			{
				q: 'Compare 「びょういん」 (hospital) and 「びよういん」 (hair salon). How does the small ょ change the pronunciation and beat count?',
				probe: 'Does small ょ create its own beat, or does it merge with び?',
				explain: 'Small ょ merges with び into one glide beat (byo → 4 beats total), whereas full よ is its own beat (bi-yo → 5 beats).',
				accept: [/small|merge|blend|4|5|beat|mora|glide/i]
			}
		]
	},
	{
		id: 'u5-katakana-core',
		order: 5,
		title: 'Katakana & Loanword Decoding',
		jp: 'カタカナ',
		stageLabel: 'Phase 1 · Sound & Script',
		estimatedMin: 7,
		brief: 'Master high-frequency katakana and the long vowel bar (ー) so you can instantly read menus, signs, and foreign loanwords.',
		keyPoint: 'Watch the twin traps: シ/ン sweep upward (vertical dots), while ツ/ソ sweep downward (horizontal dots).',
		items: kanaItems(katakana.slice(0, 20), 'kata'),
		socraticGoal: 'Test decoding real katakana loanwords (コーヒー, テスト, タクシー) and the シ/ツ, ソ/ン distinction.',
		socraticConcepts: ['Katakana recognition', 'Long vowel bar ー', 'シ vs ツ and ソ vs ン'],
		offlineQuestions: [
			{
				q: 'Decode this Japanese loanword: 「テスト」 and 「タクシー」. What does the ー bar in タクシー do?',
				probe: 'テ=te, ス=su, ト=to. タ=ta, ク=ku, シ=shi, ー extends the previous vowel.',
				explain: 'テスト = tesuto (test), タクシー = takushii (taxi). The bar ー doubles the preceding vowel sound.',
				accept: [/test|taxi|long|extend|double/i]
			}
		]
	},
	{
		id: 'u6-copula-core-vocab',
		order: 6,
		title: 'First Sentences: Copula & Core N5 Nouns',
		jp: 'だ・ですと基本語彙',
		stageLabel: 'Phase 2 · Kana-First Grammar',
		estimatedMin: 6,
		brief: 'Build your first real Japanese sentences in pure hiragana using A は B です (polite) and だ (plain), paired with 8 essential N5 nouns.',
		keyPoint: 'Japanese is verb-final: です/だ closes the sentence. We stay kana-first here — kanji will substitute in automatically once you learn them.',
		items: [
			{ id: 'v:watashi', kind: 'choice', category: 'vocab', prompt: 'わたし', kanjiPrompt: '私', requiredKanji: ['私'], answer: 'I, me', acceptedAnswers: ['I, me'], audioText: 'わたし', distractors: ['you', 'teacher', 'student', 'book'] },
			{ id: 'v:sensei', kind: 'choice', category: 'vocab', prompt: 'せんせい', kanjiPrompt: '先生', requiredKanji: ['先', '生'], answer: 'teacher', acceptedAnswers: ['teacher'], audioText: 'せんせい', distractors: ['student', 'friend', 'school', 'book'] },
			{ id: 'v:gakusei', kind: 'choice', category: 'vocab', prompt: 'がくせい', kanjiPrompt: '学生', requiredKanji: ['学', '生'], answer: 'student', acceptedAnswers: ['student'], audioText: 'がくせい', distractors: ['teacher', 'school', 'person', 'book'] },
			{ id: 'v:nihon', kind: 'choice', category: 'vocab', prompt: 'にほん', kanjiPrompt: '日本', requiredKanji: ['日', '本'], answer: 'Japan', acceptedAnswers: ['Japan'], audioText: 'にほん', distractors: ['school', 'water', 'book', 'house'] },
			{ id: 'v:hon', kind: 'choice', category: 'vocab', prompt: 'ほん', kanjiPrompt: '本', requiredKanji: ['本'], answer: 'book', acceptedAnswers: ['book'], audioText: 'ほん', distractors: ['water', 'teacher', 'school', 'friend'] },
			{ id: 'v:mizu', kind: 'choice', category: 'vocab', prompt: 'みず', kanjiPrompt: '水', requiredKanji: ['水'], answer: 'water', acceptedAnswers: ['water'], audioText: 'みず', distractors: ['book', 'tea', 'school', 'Japan'] },
			{ id: 'v:tomodachi', kind: 'choice', category: 'vocab', prompt: 'ともだち', kanjiPrompt: '友だち', requiredKanji: ['友'], answer: 'friend', acceptedAnswers: ['friend'], audioText: 'ともだち', distractors: ['teacher', 'student', 'water', 'book'] },
			{ id: 'v:gakkou', kind: 'choice', category: 'vocab', prompt: 'がっこう', kanjiPrompt: '学校', requiredKanji: ['学', '校'], answer: 'school', acceptedAnswers: ['school'], audioText: 'がっこう', distractors: ['Japan', 'friend', 'book', 'student'] }
		],
		socraticGoal: 'Verify forming affirmative, negative (じゃない/ではありません), and past (でした/だった) noun sentences in kana, and why topic は is written は but read "wa".',
		socraticConcepts: ['A は B です', 'Negative じゃない / ではありません', 'Past でした / だった', 'Omission of obvious subjects'],
		offlineQuestions: [
			{
				q: 'Turn 「わたしは がくせいです」 ("I am a student") into polite negative ("I am not a student"). Why is the particle written は instead of わ?',
				probe: 'Replace です with じゃありません or ではありません.',
				explain: 'わたしは がくせいではありません (or じゃないです). Particle は is historically preserved as は even though it is pronounced "wa".',
				accept: [/ではありません|じゃありません|じゃない/i]
			}
		]
	},
	{
		id: 'u7-particles-core',
		order: 7,
		title: 'Core Particles (は・が・を・に・で) & First Verbs',
		jp: '助詞と基本動詞',
		stageLabel: 'Phase 2 · Kana-First Grammar',
		estimatedMin: 7,
		brief: 'Master topic は vs focus が, direct object を, and static に vs action venue で using 8 essential N5 verbs in kana.',
		keyPoint: 'は frames a known topic; が spotlights new focus. に marks static location/destination; で marks where an action takes place.',
		items: [
			{ id: 'v:taberu', kind: 'choice', category: 'vocab', prompt: 'たべる', kanjiPrompt: '食べる', requiredKanji: ['食'], answer: 'to eat', acceptedAnswers: ['to eat'], audioText: 'たべる', distractors: ['to drink', 'to go', 'to see', 'to read'] },
			{ id: 'v:nomu', kind: 'choice', category: 'vocab', prompt: 'のむ', kanjiPrompt: '飲む', requiredKanji: ['飲'], answer: 'to drink', acceptedAnswers: ['to drink'], audioText: 'のむ', distractors: ['to eat', 'to write', 'to buy', 'to listen'] },
			{ id: 'v:iku', kind: 'choice', category: 'vocab', prompt: 'いく', kanjiPrompt: '行く', requiredKanji: ['行'], answer: 'to go', acceptedAnswers: ['to go'], audioText: 'いく', distractors: ['to come', 'to see', 'to eat', 'to read'] },
			{ id: 'v:kuru', kind: 'choice', category: 'vocab', prompt: 'くる', kanjiPrompt: '来る', requiredKanji: ['来'], answer: 'to come', acceptedAnswers: ['to come'], audioText: 'くる', distractors: ['to go', 'to buy', 'to speak', 'to drink'] },
			{ id: 'v:miru', kind: 'choice', category: 'vocab', prompt: 'みる', kanjiPrompt: '見る', requiredKanji: ['見'], answer: 'to see, watch', acceptedAnswers: ['to see, watch'], audioText: 'みる', distractors: ['to listen', 'to read', 'to eat', 'to go'] },
			{ id: 'v:yomu', kind: 'choice', category: 'vocab', prompt: 'よむ', kanjiPrompt: '読む', requiredKanji: ['読'], answer: 'to read', acceptedAnswers: ['to read'], audioText: 'よむ', distractors: ['to write', 'to see', 'to buy', 'to drink'] },
			{ id: 'v:kaku', kind: 'choice', category: 'vocab', prompt: 'かく', kanjiPrompt: '書く', requiredKanji: ['書'], answer: 'to write', acceptedAnswers: ['to write'], audioText: 'かく', distractors: ['to read', 'to listen', 'to go', 'to eat'] },
			{ id: 'v:kau', kind: 'choice', category: 'vocab', prompt: 'かう', kanjiPrompt: '買う', requiredKanji: ['買'], answer: 'to buy', acceptedAnswers: ['to buy'], audioText: 'かう', distractors: ['to sell', 'to eat', 'to read', 'to come'] }
		],
		socraticGoal: 'Test は vs が focus contrast and に vs で location errors using kana-only sentences.',
		socraticConcepts: ['は topic vs が new focus', 'を direct object', 'で action venue vs に static existence/destination'],
		offlineQuestions: [
			{
				q: 'A learner writes 「がっこうに ほんを よみます」 ("I read a book at school"). Why is に wrong here, and which particle should replace it?',
				probe: 'Is reading an active event taking place at a venue, or static existence?',
				explain: 'Use で (がっこうで ほんを よみます). で marks the location where an action happens.',
				accept: [/で|de/i]
			}
		]
	},
	{
		id: 'u8-first-kanji',
		order: 8,
		title: 'N5 Numbers, Time & First 16 Kanji',
		jp: '数・時間と基本漢字①',
		stageLabel: 'Phase 3 · JLPT N5 Kanji',
		estimatedMin: 8,
		brief: 'Master N5 numbers, clock/calendar expressions, and your first 16 foundational kanji. Matching words in your reviews automatically upgrade from kana to kanji.',
		keyPoint: 'Every kanji unlocked here automatically substitutes into your vocabulary reviews (e.g., にほん → 日本, ほん → 本, みず → 水).',
		items: pickKanji(['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '百', '千', '万', '日', '月', '本']),
		socraticGoal: 'Test reading clock/date/money expressions (四時よじ, 三時半, 百円, 日本) and recognizing why standalone kanji use Kunyomi vs compounds using Onyomi.',
		socraticConcepts: ['Time/money readings (よじ, くじ, さんびゃく, えん)', 'Reading 日本, 本, 一日', 'Kunyomi vs Onyomi intuition'],
		offlineQuestions: [
			{
				q: 'How is 「四時」 (4 o’clock) read in hiragana, and why is it NOT 「よんじ」?',
				probe: '4 o’clock uses the shortened reading of 四.',
				explain: 'よじ (4 o’clock), just like 九時 is くじ and 七時 is しちじ.',
				accept: [/よじ|yoji/i]
			}
		]
	},
	{
		id: 'u9-verbs-conjugation',
		order: 9,
		title: 'N5 Verb Engine & Action Kanji',
		jp: 'N5動詞活用と漢字②',
		stageLabel: 'Phase 3 · JLPT N5 Grammar & Kanji',
		estimatedMin: 8,
		brief: 'Master N5 verb conjugation (Ichidan vs Godan, ます/ません/ました, plain ない/た, 〜ませんか/ましょう, 〜たい) plus 14 core N5 action & nature kanji.',
		keyPoint: 'Ichidan drops る; Godan shifts the final vowel row (u → i for ます/たい, u → a for ない). Watch sneaky Godan verbs like かえる (return) and はいる (enter)!',
		items: pickKanji(['行', '来', '見', '食', '飲', '聞', '読', '書', '話', '買', '入', '出', '立', '言']),
		socraticGoal: 'Test N5 verb classes (たべる vs かえる), forming polite past/negative, 〜ましょう (let’s), and 〜たい (want to).',
		socraticConcepts: ['Ichidan vs Godan', 'ます / ません / ました / ませんでした', '〜ませんか / 〜ましょう', '〜たい (want to do)'],
		offlineQuestions: [
			{
				q: 'Both たべる (eat) and かえる (return home) end in -eru. What is the polite ます-form of かえる, and how do you say "I want to return home" using 〜たい?',
				probe: 'かえる is a Godan verb: る shifts to り.',
				explain: 'かえります and かえりたいです (both attach to the い-stem).',
				accept: [/かえります|かえりたい|kaerimasu|kaeritai/i]
			}
		]
	},
	{
		id: 'u10-te-form-adjectives',
		order: 10,
		title: 'N5 て-Form Engine & い/な Adjectives',
		jp: 'て形・形容詞と漢字③',
		stageLabel: 'Phase 3 · JLPT N5 Grammar & Kanji',
		estimatedMin: 8,
		brief: 'Master the N5 て-form (てください, ている, てもいい, てはいけません) and い/な adjective past & negative forms, plus 14 N5 adjective & direction kanji.',
		keyPoint: 'On change-of-state verbs (けっこんする, しる, あく), ている means a resulting state. Watch な-adjective impostors like きれい and ゆうめい!',
		items: pickKanji(['大', '小', '新', '古', '高', '安', '長', '白', '多', '少', '上', '下', '中', '外']),
		socraticGoal: 'Test て-form derivation (のむ→のんで, かく→かいて, いく→いって), てください/てもいい/てはいけません, and い vs な adjective negation/past.',
		socraticConcepts: ['て-form sound changes + いく exception', 'てください / ている / てもいい / てはいけません', 'い-adj (高くない/高かった) vs な-adj (きれいじゃない)'],
		offlineQuestions: [
			{
				q: 'Why is きれい ("clean/pretty") a な-adjective even though it ends in い? How do you say "it was not clean" in polite Japanese?',
				probe: 'Treat きれい like a noun/な-adjective: じゃありませんでした.',
				explain: 'きれいじゃありませんでした (or きれいではありませんでした). Never きれくなかった!',
				accept: [/じゃありませんでした|ではありませんでした|じゃなかった/i]
			}
		]
	},
	{
		id: 'u11-n5-connectors-kanji',
		order: 11,
		title: 'N5 Connectors, Ability & Everyday Kanji',
		jp: 'N5文型・接続と漢字④',
		stageLabel: 'Phase 4 · JLPT N5 Mastery',
		estimatedMin: 8,
		brief: 'Master the remaining essential N5 grammar (から/けど, より/一番, 〜ことができる, 〜まえに/あとで, 〜たり〜たり) plus 16 everyday N5 kanji.',
		keyPoint: 'Before 〜まえに use dictionary form (たべるまえに); before 〜あとで use た-form (たべたあとで).',
		items: pickKanji(['人', '子', '女', '男', '父', '母', '友', '先', '生', '学', '校', '語', '駅', '車', '電', '国']),
		socraticGoal: 'Test N5 connectors (から reason, けど contrast), comparisons (AよりBのほうが〜), 〜ことができる, and まえに vs あとで tense rules.',
		socraticConcepts: ['から (because) & けど (but)', 'AよりBのほうが〜 / 一番', '〜ことができる (can do)', 'V-る まえに vs V-た あとで'],
		offlineQuestions: [
			{
				q: 'Translate "before eating" vs "after eating" using たべる, まえに, and あとで. Why does the verb tense change?',
				probe: 'まえに always takes dictionary form; あとで always takes た-form.',
				explain: 'たべるまえに (before eating) vs たべたあとで (after eating).',
				accept: [/たべるまえに.*たべたあとで|たべたあとで.*たべるまえに/i]
			}
		]
	},
	{
		id: 'u12-n5-synthesis',
		order: 12,
		title: 'JLPT N5 Reading, Listening & Final Prep',
		jp: 'JLPT N5 総合対策',
		stageLabel: 'Phase 4 · JLPT N5 Certification',
		estimatedMin: 10,
		brief: 'Synthesize all 716 N5 words, 80+ N5 kanji, and complete N5 grammar for real-world short passages and audio listening comprehension.',
		keyPoint: 'Track omitted subjects from context and read/listen for verb endings first — negation and tense always live at the end of a Japanese sentence.',
		items: pickKanji(['山', '川', '水', '火', '木', '金', '土', '天', '空', '雨', '花', '東', '西', '南', '北', '時', '分', '半', '年', '今', '前', '後', '週', '毎', '午', '円']),
		socraticGoal: 'Run a comprehensive N5 synthesis check: short 2–3 sentence N5 passage comprehension, natural translation, and catching N5 trap distinctions (いる/ある, に/で, まえに/あとで, ている).',
		socraticConcepts: ['Short N5 passage comprehension', 'Zero-pronoun subject tracking', 'Full N5 grammar synthesis'],
		offlineQuestions: [
			{
				q: 'Read: 「きのう えきで ともだちに あいました。それから いっしょに コーヒーを のみました。」 Where did they meet, and what did they do next?',
				probe: 'えきで = at the station; あいました = met; それから = after that.',
				explain: 'They met a friend at the station yesterday, and after that drank coffee together.',
				accept: [/station.*coffee|coffee.*station/i]
			}
		]
	}
];

export function getUnitById(id: string): PathUnit {
	return FLUENCY_PATH.find((u) => u.id === id) ?? FLUENCY_PATH[0];
}

export function getAllPathItemsMap(): Map<string, PathItem> {
	const map = new Map<string, PathItem>();
	for (const unit of FLUENCY_PATH) {
		for (const item of unit.items) {
			map.set(item.id, item);
		}
	}
	return map;
}
