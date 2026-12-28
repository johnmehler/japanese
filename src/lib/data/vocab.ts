import n4Csv from '../../../vocab/n4.csv?raw';
import n5Csv from '../../../vocab/n5.csv?raw';
import { katakanaToHiragana } from '$lib/kanaIme';
import { hiragana, hiraganaDakuten, hiraganaYoon } from './kana';

export type VocabItem = {
	id: string;
	word: string;
	kana: string;
	romaji: string;
	meaning: string;
	unit: number;
	pathUnit: number;
	setLabel: string;
	genkiLesson: number | null;
};

export interface VocabSet {
	id: string;
	label: string;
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

const ROMAJI_MAP: Record<string, string> = {
	...Object.fromEntries([...hiragana, ...hiraganaDakuten, ...hiraganaYoon].map((k) => [k.char, k.romaji])),
	...Object.fromEntries(
		'てぃ:ti でぃ:di とぅ:tu どぅ:du ふぁ:fa ふぃ:fi ふぇ:fe ふぉ:fo ちぇ:che しぇ:she じぇ:je うぃ:wi うぇ:we うぉ:wo ゔぁ:va ゔぃ:vi ゔぇ:ve ゔぉ:vo ゔ:vu つぁ:tsa つぇ:tse つぉ:tso ～:~ 〜:~ ぁ:a ぃ:i ぅ:u ぇ:e ぉ:o'
			.split(' ')
			.map((p) => p.split(':'))
	)
};

export function kanaToRomaji(kana: string): string {
	const h = katakanaToHiragana(kana);
	let res = '';
	for (let i = 0; i < h.length; ) {
		const pair = h.slice(i, i + 2);
		if (pair.length === 2 && ROMAJI_MAP[pair]) {
			res += ROMAJI_MAP[pair];
			i += 2;
			continue;
		}
		const ch = h[i++];
		if (ch === 'ー') {
			const prev = res.match(/[aeiou]$/)?.[0];
			if (prev) res += prev;
		} else if (ch === 'っ') {
			const next = ROMAJI_MAP[h.slice(i, i + 2)] || ROMAJI_MAP[h[i]] || '';
			if (next) res += next[0];
		} else {
			res += ROMAJI_MAP[ch] ?? ch;
		}
	}
	return res;
}

export function normalizeReading(str: string): string {
	return katakanaToHiragana(str.replace(/([\u3040-\u30ff])n$/i, '$1ん'))
		.toLowerCase()
		.trim()
		.replace(/[～〜~・\-()（）\s]/g, '');
}

function romajiAliasSet(romaji: string): Set<string> {
	const b = normalizeReading(romaji);
	return new Set([
		b,
		b.replace(/shi/g, 'si'),
		b.replace(/chi/g, 'ti'),
		b.replace(/tsu/g, 'tu'),
		b.replace(/fu/g, 'hu'),
		b.replace(/ou/g, 'oo'),
		b.replace(/oo/g, 'ou'),
		b.replace(/([aeiou])\1/g, '$1')
	]);
}

function matchesVariant(cleanInput: string, cleanInputNoBar: string, targetKana: string, targetRomaji: string): boolean {
	const k = normalizeReading(targetKana);
	return (
		cleanInput === k ||
		(k.includes('ー') && cleanInputNoBar === k.replace(/ー/g, '')) ||
		romajiAliasSet(targetRomaji).has(cleanInput)
	);
}

export function isReadingCorrect(userInput: string, targetKana: string, targetRomaji: string): boolean {
	const clean = normalizeReading(userInput);
	if (!clean) return false;
	const cleanNoBar = clean.replace(/ー/g, '');
	if (matchesVariant(clean, cleanNoBar, targetKana, targetRomaji)) return true;

	const stripped = targetKana.replace(/[（(][^）)]*[）)]/g, '');
	if (matchesVariant(clean, cleanNoBar, stripped, kanaToRomaji(stripped))) return true;

	return targetKana.split(/[;；/]/).some((v) => matchesVariant(clean, cleanNoBar, v, kanaToRomaji(v)));
}

const N5_UNITS = [6, 7, 8, 9, 10, 11, 12] as const;

const N5_CHAPTER_META: Record<number, { title: string; jp: string }> = {
	6: { title: 'Unit 6 Vocab: Identity, People, Classroom & Objects', jp: '第6課 語彙' },
	7: { title: 'Unit 7 Vocab: Daily Actions, Places, Food & Transport', jp: '第7課 語彙' },
	8: { title: 'Unit 8 Vocab: Time, Numbers, Counters & Weather', jp: '第8課 語彙' },
	9: { title: 'Unit 9 Vocab: Daily Routines, Family, Verbs & Work', jp: '第9課 語彙' },
	10: { title: 'Unit 10 Vocab: Adjectives, Descriptions & Travel', jp: '第10課 語彙' },
	11: { title: 'Unit 11 Vocab: Health, Hobbies & Everyday Connectors', jp: '第11課 語彙' },
	12: { title: 'Unit 12 Vocab: Complete JLPT N5 Synthesis Deck', jp: '第12課 総合語彙' }
};

function parseVocabCsv(csv: string, level: string): VocabItem[] {
	const rows = csv.trim().split(/\r?\n/).slice(1);
	const unitSize = Math.ceil(rows.length / 5);
	const raw = rows.map((row, index) => {
		const [word, kana, meaning, tags = ''] = [...row.matchAll(/(?:^|,)\s*(?:"([^"]*(?:""[^"]*)*)"|([^,]*))/g)].map(
			(m) => (m[1] ?? m[2] ?? '').replace(/""/g, '"').trim()
		);
		const lessons = [...tags.matchAll(/Genki_Ln\.(\d+)/g)].map((m) => Number(m[1]));
		return {
			id: `${level}-${index}-${word}`,
			word,
			kana,
			romaji: kanaToRomaji(kana),
			meaning,
			unit: Math.floor(index / unitSize) + 1,
			pathUnit: 12,
			setLabel: '',
			genkiLesson: lessons.length ? Math.min(...lessons) : null
		};
	});
	if (level !== 'n5') return raw;

	const buckets: Record<number, VocabItem[]> = { 6: [], 7: [], 8: [], 9: [], 10: [], 11: [], 12: [] };
	const untagged: VocabItem[] = [];
	for (const item of raw) {
		const u = item.genkiLesson === null ? null : Math.min(12, 6 + Math.floor((item.genkiLesson - 1) / 2));
		(u !== null ? buckets[u] : untagged).push(item);
	}
	for (const u of N5_UNITS) buckets[u].sort((a, b) => (a.genkiLesson ?? 99) - (b.genkiLesson ?? 99));

	let cursor = 0;
	for (const u of [6, 7, 8, 9, 10, 11]) {
		while (buckets[u].length < 100 && cursor < untagged.length) buckets[u].push(untagged[cursor++]);
	}
	while (cursor < untagged.length) buckets[12].push(untagged[cursor++]);

	const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
	for (const u of N5_UNITS) {
		buckets[u].forEach((item, idx) => {
			item.pathUnit = u;
			const s = Math.floor(idx / 15);
			item.setLabel = `${u}${letters[s] ?? String(s + 1)}`;
		});
	}
	return raw;
}

export const n4Vocab: VocabItem[] = parseVocabCsv(n4Csv, 'n4');
export const n5Vocab: VocabItem[] = parseVocabCsv(n5Csv, 'n5');

export function getN5VocabChapters(): VocabChapter[] {
	return N5_UNITS.map((pathUnit) => {
		const words = n5Vocab.filter((v) => v.pathUnit === pathUnit);
		const map = new Map<string, VocabItem[]>();
		for (const w of words) map.set(w.setLabel, [...(map.get(w.setLabel) ?? []), w]);
		const sets = [...map.entries()]
			.sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
			.map(([id, w]) => ({ id, label: `List ${id}`, pathUnit, words: w }));
		return { pathUnit, ...N5_CHAPTER_META[pathUnit], sets, totalWords: words.length };
	});
}

export const getN5VocabForPathUnit = (pathUnit: number): VocabItem[] =>
	n5Vocab.filter((v) => v.pathUnit === pathUnit);
