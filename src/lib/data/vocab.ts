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
		'ビャ':'bya','ビュ':'byu','ビョ':'byo',
		'ピャ':'pya','ピュ':'pyu','ピョ':'pyo',
		// Extended katakana loanword combos
		'ティ':'ti','ディ':'di','トゥ':'tu','ドゥ':'du',
		'ファ':'fa','フィ':'fi','フェ':'fe','フォ':'fo',
		'チェ':'che','シェ':'she','ジェ':'je',
		'ウィ':'wi','ウェ':'we','ウォ':'wo',
		'ヴァ':'va','ヴィ':'vi','ヴェ':'ve','ヴォ':'vo','ヴ':'vu',
		'ツァ':'tsa','ツェ':'tse','ツォ':'tso',
		'～':'~', '〜':'~', ' ':' ', ';':';',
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
		if (char === 'ー') {
			// Double the preceding vowel (e.g. コーヒー -> koohii, タクシー -> takushii)
			const prevVowel = res.match(/[aeiou]$/)?.[0];
			if (prevVowel) res += prevVowel;
			i++;
			continue;
		}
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
		res += map[char] ?? char;
		i++;
	}
	return res;
}

export function normalizeReading(str: string): string {
	// Flush a stray trailing Latin 'n' after kana (common when pressing Enter in IME mode)
	const flushed = str.replace(/([\u3040-\u30ff])n$/i, '$1ん');
	return katakanaToHiragana(flushed)
		.toLowerCase()
		.trim()
		.replace(/[～〜~・\-]/g, '')
		.replace(/[\(\)（）]/g, '')
		.replace(/\s+/g, '');
}

function romajiAliasSet(romaji: string): Set<string> {
	const base = normalizeReading(romaji);
	const out = new Set<string>([base]);
	out.add(base.replace(/shi/g, 'si'));
	out.add(base.replace(/chi/g, 'ti'));
	out.add(base.replace(/tsu/g, 'tu'));
	out.add(base.replace(/fu/g, 'hu'));
	out.add(base.replace(/ou/g, 'oo'));
	out.add(base.replace(/oo/g, 'ou'));
	// Also accept collapsed long vowel for loanwords (e.g. kohi / apato)
	out.add(base.replace(/([aeiou])\1/g, '$1'));
	return out;
}

export function isReadingCorrect(userInput: string, targetKana: string, targetRomaji: string): boolean {
	const cleanInput = normalizeReading(userInput);
	if (!cleanInput) return false;

	const cleanKana = normalizeReading(targetKana);
	const cleanKanaNoBar = cleanKana.replace(/ー/g, '');
	const cleanInputNoBar = cleanInput.replace(/ー/g, '');

	if (
		cleanInput === cleanKana ||
		(cleanKana.includes('ー') && cleanInputNoBar === cleanKanaNoBar) ||
		romajiAliasSet(targetRomaji).has(cleanInput)
	) {
		return true;
	}

	const kanaWithoutParens = normalizeReading(targetKana.replace(/[\(\（][^\)\）]*[\)\）]/g, ''));
	const romajiWithoutParens = kanaToRomaji(targetKana.replace(/[\(\（][^\)\）]*[\)\）]/g, ''));

	if (
		cleanInput === kanaWithoutParens ||
		romajiAliasSet(romajiWithoutParens).has(cleanInput)
	) {
		return true;
	}

	const kanaVariants = targetKana.split(/[;；\/]/);
	for (const variant of kanaVariants) {
		const normVariantKana = normalizeReading(variant);
		const normVariantRomaji = kanaToRomaji(variant);
		if (
			cleanInput === normVariantKana ||
			(normVariantKana.includes('ー') && cleanInputNoBar === normVariantKana.replace(/ー/g, '')) ||
			romajiAliasSet(normVariantRomaji).has(cleanInput)
		) {
			return true;
		}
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

