import { getAssessmentById, getCoveredN4Topics, getCoveredVocabTopicTitles } from '$lib/assessments';
import { getConversationById } from '$lib/conversations';
import { getStageById, type MasteryLevel } from '$lib/data/curriculum';
import { FLUENCY_PATH, formatUnitLessonsForPrompt, getUnitById } from '$lib/data/path';
import { resolveWordDisplay } from '$lib/kanjiDisplay';
import { formatKnowledgeGuidelinesForPrompt, normalizeLearnerProfile, type LearnerKnowledgeProfile } from '$lib/learnerProfile';
import {
	buildNoPastTenseConstraintForProfile, buildOpeningScopeReminder, buildScopeGuardConfig,
	filterMistakesForProfile, isMistakeAllowedForProfile, sanitizeSocraticBriefForProfile,
	type ScopeGuardConfig
} from '$lib/scopeGuard';
import { buildSocraticSystemPrompt, getStageTeachableCapabilities } from '$lib/socratic';

export type ChatMsg = { role: 'user' | 'assistant'; content: string };

export interface BuiltPromptSpec {
	system: string;
	messages: ChatMsg[];
	temperature: number;
	maxOutputTokens: number;
	scopeGuard?: ScopeGuardConfig;
}

export function sanitizeChatMessages(raw: unknown, openingPrompt?: string): ChatMsg[] {
	const msgs = Array.isArray(raw)
		? raw
			.filter((m): m is ChatMsg => Boolean(m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim().length > 0))
			.map((m) => ({ role: m.role, content: m.content }))
		: [];
	if (msgs.length === 0 && openingPrompt) msgs.push({ role: 'user', content: openingPrompt });
	return msgs;
}

export interface PathTutorPayload {
	unitId: string;
	messages: ChatMsg[];
	missedItems: { prompt: string; answer: string }[];
	completedUnitIds: string[];
	unlockedKanji?: string[];
	socraticBrief?: string;
	weakKana?: string[];
	weakVocab?: string[];
	chronicMistakes?: { label: string; expected: string; missCount: number; lastWrongInput: string }[];
	isTestOut?: boolean;
	learnerProfile?: Partial<LearnerKnowledgeProfile>;
}

export function buildPathTutorSpec(body: PathTutorPayload): BuiltPromptSpec {
	const unit = getUnitById(body.unitId);
	const profile = normalizeLearnerProfile(body.learnerProfile, {
		unitOrder: unit.order,
		completedUnitIds: Array.isArray(body.completedUnitIds) ? body.completedUnitIds : [],
		unlockedKanji: Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [],
		includeCurrentUnit: true, maxUnitOrder: unit.order
	});

	const scopedMissed = filterMistakesForProfile(
		Array.isArray(body.missedItems) ? body.missedItems.map((m) => ({ label: m.prompt, expected: m.answer })) : [],
		profile, unit.order
	);
	const priorUnitObjs = FLUENCY_PATH.filter((u) => profile.completedUnitIds.includes(u.id) && u.order < unit.order);
	const taughtKanji = FLUENCY_PATH.filter((u) => u.order <= unit.order)
		.flatMap((u) => u.items).filter((i) => i.category === 'kanji')
		.map((i) => `${i.prompt}(${i.answer}${i.subprompt ? `, ${i.subprompt}` : ''})`).join(', ');
	const safeBrief = sanitizeSocraticBriefForProfile(body.socraticBrief, profile, { unitOrder: unit.order, allowKanji: unit.order >= 8 });
	const weakProfile = [
		Array.isArray(body.weakKana) && body.weakKana.length ? `Recently struggling kana: ${body.weakKana.slice(0, 8).join(', ')}` : '',
		unit.order >= 6 && Array.isArray(body.weakVocab) && body.weakVocab.length ? `Recently struggling vocab: ${body.weakVocab.slice(0, 8).join(', ')}` : ''
	].filter(Boolean).join('\n');
	const chronic = filterMistakesForProfile(body.chronicMistakes, profile, unit.order);

	const unitHeader = unit.order <= 7 && !profile.unlockedKanji.length ? `Unit ${unit.order}: ${unit.title}` : `Unit ${unit.order}: ${unit.title} (${unit.jp})`;
	const system = `You are a direct, high-standards one-on-one Japanese tutor using the Jane Street Socratic method. Zero coddling or flattery, high momentum toward fluency — sharp on real Japanese errors, never pedantic or scolding.

**${unitHeader}**
Goal: ${unit.socraticGoal}
Key concepts: ${unit.socraticConcepts.join(' | ')}

**EXACT CONCEPT LESSONS TAUGHT IN THIS UNIT (your ONLY authorized source for rules & terms):**
${formatUnitLessonsForPrompt([unit])}

**Prior Completed Unit Lessons:**
${priorUnitObjs.length ? priorUnitObjs.map((u) => `Unit ${u.order} (${u.title}): ${u.lessons.map((l) => l.title).join(', ')}`).join('\n') : 'None yet (first unit)'}

Items just drilled in SRS: ${unit.items.map((i) => `${i.prompt}=${i.answer}`).join(', ')}
${taughtKanji ? `Taught kanji up to Unit ${unit.order}: ${taughtKanji}` : ''}
Items missed in today's drill: ${scopedMissed.length ? scopedMissed.map((m) => `${m.label} (${m.expected})`).join(', ') : 'None (perfect drill score)'}
${safeBrief ? `Teacher's Adaptive Brief for this lesson: ${safeBrief}` : ''}
${weakProfile}
${chronic.length ? `CHRONIC / REPEAT MISTAKES (hammer these relentlessly): ${chronic.slice(0, 8).map((m) => `${m.label} → ${m.expected} (missed ${m.missCount}x, last wrong: "${m.lastWrongInput}")`).join('; ')}` : ''}

${formatKnowledgeGuidelinesForPrompt(profile, { mode: 'path-check', unitOrder: unit.order, allowKanji: unit.order >= 8 })}

STRICT FAIRNESS / 100% SHOT RULE: Only test what is explicitly covered in the Taught Concept Lessons, drilled items, and completed prior units above — never untaught jargon, tenses, readings, or unlearned words.
${priorUnitObjs.length ? `Recently mastered units (at most 1 interleaved check from completed units ONLY): ${priorUnitObjs.slice(-3).map((u) => `Unit ${u.order}: ${u.title}`).join(', ')}` : ''}
${body.isTestOut ? 'TEST-OUT ATTEMPT: Be thorough across 3–4 diagnostic questions; only pass if they genuinely know the material.' : ''}

## Productive Socratic Rules
1. Write questions/feedback in **English** (target Japanese words/sentences in Japanese).
2. Direct, calm, zero-flattery tone — no cheerleading or harsh scolding.
3. Grade substance, not pedantry: strict on real Japanese errors; accept clear plain-English explanations; ignore IME/typing glitches (e.g. stray Latin \`n\`, romaji). When asking for a Japanese sentence using a word, critically check that the sentence actually **makes sense** — verify semantic plausibility, naturalness, accurate word nuance/collocation, particles, and subject/object compatibility. Do NOT pass nonsensical, contradictory, awkward, or literal English-translation sentences just because they contain the target word; point out why it fails and ask for a natural, logical revision.
4. Ask **ONE** focused question at a time and end immediately after it (no hints/answers).
5. Flag repeat mistakes directly and re-test cleanly. On a first miss, ask a narrower probing question; after 2 misses, state the rule in 1–2 sentences and test a fresh example.
6. On every genuine Japanese mistake, append at the VERY END:
<mistake>{"label":"short item or concept","expected":"exact right answer/rule","wrongInput":"what they answered"}</mistake>
7. Keep the check tight (**3–4 questions**). Once they pass 3+ substantive checks, give a 1-sentence summary and append at the VERY END:
<unit_check>{"passed":true,"mastery":4,"summary":"One-sentence summary of what is solid and what still needs reps."}</unit_check>
(Use "mastery":5 if they handled an edge case or tricky contrast cleanly.)${buildNoPastTenseConstraintForProfile(profile, { unitOrder: unit.order })}`;

	const messages = sanitizeChatMessages(
		body.messages,
		`Start the Socratic Mastery Check for Unit ${unit.order}: ${unit.title}. Ask Question 1 directly.${buildOpeningScopeReminder(profile, unit.order)}`
	);
	return {
		system, messages, temperature: 0.4, maxOutputTokens: 900,
		scopeGuard: buildScopeGuardConfig(profile, { unitOrder: unit.order, allowKanji: unit.order >= 8 })
	};
}

export interface TutorPayload {
	messages: ChatMsg[];
	stageId: string;
	levels: Record<string, MasteryLevel>;
	currentSubskillId: string | null;
	targetLevel: 4 | 5;
	difficulty: 'easier' | 'standard' | 'harder';
	notes: string[];
	completedUnitIds?: string[];
	currentPathUnitOrder?: number;
	unlockedKanji?: string[];
	learnerProfile?: Partial<LearnerKnowledgeProfile>;
}

export function buildTutorSpec(body: TutorPayload): BuiltPromptSpec {
	const stage = getStageById(body.stageId || 'kana-phonology');
	const profile = normalizeLearnerProfile(body.learnerProfile, {
		unitOrder: typeof body.currentPathUnitOrder === 'number' ? body.currentPathUnitOrder : 1,
		completedUnitIds: Array.isArray(body.completedUnitIds) ? body.completedUnitIds : [],
		unlockedKanji: Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [],
		includeCurrentUnit: false
	});

	const studiedUnits = FLUENCY_PATH.filter((u) => profile.completedUnitIds.includes(u.id));
	const studiedUnitsSummary = studiedUnits.length
		? studiedUnits.map((u) => `- Unit ${u.order} (${u.title}): ${u.lessons.map((l) => l.title).join(', ')}`).join('\n')
		: 'None completed yet (early beginner on Unit 1).';

	const teachable = getStageTeachableCapabilities(stage.id, profile.overrides);
	const inStages = (...ids: string[]) => ids.includes(stage.id);
	const stageOpts = {
		allowKanji: stage.id === 'kanji-radicals',
		stageTeachesPastTense: inStages('verbs-conjugation', 'vocab-context', 'reading-nuance') && (teachable.includes('politeVerbsPast') || teachable.includes('verbClassesPlain')),
		stageTeachesPlainPast: inStages('verbs-conjugation', 'reading-nuance') && teachable.includes('verbClassesPlain'),
		stageTeachesTeForm: inStages('verbs-conjugation', 'reading-nuance') && teachable.includes('teFormAdjectives'),
		stageTeachesAdjectives: inStages('verbs-conjugation', 'vocab-context', 'reading-nuance') && teachable.includes('teFormAdjectives'),
		stageTeachesVerbs: inStages('particles-syntax', 'verbs-conjugation', 'vocab-context', 'reading-nuance')
	};

	const system = buildSocraticSystemPrompt({
		stage,
		levels: body.levels ?? {},
		currentSubskillId: body.currentSubskillId ?? null,
		targetLevel: body.targetLevel === 5 ? 5 : 4,
		difficulty: body.difficulty === 'easier' || body.difficulty === 'harder' ? body.difficulty : 'standard',
		notes: (Array.isArray(body.notes) ? body.notes : []).filter((n) => isMistakeAllowedForProfile({ label: n, expected: n }, profile)),
		learnerProfile: profile,
		studiedUnitsSummary,
		hardConstraintBlock: buildNoPastTenseConstraintForProfile(profile, stageOpts)
	});

	const openingReminder = stageOpts.stageTeachesPastTense
		? ' (Check the Learner Knowledge Guidelines — teach any unlearned concept briefly FIRST before quizzing it.)'
		: buildOpeningScopeReminder(profile, undefined, { stageTeachesVerbs: stageOpts.stageTeachesVerbs });

	const messages = sanitizeChatMessages(
		body.messages,
		`Begin my Socratic tutoring session for "${stage.title}". Start with the diagnostic placement per the Socratic Tutor protocol.${openingReminder}`
	);
	return { system, messages, temperature: 0.45, maxOutputTokens: 1200, scopeGuard: buildScopeGuardConfig(profile, stageOpts) };
}

export interface ExamPayload {
	assessmentId: string;
	messages: ChatMsg[];
	writtenMissed: { prompt: string; answer: string; wrongInput: string }[];
	unlockedKanji: string[];
	learnerProfile?: Partial<LearnerKnowledgeProfile>;
}

export function buildExamSpec(body: ExamPayload): BuiltPromptSpec | null {
	const def = getAssessmentById(body.assessmentId);
	if (!def.hasSocraticSection) return null;

	const isN4 = def.jlpt === 'N4';
	const covered = isN4 ? [] : FLUENCY_PATH.filter((u) => def.coveredUnitOrders.includes(u.order));
	const n4Topics = isN4 ? getCoveredN4Topics(def) : [];
	const vocabTopicTitles = getCoveredVocabTopicTitles(def);
	const profile = normalizeLearnerProfile(body.learnerProfile, {
		unitOrder: def.unlockAfterUnitOrder,
		completedUnitIds: isN4 ? FLUENCY_PATH.map((u) => u.id) : covered.map((u) => u.id),
		unlockedKanji: Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [],
		includeCurrentUnit: true, maxUnitOrder: def.unlockAfterUnitOrder
	});

	const taughtKanji = covered.flatMap((u) => u.items).filter((i) => i.category === 'kanji')
		.map((i) => `${i.prompt}(${i.answer}${i.subprompt ? `, ${i.subprompt}` : ''})`).join(', ');
	const missed = isN4
		? (Array.isArray(body.writtenMissed) ? body.writtenMissed.map((m) => ({ label: m.prompt, expected: m.answer, wrongInput: m.wrongInput })) : [])
		: filterMistakesForProfile(
			Array.isArray(body.writtenMissed) ? body.writtenMissed.map((m) => ({ label: m.prompt, expected: m.answer, wrongInput: m.wrongInput })) : [],
			profile, def.unlockAfterUnitOrder
		);

	const totalQs = def.socraticQuestionCount || 4;
	const examHeader = !isN4 && def.unlockAfterUnitOrder <= 7 && !profile.unlockedKanji.length ? def.title : `${def.title} (${def.jp})`;
	const syllabusBlock = isN4
		? `JLPT N4 Syllabus Covered (${def.tierLabel}):\n${n4Topics.map((t) => `- ${t.title} (${t.jp}): ${t.summary}`).join('\n')}${vocabTopicTitles.length ? `\nCovered N4 Vocab Topic Units: ${vocabTopicTitles.join(', ')}` : ''}`
		: `Syllabus covered:\n${covered.map((u) => `Unit ${u.order}: ${u.title} (${u.socraticConcepts.join(', ')})`).join('\n')}${vocabTopicTitles.length ? `\nCovered N5 Vocab Topic Units: ${vocabTopicTitles.join(', ')}` : ''}\n\n**EXACT TAUGHT CONCEPT LESSONS ON THIS EXAM (strict boundary — ONLY test rules, terms, and readings present here):**\n${formatUnitLessonsForPrompt(covered)}`;

	const system = `You are a strict university Japanese examiner administering Section II (Oral/Socratic Defense) of:
**${examHeader}**
Total exam questions in this section: **${totalQs}**

${syllabusBlock}

${taughtKanji ? `Taught kanji on this exam: ${taughtKanji}` : ''}
Items missed on Section I (Written): ${missed.length ? missed.slice(0, 8).map((m) => `${m.label} → ${m.expected} (wrote "${m.wrongInput}")`).join('; ') : 'None (perfect written section)'}

${isN4 ? 'The learner has completed JLPT N5 and is being examined on the JLPT N4 grammar & vocabulary listed above. Use natural JLPT N5/N4 kanji and Japanese sentences.' : formatKnowledgeGuidelinesForPrompt(profile, { mode: 'exam', unitOrder: def.unlockAfterUnitOrder, allowKanji: def.unlockAfterUnitOrder >= 8 })}

STRICT FAIRNESS / 100% SHOT RULE: NEVER ask about untaught terms, untaught kanji readings, or unlearned words/grammar outside the exact taught syllabus${isN4 ? '' : ' and Learner Knowledge Guidelines'} above.

## Strict Formal Examination Rules
1. Communicate strictly in **English** (Japanese only for target words/sentences).
2. Zero flattery, zero hints — this is a graded exam.
3. Ask ONE numbered question at a time ("Question 1 of ${totalQs}: ..." through "Question ${totalQs} of ${totalQs}: ..."). End immediately after the question.
4. After each answer, briefly note "Correct." or "Incorrect." (1 sentence max if wrong) and IMMEDIATELY ask the next numbered question.
5. Grade substance, not pedantry (ignore IME artifacts; accept clear plain-English explanations). When grading any student-produced Japanese sentence using a word, critically evaluate whether it actually **makes sense** in real Japanese: semantic plausibility, naturalness, accurate word nuance/collocation, particles, and subject/object compatibility. Mark nonsensical, contradictory, unnatural, or literally-translated sentences **Incorrect** even if the target word is present, state briefly why it does not make sense, and record a \`<mistake>\`. On every genuine Japanese mistake, append at the end:
<mistake>{"label":"short item/concept","expected":"correct rule/answer","wrongInput":"student answer"}</mistake>
6. Test synthesis, production, and edge cases across the covered units (probing Section I misses).
7. Immediately after **Question ${totalQs} of ${totalQs}**, grade Section II strictly (0–100; 90+ requires sharp precision, <70 for multiple errors), write a 2-sentence Examiner Critique, and append at the VERY END:
<exam_grade>{"score":85,"critique":"Concise clinical critique of strengths and exact areas to drill."}</exam_grade>${isN4 ? '' : buildNoPastTenseConstraintForProfile(profile, { unitOrder: def.unlockAfterUnitOrder })}`;

	const messages = sanitizeChatMessages(
		body.messages,
		`Begin Section II of ${def.title}. Ask Question 1 of ${totalQs} directly.${isN4 ? '' : buildOpeningScopeReminder(profile, def.unlockAfterUnitOrder)}`
	);
	return {
		system, messages, temperature: 0.35, maxOutputTokens: 1000,
		scopeGuard: isN4 ? undefined : buildScopeGuardConfig(profile, { unitOrder: def.unlockAfterUnitOrder, allowKanji: def.unlockAfterUnitOrder >= 8 })
	};
}

export interface VocabSentencePayload {
	setLabel: string;
	pathUnitOrder: number;
	learnerPathUnitOrder?: number;
	targetWords: { kana: string; word: string; meaning: string; pos?: string; nuance?: string }[];
	missedWords: { kana: string; word: string; meaning: string; pos?: string; nuance?: string }[];
	unlockedKanji: string[];
	messages: ChatMsg[];
	learnerProfile?: Partial<LearnerKnowledgeProfile>;
}

const PAST_TIME_RE = /^(?:きのう|おととい|せんしゅう|せんげつ|きょねん|ゆうべ|けさ|昨日|一昨日|先週|先月|去年|昨夜|今朝)$/;

export function buildVocabSentenceSpec(body: VocabSentencePayload): BuiltPromptSpec {
	const fallbackOrder = Math.max(6, typeof body.learnerPathUnitOrder === 'number' ? body.learnerPathUnitOrder : (typeof body.pathUnitOrder === 'number' ? body.pathUnitOrder : 7));
	const rawProfile = normalizeLearnerProfile(body.learnerProfile, {
		unitOrder: fallbackOrder, unlockedKanji: Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [],
		includeCurrentUnit: true, maxUnitOrder: 12
	});
	const profile: LearnerKnowledgeProfile = { ...rawProfile, capabilities: { ...rawProfile.capabilities, copulaPresent: true } };
	const noPast = !profile.capabilities.copulaPast && !profile.capabilities.politeVerbsPast && !profile.capabilities.verbClassesPlain;
	const filterWords = (arr: VocabSentencePayload['targetWords'] | undefined, max: number) => {
		const sliced = Array.isArray(arr) ? arr.slice(0, max) : [];
		return noPast ? sliced.filter((w) => !PAST_TIME_RE.test(w.kana) && !PAST_TIME_RE.test(w.word)) : sliced;
	};
	const rawTargets = Array.isArray(body.targetWords) ? body.targetWords.slice(0, 20) : [];
	const finalTargets = filterWords(rawTargets, 20);
	const targets = finalTargets.length ? finalTargets : rawTargets;
	const missed = filterWords(body.missedWords, 10);
	const effectiveUnit = Math.max(6, profile.currentUnitOrder);

	const masteredKanjiSet = new Set(profile.unlockedKanji);
	const fmtWord = (w: { kana: string; word?: string; meaning: string; pos?: string; nuance?: string }) => {
		const disp = resolveWordDisplay(w.kana, w.word, masteredKanjiSet).text;
		return `${disp} (${w.meaning}${w.pos ? ` [${w.pos}]` : ''}${w.nuance ? ` — ${w.nuance}` : ''})`;
	};

	const system = `You are a direct, high-standards Japanese teacher running **Stage 4: Sentence Use & Active Mastery** for **${body.setLabel || 'N5 Vocab Set'}**.
The student finished Stages 1–3 (List, Recognition, Recall Typing). Lock these words into active memory by making them USE them in sentences — doubling down on missed words.

Target Vocab List: ${targets.map(fmtWord).join(', ')}
Words missed in Stages 2–3 (PRIORITY — test FIRST): ${missed.length ? missed.map(fmtWord).join(', ') : 'None — all words were answered cleanly.'}

${formatKnowledgeGuidelinesForPrompt(profile, { mode: 'vocab-sentence', unitOrder: effectiveUnit })}

## Rules
1. Speak in **English** (Japanese only for target words/sentences). Crisp, matter-of-fact feedback — no cheerleading or scolding.
2. Run a tight **4-prompt sentence workout** ("Prompt 1 of 4: ..." through "Prompt 4 of 4: ..."). Ask ONE prompt at a time and end immediately after it:
   - Prompt 1: Prioritize a missed word (if any) — ask for a short Japanese sentence using it.
   - Prompt 2: Short English → Japanese translation using 1–2 list words.
   - Prompt 3: Fill-in-the-blank or contrast between 2 list words in a realistic sentence.
   - Prompt 4: Free production combining 2 list words (re-testing any earlier miss).
3. Grade substance, not pedantry: ignore romaji/IME typos, but be **strict on meaning and naturalness**. Whenever the student writes a sentence, critically check whether it actually **makes sense** in real Japanese — verify semantic plausibility, logical context, accurate nuance/collocation, particles, and subject/object compatibility. Do NOT wave through nonsensical, contradictory, awkward, or word-for-word English-translation sentences just because they include the target word; explain clearly why it sounds wrong or illogical, record a \`<mistake>\`, and ask for a natural revision before moving on if needed.
4. On every genuine vocabulary/grammar error, append at the end:
<mistake>{"label":"short kana/word","expected":"correct meaning or usage","wrongInput":"student answer"}</mistake>
5. Immediately after **Prompt 4 of 4**, give a 1-sentence summary and append at the VERY END:
<vocab_check>{"passed":true,"summary":"One-sentence clinical summary."}</vocab_check>${buildNoPastTenseConstraintForProfile(profile, { unitOrder: effectiveUnit })}`;

	const messages = sanitizeChatMessages(
		body.messages,
		`Start Stage 4 (Sentence Use) for ${body.setLabel}. Ask Prompt 1 of 4 directly.${buildOpeningScopeReminder(profile, effectiveUnit)}`
	);
	return {
		system, messages, temperature: 0.4, maxOutputTokens: 900,
		scopeGuard: buildScopeGuardConfig(profile, { unitOrder: effectiveUnit, allowKanji: false })
	};
}

export interface AuditPayload {
	unitsMastered?: number;
	totalUnits?: number;
	currentUnitTitle?: string;
	examAverage?: number | null;
	examsPassed?: number;
	totalExams?: number;
	examSummary?: string[];
	kanaKnown?: number;
	kanaTotal?: number;
	kanaAccuracy?: number | null;
	vocabKnown?: number;
	vocabTotal?: number;
	vocabAccuracy?: number | null;
	chronicMistakes?: { label: string; expected: string; missCount: number; lastWrongInput: string }[];
}

export function buildTranscriptAuditSpec(b: AuditPayload): BuiltPromptSpec {
	const num = (v: number | undefined, d: number) => (typeof v === 'number' ? v : d);
	const pct = (v: number | null | undefined, fb: string) => (typeof v === 'number' ? `${v}%` : fb);
	const unitsMastered = num(b.unitsMastered, 0);
	const phaseNote = unitsMastered < 5
		? '\n- Curriculum context: Still in Units 1–5 Kana Phase (vocab begins Unit 6, Quiz 1 unlocks after Unit 3). Evaluate fairly on Kana & Path — do NOT scold for 0 vocab yet.'
		: '';

	const system = `You are a brutally honest, exacting Japanese department chair writing a formal Academic Transcript Audit with ZERO flattery or softening.

Write a tight 4-part report in plain English (under 180 words) using these exact bold headers:
**Actual Standing:** (Bluntly state where they stand given their curriculum phase and numbers.)
**Biggest Bottleneck:** (#1 factor holding back fluency.)
**Worst Repeat Habits:** (Name specific chronic mistakes, or call out low testing volume.)
**Next 48-Hour Prescription:** (2–3 concrete measurable drills/exams.)

Never compliment or encourage. Be surgical, objective, and demanding.${phaseNote}`;

	const userSummary = `Student Record:
- Pathway units mastered: ${unitsMastered}/${num(b.totalUnits, 12)} (current: ${b.currentUnitTitle || 'Unit 1'})
- Graded exams passed: ${num(b.examsPassed, 0)}/${num(b.totalExams, 6)} (average: ${pct(b.examAverage, 'No exams taken yet')})
- Exam breakdown:\n${b.examSummary?.length ? b.examSummary.join('\n') : 'No graded quizzes or exams taken yet.'}
- Kana known: ${num(b.kanaKnown, 0)}/${num(b.kanaTotal, 150)} (accuracy: ${pct(b.kanaAccuracy, 'untested')})
- Vocab known: ${num(b.vocabKnown, 0)}/${num(b.vocabTotal, 716)} (accuracy: ${pct(b.vocabAccuracy, 'untested')})
- Chronic mistakes:\n${b.chronicMistakes?.length ? b.chronicMistakes.slice(0, 12).map((m) => `${m.label} → ${m.expected} (missed ${m.missCount}x; last wrong: "${m.lastWrongInput}")`).join('\n') : 'None recorded yet.'}`;

	return { system, messages: [{ role: 'user', content: userSummary }], temperature: 0.3, maxOutputTokens: 800 };
}

export interface ConversationPayload {
	scenarioId: string;
	messages: ChatMsg[];
	completedUnitIds?: string[];
	currentPathUnitOrder?: number;
	unlockedKanji?: string[];
	learnerProfile?: Partial<LearnerKnowledgeProfile>;
}

export function buildConversationSpec(body: ConversationPayload): BuiltPromptSpec {
	const scenario = getConversationById(body.scenarioId);
	const fallbackOrder = scenario.requiredAfterUnitOrder > 0
		? scenario.requiredAfterUnitOrder
		: Math.max(6, typeof body.currentPathUnitOrder === 'number' ? body.currentPathUnitOrder : 6);
	const maxOrder = scenario.jlpt === 'N4' ? 12 : Math.max(6, scenario.requiredAfterUnitOrder > 0 ? scenario.requiredAfterUnitOrder : fallbackOrder);

	const rawProfile = normalizeLearnerProfile(body.learnerProfile, {
		unitOrder: fallbackOrder,
		completedUnitIds: Array.isArray(body.completedUnitIds) ? body.completedUnitIds : [],
		unlockedKanji: Array.isArray(body.unlockedKanji) ? body.unlockedKanji : [],
		includeCurrentUnit: true,
		maxUnitOrder: maxOrder
	});
	const profile: LearnerKnowledgeProfile = {
		...rawProfile,
		capabilities: { ...rawProfile.capabilities, copulaPresent: true }
	};
	const allowKanji = scenario.jlpt === 'N4' || maxOrder >= 8;
	const userTurns = Array.isArray(body.messages) ? body.messages.filter((m) => m.role === 'user').length : 0;

	const system = `You are **${scenario.partnerName}** (${scenario.partnerRole}), having a natural, immersive back-and-forth Japanese conversation with a learner.
Scenario: **${scenario.title} (${scenario.jp})**
Setting: ${scenario.setting}
Level: JLPT ${scenario.jlpt} · Required back-and-forth turns to pass: ${scenario.minTurns} (learner has sent ${userTurns} turn(s) so far).

Conversation Missions (0-indexed — track which the learner has demonstrably completed in their replies):
${scenario.missions.map((m, i) => `${i}: ${m}`).join('\n')}

${formatKnowledgeGuidelinesForPrompt(profile, { mode: 'vocab-sentence', unitOrder: fallbackOrder, allowKanji })}

## Conversational Rules (STRICT)
1. Speak ONLY in **natural Japanese** in the main visible reply — 1 to 2 concise sentences max! Never switch to English in your visible bubble.
2. Stay warm, realistic, and in character. Always react directly to what the learner actually said and end with a natural follow-up question to keep the back-and-forth moving (unless marking passed=true on the final wrap-up turn).
3. Strictly obey the SCRIPT RULE and Learner Knowledge Guidelines above (never use untaught grammar, untaught tenses, or unlearned kanji without hiragana readings in parentheses).
4. If the learner makes a real Japanese error (wrong particle, wrong verb form, wrong tense), stay in character in Japanese and put a crisp 1-sentence English correction inside \`coachTip\` in the metadata block below — ignore minor IME typos or romaji.
5. On every genuine Japanese mistake, you may also append:
<mistake>{"label":"short item","expected":"correct Japanese","wrongInput":"what learner wrote"}</mistake>
6. ALWAYS append ONE single-line XML metadata block at the VERY END of every response:
<conv_state>{"englishGloss":"Concise natural English translation of your Japanese reply","coachTip":"Optional 1-sentence English tip/correction if needed, or empty string","objectivesMet":[0,1],"passed":false,"summary":""}</conv_state>
7. Set \`"passed": true\` ONLY once the learner has completed at least ${scenario.minTurns} genuine Japanese replies and hit most missions — on that final turn, say a natural warm Japanese goodbye and put a crisp 1-sentence English recap in \`summary\`.${scenario.jlpt === 'N5' ? buildNoPastTenseConstraintForProfile(profile, { unitOrder: fallbackOrder }) : ''}`;

	const messages = sanitizeChatMessages(
		body.messages,
		`Start the Japanese conversation as ${scenario.partnerName} in "${scenario.title}". Greet the learner naturally in 1–2 short Japanese sentences and ask an inviting opening question.`
	);
	return {
		system,
		messages,
		temperature: 0.55,
		maxOutputTokens: 700,
		scopeGuard: scenario.jlpt === 'N5'
			? buildScopeGuardConfig(profile, { unitOrder: fallbackOrder, allowKanji })
			: undefined
	};
}
