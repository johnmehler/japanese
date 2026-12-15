export interface KanjiCompound {
	word: string;
	reading: string;
	meaning: string;
}

export interface KanjiItem {
	id: string;
	char: string;
	meaning: string;
	onyomi: string[];
	kunyomi: string[];
	radical: string;
	radicalMeaning: string;
	strokes: number;
	jlpt: 'N5' | 'N4';
	group: 'numbers-time' | 'nature-elements' | 'people-body' | 'actions' | 'adjectives' | 'places-life';
	mnemonic: string;
	compounds: KanjiCompound[];
}

export const KANJI_GROUPS: { id: KanjiItem['group']; label: string; jp: string }[] = [
	{ id: 'numbers-time', label: 'Numbers & Time', jp: '数・時' },
	{ id: 'nature-elements', label: 'Nature & Elements', jp: '自然' },
	{ id: 'people-body', label: 'People & Body', jp: '人・体' },
	{ id: 'actions', label: 'Core Actions', jp: '動作' },
	{ id: 'adjectives', label: 'Qualities & Size', jp: '形容' },
	{ id: 'places-life', label: 'Places & Daily Life', jp: '場所・生活' }
];

export const KANJI_LIST: KanjiItem[] = [
	// Numbers & Time
	{
		id: 'k-ichi',
		char: '一',
		meaning: 'one',
		onyomi: ['イチ', 'イツ'],
		kunyomi: ['ひと(つ)'],
		radical: '一',
		radicalMeaning: 'one',
		strokes: 1,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'A single horizontal finger held sideways.',
		compounds: [
			{ word: '一人', reading: 'ひとり', meaning: 'one person' },
			{ word: '一日', reading: 'ついたち / いちにち', meaning: '1st of month / one day' }
		]
	},
	{
		id: 'k-ni',
		char: '二',
		meaning: 'two',
		onyomi: ['ニ'],
		kunyomi: ['ふた(つ)'],
		radical: '二',
		radicalMeaning: 'two',
		strokes: 2,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'Two horizontal strokes: heaven above, earth below.',
		compounds: [
			{ word: '二人', reading: 'ふたり', meaning: 'two people' },
			{ word: '二月', reading: 'にがつ', meaning: 'February' }
		]
	},
	{
		id: 'k-san',
		char: '三',
		meaning: 'three',
		onyomi: ['サン'],
		kunyomi: ['みっ(つ)'],
		radical: '一',
		radicalMeaning: 'one',
		strokes: 3,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'Three stacked bars: sky, humanity, and earth.',
		compounds: [
			{ word: '三日', reading: 'みっか', meaning: '3rd of month / 3 days' },
			{ word: '三百', reading: 'さんびゃく', meaning: 'three hundred' }
		]
	},
	{
		id: 'k-shi',
		char: '四',
		meaning: 'four',
		onyomi: ['シ'],
		kunyomi: ['よん', 'よっ(つ)'],
		radical: '囗',
		radicalMeaning: 'enclosure',
		strokes: 5,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'A window box with two curtains dividing it into four panes.',
		compounds: [
			{ word: '四時', reading: 'よじ', meaning: '4 o’clock' },
			{ word: '四月', reading: 'しがつ', meaning: 'April' }
		]
	},
	{
		id: 'k-go',
		char: '五',
		meaning: 'five',
		onyomi: ['ゴ'],
		kunyomi: ['いつ(つ)'],
		radical: '二',
		radicalMeaning: 'two',
		strokes: 4,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'A stylized Roman numeral V trapped between top and bottom bars.',
		compounds: [
			{ word: '五分', reading: 'ごふん', meaning: 'five minutes' },
			{ word: '五月', reading: 'ごがつ', meaning: 'May' }
		]
	},
	{
		id: 'k-juu',
		char: '十',
		meaning: 'ten',
		onyomi: ['ジュウ'],
		kunyomi: ['とお'],
		radical: '十',
		radicalMeaning: 'ten',
		strokes: 2,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'Two crossed hands — ten fingers total.',
		compounds: [
			{ word: '十分', reading: 'じゅっぷん / じゅうぶん', meaning: '10 minutes / enough' },
			{ word: '十日', reading: 'とおか', meaning: '10th of month / 10 days' }
		]
	},
	{
		id: 'k-hyaku',
		char: '百',
		meaning: 'hundred',
		onyomi: ['ヒャク'],
		kunyomi: [],
		radical: '白',
		radicalMeaning: 'white',
		strokes: 6,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'One (一) over white (白) — one full sack of white rice.',
		compounds: [
			{ word: '百円', reading: 'ひゃくえん', meaning: '100 yen' },
			{ word: '六百', reading: 'ろっぴゃく', meaning: '600' }
		]
	},
	{
		id: 'k-nichi',
		char: '日',
		meaning: 'day, sun',
		onyomi: ['ニチ', 'ジツ'],
		kunyomi: ['ひ', 'か'],
		radical: '日',
		radicalMeaning: 'sun',
		strokes: 4,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'The sun squared off with a sunspot line across the center.',
		compounds: [
			{ word: '日本', reading: 'にほん', meaning: 'Japan (sun’s origin)' },
			{ word: '毎日', reading: 'まいにち', meaning: 'every day' }
		]
	},
	{
		id: 'k-getsu',
		char: '月',
		meaning: 'month, moon',
		onyomi: ['ゲツ', 'ガツ'],
		kunyomi: ['つき'],
		radical: '月',
		radicalMeaning: 'moon',
		strokes: 4,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'A crescent moon with clouds drifting across.',
		compounds: [
			{ word: '月曜日', reading: 'げつようび', meaning: 'Monday' },
			{ word: '今月', reading: 'こんげつ', meaning: 'this month' }
		]
	},
	{
		id: 'k-nen',
		char: '年',
		meaning: 'year',
		onyomi: ['ネン'],
		kunyomi: ['とし'],
		radical: '干',
		radicalMeaning: 'dry / shield',
		strokes: 6,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'A farmer carrying a yearly grain harvest.',
		compounds: [
			{ word: '今年', reading: 'ことし', meaning: 'this year' },
			{ word: '去年', reading: 'きょねん', meaning: 'last year' }
		]
	},
	{
		id: 'k-ji',
		char: '時',
		meaning: 'time, hour',
		onyomi: ['ジ'],
		kunyomi: ['とき'],
		radical: '日',
		radicalMeaning: 'sun',
		strokes: 10,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'Sun (日) + temple (寺) — temple bells mark the sun’s hours.',
		compounds: [
			{ word: '時間', reading: 'じかん', meaning: 'time, duration' },
			{ word: '時々', reading: 'ときどき', meaning: 'sometimes' }
		]
	},
	{
		id: 'k-fun',
		char: '分',
		meaning: 'minute, part, understand',
		onyomi: ['ブン', 'フン'],
		kunyomi: ['わ(かる)', 'わ(ける)'],
		radical: '刀',
		radicalMeaning: 'sword',
		strokes: 4,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'A sword (刀) slicing something cleanly into eight (八) parts — to divide or understand.',
		compounds: [
			{ word: '分かる', reading: 'わかる', meaning: 'to understand' },
			{ word: '半分', reading: 'はんぶん', meaning: 'half' }
		]
	},
	{
		id: 'k-ima',
		char: '今',
		meaning: 'now',
		onyomi: ['コン', 'キン'],
		kunyomi: ['いま'],
		radical: '人',
		radicalMeaning: 'person / roof',
		strokes: 4,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'A roof capturing the present moment right under it.',
		compounds: [
			{ word: '今日', reading: 'きょう', meaning: 'today' },
			{ word: '今週', reading: 'こんしゅう', meaning: 'this week' }
		]
	},
	{
		id: 'k-mae',
		char: '前',
		meaning: 'before, in front',
		onyomi: ['ゼン'],
		kunyomi: ['まえ'],
		radical: '刀',
		radicalMeaning: 'sword',
		strokes: 9,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'Cutting (刂) the front of a boat under the moon (月).',
		compounds: [
			{ word: '名前', reading: 'なまえ', meaning: 'name' },
			{ word: '午前', reading: 'ごぜん', meaning: 'morning, A.M.' }
		]
	},
	{
		id: 'k-ato',
		char: '後',
		meaning: 'after, behind',
		onyomi: ['ゴ', 'コウ'],
		kunyomi: ['あと', 'うし(ろ)'],
		radical: '彳',
		radicalMeaning: 'step / go',
		strokes: 9,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'Walking (彳) with a thread (糸) trailing behind your feet (夂).',
		compounds: [
			{ word: '午後', reading: 'ごご', meaning: 'afternoon, P.M.' },
			{ word: '後ろ', reading: 'うしろ', meaning: 'behind, back' }
		]
	},

	// Nature & Elements
	{
		id: 'k-yama',
		char: '山',
		meaning: 'mountain',
		onyomi: ['サン'],
		kunyomi: ['やま'],
		radical: '山',
		radicalMeaning: 'mountain',
		strokes: 3,
		jlpt: 'N5',
		group: 'nature-elements',
		mnemonic: 'Three mountain peaks rising against the horizon.',
		compounds: [
			{ word: '富士山', reading: 'ふじさん', meaning: 'Mt. Fuji' },
			{ word: '火山', reading: 'かざん', meaning: 'volcano' }
		]
	},
	{
		id: 'k-kawa',
		char: '川',
		meaning: 'river',
		onyomi: ['セン'],
		kunyomi: ['かわ'],
		radical: '川',
		radicalMeaning: 'river',
		strokes: 3,
		jlpt: 'N5',
		group: 'nature-elements',
		mnemonic: 'Three streams of water flowing downward.',
		compounds: [
			{ word: '山川', reading: 'やまかわ', meaning: 'mountains and rivers' }
		]
	},
	{
		id: 'k-mizu',
		char: '水',
		meaning: 'water',
		onyomi: ['スイ'],
		kunyomi: ['みず'],
		radical: '水',
		radicalMeaning: 'water',
		strokes: 4,
		jlpt: 'N5',
		group: 'nature-elements',
		mnemonic: 'A central stream splashing droplets outward on both sides.',
		compounds: [
			{ word: '水曜日', reading: 'すいようび', meaning: 'Wednesday' },
			{ word: '水泳', reading: 'すいえい', meaning: 'swimming' }
		]
	},
	{
		id: 'k-hi',
		char: '火',
		meaning: 'fire',
		onyomi: ['カ'],
		kunyomi: ['ひ'],
		radical: '火',
		radicalMeaning: 'fire',
		strokes: 4,
		jlpt: 'N5',
		group: 'nature-elements',
		mnemonic: 'A campfire with sparks flickering off both sides.',
		compounds: [
			{ word: '火曜日', reading: 'かようび', meaning: 'Tuesday' },
			{ word: '花火', reading: 'はなび', meaning: 'fireworks (flower-fire)' }
		]
	},
	{
		id: 'k-ki',
		char: '木',
		meaning: 'tree, wood',
		onyomi: ['モク', 'ボク'],
		kunyomi: ['き'],
		radical: '木',
		radicalMeaning: 'tree',
		strokes: 4,
		jlpt: 'N5',
		group: 'nature-elements',
		mnemonic: 'A trunk with branches spreading out and roots below.',
		compounds: [
			{ word: '木曜日', reading: 'もくようび', meaning: 'Thursday' },
			{ word: '大木', reading: 'たいぼく', meaning: 'large tree' }
		]
	},
	{
		id: 'k-ame',
		char: '雨',
		meaning: 'rain',
		onyomi: ['ウ'],
		kunyomi: ['あめ'],
		radical: '雨',
		radicalMeaning: 'rain',
		strokes: 8,
		jlpt: 'N5',
		group: 'nature-elements',
		mnemonic: 'Four raindrops falling down inside a window frame under the sky.',
		compounds: [
			{ word: '大雨', reading: 'おおあめ', meaning: 'heavy rain' },
			{ word: '梅雨', reading: 'つゆ', meaning: 'rainy season' }
		]
	},
	{
		id: 'k-ten',
		char: '天',
		meaning: 'heaven, sky',
		onyomi: ['テン'],
		kunyomi: ['あま'],
		radical: '大',
		radicalMeaning: 'big',
		strokes: 4,
		jlpt: 'N5',
		group: 'nature-elements',
		mnemonic: 'One (一) limitless ceiling above a big (大) person — the sky.',
		compounds: [
			{ word: '天気', reading: 'てんき', meaning: 'weather' },
			{ word: '天国', reading: 'てんごく', meaning: 'heaven' }
		]
	},
	{
		id: 'k-sora',
		char: '空',
		meaning: 'sky, empty',
		onyomi: ['クウ'],
		kunyomi: ['そら', 'あ(く)', 'から'],
		radical: '穴',
		radicalMeaning: 'cave / hole',
		strokes: 8,
		jlpt: 'N5',
		group: 'nature-elements',
		mnemonic: 'A vast hole (穴) engineered (工) above — empty open sky.',
		compounds: [
			{ word: '空港', reading: 'くうこう', meaning: 'airport' },
			{ word: '空気', reading: 'くうき', meaning: 'air, atmosphere' }
		]
	},
	{
		id: 'k-umi',
		char: '海',
		meaning: 'sea, ocean',
		onyomi: ['カイ'],
		kunyomi: ['うみ'],
		radical: '氵',
		radicalMeaning: 'water',
		strokes: 9,
		jlpt: 'N4',
		group: 'nature-elements',
		mnemonic: 'Water (氵) + every (毎) — where every drop of water gathers.',
		compounds: [
			{ word: '海外', reading: 'かいがい', meaning: 'overseas' },
			{ word: '海岸', reading: 'かいがん', meaning: 'coast, beach' }
		]
	},
	{
		id: 'k-hana',
		char: '花',
		meaning: 'flower',
		onyomi: ['カ'],
		kunyomi: ['はな'],
		radical: '艹',
		radicalMeaning: 'grass / plant',
		strokes: 7,
		jlpt: 'N5',
		group: 'nature-elements',
		mnemonic: 'Grass (艹) that transforms (化) into a colorful bloom.',
		compounds: [
			{ word: '花見', reading: 'はなみ', meaning: 'cherry blossom viewing' },
			{ word: '生け花', reading: 'いけばな', meaning: 'flower arrangement' }
		]
	},

	// People & Body
	{
		id: 'k-hito',
		char: '人',
		meaning: 'person',
		onyomi: ['ジン', 'ニン'],
		kunyomi: ['ひと'],
		radical: '人',
		radicalMeaning: 'person',
		strokes: 2,
		jlpt: 'N5',
		group: 'people-body',
		mnemonic: 'Two legs striding forward.',
		compounds: [
			{ word: '日本人', reading: 'にほんじん', meaning: 'Japanese person' },
			{ word: '大人', reading: 'おとな', meaning: 'adult' }
		]
	},
	{
		id: 'k-ko',
		char: '子',
		meaning: 'child',
		onyomi: ['シ'],
		kunyomi: ['こ'],
		radical: '子',
		radicalMeaning: 'child',
		strokes: 3,
		jlpt: 'N5',
		group: 'people-body',
		mnemonic: 'A swaddled baby with arms outstretched.',
		compounds: [
			{ word: '子ども', reading: 'こども', meaning: 'child' },
			{ word: '電子', reading: 'でんし', meaning: 'electron' }
		]
	},
	{
		id: 'k-onna',
		char: '女',
		meaning: 'woman, female',
		onyomi: ['ジョ'],
		kunyomi: ['おんな'],
		radical: '女',
		radicalMeaning: 'woman',
		strokes: 3,
		jlpt: 'N5',
		group: 'people-body',
		mnemonic: 'A graceful kneeling silhouette.',
		compounds: [
			{ word: '女の人', reading: 'おんなのひと', meaning: 'woman' },
			{ word: '彼女', reading: 'かのじょ', meaning: 'she, girlfriend' }
		]
	},
	{
		id: 'k-otoko',
		char: '男',
		meaning: 'man, male',
		onyomi: ['ダン', 'ナン'],
		kunyomi: ['おとこ'],
		radical: '田',
		radicalMeaning: 'rice field',
		strokes: 7,
		jlpt: 'N5',
		group: 'people-body',
		mnemonic: 'Power (力) working in the rice field (田).',
		compounds: [
			{ word: '男の子', reading: 'おとこのこ', meaning: 'boy' },
			{ word: '男性', reading: 'だんせい', meaning: 'male, man' }
		]
	},
	{
		id: 'k-me',
		char: '目',
		meaning: 'eye',
		onyomi: ['モク'],
		kunyomi: ['め'],
		radical: '目',
		radicalMeaning: 'eye',
		strokes: 5,
		jlpt: 'N5',
		group: 'people-body',
		mnemonic: 'An eye turned vertically so it fits neatly in a square.',
		compounds: [
			{ word: '目的', reading: 'もくてき', meaning: 'purpose, goal' },
			{ word: '一番目', reading: 'いちばんめ', meaning: 'first (ordinal)' }
		]
	},
	{
		id: 'k-kuchi',
		char: '口',
		meaning: 'mouth, opening',
		onyomi: ['コウ', 'ク'],
		kunyomi: ['くち'],
		radical: '口',
		radicalMeaning: 'mouth',
		strokes: 3,
		jlpt: 'N5',
		group: 'people-body',
		mnemonic: 'A wide-open mouth.',
		compounds: [
			{ word: '入口', reading: 'いりぐち', meaning: 'entrance' },
			{ word: '人口', reading: 'じんこう', meaning: 'population' }
		]
	},
	{
		id: 'k-te',
		char: '手',
		meaning: 'hand',
		onyomi: ['シュ'],
		kunyomi: ['て'],
		radical: '手',
		radicalMeaning: 'hand',
		strokes: 4,
		jlpt: 'N5',
		group: 'people-body',
		mnemonic: 'Fingers and palm hooked downward.',
		compounds: [
			{ word: '手紙', reading: 'てがみ', meaning: 'letter' },
			{ word: '上手', reading: 'じょうず', meaning: 'skillful' }
		]
	},
	{
		id: 'k-kokoro',
		char: '心',
		meaning: 'heart, mind, spirit',
		onyomi: ['シン'],
		kunyomi: ['こころ'],
		radical: '心',
		radicalMeaning: 'heart',
		strokes: 4,
		jlpt: 'N4',
		group: 'people-body',
		mnemonic: 'A beating heart with three droplets of emotion.',
		compounds: [
			{ word: '安心', reading: 'あんしん', meaning: 'relief, peace of mind' },
			{ word: '心配', reading: 'しんぱい', meaning: 'worry' }
		]
	},
	{
		id: 'k-tomo',
		char: '友',
		meaning: 'friend',
		onyomi: ['ユウ'],
		kunyomi: ['とも'],
		radical: '又',
		radicalMeaning: 'right hand',
		strokes: 4,
		jlpt: 'N5',
		group: 'people-body',
		mnemonic: 'Two hands clasping each other in friendship.',
		compounds: [
			{ word: '友達', reading: 'ともだち', meaning: 'friend' },
			{ word: '友人', reading: 'ゆうじん', meaning: 'friend (formal)' }
		]
	},

	// Core Actions
	{
		id: 'k-iku',
		char: '行',
		meaning: 'go, carry out',
		onyomi: ['コウ', 'ギョウ'],
		kunyomi: ['い(く)', 'おこな(う)'],
		radical: '行',
		radicalMeaning: 'go / crossroads',
		strokes: 6,
		jlpt: 'N5',
		group: 'actions',
		mnemonic: 'A four-way street intersection where travelers go.',
		compounds: [
			{ word: '行く', reading: 'いく', meaning: 'to go' },
			{ word: '旅行', reading: 'りょこう', meaning: 'travel, trip' }
		]
	},
	{
		id: 'k-kuru',
		char: '来',
		meaning: 'come, next',
		onyomi: ['ライ'],
		kunyomi: ['く(る)'],
		radical: '木',
		radicalMeaning: 'tree',
		strokes: 7,
		jlpt: 'N5',
		group: 'actions',
		mnemonic: 'A wheat stalk coming up into full harvest.',
		compounds: [
			{ word: '来る', reading: 'くる', meaning: 'to come' },
			{ word: '来週', reading: 'らいしゅう', meaning: 'next week' }
		]
	},
	{
		id: 'k-miru',
		char: '見',
		meaning: 'see, look',
		onyomi: ['ケン'],
		kunyomi: ['み(る)', 'み(せる)'],
		radical: '見',
		radicalMeaning: 'see',
		strokes: 7,
		jlpt: 'N5',
		group: 'actions',
		mnemonic: 'A giant eye (目) walking around on two legs (儿).',
		compounds: [
			{ word: '見る', reading: 'みる', meaning: 'to see, watch' },
			{ word: '意見', reading: 'いけん', meaning: 'opinion (mind’s view)' }
		]
	},
	{
		id: 'k-taberu',
		char: '食',
		meaning: 'eat, food',
		onyomi: ['ショク'],
		kunyomi: ['た(べる)'],
		radical: '食',
		radicalMeaning: 'eat',
		strokes: 9,
		jlpt: 'N5',
		group: 'actions',
		mnemonic: 'A roof (𠆢) over good (良) food on a table.',
		compounds: [
			{ word: '食べる', reading: 'たべる', meaning: 'to eat' },
			{ word: '食事', reading: 'しょくじ', meaning: 'meal' }
		]
	},
	{
		id: 'k-nomu',
		char: '飲',
		meaning: 'drink',
		onyomi: ['イン'],
		kunyomi: ['の(む)'],
		radical: '飠',
		radicalMeaning: 'food',
		strokes: 12,
		jlpt: 'N5',
		group: 'actions',
		mnemonic: 'Food radical (飠) + yawning mouth (欠) gulping a drink.',
		compounds: [
			{ word: '飲む', reading: 'のむ', meaning: 'to drink' },
			{ word: '飲み物', reading: 'のみもの', meaning: 'beverage' }
		]
	},
	{
		id: 'k-kiku',
		char: '聞',
		meaning: 'hear, listen, ask',
		onyomi: ['ブン', 'モン'],
		kunyomi: ['き(く)'],
		radical: '耳',
		radicalMeaning: 'ear',
		strokes: 14,
		jlpt: 'N5',
		group: 'actions',
		mnemonic: 'An ear (耳) pressed right up to a gate (門) to listen.',
		compounds: [
			{ word: '聞く', reading: 'きく', meaning: 'to listen, ask' },
			{ word: '新聞', reading: 'しんぶん', meaning: 'newspaper' }
		]
	},
	{
		id: 'k-yomu',
		char: '読',
		meaning: 'read',
		onyomi: ['ドク'],
		kunyomi: ['よ(む)'],
		radical: '言',
		radicalMeaning: 'speech',
		strokes: 14,
		jlpt: 'N5',
		group: 'actions',
		mnemonic: 'Words (言) sold (売) in a bookstore for you to read.',
		compounds: [
			{ word: '読む', reading: 'よむ', meaning: 'to read' },
			{ word: '読書', reading: 'どくしょ', meaning: 'reading books' }
		]
	},
	{
		id: 'k-kaku',
		char: '書',
		meaning: 'write, document',
		onyomi: ['ショ'],
		kunyomi: ['か(く)'],
		radical: '曰',
		radicalMeaning: 'say',
		strokes: 10,
		jlpt: 'N5',
		group: 'actions',
		mnemonic: 'A brush held over a page of spoken words (曰).',
		compounds: [
			{ word: '書く', reading: 'かく', meaning: 'to write' },
			{ word: '辞書', reading: 'じしょ', meaning: 'dictionary' }
		]
	},
	{
		id: 'k-hanasu',
		char: '話',
		meaning: 'speak, story',
		onyomi: ['ワ'],
		kunyomi: ['はな(す)', 'はなし'],
		radical: '言',
		radicalMeaning: 'speech',
		strokes: 13,
		jlpt: 'N5',
		group: 'actions',
		mnemonic: 'Words (言) moving off the tongue (舌).',
		compounds: [
			{ word: '話す', reading: 'はなす', meaning: 'to speak' },
			{ word: '電話', reading: 'でんわ', meaning: 'telephone' }
		]
	},
	{
		id: 'k-kau',
		char: '買',
		meaning: 'buy',
		onyomi: ['バイ'],
		kunyomi: ['か(う)'],
		radical: '貝',
		radicalMeaning: 'shell / money',
		strokes: 12,
		jlpt: 'N5',
		group: 'actions',
		mnemonic: 'A shopping net (罒) scooping up shell currency (貝).',
		compounds: [
			{ word: '買う', reading: 'かう', meaning: 'to buy' },
			{ word: '買い物', reading: 'かいもの', meaning: 'shopping' }
		]
	},
	{
		id: 'k-yasumu',
		char: '休',
		meaning: 'rest, holiday',
		onyomi: ['キュウ'],
		kunyomi: ['やす(む)'],
		radical: '亻',
		radicalMeaning: 'person',
		strokes: 6,
		jlpt: 'N5',
		group: 'actions',
		mnemonic: 'A person (亻) leaning back against a shady tree (木) to rest.',
		compounds: [
			{ word: '休む', reading: 'やすむ', meaning: 'to rest, be absent' },
			{ word: '休日', reading: 'きゅうじつ', meaning: 'holiday' }
		]
	},
	{
		id: 'k-omou',
		char: '思',
		meaning: 'think, feel',
		onyomi: ['シ'],
		kunyomi: ['おも(う)'],
		radical: '心',
		radicalMeaning: 'heart',
		strokes: 9,
		jlpt: 'N4',
		group: 'actions',
		mnemonic: 'A brain/field (田) resting directly over the heart (心).',
		compounds: [
			{ word: '思う', reading: 'おもう', meaning: 'to think' },
			{ word: '思い出', reading: 'おもいで', meaning: 'memory' }
		]
	},

	// Adjectives & Qualities
	{
		id: 'k-ookii',
		char: '大',
		meaning: 'big, great',
		onyomi: ['ダイ', 'タイ'],
		kunyomi: ['おお(きい)'],
		radical: '大',
		radicalMeaning: 'big',
		strokes: 3,
		jlpt: 'N5',
		group: 'adjectives',
		mnemonic: 'A person (人) stretching both arms wide to show how big.',
		compounds: [
			{ word: '大学', reading: 'だいがく', meaning: 'university' },
			{ word: '大切', reading: 'たいせつ', meaning: 'important' }
		]
	},
	{
		id: 'k-chiisai',
		char: '小',
		meaning: 'small, little',
		onyomi: ['ショウ'],
		kunyomi: ['ちい(さい)', 'こ'],
		radical: '小',
		radicalMeaning: 'small',
		strokes: 3,
		jlpt: 'N5',
		group: 'adjectives',
		mnemonic: 'Tiny pebbles split apart by a vertical line.',
		compounds: [
			{ word: '小学校', reading: 'しょうがっこう', meaning: 'elementary school' },
			{ word: '小説', reading: 'しょうせつ', meaning: 'novel' }
		]
	},
	{
		id: 'k-atarashii',
		char: '新',
		meaning: 'new',
		onyomi: ['シン'],
		kunyomi: ['あたら(しい)'],
		radical: '斤',
		radicalMeaning: 'axe',
		strokes: 13,
		jlpt: 'N5',
		group: 'adjectives',
		mnemonic: 'Standing (立) by a tree (木) with an axe (斤) to cut fresh, new timber.',
		compounds: [
			{ word: '新しい', reading: 'あたらしい', meaning: 'new' },
			{ word: '新幹線', reading: 'しんかんせん', meaning: 'bullet train' }
		]
	},
	{
		id: 'k-furui',
		char: '古',
		meaning: 'old (things)',
		onyomi: ['コ'],
		kunyomi: ['ふる(い)'],
		radical: '口',
		radicalMeaning: 'mouth',
		strokes: 5,
		jlpt: 'N5',
		group: 'adjectives',
		mnemonic: 'Stories passed down through ten (十) generations of mouths (口).',
		compounds: [
			{ word: '古い', reading: 'ふるい', meaning: 'old' },
			{ word: '中古', reading: 'ちゅうこ', meaning: 'secondhand' }
		]
	},
	{
		id: 'k-takai',
		char: '高',
		meaning: 'tall, high, expensive',
		onyomi: ['コウ'],
		kunyomi: ['たか(い)'],
		radical: '高',
		radicalMeaning: 'tall',
		strokes: 10,
		jlpt: 'N5',
		group: 'adjectives',
		mnemonic: 'A multi-story watchtower rising high above the gate.',
		compounds: [
			{ word: '高校', reading: 'こうこう', meaning: 'high school' },
			{ word: '最高', reading: 'さいこう', meaning: 'the best, highest' }
		]
	},
	{
		id: 'k-yasui',
		char: '安',
		meaning: 'cheap, safe, peaceful',
		onyomi: ['アン'],
		kunyomi: ['やす(い)'],
		radical: '宀',
		radicalMeaning: 'roof',
		strokes: 6,
		jlpt: 'N5',
		group: 'adjectives',
		mnemonic: 'A woman (女) safe and calm under a roof (宀).',
		compounds: [
			{ word: '安い', reading: 'やすい', meaning: 'cheap' },
			{ word: '安全', reading: 'あんぜん', meaning: 'safety' }
		]
	},
	{
		id: 'k-akarui',
		char: '明',
		meaning: 'bright, clear, next',
		onyomi: ['メイ'],
		kunyomi: ['あか(るい)', 'あ(ける)'],
		radical: '日',
		radicalMeaning: 'sun',
		strokes: 8,
		jlpt: 'N4',
		group: 'adjectives',
		mnemonic: 'Sun (日) and moon (月) shining side by side — unmistakable brightness.',
		compounds: [
			{ word: '明日', reading: 'あした', meaning: 'tomorrow' },
			{ word: '説明', reading: 'せつめい', meaning: 'explanation' }
		]
	},
	{
		id: 'k-hayai',
		char: '早',
		meaning: 'early, fast',
		onyomi: ['ソウ'],
		kunyomi: ['はや(い)'],
		radical: '日',
		radicalMeaning: 'sun',
		strokes: 6,
		jlpt: 'N4',
		group: 'adjectives',
		mnemonic: 'The sun (日) just rising above a ten-foot (十) treetop at dawn.',
		compounds: [
			{ word: '早い', reading: 'はやい', meaning: 'early' },
			{ word: '早朝', reading: 'そうちょう', meaning: 'early morning' }
		]
	},

	// Places & Daily Life
	{
		id: 'k-gaku',
		char: '学',
		meaning: 'study, learning',
		onyomi: ['ガク'],
		kunyomi: ['まな(ぶ)'],
		radical: '子',
		radicalMeaning: 'child',
		strokes: 8,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'A child (子) under a schoolhouse roof with sparks of knowledge above.',
		compounds: [
			{ word: '学生', reading: 'がくせい', meaning: 'student' },
			{ word: '学校', reading: 'がっこう', meaning: 'school' }
		]
	},
	{
		id: 'k-sei',
		char: '生',
		meaning: 'life, birth, raw',
		onyomi: ['セイ', 'ショウ'],
		kunyomi: ['い(きる)', 'う(まれる)', 'なま'],
		radical: '生',
		radicalMeaning: 'life',
		strokes: 5,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'A fresh sprout pushing up through layers of soil.',
		compounds: [
			{ word: '先生', reading: 'せんせい', meaning: 'teacher (born before)' },
			{ word: '生活', reading: 'せいかつ', meaning: 'daily life' }
		]
	},
	{
		id: 'k-hon',
		char: '本',
		meaning: 'book, origin, true',
		onyomi: ['ホン'],
		kunyomi: ['もと'],
		radical: '木',
		radicalMeaning: 'tree',
		strokes: 5,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'A tree (木) with a mark at its root — the origin (and paper for books).',
		compounds: [
			{ word: '日本', reading: 'にほん', meaning: 'Japan' },
			{ word: '本当', reading: 'ほんとう', meaning: 'truth, really' }
		]
	},
	{
		id: 'k-go-lang',
		char: '語',
		meaning: 'language, word',
		onyomi: ['ゴ'],
		kunyomi: ['かた(る)'],
		radical: '言',
		radicalMeaning: 'speech',
		strokes: 14,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'Speech (言) + five (五) mouths (口) conversing in a shared language.',
		compounds: [
			{ word: '日本語', reading: 'にほんご', meaning: 'Japanese language' },
			{ word: '英語', reading: 'えいご', meaning: 'English language' }
		]
	},
	{
		id: 'k-eki',
		char: '駅',
		meaning: 'station',
		onyomi: ['エキ'],
		kunyomi: [],
		radical: '馬',
		radicalMeaning: 'horse',
		strokes: 14,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'Historically a horse (馬) relay post — today a train station.',
		compounds: [
			{ word: '駅前', reading: 'えきまえ', meaning: 'in front of the station' },
			{ word: '東京駅', reading: 'とうきょうえき', meaning: 'Tokyo Station' }
		]
	},
	{
		id: 'k-kuruma',
		char: '車',
		meaning: 'car, vehicle, wheel',
		onyomi: ['シャ'],
		kunyomi: ['くるま'],
		radical: '車',
		radicalMeaning: 'cart / vehicle',
		strokes: 7,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'Top-down view of a cart with an axle running through two wheels.',
		compounds: [
			{ word: '電車', reading: 'でんしゃ', meaning: 'train (electric vehicle)' },
			{ word: '自転車', reading: 'じてんしゃ', meaning: 'bicycle' }
		]
	},
	{
		id: 'k-den',
		char: '電',
		meaning: 'electricity',
		onyomi: ['デン'],
		kunyomi: [],
		radical: '雨',
		radicalMeaning: 'rain',
		strokes: 13,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'Rainclouds (雨) shooting a bolt of lightning below.',
		compounds: [
			{ word: '電気', reading: 'でんき', meaning: 'electricity, light' },
			{ word: '電話', reading: 'でんわ', meaning: 'telephone' }
		]
	},
	{
		id: 'k-ie',
		char: '家',
		meaning: 'house, family',
		onyomi: ['カ', 'ケ'],
		kunyomi: ['いえ', 'うち'],
		radical: '宀',
		radicalMeaning: 'roof',
		strokes: 10,
		jlpt: 'N4',
		group: 'places-life',
		mnemonic: 'A prized pig (豕) kept safely under a roof (宀) — home and hearth.',
		compounds: [
			{ word: '家族', reading: 'かぞく', meaning: 'family' },
			{ word: '作家', reading: 'さっか', meaning: 'author, writer' }
		]
	},
	{
		id: 'k-michi',
		char: '道',
		meaning: 'road, way, path',
		onyomi: ['ドウ'],
		kunyomi: ['みち'],
		radical: '辶',
		radicalMeaning: 'walk / road',
		strokes: 12,
		jlpt: 'N4',
		group: 'places-life',
		mnemonic: 'A head/neck (首) leading the way along a winding road (辶).',
		compounds: [
			{ word: '道具', reading: 'どうぐ', meaning: 'tool' },
			{ word: '書道', reading: 'しょどう', meaning: 'calligraphy (way of writing)' }
		]
	},
	{
		id: 'k-kuni',
		char: '国',
		meaning: 'country, nation',
		onyomi: ['コク'],
		kunyomi: ['くに'],
		radical: '囗',
		radicalMeaning: 'enclosure',
		strokes: 8,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'A precious jewel (玉) protected inside national borders (囗).',
		compounds: [
			{ word: '外国', reading: 'がいこく', meaning: 'foreign country' },
			{ word: '国際', reading: 'こくさい', meaning: 'international' }
		]
	},
	// Additional Core JLPT N5 Kanji (Numbers, Directions, School, Time, Actions)
	{
		id: 'k-roku',
		char: '六',
		meaning: 'six',
		onyomi: ['ロク'],
		kunyomi: ['むっ(つ)'],
		radical: '八',
		radicalMeaning: 'eight',
		strokes: 4,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'A lid over two legs — six.',
		compounds: [{ word: '六時', reading: 'ろくじ', meaning: '6 o’clock' }]
	},
	{
		id: 'k-nana',
		char: '七',
		meaning: 'seven',
		onyomi: ['シチ'],
		kunyomi: ['なな(つ)'],
		radical: '一',
		radicalMeaning: 'one',
		strokes: 2,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'An upside-down 7.',
		compounds: [{ word: '七月', reading: 'しちがつ', meaning: 'July' }]
	},
	{
		id: 'k-hachi',
		char: '八',
		meaning: 'eight',
		onyomi: ['ハチ'],
		kunyomi: ['やっ(つ)'],
		radical: '八',
		radicalMeaning: 'eight',
		strokes: 2,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'Two strokes spreading wide — lucky eight.',
		compounds: [{ word: '八百', reading: 'はっぴゃく', meaning: '800' }]
	},
	{
		id: 'k-kyuu',
		char: '九',
		meaning: 'nine',
		onyomi: ['キュウ', 'ク'],
		kunyomi: ['ここの(つ)'],
		radical: '乙',
		radicalMeaning: 'second',
		strokes: 2,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'A bent elbow reaching for ten — nine.',
		compounds: [{ word: '九時', reading: 'くじ', meaning: '9 o’clock' }]
	},
	{
		id: 'k-sen',
		char: '千',
		meaning: 'thousand',
		onyomi: ['セン'],
		kunyomi: ['ち'],
		radical: '十',
		radicalMeaning: 'ten',
		strokes: 3,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'Ten (十) with a slanted cap — a thousand.',
		compounds: [{ word: '千円', reading: 'せんえん', meaning: '1,000 yen' }]
	},
	{
		id: 'k-man',
		char: '万',
		meaning: 'ten thousand',
		onyomi: ['マン', 'バン'],
		kunyomi: [],
		radical: '一',
		radicalMeaning: 'one',
		strokes: 3,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'A sweeping stride covering ten thousand steps.',
		compounds: [{ word: '一万円', reading: 'いちまんえん', meaning: '10,000 yen' }]
	},
	{
		id: 'k-en',
		char: '円',
		meaning: 'yen, circle',
		onyomi: ['エン'],
		kunyomi: ['まる(い)'],
		radical: '冂',
		radicalMeaning: 'border',
		strokes: 4,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'A round coin framed in a box — yen.',
		compounds: [{ word: '百円', reading: 'ひゃくえん', meaning: '100 yen' }]
	},
	{
		id: 'k-han',
		char: '半',
		meaning: 'half',
		onyomi: ['ハン'],
		kunyomi: ['なか(ば)'],
		radical: '十',
		radicalMeaning: 'ten',
		strokes: 5,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'A line slicing cleanly down the middle — half.',
		compounds: [{ word: '三時半', reading: 'さんじはん', meaning: '3:30' }]
	},
	{
		id: 'k-shuu',
		char: '週',
		meaning: 'week',
		onyomi: ['シュウ'],
		kunyomi: [],
		radical: '辶',
		radicalMeaning: 'road',
		strokes: 11,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'A full cycle (周) along the road (辶) — one week.',
		compounds: [{ word: '今週', reading: 'こんしゅう', meaning: 'this week' }]
	},
	{
		id: 'k-mai',
		char: '毎',
		meaning: 'every',
		onyomi: ['マイ'],
		kunyomi: [],
		radical: '毋',
		radicalMeaning: 'mother',
		strokes: 6,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'A person (𠂉) over mother (母) — every single day.',
		compounds: [{ word: '毎日', reading: 'まいにち', meaning: 'every day' }]
	},
	{
		id: 'k-go-noon',
		char: '午',
		meaning: 'noon',
		onyomi: ['ゴ'],
		kunyomi: [],
		radical: '十',
		radicalMeaning: 'ten',
		strokes: 4,
		jlpt: 'N5',
		group: 'numbers-time',
		mnemonic: 'A sundial shadow pointing straight at noon.',
		compounds: [
			{ word: '午前', reading: 'ごぜん', meaning: 'A.M.' },
			{ word: '午後', reading: 'ごご', meaning: 'P.M.' }
		]
	},
	{
		id: 'k-kin',
		char: '金',
		meaning: 'gold, money, Friday',
		onyomi: ['キン', 'コン'],
		kunyomi: ['かね'],
		radical: '金',
		radicalMeaning: 'metal/gold',
		strokes: 8,
		jlpt: 'N5',
		group: 'nature-elements',
		mnemonic: 'Gold nuggets glittering under a mine roof.',
		compounds: [{ word: 'お金', reading: 'おかね', meaning: 'money' }]
	},
	{
		id: 'k-tsuchi',
		char: '土',
		meaning: 'earth, soil, Saturday',
		onyomi: ['ド', 'ト'],
		kunyomi: ['つち'],
		radical: '土',
		radicalMeaning: 'earth',
		strokes: 3,
		jlpt: 'N5',
		group: 'nature-elements',
		mnemonic: 'A sprout rising from flat ground.',
		compounds: [{ word: '土曜日', reading: 'どようび', meaning: 'Saturday' }]
	},
	{
		id: 'k-ue',
		char: '上',
		meaning: 'up, above',
		onyomi: ['ジョウ'],
		kunyomi: ['うえ', 'あ(がる)'],
		radical: '一',
		radicalMeaning: 'one',
		strokes: 3,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'A pointer standing above the baseline.',
		compounds: [{ word: '上手', reading: 'じょうず', meaning: 'skillful' }]
	},
	{
		id: 'k-shita',
		char: '下',
		meaning: 'down, below',
		onyomi: ['カ', 'ゲ'],
		kunyomi: ['した', 'さ(がる)'],
		radical: '一',
		radicalMeaning: 'one',
		strokes: 3,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'A pointer hanging below the baseline.',
		compounds: [{ word: '地下鉄', reading: 'ちかてつ', meaning: 'subway' }]
	},
	{
		id: 'k-naka',
		char: '中',
		meaning: 'inside, middle',
		onyomi: ['チュウ'],
		kunyomi: ['なか'],
		radical: '丨',
		radicalMeaning: 'line',
		strokes: 4,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'A line piercing dead center through a box.',
		compounds: [{ word: '中国', reading: 'ちゅうごく', meaning: 'China' }]
	},
	{
		id: 'k-soto',
		char: '外',
		meaning: 'outside, foreign',
		onyomi: ['ガイ'],
		kunyomi: ['そと'],
		radical: '夕',
		radicalMeaning: 'evening',
		strokes: 5,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'Evening (夕) outside by the divining rod (卜).',
		compounds: [{ word: '外国', reading: 'がいこく', meaning: 'foreign country' }]
	},
	{
		id: 'k-migi',
		char: '右',
		meaning: 'right (direction)',
		onyomi: ['ウ', 'ユウ'],
		kunyomi: ['みぎ'],
		radical: '口',
		radicalMeaning: 'mouth',
		strokes: 5,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'Your right hand brings food to your mouth (口).',
		compounds: [{ word: '右側', reading: 'みぎがわ', meaning: 'right side' }]
	},
	{
		id: 'k-hidari',
		char: '左',
		meaning: 'left (direction)',
		onyomi: ['サ'],
		kunyomi: ['ひだり'],
		radical: '工',
		radicalMeaning: 'craft',
		strokes: 5,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'Left hand holds the carpenter’s square (工).',
		compounds: [{ word: '左手', reading: 'ひだりて', meaning: 'left hand' }]
	},
	{
		id: 'k-higashi',
		char: '東',
		meaning: 'east',
		onyomi: ['トウ'],
		kunyomi: ['ひがし'],
		radical: '木',
		radicalMeaning: 'tree',
		strokes: 8,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'The sun (日) rising behind a tree (木) in the east.',
		compounds: [{ word: '東京', reading: 'とうきょう', meaning: 'Tokyo' }]
	},
	{
		id: 'k-nishi',
		char: '西',
		meaning: 'west',
		onyomi: ['セイ', 'サイ'],
		kunyomi: ['にし'],
		radical: '西',
		radicalMeaning: 'west',
		strokes: 6,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'A bird settling into its nest as the sun sets in the west.',
		compounds: [{ word: '西口', reading: 'にしぐち', meaning: 'west exit' }]
	},
	{
		id: 'k-minami',
		char: '南',
		meaning: 'south',
		onyomi: ['ナン'],
		kunyomi: ['みなみ'],
		radical: '十',
		radicalMeaning: 'ten',
		strokes: 9,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'Warm southern pavilion facing the sun.',
		compounds: [{ word: '南口', reading: 'みなみぐち', meaning: 'south exit' }]
	},
	{
		id: 'k-kita',
		char: '北',
		meaning: 'north',
		onyomi: ['ホク'],
		kunyomi: ['きた'],
		radical: '匕',
		radicalMeaning: 'spoon/person',
		strokes: 5,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'Two people sitting back-to-back against the cold north wind.',
		compounds: [{ word: '北海道', reading: 'ほっかいどう', meaning: 'Hokkaido' }]
	},
	{
		id: 'k-chichi',
		char: '父',
		meaning: 'father',
		onyomi: ['フ'],
		kunyomi: ['ちち'],
		radical: '父',
		radicalMeaning: 'father',
		strokes: 4,
		jlpt: 'N5',
		group: 'people-body',
		mnemonic: 'Crossed axes of the household father.',
		compounds: [{ word: 'お父さん', reading: 'おとうさん', meaning: 'father' }]
	},
	{
		id: 'k-haha',
		char: '母',
		meaning: 'mother',
		onyomi: ['ボ'],
		kunyomi: ['はは'],
		radical: '毋',
		radicalMeaning: 'mother',
		strokes: 5,
		jlpt: 'N5',
		group: 'people-body',
		mnemonic: 'A nurturing mother cradling her child.',
		compounds: [{ word: 'お母さん', reading: 'おかあさん', meaning: 'mother' }]
	},
	{
		id: 'k-saki',
		char: '先',
		meaning: 'ahead, previous',
		onyomi: ['セン'],
		kunyomi: ['さき'],
		radical: '儿',
		radicalMeaning: 'legs',
		strokes: 6,
		jlpt: 'N5',
		group: 'people-body',
		mnemonic: 'Legs (儿) stepping ahead.',
		compounds: [{ word: '先生', reading: 'せんせい', meaning: 'teacher' }]
	},
	{
		id: 'k-kou',
		char: '校',
		meaning: 'school',
		onyomi: ['コウ'],
		kunyomi: [],
		radical: '木',
		radicalMeaning: 'tree',
		strokes: 10,
		jlpt: 'N5',
		group: 'places-life',
		mnemonic: 'Wooden (木) building where students mingle (交) — school.',
		compounds: [{ word: '学校', reading: 'がっこう', meaning: 'school' }]
	},
	{
		id: 'k-hairu',
		char: '入',
		meaning: 'enter',
		onyomi: ['ニュウ'],
		kunyomi: ['はい(る)', 'い(れる)'],
		radical: '入',
		radicalMeaning: 'enter',
		strokes: 2,
		jlpt: 'N5',
		group: 'actions',
		mnemonic: 'Stepping inward through a doorway (note the right stroke tops the left).',
		compounds: [{ word: '入口', reading: 'いりぐち', meaning: 'entrance' }]
	},
	{
		id: 'k-deru',
		char: '出',
		meaning: 'exit, go out',
		onyomi: ['シュツ'],
		kunyomi: ['で(る)', 'だ(す)'],
		radical: '凵',
		radicalMeaning: 'open box',
		strokes: 5,
		jlpt: 'N5',
		group: 'actions',
		mnemonic: 'Two mountains stacked — climbing out into the open.',
		compounds: [{ word: '出口', reading: 'でぐち', meaning: 'exit' }]
	},
	{
		id: 'k-tatsu',
		char: '立',
		meaning: 'stand',
		onyomi: ['リツ'],
		kunyomi: ['た(つ)'],
		radical: '立',
		radicalMeaning: 'stand',
		strokes: 5,
		jlpt: 'N5',
		group: 'actions',
		mnemonic: 'A person standing firmly on the ground.',
		compounds: [{ word: '立つ', reading: 'たつ', meaning: 'to stand' }]
	},
	{
		id: 'k-iu',
		char: '言',
		meaning: 'say, word',
		onyomi: ['ゲン', 'ゴン'],
		kunyomi: ['い(う)', 'こと'],
		radical: '言',
		radicalMeaning: 'speech',
		strokes: 7,
		jlpt: 'N5',
		group: 'actions',
		mnemonic: 'Sound waves rising above an open mouth (口).',
		compounds: [{ word: '言葉', reading: 'ことば', meaning: 'word, language' }]
	},
	{
		id: 'k-nagai',
		char: '長',
		meaning: 'long, chief',
		onyomi: ['チョウ'],
		kunyomi: ['なが(い)'],
		radical: '長',
		radicalMeaning: 'long',
		strokes: 8,
		jlpt: 'N5',
		group: 'adjectives',
		mnemonic: 'Long flowing hair of an elder.',
		compounds: [{ word: '長い', reading: 'ながい', meaning: 'long' }]
	},
	{
		id: 'k-shiroi',
		char: '白',
		meaning: 'white',
		onyomi: ['ハク'],
		kunyomi: ['しろ(い)'],
		radical: '白',
		radicalMeaning: 'white',
		strokes: 5,
		jlpt: 'N5',
		group: 'adjectives',
		mnemonic: 'A ray of bright white light off the sun (日).',
		compounds: [{ word: '白い', reading: 'しろい', meaning: 'white' }]
	},
	{
		id: 'k-ooi',
		char: '多',
		meaning: 'many, much',
		onyomi: ['タ'],
		kunyomi: ['おお(い)'],
		radical: '夕',
		radicalMeaning: 'evening',
		strokes: 6,
		jlpt: 'N5',
		group: 'adjectives',
		mnemonic: 'Two moons/evenings (夕) stacked — many.',
		compounds: [{ word: '多い', reading: 'おおい', meaning: 'many' }]
	},
	{
		id: 'k-sukunai',
		char: '少',
		meaning: 'few, little',
		onyomi: ['ショウ'],
		kunyomi: ['すく(ない)', 'すこ(し)'],
		radical: '小',
		radicalMeaning: 'small',
		strokes: 4,
		jlpt: 'N5',
		group: 'adjectives',
		mnemonic: 'Small (小) sliced even smaller — a little.',
		compounds: [{ word: '少し', reading: 'すこし', meaning: 'a little' }]
	}
];
