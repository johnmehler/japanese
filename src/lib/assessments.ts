import { FLUENCY_PATH, type PathItem } from './data/path';
import { getKana } from './data/kana';
import { n5Vocab, n4Vocab } from './data/vocab';
import { getSortedMistakes, type MistakeEntry } from './masteryStore';
import type { PathProgress } from './pathStore';

export type AssessmentKind = 'quiz' | 'midterm' | 'final';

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
		title: 'Midterm Exam: Foundations & Core N5',
		jp: '中間試験',
		unlockAfterUnitOrder: 7,
		coveredUnitOrders: [1, 2, 3, 4, 5, 6, 7],
		questionCount: 18,
		passPercent: 80,
		hasSocraticSection: true,
		socraticQuestionCount: 4,
		description:
			'Two-part cumulative exam: 18 written recall questions (kana + core N5 vocab) followed by a 4-question graded Socratic oral defense on copula and particles.'
	},
	{
		id: 'quiz-3-kanji-verbs',
		kind: 'quiz',
		title: 'Quiz 3: Early Kanji & Verb Engine',
		jp: '小テスト③',
		unlockAfterUnitOrder: 9,
		coveredUnitOrders: [6, 7, 8, 9],
		questionCount: 16,
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		description: 'Graded check on foundational kanji, core N5 verbs, and recent repeat mistakes.'
	},
	{
		id: 'final-comprehensive',
		kind: 'final',
		title: 'Final Exam: Comprehensive Japanese Fluency',
		jp: '期末試験',
		unlockAfterUnitOrder: 12,
		coveredUnitOrders: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
		questionCount: 22,
		passPercent: 80,
		hasSocraticSection: true,
		socraticQuestionCount: 5,
		description:
			'Comprehensive final covering the entire 12-unit syllabus: 22 written questions plus a 5-question rigorous Socratic defense on conjugation, transitivity, relative clauses, conditionals, and keigo.'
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
): PathItem[] {
	const pool: PathItem[] = [];
	const seen = new Set<string>();

	// 1. Pull relevant chronic/repeat mistakes first so exams actively test weak spots
	const mistakes = getSortedMistakes(mistakeLog);
	const allKana = [...getKana('both'), ...getKana('dakuten'), ...getKana('yoon')];
	const allVocab = [...n5Vocab, ...n4Vocab];
	const maxMistakeSlots = Math.floor(def.questionCount * 0.35);

	for (const m of mistakes) {
		if (pool.length >= maxMistakeSlots) break;
		if (m.category === 'kana') {
			const k = allKana.find((c) => c.char === m.label);
			if (k && !seen.has(k.char)) {
				seen.add(k.char);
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

	// 2. Fill remaining questions from the covered syllabus units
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

export function computeCourseAverage(transcript: TranscriptState): number | null {
	const bests = Object.values(transcript.bestByAssessment);
	if (bests.length === 0) return null;
	const sum = bests.reduce((acc, a) => acc + a.finalPercent, 0);
	return Math.round(sum / bests.length);
}
