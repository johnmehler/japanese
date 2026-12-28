export type MasteryLevel = 0 | 1 | 2 | 3 | 4 | 5;

export interface Subskill {
	id: string;
	name: string;
	shortName: string;
	description: string;
	examples: string[];
}

export interface CurriculumStage {
	id: string;
	number: number;
	title: string;
	japaneseTitle: string;
	jlpt: string;
	summary: string;
	recommendedDrill?: '/letters' | '/vocab' | '/kanji' | '/verbs';
	subskills: Subskill[];
}

export const LEVEL_LABELS: Record<MasteryLevel, string> = {
	0: 'unaware',
	1: 'heard of it',
	2: 'can follow along',
	3: 'can do with help',
	4: 'independent',
	5: 'mastered / can teach'
};

export const CURRICULUM: CurriculumStage[] = [
	{
		id: 'kana-phonology',
		number: 1,
		title: 'Kana & Sound System',
		japaneseTitle: '仮名・音韻',
		jlpt: 'Pre-N5',
		summary:
			'Master both phonetic scripts, voiced/palatalized sounds, mora timing, and pitch accent intuition before leaning on romaji.',
		recommendedDrill: '/letters',
		subskills: [
			{
				id: 'hiragana-basic',
				name: 'Hiragana Gojūon (あ–ん)',
				shortName: 'Hiragana basic',
				description: 'Instant recognition and production of all 46 base hiragana characters.',
				examples: ['あ・い・う・え・お', 'ぬ vs め', 'わ vs れ vs ね']
			},
			{
				id: 'katakana-loanwords',
				name: 'Katakana & Loanwords (ア–ン)',
				shortName: 'Katakana & loans',
				description: 'Reading katakana and decoding English loanwords & long-vowel ー marks.',
				examples: ['シ vs ツ', 'ソ vs ン', 'コーヒー・レストラン']
			},
			{
				id: 'dakuten-yoon',
				name: 'Dakuten, Handakuten & Yōon',
				shortName: 'Voicing & yōon',
				description: 'Systematic voicing pairs (か→が, は→ば/ぱ) and contracted glides (きゃ・しょ・ちゅ).',
				examples: ['きょ vs きよ', 'びょういん vs びよういん']
			},
			{
				id: 'mora-timing',
				name: 'Mora Timing, Long Vowels & Sokuon',
				shortName: 'Mora & geminates',
				description: 'Distinguishing single vs doubled vowels and small っ pauses that change meaning.',
				examples: ['おばさん vs おばあさん', 'きて vs きって', 'えいご (ei→ē)']
			},
			{
				id: 'pitch-accent',
				name: 'Pitch Accent & Pronunciation Intuition',
				shortName: 'Pitch accent',
				description: 'Understanding high/low pitch drops (平板・頭高・中高・尾高) and homophone contrast.',
				examples: ['はし (bridge vs chopsticks)', 'あめ (rain vs candy)']
			}
		]
	},
	{
		id: 'particles-syntax',
		number: 2,
		title: 'Sentence Architecture & Particles',
		japaneseTitle: '助詞・文型',
		jlpt: 'JLPT N5',
		summary:
			'Internalize Japanese head-final (SOV) structure and reason precisely about particles rather than translating English prepositions.',
		subskills: [
			{
				id: 'copula-politeness',
				name: 'Copula & Politeness (だ・です)',
				shortName: 'Copula & register',
				description: 'Plain vs polite noun/na-adj predicates in present and past (affirmative and negative).',
				examples: ['学生です / 学生でした', 'じゃない / じゃありません / じゃありませんでした']
			},
			{
				id: 'wa-vs-ga',
				name: 'Topic は vs Subject が',
				shortName: 'は vs が contrast',
				description: 'Information structure: known topic/contrast (は) vs new focus, exhaustive listing, and subordinate clauses (が).',
				examples: ['私は田中です vs 私が田中です', '象は鼻が長い']
			},
			{
				id: 'action-location-particles',
				name: 'Action & Location (を・に・で・へ)',
				shortName: 'を・に・で・へ',
				description: 'Distinguishing destination/existence (に) from event location/means (で) and direct objects (を).',
				examples: ['駅にいる vs 駅で待つ', '東京に行く vs 東京へ行く']
			},
			{
				id: 'connecting-particles',
				name: 'Possession, Listing & Bounds (の・と・や・も・から・まで)',
				shortName: 'の・と・や・も',
				description: 'Exhaustive (と) vs non-exhaustive (や) listing, inclusive も, and time/space bounds.',
				examples: ['日本語の本', 'パンと卵 vs パンや卵', '9時から5時まで']
			},
			{
				id: 'questions-kosoado',
				name: 'Questions, Kosoado & の-Nominalizer',
				shortName: 'こそあど & の',
				description: 'Demonstrative distance systems (こ・そ・あ・ど) and turning clauses into nouns with の.',
				examples: ['これ・それ・あれ・どれ', '赤いのが好き', 'どこへ行きますか']
			}
		]
	},
	{
		id: 'verbs-conjugation',
		number: 3,
		title: 'Verbs, Conjugation & Core Grammar',
		japaneseTitle: '動詞・活用',
		jlpt: 'JLPT N5–N4',
		summary:
			'Build mechanical fluency in Japanese verb stem transformations, the て-form engine, adjectives, and directional giving/receiving.',
		recommendedDrill: '/verbs',
		subskills: [
			{
				id: 'verb-classes',
				name: 'Verb Classes (Ichidan, Godan, Irregular)',
				shortName: 'Verb classes',
				description: 'Diagnosing る-verbs vs う-verbs (including tricky -eru/-iru godan verbs like 帰る・走る・入る).',
				examples: ['食べる (ichidan)', '帰る (godan!)', 'する・来る']
			},
			{
				id: 'polite-plain-tense',
				name: 'Polite vs Plain & Negation (ます・ない・た)',
				shortName: 'ます・ない・た',
				description: 'Deriving polite, plain negative, and past forms directly from dictionary form stems.',
				examples: ['書く→書かない→書いた', '行く→行った (exception)']
			},
			{
				id: 'te-form-engine',
				name: 'The Te-Form Engine (て・ている・てください)',
				shortName: 'Te-form engine',
				description: 'Sound-change rules (う/つ/る→って, む/ぶ/ぬ→んで, く→いて) and progressive/resultative ている.',
				examples: ['結婚している (state!)', '窓が開いている', '食べてもいい']
			},
			{
				id: 'adjectives-system',
				name: 'Adjectives: い-adj vs な-adj',
				shortName: 'い vs な adj',
				description: 'Conjugating い-adjectives like verbs, spotting impostors (きれい・有名), and forming adverbs (く / に).',
				examples: ['きれいじゃない', '静かに話す', '速く走る', 'いい→よかった']
			},
			{
				id: 'existence-giving',
				name: 'Existence & Giving/Receiving (いる/ある・あげる/もらう/くれる)',
				shortName: 'Existence & giving',
				description: 'Animate vs inanimate existence and speaker-centered perspective in giving/receiving verbs.',
				examples: ['友達が私に本をくれた', '友達に本をもらった']
			}
		]
	},
	{
		id: 'kanji-radicals',
		number: 4,
		title: 'Essential Kanji & Radicals',
		japaneseTitle: '漢字・部首',
		jlpt: 'JLPT N5–N4',
		summary:
			'Stop brute-forcing strokes: decompose kanji into semantic radicals and phonetic components to predict meanings and readings.',
		recommendedDrill: '/kanji',
		subskills: [
			{
				id: 'kanji-numbers-time',
				name: 'Numbers, Counters & Time Kanji',
				shortName: 'Time & numbers',
				description: 'Reading calendar, clock, and counter sound changes (euphonic rendaku & sokuon).',
				examples: ['一日 (ついたち vs いちにち)', '四時 (よじ)', '三百 (さんびゃく)']
			},
			{
				id: 'kanji-nature-people',
				name: 'People, Nature & Everyday Nouns',
				shortName: 'Nature & people',
				description: 'Core pictographs and ideographs that double as high-frequency building blocks.',
				examples: ['人・山・川・水・木・火', '休 (person + tree)', '明 (sun + moon)']
			},
			{
				id: 'kanji-verbs-adj',
				name: 'Core Action & Adjective Kanji',
				shortName: 'Action kanji',
				description: 'Pairing kanji stems with okurigana (送り仮名) to distinguish words and parts of speech.',
				examples: ['行く・来る・見る・食べる', '大きい・新しい・高い']
			},
			{
				id: 'onyomi-kunyomi',
				name: 'Onyomi vs Kunyomi & Compound Intuition',
				shortName: 'On vs Kun readings',
				description: 'Predicting when a kanji takes Chinese-derived onyomi (熟語) vs native kunyomi (standalone/okurigana).',
				examples: ['水 (みず) vs 水曜日 (すいようび)', '山 (やま) vs 火山 (かざん)']
			},
			{
				id: 'radicals-decomposition',
				name: 'Radicals & Semantic Decomposition (部首)',
				shortName: 'Radicals (部首)',
				description: 'Using left/top semantic radicals (氵 water, 言 speech, 扌 hand, 心 heart) to deduce unfamiliar kanji.',
				examples: ['海・池・泳 (氵)', '話・語・読 (言)', '思・急・忘 (心)']
			}
		]
	},
	{
		id: 'vocab-context',
		number: 5,
		title: 'Vocabulary & Contextual Production',
		japaneseTitle: '語彙・表現',
		jlpt: 'JLPT N5–N4',
		summary:
			'Move from passive flashcard recognition to active nuance: transitivity pairs, collocations, and N4 connectors.',
		recommendedDrill: '/vocab',
		subskills: [
			{
				id: 'vocab-daily-time',
				name: 'Daily Life & Time Expressions',
				shortName: 'Daily & time',
				description: 'Using temporal nouns accurately with/without に and navigating everyday routines.',
				examples: ['昨日・今日・明日 (no に)', '七時に起きる']
			},
			{
				id: 'vocab-verbs-collocations',
				name: 'Verbs & Natural Collocations',
				shortName: 'Verb collocations',
				description: 'Choosing the Japanese-natural verb (薬を飲む, 眼鏡をかける, 帽子をかぶる, 電話をかける).',
				examples: ['薬を飲む (not 食べる)', 'シャツを着る vs ズボンをはく']
			},
			{
				id: 'vocab-adjectives-nuance',
				name: 'Adjective Distinctions & Register',
				shortName: 'Adj distinctions',
				description: 'Separating near-synonyms like 暑い/熱い/厚い, 寒い/冷たい, 速い/早い, 聞く/尋ねる.',
				examples: ['暑い日 vs 熱いお茶', '寒い冬 vs 冷たい水']
			},
			{
				id: 'transitive-intransitive',
				name: 'Transitive vs Intransitive Pairs (自他動詞)',
				shortName: 'Transitivity pairs',
				description: 'Reasoning about agentive (を + vt) vs spontaneous/state (が + vi) verb pairs.',
				examples: ['ドアを開ける vs ドアが開く', '電気を消す vs 電気が消える']
			},
			{
				id: 'n4-connectors-modality',
				name: 'N4 Connectors & Modality (のに・ので・はず・ようだ)',
				shortName: 'N4 connectors',
				description: 'Expressing reason, unexpected contrast, expectation, and sensory inference.',
				examples: ['雨なのに出かけた', '来るはずだ', '雨が降りそうだ']
			}
		]
	},
	{
		id: 'reading-nuance',
		number: 6,
		title: 'Real-World Reading, Voice & Nuance',
		japaneseTitle: '読解・実践',
		jlpt: 'JLPT N4–N3',
		summary:
			'Parse complex left-branching clauses, passive/causative voices, all four conditionals, and polite keigo with precision.',
		subskills: [
			{
				id: 'relative-clauses',
				name: 'Relative Clauses & Left-Branching Modification',
				shortName: 'Relative clauses',
				description: 'Unpacking modifier clauses placed before nouns and knowing why は becomes が inside them.',
				examples: ['昨日買った本', '母が作った料理']
			},
			{
				id: 'voice-potential-passive-causative',
				name: 'Potential, Passive & Causative Voices',
				shortName: 'Voice & potential',
				description: 'Forming and distinguishing られる (potential vs passive vs honorific) and させる / させられる.',
				examples: ['雨に降られた (suffering passive)', '野菜を食べさせられた']
			},
			{
				id: 'conditionals-four',
				name: 'The Four Conditionals (と・ば・たら・なら)',
				shortName: 'Conditionals',
				description: 'Choosing the exact conditional for natural laws (と), hypotheticals (ば), sequential triggers (たら), and context (なら).',
				examples: ['春になると桜が咲く', '日本へ行くなら京都がいい']
			},
			{
				id: 'keigo-register',
				name: 'Keigo & Social Register (丁寧・尊敬・謙譲)',
				shortName: 'Keigo & register',
				description: 'Elevating the other person (いらっしゃる・召し上がる) vs humbling oneself (参る・いただく).',
				examples: ['先生がいらっしゃった', '私が参ります']
			},
			{
				id: 'passage-reading',
				name: 'Short Passage Reading & Natural Translation',
				shortName: 'Passage reading',
				description: 'Tracking omitted subjects (zero pronouns) and discourse flow across multi-sentence Japanese.',
				examples: ['Zero-pronoun tracking', 'Context-driven translation']
			}
		]
	}
];

export const ALL_SUBSKILLS: (Subskill & { stageId: string; stageTitle: string })[] =
	CURRICULUM.flatMap((stage) =>
		stage.subskills.map((sub) => ({
			...sub,
			stageId: stage.id,
			stageTitle: stage.title
		}))
	);

export function getStageById(stageId: string): CurriculumStage {
	return CURRICULUM.find((s) => s.id === stageId) ?? CURRICULUM[0];
}

/**
 * Renders the Jane Street Socratic Tutor ASCII Skill Map using U+2588 (█) and U+2591 (░).
 */
export function renderAsciiSkillMap(
	stage: CurriculumStage,
	levels: Record<string, MasteryLevel>,
	currentSubskillId?: string | null,
	targetLevel: 4 | 5 = 4
): string {
	const total = stage.subskills.length * 5;
	const earned = stage.subskills.reduce((acc, s) => acc + (levels[s.id] ?? 0), 0);
	const pct = total > 0 ? Math.round((earned / total) * 100) : 0;
	const overallFilled = Math.round(pct / 10);
	const overallBar = '█'.repeat(overallFilled) + '░'.repeat(10 - overallFilled);

	const topicHeader = `Topic: ${stage.title} (${stage.japaneseTitle})`;
	const overallStr = `overall: ${overallBar} ${pct}%`;
	const width = Math.max(66, topicHeader.length + overallStr.length + 2);
	const gap = Math.max(2, width - topicHeader.length - overallStr.length);
	const divider = '-'.repeat(width);

	const rows = stage.subskills.map((s) => {
		const lvl = (levels[s.id] ?? 0) as MasteryLevel;
		const filled = lvl * 2;
		const bar = '█'.repeat(filled) + '░'.repeat(10 - filled);
		const label = s.shortName.padEnd(22, ' ');
		let marker = '';
		if (s.id === currentSubskillId) {
			marker = ' <- current focus';
		} else if (lvl >= targetLevel) {
			marker = lvl === 5 ? ' ★ mastered' : ' * independent';
		}
		return `${label} [${bar}]  ${lvl}/5${marker}`;
	});

	return [
		`${topicHeader}${' '.repeat(gap)}${overallStr}`,
		divider,
		...rows,
		divider
	].join('\n');
}

export function computeOverallMastery(levels: Record<string, MasteryLevel>): {
	percent: number;
	masteredCount: number;
	totalSubskills: number;
} {
	const totalSubskills = ALL_SUBSKILLS.length;
	const earned = ALL_SUBSKILLS.reduce((sum, s) => sum + (levels[s.id] ?? 0), 0);
	const masteredCount = ALL_SUBSKILLS.filter((s) => (levels[s.id] ?? 0) >= 4).length;
	return {
		percent: Math.round((earned / (totalSubskills * 5)) * 100),
		masteredCount,
		totalSubskills
	};
}

export function computeStageMastery(
	stage: CurriculumStage,
	levels: Record<string, MasteryLevel>
): number {
	const earned = stage.subskills.reduce((sum, s) => sum + (levels[s.id] ?? 0), 0);
	return Math.round((earned / (stage.subskills.length * 5)) * 100);
}
