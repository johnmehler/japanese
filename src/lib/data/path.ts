import { hiragana, hiraganaDakuten, hiraganaYoon, katakana } from './kana';
import { KANJI_LIST } from './kanji';

export type DrillKind = 'type' | 'choice';

export type LearningPillar = 'kana' | 'vocab' | 'grammar' | 'kanji' | 'reading-listening';

export interface LessonExample {
	jp: string;
	reading?: string;
	meaning: string;
	audio?: string;
}

export interface UnitLesson {
	id: string;
	title: string;
	pillar: LearningPillar;
	summary: string;
	examples: LessonExample[];
	watchOut?: string;
}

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
	pillars: LearningPillar[];
	estimatedMin: number;
	brief: string;
	keyPoint: string;
	lessons: UnitLesson[];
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

export const PILLAR_LABELS: Record<LearningPillar, string> = {
	kana: 'Kana',
	vocab: 'Vocab',
	grammar: 'Grammar & Concepts',
	kanji: 'Kanji',
	'reading-listening': 'Reading & Listening'
};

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
		n: ['nn'],
		ji: ['zi', 'di'],
		zu: ['du', 'dzu'],
		sha: ['sya'],
		shu: ['syu'],
		sho: ['syo'],
		cha: ['tya', 'cya'],
		chu: ['tyu', 'cyu'],
		cho: ['tyo', 'cyo'],
		ja: ['zya', 'jya'],
		ju: ['zyu', 'jyu'],
		jo: ['zyo', 'jyo']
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
	const kun = k.kunyomi[0];
	const on = k.onyomi[0] ? katakanaToHiragana(k.onyomi[0]) : undefined;
	const parts: string[] = [];
	const preferKunFirst = k.char === '四' || k.char === '七';
	if (KANJI_PRIMARY_AUDIO[k.char] && !preferKunFirst) {
		if (on) parts.push(`On: ${on}`);
		else parts.push(`On: ${KANJI_PRIMARY_AUDIO[k.char]}`);
		if (kun) parts.push(`Kun: ${kun}`);
	} else {
		if (kun) parts.push(`Kun: ${kun}`);
		if (on) parts.push(`On: ${on}`);
	}
	return parts.join(' · ');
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
		pillars: ['kana', 'grammar'],
		estimatedMin: 5,
		brief: 'Learn the 5 Japanese vowels and the K-row. Every Japanese syllable is built from these 5 crisp vowel sounds.',
		keyPoint: 'Every kana takes one equal rhythmic beat (mora). Vowels never glide like English.',
		lessons: [
			{
				id: 'u1-l1',
				title: 'The 5 Pure Vowels & Mora Rhythm',
				pillar: 'kana',
				summary:
					'Japanese has exactly 5 crisp vowels: あ (a), い (i), う (u), え (e), お (o). Unlike English, every single kana gets one equal rhythmic beat called a mora — doubled vowels hold for 2 full beats and change the word.',
				examples: [
					{ jp: 'あおい', reading: 'a-o-i (3 morae)', meaning: 'blue', audio: 'あおい' },
					{ jp: 'いえ', reading: 'i-e (2 morae)', meaning: 'house', audio: 'いえ' },
					{ jp: 'いいえ', reading: 'i-i-e (3 morae)', meaning: 'no', audio: 'いいえ' }
				],
				watchOut: 'Never slur two vowels into one English-style glide — あおい is 3 distinct beats (a-o-i), not 2.'
			},
			{
				id: 'u1-l2',
				title: 'The K-Row (か・き・く・け・こ)',
				pillar: 'kana',
				summary:
					'Add a clean "k" consonant in front of the 5 vowels: か (ka), き (ki), く (ku), け (ke), こ (ko). Combine them with vowels to decode real words immediately.',
				examples: [
					{ jp: 'いけ', reading: 'i-ke (2 morae)', meaning: 'pond', audio: 'いけ' },
					{ jp: 'かお', reading: 'ka-o (2 morae)', meaning: 'face', audio: 'かお' },
					{ jp: 'こえ', reading: 'ko-e (2 morae)', meaning: 'voice', audio: 'こえ' },
					{ jp: 'ここ', reading: 'ko-ko (2 morae)', meaning: 'here', audio: 'ここ' }
				]
			}
		],
		items: [
			...kanaItems(hiragana.slice(0, 10), 'hira'),
			{
				id: 'g:u1-mora-aoi',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How many equal rhythmic beats (morae) are in 「あおい」 (blue)?',
				subprompt: 'Count every kana character as one full beat.',
				answer: '3 beats (a-o-i)',
				acceptedAnswers: ['3 beats (a-o-i)'],
				audioText: 'あおい',
				distractors: ['1 beat (aoi)', '2 beats (ao-i)', '4 beats (a-o-i-i)']
			},
			{
				id: 'g:u1-read-koe',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How do you read 「こえ」 (voice) in romaji?',
				subprompt: 'K-row + pure vowel.',
				answer: 'koe',
				acceptedAnswers: ['koe'],
				audioText: 'こえ',
				distractors: ['kao', 'koko', 'ike']
			}
		],
		socraticGoal: 'Verify instant vowel + K-row reading and test mora timing intuition (e.g., あ vs ああ, いけ vs いえ, あおい).',
		socraticConcepts: ['5 pure vowels (a, i, u, e, o)', 'K-row (ka–ko)', 'Mora beat counting (あおい = 3 morae)', 'Reading words like いけ, かお, こえ, ここ'],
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
		pillars: ['kana', 'grammar'],
		estimatedMin: 6,
		brief: 'Master the next 15 hiragana, including the three consonant shifts: し (shi), ち (chi), and つ (tsu).',
		keyPoint: 'Notice the phonetic shifts: there is no "si", "ti", or "tu" in native Japanese — they shift to shi, chi, tsu.',
		lessons: [
			{
				id: 'u2-l1',
				title: 'The 3 Consonant Shifts: し・ち・つ',
				pillar: 'kana',
				summary:
					'The S-row and T-row have three built-in sound shifts: S + i becomes し (shi, not "si"), T + i becomes ち (chi, not "ti"), and T + u becomes つ (tsu, not "tu"). All other S, T, and N kana follow the regular pattern.',
				examples: [
					{ jp: 'した', reading: 'shi-ta', meaning: 'under / below', audio: 'した' },
					{ jp: 'なつ', reading: 'na-tsu', meaning: 'summer', audio: 'なつ' },
					{ jp: 'とけい', reading: 'to-ke-i', meaning: 'clock / watch', audio: 'とけい' }
				],
				watchOut: 'つ (tsu) is a single beat starting with a quick "ts" burst, like the end of "cats".'
			},
			{
				id: 'u2-l2',
				title: 'Early Look-Alikes: さ vs ち and ぬ vs ね',
				pillar: 'kana',
				summary:
					'さ (sa) opens to the left like a backwards 5; ち (chi) opens to the right like a real "5" (5 → chi!). Both ぬ (nu) and ね (ne) end with a bottom loop, but ぬ has two crossing curved strokes like noodles while ね has a straight vertical stem.',
				examples: [
					{ jp: 'いぬ', reading: 'i-nu', meaning: 'dog', audio: 'いぬ' },
					{ jp: 'ねこ', reading: 'ne-ko', meaning: 'cat', audio: 'ねこ' },
					{ jp: 'さかな', reading: 'sa-ka-na', meaning: 'fish', audio: 'さかな' }
				]
			}
		],
		items: [
			...kanaItems(hiragana.slice(10, 25), 'hira'),
			{
				id: 'g:u2-shift-tsu',
				kind: 'choice',
				category: 'grammar',
				prompt: 'Which 3 kana in the S and T rows break the regular consonant+vowel pattern?',
				subprompt: 'Phonetic shifts in native Japanese.',
				answer: 'し (shi), ち (chi), つ (tsu)',
				acceptedAnswers: ['し (shi), ち (chi), つ (tsu)'],
				audioText: '',
				distractors: ['さ (sa), た (ta), な (na)', 'す (su), て (te), の (no)', 'せ (se), と (to), に (ni)']
			},
			{
				id: 'g:u2-read-natsu',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How do you read 「なつ」 (summer) and 「いぬ」 (dog)?',
				subprompt: 'Watch the T-row shift and N-row look-alike.',
				answer: 'natsu / inu',
				acceptedAnswers: ['natsu / inu'],
				audioText: '',
				distractors: ['natu / ine', 'nachi / inu', 'natsu / ine']
			}
		],
		socraticGoal: 'Test recognition of S/T/N rows, especially look-alikes (さ vs ち, ぬ vs ね) and the し/ち/つ consonant shifts.',
		socraticConcepts: ['shi/chi/tsu consonant shifts', 'Look-alikes (さ vs ち, ぬ vs ね)', 'Reading words like した, なつ, いぬ, ねこ, とけい'],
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
		pillars: ['kana', 'grammar'],
		estimatedMin: 7,
		brief: 'Finish the remaining 21 base hiragana (H, M, Y, R, W, and syllabic ん) so you can read any basic hiragana word.',
		keyPoint: 'ん (n) is a full rhythmic beat on its own, and を (wo) is used almost exclusively as the object particle (pronounced "o").',
		lessons: [
			{
				id: 'u3-l1',
				title: 'Syllabic ん (Full Beat) & Particle を ("o")',
				pillar: 'kana',
				summary:
					'ん is the only standalone consonant in hiragana, and it takes one full rhythmic beat (mora) of its own. Meanwhile, を is typed "wo" on a keyboard, but in modern speech it is pronounced "o" and used almost exclusively as the direct-object particle.',
				examples: [
					{ jp: 'にほん', reading: 'ni-ho-n (3 morae)', meaning: 'Japan', audio: 'にほん' },
					{ jp: 'ほん', reading: 'ho-n (2 morae)', meaning: 'book', audio: 'ほん' },
					{ jp: 'ふね', reading: 'fu-ne (2 morae)', meaning: 'boat / ship', audio: 'ふね' }
				],
				watchOut: 'ふ is pronounced "fu" (gentle air between both lips, not English "hu" or teeth-on-lip "f").'
			},
			{
				id: 'u3-l2',
				title: 'Master Look-Alike Families',
				pillar: 'kana',
				summary:
					'Four visual pairs cause most early reading slips: わ (wa, clean curve) vs れ (re, kicks right) vs ね (ne, bottom loop); ぬ (nu, loop) vs め (me, no loop); は (ha, 1 top bar) vs ほ (ho, 2 top bars); る (ru, curled loop) vs ろ (ro, open end).',
				examples: [
					{ jp: 'わたし', reading: 'wa-ta-shi', meaning: 'I / me', audio: 'わたし' },
					{ jp: 'はな', reading: 'ha-na', meaning: 'flower', audio: 'はな' },
					{ jp: 'よる', reading: 'yo-ru', meaning: 'night', audio: 'よる' }
				]
			}
		],
		items: [
			...kanaItems(hiragana.slice(25), 'hira'),
			{
				id: 'g:u3-mora-nihon',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How many rhythmic beats (morae) are in 「にほん」 (Japan)?',
				subprompt: 'Does trailing ん get its own beat?',
				answer: '3 beats (ni-ho-n)',
				acceptedAnswers: ['3 beats (ni-ho-n)'],
				audioText: 'にほん',
				distractors: ['2 beats (ni-hon)', '1 beat (nihon)', '4 beats (ni-ho-o-n)']
			},
			{
				id: 'g:u3-wo-vs-o',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How is 「を」 pronounced in modern Japanese, and what is its main role?',
				subprompt: 'Compare を with お.',
				answer: 'Pronounced "o" — used almost exclusively as the object particle',
				acceptedAnswers: ['Pronounced "o" — used almost exclusively as the object particle'],
				audioText: '',
				distractors: [
					'Pronounced "wo" — used at the start of ordinary nouns',
					'Pronounced "wa" — used to mark the sentence topic',
					'Pronounced "n" — used at the end of syllables'
				]
			}
		],
		socraticGoal: 'Verify look-alike pairs (わ/れ/ね, ぬ/め, は/ほ, る/ろ), particle を vs お, and syllabic ん timing.',
		socraticConcepts: ['Look-alike discrimination (わ/れ/ね, ぬ/め, は/ほ, る/ろ)', 'Particle を vs お', 'Syllabic ん as 1 full mora'],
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
		jp: 'だくおん・ようおん・そくおん',
		stageLabel: 'Phase 1 · Sound & Script',
		pillars: ['kana', 'grammar'],
		estimatedMin: 6,
		brief: 'Learn systematic dakuten voicing (か→が, は→ば/ぱ), small yōon glides (きゃ・しょ), and why doubled vowels/っ change meaning.',
		keyPoint: 'Two dots (゛) voice a consonant; small ゃ/ゅ/ょ blend into 1 beat; small っ pauses for 1 beat before the next consonant.',
		lessons: [
			{
				id: 'u4-l1',
				title: 'Dakuten (゛) & Handakuten (゜) Voicing',
				pillar: 'kana',
				summary:
					'Adding two small marks (゛, dakuten) turns a voiceless consonant into its voiced twin systematically: K→G (か→が), S→Z (さ→ざ, し→じ), T→D (た→だ), and H→B (は→ば). Adding a small circle (゜, handakuten) to the H-row makes P (は→ぱ).',
				examples: [
					{ jp: 'か → が', reading: 'ka → ga', meaning: 'K-row voices to G-row', audio: 'かが' },
					{ jp: 'し → じ', reading: 'shi → ji', meaning: 'S-row voices to Z/J-row', audio: 'しじ' },
					{ jp: 'は → ば / ぱ', reading: 'ha → ba / pa', meaning: 'H-row takes both ゛(b) and ゜(p)', audio: 'はばぱ' }
				]
			},
			{
				id: 'u4-l2',
				title: 'Small Glides (ゃ/ゅ/ょ = 1 beat) vs Full Kana (2 beats)',
				pillar: 'kana',
				summary:
					'A small ゃ, ゅ, or ょ blends with the preceding i-column kana into ONE single glide beat (yōon): きゃ = kya (1 beat). A full-size や, ゆ, or よ stays TWO separate beats: きや = ki-ya (2 beats).',
				examples: [
					{ jp: 'びょういん', reading: 'byo-u-i-n (4 morae)', meaning: 'hospital', audio: 'びょういん' },
					{ jp: 'びよういん', reading: 'bi-yo-u-i-n (5 morae)', meaning: 'hair salon', audio: 'びよういん' },
					{ jp: 'きゃ vs きや', reading: 'kya (1 beat) vs ki-ya (2 beats)', meaning: 'size changes beat count', audio: 'きゃ' }
				],
				watchOut: 'Always inspect the size of ゃ/ゅ/ょ — confusing びょういん (4 beats) and びよういん (5 beats) turns "hospital" into "hair salon"!'
			},
			{
				id: 'u4-l3',
				title: 'Small っ Pause & Long Vowels',
				pillar: 'kana',
				summary:
					'Small っ (sokuon) is NOT pronounced "tsu" — it inserts a 1-beat silent hold before the next consonant (doubling that consonant in romaji). Likewise, an extra vowel kana doubles the vowel length for 1 full extra beat.',
				examples: [
					{ jp: 'きて vs きって', reading: 'ki-te (2) vs ki-t-te (3)', meaning: 'come vs postage stamp', audio: 'きって' },
					{ jp: 'おばさん vs おばあさん', reading: 'o-ba-sa-n (4) vs o-ba-a-sa-n (5)', meaning: 'aunt vs grandmother', audio: 'おばあさん' }
				]
			}
		],
		items: [
			...kanaItems(hiraganaDakuten, 'dak'),
			...kanaItems(
				hiraganaYoon.filter((k) =>
					['きゃ', 'きゅ', 'きょ', 'しゃ', 'しゅ', 'しょ', 'ちゃ', 'びょ'].includes(k.char)
				),
				'yoo'
			),
			{
				id: 'g:u4-glide-byouin',
				kind: 'choice',
				category: 'grammar',
				prompt: 'Compare 「びょういん」 (hospital) and 「びよういん」 (hair salon). How many beats does each have?',
				subprompt: 'Small ょ merges into 1 beat; full よ is its own beat.',
				answer: 'びょういん = 4 beats · びよういん = 5 beats',
				acceptedAnswers: ['びょういん = 4 beats · びよういん = 5 beats'],
				audioText: '',
				distractors: [
					'Both have 4 beats',
					'Both have 5 beats',
					'びょういん = 5 beats · びよういん = 4 beats'
				]
			},
			{
				id: 'g:u4-sokuon-kitte',
				kind: 'choice',
				category: 'grammar',
				prompt: 'What does the small 「っ」 do in 「きって」 (postage stamp)?',
				subprompt: 'Compare きって with きて (come).',
				answer: 'Adds a 1-beat pause before "t" (kitte, 3 beats)',
				acceptedAnswers: ['Adds a 1-beat pause before "t" (kitte, 3 beats)'],
				audioText: 'きって',
				distractors: [
					'Reads as "tsu" (kitsute, 3 beats)',
					'Extends the "i" vowel (kiite, 3 beats)',
					'Voices the "t" into "d" (kide, 2 beats)'
				]
			},
			{
				id: 'g:u4-voicing-h',
				kind: 'choice',
				category: 'grammar',
				prompt: 'Which kana row takes BOTH dakuten (゛) and handakuten (゜)?',
				subprompt: 'Two voicing marks on the same base row.',
				answer: 'H-row (は → ば / ぱ)',
				acceptedAnswers: ['H-row (は → ば / ぱ)'],
				audioText: '',
				distractors: [
					'K-row (か → が / か゜)',
					'S-row (さ → ざ / さ゜)',
					'T-row (た → だ / た゜)'
				]
			}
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
		pillars: ['kana', 'grammar'],
		estimatedMin: 7,
		brief: 'Master high-frequency katakana and the long vowel bar (ー) so you can instantly read menus, signs, and foreign loanwords.',
		keyPoint: 'Watch the twin traps: シ/ン sweep upward (vertical dots), while ツ/ソ sweep downward (horizontal dots).',
		lessons: [
			{
				id: 'u5-l1',
				title: 'Katakana & the Long Vowel Bar (ー)',
				pillar: 'kana',
				summary:
					'Katakana represents the exact same 46 sounds as hiragana, used for foreign loanwords, menus, signs, and emphasis. Instead of repeating a vowel character to lengthen it, katakana uses a horizontal dash 「ー」 that doubles the preceding vowel for 1 full extra beat.',
				examples: [
					{ jp: 'コーヒー', reading: 'ko-o-hi-i (4 morae)', meaning: 'coffee', audio: 'コーヒー' },
					{ jp: 'タクシー', reading: 'ta-ku-shi-i (4 morae)', meaning: 'taxi', audio: 'タクシー' },
					{ jp: 'テスト', reading: 'te-su-to (3 morae)', meaning: 'test', audio: 'テスト' }
				]
			},
			{
				id: 'u5-l2',
				title: 'The Twin Traps: シ/ン vs ツ/ソ',
				pillar: 'kana',
				summary:
					'シ (shi) and ン (n) have vertically stacked short strokes on the left and a long stroke sweeping UPWARD from the bottom-left (like a smile). ツ (tsu) and ソ (so) have horizontally side-by-side short strokes across the top and a long stroke sweeping DOWNWARD from the top-right.',
				examples: [
					{ jp: 'シ vs ツ', reading: 'shi (upward sweep) vs tsu (downward sweep)', meaning: 'vertical dots vs horizontal dots', audio: 'しつ' },
					{ jp: 'ン vs ソ', reading: 'n (upward sweep) vs so (downward sweep)', meaning: 'vertical dot vs top dot', audio: 'そん' }
				],
				watchOut: 'Think of the strokes matching hiragana direction: シ/ン align along the left edge; ツ/ソ hang from the top edge.'
			}
		],
		items: [
			...kanaItems(katakana, 'kata'),
			{
				id: 'g:u5-bar-taxi',
				kind: 'choice',
				category: 'grammar',
				prompt: 'What does the 「ー」 bar do in 「タクシー」 (taxi)?',
				subprompt: 'Katakana long vowel rule.',
				answer: 'Doubles the preceding "i" vowel for 1 extra beat (takushii)',
				acceptedAnswers: ['Doubles the preceding "i" vowel for 1 extra beat (takushii)'],
				audioText: 'タクシー',
				distractors: [
					'Inserts a silent pause like small っ',
					'Separates two different words',
					'Makes the consonant voiced like dakuten'
				]
			},
			{
				id: 'g:u5-shi-tsu',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How do you visually distinguish 「シ / ン」 from 「ツ / ソ」?',
				subprompt: 'Dot alignment and stroke sweep direction.',
				answer: 'シ/ン have stacked vertical dots & sweep upward; ツ/ソ have side-by-side dots & sweep downward',
				acceptedAnswers: ['シ/ン have stacked vertical dots & sweep upward; ツ/ソ have side-by-side dots & sweep downward'],
				audioText: '',
				distractors: [
					'シ/ン sweep downward from the top; ツ/ソ sweep upward from the bottom',
					'シ and ツ are identical in print and only differ by context',
					'シ/ン have 3 dots; ツ/ソ have 1 dot'
				]
			},
			{
				id: 'g:u5-read-test',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How do you read 「テスト」 (test) in romaji?',
				subprompt: 'Decode each katakana beat.',
				answer: 'tesuto',
				acceptedAnswers: ['tesuto'],
				audioText: 'テスト',
				distractors: ['chisuto', 'tesuko', 'sesuto']
			}
		],
		socraticGoal: 'Test decoding real katakana loanwords (コーヒー, テスト, タクシー) and the シ/ツ, ソ/ン distinction.',
		socraticConcepts: ['Katakana recognition', 'Long vowel bar ー', 'シ vs ツ and ソ vs ン'],
		offlineQuestions: [
			{
				q: 'Decode these Japanese loanwords: 「テスト」 (test) and 「タクシー」 (taxi). What does the ー bar in タクシー do?',
				probe: 'テ=te, ス=su, ト=to. タ=ta, ク=ku, シ=shi, ー extends the previous vowel.',
				explain: 'テスト = tesuto (test), タクシー = takushii (taxi). The bar ー doubles the preceding vowel sound.',
				accept: [/long|extend|double|stretch|vowel|beat|mora|takushii|タクシー/i]
			}
		]
	},
	{
		id: 'u6-copula-core-vocab',
		order: 6,
		title: 'First Sentences: Copula (Present & Past) & Core N5 Nouns',
		jp: 'だ・です（げんざい・かこ）',
		stageLabel: 'Phase 2 · Kana-First Grammar',
		pillars: ['vocab', 'grammar'],
		estimatedMin: 8,
		brief: 'Build your first real Japanese sentences in pure hiragana using the complete 4-way copula grid (です/じゃありません/でした/じゃありませんでした and plain だ/じゃない/だった/じゃなかった), yes/no questions with か, and 18 essential N5 nouns.',
		keyPoint: 'Japanese puts the copula at the end of the sentence — master all 4 cells (present/past × affirmative/negative) plus question particle か right away in pure kana.',
		lessons: [
			{
				id: 'u6-l1',
				title: 'Basic Sentence Frame: A は B です / だ & Question Particle か',
				pillar: 'grammar',
				summary:
					'Japanese puts the copula ("is/am/are") at the very end of the sentence: A は B です (polite) or A は B だ (plain/casual). Once the topic is obvious from context, Japanese normally omits "A は" completely. To turn any polite sentence into a yes/no question, simply add か at the very end (ですか).',
				examples: [
					{ jp: 'わたしは がくせいです。', meaning: 'I am a student. (polite)', audio: 'わたしは がくせいです。' },
					{ jp: 'わたしは がくせいだ。', meaning: 'I am a student. (plain)', audio: 'わたしは がくせいだ。' },
					{ jp: 'あなたは がくせいですか。', meaning: 'Are you a student? (polite yes/no question with か)', audio: 'あなたは がくせいですか。' },
					{ jp: 'にほんじんです。', meaning: '(I am) Japanese. (obvious subject omitted)', audio: 'にほんじんです。' }
				],
				watchOut: 'Never say だです together — pick either polite です or plain だ.'
			},
			{
				id: 'u6-l2',
				title: 'Topic Particle は (Pronounced "wa")',
				pillar: 'grammar',
				summary:
					'The topic particle marks "as for A..." and is ALWAYS written with the hiragana は (not わ), even though it is pronounced "wa". Inside normal words like ほん (book) or ひと (person), は/ひ/ほ keep their normal "h" sound.',
				examples: [
					{ jp: 'せんせいは にほんじんです。', reading: 'sensei WA nihonjin desu', meaning: 'As for the teacher, (they) are Japanese.', audio: 'せんせいは にほんじんです。' },
					{ jp: 'ともだちは がくせいです。', reading: 'tomodachi WA gakusei desu', meaning: 'As for my friend, (they) are a student.', audio: 'ともだちは がくせいです。' }
				]
			},
			{
				id: 'u6-l3',
				title: 'Present Negative: ではありません / じゃありません / じゃない',
				pillar: 'grammar',
				summary:
					'To say "A is NOT B" in the present tense, replace です with ではありません (formal polite), じゃありません (everyday polite), or じゃないです (soft polite). In plain/casual speech, replace だ with じゃない.',
				examples: [
					{ jp: 'わたしは せんせいではありません。', meaning: 'I am not a teacher. (formal polite)', audio: 'わたしは せんせいではありません。' },
					{ jp: 'わたしは がくせいじゃありません。', meaning: 'I am not a student. (polite)', audio: 'わたしは がくせいじゃありません。' },
					{ jp: 'ともだちは にほんじんじゃない。', meaning: 'My friend is not Japanese. (plain)', audio: 'ともだちは にほんじんじゃない。' }
				],
				watchOut: 'In everyday conversation じゃありません (or じゃないです) is standard polite; ではありません is more formal/written.'
			},
			{
				id: 'u6-l4',
				title: 'Past Tense Copula: でした / じゃありませんでした (Plain: だった / じゃなかった)',
				pillar: 'grammar',
				summary:
					'To say "A WAS B", swap です → でした (polite) or だ → だった (plain). To say "A WAS NOT B", add でした to the polite negative (じゃありませんでした / ではありませんでした) or swap じゃない → じゃなかった (plain). Together, these 4 forms complete the entire noun copula grid.',
				examples: [
					{ jp: 'わたしは がくせいでした。', meaning: 'I was a student. (polite past)', audio: 'わたしは がくせいでした。' },
					{ jp: 'わたしは せんせいじゃありませんでした。', meaning: 'I was not a teacher. (polite past negative)', audio: 'わたしは せんせいじゃありませんでした。' },
					{ jp: 'ともだちは がくせいだった。', meaning: 'My friend was a student. (plain past)', audio: 'ともだちは がくせいだった。' },
					{ jp: 'ともだちは にほんじんじゃなかった。', meaning: 'My friend was not Japanese. (plain past negative)', audio: 'ともだちは にほんじんじゃなかった。' }
				],
				watchOut: 'Never say ですした or だったです — polite past is always でした, and plain past is always だった.'
			}
		],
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
			{ id: 'v:pan', kind: 'choice', category: 'vocab', prompt: 'パン', answer: 'bread', acceptedAnswers: ['bread'], audioText: 'パン', distractors: ['coffee', 'tea', 'water', 'book'] },
			{
				id: 'g:u6-topic-wa',
				kind: 'choice',
				category: 'grammar',
				prompt: 'わたし (　) がくせいです。',
				subprompt: 'Choose the topic particle ("I am a student").',
				answer: 'は (pronounced "wa")',
				acceptedAnswers: ['は (pronounced "wa")'],
				audioText: '',
				distractors: ['わ', 'を', 'の']
			},
			{
				id: 'g:u6-polite-neg',
				kind: 'choice',
				category: 'grammar',
				prompt: 'Make 「わたしは せんせいです」 polite negative ("I am not a teacher").',
				subprompt: 'Present polite negative of です.',
				answer: 'わたしは せんせいではありません',
				acceptedAnswers: ['わたしは せんせいではありません'],
				audioText: '',
				distractors: [
					'わたしは せんせいだ',
					'わたしは せんせいじゃないだ',
					'わたしは せんせいですない'
				]
			},
			{
				id: 'g:u6-plain-neg',
				kind: 'choice',
				category: 'grammar',
				prompt: 'What is the plain/casual negative of 「がくせいだ」 ("is not a student")?',
				subprompt: 'Replace だ with the plain negative.',
				answer: 'がくせいじゃない',
				acceptedAnswers: ['がくせいじゃない'],
				audioText: '',
				distractors: ['がくせいです', 'がくせいだない', 'がくせいじゃだ']
			},
			{
				id: 'g:u6-copula-past',
				kind: 'choice',
				category: 'grammar',
				prompt: 'Turn 「わたしは がくせいです」 into polite past ("I was a student").',
				subprompt: 'Past polite form of です.',
				answer: 'わたしは がくせいでした',
				acceptedAnswers: ['わたしは がくせいでした'],
				audioText: 'わたしは がくせいでした',
				distractors: [
					'わたしは がくせいだったです',
					'わたしは がくせいですした',
					'わたしは がくせいじゃありません'
				]
			},
			{
				id: 'g:u6-copula-past-neg',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How do you say "I was not a teacher" in polite past negative?',
				subprompt: 'Add でした onto the polite negative.',
				answer: 'わたしは せんせいじゃありませんでした',
				acceptedAnswers: ['わたしは せんせいじゃありませんでした'],
				audioText: 'わたしは せんせいじゃありませんでした',
				distractors: [
					'わたしは せんせいじゃありません',
					'わたしは せんせいでしたない',
					'わたしは せんせいじゃないでした'
				]
			}
		],
		socraticGoal: 'Verify the complete 4-way copula grid in kana: present affirmative (です/だ), present negative (じゃありません/ではありません/じゃない), past affirmative (でした/だった), and past negative (じゃありませんでした/ではありませんでした/じゃなかった), plus topic は and subject omission. Do NOT quiz action verbs or other particles yet.',
		socraticConcepts: ['A は B です / だ (present affirmative)', 'Present negative: じゃありません / ではありません / じゃない', 'Past copula: でした / だった & じゃありませんでした / じゃなかった', 'Topic particle は (pronounced "wa") & subject omission'],
		offlineQuestions: [
			{
				q: 'Turn 「わたしは がくせいです」 ("I am a student") into polite past ("I was a student") AND polite past negative ("I was not a student").',
				probe: 'Swap です → でした for past, and add でした onto じゃありません (or ではありません) for past negative.',
				explain: 'わたしは がくせいでした (was a student) and わたしは がくせいじゃありませんでした / ではありませんでした (was not a student).',
				accept: [/でした.*(?:じゃ|では)ありませんでした|(?:じゃ|では)ありませんでした.*でした|deshita.*arimasendeshita/i]
			}
		]
	},
	{
		id: 'u7-particles-core',
		order: 7,
		title: 'Core Particles & First Polite Verbs (Present & Past)',
		jp: 'じょしと どうし（ます・ました）',
		stageLabel: 'Phase 2 · Kana-First Grammar',
		pillars: ['vocab', 'grammar'],
		estimatedMin: 9,
		brief: 'Master topic は vs focus が, direct object を, companion と, possessive の, destination に / へ vs action venue/means で, AND the polite 4-way verb tense grid (〜ます / 〜ません / 〜ました / 〜ませんでした) using 12 starter N5 verbs in kana.',
		keyPoint: 'は frames a topic; が spotlights focus; の links nouns ("A’s B"); に/へ mark destination; で marks action venue/means. All polite verbs end in 〜ます, 〜ません, 〜ました, or 〜ませんでした.',
		lessons: [
			{
				id: 'u7-l1',
				title: 'Topic は vs Focus が',
				pillar: 'grammar',
				summary:
					'は sets the stage ("as for X...") for something already known in conversation. が spotlights NEW or exhaustive focus ("*X* is the one who..."). If someone asks "Who is the teacher?", answer with が: わたしが せんせいです.',
				examples: [
					{ jp: 'わたしは せんせいです。', meaning: 'As for me, I am a teacher. (topic)', audio: 'わたしは せんせいです。' },
					{ jp: 'わたしが せんせいです。', meaning: '*I* am the teacher. (answering "Who is the teacher?")', audio: 'わたしが せんせいです。' }
				]
			},
			{
				id: 'u7-l2',
				title: 'Direct Object を, Companion と & Possessive の',
				pillar: 'grammar',
				summary:
					'Place を (pronounced "o") directly after the thing being acted upon. Place と ("with / and") after a person you do an action with (or between nouns in a complete list). Place の between two nouns to show possession or modification (A の B = "A’s B" or "B of A").',
				examples: [
					{ jp: 'ほんを よみます。', meaning: 'I read a book. (ほん = direct object)', audio: 'ほんを よみます。' },
					{ jp: 'わたしの ほんを よみます。', meaning: 'I read my book. (の links わたし + ほん)', audio: 'わたしの ほんを よみます。' },
					{ jp: 'ともだちと こうえんに いきます。', meaning: 'I go to the park with a friend.', audio: 'ともだちと こうえんに いきます。' },
					{ jp: 'パンと コーヒーを かいます。', meaning: 'I buy bread and coffee.', audio: 'パンと コーヒーを かいます。' }
				]
			},
			{
				id: 'u7-l3',
				title: 'Destination に / へ vs Action Venue & Means で',
				pillar: 'grammar',
				summary:
					'Use に (or directional へ, pronounced "e") for a destination you move toward (がっこうに / がっこうへ いきます). Use で for the venue where an active event takes place (としょかんで よみます) OR the tool/transport used (でんしゃで いきます = by train).',
				examples: [
					{ jp: 'がっこうに いきます。 / がっこうへ いきます。', reading: 'へ as a particle is pronounced "e"', meaning: 'I go to school. (destination → に or へ)', audio: 'がっこうへ いきます。' },
					{ jp: 'としょかんで ほんを よみます。', meaning: 'I read a book at the library. (action venue → で)', audio: 'としょかんで ほんを よみます。' },
					{ jp: 'でんしゃで えきに いきます。', meaning: 'I go to the station by train. (means → で)', audio: 'でんしゃで えきに いきます。' }
				],
				watchOut: 'Never use に or へ for an active venue: "としょかんに ほんを よみます" is wrong — reading is an action, so it MUST take で! And particle へ is always pronounced "e", never "he".'
			},
			{
				id: 'u7-l4',
				title: 'Polite Verb 4-Way Grid: 〜ます / 〜ません / 〜ました / 〜ませんでした',
				pillar: 'grammar',
				summary:
					'Japanese verbs do not change for "I/you/he/we" — they change at the end for tense (present/future vs past) and polarity (affirmative vs negative). Every polite verb uses the exact same 4 endings on its ます-stem: 〜ます (do / will do), 〜ません (do not), 〜ました (did), and 〜ませんでした (did not).',
				examples: [
					{ jp: 'たべます / たべません / たべました / たべませんでした', reading: 'from たべる (to eat)', meaning: 'eat / don’t eat / ate / didn’t eat', audio: 'たべました' },
					{ jp: 'としょかんで ほんを よみました。', reading: 'よむ → よみ + ました', meaning: 'I read a book at the library. (past)', audio: 'としょかんで ほんを よみました。' },
					{ jp: 'でんしゃで がっこうに いきました。', reading: 'いく → いき + ました', meaning: 'I went to school by train. (past)', audio: 'でんしゃで がっこうに いきました。' },
					{ jp: 'コーヒーを のみませんでした。', reading: 'のむ → のみ + ませんでした', meaning: 'I did not drink coffee. (past negative)', audio: 'コーヒーを のみませんでした。' }
				],
				watchOut: 'Starter ます-stems for this unit’s 12 verbs: たべる→たべ, みる→み, のむ→のみ, よむ→よみ, いく→いき, かく→かき, かう→かい, きく→きき, はなす→はなし, する→し, べんきょうする→べんきょうし, くる→き. (Full Godan/Ichidan rules and plain past た-form come in Unit 9!)'
			}
		],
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
			{ id: 'v:kouen', kind: 'choice', category: 'vocab', prompt: 'こうえん', kanjiPrompt: '公園', requiredKanji: ['公', '園'], answer: 'park', acceptedAnswers: ['park'], audioText: 'こうえん', distractors: ['station', 'school', 'library', 'movie'] },
			{
				id: 'g:u7-de-venue',
				kind: 'choice',
				category: 'grammar',
				prompt: 'としょかん (　) ほんを よみます。',
				subprompt: '"I read a book at the library" — action venue particle.',
				answer: 'で',
				acceptedAnswers: ['で'],
				audioText: '',
				distractors: ['に', 'を', 'と']
			},
			{
				id: 'g:u7-de-means',
				kind: 'choice',
				category: 'grammar',
				prompt: 'でんしゃ (　) がっこうに いきます。',
				subprompt: '"I go to school by train" — means of transport.',
				answer: 'で',
				acceptedAnswers: ['で'],
				audioText: '',
				distractors: ['に', 'が', 'を']
			},
			{
				id: 'g:u7-ga-focus',
				kind: 'choice',
				category: 'grammar',
				prompt: 'Someone asks "Who is the teacher?" Which sentence spotlights *I* as the answer?',
				subprompt: 'Topic は vs Focus が.',
				answer: 'わたしが せんせいです。',
				acceptedAnswers: ['わたしが せんせいです。'],
				audioText: '',
				distractors: [
					'わたしは せんせいです。',
					'わたしを せんせいです。',
					'わたしに せんせいです。'
				]
			},
			{
				id: 'g:u7-wo-object',
				kind: 'choice',
				category: 'grammar',
				prompt: 'おんがく (　) ききます。',
				subprompt: '"I listen to music" — direct object particle.',
				answer: 'を',
				acceptedAnswers: ['を'],
				audioText: '',
				distractors: ['は', 'に', 'で']
			},
			{
				id: 'g:u7-verb-pres-neg',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How do you say "I do not drink coffee" (polite present negative of のむ)?',
				subprompt: 'Swap 〜ます → 〜ません.',
				answer: 'コーヒーを のみません',
				acceptedAnswers: ['コーヒーを のみません'],
				audioText: 'コーヒーを のみません',
				distractors: [
					'コーヒーを のみませんでした',
					'コーヒーを のむません',
					'コーヒーを のみじゃない'
				]
			},
			{
				id: 'g:u7-verb-past',
				kind: 'choice',
				category: 'grammar',
				prompt: 'Turn 「ほんを よみます」 into polite past ("I read a book [past]").',
				subprompt: 'Swap 〜ます → 〜ました.',
				answer: 'ほんを よみました',
				acceptedAnswers: ['ほんを よみました'],
				audioText: 'ほんを よみました',
				distractors: [
					'ほんを よみません',
					'ほんを よむました',
					'ほんを よみでした'
				]
			},
			{
				id: 'g:u7-verb-past-neg',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How do you say "I did not go to school" (polite past negative of いく)?',
				subprompt: 'Swap 〜ます → 〜ませんでした.',
				answer: 'がっこうに いきませんでした',
				acceptedAnswers: ['がっこうに いきませんでした'],
				audioText: 'がっこうに いきませんでした',
				distractors: [
					'がっこうに いきません',
					'がっこうに いきました',
					'がっこうに いくませんでした'
				]
			}
		],
		socraticGoal: 'Test は vs が focus contrast, を direct object, と companion, の possessive, に/へ destination vs で venue/means, and the polite 4-way verb tense grid (〜ます / 〜ません / 〜ました / 〜ませんでした) on Unit 7 starter verbs in kana-only sentences. Do NOT test plain past (〜た), Ichidan/Godan terminology, or kanji yet.',
		socraticConcepts: ['は topic vs が new focus', 'を direct object, と companion & の possessive', 'で action venue & means vs に/へ destination', 'Polite verb 4-way grid: 〜ます / 〜ません / 〜ました / 〜ませんでした'],
		offlineQuestions: [
			{
				q: 'A learner writes 「がっこうに ほんを よみました」 ("I read a book at school"). Why is に wrong here, and how would you make the sentence negative ("I did not read a book at school")?',
				probe: 'Reading is an action at a venue (で, not に), and polite past negative replaces 〜ました with 〜ませんでした.',
				explain: 'Use で for action venue and 〜ませんでした for polite past negative: がっこうで ほんを よみませんでした.',
				accept: [/で.*ませんでした|ませんでした.*で|de.*masendeshita|masendeshita.*de/i]
			}
		]
	},
	{
		id: 'u8-first-kanji',
		order: 8,
		title: 'N5 Numbers, Time & First 20 Kanji',
		jp: '数・時間と基本漢字①',
		stageLabel: 'Phase 3 · JLPT N5 Kanji',
		pillars: ['kanji', 'vocab', 'grammar'],
		estimatedMin: 9,
		brief: 'Master Onyomi vs Kunyomi, N5 numbers, clock/calendar/money readings, and your first 20 foundational kanji (一–万, 日, 月, 本, 時, 半, 円, 毎). Matching words in your reviews automatically upgrade from kana to kanji.',
		keyPoint: 'Every kanji unlocked here automatically substitutes into your vocabulary reviews (e.g., にほん → 日本, ほん → 本).',
		lessons: [
			{
				id: 'u8-l1',
				title: 'Onyomi (音読み) vs Kunyomi (訓読み)',
				pillar: 'kanji',
				summary:
					'Most kanji have two types of readings. Onyomi ("sound reading", borrowed from Chinese) is normally used in multi-kanji compound words. Kunyomi ("meaning reading", native Japanese) is normally used when a kanji stands alone or has trailing hiragana.',
				examples: [
					{ jp: '日 (standalone) → ひ', reading: 'Kunyomi (native)', meaning: 'day / sun', audio: 'ひ' },
					{ jp: '日本 / 毎日 → にほん / まいにち', reading: 'Onyomi (compound)', meaning: 'Japan / every day', audio: 'にほん' },
					{ jp: '月 (standalone) → つき', reading: 'Kunyomi (native)', meaning: 'moon', audio: 'つき' },
					{ jp: '本 (standalone) → ほん', reading: 'Onyomi exception', meaning: 'book (some nouns & numbers use Onyomi alone)', audio: 'ほん' }
				],
				watchOut: 'Numbers (一 いち, 二 に, 三 さん) and a few nouns like 本 (ほん) use Onyomi even by themselves. Every kanji card below labels On: and Kun: explicitly.'
			},
			{
				id: 'u8-l2',
				title: 'Irregular Time, Date & Money Readings',
				pillar: 'grammar',
				summary:
					'Hours attach 〜時 (じ), half-past adds 半 (はん), and yen is 円 (えん). Memorize the 3 shortened hour readings and 3 hundred sound shifts — they appear constantly on exams and in daily life.',
				examples: [
					{ jp: '四時 / 七時 / 九時', reading: 'よじ / しちじ / くじ', meaning: '4:00 / 7:00 / 9:00 (NOT よんじ or きゅうじ)', audio: 'よじ' },
					{ jp: '三時半', reading: 'さんじはん', meaning: '3:30 (half past 3)', audio: 'さんじはん' },
					{ jp: '百円 / 三百 / 六百 / 八百', reading: 'ひゃくえん / さんびゃく / ろっぴゃく / はっぴゃく', meaning: '100 yen / 300 / 600 / 800', audio: 'さんびゃく' },
					{ jp: '一日', reading: 'ついたち (1st of month) / いちにち (1 day)', meaning: 'two distinct readings depending on meaning', audio: 'いちにち' },
					{ jp: 'きのう 七時に 本を よみました。', reading: 'きのう しちじに ほんを よみました', meaning: 'Yesterday I read a book at 7:00. (clock time takes に; きのう takes no に)', audio: 'きのう しちじに ほんを よみました。' }
				],
				watchOut: '4 o’clock is always よじ (never よんじ), and 9 o’clock is always くじ (never きゅうじ). Specific clock times take に (七時に), while relative days (きょう・あした・きのう・まいにち) do NOT take に.'
			}
		],
		items: [
			...pickKanji(['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '百', '千', '万', '日', '月', '本', '時', '半', '円', '毎']),
			{ id: 'v:ima', kind: 'choice', category: 'vocab', prompt: 'いま', kanjiPrompt: '今', requiredKanji: ['今'], answer: 'now', acceptedAnswers: ['now'], audioText: 'いま', distractors: ['today', 'tomorrow', 'yesterday', 'every day'] },
			{ id: 'v:kyou', kind: 'choice', category: 'vocab', prompt: 'きょう', kanjiPrompt: '今日', requiredKanji: ['今', '日'], answer: 'today', acceptedAnswers: ['today'], audioText: 'きょう', distractors: ['tomorrow', 'yesterday', 'now', 'morning'] },
			{ id: 'v:ashita', kind: 'choice', category: 'vocab', prompt: 'あした', kanjiPrompt: '明日', requiredKanji: ['明', '日'], answer: 'tomorrow', acceptedAnswers: ['tomorrow'], audioText: 'あした', distractors: ['today', 'yesterday', 'every day', 'night'] },
			{ id: 'v:kinou', kind: 'choice', category: 'vocab', prompt: 'きのう', kanjiPrompt: '昨日', requiredKanji: ['昨', '日'], answer: 'yesterday', acceptedAnswers: ['yesterday'], audioText: 'きのう', distractors: ['today', 'tomorrow', 'now', 'morning'] },
			{ id: 'v:mainichi', kind: 'choice', category: 'vocab', prompt: 'まいにち', kanjiPrompt: '毎日', requiredKanji: ['毎', '日'], answer: 'every day', acceptedAnswers: ['every day'], audioText: 'まいにち', distractors: ['every morning', 'today', 'yesterday', 'tomorrow'] },
			{ id: 'v:maiasa', kind: 'choice', category: 'vocab', prompt: 'まいあさ', kanjiPrompt: '毎朝', requiredKanji: ['毎', '朝'], answer: 'every morning', acceptedAnswers: ['every morning'], audioText: 'まいあさ', distractors: ['every day', 'morning', 'night', 'today'] },
			{ id: 'v:asa', kind: 'choice', category: 'vocab', prompt: 'あさ', kanjiPrompt: '朝', requiredKanji: ['朝'], answer: 'morning', acceptedAnswers: ['morning'], audioText: 'あさ', distractors: ['night', 'every morning', 'today', 'now'] },
			{ id: 'v:yoru', kind: 'choice', category: 'vocab', prompt: 'よる', kanjiPrompt: '夜', requiredKanji: ['夜'], answer: 'night', acceptedAnswers: ['night'], audioText: 'よる', distractors: ['morning', 'every day', 'yesterday', 'tomorrow'] },
			{
				id: 'g:u8-onyomi-rule',
				kind: 'choice',
				category: 'grammar',
				prompt: 'When does a kanji usually use Onyomi (音読み) vs Kunyomi (訓読み)?',
				subprompt: 'Core kanji reading rule.',
				answer: 'Onyomi in multi-kanji compounds · Kunyomi standalone or with trailing hiragana',
				acceptedAnswers: ['Onyomi in multi-kanji compounds · Kunyomi standalone or with trailing hiragana'],
				audioText: '',
				distractors: [
					'Kunyomi in multi-kanji compounds · Onyomi standalone',
					'Onyomi is only for verbs · Kunyomi is only for numbers',
					'Onyomi is always written in hiragana · Kunyomi is only for katakana'
				]
			},
			{
				id: 'g:u8-yoji',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How is 「四時」 (4 o’clock) read in hiragana?',
				subprompt: 'Shortened irregular hour reading.',
				answer: 'よじ',
				acceptedAnswers: ['よじ'],
				audioText: '',
				distractors: ['よんじ', 'しじ', 'よつじ']
			},
			{
				id: 'g:u8-kuji',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How is 「九時」 (9 o’clock) read in hiragana?',
				subprompt: 'Shortened irregular hour reading.',
				answer: 'くじ',
				acceptedAnswers: ['くじ'],
				audioText: '',
				distractors: ['きゅうじ', 'ここのじ', 'ぐじ']
			},
			{
				id: 'g:u8-sanbyaku',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How is 「三百円」 (300 yen) read in hiragana?',
				subprompt: 'Watch the sound shift on 300.',
				answer: 'さんびゃくえん',
				acceptedAnswers: ['さんびゃくえん'],
				audioText: '',
				distractors: ['さんひゃくえん', 'さんぴゃくえん', 'みっひゃくえん']
			},
			{
				id: 'g:u8-sanjihan',
				kind: 'choice',
				category: 'grammar',
				prompt: 'What does 「三時半 (さんじはん)」 mean?',
				subprompt: '半 (はん) = half past.',
				answer: '3:30',
				acceptedAnswers: ['3:30'],
				audioText: 'さんじはん',
				distractors: ['3:00', '3:15', '300 yen']
			}
		],
		socraticGoal: 'Test Onyomi vs Kunyomi intuition (standalone 日 ひ / 月 つき vs compounds 日本 / 毎日, plus 本 exception), irregular time/money readings (四時 よじ, 九時 くじ, 三時半 さんじはん, 三百 さんびゃく, 百円 ひゃくえん, 一日), and time expressions (きのう/きょう/あした/まいにち). Use only polite present/past forms taught in Units 6–7 (if known) — NEVER test plain past (〜た), Ichidan/Godan rules, 〜たい, 〜て form, or adjectives yet.',
		socraticConcepts: ['Onyomi (compounds) vs Kunyomi (standalone/okurigana)', 'Time/money readings (よじ, しちじ, くじ, さんじはん, さんびゃく, ひゃくえん)', 'Reading 日本, 本, 一日', 'Clock time + に vs relative day words (きのう/きょう/あした) with no に'],
		offlineQuestions: [
			{
				q: 'How is 「四時」 (4 o’clock) read in hiragana, and why is it NOT 「よんじ」?',
				probe: '4 o’clock uses the shortened reading of 四.',
				explain: 'よじ (4 o’clock), just like 九時 is くじ and 七時 is しちじ.',
				accept: [/よじ|yoji/i]
			},
			{
				q: 'Why is 日 read ひ by itself, but にち in 毎日 (まいにち)? Which reading type is each?',
				probe: 'Standalone kanji usually take native Kunyomi; multi-kanji compounds take Chinese-derived Onyomi.',
				explain: 'ひ is Kunyomi (standalone native reading), while にち is Onyomi (used in compounds like 毎日).',
				accept: [/kun|on|compound|standalone/i]
			}
		]
	},
	{
		id: 'u9-verbs-conjugation',
		order: 9,
		title: 'N5 Verb Engine (Godan/Ichidan, Plain Past & 〜たい) & Action Kanji',
		jp: 'N5動詞活用（五段・一段・普通形）と漢字②',
		stageLabel: 'Phase 3 · JLPT N5 Grammar & Kanji',
		pillars: ['kanji', 'vocab', 'grammar'],
		estimatedMin: 9,
		brief: 'Master how Japanese verb stems actually work: Ichidan vs Godan classification (including sneaky かえる/はいる), plain verb forms (〜ない, 〜た, 〜なかった), invitations/desires (〜ませんか/ましょう/たい), plus 14 core N5 action kanji and 8 daily-routine verbs.',
		keyPoint: 'Ichidan drops る; Godan shifts the final vowel row (u → i for ます/たい, u → a for ない). Plain past た-form uses the exact same sound changes you will reuse for て-form in Unit 10.',
		lessons: [
			{
				id: 'u9-l1',
				title: 'Ichidan (る-Verbs) vs Godan (う-Verbs)',
				pillar: 'grammar',
				summary:
					'Now unlock the system behind the ます-stems you started using in Unit 7: Ichidan verbs (ending in -iru/-eru) simply drop る. Godan verbs shift their final u-row kana to the matching i-row kana (く→き, む→み, す→し, る→り, う→い). Two irregulars: する→します, くる→きます.',
				examples: [
					{ jp: '食べる → 食べます', reading: 'たべる → たべます (Ichidan: drop る)', meaning: 'to eat', audio: 'たべます' },
					{ jp: '飲む → 飲みます', reading: 'のむ → のみます (Godan: む→み)', meaning: 'to drink', audio: 'のみます' },
					{ jp: 'かえる → かえります', reading: 'Sneaky Godan: る→り', meaning: 'to return home', audio: 'かえります' },
					{ jp: '入る → 入ります', reading: 'はいる → はいります (Sneaky Godan: る→り)', meaning: 'to enter', audio: 'はいります' }
				],
				watchOut: 'かえる (return home) and はいる (enter) end in -eru/-iru, but they are Godan verbs! Say かえります and はいります (never かえます/はいます).'
			},
			{
				id: 'u9-l2',
				title: 'Plain Verb Forms: 〜ない (Negative) & 〜た / 〜なかった (Plain Past)',
				pillar: 'grammar',
				summary:
					'For plain negative (〜ない): Ichidan drops る+ない (たべない); Godan shifts u→a+ない (のまない, いかない; final う shifts to わ as in かわない). For plain past negative, swap 〜ない → 〜なかった (たべなかった, いかなかった). For plain past (〜た): Ichidan drops る+た (たべた); Godan shifts う/つ/る→った (かった, かえった), む/ぶ/ぬ→んだ (のんだ, よんだ), く→いた (かいた; exception 行く→行った), す→した (はなした); irregulars する→した, 来る→きた.',
				examples: [
					{ jp: '食べる → 食べない / 食べた / 食べなかった', reading: 'たべる → たべない / たべた / たべなかった', meaning: 'eat → don’t eat / ate / didn’t eat (plain)', audio: 'たべた' },
					{ jp: '飲む → 飲まない / 飲んだ', reading: 'のむ → のまない / のんだ', meaning: 'drink → don’t drink / drank (plain)', audio: 'のんだ' },
					{ jp: '買う → 買わない / 買った', reading: 'かう → かわない / かった (う→わ before ない)', meaning: 'buy → don’t buy / bought (plain)', audio: 'かわない' },
					{ jp: '行く → 行かない / 行った', reading: 'いく → いかない / いった (key た-form exception!)', meaning: 'go → don’t go / went (plain)', audio: 'いった' }
				],
				watchOut: 'Two classic traps: う-ending Godan verbs take わ before ない (買う → 買わない, never 買あない), and 行く becomes 行った (never 行いた)!'
			},
			{
				id: 'u9-l3',
				title: 'Invitations & Desires: 〜ませんか / 〜ましょう / 〜たい',
				pillar: 'grammar',
				summary:
					'Attach all three directly to the polite ます-stem: 〜ませんか politely invites ("Won’t you...?"), 〜ましょう suggests ("Let’s...!"), and 〜たいです expresses desire ("I want to..."). Also note the particle for 会う (あう, to meet): mark the person you meet with に (ともだちに あいます).',
				examples: [
					{ jp: 'コーヒーを 飲みませんか。', reading: 'コーヒーを のみませんか', meaning: 'Won’t you drink coffee?', audio: 'コーヒーを のみませんか。' },
					{ jp: 'ともだちと 行きましょう。', reading: 'ともだちと いきましょう', meaning: 'Let’s go with a friend.', audio: 'ともだちと いきましょう。' },
					{ jp: 'いえに かえりたいです。', reading: 'いえに かえりたいです', meaning: 'I want to return home.', audio: 'いえに かえりたいです。' },
					{ jp: 'えきで ともだちに あいました。', reading: 'えきで ともだちに あいました', meaning: 'I met a friend at the station. (meet someone → に)', audio: 'えきで ともだちに あいました。' }
				]
			}
		],
		items: [
			...pickKanji(['行', '来', '見', '食', '飲', '聞', '読', '書', '話', '買', '入', '出', '立', '言']),
			{ id: 'v:okiru', kind: 'choice', category: 'vocab', prompt: 'おきる', kanjiPrompt: '起きる', requiredKanji: ['起'], answer: 'to wake up', acceptedAnswers: ['to wake up'], audioText: 'おきる', distractors: ['to sleep', 'to return home', 'to enter', 'to meet'] },
			{ id: 'v:neru', kind: 'choice', category: 'vocab', prompt: 'ねる', kanjiPrompt: '寝る', requiredKanji: ['寝'], answer: 'to sleep', acceptedAnswers: ['to sleep'], audioText: 'ねる', distractors: ['to wake up', 'to leave, exit', 'to make', 'to turn off'] },
			{ id: 'v:kaeru', kind: 'choice', category: 'vocab', prompt: 'かえる', kanjiPrompt: '帰る', requiredKanji: ['帰'], answer: 'to return home', acceptedAnswers: ['to return home'], audioText: 'かえる', distractors: ['to enter', 'to leave, exit', 'to wake up', 'to meet'] },
			{ id: 'v:hairu', kind: 'choice', category: 'vocab', prompt: 'はいる', kanjiPrompt: '入る', requiredKanji: ['入'], answer: 'to enter', acceptedAnswers: ['to enter'], audioText: 'はいる', distractors: ['to leave, exit', 'to return home', 'to make', 'to sleep'] },
			{ id: 'v:deru', kind: 'choice', category: 'vocab', prompt: 'でる', kanjiPrompt: '出る', requiredKanji: ['出'], answer: 'to leave, exit', acceptedAnswers: ['to leave, exit'], audioText: 'でる', distractors: ['to enter', 'to return home', 'to wake up', 'to turn off'] },
			{ id: 'v:au', kind: 'choice', category: 'vocab', prompt: 'あう', kanjiPrompt: '会う', requiredKanji: ['会'], answer: 'to meet', acceptedAnswers: ['to meet'], audioText: 'あう', distractors: ['to make', 'to return home', 'to sleep', 'to enter'] },
			{ id: 'v:tsukuru', kind: 'choice', category: 'vocab', prompt: 'つくる', kanjiPrompt: '作る', requiredKanji: ['作'], answer: 'to make', acceptedAnswers: ['to make'], audioText: 'つくる', distractors: ['to turn off', 'to meet', 'to leave, exit', 'to wake up'] },
			{ id: 'v:kesu', kind: 'choice', category: 'vocab', prompt: 'けす', kanjiPrompt: '消す', requiredKanji: ['消'], answer: 'to turn off', acceptedAnswers: ['to turn off'], audioText: 'けす', distractors: ['to make', 'to sleep', 'to enter', 'to meet'] },
			{
				id: 'g:u9-kaeru-masu',
				kind: 'choice',
				category: 'grammar',
				prompt: 'What is the polite ます-form of 「かえる」 (to return home)?',
				subprompt: 'Watch out — かえる is a sneaky Godan verb.',
				answer: 'かえります',
				acceptedAnswers: ['かえります'],
				audioText: '',
				distractors: ['かえます', 'かえるます', 'かえらます']
			},
			{
				id: 'g:u9-plain-past-iku',
				kind: 'choice',
				category: 'grammar',
				prompt: 'What is the plain past (た-form) of 「行く (いく)」 ("went")?',
				subprompt: 'Watch the famous く-verb exception.',
				answer: '行った (いった)',
				acceptedAnswers: ['行った (いった)'],
				audioText: 'いった',
				distractors: [
					'行いた (いいた)',
					'行んだ (いんだ)',
					'行きた (いきた)'
				]
			},
			{
				id: 'g:u9-mashou',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How do you say "Let’s go!" using 〜ましょう?',
				subprompt: 'Attach 〜ましょう to the ます-stem of 行く (いく).',
				answer: '行きましょう (いきましょう)',
				acceptedAnswers: ['行きましょう (いきましょう)'],
				audioText: 'いきましょう',
				distractors: ['行くましょう (いくましょう)', '行かましょう (いかましょう)', '行きたいです (いきたいです)']
			},
			{
				id: 'g:u9-tai-form',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How do you say "I want to drink water" using 〜たい?',
				subprompt: 'Attach 〜たいです to the ます-stem of 飲む (のむ).',
				answer: 'みずを のみたいです',
				acceptedAnswers: ['みずを のみたいです'],
				audioText: '',
				distractors: ['みずを のむたいです', 'みずを のまたいです', 'みずを のみましょう']
			},
			{
				id: 'g:u9-plain-neg',
				kind: 'choice',
				category: 'grammar',
				prompt: 'What is the plain negative (〜ない) of 「買う (かう)」 ("don’t buy")?',
				subprompt: 'Watch the う-ending Godan rule.',
				answer: '買わない (かわない)',
				acceptedAnswers: ['買わない (かわない)'],
				audioText: 'かわない',
				distractors: ['買あない (かあない)', '買いない (かいない)', '買ない (かない)']
			},
			{
				id: 'g:u9-plain-past',
				kind: 'choice',
				category: 'grammar',
				prompt: 'What is the plain past (た-form) of 「飲む (のむ)」 ("drank")?',
				subprompt: 'Godan む / ぶ / ぬ sound change.',
				answer: '飲んだ (のんだ)',
				acceptedAnswers: ['飲んだ (のんだ)'],
				audioText: 'のんだ',
				distractors: ['飲た (のた)', '飲いた (のいた)', '飲った (のった)']
			}
		],
		socraticGoal: 'Test N5 verb classes (たべる vs かえる/はいる), plain negative (〜ない, including 買う→買わない), plain past (〜た / 〜なかった, including 飲む→飲んだ & 行く→行った), and 〜ませんか / 〜ましょう / 〜たい.',
		socraticConcepts: ['Ichidan vs Godan (including sneaky かえる/はいる)', 'Plain negative 〜ない (including う→わ)', 'Plain past 〜た / 〜なかった (including 行く→行った)', '〜ませんか / 〜ましょう / 〜たい'],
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
		pillars: ['kanji', 'vocab', 'grammar'],
		estimatedMin: 9,
		brief: 'Master the N5 て-form (てください, ている, てもいい, てはいけません) and い/な adjective past & negative forms, plus 14 N5 adjective/direction kanji and 10 core N5 adjectives.',
		keyPoint: 'On change-of-state verbs (けっこんする, しる, あく), ている means a resulting state. Watch な-adjective impostors like きれい!',
		lessons: [
			{
				id: 'u10-l1',
				title: 'The て-Form Sound Changes',
				pillar: 'grammar',
				summary:
					'Ichidan verbs simply drop る and add て (食べる→食べて). Godan verbs follow 4 sound groups by their dictionary ending: う/つ/る → って (買う→買って), む/ぶ/ぬ → んで (飲む→飲んで, 読む→読んで), く → いて (書く→書いて), ぐ → いで, す → して (話す→話して). Irregulars: する→して, 来る→来て.',
				examples: [
					{ jp: '飲む → 飲んで', reading: 'のむ → のんで (む/ぶ/ぬ → んで)', meaning: 'drink (て-form)', audio: 'のんで' },
					{ jp: '書く → 書いて', reading: 'かく → かいて (く → いて)', meaning: 'write (て-form)', audio: 'かいて' },
					{ jp: '行く → 行って', reading: 'いく → いって (key exception!)', meaning: 'go (て-form)', audio: 'いって' }
				],
				watchOut: '行く (いく) is the single famous exception to く→いて: it becomes 行って (いって), NEVER いいて!'
			},
			{
				id: 'u10-l2',
				title: 'Essential て-Form Patterns & Sequential Chaining',
				pillar: 'grammar',
				summary:
					'Once you can make て-form, five everyday N5 structures unlock instantly: てください (polite request), ている (ongoing action OR resulting state), てもいいです (permission "may"), てはいけません (prohibition "must not"), and sequential chaining ("do A, then do B": V1-て、V2).',
				examples: [
					{ jp: 'ここに 書(か)いてください。', reading: 'ここにかいてください', meaning: 'Please write here.', audio: 'ここにかいてください。' },
					{ jp: 'いま 本を 読(よ)んでいます。', reading: 'いまほんをよんでいます', meaning: 'I am reading a book right now. (ongoing)', audio: 'いまほんをよんでいます。' },
					{ jp: 'けっこんしています。', reading: 'けっこんする = to get married', meaning: '(Someone) is married. (change-of-state result)', audio: 'けっこんしています。' },
					{ jp: 'ここで 食べてもいいですか。', reading: 'ここでたべてもいいですか', meaning: 'May I eat here?', audio: 'ここでたべてもいいですか。' },
					{ jp: 'ここで 食べてはいけません。', reading: 'ここでたべてはいけません', meaning: 'You must not eat here.', audio: 'ここでたべてはいけません。' },
					{ jp: 'ろくじに おきて、パンを 食べます。', reading: 'おきる → おきて (sequential chaining)', meaning: 'I wake up at 6:00 and eat bread.', audio: 'ろくじに おきて、パンを たべます。' }
				]
			},
			{
				id: 'u10-l3',
				title: 'い-Adjectives vs な-Adjectives (Conjugation & 〜くて Chaining)',
				pillar: 'grammar',
				summary:
					'い-adjectives conjugate by dropping the final い: 高(たか)くない (not expensive), 高かった (was expensive), 高くなかった (was not expensive). To chain two い-adjectives ("big and cheap"), replace final い with くて: 大きくて 安いです. な-adjectives conjugate just like nouns (しずかじゃない / しずかでした / しずかじゃありませんでした) and add な before a noun (しずかな こうえん).',
				examples: [
					{ jp: '高い → 高くない / 高かった', reading: 'たかい → たかくない / たかかった', meaning: 'expensive → not expensive / was expensive', audio: 'たかくない' },
					{ jp: '大きくて 安いです。', reading: 'おおきくて やすいです (い → くて)', meaning: 'It is big and cheap.', audio: 'おおきくて やすいです。' },
					{ jp: 'しずか → しずかじゃありませんでした', reading: 'な-adjective', meaning: 'quiet → was not quiet', audio: 'しずかじゃありませんでした' },
					{ jp: 'きれい → きれいじゃありませんでした', reading: 'な-adjective impostor!', meaning: 'was not clean/pretty', audio: 'きれいじゃありませんでした' }
				],
				watchOut: 'きれい (clean/pretty) and ゆうめい (famous) end in い, but they are な-adjectives! Never say きれくなかった — always use きれいじゃありませんでした.'
			}
		],
		items: [
			...pickKanji(['大', '小', '新', '古', '高', '安', '長', '白', '多', '少', '上', '下', '中', '外', '右', '左']),
			{ id: 'v:ookii', kind: 'choice', category: 'vocab', prompt: 'おおきい', kanjiPrompt: '大きい', requiredKanji: ['大'], answer: 'big, large', acceptedAnswers: ['big, large'], audioText: 'おおきい', distractors: ['small', 'new', 'tall, expensive', 'cheap'] },
			{ id: 'v:chiisai', kind: 'choice', category: 'vocab', prompt: 'ちいさい', kanjiPrompt: '小さい', requiredKanji: ['小'], answer: 'small', acceptedAnswers: ['small'], audioText: 'ちいさい', distractors: ['big, large', 'old (things)', 'cheap', 'quiet'] },
			{ id: 'v:atarashii', kind: 'choice', category: 'vocab', prompt: 'あたらしい', kanjiPrompt: '新しい', requiredKanji: ['新'], answer: 'new', acceptedAnswers: ['new'], audioText: 'あたらしい', distractors: ['old (things)', 'big, large', 'clean, pretty', 'hot'] },
			{ id: 'v:furui', kind: 'choice', category: 'vocab', prompt: 'ふるい', kanjiPrompt: '古い', requiredKanji: ['古'], answer: 'old (things)', acceptedAnswers: ['old (things)'], audioText: 'ふるい', distractors: ['new', 'small', 'cheap', 'cold (to the touch)'] },
			{ id: 'v:takai', kind: 'choice', category: 'vocab', prompt: 'たかい', kanjiPrompt: '高い', requiredKanji: ['高'], answer: 'tall, expensive', acceptedAnswers: ['tall, expensive'], audioText: 'たかい', distractors: ['cheap', 'big, large', 'new', 'hot'] },
			{ id: 'v:yasui', kind: 'choice', category: 'vocab', prompt: 'やすい', kanjiPrompt: '安い', requiredKanji: ['安'], answer: 'cheap', acceptedAnswers: ['cheap'], audioText: 'やすい', distractors: ['tall, expensive', 'small', 'old (things)', 'quiet'] },
			{ id: 'v:tsumetai', kind: 'choice', category: 'vocab', prompt: 'つめたい', kanjiPrompt: '冷たい', requiredKanji: ['冷'], answer: 'cold (to the touch)', acceptedAnswers: ['cold (to the touch)'], audioText: 'つめたい', distractors: ['hot', 'cheap', 'clean, pretty', 'small'] },
			{ id: 'v:atsui', kind: 'choice', category: 'vocab', prompt: 'あつい', kanjiPrompt: '暑い', requiredKanji: ['暑'], answer: 'hot', acceptedAnswers: ['hot'], audioText: 'あつい', distractors: ['cold (to the touch)', 'tall, expensive', 'new', 'quiet'] },
			{ id: 'v:kirei', kind: 'choice', category: 'vocab', prompt: 'きれい', answer: 'clean, pretty', acceptedAnswers: ['clean, pretty'], audioText: 'きれい', distractors: ['quiet', 'new', 'cheap', 'small'] },
			{ id: 'v:shizuka', kind: 'choice', category: 'vocab', prompt: 'しずか', kanjiPrompt: '静か', requiredKanji: ['静'], answer: 'quiet', acceptedAnswers: ['quiet'], audioText: 'しずか', distractors: ['clean, pretty', 'old (things)', 'cold (to the touch)', 'big, large'] },
			{
				id: 'g:u10-te-iku',
				kind: 'choice',
				category: 'grammar',
				prompt: 'What is the て-form of 「行く (いく)」?',
				subprompt: 'Watch the famous く-verb exception.',
				answer: '行って (いって)',
				acceptedAnswers: ['行って (いって)'],
				audioText: '',
				distractors: ['行いて (いいて)', '行んで (いんで)', '行して (いして)']
			},
			{
				id: 'g:u10-te-nomu',
				kind: 'choice',
				category: 'grammar',
				prompt: 'What is the て-form of 「飲む (のむ)」?',
				subprompt: 'む / ぶ / ぬ sound change.',
				answer: '飲んで (のんで)',
				acceptedAnswers: ['飲んで (のんで)'],
				audioText: '',
				distractors: ['飲って (のって)', '飲いて (のいて)', '飲て (のて)']
			},
			{
				id: 'g:u10-te-prohibit',
				kind: 'choice',
				category: 'grammar',
				prompt: 'Which pattern means "You must not eat here"?',
				subprompt: 'Prohibition vs permission.',
				answer: 'ここで 食べてはいけません',
				acceptedAnswers: ['ここで 食べてはいけません'],
				audioText: '',
				distractors: [
					'ここで 食べてもいいです',
					'ここで 食べてください',
					'ここで 食べています'
				]
			},
			{
				id: 'g:u10-kirei-pastneg',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How do you say "It was not clean/pretty" using 「きれい」?',
				subprompt: 'Remember: きれい is a な-adjective.',
				answer: 'きれいじゃありませんでした',
				acceptedAnswers: ['きれいじゃありませんでした'],
				audioText: '',
				distractors: ['きれくなかったです', 'きれなかったです', 'きれいでしたない']
			}
		],
		socraticGoal: 'Test て-form derivation (のむ→のんで, かく→かいて, いく→いって), てください/ている/てもいい/てはいけません, and い vs な adjective negation/past (including きれい impostor).',
		socraticConcepts: ['て-form sound changes + いく→いって exception', 'てください / ている (ongoing & state) / てもいい / てはいけません', 'い-adj (高くない/高かった) vs な-adj (きれいじゃありませんでした)'],
		offlineQuestions: [
			{
				q: 'Why is きれい ("clean/pretty") a な-adjective even though it ends in い? How do you say "it was not clean" in polite Japanese?',
				probe: 'Treat きれい like a noun/な-adjective: じゃありませんでした.',
				explain: 'きれいじゃありませんでした (or きれいではありませんでした). Never きれくなかった!',
				accept: [/じゃありませんでした|ではありませんでした|ja\s*arimasendeshita|dewa\s*arimasendeshita/i]
			}
		]
	},
	{
		id: 'u11-n5-connectors-kanji',
		order: 11,
		title: 'N5 Connectors, Ability & Everyday Kanji',
		jp: 'N5文型・接続と漢字④',
		stageLabel: 'Phase 4 · JLPT N5 Mastery',
		pillars: ['kanji', 'vocab', 'grammar'],
		estimatedMin: 9,
		brief: 'Master the remaining essential N5 grammar (から/けど, より/一番, 〜ことができる, 〜まえに/あとで, 〜たり〜たり) plus 16 everyday N5 kanji and 9 core N5 everyday words.',
		keyPoint: 'Before 〜まえに use dictionary form (食べるまえに); before 〜あとで use た-form (食べたあとで).',
		lessons: [
			{
				id: 'u11-l1',
				title: 'Reasons (から) & Soft Contrast (けど)',
				pillar: 'grammar',
				summary:
					'Place から right after the reason clause ("[Reason] から、[Result]"). Place けど right after the first clause to express "but / although" smoothly.',
				examples: [
					{ jp: 'やすいですから、かいます。', meaning: 'Because it is cheap, I will buy it.', audio: 'やすいですから、かいます。' },
					{ jp: '高いけど、新しいです。', reading: 'たかいけど、あたらしいです', meaning: 'It’s expensive, but it’s new.', audio: 'たかいけど、あたらしいです。' }
				]
			},
			{
				id: 'u11-l2',
				title: 'Comparisons: A より B のほうが〜 & いちばん (Most)',
				pillar: 'grammar',
				summary:
					'To compare two things, put より after the benchmark ("than A") and のほうが after the winner ("B is more..."): A より B のほうが [Adj]. For superlatives ("the most / #1"), use いちばん (一番).',
				examples: [
					{ jp: '車より 電車のほうが 安いです。', reading: 'くるまより でんしゃのほうが やすいです', meaning: 'Trains are cheaper than cars.', audio: 'くるまより でんしゃのほうが やすいです。' },
					{ jp: 'りんごが いちばん 安いです。', reading: 'りんごが いちばん やすいです', meaning: 'Apples are the cheapest.', audio: 'りんごが いちばん やすいです。' }
				]
			},
			{
				id: 'u11-l3',
				title: 'Ability (ことができる), Order (まえに / あとで) & Listing (〜たり〜たり)',
				pillar: 'grammar',
				summary:
					'Dictionary form + ことができる means "can do". For sequencing: dictionary form + まえに ("before doing") vs た-form + あとで ("after doing"). For non-exhaustive actions ("do things like X and Y"), use V-たり V-たり する.',
				examples: [
					{ jp: '日本語を 話すことが できます。', reading: 'にほんごを はなすことが できます', meaning: 'I can speak Japanese.', audio: 'にほんごを はなすことが できます。' },
					{ jp: '食べるまえに / 食べたあとで', reading: 'たべるまえに / たべたあとで', meaning: 'before eating / after eating', audio: 'たべるまえに' },
					{ jp: '本を 読んだり、おんがくを 聞いたり します。', reading: 'ほんを よんだり、おんがくを きいたり します', meaning: 'I do things like read books and listen to music.', audio: 'ほんを よんだり、おんがくを きいたり します。' }
				],
				watchOut: 'The verb before まえに is ALWAYS dictionary form (even for past events!), and the verb before あとで is ALWAYS た-form (even for future events!).'
			}
		],
		items: [
			...pickKanji(['人', '子', '女', '男', '父', '母', '友', '先', '生', '学', '校', '語', '駅', '車', '電', '国', '休']),
			{ id: 'v:mise', kind: 'choice', category: 'vocab', prompt: 'みせ', kanjiPrompt: '店', requiredKanji: ['店'], answer: 'shop, store', acceptedAnswers: ['shop, store'], audioText: 'みせ', distractors: ['work, job', 'electricity, light', 'apple', 'Japanese language'] },
			{ id: 'v:ringo', kind: 'choice', category: 'vocab', prompt: 'りんご', answer: 'apple', acceptedAnswers: ['apple'], audioText: 'りんご', distractors: ['shop, store', 'a little', 'rest, day off', 'electricity, light'] },
			{ id: 'v:sukoshi', kind: 'choice', category: 'vocab', prompt: 'すこし', kanjiPrompt: '少し', requiredKanji: ['少'], answer: 'a little', acceptedAnswers: ['a little'], audioText: 'すこし', distractors: ['always', 'after that', 'rest, day off', 'shop, store'] },
			{ id: 'v:itsumo', kind: 'choice', category: 'vocab', prompt: 'いつも', answer: 'always', acceptedAnswers: ['always'], audioText: 'いつも', distractors: ['a little', 'after that', 'every day', 'now'] },
			{ id: 'v:denki', kind: 'choice', category: 'vocab', prompt: 'でんき', kanjiPrompt: '電気', requiredKanji: ['電', '気'], answer: 'electricity, light', acceptedAnswers: ['electricity, light'], audioText: 'でんき', distractors: ['train', 'shop, store', 'work, job', 'Japanese language'] },
			{ id: 'v:nihongo', kind: 'choice', category: 'vocab', prompt: 'にほんご', kanjiPrompt: '日本語', requiredKanji: ['日', '本', '語'], answer: 'Japanese language', acceptedAnswers: ['Japanese language'], audioText: 'にほんご', distractors: ['Japan', 'Japanese person', 'work, job', 'shop, store'] },
			{ id: 'v:shigoto', kind: 'choice', category: 'vocab', prompt: 'しごと', kanjiPrompt: '仕事', requiredKanji: ['仕', '事'], answer: 'work, job', acceptedAnswers: ['work, job'], audioText: 'しごと', distractors: ['rest, day off', 'company', 'shop, store', 'Japanese language'] },
			{ id: 'v:yasumi', kind: 'choice', category: 'vocab', prompt: 'やすみ', kanjiPrompt: '休み', requiredKanji: ['休'], answer: 'rest, day off', acceptedAnswers: ['rest, day off'], audioText: 'やすみ', distractors: ['work, job', 'always', 'a little', 'after that'] },
			{ id: 'v:sorekara', kind: 'choice', category: 'vocab', prompt: 'それから', answer: 'after that', acceptedAnswers: ['after that'], audioText: 'それから', distractors: ['always', 'a little', 'together', 'today'] },
			{
				id: 'g:u11-maeni-atode',
				kind: 'choice',
				category: 'grammar',
				prompt: 'Which pair is grammatically correct for "before eating" and "after eating"?',
				subprompt: 'まえに takes dictionary form; あとで takes た-form.',
				answer: '食べるまえに / 食べたあとで',
				acceptedAnswers: ['食べるまえに / 食べたあとで'],
				audioText: '',
				distractors: [
					'食べたまえに / 食べるあとで',
					'食べるまえに / 食べるあとで',
					'食べてまえに / 食べてあとで'
				]
			},
			{
				id: 'g:u11-comparison',
				kind: 'choice',
				category: 'grammar',
				prompt: 'What does 「車より 電車のほうが 安いです」 mean?',
				subprompt: 'A より B のほうが [Adj].',
				answer: 'Trains are cheaper than cars',
				acceptedAnswers: ['Trains are cheaper than cars'],
				audioText: 'くるまより でんしゃのほうが やすいです',
				distractors: [
					'Cars are cheaper than trains',
					'Trains and cars cost the same',
					'Trains are the most expensive'
				]
			},
			{
				id: 'g:u11-kotogadekiru',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How do you say "I can speak Japanese" using 〜ことができる?',
				subprompt: 'Dictionary form + ことが できます.',
				answer: '日本語を 話すことが できます',
				acceptedAnswers: ['日本語を 話すことが できます'],
				audioText: '',
				distractors: [
					'日本語を 話したことが できます',
					'日本語を 話してことが できます',
					'日本語を 話しますことが できます'
				]
			},
			{
				id: 'g:u11-kara-kedo',
				kind: 'choice',
				category: 'grammar',
				prompt: 'Choose the right connector: 「高い (　)、新しいです」 ("It is expensive, but it is new").',
				subprompt: 'から = because · けど = but.',
				answer: 'けど',
				acceptedAnswers: ['けど'],
				audioText: '',
				distractors: ['から', 'より', 'まえに']
			},
			{
				id: 'g:u11-tari',
				kind: 'choice',
				category: 'grammar',
				prompt: 'How do you list representative actions ("I do things like read books and listen to music")?',
				subprompt: 'V-たり V-たり する.',
				answer: '本を 読んだり、おんがくを 聞いたり します',
				acceptedAnswers: ['本を 読んだり、おんがくを 聞いたり します'],
				audioText: 'ほんを よんだり、おんがくを きいたり します',
				distractors: [
					'本を 読むたり、おんがくを 聞くたり します',
					'本を 読んで、おんがくを 聞きます',
					'本を 読みたり、おんがくを 聞きたり します'
				]
			}
		],
		socraticGoal: 'Test N5 connectors (から reason, けど contrast), comparisons (AよりBのほうが〜, いちばん), 〜ことができる, 〜たり〜たり, and まえに vs あとで tense rules.',
		socraticConcepts: ['から (because) & けど (but)', 'AよりBのほうが〜 / いちばん', '〜ことができる (can do)', 'V-る まえに vs V-た あとで', 'V-たり V-たり する'],
		offlineQuestions: [
			{
				q: 'Translate "before eating" vs "after eating" using たべる, まえに, and あとで. Why does the verb tense change?',
				probe: 'まえに always takes dictionary form; あとで always takes た-form.',
				explain: '食べるまえに / たべるまえに (before eating) vs 食べたあとで / たべたあとで (after eating).',
				accept: [/(?:食べ|たべ)る\s*まえに.*(?:食べ|たべ)た\s*あとで|(?:食べ|たべ)た\s*あとで.*(?:食べ|たべ)る\s*まえに|taberu\s*mae\s*ni.*tabeta\s*ato\s*de/i]
			}
		]
	},
	{
		id: 'u12-n5-synthesis',
		order: 12,
		title: 'JLPT N5 Reading, Listening & Final Prep',
		jp: 'JLPT N5 総合対策',
		stageLabel: 'Phase 4 · JLPT N5 Certification',
		pillars: ['kanji', 'vocab', 'grammar', 'reading-listening'],
		estimatedMin: 10,
		brief: 'Synthesize your N5 vocabulary, all 92 N5 kanji, existence verbs (いる/ある), and complete N5 grammar for real-world short passages and audio listening comprehension.',
		keyPoint: 'Track omitted subjects from context and read/listen for verb endings first — negation and tense always live at the end of a Japanese sentence.',
		lessons: [
			{
				id: 'u12-l1',
				title: 'Existence: いる (Animate) vs ある (Inanimate)',
				pillar: 'grammar',
				summary:
					'Both いる and ある mean "to exist / be located" and take static location に + subject が. Use いる (います) for living/animate beings (people, animals), and ある (あります) for non-living things, places, and events.',
				examples: [
					{ jp: '駅に 友だちが います。', reading: 'えきに ともだちが います', meaning: 'My friend is at the station. (animate → いる)', audio: 'えきに ともだちが います。' },
					{ jp: 'ここに 新しい みせが あります。', reading: 'ここに あたらしい みせが あります', meaning: 'There is a new shop here. (inanimate → ある)', audio: 'ここに あたらしい みせが あります。' }
				],
				watchOut: 'Existence is static, NOT an action — always pair いる / ある with に (never で!).'
			},
			{
				id: 'u12-l2',
				title: 'JLPT N5 Reading & Listening Strategy',
				pillar: 'reading-listening',
				summary:
					'Two habits unlock fast comprehension on JLPT N5 passages and audio: (1) Carry the topic (は) across sentences when subjects are omitted ("zero pronouns"); (2) Wait for the final verb ending before locking in meaning, because tense (ました) and negation (ません) always arrive last.',
				examples: [
					{ jp: 'きのう 駅で 友だちに あいました。それから いっしょに コーヒーを 飲みました。', reading: 'きのう えきで ともだちに あいました。それから いっしょに コーヒーを のみました。', meaning: 'Yesterday I met a friend at the station. After that, (we) drank coffee together.', audio: 'きのう えきで ともだちに あいました。それから いっしょに コーヒーを のみました。' },
					{ jp: 'きのう 雨が ふりましたから、こうえんへ 行きませんでした。', reading: 'きのう あめが ふりましたから、こうえんへ いきませんでした。', meaning: 'Because it rained yesterday, I did NOT go to the park.', audio: 'きのう あめが ふりましたから、こうえんへ いきませんでした。' }
				]
			}
		],
		items: [
			...pickKanji(['山', '川', '水', '火', '木', '金', '土', '天', '空', '雨', '花', '東', '西', '南', '北', '分', '年', '今', '前', '後', '週', '午', '目', '口', '手']),
			{ id: 'v:ame', kind: 'choice', category: 'vocab', prompt: 'あめ', kanjiPrompt: '雨', requiredKanji: ['雨'], answer: 'rain', acceptedAnswers: ['rain'], audioText: 'あめ', distractors: ['weather', 'river', 'mountain', 'flower'] },
			{ id: 'v:furu', kind: 'choice', category: 'vocab', prompt: 'ふる', kanjiPrompt: '降る', requiredKanji: ['降'], answer: 'to fall (rain/snow)', acceptedAnswers: ['to fall (rain/snow)'], audioText: 'ふる', distractors: ['rain', 'weather', 'to meet', 'to turn off'] },
			{ id: 'v:tenki', kind: 'choice', category: 'vocab', prompt: 'てんき', kanjiPrompt: '天気', requiredKanji: ['天', '気'], answer: 'weather', acceptedAnswers: ['weather'], audioText: 'てんき', distractors: ['rain', 'electricity, light', 'mountain', 'sea, ocean'] },
			{ id: 'v:yama', kind: 'choice', category: 'vocab', prompt: 'やま', kanjiPrompt: '山', requiredKanji: ['山'], answer: 'mountain', acceptedAnswers: ['mountain'], audioText: 'やま', distractors: ['river', 'sea, ocean', 'flower', 'rain'] },
			{ id: 'v:kawa', kind: 'choice', category: 'vocab', prompt: 'かわ', kanjiPrompt: '川', requiredKanji: ['川'], answer: 'river', acceptedAnswers: ['river'], audioText: 'かわ', distractors: ['mountain', 'sea, ocean', 'rain', 'weather'] },
			{ id: 'v:umi', kind: 'choice', category: 'vocab', prompt: 'うみ', kanjiPrompt: '海', requiredKanji: ['海'], answer: 'sea, ocean', acceptedAnswers: ['sea, ocean'], audioText: 'うみ', distractors: ['river', 'mountain', 'flower', 'rain'] },
			{ id: 'v:hana', kind: 'choice', category: 'vocab', prompt: 'はな', kanjiPrompt: '花', requiredKanji: ['花'], answer: 'flower', acceptedAnswers: ['flower'], audioText: 'はな', distractors: ['mountain', 'river', 'rain', 'weather'] },
			{ id: 'v:isshoni', kind: 'choice', category: 'vocab', prompt: 'いっしょに', kanjiPrompt: '一緒に', requiredKanji: ['一', '緒'], answer: 'together', acceptedAnswers: ['together'], audioText: 'いっしょに', distractors: ['after that', 'always', 'a little', 'every day'] },
			{
				id: 'g:u12-iru-aru',
				kind: 'choice',
				category: 'grammar',
				prompt: 'Choose the right existence verb: 「駅に 友だちが (　)」 ("My friend is at the station").',
				subprompt: 'いる for animate beings · ある for inanimate things.',
				answer: 'います',
				acceptedAnswers: ['います'],
				audioText: '',
				distractors: ['あります', 'します', 'いきます']
			},
			{
				id: 'g:u12-aru-ni',
				kind: 'choice',
				category: 'grammar',
				prompt: 'Choose the right location particle: 「ここ (　) 新しい みせが あります」 ("There is a new shop here").',
				subprompt: 'Existence (いる / ある) is static.',
				answer: 'に',
				acceptedAnswers: ['に'],
				audioText: '',
				distractors: ['で', 'を', 'と']
			},
			{
				id: 'g:u12-verb-final',
				kind: 'choice',
				category: 'grammar',
				prompt: 'In 「きのう 雨が ふりましたから、こうえんへ 行きませんでした」, did the speaker go to the park?',
				subprompt: 'Always check the sentence-final verb ending.',
				answer: 'No — 行きませんでした is past negative',
				acceptedAnswers: ['No — 行きませんでした is past negative'],
				audioText: '',
				distractors: [
					'Yes — they went after the rain',
					'They are going tomorrow',
					'They went with a friend'
				]
			}
		],
		socraticGoal: 'Run a comprehensive N5 synthesis check: short 2–3 sentence N5 passage comprehension, natural translation, and catching N5 trap distinctions (いる/ある, に/で, まえに/あとで, ている).',
		socraticConcepts: ['いる (animate) vs ある (inanimate) with に', 'Short N5 passage comprehension', 'Zero-pronoun subject tracking & verb-final negation', 'Full N5 grammar synthesis'],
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

let cachedPathItemsMap: Map<string, PathItem> | null = null;

export function getAllPathItemsMap(): Map<string, PathItem> {
	if (!cachedPathItemsMap) {
		const map = new Map<string, PathItem>();
		for (const unit of FLUENCY_PATH) {
			for (const item of unit.items) {
				map.set(item.id, item);
			}
		}
		cachedPathItemsMap = map;
	}
	return cachedPathItemsMap;
}

export function getAllGrammarItems(): PathItem[] {
	return FLUENCY_PATH.flatMap((u) => u.items.filter((i) => i.category === 'grammar'));
}

export function formatUnitLessonsForPrompt(units: PathUnit[]): string {
	return units
		.map((u) => {
			const lessonLines = u.lessons
				.map(
					(l) =>
						`  - ${l.title}: ${l.summary}${l.watchOut ? ` [Note: ${l.watchOut}]` : ''}`
				)
				.join('\n');
			return `Unit ${u.order} (${u.title}):\n${lessonLines}`;
		})
		.join('\n');
}
