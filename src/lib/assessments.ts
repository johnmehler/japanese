import { FLUENCY_PATH, type PathItem, type PathUnit, type UnitLesson } from './data/path';
import { getSortedMistakes, type MistakeEntry } from './masteryStore';
import type { PathProgress } from './pathStore';
import { notifyStoreChanged } from './cloudSync';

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

export interface SocraticTranscriptEntry {
	role: 'user' | 'assistant';
	content: string;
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
	elapsedSec?: number;
	writtenItems?: WrittenAttemptItem[];
	socraticTranscript?: SocraticTranscriptEntry[];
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
			'Two-part cumulative exam: 18 written & listening questions (kana + N5 vocab + core grammar) followed by a 4-question graded Socratic oral defense on copula, particles, and polite present/past verbs.'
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

const MIDTERM_LISTENING_BANK: ExamQuestion[] = [
	{
		id: 'midterm-listen-1',
		kind: 'choice',
		category: 'vocab',
		prompt: 'Listen carefully',
		audioOnly: true,
		questionLabel: 'Where is the speaker going, and with whom?',
		audioText: 'わたしは ともだちと こうえんへ いきます。',
		answer: 'To the park with a friend',
		acceptedAnswers: ['To the park with a friend'],
		distractors: ['To school with a teacher', 'To the library alone', 'To the station with a student']
	},
	{
		id: 'midterm-listen-2',
		kind: 'choice',
		category: 'vocab',
		prompt: 'Listen carefully',
		audioOnly: true,
		questionLabel: 'How does the speaker go to school?',
		audioText: 'でんしゃで がっこうへ いきます。',
		answer: 'By train',
		acceptedAnswers: ['By train'],
		distractors: ['By car', 'With a friend', 'To the library']
	},
	{
		id: 'midterm-listen-3',
		kind: 'choice',
		category: 'vocab',
		prompt: 'Listen carefully',
		audioOnly: true,
		questionLabel: 'What does the speaker do at the library?',
		audioText: 'としょかんで ほんを よみます。',
		answer: 'Reads a book',
		acceptedAnswers: ['Reads a book'],
		distractors: ['Drinks coffee', 'Watches a movie', 'Eats bread']
	},
	{
		id: 'midterm-listen-4',
		kind: 'choice',
		category: 'vocab',
		prompt: 'Listen carefully',
		audioOnly: true,
		questionLabel: 'Where does the speaker listen to music?',
		audioText: 'いえで おんがくを ききます。',
		answer: 'At home',
		acceptedAnswers: ['At home'],
		distractors: ['At school', 'At the company', 'At the park']
	},
	{
		id: 'midterm-listen-5',
		kind: 'choice',
		category: 'vocab',
		prompt: 'Listen carefully',
		audioOnly: true,
		questionLabel: 'What does the teacher drink?',
		audioText: 'せんせいは コーヒーを のみます。',
		answer: 'Coffee',
		acceptedAnswers: ['Coffee'],
		distractors: ['Tea', 'Water', 'Bread']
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

const N5_READING_BANK: (ExamQuestion & { minUnitOrder: number })[] = [
	{
		id: 'read-1',
		minUnitOrder: 11,
		kind: 'choice',
		category: 'grammar',
		prompt: 'Reading Comprehension',
		passage: 'ともだちは にほんじんです。まいあさ ろくじに おきて、パンと コーヒーを たべます。それから でんしゃで かいしゃへ いきます。',
		questionLabel: 'What does the speaker’s friend do right after waking up at 6:00?',
		audioText: 'ともだちは まいあさ ろくじに おきて、パンと コーヒーを たべます。',
		answer: 'Has bread and coffee',
		acceptedAnswers: ['Has bread and coffee'],
		distractors: ['Takes the train to school', 'Reads a book at the library', 'Drinks tea and eats rice']
	},
	{
		id: 'read-2',
		minUnitOrder: 12,
		kind: 'choice',
		category: 'grammar',
		prompt: 'Reading Comprehension',
		passage: 'きのう あめが ふりましたから、こうえんへ いきませんでした。いえで にほんごの ほんを よみました。',
		questionLabel: 'Why did the speaker NOT go to the park yesterday?',
		audioText: 'きのう あめが ふりましたから、こうえんへ いきませんでした。',
		answer: 'Because it rained',
		acceptedAnswers: ['Because it rained'],
		distractors: ['Because they had work', 'Because it was too hot', 'Because they went to school']
	},
	{
		id: 'read-3',
		minUnitOrder: 11,
		kind: 'choice',
		category: 'grammar',
		prompt: 'Reading Comprehension',
		passage: 'みせの りんごは おおきくて やすいです。ひゃくえんです。コーヒーは すこし たかいけど、りんごは やすいです。',
		questionLabel: 'What is true about the apples at the shop?',
		audioText: 'みせの りんごは おおきくて やすいです。ひゃくえんです。',
		answer: 'They are big, cheap, and 100 yen',
		acceptedAnswers: ['They are big, cheap, and 100 yen'],
		distractors: ['They are small and expensive', 'They cost 200 yen', 'They are more expensive than coffee']
	},
	{
		id: 'read-4',
		minUnitOrder: 11,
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
		notifyStoreChanged('transcript', next);
	}
	return next;
}

export function isAssessmentUnlocked(def: AssessmentDef, progress: PathProgress): boolean {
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
 * Returns covered-unit items for an assessment that the learner has not yet enrolled in SRS.
 */
export function getCoveredUnitLessons(
	def: AssessmentDef
): { unit: PathUnit; lessons: UnitLesson[] }[] {
	return FLUENCY_PATH.filter((u) => def.coveredUnitOrders.includes(u.order)).map((unit) => ({
		unit,
		lessons: unit.lessons
	}));
}

export function getUnstudiedCoveredItems(def: AssessmentDef, progress: PathProgress): PathItem[] {
	const coveredUnits = FLUENCY_PATH.filter((u) => def.coveredUnitOrders.includes(u.order));
	const unstudied: PathItem[] = [];
	for (const unit of coveredUnits) {
		for (const item of unit.items) {
			if (!progress.srsCards[item.id]) {
				unstudied.push(item);
			}
		}
	}
	return unstudied;
}

/**
 * Generates a rigorous written exam question set strictly scoped to the assessment's
 * covered syllabus units (zero untaught vocabulary), while prioritizing the learner's
 * chronic mistakes from those covered units.
 */
export function generateExamQuestions(
	def: AssessmentDef,
	mistakeLog: Record<string, MistakeEntry>
): ExamQuestion[] {
	const pool: ExamQuestion[] = [];
	const seen = new Set<string>();

	// For the JLPT N5 Mock Final, scope written items & chronic mistakes to Units 6–12 (actual N5 vocab, kanji & grammar)
	// rather than Unit 1–5 single-kana drills.
	const effectiveOrders =
		def.id === 'final-n5-mock'
			? def.coveredUnitOrders.filter((ord) => ord >= 6)
			: def.coveredUnitOrders;

	const coveredUnits = FLUENCY_PATH.filter((u) => effectiveOrders.includes(u.order));
	const coveredItems = coveredUnits.flatMap((u) => u.items);
	const grammarUnits =
		def.id === 'midterm-foundations'
			? coveredUnits.filter((u) => u.order >= 6)
			: coveredUnits;
	const coveredGrammarItems = grammarUnits.flatMap((u) =>
		u.items.filter((it) => it.category === 'grammar')
	);
	const coveredByPrompt = new Map<string, PathItem>();
	for (const item of coveredItems) {
		if (!coveredByPrompt.has(item.prompt)) {
			coveredByPrompt.set(item.prompt, item);
		}
	}

	// 1. Add Listening & Reading comprehension items strictly matched to covered units
	if (def.id === 'midterm-foundations') {
		pool.push(...shuffle(MIDTERM_LISTENING_BANK).slice(0, 2));
	} else if (def.id === 'unit-test-2-n5-grammar') {
		pool.push(...shuffle(N5_LISTENING_BANK).slice(0, 2));
		const eligibleReading = N5_READING_BANK.filter((r) => r.minUnitOrder <= def.unlockAfterUnitOrder);
		pool.push(...shuffle(eligibleReading).slice(0, 2));
	} else if (def.id === 'final-n5-mock') {
		pool.push(...shuffle(N5_LISTENING_BANK).slice(0, 4));
		pool.push(...shuffle(N5_READING_BANK).slice(0, 4));
	}

	// 2. Pull chronic/repeat mistakes ONLY if they belong to the covered syllabus units
	const mistakes = getSortedMistakes(mistakeLog);
	const maxMistakeSlots = Math.floor(def.questionCount * 0.3);
	let mistakeAdded = 0;

	for (const m of mistakes) {
		if (mistakeAdded >= maxMistakeSlots || pool.length >= def.questionCount) break;
		const matched = coveredByPrompt.get(m.label);
		if (matched && !seen.has(matched.prompt)) {
			seen.add(matched.prompt);
			mistakeAdded++;
			pool.push(matched);
		}
	}

	// 3. Fill remaining questions from covered syllabus units with balanced category coverage
	const remainingSlots = def.questionCount - pool.length;
	if (remainingSlots > 0) {
		const vocabPool = shuffle(
			coveredItems.filter((it) => it.category === 'vocab' && !seen.has(it.prompt))
		);
		const kanjiPool = shuffle(
			coveredItems.filter((it) => it.category === 'kanji' && !seen.has(it.prompt))
		);
		const kanaPool = shuffle(
			coveredItems.filter((it) => it.category === 'kana' && !seen.has(it.prompt))
		);
		const grammarPool = shuffle(
			coveredGrammarItems.filter((it) => !seen.has(it.prompt))
		);

		const addFrom = (list: PathItem[], limit: number) => {
			let added = 0;
			for (const item of list) {
				if (added >= limit || pool.length >= def.questionCount) break;
				if (!seen.has(item.prompt)) {
					seen.add(item.prompt);
					pool.push(item);
					added++;
				}
			}
		};

		if (vocabPool.length > 0 && kanjiPool.length > 0) {
			// Balance taught vocab, kanji, and grammar/reading concepts
			const grammarTarget = Math.min(grammarPool.length, Math.max(2, Math.floor(remainingSlots * 0.25)));
			const vocabTarget = Math.ceil((remainingSlots - grammarTarget) * 0.5);
			const kanjiTarget = Math.max(1, remainingSlots - grammarTarget - vocabTarget);
			addFrom(grammarPool, grammarTarget);
			addFrom(vocabPool, vocabTarget);
			addFrom(kanjiPool, kanjiTarget);
		} else if (vocabPool.length > 0 && kanaPool.length > 0) {
			// Midterm: mix taught grammar concepts (~25%), core vocab (~45%), and kana (~30%)
			const grammarTarget = Math.min(grammarPool.length, Math.max(2, Math.floor(remainingSlots * 0.25)));
			const vocabTarget = Math.ceil((remainingSlots - grammarTarget) * 0.6);
			const kanaTarget = Math.max(1, remainingSlots - grammarTarget - vocabTarget);
			addFrom(grammarPool, grammarTarget);
			addFrom(vocabPool, vocabTarget);
			addFrom(kanaPool, kanaTarget);
		} else if (kanaPool.length > 0 && grammarPool.length > 0) {
			// Kana quizzes: mostly kana recognition + 2–3 phonology/mora concept checks
			const grammarTarget = Math.min(grammarPool.length, 3);
			addFrom(grammarPool, grammarTarget);
			addFrom(kanaPool, remainingSlots - grammarTarget);
		}

		// Fill any leftover slots from all remaining covered items
		const fallbackPool = shuffle(coveredItems.filter((it) => !seen.has(it.prompt)));
		addFrom(fallbackPool, def.questionCount - pool.length);
	}

	return shuffle(pool);
}

/**
 * Computes a brutally honest JLPT N5 Readiness percentage (0-100) from 5 weighted pillars:
 * 20% Kana + 30% N5 Vocab + 15% N5 Kanji + 15% Grammar & Concepts + 20% Graded Checkpoints passed.
 */
export function computeN5Readiness(params: {
	kanaKnown: number;
	kanaTotal: number;
	n5VocabKnown: number;
	n5VocabTotal: number;
	n5KanjiUnlocked: number;
	n5KanjiTotal: number;
	grammarKnown?: number;
	grammarTotal?: number;
	examsPassed: number;
	totalExams: number;
}): {
	overall: number;
	kanaPct: number;
	vocabPct: number;
	kanjiPct: number;
	grammarPct: number;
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
	const grammarPct =
		params.grammarTotal && params.grammarTotal > 0
			? Math.min(100, Math.round(((params.grammarKnown ?? 0) / params.grammarTotal) * 100))
			: 0;
	const examPct = Math.min(
		100,
		Math.round((params.examsPassed / Math.max(1, params.totalExams)) * 100)
	);

	const overall =
		params.grammarTotal && params.grammarTotal > 0
			? Math.round(
					kanaPct * 0.2 +
						vocabPct * 0.3 +
						kanjiPct * 0.15 +
						grammarPct * 0.15 +
						examPct * 0.2
				)
			: Math.round(kanaPct * 0.25 + vocabPct * 0.35 + kanjiPct * 0.2 + examPct * 0.2);

	return { overall, kanaPct, vocabPct, kanjiPct, grammarPct, examPct };
}

export function computeCourseAverage(transcript: TranscriptState): number | null {
	const bests = Object.values(transcript.bestByAssessment);
	if (bests.length === 0) return null;
	const sum = bests.reduce((acc, a) => acc + a.finalPercent, 0);
	return Math.round(sum / bests.length);
}
