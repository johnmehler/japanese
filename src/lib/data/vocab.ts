import n4Csv from '../../../vocab/n4.csv?raw';
import n5Csv from '../../../vocab/n5.csv?raw';
import { katakanaToHiragana } from '$lib/kanaIme';
import { shuffle } from '$lib/utils';
import { hiragana, hiraganaDakuten, hiraganaYoon } from './kana';
import { DUPLICATE_VOCAB_IDS, lookupVocabDisambiguation, type VocabCloze } from './vocabDisambiguation';
import { N4_TOPIC_UNITS, N5_TOPIC_UNITS, type TopicUnitDef } from './vocabTopics';

export type { VocabCloze, TopicUnitDef };

export type VocabItem = {
	id: string;
	word: string;
	kana: string;
	romaji: string;
	meaning: string;
	unit: number;
	pathUnit: number;
	topicId: string;
	topicTitle: string;
	topicJp: string;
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
	shortLabel: string;
	topicId: string;
	topicTitle: string;
	topicJp: string;
	pathUnit: number;
	partIndex: number;
	partCount: number;
	words: VocabItem[];
}

export interface VocabTopicUnit {
	id: string;
	level: 'n5' | 'n4';
	pathUnit: number;
	title: string;
	jp: string;
	description: string;
	words: VocabItem[];
	sets: VocabSet[];
}

export interface VocabChapter {
	pathUnit: number;
	title: string;
	shortTitle: string;
	jp: string;
	topics: VocabTopicUnit[];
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

const N5_CHAPTER_META: Record<number, { title: string; shortTitle: string; jp: string }> = {
	6: { title: 'Stage 6: Basics, Ko-So-A-Do & Family', shortTitle: 'Basics & Family', jp: '基本・こそあど・家族' },
	7: { title: 'Stage 7: Food, Home & Everyday Objects', shortTitle: 'Food & Home', jp: '食・家・日用品' },
	8: { title: 'Stage 8: Numbers, Calendar & Time', shortTitle: 'Numbers & Time', jp: '数字・暦・時間' },
	9: { title: 'Stage 9: Nature, Weather, Places & Travel', shortTitle: 'Nature & Town', jp: '自然・天気・町・交通' },
	10: { title: 'Stage 10: Colors, Clothes, Body & Adjectives', shortTitle: 'Colors & Adj.', jp: '色・服・体・形容詞' },
	11: { title: 'Stage 11: School, Work, Hobbies & Core Verbs', shortTitle: 'School & Verbs', jp: '学校・仕事・趣味・動詞' },
	12: { title: 'Stage 12: Action Verbs & Connectors', shortTitle: 'Actions & Flow', jp: '動作動詞・接続詞' }
};

const N4_CHAPTER_META: Record<number, { title: string; shortTitle: string; jp: string }> = {
	1: { title: 'N4 Stage 1: Work, School & Schedules', shortTitle: 'Work & Study', jp: '仕事・学問・予定' },
	2: { title: 'N4 Stage 2: Family, Social Life & Keigo', shortTitle: 'Social & Keigo', jp: '家族・付き合い・敬語' },
	3: { title: 'N4 Stage 3: Food, Home, City & Transit', shortTitle: 'City & Transit', jp: '食・暮らし・町・交通' },
	4: { title: 'N4 Stage 4: Nature, Body, Hobbies & Transitivity', shortTitle: 'Nature & Pairs', jp: '自然・体・自他動詞' },
	5: { title: 'N4 Stage 5: Emotions, Adjectives & Motion', shortTitle: 'Feelings & Motion', jp: '気持ち・形容詞・動作' },
	6: { title: 'N4 Stage 6: Society, Logic & Grammar Nuance', shortTitle: 'Society & Nuance', jp: '社会・副詞・文型' }
};

function splitTopicIntoBalancedSets(def: TopicUnitDef, words: VocabItem[]): VocabSet[] {
	if (!words.length) return [];
	// Keep small/medium topic units (<=19 words, like Colors, Animals, Weather, Keigo) as 1 direct unit!
	const partCount = words.length <= 19 ? 1 : Math.ceil(words.length / 18);
	const sets: VocabSet[] = [];
	let offset = 0;
	for (let p = 0; p < partCount; p++) {
		const remaining = words.length - offset;
		const remainingParts = partCount - p;
		const size = Math.ceil(remaining / remainingParts);
		const slice = words.slice(offset, offset + size);
		offset += size;
		const partIndex = p + 1;
		const id = partCount === 1 ? def.id : `${def.id}-p${partIndex}`;
		const label = partCount === 1 ? def.title : `${def.title} (Part ${partIndex}/${partCount})`;
		const shortLabel = partCount === 1 ? `${slice.length} words` : `Part ${partIndex}`;
		for (const item of slice) {
			item.setLabel = partCount === 1 ? def.title : `${def.title} (${partIndex}/${partCount})`;
		}
		sets.push({
			id,
			label,
			shortLabel,
			topicId: def.id,
			topicTitle: def.title,
			topicJp: def.jp,
			pathUnit: def.pathUnit,
			partIndex,
			partCount,
			words: slice
		});
	}
	return sets;
}

function buildVocabDeck(csv: string, level: 'n5' | 'n4', topicDefs: TopicUnitDef[]) {
	const rows = csv.trim().split(/\r?\n/).slice(1);
	const unitSize = Math.ceil(rows.length / 5);
	const byKey = new Map<string, VocabItem[]>();
	const allParsed: VocabItem[] = [];

	rows.forEach((row, index) => {
		const [word, kana, meaning, tags = ''] = [...row.matchAll(/(?:^|,)\s*(?:"([^"]*(?:""[^"]*)*)"|([^,]*))/g)].map(
			(m) => (m[1] ?? m[2] ?? '').replace(/""/g, '"').trim()
		);
		const id = `${level}-${index}-${word}`;
		if (DUPLICATE_VOCAB_IDS[id]) return;

		const lessons = [...tags.matchAll(/Genki_Ln\.(\d+)/g)].map((m) => Number(m[1]));
		const meta = lookupVocabDisambiguation(level, word, kana);
		const item: VocabItem = {
			id,
			word,
			kana,
			romaji: kanaToRomaji(kana),
			meaning,
			unit: Math.floor(index / unitSize) + 1,
			pathUnit: level === 'n5' ? 12 : 6,
			topicId: '',
			topicTitle: '',
			topicJp: '',
			setLabel: '',
			genkiLesson: lessons.length ? Math.min(...lessons) : null,
			...(meta?.pos ? { pos: meta.pos } : {}),
			...(meta?.nuance ? { nuance: meta.nuance } : {}),
			...(meta?.groups ? { groups: meta.groups } : {}),
			...(meta?.cloze ? { cloze: meta.cloze } : {}),
			...(meta?.altReadings ? { altReadings: meta.altReadings } : {})
		};
		allParsed.push(item);
		const key = `${word}:${kana}`;
		const arr = byKey.get(key);
		if (arr) arr.push(item);
		else byKey.set(key, [item]);
	});

	// Automatically flag same-level kana homophones (e.g. はし, あめ, はな, あつい, はやい)
	const kanaCounts = new Map<string, number>();
	for (const item of allParsed) {
		const k = normalizeReading(item.kana);
		kanaCounts.set(k, (kanaCounts.get(k) ?? 0) + 1);
	}
	for (const item of allParsed) {
		if ((kanaCounts.get(normalizeReading(item.kana)) ?? 0) > 1) item.isHomophone = true;
	}

	const usedIds = new Set<string>();
	const topicUnits: VocabTopicUnit[] = [];
	const orderedVocab: VocabItem[] = [];

	for (const def of topicDefs) {
		const words: VocabItem[] = [];
		for (const key of def.keys) {
			const bucket = byKey.get(key);
			if (!bucket) continue;
			const next = bucket.find((it) => !usedIds.has(it.id));
			if (!next) continue;
			usedIds.add(next.id);
			next.pathUnit = def.pathUnit;
			next.topicId = def.id;
			next.topicTitle = def.title;
			next.topicJp = def.jp;
			words.push(next);
		}
		const sets = splitTopicIntoBalancedSets(def, words);
		topicUnits.push({
			id: def.id,
			level,
			pathUnit: def.pathUnit,
			title: def.title,
			jp: def.jp,
			description: def.description,
			words,
			sets
		});
		orderedVocab.push(...words);
	}

	// Safety net: if any future CSV row is not yet classified, attach cleanly to the last topic unit
	const leftovers = allParsed.filter((it) => !usedIds.has(it.id));
	if (leftovers.length && topicUnits.length) {
		const lastDef = topicDefs[topicDefs.length - 1];
		const lastUnit = topicUnits[topicUnits.length - 1];
		for (const it of leftovers) {
			it.pathUnit = lastDef.pathUnit;
			it.topicId = lastDef.id;
			it.topicTitle = lastDef.title;
			it.topicJp = lastDef.jp;
			lastUnit.words.push(it);
			orderedVocab.push(it);
		}
		lastUnit.sets = splitTopicIntoBalancedSets(lastDef, lastUnit.words);
	}

	return { vocab: orderedVocab, topicUnits };
}

const builtN5 = buildVocabDeck(n5Csv, 'n5', N5_TOPIC_UNITS);
const builtN4 = buildVocabDeck(n4Csv, 'n4', N4_TOPIC_UNITS);

export const n5Vocab: VocabItem[] = builtN5.vocab;
export const n4Vocab: VocabItem[] = builtN4.vocab;
export const n5TopicUnits: VocabTopicUnit[] = builtN5.topicUnits;
export const n4TopicUnits: VocabTopicUnit[] = builtN4.topicUnits;

export function getN5VocabChapters(): VocabChapter[] {
	return N5_UNITS.map((pathUnit) => {
		const topics = n5TopicUnits.filter((t) => t.pathUnit === pathUnit);
		const sets = topics.flatMap((t) => t.sets);
		const totalWords = topics.reduce((sum, t) => sum + t.words.length, 0);
		return { pathUnit, ...N5_CHAPTER_META[pathUnit], topics, sets, totalWords };
	});
}

export const getN5VocabForPathUnit = (pathUnit: number): VocabItem[] =>
	n5Vocab.filter((v) => v.pathUnit === pathUnit);

export function getN4VocabChapters(): VocabChapter[] {
	return N4_CHAPTERS.map((ch) => {
		const topics = n4TopicUnits.filter((t) => t.pathUnit === ch);
		const sets = topics.flatMap((t) => t.sets);
		const totalWords = topics.reduce((sum, t) => sum + t.words.length, 0);
		return { pathUnit: ch, ...N4_CHAPTER_META[ch], topics, sets, totalWords };
	});
}

export const getN4VocabForChapter = (chapter: number): VocabItem[] =>
	n4Vocab.filter((v) => v.pathUnit === chapter);
