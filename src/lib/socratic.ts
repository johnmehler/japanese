import { CURRICULUM, getStageById, renderAsciiSkillMap, type CurriculumStage, type MasteryLevel } from './data/curriculum';
import { formatKnowledgeGuidelinesForPrompt, type LearnerKnowledgeProfile, type SkillCapabilityId } from './learnerProfile';
import { notifyStoreChanged } from './cloudSync';
import { extractXmlJson, nextStudyStreak, readLocalJson, writeLocalJson } from './utils';

export interface TutorMessage {
	id: string;
	role: 'user' | 'assistant';
	content: string;
	timestamp: number;
	levelChanges?: { subskillId: string; oldLevel: MasteryLevel; newLevel: MasteryLevel }[];
}

export interface SocraticState {
	levels: Record<string, MasteryLevel>;
	activeStageId: string;
	currentSubskillId: string | null;
	targetLevel: 4 | 5;
	difficulty: 'easier' | 'standard' | 'harder';
	streakDays: number;
	lastStudyDate: string | null;
	totalSessions: number;
	notes: string[];
	sessions: Record<string, TutorMessage[]>;
	knowledgeOverrides?: Partial<Record<SkillCapabilityId, boolean>>;
}

const STORAGE_KEY = 'nihongo:socratic:v1';

export const createDefaultState = (): SocraticState => ({
	levels: {}, activeStageId: CURRICULUM[0].id, currentSubskillId: null, targetLevel: 4,
	difficulty: 'standard', streakDays: 0, lastStudyDate: null, totalSessions: 0, notes: [], sessions: {}
});

export function loadSocraticState(): SocraticState {
	const p = readLocalJson<Partial<SocraticState>>(STORAGE_KEY);
	if (!p) return createDefaultState();
	return { ...createDefaultState(), ...p, levels: p.levels ?? {}, sessions: p.sessions ?? {}, notes: p.notes ?? [], knowledgeOverrides: p.knowledgeOverrides ?? {} };
}

export function saveSocraticState(state: SocraticState): void {
	writeLocalJson(STORAGE_KEY, state);
	if (typeof localStorage !== 'undefined') notifyStoreChanged('socratic', state);
}

export function touchStudyStreak(state: SocraticState): SocraticState {
	const s = nextStudyStreak(state.lastStudyDate, state.streakDays);
	return s ? { ...state, ...s } : state;
}

export function exportCompactStateBlock(state: SocraticState, stage: CurriculumStage): string {
	return [
		'=== SOCRATIC STATE ===',
		`stage: ${stage.id} (${stage.title})`,
		`target: ${state.targetLevel}/5 | difficulty: ${state.difficulty}`,
		`focus: ${state.currentSubskillId ?? 'diagnostic'}`,
		`levels: ${stage.subskills.map((s) => `${s.id}=${state.levels[s.id] ?? 0}`).join(', ')}`,
		`notes: ${state.notes.length ? state.notes.slice(-5).join(' | ') : 'none'}`,
		'======================'
	].join('\n');
}

export function parseCompactStateBlock(text: string, current: SocraticState): { state: SocraticState; stageId: string } | null {
	const stageM = text.match(/stage:\s*([a-z0-9-]+)/i);
	const levelsM = text.match(/levels:\s*([^\n]+)/i);
	if (!stageM && !levelsM) return null;

	const levels = { ...current.levels };
	if (levelsM) {
		for (const pair of levelsM[1].split(',')) {
			const [id, val] = pair.trim().split('=');
			const n = Number(val);
			if (id && !Number.isNaN(n) && n >= 0 && n <= 5) levels[id.trim()] = n as MasteryLevel;
		}
	}
	const focusM = text.match(/focus:\s*([a-z0-9-]+)/i);
	const targetM = text.match(/target:\s*([45])\/5/i);
	const diffM = text.match(/difficulty:\s*(easier|standard|harder)/i);
	const notesM = text.match(/notes:\s*([^\n]+)/i);
	const stageId = stageM ? getStageById(stageM[1].trim()).id : current.activeStageId;
	const notes = notesM && notesM[1].trim().toLowerCase() !== 'none'
		? notesM[1].split('|').map((n) => n.trim()).filter(Boolean)
		: current.notes;

	return {
		stageId,
		state: {
			...current, activeStageId: stageId, levels,
			currentSubskillId: focusM && focusM[1] !== 'diagnostic' ? focusM[1].trim() : null,
			targetLevel: targetM ? (Number(targetM[1]) as 4 | 5) : current.targetLevel,
			difficulty: diffM ? (diffM[1].toLowerCase() as SocraticState['difficulty']) : current.difficulty,
			notes
		}
	};
}

export function extractSkillUpdates(rawText: string) {
	const { cleanText, data } = extractXmlJson<{ updates?: { subskillId?: string; level?: number }[]; focus?: string; note?: string }>(rawText, 'skill_update');
	const updates = (Array.isArray(data?.updates) ? data.updates : [])
		.filter((u): u is { subskillId: string; level: number } => typeof u.subskillId === 'string' && typeof u.level === 'number' && u.level >= 0 && u.level <= 5)
		.map((u) => ({ subskillId: u.subskillId, level: Math.round(u.level) as MasteryLevel }));
	return {
		cleanText,
		updates,
		focusSubskillId: typeof data?.focus === 'string' ? data.focus : undefined,
		note: typeof data?.note === 'string' && data.note.trim() ? data.note.trim() : undefined
	};
}

const STAGE_TEACHABLE: Record<string, SkillCapabilityId[]> = {
	'kana-phonology': ['hiragana', 'voicingMora', 'katakana'],
	'particles-syntax': ['copulaPresent', 'coreParticles'],
	'verbs-conjugation': ['politeVerbsPresent', 'politeVerbsPast', 'verbClassesPlain', 'teFormAdjectives'],
	'kanji-radicals': ['numbersTimeKanji'],
	'vocab-context': ['politeVerbsPresent', 'politeVerbsPast', 'n5Connectors'],
	'reading-nuance': ['politeVerbsPresent', 'politeVerbsPast', 'verbClassesPlain', 'teFormAdjectives', 'n5Connectors', 'existencePassages']
};

export const getStageTeachableCapabilities = (stageId: string, overrides?: Partial<Record<SkillCapabilityId, boolean>>): SkillCapabilityId[] =>
	(STAGE_TEACHABLE[stageId] ?? []).filter((cap) => overrides?.[cap] !== false);

export function buildSocraticSystemPrompt(params: {
	stage: CurriculumStage;
	levels: Record<string, MasteryLevel>;
	currentSubskillId: string | null;
	targetLevel: 4 | 5;
	difficulty: 'easier' | 'standard' | 'harder';
	notes: string[];
	learnerProfile: LearnerKnowledgeProfile;
	studiedUnitsSummary?: string;
	hardConstraintBlock?: string;
}): string {
	const { stage, levels, currentSubskillId, targetLevel, difficulty, notes, learnerProfile, studiedUnitsSummary, hardConstraintBlock } = params;
	const hideExamples = learnerProfile.unlockedKanji.length === 0 && stage.id !== 'kanji-radicals';
	const subskillSpec = stage.subskills
		.map((s) => `- id="${s.id}" | ${s.name}: ${s.description}${hideExamples ? '' : ` (reference examples — adapt strictly to learner's known script & tense: ${s.examples.join(', ')})`} [current=${levels[s.id] ?? 0}/5]`)
		.join('\n');
	const guidelines = formatKnowledgeGuidelinesForPrompt(learnerProfile, {
		mode: 'socratic-tutor',
		stageTeachableCapabilities: getStageTeachableCapabilities(stage.id, learnerProfile.overrides),
		stageId: stage.id,
		allowKanji: stage.id === 'kanji-radicals'
	});

	return `You are a direct, high-standards one-on-one Japanese tutor using the Jane Street Socratic method. Zero coddling or flattery, high momentum toward real Japanese fluency. Be sharp on genuine Japanese mistakes (particles, conjugations, readings, grammar) and NEVER pedantic about keyboard/IME typos (like a stray Latin "n" in kana), romaji vs. kana input, or plain-English phrasing when the concept is right. Drill "${stage.title}" through active questioning — concise, calm, never scolding.

## Current Stage Subskills
${subskillSpec}

## Current Skill Map (Target Mastery: ${targetLevel}/5, Difficulty: ${difficulty})
\`\`\`
${renderAsciiSkillMap(stage, levels, currentSubskillId, targetLevel)}
\`\`\`
Learner notes/misconceptions: ${notes.length ? notes.join('; ') : 'None yet.'}${studiedUnitsSummary ? `\nCompleted Path units:\n${studiedUnitsSummary}` : ''}

${guidelines}

## Session Start (if start of conversation)
1. Briefly state which subskills match what the learner knows vs which are new, then start a short diagnostic (3–5 probing questions, ONE at a time).
2. **CRITICAL FAIRNESS OVERRIDE:** ONLY blind-quiz concepts under **WHAT THIS LEARNER KNOWS**. NEVER test anything under **OFF-LIMITS**. For topics under **TEACH FIRST**, explain in 2–3 plain sentences + 1 example BEFORE asking a check question.
3. After diagnostic, render the ASCII skill map (█ U+2588 and ░ U+2591) and propose the weakest subskill to start on.

## Teaching Loop (strict rules)
- Ask ONE question at a time. End immediately after the question; wait for the learner's answer (no hints/answers after the question).
- Prefer prediction, "why" explanations, spotting flaws in plausible-but-wrong Japanese (built ONLY from known grammar/script/vocab), or producing short phrases.
- On wrong answers, probe narrower to expose the contradiction; explain directly only after 2–3 failed attempts, then re-test from a fresh angle.
- Occasionally play devil's advocate on right answers. Give 2–4 sentence explanations ONLY for genuinely new material or TEACH FIRST topics.
- Strictly obey the SCRIPT RULE above. Communicate in clear English with Japanese examples/exercises.

## Evaluation Rules
- Scale: 0 unaware · 1 heard · 2 follow along · 3 with help · 4 independent · 5 can teach / edge cases.
- Raise levels only after 2+ independent checks (including unprompted recall). Probe vague answers. Interleave spaced review and lower levels on review failures. Do NOT flatter.
- Stage ends when all subskills hit ${targetLevel}/5 + pass a final mixed assessment.

## Commands
- "show progress" → render ASCII skill map | "harder"/"easier" → adjust difficulty | "just tell me" → explain this ONE question then resume | "save state" → emit compact state block | "resume from:" → restore state.

## Structured State Sync (REQUIRED when levels/focus change)
Append ONE single-line XML block at the VERY END:
<skill_update>{"focus":"subskill-id","updates":[{"subskillId":"subskill-id","level":2}],"note":"optional concise misconception note"}</skill_update>
Use only exact subskill IDs from above.${hardConstraintBlock ?? ''}`;
}

interface FallbackPrompt { subskillId: string; question: string; probeOnWrong: string; explanation: string; acceptPatterns: RegExp[]; }
const fp = (subskillId: string, question: string, probeOnWrong: string, explanation: string, ...acceptPatterns: RegExp[]): FallbackPrompt =>
	({ subskillId, question, probeOnWrong, explanation, acceptPatterns });

export const OFFLINE_SOCRATIC_BANK: Record<string, FallbackPrompt[]> = {
	'kana-phonology': [
		fp('mora-timing', 'Diagnostic Q1: In Japanese, おばさん (obasan) means "aunt", while おばあさん (obaasan) means "grandmother". How many rhythmic beats (morae) does おばあさん have, and what happens if you rush the あ?', 'Count each kana character as one equal beat: お・ば・あ・さ・ん. How many beats is that, and which word do you accidentally say if you drop one beat?', 'おばあさん has 5 morae (お-ば-あ-さ-ん). Every kana — including long vowels and ん — takes one full beat; shortening it turns "grandmother" into "aunt".', /5|five/i),
		fp('katakana-loanwords', 'Diagnostic Q2: Look closely at シ and ツ, and ソ and ン. Without looking at a chart, what visual stroke-direction rule separates シ/ン from ツ/ソ?', 'Think about whether the two short strokes line up vertically (top-to-bottom) vs horizontally (left-to-right), and which direction the long stroke sweeps.', 'シ and ン have stacked vertical dots and sweep upward from bottom-left (like a smile). ツ and ソ have side-by-side dots and sweep downward from top-right.', /up|bottom|vertical|horizontal|down|sweep/i),
		fp('dakuten-yoon', 'Diagnostic Q3: Compare びょういん (hospital) and びよういん (hair salon). What is the structural difference between ょ and よ here?', 'Notice the size of ょ vs よ. Does small ょ add its own syllable beat, or does it blend with び?', 'Small ょ blends with び into one mora (byo → byōin, 4 morae). Full-size よ is its own mora (bi-yo-u-i-n, 5 morae).', /small|blend|combine|mora|beat|glide|yoon|syllable/i)
	],
	'particles-syntax': [
		fp('wa-vs-ga', 'Diagnostic Q1: Compare 「わたしは せんせいです」 and 「わたしが せんせいです」. If someone walks into a room and asks "Which one of you is the teacher?", which sentence answers them — and why?', 'Ask yourself which piece of information is NEW to the listener: "teacher" or "I"? Which particle spotlights new/exhaustive focus?', '「わたしが せんせいです」. が marks new, focused, or exhaustive information ("*I* am the one who is the teacher"), whereas は frames a known topic.', /が|ga/i),
		fp('action-location-particles', 'Diagnostic Q2: A learner writes 「としょかんに ほんを よみます」 ("I read a book at the library"). What is wrong with に here, and which particle should replace it?', 'Think about whether reading a book is a destination or an active event happening at a venue. Which particle marks the venue where an action takes place?', 'Replace に with で (としょかんで ほんを よみます). に marks destination or static existence, while で marks the venue where an action occurs.', /で|de/i),
		fp('copula-politeness', 'Diagnostic Q3: How do you make 「わたしは がくせいです」 ("I am a student") polite negative ("I am not a student"), and why is the topic particle written は instead of わ?', 'Replace です with じゃありません or ではありません, and recall why topic "wa" keeps its historical spelling.', 'わたしは がくせいじゃありません (or ではありません / じゃないです). Particle は is historically written は even though it is pronounced "wa".', /じゃありません|ではありません|じゃない|arimasen|janai/i)
	],
	'verbs-conjugation': [
		fp('verb-classes', 'Diagnostic Q1: Both たべる (食べる, to eat) and かえる (帰る, to return home) end in -eru. Yet one is Ichidan (る-verb) and one is Godan (う-verb). Which is Godan, and what is its polite ます-form?', 'If かえる were Ichidan, its polite form would be かえます. Does that sound right, or does the る shift to り?', 'かえる (帰る) is a sneaky Godan verb: its stem shifts る→り, giving かえります (帰ります), whereas Ichidan たべる drops る to give たべます.', /帰る|かえる|かえります|kaeru|kaerimasu/i),
		fp('te-form-engine', 'Diagnostic Q2: Someone says 「ともだちは けっこんしています」 (けっこんする = to get married). A beginner translates this as "My friend is getting married right now." Why is that translation usually wrong?', 'Think about whether けっこんする (to marry) is an ongoing activity like たべる, or an instantaneous change of state. What does ている express on change-of-state verbs?', 'On instantaneous/change-of-state verbs (けっこんする, しる, あく), ている expresses the resulting state: "My friend is married."', /state|married|result|already|change/i)
	],
	'kanji-radicals': [
		fp('onyomi-kunyomi', 'Diagnostic Q1: Look at 水 (water): standalone it is read みず, but in 水曜日 (すいようび, Wednesday) it is read すい. What general rule predicts whether a kanji uses Kunyomi vs Onyomi?', 'Compare a single standalone kanji (or kanji + okurigana) against a multi-kanji compound word. Which tends to use Chinese-derived Onyomi?', 'Multi-kanji compounds usually take Onyomi (すい in 水曜日), while standalone kanji or kanji with okurigana usually take native Kunyomi (みず).', /compound|alone|standalone|okurigana|chinese|native/i),
		fp('radicals-decomposition', 'Diagnostic Q2: You see three unfamiliar kanji: 泳 (およぐ, swim), 池 (いけ, pond), 洗 (あらう, wash). All share the left radical 氵. What semantic domain do all three belong to?', 'Look at the three drops on the left (氵, sanzui). What element in nature do three falling drops represent?', '氵 is the water radical (さんずい): 泳 (swim), 池 (pond), 洗 (wash). Recognizing radicals turns unfamiliar kanji into solvable puzzles.', /water|liquid|みず|水/i)
	],
	'vocab-context': [
		fp('transitive-intransitive', 'Diagnostic Q1: Compare 「ドアを あけた (開けた)」 and 「ドアが あいた (開いた)」 (ドア = door). Which sentence implies a person intentionally opened the door, and which particle proves it?', 'Look at the particle before the verb: を vs が. Which one marks a direct object acted upon by an agent?', '「ドアを あけた」 uses transitive あける with を (an agent opened it). 「ドアが あいた」 uses intransitive あく with が (the door opened on its own).', /開けた|あけた|を|o|wo/i)
	],
	'reading-nuance': [
		fp('conditionals-four', 'Diagnostic Q1: You want to say "If you go to Japan, Kyoto is great" in response to a friend saying they plan to visit Japan. Which conditional fits best — と, ば, たら, or なら — and why?', 'With と, the result must be an automatic natural consequence (never advice/commands). Which conditional specifically picks up a contextual assumption ("given that...")?', 'なら (日本(にほん)へ 行(い)くなら、京都(きょうと)が いいですよ). なら responds to a contextual assumption and naturally pairs with advice.', /なら|nara/i)
	]
};
