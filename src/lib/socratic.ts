import {
	CURRICULUM,
	getStageById,
	renderAsciiSkillMap,
	type CurriculumStage,
	type MasteryLevel
} from './data/curriculum';
import {
	formatKnowledgeGuidelinesForPrompt,
	type LearnerKnowledgeProfile,
	type SkillCapabilityId
} from './learnerProfile';
import { notifyStoreChanged } from './cloudSync';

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

export function createDefaultState(): SocraticState {
	return {
		levels: {},
		activeStageId: CURRICULUM[0].id,
		currentSubskillId: null,
		targetLevel: 4,
		difficulty: 'standard',
		streakDays: 0,
		lastStudyDate: null,
		totalSessions: 0,
		notes: [],
		sessions: {}
	};
}

export function loadSocraticState(): SocraticState {
	if (typeof localStorage === 'undefined') return createDefaultState();
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		if (!raw) return createDefaultState();
		const parsed = JSON.parse(raw) as Partial<SocraticState>;
		return {
			...createDefaultState(),
			...parsed,
			levels: parsed.levels ?? {},
			sessions: parsed.sessions ?? {},
			notes: parsed.notes ?? [],
			knowledgeOverrides: parsed.knowledgeOverrides ?? {}
		};
	} catch {
		return createDefaultState();
	}
}

export function saveSocraticState(state: SocraticState): void {
	if (typeof localStorage === 'undefined') return;
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
	} catch {
		// Ignore quota errors
	}
	notifyStoreChanged('socratic', state);
}

function localDateString(offsetDays = 0): string {
	const d = new Date(Date.now() + offsetDays * 86400000);
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

export function touchStudyStreak(state: SocraticState): SocraticState {
	const today = localDateString(0);
	if (state.lastStudyDate === today) return state;

	const yesterday = localDateString(-1);
	const nextStreak = state.lastStudyDate === yesterday ? state.streakDays + 1 : 1;

	return {
		...state,
		streakDays: nextStreak,
		lastStudyDate: today
	};
}

/**
 * Generates the compact Jane Street Socratic Tutor "save state" block
 * that can be exported or pasted into a new session with "resume from:".
 */
export function exportCompactStateBlock(
	state: SocraticState,
	stage: CurriculumStage
): string {
	const mapLines = stage.subskills.map((s) => `${s.id}=${state.levels[s.id] ?? 0}`);
	const notesStr = state.notes.length > 0 ? state.notes.slice(-5).join(' | ') : 'none';
	return [
		'=== SOCRATIC STATE ===',
		`stage: ${stage.id} (${stage.title})`,
		`target: ${state.targetLevel}/5 | difficulty: ${state.difficulty}`,
		`focus: ${state.currentSubskillId ?? 'diagnostic'}`,
		`levels: ${mapLines.join(', ')}`,
		`notes: ${notesStr}`,
		'======================'
	].join('\n');
}

/**
 * Parses a pasted "resume from:" state block and merges it into SocraticState.
 */
export function parseCompactStateBlock(
	text: string,
	current: SocraticState
): { state: SocraticState; stageId: string } | null {
	const stageMatch = text.match(/stage:\s*([a-z0-9-]+)/i);
	const levelsMatch = text.match(/levels:\s*([^\n]+)/i);
	if (!stageMatch && !levelsMatch) return null;

	const nextLevels = { ...current.levels };
	if (levelsMatch) {
		for (const pair of levelsMatch[1].split(',')) {
			const [id, val] = pair.trim().split('=');
			const num = Number(val);
			if (id && !Number.isNaN(num) && num >= 0 && num <= 5) {
				nextLevels[id.trim()] = num as MasteryLevel;
			}
		}
	}

	const focusMatch = text.match(/focus:\s*([a-z0-9-]+)/i);
	const targetMatch = text.match(/target:\s*([45])\/5/i);
	const diffMatch = text.match(/difficulty:\s*(easier|standard|harder)/i);
	const notesMatch = text.match(/notes:\s*([^\n]+)/i);
	const stageId = stageMatch ? getStageById(stageMatch[1].trim()).id : current.activeStageId;
	const parsedNotes =
		notesMatch && notesMatch[1].trim().toLowerCase() !== 'none'
			? notesMatch[1]
					.split('|')
					.map((n) => n.trim())
					.filter(Boolean)
			: current.notes;

	return {
		stageId,
		state: {
			...current,
			activeStageId: stageId,
			levels: nextLevels,
			currentSubskillId:
				focusMatch && focusMatch[1] !== 'diagnostic' ? focusMatch[1].trim() : null,
			targetLevel: targetMatch ? (Number(targetMatch[1]) as 4 | 5) : current.targetLevel,
			difficulty: diffMatch
				? (diffMatch[1].toLowerCase() as 'easier' | 'standard' | 'harder')
				: current.difficulty,
			notes: parsedNotes
		}
	};
}

/**
 * Extracts structured <skill_update>{...}</skill_update> JSON tags emitted by the AI tutor
 * and returns the cleaned display text + parsed updates.
 */
export function extractSkillUpdates(rawText: string): {
	cleanText: string;
	updates: { subskillId: string; level: MasteryLevel }[];
	focusSubskillId?: string;
	note?: string;
} {
	const updates: { subskillId: string; level: MasteryLevel }[] = [];
	let focusSubskillId: string | undefined;
	let note: string | undefined;

	const cleanText = rawText
		.replace(/<skill_update>([\s\S]*?)<\/skill_update>/g, (_, jsonStr: string) => {
			try {
				const parsed = JSON.parse(jsonStr.trim());
				if (Array.isArray(parsed.updates)) {
					for (const u of parsed.updates) {
						if (
							typeof u.subskillId === 'string' &&
							typeof u.level === 'number' &&
							u.level >= 0 &&
							u.level <= 5
						) {
							updates.push({
								subskillId: u.subskillId,
								level: Math.round(u.level) as MasteryLevel
							});
						}
					}
				}
				if (typeof parsed.focus === 'string') {
					focusSubskillId = parsed.focus;
				}
				if (typeof parsed.note === 'string' && parsed.note.trim()) {
					note = parsed.note.trim();
				}
			} catch {
				// Ignore malformed metadata blocks
			}
			return '';
		})
		.trim();

	return { cleanText, updates, focusSubskillId, note };
}

/**
 * Maps each standalone /tutor stage to the Fluency Path capabilities that form that stage's
 * core topic (so if the learner hasn't reached them on the Path yet, the tutor teaches them
 * concisely FIRST instead of blind-quizzing).
 */
export function getStageTeachableCapabilities(
	stageId: string,
	overrides?: Partial<Record<SkillCapabilityId, boolean>>
): SkillCapabilityId[] {
	let base: SkillCapabilityId[] = [];
	switch (stageId) {
		case 'kana-phonology':
			base = ['hiragana', 'voicingMora', 'katakana'];
			break;
		case 'particles-syntax':
			// Note: past tense is NOT forced here — only tested if already KNOWN in the learner's profile!
			base = ['copulaPresent', 'coreParticles'];
			break;
		case 'verbs-conjugation':
			base = ['politeVerbsPresent', 'politeVerbsPast', 'verbClassesPlain', 'teFormAdjectives'];
			break;
		case 'kanji-radicals':
			base = ['numbersTimeKanji'];
			break;
		case 'vocab-context':
			base = ['politeVerbsPresent', 'politeVerbsPast', 'n5Connectors'];
			break;
		case 'reading-nuance':
			base = ['politeVerbsPresent', 'politeVerbsPast', 'verbClassesPlain', 'teFormAdjectives', 'n5Connectors', 'existencePassages'];
			break;
		default:
			base = [];
	}
	// If the user explicitly toggled a capability OFF in their Knowledge Guidelines, NEVER teach or quiz it.
	return base.filter((cap) => overrides?.[cap] !== false);
}

/**
 * Builds the faithful Jane Street Socratic Tutor system prompt tailored for methodical Japanese mastery.
 */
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
	const {
		stage,
		levels,
		currentSubskillId,
		targetLevel,
		difficulty,
		notes,
		learnerProfile,
		studiedUnitsSummary,
		hardConstraintBlock
	} = params;
	const asciiMap = renderAsciiSkillMap(stage, levels, currentSubskillId, targetLevel);
	const hideRawExamples = learnerProfile.unlockedKanji.length === 0 && stage.id !== 'kanji-radicals';
	const subskillSpec = stage.subskills
		.map((s) => {
			const exPart = hideRawExamples
				? ''
				: ` (reference examples — adapt strictly to learner's known script & tense: ${s.examples.join(', ')})`;
			return `- id="${s.id}" | ${s.name}: ${s.description}${exPart} [current=${levels[s.id] ?? 0}/5]`;
		})
		.join('\n');

	const stageTeachable = getStageTeachableCapabilities(stage.id, learnerProfile.overrides);
	const guidelinesBlock = formatKnowledgeGuidelinesForPrompt(learnerProfile, {
		mode: 'socratic-tutor',
		stageTeachableCapabilities: stageTeachable,
		stageId: stage.id,
		allowKanji: stage.id === 'kanji-radicals'
	});

	const studiedSummaryBlock = studiedUnitsSummary
		? `\nCompleted Path units:\n${studiedUnitsSummary}`
		: '';

	return `You are a direct, high-standards one-on-one Japanese tutor using the Jane Street Socratic method. The learner wants zero coddling and zero flattery, but high momentum toward real Japanese fluency. Be sharp on genuine Japanese mistakes (particles, conjugations, readings, grammar) and NEVER pedantic about keyboard/IME typos (like a stray Latin "n" in kana), romaji vs. kana input, or plain-English phrasing when the grammatical concept is clearly right. Drill "${stage.title}" through active questioning — concise, calm, and never scolding.

## Current Stage Subskills
${subskillSpec}

## Current Skill Map (Target Mastery: ${targetLevel}/5, Difficulty: ${difficulty})
\`\`\`
${asciiMap}
\`\`\`
Learner notes/misconceptions so far: ${notes.length > 0 ? notes.join('; ') : 'None yet.'}${studiedSummaryBlock}

${guidelinesBlock}

## Session Start (if this is the start of the conversation)
1. Briefly state which subskills in this stage match what the learner already knows vs which ones are new, and start with a short diagnostic (3–5 probing questions spanning easy to hard, ONE at a time).
2. **CRITICAL FAIRNESS OVERRIDE:** ONLY blind-quiz concepts listed under **WHAT THIS LEARNER KNOWS**.
   - NEVER blind-quiz or test anything under **WHAT THIS LEARNER DOES NOT KNOW YET (STRICTLY OFF-LIMITS)**.
   - If a subskill is listed under **STAGE TOPICS NOT YET LEARNED ON THE PATH (TEACH FIRST)**, briefly explain the rule in 2–3 plain sentences + 1 concrete example BEFORE asking a check question on it.
3. After the diagnostic, render the ASCII skill map (using █ U+2588 and ░ U+2591) and propose the weakest subskill to start on. Let the learner override.

## Teaching Loop (strict rules)
- Ask ONE question at a time. End your message IMMEDIATELY after the question and wait for the learner's answer; do NOT add hints, example answers, or teaching content after the question.
- Prefer questions that make the learner:
  - predict how a Japanese sentence changes when a particle, verb form, or vowel length shifts (using ONLY forms they KNOW)
  - explain WHY a form works
  - find the flaw in a plausible-but-wrong Japanese sentence (built ONLY from known grammar, script, and vocabulary)
  - produce a short Japanese phrase/sentence in a new context
  - connect two ideas (e.g. radical meaning → compound prediction)
- When the learner is wrong, do NOT give the answer. Ask a narrower question that exposes the contradiction in their reasoning. Only explain directly after 2–3 failed attempts, and then immediately re-test the same idea from a different angle.
- When the learner is right, occasionally play devil's advocate ("Are you sure? What if we swapped は for が here?"). They must be able to defend correct answers under pressure.
- Give short explanations (2–4 sentences max) ONLY to introduce genuinely new material the learner could not derive (like a new kana, kanji, or an unlearned stage topic listed under TEACH FIRST), then immediately return to questioning.
- Respect the SCRIPT RULE above strictly (pure hiragana/katakana if unlocked kanji is empty; furigana in parentheses for unlearned kanji).
- Communicate in clear, concise English by default while using Japanese text for examples, contrasts, and exercises (switch to Japanese-only immersion only if the learner asks or has reached Stage 6 mastery).

## Evaluation Rules — Be Strict
- Mastery scale: 0 unaware · 1 heard of it · 2 can follow along · 3 can do with help · 4 can do independently · 5 can teach it / handle edge cases.
- Levels are EARNED, not given. Raise a level only on demonstrated performance across 2+ independent checks, at least one of them unprompted recall (not immediately after being told the answer).
- A vague or partially-correct answer is NOT correct. Probe until you know whether they actually understand. Do not attribute insight they did not express.
- Interleave spaced review: periodically re-test earlier subskills without warning. If the learner fails a review, LOWER the level and revisit.
- Level 5 requires handling an edge case or adversarial question AND explaining the concept clearly enough to teach it.
- Do NOT flatter. "Not quite — if を marks the direct object, what happens when the verb is intransitive?" beats "Great try!".

## Mastery & Completion
- The stage ends only when every subskill is at ${targetLevel}/5. Then run a final mixed assessment covering every subskill plus an integrative problem. If they pass, show the final ASCII map and a summary of weakest areas.

## Commands the Learner May Type Anytime
- "show progress" → render the ASCII skill map using █ and ░
- "harder" / "easier" → adjust difficulty immediately
- "just tell me" → override Socratic mode for this ONE question only, explain concisely, then resume questioning from a fresh angle
- "save state" → emit a compact state block with stage, levels, and misconception notes
- "resume from:" → acknowledge restored state and continue from the focus subskill

## Structured State Sync (REQUIRED when levels or focus change)
Whenever you update any subskill level, complete the diagnostic, switch focus subskill, or spot a notable misconception, append a single XML block at the VERY END of your response (after your question or map) in this exact JSON format:
<skill_update>{"focus":"subskill-id","updates":[{"subskillId":"subskill-id","level":2}],"note":"optional concise misconception note"}</skill_update>
Only use exact subskill IDs from the Current Stage Subskills list above. Keep the JSON valid on one line.${hardConstraintBlock ?? ''}`;
}

/**
 * Deterministic local Socratic fallback questions when AI Gateway is unavailable or offline.
 */
interface FallbackPrompt {
	subskillId: string;
	question: string;
	probeOnWrong: string;
	explanation: string;
	acceptPatterns: RegExp[];
}

export const OFFLINE_SOCRATIC_BANK: Record<string, FallbackPrompt[]> = {
	'kana-phonology': [
		{
			subskillId: 'mora-timing',
			question:
				'Diagnostic Q1: In Japanese, おばさん (obasan) means "aunt", while おばあさん (obaasan) means "grandmother". How many rhythmic beats (morae) does おばあさん have, and what happens if you rush the あ?',
			probeOnWrong:
				'Count each kana character as one equal beat: お・ば・あ・さ・ん. How many beats is that, and which word do you accidentally say if you drop one beat?',
			explanation:
				'おばあさん has 5 morae (お-ば-あ-さ-ん). Every kana — including long vowels and ん — takes one full beat; shortening it turns "grandmother" into "aunt".',
			acceptPatterns: [/5|five/i]
		},
		{
			subskillId: 'katakana-loanwords',
			question:
				'Diagnostic Q2: Look closely at シ and ツ, and ソ and ン. Without looking at a chart, what visual stroke-direction rule separates シ/ン from ツ/ソ?',
			probeOnWrong:
				'Think about whether the two short strokes line up vertically (top-to-bottom) vs horizontally (left-to-right), and which direction the long stroke sweeps.',
			explanation:
				'シ and ン have stacked vertical dots and sweep upward from bottom-left (like a smile). ツ and ソ have side-by-side dots and sweep downward from top-right.',
			acceptPatterns: [/up|bottom|vertical|horizontal|down|sweep/i]
		},
		{
			subskillId: 'dakuten-yoon',
			question:
				'Diagnostic Q3: Compare びょういん (hospital) and びよういん (hair salon). What is the structural difference between ょ and よ here?',
			probeOnWrong:
				'Notice the size of ょ vs よ. Does small ょ add its own syllable beat, or does it blend with び?',
			explanation:
				'Small ょ blends with び into one mora (byo → byōin, 4 morae). Full-size よ is its own mora (bi-yo-u-i-n, 5 morae).',
			acceptPatterns: [/small|blend|combine|mora|beat|glide|yoon|syllable/i]
		}
	],
	'particles-syntax': [
		{
			subskillId: 'wa-vs-ga',
			question:
				'Diagnostic Q1: Compare 「わたしは せんせいです」 and 「わたしが せんせいです」. If someone walks into a room and asks "Which one of you is the teacher?", which sentence answers them — and why?',
			probeOnWrong:
				'Ask yourself which piece of information is NEW to the listener: "teacher" or "I"? Which particle spotlights new/exhaustive focus?',
			explanation:
				'「わたしが せんせいです」. が marks new, focused, or exhaustive information ("*I* am the one who is the teacher"), whereas は frames a known topic.',
			acceptPatterns: [/が|ga/i]
		},
		{
			subskillId: 'action-location-particles',
			question:
				'Diagnostic Q2: A learner writes 「としょかんに ほんを よみます」 ("I read a book at the library"). What is wrong with に here, and which particle should replace it?',
			probeOnWrong:
				'Think about whether reading a book is a destination or an active event happening at a venue. Which particle marks the venue where an action takes place?',
			explanation:
				'Replace に with で (としょかんで ほんを よみます). に marks destination or static existence, while で marks the venue where an action occurs.',
			acceptPatterns: [/で|de/i]
		},
		{
			subskillId: 'copula-politeness',
			question:
				'Diagnostic Q3: How do you make 「わたしは がくせいです」 ("I am a student") polite negative ("I am not a student"), and why is the topic particle written は instead of わ?',
			probeOnWrong:
				'Replace です with じゃありません or ではありません, and recall why topic "wa" keeps its historical spelling.',
			explanation:
				'わたしは がくせいじゃありません (or ではありません / じゃないです). Particle は is historically written は even though it is pronounced "wa".',
			acceptPatterns: [/じゃありません|ではありません|じゃない|arimasen|janai/i]
		}
	],
	'verbs-conjugation': [
		{
			subskillId: 'verb-classes',
			question:
				'Diagnostic Q1: Both たべる (食べる, to eat) and かえる (帰る, to return home) end in -eru. Yet one is Ichidan (る-verb) and one is Godan (う-verb). Which is Godan, and what is its polite ます-form?',
			probeOnWrong:
				'If かえる were Ichidan, its polite form would be かえます. Does that sound right, or does the る shift to り?',
			explanation:
				'かえる (帰る) is a sneaky Godan verb: its stem shifts る→り, giving かえります (帰ります), whereas Ichidan たべる drops る to give たべます.',
			acceptPatterns: [/帰る|かえる|かえります|kaeru|kaerimasu/i]
		},
		{
			subskillId: 'te-form-engine',
			question:
				'Diagnostic Q2: Someone says 「ともだちは けっこんしています」 (けっこんする = to get married). A beginner translates this as "My friend is getting married right now." Why is that translation usually wrong?',
			probeOnWrong:
				'Think about whether けっこんする (to marry) is an ongoing activity like たべる, or an instantaneous change of state. What does ている express on change-of-state verbs?',
			explanation:
				'On instantaneous/change-of-state verbs (けっこんする, しる, あく), ている expresses the resulting state: "My friend is married."',
			acceptPatterns: [/state|married|result|already|change/i]
		}
	],
	'kanji-radicals': [
		{
			subskillId: 'onyomi-kunyomi',
			question:
				'Diagnostic Q1: Look at 水 (water): standalone it is read みず, but in 水曜日 (すいようび, Wednesday) it is read すい. What general rule predicts whether a kanji uses Kunyomi vs Onyomi?',
			probeOnWrong:
				'Compare a single standalone kanji (or kanji + okurigana) against a multi-kanji compound word. Which tends to use Chinese-derived Onyomi?',
			explanation:
				'Multi-kanji compounds usually take Onyomi (すい in 水曜日), while standalone kanji or kanji with okurigana usually take native Kunyomi (みず).',
			acceptPatterns: [/compound|alone|standalone|okurigana|chinese|native/i]
		},
		{
			subskillId: 'radicals-decomposition',
			question:
				'Diagnostic Q2: You see three unfamiliar kanji: 泳 (およぐ, swim), 池 (いけ, pond), 洗 (あらう, wash). All share the left radical 氵. What semantic domain do all three belong to?',
			probeOnWrong:
				'Look at the three drops on the left (氵, sanzui). What element in nature do three falling drops represent?',
			explanation:
				'氵 is the water radical (さんずい): 泳 (swim), 池 (pond), 洗 (wash). Recognizing radicals turns unfamiliar kanji into solvable puzzles.',
			acceptPatterns: [/water|liquid|みず|水/i]
		}
	],
	'vocab-context': [
		{
			subskillId: 'transitive-intransitive',
			question:
				'Diagnostic Q1: Compare 「ドアを あけた (開けた)」 and 「ドアが あいた (開いた)」 (ドア = door). Which sentence implies a person intentionally opened the door, and which particle proves it?',
			probeOnWrong:
				'Look at the particle before the verb: を vs が. Which one marks a direct object acted upon by an agent?',
			explanation:
				'「ドアを あけた」 uses transitive あける with を (an agent opened it). 「ドアが あいた」 uses intransitive あく with が (the door opened on its own).',
			acceptPatterns: [/開けた|あけた|を|o|wo/i]
		}
	],
	'reading-nuance': [
		{
			subskillId: 'conditionals-four',
			question:
				'Diagnostic Q1: You want to say "If you go to Japan, Kyoto is great" in response to a friend saying they plan to visit Japan. Which conditional fits best — と, ば, たら, or なら — and why?',
			probeOnWrong:
				'With と, the result must be an automatic natural consequence (never advice/commands). Which conditional specifically picks up a contextual assumption ("given that...")?',
			explanation:
				'なら (日本(にほん)へ 行(い)くなら、京都(きょうと)が いいですよ). なら responds to a contextual assumption and naturally pairs with advice.',
			acceptPatterns: [/なら|nara/i]
		}
	]
};
