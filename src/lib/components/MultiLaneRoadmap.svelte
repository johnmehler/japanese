<script lang="ts">
	import { base } from '$app/paths';
	import { goto } from '$app/navigation';
	import type { FullRoadmapState, LaneHeader, RoadmapAction, RoadmapNode } from '$lib/roadmap';

	let {
		roadmap,
		activeTrack = $bindable<'N5' | 'N4'>('N5'),
		onStartUnit,
		onOpenNotes,
		onOpenStudyGuide
	}: {
		roadmap: FullRoadmapState;
		activeTrack?: 'N5' | 'N4';
		onStartUnit: (unitId: string, testOut: boolean) => void;
		onOpenNotes: (unitId: string) => void;
		onOpenStudyGuide: () => void;
	} = $props();

	let focusLaneId = $state<string>('all');

	let currentTrack = $derived(activeTrack === 'N4' ? roadmap.n4 : roadmap.n5);
	let visibleLanes = $derived(
		focusLaneId === 'all'
			? currentTrack.lanes
			: currentTrack.lanes.filter((l) => l.id === focusLaneId)
	);

	function switchTrack(t: 'N5' | 'N4') {
		activeTrack = t;
		focusLaneId = 'all';
	}

	function runAction(action: RoadmapAction) {
		if (action.kind === 'unit' && action.unitId) {
			onStartUnit(action.unitId, false);
		} else if (action.kind === 'test-out' && action.unitId) {
			onStartUnit(action.unitId, true);
		} else if (action.kind === 'study-guide') {
			onOpenStudyGuide();
		} else if (action.kind === 'href' && action.href) {
			void goto(`${base}${action.href}`);
		}
	}

	function nodePct(n: RoadmapNode): number | null {
		if (typeof n.done !== 'number' || typeof n.total !== 'number' || n.total <= 0) return null;
		return Math.min(100, Math.round((n.done / n.total) * 100));
	}

	function laneStyle(lane: LaneHeader): string {
		const map: Record<LaneHeader['tone'], string> = {
			crimson: '--lane-c: var(--primary); --lane-soft: var(--primary-soft);',
			indigo: '--lane-c: var(--indigo); --lane-soft: var(--indigo-soft);',
			emerald: '--lane-c: var(--success); --lane-soft: var(--success-soft);',
			amber: '--lane-c: var(--warn); --lane-soft: var(--warn-soft);',
			plum: '--lane-c: #844170; --lane-soft: rgba(132, 65, 112, 0.12);'
		};
		return map[lane.tone];
	}
</script>

<section class="roadmap-root" aria-label="Multi-Lane JLPT N5 and N4 Learning Roadmap">
	<!-- 1. Two-Stage Track Switcher: JLPT N5 -> JLPT N4 -->
	<div class="stage-bridge">
		<button
			type="button"
			class="stage-card card"
			class:selected={activeTrack === 'N5'}
			class:completed={roadmap.n5.complete}
			onclick={() => switchTrack('N5')}
		>
			<div class="stage-top">
				<span class="badge" class:badge-success={roadmap.n5.complete} class:badge-primary={!roadmap.n5.complete}>
					{roadmap.n5.complete ? 'STAGE 1 · COMPLETED ✓' : 'STAGE 1 · ACTIVE TRACK'}
				</span>
				<strong class="mono stage-pct">{roadmap.n5.overallPct}%</strong>
			</div>
			<div class="stage-title-row">
				<h2>JLPT N5 Path <span class="sub-jp">基礎・N5</span></h2>
			</div>
			<p class="stage-sub">Parallel Script (Kana + Kanji) → Grammar → 26 N5 Topic Units → 4 Mandatory Chats → N5 Final</p>
			<div class="progress-bar mini"><div class="progress-fill" style={`width: ${roadmap.n5.overallPct}%`}></div></div>
		</button>

		<div class="bridge-arrow" class:unlocked={roadmap.n5ReadyForN4} aria-hidden="true">
			<span class="bridge-line"></span>
			<span class="bridge-pill mono">{roadmap.n5ReadyForN4 ? 'UNLOCKED →' : 'AFTER N5 →'}</span>
			<span class="bridge-line"></span>
		</div>

		<button
			type="button"
			class="stage-card card"
			class:selected={activeTrack === 'N4'}
			class:completed={roadmap.n4.complete}
			class:preview-stage={!roadmap.n5ReadyForN4}
			onclick={() => switchTrack('N4')}
		>
			<div class="stage-top">
				<span class="badge" class:badge-success={roadmap.n4.complete} class:badge-indigo={roadmap.n5ReadyForN4 && !roadmap.n4.complete}>
					{roadmap.n4.complete ? 'STAGE 2 · COMPLETED ✓' : roadmap.n5ReadyForN4 ? 'STAGE 2 · UNLOCKED' : 'STAGE 2 · UNLOCKS AFTER N5'}
				</span>
				<strong class="mono stage-pct">{roadmap.n4.overallPct}%</strong>
			</div>
			<div class="stage-title-row">
				<h2>JLPT N4 Path <span class="sub-jp">中級基礎・N4</span></h2>
			</div>
			<p class="stage-sub">N4 Kanji → Perspective, Clauses & Keigo → 19 N4 Topic Units → N4 Conversations → N4 Final</p>
			<div class="progress-bar mini"><div class="progress-fill n4-fill" style={`width: ${roadmap.n4.overallPct}%`}></div></div>
		</button>
	</div>

	{#if activeTrack === 'N4' && !roadmap.n5ReadyForN4}
		<div class="n4-preview-banner card">
			<div>
				<span class="badge badge-indigo">JLPT N4 ROADMAP PREVIEW</span>
				<p class="panel-sub" style="margin-top:0.2rem">
					This multi-lane N4 path unlocks automatically once you master all 12 N5 units, complete the <strong>4 mandatory N5 conversations</strong>, and pass the <strong>JLPT N5 Mock Final</strong> — or click any lane node below to preview and challenge early.
				</p>
			</div>
			<button type="button" class="btn btn-sm" onclick={() => switchTrack('N5')}>← Return to N5 Path</button>
		</div>
	{/if}

	<!-- 2. Lane Filter Strip (Focus 1 Lane or See All 5 Parallel Lanes) -->
	<div class="lane-toolbar">
		<div class="chip-row">
			<button type="button" class="chip" class:active={focusLaneId === 'all'} onclick={() => (focusLaneId = 'all')}>
				All 5 Lanes ({activeTrack})
			</button>
			{#each currentTrack.lanes as lane}
				<button
					type="button"
					class="chip"
					class:active={focusLaneId === lane.id}
					onclick={() => (focusLaneId = focusLaneId === lane.id ? 'all' : lane.id)}
				>
					{lane.num}. {lane.title} ({lane.pct}%)
				</button>
			{/each}
		</div>
		<span class="rec-meta mono">Click any milestone node to launch its lesson, list, or exam</span>
	</div>

	<!-- 3. Parallel Lane Overview Headers ("What to do in each area") -->
	<div class="lanes-board" style={`--lane-cols: ${visibleLanes.length};`}>
		<div class="lane-headers">
			{#each visibleLanes as lane (lane.id)}
				<div class="lane-head card" style={laneStyle(lane)}>
					<div class="lane-head-top">
						<span class="lane-num mono">{lane.num}</span>
						<div class="lane-head-titles">
							<strong>{lane.title}</strong>
							<span class="lane-jp">{lane.jp}</span>
						</div>
						<span class="mono lane-pct">{lane.pct}%</span>
					</div>
					<div class="lane-bar"><div class="lane-bar-fill" style={`width: ${lane.pct}%`}></div></div>
					<div class="lane-count mono">{lane.done} / {lane.total} {lane.unitLabel}</div>
					<button type="button" class="lane-next-btn" onclick={() => runAction(lane.nextAction)} title={`Next step for ${lane.title}`}>
						<span class="next-label">Next:</span>
						<span class="next-text">{lane.nextTodo}</span>
						<span class="next-arrow">→</span>
					</button>
				</div>
			{/each}
		</div>

		<!-- 4. Phase × Lane Swimlane Matrix -->
		<div class="phases-stack">
			{#each currentTrack.phases as phase (phase.id)}
				<section class="phase-band card" class:phase-active={phase.status === 'active'} class:phase-done={phase.status === 'done'} class:phase-locked={phase.status === 'locked'}>
					<header class="phase-header">
						<div class="phase-id-group">
							<span class="phase-pill mono">PHASE {phase.number}</span>
							<span class="mono rec-meta">{phase.unitRange}</span>
							<h3>{phase.title} <span class="sub-jp">{phase.jp}</span></h3>
						</div>
						<span
							class="badge"
							class:badge-success={phase.status === 'done'}
							class:badge-primary={phase.status === 'active'}
						>
							{phase.status === 'done' ? 'Phase Complete ✓' : phase.status === 'active' ? 'In Progress' : phase.status === 'locked' ? 'Unlocks Later' : 'Up Next'}
						</span>
					</header>
					<p class="phase-desc">{phase.subtitle}</p>

					<div class="phase-lanes">
						{#each visibleLanes as lane (lane.id)}
							{@const nodes = phase.lanes[lane.id] ?? []}
							<div class="lane-col" style={laneStyle(lane)}>
								<div class="lane-col-mobile-tag">
									<span class="lane-mini-dot"></span>
									<strong>{lane.title}</strong>
									<span class="rec-meta">{lane.jp}</span>
								</div>
								<div class="lane-track">
									{#each nodes as node (node.id)}
										{@const p = nodePct(node)}
										<div
											class="node-card"
											class:st-done={node.status === 'done'}
											class:st-active={node.status === 'active'}
											class:st-due={node.status === 'due'}
											class:st-locked={node.status === 'locked'}
										>
											<button type="button" class="node-main" onclick={() => runAction(node.action)}>
												<div class="node-top">
													<span class="node-dot mono" aria-hidden="true">
														{node.status === 'done' ? '✓' : node.status === 'due' ? '!' : node.status === 'active' ? '●' : node.status === 'locked' ? '·' : '○'}
													</span>
													<strong class="node-title">{node.title}</strong>
													{#if node.badge}
														<span class="node-badge mono" class:due={node.status === 'due' || Boolean(node.weakCount)}>{node.badge}</span>
													{/if}
												</div>
												<p class="node-sub">{node.subtitle}</p>
												{#if p !== null && node.status !== 'locked'}
													<div class="node-prog">
														<div class="node-bar"><div class="node-bar-fill" style={`width: ${p}%`}></div></div>
														<span class="mono">{node.done}/{node.total}</span>
													</div>
												{/if}
											</button>
											<div class="node-foot">
												<button type="button" class="node-cta" onclick={() => runAction(node.action)}>
													{node.action.label} →
												</button>
												{#if node.unitId}
													<button type="button" class="node-notes-btn" onclick={() => onOpenNotes(node.unitId!)}>
														Notes
													</button>
												{/if}
											</div>
										</div>
									{/each}
								</div>
							</div>
						{/each}
					</div>
				</section>
			{/each}
		</div>
	</div>

	<!-- 5. Graduation Gate: JLPT N5 -> JLPT N4 -->
	{#if activeTrack === 'N5'}
		<section class="gate-card card" class:ready={roadmap.n5ReadyForN4}>
			<div class="panel-head">
				<div>
					<span class="badge" class:badge-success={roadmap.n5ReadyForN4} class:badge-indigo={!roadmap.n5ReadyForN4}>
						{roadmap.n5ReadyForN4 ? 'JLPT N5 COMPLETE · N4 UNLOCKED' : 'PROGRESSION GATE · UNLOCK JLPT N4 PATH'}
					</span>
					<h2 style="margin-top:0.25rem">
						{roadmap.n5ReadyForN4 ? 'Ready for Stage 2: JLPT N4 Path' : 'Checklist to Complete JLPT N5 & Unlock N4'}
					</h2>
					<p class="panel-sub">
						{roadmap.n5ReadyForN4
							? 'You have cleared the N5 foundations and Mock Final. Continue into N4 grammar, transitivity, passive/causative, keigo, and 668 N4 words.'
							: 'Complete all 5 areas below to graduate from JLPT N5 into the dedicated multi-lane JLPT N4 roadmap.'}
					</p>
				</div>
				<button type="button" class="btn btn-primary" onclick={() => switchTrack('N4')}>
					{roadmap.n5ReadyForN4 ? 'Start JLPT N4 Path →' : 'Preview JLPT N4 Path →'}
				</button>
			</div>

			<div class="gate-grid">
				{#each roadmap.n5GateChecks as g (g.id)}
					<button type="button" class="gate-item" class:met={g.met} onclick={() => runAction(g.action)}>
						<span class="gate-mark mono">{g.met ? '✓' : '○'}</span>
						<div class="gate-body">
							<strong>{g.label}</strong>
							<span class="mono rec-meta">{g.done} / {g.total} · {g.action.label} →</span>
						</div>
					</button>
				{/each}
			</div>
		</section>
	{:else}
		<section class="gate-card card">
			<div class="panel-head">
				<div>
					<span class="badge badge-indigo">JLPT N4 TARGET</span>
					<h2 style="margin-top:0.25rem">JLPT N4 Certification & Conversational Bridge</h2>
					<p class="panel-sub">Master all 6 N4 grammar/voice systems via Socratic Tutor, drill all 668 N4 words + 45 N4 kanji, and pass both the N4 Midterm and JLPT N4 Mock Final.</p>
				</div>
				<div class="head-actions">
					<button type="button" class="btn btn-ghost btn-sm" onclick={() => switchTrack('N5')}>← Back to N5 Path</button>
					<a href={`${base}/exam?id=final-n4-mock`} class="btn btn-primary btn-sm">JLPT N4 Mock Final →</a>
				</div>
			</div>
		</section>
	{/if}
</section>

<style>
	.roadmap-root { display: flex; flex-direction: column; gap: 0.95rem; margin-bottom: 1.5rem; }

	/* Stage 1 (N5) -> Stage 2 (N4) Switcher */
	.stage-bridge { display: grid; grid-template-columns: 1fr auto 1fr; gap: 0.65rem; align-items: center; }
	.stage-card { padding: 1rem 1.15rem; text-align: left; display: flex; flex-direction: column; gap: 0.35rem; color: var(--text); transition: border-color 0.15s, background-color 0.15s, transform 0.12s; border-width: 1.5px; }
	.stage-card:hover { border-color: var(--primary); }
	.stage-card.selected { border-color: var(--primary); background: color-mix(in srgb, var(--primary-soft) 32%, var(--surface)); box-shadow: var(--shadow-md); }
	.stage-card.completed { border-color: var(--success); }
	.stage-card.preview-stage:not(.selected) { opacity: 0.84; }
	.stage-top { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; }
	.stage-pct { font-size: 0.95rem; color: var(--text); }
	.stage-title-row h2 { font-size: 1.22rem; line-height: 1.2; }
	.stage-sub { font-size: 0.78rem; color: var(--text-secondary); line-height: 1.4; }
	.n4-fill { background: var(--indigo); }

	.bridge-arrow { display: flex; flex-direction: column; align-items: center; gap: 0.25rem; }
	.bridge-line { width: 2px; height: 0.8rem; background: var(--border-strong); display: none; }
	.bridge-pill { padding: 0.22rem 0.58rem; border-radius: 999px; font-size: 0.68rem; font-weight: 700; border: 1px solid var(--border-strong); background: var(--surface-alt); color: var(--text-muted); white-space: nowrap; }
	.bridge-arrow.unlocked .bridge-pill { border-color: var(--success); background: var(--success-soft); color: var(--success); }

	.n4-preview-banner { padding: 0.85rem 1.1rem; display: flex; justify-content: space-between; align-items: center; gap: 0.85rem; flex-wrap: wrap; border-color: color-mix(in srgb, var(--indigo) 45%, var(--border)); background: color-mix(in srgb, var(--indigo-soft) 45%, var(--surface)); }

	.lane-toolbar { display: flex; justify-content: space-between; align-items: center; gap: 0.65rem; flex-wrap: wrap; }

	/* Multi-Lane Headers */
	.lanes-board { display: flex; flex-direction: column; gap: 0.85rem; }
	.lane-headers { display: grid; grid-template-columns: repeat(var(--lane-cols, 5), minmax(0, 1fr)); gap: 0.6rem; }
	.lane-head { padding: 0.78rem 0.82rem; display: flex; flex-direction: column; gap: 0.42rem; border-top: 3px solid var(--lane-c); }
	.lane-head-top { display: flex; align-items: center; gap: 0.45rem; }
	.lane-num { width: 1.35rem; height: 1.35rem; border-radius: 50%; background: var(--lane-soft); color: var(--lane-c); font-size: 0.72rem; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
	.lane-head-titles { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.18; }
	.lane-head-titles strong { font-size: 0.84rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.lane-jp { font-size: 0.68rem; color: var(--lane-c); font-weight: 600; }
	.lane-pct { font-size: 0.76rem; font-weight: 700; color: var(--lane-c); }
	.lane-bar { height: 5px; border-radius: 999px; background: var(--surface-alt); overflow: hidden; }
	.lane-bar-fill { height: 100%; background: var(--lane-c); border-radius: 999px; transition: width 0.25s ease; }
	.lane-count { font-size: 0.7rem; color: var(--text-muted); }
	.lane-next-btn { margin-top: auto; display: flex; align-items: center; gap: 0.28rem; width: 100%; padding: 0.34rem 0.48rem; border-radius: 6px; border: 1px solid color-mix(in srgb, var(--lane-c) 30%, var(--border)); background: color-mix(in srgb, var(--lane-soft) 55%, var(--surface)); color: var(--text); font-size: 0.72rem; text-align: left; }
	.lane-next-btn:hover { border-color: var(--lane-c); background: var(--lane-soft); }
	.next-label { font-weight: 700; color: var(--lane-c); flex-shrink: 0; }
	.next-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.next-arrow { color: var(--lane-c); font-weight: 700; flex-shrink: 0; }

	/* Phase Bands & Parallel Lane Tracks */
	.phases-stack { display: flex; flex-direction: column; gap: 0.85rem; }
	.phase-band { padding: 0.95rem 1rem 1.05rem; display: flex; flex-direction: column; gap: 0.55rem; }
	.phase-band.phase-active { border-color: color-mix(in srgb, var(--primary) 50%, var(--border)); box-shadow: var(--shadow-md); }
	.phase-band.phase-done { border-left: 3px solid var(--success); }
	.phase-band.phase-locked { opacity: 0.85; }
	.phase-header { display: flex; justify-content: space-between; align-items: center; gap: 0.65rem; flex-wrap: wrap; }
	.phase-id-group { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
	.phase-id-group h3 { font-size: 1.02rem; }
	.phase-pill { padding: 0.14rem 0.5rem; border-radius: 999px; background: var(--surface-alt); border: 1px solid var(--border-strong); font-size: 0.68rem; font-weight: 700; color: var(--text); }
	.phase-band.phase-active .phase-pill { background: var(--primary); border-color: var(--primary); color: #fff; }
	.phase-band.phase-done .phase-pill { background: var(--success-soft); border-color: var(--success); color: var(--success); }
	.phase-desc { font-size: 0.8rem; color: var(--text-secondary); margin-bottom: 0.15rem; }

	.phase-lanes { display: grid; grid-template-columns: repeat(var(--lane-cols, 5), minmax(0, 1fr)); gap: 0.6rem; align-items: stretch; }
	.lane-col { display: flex; flex-direction: column; gap: 0.4rem; position: relative; padding-left: 0.55rem; border-left: 2px solid color-mix(in srgb, var(--lane-c) 38%, var(--border)); }
	.lane-col-mobile-tag { display: none; align-items: center; gap: 0.35rem; font-size: 0.76rem; }
	.lane-mini-dot { width: 0.45rem; height: 0.45rem; border-radius: 50%; background: var(--lane-c); }
	.lane-track { display: flex; flex-direction: column; gap: 0.48rem; flex: 1; }

	/* Individual Milestone Node Cards */
	.node-card { border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface-alt); display: flex; flex-direction: column; overflow: hidden; transition: border-color 0.15s, background-color 0.15s; }
	.node-card:hover { border-color: var(--lane-c); }
	.node-card.st-done { border-color: color-mix(in srgb, var(--success) 48%, var(--border)); background: color-mix(in srgb, var(--success-soft) 40%, var(--surface)); }
	.node-card.st-active { border-color: var(--lane-c); background: color-mix(in srgb, var(--lane-soft) 55%, var(--surface)); }
	.node-card.st-due { border-color: var(--primary); background: color-mix(in srgb, var(--primary-soft) 55%, var(--surface)); }
	.node-card.st-locked { opacity: 0.68; border-style: dashed; background: var(--surface); }

	.node-main { border: none; background: transparent; color: var(--text); text-align: left; padding: 0.56rem 0.62rem 0.44rem; display: flex; flex-direction: column; gap: 0.25rem; width: 100%; }
	.node-top { display: flex; align-items: flex-start; gap: 0.36rem; }
	.node-dot { width: 1.05rem; height: 1.05rem; border-radius: 50%; font-size: 0.65rem; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; margin-top: 0.08rem; background: var(--surface); border: 1px solid var(--border-strong); color: var(--text-muted); }
	.node-card.st-done .node-dot { background: var(--success); border-color: var(--success); color: #fff; }
	.node-card.st-active .node-dot { background: var(--lane-c); border-color: var(--lane-c); color: #fff; }
	.node-card.st-due .node-dot { background: var(--primary); border-color: var(--primary); color: #fff; }
	.node-title { font-size: 0.79rem; line-height: 1.25; flex: 1; min-width: 0; }
	.node-badge { font-size: 0.62rem; font-weight: 700; padding: 0.06rem 0.34rem; border-radius: 999px; background: var(--surface); border: 1px solid var(--border); color: var(--text-secondary); flex-shrink: 0; }
	.node-badge.due { background: var(--primary); border-color: var(--primary); color: #fff; }
	.node-sub { font-size: 0.71rem; color: var(--text-secondary); line-height: 1.32; }
	.node-prog { display: flex; align-items: center; gap: 0.38rem; margin-top: 0.14rem; font-size: 0.66rem; color: var(--text-muted); }
	.node-bar { flex: 1; height: 4px; border-radius: 999px; background: color-mix(in srgb, var(--border-strong) 65%, transparent); overflow: hidden; }
	.node-bar-fill { height: 100%; border-radius: 999px; background: var(--lane-c); }
	.node-card.st-done .node-bar-fill { background: var(--success); }

	.node-foot { display: flex; justify-content: space-between; align-items: center; gap: 0.25rem; padding: 0.28rem 0.52rem 0.36rem; border-top: 1px solid color-mix(in srgb, var(--border) 75%, transparent); background: color-mix(in srgb, var(--surface) 60%, transparent); }
	.node-cta { border: none; background: transparent; color: var(--lane-c); font-size: 0.7rem; font-weight: 600; padding: 0.08rem 0.14rem; text-align: left; }
	.node-cta:hover { text-decoration: underline; }
	.node-card.st-due .node-cta { color: var(--primary); }
	.node-notes-btn { border: 1px solid var(--border); background: var(--surface); color: var(--text-secondary); font-size: 0.65rem; font-weight: 600; padding: 0.08rem 0.38rem; border-radius: 4px; }
	.node-notes-btn:hover { border-color: var(--primary); color: var(--text); }

	/* Graduation Gate Card */
	.gate-card { padding: 1.15rem 1.25rem; display: flex; flex-direction: column; gap: 0.85rem; border-color: color-mix(in srgb, var(--indigo) 45%, var(--border)); }
	.gate-card.ready { border-color: var(--success); background: color-mix(in srgb, var(--success-soft) 35%, var(--surface)); }
	.gate-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 0.5rem; }
	.gate-item { display: flex; align-items: flex-start; gap: 0.55rem; text-align: left; padding: 0.6rem 0.72rem; border-radius: var(--radius-sm); border: 1px solid var(--border); background: var(--surface-alt); color: var(--text); }
	.gate-item:hover { border-color: var(--primary); }
	.gate-item.met { border-color: color-mix(in srgb, var(--success) 55%, var(--border)); background: color-mix(in srgb, var(--success-soft) 40%, var(--surface)); }
	.gate-mark { width: 1.25rem; height: 1.25rem; border-radius: 50%; border: 1px solid var(--border-strong); background: var(--surface); display: inline-flex; align-items: center; justify-content: center; font-size: 0.72rem; font-weight: 700; flex-shrink: 0; margin-top: 0.05rem; }
	.gate-item.met .gate-mark { background: var(--success); border-color: var(--success); color: #fff; }
	.gate-body { display: flex; flex-direction: column; gap: 0.1rem; font-size: 0.78rem; line-height: 1.3; }

	@media (max-width: 1020px) {
		.lane-headers { grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); }
		.phase-lanes { grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
		.lane-col-mobile-tag { display: flex; }
	}
	@media (max-width: 720px) {
		.stage-bridge { grid-template-columns: 1fr; }
		.bridge-arrow { flex-direction: row; justify-content: center; }
	}
</style>
