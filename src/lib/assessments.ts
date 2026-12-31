import { FLUENCY_PATH, type PathItem, type PathUnit, type UnitLesson } from './data/path';
import { KANJI_LIST } from './data/kanji';
import { n4Vocab } from './data/vocab';
import { getSortedMistakes, type MistakeEntry } from './masteryStore';
import type { PathProgress } from './pathStore';
import { notifyStoreChanged } from './cloudSync';
import { readLocalJson, shuffle, writeLocalJson } from './utils';

export type AssessmentKind = 'quiz' | 'unit-test' | 'midterm' | 'final';

export interface ExamQuestion extends PathItem {
	audioOnly?: boolean;
	passage?: string;
	questionLabel?: string;
}

export interface AssessmentDef {
	id: string;
	jlpt: 'N5' | 'N4';
	kind: AssessmentKind;
	title: string;
	jp: string;
	unlockAfterUnitOrder: number;
	coveredUnitOrders: number[];
	questionCount: number;
	passPercent: number;
	hasSocraticSection: boolean;
	socraticQuestionCount: number;
	description: string;
}

export interface WrittenAttemptItem {
	prompt: string;
	answer: string;
	userAnswer: string;
	correct: boolean;
	audioText?: string;
	questionLabel?: string;
	passage?: string;
	audioOnly?: boolean;
}

export interface SocraticTranscriptEntry { role: 'user' | 'assistant'; content: string; }

export interface AssessmentAttempt {
	assessmentId: string;
	date: number;
	writtenCorrect: number;
	writtenTotal: number;
	writtenPercent: number;
	socraticPercent: number | null;
	finalPercent: number;
	letterGrade: string;
	passed: boolean;
	examinerNote?: string;
	elapsedSec?: number;
	writtenItems?: WrittenAttemptItem[];
	socraticTranscript?: SocraticTranscriptEntry[];
}

export interface TranscriptState {
	attempts: AssessmentAttempt[];
	bestByAssessment: Record<string, AssessmentAttempt>;
}

const TRANSCRIPT_KEY = 'nihongo:transcript:v1';

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

type DefRow = [string, 'N5' | 'N4', AssessmentKind, string, string, number, number[], number, number, number, string];
const mapDefs = (rows: DefRow[]): AssessmentDef[] =>
	rows.map(([id, jlpt, kind, title, jp, unlockAfterUnitOrder, coveredUnitOrders, questionCount, passPercent, socraticQuestionCount, description]) => ({
		id, jlpt, kind, title, jp, unlockAfterUnitOrder, coveredUnitOrders, questionCount, passPercent,
		hasSocraticSection: socraticQuestionCount > 0, socraticQuestionCount, description
	}));

export const SYLLABUS_ASSESSMENTS: AssessmentDef[] = mapDefs([
	['quiz-1-hiragana', 'N5', 'quiz', 'Quiz 1: Hiragana Mastery', '小テスト①', 3, range(1, 3), 15, 85, 0,
		'Graded check on all 46 base hiragana plus any repeat mistakes from Units 1–3.'],
	['quiz-2-kana-complete', 'N5', 'quiz', 'Quiz 2: Complete Kana & Phonology', '小テスト②', 5, range(1, 5), 18, 85, 0,
		'Hiragana, dakuten, yōon glides, and katakana reading under exam conditions.'],
	['midterm-foundations', 'N5', 'midterm', 'N5 Midterm Exam: Kana, Particles & Core Vocab', 'N5 中間試験', 7, range(1, 7), 18, 80, 4,
		'Two-part cumulative exam: 18 written & listening questions (kana + N5 vocab + core grammar) followed by a 4-question graded Socratic oral defense on copula, particles, and polite present/past verbs.'],
	['quiz-3-kanji-verbs', 'N5', 'quiz', 'Quiz 3: N5 Numbers, Verbs & Core Kanji', '小テスト③', 9, range(6, 9), 18, 85, 0,
		'Graded check on N5 numbers/time, core N5 verbs, early N5 kanji, and repeat mistakes.'],
	['unit-test-2-n5-grammar', 'N5', 'unit-test', 'Unit Test 2: N5 て-Form, Adjectives, Connectors & Kanji', 'N5 単元テスト②', 11, range(8, 11), 20, 85, 0,
		'Graded unit test covering N5 vocabulary, kanji, reading comprehension, and audio listening.'],
	['final-n5-mock', 'N5', 'final', 'JLPT N5 Mock Final Exam', 'JLPT N5 模擬試験', 12, range(1, 12), 24, 80, 5,
		'Full JLPT N5 simulation: 24 questions spanning N5 Vocab, Kanji, Short Reading Passages, and Audio-Only Listening, followed by a 5-question rigorous Socratic grammar defense.']
]);

export const N4_ASSESSMENTS: AssessmentDef[] = mapDefs([
	['n4-midterm', 'N4', 'midterm', 'N4 Midterm: Perspective, Transitivity & Core N4', 'N4 中間試験', 12, range(9, 12), 18, 80, 4,
		'Bridge checkpoint covering N4 vocabulary, N4 kanji, transitivity pairs (開ける/開く), giving/receiving (あげる/もらう/くれる), potential/volitional forms, and relative clauses.'],
	['final-n4-mock', 'N4', 'final', 'JLPT N4 Mock Final Exam', 'JLPT N4 模擬試験', 12, range(6, 12), 24, 80, 5,
		'Full JLPT N4 simulation covering N4 vocabulary, N4 kanji, conditionals (と/ば/たら/なら), passive/causative voice, keigo register, reading passages, listening, and a 5-question Socratic defense.']
]);

export const ALL_ASSESSMENTS: AssessmentDef[] = [...SYLLABUS_ASSESSMENTS, ...N4_ASSESSMENTS];

const mkListen = (id: string, questionLabel: string, audioText: string, answer: string, distractors: string[]): ExamQuestion => ({
	id, kind: 'choice', category: 'vocab', prompt: 'Listen carefully', audioOnly: true,
	questionLabel, audioText, answer, acceptedAnswers: [answer], distractors
});

const mkRead = (id: string, minUnitOrder: number, passage: string, questionLabel: string, audioText: string, answer: string, distractors: string[]): ExamQuestion & { minUnitOrder: number } => ({
	id, minUnitOrder, kind: 'choice', category: 'grammar', prompt: 'Reading Comprehension',
	passage, questionLabel, audioText, answer, acceptedAnswers: [answer], distractors
});

const MIDTERM_LISTENING: ExamQuestion[] = [
	mkListen('midterm-listen-1', 'Where is the speaker going, and with whom?', 'わたしは ともだちと こうえんへ いきます。', 'To the park with a friend', ['To school with a teacher', 'To the library alone', 'To the station with a student']),
	mkListen('midterm-listen-2', 'How does the speaker go to school?', 'でんしゃで がっこうへ いきます。', 'By train', ['By car', 'With a friend', 'To the library']),
	mkListen('midterm-listen-3', 'What does the speaker do at the library?', 'としょかんで ほんを よみます。', 'Reads a book', ['Drinks coffee', 'Watches a movie', 'Eats bread']),
	mkListen('midterm-listen-4', 'Where does the speaker listen to music?', 'いえで おんがくを ききます。', 'At home', ['At school', 'At the company', 'At the park']),
	mkListen('midterm-listen-5', 'What does the teacher drink?', 'せんせいは コーヒーを のみます。', 'Coffee', ['Tea', 'Water', 'Bread'])
];

const N5_LISTENING: ExamQuestion[] = [
	mkListen('listen-1', 'What time does the speaker wake up?', 'わたしは まいにち しちじに おきます。', '7:00 every day', ['6:00 every day', '8:00 every day', '7:30 every day']),
	mkListen('listen-2', 'How does the speaker go to school?', 'でんしゃで がっこうへ いきます。', 'By train', ['By bus', 'On foot', 'By car']),
	mkListen('listen-3', 'Where did the speaker read a book?', 'きのう としょかんで ほんを よみました。', 'At the library yesterday', ['At school today', 'At home yesterday', 'At a cafe tomorrow']),
	mkListen('listen-4', 'What does the speaker want to drink?', 'つめたい みずを のみたいです。', 'Cold water', ['Hot tea', 'Coffee', 'Warm milk']),
	mkListen('listen-5', 'What is the speaker doing tomorrow?', 'あした ともだちと えいがを みます。', 'Watching a movie with a friend', ['Eating dinner with family', 'Studying at the library', 'Buying a book at the station'])
];

const N5_READING = [
	mkRead('read-1', 11, 'ともだちは にほんじんです。まいあさ ろくじに おきて、パンと コーヒーを たべます。それから でんしゃで かいしゃへ いきます。', 'What does the speaker’s friend do right after waking up at 6:00?', 'ともだちは まいあさ ろくじに おきて、パンと コーヒーを たべます。', 'Has bread and coffee', ['Takes the train to school', 'Reads a book at the library', 'Drinks tea and eats rice']),
	mkRead('read-2', 12, 'きのう あめが ふりましたから、こうえんへ いきませんでした。いえで にほんごの ほんを よみました。', 'Why did the speaker NOT go to the park yesterday?', 'きのう あめが ふりましたから、こうえんへ いきませんでした。', 'Because it rained', ['Because they had work', 'Because it was too hot', 'Because they went to school']),
	mkRead('read-3', 11, 'みせの りんごは おおきくて やすいです。ひゃくえんです。コーヒーは すこし たかいけど、りんごは やすいです。', 'What is true about the apples at the shop?', 'みせの りんごは おおきくて やすいです。ひゃくえんです。', 'They are big, cheap, and 100 yen', ['They are small and expensive', 'They cost 200 yen', 'They are more expensive than coffee']),
	mkRead('read-4', 11, 'ねる まえに、いつも おんがくを ききます。おんがくを きいた あとで、でんきを けして ねます。', 'What is the correct order of actions?', 'ねる まえに、いつも おんがくを ききます。おんがくを きいた あとで、でんきを けして ねます。', 'Listen to music → turn off the light → sleep', ['Turn off the light → listen to music → sleep', 'Sleep → listen to music → turn off the light', 'Study → turn off the light → listen to music'])
];

const GRADES: [number, string][] = [[97, 'A+'], [93, 'A'], [90, 'A-'], [87, 'B+'], [83, 'B'], [80, 'B-'], [77, 'C+'], [73, 'C'], [70, 'C-']];
export const toLetterGrade = (percent: number): string => GRADES.find(([min]) => percent >= min)?.[1] ?? 'F';

export function loadTranscript(): TranscriptState {
	const p = readLocalJson<Partial<TranscriptState>>(TRANSCRIPT_KEY);
	return { attempts: Array.isArray(p?.attempts) ? p.attempts : [], bestByAssessment: p?.bestByAssessment ?? {} };
}

export function recordAssessmentAttempt(state: TranscriptState, attempt: AssessmentAttempt): TranscriptState {
	const prev = state.bestByAssessment[attempt.assessmentId];
	const nextBest = !prev || attempt.finalPercent > prev.finalPercent || (!prev.passed && attempt.passed) ? attempt : prev;
	const next: TranscriptState = {
		attempts: [attempt, ...state.attempts].slice(0, 50),
		bestByAssessment: { ...state.bestByAssessment, [attempt.assessmentId]: nextBest }
	};
	writeLocalJson(TRANSCRIPT_KEY, next);
	if (typeof localStorage !== 'undefined') notifyStoreChanged('transcript', next);
	return next;
}

const N4_LISTENING: ExamQuestion[] = [
	mkListen('n4-listen-1', 'Why did the speaker bring an umbrella?', 'あめが ふりそうなので、かさを もって いきます。', 'Because it looks like it will rain', ['Because it rained yesterday', 'Because they lost their umbrella', 'Because it is very sunny']),
	mkListen('n4-listen-2', 'What happened with the book?', 'ともだちが わたしに この ほんを くれました。', 'A friend gave this book to the speaker', ['The speaker gave this book to a friend', 'The speaker lost the friend’s book', 'The speaker bought the book at a station']),
	mkListen('n4-listen-3', 'What is the speaker’s advice about Kyoto?', 'にほんへ いくなら、きょうとへ いった ほうが いいですよ。', 'If going to Japan, you should visit Kyoto', ['Kyoto is too far from Japan', 'They went to Kyoto last week', 'Do not go to Kyoto in spring']),
	mkListen('n4-listen-4', 'What happened on the way home?', 'かえりに あめに ふられて、たいへんでした。', 'Got caught in the rain on the way home', ['Enjoyed walking in the sunshine', 'Missed the last train to work', 'Bought an umbrella at the station'])
];

const N4_GRAMMAR_QS: ExamQuestion[] = [
	{ id: 'n4-g-trans', kind: 'choice', category: 'grammar', prompt: 'Choose the intransitive sentence ("The door opened by itself"):', answer: 'ドアが 開きました', acceptedAnswers: ['ドアが 開きました'], audioText: 'ドアが あきました', distractors: ['ドアを 開けました', 'ドアが 開けました', 'ドアを 開きました'] },
	{ id: 'n4-g-kureru', kind: 'choice', category: 'grammar', prompt: 'My friend gave ME a present: 「友だちが わたしに プレゼントを (　)」', answer: 'くれました', acceptedAnswers: ['くれました'], audioText: 'ともだちが わたしに プレゼントを くれました', distractors: ['あげました', 'もらいました', 'さしあげました'] },
	{ id: 'n4-g-noni', kind: 'choice', category: 'grammar', prompt: 'Choose the connector for unexpected contrast ("Even though it rained, I went out"):', answer: '雨だったのに、出かけました', acceptedAnswers: ['雨だったのに、出かけました'], audioText: 'あめだったのに、でかけました', distractors: ['雨だったので、出かけました', '雨だから、出かけました', '雨なら、出かけました'] },
	{ id: 'n4-g-cond', kind: 'choice', category: 'grammar', prompt: 'Natural law ("When spring comes, cherry blossoms bloom") — best conditional:', answer: '春になると、桜が 咲きます', acceptedAnswers: ['春になると、桜が 咲きます'], audioText: 'はるになると、さくらが さきます', distractors: ['春になら、桜が 咲きます', '春になるのに、桜が 咲きます', '春になるはず、桜が 咲きます'] },
	{ id: 'n4-g-passive', kind: 'choice', category: 'grammar', prompt: 'What nuance does 「雨に 降られました」 express?', answer: 'Suffering passive — I was adversely caught in the rain', acceptedAnswers: ['Suffering passive — I was adversely caught in the rain'], audioText: 'あめに ふられました', distractors: ['Potential — I can make it rain', 'Causative — I made someone walk in the rain', 'Keigo — The teacher watched the rain'] },
	{ id: 'n4-g-keigo', kind: 'choice', category: 'grammar', prompt: 'Polite honorific (尊敬語) for "The teacher came": 「先生は (　)」', answer: 'いらっしゃいました', acceptedAnswers: ['いらっしゃいました'], audioText: 'せんせいは いらっしゃいました', distractors: ['まいりました', 'いただきました', 'おりました'] },
	{ id: 'n4-g-rel', kind: 'choice', category: 'grammar', prompt: 'Translate 「昨日 買った 本」:', answer: 'The book I bought yesterday', acceptedAnswers: ['The book I bought yesterday'], audioText: 'きのう かった ほん', distractors: ['I bought a book tomorrow', 'The store where books are sold', 'The book that I will write'] }
];

const N4_READING = [
	mkRead('n4-read-1', 12, '先週、友だちが 日本の 映画の チケットを くれました。日本語は まだ むずかしいけど、字幕が なくても だいたい 分かるように なりました。', 'How well did the speaker understand the movie?', 'にほんごは まだ むずかしいけど、だいたい わかるように なりました。', 'Understood most of it even without subtitles', ['Could not understand any Japanese', 'Watched it with English subtitles only', 'Gave the ticket away to a friend']),
	mkRead('n4-read-2', 12, 'あした 大切な 試験が あるので、今夜は はやく 寝る つもりです。ちゃんと 復習したから、きっと 合格できる はずです。', 'Why is the speaker going to bed early tonight?', 'あした たいせつな しけんが あるので、こんやは はやく ねる つもりです。', 'Because they have an important exam tomorrow', ['Because they are feeling sick', 'Because they forgot to study', 'Because their train leaves at midnight'])
];

export const isAssessmentUnlocked = (def: AssessmentDef, progress: PathProgress, transcript?: TranscriptState): boolean => {
	if (def.jlpt === 'N4') {
		const n5UnitsDone = FLUENCY_PATH.every((u) => (progress.unitMastery[u.id] ?? 0) >= 4);
		return n5UnitsDone && (!transcript || Boolean(transcript.bestByAssessment['final-n5-mock']?.passed));
	}
	return FLUENCY_PATH.filter((u) => u.order <= def.unlockAfterUnitOrder).every((u) => (progress.unitMastery[u.id] ?? 0) >= 4);
};

export const getNextDueAssessment = (progress: PathProgress, transcript: TranscriptState): AssessmentDef | null =>
	SYLLABUS_ASSESSMENTS.find((d) => isAssessmentUnlocked(d, progress, transcript) && !transcript.bestByAssessment[d.id]?.passed)
	?? N4_ASSESSMENTS.find((d) => isAssessmentUnlocked(d, progress, transcript) && !transcript.bestByAssessment[d.id]?.passed)
	?? null;

export const getAssessmentById = (id: string): AssessmentDef =>
	ALL_ASSESSMENTS.find((a) => a.id === id) ?? SYLLABUS_ASSESSMENTS[0];

export const getCoveredUnitLessons = (def: AssessmentDef): { unit: PathUnit; lessons: UnitLesson[] }[] =>
	FLUENCY_PATH.filter((u) => def.coveredUnitOrders.includes(u.order)).map((unit) => ({ unit, lessons: unit.lessons }));

export const getUnstudiedCoveredItems = (def: AssessmentDef, progress: PathProgress): PathItem[] =>
	FLUENCY_PATH.filter((u) => def.coveredUnitOrders.includes(u.order))
		.flatMap((u) => u.items)
		.filter((item) => !progress.srsCards[item.id]);

export function generateExamQuestions(def: AssessmentDef, mistakeLog: Record<string, MistakeEntry>): ExamQuestion[] {
	if (def.jlpt === 'N4') {
		const pool: ExamQuestion[] = [];
		const n4Kanji = KANJI_LIST.filter((k) => k.jlpt === 'N4');
		const allKanjiMeanings = KANJI_LIST.map((k) => k.meaning);
		const allVocabMeanings = n4Vocab.map((v) => v.meaning);
		const isFinal = def.id === 'final-n4-mock';

		pool.push(...shuffle(N4_LISTENING).slice(0, isFinal ? 4 : 2));
		pool.push(...shuffle(N4_READING).slice(0, isFinal ? 2 : 1));
		pool.push(...shuffle(N4_GRAMMAR_QS).slice(0, isFinal ? 6 : 4));

		const kNeed = isFinal ? 6 : 5;
		for (const k of shuffle(n4Kanji).slice(0, kNeed)) {
			pool.push({
				id: `n4-k:${k.id}`, kind: 'choice', category: 'kanji', prompt: k.char,
				subprompt: `Radical: ${k.radical} (${k.radicalMeaning})`,
				answer: k.meaning, acceptedAnswers: [k.meaning],
				audioText: k.kunyomi[0]?.replace(/[()（）]/g, '') || k.onyomi[0] || k.char,
				distractors: shuffle(allKanjiMeanings.filter((m) => m !== k.meaning)).slice(0, 5)
			});
		}
		const vNeed = Math.max(0, def.questionCount - pool.length);
		for (const v of shuffle(n4Vocab).slice(0, vNeed)) {
			pool.push({
				id: `n4-v:${v.id}`, kind: 'choice', category: 'vocab', prompt: v.word || v.kana,
				subprompt: v.word !== v.kana ? v.kana : undefined,
				answer: v.meaning, acceptedAnswers: [v.meaning],
				audioText: v.kana || v.word,
				distractors: shuffle(allVocabMeanings.filter((m) => m !== v.meaning)).slice(0, 5)
			});
		}
		return shuffle(pool).slice(0, def.questionCount);
	}

	const pool: ExamQuestion[] = [];
	const seen = new Set<string>();
	const effectiveOrders = def.id === 'final-n5-mock' ? def.coveredUnitOrders.filter((o) => o >= 6) : def.coveredUnitOrders;
	const coveredUnits = FLUENCY_PATH.filter((u) => effectiveOrders.includes(u.order));
	const coveredItems = coveredUnits.flatMap((u) => u.items);
	const grammarUnits = def.id === 'midterm-foundations' ? coveredUnits.filter((u) => u.order >= 6) : coveredUnits;
	const coveredGrammar = grammarUnits.flatMap((u) => u.items.filter((i) => i.category === 'grammar'));
	const byPrompt = new Map<string, PathItem>();
	for (const it of coveredItems) if (!byPrompt.has(it.prompt)) byPrompt.set(it.prompt, it);

	if (def.id === 'midterm-foundations') pool.push(...shuffle(MIDTERM_LISTENING).slice(0, 2));
	else if (def.id === 'unit-test-2-n5-grammar') {
		pool.push(...shuffle(N5_LISTENING).slice(0, 2));
		pool.push(...shuffle(N5_READING.filter((r) => r.minUnitOrder <= def.unlockAfterUnitOrder)).slice(0, 2));
	} else if (def.id === 'final-n5-mock') {
		pool.push(...shuffle(N5_LISTENING).slice(0, 4), ...shuffle(N5_READING).slice(0, 4));
	}

	const maxMistakes = Math.floor(def.questionCount * 0.3);
	let mCount = 0;
	for (const m of getSortedMistakes(mistakeLog)) {
		if (mCount >= maxMistakes || pool.length >= def.questionCount) break;
		const matched = byPrompt.get(m.label);
		if (matched && !seen.has(matched.prompt)) { seen.add(matched.prompt); pool.push(matched); mCount++; }
	}

	const rem = def.questionCount - pool.length;
	if (rem > 0) {
		const addFrom = (list: PathItem[], limit: number) => {
			let n = 0;
			for (const it of list) {
				if (n >= limit || pool.length >= def.questionCount) break;
				if (!seen.has(it.prompt)) { seen.add(it.prompt); pool.push(it); n++; }
			}
		};
		const vocab = shuffle(coveredItems.filter((i) => i.category === 'vocab' && !seen.has(i.prompt)));
		const kanji = shuffle(coveredItems.filter((i) => i.category === 'kanji' && !seen.has(i.prompt)));
		const kana = shuffle(coveredItems.filter((i) => i.category === 'kana' && !seen.has(i.prompt)));
		const grammar = shuffle(coveredGrammar.filter((i) => !seen.has(i.prompt)));

		if (vocab.length && kanji.length) {
			const g = Math.min(grammar.length, Math.max(2, Math.floor(rem * 0.25)));
			const v = Math.ceil((rem - g) * 0.5);
			addFrom(grammar, g); addFrom(vocab, v); addFrom(kanji, Math.max(1, rem - g - v));
		} else if (vocab.length && kana.length) {
			const g = Math.min(grammar.length, Math.max(2, Math.floor(rem * 0.25)));
			const v = Math.ceil((rem - g) * 0.6);
			addFrom(grammar, g); addFrom(vocab, v); addFrom(kana, Math.max(1, rem - g - v));
		} else if (kana.length && grammar.length) {
			const g = Math.min(grammar.length, 3);
			addFrom(grammar, g); addFrom(kana, rem - g);
		}
		addFrom(shuffle(coveredItems.filter((i) => !seen.has(i.prompt))), def.questionCount - pool.length);
	}
	return shuffle(pool);
}

const pctOf = (a: number, b: number) => Math.min(100, Math.round((a / Math.max(1, b)) * 100));

export function computeN5Readiness(p: {
	kanaKnown: number; kanaTotal: number; n5VocabKnown: number; n5VocabTotal: number;
	n5KanjiUnlocked: number; n5KanjiTotal: number; grammarKnown?: number; grammarTotal?: number;
	examsPassed: number; totalExams: number;
}) {
	const kanaPct = pctOf(p.kanaKnown, p.kanaTotal);
	const vocabPct = pctOf(p.n5VocabKnown, p.n5VocabTotal);
	const kanjiPct = pctOf(p.n5KanjiUnlocked, p.n5KanjiTotal);
	const hasGrammar = Boolean(p.grammarTotal && p.grammarTotal > 0);
	const grammarPct = hasGrammar ? pctOf(p.grammarKnown ?? 0, p.grammarTotal!) : 0;
	const examPct = pctOf(p.examsPassed, p.totalExams);
	const overall = hasGrammar
		? Math.round(kanaPct * 0.2 + vocabPct * 0.3 + kanjiPct * 0.15 + grammarPct * 0.15 + examPct * 0.2)
		: Math.round(kanaPct * 0.25 + vocabPct * 0.35 + kanjiPct * 0.2 + examPct * 0.2);
	return { overall, kanaPct, vocabPct, kanjiPct, grammarPct, examPct };
}

export function computeCourseAverage(transcript: TranscriptState): number | null {
	const bests = Object.values(transcript.bestByAssessment);
	return bests.length ? Math.round(bests.reduce((s, a) => s + a.finalPercent, 0) / bests.length) : null;
}
