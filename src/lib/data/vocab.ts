import n4Csv from '../../../vocab/n4.csv?raw';
import n5Csv from '../../../vocab/n5.csv?raw';

export type VocabItem = {
	id: string;
	word: string;
	kana: string;
	romaji: string;
	meaning: string;
	unit: number;
	pathUnit: number; // 6-12 for JLPT N5 chapters (aligned to Fluency Path Units 6-12)
	setLabel: string; // e.g. '6A', '6B', '7A'
	genkiLesson: number | null;
};

export interface VocabSet {
	id: string; // e.g. '6A'
	label: string; // e.g. 'List 6A'
	pathUnit: number;
	words: VocabItem[];
}

export interface VocabChapter {
	pathUnit: number;
	title: string;
	jp: string;
	sets: VocabSet[];
	totalWords: number;
}

export const n4Vocab: VocabItem[] = parseVocabCsv(n4Csv, 'n4');

const legacyN5Vocab: Omit<VocabItem, 'pathUnit' | 'setLabel' | 'genkiLesson'>[] = [
	{ id: 'watashi', word: '私', kana: 'わたし', romaji: 'watashi', meaning: 'I, me', unit: 1 },
	{ id: 'anata', word: 'あなた', kana: 'あなた', romaji: 'anata', meaning: 'you', unit: 1 },
	{ id: 'kare', word: '彼', kana: 'かれ', romaji: 'kare', meaning: 'he, boyfriend', unit: 1 },
	{ id: 'kanojo', word: '彼女', kana: 'かのじょ', romaji: 'kanojo', meaning: 'she, girlfriend', unit: 1 },
	{ id: 'hito', word: '人', kana: 'ひと', romaji: 'hito', meaning: 'person', unit: 1 },
	{ id: 'ie', word: '家', kana: 'いえ', romaji: 'ie', meaning: 'house, home', unit: 1 },
	{ id: 'gakkou', word: '学校', kana: 'がっこう', romaji: 'gakkou', meaning: 'school', unit: 1 },
	{ id: 'sensei', word: '先生', kana: 'せんせい', romaji: 'sensei', meaning: 'teacher', unit: 1 },
	{ id: 'gakusei', word: '学生', kana: 'がくせい', romaji: 'gakusei', meaning: 'student', unit: 1 },
	{ id: 'tomodachi', word: '友達', kana: 'ともだち', romaji: 'tomodachi', meaning: 'friend', unit: 1 },
	{ id: 'hon', word: '本', kana: 'ほん', romaji: 'hon', meaning: 'book', unit: 1 },
	{ id: 'pen', word: 'ペン', kana: 'ペン', romaji: 'pen', meaning: 'pen', unit: 1 },
	{ id: 'enpitsu', word: '鉛筆', kana: 'えんぴつ', romaji: 'enpitsu', meaning: 'pencil', unit: 1 },
	{ id: 'kami', word: '紙', kana: 'かみ', romaji: 'kami', meaning: 'paper', unit: 1 },
	{ id: 'mizu', word: '水', kana: 'みず', romaji: 'mizu', meaning: 'water', unit: 1 },
	{ id: 'ocha', word: 'お茶', kana: 'おちゃ', romaji: 'ocha', meaning: 'tea', unit: 1 },
	{ id: 'kouhi', word: 'コーヒー', kana: 'コーヒー', romaji: 'koohii', meaning: 'coffee', unit: 1 },
	{ id: 'pan', word: 'パン', kana: 'パン', romaji: 'pan', meaning: 'bread', unit: 1 },
	{ id: 'gohan', word: 'ご飯', kana: 'ごはん', romaji: 'gohan', meaning: 'rice, meal', unit: 1 },
	{ id: 'nikku', word: '肉', kana: 'にく', romaji: 'niku', meaning: 'meat', unit: 1 },
	{ id: 'sakana', word: '魚', kana: 'さかな', romaji: 'sakana', meaning: 'fish', unit: 1 },
	{ id: 'yasai', word: '野菜', kana: 'やさい', romaji: 'yasai', meaning: 'vegetable', unit: 1 },
	{ id: 'kudamono', word: '果物', kana: 'くだもの', romaji: 'kudamono', meaning: 'fruit', unit: 1 },
	{ id: 'ringo', word: 'りんご', kana: 'りんご', romaji: 'ringo', meaning: 'apple', unit: 1 },
	{ id: 'michi', word: '道', kana: 'みち', romaji: 'michi', meaning: 'road, way', unit: 1 },
	{ id: 'kuruma', word: '車', kana: 'くるま', romaji: 'kuruma', meaning: 'car', unit: 1 },
	{ id: 'densha', word: '電車', kana: 'でんしゃ', romaji: 'densha', meaning: 'train', unit: 1 },
	{ id: 'eki', word: '駅', kana: 'えき', romaji: 'eki', meaning: 'station', unit: 1 },
	{ id: 'kissaten', word: '喫茶店', kana: 'きっさてん', romaji: 'kissaten', meaning: 'cafe', unit: 1 },
	{ id: 'byouin', word: '病院', kana: 'びょういん', romaji: 'byouin', meaning: 'hospital', unit: 1 },
	{ id: 'kaisha', word: '会社', kana: 'かいしゃ', romaji: 'kaisha', meaning: 'company', unit: 1 },
	{ id: 'heya', word: '部屋', kana: 'へや', romaji: 'heya', meaning: 'room', unit: 1 },
	{ id: 'tokidoki', word: '時々', kana: 'ときどき', romaji: 'tokidoki', meaning: 'sometimes', unit: 1 },
	{ id: 'ima', word: '今', kana: 'いま', romaji: 'ima', meaning: 'now', unit: 1 },
	{ id: 'ashita', word: '明日', kana: 'あした', romaji: 'ashita', meaning: 'tomorrow', unit: 1 },
	{ id: 'kinou', word: '昨日', kana: 'きのう', romaji: 'kinou', meaning: 'yesterday', unit: 1 },
	{ id: 'kyou', word: '今日', kana: 'きょう', romaji: 'kyou', meaning: 'today', unit: 1 },
	{ id: 'asa', word: '朝', kana: 'あさ', romaji: 'asa', meaning: 'morning', unit: 1 },
	{ id: 'hiru', word: '昼', kana: 'ひる', romaji: 'hiru', meaning: 'daytime, noon', unit: 1 },
	{ id: 'yoru', word: '夜', kana: 'よる', romaji: 'yoru', meaning: 'night', unit: 1 },
	{ id: 'gogo', word: '午後', kana: 'ごご', romaji: 'gogo', meaning: 'afternoon', unit: 1 },
	{ id: 'ban', word: '晩', kana: 'ばん', romaji: 'ban', meaning: 'evening', unit: 1 },
	{ id: 'nichi', word: '日', kana: 'ひ', romaji: 'hi', meaning: 'day, sun', unit: 1 },
	{ id: 'shuu', word: '週', kana: 'しゅう', romaji: 'shuu', meaning: 'week', unit: 1 },
	{ id: 'gatsu', word: '月', kana: 'がつ', romaji: 'gatsu', meaning: 'month', unit: 1 },
	{ id: 'toshi', word: '年', kana: 'とし', romaji: 'toshi', meaning: 'year', unit: 1 },
	{ id: 'toki', word: '時', kana: 'とき', romaji: 'toki', meaning: 'time', unit: 1 },
	{ id: 'eiga', word: '映画', kana: 'えいが', romaji: 'eiga', meaning: 'movie', unit: 1 },
	{ id: 'ongaku', word: '音楽', kana: 'おんがく', romaji: 'ongaku', meaning: 'music', unit: 1 },
	{ id: 'tenki', word: '天気', kana: 'てんき', romaji: 'tenki', meaning: 'weather', unit: 1 },
	{ id: 'ame', word: '雨', kana: 'あめ', romaji: 'ame', meaning: 'rain', unit: 1 },
	{ id: 'yuki', word: '雪', kana: 'ゆき', romaji: 'yuki', meaning: 'snow', unit: 1 },
	{ id: 'kaze', word: '風', kana: 'かぜ', romaji: 'kaze', meaning: 'wind, cold', unit: 1 },
	{ id: 'sora', word: '空', kana: 'そら', romaji: 'sora', meaning: 'sky', unit: 1 },
	{ id: 'yama', word: '山', kana: 'やま', romaji: 'yama', meaning: 'mountain', unit: 1 },
	{ id: 'kawa', word: '川', kana: 'かわ', romaji: 'kawa', meaning: 'river', unit: 1 },
	{ id: 'umi', word: '海', kana: 'うみ', romaji: 'umi', meaning: 'sea, ocean', unit: 1 },
	{ id: 'ki', word: '木', kana: 'き', romaji: 'ki', meaning: 'tree, wood', unit: 1 },
	{ id: 'hana', word: '花', kana: 'はな', romaji: 'hana', meaning: 'flower', unit: 1 },
	{ id: 'inu', word: '犬', kana: 'いぬ', romaji: 'inu', meaning: 'dog', unit: 1 },
	{ id: 'neko', word: '猫', kana: 'ねこ', romaji: 'neko', meaning: 'cat', unit: 1 },
	{ id: 'tori', word: '鳥', kana: 'とり', romaji: 'tori', meaning: 'bird', unit: 1 },
	{ id: 'ookii', word: '大きい', kana: 'おおきい', romaji: 'ookii', meaning: 'big, large', unit: 1 },
	{ id: 'chiisai', word: '小さい', kana: 'ちいさい', romaji: 'chiisai', meaning: 'small', unit: 1 },
	{ id: 'atarashii', word: '新しい', kana: 'あたらしい', romaji: 'atarashii', meaning: 'new', unit: 1 },
	{ id: 'furui', word: '古い', kana: 'ふるい', romaji: 'furui', meaning: 'old (things)', unit: 1 },
	{ id: 'ii', word: 'いい', kana: 'いい', romaji: 'ii', meaning: 'good', unit: 1 },
	{ id: 'warui', word: '悪い', kana: 'わるい', romaji: 'warui', meaning: 'bad', unit: 1 },
	{ id: 'takai', word: '高い', kana: 'たかい', romaji: 'takai', meaning: 'tall, expensive', unit: 1 },
	{ id: 'yasui', word: '安い', kana: 'やすい', romaji: 'yasui', meaning: 'cheap', unit: 1 },
	{ id: 'atsui', word: '暑い', kana: 'あつい', romaji: 'atsui', meaning: 'hot (weather)', unit: 1 },
	{ id: 'samui', word: '寒い', kana: 'さむい', romaji: 'samui', meaning: 'cold (weather)', unit: 1 },
	{ id: 'omoshiroi', word: '面白い', kana: 'おもしろい', romaji: 'omoshiroi', meaning: 'interesting, funny', unit: 1 },
	{ id: 'tsumaranai', word: 'つまらない', kana: 'つまらない', romaji: 'tsumaranai', meaning: 'boring', unit: 1 },
	{ id: 'muzukashii', word: '難しい', kana: 'むずかしい', romaji: 'muzukashii', meaning: 'difficult', unit: 1 },
	{ id: 'yasashii', word: '易しい', kana: 'やさしい', romaji: 'yasashii', meaning: 'easy', unit: 1 },
	{ id: 'kau', word: '買う', kana: 'かう', romaji: 'kau', meaning: 'to buy', unit: 1 },
	{ id: 'uru', word: '売る', kana: 'うる', romaji: 'uru', meaning: 'to sell', unit: 1 },
	{ id: 'taberu', word: '食べる', kana: 'たべる', romaji: 'taberu', meaning: 'to eat', unit: 1 },
	{ id: 'nomu', word: '飲む', kana: 'のむ', romaji: 'nomu', meaning: 'to drink', unit: 1 },
	{ id: 'miru', word: '見る', kana: 'みる', romaji: 'miru', meaning: 'to see, watch', unit: 1 },
	{ id: 'kiku', word: '聞く', kana: 'きく', romaji: 'kiku', meaning: 'to listen, ask', unit: 1 },
	{ id: 'yomu', word: '読む', kana: 'よむ', romaji: 'yomu', meaning: 'to read', unit: 1 },
	{ id: 'kaku', word: '書く', kana: 'かく', romaji: 'kaku', meaning: 'to write', unit: 1 },
	{ id: 'iku', word: '行く', kana: 'いく', romaji: 'iku', meaning: 'to go', unit: 1 },
	{ id: 'kuru', word: '来る', kana: 'くる', romaji: 'kuru', meaning: 'to come', unit: 1 },
	{ id: 'suru', word: 'する', kana: 'する', romaji: 'suru', meaning: 'to do', unit: 1 },
	{ id: 'miru2', word: '見る', kana: 'みる', romaji: 'miru', meaning: 'to see', unit: 1 },
	{ id: 'hanasu', word: '話す', kana: 'はなす', romaji: 'hanasu', meaning: 'to speak, talk', unit: 1 },
	{ id: 'benkyou', word: '勉強', kana: 'べんきょう', romaji: 'benkyou', meaning: 'study', unit: 1 },
	{ id: 'shigoto', word: '仕事', kana: 'しごと', romaji: 'shigoto', meaning: 'work, job', unit: 1 },
	{ id: 'yasumi', word: '休み', kana: 'やすみ', romaji: 'yasumi', meaning: 'rest, day off', unit: 1 },
	{ id: 'kouen', word: '公園', kana: 'こうえん', romaji: 'kouen', meaning: 'park', unit: 1 },
	{ id: 'toshokan', word: '図書館', kana: 'としょかん', romaji: 'toshokan', meaning: 'library', unit: 1 },
	{ id: 'byouki', word: '病気', kana: 'びょうき', romaji: 'byouki', meaning: 'illness, sickness', unit: 1 },
	{ id: 'kenkou', word: '健康', kana: 'けんこう', romaji: 'kenkou', meaning: 'health', unit: 1 },
	{ id: 'okane', word: 'お金', kana: 'おかね', romaji: 'okane', meaning: 'money', unit: 1 },
	{ id: 'denwa', word: '電話', kana: 'でんわ', romaji: 'denwa', meaning: 'telephone', unit: 1 },
	{ id: 'kamera', word: 'カメラ', kana: 'カメラ', romaji: 'kamera', meaning: 'camera', unit: 1 },
	{ id: 'tokei', word: '時計', kana: 'とけい', romaji: 'tokei', meaning: 'clock, watch', unit: 1 },
	{ id: 'kagi', word: '鍵', kana: 'かぎ', romaji: 'kagi', meaning: 'key', unit: 1 },
	{ id: 'kasa', word: '傘', kana: 'かさ', romaji: 'kasa', meaning: 'umbrella', unit: 1 },
	{ id: 'megane', word: '眼鏡', kana: 'めがね', romaji: 'megane', meaning: 'glasses', unit: 1 },
	{ id: 'fuku', word: '服', kana: 'ふく', romaji: 'fuku', meaning: 'clothes', unit: 1 },
	{ id: 'kutsu', word: '靴', kana: 'くつ', romaji: 'kutsu', meaning: 'shoes', unit: 1 },
];

export function kanaToRomaji(kana: string): string {
	const map: Record<string, string> = {
		'あ':'a','い':'i','う':'u','え':'e','お':'o',
		'か':'ka','き':'ki','く':'ku','け':'ke','こ':'ko',
		'さ':'sa','し':'shi','す':'su','せ':'se','そ':'so',
		'た':'ta','ち':'chi','つ':'tsu','て':'te','と':'to',
		'な':'na','に':'ni','ぬ':'nu','ね':'ne','の':'no',
		'は':'ha','ひ':'hi','ふ':'fu','へ':'he','ほ':'ho',
		'ま':'ma','み':'mi','む':'mu','め':'me','も':'mo',
		'や':'ya','ゆ':'yu','よ':'yo',
		'ら':'ra','り':'ri','る':'ru','れ':'re','ろ':'ro',
		'わ':'wa','を':'wo','ん':'n',
		'が':'ga','ぎ':'gi','ぐ':'gu','げ':'ge','ご':'go',
		'ざ':'za','じ':'ji','ず':'zu','ぜ':'ze','ぞ':'zo',
		'だ':'da','ぢ':'ji','づ':'zu','で':'de','ど':'do',
		'ば':'ba','び':'bi','ぶ':'bu','べ':'be','ぼ':'bo',
		'ぱ':'pa','ぴ':'pi','ぷ':'pu','ぺ':'pe','ぽ':'po',
		'きゃ':'kya','きゅ':'kyu','きょ':'kyo',
		'しゃ':'sha','しゅ':'shu','しょ':'sho',
		'ちゃ':'cha','ちゅ':'chu','ちょ':'cho',
		'にゃ':'nya','にゅ':'nyu','にょ':'nyo',
		'ひゃ':'hya','ひゅ':'hyu','ひょ':'hyo',
		'みゃ':'mya','みゅ':'myu','みょ':'myo',
		'りゃ':'rya','りゅ':'ryu','りょ':'ryo',
		'ぎゃ':'gya','ぎゅ':'gyu','ぎょ':'gyo',
		'じゃ':'ja','じゅ':'ju','じょ':'jo',
		'びゃ':'bya','びゅ':'byu','びょ':'byo',
		'ぴゃ':'pya','ぴゅ':'pyu','ぴょ':'pyo',
		'ア':'a','イ':'i','ウ':'u','エ':'e','オ':'o',
		'カ':'ka','キ':'ki','ク':'ku','ケ':'ke','コ':'ko',
		'サ':'sa','シ':'shi','ス':'su','セ':'se','ソ':'so',
		'タ':'ta','チ':'chi','ツ':'tsu','テ':'te','ト':'to',
		'ナ':'na','ニ':'ni','ヌ':'nu','ネ':'ne','ノ':'no',
		'ハ':'ha','ヒ':'hi','フ':'fu','ヘ':'he','ホ':'ho',
		'マ':'ma','ミ':'mi','ム':'mu','メ':'me','モ':'mo',
		'ヤ':'ya','ユ':'yu','ヨ':'yo',
		'ラ':'ra','リ':'ri','ル':'ru','レ':'re','ロ':'ro',
		'ワ':'wa','ヲ':'wo','ン':'n',
		'ガ':'ga','ギ':'gi','グ':'gu','ゲ':'ge','ゴ':'go',
		'ザ':'za','ジ':'ji','ズ':'zu','ゼ':'ze','ゾ':'zo',
		'ダ':'da','ヂ':'ji','ヅ':'zu','デ':'de','ド':'do',
		'バ':'ba','ビ':'bi','ブ':'bu','ベ':'be','ボ':'bo',
		'パ':'pa','ピ':'pi','プ':'pu','ペ':'pe','ポ':'po',
		'キャ':'kya','キュ':'kyu','キョ':'kyo',
		'シャ':'sha','シュ':'shu','ショ':'sho',
		'チャ':'cha','チュ':'chu','チョ':'cho',
		'ニャ':'nya','ニュ':'nyu','ニョ':'nyo',
		'ヒャ':'hya','ヒュ':'hyu','ヒョ':'hyo',
		'ミャ':'mya','ミュ':'myu','ミョ':'myo',
		'リャ':'rya','リュ':'ryu','リョ':'ryo',
		'ギャ':'gya','ギュ':'gyu','ギョ':'gyo',
		'ジャ':'ja','ジュ':'ju','ジョ':'jo',
		'ビャ':'bya','ビュ':'byu','ビょ':'byo',
		'ピャ':'pya','ピュ':'pyu','ピょ':'pyo',
		'～':'~', '〜':'~', 'ー':'', ' ':' ', ';':';',
		'ぁ':'a','ぃ':'i','ぅ':'u','ぇ':'e','ぉ':'o',
		'ァ':'a','ィ':'i','ゥ':'u','ェ':'e','ォ':'o'
	};

	let res = '';
	let i = 0;
	while (i < kana.length) {
		if (i + 1 < kana.length) {
			const pair = kana.slice(i, i + 2);
			if (map[pair]) {
				res += map[pair];
				i += 2;
				continue;
			}
		}
		const char = kana[i];
		if (char === 'っ' || char === 'ッ') {
			if (i + 1 < kana.length) {
				const nextPair = kana.slice(i + 1, i + 3);
				const nextSingle = kana[i + 1];
				const nextRomaji = map[nextPair] || map[nextSingle] || '';
				if (nextRomaji) {
					res += nextRomaji[0];
				}
			}
			i++;
			continue;
		}
		res += map[char] || char;
		i++;
	}
	return res;
}

export function normalizeReading(str: string): string {
	return str
		.toLowerCase()
		.trim()
		.replace(/[～〜~]/g, '')
		.replace(/[\(\)（）]/g, '')
		.replace(/\s+/g, '');
}

export function isReadingCorrect(userInput: string, targetKana: string, targetRomaji: string): boolean {
	const cleanInput = normalizeReading(userInput);
	if (!cleanInput) return false;

	const cleanKana = normalizeReading(targetKana);
	const cleanRomaji = normalizeReading(targetRomaji);

	if (cleanInput === cleanKana || cleanInput === cleanRomaji) return true;

	const kanaWithoutParens = normalizeReading(targetKana.replace(/[\(\（][^\)\）]*[\)\）]/g, ''));
	const romajiWithoutParens = normalizeReading(targetRomaji.replace(/[\(\（][^\)\）]*[\)\）]/g, ''));

	if (cleanInput === kanaWithoutParens || cleanInput === romajiWithoutParens) return true;

	const kanaVariants = targetKana.split(/[;；\/]/);
	for (const variant of kanaVariants) {
		const normVariantKana = normalizeReading(variant);
		const normVariantRomaji = normalizeReading(kanaToRomaji(variant));
		if (cleanInput === normVariantKana || cleanInput === normVariantRomaji) return true;
	}

	return false;
}

const N5_CHAPTER_META: Record<number, { title: string; jp: string }> = {
	6: { title: 'Unit 6 Vocab: Identity, People, Classroom & Objects', jp: '第6課 語彙' },
	7: { title: 'Unit 7 Vocab: Daily Actions, Places, Food & Transport', jp: '第7課 語彙' },
	8: { title: 'Unit 8 Vocab: Time, Numbers, Counters & Weather', jp: '第8課 語彙' },
	9: { title: 'Unit 9 Vocab: Daily Routines, Family, Verbs & Work', jp: '第9課 語彙' },
	10: { title: 'Unit 10 Vocab: Adjectives, Descriptions & Travel', jp: '第10課 語彙' },
	11: { title: 'Unit 11 Vocab: Health, Hobbies & Everyday Connectors', jp: '第11課 語彙' },
	12: { title: 'Unit 12 Vocab: Complete JLPT N5 Synthesis Deck', jp: '第12課 総合語彙' }
};

function extractGenkiLesson(tags: string): number | null {
	const matches = [...tags.matchAll(/Genki_Ln\.(\d+)/g)].map((m) => Number(m[1]));
	if (matches.length === 0) return null;
	return Math.min(...matches);
}

function genkiToPathUnit(lesson: number | null): number | null {
	if (lesson === null) return null;
	if (lesson <= 2) return 6;
	if (lesson <= 4) return 7;
	if (lesson <= 6) return 8;
	if (lesson <= 8) return 9;
	if (lesson <= 10) return 10;
	if (lesson <= 12) return 11;
	return 12;
}

function parseVocabCsv(csv: string, level: string): VocabItem[] {
	const rows = csv.trim().split(/\r?\n/).slice(1);
	const unitSize = Math.ceil(rows.length / 5);

	const rawItems = rows.map((row, index) => {
		const fields = [...row.matchAll(/(?:^|,)\s*(?:"([^"]*(?:""[^"]*)*)"|([^,]*))/g)].map(
			(match) => (match[1] ?? match[2] ?? '').replace(/""/g, '"').trim()
		);
		const [word, kana, meaning, tags = ''] = fields;
		const genkiLesson = extractGenkiLesson(tags);
		return {
			id: `${level}-${index}-${word}`,
			word,
			kana,
			romaji: kanaToRomaji(kana),
			meaning,
			unit: Math.floor(index / unitSize) + 1,
			pathUnit: 12,
			setLabel: '',
			genkiLesson
		};
	});

	if (level !== 'n5') {
		return rawItems;
	}

	// Bucket N5 words into Path Units 6-12: Genki Ln.1-12 words first (high-school textbook order),
	// then distribute remaining N5 words evenly so every chapter has ~100 high-utility words.
	const buckets: Record<number, VocabItem[]> = { 6: [], 7: [], 8: [], 9: [], 10: [], 11: [], 12: [] };
	const untagged: VocabItem[] = [];

	for (const item of rawItems) {
		const mapped = genkiToPathUnit(item.genkiLesson);
		if (mapped !== null) {
			buckets[mapped].push(item);
		} else {
			untagged.push(item);
		}
	}

	// Sort Genki-tagged words inside each unit by Genki lesson ascending
	for (const u of [6, 7, 8, 9, 10, 11, 12]) {
		buckets[u].sort((a, b) => (a.genkiLesson ?? 99) - (b.genkiLesson ?? 99));
	}

	// Distribute untagged N5 words to bring Units 6-11 up to ~100 words each, rest into Unit 12
	const targetPerUnit = 100;
	let cursor = 0;
	for (const u of [6, 7, 8, 9, 10, 11]) {
		while (buckets[u].length < targetPerUnit && cursor < untagged.length) {
			buckets[u].push(untagged[cursor++]);
		}
	}
	while (cursor < untagged.length) {
		buckets[12].push(untagged[cursor++]);
	}

	// Assign pathUnit and 15-word set labels (6A, 6B, 6C...)
	const SET_SIZE = 15;
	const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
	for (const u of [6, 7, 8, 9, 10, 11, 12]) {
		buckets[u].forEach((item, idx) => {
			item.pathUnit = u;
			const setIdx = Math.floor(idx / SET_SIZE);
			item.setLabel = `${u}${letters[setIdx] ?? String(setIdx + 1)}`;
		});
	}

	return rawItems;
}

export const n5Vocab: VocabItem[] = parseVocabCsv(n5Csv, 'n5');

export function getN5VocabChapters(): VocabChapter[] {
	return [6, 7, 8, 9, 10, 11, 12].map((pathUnit) => {
		const chapterWords = n5Vocab.filter((v) => v.pathUnit === pathUnit);
		// Preserve set order (6A, 6B, ...)
		const setMap = new Map<string, VocabItem[]>();
		for (const w of chapterWords) {
			const list = setMap.get(w.setLabel) ?? [];
			list.push(w);
			setMap.set(w.setLabel, list);
		}
		const sets: VocabSet[] = [...setMap.entries()]
			.sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
			.map(([id, words]) => ({
				id,
				label: `List ${id}`,
				pathUnit,
				words
			}));

		const meta = N5_CHAPTER_META[pathUnit];
		return {
			pathUnit,
			title: meta.title,
			jp: meta.jp,
			sets,
			totalWords: chapterWords.length
		};
	});
}

export function getN5VocabForPathUnit(pathUnit: number): VocabItem[] {
	return n5Vocab.filter((v) => v.pathUnit === pathUnit);
}

