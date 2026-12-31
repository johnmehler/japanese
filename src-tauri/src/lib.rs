mod audio_chime;
mod srs_daemon;
mod taskbar_badge;
mod tts_ai;

use audio_chime::{play_chime_async, ChimePreset};
use chrono::Local;
use serde::Serialize;
use srs_daemon::{
    evaluate_now, format_nudge_copy, load_json_or_default, local_today_str, save_json_atomic,
    should_fire_nudge, DaemonConfig, DaemonReadiness, DaemonRuntime, SrsScheduleSnapshot,
};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, UserAttentionType, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tts_ai::{
    check_gemini_connection, gemini_key_source, get_or_fetch_tts, has_gemini_key,
    read_tts_cache_stats, run_desktop_ai_chat, save_gemini_key, DesktopAiChatRequest,
    DesktopTtsResult, GeminiTestResult, TtsCacheStats,
};

const APP_AUMID: &str = "com.nihongo.path";
const TRAY_ID: &str = "nihongo-daemon-tray";

struct DaemonInner {
    config: DaemonConfig,
    snapshot: SrsScheduleSnapshot,
    runtime: DaemonRuntime,
}

struct AppState {
    data_dir: PathBuf,
    daemon: Arc<Mutex<DaemonInner>>,
    quitting: Arc<AtomicBool>,
}

#[derive(Debug, Clone, Serialize)]
struct DaemonStatusResponse {
    config: DaemonConfig,
    readiness: DaemonReadiness,
    autostart_enabled: bool,
    tts_cache_count: usize,
    tts_cache_bytes: u64,
    has_gemini_key: bool,
    gemini_key_source: Option<String>,
}

impl AppState {
    fn config_path(&self) -> PathBuf {
        self.data_dir.join("daemon-config.json")
    }
    fn snapshot_path(&self) -> PathBuf {
        self.data_dir.join("srs-state.json")
    }
    fn runtime_path(&self) -> PathBuf {
        self.data_dir.join("daemon-runtime.json")
    }
}

fn show_main_window(app: &AppHandle, open_due: bool) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        if open_due {
            let _ = app.emit("nihongo:open-due-reviews", ());
        }
    }
}

fn is_main_window_focused(app: &AppHandle) -> bool {
    if let Some(win) = app.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(false);
        let minimized = win.is_minimized().unwrap_or(false);
        let focused = win.is_focused().unwrap_or(false);
        return visible && !minimized && focused;
    }
    false
}

fn update_tray_tooltip(app: &AppHandle, readiness: &DaemonReadiness, config: &DaemonConfig) {
    let status = if !config.enabled {
        "Daemon paused".to_string()
    } else if readiness.snoozed {
        "Nudges snoozed".to_string()
    } else if readiness.consolidation_count >= 2 {
        format!(
            "{} missed ready to consolidate · {} queued",
            readiness.consolidation_count, readiness.due_now_count
        )
    } else if readiness.due_now_count > 0 {
        let backlog = if readiness.backlog_count > 0 {
            format!(" (+{} backlog)", readiness.backlog_count)
        } else {
            String::new()
        };
        format!(
            "{} ready{} · ~{}% recall{}",
            readiness.due_now_count,
            backlog,
            readiness.estimated_retention_pct,
            if readiness.optimal_now { " · Optimal now" } else { "" }
        )
    } else {
        format!("All caught up (~{}% recall)", readiness.estimated_retention_pct)
    };

    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_tooltip(Some(format!("日本語 Nihongo Path — {}", status)));
    }

    if let Some(win) = app.get_webview_window("main") {
        let badge = if config.enabled {
            taskbar_badge::render_due_badge(readiness.due_now_count, readiness.optimal_now)
        } else {
            None
        };
        let _ = win.set_overlay_icon(badge);
        let title = if readiness.due_now_count > 0 {
            format!("日本語 · Nihongo Path ({} due)", readiness.due_now_count)
        } else {
            "日本語 · Nihongo Path".to_string()
        };
        let _ = win.set_title(&title);
    }
}

#[cfg(target_os = "windows")]
fn register_windows_aumid(data_dir: &std::path::Path) {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegCreateKeyW, RegSetValueExW, HKEY, HKEY_CURRENT_USER, REG_SZ,
    };

    // Write embedded crisp PNG icon to AppData so Windows Toast notifications display our crimson 道 seal
    let icon_path = data_dir.join("toast-icon.png");
    if !icon_path.exists() {
        let _ = std::fs::create_dir_all(data_dir);
        let _ = std::fs::write(&icon_path, include_bytes!("../icons/128x128.png"));
    }

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    let subkey = to_wide(&format!("Software\\Classes\\AppUserModelId\\{}", APP_AUMID));
    let mut hkey: HKEY = std::ptr::null_mut();
    unsafe {
        if RegCreateKeyW(HKEY_CURRENT_USER, subkey.as_ptr(), &mut hkey) == 0 {
            let name_k = to_wide("DisplayName");
            let name_v = to_wide("Nihongo Path");
            RegSetValueExW(
                hkey,
                name_k.as_ptr(),
                0,
                REG_SZ,
                name_v.as_ptr() as *const u8,
                (name_v.len() * 2) as u32,
            );

            if let Some(icon_str) = icon_path.to_str() {
                let icon_k = to_wide("IconUri");
                let icon_v = to_wide(icon_str);
                RegSetValueExW(
                    hkey,
                    icon_k.as_ptr(),
                    0,
                    REG_SZ,
                    icon_v.as_ptr() as *const u8,
                    (icon_v.len() * 2) as u32,
                );
            }
            RegCloseKey(hkey);
        }
    }
}

#[cfg(target_os = "windows")]
fn send_silent_toast(app: AppHandle, title: String, body: String) {
    use tauri_winrt_notification::{Duration as ToastDuration, Toast};

    std::thread::spawn(move || {
        let app_for_click = app.clone();
        let res = Toast::new(APP_AUMID)
            .title(&title)
            .text1(&body)
            .sound(None) // Silent Windows Toast so our custom low-pitch sonorous chime shines cleanly!
            .duration(ToastDuration::Short)
            .on_activated(move |_| {
                show_main_window(&app_for_click, true);
                Ok(())
            })
            .show();

        if res.is_err() {
            let app_fallback = app.clone();
            let _ = Toast::new(Toast::POWERSHELL_APP_ID)
                .title(&title)
                .text1(&body)
                .sound(None)
                .duration(ToastDuration::Short)
                .on_activated(move |_| {
                    show_main_window(&app_fallback, true);
                    Ok(())
                })
                .show();
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn send_silent_toast(_app: AppHandle, _title: String, _body: String) {}

fn deliver_nudge(app: &AppHandle, config: &DaemonConfig, title: String, body: String) {
    if config.sound_enabled {
        play_chime_async(config.chime_preset, config.chime_volume);
    }
    if config.toast_enabled {
        send_silent_toast(app.clone(), title, body);
    }
    // Gentle taskbar highlight when app is sitting minimized in the taskbar (never steals focus)
    if let Some(win) = app.get_webview_window("main") {
        if win.is_visible().unwrap_or(false) && !win.is_focused().unwrap_or(false) {
            let _ = win.request_user_attention(Some(UserAttentionType::Informational));
        }
    }
}

fn build_status_response(app: &AppHandle, state: &AppState) -> DaemonStatusResponse {
    let guard = state.daemon.lock().unwrap();
    let readiness = evaluate_now(&guard.snapshot, &guard.config, &guard.runtime);
    let config = guard.config.clone();
    drop(guard);

    update_tray_tooltip(app, &readiness, &config);
    let autostart_enabled = app.autolaunch().is_enabled().unwrap_or(false);
    let stats = read_tts_cache_stats(&state.data_dir);

    DaemonStatusResponse {
        config,
        readiness,
        autostart_enabled,
        tts_cache_count: stats.count,
        tts_cache_bytes: stats.bytes,
        has_gemini_key: has_gemini_key(&state.data_dir),
        gemini_key_source: gemini_key_source(&state.data_dir),
    }
}

#[tauri::command]
fn get_daemon_status(app: AppHandle, state: State<'_, AppState>) -> DaemonStatusResponse {
    build_status_response(&app, &state)
}

#[tauri::command]
fn update_daemon_config(
    app: AppHandle,
    state: State<'_, AppState>,
    mut config: DaemonConfig,
) -> DaemonStatusResponse {
    config.chime_volume = config.chime_volume.clamp(0.05, 1.0);
    config.quiet_start_hour = config.quiet_start_hour.min(23);
    config.quiet_end_hour = config.quiet_end_hour.min(23);
    config.min_due_batch = config.min_due_batch.clamp(1, 50);
    config.max_session_due = config.max_session_due.clamp(5, 60);
    config.cooldown_minutes = config.cooldown_minutes.clamp(15, 360);

    {
        let mut guard = state.daemon.lock().unwrap();
        guard.config = config.clone();
        save_json_atomic(&state.config_path(), &guard.config);
    }
    build_status_response(&app, &state)
}

#[tauri::command]
fn sync_srs_schedule(
    app: AppHandle,
    state: State<'_, AppState>,
    snapshot: SrsScheduleSnapshot,
) -> DaemonStatusResponse {
    {
        let mut guard = state.daemon.lock().unwrap();
        if snapshot.total_reviews > guard.runtime.last_known_reviews {
            guard.runtime.last_known_reviews = snapshot.total_reviews;
            guard.runtime.consecutive_ignored = 0;
            save_json_atomic(&state.runtime_path(), &guard.runtime);
        }
        guard.snapshot = snapshot;
        save_json_atomic(&state.snapshot_path(), &guard.snapshot);
    }
    build_status_response(&app, &state)
}

#[tauri::command]
fn play_chime_preview(preset: ChimePreset, volume: f32) {
    play_chime_async(preset, volume);
}

#[tauri::command]
fn send_test_nudge(app: AppHandle, state: State<'_, AppState>) {
    let (config, title, body) = {
        let guard = state.daemon.lock().unwrap();
        let readiness = evaluate_now(&guard.snapshot, &guard.config, &guard.runtime);
        let (t, b) = if readiness.due_now_count > 0 || readiness.consolidation_count > 0 {
            format_nudge_copy(&readiness, &guard.snapshot)
        } else {
            (
                "日本語 · Optimal Study Window Preview".to_string(),
                "Your low-pitch sonorous chime & silent desktop nudge are active and ready.".to_string(),
            )
        };
        (guard.config.clone(), t, b)
    };
    deliver_nudge(&app, &config, title, body);
}

#[tauri::command]
fn snooze_nudges(app: AppHandle, state: State<'_, AppState>, minutes: i64) -> DaemonStatusResponse {
    let mins = minutes.clamp(5, 24 * 60);
    let until_ms = Local::now().timestamp_millis() + mins * 60_000;
    {
        let mut guard = state.daemon.lock().unwrap();
        guard.config.snooze_until_ms = Some(until_ms);
        save_json_atomic(&state.config_path(), &guard.config);
    }
    build_status_response(&app, &state)
}

#[tauri::command]
fn pause_nudges_today(app: AppHandle, state: State<'_, AppState>) -> DaemonStatusResponse {
    {
        let mut guard = state.daemon.lock().unwrap();
        guard.config.muted_date = Some(local_today_str());
        save_json_atomic(&state.config_path(), &guard.config);
    }
    build_status_response(&app, &state)
}

#[tauri::command]
fn clear_snooze_and_mute(app: AppHandle, state: State<'_, AppState>) -> DaemonStatusResponse {
    {
        let mut guard = state.daemon.lock().unwrap();
        guard.config.snooze_until_ms = None;
        guard.config.muted_date = None;
        guard.runtime.consecutive_ignored = 0;
        save_json_atomic(&state.config_path(), &guard.config);
        save_json_atomic(&state.runtime_path(), &guard.runtime);
    }
    build_status_response(&app, &state)
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let manager = app.autolaunch();
    if enabled {
        manager.enable().map_err(|e| e.to_string())?;
    } else {
        manager.disable().map_err(|e| e.to_string())?;
    }
    Ok(manager.is_enabled().unwrap_or(enabled))
}

#[tauri::command]
async fn get_tts_audio(
    state: State<'_, AppState>,
    text: String,
    api_url: String,
    offline_only: bool,
) -> Result<Option<DesktopTtsResult>, String> {
    Ok(get_or_fetch_tts(&state.data_dir, &text, &api_url, offline_only).await)
}

#[tauri::command]
fn get_tts_cache_stats(state: State<'_, AppState>) -> TtsCacheStats {
    read_tts_cache_stats(&state.data_dir)
}

#[tauri::command]
fn clear_tts_cache(state: State<'_, AppState>) -> Result<(), String> {
    tts_ai::clear_tts_cache(&state.data_dir)
}

#[tauri::command]
fn save_local_gemini_key(state: State<'_, AppState>, api_key: String) -> Result<bool, String> {
    save_gemini_key(&state.data_dir, &api_key)
}

#[tauri::command]
async fn desktop_ai_chat(
    state: State<'_, AppState>,
    request: DesktopAiChatRequest,
) -> Result<String, String> {
    run_desktop_ai_chat(&state.data_dir, request).await
}

#[tauri::command]
async fn test_gemini_connection(
    state: State<'_, AppState>,
    model: String,
) -> Result<GeminiTestResult, String> {
    Ok(check_gemini_connection(&state.data_dir, &model).await)
}

fn spawn_background_daemon(app: AppHandle, data_dir: PathBuf, daemon: Arc<Mutex<DaemonInner>>) {
    tauri::async_runtime::spawn(async move {
        // Initial short grace delay so app startup finishes smoothly before first check
        tokio::time::sleep(Duration::from_secs(20)).await;
        let mut ticker = tokio::time::interval(Duration::from_secs(45));

        loop {
            ticker.tick().await;
            let focused = is_main_window_focused(&app);
            let now_ms = Local::now().timestamp_millis();

            let action: Option<(DaemonConfig, String, String)> = {
                let mut guard = daemon.lock().unwrap();
                let readiness = evaluate_now(&guard.snapshot, &guard.config, &guard.runtime);
                update_tray_tooltip(&app, &readiness, &guard.config);

                if should_fire_nudge(&readiness, &guard.config, &guard.runtime, now_ms, focused) {
                    let (title, body) = format_nudge_copy(&readiness, &guard.snapshot);
                    guard.runtime.last_nudge_at_ms = Some(now_ms);
                    guard.runtime.consecutive_ignored = guard.runtime.consecutive_ignored.saturating_add(1);
                    save_json_atomic(&data_dir.join("daemon-runtime.json"), &guard.runtime);
                    Some((guard.config.clone(), title, body))
                } else {
                    None
                }
            };

            if let Some((config, title, body)) = action {
                deliver_nudge(&app, &config, title, body);
                let _ = app.emit("nihongo:daemon-updated", ());
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let start_minimized = std::env::args().any(|a| a == "--minimized");

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app, false);
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--minimized"]),
        ))
        .setup(move |app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("nihongo-path"));
            let _ = std::fs::create_dir_all(&data_dir);

            #[cfg(target_os = "windows")]
            register_windows_aumid(&data_dir);

            let config: DaemonConfig = load_json_or_default(&data_dir.join("daemon-config.json"));
            let snapshot: SrsScheduleSnapshot = load_json_or_default(&data_dir.join("srs-state.json"));
            let runtime: DaemonRuntime = load_json_or_default(&data_dir.join("daemon-runtime.json"));

            let initial_readiness = evaluate_now(&snapshot, &config, &runtime);
            let daemon = Arc::new(Mutex::new(DaemonInner { config: config.clone(), snapshot, runtime }));
            let quitting = Arc::new(AtomicBool::new(false));

            app.manage(AppState {
                data_dir: data_dir.clone(),
                daemon: daemon.clone(),
                quitting: quitting.clone(),
            });

            // Build persistent System Tray for the always-on SRS daemon
            let open_item = MenuItem::with_id(app, "open", "Open Nihongo Path", true, None::<&str>)?;
            let due_item = MenuItem::with_id(app, "due", "Start Due Reviews Now", true, None::<&str>)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let chime_item = MenuItem::with_id(app, "chime", "Play Sonorous Chime", true, None::<&str>)?;
            let snooze_item = MenuItem::with_id(app, "snooze_60", "Snooze Nudges (1 hour)", true, None::<&str>)?;
            let pause_item = MenuItem::with_id(app, "pause_today", "Pause Nudges Today", true, None::<&str>)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit Completely", true, None::<&str>)?;

            let tray_menu = Menu::with_items(
                app,
                &[&open_item, &due_item, &sep1, &chime_item, &snooze_item, &pause_item, &sep2, &quit_item],
            )?;

            let tray_icon = Image::from_bytes(include_bytes!("../icons/32x32.png"))
                .unwrap_or_else(|_| app.default_window_icon().unwrap().clone());

            let daemon_for_menu = daemon.clone();
            let data_for_menu = data_dir.clone();
            let quit_for_menu = quitting.clone();

            TrayIconBuilder::with_id(TRAY_ID)
                .icon(tray_icon)
                .tooltip("日本語 Nihongo Path — Always-On SRS Daemon")
                .menu(&tray_menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle(), false);
                    }
                })
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "open" => show_main_window(app, false),
                    "due" => show_main_window(app, true),
                    "chime" => {
                        let (preset, vol) = {
                            let g = daemon_for_menu.lock().unwrap();
                            (g.config.chime_preset, g.config.chime_volume)
                        };
                        play_chime_async(preset, vol);
                    }
                    "snooze_60" => {
                        let mut g = daemon_for_menu.lock().unwrap();
                        g.config.snooze_until_ms = Some(Local::now().timestamp_millis() + 60 * 60_000);
                        save_json_atomic(&data_for_menu.join("daemon-config.json"), &g.config);
                        let r = evaluate_now(&g.snapshot, &g.config, &g.runtime);
                        update_tray_tooltip(app, &r, &g.config);
                        let _ = app.emit("nihongo:daemon-updated", ());
                    }
                    "pause_today" => {
                        let mut g = daemon_for_menu.lock().unwrap();
                        g.config.muted_date = Some(local_today_str());
                        save_json_atomic(&data_for_menu.join("daemon-config.json"), &g.config);
                        let r = evaluate_now(&g.snapshot, &g.config, &g.runtime);
                        update_tray_tooltip(app, &r, &g.config);
                        let _ = app.emit("nihongo:daemon-updated", ());
                    }
                    "quit" => {
                        quit_for_menu.store(true, Ordering::SeqCst);
                        app.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;

            update_tray_tooltip(app.handle(), &initial_readiness, &config);

            // When started with --minimized at Windows login: keep minimized in Taskbar if keep_in_taskbar is on, else stay hidden in System Tray
            if start_minimized {
                if config.keep_in_taskbar {
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = win.show();
                        let _ = win.minimize();
                    }
                }
            } else {
                show_main_window(app.handle(), false);
            }

            spawn_background_daemon(app.handle().clone(), data_dir, daemon);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                let (stay_alive, keep_in_taskbar) = if state.quitting.load(Ordering::SeqCst) {
                    (false, false)
                } else {
                    state
                        .daemon
                        .lock()
                        .map(|g| (g.config.minimize_to_tray, g.config.keep_in_taskbar))
                        .unwrap_or((true, true))
                };
                if stay_alive {
                    api.prevent_close();
                    if keep_in_taskbar {
                        let _ = window.minimize();
                    } else {
                        let _ = window.hide();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_daemon_status,
            update_daemon_config,
            sync_srs_schedule,
            play_chime_preview,
            send_test_nudge,
            snooze_nudges,
            pause_nudges_today,
            clear_snooze_and_mute,
            set_autostart,
            get_tts_audio,
            get_tts_cache_stats,
            clear_tts_cache,
            save_local_gemini_key,
            desktop_ai_chat,
            test_gemini_connection,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Nihongo Path desktop application");
}
