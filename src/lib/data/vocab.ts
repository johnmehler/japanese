import n4Csv from '../../../vocab/n4.csv?raw';
import n5Csv from '../../../vocab/n5.csv?raw';
import { katakanaToHiragana } from '$lib/kanaIme';
import { shuffle } from '$lib/utils';
import { hiragana, hiraganaDakuten, hiraganaYoon } from './kana';
import { DUPLICATE_VOCAB_IDS, lookupVocabDisambiguation, type VocabCloze } from './vocabDisambiguation';

export type { VocabCloze };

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
	pos?: string;
	nuance?: string;
	groups?: string[];
	cloze?: VocabCloze;
	altReadings?: string[];
	isHomophone?: boolean;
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

export type RecallGradeResult =
	| { status: 'correct' }
	| { status: 'synonym'; matched: VocabItem; message: string }
	| { status: 'wrong' };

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

/**
 * Accepts kana, romaji, exact kanji/word input (for IME users), curated altReadings
 * (e.g. く for 九, なに for 何), and stem-without-する for suru-noun entries like うんどうする.
 */
export function isVocabItemReadingCorrect(userInput: string, item: VocabItem): boolean {
	if (isReadingCorrect(userInput, item.kana, item.romaji)) return true;
	const clean = normalizeReading(userInput);
	if (!clean) return false;

	if (item.word && normalizeReading(item.word) === clean) return true;
	if (item.altReadings?.some((alt) => isReadingCorrect(userInput, alt, kanaToRomaji(alt)))) return true;

	const strippedKana = item.kana.replace(/[（(][^）)]*[）)]/g, '').trim();
	if (strippedKana.endsWith('する') && !item.word.endsWith('する')) {
		const stem = strippedKana.slice(0, -2);
		if (stem && isReadingCorrect(userInput, stem, kanaToRomaji(stem))) return true;
	}
	return false;
}

const ENGLISH_SYNONYM_CANON: Record<string, string> = {
	house: 'home',
	home: 'home',
	household: 'home',
	big: 'big',
	large: 'big',
	small: 'small',
	little: 'small',
	fast: 'fast',
	quick: 'fast',
	shop: 'shop',
	store: 'shop',
	movie: 'movie',
	film: 'movie',
	toilet: 'restroom',
	restroom: 'restroom',
	bathroom: 'restroom',
	reply: 'answer',
	answer: 'answer',
	response: 'answer',
	'v:speak': 'v:speak',
	'v:talk': 'v:speak',
	'v:hear': 'v:hear',
	'v:listen': 'v:hear',
	'v:see': 'v:see',
	'v:look': 'v:see',
	'v:watch': 'v:see',
	'v:start': 'v:start',
	'v:begin': 'v:start',
	'v:end': 'v:end',
	'v:finish': 'v:end',
	'v:stop': 'v:stop',
	'v:cease': 'v:stop',
	'v:quit': 'v:stop',
	'v:shut': 'v:close',
	'v:close': 'v:close',
	'v:wear': 'v:wear',
	'v:put on': 'v:wear',
	'v:break': 'v:break',
	'v:snap': 'v:break',
	'v:shatter': 'v:break',
	'v:crack': 'v:break',
	'v:fall': 'v:fall',
	'v:drop': 'v:fall',
	'v:descend': 'v:fall',
	'v:ask': 'v:ask',
	'v:inquire': 'v:ask',
	'v:request': 'v:ask',
	'v:prepare': 'preparation',
	preparation: 'preparation',
	'getting ready': 'preparation',
	very: 'very',
	extremely: 'very',
	greatly: 'very',
	exceedingly: 'very',
	awfully: 'very',
	quite: 'very',
	considerably: 'very',
	strange: 'strange',
	odd: 'strange',
	weird: 'strange',
	surely: 'surely',
	certainly: 'surely',
	definitely: 'surely',
	undoubtedly: 'surely',
	finally: 'finally',
	'at last': 'finally',
	'in the end': 'finally',
	gift: 'gift',
	present: 'gift',
	student: 'student',
	pupil: 'student',
	baby: 'baby',
	infant: 'baby',
	dinner: 'dinner',
	supper: 'dinner',
	'evening meal': 'dinner',
	car: 'car',
	automobile: 'car',
	'motor vehicle': 'car',
	evening: 'evening',
	night: 'evening',
	but: 'but',
	however: 'but',
	nevertheless: 'but',
	yes: 'yes',
	yeah: 'yes',
	woods: 'forest',
	forest: 'forest',
	grove: 'forest',
	airport: 'airport',
	airfield: 'airport',
	pc: 'computer',
	computer: 'computer'
};

const STOP_TOKENS = new Set(['etc', 'etc.', 'e.g', 'e.g.', 'v.t', 'v.t.', 'v.i', 'v.i.', 'hon', 'hon.', 'abbr', 'abbr.']);

/**
 * Extracts normalized semantic tokens from an English gloss while preserving verb vs non-verb
 * distinction (so "to close" does not collide with "close by", and "a watch" does not collide with "to watch").
 */
export function extractMeaningTokens(meaning: string): Set<string> {
	const cleaned = meaning
		.toLowerCase()
		.replace(/\([^)]*\)/g, ' ')
		.replace(/\[[^\]]*\]/g, ' ');
	const tokens = new Set<string>();
	for (const rawPart of cleaned.split(/[;,/]/)) {
		let part = rawPart.replace(/[~～…]/g, '').replace(/\s+/g, ' ').trim();
		if (!part || STOP_TOKENS.has(part)) continue;
		const isVerb = /^to\s+/.test(part);
		part = part.replace(/^(to|a|an|the)\s+/i, '').trim();
		if (!part || STOP_TOKENS.has(part)) continue;
		const key = isVerb ? `v:${part}` : part;
		tokens.add(ENGLISH_SYNONYM_CANON[key] ?? key);
	}
	return tokens;
}

/** True when two vocab items represent overlapping or easily confused English meanings. */
export function shareSemanticMeaning(a: VocabItem, b: VocabItem): boolean {
	if (a.id === b.id) return true;
	if (a.meaning.trim().toLowerCase() === b.meaning.trim().toLowerCase()) return true;
	if (a.groups?.length && b.groups?.length && a.groups.some((g) => b.groups!.includes(g))) return true;
	const ta = extractMeaningTokens(a.meaning);
	const tb = extractMeaningTokens(b.meaning);
	for (const t of ta) if (tb.has(t)) return true;
	return false;
}

/** True when two items must NEVER appear together as target + distractor on a multiple-choice card. */
export function doVocabItemsCollide(a: VocabItem, b: VocabItem): boolean {
	if (a.id === b.id) return true;
	if (normalizeReading(a.kana) === normalizeReading(b.kana)) return true;
	return shareSemanticMeaning(a, b);
}

/** True when two standalone English meaning strings share a normalized semantic token. */
export function doMeaningStringsCollide(a: string, b: string): boolean {
	if (a.trim().toLowerCase() === b.trim().toLowerCase()) return true;
	const ta = extractMeaningTokens(a);
	const tb = extractMeaningTokens(b);
	for (const t of ta) if (tb.has(t)) return true;
	return false;
}

/** Selects `count` non-colliding distractor strings for kanji or generic English meaning lists. */
export function pickSafeMeaningDistractors(targetMeaning: string, candidateMeanings: string[], count = 3): string[] {
	const picked: string[] = [];
	const seen = new Set<string>([targetMeaning.trim().toLowerCase()]);
	for (const candidate of shuffle(candidateMeanings)) {
		if (picked.length >= count) break;
		const key = candidate.trim().toLowerCase();
		if (seen.has(key)) continue;
		if (doMeaningStringsCollide(targetMeaning, candidate)) continue;
		if (picked.some((p) => doMeaningStringsCollide(p, candidate))) continue;
		seen.add(key);
		picked.push(candidate);
	}
	return picked;
}

/** Selects `count` collision-free distractor meanings (non-colliding with target and with each other). */
export function pickSafeDistractors(target: VocabItem, pool: VocabItem[], count = 3): string[] {
	const pickedItems: VocabItem[] = [];
	const seenMeanings = new Set<string>([target.meaning.trim().toLowerCase()]);
	for (const candidate of shuffle(pool)) {
		if (pickedItems.length >= count) break;
		const key = candidate.meaning.trim().toLowerCase();
		if (seenMeanings.has(key)) continue;
		if (doVocabItemsCollide(target, candidate)) continue;
		if (pickedItems.some((p) => doVocabItemsCollide(p, candidate))) continue;
		seenMeanings.add(key);
		pickedItems.push(candidate);
	}
	return pickedItems.map((item) => item.meaning);
}

/**
 * Grades an EN -> JP active-recall answer.
 * If the learner typed a valid Japanese sibling/synonym (e.g. いえ when prompted for うち,
 * or あれ when prompted for あの), returns `{ status: 'synonym' }` with a teaching nudge
 * instead of penalizing SM-2 mastery.
 */
export function gradeVocabRecall(userInput: string, target: VocabItem, searchPool?: VocabItem[]): RecallGradeResult {
	if (isVocabItemReadingCorrect(userInput, target)) return { status: 'correct' };
	const clean = normalizeReading(userInput);
	if (!clean) return { status: 'wrong' };

	const pool = searchPool ?? [...n5Vocab, ...n4Vocab];
	const matched = pool.find(
		(other) =>
			other.id !== target.id &&
			isVocabItemReadingCorrect(userInput, other) &&
			shareSemanticMeaning(target, other)
	);
	if (!matched) return { status: 'wrong' };

	const matchedDesc = matched.nuance && !/[()]/.test(matched.meaning) ? `${matched.meaning} (${matched.nuance})` : matched.meaning;
	const targetCue = target.nuance
		? `${target.pos ? `${target.pos} · ` : ''}${target.nuance}`
		: target.pos
			? `${target.pos} — "${target.meaning}"`
			: `"${target.meaning}"`;
	const kanaLen = target.kana.replace(/[～〜~\s（(][^）)]*[）)]|[～〜~\s]/g, '').length;
	const lenCue = kanaLen > 0 ? ` (${kanaLen} kana)` : '';
	return {
		status: 'synonym',
		matched,
		message: `「${matched.kana}」 means "${matchedDesc}" — close! We want the ${targetCue}${lenCue}. Try again!`
	};
}

const N5_UNITS = [6, 7, 8, 9, 10, 11, 12] as const;
const N4_CHAPTERS = [1, 2, 3, 4, 5, 6] as const;

const N5_CHAPTER_META: Record<number, { title: string; jp: string }> = {
	6: { title: 'Unit 6 Vocab: Identity, People, Classroom & Objects', jp: '第6課 語彙' },
	7: { title: 'Unit 7 Vocab: Daily Actions, Places, Food & Transport', jp: '第7課 語彙' },
	8: { title: 'Unit 8 Vocab: Time, Numbers, Counters & Weather', jp: '第8課 語彙' },
	9: { title: 'Unit 9 Vocab: Daily Routines, Family, Verbs & Work', jp: '第9課 語彙' },
	10: { title: 'Unit 10 Vocab: Adjectives, Descriptions & Travel', jp: '第10課 語彙' },
	11: { title: 'Unit 11 Vocab: Health, Hobbies & Everyday Connectors', jp: '第11課 語彙' },
	12: { title: 'Unit 12 Vocab: Complete JLPT N5 Synthesis Deck', jp: '第12課 総合語彙' }
};

const N4_CHAPTER_META: Record<number, { title: string; jp: string }> = {
	1: { title: 'N4 Ch.1: Work, Experience & Daily Routines', jp: 'N4 第1課 語彙' },
	2: { title: 'N4 Ch.2: Relationships, Giving & Social Life', jp: 'N4 第2課 語彙' },
	3: { title: 'N4 Ch.3: Travel, City & Errands', jp: 'N4 第3課 語彙' },
	4: { title: 'N4 Ch.4: Actions, States & Transitivity Pairs', jp: 'N4 第4課 語彙' },
	5: { title: 'N4 Ch.5: Opinions, Health & Modality', jp: 'N4 第5課 語彙' },
	6: { title: 'N4 Ch.6: Formal Japanese, Society & Synthesis', jp: 'N4 第6課 総合語彙' }
};

function parseVocabCsv(csv: string, level: string): VocabItem[] {
	const rows = csv.trim().split(/\r?\n/).slice(1);
	const unitSize = Math.ceil(rows.length / 5);
	const raw: VocabItem[] = [];

	rows.forEach((row, index) => {
		const [word, kana, meaning, tags = ''] = [...row.matchAll(/(?:^|,)\s*(?:"([^"]*(?:""[^"]*)*)"|([^,]*))/g)].map(
			(m) => (m[1] ?? m[2] ?? '').replace(/""/g, '"').trim()
		);
		const id = `${level}-${index}-${word}`;
		if (DUPLICATE_VOCAB_IDS[id]) return;

		const lessons = [...tags.matchAll(/Genki_Ln\.(\d+)/g)].map((m) => Number(m[1]));
		const meta = lookupVocabDisambiguation(level, word, kana);
		raw.push({
			id,
			word,
			kana,
			romaji: kanaToRomaji(kana),
			meaning,
			unit: Math.floor(index / unitSize) + 1,
			pathUnit: 12,
			setLabel: '',
			genkiLesson: lessons.length ? Math.min(...lessons) : null,
			...(meta?.pos ? { pos: meta.pos } : {}),
			...(meta?.nuance ? { nuance: meta.nuance } : {}),
			...(meta?.groups ? { groups: meta.groups } : {}),
			...(meta?.cloze ? { cloze: meta.cloze } : {}),
			...(meta?.altReadings ? { altReadings: meta.altReadings } : {})
		});
	});

	// Automatically flag same-level kana homophones (e.g. はし, あめ, はな, あつい, はやい)
	const kanaCounts = new Map<string, number>();
	for (const item of raw) {
		const k = normalizeReading(item.kana);
		kanaCounts.set(k, (kanaCounts.get(k) ?? 0) + 1);
	}
	for (const item of raw) {
		if ((kanaCounts.get(normalizeReading(item.kana)) ?? 0) > 1) item.isHomophone = true;
	}

	if (level !== 'n5') {
		const buckets: Record<number, VocabItem[]> = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
		const untagged: VocabItem[] = [];
		for (const item of raw) {
			const ch = item.genkiLesson === null ? null : Math.max(1, Math.min(6, Math.floor((item.genkiLesson - 13) / 2) + 1));
			(ch !== null ? buckets[ch] : untagged).push(item);
		}
		for (const c of N4_CHAPTERS) buckets[c].sort((a, b) => (a.genkiLesson ?? 99) - (b.genkiLesson ?? 99));
		let cursor = 0;
		const targetSize = Math.ceil(raw.length / 6);
		for (const c of [1, 2, 3, 4, 5]) {
			while (buckets[c].length < targetSize && cursor < untagged.length) buckets[c].push(untagged[cursor++]);
		}
		while (cursor < untagged.length) buckets[6].push(untagged[cursor++]);
		const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
		for (const c of N4_CHAPTERS) {
			buckets[c].forEach((item, idx) => {
				item.pathUnit = c;
				const s = Math.floor(idx / 15);
				item.setLabel = `N4-${c}${letters[s] ?? String(s + 1)}`;
			});
		}
		return raw;
	}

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

export function getN4VocabChapters(): VocabChapter[] {
	return N4_CHAPTERS.map((ch) => {
		const words = n4Vocab.filter((v) => v.pathUnit === ch);
		const map = new Map<string, VocabItem[]>();
		for (const w of words) map.set(w.setLabel, [...(map.get(w.setLabel) ?? []), w]);
		const sets = [...map.entries()]
			.sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
			.map(([id, w]) => ({ id, label: `List ${id}`, pathUnit: ch, words: w }));
		return { pathUnit: ch, ...N4_CHAPTER_META[ch], sets, totalWords: words.length };
	});
}

export const getN4VocabForChapter = (chapter: number): VocabItem[] =>
	n4Vocab.filter((v) => v.pathUnit === chapter);
