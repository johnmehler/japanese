import { FLUENCY_PATH, type PathItem } from './data/path';
import { getKana } from './data/kana';
import { n5Vocab, n4Vocab } from './data/vocab';
import { getSortedMistakes, type MistakeEntry } from './masteryStore';
import type { PathProgress } from './pathStore';

export type AssessmentKind = 'quiz' | 'unit-test' | 'midterm' | 'final';

export interface ExamQuestion extends PathItem {
	audioOnly?: boolean; // Listening comprehension: play audio without showing Japanese text
	passage?: string; // Reading comprehension: short N5 passage shown above question
	questionLabel?: string; // Explicit English question for listening/reading items
}

export interface AssessmentDef {
	id: string;
	kind: AssessmentKind;
	title: string;
	jp: string;
	unlockAfterUnitOrder: number; // e.g., 3 = unlocked once Units 1..3 are mastered
	coveredUnitOrders: number[];
	questionCount: number;
	passPercent: number;
	hasSocraticSection: boolean;
	socraticQuestionCount: number;
	description: string;
}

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
}

export interface TranscriptState {
	attempts: AssessmentAttempt[];
	bestByAssessment: Record<string, AssessmentAttempt>;
}

const TRANSCRIPT_KEY = 'nihongo:transcript:v1';

export const SYLLABUS_ASSESSMENTS: AssessmentDef[] = [
	{
		id: 'quiz-1-hiragana',
		kind: 'quiz',
		title: 'Quiz 1: Hiragana Mastery',
		jp: '小テスト①',
		unlockAfterUnitOrder: 3,
		coveredUnitOrders: [1, 2, 3],
		questionCount: 15,
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		description: 'Graded check on all 46 base hiragana plus any repeat mistakes from Units 1–3.'
	},
	{
		id: 'quiz-2-kana-complete',
		kind: 'quiz',
		title: 'Quiz 2: Complete Kana & Phonology',
		jp: '小テスト②',
		unlockAfterUnitOrder: 5,
		coveredUnitOrders: [1, 2, 3, 4, 5],
		questionCount: 18,
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		description: 'Hiragana, dakuten, yōon glides, and katakana reading under exam conditions.'
	},
	{
		id: 'midterm-foundations',
		kind: 'midterm',
		title: 'N5 Midterm Exam: Kana, Particles & Core Vocab',
		jp: 'N5 中間試験',
		unlockAfterUnitOrder: 7,
		coveredUnitOrders: [1, 2, 3, 4, 5, 6, 7],
		questionCount: 18,
		passPercent: 80,
		hasSocraticSection: true,
		socraticQuestionCount: 4,
		description:
			'Two-part cumulative exam: 18 written & listening questions (kana + N5 vocab) followed by a 4-question graded Socratic oral defense on copula and particles.'
	},
	{
		id: 'quiz-3-kanji-verbs',
		kind: 'quiz',
		title: 'Quiz 3: N5 Numbers, Verbs & Core Kanji',
		jp: '小テスト③',
		unlockAfterUnitOrder: 9,
		coveredUnitOrders: [6, 7, 8, 9],
		questionCount: 18,
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		description: 'Graded check on N5 numbers/time, core N5 verbs, early N5 kanji, and repeat mistakes.'
	},
	{
		id: 'unit-test-2-n5-grammar',
		kind: 'unit-test',
		title: 'Unit Test 2: N5 て-Form, Adjectives, Connectors & Kanji',
		jp: 'N5 単元テスト②',
		unlockAfterUnitOrder: 11,
		coveredUnitOrders: [8, 9, 10, 11],
		questionCount: 20,
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		description: 'Graded unit test covering N5 vocabulary, kanji, reading comprehension, and audio listening.'
	},
	{
		id: 'final-n5-mock',
		kind: 'final',
		title: 'JLPT N5 Mock Final Exam',
		jp: 'JLPT N5 模擬試験',
		unlockAfterUnitOrder: 12,
		coveredUnitOrders: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
		questionCount: 24,
		passPercent: 80,
		hasSocraticSection: true,
		socraticQuestionCount: 5,
		description:
			'Full JLPT N5 simulation: 24 questions spanning N5 Vocab, Kanji, Short Reading Passages, and Audio-Only Listening, followed by a 5-question rigorous Socratic grammar defense.'
	}
];

const N5_LISTENING_BANK: ExamQuestion[] = [
	{
		id: 'listen-1',
		kind: 'choice',
		category: 'vocab',
		prompt: 'Listen carefully',
		audioOnly: true,
		questionLabel: 'What time does the speaker wake up?',
		audioText: 'わたしは まいにち しちじに おきます。',
		answer: '7:00 every day',
		acceptedAnswers: ['7:00 every day'],
		distractors: ['6:00 every day', '8:00 every day', '7:30 every day']
	},
	{
		id: 'listen-2',
		kind: 'choice',
		category: 'vocab',
		prompt: 'Listen carefully',
		audioOnly: true,
		questionLabel: 'How does the speaker go to school?',
		audioText: 'でんしゃで がっこうへ いきます。',
		answer: 'By train',
		acceptedAnswers: ['By train'],
		distractors: ['By bus', 'On foot', 'By car']
	},
	{
		id: 'listen-3',
		kind: 'choice',
		category: 'vocab',
		prompt: 'Listen carefully',
		audioOnly: true,
		questionLabel: 'Where did the speaker read a book?',
		audioText: 'きのう としょかんで ほんを よみました。',
		answer: 'At the library yesterday',
		acceptedAnswers: ['At the library yesterday'],
		distractors: ['At school today', 'At home yesterday', 'At a cafe tomorrow']
	},
	{
		id: 'listen-4',
		kind: 'choice',
		category: 'vocab',
		prompt: 'Listen carefully',
		audioOnly: true,
		questionLabel: 'What does the speaker want to drink?',
		audioText: 'つめたい みずを のみたいです。',
		answer: 'Cold water',
		acceptedAnswers: ['Cold water'],
		distractors: ['Hot tea', 'Coffee', 'Warm milk']
	},
	{
		id: 'listen-5',
		kind: 'choice',
		category: 'vocab',
		prompt: 'Listen carefully',
		audioOnly: true,
		questionLabel: 'What is the speaker doing tomorrow?',
		audioText: 'あした ともだちと えいがを みます。',
		answer: 'Watching a movie with a friend',
		acceptedAnswers: ['Watching a movie with a friend'],
		distractors: ['Eating dinner with family', 'Studying at the library', 'Buying a book at the station']
	}
];

const N5_READING_BANK: ExamQuestion[] = [
	{
		id: 'read-1',
		kind: 'choice',
		category: 'grammar',
		prompt: 'Reading Comprehension',
		passage: 'たなかさんは にほんじんです。まいあさ ろくじに おきて、パンと コーヒーを たべます。それから でんしゃで かいしゃへ いきます。',
		questionLabel: 'What does Tanaka-san do right after waking up at 6:00?',
		audioText: 'たなかさんは まいあさ ろくじに おきて、パンと コーヒーを たべます。',
		answer: 'Has bread and coffee',
		acceptedAnswers: ['Has bread and coffee'],
		distractors: ['Takes the train to school', 'Reads the newspaper', 'Drinks green tea and rice']
	},
	{
		id: 'read-2',
		kind: 'choice',
		category: 'grammar',
		prompt: 'Reading Comprehension',
		passage: 'きのう あめが ふりましたから、こうえんへ いきませんでした。いえで にほんごの ほんを よみました。',
		questionLabel: 'Why did the speaker NOT go to the park yesterday?',
		audioText: 'きのう あめが ふりましたから、こうえんへ いきませんでした。',
		answer: 'Because it rained',
		acceptedAnswers: ['Because it rained'],
		distractors: ['Because they were sick', 'Because it was too hot', 'Because they had work']
	},
	{
		id: 'read-3',
		kind: 'choice',
		category: 'grammar',
		prompt: 'Reading Comprehension',
		passage: 'この みせの りんごは おおきくて やすいです。ひゃくえんです。でも、バナナは すこし たかいです。',
		questionLabel: 'What is true about the apples at this shop?',
		audioText: 'この みせの りんごは おおきくて やすいです。ひゃくえんです。',
		answer: 'They are big, cheap, and 100 yen',
		acceptedAnswers: ['They are big, cheap, and 100 yen'],
		distractors: ['They are small and expensive', 'They cost 200 yen', 'They are more expensive than bananas']
	},
	{
		id: 'read-4',
		kind: 'choice',
		category: 'grammar',
		prompt: 'Reading Comprehension',
		passage: 'ねる まえに、いつも おんがくを ききます。おんがくを きいた あとで、でんきを けして ねます。',
		questionLabel: 'What is the correct order of actions?',
		audioText: 'ねる まえに、いつも おんがくを ききます。おんがくを きいた あとで、でんきを けして ねます。',
		answer: 'Listen to music → turn off the light → sleep',
		acceptedAnswers: ['Listen to music → turn off the light → sleep'],
		distractors: ['Turn off the light → listen to music → sleep', 'Sleep → listen to music → turn off the light', 'Study → turn off the light → listen to music']
	}
];

export function toLetterGrade(percent: number): string {
	if (percent >= 97) return 'A+';
	if (percent >= 93) return 'A';
	if (percent >= 90) return 'A-';
	if (percent >= 87) return 'B+';
	if (percent >= 83) return 'B';
	if (percent >= 80) return 'B-';
	if (percent >= 77) return 'C+';
	if (percent >= 73) return 'C';
	if (percent >= 70) return 'C-';
	return 'F';
}

export function loadTranscript(): TranscriptState {
	if (typeof localStorage === 'undefined') {
		return { attempts: [], bestByAssessment: {} };
	}
	try {
		const raw = localStorage.getItem(TRANSCRIPT_KEY);
		if (!raw) return { attempts: [], bestByAssessment: {} };
		const parsed = JSON.parse(raw) as Partial<TranscriptState>;
		return {
			attempts: Array.isArray(parsed.attempts) ? parsed.attempts : [],
			bestByAssessment: parsed.bestByAssessment ?? {}
		};
	} catch {
		return { attempts: [], bestByAssessment: {} };
	}
}

export function recordAssessmentAttempt(
	state: TranscriptState,
	attempt: AssessmentAttempt
): TranscriptState {
	const prevBest = state.bestByAssessment[attempt.assessmentId];
	const nextBest =
		!prevBest || attempt.finalPercent > prevBest.finalPercent || (!prevBest.passed && attempt.passed)
			? attempt
			: prevBest;

	const next: TranscriptState = {
		attempts: [attempt, ...state.attempts].slice(0, 50),
		bestByAssessment: {
			...state.bestByAssessment,
			[attempt.assessmentId]: nextBest
		}
	};

	if (typeof localStorage !== 'undefined') {
		try {
			localStorage.setItem(TRANSCRIPT_KEY, JSON.stringify(next));
		} catch {
			// ignore quota errors
		}
	}
	return next;
}

export function isAssessmentUnlocked(def: AssessmentDef, progress: PathProgress): boolean {
	// Unlocked if currentUnitIndex has reached/passed unlockAfterUnitOrder OR all units up to unlockAfterUnitOrder are mastered
	if (progress.currentUnitIndex >= def.unlockAfterUnitOrder) return true;
	const reqUnits = FLUENCY_PATH.filter((u) => u.order <= def.unlockAfterUnitOrder);
	return reqUnits.every((u) => (progress.unitMastery[u.id] ?? 0) >= 4);
}

/**
 * Returns the next due (unlocked and not yet passed) quiz or exam, if any.
 */
export function getNextDueAssessment(
	progress: PathProgress,
	transcript: TranscriptState
): AssessmentDef | null {
	for (const def of SYLLABUS_ASSESSMENTS) {
		if (isAssessmentUnlocked(def, progress) && !transcript.bestByAssessment[def.id]?.passed) {
			return def;
		}
	}
	return null;
}

export function getAssessmentById(id: string): AssessmentDef {
	return SYLLABUS_ASSESSMENTS.find((a) => a.id === id) ?? SYLLABUS_ASSESSMENTS[0];
}

function shuffle<T>(arr: T[]): T[] {
	const copy = [...arr];
	for (let i = copy.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[copy[i], copy[j]] = [copy[j], copy[i]];
	}
	return copy;
}

/**
 * Generates a rigorous written exam question set for a given assessment,
 * automatically injecting up to 40% of the exam from the learner's chronic mistakes!
 */
export function generateExamQuestions(
	def: AssessmentDef,
	mistakeLog: Record<string, MistakeEntry>
): ExamQuestion[] {
	const pool: ExamQuestion[] = [];
	const seen = new Set<string>();

	// 1. Add Listening & Reading comprehension items for Midterm, Unit Test 2, and Final N5 Mock
	if (def.id === 'midterm-foundations') {
		pool.push(...shuffle(N5_LISTENING_BANK).slice(0, 2));
	} else if (def.id === 'unit-test-2-n5-grammar') {
		pool.push(...shuffle(N5_LISTENING_BANK).slice(0, 2));
		pool.push(...shuffle(N5_READING_BANK).slice(0, 2));
	} else if (def.id === 'final-n5-mock') {
		pool.push(...shuffle(N5_LISTENING_BANK).slice(0, 4));
		pool.push(...shuffle(N5_READING_BANK).slice(0, 4));
	}

	// 2. Pull relevant chronic/repeat mistakes so exams actively test weak spots
	const mistakes = getSortedMistakes(mistakeLog);
	const allKana = [...getKana('both'), ...getKana('dakuten'), ...getKana('yoon')];
	const allVocab = [...n5Vocab, ...n4Vocab];
	const maxMistakeSlots = Math.floor(def.questionCount * 0.3);
	let mistakeAdded = 0;

	for (const m of mistakes) {
		if (mistakeAdded >= maxMistakeSlots || pool.length >= def.questionCount) break;
		if (m.category === 'kana') {
			const k = allKana.find((c) => c.char === m.label);
			if (k && !seen.has(k.char)) {
				seen.add(k.char);
				mistakeAdded++;
				pool.push({
					id: `exam-kana:${k.char}`,
					kind: 'type',
					category: 'kana',
					prompt: k.char,
					answer: k.romaji,
					acceptedAnswers: [k.romaji],
					audioText: k.char,
					hint: 'Type romaji'
				});
			}
		} else if (m.category === 'vocab' && def.unlockAfterUnitOrder >= 6) {
			const v = allVocab.find((w) => (w.kana || w.word) === m.label || w.word === m.label);
			if (v && !seen.has(v.kana || v.word)) {
				seen.add(v.kana || v.word);
				mistakeAdded++;
				const distractors = shuffle(
					allVocab.filter((x) => x.id !== v.id && x.meaning !== v.meaning)
				)
					.slice(0, 5)
					.map((x) => x.meaning);
				pool.push({
					id: `exam-vocab:${v.id}`,
					kind: 'choice',
					category: 'vocab',
					prompt: v.kana || v.word,
					answer: v.meaning,
					acceptedAnswers: [v.meaning],
					audioText: v.kana || v.word,
					distractors
				});
			}
		}
	}

	// 3. For N5 exams (Unit 6+), weave in real JLPT N5 vocabulary from the 716-word database
	if (def.unlockAfterUnitOrder >= 6) {
		const n5Sample = shuffle(n5Vocab).slice(0, 6);
		for (const v of n5Sample) {
			if (pool.length >= def.questionCount - 4) break;
			const p = v.kana || v.word;
			if (!seen.has(p)) {
				seen.add(p);
				const distractors = shuffle(
					n5Vocab.filter((x) => x.id !== v.id && x.meaning !== v.meaning)
				)
					.slice(0, 5)
					.map((x) => x.meaning);
				pool.push({
					id: `exam-n5v:${v.id}`,
					kind: 'choice',
					category: 'vocab',
					prompt: p,
					answer: v.meaning,
					acceptedAnswers: [v.meaning],
					audioText: p,
					distractors
				});
			}
		}
	}

	// 4. Fill remaining questions from the covered syllabus units
	const unitItems = shuffle(
		FLUENCY_PATH.filter((u) => def.coveredUnitOrders.includes(u.order)).flatMap((u) => u.items)
	);

	for (const item of unitItems) {
		if (pool.length >= def.questionCount) break;
		if (!seen.has(item.prompt)) {
			seen.add(item.prompt);
			pool.push(item);
		}
	}

	return shuffle(pool);
}

/**
 * Computes a brutally honest JLPT N5 Readiness percentage (0-100) from 4 weighted pillars:
 * 25% Kana mastery + 35% N5 Vocab mastery (716 words) + 20% N5 Kanji (~80) + 20% Graded Checkpoints passed.
 */
export function computeN5Readiness(params: {
	kanaKnown: number;
	kanaTotal: number;
	n5VocabKnown: number;
	n5VocabTotal: number;
	n5KanjiUnlocked: number;
	n5KanjiTotal: number;
	examsPassed: number;
	totalExams: number;
}): {
	overall: number;
	kanaPct: number;
	vocabPct: number;
	kanjiPct: number;
	examPct: number;
} {
	const kanaPct = Math.min(100, Math.round((params.kanaKnown / Math.max(1, params.kanaTotal)) * 100));
	const vocabPct = Math.min(
		100,
		Math.round((params.n5VocabKnown / Math.max(1, params.n5VocabTotal)) * 100)
	);
	const kanjiPct = Math.min(
		100,
		Math.round((params.n5KanjiUnlocked / Math.max(1, params.n5KanjiTotal)) * 100)
	);
	const examPct = Math.min(
		100,
		Math.round((params.examsPassed / Math.max(1, params.totalExams)) * 100)
	);

	const overall = Math.round(kanaPct * 0.25 + vocabPct * 0.35 + kanjiPct * 0.2 + examPct * 0.2);
	return { overall, kanaPct, vocabPct, kanjiPct, examPct };
}

export function computeCourseAverage(transcript: TranscriptState): number | null {
	const bests = Object.values(transcript.bestByAssessment);
	if (bests.length === 0) return null;
	const sum = bests.reduce((acc, a) => acc + a.finalPercent, 0);
	return Math.round(sum / bests.length);
}
