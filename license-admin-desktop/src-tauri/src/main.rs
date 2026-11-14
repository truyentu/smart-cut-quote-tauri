use base64::{engine::general_purpose, Engine as _};
use reqwest::header::{HeaderMap, HeaderValue, CONTENT_TYPE};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{fs, path::PathBuf};

const DEFAULT_SERVER_URL: &str = "https://smartcut-license.truyentungoc.workers.dev";

#[derive(Debug, Deserialize, Serialize)]
struct StoredConfig {
    server_url: String,
    protected_admin_secret: Option<String>,
}

#[derive(Debug, Serialize)]
struct PublicConfig {
    server_url: String,
    has_secret: bool,
}

#[derive(Debug, Deserialize)]
struct SaveConfigInput {
    server_url: String,
    admin_secret: Option<String>,
}

#[derive(Debug, Deserialize, Serialize)]
struct CreateLicenseInput {
    email: String,
    name: Option<String>,
    plan: String,
    days: u32,
    max_machines: u32,
    notes: Option<String>,
}

fn config_path() -> Result<PathBuf, String> {
    let base = dirs::config_dir().ok_or_else(|| "Không tìm thấy thư mục cấu hình Windows".to_string())?;
    Ok(base.join("SmartCutLicenseAdmin").join("config.json"))
}

fn normalize_server_url(url: &str) -> String {
    let trimmed = url.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        DEFAULT_SERVER_URL.to_string()
    } else {
        trimmed.to_string()
    }
}

fn read_config() -> Result<StoredConfig, String> {
    let path = config_path()?;
    if !path.exists() {
        return Ok(StoredConfig {
            server_url: DEFAULT_SERVER_URL.to_string(),
            protected_admin_secret: None,
        });
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("Không đọc được config: {e}"))?;
    serde_json::from_str(&raw).map_err(|e| format!("Config không hợp lệ: {e}"))
}

fn write_config(config: &StoredConfig) -> Result<(), String> {
    let path = config_path()?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Không tạo được thư mục config: {e}"))?;
    }
    let raw = serde_json::to_string_pretty(config).map_err(|e| format!("Không serialize được config: {e}"))?;
    fs::write(path, raw).map_err(|e| format!("Không ghi được config: {e}"))
}

fn read_secret(config: &StoredConfig) -> Result<String, String> {
    let protected = config
        .protected_admin_secret
        .as_ref()
        .ok_or_else(|| "Chưa cấu hình ADMIN_SECRET".to_string())?;
    let bytes = general_purpose::STANDARD
        .decode(protected)
        .map_err(|e| format!("Secret trong config không hợp lệ: {e}"))?;
    let plain = protected_store::unprotect(&bytes)?;
    String::from_utf8(plain).map_err(|_| "ADMIN_SECRET không phải UTF-8 hợp lệ".to_string())
}

fn headers(secret: &str) -> Result<HeaderMap, String> {
    let mut headers = HeaderMap::new();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    headers.insert(
        "x-admin-secret",
        HeaderValue::from_str(secret).map_err(|_| "ADMIN_SECRET chứa ký tự header không hợp lệ".to_string())?,
    );
    Ok(headers)
}

async fn parse_response(res: reqwest::Response) -> Result<Value, String> {
    let status = res.status();
    let text = res.text().await.map_err(|e| format!("Không đọc được response: {e}"))?;
    let value = if text.trim().is_empty() {
        Value::Null
    } else {
        serde_json::from_str::<Value>(&text).unwrap_or_else(|_| Value::String(text.clone()))
    };
    if !status.is_success() {
        let detail = value
            .get("error")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(|| format!("HTTP {status}: {value}"));
        return Err(detail);
    }
    Ok(value)
}

#[tauri::command]
fn admin_get_config() -> Result<PublicConfig, String> {
    let config = read_config()?;
    Ok(PublicConfig {
        server_url: config.server_url,
        has_secret: config.protected_admin_secret.is_some(),
    })
}

#[tauri::command]
fn admin_save_config(input: SaveConfigInput) -> Result<PublicConfig, String> {
    let mut config = read_config()?;
    config.server_url = normalize_server_url(&input.server_url);
    if let Some(secret) = input.admin_secret {
        let secret = secret.trim();
        if !secret.is_empty() {
            let protected = protected_store::protect(secret.as_bytes())?;
            config.protected_admin_secret = Some(general_purpose::STANDARD.encode(protected));
        }
    }
    write_config(&config)?;
    Ok(PublicConfig {
        server_url: config.server_url,
        has_secret: config.protected_admin_secret.is_some(),
    })
}

#[tauri::command]
async fn admin_health() -> Result<Value, String> {
    let config = read_config()?;
    let client = reqwest::Client::new();
    let res = client
        .get(format!("{}/health", normalize_server_url(&config.server_url)))
        .send()
        .await
        .map_err(|e| format!("Không kết nối được license server: {e}"))?;
    parse_response(res).await
}

#[tauri::command]
async fn admin_list_licenses() -> Result<Value, String> {
    let config = read_config()?;
    let secret = read_secret(&config)?;
    let client = reqwest::Client::new();
    let res = client
        .get(format!("{}/admin/licenses", normalize_server_url(&config.server_url)))
        .headers(headers(&secret)?)
        .send()
        .await
        .map_err(|e| format!("Không tải được license: {e}"))?;
    parse_response(res).await
}

#[tauri::command]
async fn admin_create_license(input: CreateLicenseInput) -> Result<Value, String> {
    let config = read_config()?;
    let secret = read_secret(&config)?;
    let client = reqwest::Client::new();
    let res = client
        .post(format!("{}/admin/licenses", normalize_server_url(&config.server_url)))
        .headers(headers(&secret)?)
        .json(&input)
        .send()
        .await
        .map_err(|e| format!("Không tạo được license: {e}"))?;
    parse_response(res).await
}

#[tauri::command]
async fn admin_revoke_license(key: String) -> Result<Value, String> {
    let config = read_config()?;
    let secret = read_secret(&config)?;
    let key = key.trim();
    if key.is_empty() {
        return Err("Thiếu license key".to_string());
    }
    let client = reqwest::Client::new();
    let res = client
        .post(format!(
            "{}/admin/licenses/{}/revoke",
            normalize_server_url(&config.server_url),
            key
        ))
        .headers(headers(&secret)?)
        .send()
        .await
        .map_err(|e| format!("Không revoke được license: {e}"))?;
    parse_response(res).await
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            admin_get_config,
            admin_save_config,
            admin_health,
            admin_list_licenses,
            admin_create_license,
            admin_revoke_license
        ])
        .run(tauri::generate_context!())
        .expect("error while running SmartCut License Admin");
}

mod protected_store {
    #[cfg(windows)]
    mod imp {
        use std::ptr;
        use windows_sys::Win32::Foundation::LocalFree;
        use windows_sys::Win32::Security::Cryptography::{
            CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        };

        fn blob_from_bytes(bytes: &[u8]) -> CRYPT_INTEGER_BLOB {
            CRYPT_INTEGER_BLOB {
                cbData: bytes.len() as u32,
                pbData: bytes.as_ptr() as *mut u8,
            }
        }

        pub fn protect(bytes: &[u8]) -> Result<Vec<u8>, String> {
            let mut input = blob_from_bytes(bytes);
            let mut output = CRYPT_INTEGER_BLOB {
                cbData: 0,
                pbData: ptr::null_mut(),
            };
            let ok = unsafe {
                CryptProtectData(
                    &mut input,
                    ptr::null(),
                    ptr::null_mut(),
                    ptr::null_mut(),
                    ptr::null_mut(),
                    CRYPTPROTECT_UI_FORBIDDEN,
                    &mut output,
                )
            };
            if ok == 0 {
                return Err("DPAPI protect failed".to_string());
            }
            let protected = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
            unsafe {
                LocalFree(output.pbData as _);
            }
            Ok(protected)
        }

        pub fn unprotect(bytes: &[u8]) -> Result<Vec<u8>, String> {
            let mut input = blob_from_bytes(bytes);
            let mut output = CRYPT_INTEGER_BLOB {
                cbData: 0,
                pbData: ptr::null_mut(),
            };
            let ok = unsafe {
                CryptUnprotectData(
                    &mut input,
                    ptr::null_mut(),
                    ptr::null_mut(),
                    ptr::null_mut(),
                    ptr::null_mut(),
                    CRYPTPROTECT_UI_FORBIDDEN,
                    &mut output,
                )
            };
            if ok == 0 {
                return Err("DPAPI unprotect failed".to_string());
            }
            let plain = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
            unsafe {
                LocalFree(output.pbData as _);
            }
            Ok(plain)
        }
    }

    #[cfg(not(windows))]
    mod imp {
        pub fn protect(_bytes: &[u8]) -> Result<Vec<u8>, String> {
            Err("Protected secret storage is only implemented on Windows".to_string())
        }

        pub fn unprotect(_bytes: &[u8]) -> Result<Vec<u8>, String> {
            Err("Protected secret storage is only implemented on Windows".to_string())
        }
    }

    pub fn protect(bytes: &[u8]) -> Result<Vec<u8>, String> {
        imp::protect(bytes)
    }

    pub fn unprotect(bytes: &[u8]) -> Result<Vec<u8>, String> {
        imp::unprotect(bytes)
    }
}
