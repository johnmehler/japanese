import {
	N4_ASSESSMENTS, SYLLABUS_ASSESSMENTS, computeN5Readiness, getAssessmentById, getAssessmentProgress,
	getRetentionCheckStatus, isAssessmentUnlocked, type AssessmentDef, type TranscriptState, type UnlockContext
} from '$lib/assessments';
import {
	FREE_CONVERSATIONS, N4_MANDATORY_CONVERSATIONS, N5_MANDATORY_CONVERSATIONS,
	getBlockingConversationForUnit, getNextDueMandatoryConversation, isConversationUnlocked,
	type ConversationScenario, type ConversationState
} from '$lib/conversations';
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
	dueConversation: ConversationScenario | null;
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

function makeExamNode(cp: AssessmentDef, progress: PathProgress, transcript: TranscriptState, ctx?: UnlockContext): RoadmapNode {
	const prog = getAssessmentProgress(cp, progress, transcript, ctx);
	const unlocked = prog.unlocked;
	const best = transcript.bestByAssessment[cp.id];
	const retention = getRetentionCheckStatus(cp, transcript);
	const status: NodeStatus = best?.passed ? (retention.due ? 'active' : 'done') : unlocked ? 'due' : 'locked';
	const nextUnmet = prog.requirements.find((r) => !r.met);
	return {
		id: `exam:${cp.id}`,
		title: cp.title.replace(/^(?:Section Quiz \d+: |Quarter \d+ Exam: |N5 Midterm Exam: |N4 Section Quiz \d+: |N4 Midterm Exam: )/, ''),
		jp: cp.jp,
		subtitle: best?.passed
			? retention.due
				? `Passed ${best.letterGrade} (${best.finalPercent}%) · ${retention.daysSince}d ago — retention check`
				: `Passed · ${best.letterGrade} (${best.finalPercent}%) · ${cp.tierLabel}`
			: best
				? `Last attempt ${best.finalPercent}% — retake (${cp.passPercent}% to pass)`
				: unlocked
					? `Ready now · ${cp.questionCount} Qs${cp.hasSocraticSection ? ' + Oral' : ''} (${prog.overallPct}% ready)`
					: nextUnmet
						? `Unlock ${prog.overallPct}% · ${nextUnmet.label} (${nextUnmet.done}/${nextUnmet.total})`
						: `${cp.tierLabel} · ${prog.overallPct}% ready`,
		status,
		done: best?.passed ? 100 : prog.overallPct,
		total: 100,
		badge: best?.passed
			? (retention.due ? `REFRESH · ${best.letterGrade}` : `${best.letterGrade} ${best.finalPercent}%`)
			: unlocked
				? 'DUE'
				: `${prog.overallPct}%`,
		action: {
			kind: 'href',
			label: best?.passed ? (retention.due ? 'Refresh' : 'Retake') : unlocked ? (cp.kind === 'quiz' ? 'Take Quiz' : 'Take Exam') : 'View Progress',
			href: best?.passed || unlocked ? `/exam?id=${cp.id}` : `/exam#${cp.id}`
		}
	};
}

function makeConversationNode(
	sc: ConversationScenario,
	progress: PathProgress,
	convState: ConversationState,
	n5ReadyForN4: boolean
): RoadmapNode {
	const comp = convState.completed[sc.id];
	const unlocked = sc.jlpt === 'N4' ? n5ReadyForN4 : isConversationUnlocked(sc, progress);
	const met = convState.objectivesByScenario[sc.id]?.length ?? 0;
	const status: NodeStatus = comp ? 'done' : unlocked ? 'due' : 'locked';
	return {
		id: `conv:${sc.id}`,
		title: sc.title,
		jp: sc.jp,
		subtitle: comp
			? `Completed (${comp.turns} turns) with ${sc.partnerName}`
			: unlocked
				? sc.blocksUnitOrder
					? `Mandatory before Unit ${sc.blocksUnitOrder} · ${sc.minTurns} turns with ${sc.partnerName}`
					: `Mandatory capstone · ${sc.minTurns} turns with ${sc.partnerName}`
				: sc.jlpt === 'N4'
					? `N4 dialogue · ${sc.partnerName} (preview anytime)`
					: `Unlocks after Unit ${sc.requiredAfterUnitOrder} · ${sc.minTurns} turns`,
		status,
		done: comp ? sc.missions.length : met,
		total: sc.missions.length,
		badge: comp ? 'DONE ✓' : unlocked ? 'MANDATORY' : undefined,
		action: {
			kind: 'href',
			label: comp ? 'Chat Again' : unlocked ? 'Start Chat' : 'Preview Chat',
			href: `/tutor?conv=${sc.id}`
		}
	};
}

export function buildFullRoadmap(
	progress: PathProgress,
	mastery: MasteryMap,
	transcript: TranscriptState,
	socratic: SocraticState,
	conversations: ConversationState
): FullRoadmapState {
	const currentUnit = FLUENCY_PATH[progress.currentUnitIndex] ?? FLUENCY_PATH[0];
	const currentOrder = currentUnit.order;
	const unlockedKanji = getUnlockedKanjiSet(progress);
	const byOrder = (o: number) => FLUENCY_PATH.find((u) => u.order === o)!;

	// ── KANA + KANJI (PARALLEL SCRIPT TRACK) METRICS ──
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

	const n5KanjiList = KANJI_LIST.filter((k) => k.jlpt === 'N5');
	const n5KanjiTotal = n5KanjiList.length;
	const n5KanjiSrs = readDeckKnownCount('srs:kanji:meaning', n5KanjiList.map((k) => k.id));
	const n5KanjiCombined = Math.max(unlockedKanji.size, n5KanjiSrs);

	const unitKanjiProgress = (order: number) => {
		const u = byOrder(order);
		const items = u.items.filter((i) => i.category === 'kanji');
		const done = items.filter((i) => unlockedKanji.has(i.prompt)).length;
		return { done, total: items.length, u };
	};

	const parallelEarlyKanji = n5KanjiList.filter((k) => k.group === 'nature-elements' || k.group === 'numbers-time').slice(0, 15);
	const parallelEarlyDone = Math.max(
		parallelEarlyKanji.filter((k) => unlockedKanji.has(k.char)).length,
		readDeckKnownCount('srs:kanji:meaning', parallelEarlyKanji.map((k) => k.id))
	);
	const hiraganaReady = hira.known >= 36 || (progress.unitMastery[byOrder(3).id] ?? 0) >= 4 || currentOrder >= 4;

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

	// ── N5 GRAMMAR, EXAMS & CONVERSATIONS ──
	const allGrammar = getAllGrammarItems();
	const grammarDone = allGrammar.filter((g) => getRecord(mastery, `grammar:${g.id}`).correct > 0 || Boolean(progress.srsCards[g.id])).length;
	const masteredUnits = getMasteredUnitCount(progress);
	const n5ExamsPassed = SYLLABUS_ASSESSMENTS.filter((a) => transcript.bestByAssessment[a.id]?.passed).length;
	const n5ConvsDone = N5_MANDATORY_CONVERSATIONS.filter((c) => Boolean(conversations.completed[c.id])).length;
	const dueConversation = getNextDueMandatoryConversation(progress, conversations);
	const n5VocabPacing = computeN5VocabPacing(mastery, currentOrder);

	const n5Readiness = computeN5Readiness({
		kanaKnown, kanaTotal, n5VocabKnown, n5VocabTotal,
		n5KanjiUnlocked: n5KanjiCombined, n5KanjiTotal,
		grammarKnown: grammarDone, grammarTotal: allGrammar.length,
		examsPassed: n5ExamsPassed, totalExams: SYLLABUS_ASSESSMENTS.length
	});

	const n5MockPassed = Boolean(transcript.bestByAssessment['final-n5-mock']?.passed);
	const n5UnitsComplete = masteredUnits >= FLUENCY_PATH.length;
	const n5AllConvsComplete = n5ConvsDone >= N5_MANDATORY_CONVERSATIONS.length;
	const n5ReadyForN4 = n5UnitsComplete && n5MockPassed && n5AllConvsComplete;

	// Helper to build a Unit Grammar node respecting BOTH Mandatory Conversation Hold & Vocab Pacing Hold
	const mkUnitGrammarNode = (order: number, shortTitle: string, detail: string): RoadmapNode => {
		const u = byOrder(order);
		const st = unitStatus(u, progress);
		const lvl = progress.unitMastery[u.id] ?? 0;
		const read = Boolean(progress.lessonsRead[u.id] || lvl >= 4);

		if (lvl < 4) {
			const convBlock = getBlockingConversationForUnit(order, progress, conversations);
			if (convBlock) {
				return {
					id: `gram:u${order}`,
					title: `U${order}: ${shortTitle}`,
					jp: u.jp,
					subtitle: `Finish mandatory chat "${convBlock.title}" (${convBlock.minTurns} turns) first`,
					status: 'locked',
					done: lvl,
					total: 5,
					badge: 'CHAT HOLD',
					unitId: u.id,
					action: { kind: 'href', label: 'Start Required Chat', href: `/tutor?conv=${convBlock.id}` }
				};
			}
			if (isUnitHeldByVocab(n5VocabPacing, order) && n5VocabPacing.earliestUnmastered) {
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
				? `Holding Unit ${currentOrder} · need ${paceUnit.remainingToMaster} more (${paceUnit.pct}% / ${n5VocabPacing.thresholdPct}%)`
				: held && b
					? `Finish Unit ${b.pathUnit} vocab (${b.pct}% / ${n5VocabPacing.thresholdPct}%) first — max ${n5VocabPacing.maxLeadUnits} ahead`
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
				title: `Kanji U${order}: ${label}`,
				subtitle: `Vocab hold · finish Unit ${b.pathUnit} vocab first (or drill early in Script Lab)`,
				status: 'locked',
				done,
				total,
				badge: `HOLD · U${b.pathUnit}`,
				unitId: u.id,
				action: { kind: 'href', label: 'Script Lab', href: '/script?tab=kanji&jlpt=N5' }
			};
		}
		const unlocked = currentOrder >= order || uMastered || done > 0;
		const status: NodeStatus = done >= total && total > 0 ? 'done' : unlocked ? (currentOrder === order ? 'active' : 'upcoming') : 'upcoming';
		return {
			id: `kanji:u${order}`,
			title: `Kanji U${order}: ${label}`,
			subtitle: unlocked ? `${done}/${total} integrated into sentences` : `${total} kanji · parallel practice open in Script`,
			status,
			done,
			total,
			badge: status === 'done' ? `${total}/${total}` : undefined,
			unitId: u.id,
			action: unlocked && done > 0
				? { kind: 'href', label: 'Kanji Lab', href: '/script?tab=kanji&jlpt=N5' }
				: { kind: 'href', label: 'Practice Early', href: '/script?tab=kanji&jlpt=N5' }
		};
	};

	const u13Mastered = [1, 2, 3].every((o) => (progress.unitMastery[byOrder(o).id] ?? 0) >= 4);
	const u4Mastered = (progress.unitMastery[byOrder(4).id] ?? 0) >= 4;
	const u5Mastered = (progress.unitMastery[byOrder(5).id] ?? 0) >= 4;
	const nextHiraUnit = [1, 2, 3].find((o) => (progress.unitMastery[byOrder(o).id] ?? 0) < 4) ?? 3;

	const phase1Status: NodeStatus = [1, 2, 3, 4, 5].every((o) => (progress.unitMastery[byOrder(o).id] ?? 0) >= 4) ? 'done' : currentOrder <= 5 ? 'active' : 'upcoming';
	const phase2Status: NodeStatus = [6, 7].every((o) => (progress.unitMastery[byOrder(o).id] ?? 0) >= 4) && Boolean(conversations.completed['conv-1-cafe-intro']) ? 'done' : currentOrder >= 6 && currentOrder <= 7 ? 'active' : currentOrder > 7 ? 'active' : 'upcoming';
	const phase3Status: NodeStatus = [8, 9, 10].every((o) => (progress.unitMastery[byOrder(o).id] ?? 0) >= 4) && Boolean(conversations.completed['conv-2-daily-plans']) && Boolean(conversations.completed['conv-3-station-favors']) ? 'done' : currentOrder >= 8 && currentOrder <= 10 ? 'active' : currentOrder > 10 ? 'active' : 'upcoming';
	const phase4Status: NodeStatus = n5ReadyForN4 ? 'done' : currentOrder >= 11 ? 'active' : 'upcoming';

	const unlockCtx: UnlockContext = { mastery, socratic, conversations };
	const mkExam = (id: string) => makeExamNode(getAssessmentById(id), progress, transcript, unlockCtx);

	const n5Phases: RoadmapPhase[] = [
		{
			id: 'n5-p1', number: 1, title: 'Sound & Script Foundation', jp: '仮名・部首入門',
			subtitle: 'Lock in base Hiragana (U1–3) first, then run Katakana & Voicing in parallel with your first Kanji Radicals.',
			unitRange: 'Units 1–5', status: phase1Status,
			lanes: {
				script: [
					{
						id: 'kana:hira', title: 'Kana: Hiragana (あ–ん)', jp: 'ひらがな',
						subtitle: hira.weak ? `${hira.known}/${hira.total} known · ${hira.weak} weak` : `${hira.known}/${hira.total} known · Units 1–3`,
						status: u13Mastered && hira.weak === 0 ? 'done' : currentOrder <= 3 || hira.weak > 0 ? 'active' : 'upcoming',
						done: hira.known, total: hira.total, weakCount: hira.weak,
						unitId: byOrder(nextHiraUnit).id,
						action: currentOrder <= 3 ? { kind: 'unit', label: `Study U${nextHiraUnit}`, unitId: byOrder(nextHiraUnit).id } : { kind: 'href', label: 'Script: Kana', href: '/script?tab=kana' }
					},
					{
						id: 'kana:voice-kata', title: 'Kana: Voicing & Katakana', jp: '濁音・カタカナ',
						subtitle: `${dak.known + yoon.known + kata.known}/${dak.total + yoon.total + kata.total} known · Units 4–5`,
						status: u4Mastered && u5Mastered ? 'done' : currentOrder === 4 || currentOrder === 5 ? 'active' : 'upcoming',
						done: dak.known + yoon.known + kata.known, total: dak.total + yoon.total + kata.total,
						unitId: byOrder(u4Mastered ? 5 : 4).id,
						action: { kind: 'unit', label: u4Mastered ? 'Study U5' : 'Study U4', unitId: byOrder(u4Mastered ? 5 : 4).id }
					},
					{
						id: 'kanji:parallel-intro', title: 'Parallel: First 15 Kanji Radicals', jp: '部首・象形',
						subtitle: hiraganaReady
							? `${parallelEarlyDone}/15 started · runs alongside Katakana`
							: 'Recommended right after Hiragana (U3) so you read kana readings',
						status: parallelEarlyDone >= 15 ? 'done' : hiraganaReady ? 'active' : 'locked',
						done: parallelEarlyDone, total: 15,
						badge: hiraganaReady ? 'PARALLEL' : 'AFTER U3',
						action: { kind: 'href', label: 'Kanji Radicals', href: '/script?tab=kanji&jlpt=N5&group=nature-elements' }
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
						subtitle: 'Vocab drills begin in Phase 2 (Unit 6) once you read kana cleanly.',
						status: currentOrder >= 6 ? 'done' : 'locked',
						action: { kind: 'href', label: 'Preview N5 Lists', href: '/vocab?pathUnit=6' }
					}
				],
				conversations: [
					{
						id: 'conv:gate1', title: 'Free Talk Preview',
						subtitle: 'Mandatory chats begin after Unit 6 (first real sentences).',
						status: currentOrder >= 6 ? 'done' : 'locked',
						action: { kind: 'href', label: 'Try Café Chat', href: `/tutor?conv=${FREE_CONVERSATIONS[0].id}` }
					}
				],
				exams: [
					mkExam('quiz-1-hiragana'),
					mkExam('quiz-2-kana-complete')
				]
			}
		},
		{
			id: 'n5-p2', number: 2, title: 'Kana-First Sentence Core', jp: '基本文型・初会話',
			subtitle: 'Build present & past sentences, begin N5 Vocab, keep Kanji radicals running in parallel, and pass your first real Japanese conversation.',
			unitRange: 'Units 6–7', status: phase2Status,
			lanes: {
				script: [
					{
						id: 'kana:maint2', title: kanaWeak ? `Kana: Grind ${kanaWeak} Weak` : 'Kana Retention (SM-2)',
						subtitle: kanaWeak ? 'Clear stubborn kana misses' : `${kanaKnown}/${kanaTotal} locked`,
						status: kanaWeak > 0 ? 'due' : kanaKnown >= kanaTotal ? 'done' : 'upcoming',
						weakCount: kanaWeak,
						action: { kind: 'href', label: 'Kana Lab', href: '/script?tab=kana' }
					},
					{
						id: 'kanji:parallel-p2', title: 'Parallel: Numbers & People Kanji', jp: '数・人漢字',
						subtitle: 'Pre-train Unit 8–9 kanji radicals while sentences stay kana-first',
						status: n5KanjiCombined >= 25 ? 'done' : currentOrder >= 6 ? 'active' : 'upcoming',
						done: Math.min(25, n5KanjiCombined), total: 25,
						badge: 'PARALLEL',
						action: { kind: 'href', label: 'Script: Kanji', href: '/script?tab=kanji&jlpt=N5&group=numbers-time' }
					}
				],
				grammar: [
					mkUnitGrammarNode(6, 'Copula Present & Past', 'だ/です・じゃありません・でした + か'),
					mkUnitGrammarNode(7, 'Particles & Polite Verbs', 'は/が/を/に/へ/で/と/の · ます/ました')
				],
				vocab: [
					mkVocabUnitNode(6, 'Basics, Ko-So-A-Do & Family'),
					mkVocabUnitNode(7, 'Food, Home & Objects')
				],
				conversations: [
					makeConversationNode(N5_MANDATORY_CONVERSATIONS[0], progress, conversations, n5ReadyForN4)
				],
				exams: [
					mkExam('quiz-n5-u6-core'),
					mkExam('midterm-foundations')
				]
			}
		},
		{
			id: 'n5-p3', number: 3, title: 'Verb Engine, て-Form & Active Kanji', jp: '動詞活用・漢字統合',
			subtitle: 'Kanji integrates into sentences alongside Godan/Ichidan verbs, て-form, adjectives, and two mandatory back-and-forth conversations.',
			unitRange: 'Units 8–10', status: phase3Status,
			lanes: {
				script: [
					mkKanjiUnitNode(8, 'Numbers & Time (20)'),
					mkKanjiUnitNode(9, 'Core Actions (15)'),
					mkKanjiUnitNode(10, 'Qualities & Dir. (15)')
				],
				grammar: [
					mkUnitGrammarNode(8, 'Numbers, Time & Counters', 'よじ/しちじ/くじ・三百・一日'),
					mkUnitGrammarNode(9, 'Verb Engine & Plain Forms', 'Godan vs Ichidan · ない/た/たい/ましょう'),
					mkUnitGrammarNode(10, 'て-Form & い/な Adjectives', 'てください/ている/てもいい · きれい')
				],
				vocab: [
					mkVocabUnitNode(8, 'Numbers, Calendar & Time'),
					mkVocabUnitNode(9, 'Nature, Places & Travel'),
					mkVocabUnitNode(10, 'Colors, Clothes & Adjectives')
				],
				conversations: [
					makeConversationNode(N5_MANDATORY_CONVERSATIONS[1], progress, conversations, n5ReadyForN4),
					makeConversationNode(N5_MANDATORY_CONVERSATIONS[2], progress, conversations, n5ReadyForN4)
				],
				exams: [
					mkExam('quiz-3-kanji-verbs'),
					mkExam('q3-exam-verbs-te'),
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
			subtitle: `Finish N5 connectors, all 92 N5 kanji, ${n5VocabTotal} N5 words, your capstone Tokyo conversation, and the JLPT N5 Mock Final to unlock N4.`,
			unitRange: 'Units 11–12', status: phase4Status,
			lanes: {
				script: [
					mkKanjiUnitNode(11, 'School & Life (16)'),
					mkKanjiUnitNode(12, 'Nature & Body (26)')
				],
				grammar: [
					mkUnitGrammarNode(11, 'N5 Connectors & Ability', 'から/けど/より/ことができる/まえに/あとで/たり'),
					mkUnitGrammarNode(12, 'Existence & Passages', 'いる vs ある · zero-pronoun reading')
				],
				vocab: [
					mkVocabUnitNode(11, 'School, Work, Hobbies & Verbs'),
					mkVocabUnitNode(12, 'Action Verbs & Connectors')
				],
				conversations: [
					makeConversationNode(N5_MANDATORY_CONVERSATIONS[3], progress, conversations, n5ReadyForN4)
				],
				exams: [
					mkExam('unit-test-2-n5-grammar'),
					mkExam('final-n5-mock')
				]
			}
		}
	];

	const nextN5VocabUnit = [6, 7, 8, 9, 10, 11, 12].find((o) => {
		const s = n5VocabByUnit(o);
		return s.known < s.total;
	}) ?? 6;
	const nextN5Exam = SYLLABUS_ASSESSMENTS.find((a) => !transcript.bestByAssessment[a.id]?.passed) ?? SYLLABUS_ASSESSMENTS[SYLLABUS_ASSESSMENTS.length - 1];
	const nextN5Conv = dueConversation ?? N5_MANDATORY_CONVERSATIONS.find((c) => !conversations.completed[c.id]) ?? N5_MANDATORY_CONVERSATIONS[0];
	const scriptDone = kanaKnown + n5KanjiCombined;
	const scriptTotal = kanaTotal + n5KanjiTotal;
	const blockingConvForCurrent = getBlockingConversationForUnit(currentOrder, progress, conversations);

	const n5Lanes: LaneHeader[] = [
		{
			id: 'script', num: 1, title: 'Script (Kana + Kanji)', jp: '仮名・漢字', tone: 'crimson',
			done: scriptDone, total: scriptTotal, pct: pct(scriptDone, scriptTotal), unitLabel: 'chars',
			nextTodo: kanaWeak > 0
				? `Grind ${kanaWeak} weak kana`
				: !hiraganaReady
					? `Finish Hiragana (U${nextHiraUnit})`
					: kanaKnown < kanaTotal
						? `Kana + Kanji Radicals in parallel`
						: `${n5KanjiCombined}/${n5KanjiTotal} N5 kanji`,
			nextAction: !hiraganaReady
				? { kind: 'unit', label: `Study U${nextHiraUnit}`, unitId: byOrder(nextHiraUnit).id }
				: { kind: 'href', label: 'Open Script Hub', href: kanaKnown < kanaTotal ? '/script?tab=kana' : '/script?tab=kanji&jlpt=N5' },
			labHref: '/script'
		},
		{
			id: 'grammar', num: 2, title: 'Grammar & Verbs', jp: '文法・動詞', tone: 'indigo',
			done: masteredUnits, total: FLUENCY_PATH.length, pct: pct(masteredUnits, FLUENCY_PATH.length), unitLabel: 'units',
			nextTodo: blockingConvForCurrent
				? `Held · finish chat "${blockingConvForCurrent.title.slice(0, 18)}"`
				: n5VocabPacing.isBlockedForCurrent && n5VocabPacing.earliestUnmastered
					? `Held · finish U${n5VocabPacing.earliestUnmastered.pathUnit} vocab first`
					: masteredUnits >= FLUENCY_PATH.length ? 'All 12 N5 units mastered' : `Unit ${currentUnit.order}: ${currentUnit.title.slice(0, 24)}`,
			nextAction: blockingConvForCurrent
				? { kind: 'href', label: 'Start Required Chat', href: `/tutor?conv=${blockingConvForCurrent.id}` }
				: n5VocabPacing.isBlockedForCurrent && n5VocabPacing.earliestUnmastered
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
					? `HOLD: U${n5VocabPacing.earliestUnmastered.pathUnit} (${n5VocabPacing.earliestUnmastered.remainingToMaster} left)`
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
			id: 'conversations', num: 4, title: 'Conversations', jp: '会話', tone: 'amber',
			done: n5ConvsDone, total: N5_MANDATORY_CONVERSATIONS.length, pct: pct(n5ConvsDone, N5_MANDATORY_CONVERSATIONS.length), unitLabel: 'chats',
			nextTodo: dueConversation
				? `DUE: ${dueConversation.title}`
				: n5ConvsDone >= N5_MANDATORY_CONVERSATIONS.length
					? 'All 4 N5 chats done ✓'
					: `Next after Unit ${nextN5Conv.requiredAfterUnitOrder}`,
			nextAction: { kind: 'href', label: dueConversation ? 'Start Required Chat' : 'Open Chats', href: `/tutor?conv=${nextN5Conv.id}` },
			labHref: '/tutor'
		},
		{
			id: 'exams', num: 5, title: 'Checkpoints', jp: '試験', tone: 'plum',
			done: n5ExamsPassed, total: SYLLABUS_ASSESSMENTS.length, pct: pct(n5ExamsPassed, SYLLABUS_ASSESSMENTS.length), unitLabel: 'passed',
			nextTodo: n5ExamsPassed >= SYLLABUS_ASSESSMENTS.length
				? `All ${SYLLABUS_ASSESSMENTS.length} N5 exams passed!`
				: isAssessmentUnlocked(nextN5Exam, progress, transcript, unlockCtx)
					? `Due now: ${nextN5Exam.tierLabel}`
					: `${nextN5Exam.tierLabel} after U${nextN5Exam.unlockAfterUnitOrder}`,
			nextAction: { kind: 'href', label: 'Exam Room', href: `/exam?id=${nextN5Exam.id}` },
			labHref: '/exam'
		}
	];

	const n5GateChecks: GateCheck[] = [
		{ id: 'g-script', label: 'Master Script: 150 Kana + 92 JLPT N5 Kanji', done: scriptDone, total: scriptTotal, met: kanaKnown >= Math.round(kanaTotal * 0.9) && n5KanjiCombined >= n5KanjiTotal, action: { kind: 'href', label: 'Script Hub', href: '/script' } },
		{ id: 'g-units', label: 'Master all 12 N5 Fluency Path Units (4/5+)', done: masteredUnits, total: FLUENCY_PATH.length, met: n5UnitsComplete, action: { kind: 'unit', label: `Study U${currentUnit.order}`, unitId: currentUnit.id } },
		{ id: 'g-vocab', label: `Build N5 Vocab Mastery (80%+ of ${n5VocabTotal} words)`, done: n5VocabKnown, total: n5VocabTotal, met: n5VocabKnown >= Math.round(n5VocabTotal * 0.8), action: { kind: 'href', label: 'Vocab Topics', href: `/vocab?pathUnit=${nextN5VocabUnit}` } },
		{ id: 'g-convs', label: 'Complete all 4 Mandatory N5 Back-and-Forth Conversations', done: n5ConvsDone, total: N5_MANDATORY_CONVERSATIONS.length, met: n5AllConvsComplete, action: { kind: 'href', label: 'Conversations', href: `/tutor?conv=${nextN5Conv.id}` } },
		{ id: 'g-final', label: 'Pass JLPT N5 Mock Final Exam (80%+)', done: n5MockPassed ? 1 : 0, total: 1, met: n5MockPassed, action: { kind: 'href', label: 'N5 Final', href: '/exam?id=final-n5-mock' } }
	];

	// ═══════════════════════════════════════════════════════════════
	// STAGE 2: JLPT N4 MULTI-LANE PATH (Mirror 5-Lane Structure)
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
			action: { kind: 'href', label: 'Grammar Coach', href: `/tutor?stage=${stageId}&prompt=${encodeURIComponent(promptCue)}` }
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
				? `Finish N4 Ch.${b.pathUnit} (${b.pct}% / ${n4VocabPacing.thresholdPct}%) first — max ${n4VocabPacing.maxLeadUnits} ahead`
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
			action: { kind: 'href', label: 'N4 Kanji Lab', href: `/script?tab=kanji&jlpt=N4&group=${groups[0]}` }
		};
	};

	const n4GrammarIds = ['existence-giving', 'relative-clauses', 'transitive-intransitive', 'n4-connectors-modality', 'voice-potential-passive-causative', 'conditionals-four', 'keigo-register'];
	const n4GrammarMastered = n4GrammarIds.filter((id) => sLvl(id) >= 4).length;
	const n4ConvsDone = N4_MANDATORY_CONVERSATIONS.filter((c) => Boolean(conversations.completed[c.id])).length;
	const n4ExamsPassed = N4_ASSESSMENTS.filter((a) => transcript.bestByAssessment[a.id]?.passed).length;

	const n4OverallPct = Math.round(
		pct(n4KanjiDone, n4KanjiList.length) * 0.15 +
		pct(n4GrammarMastered, n4GrammarIds.length) * 0.25 +
		pct(n4VocabKnown, n4VocabTotal) * 0.25 +
		pct(n4ConvsDone, N4_MANDATORY_CONVERSATIONS.length) * 0.20 +
		pct(n4ExamsPassed, N4_ASSESSMENTS.length) * 0.15
	);

	const n4Phases: RoadmapPhase[] = [
		{
			id: 'n4-p1', number: 1, title: 'Perspective, Potential & Clauses', jp: '授受・可能・修飾',
			subtitle: 'Master Japanese giving/receiving perspective, potential/volitional verbs, relative clauses, and your first N4 conversation.',
			unitRange: 'Genki II · Ch. 13–15', status: n5ReadyForN4 ? 'active' : 'locked',
			lanes: {
				'n4-script': [mkN4KanjiGroupNode('nat-ppl', 'Nature, Mind & People', ['nature-elements', 'people-body'])],
				'n4-grammar': [
					mkSocraticNode('existence-giving', 'verbs-conjugation', 'Giving & Receiving', '授受動詞', 'あげる / もらう / くれる perspective', 'Teach and quiz me Socratically on あげる, もらう, and くれる (giving and receiving perspective).'),
					mkSocraticNode('relative-clauses', 'reading-nuance', 'Relative Clauses', '連体修飾', '昨日買った本 · は→が inside modifiers', 'Teach and quiz me Socratically on Japanese relative clauses (e.g. 昨日買った本) and why は becomes が inside modifiers.'),
					{ id: 'n4v-pot', title: 'Potential & Volitional', jp: '可能・意向', subtitle: '話せる / 食べられる / 食べよう stems', status: n5ReadyForN4 ? 'active' : 'locked', action: { kind: 'href', label: 'Verb Lab', href: '/verbs' } }
				],
				'n4-vocab': [mkN4VocabNode(1, 'Work, School & Plans'), mkN4VocabNode(2, 'Family, Social & Keigo')],
				'n4-conversations': [makeConversationNode(N4_MANDATORY_CONVERSATIONS[0], progress, conversations, n5ReadyForN4)],
				'n4-exams': [
					mkExam('quiz-n4-q1-perspective'),
					mkSocraticNode('vocab-verbs-collocations', 'vocab-context', 'Natural Collocations', '連語表現', '薬を飲む / 眼鏡をかける / 着る vs はく', 'Quiz me Socratically on natural Japanese verb collocations like 薬を飲む, 眼鏡をかける, and 着る vs はく.')
				]
			}
		},
		{
			id: 'n4-p2', number: 2, title: 'Transitivity & N4 Modality', jp: '自他動詞・様態',
			subtitle: 'Master transitive/intransitive verb pairs (開ける vs 開く), inference/expectation (そうだ/ようだ/はず), and explain a real-life mishap in Japanese.',
			unitRange: 'Genki II · Ch. 16–19', status: n5ReadyForN4 ? 'upcoming' : 'locked',
			lanes: {
				'n4-script': [mkN4KanjiGroupNode('act-life', 'Motion, Work & Town', ['actions', 'places-life'])],
				'n4-grammar': [
					mkSocraticNode('transitive-intransitive', 'vocab-context', 'Transitive vs Intransitive', '自他動詞', 'ドアを開ける (を) vs ドアが開く (が)', 'Teach and grill me Socratically on transitive vs intransitive verb pairs (自他動詞) like 開ける/開く and 消す/消える.'),
					mkSocraticNode('n4-connectors-modality', 'vocab-context', 'Connectors & Modality', 'のに・ので・はず', 'のに / ので / はず / そうだ / ようだ', 'Teach and drill me Socratically on N4 connectors and modality: のに, ので, はず, そうだ, and ようだ.')
				],
				'n4-vocab': [mkN4VocabNode(3, 'Food, Home & Transit'), mkN4VocabNode(4, 'Nature, Body & Pairs')],
				'n4-conversations': [makeConversationNode(N4_MANDATORY_CONVERSATIONS[1], progress, conversations, n5ReadyForN4)],
				'n4-exams': [mkExam('n4-midterm')]
			}
		},
		{
			id: 'n4-p3', number: 3, title: 'Voice, Conditionals, Keigo & N4 Final', jp: '受身・条件・敬語',
			subtitle: 'Synthesize passive/causative voices, all 4 conditionals, honorific/humble keigo with Sensei, and pass the JLPT N4 Mock Final.',
			unitRange: 'Genki II · Ch. 20–23', status: n4ExamsPassed >= 2 && n4ConvsDone >= 3 ? 'done' : n5ReadyForN4 ? 'upcoming' : 'locked',
			lanes: {
				'n4-script': [mkN4KanjiGroupNode('qual-all', 'Qualities & N4 Kanji SRS', ['adjectives'])],
				'n4-grammar': [
					mkSocraticNode('voice-potential-passive-causative', 'reading-nuance', 'Passive & Causative', '受身・使役', '雨に降られた · 食べさせられた', 'Teach and grill me Socratically on Japanese passive (られる), suffering passive, and causative (させる) forms.'),
					mkSocraticNode('conditionals-four', 'reading-nuance', 'Four Conditionals', 'と・ば・たら・なら', 'Natural law, hypothetical, trigger & context', 'Teach and quiz me Socratically on choosing between と, ば, たら, and なら.'),
					mkSocraticNode('keigo-register', 'reading-nuance', 'Keigo Register', '尊敬語・謙譲語', 'いらっしゃる / 召し上がる vs 参る / いただく', 'Teach and quiz me Socratically on JLPT N4 Keigo: honorific (尊敬語) vs humble (謙譲語) verbs.')
				],
				'n4-vocab': [mkN4VocabNode(5, 'Emotions & Motion'), mkN4VocabNode(6, 'Society & Grammar Nuance')],
				'n4-conversations': [makeConversationNode(N4_MANDATORY_CONVERSATIONS[2], progress, conversations, n5ReadyForN4)],
				'n4-exams': [mkExam('quiz-n4-q3-voice-keigo'), mkExam('final-n4-mock')]
			}
		}
	];

	const nextN4Exam = N4_ASSESSMENTS.find((a) => !transcript.bestByAssessment[a.id]?.passed) ?? N4_ASSESSMENTS[N4_ASSESSMENTS.length - 1];
	const nextN4VocabCh = n4VocabPacing.earliestUnmastered?.pathUnit ?? 1;
	const nextN4Conv = N4_MANDATORY_CONVERSATIONS.find((c) => !conversations.completed[c.id]) ?? N4_MANDATORY_CONVERSATIONS[0];

	const n4Lanes: LaneHeader[] = [
		{
			id: 'n4-script', num: 1, title: 'N4 Kanji & Script', jp: 'N4 漢字', tone: 'crimson',
			done: n4KanjiDone, total: n4KanjiList.length, pct: pct(n4KanjiDone, n4KanjiList.length), unitLabel: 'kanji',
			nextTodo: !n5ReadyForN4 ? `${n4KanjiList.length} core N4 kanji` : `${n4KanjiList.length - n4KanjiDone} left in SRS`,
			nextAction: { kind: 'href', label: 'N4 Kanji Lab', href: '/script?tab=kanji&jlpt=N4' },
			labHref: '/script?tab=kanji&jlpt=N4'
		},
		{
			id: 'n4-grammar', num: 2, title: 'N4 Grammar & Voice', jp: 'N4 文法・態', tone: 'indigo',
			done: n4GrammarMastered, total: n4GrammarIds.length, pct: pct(n4GrammarMastered, n4GrammarIds.length), unitLabel: 'topics',
			nextTodo: !n5ReadyForN4 ? 'Unlocks after N5' : n4GrammarMastered >= n4GrammarIds.length ? 'All N4 grammar mastered' : 'Drill perspective & voice',
			nextAction: { kind: 'href', label: 'Grammar Coach', href: '/tutor?stage=reading-nuance' },
			labHref: '/tutor?stage=reading-nuance'
		},
		{
			id: 'n4-vocab', num: 3, title: 'N4 Vocab', jp: 'N4 語彙', tone: 'emerald',
			done: n4VocabKnown, total: n4VocabTotal, pct: pct(n4VocabKnown, n4VocabTotal), unitLabel: 'words',
			nextTodo: !n5ReadyForN4 ? `${n4VocabTotal} Genki II words` : n4VocabWeak > 0 ? `Review ${n4VocabWeak} weak N4` : `Study N4 Ch.${nextN4VocabCh}`,
			nextAction: { kind: 'href', label: 'N4 Vocab', href: `/vocab?level=n4&chapter=${nextN4VocabCh}` },
			labHref: '/vocab?level=n4'
		},
		{
			id: 'n4-conversations', num: 4, title: 'N4 Conversations', jp: 'N4 会話', tone: 'amber',
			done: n4ConvsDone, total: N4_MANDATORY_CONVERSATIONS.length, pct: pct(n4ConvsDone, N4_MANDATORY_CONVERSATIONS.length), unitLabel: 'chats',
			nextTodo: n4ConvsDone >= N4_MANDATORY_CONVERSATIONS.length ? 'All 3 N4 chats done ✓' : nextN4Conv.title,
			nextAction: { kind: 'href', label: 'Open N4 Chat', href: `/tutor?conv=${nextN4Conv.id}` },
			labHref: `/tutor?conv=${nextN4Conv.id}`
		},
		{
			id: 'n4-exams', num: 5, title: 'N4 Checkpoints', jp: 'N4 試験', tone: 'plum',
			done: n4ExamsPassed, total: N4_ASSESSMENTS.length, pct: pct(n4ExamsPassed, N4_ASSESSMENTS.length), unitLabel: 'passed',
			nextTodo: n4ExamsPassed >= N4_ASSESSMENTS.length
				? `All ${N4_ASSESSMENTS.length} N4 exams passed!`
				: !n5ReadyForN4
					? 'Pass N5 first'
					: isAssessmentUnlocked(nextN4Exam, progress, transcript, unlockCtx)
						? `Due now: ${nextN4Exam.tierLabel}`
						: nextN4Exam.tierLabel,
			nextAction: { kind: 'href', label: 'N4 Exams', href: `/exam?id=${nextN4Exam.id}` },
			labHref: '/exam'
		}
	];

	return {
		n5: {
			track: 'N5',
			title: 'JLPT N5 Path',
			jp: '基礎・N5合格ルート',
			subtitle: 'Parallel Script (Kana + Kanji), Grammar, N5 Vocab, Mandatory Back-and-Forth Conversations & Checkpoints.',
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
			subtitle: `Unlocks when N5 is complete: N4 kanji, perspective, transitivity, passive/causative, keigo, N4 conversations & ${n4VocabTotal} N4 words.`,
			overallPct: n4OverallPct,
			unlocked: n5ReadyForN4,
			complete: n4ExamsPassed >= N4_ASSESSMENTS.length && n4ConvsDone >= N4_MANDATORY_CONVERSATIONS.length && n4OverallPct >= 80,
			lanes: n4Lanes,
			phases: n4Phases
		},
		n5GateChecks,
		n5ReadyForN4,
		n5VocabPacing,
		n4VocabPacing,
		dueConversation
	};
}
