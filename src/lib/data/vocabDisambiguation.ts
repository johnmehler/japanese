export interface VocabCloze {
	/** Kana-first sentence/phrase with ＿＿＿ marking the target slot */
	jp: string;
	/** Kanji-inclusive version shown when Show Kanji is enabled */
	kanji?: string;
	/** Natural English cue matching the exact grammatical/nuance slot */
	en: string;
}

export interface VocabDisambiguation {
	/** Concise grammatical / register badge (e.g. 'noun', 'い-adj', 'pre-noun (+ N)', 'v.t. (を)', 'polite') */
	pos?: string;
	/** Short contrast cue distinguishing this word from siblings */
	nuance?: string;
	/** Shared semantic cluster IDs — prevents distractor collisions and enables soft-shake recall nudges */
	groups?: string[];
	/** Context fill-in-the-blank prompt used during Stage 3 Active Recall */
	cloze?: VocabCloze;
	/** Extra valid kana readings accepted for this same entry */
	altReadings?: string[];
	/** Marks an exact duplicate CSV row to fold out while preserving every other row's stable index ID */
	duplicateOf?: string;
}

/** Exact duplicate CSV rows folded out after stable ID generation (zero ID shift for existing progress). */
export const DUPLICATE_VOCAB_IDS: Record<string, string> = {
	'n5-38-有る': 'n5-37-在る',
	'n5-210-キロ': 'n5-209-キロ',
	'n5-213-九': 'n5-198-九',
	'n4-21-うかがう': 'n4-371-伺う'
};

/**
 * Curated disambiguation metadata keyed by `${level}:${word}:${kana}`.
 * Covers ko-so-a-do demonstratives, every synonym/near-synonym cluster across N5 & N4,
 * register/politeness pairs, transitive/intransitive verb pairs, noun-vs-adjective pairs,
 * and kana homophones.
 */
export const VOCAB_DISAMBIGUATION: Record<string, VocabDisambiguation> = {
	// =========================================================================
	// KO-SO-A-DO DEMONSTRATIVES (N5 + N4)
	// =========================================================================
	'n5:これ:これ': {
		pos: 'pronoun',
		nuance: 'standalone · near speaker',
		groups: ['kosoado-ko', 'this-pronoun'],
		cloze: { jp: '＿＿＿は なんですか。', kanji: '＿＿＿は 何ですか。', en: 'What is THIS (thing near me)?' }
	},
	'n5:この:この': {
		pos: 'pre-noun (+ N)',
		nuance: 'before a noun · near speaker',
		groups: ['kosoado-ko', 'this-prenoun'],
		cloze: { jp: '＿＿＿ ほんは おもしろいです。', kanji: '＿＿＿ 本は おもしろいです。', en: 'THIS book (near me) is interesting.' }
	},
	'n5:ここ:ここ': {
		pos: 'location',
		nuance: 'place · near speaker',
		groups: ['kosoado-ko', 'place-here'],
		cloze: { jp: '＿＿＿は としょかんです。', kanji: '＿＿＿は 図書館です。', en: 'HERE is the library.' }
	},
	'n5:こっち:こっち': {
		pos: 'direction · casual',
		nuance: 'this way / side (casual)',
		groups: ['kosoado-ko', 'dir-here'],
		cloze: { jp: 'えきは ＿＿＿ だよ。', kanji: '駅は ＿＿＿ だよ。', en: 'The station is THIS WAY (casual).' }
	},
	'n5:こちら:こちら': {
		pos: 'direction · polite',
		nuance: 'this way / this person (polite)',
		groups: ['kosoado-ko', 'dir-here'],
		cloze: { jp: '＿＿＿へ どうぞ。', kanji: '＿＿＿へ どうぞ。', en: 'THIS WAY, please (polite).' }
	},
	'n5:こんな:こんな': {
		pos: 'pre-noun (+ N)',
		nuance: 'this kind of · like this',
		groups: ['kosoado-ko', 'like-this-that'],
		cloze: { jp: '＿＿＿ ほんが すきです。', kanji: '＿＿＿ 本が 好きです。', en: 'I like THIS KIND OF book.' }
	},
	'n4:こう:こう': {
		pos: 'adverb',
		nuance: 'in this way / like this',
		groups: ['kosoado-ko', 'in-this-way'],
		cloze: { jp: '＿＿＿ かいて ください。', kanji: '＿＿＿ 書いて ください。', en: 'Please write it LIKE THIS.' }
	},

	'n5:それ:それ': {
		pos: 'pronoun',
		nuance: 'standalone · near listener',
		groups: ['kosoado-so', 'that-pronoun'],
		cloze: { jp: '＿＿＿を みせて ください。', kanji: '＿＿＿を 見せて ください。', en: 'Please show me THAT ONE (near you).' }
	},
	'n5:その:その': {
		pos: 'pre-noun (+ N)',
		nuance: 'before a noun · near listener',
		groups: ['kosoado-so', 'that-prenoun'],
		cloze: { jp: '＿＿＿ かばんは あなたのですか。', kanji: '＿＿＿ かばんは あなたのですか。', en: 'Is THAT bag (near you) yours?' }
	},
	'n5:そこ:そこ': {
		pos: 'location',
		nuance: 'place · near listener',
		groups: ['kosoado-so', 'place-there'],
		cloze: { jp: '＿＿＿に おいて ください。', kanji: '＿＿＿に 置いて ください。', en: 'Please put it THERE (near you).' }
	},
	'n5:そっち:そっち': {
		pos: 'direction · casual',
		nuance: 'that way / your side (casual)',
		groups: ['kosoado-so', 'dir-there'],
		cloze: { jp: '＿＿＿の みちは ちかいよ。', kanji: '＿＿＿の 道は 近いよ。', en: 'THAT WAY (near you / your side) is closer (casual).' }
	},
	'n5:そちら:そちら': {
		pos: 'direction · polite',
		nuance: 'that way / your side (polite)',
		groups: ['kosoado-so', 'dir-there'],
		cloze: { jp: '＿＿＿の てんきは どうですか。', kanji: '＿＿＿の 天気は どうですか。', en: 'How is the weather OVER THERE (where you are, polite)?' }
	},
	'n5:そう:そう': {
		pos: 'adverb',
		nuance: 'so / that way ("that’s right")',
		groups: ['kosoado-so', 'yes', 'so-adv'],
		cloze: { jp: 'はい、＿＿＿です。', kanji: 'はい、＿＿＿です。', en: 'Yes, THAT’S RIGHT (it is so).' }
	},
	'n4:そう:そう': {
		pos: 'adverb',
		nuance: 'really? / is that so?',
		groups: ['kosoado-so', 'so-adv'],
		cloze: { jp: 'えっ、＿＿＿なんですか。', kanji: 'えっ、＿＿＿なんですか。', en: 'Oh, is that SO / REALLY?' }
	},
	'n4:そんな:そんな': {
		pos: 'pre-noun (+ N)',
		nuance: 'that kind of (just mentioned)',
		groups: ['kosoado-so', 'like-this-that'],
		cloze: { jp: '＿＿＿ ことは ありません。', kanji: '＿＿＿ ことは ありません。', en: 'There is no SUCH thing (like that).' }
	},
	'n4:そんなに:そんなに': {
		pos: 'adverb',
		nuance: 'so much / that much',
		groups: ['kosoado-so', 'like-this-that'],
		cloze: { jp: '＿＿＿ たかくないです。', kanji: '＿＿＿ 高くないです。', en: 'It’s not THAT expensive.' }
	},

	'n5:あれ:あれ': {
		pos: 'pronoun',
		nuance: 'standalone · far from both',
		groups: ['kosoado-a', 'that-pronoun'],
		cloze: { jp: '＿＿＿は ふじさんです。', kanji: '＿＿＿は 富士山です。', en: 'THAT (over there) is Mt. Fuji.' }
	},
	'n5:あの:あの': {
		pos: 'pre-noun (+ N)',
		nuance: 'before a noun · far from both',
		groups: ['kosoado-a', 'that-prenoun'],
		cloze: { jp: '＿＿＿ たてものは なんですか。', kanji: '＿＿＿ 建物は 何ですか。', en: 'What is THAT building (over there)?' }
	},
	'n5:あそこ:あそこ': {
		pos: 'location',
		nuance: 'place · far from both',
		groups: ['kosoado-a', 'place-there'],
		cloze: { jp: 'ぎんこうは ＿＿＿です。', kanji: '銀行は ＿＿＿です。', en: 'The bank is OVER THERE (that place).' }
	},
	'n5:あっち:あっち': {
		pos: 'direction · casual',
		nuance: 'that way over there (casual)',
		groups: ['kosoado-a', 'dir-there'],
		cloze: { jp: 'トイレは ＿＿＿ だよ。', kanji: 'トイレは ＿＿＿ だよ。', en: 'The restroom is THAT WAY over there (casual).' }
	},
	'n5:あちら:あちら': {
		pos: 'direction · polite',
		nuance: 'that way over there (polite)',
		groups: ['kosoado-a', 'dir-there'],
		cloze: { jp: 'でぐちは ＿＿＿でございます。', kanji: '出口は ＿＿＿でございます。', en: 'The exit is THAT WAY over there (polite).' }
	},
	'n5:向こう:むこう': {
		pos: 'noun',
		nuance: 'opposite side / across from here',
		groups: ['kosoado-a', 'place-there', 'dir-there'],
		cloze: { jp: 'かわの ＿＿＿に こうえんが あります。', kanji: '川の ＿＿＿に 公園が あります。', en: 'There is a park ON THE OTHER SIDE of the river.' }
	},
	'n4:あんな:あんな': {
		pos: 'pre-noun (+ N)',
		nuance: 'that kind of (distant / impressive)',
		groups: ['kosoado-a', 'like-this-that'],
		cloze: { jp: '＿＿＿ おおきい いえに すみたいです。', kanji: '＿＿＿ 大きい 家に 住みたいです。', en: 'I want to live in THAT KIND OF big house.' }
	},

	'n5:どれ:どれ': {
		pos: 'pronoun',
		nuance: 'which one? (out of 3+)',
		groups: ['kosoado-do', 'which'],
		cloze: { jp: 'あなたの かさは ＿＿＿ですか。', kanji: 'あなたの 傘は ＿＿＿ですか。', en: 'WHICH ONE (of 3+) is your umbrella?' }
	},
	'n5:どの:どの': {
		pos: 'pre-noun (+ N)',
		nuance: 'which [noun]? (out of 3+)',
		groups: ['kosoado-do', 'which'],
		cloze: { jp: '＿＿＿ ほんを かいますか。', kanji: '＿＿＿ 本を 買いますか。', en: 'WHICH book will you buy?' }
	},
	'n5:どこ:どこ': {
		pos: 'location',
		nuance: 'where? (what place)',
		groups: ['kosoado-do'],
		cloze: { jp: 'えきは ＿＿＿ですか。', kanji: '駅は ＿＿＿ですか。', en: 'WHERE is the station?' }
	},
	'n5:どっち:どっち': {
		pos: 'direction · casual',
		nuance: 'which of two / which way (casual)',
		groups: ['kosoado-do', 'which'],
		cloze: { jp: 'コーヒーと おちゃ、＿＿＿が いい？', kanji: 'コーヒーと お茶、＿＿＿が いい？', en: 'Coffee or tea — WHICH ONE (of two, casual)?' }
	},
	'n5:どちら:どちら': {
		pos: 'direction · polite',
		nuance: 'which of two / which way (polite)',
		groups: ['kosoado-do', 'which'],
		cloze: { jp: 'おちゃと コーヒー、＿＿＿が いいですか。', kanji: 'お茶と コーヒー、＿＿＿が いいですか。', en: 'Tea or coffee — WHICH ONE (of two, polite)?' }
	},
	'n5:どんな:どんな': {
		pos: 'pre-noun (+ N)',
		nuance: 'what kind of [noun]?',
		groups: ['kosoado-do', 'what'],
		cloze: { jp: '＿＿＿ おんがくが すきですか。', kanji: '＿＿＿ 音楽が 好きですか。', en: 'WHAT KIND OF music do you like?' }
	},
	'n5:何:なん': {
		pos: 'pronoun',
		nuance: 'what?',
		groups: ['what'],
		altReadings: ['なに'],
		cloze: { jp: 'これは ＿＿＿ですか。', kanji: 'これは ＿＿＿ですか。', en: 'WHAT is this?' }
	},
	'n5:どう:どう': {
		pos: 'adverb · neutral',
		nuance: 'how? (standard)',
		groups: ['kosoado-do', 'how'],
		cloze: { jp: 'にほんの せいかつは ＿＿＿ですか。', kanji: '日本の 生活は ＿＿＿ですか。', en: 'HOW is life in Japan? (standard)' }
	},
	'n5:いかが:いかが': {
		pos: 'adverb · polite',
		nuance: 'how? / would you like? (polite)',
		groups: ['how'],
		cloze: { jp: 'コーヒーは ＿＿＿ですか。', kanji: 'コーヒーは ＿＿＿ですか。', en: 'HOW about some coffee? (polite)' }
	},

	// =========================================================================
	// HOME / HOUSE / HOUSEHOLD & PLACES (N5)
	// =========================================================================
	'n5:家:いえ': {
		pos: 'noun',
		nuance: 'physical house / building',
		groups: ['home'],
		cloze: { jp: 'おおきい ＿＿＿を かいました。', kanji: '大きい ＿＿＿を 買いました。', en: 'I bought a big HOUSE (building).' }
	},
	'n5:うち:うち': {
		pos: 'noun',
		nuance: 'my home / personal in-group',
		groups: ['home'],
		cloze: { jp: 'わたしの ＿＿＿へ あそびに きて ください。', kanji: '私の ＿＿＿へ 遊びに 来て ください。', en: 'Please come visit MY HOME / place.' }
	},
	'n5:家庭:かてい': {
		pos: 'noun',
		nuance: 'household / family domestic life',
		groups: ['home'],
		cloze: { jp: 'あたたかい ＿＿＿を つくりたいです。', kanji: '暖かい ＿＿＿を 作りたいです。', en: 'I want to build a warm HOUSEHOLD / family home.' }
	},
	'n5:入口:いりぐち': {
		pos: 'noun',
		nuance: 'general entrance (station, shop, park)',
		groups: ['entrance']
	},
	'n5:玄関:げんかん': {
		pos: 'noun',
		nuance: 'entryway where shoes come off',
		groups: ['entrance'],
		cloze: { jp: '＿＿＿で くつを ぬぎます。', kanji: '＿＿＿で 靴を 脱ぎます。', en: 'Take off your shoes at the ENTRYWAY.' }
	},
	'n5:戸:と': {
		pos: 'noun',
		nuance: 'sliding / Japanese-style door',
		groups: ['door']
	},
	'n5:ドア:ドア': {
		pos: 'noun · katakana',
		nuance: 'Western-style hinged door',
		groups: ['door']
	},
	'n5:お手洗い:おてあらい': {
		pos: 'noun · polite',
		nuance: 'restroom (polite Japanese word)',
		groups: ['restroom']
	},
	'n5:トイレ:トイレ': {
		pos: 'noun · katakana',
		nuance: 'toilet / bathroom (everyday loanword)',
		groups: ['restroom']
	},
	'n5:店:みせ': {
		pos: 'noun',
		nuance: 'standalone word for shop / store',
		groups: ['shop']
	},
	'n5:～屋:～や': {
		pos: 'suffix',
		nuance: 'attaches to goods (e.g. ほんや = bookstore)',
		groups: ['shop'],
		cloze: { jp: 'ほん＿＿＿で じしょを かいました。', kanji: '本＿＿＿で 辞書を 買いました。', en: 'I bought a dictionary at the bookSHOP.' }
	},

	// =========================================================================
	// YES / WHO / WHY / I / EVERYONE / POLITENESS PAIRS (N5 + N4)
	// =========================================================================
	'n5:はい:はい': {
		pos: 'interj. · polite',
		nuance: 'standard polite "yes"',
		groups: ['yes']
	},
	'n5:ええ:ええ': {
		pos: 'interj. · soft polite',
		nuance: 'softer conversational "yes / yeah"',
		groups: ['yes']
	},
	'n4:うん:うん': {
		pos: 'interj. · casual',
		nuance: 'casual "yeah / uh-huh"',
		groups: ['yes', 'ok-good']
	},
	'n5:誰:だれ': {
		pos: 'pronoun · neutral',
		nuance: 'who? (standard)',
		groups: ['who']
	},
	'n5:どなた:どなた': {
		pos: 'pronoun · polite',
		nuance: 'who? (respectful / polite)',
		groups: ['who'],
		cloze: { jp: 'あの かたは ＿＿＿ですか。', kanji: 'あの 方は ＿＿＿ですか。', en: 'WHO is that person? (very polite)' }
	},
	'n5:どうして:どうして': {
		pos: 'adverb · spoken',
		nuance: 'why? (everyday conversational)',
		groups: ['why']
	},
	'n5:なぜ:なぜ': {
		pos: 'adverb · formal',
		nuance: 'why? (written / slightly formal)',
		groups: ['why']
	},
	'n5:私:わたし': {
		pos: 'pronoun · standard',
		nuance: 'I / me (standard polite & neutral)',
		groups: ['pronoun-i']
	},
	'n5:私:わたくし': {
		pos: 'pronoun · formal',
		nuance: 'I / me (very formal / humble)',
		groups: ['pronoun-i']
	},
	'n4:僕:ぼく': {
		pos: 'pronoun · casual masc.',
		nuance: 'I / me (casual masculine)',
		groups: ['pronoun-i']
	},
	'n5:自分:じぶん': {
		pos: 'pronoun',
		nuance: 'oneself / myself (reflexive)',
		groups: ['pronoun-i']
	},
	'n5:みんな:みんな': {
		pos: 'noun · casual',
		nuance: 'everyone / everything (casual)',
		groups: ['everyone', 'all']
	},
	'n5:皆さん:みなさん': {
		pos: 'noun · polite',
		nuance: 'everyone / ladies and gentlemen (polite)',
		groups: ['everyone']
	},
	'n5:全部:ぜんぶ': {
		pos: 'noun',
		nuance: 'all / the whole thing (things/total)',
		groups: ['all']
	},

	// =========================================================================
	// FAMILY: MY FAMILY (HUMBLE) vs SOMEONE ELSE'S (POLITE) (N5 + N4)
	// =========================================================================
	'n5:父:ちち': { pos: 'noun · my family', nuance: 'my own father (to outsiders)', groups: ['father'] },
	'n5:お父さん:おとうさん': { pos: 'noun · polite', nuance: 'someone else’s father / "Dad"', groups: ['father'] },
	'n5:母:はは': { pos: 'noun · my family', nuance: 'my own mother (to outsiders)', groups: ['mother'] },
	'n5:お母さん:おかあさん': { pos: 'noun · polite', nuance: 'someone else’s mother / "Mom"', groups: ['mother'] },
	'n5:兄:あに': { pos: 'noun · my family', nuance: 'my own older brother', groups: ['older-brother'] },
	'n5:お兄さん:おにいさん': { pos: 'noun · polite', nuance: 'someone else’s older brother', groups: ['older-brother'] },
	'n5:姉:あね': { pos: 'noun · my family', nuance: 'my own older sister', groups: ['older-sister'] },
	'n5:お姉さん:おねえさん': { pos: 'noun · polite', nuance: 'someone else’s older sister', groups: ['older-sister'] },
	'n5:奥さん:おくさん': { pos: 'noun · polite', nuance: 'someone else’s wife', groups: ['wife'] },
	'n4:妻:つま': { pos: 'noun · my family', nuance: 'my own wife (standard)', groups: ['wife'] },
	'n4:家内:かない': { pos: 'noun · my family', nuance: 'my own wife (traditional humble)', groups: ['wife'] },
	'n4:夫:おっと': { pos: 'noun · my family', nuance: 'my own husband', groups: ['husband'] },
	'n4:ご主人:ごしゅじん': { pos: 'noun · polite', nuance: 'someone else’s husband', groups: ['husband'] },
	'n4:娘:むすめ': { pos: 'noun · my family', nuance: 'my own daughter', groups: ['daughter'] },
	'n4:お嬢さん:おじょうさん': { pos: 'noun · polite', nuance: 'someone else’s daughter', groups: ['daughter'] },
	'n4:子:こ': { pos: 'noun · plain', nuance: 'child (general / one’s own)', groups: ['child'] },
	'n4:お子さん:おこさん': { pos: 'noun · polite', nuance: 'someone else’s child', groups: ['child'] },
	'n4:赤ちゃん:あかちゃん': { pos: 'noun · everyday', nuance: 'baby (warm everyday word)', groups: ['baby'] },
	'n4:赤ん坊:あかんぼう': { pos: 'noun · literary', nuance: 'infant / baby (more formal/blunt)', groups: ['baby'] },

	// =========================================================================
	// NOUN vs ADJECTIVE / PRE-NOUN PAIRS (COLORS, SIZE, QUANTITY) (N5)
	// =========================================================================
	'n5:黒:くろ': {
		pos: 'noun',
		nuance: 'the color black (noun)',
		groups: ['black'],
		cloze: { jp: '＿＿＿が すきです。', kanji: '＿＿＿が 好きです。', en: 'I like BLACK (the color — noun).' }
	},
	'n5:黒い:くろい': {
		pos: 'い-adj',
		nuance: 'black (describing a noun)',
		groups: ['black'],
		cloze: { jp: '＿＿＿ ねこが います。', kanji: '＿＿＿ 猫が います。', en: 'There is a BLACK cat (adjective).' }
	},
	'n5:白:しろ': {
		pos: 'noun',
		nuance: 'the color white (noun)',
		groups: ['white'],
		cloze: { jp: '＿＿＿と くろ。', kanji: '＿＿＿と 黒。', en: 'WHITE and black (noun).' }
	},
	'n5:白い:しろい': {
		pos: 'い-adj',
		nuance: 'white (describing a noun)',
		groups: ['white'],
		cloze: { jp: '＿＿＿ シャツを きました。', kanji: '＿＿＿ シャツを 着ました。', en: 'I wore a WHITE shirt (adjective).' }
	},
	'n5:黄色:きいろ': {
		pos: 'noun',
		nuance: 'the color yellow (noun)',
		groups: ['yellow'],
		cloze: { jp: '＿＿＿が いちばん すきです。', kanji: '＿＿＿が 一番 好きです。', en: 'I like YELLOW best (noun).' }
	},
	'n5:黄色い:きいろい': {
		pos: 'い-adj',
		nuance: 'yellow (describing a noun)',
		groups: ['yellow'],
		cloze: { jp: '＿＿＿ はなが さきました。', kanji: '＿＿＿ 花が 咲きました。', en: 'YELLOW flowers bloomed (adjective).' }
	},
	'n5:大きい:おおきい': {
		pos: 'い-adj',
		nuance: 'big (can end a sentence or precede a noun)',
		groups: ['big'],
		cloze: { jp: 'この へやは ＿＿＿です。', kanji: 'この 部屋は ＿＿＿です。', en: 'This room is BIG (predicate い-adj).' }
	},
	'n5:大きな:おおきな': {
		pos: 'pre-noun (+ N)',
		nuance: 'big (ONLY before a noun, never at end)',
		groups: ['big'],
		cloze: { jp: '＿＿＿ きが あります。', kanji: '＿＿＿ 木が あります。', en: 'There is a BIG tree (pre-noun 〜な form).' }
	},
	'n5:小さい:ちいさい': {
		pos: 'い-adj',
		nuance: 'small (can end a sentence or precede a noun)',
		groups: ['small'],
		cloze: { jp: 'この いぬは ＿＿＿です。', kanji: 'この 犬は ＿＿＿です。', en: 'This dog is SMALL (predicate い-adj).' }
	},
	'n5:小さな:ちいさな': {
		pos: 'pre-noun (+ N)',
		nuance: 'small (ONLY before a noun, never at end)',
		groups: ['small'],
		cloze: { jp: '＿＿＿ みせに はいりました。', kanji: '＿＿＿ 店に 入りました。', en: 'I entered a SMALL shop (pre-noun 〜な form).' }
	},
	'n5:多い:おおい': {
		pos: 'い-adj',
		nuance: 'many / numerous (predicate adjective)',
		groups: ['many'],
		cloze: { jp: 'きょうは ひとが ＿＿＿です。', kanji: '今日は 人が ＿＿＿です。', en: 'There are MANY people today (い-adj).' }
	},
	'n5:沢山:たくさん': {
		pos: 'adverb / noun',
		nuance: 'a lot / plenty (modifies verb or noun)',
		groups: ['many'],
		cloze: { jp: 'りんごを ＿＿＿ たべました。', kanji: 'りんごを ＿＿＿ 食べました。', en: 'I ate A LOT OF apples (adverb).' }
	},
	'n5:少ない:すくない': {
		pos: 'い-adj',
		nuance: 'few / scarce (opposite of 多い)',
		groups: ['few-little'],
		cloze: { jp: 'きょうは ひとが ＿＿＿です。', kanji: '今日は 人が ＿＿＿です。', en: 'There are FEW people today (い-adj).' }
	},
	'n5:少し:すこし': {
		pos: 'adverb',
		nuance: 'a little / a small amount (neutral)',
		groups: ['few-little'],
		cloze: { jp: 'にほんごが ＿＿＿ わかります。', kanji: '日本語が ＿＿＿ 分かります。', en: 'I understand A LITTLE Japanese.' }
	},
	'n5:ちょっと:ちょっと': {
		pos: 'adverb · casual',
		nuance: 'a bit / just a moment (casual)',
		groups: ['few-little'],
		cloze: { jp: '＿＿＿ まって ください。', kanji: '＿＿＿ 待って ください。', en: 'Please wait A SECOND / a bit.' }
	},

	// =========================================================================
	// TEMPERATURE, SIZE, DIMENSIONS & QUALITY ADJECTIVES (N5 + N4)
	// =========================================================================
	'n5:暖かい:あたたかい': { pos: 'い-adj', nuance: 'pleasantly warm (weather/air)', groups: ['hot-warm'] },
	'n5:暑い:あつい': {
		pos: 'い-adj',
		nuance: 'hot weather / climate (暑い)',
		groups: ['hot-warm'],
		cloze: { jp: 'きょうは とても ＿＿＿です。', kanji: '今日は とても ＿＿＿です。', en: 'Today (the weather) is very HOT.' }
	},
	'n5:熱い:あつい': {
		pos: 'い-adj',
		nuance: 'hot to the touch (tea, food — 熱い)',
		groups: ['hot-warm'],
		cloze: { jp: 'この おちゃは ＿＿＿です。', kanji: 'この お茶は ＿＿＿です。', en: 'This tea is HOT (to the touch).' }
	},
	'n5:厚い:あつい': {
		pos: 'い-adj',
		nuance: 'thick (flat things like books/coats — 厚い)',
		groups: ['thick'],
		cloze: { jp: '＿＿＿ ほんを よんでいます。', kanji: '＿＿＿ 本を 読んでいます。', en: 'I am reading a THICK book (flat object).' }
	},
	'n5:太い:ふとい': {
		pos: 'い-adj',
		nuance: 'thick / fat (cylindrical: arms, pencils, noodles)',
		groups: ['thick'],
		cloze: { jp: '＿＿＿ ペンで かきます。', kanji: '＿＿＿ ペンで 書きます。', en: 'Write with a THICK pen (cylindrical).' }
	},
	'n5:薄い:うすい': { pos: 'い-adj', nuance: 'thin (flat: paper/book) or weak (flavor/color)', groups: ['thin', 'weak'] },
	'n5:細い:ほそい': { pos: 'い-adj', nuance: 'thin / slender (cylindrical: waist, road, pen)', groups: ['thin'] },
	'n5:弱い:よわい': { pos: 'い-adj', nuance: 'weak (strength / health / will)', groups: ['weak'] },
	'n5:寒い:さむい': {
		pos: 'い-adj',
		nuance: 'cold weather / chilly air',
		groups: ['cold'],
		cloze: { jp: 'ふゆは ＿＿＿です。', kanji: '冬は ＿＿＿です。', en: 'Winter (weather) is COLD.' }
	},
	'n5:冷たい:つめたい': {
		pos: 'い-adj',
		nuance: 'cold to the touch (drinks, ice, hands)',
		groups: ['cold'],
		cloze: { jp: '＿＿＿ みずを のみたいです。', kanji: '＿＿＿ 水を 飲みたいです。', en: 'I want to drink COLD water (to the touch).' }
	},
	'n5:涼しい:すずしい': { pos: 'い-adj', nuance: 'refreshingly cool (weather / breeze)', groups: ['cold'] },
	'n5:風邪:かぜ': { pos: 'noun', nuance: 'a cold / illness (noun — 風邪)', groups: ['cold-illness'] },
	'n5:風:かぜ': { pos: 'noun', nuance: 'wind / breeze (風)' },
	'n5:短い:みじかい': { pos: 'い-adj', nuance: 'short in length or time (opposite of 長い)', groups: ['short'] },
	'n5:低い:ひくい': { pos: 'い-adj', nuance: 'low / short in height (opposite of 高い)', groups: ['short'] },
	'n5:近い:ちかい': { pos: 'い-adj', nuance: 'near / close in distance (opposite of 遠い)', groups: ['near', 'short'] },
	'n5:そば:そば': { pos: 'noun', nuance: 'right beside / near (location noun)', groups: ['near', 'beside'] },
	'n5:横:よこ': { pos: 'noun', nuance: 'side / next to / horizontal', groups: ['beside'] },
	'n5:忙しい:いそがしい': { pos: 'い-adj', nuance: 'busy (a person’s schedule)', groups: ['busy'] },
	'n5:にぎやか:にぎやか': { pos: 'な-adj', nuance: 'lively / bustling (a street or town)', groups: ['busy'] },
	'n5:丈夫:じょうぶ': { pos: 'な-adj', nuance: 'sturdy / durable / healthy', groups: ['strong'] },
	'n5:強い:つよい': { pos: 'い-adj', nuance: 'strong / powerful', groups: ['strong'] },
	'n5:結構:けっこう': { pos: 'な-adj / adv', nuance: 'fine / enough / fairly ("no thank you")', groups: ['splendid'] },
	'n5:りっぱ:りっぱ': { pos: 'な-adj', nuance: 'splendid / magnificent / admirable', groups: ['splendid'] },
	'n5:嫌:いや': { pos: 'な-adj', nuance: 'disagreeable / unpleasant (general)', groups: ['unpleasant'] },
	'n5:まずい:まずい': { pos: 'い-adj', nuance: 'bad-tasting (food / drink)', groups: ['unpleasant'] },
	'n5:早い:はやい': { pos: 'い-adj', nuance: 'early in time (早い)' },
	'n5:速い:はやい': { pos: 'い-adj', nuance: 'fast in speed (速い)' },
	'n4:厳しい:きびしい': { pos: 'い-adj', nuance: 'strict / harsh / tough (rules, teacher)', groups: ['hard'] },
	'n4:堅:かたい': { pos: 'い-adj', nuance: 'physically hard / solid / firm', groups: ['hard'] },
	'n4:柔らかい:やわらかい': { pos: 'い-adj', nuance: 'soft / tender (texture)', groups: ['soft'] },
	'n4:ソフト:ソフト': { pos: 'noun / な-adj · katakana', nuance: 'soft / software / soft-serve', groups: ['soft'] },
	'n4:おかしい:おかしい': { pos: 'い-adj', nuance: 'strange / funny / laughable', groups: ['strange'] },
	'n4:変:へん': { pos: 'な-adj', nuance: 'weird / odd / unusual', groups: ['strange'] },

	// =========================================================================
	// EXISTENCE, TRANSITIVE / INTRANSITIVE & CORE VERB FAMILIES (N5 + N4)
	// =========================================================================
	'n5:在る:ある': {
		pos: 'v.i. · inanimate',
		nuance: 'exist / have (non-living things)',
		groups: ['exist'],
		cloze: { jp: 'つくえの うえに ほんが ＿＿＿。', kanji: '机の 上に 本が ＿＿＿。', en: 'There IS a book on the desk (inanimate).' }
	},
	'n5:居る:いる': {
		pos: 'v.i. · animate',
		nuance: 'exist / be (people & animals)',
		groups: ['exist'],
		cloze: { jp: 'こうえんに いぬが ＿＿＿。', kanji: '公園に 犬が ＿＿＿。', en: 'There IS a dog in the park (animate).' }
	},
	'n5:要る:いる': { pos: 'v.i. (が)', nuance: 'to need / require (要る)' },
	'n5:開く:あく': {
		pos: 'v.i. (が)',
		nuance: 'open by itself (intransitive)',
		groups: ['open'],
		cloze: { jp: 'ドアが ＿＿＿。', kanji: 'ドアが ＿＿＿。', en: 'The door OPENS (by itself — が).' }
	},
	'n5:開ける:あける': {
		pos: 'v.t. (を)',
		nuance: 'open something (transitive)',
		groups: ['open'],
		cloze: { jp: 'まどを ＿＿＿。', kanji: '窓を ＿＿＿。', en: 'I OPEN the window (something — を).' }
	},
	'n4:開く:ひらく': {
		pos: 'v.t. / v.i.',
		nuance: 'open wide (book/umbrella) or hold an event',
		groups: ['open'],
		cloze: { jp: 'ほんを ＿＿＿。', kanji: '本を ＿＿＿。', en: 'OPEN the book (wide).' }
	},
	'n4:空く:あく': {
		pos: 'v.i. (が)',
		nuance: 'become vacant / free (seat, room)',
		groups: ['open', 'empty'],
		cloze: { jp: 'せきが ＿＿＿。', kanji: '席が ＿＿＿。', en: 'A seat BECOMES FREE / vacant.' }
	},
	'n4:空く:すく': {
		pos: 'v.i. (が)',
		nuance: 'become less crowded / become hungry',
		groups: ['empty'],
		cloze: { jp: 'おなかが ＿＿＿。', kanji: 'おなかが ＿＿＿。', en: 'My stomach gets EMPTY (hungry).' }
	},
	'n5:閉まる:しまる': {
		pos: 'v.i. (が)',
		nuance: 'close by itself (intransitive)',
		groups: ['close'],
		cloze: { jp: 'ドアが ＿＿＿。', kanji: 'ドアが ＿＿＿。', en: 'The door CLOSES (by itself — が).' }
	},
	'n5:閉める:しめる': {
		pos: 'v.t. (を)',
		nuance: 'close / shut something (transitive)',
		groups: ['close'],
		cloze: { jp: 'まどを ＿＿＿。', kanji: '窓を ＿＿＿。', en: 'I CLOSE the window (something — を).' }
	},
	'n5:締める:しめる': { pos: 'v.t. (を)', nuance: 'tie / fasten / tighten (ネクタイを締める)' },
	'n5:終る:おわる': { pos: 'v.i.', nuance: 'finish / come to an end (class, movie)', groups: ['end'] },

	// Wearing verbs (N5)
	'n5:着る:きる': {
		pos: 'v.t. · upper body',
		nuance: 'wear on upper body (shirt, coat, jacket)',
		groups: ['wear'],
		cloze: { jp: 'シャツを ＿＿＿。', kanji: 'シャツを ＿＿＿。', en: 'PUT ON a shirt (upper body).' }
	},
	'n5:切る:きる': { pos: 'v.t. (を)', nuance: 'to cut / slice (切る)' },
	'n5:はく:はく': {
		pos: 'v.t. · lower body',
		nuance: 'wear below waist (pants, skirt, shoes, socks)',
		groups: ['wear'],
		cloze: { jp: 'くつを ＿＿＿。', kanji: '靴を ＿＿＿。', en: 'PUT ON shoes (below the waist).' }
	},
	'n5:かぶる:かぶる': {
		pos: 'v.t. · head',
		nuance: 'wear on the head (hat, cap)',
		groups: ['wear'],
		cloze: { jp: 'ぼうしを ＿＿＿。', kanji: '帽子を ＿＿＿。', en: 'PUT ON a hat (on the head).' }
	},
	'n5:掛ける:かける': {
		pos: 'v.t. · glasses/hang',
		nuance: 'put on glasses (or hang something)',
		groups: ['wear'],
		cloze: { jp: 'めがねを ＿＿＿。', kanji: 'めがねを ＿＿＿。', en: 'PUT ON glasses.' }
	},
	'n5:かける:かける': { pos: 'v.t. · phone', nuance: 'make a phone call (でんわをかける)', groups: ['call'] },
	'n5:呼ぶ:よぶ': { pos: 'v.t.', nuance: 'call out to someone / summon / invite', groups: ['call'] },

	// Do / Learn / Ask / See / Take / Work / Play / Hold / Understand / Raise (N5)
	'n5:する:する': { pos: 'v.t. · standard', nuance: 'to do (general / standard)', groups: ['do'] },
	'n5:やる:やる': { pos: 'v.t. · casual', nuance: 'to do (casual / colloquial)', groups: ['do'] },
	'n5:覚える:おぼえる': { pos: 'v.t.', nuance: 'memorize / commit to memory', groups: ['learn'] },
	'n5:習う:ならう': { pos: 'v.t.', nuance: 'learn from a teacher / take lessons', groups: ['learn'] },
	'n5:聞く:きく': { pos: 'v.t.', nuance: 'hear, listen, or ask a question', groups: ['ask'] },
	'n5:頼む:たのむ': { pos: 'v.t.', nuance: 'ask a favor / request', groups: ['ask'] },
	'n5:会う:あう': { pos: 'v.i. (に)', nuance: 'meet someone in person', groups: ['see'] },
	'n5:見る:みる': { pos: 'v.t. (を)', nuance: 'see, look at, watch', groups: ['see'] },
	'n5:取る:とる': { pos: 'v.t.', nuance: 'take / grab / pick up (取る)', groups: ['take'] },
	'n5:撮る:とる': { pos: 'v.t.', nuance: 'take a photo / shoot film (撮る)', groups: ['take'] },
	'n5:作る:つくる': { pos: 'v.t.', nuance: 'make / build / cook' },
	'n5:働く:はたらく': { pos: 'v.i.', nuance: 'to work / labor (action)', groups: ['work'] },
	'n5:勤める:つとめる': { pos: 'v.i. (に)', nuance: 'be employed at (a company)', groups: ['work'] },
	'n5:遊ぶ:あそぶ': { pos: 'v.i.', nuance: 'play / hang out / have fun', groups: ['play'] },
	'n5:弾く:ひく': { pos: 'v.t.', nuance: 'play piano / guitar / stringed instrument', groups: ['play'] },
	'n5:引く:ひく': { pos: 'v.t.', nuance: 'pull / draw (引く)' },
	'n5:入る:はいる': { pos: 'v.i. (に)', nuance: 'enter / go inside' },
	'n5:持つ:もつ': { pos: 'v.t. (を)', nuance: 'hold / carry / own' },
	'n5:知る:しる': { pos: 'v.t.', nuance: 'get to know / have knowledge of', groups: ['understand'] },
	'n5:分かる:わかる': { pos: 'v.i. (が)', nuance: 'understand / comprehend', groups: ['understand'] },
	'n5:上げる:あげる': { pos: 'v.t.', nuance: 'lift / raise up (上げる)', groups: ['raise'] },
	'n5:差す:さす': { pos: 'v.t.', nuance: 'hold up an umbrella (かさを差す)', groups: ['raise'] },
	'n5:吹く:ふく': { pos: 'v.i. · verb', nuance: 'blow (wind — 吹く)' },
	'n5:服:ふく': { pos: 'noun', nuance: 'clothes (服)' },
	'n5:貼る:はる': { pos: 'v.t. · verb', nuance: 'stick / paste / post (貼る)' },
	'n5:春:はる': { pos: 'noun', nuance: 'spring season (春)' },
	'n5:橋:はし': { pos: 'noun', nuance: 'bridge (橋)' },
	'n5:箸:はし': { pos: 'noun', nuance: 'chopsticks (箸)' },
	'n5:花:はな': { pos: 'noun', nuance: 'flower (花)' },
	'n5:鼻:はな': { pos: 'noun', nuance: 'nose (鼻)' },
	'n5:雨:あめ': { pos: 'noun', nuance: 'rain (雨)' },
	'n5:飴:あめ': { pos: 'noun', nuance: 'hard candy (飴)' },

	// =========================================================================
	// N4 TRANSITIVE / INTRANSITIVE, BREAK / STOP / DROP / GIVE / KEIGO VERBS
	// =========================================================================
	'n4:沸く:わく': {
		pos: 'v.i. (が)',
		nuance: 'boil by itself (water boils)',
		groups: ['boil'],
		cloze: { jp: 'おゆが ＿＿＿。', kanji: 'お湯が ＿＿＿。', en: 'The water BOILS (by itself — が).' }
	},
	'n4:沸かす:わかす': {
		pos: 'v.t. (を)',
		nuance: 'boil something (heat water up)',
		groups: ['boil'],
		cloze: { jp: 'おゆを ＿＿＿。', kanji: 'お湯を ＿＿＿。', en: 'I BOIL water (transitive — を).' }
	},
	'n4:変える:かえる': {
		pos: 'v.t. (を)',
		nuance: 'change / alter something',
		groups: ['change-verb'],
		cloze: { jp: 'よていを ＿＿＿。', kanji: '予定を ＿＿＿。', en: 'I CHANGE the schedule (transitive — を).' }
	},
	'n4:変わる:かわる': {
		pos: 'v.i. (が)',
		nuance: 'change by itself',
		groups: ['change-verb'],
		cloze: { jp: 'てんきが ＿＿＿。', kanji: '天気が ＿＿＿。', en: 'The weather CHANGES (by itself — が).' }
	},
	'n4:乗り換える:のりかえる': { pos: 'v.t.', nuance: 'transfer trains / buses', groups: ['change-verb'] },
	'n4:集める:あつめる': {
		pos: 'v.t. (を)',
		nuance: 'collect / gather things',
		groups: ['gather'],
		cloze: { jp: 'きってを ＿＿＿。', kanji: '切手を ＿＿＿。', en: 'I COLLECT stamps (transitive — を).' }
	},
	'n4:集まる:あつまる': {
		pos: 'v.i. (が)',
		nuance: 'gather together (people/things)',
		groups: ['gather'],
		cloze: { jp: 'ひとが ＿＿＿。', kanji: '人が ＿＿＿。', en: 'People GATHER (intransitive — が).' }
	},
	'n4:壊す:こわす': {
		pos: 'v.t. (を)',
		nuance: 'break / wreck something (machine, toy)',
		groups: ['break'],
		cloze: { jp: 'パソコンを ＿＿＿。', kanji: 'パソコンを ＿＿＿。', en: 'I BROKE the computer (transitive — を).' }
	},
	'n4:壊れる:こわれる': {
		pos: 'v.i. (が)',
		nuance: 'break down / get broken (machine, toy)',
		groups: ['break'],
		cloze: { jp: 'とけいが ＿＿＿。', kanji: '時計が ＿＿＿。', en: 'The watch BROKE (intransitive — が).' }
	},
	'n4:折る:おる': {
		pos: 'v.t. (を)',
		nuance: 'fold (paper) or snap (stick/bone)',
		groups: ['break'],
		cloze: { jp: 'かみを ＿＿＿。', kanji: '紙を ＿＿＿。', en: 'FOLD the paper / SNAP a stick (transitive).' }
	},
	'n4:折れる:おれる': {
		pos: 'v.i. (が)',
		nuance: 'snap / break (stick, bone, branch)',
		groups: ['break'],
		cloze: { jp: 'えだが ＿＿＿。', kanji: '枝が ＿＿＿。', en: 'The branch SNAPPED (intransitive — が).' }
	},
	'n4:割れる:われる': {
		pos: 'v.i. (が)',
		nuance: 'shatter / crack (glass, plate, cup)',
		groups: ['break'],
		cloze: { jp: 'コップが ＿＿＿。', kanji: 'コップが ＿＿＿。', en: 'The glass SHATTERED (intransitive — が).' }
	},
	'n4:倒れる:たおれる': { pos: 'v.i. (が)', nuance: 'collapse / fall over (person, tree, building)', groups: ['break'] },
	'n4:落る:おちる': {
		pos: 'v.i. (が)',
		nuance: 'fall / drop down (intransitive)',
		groups: ['fall-drop'],
		cloze: { jp: 'さいふが ＿＿＿。', kanji: '財布が ＿＿＿。', en: 'My wallet FELL / dropped (intransitive — が).' }
	},
	'n4:落す:おとす': {
		pos: 'v.t. (を)',
		nuance: 'drop / lose something (transitive)',
		groups: ['fall-drop'],
		cloze: { jp: 'かぎを ＿＿＿。', kanji: '鍵を ＿＿＿。', en: 'I DROPPED / lost my key (transitive — を).' }
	},
	'n4:下る:さがる': { pos: 'v.i. (が)', nuance: 'go down / descend (temperature, price, level)', groups: ['fall-drop'] },
	'n4:止む:やむ': {
		pos: 'v.i. (が)',
		nuance: 'cease / let up (rain, wind, snow)',
		groups: ['stop'],
		cloze: { jp: 'あめが ＿＿＿。', kanji: '雨が ＿＿＿。', en: 'The rain STOPS / lets up (intransitive).' }
	},
	'n4:止める:やめる': {
		pos: 'v.t. (を)',
		nuance: 'quit / give up (a job, smoking, habit)',
		groups: ['stop', 'end'],
		cloze: { jp: 'たばこを ＿＿＿。', kanji: 'たばこを ＿＿＿。', en: 'QUIT / stop smoking (give up).' }
	},
	'n4:止める:とめる': {
		pos: 'v.t. (を)',
		nuance: 'bring something to a halt (car, machine)',
		groups: ['stop'],
		cloze: { jp: 'くるまを ＿＿＿。', kanji: '車を ＿＿＿。', en: 'STOP / park the car (halt movement).' }
	},
	'n4:済む:すむ': { pos: 'v.i. (が)', nuance: 'be finished / wrap up (errands, work)', groups: ['end'] },
	'n4:見つける:みつける': { pos: 'v.t. (を)', nuance: 'find / discover something (transitive)', groups: ['find'] },
	'n4:見つかる:みつかる': { pos: 'v.i. (が)', nuance: 'be found (intransitive)', groups: ['find'] },
	'n4:拾う:ひろう': { pos: 'v.t. (を)', nuance: 'pick up off the ground', groups: ['find'] },
	'n4:思う:おもう': { pos: 'v.t.', nuance: 'think / feel (gut impression, opinion)', groups: ['think'] },
	'n4:考える:かんがえる': { pos: 'v.t.', nuance: 'think carefully / consider / ponder', groups: ['think'] },
	'n4:触る:さわる': { pos: 'v.i. (に)', nuance: 'physically touch / feel with hand' },
	'n4:移る:うつる': { pos: 'v.i.', nuance: 'relocate / transfer (house, seat, illness)', groups: ['move'] },
	'n4:動く:うごく': { pos: 'v.i.', nuance: 'move / operate (physical motion)', groups: ['move'] },
	'n4:受ける:うける': { pos: 'v.t.', nuance: 'take an exam / receive', groups: ['take-n4'] },
	'n4:連れる:つれる': { pos: 'v.t.', nuance: 'take / bring a person along', groups: ['take-n4'] },
	'n4:調べる:しらべる': { pos: 'v.t.', nuance: 'look up / investigate / check', groups: ['check'] },
	'n4:チェックする:チェックする': { pos: 'v.t. · katakana', nuance: 'check / tick off (loanword)', groups: ['check'] },
	'n4:驚く:おどろく': { pos: 'v.i. · standard', nuance: 'be surprised / astonished', groups: ['surprised'] },
	'n4:びっくりする:びっくりする': { pos: 'v.i. · casual', nuance: 'be startled / surprised (conversational)', groups: ['surprised'] },
	'n4:負ける:まける': { pos: 'v.i.', nuance: 'lose a match / be defeated' },
	'n4:建てる:たてる': { pos: 'v.t.', nuance: 'build a house / building (建てる)' },
	'n4:立てる:たてる': { pos: 'v.t.', nuance: 'stand something upright (立てる)' },
	'n4:無くなる:なくなる': { pos: 'v.i.', nuance: 'disappear / run out / get lost (無くなる)' },
	'n4:亡くなる:なくなる': { pos: 'v.i. · polite', nuance: 'pass away / die (亡くなる)' },
	'n4:治る:なおる': { pos: 'v.i.', nuance: 'heal / recover from illness (治る)' },
	'n4:直る:なおる': { pos: 'v.i.', nuance: 'get repaired / fixed (直る)' },
	'n4:尋ねる:たずねる': { pos: 'v.t.', nuance: 'inquire / ask a question (尋ねる)', groups: ['ask'] },
	'n4:訪ねる:たずねる': { pos: 'v.t.', nuance: 'visit someone’s place (訪ねる)' },

	// Giving / Receiving & Keigo (N4)
	'n4:あげる:あげる': {
		pos: 'v.t. · outward',
		nuance: 'I/someone give to another (away from me)',
		groups: ['give'],
		cloze: { jp: 'ともだちに プレゼントを ＿＿＿。', kanji: '友だちに プレゼントを ＿＿＿。', en: 'I GIVE a present to my friend (outward).' }
	},
	'n4:くれる:くれる': {
		pos: 'v.t. · toward me',
		nuance: 'someone gives to ME / my in-group',
		groups: ['give'],
		cloze: { jp: 'ともだちが わたしに ほんを ＿＿＿。', kanji: '友だちが 私に 本を ＿＿＿。', en: 'My friend GIVES a book to ME (inward).' }
	},
	'n4:くださる:くださる': {
		pos: 'v.t. · honorific',
		nuance: 'a superior gives to ME (honorific くれる)',
		groups: ['give'],
		cloze: { jp: 'せんせいが わたしに ほんを ＿＿＿。', kanji: '先生が 私に 本を ＿＿＿。', en: 'The teacher GIVES a book to ME (honorific).' }
	},
	'n4:差し上げる:さしあげる': { pos: 'v.t. · humble', nuance: 'humbly give to a superior (humble あげる)', groups: ['give'] },
	'n4:暮れる:くれる': { pos: 'v.i.', nuance: 'grow dark / sun sets (暮れる)' },
	'n4:～ございます:～ございます': { pos: 'polite verb', nuance: 'polite form of ある (exist / have)', groups: ['keigo-be'] },
	'n4:いらっしゃる:いらっしゃる': { pos: 'honorific verb', nuance: 'honorific for 行く / 来る / いる (everyday keigo)', groups: ['keigo-be'] },
	'n4:おいでになる:おいでになる': { pos: 'honorific verb', nuance: 'honorific for いる / 行く / 来る (formal)', groups: ['keigo-be'] },
	'n4:おる:おる': { pos: 'humble verb', nuance: 'humble form of いる (exist / be)', groups: ['keigo-be'] },
	'n4:参る:まいる': { pos: 'humble verb', nuance: 'humble form of 行く / 来る (go / come)' },
	'n4:伺う:うかがう': { pos: 'humble verb', nuance: 'humble form of 聞く / 行く / 来る (ask / visit)', groups: ['ask'] },
	'n4:致す:いたす': { pos: 'humble verb', nuance: 'humble form of する (do)', groups: ['do'] },
	'n4:なさる:なさる': { pos: 'honorific verb', nuance: 'honorific form of する (do)', groups: ['do'] },
	'n4:頂く:いただく': { pos: 'humble verb', nuance: 'humble for 食べる / 飲む / もらう', groups: ['keigo-eat'] },
	'n4:召し上がる:めしあがる': { pos: 'honorific verb', nuance: 'honorific for 食べる / 飲む', groups: ['keigo-eat'] },
	'n4:ごらんになる:ごらんになる': { pos: 'honorific verb', nuance: 'honorific form of 見る (see / look)', groups: ['see'] },
	'n4:拝見:はいけんする': { pos: 'humble verb', nuance: 'humble form of 見る (see / look at)', groups: ['see'] },
	'n4:おっしゃる:おっしゃる': { pos: 'honorific verb', nuance: 'honorific form of 言う (say)', groups: ['keigo-say'] },
	'n4:申す:もうす': { pos: 'humble verb', nuance: 'humble form of 言う (say / be named)', groups: ['keigo-say'] },
	'n4:申し上げる:もうしあげる': { pos: 'humble verb', nuance: 'extra-humble "say / tell to a superior"', groups: ['keigo-say'] },
	'n4:よろしい:よろしい': { pos: 'い-adj · honorific', nuance: 'good / fine / all right (polite いい)', groups: ['ok-good'] },

	// =========================================================================
	// TIME, COUNTERS, SUFFIXES & NUMBERS (N5 + N4)
	// =========================================================================
	'n5:九:きゅう': { pos: 'number', nuance: '9 (accepts きゅう or く)', altReadings: ['く'] },
	'n5:十:じゅう': { pos: 'number', nuance: 'number 10 (Sino-Japanese)', groups: ['ten'] },
	'n5:十:とお': { pos: 'native counter', nuance: 'ten things (ひとつ…とお)', groups: ['ten'] },
	'n5:ゼロ:ゼロ': { pos: 'number · katakana', nuance: 'zero (everyday / phone numbers)', groups: ['zero'] },
	'n5:零:れい': { pos: 'number · kanji', nuance: 'zero (formal / scores / math)', groups: ['zero'] },
	'n5:～回:～かい': { pos: 'counter', nuance: '~ times (everyday frequency counter)', groups: ['counter-times'] },
	'n5:～階:～かい': { pos: 'counter', nuance: '~ floor / story of a building' },
	'n5:～度:～ど': { pos: 'counter', nuance: '~ times (slightly formal) or ~ degrees', groups: ['counter-times'] },
	'n5:半:はん': { pos: 'suffix / prefix', nuance: 'half-past (にじはん = 2:30) or half of ~', groups: ['half'] },
	'n5:半分:はんぶん': { pos: 'noun', nuance: 'a half / 50% (standalone noun)', groups: ['half'] },
	'n5:～中:～じゅう': {
		pos: 'suffix',
		nuance: 'all through / all over ~ (e.g. いちにちじゅう)',
		groups: ['suffix-chuu'],
		cloze: { jp: 'いちにち＿＿＿ あめでした。', kanji: '一日＿＿＿ 雨でした。', en: 'It rained ALL DAY LONG (throughout).' }
	},
	'n5:～中:～ちゅう': {
		pos: 'suffix',
		nuance: 'in the middle of doing ~ (e.g. べんきょうちゅう)',
		groups: ['suffix-chuu'],
		cloze: { jp: 'いま べんきょう＿＿＿です。', kanji: '今 勉強＿＿＿です。', en: 'I am IN THE MIDDLE OF studying right now.' }
	},
	'n5:朝:あさ': { pos: 'noun', nuance: 'morning (time of day)', groups: ['morning'] },
	'n5:午前:ごぜん': { pos: 'noun', nuance: 'A.M. / before noon', groups: ['morning'] },
	'n5:夕方:ゆうがた': { pos: 'noun', nuance: 'late afternoon / early evening (sunset)', groups: ['evening'] },
	'n5:晩:ばん': { pos: 'noun', nuance: 'evening (around dinner / tonight)', groups: ['evening'] },
	'n5:夜:よる': { pos: 'noun', nuance: 'night / nighttime (after dark)', groups: ['evening'] },
	'n5:晩御飯:ばんごはん': { pos: 'noun', nuance: 'dinner / evening meal (everyday)', groups: ['dinner'] },
	'n5:夕飯:ゆうはん': { pos: 'noun', nuance: 'supper / evening meal (slightly casual/homely)', groups: ['dinner'] },
	'n5:いくつ:いくつ': { pos: 'interrogative', nuance: 'how many (items) / how old?', groups: ['how-many'] },
	'n5:いくら:いくら': { pos: 'interrogative', nuance: 'how much (price / money)?', groups: ['how-many'] },
	'n4:～だす:～だす': { pos: 'verb suffix', nuance: 'suddenly start doing ~ (e.g. ふりだす)', groups: ['start-doing'] },
	'n4:～始める:～はじめる': { pos: 'verb suffix', nuance: 'begin doing ~ (general / intentional)', groups: ['start-doing'] },
	'n4:最近:さいきん': { pos: 'noun / adv', nuance: 'recently / lately (up to now)', groups: ['recently'] },
	'n4:この頃:このごろ': { pos: 'noun / adv', nuance: 'these days / nowadays (ongoing trend)', groups: ['recently'] },
	'n4:この間:このあいだ': { pos: 'noun / adv', nuance: 'the other day (a past occasion)', groups: ['recently'] },
	'n4:まず:まず': { pos: 'adverb', nuance: 'first of all / to start with (step 1)', groups: ['first'] },
	'n4:最初:さいしょ': { pos: 'noun', nuance: 'the very beginning / first (noun)', groups: ['first'] },
	'n4:終わり:おわり': { pos: 'noun', nuance: 'the end / finish (of an event)', groups: ['end-noun'] },
	'n4:最後:さいご': { pos: 'noun', nuance: 'the last / final one (in a sequence)', groups: ['end-noun'] },
	'n4:時代:じだい': { pos: 'noun', nuance: 'historical era / epoch / period', groups: ['era-age'] },
	'n4:～代:～だい': { pos: 'suffix', nuance: 'age bracket (20s) or fee/charge', groups: ['era-age'] },
	'n4:内:うち': { pos: 'noun', nuance: 'inside / within (while still ~)', groups: ['within'] },
	'n4:以内:いない': { pos: 'noun / suffix', nuance: 'within a numeric limit (e.g. 10分以内)', groups: ['within', 'less-than'] },
	'n4:以下:いか': { pos: 'noun / suffix', nuance: 'less than or equal to / below', groups: ['less-than'] },

	// =========================================================================
	// ADVERBS, CONNECTORS & DEGREE WORDS (N5 + N4)
	// =========================================================================
	'n5:とても:とても': { pos: 'adverb', nuance: 'very (standard everyday intensifier)', groups: ['very'] },
	'n5:大変:たいへん': { pos: 'な-adj / adv', nuance: 'tough / terrible, or "greatly / very"', groups: ['very'] },
	'n4:非常に:ひじょうに': { pos: 'adverb · formal', nuance: 'extremely / exceedingly (formal)', groups: ['very'] },
	'n4:随分:ずいぶん': { pos: 'adverb', nuance: 'surprisingly / awfully / very much', groups: ['very'] },
	'n4:中々:なかなか': { pos: 'adverb', nuance: 'quite / fairly (or "not easily" + neg.)', groups: ['very'] },
	'n4:大分:だいぶ': { pos: 'adverb', nuance: 'considerably / noticeably (change in degree)', groups: ['very'] },
	'n5:でも:でも': { pos: 'conj. · spoken', nuance: 'but / however (everyday spoken)', groups: ['but'] },
	'n5:しかし:しかし': { pos: 'conj. · formal', nuance: 'however / nevertheless (written / formal)', groups: ['but'] },
	'n5:そうして:そうして': { pos: 'conjunction', nuance: 'and then / and like that', groups: ['and-conj'] },
	'n5:また:また': { pos: 'adverb / conj.', nuance: 'again / also / furthermore', groups: ['and-conj'] },
	'n4:すると:すると': { pos: 'conjunction', nuance: 'thereupon / just then (unexpected next event)', groups: ['and-conj'] },
	'n4:それで:それで': { pos: 'conjunction', nuance: 'because of that / so / and then', groups: ['and-conj', 'so-conj'] },
	'n4:だから:だから': { pos: 'conjunction', nuance: 'therefore / so (explicit reason)', groups: ['so-conj'] },
	'n5:さあ:さあ': { pos: 'interjection', nuance: '"come on!" or "hmm, well..." (hesitation)', groups: ['well-filler'] },
	'n5:じゃ:じゃ': { pos: 'conj. · casual', nuance: '"well then / okay then" (casual では)', groups: ['well-filler'] },
	'n5:では:では': { pos: 'conj. · polite', nuance: '"well then / in that case" (polite)', groups: ['well-filler'] },
	'n5:～だけ:～だけ': { pos: 'particle', nuance: 'only ~ / just ~ (limiting amount)', groups: ['just'] },
	'n5:丁度:ちょうど': { pos: 'adverb', nuance: 'just right / exactly (time or fit)', groups: ['just'] },
	'n4:とうとう:とうとう': { pos: 'adverb', nuance: 'finally / in the end (often inevitable/mixed)', groups: ['finally'] },
	'n4:やっと:やっと': { pos: 'adverb', nuance: 'at last / finally (with relief after effort)', groups: ['finally'] },
	'n4:必ず:かならず': { pos: 'adverb', nuance: 'without fail / always / certainly', groups: ['surely'] },
	'n4:きっと:きっと': { pos: 'adverb', nuance: 'surely / I’m sure (strong personal conviction)', groups: ['surely'] },
	'n4:もちろん:もちろん': { pos: 'adverb', nuance: 'of course / naturally', groups: ['surely'] },
	'n4:是非:ぜひ': { pos: 'adverb', nuance: 'by all means / definitely (strong wish/invite)', groups: ['surely'] },
	'n4:できるだけ:できるだけ': { pos: 'adverb', nuance: 'as much as physically/truly possible', groups: ['as-much-as-possible'] },
	'n4:なるべく:なるべく': { pos: 'adverb', nuance: 'as much as possible / preferably (softer)', groups: ['as-much-as-possible'] },
	'n4:全然:ぜんぜん': { pos: 'adverb', nuance: 'not at all (standard + negative verb)', groups: ['not-at-all'] },
	'n4:ちっとも:ちっとも': { pos: 'adverb', nuance: 'not a single bit (emphatic + negative verb)', groups: ['not-at-all'] },

	// =========================================================================
	// NOUN SYNONYM & NUANCE PAIRS (N5 + N4)
	// =========================================================================
	'n5:学生:がくせい': { pos: 'noun', nuance: 'student (general, esp. college)', groups: ['student'] },
	'n5:生徒:せいと': { pos: 'noun', nuance: 'pupil (middle / high school / private lesson)', groups: ['student'] },
	'n5:クラス:クラス': { pos: 'noun · katakana', nuance: 'a class group / homeroom', groups: ['class'] },
	'n5:授業:じゅぎょう': { pos: 'noun', nuance: 'a school lesson / class session', groups: ['class'] },
	'n5:辞書:じしょ': { pos: 'noun · everyday', nuance: 'dictionary (standard modern word)', groups: ['dictionary'] },
	'n5:字引:じびき': { pos: 'noun · old-fashioned', nuance: 'dictionary (older traditional word)', groups: ['dictionary'] },
	'n5:言葉:ことば': { pos: 'noun', nuance: 'word / language / speech (standalone)', groups: ['language'] },
	'n5:～語:～ご': { pos: 'suffix', nuance: 'language suffix (e.g. にほんご = Japanese)', groups: ['language'] },
	'n5:上着:うわぎ': { pos: 'noun', nuance: 'jacket / outer top garment', groups: ['coat'] },
	'n5:コート:コート': { pos: 'noun · katakana', nuance: 'overcoat / winter coat', groups: ['coat'] },
	'n5:シャツ:シャツ': { pos: 'noun · katakana', nuance: 'shirt (casual / general)', groups: ['shirt'] },
	'n5:ワイシャツ:ワイシャツ': { pos: 'noun · katakana', nuance: 'dress shirt / button-down business shirt', groups: ['shirt'] },
	'n5:映画:えいが': { pos: 'noun', nuance: 'movie / cinema film', groups: ['film'] },
	'n5:フィルム:フィルム': { pos: 'noun · katakana', nuance: 'camera film roll', groups: ['film'] },
	'n5:車:くるま': { pos: 'noun · everyday', nuance: 'car (everyday word)', groups: ['car'] },
	'n5:自動車:じどうしゃ': { pos: 'noun · formal', nuance: 'automobile / motor vehicle (formal)', groups: ['car'] },
	'n5:男:おとこ': { pos: 'noun', nuance: 'man / male', groups: ['man'] },
	'n5:人:ひと': { pos: 'noun', nuance: 'person / human being', groups: ['person'] },
	'n5:方:かた': { pos: 'noun · polite', nuance: 'person (respectful / honorific 人)', groups: ['person'] },
	'n5:背:せい': { pos: 'noun', nuance: 'a person’s height / stature', groups: ['height'] },
	'n5:たて:たて': { pos: 'noun', nuance: 'vertical length / height (of an object)', groups: ['height'] },
	'n5:軽い:かるい': { pos: 'い-adj', nuance: 'light in weight (not heavy)' },
	'n5:電気:でんき': { pos: 'noun', nuance: 'electricity / electric light' },
	'n5:キロ:キロ': { pos: 'noun · katakana', nuance: 'kilogram (kg) or kilometer (km)' },

	// N4 Noun nuance pairs
	'n4:火:ひ': { pos: 'noun', nuance: 'fire / flame (candle, stove)', groups: ['fire'] },
	'n4:日:ひ': { pos: 'noun', nuance: 'sun / day (日)' },
	'n4:火事:かじ': { pos: 'noun', nuance: 'destructive fire / burning building', groups: ['fire'] },
	'n4:空港:くうこう': { pos: 'noun · modern', nuance: 'airport (standard commercial airport)', groups: ['airport'] },
	'n4:飛行場:ひこうじょう': { pos: 'noun', nuance: 'airfield / smaller airport', groups: ['airport'] },
	'n4:林:はやし': { pos: 'noun', nuance: 'woods / small grove of trees', groups: ['forest'] },
	'n4:森:もり': { pos: 'noun', nuance: 'deep forest (large dense woods)', groups: ['forest'] },
	'n4:髪:かみ': { pos: 'noun', nuance: 'hair on the head', groups: ['hair'] },
	'n4:毛:け': { pos: 'noun', nuance: 'body hair / animal fur / wool', groups: ['hair'] },
	'n4:背中:せなか': { pos: 'noun', nuance: 'back of the human body', groups: ['back'] },
	'n4:裏:うら': { pos: 'noun', nuance: 'reverse / back side of an object or building', groups: ['back'] },
	'n4:気:き': { pos: 'noun', nuance: 'spirit / mind / inclination (in idioms)', groups: ['mood'] },
	'n4:気分:きぶん': { pos: 'noun', nuance: 'physical/mental mood ("feeling sick / good")', groups: ['mood'] },
	'n4:気持ち:きもち': { pos: 'noun', nuance: 'emotional feeling / sensation / sentiment', groups: ['mood'] },
	'n4:理由:りゆう': { pos: 'noun', nuance: 'logical reason / grounds', groups: ['reason'] },
	'n4:訳:わけ': { pos: 'noun', nuance: 'circumstances / underlying reason ("why it came to be")', groups: ['reason'] },
	'n4:用意:ようい': { pos: 'noun / する', nuance: 'preparation (materials, plans — general)', groups: ['preparation'] },
	'n4:準備:じゅんびする': { pos: 'noun / する', nuance: 'preparation / getting set up (standard)', groups: ['preparation'] },
	'n4:支度:したくする': { pos: 'noun / する', nuance: 'getting ready (dressing, packing, meals)', groups: ['preparation'] },
	'n4:予定:よてい': { pos: 'noun / する', nuance: 'schedule / planned itinerary', groups: ['plan'] },
	'n4:計画:けいかくする': { pos: 'noun / する', nuance: 'structured plan / project', groups: ['plan'] },
	'n4:つもり:つもり': { pos: 'noun', nuance: 'personal intention ("plan to ~")', groups: ['plan'] },
	'n4:約束:やくそく': { pos: 'noun / する', nuance: 'promise / appointment with someone', groups: ['plan'] },
	'n4:答:こたえ': { pos: 'noun', nuance: 'answer to a question or problem', groups: ['answer'] },
	'n4:返事:へんじ': { pos: 'noun / する', nuance: 'reply / response to a call or message', groups: ['answer'] },
	'n4:試合:しあい': { pos: 'noun', nuance: 'sports match / game', groups: ['competition'] },
	'n4:競争:きょうそう': { pos: 'noun / する', nuance: 'competition / rivalry / race', groups: ['competition'] },
	'n4:連絡:れんらく': { pos: 'noun / する', nuance: 'contacting / getting in touch', groups: ['connection'] },
	'n4:関係:かんけい': { pos: 'noun', nuance: 'relationship / connection / relevance', groups: ['connection'] },
	'n4:パソコン:パソコン': { pos: 'noun · katakana', nuance: 'personal computer / PC (everyday)', groups: ['computer'] },
	'n4:コンピュータ:コンピュータ': { pos: 'noun · katakana', nuance: 'computer (general / technical)', groups: ['computer'] },
	'n4:贈り物:おくりもの': { pos: 'noun · Japanese', nuance: 'gift (formal / traditional Japanese word)', groups: ['gift'] },
	'n4:プレゼント:プレゼント': { pos: 'noun · katakana', nuance: 'present / gift (everyday loanword)', groups: ['gift'] },
	'n4:産業:さんぎょう': { pos: 'noun', nuance: 'industry in general (all sectors)', groups: ['industry'] },
	'n4:工業:こうぎょう': { pos: 'noun', nuance: 'manufacturing / factory industry', groups: ['industry'] },
	'n4:形:かたち': { pos: 'noun', nuance: 'physical shape / form', groups: ['shape'] },
	'n4:格好:かっこう': { pos: 'noun', nuance: 'outward appearance / outfit / posture', groups: ['shape'] },
	'n4:仕方:しかた': { pos: 'noun', nuance: 'way / method of doing something', groups: ['way'] },
	'n4:様:よう': { pos: 'noun', nuance: 'appearance / manner / "like ~"', groups: ['way'] },
	'n4:用:よう': { pos: 'noun', nuance: 'errand / task / business to attend to (用)' },
	'n4:～様:～さま': { pos: 'suffix · formal', nuance: 'very respectful title (customers / letters)', groups: ['name-suffix'] },
	'n4:～君:～くん': { pos: 'suffix · casual', nuance: 'familiar title for boys / juniors', groups: ['name-suffix'] },
	'n4:おつり:おつり': { pos: 'noun', nuance: 'change returned after paying (money)' },
	'n4:為:ため': { pos: 'noun', nuance: 'for the sake of / in order to' }
};

export function lookupVocabDisambiguation(
	level: string,
	word: string,
	kana: string
): VocabDisambiguation | undefined {
	return VOCAB_DISAMBIGUATION[`${level}:${word}:${kana}`];
}
