use crate::audio_chime::ChimePreset;
use chrono::{Local, Timelike};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

const MINUTE_MS: i64 = 60_000;
const HOUR_MS: i64 = 3_600_000;
const DAY_MS: i64 = 86_400_000;

/// Cognitive short-term consolidation window: 20 minutes to 2 hours after a miss.
/// Items older than 2 hours age out naturally into regular daily SM-2 review so the
/// consolidation bucket can never rack up indefinitely while the app is closed.
const CONSOLIDATION_MIN_MS: i64 = 20 * MINUTE_MS;
const CONSOLIDATION_MAX_MS: i64 = 2 * HOUR_MS;
const MAX_CONSOLIDATION_BATCH: usize = 8;

fn default_true() -> bool {
    true
}

fn default_max_session_due() -> usize {
    20
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DaemonConfig {
    pub enabled: bool,
    pub chime_preset: ChimePreset,
    pub chime_volume: f32,
    pub sound_enabled: bool,
    pub toast_enabled: bool,
    pub quiet_hours_enabled: bool,
    pub quiet_start_hour: u8,
    pub quiet_end_hour: u8,
    pub min_due_batch: usize,
    #[serde(default = "default_max_session_due")]
    pub max_session_due: usize,
    pub cooldown_minutes: u64,
    pub snooze_until_ms: Option<i64>,
    pub muted_date: Option<String>,
    pub minimize_to_tray: bool,
    #[serde(default = "default_true")]
    pub keep_in_taskbar: bool,
}

impl Default for DaemonConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            chime_preset: ChimePreset::TempleBell,
            chime_volume: 0.65,
            sound_enabled: true,
            toast_enabled: true,
            quiet_hours_enabled: true,
            quiet_start_hour: 22,
            quiet_end_hour: 8,
            min_due_batch: 4,
            max_session_due: default_max_session_due(),
            cooldown_minutes: 90,
            snooze_until_ms: None,
            muted_date: None,
            minimize_to_tray: true,
            keep_in_taskbar: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SrsCardSnapshot {
    pub id: String,
    pub label: String,
    pub category: String,
    pub due_at_ms: i64,
    pub interval_days: f64,
    pub ease_factor: f64,
    pub repetitions: u32,
    pub wrong: u32,
    pub status: String,
    pub last_seen_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SrsScheduleSnapshot {
    pub cards: Vec<SrsCardSnapshot>,
    pub streak_days: u32,
    pub last_study_date: Option<String>,
    pub total_reviews: u64,
    pub current_unit_title: String,
    pub due_assessment_title: Option<String>,
    pub chronic_mistakes_count: u32,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct DaemonRuntime {
    pub last_nudge_at_ms: Option<i64>,
    pub consecutive_ignored: u32,
    pub last_known_reviews: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DaemonReadiness {
    pub total_tracked_cards: usize,
    pub due_now_count: usize,
    pub raw_due_count: usize,
    pub backlog_count: usize,
    pub due_path_count: usize,
    pub due_kana_count: usize,
    pub due_vocab_count: usize,
    pub due_other_count: usize,
    pub consolidation_count: usize,
    pub consolidation_raw_count: usize,
    pub fresh_interval_due_count: usize,
    pub overdue_hours_max: f64,
    pub estimated_retention_pct: u32,
    pub urgency_score: u32,
    pub optimal_now: bool,
    pub in_quiet_hours: bool,
    pub snoozed: bool,
    pub muted_today: bool,
    pub next_optimal_at_ms: Option<i64>,
    pub reason: String,
    pub last_nudge_at_ms: Option<i64>,
    pub consecutive_ignored: u32,
}

pub fn local_today_str() -> String {
    Local::now().format("%Y-%m-%d").to_string()
}

pub fn is_hour_in_quiet_window(hour: u8, start: u8, end: u8) -> bool {
    if start == end {
        return false;
    }
    if start > end {
        // Overnight window (e.g., 22:00 -> 08:00)
        hour >= start || hour < end
    } else {
        hour >= start && hour < end
    }
}

pub fn effective_cooldown_ms(config: &DaemonConfig, consecutive_ignored: u32) -> i64 {
    let base_min = config.cooldown_minutes.clamp(15, 360) as f64;
    let multiplier = match consecutive_ignored {
        0 => 1.0,
        1 => 1.75,
        2 => 2.75,
        _ => 4.0,
    };
    let mins = (base_min * multiplier).min(360.0);
    (mins * MINUTE_MS as f64).round() as i64
}

/// Estimates memory retrievability R(t) in [0.25, 1.0] using an SM-2 calibrated exponential decay curve.
/// At t = due_at (i.e. elapsed == interval), R ≈ 0.85 (the optimal desirable-difficulty recall sweet spot).
fn estimate_card_retrievability(card: &SrsCardSnapshot, now_ms: i64) -> f64 {
    if card.last_seen_ms <= 0 {
        return if card.due_at_ms <= now_ms { 0.80 } else { 0.96 };
    }
    let elapsed_ms = (now_ms - card.last_seen_ms).max(0) as f64;
    // Stability S such that exp(-ln(1/0.85) * interval / S) = 0.85 -> S = interval
    // For failed/learning cards (interval == 0), short-term memory stability is ~45 minutes.
    let stability_ms = if card.interval_days <= 0.0 || card.status == "flagged" {
        45.0 * MINUTE_MS as f64
    } else {
        (card.interval_days * DAY_MS as f64).max(HOUR_MS as f64)
    };
    let k = (1.0_f64 / 0.85_f64).ln(); // ~0.1625
    (-k * (elapsed_ms / stability_ms)).exp().clamp(0.25, 1.0)
}

pub fn evaluate_readiness(
    snapshot: &SrsScheduleSnapshot,
    config: &DaemonConfig,
    runtime: &DaemonRuntime,
    now_ms: i64,
    local_hour: u8,
    today_str: &str,
) -> DaemonReadiness {
    let mut raw_due_count = 0_usize;
    let mut due_path_count = 0_usize;
    let mut due_kana_count = 0_usize;
    let mut due_vocab_count = 0_usize;
    let mut due_other_count = 0_usize;
    let mut consolidation_raw_count = 0_usize;
    let mut fresh_interval_due_count = 0_usize;
    let mut overdue_hours_max = 0.0_f64;
    let mut retention_sum = 0.0_f64;

    let mut earliest_future_due: Option<i64> = None;
    let mut earliest_consolidation_ready: Option<i64> = None;

    for card in &snapshot.cards {
        let r = estimate_card_retrievability(card, now_ms);
        retention_sum += r;

        // Only genuinely unrecovered misses (interval == 0 AND due now) belong in the 20-min consolidation window.
        // Recovered cards (interval >= 1d) leave immediately, and anything older than 2 hours ages out cleanly
        // into regular daily SM-2 review so consolidation never racks up while the app is closed.
        let is_unrecovered_miss = card.interval_days <= 0.0
            && card.due_at_ms <= now_ms
            && (card.status == "flagged" || card.wrong > 0);
        if is_unrecovered_miss && card.last_seen_ms > 0 {
            let age_ms = now_ms - card.last_seen_ms;
            let ready_at = card.last_seen_ms + CONSOLIDATION_MIN_MS;
            if age_ms >= CONSOLIDATION_MIN_MS && age_ms <= CONSOLIDATION_MAX_MS {
                consolidation_raw_count += 1;
            } else if age_ms >= 0 && age_ms < CONSOLIDATION_MIN_MS {
                earliest_consolidation_ready = Some(match earliest_consolidation_ready {
                    Some(prev) => prev.min(ready_at),
                    None => ready_at,
                });
            }
        }

        if card.due_at_ms <= now_ms {
            raw_due_count += 1;
            let overdue_h = ((now_ms - card.due_at_ms) as f64) / HOUR_MS as f64;
            if overdue_h > overdue_hours_max {
                overdue_hours_max = overdue_h;
            }
            if card.interval_days > 0.0 && card.interval_days <= 2.0 {
                fresh_interval_due_count += 1;
            }
            if card.id.starts_with("path:") {
                due_path_count += 1;
            } else if card.category == "kana" {
                due_kana_count += 1;
            } else if card.category == "vocab" {
                due_vocab_count += 1;
            } else {
                due_other_count += 1;
            }
        } else {
            earliest_future_due = Some(match earliest_future_due {
                Some(prev) => prev.min(card.due_at_ms),
                None => card.due_at_ms,
            });
        }
    }

    let session_cap = config.max_session_due.clamp(5, 60);
    let due_now_count = raw_due_count.min(session_cap);
    let backlog_count = raw_due_count.saturating_sub(due_now_count);
    let consolidation_count = consolidation_raw_count.min(MAX_CONSOLIDATION_BATCH);

    let total_tracked_cards = snapshot.cards.len();
    let estimated_retention_pct = if total_tracked_cards > 0 {
        ((retention_sum / total_tracked_cards as f64) * 100.0).round().clamp(0.0, 100.0) as u32
    } else {
        100
    };

    let studied_today = snapshot.last_study_date.as_deref() == Some(today_str);
    let hours_before_quiet = if config.quiet_hours_enabled {
        let diff = (config.quiet_start_hour as i32 - local_hour as i32).rem_euclid(24);
        diff
    } else {
        // Default evening check around 20:00
        (21_i32 - local_hour as i32).rem_euclid(24)
    };
    let streak_at_risk = snapshot.streak_days >= 1 && !studied_today && hours_before_quiet > 0 && hours_before_quiet <= 3;

    let mut urgency: u32 = 0;
    if consolidation_count >= 2 {
        urgency += 45;
    } else if consolidation_count == 1 {
        urgency += 24;
    }
    urgency += (fresh_interval_due_count as u32 * 16).min(48);
    let mature_due = due_now_count.saturating_sub(fresh_interval_due_count);
    urgency += (mature_due as u32 * 9).min(45);

    if due_now_count >= config.min_due_batch.max(1) {
        urgency = urgency.max(58);
    }
    if due_now_count >= 2 && overdue_hours_max >= 3.0 {
        urgency += 18;
    }
    if streak_at_risk {
        urgency += 38;
    }
    if snapshot.due_assessment_title.is_some() && due_now_count > 0 {
        urgency += 10;
    }
    let urgency_score = urgency.min(100);

    let in_quiet_hours = config.quiet_hours_enabled
        && is_hour_in_quiet_window(local_hour, config.quiet_start_hour, config.quiet_end_hour);
    let snoozed = config.snooze_until_ms.map(|t| t > now_ms).unwrap_or(false);
    let muted_today = config.muted_date.as_deref() == Some(today_str);

    let optimal_now = urgency_score >= 50
        && (due_now_count > 0 || consolidation_count > 0 || streak_at_risk);

    let reason = if consolidation_count >= 2 {
        format!(
            "{} recently missed items hit the 20-min consolidation window (last 2h · ~{}% recall)",
            consolidation_count, estimated_retention_pct
        )
    } else if fresh_interval_due_count >= 2 {
        format!(
            "{} fresh SM-2 cards hit their 24h forgetting curve ({} queued · ~{}% recall)",
            fresh_interval_due_count.min(session_cap),
            due_now_count,
            estimated_retention_pct
        )
    } else if due_now_count >= config.min_due_batch.max(1) {
        if backlog_count > 0 {
            format!(
                "{}-card review batch queued (+{} paced in backlog · ~{}% recall)",
                due_now_count, backlog_count, estimated_retention_pct
            )
        } else {
            format!(
                "{} cards reached peak spaced-repetition recall (~{}% estimated retention)",
                due_now_count, estimated_retention_pct
            )
        }
    } else if streak_at_risk {
        format!(
            "Protect your {}-day streak before quiet hours — quick 3-min review keeps momentum",
            snapshot.streak_days
        )
    } else if due_now_count > 0 {
        format!(
            "{} card{} due now (waiting for batch of {} or peak decay window)",
            due_now_count,
            if due_now_count == 1 { "" } else { "s" },
            config.min_due_batch
        )
    } else if total_tracked_cards == 0 {
        "Complete your first Fluency Path drill to activate adaptive forgetting-curve nudges".to_string()
    } else {
        format!(
            "All {} tracked cards are fresh (~{}% retention)",
            total_tracked_cards, estimated_retention_pct
        )
    };

    let cooldown_ready_at = runtime
        .last_nudge_at_ms
        .map(|last| last + effective_cooldown_ms(config, runtime.consecutive_ignored));

    let raw_next_due = match (earliest_consolidation_ready, earliest_future_due) {
        (Some(a), Some(b)) => Some(a.min(b)),
        (Some(a), None) => Some(a),
        (None, Some(b)) => Some(b),
        (None, None) => None,
    };

    let mut next_optimal_at_ms = if optimal_now { Some(now_ms) } else { raw_next_due };

    if let Some(snooze_end) = config.snooze_until_ms.filter(|&t| t > now_ms) {
        next_optimal_at_ms = Some(next_optimal_at_ms.map(|t| t.max(snooze_end)).unwrap_or(snooze_end));
    }
    if let Some(cool_end) = cooldown_ready_at.filter(|&t| t > now_ms) {
        if optimal_now {
            next_optimal_at_ms = Some(next_optimal_at_ms.map(|t| t.max(cool_end)).unwrap_or(cool_end));
        }
    }

    DaemonReadiness {
        total_tracked_cards,
        due_now_count,
        raw_due_count,
        backlog_count,
        due_path_count,
        due_kana_count,
        due_vocab_count,
        due_other_count,
        consolidation_count,
        consolidation_raw_count,
        fresh_interval_due_count,
        overdue_hours_max: (overdue_hours_max * 10.0).round() / 10.0,
        estimated_retention_pct,
        urgency_score,
        optimal_now,
        in_quiet_hours,
        snoozed,
        muted_today,
        next_optimal_at_ms,
        reason,
        last_nudge_at_ms: runtime.last_nudge_at_ms,
        consecutive_ignored: runtime.consecutive_ignored,
    }
}

pub fn should_fire_nudge(
    readiness: &DaemonReadiness,
    config: &DaemonConfig,
    runtime: &DaemonRuntime,
    now_ms: i64,
    window_is_focused: bool,
) -> bool {
    if !config.enabled || window_is_focused {
        return false;
    }
    if !readiness.optimal_now || readiness.in_quiet_hours || readiness.snoozed || readiness.muted_today {
        return false;
    }
    if let Some(last) = runtime.last_nudge_at_ms {
        let cooldown = effective_cooldown_ms(config, runtime.consecutive_ignored);
        if now_ms - last < cooldown {
            return false;
        }
    }
    true
}

pub fn format_nudge_copy(readiness: &DaemonReadiness, snapshot: &SrsScheduleSnapshot) -> (String, String) {
    let title = if readiness.consolidation_count >= 2 {
        format!("日本語 · 20-Min Consolidation ({} missed)", readiness.consolidation_count)
    } else if readiness.due_now_count > 0 {
        format!("日本語 · {} Cards Ready for Review", readiness.due_now_count)
    } else {
        "日本語 · Keep Your Japanese Streak Alive".to_string()
    };

    let body = if readiness.consolidation_count >= 2 {
        format!(
            "{} recently missed items (last 2h) are at peak re-encoding. A crisp 2-minute pass locks them into long-term memory.",
            readiness.consolidation_count
        )
    } else if readiness.due_now_count > 0 {
        if readiness.backlog_count > 0 {
            format!(
                "Focused {}-card batch queued (+{} paced in backlog · ~{}% recall). Click to run a quick 3-minute pass.",
                readiness.due_now_count, readiness.backlog_count, readiness.estimated_retention_pct
            )
        } else {
            let unit_hint = if snapshot.current_unit_title.is_empty() {
                String::new()
            } else {
                format!(" · {}", snapshot.current_unit_title)
            };
            format!(
                "Estimated retention is ~{}%{}. Click to run a crisp 3-minute SM-2 review.",
                readiness.estimated_retention_pct, unit_hint
            )
        }
    } else {
        readiness.reason.clone()
    };

    (title, body)
}

pub fn load_json_or_default<T: for<'de> Deserialize<'de> + Default>(path: &Path) -> T {
    fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<T>(&raw).ok())
        .unwrap_or_default()
}

pub fn save_json_atomic<T: Serialize>(path: &Path, val: &T) {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    if let Ok(text) = serde_json::to_string_pretty(val) {
        let tmp = path.with_extension("json.tmp");
        if fs::write(&tmp, text).is_ok() {
            let _ = fs::rename(&tmp, path);
        }
    }
}

pub fn evaluate_now(
    snapshot: &SrsScheduleSnapshot,
    config: &DaemonConfig,
    runtime: &DaemonRuntime,
) -> DaemonReadiness {
    let now = Local::now();
    let now_ms = now.timestamp_millis();
    let hour = now.hour() as u8;
    let today = now.format("%Y-%m-%d").to_string();
    evaluate_readiness(snapshot, config, runtime, now_ms, hour, &today)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_card(id: &str, due_offset_min: i64, interval_days: f64, status: &str, last_seen_ago_min: i64) -> SrsCardSnapshot {
        let now = 1_800_000_000_000_i64;
        SrsCardSnapshot {
            id: id.into(),
            label: id.into(),
            category: "kana".into(),
            due_at_ms: now + due_offset_min * MINUTE_MS,
            interval_days,
            ease_factor: 2.5,
            repetitions: if interval_days > 0.0 { 1 } else { 0 },
            wrong: if status == "flagged" { 2 } else { 0 },
            status: status.into(),
            last_seen_ms: now - last_seen_ago_min * MINUTE_MS,
        }
    }

    #[test]
    fn detects_rapid_consolidation_window_for_missed_items() {
        let now = 1_800_000_000_000_i64;
        let snap = SrsScheduleSnapshot {
            cards: vec![
                mk_card("mastery:kana:ぬ", -25, 0.0, "flagged", 25),
                mk_card("mastery:kana:ね", -30, 0.0, "flagged", 30),
            ],
            ..Default::default()
        };
        let cfg = DaemonConfig::default();
        let rt = DaemonRuntime::default();
        let r = evaluate_readiness(&snap, &cfg, &rt, now, 14, "2026-12-28");
        assert_eq!(r.consolidation_count, 2);
        assert!(r.optimal_now);
        assert!(should_fire_nudge(&r, &cfg, &rt, now, false));
        assert!(!should_fire_nudge(&r, &cfg, &rt, now, true)); // suppressed when focused
    }

    #[test]
    fn respects_quiet_hours_and_exponential_backoff() {
        let now = 1_800_000_000_000_i64;
        let snap = SrsScheduleSnapshot {
            cards: (0..6).map(|i| mk_card(&format!("path:u1:{i}"), -10, 1.0, "known", 1450)).collect(),
            ..Default::default()
        };
        let cfg = DaemonConfig::default(); // quiet 22..08, cooldown 90m
        let rt = DaemonRuntime { last_nudge_at_ms: Some(now - 100 * MINUTE_MS), consecutive_ignored: 1, last_known_reviews: 10 };

        let quiet = evaluate_readiness(&snap, &cfg, &rt, now, 23, "2026-12-28");
        assert!(quiet.in_quiet_hours);
        assert!(!should_fire_nudge(&quiet, &cfg, &rt, now, false));

        // At 15:00 with 1 ignored nudge, cooldown expands from 90m to 157.5m, so 100m is still cooling down
        let daytime = evaluate_readiness(&snap, &cfg, &rt, now, 15, "2026-12-28");
        assert!(daytime.optimal_now);
        assert!(!should_fire_nudge(&daytime, &cfg, &rt, now, false));

        // After 160m, nudge fires again
        let rt_old = DaemonRuntime { last_nudge_at_ms: Some(now - 165 * MINUTE_MS), consecutive_ignored: 1, last_known_reviews: 10 };
        assert!(should_fire_nudge(&daytime, &cfg, &rt_old, now, false));
    }

    #[test]
    fn caps_backlog_and_expires_old_or_recovered_consolidation_items() {
        let now = 1_800_000_000_000_i64;
        let mut cards = Vec::new();
        // 1. Recovered flagged card (interval 1.0, due tomorrow) must NOT trigger consolidation
        cards.push(mk_card("mastery:kana:ぬ", 1400, 1.0, "flagged", 40));
        // 2. Old unrecovered miss from 5 hours ago must expire out of the 20m-2h consolidation window
        cards.push(mk_card("mastery:kana:ね", -300, 0.0, "flagged", 300));
        // 3. 15 fresh unrecovered misses in the 20m-2h window must cap consolidation_count at 8
        for i in 0..15 {
            cards.push(mk_card(&format!("mastery:vocab:fresh{i}"), -30, 0.0, "flagged", 30));
        }
        // 4. 200 overdue mature cards must cap due_now_count at max_session_due (20)
        for i in 0..200 {
            cards.push(mk_card(&format!("mastery:vocab:old{i}"), -5000, 6.0, "known", 15000));
        }

        let snap = SrsScheduleSnapshot { cards, ..Default::default() };
        let cfg = DaemonConfig::default(); // max_session_due = 20
        let rt = DaemonRuntime::default();
        let r = evaluate_readiness(&snap, &cfg, &rt, now, 14, "2026-12-30");

        assert_eq!(r.consolidation_raw_count, 15);
        assert_eq!(r.consolidation_count, MAX_CONSOLIDATION_BATCH);
        assert_eq!(r.raw_due_count, 216); // 1 old + 15 fresh + 200 mature (recovered card is future)
        assert_eq!(r.due_now_count, 20);
        assert_eq!(r.backlog_count, 196);
    }
}
