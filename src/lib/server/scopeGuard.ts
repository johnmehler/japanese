import type { LearnerKnowledgeProfile } from '$lib/learnerProfile';

export const PAST_TENSE_UNLOCK_UNIT = 6;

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

const JP_COPULA_PAST_RE =
	/でした|だった|じゃ\s*ありませんでした|では\s*ありませんでした|じゃ\s*なかった|では\s*なかった|\b(?:deshita|datta|ja\s*arimasendeshita|dewa\s*arimasendeshita|janakatta)\b/i;

const JP_POLITE_VERB_PAST_RE =
	/ませんでした|ました|\b(?:mashita|masen\s*deshita)\b/i;

const JP_POLITE_PRESENT_VERB_RE =
	/(?:[あ-んぁ-ゖ]|[\u4e00-\u9faf])(?:ます|ません)(?![で])|\b(?:tabemasu|nomimasu|ikimasu|kimasu|mimasu|yomimasu|kakimasu|kaimasu|kikimasu|hanashimasu|shimasu|benkyoushimasu|masu-form|ます-form|ます-stem)\b/i;

const JP_PLAIN_VERB_PAST_RE =
	/(?<!じゃ)(?<!では)(?<!じゃ\s)(?<!では\s)なかった|た形|た-form|\bta-form\b|\b(?:plain|casual)\s+past\b|食べた(?!い)|飲んだ|読んだ|書いた(?!い)|買った|見た(?!い)|聞いた(?!い)|話した(?!い)|行った|来た(?!い)|起きた(?!い)|寝た(?!い)|帰った|入った|出た(?!い)|会った|作った|消した(?!い)|降った|たべた(?!い)|のんだ|よんだ|(?<![おな])かいた(?!い)|はなした(?!い)|べんきょうした(?!い)|かえった|はいった|おきた(?!い)|つくった|きいた(?!い)|けした(?!い)|ふった|まった|あそんだ|あけた(?!い)|のった|うった|(?<![あ-んぁ-ゖ])(?:いった|ねた|でた)(?=[。？！、\s」)よか]|$)|\b(?:tabeta|nonda|yonda|kaita|itta|katta|mita|kiita|hanashita)\b/i;

const PAST_TENSE_TERM_RE =
	/\bpast\s+(?:tense|form|negative|affirmative|polite|plain|copula|verb)\b|\b(?:in|into|to)\s+(?:the\s+)?past\b|\bpast\s+of\b|\bta-form\b|た形|た-form|過去形/i;

const META_NO_PAST_RE =
	/\b(?:no|not|avoid|without|skip|haven['’]t\s+(?:learned|covered|studied)|don['’]t\s+(?:know|use)|excluding|stick\s+to\s+present\s+instead\s+of)\s+(?:the\s+)?past\s+tense\b|\bpast\s+tense\s+(?:comes|is\s+taught|unlocks)\s+in\b|\bhalf\s+past\b/gi;

// Note: avoids bare "left" (which false-positives on "bottom-left" / "opens to the left")
const EN_ANY_PAST_TARGET_RE =
	/\b(?:was|were|wasn['’]t|weren['’]t|did|didn['’]t|went|ate|drank|bought|wrote|saw|watched|heard|listened|spoke|talked|studied|came|met|made|slept|woke|returned|entered|left\s+(?:the|home|school|work|early|for)|rained|had|yesterday|last\s+(?:week|night|month|year))\b/i;

const EN_ANY_PAST_NO_YESTERDAY_RE =
	/\b(?:was|were|wasn['’]t|weren['’]t|did|didn['’]t|went|ate|drank|bought|wrote|saw|watched|heard|listened|spoke|talked|studied|came|met|made|slept|woke|returned|entered|left\s+(?:the|home|school|work|early|for)|rained|had|last\s+(?:week|night|month|year))\b/i;

const EN_VERB_PAST_TARGET_RE =
	/\b(?:did|didn['’]t|went|ate|drank|bought|wrote|saw|watched|heard|listened|spoke|talked|studied|came|met|made|slept|woke|returned|entered|left\s+(?:the|home|school|work|early|for)|rained|had)\b/i;

const EN_COPULA_PAST_TARGET_RE = /\b(?:was|were|wasn['’]t|weren['’]t)\b/i;

const EN_PROMPT_PREFIX_ANY_PAST_RE =
	/(?:how\s+(?:do|would)\s+you\s+say|translate(?:\s+into\s+japanese)?|say\s+in\s+japanese|write\s+in\s+japanese|put\s+this\s+into\s+japanese|express|now\s+try\s*:|turn\s+[^.?!\n]{1,45}\s+into|change\s+[^.?!\n]{1,45}\s+to)\b[\s:\n]{0,4}[^.?!]{0,95}\b(?:was|were|wasn['’]t|weren['’]t|did|didn['’]t|went|ate|drank|bought|wrote|saw|watched|heard|listened|spoke|talked|studied|came|met|made|slept|woke|returned|entered|rained|had|yesterday|past)\b/i;

const EN_PROMPT_PREFIX_VERB_PAST_RE =
	/(?:how\s+(?:do|would)\s+you\s+say|translate(?:\s+into\s+japanese)?|say\s+in\s+japanese|write\s+in\s+japanese|put\s+this\s+into\s+japanese|express|now\s+try\s*:|turn\s+[^.?!\n]{1,45}\s+into|change\s+[^.?!\n]{1,45}\s+to)\b[\s:\n]{0,4}[^.?!]{0,95}\b(?:did|didn['’]t|went|ate|drank|bought|wrote|saw|watched|heard|listened|spoke|talked|studied|came|met|made|slept|woke|returned|entered|rained|had)\b/i;

const EN_PROMPT_PREFIX_COPULA_PAST_RE =
	/(?:how\s+(?:do|would)\s+you\s+say|translate(?:\s+into\s+japanese)?|say\s+in\s+japanese|write\s+in\s+japanese|put\s+this\s+into\s+japanese|express|now\s+try\s*:|turn\s+[^.?!\n]{1,45}\s+into|change\s+[^.?!\n]{1,45}\s+to)\b[\s:\n]{0,4}[^.?!]{0,95}\b(?:was|were|wasn['’]t|weren['’]t)\b/i;

const KANA_PHASE_MEANING_QUIZ_RE =
	/\b(?:what\s+does\s+[^?.\n]{1,30}\s+mean|what\s+is\s+the\s+(?:english\s+)?meaning\s+of|translate\s+[^?.\n]{1,30}\s+into\s+english)\b/i;

const KANA_PHASE_GRAMMAR_RE =
	/じゃありません|ではありません|ですか|です(?=[。？！\s」]|$)|ました|ませんでした|(?:[あ-んぁ-ゖ]|[\u4e00-\u9faf])(?:ます|ません)(?=[。？！\s」]|$)/;

const TE_FORM_RE =
	/て-form|て形|\bte-form\b|[てで]\s*(?:ください|下さい|います|いません|いました|いる|いない|いた|もいい|はいけません|から|みる|しまう)|\b(?:te|de)\s*(?:kudasai|iru|imasu|imasen|imashita|mo\s*ii|wa\s*ikemasen)\b/i;

const ADJECTIVE_CONJ_RE =
	/い-adj|な-adj|\bi-adjective\b|\bna-adjective\b|形容詞|高くない|高かった|高くなかった|安くない|安かった|大きくない|大きかった|小さくない|小さかった|新しくない|新しかった|古くない|古かった|たかくない|たかかった|やすくない|やすかった|おおきくない|おおきかった|ちいさくない|ちいさかった|あたらしくない|あたらしかった|ふるくない|ふるかった|あつくない|あつかった|つめたくない|つめたかった|よかった|きれいじゃ|きれいでした|しずかじゃ|しずかでした|静かじゃ|静かでした/i;

const UNIT_9_ONLY_GRAMMAR_RE =
	/\bgodan\b|\bichidan\b|五段|一段|〜たい|たいです|ましょう|ませんか/i;

const UNIT_9_PLUS_GRAMMAR_RE =
	/godan|ichidan|五段|一段|〜たい|たいです|ましょう|ませんか|て-form|て形|てください|ている|てもいい|てはいけません|adjective|い-adj|な-adj|形容詞|まえに|あとで|ことができる|〜たり|volitional|potential/i;

const UNIT_8_PLUS_GRAMMAR_RE =
	/onyomi|kunyomi|音読み|訓読み|よじ|しちじ|くじ|さんびゃく|ひゃくえん|ついたち|四時|九時|三百/i;

const UNIT_6_PLUS_GRAMMAR_RE =
	/copula|particle|topic|subject|direct object|ではありません|じゃありません|じゃない|です|は\s*vs\s*が|に\s*vs\s*で/i;

const UNIT_10_PLUS_GRAMMAR_RE =
	/て-form|て形|てください|ている|てもいい|てはいけません|adjective|い-adj|な-adj|形容詞|まえに|あとで|ことができる|〜たり/i;

const UNIT_11_PLUS_GRAMMAR_RE = /まえに|あとで|ことができる|〜たり|より|のほうが|一番|いちばん/i;

const KANJI_CHAR_RE = /[\u4e00-\u9faf]/;
const KANJI_RUN_RE = /[\u4e00-\u9faf]+/g;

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
	// Double quotes, smart double quotes, Japanese brackets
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
	// Markdown bold (**...**) and backticks (`...`) commonly used to highlight target phrases
	const mdRe = /\*\*([^*\n]{3,140})\*\*|`([^`\n]{3,140})`/g;
	while ((m = mdRe.exec(text)) !== null) {
		spans.push(m[1] ?? m[2]);
	}
	return spans;
}

function stripXmlTags(text: string): string {
	return text
		.replace(
			/<(?:mistake|unit_check|skill_update|exam_grade|vocab_check)>[\s\S]*?<\/(?:mistake|unit_check|skill_update|exam_grade|vocab_check)>/g,
			''
		)
		.trim();
}

function hasUnannotatedUnlearnedKanji(text: string, allowedKanji: string[]): boolean {
	const allowed = new Set(allowedKanji);
	let m: RegExpExecArray | null;
	KANJI_RUN_RE.lastIndex = 0;
	while ((m = KANJI_RUN_RE.exec(text)) !== null) {
		const run = m[0];
		const hasUnknown = [...run].some((ch) => !allowed.has(ch));
		if (!hasUnknown) continue;
		// Check if immediately followed (within up to 3 trailing okurigana) by furigana in parentheses
		const tail = text.slice(m.index + run.length, m.index + run.length + 14);
		if (/^[\u3040-\u309f]{0,3}\s*[（(][\u3040-\u30ffー\s]+[）)]/.test(tail)) {
			continue;
		}
		return true;
	}
	return false;
}

export function buildScopeGuardConfig(
	profile: LearnerKnowledgeProfile,
	options: {
		unitOrder?: number;
		allowKanji?: boolean;
		stageTeachesPastTense?: boolean;
		stageTeachesPlainPast?: boolean;
		stageTeachesTeForm?: boolean;
		stageTeachesAdjectives?: boolean;
		stageTeachesVerbs?: boolean;
	} = {}
): ScopeGuardConfig {
	const caps = profile.capabilities;
	const kanaPhaseOnly =
		!caps.copulaPresent &&
		!options.stageTeachesVerbs &&
		(options.unitOrder !== undefined ? options.unitOrder <= 5 : profile.currentUnitOrder <= 5);

	const allowPastBecauseStageTeaches =
		Boolean(options.stageTeachesPastTense) &&
		profile.overrides?.copulaPast !== false &&
		profile.overrides?.politeVerbsPast !== false;

	const allowPlainPastBecauseStageTeaches =
		Boolean(options.stageTeachesPlainPast ?? options.stageTeachesPastTense) &&
		profile.overrides?.verbClassesPlain !== false;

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
		!allowPlainPastBecauseStageTeaches &&
		!forbidAllPastTense &&
		!forbidVerbPastTense &&
		!caps.verbClassesPlain;

	const forbidPolitePresentVerbs =
		!kanaPhaseOnly &&
		!caps.politeVerbsPresent &&
		!options.stageTeachesVerbs &&
		caps.copulaPresent;

	const forbidUnit9Grammar =
		!caps.verbClassesPlain &&
		!allowPlainPastBecauseStageTeaches &&
		!options.stageTeachesVerbs;

	const forbidTeForm = !caps.teFormAdjectives && !options.stageTeachesTeForm;
	const forbidAdjectives = !caps.teFormAdjectives && !options.stageTeachesAdjectives;
	const forbidUnlearnedKanji = profile.unlockedKanji.length === 0 && !options.allowKanji;
	const allowedKanji =
		!forbidUnlearnedKanji && profile.unlockedKanji.length > 0 && !options.allowKanji
			? profile.unlockedKanji
			: undefined;

	const allowStandaloneYesterday = options.unitOrder === 8 && forbidAllPastTense;

	const reminderBits: string[] = [];
	const rewriteBits: string[] = [];

	if (kanaPhaseOnly) {
		reminderBits.push(
			'KANA PHASE ONLY (reading, voicing, glides, mora beats; no vocab meaning quizzes or grammar sentences)'
		);
		rewriteBits.push(
			'Stay strictly in the Kana Phase (only character reading, voicing, glides, and mora counting; always give English gloss in parentheses for any word example, never ask what a word means, and never use です/ます grammar sentences).'
		);
	} else if (forbidAllPastTense) {
		reminderBits.push('STRICTLY PRESENT TENSE ONLY (zero past tense in English or Japanese)');
		rewriteBits.push(
			'Use PRESENT tense ONLY (です / だ / じゃありません / ではありません / じゃない / 〜ます / 〜ません). Do NOT use or ask for any past tense.'
		);
	} else {
		if (forbidVerbPastTense) {
			reminderBits.push(
				'Copula past (でした/だった) is allowed, but NO action verbs or verb past tense (no 〜ます/〜ました/went/ate/drank)'
			);
			rewriteBits.push(
				'Copula present & past (です/でした/じゃありませんでした) are OK, but action verbs (〜ます/〜ました) are NOT learned yet — keep to noun copula sentences only.'
			);
		}
		if (forbidCopulaPastTense) {
			reminderBits.push(
				'Polite verb past (〜ました/〜ませんでした) is allowed, but NO copula past (でした/だった/was/were)'
			);
			rewriteBits.push(
				'Polite verb past (〜ました/〜ませんでした) is OK, but copula past (でした/だった/was/were) is NOT learned yet.'
			);
		}
		if (forbidPlainPastTense) {
			reminderBits.push(
				'Polite past (でした / 〜ました) is allowed, but NO plain verb past (〜た / 〜なかった / た-form)'
			);
			rewriteBits.push(
				'Stick to polite past (でした / じゃありませんでした / 〜ました / 〜ませんでした). Plain verb past (〜た / 〜なかった) is NOT learned yet.'
			);
		}
	}

	if (forbidPolitePresentVerbs) {
		reminderBits.push('NO action verbs (〜ます/〜ません) yet — noun copula sentences only');
		rewriteBits.push('Do NOT use action verbs (〜ます/〜ません) yet — stick to noun copula sentences.');
	}
	if (forbidUnit9Grammar) {
		reminderBits.push('NO Godan/Ichidan terminology or 〜たい/〜ましょう/〜ませんか yet');
		rewriteBits.push(
			'Do NOT introduce Godan/Ichidan terminology or 〜たい/〜ましょう/〜ませんか yet.'
		);
	}
	if (forbidTeForm) {
		reminderBits.push('NO て-form (てください/ている/てもいい/てはいけません)');
		rewriteBits.push(
			'Do NOT use or ask for て-form (てください, ている, てもいい, てはいけません).'
		);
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
		forbidPolitePresentVerbs,
		forbidUnit9Grammar,
		forbidTeForm,
		forbidAdjectives,
		forbidUnlearnedKanji,
		allowedKanji,
		kanaPhaseOnly,
		allowStandaloneYesterday,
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

	if (guard.kanaPhaseOnly) {
		if (KANA_PHASE_MEANING_QUIZ_RE.test(visible)) {
			violations.push('Quizzed English vocabulary meaning during the Kana Phase (Units 1–5)');
		}
		if (KANA_PHASE_GRAMMAR_RE.test(visible)) {
			violations.push('Used copula or verb grammar sentences during the Kana Phase (Units 1–5)');
		}
	}

	if (guard.forbidAllPastTense) {
		const pastTargetRe = guard.allowStandaloneYesterday
			? EN_ANY_PAST_NO_YESTERDAY_RE
			: EN_ANY_PAST_TARGET_RE;

		if (
			JP_COPULA_PAST_RE.test(visible) ||
			JP_POLITE_VERB_PAST_RE.test(visible) ||
			JP_PLAIN_VERB_PAST_RE.test(visible)
		) {
			violations.push('Used Japanese past-tense form when past tense is locked for this learner');
		} else if (
			PAST_TENSE_TERM_RE.test(scrubbed) ||
			(!guard.allowStandaloneYesterday && EN_PROMPT_PREFIX_ANY_PAST_RE.test(scrubbed)) ||
			quotedSpans.some((q) => pastTargetRe.test(q))
		) {
			violations.push(
				'Asked for or prompted English past tense when past tense is locked for this learner'
			);
		}
	} else {
		if (guard.forbidVerbPastTense) {
			if (
				JP_POLITE_VERB_PAST_RE.test(visible) ||
				JP_PLAIN_VERB_PAST_RE.test(visible) ||
				EN_PROMPT_PREFIX_VERB_PAST_RE.test(scrubbed) ||
				quotedSpans.some((q) => EN_VERB_PAST_TARGET_RE.test(q))
			) {
				violations.push(
					'Used or asked for verb past tense before the learner has learned verbs/verb past tense'
				);
			}
		}
		if (guard.forbidCopulaPastTense) {
			if (
				JP_COPULA_PAST_RE.test(visible) ||
				EN_PROMPT_PREFIX_COPULA_PAST_RE.test(scrubbed) ||
				quotedSpans.some((q) => EN_COPULA_PAST_TARGET_RE.test(q))
			) {
				violations.push(
					'Used or asked for copula past tense (でした/だった/was) when copula past is locked'
				);
			}
		}
		if (guard.forbidPlainPastTense) {
			if (JP_PLAIN_VERB_PAST_RE.test(visible)) {
				violations.push('Used or asked for plain verb past (〜た / 〜なかった / た-form) before Unit 9');
			}
		}
	}

	if (guard.forbidPolitePresentVerbs && JP_POLITE_PRESENT_VERB_RE.test(visible)) {
		violations.push('Used action verbs (〜ます/〜ません) before Unit 7');
	}

	if (guard.forbidUnit9Grammar && UNIT_9_ONLY_GRAMMAR_RE.test(visible)) {
		violations.push('Used Unit 9 grammar (Godan/Ichidan, 〜たい, 〜ましょう, 〜ませんか) before Unit 9');
	}

	if (guard.forbidTeForm && TE_FORM_RE.test(visible)) {
		violations.push('Used or asked for て-form before Unit 10');
	}

	if (guard.forbidAdjectives && ADJECTIVE_CONJ_RE.test(visible)) {
		violations.push('Quizzed い/な adjective conjugations before Unit 10');
	}

	if (guard.forbidUnlearnedKanji && KANJI_CHAR_RE.test(visible)) {
		violations.push('Included kanji characters for a kana-only learner (0 unlocked kanji)');
	} else if (
		guard.allowedKanji &&
		guard.allowedKanji.length > 0 &&
		hasUnannotatedUnlearnedKanji(visible, guard.allowedKanji)
	) {
		violations.push('Included unlearned kanji without furigana in parentheses');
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

Required fix: ${guard.rewriteSummary || 'Stay strictly inside the learner’s KNOWN guidelines and add furigana in parentheses for any unlearned kanji.'}

Rewrite ONLY your tutor response so it stays 100% inside what this learner KNOWS (keeping the same question number / format and preserving any terminal XML tag like <unit_check>, <exam_grade>, <vocab_check>, or <skill_update> verbatim if your previous draft ended with one). Output ONLY the clean replacement response.`;
}

export function isMistakeAllowedForProfile(
	mistake: { label?: string; expected?: string; wrongInput?: string; lastWrongInput?: string },
	profile: LearnerKnowledgeProfile,
	unitOrder?: number
): boolean {
	const combined = `${mistake.label ?? ''} ${mistake.expected ?? ''} ${mistake.wrongInput ?? ''} ${mistake.lastWrongInput ?? ''}`;
	const caps = profile.capabilities;
	const ord = unitOrder ?? profile.currentUnitOrder;

	if (!caps.copulaPresent && UNIT_6_PLUS_GRAMMAR_RE.test(combined)) return false;
	if (!caps.copulaPresent && ord <= 5 && KANJI_CHAR_RE.test(combined)) return false;
	if (profile.unlockedKanji.length === 0 && ord <= 7 && KANJI_CHAR_RE.test(combined)) return false;
	if (!caps.copulaPast && JP_COPULA_PAST_RE.test(combined)) return false;
	if (!caps.politeVerbsPresent && JP_POLITE_PRESENT_VERB_RE.test(combined)) return false;
	if (!caps.politeVerbsPast && JP_POLITE_VERB_PAST_RE.test(combined)) return false;
	if (!caps.copulaPast && !caps.politeVerbsPast && containsPastTense(combined)) return false;
	if (!caps.numbersTimeKanji && ord <= 7 && UNIT_8_PLUS_GRAMMAR_RE.test(combined)) return false;
	if (
		!caps.verbClassesPlain &&
		(JP_PLAIN_VERB_PAST_RE.test(combined) || UNIT_9_PLUS_GRAMMAR_RE.test(combined))
	) {
		return false;
	}
	if (!caps.teFormAdjectives && UNIT_10_PLUS_GRAMMAR_RE.test(combined)) return false;
	if (!caps.n5Connectors && UNIT_11_PLUS_GRAMMAR_RE.test(combined)) return false;
	return true;
}

export function filterMistakesForProfile<
	T extends { label?: string; expected?: string; wrongInput?: string; lastWrongInput?: string }
>(mistakes: T[] | undefined, profile: LearnerKnowledgeProfile, unitOrder?: number): T[] {
	if (!Array.isArray(mistakes)) return [];
	return mistakes.filter((m) => isMistakeAllowedForProfile(m, profile, unitOrder));
}

export function sanitizeSocraticBriefForProfile(
	brief: string | undefined,
	profile: LearnerKnowledgeProfile,
	options: { unitOrder?: number; allowKanji?: boolean } = {}
): string {
	const trimmed = brief?.trim() ?? '';
	if (!trimmed) return '';
	const guard = buildScopeGuardConfig(profile, options);
	const violations = detectScopeViolations(trimmed, guard);
	if (violations.length > 0) {
		return '';
	}
	return trimmed;
}

export function buildNoPastTenseConstraintForProfile(
	profile: LearnerKnowledgeProfile,
	options: {
		unitOrder?: number;
		stageTeachesPastTense?: boolean;
		stageTeachesPlainPast?: boolean;
		stageTeachesVerbs?: boolean;
	} = {}
): string {
	const guard = buildScopeGuardConfig(profile, options);
	if (guard.forbidAllPastTense) {
		return `
## ABSOLUTE HARD CONSTRAINT — ZERO PAST TENSE
- This learner has NOT learned past tense yet.
- FORBIDDEN in ALL questions, examples, and translations:
  - NO English past tense in questions or translation prompts ("was", "were", "did", "went", "ate", "drank", "bought", "read yesterday", "was not", "didn't").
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
	unitOrder?: number,
	options: { stageTeachesVerbs?: boolean } = {}
): string {
	const guard = buildScopeGuardConfig(profile, { unitOrder, ...options });
	if (guard.kanaPhaseOnly) {
		return ' (Kana phase only — strictly reading, voicing, glides, and mora timing; no vocabulary meanings or grammar tenses.)';
	}
	if (guard.forbidAllPastTense) {
		return ' (Strictly PRESENT tense only — do NOT ask about or use past tense in any question.)';
	}
	if (guard.forbidVerbPastTense) {
		return ' (Copula nouns only — present & past copula allowed; do NOT use action verbs or verb past tense.)';
	}
	if (guard.forbidCopulaPastTense) {
		return ' (Polite verb present & past allowed — do NOT use copula past でした/だった or plain verb past た-form.)';
	}
	if (guard.forbidPlainPastTense) {
		return ' (Polite present & polite past allowed — do NOT ask for plain verb past た-form, て-form, or unlearned grammar.)';
	}
	return '';
}
