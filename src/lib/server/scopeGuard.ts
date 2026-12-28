export const PAST_TENSE_UNLOCK_UNIT = 9;

const PAST_TENSE_RE =
	/でした|だった|じゃありませんでした|ではありませんでした|じゃなかった|ではありませんだった|ませんでした|ました|なかった|た形|た-form|\bpast\s*tense\b|\bpast\s+(?:negative|affirmative|polite|plain|form|copula|verb)\b|\bta-form\b|\bdeshita\b|\bdatta\b|\bmashita\b|\bmasendeshita\b|\bnakatta\b/i;

const UNIT_9_PLUS_GRAMMAR_RE =
	/godan|ichidan|五段|一段|conjugat|〜たい|たいです|ましょう|ませんか|て-form|て形|てください|ている|てもいい|てはいけません|adjective|い-adj|な-adj|形容詞|まえに|あとで|ことができる|〜たり|volitional|potential/i;

const UNIT_8_PLUS_GRAMMAR_RE =
	/onyomi|kunyomi|音読み|訓読み|よじ|しちじ|くじ|さんびゃく|ひゃくえん|ついたち|四時|九時|三百/i;

const UNIT_6_PLUS_GRAMMAR_RE =
	/copula|particle|topic|subject|direct object|ではありません|じゃありません|じゃない|です\b|は\s*vs\s*が|に\s*vs\s*で/i;

const UNIT_10_PLUS_GRAMMAR_RE =
	/て-form|て形|てください|ている|てもいい|てはいけません|adjective|い-adj|な-adj|形容詞|まえに|あとで|ことができる|〜たり/i;

const UNIT_11_PLUS_GRAMMAR_RE =
	/まえに|あとで|ことができる|〜たり|より|のほうが|一番/i;

export function containsPastTense(text: string): boolean {
	return PAST_TENSE_RE.test(text);
}

export function isMistakeAllowedForUnit(
	mistake: { label?: string; expected?: string; wrongInput?: string },
	unitOrder: number
): boolean {
	const combined = `${mistake.label ?? ''} ${mistake.expected ?? ''} ${mistake.wrongInput ?? ''}`;
	if (unitOrder < PAST_TENSE_UNLOCK_UNIT) {
		if (containsPastTense(combined) || UNIT_9_PLUS_GRAMMAR_RE.test(combined)) {
			return false;
		}
	}
	if (unitOrder <= 7 && UNIT_8_PLUS_GRAMMAR_RE.test(combined)) {
		return false;
	}
	if (unitOrder <= 5 && UNIT_6_PLUS_GRAMMAR_RE.test(combined)) {
		return false;
	}
	if (unitOrder === 9 && UNIT_10_PLUS_GRAMMAR_RE.test(combined)) {
		return false;
	}
	if (unitOrder === 10 && UNIT_11_PLUS_GRAMMAR_RE.test(combined)) {
		return false;
	}
	return true;
}

export function filterMistakesForUnit<
	T extends { label?: string; expected?: string; wrongInput?: string }
>(mistakes: T[] | undefined, unitOrder: number): T[] {
	if (!Array.isArray(mistakes)) return [];
	return mistakes.filter((m) => isMistakeAllowedForUnit(m, unitOrder));
}

export function sanitizeSocraticBrief(brief: string | undefined, unitOrder: number): string {
	const trimmed = brief?.trim() ?? '';
	if (!trimmed) return '';
	if (unitOrder < PAST_TENSE_UNLOCK_UNIT && containsPastTense(trimmed)) {
		return '';
	}
	return trimmed;
}

export function buildNoPastTenseConstraint(unitOrder: number): string {
	if (unitOrder >= PAST_TENSE_UNLOCK_UNIT) return '';

	const unit8TimeNote =
		unitOrder === 8
			? '\n- Even though きのう (昨日 = yesterday) appears as a standalone vocabulary/kanji word in Unit 8, NEVER ask the learner to build or conjugate a past-tense sentence with きのう — only test its reading or meaning as a standalone word.'
			: '';

	return `
## ABSOLUTE HARD CONSTRAINT — ZERO PAST TENSE (Units 1–8)
- Past tense is NOT taught until Unit 9. The learner has NOT learned past tense yet.
- FORBIDDEN in ALL questions, examples, and translations:
  - NO English past tense ("was", "were", "did", "went", "ate", "drank", "read yesterday", "was not", "didn't").
  - NO Japanese past tense forms (NO でした, だった, じゃありませんでした, ではありませんでした, じゃなかった, 〜ました, 〜ませんでした, 〜た, 〜なかった).${unit8TimeNote}
- Every single question and every single Japanese sentence MUST stay strictly in PRESENT / NON-PAST tense (e.g., です / だ / じゃありません / ではありません / じゃない / 〜ます / 〜ません).
- Final self-check before outputting: does your question ask for, translate, or contain past tense? If YES, discard it and replace it with a present-tense question from the Taught Concept Lessons above.`;
}

export function buildOpeningPresentTenseReminder(unitOrder: number): string {
	if (unitOrder >= PAST_TENSE_UNLOCK_UNIT) return '';
	if (unitOrder <= 5) {
		return ' (Kana phase only — strictly reading, voicing, glides, and mora timing; no vocabulary meanings or grammar tenses.)';
	}
	return ' (Strictly PRESENT tense only — do NOT ask about or use past tense in any question.)';
}
