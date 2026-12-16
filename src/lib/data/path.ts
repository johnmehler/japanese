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
		estimatedMin: 8,
		brief: 'Build your first real Japanese sentences in pure hiragana using A は B です (polite) and だ (plain), paired with 18 essential N5 nouns for people, places, and everyday food & drink.',
		keyPoint: 'Japanese is verb-final: です/だ closes the sentence. We stay kana-first here — kanji will substitute in automatically once you learn them.',
		items: [
			{ id: 'v:watashi', kind: 'choice', category: 'vocab', prompt: 'わたし', kanjiPrompt: '私', requiredKanji: ['私'], answer: 'I, me', acceptedAnswers: ['I, me'], audioText: 'わたし', distractors: ['you', 'teacher', 'student', 'person'] },
			{ id: 'v:anata', kind: 'choice', category: 'vocab', prompt: 'あなた', answer: 'you', acceptedAnswers: ['you'], audioText: 'あなた', distractors: ['I, me', 'friend', 'person', 'teacher'] },
			{ id: 'v:hito', kind: 'choice', category: 'vocab', prompt: 'ひと', kanjiPrompt: '人', requiredKanji: ['人'], answer: 'person', acceptedAnswers: ['person'], audioText: 'ひと', distractors: ['friend', 'student', 'teacher', 'Japanese person'] },
			{ id: 'v:sensei', kind: 'choice', category: 'vocab', prompt: 'せんせい', kanjiPrompt: '先生', requiredKanji: ['先', '生'], answer: 'teacher', acceptedAnswers: ['teacher'], audioText: 'せんせい', distractors: ['student', 'friend', 'school', 'person'] },
			{ id: 'v:gakusei', kind: 'choice', category: 'vocab', prompt: 'がくせい', kanjiPrompt: '学生', requiredKanji: ['学', '生'], answer: 'student', acceptedAnswers: ['student'], audioText: 'がくせい', distractors: ['teacher', 'school', 'person', 'friend'] },
			{ id: 'v:tomodachi', kind: 'choice', category: 'vocab', prompt: 'ともだち', kanjiPrompt: '友だち', requiredKanji: ['友'], answer: 'friend', acceptedAnswers: ['friend'], audioText: 'ともだち', distractors: ['teacher', 'student', 'person', 'you'] },
			{ id: 'v:nihonjin', kind: 'choice', category: 'vocab', prompt: 'にほんじん', kanjiPrompt: '日本人', requiredKanji: ['日', '本', '人'], answer: 'Japanese person', acceptedAnswers: ['Japanese person'], audioText: 'にほんじん', distractors: ['Japan', 'teacher', 'student', 'person'] },
			{ id: 'v:nihon', kind: 'choice', category: 'vocab', prompt: 'にほん', kanjiPrompt: '日本', requiredKanji: ['日', '本'], answer: 'Japan', acceptedAnswers: ['Japan'], audioText: 'にほん', distractors: ['school', 'house, home', 'station', 'Japanese person'] },
			{ id: 'v:gakkou', kind: 'choice', category: 'vocab', prompt: 'がっこう', kanjiPrompt: '学校', requiredKanji: ['学', '校'], answer: 'school', acceptedAnswers: ['school'], audioText: 'がっこう', distractors: ['library', 'company', 'station', 'house, home'] },
			{ id: 'v:ie', kind: 'choice', category: 'vocab', prompt: 'いえ', kanjiPrompt: '家', requiredKanji: ['家'], answer: 'house, home', acceptedAnswers: ['house, home'], audioText: 'いえ', distractors: ['school', 'company', 'station', 'library'] },
			{ id: 'v:kaisha', kind: 'choice', category: 'vocab', prompt: 'かいしゃ', kanjiPrompt: '会社', requiredKanji: ['会', '社'], answer: 'company', acceptedAnswers: ['company'], audioText: 'かいしゃ', distractors: ['school', 'library', 'station', 'house, home'] },
			{ id: 'v:eki', kind: 'choice', category: 'vocab', prompt: 'えき', kanjiPrompt: '駅', requiredKanji: ['駅'], answer: 'station', acceptedAnswers: ['station'], audioText: 'えき', distractors: ['school', 'company', 'library', 'Japan'] },
			{ id: 'v:toshokan', kind: 'choice', category: 'vocab', prompt: 'としょかん', kanjiPrompt: '図書館', requiredKanji: ['図', '書', '館'], answer: 'library', acceptedAnswers: ['library'], audioText: 'としょかん', distractors: ['school', 'station', 'company', 'book'] },
			{ id: 'v:hon', kind: 'choice', category: 'vocab', prompt: 'ほん', kanjiPrompt: '本', requiredKanji: ['本'], answer: 'book', acceptedAnswers: ['book'], audioText: 'ほん', distractors: ['water', 'tea', 'bread', 'library'] },
			{ id: 'v:mizu', kind: 'choice', category: 'vocab', prompt: 'みず', kanjiPrompt: '水', requiredKanji: ['水'], answer: 'water', acceptedAnswers: ['water'], audioText: 'みず', distractors: ['tea', 'coffee', 'bread', 'book'] },
			{ id: 'v:ocha', kind: 'choice', category: 'vocab', prompt: 'おちゃ', kanjiPrompt: 'お茶', requiredKanji: ['茶'], answer: 'tea', acceptedAnswers: ['tea'], audioText: 'おちゃ', distractors: ['water', 'coffee', 'bread', 'book'] },
			{ id: 'v:koohii', kind: 'choice', category: 'vocab', prompt: 'コーヒー', answer: 'coffee', acceptedAnswers: ['coffee'], audioText: 'コーヒー', distractors: ['tea', 'water', 'bread', 'book'] },
			{ id: 'v:pan', kind: 'choice', category: 'vocab', prompt: 'パン', answer: 'bread', acceptedAnswers: ['bread'], audioText: 'パン', distractors: ['coffee', 'tea', 'water', 'book'] }
		],
		socraticGoal: 'Verify forming present affirmative (A は B です/だ) and present negative (じゃない/ではありません) noun sentences in kana, and why topic は is written は but read "wa". Do NOT test past tense yet.',
		socraticConcepts: ['A は B です / だ (present affirmative)', 'Negative じゃない / ではありません', 'Topic particle は (pronounced "wa")', 'Omission of obvious subjects'],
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
		estimatedMin: 8,
		brief: 'Master topic は vs focus が, direct object を, and static に vs action venue で using 12 essential N5 verbs and 6 everyday nouns in kana.',
		keyPoint: 'は frames a known topic; が spotlights new focus. に marks static location/destination; で marks where an action takes place or the means (e.g., でんしゃで).',
		items: [
			{ id: 'v:taberu', kind: 'choice', category: 'vocab', prompt: 'たべる', kanjiPrompt: '食べる', requiredKanji: ['食'], answer: 'to eat', acceptedAnswers: ['to eat'], audioText: 'たべる', distractors: ['to drink', 'to go', 'to buy', 'to read'] },
			{ id: 'v:nomu', kind: 'choice', category: 'vocab', prompt: 'のむ', kanjiPrompt: '飲む', requiredKanji: ['飲'], answer: 'to drink', acceptedAnswers: ['to drink'], audioText: 'のむ', distractors: ['to eat', 'to write', 'to buy', 'to listen, ask'] },
			{ id: 'v:iku', kind: 'choice', category: 'vocab', prompt: 'いく', kanjiPrompt: '行く', requiredKanji: ['行'], answer: 'to go', acceptedAnswers: ['to go'], audioText: 'いく', distractors: ['to come', 'to see, watch', 'to eat', 'to read'] },
			{ id: 'v:kuru', kind: 'choice', category: 'vocab', prompt: 'くる', kanjiPrompt: '来る', requiredKanji: ['来'], answer: 'to come', acceptedAnswers: ['to come'], audioText: 'くる', distractors: ['to go', 'to buy', 'to speak, talk', 'to drink'] },
			{ id: 'v:miru', kind: 'choice', category: 'vocab', prompt: 'みる', kanjiPrompt: '見る', requiredKanji: ['見'], answer: 'to see, watch', acceptedAnswers: ['to see, watch'], audioText: 'みる', distractors: ['to listen, ask', 'to read', 'to eat', 'to go'] },
			{ id: 'v:yomu', kind: 'choice', category: 'vocab', prompt: 'よむ', kanjiPrompt: '読む', requiredKanji: ['読'], answer: 'to read', acceptedAnswers: ['to read'], audioText: 'よむ', distractors: ['to write', 'to see, watch', 'to buy', 'to drink'] },
			{ id: 'v:kaku', kind: 'choice', category: 'vocab', prompt: 'かく', kanjiPrompt: '書く', requiredKanji: ['書'], answer: 'to write', acceptedAnswers: ['to write'], audioText: 'かく', distractors: ['to read', 'to listen, ask', 'to go', 'to study'] },
			{ id: 'v:kau', kind: 'choice', category: 'vocab', prompt: 'かう', kanjiPrompt: '買う', requiredKanji: ['買'], answer: 'to buy', acceptedAnswers: ['to buy'], audioText: 'かう', distractors: ['to eat', 'to read', 'to come', 'to do'] },
			{ id: 'v:kiku', kind: 'choice', category: 'vocab', prompt: 'きく', kanjiPrompt: '聞く', requiredKanji: ['聞'], answer: 'to listen, ask', acceptedAnswers: ['to listen, ask'], audioText: 'きく', distractors: ['to speak, talk', 'to see, watch', 'to write', 'to read'] },
			{ id: 'v:hanasu', kind: 'choice', category: 'vocab', prompt: 'はなす', kanjiPrompt: '話す', requiredKanji: ['話'], answer: 'to speak, talk', acceptedAnswers: ['to speak, talk'], audioText: 'はなす', distractors: ['to listen, ask', 'to write', 'to study', 'to read'] },
			{ id: 'v:suru', kind: 'choice', category: 'vocab', prompt: 'する', answer: 'to do', acceptedAnswers: ['to do'], audioText: 'する', distractors: ['to go', 'to come', 'to study', 'to buy'] },
			{ id: 'v:benkyousuru', kind: 'choice', category: 'vocab', prompt: 'べんきょうする', kanjiPrompt: '勉強する', requiredKanji: ['勉', '強'], answer: 'to study', acceptedAnswers: ['to study'], audioText: 'べんきょうする', distractors: ['to read', 'to write', 'to do', 'to speak, talk'] },
			{ id: 'v:densha', kind: 'choice', category: 'vocab', prompt: 'でんしゃ', kanjiPrompt: '電車', requiredKanji: ['電', '車'], answer: 'train', acceptedAnswers: ['train'], audioText: 'でんしゃ', distractors: ['car', 'station', 'park', 'movie'] },
			{ id: 'v:kuruma', kind: 'choice', category: 'vocab', prompt: 'くるま', kanjiPrompt: '車', requiredKanji: ['車'], answer: 'car', acceptedAnswers: ['car'], audioText: 'くるま', distractors: ['train', 'station', 'park', 'rice, meal'] },
			{ id: 'v:gohan', kind: 'choice', category: 'vocab', prompt: 'ごはん', kanjiPrompt: 'ご飯', requiredKanji: ['飯'], answer: 'rice, meal', acceptedAnswers: ['rice, meal'], audioText: 'ごはん', distractors: ['bread', 'tea', 'water', 'movie'] },
			{ id: 'v:eiga', kind: 'choice', category: 'vocab', prompt: 'えいが', kanjiPrompt: '映画', requiredKanji: ['映', '画'], answer: 'movie', acceptedAnswers: ['movie'], audioText: 'えいが', distractors: ['music', 'park', 'book', 'train'] },
			{ id: 'v:ongaku', kind: 'choice', category: 'vocab', prompt: 'おんがく', kanjiPrompt: '音楽', requiredKanji: ['音', '楽'], answer: 'music', acceptedAnswers: ['music'], audioText: 'おんがく', distractors: ['movie', 'book', 'park', 'rice, meal'] },
			{ id: 'v:kouen', kind: 'choice', category: 'vocab', prompt: 'こうえん', kanjiPrompt: '公園', requiredKanji: ['公', '園'], answer: 'park', acceptedAnswers: ['park'], audioText: 'こうえん', distractors: ['station', 'school', 'library', 'movie'] }
		],
		socraticGoal: 'Test は vs が focus contrast and に vs で location/means errors using kana-only sentences.',
		socraticConcepts: ['は topic vs が new focus', 'を direct object', 'で action venue & means vs に static existence/destination'],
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
		estimatedMin: 9,
		brief: 'Master N5 numbers, clock/calendar words, and your first 16 foundational kanji. Matching words in your reviews automatically upgrade from kana to kanji.',
		keyPoint: 'Every kanji unlocked here automatically substitutes into your vocabulary reviews (e.g., にほん → 日本, ほん → 本, みず → 水).',
		items: [
			...pickKanji(['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '百', '千', '万', '日', '月', '本']),
			{ id: 'v:ima', kind: 'choice', category: 'vocab', prompt: 'いま', kanjiPrompt: '今', requiredKanji: ['今'], answer: 'now', acceptedAnswers: ['now'], audioText: 'いま', distractors: ['today', 'tomorrow', 'yesterday', 'every day'] },
			{ id: 'v:kyou', kind: 'choice', category: 'vocab', prompt: 'きょう', kanjiPrompt: '今日', requiredKanji: ['今', '日'], answer: 'today', acceptedAnswers: ['today'], audioText: 'きょう', distractors: ['tomorrow', 'yesterday', 'now', 'morning'] },
			{ id: 'v:ashita', kind: 'choice', category: 'vocab', prompt: 'あした', kanjiPrompt: '明日', requiredKanji: ['明', '日'], answer: 'tomorrow', acceptedAnswers: ['tomorrow'], audioText: 'あした', distractors: ['today', 'yesterday', 'every day', 'night'] },
			{ id: 'v:kinou', kind: 'choice', category: 'vocab', prompt: 'きのう', kanjiPrompt: '昨日', requiredKanji: ['昨', '日'], answer: 'yesterday', acceptedAnswers: ['yesterday'], audioText: 'きのう', distractors: ['today', 'tomorrow', 'now', 'morning'] },
			{ id: 'v:mainichi', kind: 'choice', category: 'vocab', prompt: 'まいにち', kanjiPrompt: '毎日', requiredKanji: ['毎', '日'], answer: 'every day', acceptedAnswers: ['every day'], audioText: 'まいにち', distractors: ['every morning', 'today', 'yesterday', 'tomorrow'] },
			{ id: 'v:maiasa', kind: 'choice', category: 'vocab', prompt: 'まいあさ', kanjiPrompt: '毎朝', requiredKanji: ['毎', '朝'], answer: 'every morning', acceptedAnswers: ['every morning'], audioText: 'まいあさ', distractors: ['every day', 'morning', 'night', 'today'] },
			{ id: 'v:asa', kind: 'choice', category: 'vocab', prompt: 'あさ', kanjiPrompt: '朝', requiredKanji: ['朝'], answer: 'morning', acceptedAnswers: ['morning'], audioText: 'あさ', distractors: ['night', 'every morning', 'today', 'now'] },
			{ id: 'v:yoru', kind: 'choice', category: 'vocab', prompt: 'よる', kanjiPrompt: '夜', requiredKanji: ['夜'], answer: 'night', acceptedAnswers: ['night'], audioText: 'よる', distractors: ['morning', 'every day', 'yesterday', 'tomorrow'] }
		],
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
		estimatedMin: 9,
		brief: 'Master N5 past tense & verb conjugation (Ichidan vs Godan, ます/ません/ました/ませんでした, copula past でした/だった, plain ない/た, 〜ませんか/ましょう, 〜たい) plus 14 core N5 action kanji and 8 essential daily-routine verbs.',
		keyPoint: 'Ichidan drops る; Godan shifts the final vowel row (u → i for ます/たい, u → a for ない). Past tense uses ました/ませんでした for verbs and でした/だった for nouns. Watch sneaky Godan verbs like かえる and はいる!',
		items: [
			...pickKanji(['行', '来', '見', '食', '飲', '聞', '読', '書', '話', '買', '入', '出', '立', '言']),
			{ id: 'v:okiru', kind: 'choice', category: 'vocab', prompt: 'おきる', kanjiPrompt: '起きる', requiredKanji: ['起'], answer: 'to wake up', acceptedAnswers: ['to wake up'], audioText: 'おきる', distractors: ['to sleep', 'to return home', 'to enter', 'to meet'] },
			{ id: 'v:neru', kind: 'choice', category: 'vocab', prompt: 'ねる', kanjiPrompt: '寝る', requiredKanji: ['寝'], answer: 'to sleep', acceptedAnswers: ['to sleep'], audioText: 'ねる', distractors: ['to wake up', 'to leave, exit', 'to make', 'to turn off'] },
			{ id: 'v:kaeru', kind: 'choice', category: 'vocab', prompt: 'かえる', kanjiPrompt: '帰る', requiredKanji: ['帰'], answer: 'to return home', acceptedAnswers: ['to return home'], audioText: 'かえる', distractors: ['to enter', 'to leave, exit', 'to wake up', 'to meet'] },
			{ id: 'v:hairu', kind: 'choice', category: 'vocab', prompt: 'はいる', kanjiPrompt: '入る', requiredKanji: ['入'], answer: 'to enter', acceptedAnswers: ['to enter'], audioText: 'はいる', distractors: ['to leave, exit', 'to return home', 'to make', 'to sleep'] },
			{ id: 'v:deru', kind: 'choice', category: 'vocab', prompt: 'でる', kanjiPrompt: '出る', requiredKanji: ['出'], answer: 'to leave, exit', acceptedAnswers: ['to leave, exit'], audioText: 'でる', distractors: ['to enter', 'to return home', 'to wake up', 'to turn off'] },
			{ id: 'v:au', kind: 'choice', category: 'vocab', prompt: 'あう', kanjiPrompt: '会う', requiredKanji: ['会'], answer: 'to meet', acceptedAnswers: ['to meet'], audioText: 'あう', distractors: ['to make', 'to return home', 'to sleep', 'to enter'] },
			{ id: 'v:tsukuru', kind: 'choice', category: 'vocab', prompt: 'つくる', kanjiPrompt: '作る', requiredKanji: ['作'], answer: 'to make', acceptedAnswers: ['to make'], audioText: 'つくる', distractors: ['to turn off', 'to meet', 'to leave, exit', 'to wake up'] },
			{ id: 'v:kesu', kind: 'choice', category: 'vocab', prompt: 'けす', kanjiPrompt: '消す', requiredKanji: ['消'], answer: 'to turn off', acceptedAnswers: ['to turn off'], audioText: 'けす', distractors: ['to make', 'to sleep', 'to enter', 'to meet'] }
		],
		socraticGoal: 'Test N5 verb classes (たべる vs かえる), forming polite past/negative (ました/ませんでした and copula past でした/だった), 〜ましょう (let’s), and 〜たい (want to).',
		socraticConcepts: ['Ichidan vs Godan', 'ます / ません / ました / ませんでした', 'Copula past でした / だった', '〜ませんか / 〜ましょう', '〜たい (want to do)'],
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
		estimatedMin: 9,
		brief: 'Master the N5 て-form (てください, ている, てもいい, てはいけません) and い/な adjective past & negative forms, plus 14 N5 adjective/direction kanji and 10 core N5 adjectives.',
		keyPoint: 'On change-of-state verbs (けっこんする, しる, あく), ている means a resulting state. Watch な-adjective impostors like きれい and ゆうめい!',
		items: [
			...pickKanji(['大', '小', '新', '古', '高', '安', '長', '白', '多', '少', '上', '下', '中', '外']),
			{ id: 'v:ookii', kind: 'choice', category: 'vocab', prompt: 'おおきい', kanjiPrompt: '大きい', requiredKanji: ['大'], answer: 'big, large', acceptedAnswers: ['big, large'], audioText: 'おおきい', distractors: ['small', 'new', 'tall, expensive', 'cheap'] },
			{ id: 'v:chiisai', kind: 'choice', category: 'vocab', prompt: 'ちいさい', kanjiPrompt: '小さい', requiredKanji: ['小'], answer: 'small', acceptedAnswers: ['small'], audioText: 'ちいさい', distractors: ['big, large', 'old (things)', 'cheap', 'quiet'] },
			{ id: 'v:atarashii', kind: 'choice', category: 'vocab', prompt: 'あたらしい', kanjiPrompt: '新しい', requiredKanji: ['新'], answer: 'new', acceptedAnswers: ['new'], audioText: 'あたらしい', distractors: ['old (things)', 'big, large', 'clean, pretty', 'hot'] },
			{ id: 'v:furui', kind: 'choice', category: 'vocab', prompt: 'ふるい', kanjiPrompt: '古い', requiredKanji: ['古'], answer: 'old (things)', acceptedAnswers: ['old (things)'], audioText: 'ふるい', distractors: ['new', 'small', 'cheap', 'cold (to the touch)'] },
			{ id: 'v:takai', kind: 'choice', category: 'vocab', prompt: 'たかい', kanjiPrompt: '高い', requiredKanji: ['高'], answer: 'tall, expensive', acceptedAnswers: ['tall, expensive'], audioText: 'たかい', distractors: ['cheap', 'big, large', 'new', 'hot'] },
			{ id: 'v:yasui', kind: 'choice', category: 'vocab', prompt: 'やすい', kanjiPrompt: '安い', requiredKanji: ['安'], answer: 'cheap', acceptedAnswers: ['cheap'], audioText: 'やすい', distractors: ['tall, expensive', 'small', 'old (things)', 'quiet'] },
			{ id: 'v:tsumetai', kind: 'choice', category: 'vocab', prompt: 'つめたい', kanjiPrompt: '冷たい', requiredKanji: ['冷'], answer: 'cold (to the touch)', acceptedAnswers: ['cold (to the touch)'], audioText: 'つめたい', distractors: ['hot', 'cheap', 'clean, pretty', 'small'] },
			{ id: 'v:atsui', kind: 'choice', category: 'vocab', prompt: 'あつい', kanjiPrompt: '暑い', requiredKanji: ['暑'], answer: 'hot', acceptedAnswers: ['hot'], audioText: 'あつい', distractors: ['cold (to the touch)', 'tall, expensive', 'new', 'quiet'] },
			{ id: 'v:kirei', kind: 'choice', category: 'vocab', prompt: 'きれい', answer: 'clean, pretty', acceptedAnswers: ['clean, pretty'], audioText: 'きれい', distractors: ['quiet', 'new', 'cheap', 'small'] },
			{ id: 'v:shizuka', kind: 'choice', category: 'vocab', prompt: 'しずか', kanjiPrompt: '静か', requiredKanji: ['静'], answer: 'quiet', acceptedAnswers: ['quiet'], audioText: 'しずか', distractors: ['clean, pretty', 'old (things)', 'cold (to the touch)', 'big, large'] }
		],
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
		estimatedMin: 9,
		brief: 'Master the remaining essential N5 grammar (から/けど, より/一番, 〜ことができる, 〜まえに/あとで, 〜たり〜たり) plus 16 everyday N5 kanji and 9 core N5 everyday words.',
		keyPoint: 'Before 〜まえに use dictionary form (たべるまえに); before 〜あとで use た-form (たべたあとで).',
		items: [
			...pickKanji(['人', '子', '女', '男', '父', '母', '友', '先', '生', '学', '校', '語', '駅', '車', '電', '国']),
			{ id: 'v:mise', kind: 'choice', category: 'vocab', prompt: 'みせ', kanjiPrompt: '店', requiredKanji: ['店'], answer: 'shop, store', acceptedAnswers: ['shop, store'], audioText: 'みせ', distractors: ['work, job', 'electricity, light', 'apple', 'Japanese language'] },
			{ id: 'v:ringo', kind: 'choice', category: 'vocab', prompt: 'りんご', answer: 'apple', acceptedAnswers: ['apple'], audioText: 'りんご', distractors: ['shop, store', 'a little', 'rest, day off', 'electricity, light'] },
			{ id: 'v:sukoshi', kind: 'choice', category: 'vocab', prompt: 'すこし', kanjiPrompt: '少し', requiredKanji: ['少'], answer: 'a little', acceptedAnswers: ['a little'], audioText: 'すこし', distractors: ['always', 'after that', 'rest, day off', 'shop, store'] },
			{ id: 'v:itsumo', kind: 'choice', category: 'vocab', prompt: 'いつも', answer: 'always', acceptedAnswers: ['always'], audioText: 'いつも', distractors: ['a little', 'after that', 'every day', 'now'] },
			{ id: 'v:denki', kind: 'choice', category: 'vocab', prompt: 'でんき', kanjiPrompt: '電気', requiredKanji: ['電', '気'], answer: 'electricity, light', acceptedAnswers: ['electricity, light'], audioText: 'でんき', distractors: ['train', 'shop, store', 'work, job', 'Japanese language'] },
			{ id: 'v:nihongo', kind: 'choice', category: 'vocab', prompt: 'にほんご', kanjiPrompt: '日本語', requiredKanji: ['日', '本', '語'], answer: 'Japanese language', acceptedAnswers: ['Japanese language'], audioText: 'にほんご', distractors: ['Japan', 'Japanese person', 'work, job', 'shop, store'] },
			{ id: 'v:shigoto', kind: 'choice', category: 'vocab', prompt: 'しごと', kanjiPrompt: '仕事', requiredKanji: ['仕', '事'], answer: 'work, job', acceptedAnswers: ['work, job'], audioText: 'しごと', distractors: ['rest, day off', 'company', 'shop, store', 'Japanese language'] },
			{ id: 'v:yasumi', kind: 'choice', category: 'vocab', prompt: 'やすみ', kanjiPrompt: '休み', requiredKanji: ['休'], answer: 'rest, day off', acceptedAnswers: ['rest, day off'], audioText: 'やすみ', distractors: ['work, job', 'always', 'a little', 'after that'] },
			{ id: 'v:sorekara', kind: 'choice', category: 'vocab', prompt: 'それから', answer: 'after that', acceptedAnswers: ['after that'], audioText: 'それから', distractors: ['always', 'a little', 'together', 'today'] }
		],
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
		brief: 'Synthesize your N5 vocabulary, 80+ N5 kanji, and complete N5 grammar for real-world short passages and audio listening comprehension.',
		keyPoint: 'Track omitted subjects from context and read/listen for verb endings first — negation and tense always live at the end of a Japanese sentence.',
		items: [
			...pickKanji(['山', '川', '水', '火', '木', '金', '土', '天', '空', '雨', '花', '東', '西', '南', '北', '時', '分', '半', '年', '今', '前', '後', '週', '毎', '午', '円']),
			{ id: 'v:ame', kind: 'choice', category: 'vocab', prompt: 'あめ', kanjiPrompt: '雨', requiredKanji: ['雨'], answer: 'rain', acceptedAnswers: ['rain'], audioText: 'あめ', distractors: ['weather', 'river', 'mountain', 'flower'] },
			{ id: 'v:furu', kind: 'choice', category: 'vocab', prompt: 'ふる', kanjiPrompt: '降る', requiredKanji: ['降'], answer: 'to fall (rain/snow)', acceptedAnswers: ['to fall (rain/snow)'], audioText: 'ふる', distractors: ['rain', 'weather', 'to meet', 'to turn off'] },
			{ id: 'v:tenki', kind: 'choice', category: 'vocab', prompt: 'てんき', kanjiPrompt: '天気', requiredKanji: ['天', '気'], answer: 'weather', acceptedAnswers: ['weather'], audioText: 'てんき', distractors: ['rain', 'electricity, light', 'mountain', 'sea, ocean'] },
			{ id: 'v:yama', kind: 'choice', category: 'vocab', prompt: 'やま', kanjiPrompt: '山', requiredKanji: ['山'], answer: 'mountain', acceptedAnswers: ['mountain'], audioText: 'やま', distractors: ['river', 'sea, ocean', 'flower', 'rain'] },
			{ id: 'v:kawa', kind: 'choice', category: 'vocab', prompt: 'かわ', kanjiPrompt: '川', requiredKanji: ['川'], answer: 'river', acceptedAnswers: ['river'], audioText: 'かわ', distractors: ['mountain', 'sea, ocean', 'rain', 'weather'] },
			{ id: 'v:umi', kind: 'choice', category: 'vocab', prompt: 'うみ', kanjiPrompt: '海', requiredKanji: ['海'], answer: 'sea, ocean', acceptedAnswers: ['sea, ocean'], audioText: 'うみ', distractors: ['river', 'mountain', 'flower', 'rain'] },
			{ id: 'v:hana', kind: 'choice', category: 'vocab', prompt: 'はな', kanjiPrompt: '花', requiredKanji: ['花'], answer: 'flower', acceptedAnswers: ['flower'], audioText: 'はな', distractors: ['mountain', 'river', 'rain', 'weather'] },
			{ id: 'v:isshoni', kind: 'choice', category: 'vocab', prompt: 'いっしょに', kanjiPrompt: '一緒に', requiredKanji: ['一', '緒'], answer: 'together', acceptedAnswers: ['together'], audioText: 'いっしょに', distractors: ['after that', 'always', 'a little', 'every day'] }
		],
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
