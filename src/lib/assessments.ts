import { FLUENCY_PATH, type PathItem, type PathUnit, type UnitLesson } from './data/path';
import { KANJI_GROUPS, KANJI_LIST, type KanjiItem } from './data/kanji';
import {
	getN4VocabForChapter, getN5VocabForPathUnit, n4TopicUnits, n4Vocab, n5TopicUnits, n5Vocab,
	pickSafeDistractors, pickSafeMeaningDistractors, type VocabItem
} from './data/vocab';
import {
	VERB_FORM_MAP, VERB_LIST, conjugateVerb, generateConjugationDistractors, type VerbFormId
} from './data/verbs';
import { N4_MANDATORY_CONVERSATIONS, N5_MANDATORY_CONVERSATIONS, type ConversationState } from './conversations';
import { getRecord, getSortedMistakes, type MasteryMap, type MistakeEntry } from './masteryStore';
import { getUnlockedKanjiSet, type PathProgress } from './pathStore';
import type { SocraticState } from './socratic';
import { notifyStoreChanged } from './cloudSync';
import { readLocalJson, shuffle, writeLocalJson } from './utils';

export type AssessmentKind = 'quizlet' | 'quiz' | 'unit-test' | 'midterm' | 'final';

export interface ExamQuestion extends PathItem {
	audioOnly?: boolean;
	passage?: string;
	questionLabel?: string;
	isSpiralReview?: boolean;
}

export type QuizletSource =
	| { kind: 'vocab-topic'; topicId: string }
	| { kind: 'kanji-group'; jlpt: 'N5' | 'N4'; group: KanjiItem['group'] }
	| { kind: 'path-unit'; unitOrder: number }
	| { kind: 'verbs'; jlpt: 'N5' | 'N4' };

export interface N4SyllabusTopic {
	id: string;
	title: string;
	jp: string;
	summary: string;
	examples: { jp: string; meaning: string }[];
}

export interface AssessmentDef {
	id: string;
	jlpt: 'N5' | 'N4';
	kind: AssessmentKind;
	quarter: number;
	tierLabel: string;
	title: string;
	jp: string;
	unlockAfterUnitOrder: number;
	coveredUnitOrders: number[];
	vocabPathUnits?: number[];
	kanjiGroups?: KanjiItem['group'][];
	n4Phase?: 1 | 2 | 3;
	n4GrammarIds?: string[];
	requiredConversationIds?: string[];
	questionCount: number;
	passPercent: number;
	hasSocraticSection: boolean;
	socraticQuestionCount: number;
	spiralRatio: number;
	description: string;
	quizletSource?: QuizletSource;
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

export interface UnlockContext {
	mastery?: MasteryMap;
	socratic?: SocraticState;
	conversations?: ConversationState;
}

export interface RetentionCheckStatus {
	due: boolean;
	daysSince: number;
	reason: string;
}

export interface AssessmentRequirement {
	id: string;
	label: string;
	detail: string;
	done: number;
	total: number;
	pct: number;
	met: boolean;
	requiredForUnlock: boolean;
	href: string;
	actionLabel: string;
}

export interface AssessmentProgressSummary {
	overallPct: number;
	metCount: number;
	totalCount: number;
	unlocked: boolean;
	requirements: AssessmentRequirement[];
}

const TRANSCRIPT_KEY = 'nihongo:transcript:v1';
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

export const N4_SYLLABUS_TOPICS: Record<string, N4SyllabusTopic> = {
	'existence-giving': {
		id: 'existence-giving',
		title: 'Giving & Receiving Perspective',
		jp: '授受動詞（あげる・もらう・くれる）',
		summary: 'あげる = give outward (speaker/someone gives to another); くれる = someone gives inward TO speaker/in-group; もらう = receive from someone (に/から). Also V-てあげる / V-てくれる / V-てもらう for favors.',
		examples: [
			{ jp: '友だちが わたしに 本を くれました。', meaning: 'My friend gave me a book. (inward → くれる)' },
			{ jp: '友だちに 本を もらいました。', meaning: 'I received a book from my friend.' }
		]
	},
	'relative-clauses': {
		id: 'relative-clauses',
		title: 'Relative Clauses & Noun Modification',
		jp: '連体修飾節',
		summary: 'Plain-form clauses directly precede the noun they modify with no "that/which". Inside a relative clause, topic は switches to subject が (e.g. 昨日 買った 本, 友だちが 作った 料理).',
		examples: [
			{ jp: '昨日 買った 本は おもしろかったです。', meaning: 'The book I bought yesterday was interesting.' },
			{ jp: '母が 作った 料理を 食べました。', meaning: 'I ate the food my mother made.' }
		]
	},
	'potential-volitional': {
		id: 'potential-volitional',
		title: 'Potential & Volitional Forms',
		jp: '可能形・意向形',
		summary: 'Godan potential shifts u→e+る (読む→読める) and takes が for the object; Ichidan uses られる (食べられる). Volitional (行こう / 食べよう) expresses "let’s" or intention (+ と思っている).',
		examples: [
			{ jp: '漢字が 読めるように なりました。', meaning: 'I became able to read kanji.' },
			{ jp: '来週 京都へ 行こうと 思っています。', meaning: 'I am thinking of going to Kyoto next week.' }
		]
	},
	'transitive-intransitive': {
		id: 'transitive-intransitive',
		title: 'Transitive vs. Intransitive Verb Pairs',
		jp: '自他動詞（開ける/開く・消す/消える）',
		summary: 'Transitive verbs take を for an intentional agent (ドアを開ける, 電気を消す); intransitive verbs take が for spontaneous change or resulting state (ドアが開く, 電気が消えている).',
		examples: [
			{ jp: 'ドアを 開けました vs ドアが 開きました。', meaning: 'I opened the door vs. The door opened.' },
			{ jp: '電気が 消えて いました。', meaning: 'The light was off (state).' }
		]
	},
	'n4-connectors-modality': {
		id: 'n4-connectors-modality',
		title: 'N4 Connectors & Modality',
		jp: 'のに・ので・はず・そうだ・ようだ',
		summary: 'のに = unexpected contrast ("even though"); ので = soft objective reason; はず = logical expectation ("should be"); V-stem/Adj-stem + そうだ = looks like (appearance); plain + そうだ = hearsay; ようだ = seems like.',
		examples: [
			{ jp: '雨だったのに、出かけました。', meaning: 'Even though it rained, I went out.' },
			{ jp: '雨が 降りそうなので、傘を 持って 行きます。', meaning: 'Since it looks like rain, I will bring an umbrella.' }
		]
	},
	'voice-potential-passive-causative': {
		id: 'voice-potential-passive-causative',
		title: 'Passive, Suffering Passive & Causative Voice',
		jp: '受身・使役（られる・させる）',
		summary: 'Passive (られる/あ-stem+れる) marks the doer with に and includes the Japanese suffering passive (雨に降られた, 足を踏まれた). Causative (させる/あ-stem+せる) means "make/let someone do".',
		examples: [
			{ jp: '帰りに 雨に 降られました。', meaning: 'I got caught in the rain on the way home.' },
			{ jp: '先生は 学生に 作文を 書かせました。', meaning: 'The teacher made the students write an essay.' }
		]
	},
	'conditionals-four': {
		id: 'conditionals-four',
		title: 'The Four Conditionals (と・ば・たら・なら)',
		jp: '条件形（と・ば・たら・なら）',
		summary: 'と = natural/automatic consequence (no volition in result); ば = hypothetical general condition; たら = one-time trigger / "once X happens"; なら = contextual "given that / if you mean X".',
		examples: [
			{ jp: '春に なると、桜が 咲きます。', meaning: 'When spring comes, cherry blossoms bloom.' },
			{ jp: '日本へ 行くなら、京都へ 行ったほうが いいです。', meaning: 'If you are going to Japan, you should go to Kyoto.' }
		]
	},
	'keigo-register': {
		id: 'keigo-register',
		title: 'Keigo: Honorific (尊敬語) & Humble (謙譲語)',
		jp: '敬語（尊敬語・謙譲語）',
		summary: 'Honorific elevates the listener/subject (いらっしゃる, 召し上がる, おっしゃる, ご覧になる, お〜になる). Humble lowers your own/in-group actions (参る, いただく, 申す, 伺う, 拝見する, お〜する).',
		examples: [
			{ jp: '先生は もう いらっしゃいましたか。', meaning: 'Has the teacher arrived yet? (Honorific)' },
			{ jp: '明日、わたしが そちらへ まいります。', meaning: 'I will come over there tomorrow. (Humble)' }
		]
	}
};

export const SYLLABUS_ASSESSMENTS: AssessmentDef[] = [
	// ── QUARTER 1 (UNITS 1–5): SOUND & SCRIPT FOUNDATION ──
	{
		id: 'quiz-1-hiragana',
		jlpt: 'N5',
		kind: 'quiz',
		quarter: 1,
		tierLabel: 'Q1 · Section Quiz',
		title: 'Section Quiz 1: Hiragana Mastery',
		jp: 'Q1 小テスト①',
		unlockAfterUnitOrder: 3,
		coveredUnitOrders: range(1, 3),
		questionCount: 15,
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		spiralRatio: 0.25,
		description: 'Graded section check on all 46 base hiragana, mora timing, consonant shifts (し/ち/つ), and look-alikes from Units 1–3.'
	},
	{
		id: 'quiz-2-kana-complete',
		jlpt: 'N5',
		kind: 'unit-test',
		quarter: 1,
		tierLabel: 'Q1 · Quarter Exam',
		title: 'Quarter 1 Exam: Complete Kana & Phonology',
		jp: 'Q1 単元試験',
		unlockAfterUnitOrder: 5,
		coveredUnitOrders: range(1, 5),
		questionCount: 18,
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		spiralRatio: 0.3,
		description: 'Quarter 1 cumulative exam covering all 150 kana (hiragana, dakuten, yōon glides, small っ, katakana & ー) plus repeat mistakes from Units 1–5.'
	},

	// ── QUARTER 2 (UNITS 6–7): KANA-FIRST SENTENCE CORE & FIRST VOCAB TOPICS ──
	{
		id: 'quiz-n5-u6-core',
		jlpt: 'N5',
		kind: 'quiz',
		quarter: 2,
		tierLabel: 'Q2 · Section Quiz',
		title: 'Section Quiz 2: Copula & Core N5 Vocab Topics',
		jp: 'Q2 小テスト②',
		unlockAfterUnitOrder: 6,
		coveredUnitOrders: [6],
		vocabPathUnits: [6],
		requiredConversationIds: ['conv-1-cafe-intro'],
		questionCount: 15,
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		spiralRatio: 0.25,
		description: 'Section check on Unit 6 copula (だ/です・じゃありません・でした・か) and Stage 6 Vocab Topic Units (Basics, Ko-So-A-Do, People & Family) with Q1 kana spiral review.'
	},
	{
		id: 'midterm-foundations',
		jlpt: 'N5',
		kind: 'midterm',
		quarter: 2,
		tierLabel: 'Q2 · Midterm Exam',
		title: 'N5 Midterm Exam: Quarters 1–2 Cumulative',
		jp: 'N5 中間試験',
		unlockAfterUnitOrder: 7,
		coveredUnitOrders: range(1, 7),
		vocabPathUnits: [6, 7],
		requiredConversationIds: ['conv-1-cafe-intro'],
		questionCount: 20,
		passPercent: 80,
		hasSocraticSection: true,
		socraticQuestionCount: 4,
		spiralRatio: 0.3,
		description: 'Half-course cumulative exam: 20 written & listening questions across Units 1–7 and Stage 6–7 Vocab Topic Units (Basics, Family, Food, Home, Objects), followed by a 4-question graded Socratic oral defense.'
	},

	// ── QUARTER 3 (UNITS 8–10): VERB ENGINE, て-FORM, ADJECTIVES & ACTIVE KANJI ──
	{
		id: 'quiz-3-kanji-verbs',
		jlpt: 'N5',
		kind: 'quiz',
		quarter: 3,
		tierLabel: 'Q3 · Section Quiz',
		title: 'Section Quiz 3: Numbers, Verbs, Places & Early Kanji',
		jp: 'Q3 小テスト③',
		unlockAfterUnitOrder: 9,
		coveredUnitOrders: [8, 9],
		vocabPathUnits: [8, 9],
		requiredConversationIds: ['conv-2-daily-plans'],
		questionCount: 18,
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		spiralRatio: 0.3,
		description: 'Section check on Units 8–9 grammar & kanji, Stage 8–9 Vocab Topic Units (Numbers, Calendar, Time, Nature, Weather, Town, Travel), verb conjugation, and spiral review from Q1–Q2.'
	},
	{
		id: 'q3-exam-verbs-te',
		jlpt: 'N5',
		kind: 'unit-test',
		quarter: 3,
		tierLabel: 'Q3 · Quarter Exam',
		title: 'Quarter 3 Exam: Verbs, て-Form, Adjectives & Kanji',
		jp: 'Q3 単元試験',
		unlockAfterUnitOrder: 10,
		coveredUnitOrders: range(8, 10),
		vocabPathUnits: [8, 9, 10],
		requiredConversationIds: ['conv-2-daily-plans', 'conv-3-station-favors'],
		questionCount: 22,
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		spiralRatio: 0.3,
		description: 'Quarter 3 cumulative exam across Units 8–10: Godan/Ichidan verbs, て-form, い/な adjectives, Stage 8–10 Vocab Topic Units (Colors, Clothes, Body, Adjectives), N5 kanji, listening, and Q1–Q2 retention spiral.'
	},

	// ── QUARTER 4 (UNITS 11–12): JLPT N5 SYNTHESIS & CERTIFICATION ──
	{
		id: 'unit-test-2-n5-grammar',
		jlpt: 'N5',
		kind: 'quiz',
		quarter: 4,
		tierLabel: 'Q4 · Section Quiz',
		title: 'Section Quiz 4: Connectors, Ability & Everyday Kanji',
		jp: 'Q4 小テスト④',
		unlockAfterUnitOrder: 11,
		coveredUnitOrders: [11],
		vocabPathUnits: [11],
		questionCount: 20,
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		spiralRatio: 0.3,
		description: 'Section check on Unit 11 connectors (から/けど/より/ことができる/まえに/あとで/たり), Stage 11 Vocab Topics (School, Work, Hobbies, Essential Verbs), reading comprehension, listening, and Q1–Q3 spiral review.'
	},
	{
		id: 'final-n5-mock',
		jlpt: 'N5',
		kind: 'final',
		quarter: 4,
		tierLabel: 'Q4 · Final Exam',
		title: 'JLPT N5 Mock Final Exam (Quarters 1–4)',
		jp: 'JLPT N5 模擬試験',
		unlockAfterUnitOrder: 12,
		coveredUnitOrders: range(1, 12),
		vocabPathUnits: range(6, 12),
		requiredConversationIds: N5_MANDATORY_CONVERSATIONS.map((c) => c.id),
		questionCount: 24,
		passPercent: 80,
		hasSocraticSection: true,
		socraticQuestionCount: 5,
		spiralRatio: 0.35,
		description: 'Full JLPT N5 simulation: 24 questions spanning all N5 Vocab Topic Units, all 92 N5 Kanji, Verb Conjugation, Reading Passages, and Audio-Only Listening, followed by a 5-question Socratic oral defense.'
	}
];

export const N4_ASSESSMENTS: AssessmentDef[] = [
	{
		id: 'quiz-n4-q1-perspective',
		jlpt: 'N4',
		kind: 'quiz',
		quarter: 1,
		tierLabel: 'N4 Q1 · Section Quiz',
		title: 'N4 Section Quiz 1: Perspective, Potential & Clauses',
		jp: 'N4 Q1 小テスト',
		unlockAfterUnitOrder: 12,
		coveredUnitOrders: range(1, 12),
		vocabPathUnits: [1, 2],
		kanjiGroups: ['nature-elements', 'people-body'],
		n4Phase: 1,
		n4GrammarIds: ['existence-giving', 'relative-clauses', 'potential-volitional'],
		requiredConversationIds: ['conv-n4-gifts'],
		questionCount: 18,
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		spiralRatio: 0.2,
		description: 'N4 Quarter 1 check on Ch. 1–2 Vocab Topics (Work, School, Time, Family, Social, Keigo), N4 Nature/People Kanji, giving/receiving (あげる/もらう/くれる), relative clauses, potential/volitional, and N5 retention spiral.'
	},
	{
		id: 'n4-midterm',
		jlpt: 'N4',
		kind: 'midterm',
		quarter: 2,
		tierLabel: 'N4 Q2 · Midterm Exam',
		title: 'N4 Midterm Exam: Quarters 1–2 (Ch. 1–4)',
		jp: 'N4 中間試験',
		unlockAfterUnitOrder: 12,
		coveredUnitOrders: range(1, 12),
		vocabPathUnits: [1, 2, 3, 4],
		kanjiGroups: ['nature-elements', 'people-body', 'actions', 'places-life'],
		n4Phase: 2,
		n4GrammarIds: ['existence-giving', 'relative-clauses', 'potential-volitional', 'transitive-intransitive', 'n4-connectors-modality'],
		requiredConversationIds: ['conv-n4-gifts', 'conv-n4-trouble'],
		questionCount: 20,
		passPercent: 80,
		hasSocraticSection: true,
		socraticQuestionCount: 4,
		spiralRatio: 0.25,
		description: 'Cumulative N4 Midterm covering Ch. 1–4 Vocab Topics, N4 Phase 1–2 Kanji, transitivity pairs (開ける/開く), modality (のに/ので/はず/そうだ), reading & listening, plus a 4-question N4 Socratic oral defense.'
	},
	{
		id: 'quiz-n4-q3-voice-keigo',
		jlpt: 'N4',
		kind: 'quiz',
		quarter: 3,
		tierLabel: 'N4 Q3 · Section Quiz',
		title: 'N4 Section Quiz 2: Voice, Conditionals & Keigo',
		jp: 'N4 Q3 小テスト',
		unlockAfterUnitOrder: 12,
		coveredUnitOrders: range(1, 12),
		vocabPathUnits: [5, 6],
		kanjiGroups: ['adjectives'],
		n4Phase: 3,
		n4GrammarIds: ['voice-potential-passive-causative', 'conditionals-four', 'keigo-register'],
		requiredConversationIds: ['conv-n4-formal'],
		questionCount: 18,
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		spiralRatio: 0.3,
		description: 'N4 Quarter 3 check on Ch. 5–6 Vocab Topics (Emotions, Motion, Communication, Adverbs, Connectors), N4 Adjectives Kanji, passive/causative, 4 conditionals, keigo, and Q1–Q2 spiral review.'
	},
	{
		id: 'final-n4-mock',
		jlpt: 'N4',
		kind: 'final',
		quarter: 3,
		tierLabel: 'N4 Q3 · Final Exam',
		title: 'JLPT N4 Mock Final Exam (Full N4)',
		jp: 'JLPT N4 模擬試験',
		unlockAfterUnitOrder: 12,
		coveredUnitOrders: range(1, 12),
		vocabPathUnits: range(1, 6),
		kanjiGroups: ['nature-elements', 'people-body', 'actions', 'places-life', 'adjectives'],
		n4Phase: 3,
		n4GrammarIds: [
			'existence-giving', 'relative-clauses', 'potential-volitional',
			'transitive-intransitive', 'n4-connectors-modality',
			'voice-potential-passive-causative', 'conditionals-four', 'keigo-register'
		],
		requiredConversationIds: N4_MANDATORY_CONVERSATIONS.map((c) => c.id),
		questionCount: 24,
		passPercent: 80,
		hasSocraticSection: true,
		socraticQuestionCount: 5,
		spiralRatio: 0.3,
		description: 'Full JLPT N4 simulation across all 6 N4 Vocab Chapters, all N4 Kanji, every N4 grammar pattern, reading passages, audio listening, and a 5-question Socratic oral defense.'
	}
];

export const ALL_ASSESSMENTS: AssessmentDef[] = [...SYLLABUS_ASSESSMENTS, ...N4_ASSESSMENTS];

// ── DYNAMIC POST-LESSON QUIZLET BUILDERS ──

export function buildVocabTopicQuizlet(topicId: string): AssessmentDef | null {
	const topic = [...n5TopicUnits, ...n4TopicUnits].find((t) => t.id === topicId);
	if (!topic) return null;
	const jlpt = topic.level === 'n4' ? 'N4' : 'N5';
	return {
		id: `quizlet:vocab:${topic.id}`,
		jlpt,
		kind: 'quizlet',
		quarter: 0,
		tierLabel: `${jlpt} Vocab Quizlet`,
		title: `Quizlet: ${topic.title}`,
		jp: topic.jp,
		unlockAfterUnitOrder: topic.level === 'n4' ? 12 : topic.pathUnit,
		coveredUnitOrders: topic.level === 'n4' ? range(1, 12) : [topic.pathUnit],
		vocabPathUnits: [topic.pathUnit],
		questionCount: Math.min(10, Math.max(6, topic.words.length)),
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		spiralRatio: 0.2,
		description: `Fast no-hints graded check on "${topic.title}" (${topic.words.length} words) + 20% spiral retention from earlier ${jlpt} topics & repeat misses.`,
		quizletSource: { kind: 'vocab-topic', topicId: topic.id }
	};
}

export function buildKanjiGroupQuizlet(jlpt: 'N5' | 'N4', group: KanjiItem['group']): AssessmentDef | null {
	const meta = KANJI_GROUPS.find((g) => g.id === group);
	const subset = KANJI_LIST.filter((k) => k.jlpt === jlpt && k.group === group);
	if (!meta || !subset.length) return null;
	return {
		id: `quizlet:kanji:${jlpt}:${group}`,
		jlpt,
		kind: 'quizlet',
		quarter: 0,
		tierLabel: `${jlpt} Kanji Quizlet`,
		title: `Quizlet: ${jlpt} Kanji — ${meta.label}`,
		jp: meta.jp,
		unlockAfterUnitOrder: jlpt === 'N4' ? 12 : 8,
		coveredUnitOrders: jlpt === 'N4' ? range(1, 12) : range(8, 12),
		kanjiGroups: [group],
		questionCount: Math.min(10, Math.max(6, subset.length)),
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		spiralRatio: 0.2,
		description: `Graded check on ${subset.length} ${jlpt} kanji in "${meta.label}" (meanings + compound readings) plus 20% spiral review from earlier kanji.`,
		quizletSource: { kind: 'kanji-group', jlpt, group }
	};
}

export function buildUnitQuizlet(unitOrder: number): AssessmentDef | null {
	const unit = FLUENCY_PATH.find((u) => u.order === unitOrder);
	if (!unit) return null;
	return {
		id: `quizlet:unit:${unit.order}`,
		jlpt: 'N5',
		kind: 'quizlet',
		quarter: unit.order <= 5 ? 1 : unit.order <= 7 ? 2 : unit.order <= 10 ? 3 : 4,
		tierLabel: `Unit ${unit.order} Quizlet`,
		title: `Quizlet: Unit ${unit.order} — ${unit.title}`,
		jp: unit.jp,
		unlockAfterUnitOrder: unit.order,
		coveredUnitOrders: [unit.order],
		vocabPathUnits: unit.order >= 6 ? [unit.order] : undefined,
		questionCount: 10,
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		spiralRatio: 0.2,
		description: `Quick graded post-unit check on Unit ${unit.order} (${unit.title}) with 20% spiral review from earlier units and repeat mistakes.`,
		quizletSource: { kind: 'path-unit', unitOrder: unit.order }
	};
}

export function buildVerbQuizlet(jlpt: 'N5' | 'N4'): AssessmentDef {
	return {
		id: `quizlet:verbs:${jlpt}`,
		jlpt,
		kind: 'quizlet',
		quarter: 0,
		tierLabel: `${jlpt} Verb Quizlet`,
		title: `Quizlet: ${jlpt} Verb Conjugation & Classes`,
		jp: jlpt === 'N4' ? 'N4 動詞活用チェック' : 'N5 動詞活用チェック',
		unlockAfterUnitOrder: jlpt === 'N4' ? 12 : 9,
		coveredUnitOrders: jlpt === 'N4' ? range(1, 12) : [9, 10],
		questionCount: 10,
		passPercent: 85,
		hasSocraticSection: false,
		socraticQuestionCount: 0,
		spiralRatio: 0.2,
		description: jlpt === 'N4'
			? 'No-hints conjugation check on N4/N5 verbs: potential, volitional, て-form, plain negative/past, and sneaky Godan traps.'
			: 'No-hints conjugation check on N5 verbs: Godan vs. Ichidan classification, ます/ました, plain negative/past, て-form, and 〜たい.',
		quizletSource: { kind: 'verbs', jlpt }
	};
}

export function getAssessmentById(id: string): AssessmentDef {
	const found = ALL_ASSESSMENTS.find((a) => a.id === id);
	if (found) return found;
	if (id.startsWith('quizlet:vocab:')) {
		const built = buildVocabTopicQuizlet(id.slice('quizlet:vocab:'.length));
		if (built) return built;
	} else if (id.startsWith('quizlet:kanji:')) {
		const [, , jlptRaw, groupRaw] = id.split(':');
		if ((jlptRaw === 'N5' || jlptRaw === 'N4') && groupRaw) {
			const built = buildKanjiGroupQuizlet(jlptRaw, groupRaw as KanjiItem['group']);
			if (built) return built;
		}
	} else if (id.startsWith('quizlet:unit:')) {
		const order = Number(id.slice('quizlet:unit:'.length));
		const built = buildUnitQuizlet(order);
		if (built) return built;
	} else if (id === 'quizlet:verbs:N5' || id === 'quizlet:verbs:N4') {
		return buildVerbQuizlet(id.endsWith('N4') ? 'N4' : 'N5');
	}
	return SYLLABUS_ASSESSMENTS[0];
}

export const isKnownAssessmentId = (id: string): boolean =>
	ALL_ASSESSMENTS.some((a) => a.id === id) ||
	(id.startsWith('quizlet:vocab:') && Boolean(buildVocabTopicQuizlet(id.slice('quizlet:vocab:'.length)))) ||
	(id.startsWith('quizlet:kanji:') && (() => {
		const [, , j, g] = id.split(':');
		return (j === 'N5' || j === 'N4') && Boolean(buildKanjiGroupQuizlet(j, g as KanjiItem['group']));
	})()) ||
	(id.startsWith('quizlet:unit:') && Boolean(buildUnitQuizlet(Number(id.slice('quizlet:unit:'.length))))) ||
	id === 'quizlet:verbs:N5' ||
	id === 'quizlet:verbs:N4';

// ── QUESTION BANKS (LISTENING, READING, N4 GRAMMAR) ──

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
	mkRead('read-1', 10, 'ともだちは にほんじんです。まいあさ ろくじに おきて、パンと コーヒーを たべます。それから でんしゃで かいしゃへ いきます。', 'What does the speaker’s friend do right after waking up at 6:00?', 'ともだちは まいあさ ろくじに おきて、パンと コーヒーを たべます。', 'Has bread and coffee', ['Takes the train to school', 'Reads a book at the library', 'Drinks tea and eats rice']),
	mkRead('read-2', 11, 'きのう あめが ふりましたから、こうえんへ いきませんでした。いえで にほんごの ほんを よみました。', 'Why did the speaker NOT go to the park yesterday?', 'きのう あめが ふりましたから、こうえんへ いきませんでした。', 'Because it rained', ['Because they had work', 'Because it was too hot', 'Because they went to school']),
	mkRead('read-3', 10, 'みせの りんごは おおきくて やすいです。ひゃくえんです。コーヒーは すこし たかいけど、りんごは やすいです。', 'What is true about the apples at the shop?', 'みせの りんごは おおきくて やすいです。ひゃくえんです。', 'They are big, cheap, and 100 yen', ['They are small and expensive', 'They cost 200 yen', 'They are more expensive than coffee']),
	mkRead('read-4', 11, 'ねる まえに、いつも おんがくを ききます。おんがくを きいた あとで、でんきを けして ねます。', 'What is the correct order of actions?', 'ねる まえに、いつも おんがくを ききます。おんがくを きいた あとで、でんきを けして ねます。', 'Listen to music → turn off the light → sleep', ['Turn off the light → listen to music → sleep', 'Sleep → listen to music → turn off the light', 'Study → turn off the light → listen to music'])
];

interface N4TaggedQuestion extends ExamQuestion { n4Phase: 1 | 2 | 3; }

const N4_LISTENING: N4TaggedQuestion[] = [
	{ ...mkListen('n4-listen-2', 'What happened with the book?', 'ともだちが わたしに この ほんを くれました。', 'A friend gave this book to the speaker', ['The speaker gave this book to a friend', 'The speaker lost the friend’s book', 'The speaker bought the book at a station']), n4Phase: 1 },
	{ ...mkListen('n4-listen-5', 'What can the speaker do now?', 'すこしずつ かんじが よめるように なりました。', 'Can read kanji little by little now', ['Forgot how to read kanji', 'Stopped studying kanji', 'Can only speak English']), n4Phase: 1 },
	{ ...mkListen('n4-listen-1', 'Why did the speaker bring an umbrella?', 'あめが ふりそうなので、かさを もって いきます。', 'Because it looks like it will rain', ['Because it rained yesterday', 'Because they lost their umbrella', 'Because it is very sunny']), n4Phase: 2 },
	{ ...mkListen('n4-listen-3', 'What is the speaker’s advice about Kyoto?', 'にほんへ いくなら、きょうとへ いった ほうが いいですよ。', 'If going to Japan, you should visit Kyoto', ['Kyoto is too far from Japan', 'They went to Kyoto last week', 'Do not go to Kyoto in spring']), n4Phase: 3 },
	{ ...mkListen('n4-listen-4', 'What happened on the way home?', 'かえりに あめに ふられて、たいへんでした。', 'Got caught in the rain on the way home', ['Enjoyed walking in the sunshine', 'Missed the last train to work', 'Bought an umbrella at the station']), n4Phase: 3 }
];

const N4_GRAMMAR_QS: N4TaggedQuestion[] = [
	{ n4Phase: 1, id: 'n4-g-kureru', kind: 'choice', category: 'grammar', prompt: 'My friend gave ME a present: 「友だちが わたしに プレゼントを (　)」', answer: 'くれました', acceptedAnswers: ['くれました'], audioText: 'ともだちが わたしに プレゼントを くれました', distractors: ['あげました', 'もらいました', 'さしあげました'] },
	{ n4Phase: 1, id: 'n4-g-rel', kind: 'choice', category: 'grammar', prompt: 'Translate 「昨日 買った 本」:', answer: 'The book I bought yesterday', acceptedAnswers: ['The book I bought yesterday'], audioText: 'きのう かった ほん', distractors: ['I bought a book tomorrow', 'The store where books are sold', 'The book that I will write'] },
	{ n4Phase: 1, id: 'n4-g-pot', kind: 'choice', category: 'grammar', prompt: 'Choose the correct potential sentence ("I can read Japanese kanji"):', answer: '漢字が 読めます', acceptedAnswers: ['漢字が 読めます'], audioText: 'かんじが よめます', distractors: ['漢字を 読まれます', '漢字が 読まめます', '漢字を 読もうです'] },
	{ n4Phase: 1, id: 'n4-g-vol', kind: 'choice', category: 'grammar', prompt: 'Express intention ("I am thinking of going to Kyoto"): 「京都へ (　) 思っています」', answer: '行こうと', acceptedAnswers: ['行こうと'], audioText: 'きょうとへ いこうと おもっています', distractors: ['行くのに', '行けて', '行ったはず'] },
	{ n4Phase: 2, id: 'n4-g-trans', kind: 'choice', category: 'grammar', prompt: 'Choose the intransitive sentence ("The door opened by itself"):', answer: 'ドアが 開きました', acceptedAnswers: ['ドアが 開きました'], audioText: 'ドアが あきました', distractors: ['ドアを 開けました', 'ドアが 開けました', 'ドアを 開きました'] },
	{ n4Phase: 2, id: 'n4-g-noni', kind: 'choice', category: 'grammar', prompt: 'Choose the connector for unexpected contrast ("Even though it rained, I went out"):', answer: '雨だったのに、出かけました', acceptedAnswers: ['雨だったのに、出かけました'], audioText: 'あめだったのに、でかけました', distractors: ['雨だったので、出かけました', '雨だから、出かけました', '雨なら、出かけました'] },
	{ n4Phase: 2, id: 'n4-g-hazu', kind: 'choice', category: 'grammar', prompt: 'Logical expectation ("He studied hard, so he should pass"): 「よく 勉強したから、合格できる (　)」', answer: 'はずです', acceptedAnswers: ['はずです'], audioText: 'よく べんきょうしたから、ごうかくできる はずです', distractors: ['のにです', 'ながらです', 'ばかりです'] },
	{ n4Phase: 3, id: 'n4-g-cond', kind: 'choice', category: 'grammar', prompt: 'Natural law ("When spring comes, cherry blossoms bloom") — best conditional:', answer: '春になると、桜が 咲きます', acceptedAnswers: ['春になると、桜が 咲きます'], audioText: 'はるになると、さくらが さきます', distractors: ['春になら、桜が 咲きます', '春になるのに、桜が 咲きます', '春になるはず、桜が 咲きます'] },
	{ n4Phase: 3, id: 'n4-g-passive', kind: 'choice', category: 'grammar', prompt: 'What nuance does 「雨に 降られました」 express?', answer: 'Suffering passive — I was adversely caught in the rain', acceptedAnswers: ['Suffering passive — I was adversely caught in the rain'], audioText: 'あめに ふられました', distractors: ['Potential — I can make it rain', 'Causative — I made someone walk in the rain', 'Keigo — The teacher watched the rain'] },
	{ n4Phase: 3, id: 'n4-g-keigo', kind: 'choice', category: 'grammar', prompt: 'Polite honorific (尊敬語) for "The teacher came": 「先生は (　)」', answer: 'いらっしゃいました', acceptedAnswers: ['いらっしゃいました'], audioText: 'せんせいは いらっしゃいました', distractors: ['まいりました', 'いただきました', 'おりました'] },
	{ n4Phase: 3, id: 'n4-g-humble', kind: 'choice', category: 'grammar', prompt: 'Humble keigo (謙譲語) for "I will visit your office tomorrow": 「明日 そちらへ (　)」', answer: 'まいります', acceptedAnswers: ['まいります'], audioText: 'あした そちらへ まいります', distractors: ['いらっしゃいます', '召し上がります', 'おっしゃいます'] }
];

const N4_READING: (N4TaggedQuestion & { minUnitOrder: number })[] = [
	{ ...mkRead('n4-read-1', 12, '先週、友だちが 日本の 映画の チケットを くれました。日本語は まだ むずかしいけど、字幕が なくても だいたい 分かるように なりました。', 'How well did the speaker understand the movie?', 'にほんごは まだ むずかしいけど、だいたい わかるように なりました。', 'Understood most of it even without subtitles', ['Could not understand any Japanese', 'Watched it with English subtitles only', 'Gave the ticket away to a friend']), n4Phase: 1 },
	{ ...mkRead('n4-read-2', 12, 'あした 大切な 試験が あるので、今夜は はやく 寝る つもりです。ちゃんと 復習したから、きっと 合格できる はずです。', 'Why is the speaker going to bed early tonight?', 'あした たいせつな しけんが あるので、こんやは はやく ねる つもりです。', 'Because they have an important exam tomorrow', ['Because they are feeling sick', 'Because they forgot to study', 'Because their train leaves at midnight']), n4Phase: 2 },
	{ ...mkRead('n4-read-3', 12, '田中先生は いつも 親切に 教えて くださいます。きのう 質問しに 研究室へ うかがったら、分かりやすく 説明して くださいました。', 'What did the speaker do yesterday?', 'きのう しつもんしに けんきゅうしつへ うかがったら、わかりやすく せつめいして くださいました。', 'Visited Professor Tanaka’s office to ask a question', ['Invited Professor Tanaka to dinner', 'Missed Professor Tanaka’s lecture', 'Cancelled a meeting with Professor Tanaka']), n4Phase: 3 }
];

// ── GRADING & TRANSCRIPT PERSISTENCE ──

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
		attempts: [attempt, ...state.attempts].slice(0, 120),
		bestByAssessment: { ...state.bestByAssessment, [attempt.assessmentId]: nextBest }
	};
	writeLocalJson(TRANSCRIPT_KEY, next);
	if (typeof localStorage !== 'undefined') notifyStoreChanged('transcript', next);
	return next;
}

// ── UNLOCKING, RETENTION FRESHNESS & READINESS ──

function vocabChaptersPct(level: 'n5' | 'n4', chapters: number[], mastery: MasteryMap): number {
	const words = chapters.flatMap((ch) => (level === 'n4' ? getN4VocabForChapter(ch) : getN5VocabForPathUnit(ch)));
	if (!words.length) return 100;
	const known = words.filter((w) => getRecord(mastery, `vocab:${w.id}`).status === 'known').length;
	return Math.round((known / words.length) * 100);
}

export const isAssessmentUnlocked = (
	def: AssessmentDef,
	progress: PathProgress,
	transcript?: TranscriptState,
	ctx?: UnlockContext
): boolean => {
	if (def.kind === 'quizlet') return true;
	if (def.jlpt === 'N4') {
		const n5UnitsDone = FLUENCY_PATH.every((u) => (progress.unitMastery[u.id] ?? 0) >= 4);
		const n5FinalPassed = !transcript || Boolean(transcript.bestByAssessment['final-n5-mock']?.passed);
		const n5ConvsDone = !ctx?.conversations || N5_MANDATORY_CONVERSATIONS.every((c) => Boolean(ctx.conversations!.completed[c.id]));
		if (!n5UnitsDone || !n5FinalPassed || !n5ConvsDone) return false;

		if (def.id === 'quiz-n4-q1-perspective') {
			if (!ctx?.mastery && !ctx?.socratic) return true;
			const ch12Pct = ctx.mastery ? vocabChaptersPct('n4', [1, 2], ctx.mastery) : 0;
			const q1Grammar = (ctx.socratic?.levels['existence-giving'] ?? 0) >= 4 || (ctx.socratic?.levels['relative-clauses'] ?? 0) >= 4;
			return ch12Pct >= 50 || q1Grammar;
		}
		if (def.id === 'n4-midterm') {
			const q1Passed = Boolean(transcript?.bestByAssessment['quiz-n4-q1-perspective']?.passed);
			if (!ctx?.mastery && !ctx?.socratic) return q1Passed;
			const ch34Pct = ctx.mastery ? vocabChaptersPct('n4', [3, 4], ctx.mastery) : 0;
			const q2Grammar = (ctx.socratic?.levels['transitive-intransitive'] ?? 0) >= 4 || (ctx.socratic?.levels['n4-connectors-modality'] ?? 0) >= 4;
			return q1Passed && (ch34Pct >= 50 || q2Grammar);
		}
		if (def.id === 'quiz-n4-q3-voice-keigo') {
			const midPassed = Boolean(transcript?.bestByAssessment['n4-midterm']?.passed);
			if (!ctx?.mastery && !ctx?.socratic) return midPassed;
			const ch56Pct = ctx.mastery ? vocabChaptersPct('n4', [5, 6], ctx.mastery) : 0;
			const q3Grammar = (ctx.socratic?.levels['conditionals-four'] ?? 0) >= 4 || (ctx.socratic?.levels['keigo-register'] ?? 0) >= 4;
			return midPassed && (ch56Pct >= 50 || q3Grammar);
		}
		if (def.id === 'final-n4-mock') {
			return Boolean(transcript?.bestByAssessment['n4-midterm']?.passed) && Boolean(transcript?.bestByAssessment['quiz-n4-q3-voice-keigo']?.passed);
		}
		return true;
	}
	return FLUENCY_PATH.filter((u) => u.order <= def.unlockAfterUnitOrder).every((u) => (progress.unitMastery[u.id] ?? 0) >= 4);
};

export const getNextDueAssessment = (
	progress: PathProgress,
	transcript: TranscriptState,
	ctx?: UnlockContext
): AssessmentDef | null =>
	SYLLABUS_ASSESSMENTS.find((d) => isAssessmentUnlocked(d, progress, transcript, ctx) && !transcript.bestByAssessment[d.id]?.passed)
	?? N4_ASSESSMENTS.find((d) => isAssessmentUnlocked(d, progress, transcript, ctx) && !transcript.bestByAssessment[d.id]?.passed)
	?? null;

export function getRetentionCheckStatus(
	def: AssessmentDef,
	transcript: TranscriptState,
	mistakeLog?: Record<string, MistakeEntry>
): RetentionCheckStatus {
	const best = transcript.bestByAssessment[def.id];
	if (!best?.passed) return { due: false, daysSince: 0, reason: '' };
	const daysSince = Math.floor((Date.now() - best.date) / 86_400_000);
	const staleDays = def.kind === 'quizlet' ? 10 : def.kind === 'midterm' || def.kind === 'final' ? 21 : 14;
	if (daysSince >= staleDays) {
		return { due: true, daysSince, reason: `Last passed ${daysSince}d ago — take a retention check to lock it into long-term memory.` };
	}
	if (mistakeLog && def.kind !== 'quizlet') {
		const chronic = getSortedMistakes(mistakeLog).filter((m) => m.missCount >= 3).length;
		if (chronic >= 5 && daysSince >= 7) {
			return { due: true, daysSince, reason: `${chronic} chronic mistakes logged since passing — refresh recommended.` };
		}
	}
	return { due: false, daysSince, reason: '' };
}

export function getAssessmentProgress(
	def: AssessmentDef,
	progress: PathProgress,
	transcript: TranscriptState,
	ctx?: UnlockContext
): AssessmentProgressSummary {
	const mastery = ctx?.mastery ?? {};
	const socratic = ctx?.socratic;
	const conversations = ctx?.conversations;
	const unlocked = isAssessmentUnlocked(def, progress, transcript, ctx);
	const unlockedKanji = getUnlockedKanjiSet(progress, mastery);
	const requirements: AssessmentRequirement[] = [];

	// ── QUIZLETS ──
	if (def.kind === 'quizlet' && def.quizletSource) {
		const src = def.quizletSource;
		if (src.kind === 'vocab-topic') {
			const topic = [...n5TopicUnits, ...n4TopicUnits].find((t) => t.id === src.topicId);
			if (topic) {
				const total = topic.words.length;
				const done = topic.words.filter((w) => getRecord(mastery, `vocab:${w.id}`).status === 'known').length;
				const pct = pctOf(done, total);
				requirements.push({
					id: `req-topic:${topic.id}`,
					label: `Vocab Topic: ${topic.title}`,
					detail: done >= total ? 'All words mastered' : `${total - done} word${total - done === 1 ? '' : 's'} left to master`,
					done, total, pct, met: pct >= 80, requiredForUnlock: false,
					href: `/vocab?topic=${encodeURIComponent(topic.id)}`,
					actionLabel: 'Study Topic →'
				});
			}
		} else if (src.kind === 'kanji-group') {
			const subset = KANJI_LIST.filter((k) => k.jlpt === src.jlpt && k.group === src.group);
			const total = subset.length;
			const done = subset.filter((k) => unlockedKanji.has(k.char) || (mastery[`kanji:${k.char}`]?.repetitions ?? 0) >= 1).length;
			const pct = pctOf(done, total);
			requirements.push({
				id: `req-kanji:${src.jlpt}:${src.group}`,
				label: `${src.jlpt} Kanji Group`,
				detail: done >= total ? 'All kanji practiced' : `${total - done} kanji left in Script Lab`,
				done, total, pct, met: pct >= 80, requiredForUnlock: false,
				href: `/script?tab=kanji&jlpt=${src.jlpt}&group=${src.group}`,
				actionLabel: 'Kanji Lab →'
			});
		} else if (src.kind === 'path-unit') {
			const unit = FLUENCY_PATH.find((u) => u.order === src.unitOrder);
			if (unit) {
				const lvl = progress.unitMastery[unit.id] ?? 0;
				const pct = pctOf(lvl, 4);
				requirements.push({
					id: `req-unit:${unit.order}`,
					label: `Unit ${unit.order}: ${unit.title}`,
					detail: lvl >= 4 ? `Mastered (${lvl}/5)` : `Mastery ${lvl}/4 needed`,
					done: Math.min(4, lvl), total: 4, pct, met: lvl >= 4, requiredForUnlock: false,
					href: `/?unit=${unit.order}`,
					actionLabel: `Study U${unit.order} →`
				});
			}
		} else if (src.kind === 'verbs') {
			const pool = src.jlpt === 'N4' ? VERB_LIST : VERB_LIST.filter((v) => v.jlpt === 'N5');
			const deck = readLocalJson<Record<string, { repetitions?: number }>>('srs:verbs:conjugation') ?? {};
			const practiced = pool.filter((v) => Object.keys(deck).some((k) => k.startsWith(`${v.id}:`) && (deck[k]?.repetitions ?? 0) >= 1)).length;
			const pct = pctOf(practiced, pool.length);
			requirements.push({
				id: `req-verbs:${src.jlpt}`,
				label: `${src.jlpt} Verbs Practiced`,
				detail: `${practiced}/${pool.length} verbs drilled in Verb Lab`,
				done: practiced, total: pool.length, pct, met: pct >= 60, requiredForUnlock: false,
				href: '/verbs',
				actionLabel: 'Verb Lab →'
			});
		}
		const overallPct = requirements.length
			? Math.round(requirements.reduce((s, r) => s + r.pct, 0) / requirements.length)
			: 100;
		return {
			overallPct,
			metCount: requirements.filter((r) => r.met).length,
			totalCount: requirements.length,
			unlocked,
			requirements
		};
	}

	// ── N5 SECTION QUIZZES, QUARTER EXAMS, MIDTERM & FINAL ──
	if (def.jlpt === 'N5') {
		const reqUnits = FLUENCY_PATH.filter((u) => u.order <= def.unlockAfterUnitOrder);
		const doneUnits = reqUnits.filter((u) => (progress.unitMastery[u.id] ?? 0) >= 4);
		const remainingUnits = reqUnits.filter((u) => (progress.unitMastery[u.id] ?? 0) < 4);
		const nextUnit = remainingUnits[0] ?? reqUnits[reqUnits.length - 1];
		const remainingNames = remainingUnits.slice(0, 3).map((u) => `U${u.order} (${u.title.split(':')[0].slice(0, 22)})`);
		requirements.push({
			id: 'req-n5-units',
			label: `Fluency Path Lessons (Units 1–${def.unlockAfterUnitOrder})`,
			detail: remainingUnits.length === 0
				? `All ${reqUnits.length} required units mastered ✓`
				: `Remaining: ${remainingNames.join(', ')}${remainingUnits.length > 3 ? ` +${remainingUnits.length - 3} more` : ''}`,
			done: doneUnits.length,
			total: reqUnits.length,
			pct: pctOf(doneUnits.length, reqUnits.length),
			met: remainingUnits.length === 0,
			requiredForUnlock: true,
			href: `/?unit=${nextUnit.order}`,
			actionLabel: remainingUnits.length ? `Study U${nextUnit.order} →` : 'Review Path'
		});

		if (def.vocabPathUnits?.length) {
			const words = def.vocabPathUnits.flatMap((u) => getN5VocabForPathUnit(u));
			const known = words.filter((w) => getRecord(mastery, `vocab:${w.id}`).status === 'known').length;
			const target = Math.ceil(words.length * 0.8);
			const firstIncompleteStage = def.vocabPathUnits.find((u) => {
				const list = getN5VocabForPathUnit(u);
				const k = list.filter((w) => getRecord(mastery, `vocab:${w.id}`).status === 'known').length;
				return k < Math.ceil(list.length * 0.8);
			}) ?? def.vocabPathUnits[0];
			const topicTitles = n5TopicUnits.filter((t) => def.vocabPathUnits!.includes(t.pathUnit)).map((t) => t.title);
			requirements.push({
				id: 'req-n5-vocab',
				label: `N5 Vocab Topics (Stage ${def.vocabPathUnits.length > 1 ? `${def.vocabPathUnits[0]}–${def.vocabPathUnits[def.vocabPathUnits.length - 1]}` : def.vocabPathUnits[0]})`,
				detail: known >= target
					? `${known}/${words.length} words mastered (80%+ target met ✓)`
					: `${known}/${words.length} words (${Math.max(0, target - known)} more for 80% target · ${topicTitles.length} topics)`,
				done: known,
				total: words.length,
				pct: pctOf(known, words.length),
				met: known >= target,
				requiredForUnlock: false,
				href: `/vocab?pathUnit=${firstIncompleteStage}`,
				actionLabel: `Study Stage ${firstIncompleteStage} Vocab →`
			});
		}

		if (def.unlockAfterUnitOrder >= 8) {
			const coveredKanji = FLUENCY_PATH
				.filter((u) => def.coveredUnitOrders.includes(u.order))
				.flatMap((u) => u.items.filter((i) => i.category === 'kanji'));
			if (coveredKanji.length) {
				const knownK = coveredKanji.filter((k) => unlockedKanji.has(k.prompt)).length;
				requirements.push({
					id: 'req-n5-kanji',
					label: `Covered N5 Kanji (${coveredKanji.length} chars)`,
					detail: knownK >= coveredKanji.length ? 'All covered kanji unlocked ✓' : `${coveredKanji.length - knownK} kanji left to unlock`,
					done: knownK,
					total: coveredKanji.length,
					pct: pctOf(knownK, coveredKanji.length),
					met: knownK >= Math.ceil(coveredKanji.length * 0.8),
					requiredForUnlock: false,
					href: '/script?tab=kanji&jlpt=N5',
					actionLabel: 'Kanji Lab →'
				});
			}
		}

		if (def.requiredConversationIds?.length) {
			const convs = N5_MANDATORY_CONVERSATIONS.filter((c) => def.requiredConversationIds!.includes(c.id));
			const doneC = convs.filter((c) => Boolean(conversations?.completed[c.id]));
			const nextC = convs.find((c) => !conversations?.completed[c.id]) ?? convs[0];
			requirements.push({
				id: 'req-n5-convs',
				label: `Mandatory Japanese Conversations`,
				detail: doneC.length >= convs.length
					? `All ${convs.length} conversation${convs.length === 1 ? '' : 's'} completed ✓`
					: `Next: "${nextC.title}" with ${nextC.partnerName}`,
				done: doneC.length,
				total: convs.length,
				pct: pctOf(doneC.length, convs.length),
				met: doneC.length >= convs.length,
				requiredForUnlock: false,
				href: `/tutor?conv=${nextC.id}`,
				actionLabel: 'Start Chat →'
			});
		}
	} else {
		// ── N4 SECTION QUIZZES, MIDTERM & FINAL ──
		const n5UnitsDone = FLUENCY_PATH.filter((u) => (progress.unitMastery[u.id] ?? 0) >= 4).length;
		const n5FinalPassed = Boolean(transcript.bestByAssessment['final-n5-mock']?.passed);
		const n5ConvsDone = N5_MANDATORY_CONVERSATIONS.filter((c) => Boolean(conversations?.completed[c.id])).length;
		const n5GateTotal = FLUENCY_PATH.length + 1 + N5_MANDATORY_CONVERSATIONS.length;
		const n5GateDone = n5UnitsDone + (n5FinalPassed ? 1 : 0) + n5ConvsDone;
		const n5GateMet = n5UnitsDone >= FLUENCY_PATH.length && n5FinalPassed && n5ConvsDone >= N5_MANDATORY_CONVERSATIONS.length;

		requirements.push({
			id: 'req-n4-n5gate',
			label: 'Prerequisite: Complete JLPT N5 Track',
			detail: n5GateMet
				? 'All 12 N5 units, 4 chats & N5 Mock Final passed ✓'
				: `Units ${n5UnitsDone}/${FLUENCY_PATH.length} · Chats ${n5ConvsDone}/${N5_MANDATORY_CONVERSATIONS.length} · N5 Final ${n5FinalPassed ? '✓' : 'Pending'}`,
			done: n5GateDone,
			total: n5GateTotal,
			pct: pctOf(n5GateDone, n5GateTotal),
			met: n5GateMet,
			requiredForUnlock: true,
			href: n5UnitsDone < FLUENCY_PATH.length ? '/' : !n5FinalPassed ? '/exam?id=final-n5-mock' : '/tutor',
			actionLabel: !n5FinalPassed && n5UnitsDone >= FLUENCY_PATH.length ? 'Take N5 Final →' : 'Finish N5 →'
		});

		if (def.id === 'n4-midterm') {
			const prevPassed = Boolean(transcript.bestByAssessment['quiz-n4-q1-perspective']?.passed);
			requirements.push({
				id: 'req-n4-prev-q1',
				label: 'Pass N4 Section Quiz 1',
				detail: prevPassed ? 'Passed ✓' : 'Required before N4 Midterm unlocks',
				done: prevPassed ? 1 : 0, total: 1, pct: prevPassed ? 100 : 0, met: prevPassed,
				requiredForUnlock: true, href: '/exam?id=quiz-n4-q1-perspective', actionLabel: 'Take Q1 Quiz →'
			});
		} else if (def.id === 'quiz-n4-q3-voice-keigo') {
			const prevPassed = Boolean(transcript.bestByAssessment['n4-midterm']?.passed);
			requirements.push({
				id: 'req-n4-prev-mid',
				label: 'Pass N4 Midterm Exam',
				detail: prevPassed ? 'Passed ✓' : 'Required before N4 Q3 Quiz unlocks',
				done: prevPassed ? 1 : 0, total: 1, pct: prevPassed ? 100 : 0, met: prevPassed,
				requiredForUnlock: true, href: '/exam?id=n4-midterm', actionLabel: 'Take Midterm →'
			});
		} else if (def.id === 'final-n4-mock') {
			const midPassed = Boolean(transcript.bestByAssessment['n4-midterm']?.passed);
			const q3Passed = Boolean(transcript.bestByAssessment['quiz-n4-q3-voice-keigo']?.passed);
			const doneP = (midPassed ? 1 : 0) + (q3Passed ? 1 : 0);
			requirements.push({
				id: 'req-n4-prev-all',
				label: 'Pass N4 Midterm & N4 Q3 Quiz',
				detail: doneP === 2 ? 'Both passed ✓' : !midPassed ? 'Pass N4 Midterm first' : 'Pass N4 Section Quiz 2 next',
				done: doneP, total: 2, pct: pctOf(doneP, 2), met: doneP === 2,
				requiredForUnlock: true,
				href: !midPassed ? '/exam?id=n4-midterm' : '/exam?id=quiz-n4-q3-voice-keigo',
				actionLabel: !midPassed ? 'Take Midterm →' : 'Take Q3 Quiz →'
			});
		}

		if (def.vocabPathUnits?.length) {
			const words = def.vocabPathUnits.flatMap((ch) => getN4VocabForChapter(ch));
			const known = words.filter((w) => getRecord(mastery, `vocab:${w.id}`).status === 'known').length;
			const firstCh = def.vocabPathUnits.find((ch) => {
				const list = getN4VocabForChapter(ch);
				const k = list.filter((w) => getRecord(mastery, `vocab:${w.id}`).status === 'known').length;
				return k < Math.ceil(list.length * 0.5);
			}) ?? def.vocabPathUnits[0];
			const pct = pctOf(known, words.length);
			requirements.push({
				id: 'req-n4-vocab',
				label: `N4 Vocab Chapters ${def.vocabPathUnits[0]}–${def.vocabPathUnits[def.vocabPathUnits.length - 1]}`,
				detail: pct >= 50 ? `${known}/${words.length} words mastered (${pct}% · unlock threshold met ✓)` : `${known}/${words.length} words (hit 50% or master grammar to unlock)`,
				done: known, total: words.length, pct, met: pct >= 50,
				requiredForUnlock: def.id !== 'final-n4-mock',
				href: `/vocab?level=n4&chapter=${firstCh}`,
				actionLabel: `Study N4 Ch.${firstCh} →`
			});
		}

		if (def.n4GrammarIds?.length) {
			const checkIds = def.n4GrammarIds.filter((id) => id !== 'potential-volitional');
			const doneG = checkIds.filter((id) => (socratic?.levels[id] ?? 0) >= 4);
			const remainingG = checkIds.filter((id) => (socratic?.levels[id] ?? 0) < 4);
			requirements.push({
				id: 'req-n4-grammar',
				label: `N4 Grammar Lessons (${checkIds.length} topics)`,
				detail: remainingG.length === 0
					? 'All covered N4 grammar mastered ✓'
					: `Remaining: ${remainingG.slice(0, 2).map((id) => N4_SYLLABUS_TOPICS[id]?.title ?? id).join(', ')}${remainingG.length > 2 ? ` +${remainingG.length - 2} more` : ''}`,
				done: doneG.length, total: checkIds.length, pct: pctOf(doneG.length, checkIds.length),
				met: doneG.length >= checkIds.length,
				requiredForUnlock: false,
				href: '/tutor?stage=reading-nuance',
				actionLabel: 'Grammar Coach →'
			});
		}

		if (def.kanjiGroups?.length) {
			const subset = KANJI_LIST.filter((k) => k.jlpt === 'N4' && def.kanjiGroups!.includes(k.group));
			const deck = readLocalJson<Record<string, { repetitions?: number }>>('srs:kanji:meaning') ?? {};
			const doneK = subset.filter((k) => unlockedKanji.has(k.char) || (deck[k.id]?.repetitions ?? 0) >= 1).length;
			requirements.push({
				id: 'req-n4-kanji',
				label: `Scoped N4 Kanji (${subset.length} chars)`,
				detail: `${doneK}/${subset.length} drilled in N4 Kanji Lab`,
				done: doneK, total: subset.length, pct: pctOf(doneK, subset.length),
				met: doneK >= Math.ceil(subset.length * 0.7),
				requiredForUnlock: false,
				href: `/script?tab=kanji&jlpt=N4&group=${def.kanjiGroups[0]}`,
				actionLabel: 'N4 Kanji Lab →'
			});
		}

		if (def.requiredConversationIds?.length) {
			const convs = N4_MANDATORY_CONVERSATIONS.filter((c) => def.requiredConversationIds!.includes(c.id));
			const doneC = convs.filter((c) => Boolean(conversations?.completed[c.id]));
			const nextC = convs.find((c) => !conversations?.completed[c.id]) ?? convs[0];
			requirements.push({
				id: 'req-n4-convs',
				label: 'N4 Mandatory Conversations',
				detail: doneC.length >= convs.length ? `All ${convs.length} N4 chats done ✓` : `Next: "${nextC.title}"`,
				done: doneC.length, total: convs.length, pct: pctOf(doneC.length, convs.length),
				met: doneC.length >= convs.length,
				requiredForUnlock: false,
				href: `/tutor?conv=${nextC.id}`,
				actionLabel: 'Start N4 Chat →'
			});
		}
	}

	const overallPct = requirements.length
		? Math.round(requirements.reduce((s, r) => s + r.pct, 0) / requirements.length)
		: unlocked ? 100 : 0;

	return {
		overallPct,
		metCount: requirements.filter((r) => r.met).length,
		totalCount: requirements.length,
		unlocked,
		requirements
	};
}

export const getCoveredUnitLessons = (def: AssessmentDef): { unit: PathUnit; lessons: UnitLesson[] }[] =>
	def.jlpt === 'N4'
		? []
		: FLUENCY_PATH.filter((u) => def.coveredUnitOrders.includes(u.order)).map((unit) => ({ unit, lessons: unit.lessons }));

export const getCoveredN4Topics = (def: AssessmentDef): N4SyllabusTopic[] =>
	(def.n4GrammarIds ?? []).map((id) => N4_SYLLABUS_TOPICS[id]).filter((t): t is N4SyllabusTopic => Boolean(t));

export const getCoveredVocabTopicTitles = (def: AssessmentDef): string[] => {
	const src = def.quizletSource;
	if (src?.kind === 'vocab-topic') {
		const t = [...n5TopicUnits, ...n4TopicUnits].find((x) => x.id === src.topicId);
		return t ? [t.title] : [];
	}
	if (!def.vocabPathUnits?.length) return [];
	const list = def.jlpt === 'N4' ? n4TopicUnits : n5TopicUnits;
	return list.filter((t) => def.vocabPathUnits!.includes(t.pathUnit)).map((t) => t.title);
};

export const getUnstudiedCoveredItems = (def: AssessmentDef, progress: PathProgress): PathItem[] =>
	def.jlpt === 'N4'
		? []
		: FLUENCY_PATH.filter((u) => def.coveredUnitOrders.includes(u.order))
			.flatMap((u) => u.items)
			.filter((item) => !progress.srsCards[item.id]);

// ── QUESTION CONSTRUCTORS ──

function vocabToExamQuestion(v: VocabItem, pool: VocabItem[], prefix: string, useKanaPrimary = false, isSpiralReview = false): ExamQuestion {
	const prompt = useKanaPrimary ? (v.kana || v.word) : (v.word || v.kana);
	const kanjiPrompt = useKanaPrimary && v.word !== v.kana ? v.word : undefined;
	const requiredKanji = kanjiPrompt ? [...kanjiPrompt.matchAll(/[\u4e00-\u9faf]/g)].map((m) => m[0]) : undefined;
	return {
		id: `${prefix}:${v.id}`,
		kind: 'choice',
		category: 'vocab',
		prompt,
		...(kanjiPrompt ? { kanjiPrompt, requiredKanji } : {}),
		subprompt: !useKanaPrimary && v.word !== v.kana ? v.kana : v.topicTitle || v.pos,
		answer: v.meaning,
		acceptedAnswers: [v.meaning],
		audioText: v.kana || v.word,
		distractors: pickSafeDistractors(v, pool, 5),
		isSpiralReview
	};
}

function kanjiToExamQuestion(k: KanjiItem, allKanjiMeanings: string[], prefix: string, isSpiralReview = false): ExamQuestion {
	return {
		id: `${prefix}:${k.id}`,
		kind: 'choice',
		category: 'kanji',
		prompt: k.char,
		subprompt: `Radical: ${k.radical} (${k.radicalMeaning})`,
		answer: k.meaning,
		acceptedAnswers: [k.meaning],
		audioText: k.kunyomi[0]?.replace(/[()（）]/g, '') || k.onyomi[0] || k.char,
		distractors: pickSafeMeaningDistractors(k.meaning, allKanjiMeanings, 5),
		isSpiralReview
	};
}

function buildVerbQuestions(jlpt: 'N5' | 'N4', count: number, isSpiralReview = false): ExamQuestion[] {
	const pool = jlpt === 'N4' ? VERB_LIST : VERB_LIST.filter((v) => v.jlpt === 'N5');
	const forms: VerbFormId[] = jlpt === 'N4'
		? ['potential', 'volitional', 'te_form', 'plain_neg', 'plain_past', 'polite_past']
		: ['polite_present', 'polite_past', 'plain_neg', 'plain_past', 'te_form', 'tai_form'];
	const out: ExamQuestion[] = [];
	const used = new Set<string>();

	for (const verb of shuffle(pool)) {
		if (out.length >= count) break;
		const validForms = forms.filter((f) => !(verb.skipForms ?? []).includes(f));
		const form = shuffle(validForms)[0];
		if (!form) continue;
		const key = `${verb.id}:${form}`;
		if (used.has(key)) continue;
		used.add(key);

		const conj = conjugateVerb(verb, form);
		const meta = VERB_FORM_MAP.get(form);
		if (!meta) continue;
		const useKanji = jlpt === 'N4';
		const answer = useKanji ? conj.kanji : conj.kana;
		const distractors = generateConjugationDistractors(verb, form, useKanji).filter((d) => d !== answer);

		out.push({
			id: `verb:${verb.id}:${form}`,
			kind: 'choice',
			category: 'grammar',
			prompt: `Conjugate 「${useKanji ? verb.dictKanji : verb.dictKana}」 (${verb.meaning}) → ${meta.label}`,
			subprompt: `${meta.jpLabel} · ${meta.englishCue(verb)}`,
			answer,
			acceptedAnswers: [conj.kana, conj.kanji],
			audioText: conj.kana,
			distractors: distractors.slice(0, 4),
			isSpiralReview
		});
	}
	return out;
}

// ── QUIZLET & EXAM QUESTION GENERATOR (WITH SPIRAL RETENTION) ──

function generateQuizletQuestions(def: AssessmentDef, mistakeLog: Record<string, MistakeEntry>): ExamQuestion[] {
	const src = def.quizletSource!;
	const pool: ExamQuestion[] = [];
	const seen = new Set<string>();
	const push = (q: ExamQuestion) => {
		if (pool.length >= def.questionCount || seen.has(q.prompt)) return;
		seen.add(q.prompt);
		pool.push(q);
	};

	const spiralTarget = Math.max(1, Math.round(def.questionCount * def.spiralRatio));
	const coreTarget = def.questionCount - spiralTarget;

	if (src.kind === 'vocab-topic') {
		const allTopics = def.jlpt === 'N4' ? n4TopicUnits : n5TopicUnits;
		const allVocab = def.jlpt === 'N4' ? n4Vocab : n5Vocab;
		const topicIdx = allTopics.findIndex((t) => t.id === src.topicId);
		const topic = allTopics[topicIdx];
		if (!topic) return [];
		const useKana = def.jlpt === 'N5' && topic.pathUnit <= 7;

		// Prioritize chronic mistakes inside this topic first
		const mistakeIds = new Set(getSortedMistakes(mistakeLog).map((m) => m.key.replace(/^vocab:/, '')));
		const prioritized = [
			...shuffle(topic.words.filter((w) => mistakeIds.has(w.id))),
			...shuffle(topic.words.filter((w) => !mistakeIds.has(w.id)))
		];
		for (const w of prioritized) {
			if (pool.length >= coreTarget) break;
			push(vocabToExamQuestion(w, allVocab, 'ql-v', useKana, false));
		}

		// Spiral review from earlier topics in the same level
		const earlierWords = allTopics.slice(0, Math.max(0, topicIdx)).flatMap((t) => t.words);
		for (const w of shuffle(earlierWords)) {
			if (pool.length >= def.questionCount) break;
			push(vocabToExamQuestion(w, allVocab, 'ql-v-sp', def.jlpt === 'N5' && w.pathUnit <= 7, true));
		}
		// Fill any remaining slots from current topic
		for (const w of prioritized) {
			if (pool.length >= def.questionCount) break;
			push(vocabToExamQuestion(w, allVocab, 'ql-v', useKana, false));
		}
		return shuffle(pool);
	}

	if (src.kind === 'kanji-group') {
		const allKanjiMeanings = KANJI_LIST.map((k) => k.meaning);
		const groupKanji = KANJI_LIST.filter((k) => k.jlpt === src.jlpt && k.group === src.group);
		const otherKanji = KANJI_LIST.filter((k) => k.jlpt === src.jlpt && k.group !== src.group);

		for (const k of shuffle(groupKanji)) {
			if (pool.length >= coreTarget) break;
			push(kanjiToExamQuestion(k, allKanjiMeanings, 'ql-k', false));
		}
		for (const k of shuffle(otherKanji)) {
			if (pool.length >= def.questionCount) break;
			push(kanjiToExamQuestion(k, allKanjiMeanings, 'ql-k-sp', true));
		}
		for (const k of shuffle(groupKanji)) {
			if (pool.length >= def.questionCount) break;
			push(kanjiToExamQuestion(k, allKanjiMeanings, 'ql-k', false));
		}
		return shuffle(pool);
	}

	if (src.kind === 'path-unit') {
		const unit = FLUENCY_PATH.find((u) => u.order === src.unitOrder);
		if (!unit) return [];
		for (const it of shuffle(unit.items)) {
			if (pool.length >= coreTarget) break;
			push(it);
		}
		const earlierItems = FLUENCY_PATH.filter((u) => u.order < unit.order).flatMap((u) => u.items);
		for (const it of shuffle(earlierItems)) {
			if (pool.length >= def.questionCount) break;
			push({ ...it, isSpiralReview: true });
		}
		for (const it of shuffle(unit.items)) {
			if (pool.length >= def.questionCount) break;
			push(it);
		}
		return shuffle(pool);
	}

	// Verb conjugation quizlet
	return shuffle(buildVerbQuestions(src.jlpt, def.questionCount, false));
}

export function generateExamQuestions(def: AssessmentDef, mistakeLog: Record<string, MistakeEntry>): ExamQuestion[] {
	if (def.kind === 'quizlet' && def.quizletSource) {
		return generateQuizletQuestions(def, mistakeLog);
	}

	const pool: ExamQuestion[] = [];
	const seen = new Set<string>();
	const push = (q: ExamQuestion) => {
		if (pool.length >= def.questionCount || seen.has(q.prompt)) return;
		seen.add(q.prompt);
		pool.push(q);
	};

	// ── JLPT N4 ASSESSMENTS (PHASE-SCOPED + SPIRAL REVIEW) ──
	if (def.jlpt === 'N4') {
		const phase = def.n4Phase ?? 3;
		const isFinal = def.id === 'final-n4-mock';
		const isMidterm = def.id === 'n4-midterm';
		const allowedPhases = isFinal ? [1, 2, 3] : isMidterm ? [1, 2] : [phase];
		const allowedChapters = def.vocabPathUnits ?? range(1, 6);
		const allowedKanjiGroups = def.kanjiGroups ?? ['nature-elements', 'people-body', 'actions', 'places-life', 'adjectives'];

		const allKanjiMeanings = KANJI_LIST.map((k) => k.meaning);
		const scopedKanji = KANJI_LIST.filter((k) => k.jlpt === 'N4' && allowedKanjiGroups.includes(k.group));
		const scopedVocab = allowedChapters.flatMap((ch) => getN4VocabForChapter(ch));

		const listenPool = N4_LISTENING.filter((q) => allowedPhases.includes(q.n4Phase));
		const readPool = N4_READING.filter((q) => allowedPhases.includes(q.n4Phase));
		const grammarPool = N4_GRAMMAR_QS.filter((q) => allowedPhases.includes(q.n4Phase));

		for (const q of shuffle(listenPool).slice(0, isFinal ? 4 : isMidterm ? 2 : 2)) push(q);
		for (const q of shuffle(readPool).slice(0, isFinal ? 2 : 1)) push(q);
		for (const q of shuffle(grammarPool).slice(0, isFinal ? 6 : isMidterm ? 5 : 4)) push(q);

		// Add 2 N4 verb conjugation questions
		for (const q of buildVerbQuestions('N4', isFinal ? 2 : 1, false)) push(q);

		// Spiral review from earlier N4 phases (or N5 for N4 Q1)
		const spiralCount = Math.max(2, Math.round(def.questionCount * def.spiralRatio * 0.6));
		if (phase === 1) {
			for (const v of shuffle(n5Vocab).slice(0, spiralCount)) {
				push(vocabToExamQuestion(v, n5Vocab, 'n4-sp-n5', false, true));
			}
		} else if (!isFinal) {
			const earlierChapters = range(1, Math.min(...allowedChapters) - 1);
			const earlierVocab = earlierChapters.flatMap((ch) => getN4VocabForChapter(ch));
			for (const v of shuffle(earlierVocab).slice(0, spiralCount)) {
				push(vocabToExamQuestion(v, n4Vocab, 'n4-sp', false, true));
			}
		}

		// Scoped N4 Kanji
		const kNeed = isFinal ? 5 : isMidterm ? 4 : 4;
		for (const k of shuffle(scopedKanji).slice(0, kNeed)) {
			push(kanjiToExamQuestion(k, allKanjiMeanings, 'n4-k', false));
		}

		// Fill remaining with scoped N4 Vocab Topic Units
		for (const v of shuffle(scopedVocab)) {
			if (pool.length >= def.questionCount) break;
			push(vocabToExamQuestion(v, n4Vocab, 'n4-v', false, false));
		}
		return shuffle(pool).slice(0, def.questionCount);
	}

	// ── JLPT N5 ASSESSMENTS (MULTI-LANE + TOPIC UNITS + SPIRAL REVIEW) ──
	const effectiveOrders = def.id === 'final-n5-mock' ? def.coveredUnitOrders.filter((o) => o >= 6) : def.coveredUnitOrders;
	const coveredUnits = FLUENCY_PATH.filter((u) => effectiveOrders.includes(u.order));
	const coveredItems = coveredUnits.flatMap((u) => u.items);
	const grammarUnits = def.id === 'midterm-foundations' ? coveredUnits.filter((u) => u.order >= 6) : coveredUnits;
	const coveredGrammar = grammarUnits.flatMap((u) => u.items.filter((i) => i.category === 'grammar'));

	const byPrompt = new Map<string, PathItem>();
	for (const it of coveredItems) if (!byPrompt.has(it.prompt)) byPrompt.set(it.prompt, it);

	// 1. Listening & Reading Comprehension
	if (def.id === 'midterm-foundations') {
		for (const q of shuffle(MIDTERM_LISTENING).slice(0, 2)) push(q);
	} else if (def.id === 'q3-exam-verbs-te') {
		for (const q of shuffle(N5_LISTENING).slice(0, 2)) push(q);
		for (const q of shuffle(N5_READING.filter((r) => r.minUnitOrder <= 10)).slice(0, 2)) push(q);
	} else if (def.id === 'unit-test-2-n5-grammar') {
		for (const q of shuffle(N5_LISTENING).slice(0, 2)) push(q);
		for (const q of shuffle(N5_READING.filter((r) => r.minUnitOrder <= 11)).slice(0, 2)) push(q);
	} else if (def.id === 'final-n5-mock') {
		for (const q of shuffle(N5_LISTENING).slice(0, 4)) push(q);
		for (const q of shuffle(N5_READING).slice(0, 4)) push(q);
	}

	// 2. Chronic Mistakes (up to 25% of exam)
	const maxMistakes = Math.floor(def.questionCount * 0.25);
	let mCount = 0;
	for (const m of getSortedMistakes(mistakeLog)) {
		if (mCount >= maxMistakes || pool.length >= def.questionCount) break;
		const matched = byPrompt.get(m.label);
		if (matched && !seen.has(matched.prompt)) {
			push(matched);
			mCount++;
		}
	}

	// 3. Spiral Retention Review from EARLIER units (ensures long-term retention!)
	const minCovered = Math.min(...def.coveredUnitOrders);
	if (minCovered > 1 && def.spiralRatio > 0) {
		const spiralBudget = Math.max(2, Math.round(def.questionCount * def.spiralRatio * 0.65));
		const earlierUnits = FLUENCY_PATH.filter((u) => u.order < minCovered);
		const earlierItems = shuffle(earlierUnits.flatMap((u) => u.items));
		let sAdded = 0;
		for (const it of earlierItems) {
			if (sAdded >= spiralBudget || pool.length >= def.questionCount) break;
			if (!seen.has(it.prompt)) {
				push({ ...it, isSpiralReview: true });
				sAdded++;
			}
		}
	}

	// 4. Verb Conjugation checks for Units 9+
	if (def.unlockAfterUnitOrder >= 9) {
		const verbCount = def.id === 'final-n5-mock' ? 2 : def.id === 'q3-exam-verbs-te' ? 3 : 2;
		for (const q of buildVerbQuestions('N5', verbCount, false)) push(q);
	}

	// 5. Core Section Grammar, Kanji, Kana, and NEW N5 Vocab Topic Units
	const rem = def.questionCount - pool.length;
	if (rem > 0) {
		const addFrom = (list: ExamQuestion[], limit: number) => {
			let n = 0;
			for (const it of list) {
				if (n >= limit || pool.length >= def.questionCount) break;
				if (!seen.has(it.prompt)) {
					push(it);
					n++;
				}
			}
		};

		// Pull rich vocab from N5 Topic Units for the covered stages (fallback to path vocab)
		const topicVocabRaw = (def.vocabPathUnits ?? []).flatMap((u) => getN5VocabForPathUnit(u));
		const useKanaForVocab = def.unlockAfterUnitOrder <= 7;
		const topicVocabQs = shuffle(topicVocabRaw).map((v) => vocabToExamQuestion(v, n5Vocab, 'n5-tv', useKanaForVocab, false));
		const pathVocabQs = shuffle(coveredItems.filter((i) => i.category === 'vocab' && !seen.has(i.prompt)));
		const vocab = topicVocabQs.length ? [...topicVocabQs, ...pathVocabQs] : pathVocabQs;

		const kanji = shuffle(coveredItems.filter((i) => i.category === 'kanji' && !seen.has(i.prompt)));
		const kana = shuffle(coveredItems.filter((i) => i.category === 'kana' && !seen.has(i.prompt)));
		const grammar = shuffle(coveredGrammar.filter((i) => !seen.has(i.prompt)));

		if (vocab.length && kanji.length) {
			const g = Math.min(grammar.length, Math.max(2, Math.floor(rem * 0.25)));
			const v = Math.ceil((rem - g) * 0.52);
			addFrom(grammar, g);
			addFrom(vocab, v);
			addFrom(kanji, Math.max(1, rem - g - v));
		} else if (vocab.length && kana.length) {
			const g = Math.min(grammar.length, Math.max(2, Math.floor(rem * 0.25)));
			const v = Math.ceil((rem - g) * 0.6);
			addFrom(grammar, g);
			addFrom(vocab, v);
			addFrom(kana, Math.max(1, rem - g - v));
		} else if (vocab.length) {
			const g = Math.min(grammar.length, Math.max(2, Math.floor(rem * 0.35)));
			addFrom(grammar, g);
			addFrom(vocab, rem - g);
		} else if (kana.length && grammar.length) {
			const g = Math.min(grammar.length, 3);
			addFrom(grammar, g);
			addFrom(kana, rem - g);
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
