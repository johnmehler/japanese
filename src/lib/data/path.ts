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
			subprompt: `Radical: ${k.radical} (${k.radicalMeaning}) · ${[...k.kunyomi.slice(0, 1), ...k.onyomi.slice(0, 1)].join(' / ')}`,
			answer: k.meaning,
			acceptedAnswers: [k.meaning],
			audioText: k.compounds[0]?.word ?? k.char,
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
		title: 'First 8 Pictograph Kanji (Kanji Substitution Begins)',
		jp: 'はじめての漢字',
		stageLabel: 'Phase 3 · Progressive Kanji',
		estimatedMin: 7,
		brief: 'Now that you can read kana sentences comfortably, unlock your first 8 foundational pictographs. Words like 日本, 本, and 水 will now appear in kanji in your reviews.',
		keyPoint: 'Every kanji you unlock here automatically upgrades matching vocabulary cards in your spaced-repetition queue from kana to kanji.',
		items: pickKanji(['人', '日', '月', '山', '川', '水', '木', '本']),
		socraticGoal: 'Test recognizing these 8 pictographs in words you already know (日本, 本, 水, 火山) and distinguishing standalone Kunyomi vs compound Onyomi.',
		socraticConcepts: ['Pictograph origins (山, 川, 木, 人)', 'Reading 日本, 本, 水 in kanji', 'Kunyomi standalone vs Onyomi in compounds'],
		offlineQuestions: [
			{
				q: 'You already know にほん (Japan) and ほん (book) in hiragana. Now that you learned 日 and 本, how is 日本 written and why does 本 mean both "book" and "origin"?',
				probe: 'Look at 本: it is 木 (tree) with a mark at the root.',
				explain: '日本 (にほん) literally means "origin of the sun" — 本 marks the root/origin of a tree.',
				accept: [/日本|root|origin|sun/i]
			}
		]
	},
	{
		id: 'u9-verbs-conjugation',
		order: 9,
		title: 'Verb Classes & Conjugation Engine',
		jp: '動詞の活用',
		stageLabel: 'Phase 3 · Grammar Engine',
		estimatedMin: 8,
		brief: 'Unlock the entire Japanese verb system by distinguishing Ichidan (る) vs Godan (う) verbs and deriving ます, ない, and た forms.',
		keyPoint: 'Ichidan drops る; Godan shifts the final vowel row (u → i for ます, u → a for ない). Watch sneaky -eru/-iru Godan verbs like 帰る!',
		items: pickKanji(['行', '来', '見', '食', '飲', '聞', '読', '書']),
		socraticGoal: 'Test diagnosing Ichidan vs Godan (食べる vs 帰る vs 飲む) and deriving polite, plain negative, and past forms without memorization.',
		socraticConcepts: ['Ichidan vs Godan rules', 'Sneaky Godan verbs (帰る, 走る, 入る)', 'ます / ない / た stems', 'Irregular する・来る'],
		offlineQuestions: [
			{
				q: 'Both 食べる (eat) and 帰る (return home) end in -eru. One is Ichidan and one is Godan. What is the polite ます-form of 帰る?',
				probe: 'In Godan verbs, る shifts to り before ます.',
				explain: '帰ります (かえります). 帰る is a sneaky Godan verb.',
				accept: [/帰ります|かえります|kaerimasu/i]
			}
		]
	},
	{
		id: 'u10-te-form-adjectives',
		order: 10,
		title: 'The て-Form Engine & い/な Adjectives',
		jp: 'て形・形容詞',
		stageLabel: 'Phase 3 · Grammar Engine',
		estimatedMin: 8,
		brief: 'Master the て-form sound changes (って/んで/いて) to chain actions, make requests, and express states (ている), plus い vs な adjectives.',
		keyPoint: 'On change-of-state verbs (結婚する, 開く, 知る), ている means the resulting state ("is married"), not an ongoing action.',
		items: pickKanji(['大', '小', '新', '古', '高', '安', '明', '早']),
		socraticGoal: 'Test て-form derivation (飲む→飲んで, 書く→書いて, 行く→行って), resultative ている, and spotting な-adjective impostors (きれい, 有名).',
		socraticConcepts: ['て-form sound rules + 行く exception', 'Progressive vs resultative ている', 'い-adj vs な-adj (きれいじゃない)'],
		offlineQuestions: [
			{
				q: 'Why is 「きれい」 ("pretty/clean") a な-adjective even though it ends in い? How do you say "it is not clean" in plain Japanese?',
				probe: 'Its kanji is 綺麗 — the い is part of the stem, not an い-ending. How do な-adjectives negate?',
				explain: 'きれいじゃない (or きれいではない). Never "きれくない"!',
				accept: [/じゃない|ではない|janai|dewanai/i]
			}
		]
	},
	{
		id: 'u11-radicals-transitivity',
		order: 11,
		title: 'Kanji Radicals, On/Kun & Transitivity Pairs',
		jp: '部首・音訓・自他動詞',
		stageLabel: 'Phase 4 · N4 Bridge',
		estimatedMin: 8,
		brief: 'Predict unfamiliar kanji from semantic radicals (氵, 言, 心), choose Onyomi vs Kunyomi, and master Japanese transitive/intransitive verb pairs.',
		keyPoint: 'Multi-kanji compounds (熟語) usually take Onyomi; standalone/okurigana words take Kunyomi. Transitive takes を; intransitive takes が.',
		items: pickKanji(['学', '生', '語', '駅', '車', '電', '家', '道']),
		socraticGoal: 'Test compound reading prediction (水 vs 水曜日, 電車) and transitive/intransitive reasoning (ドアを開ける vs ドアが開く).',
		socraticConcepts: ['Onyomi in compounds vs Kunyomi standalone', 'Semantic radicals (氵, 言, 心)', 'Transitive を vs Intransitive が pairs'],
		offlineQuestions: [
			{
				q: 'Compare 「電気を消した」 and 「電気が消えた」. What is the difference in meaning, and which particle signals an intentional actor?',
				probe: 'Look at を (direct object) vs が (subject undergoing a change).',
				explain: '電気を消した = "(someone) turned off the light" (transitive + を). 電気が消えた = "the light went out" (intransitive + が).',
				accept: [/を|transitive|someone|turned off|went out|actor|agent/i]
			}
		]
	},
	{
		id: 'u12-fluency-syntax',
		order: 12,
		title: 'Fluency Syntax: Relative Clauses, Conditionals & Voice',
		jp: '複文・条件・敬語',
		stageLabel: 'Phase 5 · Real-World Fluency',
		estimatedMin: 10,
		brief: 'Synthesize everything into real Japanese: left-branching relative clauses, the 4 conditionals (と・ば・たら・なら), passive/causative voice, and Keigo.',
		keyPoint: 'Japanese modifiers always come BEFORE the noun they modify, and inside a relative clause は shifts to が.',
		items: pickKanji(['時', '分', '今', '前', '後', '天', '空', '心']),
		socraticGoal: 'Test parsing relative clauses (昨日私が買った本), distinguishing と/ば/たら/なら, suffering passive (雨に降られた), and respectful vs humble Keigo.',
		socraticConcepts: ['Relative clauses & は→が shift', 'Four conditionals (と/ば/たら/なら)', 'Passive & causative voice', 'Sonkeigo vs Kenjougo'],
		offlineQuestions: [
			{
				q: 'A friend says "I am going to Japan next month." You want to reply "If you go to Japan, Kyoto is great." Which conditional (と, ば, たら, なら) fits best and why?',
				probe: 'Which conditional picks up a contextual topic/assumption ("given that...") and pairs naturally with advice?',
				explain: 'なら (日本へ行くなら、京都がいいですよ). なら responds to a contextual assumption and works smoothly with advice.',
				accept: [/なら|nara/i]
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
