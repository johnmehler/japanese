use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopTtsResult {
    pub bytes: Vec<u8>,
    pub mime_type: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TtsCacheStats {
    pub count: usize,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopAiChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopAiChatRequest {
    pub model: String,
    pub system: String,
    pub messages: Vec<DesktopAiChatMessage>,
    pub temperature: f32,
    pub max_output_tokens: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GeminiTestResult {
    pub ok: bool,
    pub model: String,
    pub message: String,
}

fn cache_key_hex(text: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(text.as_bytes());
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{:02x}", b)).collect()
}

pub fn tts_cache_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("tts-cache")
}

pub fn gemini_key_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("gemini-api-key.txt")
}

pub fn resolve_gemini_api_key(app_data_dir: &Path) -> Option<(String, &'static str)> {
    if let Ok(raw) = fs::read_to_string(gemini_key_path(app_data_dir)) {
        let trimmed = raw.trim().to_string();
        if !trimmed.is_empty() {
            return Some((trimmed, "saved"));
        }
    }
    for var in ["GOOGLE_GENERATIVE_AI_API_KEY", "GEMINI_API_KEY"] {
        if let Ok(raw) = std::env::var(var) {
            let trimmed = raw.trim().to_string();
            if !trimmed.is_empty() {
                return Some((trimmed, "env"));
            }
        }
    }
    None
}

pub fn has_gemini_key(app_data_dir: &Path) -> bool {
    resolve_gemini_api_key(app_data_dir).is_some()
}

pub fn gemini_key_source(app_data_dir: &Path) -> Option<String> {
    resolve_gemini_api_key(app_data_dir).map(|(_, src)| src.to_string())
}

pub fn save_gemini_key(app_data_dir: &Path, key: &str) -> Result<bool, String> {
    let p = gemini_key_path(app_data_dir);
    let clean = key.trim();
    if clean.is_empty() {
        let _ = fs::remove_file(&p);
        return Ok(false);
    }
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&p, clean).map_err(|e| e.to_string())?;
    Ok(true)
}

pub fn read_tts_cache_stats(app_data_dir: &Path) -> TtsCacheStats {
    let dir = tts_cache_dir(app_data_dir);
    let mut count = 0_usize;
    let mut bytes = 0_u64;
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.extension().and_then(|s| s.to_str()) == Some("bin") {
                if let Ok(meta) = entry.metadata() {
                    count += 1;
                    bytes += meta.len();
                }
            }
        }
    }
    TtsCacheStats { count, bytes }
}

pub fn clear_tts_cache(app_data_dir: &Path) -> Result<(), String> {
    let dir = tts_cache_dir(app_data_dir);
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn percent_encode_query(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 3);
    for b in input.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*b as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

pub async fn get_or_fetch_tts(
    app_data_dir: &Path,
    text: &str,
    api_url: &str,
    offline_only: bool,
) -> Option<DesktopTtsResult> {
    let clean: String = text.trim().chars().take(160).collect();
    if clean.is_empty() {
        return None;
    }

    let dir = tts_cache_dir(app_data_dir);
    let hash = cache_key_hex(&clean);
    let data_path = dir.join(format!("{}.bin", hash));
    let mime_path = dir.join(format!("{}.mime", hash));

    // 1. Instant offline hit from persistent disk cache
    if let Ok(bytes) = fs::read(&data_path) {
        if bytes.len() > 150 {
            let mime = fs::read_to_string(&mime_path)
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "audio/mpeg".to_string());
            return Some(DesktopTtsResult {
                bytes,
                mime_type: mime,
                source: "disk-cache".to_string(),
            });
        }
    }

    if offline_only {
        return None;
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(7))
        .build()
        .ok()?;

    // 2. Fetch directly from Tokyo Japanese dictionary TTS (zero Vercel calls needed)
    let mut fetched: Option<(Vec<u8>, String, &'static str)> = None;
    let gurl = format!(
        "https://translate.google.com/translate_tts?ie=UTF-8&tl=ja&client=tw-ob&q={}",
        percent_encode_query(&clean)
    );
    if let Ok(resp) = client
        .get(&gurl)
        .header(
            reqwest::header::USER_AGENT,
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        )
        .header(reqwest::header::REFERER, "https://translate.google.com/")
        .send()
        .await
    {
        if resp.status().is_success() {
            let mime = resp
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|h| h.to_str().ok())
                .unwrap_or("audio/mpeg")
                .to_string();
            if let Ok(bytes) = resp.bytes().await {
                if bytes.len() > 200 {
                    fetched = Some((bytes.to_vec(), mime, "google-direct"));
                }
            }
        }
    }

    // 3. Optional fallback to API endpoint if direct TTS failed
    if fetched.is_none() && !api_url.trim().is_empty() {
        if let Ok(resp) = client.get(api_url).send().await {
            if resp.status().is_success() {
                let mime = resp
                    .headers()
                    .get(reqwest::header::CONTENT_TYPE)
                    .and_then(|h| h.to_str().ok())
                    .unwrap_or("audio/mpeg")
                    .to_string();
                if let Ok(bytes) = resp.bytes().await {
                    if bytes.len() > 200 {
                        fetched = Some((bytes.to_vec(), mime, "vercel"));
                    }
                }
            }
        }
    }

    let (bytes, mime_type, source) = fetched?;
    if fs::create_dir_all(&dir).is_ok() {
        let tmp = dir.join(format!("{}.bin.tmp", hash));
        if fs::write(&tmp, &bytes).is_ok() {
            let _ = fs::rename(&tmp, &data_path);
        }
        let _ = fs::write(&mime_path, &mime_type);
    }

    Some(DesktopTtsResult {
        bytes,
        mime_type,
        source: source.to_string(),
    })
}

pub const DEFAULT_GEMINI_MODEL: &str = "gemini-4-neon";

pub async fn run_desktop_ai_chat(
    app_data_dir: &Path,
    req: DesktopAiChatRequest,
) -> Result<String, String> {
    let (api_key, _) = resolve_gemini_api_key(app_data_dir).ok_or_else(|| {
        "No Gemini API key configured. Add your key in Desktop Settings (or set GOOGLE_GENERATIVE_AI_API_KEY / GEMINI_API_KEY)."
            .to_string()
    })?;

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;

    let raw_model = req.model.trim();
    let model = if raw_model.is_empty() || raw_model == "gemini-3.8-flash" {
        DEFAULT_GEMINI_MODEL
    } else {
        raw_model
    };
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent",
        model
    );

    let contents: Vec<serde_json::Value> = req
        .messages
        .iter()
        .map(|m| {
            let role = if m.role == "assistant" { "model" } else { "user" };
            serde_json::json!({ "role": role, "parts": [{ "text": m.content }] })
        })
        .collect();

    let is_gemini_4_or_helium = model.starts_with("gemini-4") || model.starts_with("gemini-helium");
    let gen_cfg = if is_gemini_4_or_helium {
        // Gemini 4 Neon shares thinking + output tokens (65,536 sync cap) and ignores temperature.
        // Omit low maxOutputTokens caps & temperature per Gemini 4 migration docs; control latency via thinkingLevel.
        serde_json::json!({
            "thinkingConfig": { "thinkingLevel": "LOW" }
        })
    } else {
        let mut cfg = serde_json::json!({
            "temperature": req.temperature,
            "maxOutputTokens": req.max_output_tokens
        });
        if model.starts_with("gemini-3") {
            cfg["thinkingConfig"] = serde_json::json!({ "thinkingLevel": "LOW" });
        }
        cfg
    };

    let mut payload = serde_json::json!({
        "contents": contents,
        "generationConfig": gen_cfg
    });
    if !req.system.trim().is_empty() {
        payload["systemInstruction"] = serde_json::json!({
            "parts": [{ "text": req.system }]
        });
    }

    let resp = client
        .post(&url)
        .header("x-goog-api-key", api_key)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Gemini request failed: {}", e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let err_txt = resp.text().await.unwrap_or_default();
        return Err(format!(
            "Gemini API error ({}): {}",
            status,
            err_txt.chars().take(240).collect::<String>()
        ));
    }

    let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let parts = json["candidates"][0]["content"]["parts"].as_array();
    let text = parts
        .map(|arr| {
            arr.iter()
                .filter(|p| p["thought"].as_bool() != Some(true))
                .filter_map(|p| p["text"].as_str())
                .collect::<Vec<_>>()
                .join("")
        })
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "Gemini returned an empty response.".to_string())?;
    Ok(text)
}

pub async fn check_gemini_connection(app_data_dir: &Path, model: &str) -> GeminiTestResult {
    let raw_model = model.trim();
    let clean_model = if raw_model.is_empty() || raw_model == "gemini-3.8-flash" {
        DEFAULT_GEMINI_MODEL.to_string()
    } else {
        raw_model.to_string()
    };
    let req = DesktopAiChatRequest {
        model: clean_model.clone(),
        system: "Respond with OK.".to_string(),
        messages: vec![DesktopAiChatMessage {
            role: "user".to_string(),
            content: "Ping".to_string(),
        }],
        temperature: 0.0,
        max_output_tokens: 2048,
    };
    match run_desktop_ai_chat(app_data_dir, req).await {
        Ok(_) => GeminiTestResult {
            ok: true,
            model: clean_model.clone(),
            message: format!("Connected directly to {} with your Gemini API key.", clean_model),
        },
        Err(e) => GeminiTestResult {
            ok: false,
            model: clean_model,
            message: e,
        },
    }
}
