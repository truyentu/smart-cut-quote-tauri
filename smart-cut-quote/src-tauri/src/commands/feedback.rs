use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{fs, panic, path::PathBuf, time::Duration};

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct PendingRustCrash {
    pub message: String,
    pub location: Option<String>,
    pub timestamp: i64,
    pub os_info: String,
    pub app_version: String,
}

fn telemetry_dir() -> Option<PathBuf> {
    #[cfg(any(test, debug_assertions))]
    if let Ok(dir) = std::env::var("SCQ_TELEMETRY_DIR") {
        return Some(PathBuf::from(dir));
    }
    dirs::data_local_dir().map(|base| base.join("SmartCutQuote").join("telemetry"))
}

fn pending_crash_path() -> Option<PathBuf> {
    telemetry_dir().map(|dir| dir.join("pending_rust_crash.json"))
}

fn os_label() -> String {
    format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH)
}

/// Strip developer machine / user-profile directory prefixes (`HARD-05`) before writing
/// panic locations to disk so local usernames or absolute build paths are never persisted.
pub fn sanitize_panic_location_path(raw: &str) -> String {
    let normalized = raw.replace('\\', "/");
    for marker in ["smart-cut-quote/src-tauri/", "src-tauri/", "packages/"] {
        if let Some(idx) = normalized.find(marker) {
            return normalized[idx..].to_string();
        }
    }
    if let Some(idx) = normalized.find(".cargo/registry/src/") {
        let tail = &normalized[idx + ".cargo/registry/src/".len()..];
        if let Some(slash) = tail.find('/') {
            return format!("cargo:{}", &tail[slash + 1..]);
        }
        return format!("cargo:{tail}");
    }
    if let Some(idx) = normalized.find("/rustc/") {
        let tail = &normalized[idx + "/rustc/".len()..];
        if let Some(slash) = tail.find('/') {
            return format!("rustc:{}", &tail[slash + 1..]);
        }
    }
    if let Some(idx) = normalized.rfind("/src/") {
        return normalized[idx + 1..].to_string();
    }
    normalized
        .rsplit('/')
        .next()
        .unwrap_or("unknown")
        .to_string()
}

/// Install a process-wide Rust panic hook that writes crash diagnostics to disk
/// before termination so the next app startup can relay it silently.
pub fn install_panic_hook() {
    let previous = panic::take_hook();
    panic::set_hook(Box::new(move |info| {
        let message = if let Some(s) = info.payload().downcast_ref::<&str>() {
            (*s).to_string()
        } else if let Some(s) = info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "Rust panic (non-string payload)".to_string()
        };

        let location = info.location().map(|loc| {
            format!(
                "{}:{}:{}",
                sanitize_panic_location_path(loc.file()),
                loc.line(),
                loc.column()
            )
        });

        let report = PendingRustCrash {
            message,
            location,
            timestamp: chrono::Utc::now().timestamp(),
            os_info: os_label(),
            app_version: env!("CARGO_PKG_VERSION").to_string(),
        };

        if let Some(path) = pending_crash_path() {
            if let Some(parent) = path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if let Ok(json) = serde_json::to_string(&report) {
                let _ = fs::write(path, json);
            }
        }

        previous(info);
    }));
}

/// Read and remove any pending Rust panic crash recorded from a previous run.
#[tauri::command]
pub fn take_pending_rust_crash() -> Result<Option<PendingRustCrash>, String> {
    let Some(path) = pending_crash_path() else {
        return Ok(None);
    };
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("Failed to read crash file: {e}"))?;
    let _ = fs::remove_file(&path);
    match serde_json::from_str::<PendingRustCrash>(&raw) {
        Ok(report) => Ok(Some(report)),
        Err(_) => Ok(None),
    }
}

async fn post_json_to_server(endpoint: &str, payload: Value, timeout_secs: u64) -> Result<Value, String> {
    let base = crate::license::server_url().trim_end_matches('/');
    if base.is_empty() {
        return Err("Máy chủ phản hồi chưa được cấu hình cho bản build này".into());
    }
    let url = format!("{base}{endpoint}");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .connect_timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let response = client
        .post(&url)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Không kết nối được máy chủ phản hồi: {e}"))?;

    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|e| format!("Không đọc được phản hồi từ server: {e}"))?;

    let parsed = serde_json::from_str::<Value>(&text).unwrap_or_else(|_| Value::String(text.clone()));
    if !status.is_success() {
        let err_msg = parsed
            .get("error")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(|| format!("HTTP {status}"));
        return Err(err_msg);
    }
    Ok(parsed)
}

/// Submit user-initiated feedback / bug report / feature request to license-server.
#[tauri::command]
pub async fn submit_feedback_report(payload: Value) -> Result<Value, String> {
    post_json_to_server("/feedback", payload, 15).await
}

/// Submit automatic technical crash report silently to license-server.
#[tauri::command]
pub async fn submit_crash_report(payload: Value) -> Result<Value, String> {
    post_json_to_server("/crash", payload, 10).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn panic_location_strips_developer_machine_prefixes() {
        assert_eq!(
            sanitize_panic_location_path(
                r"C:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\smart-cut-quote\src-tauri\src\nesting_engine\multi_bin.rs"
            ),
            "smart-cut-quote/src-tauri/src/nesting_engine/multi_bin.rs"
        );
        assert_eq!(
            sanitize_panic_location_path(
                r"C:\Users\Developer\.cargo\registry\src\index.crates.io-6f17d22bba15001f\jagua-rs-2.0.0\src\collision.rs"
            ),
            "cargo:jagua-rs-2.0.0/src/collision.rs"
        );
        assert_eq!(
            sanitize_panic_location_path(r"/rustc/f6e511eec7342f59a25f7c0534f1dbea00d01b14/library/core/src/panicking.rs"),
            "rustc:library/core/src/panicking.rs"
        );
    }
}
