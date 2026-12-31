import {
	N4_ASSESSMENTS, SYLLABUS_ASSESSMENTS, computeN5Readiness, isAssessmentUnlocked,
	type AssessmentDef, type TranscriptState
} from '$lib/assessments';
import { hiragana, hiraganaDakuten, hiraganaYoon, katakana } from '$lib/data/kana';
import { KANJI_LIST } from '$lib/data/kanji';
import { FLUENCY_PATH, getAllGrammarItems, type PathUnit } from '$lib/data/path';
import { getN4VocabForChapter, getN5VocabForPathUnit, n4Vocab, n5Vocab } from '$lib/data/vocab';
import { getRecord, isWeakOrFlagged, type MasteryMap } from '$lib/masteryStore';
import { getMasteredUnitCount, getUnlockedKanjiSet, type PathProgress } from '$lib/pathStore';
import type { SocraticState } from '$lib/socratic';
import { readLocalJson } from '$lib/utils';
import {
	computeN4VocabPacing, computeN5VocabPacing, getVocabHoldHref, isUnitHeldByVocab,
	type VocabPacingStatus
} from '$lib/vocabPacing';

export type NodeStatus = 'done' | 'active' | 'due' | 'upcoming' | 'locked';
export type LaneTone = 'crimson' | 'indigo' | 'emerald' | 'amber' | 'plum';

export interface RoadmapAction {
	kind: 'unit' | 'test-out' | 'href' | 'study-guide';
	label: string;
	unitId?: string;
	href?: string;
}

export interface RoadmapNode {
	id: string;
	title: string;
	jp?: string;
	subtitle: string;
	status: NodeStatus;
	done?: number;
	total?: number;
	badge?: string;
	weakCount?: number;
	unitId?: string;
	action: RoadmapAction;
}

export interface LaneHeader {
	id: string;
	num: number;
	title: string;
	jp: string;
	tone: LaneTone;
	done: number;
	total: number;
	pct: number;
	unitLabel: string;
	nextTodo: string;
	nextAction: RoadmapAction;
	labHref?: string;
}

export interface RoadmapPhase {
	id: string;
	number: number;
	title: string;
	jp: string;
	subtitle: string;
	unitRange: string;
	status: NodeStatus;
	lanes: Record<string, RoadmapNode[]>;
}

export interface GateCheck {
	id: string;
	label: string;
	done: number;
	total: number;
	met: boolean;
	action: RoadmapAction;
}

export interface TrackRoadmap {
	track: 'N5' | 'N4';
	title: string;
	jp: string;
	subtitle: string;
	overallPct: number;
	unlocked: boolean;
	complete: boolean;
	lanes: LaneHeader[];
	phases: RoadmapPhase[];
}

export interface FullRoadmapState {
	n5: TrackRoadmap;
	n4: TrackRoadmap;
	n5GateChecks: GateCheck[];
	n5ReadyForN4: boolean;
	n5VocabPacing: VocabPacingStatus;
	n4VocabPacing: VocabPacingStatus;
}

const pct = (done: number, total: number) => Math.min(100, Math.round((done / Math.max(1, total)) * 100));

function readDeckKnownCount(lsKey: string, ids: string[]): number {
	const deck = readLocalJson<Record<string, { repetitions?: number; interval?: number }>>(lsKey);
	if (!deck) return 0;
	return ids.filter((id) => (deck[id]?.repetitions ?? 0) >= 1).length;
}

function unitStatus(unit: PathUnit, progress: PathProgress): NodeStatus {
	const lvl = progress.unitMastery[unit.id] ?? 0;
	if (lvl >= 4) return 'done';
	const idx = FLUENCY_PATH.findIndex((u) => u.id === unit.id);
	if (idx === progress.currentUnitIndex) return 'active';
	return idx < progress.currentUnitIndex ? 'active' : 'upcoming';
}

function makeExamNode(cp: AssessmentDef, progress: PathProgress, transcript: TranscriptState): RoadmapNode {
	const unlocked = isAssessmentUnlocked(cp, progress, transcript);
	const best = transcript.bestByAssessment[cp.id];
	const status: NodeStatus = best?.passed ? 'done' : unlocked ? 'due' : 'locked';
	return {
		id: `exam:${cp.id}`,
		title: cp.title.replace(/^(?:Quiz \d+: |Unit Test \d+: |N5 Midterm Exam: |N4 Midterm: )/, ''),
		jp: cp.jp,
		subtitle: best?.passed
			? `Passed · ${best.letterGrade} (${best.finalPercent}%)`
			: best
				? `Last attempt ${best.finalPercent}% — retake (${cp.passPercent}% to pass)`
				: unlocked
					? `Ready now · ${cp.questionCount} Qs${cp.hasSocraticSection ? ' + Oral' : ''}`
					: cp.jlpt === 'N4'
						? 'Unlocks after JLPT N5 Mock Final'
						: `Unlocks after Unit ${cp.unlockAfterUnitOrder} · ${cp.passPercent}% pass`,
		status,
		badge: best?.passed ? `${best.letterGrade} ${best.finalPercent}%` : unlocked ? 'DUE' : cp.kind === 'final' ? 'FINAL' : undefined,
		action: {
			kind: 'href',
			label: best?.passed ? 'Retake' : unlocked ? 'Take Exam' : 'Challenge',
			href: `/exam?id=${cp.id}`
		}
	};
}

export function buildFullRoadmap(
	progress: PathProgress,
	mastery: MasteryMap,
	transcript: TranscriptState,
	socratic: SocraticState
): FullRoadmapState {
	const currentUnit = FLUENCY_PATH[progress.currentUnitIndex] ?? FLUENCY_PATH[0];
	const currentOrder = currentUnit.order;
	const unlockedKanji = getUnlockedKanjiSet(progress);
	const byOrder = (o: number) => FLUENCY_PATH.find((u) => u.order === o)!;

	// ── KANA METRICS ──
	const countKana = (list: { char: string }[]) => {
		let known = 0, weak = 0;
		for (const k of list) {
			const r = getRecord(mastery, `kana:${k.char}`);
			if (r.status === 'known') known++;
			if (isWeakOrFlagged(r)) weak++;
		}
		return { known, weak, total: list.length };
	};
	const hira = countKana(hiragana);
	const dak = countKana(hiraganaDakuten);
	const yoon = countKana(hiraganaYoon);
	const kata = countKana(katakana);
	const kanaTotal = hira.total + dak.total + yoon.total + kata.total;
	const kanaKnown = hira.known + dak.known + yoon.known + kata.known;
	const kanaWeak = hira.weak + dak.weak + yoon.weak + kata.weak;

	// ── N5 VOCAB METRICS ──
	const n5VocabByUnit = (order: number) => {
		const list = getN5VocabForPathUnit(order);
		let known = 0, weak = 0;
		for (const v of list) {
			const r = getRecord(mastery, `vocab:${v.id}`);
			if (r.status === 'known') known++;
			if (isWeakOrFlagged(r)) weak++;
		}
		return { known, weak, total: list.length };
	};
	const n5VocabTotal = n5Vocab.length;
	let n5VocabKnown = 0, n5VocabWeak = 0;
	for (const v of n5Vocab) {
		const r = getRecord(mastery, `vocab:${v.id}`);
		if (r.status === 'known') n5VocabKnown++;
		if (isWeakOrFlagged(r)) n5VocabWeak++;
	}

	// ── N5 KANJI METRICS ──
	const n5KanjiTotal = KANJI_LIST.filter((k) => k.jlpt === 'N5').length;
	const unitKanjiProgress = (order: number) => {
		const u = byOrder(order);
		const items = u.items.filter((i) => i.category === 'kanji');
		const done = items.filter((i) => unlockedKanji.has(i.prompt)).length;
		return { done, total: items.length, u };
	};

	// ── N5 GRAMMAR METRICS ──
	const allGrammar = getAllGrammarItems();
	const grammarDone = allGrammar.filter((g) => getRecord(mastery, `grammar:${g.id}`).correct > 0 || Boolean(progress.srsCards[g.id])).length;
	const masteredUnits = getMasteredUnitCount(progress);

	// ── N5 EXAMS ──
	const n5ExamsPassed = SYLLABUS_ASSESSMENTS.filter((a) => transcript.bestByAssessment[a.id]?.passed).length;
	const n5VocabPacing = computeN5VocabPacing(mastery, currentOrder);
	const n5Readiness = computeN5Readiness({
		kanaKnown, kanaTotal, n5VocabKnown, n5VocabTotal,
		n5KanjiUnlocked: unlockedKanji.size, n5KanjiTotal,
		grammarKnown: grammarDone, grammarTotal: allGrammar.length,
		examsPassed: n5ExamsPassed, totalExams: SYLLABUS_ASSESSMENTS.length
	});

	// Helper to build a Unit Grammar node
	const mkUnitGrammarNode = (order: number, shortTitle: string, detail: string): RoadmapNode => {
		const u = byOrder(order);
		const st = unitStatus(u, progress);
		const lvl = progress.unitMastery[u.id] ?? 0;
		const read = Boolean(progress.lessonsRead[u.id] || lvl >= 4);
		const held = lvl < 4 && isUnitHeldByVocab(n5VocabPacing, order);
		if (held && n5VocabPacing.earliestUnmastered) {
			const b = n5VocabPacing.earliestUnmastered;
			return {
				id: `gram:u${order}`,
				title: `U${order}: ${shortTitle}`,
				jp: u.jp,
				subtitle: `Vocab hold · hit ${n5VocabPacing.thresholdPct}% on Unit ${b.pathUnit} vocab (${b.remainingToMaster} left) first`,
				status: 'locked',
				done: lvl,
				total: 5,
				badge: `HOLD · U${b.pathUnit}`,
				unitId: u.id,
				action: { kind: 'href', label: `Finish U${b.pathUnit} Vocab`, href: getVocabHoldHref(b, 'n5') }
			};
		}
		return {
			id: `gram:u${order}`,
			title: `U${order}: ${shortTitle}`,
			jp: u.jp,
			subtitle: lvl >= 4 ? `Mastered ${lvl}/5 · ${u.lessons.length} lessons` : st === 'active' ? detail : `${u.lessons.length} lessons · ${read ? 'notes read' : detail}`,
			status: st,
			done: lvl,
			total: 5,
			badge: lvl >= 4 ? `${lvl}/5` : st === 'active' ? 'NOW' : undefined,
			unitId: u.id,
			action: { kind: st === 'upcoming' ? 'test-out' : 'unit', label: lvl >= 4 ? 'Review' : st === 'active' ? 'Study Unit' : 'Preview / Test Out', unitId: u.id }
		};
	};

	const mkVocabUnitNode = (order: number, label: string): RoadmapNode => {
		const stats = n5VocabByUnit(order);
		const paceUnit = n5VocabPacing.units.find((u) => u.pathUnit === order);
		const isBlocking = n5VocabPacing.isBlockedForCurrent && n5VocabPacing.earliestUnmastered?.pathUnit === order;
		const isLagging = !paceUnit?.mastered && n5VocabPacing.earliestUnmastered?.pathUnit === order && n5VocabPacing.leadOverEarliest >= 1;
		const held = isUnitHeldByVocab(n5VocabPacing, order);
		const unlocked = !held && (currentOrder >= order || (progress.unitMastery[byOrder(order).id] ?? 0) >= 4 || stats.known > 0);
		const status: NodeStatus = paceUnit?.mastered
			? 'done'
			: isBlocking
				? 'due'
				: isLagging
					? 'active'
					: unlocked
						? (currentOrder === order || stats.weak > 0 || stats.known > 0 ? 'active' : 'upcoming')
						: 'locked';
		const b = n5VocabPacing.earliestUnmastered;
		return {
			id: `vocab:u${order}`,
			title: `U${order}: ${label}`,
			subtitle: isBlocking && paceUnit
				? `Holding Unit ${currentOrder} · need ${paceUnit.remainingToMaster} more words (${paceUnit.pct}% / ${n5VocabPacing.thresholdPct}%)`
				: held && b
					? `Finish Unit ${b.pathUnit} vocab (${b.pct}% / ${n5VocabPacing.thresholdPct}%) first — max ${n5VocabPacing.maxLeadUnits} units ahead`
					: !unlocked
						? `${stats.total} words · opens at Unit ${order}`
						: isLagging && paceUnit
							? `${stats.known}/${stats.total} (${paceUnit.pct}%) · ${paceUnit.remainingToMaster} left to keep pace`
							: stats.weak > 0
								? `${stats.known}/${stats.total} mastered · ${stats.weak} weak`
								: `${stats.known}/${stats.total} words · ${Math.ceil(stats.total / 15)} lists`,
			status,
			done: stats.known,
			total: stats.total,
			weakCount: stats.weak,
			badge: paceUnit?.mastered ? `${paceUnit.pct}% ✓` : isBlocking ? 'CATCH UP' : held && b ? `WAIT U${b.pathUnit}` : stats.weak > 0 ? `${stats.weak} weak` : undefined,
			action: held && b
				? { kind: 'href', label: `Finish U${b.pathUnit} First`, href: getVocabHoldHref(b, 'n5') }
				: { kind: 'href', label: isBlocking ? 'Catch Up Now' : 'Open Lists', href: paceUnit ? getVocabHoldHref(paceUnit, 'n5') : `/vocab?pathUnit=${order}` }
		};
	};

	const mkKanjiUnitNode = (order: number, label: string): RoadmapNode => {
		const { done, total, u } = unitKanjiProgress(order);
		const uMastered = (progress.unitMastery[u.id] ?? 0) >= 4;
		const held = !uMastered && done === 0 && isUnitHeldByVocab(n5VocabPacing, order);
		if (held && n5VocabPacing.earliestUnmastered) {
			const b = n5VocabPacing.earliestUnmastered;
			return {
				id: `kanji:u${order}`,
				title: `U${order}: ${label}`,
				subtitle: `Vocab hold · master Unit ${b.pathUnit} vocab (${b.pct}% / ${n5VocabPacing.thresholdPct}%) first`,
				status: 'locked',
				done,
				total,
				badge: `HOLD · U${b.pathUnit}`,
				unitId: u.id,
				action: { kind: 'href', label: `Finish U${b.pathUnit} Vocab`, href: getVocabHoldHref(b, 'n5') }
			};
		}
		const unlocked = currentOrder >= order || uMastered || done > 0;
		const status: NodeStatus = done >= total && total > 0 ? 'done' : unlocked ? (currentOrder === order ? 'active' : 'upcoming') : 'locked';
		return {
			id: `kanji:u${order}`,
			title: `U${order}: ${label}`,
			subtitle: unlocked ? `${done}/${total} kanji unlocked` : `${total} kanji · unlocks at Unit ${order}`,
			status,
			done,
			total,
			badge: status === 'done' ? `${total}/${total}` : undefined,
			unitId: u.id,
			action: unlocked && done > 0
				? { kind: 'href', label: 'Kanji Lab', href: '/kanji?jlpt=N5' }
				: { kind: 'unit', label: 'Learn in Unit', unitId: u.id }
		};
	};

	// Phase 1 Kana Nodes
	const u13Mastered = [1, 2, 3].every((o) => (progress.unitMastery[byOrder(o).id] ?? 0) >= 4);
	const u4Mastered = (progress.unitMastery[byOrder(4).id] ?? 0) >= 4;
	const u5Mastered = (progress.unitMastery[byOrder(5).id] ?? 0) >= 4;
	const nextHiraUnit = [1, 2, 3].find((o) => (progress.unitMastery[byOrder(o).id] ?? 0) < 4) ?? 3;

	const phase1Status: NodeStatus = [1, 2, 3, 4, 5].every((o) => (progress.unitMastery[byOrder(o).id] ?? 0) >= 4) ? 'done' : currentOrder <= 5 ? 'active' : 'upcoming';
	const phase2Status: NodeStatus = [6, 7].every((o) => (progress.unitMastery[byOrder(o).id] ?? 0) >= 4) ? 'done' : currentOrder >= 6 && currentOrder <= 7 ? 'active' : currentOrder > 7 ? 'active' : 'upcoming';
	const phase3Status: NodeStatus = [8, 9, 10].every((o) => (progress.unitMastery[byOrder(o).id] ?? 0) >= 4) ? 'done' : currentOrder >= 8 && currentOrder <= 10 ? 'active' : currentOrder > 10 ? 'active' : 'upcoming';
	const phase4Status: NodeStatus = [11, 12].every((o) => (progress.unitMastery[byOrder(o).id] ?? 0) >= 4) && Boolean(transcript.bestByAssessment['final-n5-mock']?.passed)
		? 'done'
		: currentOrder >= 11 ? 'active' : 'upcoming';

	const n5Phases: RoadmapPhase[] = [
		{
			id: 'n5-p1', number: 1, title: 'Sound & Script Foundation', jp: '仮名・音韻',
			subtitle: 'Kana-only phase: read Hiragana, voicing, glides, mora timing & Katakana without romaji.',
			unitRange: 'Units 1–5', status: phase1Status,
			lanes: {
				kana: [
					{
						id: 'kana:hira', title: 'Hiragana (あ–ん)', jp: 'ひらがな',
						subtitle: hira.weak ? `${hira.known}/${hira.total} known · ${hira.weak} weak` : `${hira.known}/${hira.total} known · Units 1–3`,
						status: u13Mastered && hira.weak === 0 ? 'done' : currentOrder <= 3 || hira.weak > 0 ? 'active' : 'upcoming',
						done: hira.known, total: hira.total, weakCount: hira.weak,
						unitId: byOrder(nextHiraUnit).id,
						action: currentOrder <= 3 ? { kind: 'unit', label: `Study U${nextHiraUnit}`, unitId: byOrder(nextHiraUnit).id } : { kind: 'href', label: 'Kana Lab', href: '/letters' }
					},
					{
						id: 'kana:voice', title: 'Voicing, Glides & っ', jp: '濁音・拗音',
						subtitle: `${dak.known + yoon.known}/${dak.total + yoon.total} known · Unit 4`,
						status: u4Mastered && dak.weak + yoon.weak === 0 ? 'done' : currentOrder === 4 ? 'active' : currentOrder > 4 ? 'active' : 'upcoming',
						done: dak.known + yoon.known, total: dak.total + yoon.total, weakCount: dak.weak + yoon.weak,
						unitId: byOrder(4).id,
						action: { kind: 'unit', label: 'Study U4', unitId: byOrder(4).id }
					},
					{
						id: 'kana:kata', title: 'Katakana & Loans', jp: 'カタカナ',
						subtitle: `${kata.known}/${kata.total} known · Unit 5`,
						status: u5Mastered && kata.weak === 0 ? 'done' : currentOrder === 5 ? 'active' : currentOrder > 5 ? 'active' : 'upcoming',
						done: kata.known, total: kata.total, weakCount: kata.weak,
						unitId: byOrder(5).id,
						action: { kind: 'unit', label: 'Study U5', unitId: byOrder(5).id }
					}
				],
				grammar: [
					{
						id: 'gram:phonology', title: 'Mora & Sound Rules', jp: '拍・長音',
						subtitle: 'Pure vowels, し/ち/つ, small っ pauses & loanword bar ー (U1–5)',
						status: phase1Status === 'done' ? 'done' : 'active',
						done: [1, 2, 3, 4, 5].filter((o) => progress.lessonsRead[byOrder(o).id] || (progress.unitMastery[byOrder(o).id] ?? 0) >= 4).length,
						total: 5,
						action: { kind: 'study-guide', label: 'Read Rules' }
					}
				],
				vocab: [
					{
						id: 'vocab:gate', title: 'Kana-First Phase',
						subtitle: 'Vocab meaning drills unlock in Phase 2 (Unit 6) once you read kana cleanly.',
						status: currentOrder >= 6 ? 'done' : 'locked',
						action: { kind: 'href', label: 'Preview N5 Lists', href: '/vocab?pathUnit=6' }
					}
				],
				kanji: [
					{
						id: 'kanji:gate1', title: 'Kana-Only Through Unit 7',
						subtitle: 'Kanji unlocks progressively starting in Phase 3 (Unit 8).',
						status: currentOrder >= 8 ? 'done' : 'locked',
						action: { kind: 'href', label: 'Explore Radicals', href: '/kanji?jlpt=N5' }
					}
				],
				exams: [
					makeExamNode(SYLLABUS_ASSESSMENTS[0], progress, transcript),
					makeExamNode(SYLLABUS_ASSESSMENTS[1], progress, transcript)
				]
			}
		},
		{
			id: 'n5-p2', number: 2, title: 'Kana-First Sentence Core', jp: '基本文型・助詞',
			subtitle: 'Build real present & past Japanese sentences with copula, core particles, polite verbs & first 200 N5 words.',
			unitRange: 'Units 6–7', status: phase2Status,
			lanes: {
				kana: [
					{
						id: 'kana:maint2', title: kanaWeak ? `Grind ${kanaWeak} Weak Kana` : 'Kana Retention (SM-2)',
						subtitle: kanaWeak ? 'Clear stubborn kana misses alongside sentences' : `${kanaKnown}/${kanaTotal} locked · automatic review`,
						status: kanaWeak > 0 ? 'due' : kanaKnown >= kanaTotal ? 'done' : 'upcoming',
						weakCount: kanaWeak,
						action: { kind: 'href', label: 'Kana Lab', href: '/letters' }
					}
				],
				grammar: [
					mkUnitGrammarNode(6, 'Copula Present & Past', 'だ/です・じゃありません・でした + か'),
					mkUnitGrammarNode(7, 'Particles & Polite Verbs', 'は/が/を/に/へ/で/と/の · ます/ました')
				],
				vocab: [
					mkVocabUnitNode(6, 'Identity & Objects'),
					mkVocabUnitNode(7, 'Actions, Food & Travel')
				],
				kanji: [
					{
						id: 'kanji:gate2', title: 'Still Kana-Only (Zero Kanji)',
						subtitle: 'Lock in particles and verb endings before layering kanji in Unit 8.',
						status: currentOrder >= 8 ? 'done' : 'locked',
						action: { kind: 'href', label: 'Preview Kanji', href: '/kanji?jlpt=N5' }
					}
				],
				exams: [makeExamNode(SYLLABUS_ASSESSMENTS[2], progress, transcript)]
			}
		},
		{
			id: 'n5-p3', number: 3, title: 'Verb Engine, て-Form & Core Kanji', jp: '動詞活用・基本漢字',
			subtitle: 'Master Godan vs Ichidan conjugations, plain past, て-form, い/な adjectives, and your first 50 N5 kanji.',
			unitRange: 'Units 8–10', status: phase3Status,
			lanes: {
				kana: [
					{
						id: 'kana:maint3', title: 'Reading Speed (No Romaji)',
						subtitle: 'Pure kana + progressive kanji substitution active',
						status: currentOrder >= 8 ? 'done' : 'upcoming',
						action: { kind: 'href', label: 'Kana Lab', href: '/letters' }
					}
				],
				grammar: [
					mkUnitGrammarNode(8, 'Numbers, Time & Counters', 'よじ/しちじ/くじ・三百・一日'),
					mkUnitGrammarNode(9, 'Verb Engine & Plain Forms', 'Godan vs Ichidan · ない/た/たい/ましょう'),
					mkUnitGrammarNode(10, 'て-Form & い/な Adjectives', 'てください/ている/てもいい · きれい')
				],
				vocab: [
					mkVocabUnitNode(8, 'Time & Weather'),
					mkVocabUnitNode(9, 'Routines & Verbs'),
					mkVocabUnitNode(10, 'Adjectives & Places')
				],
				kanji: [
					mkKanjiUnitNode(8, 'Numbers & Time (20)'),
					mkKanjiUnitNode(9, 'Core Actions (15)'),
					mkKanjiUnitNode(10, 'Qualities & Dir. (15)')
				],
				exams: [
					makeExamNode(SYLLABUS_ASSESSMENTS[3], progress, transcript),
					{
						id: 'lab:verbs', title: 'Verb Conjugation Reflex', jp: '活用ドリル',
						subtitle: 'Drill Godan/Ichidan classification & tense stems',
						status: currentOrder >= 9 ? 'active' : 'upcoming',
						action: { kind: 'href', label: 'Verb Lab', href: '/verbs' }
					}
				]
			}
		},
		{
			id: 'n5-p4', number: 4, title: 'JLPT N5 Synthesis & Certification', jp: 'JLPT N5 合格準備',
			subtitle: 'Finish N5 connectors, いる/ある, all 92 N5 kanji, 716 N5 words, and pass the JLPT N5 Mock Final to unlock N4.',
			unitRange: 'Units 11–12', status: phase4Status,
			lanes: {
				kana: [
					{
						id: 'kana:final', title: 'Full Script Fluency',
						subtitle: `${kanaKnown}/${kanaTotal} kana automatic`,
						status: kanaKnown >= kanaTotal ? 'done' : 'upcoming',
						done: kanaKnown, total: kanaTotal,
						action: { kind: 'href', label: 'Kana Lab', href: '/letters' }
					}
				],
				grammar: [
					mkUnitGrammarNode(11, 'N5 Connectors & Ability', 'から/けど/より/ことができる/まえに/あとで/たり'),
					mkUnitGrammarNode(12, 'Existence & Passages', 'いる vs ある · zero-pronoun reading')
				],
				vocab: [
					mkVocabUnitNode(11, 'Health & Hobbies'),
					mkVocabUnitNode(12, 'N5 Synthesis Deck')
				],
				kanji: [
					mkKanjiUnitNode(11, 'School & Life (16)'),
					mkKanjiUnitNode(12, 'Nature & Body (26)')
				],
				exams: [
					makeExamNode(SYLLABUS_ASSESSMENTS[4], progress, transcript),
					makeExamNode(SYLLABUS_ASSESSMENTS[5], progress, transcript)
				]
			}
		}
	];

	// Compute Next To-Do for each N5 Lane
	const nextN5VocabUnit = [6, 7, 8, 9, 10, 11, 12].find((o) => {
		const s = n5VocabByUnit(o);
		return s.known < s.total;
	}) ?? 6;
	const nextN5KanjiUnit = [8, 9, 10, 11, 12].find((o) => {
		const k = unitKanjiProgress(o);
		return k.done < k.total;
	}) ?? 8;
	const nextN5Exam = SYLLABUS_ASSESSMENTS.find((a) => !transcript.bestByAssessment[a.id]?.passed) ?? SYLLABUS_ASSESSMENTS[5];

	const n5Lanes: LaneHeader[] = [
		{
			id: 'kana', num: 1, title: 'Kana & Sound', jp: '仮名', tone: 'crimson',
			done: kanaKnown, total: kanaTotal, pct: pct(kanaKnown, kanaTotal), unitLabel: 'chars',
			nextTodo: kanaWeak > 0 ? `Grind ${kanaWeak} weak kana` : kanaKnown >= kanaTotal ? 'All 150 kana mastered' : currentOrder <= 5 ? `Finish Unit ${currentOrder}` : 'Finish remaining kana in Lab',
			nextAction: currentOrder <= 5 ? { kind: 'unit', label: `Study U${currentOrder}`, unitId: currentUnit.id } : { kind: 'href', label: 'Kana Lab', href: '/letters' },
			labHref: '/letters'
		},
		{
			id: 'grammar', num: 2, title: 'Grammar & Verbs', jp: '文法・動詞', tone: 'indigo',
			done: masteredUnits, total: FLUENCY_PATH.length, pct: pct(masteredUnits, FLUENCY_PATH.length), unitLabel: 'units',
			nextTodo: n5VocabPacing.isBlockedForCurrent && n5VocabPacing.earliestUnmastered
				? `Held · finish U${n5VocabPacing.earliestUnmastered.pathUnit} vocab first`
				: masteredUnits >= FLUENCY_PATH.length ? 'All 12 N5 units mastered' : `Unit ${currentUnit.order}: ${currentUnit.title.slice(0, 26)}`,
			nextAction: n5VocabPacing.isBlockedForCurrent && n5VocabPacing.earliestUnmastered
				? { kind: 'href', label: `Catch Up U${n5VocabPacing.earliestUnmastered.pathUnit}`, href: getVocabHoldHref(n5VocabPacing.earliestUnmastered, 'n5') }
				: { kind: 'unit', label: `Study U${currentUnit.order}`, unitId: currentUnit.id },
			labHref: '/verbs'
		},
		{
			id: 'vocab', num: 3, title: 'N5 Vocab', jp: '語彙', tone: 'emerald',
			done: n5VocabKnown, total: n5VocabTotal, pct: pct(n5VocabKnown, n5VocabTotal), unitLabel: 'words',
			nextTodo: currentOrder < 6
				? 'Starts in Unit 6 (Kana-first)'
				: n5VocabPacing.isBlockedForCurrent && n5VocabPacing.earliestUnmastered
					? `HOLD: U${n5VocabPacing.earliestUnmastered.pathUnit} (${n5VocabPacing.earliestUnmastered.remainingToMaster} words left)`
					: n5VocabPacing.leadOverEarliest >= 1 && n5VocabPacing.earliestUnmastered
						? `Catch up U${n5VocabPacing.earliestUnmastered.pathUnit} (${n5VocabPacing.earliestUnmastered.pct}% / ${n5VocabPacing.thresholdPct}%)`
						: n5VocabWeak > 0
							? `Double down on ${n5VocabWeak} weak`
							: n5VocabKnown >= n5VocabTotal ? 'All N5 vocab mastered' : `Unit ${nextN5VocabUnit} lists`,
			nextAction: n5VocabPacing.earliestUnmastered && currentOrder >= 6
				? { kind: 'href', label: 'Catch Up Vocab', href: getVocabHoldHref(n5VocabPacing.earliestUnmastered, 'n5') }
				: { kind: 'href', label: 'Open Vocab', href: n5VocabWeak > 0 ? '/vocab?mode=weak' : `/vocab?pathUnit=${nextN5VocabUnit}` },
			labHref: '/vocab'
		},
		{
			id: 'kanji', num: 4, title: 'N5 Kanji', jp: '漢字', tone: 'amber',
			done: unlockedKanji.size, total: n5KanjiTotal, pct: pct(unlockedKanji.size, n5KanjiTotal), unitLabel: 'kanji',
			nextTodo: currentOrder < 8 ? 'Unlocks at Unit 8' : unlockedKanji.size >= n5KanjiTotal ? 'All N5 kanji unlocked' : `Unlock Unit ${nextN5KanjiUnit} kanji`,
			nextAction: currentOrder >= 8 ? { kind: 'href', label: 'Kanji Lab', href: '/kanji?jlpt=N5' } : { kind: 'href', label: 'Preview Kanji', href: '/kanji?jlpt=N5' },
			labHref: '/kanji?jlpt=N5'
		},
		{
			id: 'exams', num: 5, title: 'Checkpoints', jp: '試験', tone: 'plum',
			done: n5ExamsPassed, total: SYLLABUS_ASSESSMENTS.length, pct: pct(n5ExamsPassed, SYLLABUS_ASSESSMENTS.length), unitLabel: 'passed',
			nextTodo: n5ExamsPassed >= SYLLABUS_ASSESSMENTS.length
				? 'N5 Certified — N4 Unlocked!'
				: isAssessmentUnlocked(nextN5Exam, progress, transcript)
					? `Due now: ${nextN5Exam.title.split(':')[0]}`
					: `${nextN5Exam.title.split(':')[0]} after U${nextN5Exam.unlockAfterUnitOrder}`,
			nextAction: { kind: 'href', label: 'Exam Room', href: `/exam?id=${nextN5Exam.id}` },
			labHref: '/exam'
		}
	];

	// ── N5 → N4 GRADUATION GATE ──
	const n5MockPassed = Boolean(transcript.bestByAssessment['final-n5-mock']?.passed);
	const n5UnitsComplete = masteredUnits >= FLUENCY_PATH.length;
	const n5ReadyForN4 = n5UnitsComplete && n5MockPassed;

	const n5GateChecks: GateCheck[] = [
		{ id: 'g-kana', label: 'Master all 150 Kana (Hiragana, Dakuten, Yōon, Katakana)', done: kanaKnown, total: kanaTotal, met: kanaKnown >= Math.round(kanaTotal * 0.9), action: { kind: 'href', label: 'Kana Lab', href: '/letters' } },
		{ id: 'g-units', label: 'Master all 12 N5 Fluency Path Units (4/5+)', done: masteredUnits, total: FLUENCY_PATH.length, met: n5UnitsComplete, action: { kind: 'unit', label: `Study U${currentUnit.order}`, unitId: currentUnit.id } },
		{ id: 'g-vocab', label: 'Build N5 Vocab Mastery (target 80%+ of 716 words)', done: n5VocabKnown, total: n5VocabTotal, met: n5VocabKnown >= Math.round(n5VocabTotal * 0.8), action: { kind: 'href', label: 'Vocab Lists', href: `/vocab?pathUnit=${nextN5VocabUnit}` } },
		{ id: 'g-kanji', label: 'Unlock all 92 JLPT N5 Kanji (Units 8–12)', done: unlockedKanji.size, total: n5KanjiTotal, met: unlockedKanji.size >= n5KanjiTotal, action: { kind: 'href', label: 'Kanji Lab', href: '/kanji?jlpt=N5' } },
		{ id: 'g-final', label: 'Pass JLPT N5 Mock Final Exam (80%+)', done: n5MockPassed ? 1 : 0, total: 1, met: n5MockPassed, action: { kind: 'href', label: 'N5 Final', href: '/exam?id=final-n5-mock' } }
	];

	// ═══════════════════════════════════════════════════════════════
	// STAGE 2: JLPT N4 MULTI-LANE PATH
	// ═══════════════════════════════════════════════════════════════
	const sLvl = (subId: string) => socratic.levels[subId] ?? 0;
	const mkSocraticNode = (subId: string, stageId: string, title: string, jp: string, detail: string, promptCue: string): RoadmapNode => {
		const lvl = sLvl(subId);
		const status: NodeStatus = lvl >= 4 ? 'done' : lvl > 0 ? 'active' : n5ReadyForN4 ? 'upcoming' : 'locked';
		return {
			id: `n4s:${subId}`, title, jp,
			subtitle: lvl >= 4 ? `Independent mastery (${lvl}/5)` : `${detail} · ${lvl}/5`,
			status, done: lvl, total: 5,
			badge: lvl >= 4 ? `${lvl}/5` : lvl > 0 ? `${lvl}/5` : undefined,
			action: { kind: 'href', label: 'Socratic Drill', href: `/tutor?stage=${stageId}&prompt=${encodeURIComponent(promptCue)}` }
		};
	};

	const n4VocabTotal = n4Vocab.length;
	let n4VocabKnown = 0, n4VocabWeak = 0;
	for (const v of n4Vocab) {
		const r = getRecord(mastery, `vocab:${v.id}`);
		if (r.status === 'known') n4VocabKnown++;
		if (isWeakOrFlagged(r)) n4VocabWeak++;
	}
	const n4ActiveCh = [1, 2, 3, 4, 5, 6].find((ch) => {
		const list = getN4VocabForChapter(ch);
		const known = list.filter((v) => getRecord(mastery, `vocab:${v.id}`).status === 'known').length;
		return known < Math.ceil(list.length * 0.8);
	}) ?? 6;
	const n4VocabPacing = computeN4VocabPacing(mastery, n4ActiveCh);
	const mkN4VocabNode = (ch: number, label: string): RoadmapNode => {
		const list = getN4VocabForChapter(ch);
		const paceCh = n4VocabPacing.units.find((u) => u.pathUnit === ch);
		const held = isUnitHeldByVocab(n4VocabPacing, ch);
		let known = 0, weak = 0;
		for (const v of list) {
			const r = getRecord(mastery, `vocab:${v.id}`);
			if (r.status === 'known') known++;
			if (isWeakOrFlagged(r)) weak++;
		}
		const b = n4VocabPacing.earliestUnmastered;
		const status: NodeStatus = paceCh?.mastered ? 'done' : held ? 'locked' : known > 0 ? 'active' : n5ReadyForN4 ? 'upcoming' : 'locked';
		return {
			id: `n4v:${ch}`, title: `N4 Ch.${ch}: ${label}`,
			subtitle: held && b
				? `Finish N4 Ch.${b.pathUnit} (${b.pct}% / ${n4VocabPacing.thresholdPct}%) first — max ${n4VocabPacing.maxLeadUnits} chapters ahead`
				: `${known}/${list.length} words · ${Math.ceil(list.length / 15)} lists`,
			status, done: known, total: list.length, weakCount: weak,
			badge: paceCh?.mastered ? `${paceCh.pct}% ✓` : held && b ? `WAIT Ch.${b.pathUnit}` : undefined,
			action: held && b
				? { kind: 'href', label: `Finish N4 Ch.${b.pathUnit}`, href: getVocabHoldHref(b, 'n4') }
				: { kind: 'href', label: 'Study N4 Lists', href: paceCh ? getVocabHoldHref(paceCh, 'n4') : `/vocab?level=n4&chapter=${ch}` }
		};
	};

	const n4KanjiList = KANJI_LIST.filter((k) => k.jlpt === 'N4');
	const n4KanjiDone = readDeckKnownCount('srs:kanji:meaning', n4KanjiList.map((k) => k.id));
	const mkN4KanjiGroupNode = (id: string, title: string, groups: string[]): RoadmapNode => {
		const subset = n4KanjiList.filter((k) => groups.includes(k.group));
		const done = readDeckKnownCount('srs:kanji:meaning', subset.map((k) => k.id));
		const status: NodeStatus = done >= subset.length && subset.length > 0 ? 'done' : done > 0 ? 'active' : n5ReadyForN4 ? 'upcoming' : 'locked';
		return {
			id: `n4k:${id}`, title,
			subtitle: `${done}/${subset.length} N4 kanji drilled via SM-2`,
			status, done, total: subset.length,
			action: { kind: 'href', label: 'N4 Kanji Lab', href: `/kanji?jlpt=N4&group=${groups[0]}` }
		};
	};

	const n4GrammarIds = ['existence-giving', 'relative-clauses', 'n4-connectors-modality', 'vocab-adjectives-nuance', 'conditionals-four', 'keigo-register'];
	const n4GrammarMastered = n4GrammarIds.filter((id) => sLvl(id) >= 4).length;

	const n4VerbIds = ['transitive-intransitive', 'voice-potential-passive-causative'];
	const n4VerbsMastered = n4VerbIds.filter((id) => sLvl(id) >= 4).length;

	const n4ExamsPassed = N4_ASSESSMENTS.filter((a) => transcript.bestByAssessment[a.id]?.passed).length;

	const n4OverallPct = Math.round(
		pct(n4GrammarMastered, n4GrammarIds.length) * 0.25 +
		pct(n4VerbsMastered, n4VerbIds.length) * 0.15 +
		pct(n4VocabKnown, n4VocabTotal) * 0.30 +
		pct(n4KanjiDone, n4KanjiList.length) * 0.15 +
		pct(n4ExamsPassed, N4_ASSESSMENTS.length) * 0.15
	);

	const n4Phases: RoadmapPhase[] = [
		{
			id: 'n4-p1', number: 1, title: 'Perspective, Potential & Clauses', jp: '授受・可能・修飾',
			subtitle: 'Shift from simple sentences to Japanese perspective (あげる/もらう/くれる), potential/volitional stems, and left-branching relative clauses.',
			unitRange: 'Genki II · Ch. 13–15', status: n5ReadyForN4 ? 'active' : 'locked',
			lanes: {
				'n4-grammar': [
					mkSocraticNode('existence-giving', 'verbs-conjugation', 'Giving & Receiving', '授受動詞', 'あげる / もらう / くれる perspective', 'Teach and quiz me Socratically on あげる, もらう, and くれる (giving and receiving perspective).'),
					mkSocraticNode('relative-clauses', 'reading-nuance', 'Relative Clauses', '連体修飾', '昨日買った本 · は→が inside modifiers', 'Teach and quiz me Socratically on Japanese relative clauses (e.g. 昨日買った本) and why は becomes が inside modifiers.')
				],
				'n4-verbs': [
					{
						id: 'n4v-pot', title: 'Potential & Volitional', jp: '可能形・意向形',
						subtitle: '話せる / 食べられる / 食べよう / 行こう stems',
						status: n5ReadyForN4 ? 'active' : 'locked',
						action: { kind: 'href', label: 'Verb Lab', href: '/verbs' }
					}
				],
				'n4-vocab': [
					mkN4VocabNode(1, 'Work & Experience'),
					mkN4VocabNode(2, 'Social & Giving')
				],
				'n4-kanji': [
					mkN4KanjiGroupNode('nat-ppl', 'Nature, Mind & People', ['nature-elements', 'people-body'])
				],
				'n4-exams': [
					mkSocraticNode('vocab-verbs-collocations', 'vocab-context', 'Natural Collocations', '連語表現', '薬を飲む / 眼鏡をかける / 着る vs はく', 'Quiz me Socratically on natural Japanese verb collocations like 薬を飲む, 眼鏡をかける, and 着る vs はく.')
				]
			}
		},
		{
			id: 'n4-p2', number: 2, title: 'Transitivity & N4 Modality', jp: '自他動詞・様態',
			subtitle: 'Master transitive/intransitive verb pairs (開ける vs 開く), inference/expectation (そうだ/ようだ/はず), and N4 contrast connectors.',
			unitRange: 'Genki II · Ch. 16–19', status: n5ReadyForN4 ? 'upcoming' : 'locked',
			lanes: {
				'n4-grammar': [
					mkSocraticNode('n4-connectors-modality', 'vocab-context', 'Connectors & Modality', 'のに・ので・はず', 'のに / ので / はず / そうだ / ようだ', 'Teach and drill me Socratically on N4 connectors and modality: のに, ので, はず, そうだ, and ようだ.'),
					mkSocraticNode('vocab-adjectives-nuance', 'vocab-context', 'Adjective Distinctions', '類義語', '暑い/熱い · 寒い/冷たい · 速い/早い', 'Quiz me Socratically on N4 adjective distinctions: 暑い/熱い, 寒い/冷たい, and 速い/早い.')
				],
				'n4-verbs': [
					mkSocraticNode('transitive-intransitive', 'vocab-context', 'Transitive vs Intransitive', '自他動詞', 'ドアを開ける (を) vs ドアが開く (が)', 'Teach and grill me Socratically on transitive vs intransitive verb pairs (自他動詞) like 開ける/開く and 消す/消える.')
				],
				'n4-vocab': [
					mkN4VocabNode(3, 'Travel & City'),
					mkN4VocabNode(4, 'States & Transitivity')
				],
				'n4-kanji': [
					mkN4KanjiGroupNode('act-life', 'Motion, Work & Town', ['actions', 'places-life'])
				],
				'n4-exams': [
					makeExamNode(N4_ASSESSMENTS[0], progress, transcript)
				]
			}
		},
		{
			id: 'n4-p3', number: 3, title: 'Voice, Conditionals, Keigo & N4 Final', jp: '受身・条件・敬語',
			subtitle: 'Synthesize passive/causative voices, all 4 conditionals (と/ば/たら/なら), honorific/humble keigo, and pass the JLPT N4 Mock Final.',
			unitRange: 'Genki II · Ch. 20–23', status: n4ExamsPassed >= 2 ? 'done' : n5ReadyForN4 ? 'upcoming' : 'locked',
			lanes: {
				'n4-grammar': [
					mkSocraticNode('conditionals-four', 'reading-nuance', 'Four Conditionals', 'と・ば・たら・なら', 'Natural law, hypothetical, trigger & context', 'Teach and quiz me Socratically on choosing between と, ば, たら, and なら.'),
					mkSocraticNode('keigo-register', 'reading-nuance', 'Keigo Register', '尊敬語・謙譲語', 'いらっしゃる / 召し上がる vs 参る / いただく', 'Teach and quiz me Socratically on JLPT N4 Keigo: honorific (尊敬語) vs humble (謙譲語) verbs.')
				],
				'n4-verbs': [
					mkSocraticNode('voice-potential-passive-causative', 'reading-nuance', 'Passive & Causative', '受身・使役', '雨に降られた · 食べさせられた', 'Teach and grill me Socratically on Japanese passive (られる), suffering passive, and causative (させる) forms.')
				],
				'n4-vocab': [
					mkN4VocabNode(5, 'Opinions & Health'),
					mkN4VocabNode(6, 'Formal & N4 Synthesis')
				],
				'n4-kanji': [
					mkN4KanjiGroupNode('qual-all', 'Qualities & N4 Review', ['adjectives'])
				],
				'n4-exams': [
					mkSocraticNode('passage-reading', 'reading-nuance', 'N4 Passage Defense', '読解実践', 'Multi-sentence zero-pronoun translation', 'Give me a JLPT N4-level short Japanese passage and quiz my comprehension and grammar Socratically.'),
					makeExamNode(N4_ASSESSMENTS[1], progress, transcript)
				]
			}
		}
	];

	const nextN4VocabCh = [1, 2, 3, 4, 5, 6].find((ch) => {
		const list = getN4VocabForChapter(ch);
		return list.some((v) => getRecord(mastery, `vocab:${v.id}`).status !== 'known');
	}) ?? 1;

	const n4Lanes: LaneHeader[] = [
		{
			id: 'n4-grammar', num: 1, title: 'N4 Grammar', jp: 'N4 文法', tone: 'indigo',
			done: n4GrammarMastered, total: n4GrammarIds.length, pct: pct(n4GrammarMastered, n4GrammarIds.length), unitLabel: 'topics',
			nextTodo: !n5ReadyForN4 ? 'Unlocks after N5' : n4GrammarMastered >= n4GrammarIds.length ? 'All N4 grammar mastered' : 'Drill Giving/Clauses in Tutor',
			nextAction: { kind: 'href', label: 'Socratic Tutor', href: '/tutor?stage=reading-nuance' },
			labHref: '/tutor?stage=reading-nuance'
		},
		{
			id: 'n4-verbs', num: 2, title: 'Verbs & Voice', jp: '動詞・態', tone: 'crimson',
			done: n4VerbsMastered, total: n4VerbIds.length, pct: pct(n4VerbsMastered, n4VerbIds.length), unitLabel: 'systems',
			nextTodo: !n5ReadyForN4 ? 'Unlocks after N5' : 'Potential, Transitivity & Passive',
			nextAction: { kind: 'href', label: 'Verb Lab', href: '/verbs' },
			labHref: '/verbs'
		},
		{
			id: 'n4-vocab', num: 3, title: 'N4 Vocab', jp: 'N4 語彙', tone: 'emerald',
			done: n4VocabKnown, total: n4VocabTotal, pct: pct(n4VocabKnown, n4VocabTotal), unitLabel: 'words',
			nextTodo: !n5ReadyForN4 ? `${n4VocabTotal} Genki II words ready` : n4VocabWeak > 0 ? `Review ${n4VocabWeak} weak N4` : `Study N4 Ch.${nextN4VocabCh}`,
			nextAction: { kind: 'href', label: 'N4 Vocab', href: `/vocab?level=n4&chapter=${nextN4VocabCh}` },
			labHref: '/vocab?level=n4'
		},
		{
			id: 'n4-kanji', num: 4, title: 'N4 Kanji', jp: 'N4 漢字', tone: 'amber',
			done: n4KanjiDone, total: n4KanjiList.length, pct: pct(n4KanjiDone, n4KanjiList.length), unitLabel: 'kanji',
			nextTodo: !n5ReadyForN4 ? `${n4KanjiList.length} core N4 kanji` : `${n4KanjiList.length - n4KanjiDone} left in SRS`,
			nextAction: { kind: 'href', label: 'N4 Kanji', href: '/kanji?jlpt=N4' },
			labHref: '/kanji?jlpt=N4'
		},
		{
			id: 'n4-exams', num: 5, title: 'N4 Checkpoints', jp: 'N4 試験', tone: 'plum',
			done: n4ExamsPassed, total: N4_ASSESSMENTS.length, pct: pct(n4ExamsPassed, N4_ASSESSMENTS.length), unitLabel: 'passed',
			nextTodo: n4ExamsPassed >= N4_ASSESSMENTS.length ? 'JLPT N4 Certified!' : !n5ReadyForN4 ? 'Pass N5 Mock Final first' : 'Take N4 Midterm / Final',
			nextAction: { kind: 'href', label: 'N4 Exams', href: '/exam?id=n4-midterm' },
			labHref: '/exam'
		}
	];

	return {
		n5: {
			track: 'N5',
			title: 'JLPT N5 Path',
			jp: '基礎・N5合格ルート',
			subtitle: 'Zero to JLPT N5 across 5 parallel tracks: Kana → Kana-First Sentences → Verb Engine & Kanji → N5 Mock Final.',
			overallPct: n5Readiness.overall,
			unlocked: true,
			complete: n5ReadyForN4,
			lanes: n5Lanes,
			phases: n5Phases
		},
		n4: {
			track: 'N4',
			title: 'JLPT N4 Path',
			jp: '中級への架け橋・N4ルート',
			subtitle: 'Unlocks when N5 is complete: perspective, transitivity pairs, passive/causative, 4 conditionals, keigo, 668 N4 words & N4 kanji.',
			overallPct: n4OverallPct,
			unlocked: n5ReadyForN4,
			complete: n4ExamsPassed >= N4_ASSESSMENTS.length && n4OverallPct >= 80,
			lanes: n4Lanes,
			phases: n4Phases
		},
		n5GateChecks,
		n5ReadyForN4,
		n5VocabPacing,
		n4VocabPacing
	};
}
