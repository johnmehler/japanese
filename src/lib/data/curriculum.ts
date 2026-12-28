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

type SubRow = [string, string, string, string, string[]];
const mkStage = (
	id: string,
	number: number,
	title: string,
	japaneseTitle: string,
	jlpt: string,
	summary: string,
	recommendedDrill: CurriculumStage['recommendedDrill'],
	rows: SubRow[]
): CurriculumStage => ({
	id,
	number,
	title,
	japaneseTitle,
	jlpt,
	summary,
	...(recommendedDrill ? { recommendedDrill } : {}),
	subskills: rows.map(([sid, name, shortName, description, examples]) => ({
		id: sid,
		name,
		shortName,
		description,
		examples
	}))
});

export const CURRICULUM: CurriculumStage[] = [
	mkStage('kana-phonology', 1, 'Kana & Sound System', '仮名・音韻', 'Pre-N5',
		'Master both phonetic scripts, voiced/palatalized sounds, mora timing, and pitch accent intuition before leaning on romaji.',
		'/letters', [
			['hiragana-basic', 'Hiragana Gojūon (あ–ん)', 'Hiragana basic', 'Instant recognition and production of all 46 base hiragana characters.', ['あ・い・う・え・お', 'ぬ vs め', 'わ vs れ vs ね']],
			['katakana-loanwords', 'Katakana & Loanwords (ア–ン)', 'Katakana & loans', 'Reading katakana and decoding English loanwords & long-vowel ー marks.', ['シ vs ツ', 'ソ vs ン', 'コーヒー・レストラン']],
			['dakuten-yoon', 'Dakuten, Handakuten & Yōon', 'Voicing & yōon', 'Systematic voicing pairs (か→が, は→ば/ぱ) and contracted glides (きゃ・しょ・ちゅ).', ['きょ vs きよ', 'びょういん vs びよういん']],
			['mora-timing', 'Mora Timing, Long Vowels & Sokuon', 'Mora & geminates', 'Distinguishing single vs doubled vowels and small っ pauses that change meaning.', ['おばさん vs おばあさん', 'きて vs きって', 'えいご (ei→ē)']],
			['pitch-accent', 'Pitch Accent & Pronunciation Intuition', 'Pitch accent', 'Understanding high/low pitch drops (平板・頭高・中高・尾高) and homophone contrast.', ['はし (bridge vs chopsticks)', 'あめ (rain vs candy)']]
		]),
	mkStage('particles-syntax', 2, 'Sentence Architecture & Particles', '助詞・文型', 'JLPT N5',
		'Internalize Japanese head-final (SOV) structure and reason precisely about particles rather than translating English prepositions.',
		undefined, [
			['copula-politeness', 'Copula & Politeness (だ・です)', 'Copula & register', 'Plain vs polite noun/na-adj predicates in present and past (affirmative and negative).', ['学生です / 学生でした', 'じゃない / じゃありません / じゃありませんでした']],
			['wa-vs-ga', 'Topic は vs Subject が', 'は vs が contrast', 'Information structure: known topic/contrast (は) vs new focus, exhaustive listing, and subordinate clauses (が).', ['私は田中です vs 私が田中です', '象は鼻が長い']],
			['action-location-particles', 'Action & Location (を・に・で・へ)', 'を・に・で・へ', 'Distinguishing destination/existence (に) from event location/means (で) and direct objects (を).', ['駅にいる vs 駅で待つ', '東京に行く vs 東京へ行く']],
			['connecting-particles', 'Possession, Listing & Bounds (の・と・や・も・から・まで)', 'の・と・や・も', 'Exhaustive (と) vs non-exhaustive (や) listing, inclusive も, and time/space bounds.', ['日本語の本', 'パンと卵 vs パンや卵', '9時から5時まで']],
			['questions-kosoado', 'Questions, Kosoado & の-Nominalizer', 'こそあど & の', 'Demonstrative distance systems (こ・そ・あ・ど) and turning clauses into nouns with の.', ['これ・それ・あれ・どれ', '赤いのが好き', 'どこへ行きますか']]
		]),
	mkStage('verbs-conjugation', 3, 'Verbs, Conjugation & Core Grammar', '動詞・活用', 'JLPT N5–N4',
		'Build mechanical fluency in Japanese verb stem transformations, the て-form engine, adjectives, and directional giving/receiving.',
		'/verbs', [
			['verb-classes', 'Verb Classes (Ichidan, Godan, Irregular)', 'Verb classes', 'Diagnosing る-verbs vs う-verbs (including tricky -eru/-iru godan verbs like 帰る・走る・入る).', ['食べる (ichidan)', '帰る (godan!)', 'する・来る']],
			['polite-plain-tense', 'Polite vs Plain & Negation (ます・ない・た)', 'ます・ない・た', 'Deriving polite, plain negative, and past forms directly from dictionary form stems.', ['書く→書かない→書いた', '行く→行った (exception)']],
			['te-form-engine', 'The Te-Form Engine (て・ている・てください)', 'Te-form engine', 'Sound-change rules (う/つ/る→って, む/ぶ/ぬ→んで, く→いて) and progressive/resultative ている.', ['結婚している (state!)', '窓が開いている', '食べてもいい']],
			['adjectives-system', 'Adjectives: い-adj vs な-adj', 'い vs な adj', 'Conjugating い-adjectives like verbs, spotting impostors (きれい・有名), and forming adverbs (く / に).', ['きれいじゃない', '静かに話す', '速く走る', 'いい→よかった']],
			['existence-giving', 'Existence & Giving/Receiving (いる/ある・あげる/もらう/くれる)', 'Existence & giving', 'Animate vs inanimate existence and speaker-centered perspective in giving/receiving verbs.', ['友達が私に本をくれた', '友達に本をもらった']]
		]),
	mkStage('kanji-radicals', 4, 'Essential Kanji & Radicals', '漢字・部首', 'JLPT N5–N4',
		'Stop brute-forcing strokes: decompose kanji into semantic radicals and phonetic components to predict meanings and readings.',
		'/kanji', [
			['kanji-numbers-time', 'Numbers, Counters & Time Kanji', 'Time & numbers', 'Reading calendar, clock, and counter sound changes (euphonic rendaku & sokuon).', ['一日 (ついたち vs いちにち)', '四時 (よじ)', '三百 (さんびゃく)']],
			['kanji-nature-people', 'People, Nature & Everyday Nouns', 'Nature & people', 'Core pictographs and ideographs that double as high-frequency building blocks.', ['人・山・川・水・木・火', '休 (person + tree)', '明 (sun + moon)']],
			['kanji-verbs-adj', 'Core Action & Adjective Kanji', 'Action kanji', 'Pairing kanji stems with okurigana (送り仮名) to distinguish words and parts of speech.', ['行く・来る・見る・食べる', '大きい・新しい・高い']],
			['onyomi-kunyomi', 'Onyomi vs Kunyomi & Compound Intuition', 'On vs Kun readings', 'Predicting when a kanji takes Chinese-derived onyomi (熟語) vs native kunyomi (standalone/okurigana).', ['水 (みず) vs 水曜日 (すいようび)', '山 (やま) vs 火山 (かざん)']],
			['radicals-decomposition', 'Radicals & Semantic Decomposition (部首)', 'Radicals (部首)', 'Using left/top semantic radicals (氵 water, 言 speech, 扌 hand, 心 heart) to deduce unfamiliar kanji.', ['海・池・泳 (氵)', '話・語・読 (言)', '思・急・忘 (心)']]
		]),
	mkStage('vocab-context', 5, 'Vocabulary & Contextual Production', '語彙・表現', 'JLPT N5–N4',
		'Move from passive flashcard recognition to active nuance: transitivity pairs, collocations, and N4 connectors.',
		'/vocab', [
			['vocab-daily-time', 'Daily Life & Time Expressions', 'Daily & time', 'Using temporal nouns accurately with/without に and navigating everyday routines.', ['昨日・今日・明日 (no に)', '七時に起きる']],
			['vocab-verbs-collocations', 'Verbs & Natural Collocations', 'Verb collocations', 'Choosing the Japanese-natural verb (薬を飲む, 眼鏡をかける, 帽子をかぶる, 電話をかける).', ['薬を飲む (not 食べる)', 'シャツを着る vs ズボンをはく']],
			['vocab-adjectives-nuance', 'Adjective Distinctions & Register', 'Adj distinctions', 'Separating near-synonyms like 暑い/熱い/厚い, 寒い/冷たい, 速い/早い, 聞く/尋ねる.', ['暑い日 vs 熱いお茶', '寒い冬 vs 冷たい水']],
			['transitive-intransitive', 'Transitive vs Intransitive Pairs (自他動詞)', 'Transitivity pairs', 'Reasoning about agentive (を + vt) vs spontaneous/state (が + vi) verb pairs.', ['ドアを開ける vs ドアが開く', '電気を消す vs 電気が消える']],
			['n4-connectors-modality', 'N4 Connectors & Modality (のに・ので・はず・ようだ)', 'N4 connectors', 'Expressing reason, unexpected contrast, expectation, and sensory inference.', ['雨なのに出かけた', '来るはずだ', '雨が降りそうだ']]
		]),
	mkStage('reading-nuance', 6, 'Real-World Reading, Voice & Nuance', '読解・実践', 'JLPT N4–N3',
		'Parse complex left-branching clauses, passive/causative voices, all four conditionals, and polite keigo with precision.',
		undefined, [
			['relative-clauses', 'Relative Clauses & Left-Branching Modification', 'Relative clauses', 'Unpacking modifier clauses placed before nouns and knowing why は becomes が inside them.', ['昨日買った本', '母が作った料理']],
			['voice-potential-passive-causative', 'Potential, Passive & Causative Voices', 'Voice & potential', 'Forming and distinguishing られる (potential vs passive vs honorific) and させる / させられる.', ['雨に降られた (suffering passive)', '野菜を食べさせられた']],
			['conditionals-four', 'The Four Conditionals (と・ば・たら・なら)', 'Conditionals', 'Choosing the exact conditional for natural laws (と), hypotheticals (ば), sequential triggers (たら), and context (なら).', ['春になると桜が咲く', '日本へ行くなら京都がいい']],
			['keigo-register', 'Keigo & Social Register (丁寧・尊敬・謙譲)', 'Keigo & register', 'Elevating the other person (いらっしゃる・召し上がる) vs humbling oneself (参る・いただく).', ['先生がいらっしゃった', '私が参ります']],
			['passage-reading', 'Short Passage Reading & Natural Translation', 'Passage reading', 'Tracking omitted subjects (zero pronouns) and discourse flow across multi-sentence Japanese.', ['Zero-pronoun tracking', 'Context-driven translation']]
		])
];

export const getStageById = (stageId: string): CurriculumStage =>
	CURRICULUM.find((s) => s.id === stageId) ?? CURRICULUM[0];

const bar = (filled: number) => '█'.repeat(filled) + '░'.repeat(10 - filled);

export function renderAsciiSkillMap(
	stage: CurriculumStage,
	levels: Record<string, MasteryLevel>,
	currentSubskillId?: string | null,
	targetLevel: 4 | 5 = 4
): string {
	const pct = Math.round((stage.subskills.reduce((sum, s) => sum + (levels[s.id] ?? 0), 0) / (stage.subskills.length * 5)) * 100);
	const topicHeader = `Topic: ${stage.title} (${stage.japaneseTitle})`;
	const overallStr = `overall: ${bar(Math.round(pct / 10))} ${pct}%`;
	const width = Math.max(66, topicHeader.length + overallStr.length + 2);
	const divider = '-'.repeat(width);
	const rows = stage.subskills.map((s) => {
		const lvl = (levels[s.id] ?? 0) as MasteryLevel;
		const marker =
			s.id === currentSubskillId
				? ' <- current focus'
				: lvl >= targetLevel
					? lvl === 5 ? ' ★ mastered' : ' * independent'
					: '';
		return `${s.shortName.padEnd(22, ' ')} [${bar(lvl * 2)}]  ${lvl}/5${marker}`;
	});
	return [`${topicHeader}${' '.repeat(Math.max(2, width - topicHeader.length - overallStr.length))}${overallStr}`, divider, ...rows, divider].join('\n');
}
