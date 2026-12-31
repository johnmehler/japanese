import { katakanaToHiragana } from '$lib/kanaIme';
import { applyKanjiToText } from '$lib/kanjiDisplay';
import { hiragana, hiraganaDakuten, hiraganaYoon, katakana } from './kana';
import { KANJI_LIST } from './kanji';
import { doMeaningStringsCollide } from './vocab';

export type DrillKind = 'type' | 'choice';
export type LearningPillar = 'kana' | 'vocab' | 'grammar' | 'kanji' | 'reading-listening';

export interface LessonExample { jp: string; reading?: string; meaning: string; audio?: string; }
export interface UnitLesson { id: string; title: string; pillar: LearningPillar; summary: string; examples: LessonExample[]; watchOut?: string; }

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
	offlineQuestions: { q: string; probe: string; explain: string; accept: RegExp[] }[];
}

export const PILLAR_LABELS: Record<LearningPillar, string> = {
	kana: 'Kana', vocab: 'Vocab', grammar: 'Grammar & Concepts', kanji: 'Kanji', 'reading-listening': 'Reading & Listening'
};

export function resolveItemDisplay(item: PathItem, unlockedKanji: Set<string>, peekKanji: boolean) {
	if (!item.kanjiPrompt) {
		if (item.category === 'grammar' && unlockedKanji.size > 0 && !/^g:u[1-5]-/.test(item.id)) {
			const upgraded = applyKanjiToText(item.prompt, unlockedKanji);
			if (upgraded !== item.prompt) return { primary: upgraded, furigana: null, substituted: true };
		}
		return { primary: item.prompt, furigana: null, substituted: false };
	}
	const req = item.requiredKanji ?? [];
	if (req.length > 0 && req.every((k) => unlockedKanji.has(k))) {
		return { primary: item.kanjiPrompt, furigana: item.prompt, substituted: true };
	}
	if (peekKanji) return { primary: item.kanjiPrompt, furigana: item.prompt, substituted: false };
	return { primary: item.prompt, furigana: null, substituted: false };
}

const KANA_EXTRA: Record<string, string[]> = {
	shi: ['si'], chi: ['ti'], tsu: ['tu'], fu: ['hu'], wo: ['o'], n: ['nn'], ji: ['zi', 'di'], zu: ['du', 'dzu'],
	sha: ['sya'], shu: ['syu'], sho: ['syo'], cha: ['tya', 'cya'], chu: ['tyu', 'cyu'], cho: ['tyo', 'cyo'],
	ja: ['zya', 'jya'], ju: ['zyu', 'jyu'], jo: ['zyo', 'jyo']
};

const kanaItems = (slice: { char: string; romaji: string }[], prefix: string): PathItem[] =>
	slice.map((k) => ({
		id: `${prefix}:${k.char}`, kind: 'type', category: 'kana', prompt: k.char, answer: k.romaji,
		acceptedAnswers: [k.romaji, ...(KANA_EXTRA[k.romaji] ?? [])], audioText: k.char,
		hint: `Type the romaji sound for ${k.char}`
	}));

const KANJI_AUDIO: Record<string, string> = {
	一: 'いち', 二: 'に', 三: 'さん', 四: 'よん', 五: 'ご', 六: 'ろく', 七: 'なな', 八: 'はち', 九: 'きゅう',
	十: 'じゅう', 百: 'ひゃく', 千: 'せん', 万: 'まん', 本: 'ほん', 円: 'えん', 半: 'はん', 週: 'しゅう',
	毎: 'まい', 午: 'ご', 駅: 'えき', 電: 'でん', 語: 'ご', 校: 'こう', 学: 'がく', 天: 'てん'
};

function kanjiAudio(k: (typeof KANJI_LIST)[number]): string {
	return KANJI_AUDIO[k.char] || k.kunyomi[0]?.replace(/[()（）]/g, '') || (k.onyomi[0] ? katakanaToHiragana(k.onyomi[0]) : k.char);
}

function kanjiSub(k: (typeof KANJI_LIST)[number]): string {
	const kun = k.kunyomi[0];
	const on = k.onyomi[0] ? katakanaToHiragana(k.onyomi[0]) : undefined;
	const parts: string[] = [];
	if (KANJI_AUDIO[k.char] && k.char !== '四' && k.char !== '七') {
		parts.push(`On: ${on ?? KANJI_AUDIO[k.char]}`);
		if (kun) parts.push(`Kun: ${kun}`);
	} else {
		if (kun) parts.push(`Kun: ${kun}`);
		if (on) parts.push(`On: ${on}`);
	}
	return parts.join(' · ');
}

function pickKanji(chars: string): PathItem[] {
	const allMeanings = KANJI_LIST.map((k) => k.meaning);
	return [...chars]
		.map((c) => KANJI_LIST.find((k) => k.char === c))
		.filter((k): k is NonNullable<typeof k> => Boolean(k))
		.map((k) => ({
			id: `kanji:${k.char}`, kind: 'choice' as const, category: 'kanji' as const,
			prompt: k.char, subprompt: kanjiSub(k), answer: k.meaning, acceptedAnswers: [k.meaning],
			audioText: kanjiAudio(k), hint: k.mnemonic, distractors: allMeanings.filter((m) => !doMeaningStringsCollide(k.meaning, m))
		}));
}

type ExTuple = [string, string, string?, string?];
const ls = (id: string, title: string, pillar: LearningPillar, summary: string, examples: ExTuple[], watchOut?: string): UnitLesson => ({
	id, title, pillar, summary,
	examples: examples.map(([jp, meaning, reading, audio]) => ({
		jp, ...(reading ? { reading } : {}), meaning, audio: audio ?? jp
	})),
	...(watchOut ? { watchOut } : {})
});

const vb = (id: string, prompt: string, answer: string, distractors: string[], kanjiPrompt?: string): PathItem => ({
	id: `v:${id}`, kind: 'choice', category: 'vocab', prompt,
	...(kanjiPrompt ? { kanjiPrompt, requiredKanji: [...kanjiPrompt.matchAll(/[\u4e00-\u9faf]/g)].map((m) => m[0]) } : {}),
	answer, acceptedAnswers: [answer], audioText: prompt, distractors
});

const gr = (id: string, prompt: string, subprompt: string, answer: string, distractors: string[], audioText = ''): PathItem => ({
	id: `g:${id}`, kind: 'choice', category: 'grammar', prompt, subprompt, answer, acceptedAnswers: [answer], audioText, distractors
});

const oq = (q: string, probe: string, explain: string, ...accept: RegExp[]) => ({ q, probe, explain, accept });

export const FLUENCY_PATH: PathUnit[] = [
	{
		id: 'u1-hiragana-1', order: 1, title: 'Hiragana Foundations (あ–こ)', jp: 'ひらがな①',
		stageLabel: 'Phase 1 · Sound & Script', pillars: ['kana', 'grammar'], estimatedMin: 5,
		brief: 'Learn the 5 Japanese vowels and the K-row. Every Japanese syllable is built from these 5 crisp vowel sounds.',
		keyPoint: 'Every kana takes one equal rhythmic beat (mora). Vowels never glide like English.',
		lessons: [
			ls('u1-l1', 'The 5 Pure Vowels & Mora Rhythm', 'kana',
				'Japanese has exactly 5 crisp vowels: あ (a), い (i), う (u), え (e), お (o). Unlike English, every single kana gets one equal rhythmic beat called a mora — doubled vowels hold for 2 full beats and change the word.',
				[['あおい', 'blue', 'a-o-i (3 morae)'], ['いえ', 'house', 'i-e (2 morae)'], ['いいえ', 'no', 'i-i-e (3 morae)']],
				'Never slur two vowels into one English-style glide — あおい is 3 distinct beats (a-o-i), not 2.'),
			ls('u1-l2', 'The K-Row (か・き・く・け・こ)', 'kana',
				'Add a clean "k" consonant in front of the 5 vowels: か (ka), き (ki), く (ku), け (ke), こ (ko). Combine them with vowels to decode real words immediately.',
				[['いけ', 'pond', 'i-ke (2 morae)'], ['かお', 'face', 'ka-o (2 morae)'], ['こえ', 'voice', 'ko-e (2 morae)'], ['ここ', 'here', 'ko-ko (2 morae)']])
		],
		items: [
			...kanaItems(hiragana.slice(0, 10), 'hira'),
			gr('u1-mora-aoi', 'How many equal rhythmic beats (morae) are in 「あおい」 (blue)?', 'Count every kana character as one full beat.', '3 beats (a-o-i)', ['1 beat (aoi)', '2 beats (ao-i)', '4 beats (a-o-i-i)'], 'あおい'),
			gr('u1-read-koe', 'How do you read 「こえ」 (voice) in romaji?', 'K-row + pure vowel.', 'koe', ['kao', 'koko', 'ike'], 'こえ')
		],
		socraticGoal: 'Verify instant vowel + K-row reading and test mora timing intuition (e.g., あ vs ああ, いけ vs いえ, あおい).',
		socraticConcepts: ['5 pure vowels (a, i, u, e, o)', 'K-row (ka–ko)', 'Mora beat counting (あおい = 3 morae)', 'Reading words like いけ, かお, こえ, ここ'],
		offlineQuestions: [
			oq('You just drilled あ–こ. Read this real Japanese word aloud in romaji: 「あおい」 (blue). How many equal beats (morae) does it have?', 'Break it character by character: あ + お + い. Each kana is one full beat.', 'あおい = a-o-i (3 morae). Japanese vowels stay pure and never slur into one syllable.', /a-?o-?i|3|three/i),
			oq('Look at 「こえ」 (voice) vs 「ここ」 (here). What does each read as in romaji?', 'Recall the K-row: か(ka), き(ki), く(ku), け(ke), こ(ko). And え is "e".', 'こえ = koe (voice), ここ = koko (here).', /koe.*koko|koko.*koe/i)
		]
	},
	{
		id: 'u2-hiragana-2', order: 2, title: 'Hiragana S, T & N Rows (さ–の)', jp: 'ひらがな②',
		stageLabel: 'Phase 1 · Sound & Script', pillars: ['kana', 'grammar'], estimatedMin: 6,
		brief: 'Master the next 15 hiragana, including the three consonant shifts: し (shi), ち (chi), and つ (tsu).',
		keyPoint: 'Notice the phonetic shifts: there is no "si", "ti", or "tu" in native Japanese — they shift to shi, chi, tsu.',
		lessons: [
			ls('u2-l1', 'The 3 Consonant Shifts: し・ち・つ', 'kana',
				'The S-row and T-row have three built-in sound shifts: S + i becomes し (shi, not "si"), T + i becomes ち (chi, not "ti"), and T + u becomes つ (tsu, not "tu"). All other S, T, and N kana follow the regular pattern.',
				[['した', 'under / below', 'shi-ta'], ['なつ', 'summer', 'na-tsu'], ['とけい', 'clock / watch', 'to-ke-i']],
				'つ (tsu) is a single beat starting with a quick "ts" burst, like the end of "cats".'),
			ls('u2-l2', 'Early Look-Alikes: さ vs ち and ぬ vs ね', 'kana',
				'さ (sa) opens to the left like a backwards 5; ち (chi) opens to the right like a real "5" (5 → chi!). Both ぬ (nu) and ね (ne) end with a bottom loop, but ぬ has two crossing curved strokes like noodles while ね has a straight vertical stem.',
				[['いぬ', 'dog', 'i-nu'], ['ねこ', 'cat', 'ne-ko'], ['さかな', 'fish', 'sa-ka-na']])
		],
		items: [
			...kanaItems(hiragana.slice(10, 25), 'hira'),
			gr('u2-shift-tsu', 'Which 3 kana in the S and T rows break the regular consonant+vowel pattern?', 'Phonetic shifts in native Japanese.', 'し (shi), ち (chi), つ (tsu)', ['さ (sa), た (ta), な (na)', 'す (su), て (te), の (no)', 'せ (se), と (to), に (ni)']),
			gr('u2-read-natsu', 'How do you read 「なつ」 (summer) and 「いぬ」 (dog)?', 'Watch the T-row shift and N-row look-alike.', 'natsu / inu', ['natu / ine', 'nachi / inu', 'natsu / ine'])
		],
		socraticGoal: 'Test recognition of S/T/N rows, especially look-alikes (さ vs ち, ぬ vs ね) and the し/ち/つ consonant shifts.',
		socraticConcepts: ['shi/chi/tsu consonant shifts', 'Look-alikes (さ vs ち, ぬ vs ね)', 'Reading words like した, なつ, いぬ, ねこ, とけい'],
		offlineQuestions: [
			oq('Read 「なつ」 (summer) and 「いぬ」 (dog) in romaji. Which kana in 「なつ」 breaks the regular t-row pattern?', 'The T-row starts ta, chi, tsu, te, to. Which one is つ?', 'なつ = natsu, いぬ = inu. つ is "tsu" rather than "tu".', /natsu|tsu/i)
		]
	},
	{
		id: 'u3-hiragana-3', order: 3, title: 'Complete Hiragana (は–ん)', jp: 'ひらがな③',
		stageLabel: 'Phase 1 · Sound & Script', pillars: ['kana', 'grammar'], estimatedMin: 7,
		brief: 'Finish the remaining 21 base hiragana (H, M, Y, R, W, and syllabic ん) so you can read any basic hiragana word.',
		keyPoint: 'ん (n) is a full rhythmic beat on its own, and を (wo) is used almost exclusively as the object particle (pronounced "o").',
		lessons: [
			ls('u3-l1', 'Syllabic ん (Full Beat) & Particle を ("o")', 'kana',
				'ん is the only standalone consonant in hiragana, and it takes one full rhythmic beat (mora) of its own. Meanwhile, を is typed "wo" on a keyboard, but in modern speech it is pronounced "o" and used almost exclusively as the direct-object particle.',
				[['にほん', 'Japan', 'ni-ho-n (3 morae)'], ['ほん', 'book', 'ho-n (2 morae)'], ['ふね', 'boat / ship', 'fu-ne (2 morae)']],
				'ふ is pronounced "fu" (gentle air between both lips, not English "hu" or teeth-on-lip "f").'),
			ls('u3-l2', 'Master Look-Alike Families', 'kana',
				'Four visual pairs cause most early reading slips: わ (wa, clean curve) vs れ (re, kicks right) vs ね (ne, bottom loop); ぬ (nu, loop) vs め (me, no loop); は (ha, 1 top bar) vs ほ (ho, 2 top bars); る (ru, curled loop) vs ろ (ro, open end).',
				[['わたし', 'I / me', 'wa-ta-shi'], ['はな', 'flower', 'ha-na'], ['よる', 'night', 'yo-ru']])
		],
		items: [
			...kanaItems(hiragana.slice(25), 'hira'),
			gr('u3-mora-nihon', 'How many rhythmic beats (morae) are in 「にほん」 (Japan)?', 'Does trailing ん get its own beat?', '3 beats (ni-ho-n)', ['2 beats (ni-hon)', '1 beat (nihon)', '4 beats (ni-ho-o-n)'], 'にほん'),
			gr('u3-wo-vs-o', 'How is 「を」 pronounced in modern Japanese, and what is its main role?', 'Compare を with お.', 'Pronounced "o" — used almost exclusively as the object particle', ['Pronounced "wo" — used at the start of ordinary nouns', 'Pronounced "wa" — used to mark the sentence topic', 'Pronounced "n" — used at the end of syllables'])
		],
		socraticGoal: 'Verify look-alike pairs (わ/れ/ね, ぬ/め, は/ほ, る/ろ), particle を vs お, and syllabic ん timing.',
		socraticConcepts: ['Look-alike discrimination (わ/れ/ね, ぬ/め, は/ほ, る/ろ)', 'Particle を vs お', 'Syllabic ん as 1 full mora'],
		offlineQuestions: [
			oq('How many rhythmic beats (morae) are in 「にほん」 (Japan: に-ほ-ん), and why is ん different from an English trailing "n"?', 'Count each kana: に, ほ, ん. Does ん get its own beat?', 'にほん has 3 morae (ni-ho-n). Unlike English, ん holds a full rhythmic beat.', /3|three|beat|mora/i)
		]
	},
	{
		id: 'u4-voicing-timing', order: 4, title: 'Voicing, Glides & Mora Timing', jp: 'だくおん・ようおん・そくおん',
		stageLabel: 'Phase 1 · Sound & Script', pillars: ['kana', 'grammar'], estimatedMin: 6,
		brief: 'Learn systematic dakuten voicing (か→が, は→ば/ぱ), small yōon glides (きゃ・しょ), and why doubled vowels/っ change meaning.',
		keyPoint: 'Two dots (゛) voice a consonant; small ゃ/ゅ/ょ blend into 1 beat; small っ pauses for 1 beat before the next consonant.',
		lessons: [
			ls('u4-l1', 'Dakuten (゛) & Handakuten (゜) Voicing', 'kana',
				'Adding two small marks (゛, dakuten) turns a voiceless consonant into its voiced twin systematically: K→G (か→が), S→Z (さ→ざ, し→じ), T→D (た→だ), and H→B (は→ば). Adding a small circle (゜, handakuten) to the H-row makes P (は→ぱ).',
				[['か → が', 'K-row voices to G-row', 'ka → ga', 'かが'], ['し → じ', 'S-row voices to Z/J-row', 'shi → ji', 'しじ'], ['は → ば / ぱ', 'H-row takes both ゛(b) and ゜(p)', 'ha → ba / pa', 'はばぱ']]),
			ls('u4-l2', 'Small Glides (ゃ/ゅ/ょ = 1 beat) vs Full Kana (2 beats)', 'kana',
				'A small ゃ, ゅ, or ょ blends with the preceding i-column kana into ONE single glide beat (yōon): きゃ = kya (1 beat). A full-size や, ゆ, or よ stays TWO separate beats: きや = ki-ya (2 beats).',
				[['びょういん', 'hospital', 'byo-u-i-n (4 morae)'], ['びよういん', 'hair salon', 'bi-yo-u-i-n (5 morae)'], ['きゃ vs きや', 'size changes beat count', 'kya (1 beat) vs ki-ya (2 beats)', 'きゃ']],
				'Always inspect the size of ゃ/ゅ/ょ — confusing びょういん (4 beats) and びよういん (5 beats) turns "hospital" into "hair salon"!'),
			ls('u4-l3', 'Small っ Pause & Long Vowels', 'kana',
				'Small っ (sokuon) is NOT pronounced "tsu" — it inserts a 1-beat silent hold before the next consonant (doubling that consonant in romaji). Likewise, an extra vowel kana doubles the vowel length for 1 full extra beat.',
				[['きて vs きって', 'come vs postage stamp', 'ki-te (2) vs ki-t-te (3)', 'きって'], ['おばさん vs おばあさん', 'aunt vs grandmother', 'o-ba-sa-n (4) vs o-ba-a-sa-n (5)', 'おばあさん']])
		],
		items: [
			...kanaItems(hiraganaDakuten, 'dak'),
			...kanaItems(hiraganaYoon.filter((k) => ['きゃ', 'きゅ', 'きょ', 'しゃ', 'しゅ', 'しょ', 'ちゃ', 'びょ'].includes(k.char)), 'yoo'),
			gr('u4-glide-byouin', 'Compare 「びょういん」 (hospital) and 「びよういん」 (hair salon). How many beats does each have?', 'Small ょ merges into 1 beat; full よ is its own beat.', 'びょういん = 4 beats · びよういん = 5 beats', ['Both have 4 beats', 'Both have 5 beats', 'びょういん = 5 beats · びよういん = 4 beats']),
			gr('u4-sokuon-kitte', 'What does the small 「っ」 do in 「きって」 (postage stamp)?', 'Compare きって with きて (come).', 'Adds a 1-beat pause before "t" (kitte, 3 beats)', ['Reads as "tsu" (kitsute, 3 beats)', 'Extends the "i" vowel (kiite, 3 beats)', 'Voices the "t" into "d" (kide, 2 beats)'], 'きって'),
			gr('u4-voicing-h', 'Which kana row takes BOTH dakuten (゛) and handakuten (゜)?', 'Two voicing marks on the same base row.', 'H-row (は → ば / ぱ)', ['K-row (か → が / か゜)', 'S-row (さ → ざ / さ゜)', 'T-row (た → だ / た゜)'])
		],
		socraticGoal: 'Test voicing rules (か→が, は→ば/ぱ), small glide vs full kana pronunciation (きゃ vs きや, びょ vs びよ), and mora beat counting with っ and long vowels. Do NOT quiz vocabulary meanings.',
		socraticConcepts: ['Dakuten systematic voicing (k→g, s→z, t→d, h→b/p)', 'Small ゃ/ゅ/ょ (1 beat) vs full や/ゆ/よ (2 beats)', 'Small っ pause & long vowel timing'],
		offlineQuestions: [
			oq('Compare 「びょういん」 (hospital) and 「びよういん」 (hair salon). How does the small ょ change the pronunciation and beat count?', 'Does small ょ create its own beat, or does it merge with び?', 'Small ょ merges with び into one glide beat (byo → 4 beats total), whereas full よ is its own beat (bi-yo → 5 beats).', /small|merge|blend|4|5|beat|mora|glide/i)
		]
	},
	{
		id: 'u5-katakana-core', order: 5, title: 'Katakana & Loanword Decoding', jp: 'カタカナ',
		stageLabel: 'Phase 1 · Sound & Script', pillars: ['kana', 'grammar'], estimatedMin: 7,
		brief: 'Master high-frequency katakana and the long vowel bar (ー) so you can instantly read menus, signs, and foreign loanwords.',
		keyPoint: 'Watch the twin traps: シ/ン sweep upward (vertical dots), while ツ/ソ sweep downward (horizontal dots).',
		lessons: [
			ls('u5-l1', 'Katakana & the Long Vowel Bar (ー)', 'kana',
				'Katakana represents the exact same 46 sounds as hiragana, used for foreign loanwords, menus, signs, and emphasis. Instead of repeating a vowel character to lengthen it, katakana uses a horizontal dash 「ー」 that doubles the preceding vowel for 1 full extra beat.',
				[['コーヒー', 'coffee', 'ko-o-hi-i (4 morae)'], ['タクシー', 'taxi', 'ta-ku-shi-i (4 morae)'], ['テスト', 'test', 'te-su-to (3 morae)']]),
			ls('u5-l2', 'The Twin Traps: シ/ン vs ツ/ソ', 'kana',
				'シ (shi) and ン (n) have vertically stacked short strokes on the left and a long stroke sweeping UPWARD from the bottom-left (like a smile). ツ (tsu) and ソ (so) have horizontally side-by-side short strokes across the top and a long stroke sweeping DOWNWARD from the top-right.',
				[['シ vs ツ', 'vertical dots vs horizontal dots', 'shi (upward sweep) vs tsu (downward sweep)', 'しつ'], ['ン vs ソ', 'vertical dot vs top dot', 'n (upward sweep) vs so (downward sweep)', 'そん']],
				'Think of the strokes matching hiragana direction: シ/ン align along the left edge; ツ/ソ hang from the top edge.')
		],
		items: [
			...kanaItems(katakana, 'kata'),
			gr('u5-bar-taxi', 'What does the 「ー」 bar do in 「タクシー」 (taxi)?', 'Katakana long vowel rule.', 'Doubles the preceding "i" vowel for 1 extra beat (takushii)', ['Inserts a silent pause like small っ', 'Separates two different words', 'Makes the consonant voiced like dakuten'], 'タクシー'),
			gr('u5-shi-tsu', 'How do you visually distinguish 「シ / ン」 from 「ツ / ソ」?', 'Dot alignment and stroke sweep direction.', 'シ/ン have stacked vertical dots & sweep upward; ツ/ソ have side-by-side dots & sweep downward', ['シ/ン sweep downward from the top; ツ/ソ sweep upward from the bottom', 'シ and ツ are identical in print and only differ by context', 'シ/ン have 3 dots; ツ/ソ have 1 dot']),
			gr('u5-read-test', 'How do you read 「テスト」 (test) in romaji?', 'Decode each katakana beat.', 'tesuto', ['chisuto', 'tesuko', 'sesuto'], 'テスト')
		],
		socraticGoal: 'Test decoding real katakana loanwords (コーヒー, テスト, タクシー) and the シ/ツ, ソ/ン distinction.',
		socraticConcepts: ['Katakana recognition', 'Long vowel bar ー', 'シ vs ツ and ソ vs ン'],
		offlineQuestions: [
			oq('Decode these Japanese loanwords: 「テスト」 (test) and 「タクシー」 (taxi). What does the ー bar in タクシー do?', 'テ=te, ス=su, ト=to. タ=ta, ク=ku, シ=shi, ー extends the previous vowel.', 'テスト = tesuto (test), タクシー = takushii (taxi). The bar ー doubles the preceding vowel sound.', /long|extend|double|stretch|vowel|beat|mora|takushii|タクシー/i)
		]
	},
	{
		id: 'u6-copula-core-vocab', order: 6, title: 'First Sentences: Copula (Present & Past) & Core N5 Nouns', jp: 'だ・です（げんざい・かこ）',
		stageLabel: 'Phase 2 · Kana-First Grammar', pillars: ['vocab', 'grammar'], estimatedMin: 8,
		brief: 'Build your first real Japanese sentences in pure hiragana using the complete 4-way copula grid (です/じゃありません/でした/じゃありませんでした and plain だ/じゃない/だった/じゃなかった), yes/no questions with か, and 18 essential N5 nouns.',
		keyPoint: 'Japanese puts the copula at the end of the sentence — master all 4 cells (present/past × affirmative/negative) plus question particle か right away in pure kana.',
		lessons: [
			ls('u6-l1', 'Basic Sentence Frame: A は B です / だ & Question Particle か', 'grammar',
				'Japanese puts the copula ("is/am/are") at the very end of the sentence: A は B です (polite) or A は B だ (plain/casual). Once the topic is obvious from context, Japanese normally omits "A は" completely. To turn any polite sentence into a yes/no question, simply add か at the very end (ですか).',
				[['わたしは がくせいです。', 'I am a student. (polite)'], ['わたしは がくせいだ。', 'I am a student. (plain)'], ['あなたは がくせいですか。', 'Are you a student? (polite yes/no question with か)'], ['にほんじんです。', '(I am) Japanese. (obvious subject omitted)']],
				'Never say だです together — pick either polite です or plain だ.'),
			ls('u6-l2', 'Topic Particle は (Pronounced "wa")', 'grammar',
				'The topic particle marks "as for A..." and is ALWAYS written with the hiragana は (not わ), even though it is pronounced "wa". Inside normal words like ほん (book) or ひと (person), は/ひ/ほ keep their normal "h" sound.',
				[['せんせいは にほんじんです。', 'As for the teacher, (they) are Japanese.', 'sensei WA nihonjin desu'], ['ともだちは がくせいです。', 'As for my friend, (they) are a student.', 'tomodachi WA gakusei desu']]),
			ls('u6-l3', 'Present Negative: ではありません / じゃありません / じゃない', 'grammar',
				'To say "A is NOT B" in the present tense, replace です with ではありません (formal polite), じゃありません (everyday polite), or じゃないです (soft polite). In plain/casual speech, replace だ with じゃない.',
				[['わたしは せんせいではありません。', 'I am not a teacher. (formal polite)'], ['わたしは がくせいじゃありません。', 'I am not a student. (polite)'], ['ともだちは にほんじんじゃない。', 'My friend is not Japanese. (plain)']],
				'In everyday conversation じゃありません (or じゃないです) is standard polite; ではありません is more formal/written.'),
			ls('u6-l4', 'Past Tense Copula: でした / じゃありませんでした (Plain: だった / じゃなかった)', 'grammar',
				'To say "A WAS B", swap です → でした (polite) or だ → だった (plain). To say "A WAS NOT B", add でした to the polite negative (じゃありませんでした / ではありませんでした) or swap じゃない → じゃなかった (plain). Together, these 4 forms complete the entire noun copula grid.',
				[['わたしは がくせいでした。', 'I was a student. (polite past)'], ['わたしは せんせいじゃありませんでした。', 'I was not a teacher. (polite past negative)'], ['ともだちは がくせいだった。', 'My friend was a student. (plain past)'], ['ともだちは にほんじんじゃなかった。', 'My friend was not Japanese. (plain past negative)']],
				'Never say ですした or だったです — polite past is always でした, and plain past is always だった.')
		],
		items: [
			vb('watashi', 'わたし', 'I, me', ['you', 'teacher', 'student', 'person'], '私'),
			vb('anata', 'あなた', 'you', ['I, me', 'friend', 'person', 'teacher']),
			vb('hito', 'ひと', 'person', ['friend', 'student', 'teacher', 'Japanese person'], '人'),
			vb('sensei', 'せんせい', 'teacher', ['student', 'friend', 'school', 'person'], '先生'),
			vb('gakusei', 'がくせい', 'student', ['teacher', 'school', 'person', 'friend'], '学生'),
			vb('tomodachi', 'ともだち', 'friend', ['teacher', 'student', 'person', 'you'], '友だち'),
			vb('nihonjin', 'にほんじん', 'Japanese person', ['Japan', 'teacher', 'student', 'person'], '日本人'),
			vb('nihon', 'にほん', 'Japan', ['school', 'house, home', 'station', 'Japanese person'], '日本'),
			vb('gakkou', 'がっこう', 'school', ['library', 'company', 'station', 'house, home'], '学校'),
			vb('ie', 'いえ', 'house, home', ['school', 'company', 'station', 'library'], '家'),
			vb('kaisha', 'かいしゃ', 'company', ['school', 'library', 'station', 'house, home'], '会社'),
			vb('eki', 'えき', 'station', ['school', 'company', 'library', 'Japan'], '駅'),
			vb('toshokan', 'としょかん', 'library', ['school', 'station', 'company', 'book'], '図書館'),
			vb('hon', 'ほん', 'book', ['water', 'tea', 'bread', 'library'], '本'),
			vb('mizu', 'みず', 'water', ['tea', 'coffee', 'bread', 'book'], '水'),
			vb('ocha', 'おちゃ', 'tea', ['water', 'coffee', 'bread', 'book'], 'お茶'),
			vb('koohii', 'コーヒー', 'coffee', ['tea', 'water', 'bread', 'book']),
			vb('pan', 'パン', 'bread', ['coffee', 'tea', 'water', 'book']),
			gr('u6-topic-wa', 'わたし (　) がくせいです。', 'Choose the topic particle ("I am a student").', 'は (pronounced "wa")', ['わ', 'を', 'の']),
			gr('u6-polite-neg', 'Make 「わたしは せんせいです」 polite negative ("I am not a teacher").', 'Present polite negative of です.', 'わたしは せんせいではありません', ['わたしは せんせいだ', 'わたしは せんせいじゃないだ', 'わたしは せんせいですない']),
			gr('u6-plain-neg', 'What is the plain/casual negative of 「がくせいだ」 ("is not a student")?', 'Replace だ with the plain negative.', 'がくせいじゃない', ['がくせいです', 'がくせいだない', 'がくせいじゃだ']),
			gr('u6-copula-past', 'Turn 「わたしは がくせいです」 into polite past ("I was a student").', 'Past polite form of です.', 'わたしは がくせいでした', ['わたしは がくせいだったです', 'わたしは がくせいですした', 'わたしは がくせいじゃありません'], 'わたしは がくせいでした'),
			gr('u6-copula-past-neg', 'How do you say "I was not a teacher" in polite past negative?', 'Add でした onto the polite negative.', 'わたしは せんせいじゃありませんでした', ['わたしは せんせいじゃありません', 'わたしは せんせいでしたない', 'わたしは せんせいじゃないでした'], 'わたしは せんせいじゃありませんでした')
		],
		socraticGoal: 'Verify the complete 4-way copula grid in kana: present affirmative (です/だ), present negative (じゃありません/ではありません/じゃない), past affirmative (でした/だった), and past negative (じゃありませんでした/ではありませんでした/じゃなかった), plus topic は and subject omission. Do NOT quiz action verbs or other particles yet.',
		socraticConcepts: ['A は B です / だ (present affirmative)', 'Present negative: じゃありません / ではありません / じゃない', 'Past copula: でした / だった & じゃありませんでした / じゃなかった', 'Topic particle は (pronounced "wa") & subject omission'],
		offlineQuestions: [
			oq('Turn 「わたしは がくせいです」 ("I am a student") into polite past ("I was a student") AND polite past negative ("I was not a student").', 'Swap です → でした for past, and add でした onto じゃありません (or ではありません) for past negative.', 'わたしは がくせいでした (was a student) and わたしは がくせいじゃありませんでした / ではありませんでした (was not a student).', /でした.*(?:じゃ|では)ありませんでした|(?:じゃ|では)ありませんでした.*でした|deshita.*arimasendeshita/i)
		]
	},
	{
		id: 'u7-particles-core', order: 7, title: 'Core Particles & First Polite Verbs (Present & Past)', jp: 'じょしと どうし（ます・ました）',
		stageLabel: 'Phase 2 · Kana-First Grammar', pillars: ['vocab', 'grammar'], estimatedMin: 9,
		brief: 'Master topic は vs focus が, direct object を, companion と, possessive の, destination に / へ vs action venue/means で, AND the polite 4-way verb tense grid (〜ます / 〜ません / 〜ました / 〜ませんでした) using 12 starter N5 verbs in kana.',
		keyPoint: 'は frames a topic; が spotlights focus; の links nouns ("A’s B"); に/へ mark destination; で marks action venue/means. All polite verbs end in 〜ます, 〜ません, 〜ました, or 〜ませんでした.',
		lessons: [
			ls('u7-l1', 'Topic は vs Focus が', 'grammar',
				'は sets the stage ("as for X...") for something already known in conversation. が spotlights NEW or exhaustive focus ("*X* is the one who..."). If someone asks "Who is the teacher?", answer with が: わたしが せんせいです.',
				[['わたしは せんせいです。', 'As for me, I am a teacher. (topic)'], ['わたしが せんせいです。', '*I* am the teacher. (answering "Who is the teacher?")']]),
			ls('u7-l2', 'Direct Object を, Companion と & Possessive の', 'grammar',
				'Place を (pronounced "o") directly after the thing being acted upon. Place と ("with / and") after a person you do an action with (or between nouns in a complete list). Place の between two nouns to show possession or modification (A の B = "A’s B" or "B of A").',
				[['ほんを よみます。', 'I read a book. (ほん = direct object)'], ['わたしの ほんを よみます。', 'I read my book. (の links わたし + ほん)'], ['ともだちと こうえんに いきます。', 'I go to the park with a friend.'], ['パンと コーヒーを かいます。', 'I buy bread and coffee.']]),
			ls('u7-l3', 'Destination に / へ vs Action Venue & Means で', 'grammar',
				'Use に (or directional へ, pronounced "e") for a destination you move toward (がっこうに / がっこうへ いきます). Use で for the venue where an active event takes place (としょかんで よみます) OR the tool/transport used (でんしゃで いきます = by train).',
				[['がっこうに いきます。 / がっこうへ いきます。', 'I go to school. (destination → に or へ)', 'へ as a particle is pronounced "e"', 'がっこうへ いきます。'], ['としょかんで ほんを よみます。', 'I read a book at the library. (action venue → で)'], ['でんしゃで えきに いきます。', 'I go to the station by train. (means → で)']],
				'Never use に or へ for an active venue: "としょかんに ほんを よみます" is wrong — reading is an action, so it MUST take で! And particle へ is always pronounced "e", never "he".'),
			ls('u7-l4', 'Polite Verb 4-Way Grid: 〜ます / 〜ません / 〜ました / 〜ませんでした', 'grammar',
				'Japanese verbs do not change for "I/you/he/we" — they change at the end for tense (present/future vs past) and polarity (affirmative vs negative). Every polite verb uses the exact same 4 endings on its ます-stem: 〜ます (do / will do), 〜ません (do not), 〜ました (did), and 〜ませんでした (did not).',
				[['たべます / たべません / たべました / たべませんでした', 'eat / don’t eat / ate / didn’t eat', 'from たべる (to eat)', 'たべました'], ['としょかんで ほんを よみました。', 'I read a book at the library. (past)', 'よむ → よみ + ました'], ['でんしゃで がっこうに いきました。', 'I went to school by train. (past)', 'いく → いき + ました'], ['コーヒーを のみませんでした。', 'I did not drink coffee. (past negative)', 'のむ → のみ + ませんでした']],
				'Starter ます-stems for this unit’s 12 verbs: たべる→たべ, みる→み, のむ→のみ, よむ→よみ, いく→いき, かく→かき, かう→かい, きく→きき, はなす→はなし, する→し, べんきょうする→べんきょうし, くる→き. (Full Godan/Ichidan rules and plain past た-form come in Unit 9!)')
		],
		items: [
			vb('taberu', 'たべる', 'to eat', ['to drink', 'to go', 'to buy', 'to read'], '食べる'),
			vb('nomu', 'のむ', 'to drink', ['to eat', 'to write', 'to buy', 'to listen, ask'], '飲む'),
			vb('iku', 'いく', 'to go', ['to come', 'to see, watch', 'to eat', 'to read'], '行く'),
			vb('kuru', 'くる', 'to come', ['to go', 'to buy', 'to speak, talk', 'to drink'], '来る'),
			vb('miru', 'みる', 'to see, watch', ['to listen, ask', 'to read', 'to eat', 'to go'], '見る'),
			vb('yomu', 'よむ', 'to read', ['to write', 'to see, watch', 'to buy', 'to drink'], '読む'),
			vb('kaku', 'かく', 'to write', ['to read', 'to listen, ask', 'to go', 'to study'], '書く'),
			vb('kau', 'かう', 'to buy', ['to eat', 'to read', 'to come', 'to do'], '買う'),
			vb('kiku', 'きく', 'to listen, ask', ['to speak, talk', 'to see, watch', 'to write', 'to read'], '聞く'),
			vb('hanasu', 'はなす', 'to speak, talk', ['to listen, ask', 'to write', 'to study', 'to read'], '話す'),
			vb('suru', 'する', 'to do', ['to go', 'to come', 'to study', 'to buy']),
			vb('benkyousuru', 'べんきょうする', 'to study', ['to read', 'to write', 'to do', 'to speak, talk'], '勉強する'),
			vb('densha', 'でんしゃ', 'train', ['car', 'station', 'park', 'movie'], '電車'),
			vb('kuruma', 'くるま', 'car', ['train', 'station', 'park', 'rice, meal'], '車'),
			vb('gohan', 'ごはん', 'rice, meal', ['bread', 'tea', 'water', 'movie'], 'ご飯'),
			vb('eiga', 'えいが', 'movie', ['music', 'park', 'book', 'train'], '映画'),
			vb('ongaku', 'おんがく', 'music', ['movie', 'book', 'park', 'rice, meal'], '音楽'),
			vb('kouen', 'こうえん', 'park', ['station', 'school', 'library', 'movie'], '公園'),
			gr('u7-de-venue', 'としょかん (　) ほんを よみます。', '"I read a book at the library" — action venue particle.', 'で', ['に', 'を', 'と']),
			gr('u7-de-means', 'でんしゃ (　) がっこうに いきます。', '"I go to school by train" — means of transport.', 'で', ['に', 'が', 'を']),
			gr('u7-ga-focus', 'Someone asks "Who is the teacher?" Which sentence spotlights *I* as the answer?', 'Topic は vs Focus が.', 'わたしが せんせいです。', ['わたしは せんせいです。', 'わたしを せんせいです。', 'わたしに せんせいです。']),
			gr('u7-wo-object', 'おんがく (　) ききます。', '"I listen to music" — direct object particle.', 'を', ['は', 'に', 'で']),
			gr('u7-verb-pres-neg', 'How do you say "I do not drink coffee" (polite present negative of のむ)?', 'Swap 〜ます → 〜ません.', 'コーヒーを のみません', ['コーヒーを のみませんでした', 'コーヒーを のむません', 'コーヒーを のみじゃない'], 'コーヒーを のみません'),
			gr('u7-verb-past', 'Turn 「ほんを よみます」 into polite past ("I read a book [past]").', 'Swap 〜ます → 〜ました.', 'ほんを よみました', ['ほんを よみません', 'ほんを よむました', 'ほんを よみでした'], 'ほんを よみました'),
			gr('u7-verb-past-neg', 'How do you say "I did not go to school" (polite past negative of いく)?', 'Swap 〜ます → 〜ませんでした.', 'がっこうに いきませんでした', ['がっこうに いきません', 'がっこうに いきました', 'がっこうに いくませんでした'], 'がっこうに いきませんでした')
		],
		socraticGoal: 'Test は vs が focus contrast, を direct object, と companion, の possessive, に/へ destination vs で venue/means, and the polite 4-way verb tense grid (〜ます / 〜ません / 〜ました / 〜ませんでした) on Unit 7 starter verbs in kana-only sentences. Do NOT test plain past (〜た), Ichidan/Godan terminology, or kanji yet.',
		socraticConcepts: ['は topic vs が new focus', 'を direct object, と companion & の possessive', 'で action venue & means vs に/へ destination', 'Polite verb 4-way grid: 〜ます / 〜ません / 〜ました / 〜ませんでした'],
		offlineQuestions: [
			oq('A learner writes 「がっこうに ほんを よみました」 ("I read a book at school"). Why is に wrong here, and how would you make the sentence negative ("I did not read a book at school")?', 'Reading is an action at a venue (で, not に), and polite past negative replaces 〜ました with 〜ませんでした.', 'Use で for action venue and 〜ませんでした for polite past negative: がっこうで ほんを よみませんでした.', /で.*ませんでした|ませんでした.*で|de.*masendeshita|masendeshita.*de/i)
		]
	},
	{
		id: 'u8-first-kanji', order: 8, title: 'N5 Numbers, Time & First 20 Kanji', jp: '数・時間と基本漢字①',
		stageLabel: 'Phase 3 · JLPT N5 Kanji', pillars: ['kanji', 'vocab', 'grammar'], estimatedMin: 9,
		brief: 'Master Onyomi vs Kunyomi, N5 numbers, clock/calendar/money readings, and your first 20 foundational kanji (一–万, 日, 月, 本, 時, 半, 円, 毎). Matching words in your reviews automatically upgrade from kana to kanji.',
		keyPoint: 'Every kanji unlocked here automatically substitutes into your vocabulary reviews (e.g., にほん → 日本, ほん → 本).',
		lessons: [
			ls('u8-l1', 'Onyomi (音読み) vs Kunyomi (訓読み)', 'kanji',
				'Most kanji have two types of readings. Onyomi ("sound reading", borrowed from Chinese) is normally used in multi-kanji compound words. Kunyomi ("meaning reading", native Japanese) is normally used when a kanji stands alone or has trailing hiragana.',
				[['日 (standalone) → ひ', 'day / sun', 'Kunyomi (native)', 'ひ'], ['日本 / 毎日 → にほん / まいにち', 'Japan / every day', 'Onyomi (compound)', 'にほん'], ['月 (standalone) → つき', 'moon', 'Kunyomi (native)', 'つき'], ['本 (standalone) → ほん', 'book (some nouns & numbers use Onyomi alone)', 'Onyomi exception', 'ほん']],
				'Numbers (一 いち, 二 に, 三 さん) and a few nouns like 本 (ほん) use Onyomi even by themselves. Every kanji card below labels On: and Kun: explicitly.'),
			ls('u8-l2', 'Irregular Time, Date & Money Readings', 'grammar',
				'Hours attach 〜時 (じ), half-past adds 半 (はん), and yen is 円 (えん). Memorize the 3 shortened hour readings and 3 hundred sound shifts — they appear constantly on exams and in daily life.',
				[['四時 / 七時 / 九時', '4:00 / 7:00 / 9:00 (NOT よんじ or きゅうじ)', 'よじ / しちじ / くじ', 'よじ'], ['三時半', '3:30 (half past 3)', 'さんじはん', 'さんじはん'], ['百円 / 三百 / 六百 / 八百', '100 yen / 300 / 600 / 800', 'ひゃくえん / さんびゃく / ろっぴゃく / はっぴゃく', 'さんびゃく'], ['一日', 'two distinct readings depending on meaning', 'ついたち (1st of month) / いちにち (1 day)', 'いちにち'], ['きのう 七時に 本を よみました。', 'Yesterday I read a book at 7:00. (clock time takes に; きのう takes no に)', 'きのう しちじに ほんを よみました', 'きのう しちじに ほんを よみました。']],
				'4 o’clock is always よじ (never よんじ), and 9 o’clock is always くじ (never きゅうじ). Specific clock times take に (七時に), while relative days (きょう・あした・きのう・まいにち) do NOT take に.')
		],
		items: [
			...pickKanji('一二三四五六七八九十百千万日月本時半円毎私'),
			vb('ima', 'いま', 'now', ['today', 'tomorrow', 'yesterday', 'every day'], '今'),
			vb('kyou', 'きょう', 'today', ['tomorrow', 'yesterday', 'now', 'morning'], '今日'),
			vb('ashita', 'あした', 'tomorrow', ['today', 'yesterday', 'every day', 'night'], '明日'),
			vb('kinou', 'きのう', 'yesterday', ['today', 'tomorrow', 'now', 'morning'], '昨日'),
			vb('mainichi', 'まいにち', 'every day', ['every morning', 'today', 'yesterday', 'tomorrow'], '毎日'),
			vb('maiasa', 'まいあさ', 'every morning', ['every day', 'morning', 'night', 'today'], '毎朝'),
			vb('asa', 'あさ', 'morning', ['night', 'every morning', 'today', 'now'], '朝'),
			vb('yoru', 'よる', 'night', ['morning', 'every day', 'yesterday', 'tomorrow'], '夜'),
			gr('u8-onyomi-rule', 'When does a kanji usually use Onyomi (音読み) vs Kunyomi (訓読み)?', 'Core kanji reading rule.', 'Onyomi in multi-kanji compounds · Kunyomi standalone or with trailing hiragana', ['Kunyomi in multi-kanji compounds · Onyomi standalone', 'Onyomi is only for verbs · Kunyomi is only for numbers', 'Onyomi is always written in hiragana · Kunyomi is only for katakana']),
			gr('u8-yoji', 'How is 「四時」 (4 o’clock) read in hiragana?', 'Shortened irregular hour reading.', 'よじ', ['よんじ', 'しじ', 'よつじ']),
			gr('u8-kuji', 'How is 「九時」 (9 o’clock) read in hiragana?', 'Shortened irregular hour reading.', 'くじ', ['きゅうじ', 'ここのじ', 'ぐじ']),
			gr('u8-sanbyaku', 'How is 「三百円」 (300 yen) read in hiragana?', 'Watch the sound shift on 300.', 'さんびゃくえん', ['さんひゃくえん', 'さんぴゃくえん', 'みっひゃくえん']),
			gr('u8-sanjihan', 'What does 「三時半 (さんじはん)」 mean?', '半 (はん) = half past.', '3:30', ['3:00', '3:15', '300 yen'], 'さんじはん')
		],
		socraticGoal: 'Test Onyomi vs Kunyomi intuition (standalone 日 ひ / 月 つき vs compounds 日本 / 毎日, plus 本 exception), irregular time/money readings (四時 よじ, 九時 くじ, 三時半 さんじはん, 三百 さんびゃく, 百円 ひゃくえん, 一日), and time expressions (きのう/きょう/あした/まいにち). Use only polite present/past forms taught in Units 6–7 (if known) — NEVER test plain past (〜た), Ichidan/Godan rules, 〜たい, 〜て form, or adjectives yet.',
		socraticConcepts: ['Onyomi (compounds) vs Kunyomi (standalone/okurigana)', 'Time/money readings (よじ, しちじ, くじ, さんじはん, さんびゃく, ひゃくえん)', 'Reading 日本, 本, 一日', 'Clock time + に vs relative day words (きのう/きょう/あした) with no に'],
		offlineQuestions: [
			oq('How is 「四時」 (4 o’clock) read in hiragana, and why is it NOT 「よんじ」?', '4 o’clock uses the shortened reading of 四.', 'よじ (4 o’clock), just like 九時 is くじ and 七時 is しちじ.', /よじ|yoji/i),
			oq('Why is 日 read ひ by itself, but にち in 毎日 (まいにち)? Which reading type is each?', 'Standalone kanji usually take native Kunyomi; multi-kanji compounds take Chinese-derived Onyomi.', 'ひ is Kunyomi (standalone native reading), while にち is Onyomi (used in compounds like 毎日).', /kun|on|compound|standalone/i)
		]
	},
	{
		id: 'u9-verbs-conjugation', order: 9, title: 'N5 Verb Engine (Godan/Ichidan, Plain Past & 〜たい) & Action Kanji', jp: 'N5動詞活用（五段・一段・普通形）と漢字②',
		stageLabel: 'Phase 3 · JLPT N5 Grammar & Kanji', pillars: ['kanji', 'vocab', 'grammar'], estimatedMin: 9,
		brief: 'Master how Japanese verb stems actually work: Ichidan vs Godan classification (including sneaky かえる/はいる), plain verb forms (〜ない, 〜た, 〜なかった), invitations/desires (〜ませんか/ましょう/たい), plus 14 core N5 action kanji and 8 daily-routine verbs.',
		keyPoint: 'Ichidan drops る; Godan shifts the final vowel row (u → i for ます/たい, u → a for ない). Plain past た-form uses the exact same sound changes you will reuse for て-form in Unit 10.',
		lessons: [
			ls('u9-l1', 'Ichidan (る-Verbs) vs Godan (う-Verbs)', 'grammar',
				'Now unlock the system behind the ます-stems you started using in Unit 7: Ichidan verbs (ending in -iru/-eru) simply drop る. Godan verbs shift their final u-row kana to the matching i-row kana (く→き, む→み, す→し, る→り, う→い). Two irregulars: する→します, くる→きます.',
				[['食べる → 食べます', 'to eat', 'たべる → たべます (Ichidan: drop る)', 'たべます'], ['飲む → 飲みます', 'to drink', 'のむ → のみます (Godan: む→み)', 'のみます'], ['かえる → かえります', 'to return home', 'Sneaky Godan: る→り', 'かえります'], ['入る → 入ります', 'to enter', 'はいる → はいります (Sneaky Godan: る→り)', 'はいります']],
				'かえる (return home) and はいる (enter) end in -eru/-iru, but they are Godan verbs! Say かえります and はいります (never かえます/はいます).'),
			ls('u9-l2', 'Plain Verb Forms: 〜ない (Negative) & 〜た / 〜なかった (Plain Past)', 'grammar',
				'For plain negative (〜ない): Ichidan drops る+ない (たべない); Godan shifts u→a+ない (のまない, いかない; final う shifts to わ as in かわない). For plain past negative, swap 〜ない → 〜なかった (たべなかった, いかなかった). For plain past (〜た): Ichidan drops る+た (たべた); Godan shifts う/つ/る→った (かった, かえった), む/ぶ/ぬ→んだ (のんだ, よんだ), く→いた (かいた; exception 行く→行った), す→した (はなした); irregulars する→した, 来る→きた.',
				[['食べる → 食べない / 食べた / 食べなかった', 'eat → don’t eat / ate / didn’t eat (plain)', 'たべる → たべない / たべた / たべなかった', 'たべた'], ['飲む → 飲まない / 飲んだ', 'drink → don’t drink / drank (plain)', 'のむ → のまない / のんだ', 'のんだ'], ['買う → 買わない / 買った', 'buy → don’t buy / bought (plain)', 'かう → かわない / かった (う→わ before ない)', 'かわない'], ['行く → 行かない / 行った', 'go → don’t go / went (plain)', 'いく → いかない / いった (key た-form exception!)', 'いった']],
				'Two classic traps: う-ending Godan verbs take わ before ない (買う → 買わない, never 買あない), and 行く becomes 行った (never 行いた)!'),
			ls('u9-l3', 'Invitations & Desires: 〜ませんか / 〜ましょう / 〜たい', 'grammar',
				'Attach all three directly to the polite ます-stem: 〜ませんか politely invites ("Won’t you...?"), 〜ましょう suggests ("Let’s...!"), and 〜たいです expresses desire ("I want to..."). Also note the particle for 会う (あう, to meet): mark the person you meet with に (ともだちに あいます).',
				[['コーヒーを 飲みませんか。', 'Won’t you drink coffee?', 'コーヒーを のみませんか', 'コーヒーを のみませんか。'], ['ともだちと 行きましょう。', 'Let’s go with a friend.', 'ともだちと いきましょう', 'ともだちと いきましょう。'], ['いえに かえりたいです。', 'I want to return home.', 'いえに かえりたいです', 'いえに かえりたいです。'], ['えきで ともだちに あいました。', 'I met a friend at the station. (meet someone → に)', 'えきで ともだちに あいました', 'えきで ともだちに あいました。']])
		],
		items: [
			...pickKanji('行来見食飲聞読書話買入出立言会帰'),
			vb('okiru', 'おきる', 'to wake up', ['to sleep', 'to return home', 'to enter', 'to meet'], '起きる'),
			vb('neru', 'ねる', 'to sleep', ['to wake up', 'to leave, exit', 'to make', 'to turn off'], '寝る'),
			vb('kaeru', 'かえる', 'to return home', ['to enter', 'to leave, exit', 'to wake up', 'to meet'], '帰る'),
			vb('hairu', 'はいる', 'to enter', ['to leave, exit', 'to return home', 'to make', 'to sleep'], '入る'),
			vb('deru', 'でる', 'to leave, exit', ['to enter', 'to return home', 'to wake up', 'to turn off'], '出る'),
			vb('au', 'あう', 'to meet', ['to make', 'to return home', 'to sleep', 'to enter'], '会う'),
			vb('tsukuru', 'つくる', 'to make', ['to turn off', 'to meet', 'to leave, exit', 'to wake up'], '作る'),
			vb('kesu', 'けす', 'to turn off', ['to make', 'to sleep', 'to enter', 'to meet'], '消す'),
			gr('u9-kaeru-masu', 'What is the polite ます-form of 「かえる」 (to return home)?', 'Watch out — かえる is a sneaky Godan verb.', 'かえります', ['かえます', 'かえるます', 'かえらます']),
			gr('u9-plain-past-iku', 'What is the plain past (た-form) of 「行く (いく)」 ("went")?', 'Watch the famous く-verb exception.', '行った (いった)', ['行いた (いいた)', '行んだ (いんだ)', '行きた (いきた)'], 'いった'),
			gr('u9-mashou', 'How do you say "Let’s go!" using 〜ましょう?', 'Attach 〜ましょう to the ます-stem of 行く (いく).', '行きましょう (いきましょう)', ['行くましょう (いくましょう)', '行かましょう (いかましょう)', '行きたいです (いきたいです)'], 'いきましょう'),
			gr('u9-tai-form', 'How do you say "I want to drink water" using 〜たい?', 'Attach 〜たいです to the ます-stem of 飲む (のむ).', 'みずを のみたいです', ['みずを のむたいです', 'みずを のまたいです', 'みずを のみましょう']),
			gr('u9-plain-neg', 'What is the plain negative (〜ない) of 「買う (かう)」 ("don’t buy")?', 'Watch the う-ending Godan rule.', '買わない (かわない)', ['買あない (かあない)', '買いない (かいない)', '買ない (かない)'], 'かわない'),
			gr('u9-plain-past', 'What is the plain past (た-form) of 「飲む (のむ)」 ("drank")?', 'Godan む / ぶ / ぬ sound change.', '飲んだ (のんだ)', ['飲た (のた)', '飲いた (のいた)', '飲った (のった)'], 'のんだ')
		],
		socraticGoal: 'Test N5 verb classes (たべる vs かえる/はいる), plain negative (〜ない, including 買う→買わない), plain past (〜た / 〜なかった, including 飲む→飲んだ & 行く→行った), and 〜ませんか / 〜ましょう / 〜たい.',
		socraticConcepts: ['Ichidan vs Godan (including sneaky かえる/はいる)', 'Plain negative 〜ない (including う→わ)', 'Plain past 〜た / 〜なかった (including 行く→行った)', '〜ませんか / 〜ましょう / 〜たい'],
		offlineQuestions: [
			oq('Both たべる (eat) and かえる (return home) end in -eru. What is the polite ます-form of かえる, and how do you say "I want to return home" using 〜たい?', 'かえる is a Godan verb: る shifts to り.', 'かえります and かえりたいです (both attach to the い-stem).', /かえります|かえりたい|kaerimasu|kaeritai/i)
		]
	},
	{
		id: 'u10-te-form-adjectives', order: 10, title: 'N5 て-Form Engine & い/な Adjectives', jp: 'て形・形容詞と漢字③',
		stageLabel: 'Phase 3 · JLPT N5 Grammar & Kanji', pillars: ['kanji', 'vocab', 'grammar'], estimatedMin: 9,
		brief: 'Master the N5 て-form (てください, ている, てもいい, てはいけません) and い/な adjective past & negative forms, plus 14 N5 adjective/direction kanji and 10 core N5 adjectives.',
		keyPoint: 'On change-of-state verbs (けっこんする, しる, あく), ている means a resulting state. Watch な-adjective impostors like きれい!',
		lessons: [
			ls('u10-l1', 'The て-Form Sound Changes', 'grammar',
				'Ichidan verbs simply drop る and add て (食べる→食べて). Godan verbs follow 4 sound groups by their dictionary ending: う/つ/る → って (買う→買って), む/ぶ/ぬ → んで (飲む→飲んで, 読む→読んで), く → いて (書く→書いて), ぐ → いで, す → して (話す→話して). Irregulars: する→して, 来る→来て.',
				[['飲む → 飲んで', 'drink (て-form)', 'のむ → のんで (む/ぶ/ぬ → んで)', 'のんで'], ['書く → 書いて', 'write (て-form)', 'かく → かいて (く → いて)', 'かいて'], ['行く → 行って', 'go (て-form)', 'いく → いって (key exception!)', 'いって']],
				'行く (いく) is the single famous exception to く→いて: it becomes 行って (いって), NEVER いいて!'),
			ls('u10-l2', 'Essential て-Form Patterns & Sequential Chaining', 'grammar',
				'Once you can make て-form, five everyday N5 structures unlock instantly: てください (polite request), ている (ongoing action OR resulting state), てもいいです (permission "may"), てはいけません (prohibition "must not"), and sequential chaining ("do A, then do B": V1-て、V2).',
				[['ここに 書(か)いてください。', 'Please write here.', 'ここにかいてください', 'ここにかいてください。'], ['いま 本を 読(よ)んでいます。', 'I am reading a book right now. (ongoing)', 'いまほんをよんでいます', 'いまほんをよんでいます。'], ['けっこんしています。', '(Someone) is married. (change-of-state result)', 'けっこんする = to get married'], ['ここで 食べてもいいですか。', 'May I eat here?', 'ここでたべてもいいですか', 'ここでたべてもいいですか。'], ['ここで 食べてはいけません。', 'You must not eat here.', 'ここでたべてはいけません', 'ここでたべてはいけません。'], ['ろくじに おきて、パンを 食べます。', 'I wake up at 6:00 and eat bread.', 'おきる → おきて (sequential chaining)', 'ろくじに おきて、パンを たべます。']]),
			ls('u10-l3', 'い-Adjectives vs な-Adjectives (Conjugation & 〜くて Chaining)', 'grammar',
				'い-adjectives conjugate by dropping the final い: 高(たか)くない (not expensive), 高かった (was expensive), 高くなかった (was not expensive). To chain two い-adjectives ("big and cheap"), replace final い with くて: 大きくて 安いです. な-adjectives conjugate just like nouns (しずかじゃない / しずかでした / しずかじゃありませんでした) and add な before a noun (しずかな こうえん).',
				[['高い → 高くない / 高かった', 'expensive → not expensive / was expensive', 'たかい → たかくない / たかかった', 'たかくない'], ['大きくて 安いです。', 'It is big and cheap.', 'おおきくて やすいです (い → くて)', 'おおきくて やすいです。'], ['しずか → しずかじゃありませんでした', 'quiet → was not quiet', 'な-adjective', 'しずかじゃありませんでした'], ['きれい → きれいじゃありませんでした', 'was not clean/pretty', 'な-adjective impostor!', 'きれいじゃありませんでした']],
				'きれい (clean/pretty) and ゆうめい (famous) end in い, but they are な-adjectives! Never say きれくなかった — always use きれいじゃありませんでした.')
		],
		items: [
			...pickKanji('大小新古高安長白多少上下中外右左'),
			vb('ookii', 'おおきい', 'big, large', ['small', 'new', 'tall, expensive', 'cheap'], '大きい'),
			vb('chiisai', 'ちいさい', 'small', ['big, large', 'old (things)', 'cheap', 'quiet'], '小さい'),
			vb('atarashii', 'あたらしい', 'new', ['old (things)', 'big, large', 'clean, pretty', 'hot'], '新しい'),
			vb('furui', 'ふるい', 'old (things)', ['new', 'small', 'cheap', 'cold (to the touch)'], '古い'),
			vb('takai', 'たかい', 'tall, expensive', ['cheap', 'big, large', 'new', 'hot'], '高い'),
			vb('yasui', 'やすい', 'cheap', ['tall, expensive', 'small', 'old (things)', 'quiet'], '安い'),
			vb('tsumetai', 'つめたい', 'cold (to the touch)', ['hot', 'cheap', 'clean, pretty', 'small'], '冷たい'),
			vb('atsui', 'あつい', 'hot', ['cold (to the touch)', 'tall, expensive', 'new', 'quiet'], '暑い'),
			vb('kirei', 'きれい', 'clean, pretty', ['quiet', 'new', 'cheap', 'small']),
			vb('shizuka', 'しずか', 'quiet', ['clean, pretty', 'old (things)', 'cold (to the touch)', 'big, large'], '静か'),
			gr('u10-te-iku', 'What is the て-form of 「行く (いく)」?', 'Watch the famous く-verb exception.', '行って (いって)', ['行いて (いいて)', '行んで (いんで)', '行して (いして)']),
			gr('u10-te-nomu', 'What is the て-form of 「飲む (のむ)」?', 'む / ぶ / ぬ sound change.', '飲んで (のんで)', ['飲って (のって)', '飲いて (のいて)', '飲て (のて)']),
			gr('u10-te-prohibit', 'Which pattern means "You must not eat here"?', 'Prohibition vs permission.', 'ここで 食べてはいけません', ['ここで 食べてもいいです', 'ここで 食べてください', 'ここで 食べています']),
			gr('u10-kirei-pastneg', 'How do you say "It was not clean/pretty" using 「きれい」?', 'Remember: きれい is a な-adjective.', 'きれいじゃありませんでした', ['きれくなかったです', 'きれなかったです', 'きれいでしたない'])
		],
		socraticGoal: 'Test て-form derivation (のむ→のんで, かく→かいて, いく→いって), てください/ている/てもいい/てはいけません, and い vs な adjective negation/past (including きれい impostor).',
		socraticConcepts: ['て-form sound changes + いく→いって exception', 'てください / ている (ongoing & state) / てもいい / てはいけません', 'い-adj (高くない/高かった) vs な-adj (きれいじゃありませんでした)'],
		offlineQuestions: [
			oq('Why is きれい ("clean/pretty") a な-adjective even though it ends in い? How do you say "it was not clean" in polite Japanese?', 'Treat きれい like a noun/な-adjective: じゃありませんでした.', 'きれいじゃありませんでした (or きれいではありませんでした). Never きれくなかった!', /じゃありませんでした|ではありませんでした|ja\s*arimasendeshita|dewa\s*arimasendeshita/i)
		]
	},
	{
		id: 'u11-n5-connectors-kanji', order: 11, title: 'N5 Connectors, Ability & Everyday Kanji', jp: 'N5文型・接続と漢字④',
		stageLabel: 'Phase 4 · JLPT N5 Mastery', pillars: ['kanji', 'vocab', 'grammar'], estimatedMin: 9,
		brief: 'Master the remaining essential N5 grammar (から/けど, より/一番, 〜ことができる, 〜まえに/あとで, 〜たり〜たり) plus 16 everyday N5 kanji and 9 core N5 everyday words.',
		keyPoint: 'Before 〜まえに use dictionary form (食べるまえに); before 〜あとで use た-form (食べたあとで).',
		lessons: [
			ls('u11-l1', 'Reasons (から) & Soft Contrast (けど)', 'grammar',
				'Place から right after the reason clause ("[Reason] から、[Result]"). Place けど right after the first clause to express "but / although" smoothly.',
				[['やすいですから、かいます。', 'Because it is cheap, I will buy it.'], ['高いけど、新しいです。', 'It’s expensive, but it’s new.', 'たかいけど、あたらしいです', 'たかいけど、あたらしいです。']]),
			ls('u11-l2', 'Comparisons: A より B のほうが〜 & いちばん (Most)', 'grammar',
				'To compare two things, put より after the benchmark ("than A") and のほうが after the winner ("B is more..."): A より B のほうが [Adj]. For superlatives ("the most / #1"), use いちばん (一番).',
				[['車より 電車のほうが 安いです。', 'Trains are cheaper than cars.', 'くるまより でんしゃのほうが やすいです', 'くるまより でんしゃのほうが やすいです。'], ['りんごが いちばん 安いです。', 'Apples are the cheapest.', 'りんごが いちばん やすいです', 'りんごが いちばん やすいです。']]),
			ls('u11-l3', 'Ability (ことができる), Order (まえに / あとで) & Listing (〜たり〜たり)', 'grammar',
				'Dictionary form + ことができる means "can do". For sequencing: dictionary form + まえに ("before doing") vs た-form + あとで ("after doing"). For non-exhaustive actions ("do things like X and Y"), use V-たり V-たり する.',
				[['日本語を 話すことが できます。', 'I can speak Japanese.', 'にほんごを はなすことが できます', 'にほんごを はなすことが できます。'], ['食べるまえに / 食べたあとで', 'before eating / after eating', 'たべるまえに / たべたあとで', 'たべるまえに'], ['本を 読んだり、おんがくを 聞いたり します。', 'I do things like read books and listen to music.', 'ほんを よんだり、おんがくを きいたり します', 'ほんを よんだり、おんがくを きいたり します。']],
				'The verb before まえに is ALWAYS dictionary form (even for past events!), and the verb before あとで is ALWAYS た-form (even for future events!).')
		],
		items: [
			...pickKanji('人子女男父母友先生学校語駅車電国休社気仕事'),
			vb('mise', 'みせ', 'shop, store', ['work, job', 'electricity, light', 'apple', 'Japanese language'], '店'),
			vb('ringo', 'りんご', 'apple', ['shop, store', 'a little', 'rest, day off', 'electricity, light']),
			vb('sukoshi', 'すこし', 'a little', ['always', 'after that', 'rest, day off', 'shop, store'], '少し'),
			vb('itsumo', 'いつも', 'always', ['a little', 'after that', 'every day', 'now']),
			vb('denki', 'でんき', 'electricity, light', ['train', 'shop, store', 'work, job', 'Japanese language'], '電気'),
			vb('nihongo', 'にほんご', 'Japanese language', ['Japan', 'Japanese person', 'work, job', 'shop, store'], '日本語'),
			vb('shigoto', 'しごと', 'work, job', ['rest, day off', 'company', 'shop, store', 'Japanese language'], '仕事'),
			vb('yasumi', 'やすみ', 'rest, day off', ['work, job', 'always', 'a little', 'after that'], '休み'),
			vb('sorekara', 'それから', 'after that', ['always', 'a little', 'together', 'today']),
			gr('u11-maeni-atode', 'Which pair is grammatically correct for "before eating" and "after eating"?', 'まえに takes dictionary form; あとで takes た-form.', '食べるまえに / 食べたあとで', ['食べたまえに / 食べるあとで', '食べるまえに / 食べるあとで', '食べてまえに / 食べてあとで']),
			gr('u11-comparison', 'What does 「車より 電車のほうが 安いです」 mean?', 'A より B のほうが [Adj].', 'Trains are cheaper than cars', ['Cars are cheaper than trains', 'Trains and cars cost the same', 'Trains are the most expensive'], 'くるまより でんしゃのほうが やすいです'),
			gr('u11-kotogadekiru', 'How do you say "I can speak Japanese" using 〜ことができる?', 'Dictionary form + ことが できます.', '日本語を 話すことが できます', ['日本語を 話したことが できます', '日本語を 話してことが できます', '日本語を 話しますことが できます']),
			gr('u11-kara-kedo', 'Choose the right connector: 「高い (　)、新しいです」 ("It is expensive, but it is new").', 'から = because · けど = but.', 'けど', ['から', 'より', 'まえに']),
			gr('u11-tari', 'How do you list representative actions ("I do things like read books and listen to music")?', 'V-たり V-たり する.', '本を 読んだり、おんがくを 聞いたり します', ['本を 読むたり、おんがくを 聞くたり します', '本を 読んで、おんがくを 聞きます', '本を 読みたり、おんがくを 聞きたり します'], 'ほんを よんだり、おんがくを きいたり します')
		],
		socraticGoal: 'Test N5 connectors (から reason, けど contrast), comparisons (AよりBのほうが〜, いちばん), 〜ことができる, 〜たり〜たり, and まえに vs あとで tense rules.',
		socraticConcepts: ['から (because) & けど (but)', 'AよりBのほうが〜 / いちばん', '〜ことができる (can do)', 'V-る まえに vs V-た あとで', 'V-たり V-たり する'],
		offlineQuestions: [
			oq('Translate "before eating" vs "after eating" using たべる, まえに, and あとで. Why does the verb tense change?', 'まえに always takes dictionary form; あとで always takes た-form.', '食べるまえに / たべるまえに (before eating) vs 食べたあとで / たべたあとで (after eating).', /(?:食べ|たべ)る\s*まえに.*(?:食べ|たべ)た\s*あとで|(?:食べ|たべ)た\s*あとで.*(?:食べ|たべ)る\s*まえに|taberu\s*mae\s*ni.*tabeta\s*ato\s*de/i)
		]
	},
	{
		id: 'u12-n5-synthesis', order: 12, title: 'JLPT N5 Reading, Listening & Final Prep', jp: 'JLPT N5 総合対策',
		stageLabel: 'Phase 4 · JLPT N5 Certification', pillars: ['kanji', 'vocab', 'grammar', 'reading-listening'], estimatedMin: 10,
		brief: 'Synthesize your N5 vocabulary, all 92 N5 kanji, existence verbs (いる/ある), and complete N5 grammar for real-world short passages and audio listening comprehension.',
		keyPoint: 'Track omitted subjects from context and read/listen for verb endings first — negation and tense always live at the end of a Japanese sentence.',
		lessons: [
			ls('u12-l1', 'Existence: いる (Animate) vs ある (Inanimate)', 'grammar',
				'Both いる and ある mean "to exist / be located" and take static location に + subject が. Use いる (います) for living/animate beings (people, animals), and ある (あります) for non-living things, places, and events.',
				[['駅に 友だちが います。', 'My friend is at the station. (animate → いる)', 'えきに ともだちが います', 'えきに ともだちが います。'], ['ここに 新しい みせが あります。', 'There is a new shop here. (inanimate → ある)', 'ここに あたらしい みせが あります', 'ここに あたらしい みせが あります。']],
				'Existence is static, NOT an action — always pair いる / ある with に (never で!).'),
			ls('u12-l2', 'JLPT N5 Reading & Listening Strategy', 'reading-listening',
				'Two habits unlock fast comprehension on JLPT N5 passages and audio: (1) Carry the topic (は) across sentences when subjects are omitted ("zero pronouns"); (2) Wait for the final verb ending before locking in meaning, because tense (ました) and negation (ません) always arrive last.',
				[['きのう 駅で 友だちに あいました。それから いっしょに コーヒーを 飲みました。', 'Yesterday I met a friend at the station. After that, (we) drank coffee together.', 'きのう えきで ともだちに あいました。それから いっしょに コーヒーを のみました。', 'きのう えきで ともだちに あいました。それから いっしょに コーヒーを のみました。'], ['きのう 雨が ふりましたから、こうえんへ 行きませんでした。', 'Because it rained yesterday, I did NOT go to the park.', 'きのう あめが ふりましたから、こうえんへ いきませんでした。', 'きのう あめが ふりましたから、こうえんへ いきませんでした。']])
		],
		items: [
			...pickKanji('山川水火木金土天空雨花東西南北分年今前後週午目口手朝夜'),
			vb('ame', 'あめ', 'rain', ['weather', 'river', 'mountain', 'flower'], '雨'),
			vb('furu', 'ふる', 'to fall (rain/snow)', ['rain', 'weather', 'to meet', 'to turn off'], '降る'),
			vb('tenki', 'てんき', 'weather', ['rain', 'electricity, light', 'mountain', 'sea, ocean'], '天気'),
			vb('yama', 'やま', 'mountain', ['river', 'sea, ocean', 'flower', 'rain'], '山'),
			vb('kawa', 'かわ', 'river', ['mountain', 'sea, ocean', 'rain', 'weather'], '川'),
			vb('umi', 'うみ', 'sea, ocean', ['river', 'mountain', 'flower', 'rain'], '海'),
			vb('hana', 'はな', 'flower', ['mountain', 'river', 'rain', 'weather'], '花'),
			vb('isshoni', 'いっしょに', 'together', ['after that', 'always', 'a little', 'every day'], '一緒に'),
			gr('u12-iru-aru', 'Choose the right existence verb: 「駅に 友だちが (　)」 ("My friend is at the station").', 'いる for animate beings · ある for inanimate things.', 'います', ['あります', 'します', 'いきます']),
			gr('u12-aru-ni', 'Choose the right location particle: 「ここ (　) 新しい みせが あります」 ("There is a new shop here").', 'Existence (いる / ある) is static.', 'に', ['で', 'を', 'と']),
			gr('u12-verb-final', 'In 「きのう 雨が ふりましたから、こうえんへ 行きませんでした」, did the speaker go to the park?', 'Always check the sentence-final verb ending.', 'No — 行きませんでした is past negative', ['Yes — they went after the rain', 'They are going tomorrow', 'They went with a friend'])
		],
		socraticGoal: 'Run a comprehensive N5 synthesis check: short 2–3 sentence N5 passage comprehension, natural translation, and catching N5 trap distinctions (いる/ある, に/で, まえに/あとで, ている).',
		socraticConcepts: ['いる (animate) vs ある (inanimate) with に', 'Short N5 passage comprehension', 'Zero-pronoun subject tracking & verb-final negation', 'Full N5 grammar synthesis'],
		offlineQuestions: [
			oq('Read: 「きのう えきで ともだちに あいました。それから いっしょに コーヒーを のみました。」 Where did they meet, and what did they do next?', 'えきで = at the station; あいました = met; それから = after that.', 'They met a friend at the station yesterday, and after that drank coffee together.', /station.*coffee|coffee.*station/i)
		]
	}
];

export const getUnitById = (id: string): PathUnit => FLUENCY_PATH.find((u) => u.id === id) ?? FLUENCY_PATH[0];

let cachedMap: Map<string, PathItem> | null = null;
export function getAllPathItemsMap(): Map<string, PathItem> {
	return (cachedMap ??= new Map(FLUENCY_PATH.flatMap((u) => u.items.map((i) => [i.id, i] as const))));
}

export const getAllGrammarItems = (): PathItem[] =>
	FLUENCY_PATH.flatMap((u) => u.items.filter((i) => i.category === 'grammar'));

export const formatUnitLessonsForPrompt = (units: PathUnit[]): string =>
	units
		.map((u) => `Unit ${u.order} (${u.title}):\n${u.lessons.map((l) => `  - ${l.title}: ${l.summary}${l.watchOut ? ` [Note: ${l.watchOut}]` : ''}`).join('\n')}`)
		.join('\n');
