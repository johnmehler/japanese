import type { LearnerKnowledgeProfile } from '$lib/learnerProfile';

export const PAST_TENSE_UNLOCK_UNIT = 6;

export interface ScopeGuardConfig {
	forbidAllPastTense: boolean;
	forbidVerbPastTense: boolean;
	forbidCopulaPastTense: boolean;
	forbidPlainPastTense: boolean;
	forbidTeForm: boolean;
	forbidAdjectives: boolean;
	forbidUnlearnedKanji: boolean;
	kanaPhaseOnly: boolean;
	perTurnReminder: string;
	rewriteSummary: string;
}

const JP_COPULA_PAST_RE =
	/でした|だった|じゃありませんでした|ではありませんでした|じゃなかった|ではなかった|\b(?:deshita|datta|ja\s*arimasendeshita|dewa\s*arimasendeshita|janakatta)\b/i;

const JP_POLITE_VERB_PAST_RE =
	/ませんでした|ました|\b(?:mashita|masendeshita)\b/i;

const JP_PLAIN_VERB_PAST_RE =
	/(?<!じゃ)(?<!では)なかった|た形|た-form|\bta-form\b|\b(?:plain|casual)\s+past\b|食べた|飲んだ|読んだ|書いた|買った|見た|聞いた|話した|行った|来た|起きた|寝た|帰った|入った|出た|会った|作った|消した|降った|たべた|のんだ|よんだ|かいた|はなした|べんきょうした|かえった|はいった|おきた|つくった|(?<![あ-んぁ-ゖ])いった(?=[。？！\s」]|$)|\b(?:tabeta|nonda|yonda|kaita|itta|katta|mita|kiita|hanashita)\b/i;

const PAST_TENSE_TERM_RE =
	/\bpast\s+(?:tense|form|negative|affirmative|polite|plain|copula|verb)\b|\b(?:in|into|to)\s+(?:the\s+)?past\b|\bpast\s+of\b|\bta-form\b|た形|た-form|過去形/i;

const META_NO_PAST_RE =
	/\b(?:no|not|avoid|without|skip|haven['’]t\s+learned|don['’]t\s+(?:know|use)|excluding|stick\s+to\s+present\s+instead\s+of)\s+(?:the\s+)?past\s+tense\b/gi;

const EN_ANY_PAST_TARGET_RE =
	/\b(?:was|were|wasn['’]t|weren['’]t|did|didn['’]t|went|ate|drank|bought|wrote|saw|watched|heard|listened|spoke|talked|studied|came|met|made|slept|woke|returned|entered|left|rained|had|yesterday|last\s+(?:week|night|month|year))\b/i;

const EN_VERB_PAST_TARGET_RE =
	/\b(?:did|didn['’]t|went|ate|drank|bought|wrote|saw|watched|heard|listened|spoke|talked|studied|came|met|made|slept|woke|returned|entered|left|rained|had)\b/i;

const EN_COPULA_PAST_TARGET_RE = /\b(?:was|were|wasn['’]t|weren['’]t)\b/i;

const EN_PROMPT_PREFIX_ANY_PAST_RE =
	/(?:how\s+(?:do|would)\s+you\s+say|translate(?:\s+into\s+japanese)?|say\s+in\s+japanese|write\s+in\s+japanese|express|turn\s+[^.?!\n]{1,45}\s+into|change\s+[^.?!\n]{1,45}\s+to)\b[^.?!\n]{0,95}\b(?:was|were|wasn['’]t|weren['’]t|did|didn['’]t|went|ate|drank|bought|wrote|saw|watched|heard|listened|spoke|talked|studied|came|yesterday|past)\b/i;

const EN_PROMPT_PREFIX_VERB_PAST_RE =
	/(?:how\s+(?:do|would)\s+you\s+say|translate(?:\s+into\s+japanese)?|say\s+in\s+japanese|write\s+in\s+japanese|express|turn\s+[^.?!\n]{1,45}\s+into|change\s+[^.?!\n]{1,45}\s+to)\b[^.?!\n]{0,95}\b(?:did|didn['’]t|went|ate|drank|bought|wrote|saw|watched|heard|listened|spoke|talked|studied|came)\b/i;

const EN_PROMPT_PREFIX_COPULA_PAST_RE =
	/(?:how\s+(?:do|would)\s+you\s+say|translate(?:\s+into\s+japanese)?|say\s+in\s+japanese|write\s+in\s+japanese|express|turn\s+[^.?!\n]{1,45}\s+into|change\s+[^.?!\n]{1,45}\s+to)\b[^.?!\n]{0,95}\b(?:was|were|wasn['’]t|weren['’]t)\b/i;

const TE_FORM_RE =
	/て-form|て形|\bte-form\b|てください|ています|ている|てもいい|てはいけません|\bte\s*(?:kudasai|iru|imasu|mo\s*ii|wa\s*ikemasen)\b/i;

const ADJECTIVE_CONJ_RE =
	/い-adj|な-adj|形容詞|高くない|高かった|高くなかった|たかくない|たかかった|きれいじゃ|静かじゃ|しずかじゃ|おおきくない|ちいさくない|あたらしくない|ふるくない|やすくない/i;

const UNIT_9_PLUS_GRAMMAR_RE =
	/godan|ichidan|五段|一段|〜たい|たいです|ましょう|ませんか|て-form|て形|てください|ている|てもいい|てはいけません|adjective|い-adj|な-adj|形容詞|まえに|あとで|ことができる|〜たり|volitional|potential/i;

const UNIT_8_PLUS_GRAMMAR_RE =
	/onyomi|kunyomi|音読み|訓読み|よじ|しちじ|くじ|さんびゃく|ひゃくえん|ついたち|四時|九時|三百/i;

const UNIT_6_PLUS_GRAMMAR_RE =
	/copula|particle|topic|subject|direct object|ではありません|じゃありません|じゃない|です\b|は\s*vs\s*が|に\s*vs\s*で/i;

const UNIT_10_PLUS_GRAMMAR_RE =
	/て-form|て形|てください|ている|てもいい|てはいけません|adjective|い-adj|な-adj|形容詞|まえに|あとで|ことができる|〜たり/i;

const UNIT_11_PLUS_GRAMMAR_RE = /まえに|あとで|ことができる|〜たり|より|のほうが|一番/i;

const KANJI_CHAR_RE = /[\u4e00-\u9faf]/;

export function containsPastTense(text: string): boolean {
	if (
		JP_COPULA_PAST_RE.test(text) ||
		JP_POLITE_VERB_PAST_RE.test(text) ||
		JP_PLAIN_VERB_PAST_RE.test(text)
	) {
		return true;
	}
	const scrubbed = text.replace(META_NO_PAST_RE, '');
	if (PAST_TENSE_TERM_RE.test(scrubbed)) return true;
	if (EN_PROMPT_PREFIX_ANY_PAST_RE.test(scrubbed)) return true;
	for (const quoted of extractQuotedSpans(scrubbed)) {
		if (EN_ANY_PAST_TARGET_RE.test(quoted)) return true;
	}
	return false;
}

function extractQuotedSpans(text: string): string[] {
	const spans: string[] = [];
	// Double quotes & smart double quotes & Japanese brackets
	const doubleRe = /["“「『]([^"”」』\n]{2,140})["”」』]/g;
	let m: RegExpExecArray | null;
	while ((m = doubleRe.exec(text)) !== null) {
		spans.push(m[1]);
	}
	// Single quotes bounded by whitespace/punctuation (avoids English contractions like don't / I'm)
	const singleRe = /(?:^|[\s(:—–-])['‘]([^'’\n]{3,140})['’](?=[\s).,?!:;—–-]|$)/g;
	while ((m = singleRe.exec(text)) !== null) {
		spans.push(m[1]);
	}
	return spans;
}

function stripXmlTags(text: string): string {
	return text
		.replace(/<(?:mistake|unit_check|skill_update|exam_grade|vocab_check)>[\s\S]*?<\/(?:mistake|unit_check|skill_update|exam_grade|vocab_check)>/g, '')
		.trim();
}

export function buildScopeGuardConfig(
	profile: LearnerKnowledgeProfile,
	options: {
		unitOrder?: number;
		allowKanji?: boolean;
		stageTeachesPastTense?: boolean;
		stageTeachesTeForm?: boolean;
		stageTeachesAdjectives?: boolean;
	} = {}
): ScopeGuardConfig {
	const caps = profile.capabilities;
	const kanaPhaseOnly =
		!caps.copulaPresent && (options.unitOrder !== undefined ? options.unitOrder <= 5 : profile.currentUnitOrder <= 5);

	const allowPastBecauseStageTeaches =
		Boolean(options.stageTeachesPastTense) &&
		profile.overrides?.copulaPast !== false &&
		profile.overrides?.politeVerbsPast !== false;

	const forbidAllPastTense =
		!allowPastBecauseStageTeaches &&
		!caps.copulaPast &&
		!caps.politeVerbsPast &&
		!caps.verbClassesPlain;

	const forbidVerbPastTense =
		!allowPastBecauseStageTeaches &&
		!forbidAllPastTense &&
		!caps.politeVerbsPast &&
		!caps.verbClassesPlain;

	const forbidCopulaPastTense =
		!allowPastBecauseStageTeaches &&
		!forbidAllPastTense &&
		!caps.copulaPast &&
		!caps.verbClassesPlain;

	const forbidPlainPastTense =
		!allowPastBecauseStageTeaches &&
		!forbidAllPastTense &&
		!forbidVerbPastTense &&
		!caps.verbClassesPlain;

	const forbidTeForm = !caps.teFormAdjectives && !options.stageTeachesTeForm;
	const forbidAdjectives = !caps.teFormAdjectives && !options.stageTeachesAdjectives;
	const forbidUnlearnedKanji = profile.unlockedKanji.length === 0 && !options.allowKanji;

	const reminderBits: string[] = [];
	const rewriteBits: string[] = [];

	if (kanaPhaseOnly) {
		reminderBits.push('KANA PHASE ONLY (reading, voicing, glides, mora beats; no vocab meaning quizzes or grammar tenses)');
		rewriteBits.push('Stay strictly in the Kana Phase (only character reading, voicing, glides, and mora counting; always give English gloss in parentheses for any word example).');
	} else if (forbidAllPastTense) {
		reminderBits.push('STRICTLY PRESENT TENSE ONLY (zero past tense in English or Japanese)');
		rewriteBits.push('Use PRESENT tense ONLY (です / だ / じゃありません / ではありません / じゃない / 〜ます / 〜ません). Do NOT use or ask for any past tense.');
	} else {
		if (forbidVerbPastTense) {
			reminderBits.push('Copula past (でした/だった) is allowed, but NO verb past tense (no 〜ました/〜ませんでした/went/ate/drank/read)');
			rewriteBits.push('Copula past (でした/じゃありませんでした) is OK, but action verbs and verb past tense are NOT learned yet — keep to noun copula sentences only.');
		}
		if (forbidCopulaPastTense) {
			reminderBits.push('Polite verb past (〜ました/〜ませんでした) is allowed, but NO copula past (でした/だった/was/were)');
			rewriteBits.push('Polite verb past (〜ました/〜ませんでした) is OK, but copula past (でした/だった/was/were) is NOT learned yet.');
		}
		if (forbidPlainPastTense) {
			reminderBits.push('Polite past (でした / 〜ました) is allowed, but NO plain verb past (〜た / 〜なかった / た-form)');
			rewriteBits.push('Stick to polite past (でした / じゃありませんでした / 〜ました / 〜ませんでした). Plain verb past (〜た / 〜なかった) is NOT learned yet.');
		}
	}

	if (forbidTeForm) {
		reminderBits.push('NO て-form (てください/ている/てもいい/てはいけません)');
		rewriteBits.push('Do NOT use or ask for て-form (てください, ている, てもいい, てはいけません).');
	}
	if (forbidAdjectives) {
		reminderBits.push('NO い/な adjective conjugations');
		rewriteBits.push('Do NOT quiz い-adjective or な-adjective conjugations.');
	}
	if (forbidUnlearnedKanji) {
		reminderBits.push('HIRAGANA/KATAKANA ONLY (zero kanji characters in your message)');
		rewriteBits.push('Write ALL Japanese in pure hiragana/katakana ONLY — zero kanji characters.');
	}

	return {
		forbidAllPastTense,
		forbidVerbPastTense,
		forbidCopulaPastTense,
		forbidPlainPastTense,
		forbidTeForm,
		forbidAdjectives,
		forbidUnlearnedKanji,
		kanaPhaseOnly,
		perTurnReminder:
			reminderBits.length > 0
				? `HARD SCOPE CHECK FOR THIS TURN: ${reminderBits.join(' | ')}.`
				: 'Stay strictly within the learner’s KNOWN guidelines above.',
		rewriteSummary: rewriteBits.join(' ')
	};
}

/**
 * Deterministically inspects a generated tutor draft for locked-grammar / unlearned-script violations.
 * Returns a list of human-readable violation reasons (empty array = clean).
 */
export function detectScopeViolations(
	responseText: string,
	guard: ScopeGuardConfig
): string[] {
	const violations: string[] = [];
	const visible = stripXmlTags(responseText);
	const scrubbed = visible.replace(META_NO_PAST_RE, '');
	const quotedSpans = extractQuotedSpans(scrubbed);

	if (guard.forbidAllPastTense) {
		if (
			JP_COPULA_PAST_RE.test(visible) ||
			JP_POLITE_VERB_PAST_RE.test(visible) ||
			JP_PLAIN_VERB_PAST_RE.test(visible)
		) {
			violations.push('Used Japanese past-tense form when past tense is locked for this learner');
		} else if (
			PAST_TENSE_TERM_RE.test(scrubbed) ||
			EN_PROMPT_PREFIX_ANY_PAST_RE.test(scrubbed) ||
			quotedSpans.some((q) => EN_ANY_PAST_TARGET_RE.test(q))
		) {
			violations.push('Asked for or prompted English past tense when past tense is locked for this learner');
		}
	} else {
		if (guard.forbidVerbPastTense) {
			if (
				JP_POLITE_VERB_PAST_RE.test(visible) ||
				JP_PLAIN_VERB_PAST_RE.test(visible) ||
				EN_PROMPT_PREFIX_VERB_PAST_RE.test(scrubbed) ||
				quotedSpans.some((q) => EN_VERB_PAST_TARGET_RE.test(q))
			) {
				violations.push('Used or asked for verb past tense before the learner has learned verbs/verb past tense');
			}
		}
		if (guard.forbidCopulaPastTense) {
			if (
				JP_COPULA_PAST_RE.test(visible) ||
				EN_PROMPT_PREFIX_COPULA_PAST_RE.test(scrubbed) ||
				quotedSpans.some((q) => EN_COPULA_PAST_TARGET_RE.test(q))
			) {
				violations.push('Used or asked for copula past tense (でした/だった/was) when copula past is locked');
			}
		}
		if (guard.forbidPlainPastTense) {
			if (JP_PLAIN_VERB_PAST_RE.test(visible)) {
				violations.push('Used or asked for plain verb past (〜た / 〜なかった / た-form) before Unit 9');
			}
		}
	}

	if (guard.forbidTeForm && TE_FORM_RE.test(visible)) {
		violations.push('Used or asked for て-form before Unit 10');
	}

	if (guard.forbidAdjectives && ADJECTIVE_CONJ_RE.test(visible)) {
		violations.push('Quizzed い/な adjective conjugations before Unit 10');
	}

	if (guard.forbidUnlearnedKanji && KANJI_CHAR_RE.test(visible)) {
		violations.push('Included kanji characters for a kana-only learner (0 unlocked kanji)');
	}

	return violations;
}

export function buildScopeRewriteInstruction(
	violations: string[],
	guard: ScopeGuardConfig
): string {
	return `INTERNAL SCOPE CORRECTION (do NOT mention this correction or apologize to the learner):
Your previous draft violated the learner's knowledge boundary:
- ${violations.join('\n- ')}

Required fix: ${guard.rewriteSummary}

Rewrite ONLY your tutor response so it stays 100% inside what this learner KNOWS (keeping the same question number / format and any valid XML tag at the end if appropriate). Output ONLY the clean replacement response.`;
}

export function isMistakeAllowedForProfile(
	mistake: { label?: string; expected?: string; wrongInput?: string },
	profile: LearnerKnowledgeProfile,
	unitOrder?: number
): boolean {
	const combined = `${mistake.label ?? ''} ${mistake.expected ?? ''} ${mistake.wrongInput ?? ''}`;
	const caps = profile.capabilities;
	const ord = unitOrder ?? profile.currentUnitOrder;

	if (!caps.copulaPresent && UNIT_6_PLUS_GRAMMAR_RE.test(combined)) return false;
	if (!caps.copulaPast && JP_COPULA_PAST_RE.test(combined)) return false;
	if (!caps.politeVerbsPast && JP_POLITE_VERB_PAST_RE.test(combined)) return false;
	if (!caps.copulaPast && !caps.politeVerbsPast && containsPastTense(combined)) return false;
	if (!caps.numbersTimeKanji && ord <= 7 && UNIT_8_PLUS_GRAMMAR_RE.test(combined)) return false;
	if (!caps.verbClassesPlain && (JP_PLAIN_VERB_PAST_RE.test(combined) || UNIT_9_PLUS_GRAMMAR_RE.test(combined))) {
		return false;
	}
	if (!caps.teFormAdjectives && UNIT_10_PLUS_GRAMMAR_RE.test(combined)) return false;
	if (!caps.n5Connectors && UNIT_11_PLUS_GRAMMAR_RE.test(combined)) return false;
	return true;
}

export function filterMistakesForProfile<
	T extends { label?: string; expected?: string; wrongInput?: string }
>(mistakes: T[] | undefined, profile: LearnerKnowledgeProfile, unitOrder?: number): T[] {
	if (!Array.isArray(mistakes)) return [];
	return mistakes.filter((m) => isMistakeAllowedForProfile(m, profile, unitOrder));
}

export function sanitizeSocraticBriefForProfile(
	brief: string | undefined,
	profile: LearnerKnowledgeProfile
): string {
	const trimmed = brief?.trim() ?? '';
	if (!trimmed) return '';
	const caps = profile.capabilities;
	if (!caps.copulaPast && !caps.politeVerbsPast && containsPastTense(trimmed)) {
		return '';
	}
	if (!caps.teFormAdjectives && TE_FORM_RE.test(trimmed)) {
		return '';
	}
	if (!caps.verbClassesPlain && JP_PLAIN_VERB_PAST_RE.test(trimmed)) {
		return '';
	}
	return trimmed;
}

/**
 * Legacy helper kept for compatibility: returns an explicit present-tense-only constraint
 * when the learner's profile does NOT yet know past tense.
 */
export function buildNoPastTenseConstraintForProfile(
	profile: LearnerKnowledgeProfile,
	options: { unitOrder?: number; stageTeachesPastTense?: boolean } = {}
): string {
	const guard = buildScopeGuardConfig(profile, options);
	if (guard.forbidAllPastTense) {
		return `
## ABSOLUTE HARD CONSTRAINT — ZERO PAST TENSE
- This learner has NOT learned past tense yet.
- FORBIDDEN in ALL questions, examples, and translations:
  - NO English past tense in questions or translation prompts ("was", "were", "did", "went", "ate", "drank", "bought", "read yesterday", "was not", "didn't", "yesterday").
  - NO Japanese past tense forms (NO でした, だった, じゃありませんでした, ではありませんでした, じゃなかった, 〜ました, 〜ませんでした, 〜た, 〜なかった).
- Stay strictly in PRESENT / NON-PAST tense.`;
	}
	if (guard.forbidVerbPastTense) {
		return `
## HARD CONSTRAINT — COPULA PAST ONLY (NO VERBS / NO VERB PAST TENSE YET)
- The learner knows copula present & past (です / じゃありません / でした / じゃありませんでした and plain だ / じゃない / だった / じゃなかった), but has NOT learned action verbs yet.
- NEVER ask about or use action verbs or verb past tense (NO 〜ます, 〜ません, 〜ました, 〜ませんでした, 〜た).`;
	}
	if (guard.forbidCopulaPastTense) {
		return `
## HARD CONSTRAINT — POLITE VERB PAST ONLY (NO COPULA PAST YET)
- The learner knows polite verbs (〜ます / 〜ません / 〜ました / 〜ませんでした), but has NOT learned copula past (でした / だった / じゃありませんでした) yet.
- NEVER ask about or use でした / だった / じゃありませんでした / "was" / "were".`;
	}
	if (guard.forbidPlainPastTense) {
		return `
## HARD CONSTRAINT — POLITE PAST ONLY (NO PLAIN VERB PAST 〜た / 〜なかった YET)
- The learner knows polite past (でした / じゃありませんでした / 〜ました / 〜ませんでした), but has NOT learned plain verb conjugations (〜ない / 〜た / 〜なかった) or Ichidan/Godan rules yet.
- Stick strictly to polite verb forms (〜ます / 〜ません / 〜ました / 〜ませんでした) — NEVER ask for plain past (た-form / 〜た / 〜なかった).`;
	}
	return '';
}

export function buildOpeningScopeReminder(
	profile: LearnerKnowledgeProfile,
	unitOrder?: number
): string {
	const guard = buildScopeGuardConfig(profile, { unitOrder });
	if (guard.kanaPhaseOnly) {
		return ' (Kana phase only — strictly reading, voicing, glides, and mora timing; no vocabulary meanings or grammar tenses.)';
	}
	if (guard.forbidAllPastTense) {
		return ' (Strictly PRESENT tense only — do NOT ask about or use past tense in any question.)';
	}
	if (guard.forbidVerbPastTense) {
		return ' (Copula nouns only — present & past copula allowed; do NOT use action verbs or verb past tense.)';
	}
	if (guard.forbidPlainPastTense) {
		return ' (Polite present & polite past allowed — do NOT ask for plain verb past た-form, て-form, or unlearned grammar.)';
	}
	return '';
}
