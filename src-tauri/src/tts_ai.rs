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
    pub provider: String, // "ollama" | "gemini"
    pub endpoint: String,
    pub model: String,
    pub system: String,
    pub messages: Vec<DesktopAiChatMessage>,
    pub temperature: f32,
    pub max_output_tokens: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OllamaTestResult {
    pub ok: bool,
    pub models: Vec<String>,
    pub error: Option<String>,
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

pub fn has_gemini_key(app_data_dir: &Path) -> bool {
    fs::read_to_string(gemini_key_path(app_data_dir))
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false)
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

    // 2. Try Vercel /api/tts first
    let mut fetched: Option<(Vec<u8>, String, &'static str)> = None;
    if !api_url.trim().is_empty() {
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

    // 3. Fallback directly to Tokyo Japanese dictionary TTS (works even if Vercel is down/unconfigured)
    if fetched.is_none() {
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

pub async fn run_desktop_ai_chat(
    app_data_dir: &Path,
    req: DesktopAiChatRequest,
) -> Result<String, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())?;

    if req.provider == "ollama" {
        let base = req.endpoint.trim().trim_end_matches('/');
        let mut msgs: Vec<serde_json::Value> = Vec::new();
        if !req.system.trim().is_empty() {
            msgs.push(serde_json::json!({ "role": "system", "content": req.system }));
        }
        for m in &req.messages {
            msgs.push(serde_json::json!({ "role": m.role, "content": m.content }));
        }

        // OpenAI-compatible endpoint supported by Ollama, LM Studio, llama.cpp server, etc.
        let url = format!("{}/v1/chat/completions", base);
        let body = serde_json::json!({
            "model": req.model,
            "messages": msgs,
            "temperature": req.temperature,
            "max_tokens": req.max_output_tokens,
            "stream": false
        });
        let resp = client
            .post(&url)
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Local AI unreachable at {}: {}", base, e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let err_txt = resp.text().await.unwrap_or_default();
            return Err(format!("Local AI error ({}): {}", status, err_txt.chars().take(200).collect::<String>()));
        }

        let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
        let text = json["choices"][0]["message"]["content"]
            .as_str()
            .map(|s| s.to_string())
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| "Local AI returned an empty response.".to_string())?;
        return Ok(text);
    }

    if req.provider == "gemini" {
        let api_key = fs::read_to_string(gemini_key_path(app_data_dir))
            .map(|s| s.trim().to_string())
            .unwrap_or_default();
        if api_key.is_empty() {
            return Err("No local Gemini API key saved. Add one in Desktop Settings.".to_string());
        }

        let model = if req.model.trim().is_empty() {
            "gemini-3.8-flash"
        } else {
            req.model.trim()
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

        let mut payload = serde_json::json!({
            "contents": contents,
            "generationConfig": {
                "temperature": req.temperature,
                "maxOutputTokens": req.max_output_tokens
            }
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
            return Err(format!("Gemini API error ({}): {}", status, err_txt.chars().take(200).collect::<String>()));
        }

        let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
        let parts = json["candidates"][0]["content"]["parts"].as_array();
        let text = parts
            .map(|arr| {
                arr.iter()
                    .filter_map(|p| p["text"].as_str())
                    .collect::<Vec<_>>()
                    .join("")
            })
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| "Gemini returned an empty response.".to_string())?;
        return Ok(text);
    }

    Err(format!("Unsupported provider: {}", req.provider))
}

pub async fn check_ollama_connection(endpoint: &str) -> OllamaTestResult {
    let base = endpoint.trim().trim_end_matches('/');
    let client = match reqwest::Client::builder().timeout(Duration::from_secs(4)).build() {
        Ok(c) => c,
        Err(e) => return OllamaTestResult { ok: false, models: vec![], error: Some(e.to_string()) },
    };

    // Try Ollama native /api/tags first
    if let Ok(resp) = client.get(format!("{}/api/tags", base)).send().await {
        if resp.status().is_success() {
            if let Ok(json) = resp.json::<serde_json::Value>().await {
                let models = json["models"]
                    .as_array()
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|m| m["name"].as_str().map(|s| s.to_string()))
                            .collect()
                    })
                    .unwrap_or_default();
                return OllamaTestResult { ok: true, models, error: None };
            }
        }
    }

    // Fallback to OpenAI-compatible /v1/models (LM Studio, llama.cpp, etc.)
    match client.get(format!("{}/v1/models", base)).send().await {
        Ok(resp) if resp.status().is_success() => {
            let models = resp
                .json::<serde_json::Value>()
                .await
                .ok()
                .and_then(|j| {
                    j["data"].as_array().map(|arr| {
                        arr.iter()
                            .filter_map(|m| m["id"].as_str().map(|s| s.to_string()))
                            .collect()
                    })
                })
                .unwrap_or_default();
            OllamaTestResult { ok: true, models, error: None }
        }
        Ok(resp) => OllamaTestResult {
            ok: false,
            models: vec![],
            error: Some(format!("HTTP {} from {}", resp.status(), base)),
        },
        Err(e) => OllamaTestResult {
            ok: false,
            models: vec![],
            error: Some(format!("Could not reach {}: {}", base, e)),
        },
    }
}
