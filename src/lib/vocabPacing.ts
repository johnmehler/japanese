import { getN4VocabChapters, getN5VocabChapters, type VocabChapter, type VocabSet } from '$lib/data/vocab';
import { getRecord, isWeakOrFlagged, type MasteryMap } from '$lib/masteryStore';

/**
 * Maximum number of Fluency Path units the learner may move ahead of the
 * earliest unit whose vocabulary deck has not yet reached the mastery bar.
 * Example (maxLead = 2):
 *   - If Unit 6 vocab is unmastered, Units 6, 7, and 8 are allowed,
 *     while Unit 9+ is held until Unit 6 vocab reaches 80% mastered.
 */
export const MAX_VOCAB_LEAD_UNITS = 2;
export const VOCAB_UNIT_MASTERY_THRESHOLD = 0.8;

export interface VocabUnitPacing {
	pathUnit: number;
	title: string;
	known: number;
	weak: number;
	total: number;
	targetKnown: number;
	remainingToMaster: number;
	pct: number;
	mastered: boolean;
	nextSet: VocabSet | null;
}

export interface VocabPacingStatus {
	level: 'n5' | 'n4';
	maxLeadUnits: number;
	thresholdPct: number;
	units: VocabUnitPacing[];
	/** Earliest unit whose vocab deck has not yet reached the mastery bar (null if all mastered). */
	earliestUnmastered: VocabUnitPacing | null;
	/** Highest unit order currently permitted before hitting the vocab pacing hold. */
	maxAllowedUnitOrder: number;
	/** All units behind the current frontier that still need vocab mastery. */
	laggingUnits: VocabUnitPacing[];
	/** True when the learner's current frontier unit is blocked by unmastered earlier vocab. */
	isBlockedForCurrent: boolean;
	/** How many units ahead the requested/current unit is of the earliest unmastered vocab unit. */
	leadOverEarliest: number;
}

function evaluateChapters(
	level: 'n5' | 'n4',
	chapters: VocabChapter[],
	mastery: MasteryMap,
	currentUnitOrder: number,
	maxUnitOrder: number
): VocabPacingStatus {
	const units: VocabUnitPacing[] = chapters.map((ch) => {
		const allWords = ch.sets.flatMap((s) => s.words);
		let known = 0;
		let weak = 0;
		for (const w of allWords) {
			const rec = getRecord(mastery, `vocab:${w.id}`);
			if (rec.status === 'known') known++;
			if (isWeakOrFlagged(rec)) weak++;
		}
		const total = allWords.length;
		const targetKnown = Math.ceil(total * VOCAB_UNIT_MASTERY_THRESHOLD);
		const remainingToMaster = Math.max(0, targetKnown - known);
		const mastered = total === 0 || known >= targetKnown;
		const nextSet =
			ch.sets.find((s) => s.words.some((w) => getRecord(mastery, `vocab:${w.id}`).status !== 'known')) ??
			ch.sets[0] ??
			null;
		return {
			pathUnit: ch.pathUnit,
			title: ch.title,
			known,
			weak,
			total,
			targetKnown,
			remainingToMaster,
			pct: Math.min(100, Math.round((known / Math.max(1, total)) * 100)),
			mastered,
			nextSet
		};
	});

	const earliestUnmastered = units.find((u) => !u.mastered) ?? null;
	const maxAllowedUnitOrder = earliestUnmastered
		? Math.min(maxUnitOrder, earliestUnmastered.pathUnit + MAX_VOCAB_LEAD_UNITS)
		: maxUnitOrder;

	const laggingUnits = units.filter((u) => !u.mastered && u.pathUnit < currentUnitOrder);
	const leadOverEarliest = earliestUnmastered ? Math.max(0, currentUnitOrder - earliestUnmastered.pathUnit) : 0;
	const isBlockedForCurrent = earliestUnmastered !== null && currentUnitOrder > maxAllowedUnitOrder;

	return {
		level,
		maxLeadUnits: MAX_VOCAB_LEAD_UNITS,
		thresholdPct: Math.round(VOCAB_UNIT_MASTERY_THRESHOLD * 100),
		units,
		earliestUnmastered,
		maxAllowedUnitOrder,
		laggingUnits,
		isBlockedForCurrent,
		leadOverEarliest
	};
}

export function computeN5VocabPacing(mastery: MasteryMap, currentUnitOrder: number): VocabPacingStatus {
	return evaluateChapters('n5', getN5VocabChapters(), mastery, currentUnitOrder, 12);
}

export function computeN4VocabPacing(mastery: MasteryMap, currentChapterOrder: number): VocabPacingStatus {
	return evaluateChapters('n4', getN4VocabChapters(), mastery, currentChapterOrder, 6);
}

export function isUnitHeldByVocab(pacing: VocabPacingStatus, targetUnitOrder: number): boolean {
	if (!pacing.earliestUnmastered) return false;
	return targetUnitOrder > pacing.maxAllowedUnitOrder;
}

export function getVocabHoldHref(unit: VocabUnitPacing, level: 'n5' | 'n4' = 'n5'): string {
	if (level === 'n4') {
		return unit.nextSet
			? `/vocab?level=n4&chapter=${unit.pathUnit}&set=${encodeURIComponent(unit.nextSet.id)}`
			: `/vocab?level=n4&chapter=${unit.pathUnit}`;
	}
	return unit.nextSet
		? `/vocab?pathUnit=${unit.pathUnit}&set=${encodeURIComponent(unit.nextSet.id)}`
		: `/vocab?pathUnit=${unit.pathUnit}`;
}
