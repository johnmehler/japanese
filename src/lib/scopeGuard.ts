import type { LearnerKnowledgeProfile } from '$lib/learnerProfile';

export interface ScopeGuardConfig {
	forbidAllPastTense: boolean;
	forbidVerbPastTense: boolean;
	forbidCopulaPastTense: boolean;
	forbidPlainPastTense: boolean;
	forbidPolitePresentVerbs: boolean;
	forbidUnit9Grammar: boolean;
	forbidTeForm: boolean;
	forbidAdjectives: boolean;
	forbidUnlearnedKanji: boolean;
	allowedKanji?: string[];
	kanaPhaseOnly: boolean;
	allowStandaloneYesterday: boolean;
	perTurnReminder: string;
	rewriteSummary: string;
}

const JP_COPULA_PAST = /でした|だった|じゃ\s*ありませんでした|では\s*ありませんでした|じゃ\s*なかった|では\s*なかった|\b(?:deshita|datta|ja\s*arimasendeshita|dewa\s*arimasendeshita|janakatta)\b/i;
const JP_POLITE_VERB_PAST = /ませんでした|ました|\b(?:mashita|masen\s*deshita)\b/i;
const JP_POLITE_PRESENT_VERB = /(?:[あ-んぁ-ゖ]|[\u4e00-\u9faf])(?:ます|ません)(?![で])|\b(?:tabemasu|nomimasu|ikimasu|kimasu|mimasu|yomimasu|kakimasu|kaimasu|kikimasu|hanashimasu|shimasu|benkyoushimasu|masu-form|ます-form|ます-stem)\b/i;
const JP_PLAIN_VERB_PAST = /(?<!じゃ)(?<!では)(?<!じゃ\s)(?<!では\s)なかった|た形|た-form|\bta-form\b|\b(?:plain|casual)\s+past\b|食べた(?!い)|飲んだ|読んだ|書いた(?!い)|買った|見た(?!い)|聞いた(?!い)|話した(?!い)|行った|来た(?!い)|起きた(?!い)|寝た(?!い)|帰った|入った|出た(?!い)|会った|作った|消した(?!い)|降った|たべた(?!い)|のんだ|よんだ|(?<![おな])かいた(?!い)|はなした(?!い)|べんきょうした(?!い)|かえった|はいった|おきた(?!い)|つくった|きいた(?!い)|けした(?!い)|ふった|まった|あそんだ|あけた(?!い)|のった|うった|(?<![あ-んぁ-ゖ])(?:いった|ねた|でた)(?=[。？！、\s」)よか]|$)|\b(?:tabeta|nonda|yonda|kaita|itta|katta|mita|kiita|hanashita)\b/i;
const PAST_TERM = /\bpast\s+(?:tense|form|negative|affirmative|polite|plain|copula|verb)\b|\b(?:in|into|to)\s+(?:the\s+)?past\b|\bpast\s+of\b|\bta-form\b|た形|た-form|過去形/i;
const META_NO_PAST = /\b(?:no|not|avoid|without|skip|haven['’]t\s+(?:learned|covered|studied)|don['’]t\s+(?:know|use)|excluding|stick\s+to\s+present\s+instead\s+of)\s+(?:the\s+)?past\s+tense\b|\bpast\s+tense\s+(?:comes|is\s+taught|unlocks)\s+in\b|\bhalf\s+past\b/gi;

const COPULA_EN = "was|were|wasn['’]t|weren['’]t";
const VERB_EN = "did|didn['’]t|went|ate|drank|bought|wrote|saw|watched|heard|listened|spoke|talked|studied|came|met|made|slept|woke|returned|entered|left\\s+(?:the|home|school|work|early|for)|rained|had";
const VERB_EN_SIMPLE = "did|didn['’]t|went|ate|drank|bought|wrote|saw|watched|heard|listened|spoke|talked|studied|came|met|made|slept|woke|returned|entered|rained|had";
const PROMPT_PRE = "(?:how\\s+(?:do|would)\\s+you\\s+say|translate(?:\\s+into\\s+japanese)?|say\\s+in\\s+japanese|write\\s+in\\s+japanese|put\\s+this\\s+into\\s+japanese|express|now\\s+try\\s*:|turn\\s+[^.?!\\n]{1,45}\\s+into|change\\s+[^.?!\\n]{1,45}\\s+to)\\b[\\s:\\n]{0,4}[^.?!]{0,95}\\b";

const EN_ANY_PAST = new RegExp(`\\b(?:${COPULA_EN}|${VERB_EN}|yesterday|last\\s+(?:week|night|month|year))\\b`, 'i');
const EN_ANY_PAST_NO_YEST = new RegExp(`\\b(?:${COPULA_EN}|${VERB_EN}|last\\s+(?:week|night|month|year))\\b`, 'i');
const EN_VERB_PAST = new RegExp(`\\b(?:${VERB_EN})\\b`, 'i');
const EN_COPULA_PAST = new RegExp(`\\b(?:${COPULA_EN})\\b`, 'i');
const EN_PRE_ANY = new RegExp(`${PROMPT_PRE}(?:${COPULA_EN}|${VERB_EN_SIMPLE}|yesterday|past)\\b`, 'i');
const EN_PRE_VERB = new RegExp(`${PROMPT_PRE}(?:${VERB_EN_SIMPLE})\\b`, 'i');
const EN_PRE_COPULA = new RegExp(`${PROMPT_PRE}(?:${COPULA_EN})\\b`, 'i');

const KANA_MEANING_QUIZ = /\b(?:what\s+does\s+[^?.\n]{1,30}\s+mean|what\s+is\s+the\s+(?:english\s+)?meaning\s+of|translate\s+[^?.\n]{1,30}\s+into\s+english)\b/i;
const KANA_GRAMMAR = /じゃありません|ではありません|ですか|です(?=[。？！\s」]|$)|ました|ませんでした|(?:[あ-んぁ-ゖ]|[\u4e00-\u9faf])(?:ます|ません)(?=[。？！\s」]|$)/;
const TE_FORM = /て-form|て形|\bte-form\b|[てで]\s*(?:ください|下さい|います|いません|いました|いる|いない|いた|もいい|はいけません|から|みる|しまう)|\b(?:te|de)\s*(?:kudasai|iru|imasu|imasen|imashita|mo\s*ii|wa\s*ikemasen)\b/i;
const ADJ_CONJ = /い-adj|な-adj|\bi-adjective\b|\bna-adjective\b|形容詞|(?:高|安|大き|小さ|新し|古|たか|やす|おおき|ちいさ|あたらし|ふる|あつ|つめた)(?:くない|かった|くなかった)|よかった|(?:きれい|しずか|静か)(?:じゃ|でした)/i;
const U9_ONLY = /\bgodan\b|\bichidan\b|五段|一段|〜たい|たいです|ましょう|ませんか/i;
const U9_PLUS = /godan|ichidan|五段|一段|〜たい|たいです|ましょう|ませんか|て-form|て形|てください|ている|てもいい|てはいけません|adjective|い-adj|な-adj|形容詞|まえに|あとで|ことができる|〜たり|volitional|potential/i;
const U8_PLUS = /onyomi|kunyomi|音読み|訓読み|よじ|しちじ|くじ|さんびゃく|ひゃくえん|ついたち|四時|九時|三百/i;
const U6_PLUS = /copula|particle|topic|subject|direct object|ではありません|じゃありません|じゃない|です|は\s*vs\s*が|に\s*vs\s*で/i;
const U10_PLUS = /て-form|て形|てください|ている|てもいい|てはいけません|adjective|い-adj|な-adj|形容詞|まえに|あとで|ことができる|〜たり/i;
const U11_PLUS = /まえに|あとで|ことができる|〜たり|より|のほうが|一番|いちばん/i;
const KANJI_RE = /[\u4e00-\u9faf]/;
const KANJI_RUN_RE = /[\u4e00-\u9faf]+/g;

function extractQuotedSpans(text: string): string[] {
	const spans: string[] = [];
	for (const re of [
		/["“「『]([^"”」』\n]{2,140})["”」』]/g,
		/(?:^|[\s(:—–-])['‘]([^'’\n]{3,140})['’](?=[\s).,?!:;—–-]|$)/g,
		/\*\*([^*\n]{3,140})\*\*|`([^`\n]{3,140})`/g
	]) {
		for (const m of text.matchAll(re)) spans.push(m[1] ?? m[2]);
	}
	return spans;
}

export function containsPastTense(text: string): boolean {
	if (JP_COPULA_PAST.test(text) || JP_POLITE_VERB_PAST.test(text) || JP_PLAIN_VERB_PAST.test(text)) return true;
	const scrubbed = text.replace(META_NO_PAST, '');
	return PAST_TERM.test(scrubbed) || EN_PRE_ANY.test(scrubbed) || extractQuotedSpans(scrubbed).some((q) => EN_ANY_PAST.test(q));
}

const stripXmlTags = (t: string) =>
	t.replace(/<(?:mistake|unit_check|skill_update|exam_grade|vocab_check|conv_state)>[\s\S]*?<\/(?:mistake|unit_check|skill_update|exam_grade|vocab_check|conv_state)>/g, '').trim();

function hasUnannotatedKanji(text: string, allowedKanji: string[]): boolean {
	const allowed = new Set(allowedKanji);
	for (const m of text.matchAll(KANJI_RUN_RE)) {
		const run = m[0];
		if (![...run].some((ch) => !allowed.has(ch))) continue;
		const tail = text.slice((m.index ?? 0) + run.length, (m.index ?? 0) + run.length + 14);
		if (!/^[\u3040-\u309f]{0,3}\s*[（(][\u3040-\u30ffー\s]+[）)]/.test(tail)) return true;
	}
	return false;
}

export function buildScopeGuardConfig(
	profile: LearnerKnowledgeProfile,
	options: {
		unitOrder?: number; allowKanji?: boolean; stageTeachesPastTense?: boolean;
		stageTeachesPlainPast?: boolean; stageTeachesTeForm?: boolean;
		stageTeachesAdjectives?: boolean; stageTeachesVerbs?: boolean;
	} = {}
): ScopeGuardConfig {
	const c = profile.capabilities;
	const kanaPhaseOnly = !c.copulaPresent && !options.stageTeachesVerbs && (options.unitOrder ?? profile.currentUnitOrder) <= 5;
	const allowPast = Boolean(options.stageTeachesPastTense) && profile.overrides?.copulaPast !== false && profile.overrides?.politeVerbsPast !== false;
	const allowPlain = Boolean(options.stageTeachesPlainPast ?? options.stageTeachesPastTense) && profile.overrides?.verbClassesPlain !== false;

	const forbidAllPastTense = !allowPast && !c.copulaPast && !c.politeVerbsPast && !c.verbClassesPlain;
	const forbidVerbPastTense = !allowPast && !forbidAllPastTense && !c.politeVerbsPast && !c.verbClassesPlain;
	const forbidCopulaPastTense = !allowPast && !forbidAllPastTense && !c.copulaPast && !c.verbClassesPlain;
	const forbidPlainPastTense = !allowPlain && !forbidAllPastTense && !forbidVerbPastTense && !c.verbClassesPlain;
	const forbidPolitePresentVerbs = !kanaPhaseOnly && !c.politeVerbsPresent && !options.stageTeachesVerbs && c.copulaPresent;
	const forbidUnit9Grammar = !c.verbClassesPlain && !allowPlain && !options.stageTeachesVerbs;
	const forbidTeForm = !c.teFormAdjectives && !options.stageTeachesTeForm;
	const forbidAdjectives = !c.teFormAdjectives && !options.stageTeachesAdjectives;
	const forbidUnlearnedKanji = profile.unlockedKanji.length === 0 && !options.allowKanji;
	const allowedKanji = !forbidUnlearnedKanji && profile.unlockedKanji.length > 0 && !options.allowKanji ? profile.unlockedKanji : undefined;
	const allowStandaloneYesterday = options.unitOrder === 8 && forbidAllPastTense;

	const rem: string[] = [], rew: string[] = [];
	const push = (r: string, w: string) => { rem.push(r); rew.push(w); };

	if (kanaPhaseOnly) push('KANA PHASE ONLY (reading, voicing, glides, mora beats; no vocab meaning quizzes or grammar sentences)', 'Stay strictly in the Kana Phase (only character reading, voicing, glides, and mora counting; always give English gloss in parentheses for any word example, never ask what a word means, and never use です/ます grammar sentences).');
	else if (forbidAllPastTense) push('STRICTLY PRESENT TENSE ONLY (zero past tense in English or Japanese)', 'Use PRESENT tense ONLY (です / だ / じゃありません / ではありません / じゃない / 〜ます / 〜ません). Do NOT use or ask for any past tense.');
	else {
		if (forbidVerbPastTense) push('Copula past (でした/だった) is allowed, but NO action verbs or verb past tense', 'Copula present & past (です/でした/じゃありませんでした) are OK, but action verbs (〜ます/〜ました) are NOT learned yet — keep to noun copula sentences only.');
		if (forbidCopulaPastTense) push('Polite verb past (〜ました/〜ませんでした) is allowed, but NO copula past (でした/だった/was/were)', 'Polite verb past (〜ました/〜ませんでした) is OK, but copula past (でした/だった/was/were) is NOT learned yet.');
		if (forbidPlainPastTense) push('Polite past (でした / 〜ました) is allowed, but NO plain verb past (〜た / 〜なかった)', 'Stick to polite past (でした / じゃありませんでした / 〜ました / 〜ませんでした). Plain verb past (〜た / 〜なかった) is NOT learned yet.');
	}
	if (forbidPolitePresentVerbs) push('NO action verbs (〜ます/〜ません) yet — noun copula sentences only', 'Do NOT use action verbs (〜ます/〜ません) yet — stick to noun copula sentences.');
	if (forbidUnit9Grammar) push('NO Godan/Ichidan terminology or 〜たい/〜ましょう/〜ませんか yet', 'Do NOT introduce Godan/Ichidan terminology or 〜たい/〜ましょう/〜ませんか yet.');
	if (forbidTeForm) push('NO て-form (てください/ている/てもいい/てはいけません)', 'Do NOT use or ask for て-form (てください, ている, てもいい, てはいけません).');
	if (forbidAdjectives) push('NO い/な adjective conjugations', 'Do NOT quiz い-adjective or な-adjective conjugations.');
	if (forbidUnlearnedKanji) push('HIRAGANA/KATAKANA ONLY (zero kanji characters in your message)', 'Write ALL Japanese in pure hiragana/katakana ONLY — zero kanji characters.');

	return {
		forbidAllPastTense, forbidVerbPastTense, forbidCopulaPastTense, forbidPlainPastTense,
		forbidPolitePresentVerbs, forbidUnit9Grammar, forbidTeForm, forbidAdjectives,
		forbidUnlearnedKanji, allowedKanji, kanaPhaseOnly, allowStandaloneYesterday,
		perTurnReminder: rem.length ? `HARD SCOPE CHECK FOR THIS TURN: ${rem.join(' | ')}.` : 'Stay strictly within the learner’s KNOWN guidelines above.',
		rewriteSummary: rew.join(' ')
	};
}

export function detectScopeViolations(responseText: string, g: ScopeGuardConfig): string[] {
	const v: string[] = [];
	const vis = stripXmlTags(responseText);
	const scr = vis.replace(META_NO_PAST, '');
	const quoted = extractQuotedSpans(scr);

	if (g.kanaPhaseOnly) {
		if (KANA_MEANING_QUIZ.test(vis)) v.push('Quizzed English vocabulary meaning during the Kana Phase (Units 1–5)');
		if (KANA_GRAMMAR.test(vis)) v.push('Used copula or verb grammar sentences during the Kana Phase (Units 1–5)');
	}
	if (g.forbidAllPastTense) {
		const targetRe = g.allowStandaloneYesterday ? EN_ANY_PAST_NO_YEST : EN_ANY_PAST;
		if (JP_COPULA_PAST.test(vis) || JP_POLITE_VERB_PAST.test(vis) || JP_PLAIN_VERB_PAST.test(vis)) {
			v.push('Used Japanese past-tense form when past tense is locked for this learner');
		} else if (PAST_TERM.test(scr) || (!g.allowStandaloneYesterday && EN_PRE_ANY.test(scr)) || quoted.some((q) => targetRe.test(q))) {
			v.push('Asked for or prompted English past tense when past tense is locked for this learner');
		}
	} else {
		if (g.forbidVerbPastTense && (JP_POLITE_VERB_PAST.test(vis) || JP_PLAIN_VERB_PAST.test(vis) || EN_PRE_VERB.test(scr) || quoted.some((q) => EN_VERB_PAST.test(q)))) {
			v.push('Used or asked for verb past tense before the learner has learned verbs/verb past tense');
		}
		if (g.forbidCopulaPastTense && (JP_COPULA_PAST.test(vis) || EN_PRE_COPULA.test(scr) || quoted.some((q) => EN_COPULA_PAST.test(q)))) {
			v.push('Used or asked for copula past tense (でした/だった/was) when copula past is locked');
		}
		if (g.forbidPlainPastTense && JP_PLAIN_VERB_PAST.test(vis)) {
			v.push('Used or asked for plain verb past (〜た / 〜なかった / た-form) before Unit 9');
		}
	}
	if (g.forbidPolitePresentVerbs && JP_POLITE_PRESENT_VERB.test(vis)) v.push('Used action verbs (〜ます/〜ません) before Unit 7');
	if (g.forbidUnit9Grammar && U9_ONLY.test(vis)) v.push('Used Unit 9 grammar (Godan/Ichidan, 〜たい, 〜ましょう, 〜ませんか) before Unit 9');
	if (g.forbidTeForm && TE_FORM.test(vis)) v.push('Used or asked for て-form before Unit 10');
	if (g.forbidAdjectives && ADJ_CONJ.test(vis)) v.push('Quizzed い/な adjective conjugations before Unit 10');
	if (g.forbidUnlearnedKanji && KANJI_RE.test(vis)) v.push('Included kanji characters for a kana-only learner (0 unlocked kanji)');
	else if (g.allowedKanji?.length && hasUnannotatedKanji(vis, g.allowedKanji)) v.push('Included unlearned kanji without furigana in parentheses');
	return v;
}

export const buildScopeRewriteInstruction = (violations: string[], guard: ScopeGuardConfig): string =>
	`INTERNAL SCOPE CORRECTION (do NOT mention this correction or apologize to the learner):\nYour previous draft violated the learner's knowledge boundary:\n- ${violations.join('\n- ')}\n\nRequired fix: ${guard.rewriteSummary || 'Stay strictly inside the learner’s KNOWN guidelines and add furigana in parentheses for any unlearned kanji.'}\n\nRewrite ONLY your tutor response so it stays 100% inside what this learner KNOWS (keeping the same question number / format and preserving any terminal XML tag like <unit_check>, <exam_grade>, <vocab_check>, or <skill_update> verbatim if your previous draft ended with one). Output ONLY the clean replacement response.`;

export function isMistakeAllowedForProfile(
	m: { label?: string; expected?: string; wrongInput?: string; lastWrongInput?: string },
	profile: LearnerKnowledgeProfile,
	unitOrder?: number
): boolean {
	const text = `${m.label ?? ''} ${m.expected ?? ''} ${m.wrongInput ?? ''} ${m.lastWrongInput ?? ''}`;
	const c = profile.capabilities;
	const ord = unitOrder ?? profile.currentUnitOrder;
	return !(
		(!c.copulaPresent && U6_PLUS.test(text)) ||
		(((!c.copulaPresent && ord <= 5) || (profile.unlockedKanji.length === 0 && ord <= 7)) && KANJI_RE.test(text)) ||
		(!c.copulaPast && JP_COPULA_PAST.test(text)) ||
		(!c.politeVerbsPresent && JP_POLITE_PRESENT_VERB.test(text)) ||
		(!c.politeVerbsPast && JP_POLITE_VERB_PAST.test(text)) ||
		(!c.copulaPast && !c.politeVerbsPast && containsPastTense(text)) ||
		(!c.numbersTimeKanji && ord <= 7 && U8_PLUS.test(text)) ||
		(!c.verbClassesPlain && (JP_PLAIN_VERB_PAST.test(text) || U9_PLUS.test(text))) ||
		(!c.teFormAdjectives && U10_PLUS.test(text)) ||
		(!c.n5Connectors && U11_PLUS.test(text))
	);
}

export const filterMistakesForProfile = <T extends { label?: string; expected?: string; wrongInput?: string; lastWrongInput?: string }>(
	mistakes: T[] | undefined, profile: LearnerKnowledgeProfile, unitOrder?: number
): T[] => (Array.isArray(mistakes) ? mistakes.filter((m) => isMistakeAllowedForProfile(m, profile, unitOrder)) : []);

export function sanitizeSocraticBriefForProfile(
	brief: string | undefined, profile: LearnerKnowledgeProfile, options: { unitOrder?: number; allowKanji?: boolean } = {}
): string {
	const trimmed = brief?.trim() ?? '';
	if (!trimmed) return '';
	return detectScopeViolations(trimmed, buildScopeGuardConfig(profile, options)).length === 0 ? trimmed : '';
}

export function buildNoPastTenseConstraintForProfile(
	profile: LearnerKnowledgeProfile,
	options: { unitOrder?: number; stageTeachesPastTense?: boolean; stageTeachesPlainPast?: boolean; stageTeachesVerbs?: boolean } = {}
): string {
	const g = buildScopeGuardConfig(profile, options);
	if (g.forbidAllPastTense) return '\n## ABSOLUTE HARD CONSTRAINT — ZERO PAST TENSE\n- This learner has NOT learned past tense yet.\n- FORBIDDEN: NO English past tense ("was", "were", "did", "went", "ate", "drank", "bought", "didn\'t") and NO Japanese past forms (でした, だった, じゃありませんでした, じゃなかった, 〜ました, 〜ませんでした, 〜た, 〜なかった). Stay strictly in PRESENT / NON-PAST tense.';
	if (g.forbidVerbPastTense) return '\n## HARD CONSTRAINT — COPULA PAST ONLY (NO VERBS / NO VERB PAST TENSE YET)\n- Copula present & past (です/でした/じゃありませんでした, だ/だった/じゃなかった) are known, but action verbs are NOT learned yet. NEVER use 〜ます, 〜ません, 〜ました, 〜ませんでした, or 〜た.';
	if (g.forbidCopulaPastTense) return '\n## HARD CONSTRAINT — POLITE VERB PAST ONLY (NO COPULA PAST YET)\n- Polite verbs (〜ます/〜ません/〜ました/〜ませんでした) are known, but copula past (でした/だった/じゃありませんでした/"was"/"were") is NOT learned yet.';
	if (g.forbidPlainPastTense) return '\n## HARD CONSTRAINT — POLITE PAST ONLY (NO PLAIN VERB PAST 〜た / 〜なかった YET)\n- Stick strictly to polite verb forms (〜ます/〜ません/〜ました/〜ませんでした) — NEVER ask for plain past (た-form / 〜た / 〜なかった) or Ichidan/Godan rules yet.';
	return '';
}

export function buildOpeningScopeReminder(profile: LearnerKnowledgeProfile, unitOrder?: number, options: { stageTeachesVerbs?: boolean } = {}): string {
	const g = buildScopeGuardConfig(profile, { unitOrder, ...options });
	if (g.kanaPhaseOnly) return ' (Kana phase only — strictly reading, voicing, glides, and mora timing; no vocabulary meanings or grammar tenses.)';
	if (g.forbidAllPastTense) return ' (Strictly PRESENT tense only — do NOT ask about or use past tense in any question.)';
	if (g.forbidVerbPastTense) return ' (Copula nouns only — present & past copula allowed; do NOT use action verbs or verb past tense.)';
	if (g.forbidCopulaPastTense) return ' (Polite verb present & past allowed — do NOT use copula past でした/だった or plain verb past た-form.)';
	if (g.forbidPlainPastTense) return ' (Polite present & polite past allowed — do NOT ask for plain verb past た-form, て-form, or unlearned grammar.)';
	return '';
}
