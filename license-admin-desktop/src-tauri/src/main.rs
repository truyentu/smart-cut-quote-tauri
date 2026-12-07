use base64::{engine::general_purpose, Engine as _};
use reqwest::header::{HeaderMap, HeaderValue, CONTENT_TYPE};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{fs, path::PathBuf, time::Duration};

const DEFAULT_SERVER_URL: &str = "https://smartcut-license.truyentungoc.workers.dev";
const HTTP_TIMEOUT_SECONDS: u64 = 15;
const HTTP_CONNECT_TIMEOUT_SECONDS: u64 = 10;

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

#[derive(Debug, Deserialize, Serialize)]
struct UpdateLicenseInput {
    key: String,
    plan: Option<String>,
    days: Option<u32>,
    max_machines: Option<u32>,
    revoked: Option<bool>,
    notes: Option<String>,
}

fn config_path() -> Result<PathBuf, String> {
    let base = dirs::config_dir().ok_or_else(|| "Không tìm thấy thư mục cấu hình Windows".to_string())?;
    Ok(base.join("SmartCutLicenseAdmin").join("config.json"))
}

/// Validate that `server_url` uses HTTPS (or loopback HTTP for local development only),
/// carries no embedded credentials/query/fragment, and return `(normalized_base_url, canonical_origin)`.
fn validate_and_normalize_server_url(url: &str) -> Result<(String, String), String> {
    let candidate = if url.trim().is_empty() {
        DEFAULT_SERVER_URL
    } else {
        url.trim()
    };

    let parsed = reqwest::Url::parse(candidate)
        .map_err(|_| "URL máy chủ license không hợp lệ".to_string())?;

    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("URL máy chủ không được chứa thông tin đăng nhập nhúng".to_string());
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("URL máy chủ không được chứa query hoặc fragment".to_string());
    }

    let scheme = parsed.scheme();
    let host = parsed
        .host_str()
        .ok_or_else(|| "URL máy chủ thiếu tên miền/host".to_string())?
        .to_ascii_lowercase();

    let is_loopback = matches!(host.as_str(), "127.0.0.1" | "localhost" | "::1" | "[::1]");
    match scheme {
        "https" => {}
        "http" if is_loopback => {}
        _ => {
            return Err(
                "Bắt buộc sử dụng giao thức https:// cho máy chủ từ xa (chỉ cho phép http:// trên localhost/127.0.0.1)"
                    .to_string(),
            )
        }
    }

    let port = parsed
        .port_or_known_default()
        .ok_or_else(|| "Không xác định được cổng kết nối của URL".to_string())?;
    let origin = format!("{scheme}://{host}:{port}");
    let normalized = parsed.as_str().trim_end_matches('/').to_string();
    Ok((normalized, origin))
}

/// RFC 3986 percent-encoding for URL path segments, preventing path traversal (`..`, `/`).
fn encode_uri_component(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." || trimmed.contains('\0') {
        return Err("Tham số định danh không hợp lệ".to_string());
    }
    Ok(percent_encode_bytes(trimmed))
}

/// RFC 3986 percent-encoding for query parameter values (allows free-text search including `.` / `..`).
fn encode_query_value(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.contains('\0') {
        return Err("Tham số tìm kiếm không hợp lệ".to_string());
    }
    Ok(percent_encode_bytes(trimmed))
}

fn percent_encode_bytes(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", byte));
            }
        }
    }
    out
}

/// Strict allowlist validator for opening external Zalo chat URLs from Desktop Admin.
/// Accepts ONLY `https://zalo.me/<9..15 ASCII digits>` to eliminate shell/scheme injection.
fn validate_zalo_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let digits = trimmed
        .strip_prefix("https://zalo.me/")
        .ok_or_else(|| "Chỉ cho phép mở đường dẫn https://zalo.me/<SĐT> hợp lệ".to_string())?;
    if digits.len() < 9 || digits.len() > 15 || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return Err("Số điện thoại Zalo không hợp lệ".to_string());
    }
    Ok(format!("https://zalo.me/{digits}"))
}

fn apply_config_update(mut current: StoredConfig, input: SaveConfigInput) -> Result<StoredConfig, String> {
    let (new_url, new_origin) = validate_and_normalize_server_url(&input.server_url)?;
    let old_origin = validate_and_normalize_server_url(&current.server_url)
        .map(|(_, orig)| orig)
        .unwrap_or_default();

    // Prevent leaking stored ADMIN_SECRET to a different server host/origin!
    if old_origin != new_origin {
        current.protected_admin_secret = None;
    }
    current.server_url = new_url;

    if let Some(secret) = input.admin_secret {
        let secret = secret.trim();
        if !secret.is_empty() {
            let protected = protected_store::protect(secret.as_bytes())?;
            current.protected_admin_secret = Some(general_purpose::STANDARD.encode(protected));
        }
    }

    Ok(current)
}

fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(HTTP_TIMEOUT_SECONDS))
        .connect_timeout(Duration::from_secs(HTTP_CONNECT_TIMEOUT_SECONDS))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| format!("Không khởi tạo được HTTP client: {e}"))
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
        .ok_or_else(|| "Chưa cấu hình ADMIN_SECRET (hoặc vừa đổi máy chủ nên cần nhập lại secret)".to_string())?;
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
    let (base_url, _) = validate_and_normalize_server_url(&config.server_url)
        .unwrap_or_else(|_| (DEFAULT_SERVER_URL.to_string(), String::new()));
    Ok(PublicConfig {
        server_url: base_url,
        has_secret: config.protected_admin_secret.is_some(),
    })
}

#[tauri::command]
fn admin_save_config(input: SaveConfigInput) -> Result<PublicConfig, String> {
    let current = read_config()?;
    let updated = apply_config_update(current, input)?;
    write_config(&updated)?;
    Ok(PublicConfig {
        server_url: updated.server_url,
        has_secret: updated.protected_admin_secret.is_some(),
    })
}

#[tauri::command]
async fn admin_health() -> Result<Value, String> {
    let config = read_config()?;
    let (base_url, _) = validate_and_normalize_server_url(&config.server_url)?;
    let client = build_http_client()?;
    let res = client
        .get(format!("{base_url}/health"))
        .send()
        .await
        .map_err(|e| format!("Không kết nối được license server: {e}"))?;
    parse_response(res).await
}

#[tauri::command]
async fn admin_list_licenses() -> Result<Value, String> {
    let config = read_config()?;
    let (base_url, _) = validate_and_normalize_server_url(&config.server_url)?;
    let secret = read_secret(&config)?;
    let client = build_http_client()?;
    let res = client
        .get(format!("{base_url}/admin/licenses"))
        .headers(headers(&secret)?)
        .send()
        .await
        .map_err(|e| format!("Không tải được license: {e}"))?;
    parse_response(res).await
}

#[tauri::command]
async fn admin_create_license(input: CreateLicenseInput) -> Result<Value, String> {
    let config = read_config()?;
    let (base_url, _) = validate_and_normalize_server_url(&config.server_url)?;
    let secret = read_secret(&config)?;
    let client = build_http_client()?;
    let res = client
        .post(format!("{base_url}/admin/licenses"))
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
    let (base_url, _) = validate_and_normalize_server_url(&config.server_url)?;
    let secret = read_secret(&config)?;
    let encoded_key = encode_uri_component(&key)?;
    let client = build_http_client()?;
    let res = client
        .post(format!("{base_url}/admin/licenses/{encoded_key}/revoke"))
        .headers(headers(&secret)?)
        .send()
        .await
        .map_err(|e| format!("Không revoke được license: {e}"))?;
    parse_response(res).await
}

fn build_update_license_body(input: &UpdateLicenseInput) -> Value {
    let mut body = serde_json::Map::new();
    if let Some(plan) = input.plan.as_deref().map(str::trim).filter(|p| !p.is_empty()) {
        body.insert("plan".to_string(), Value::String(plan.to_string()));
    }
    if let Some(days) = input.days {
        body.insert("days".to_string(), Value::Number(days.into()));
    }
    if let Some(max_machines) = input.max_machines {
        body.insert("max_machines".to_string(), Value::Number(max_machines.into()));
    }
    if let Some(revoked) = input.revoked {
        body.insert("revoked".to_string(), Value::Bool(revoked));
    }
    if let Some(notes) = &input.notes {
        body.insert("notes".to_string(), Value::String(notes.clone()));
    }
    Value::Object(body)
}

#[tauri::command]
async fn admin_update_license(input: UpdateLicenseInput) -> Result<Value, String> {
    let config = read_config()?;
    let (base_url, _) = validate_and_normalize_server_url(&config.server_url)?;
    let secret = read_secret(&config)?;
    let encoded_key = encode_uri_component(&input.key)?;
    let payload = build_update_license_body(&input);
    let client = build_http_client()?;
    let res = client
        .patch(format!("{base_url}/admin/licenses/{encoded_key}"))
        .headers(headers(&secret)?)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Không cập nhật được license: {e}"))?;
    parse_response(res).await
}

#[derive(Debug, Deserialize, Serialize)]
struct UpdateFeedbackInput {
    id: String,
    status: Option<String>,
    admin_note: Option<String>,
}

#[derive(Debug, Deserialize, Serialize)]
struct UpdateSaasLeadInput {
    user_id: String,
    lead_status: Option<String>,
    sales_notes: Option<String>,
}

#[tauri::command]
async fn admin_list_saas_leads(filter: Option<String>, q: Option<String>) -> Result<Value, String> {
    let config = read_config()?;
    let (base_url, _) = validate_and_normalize_server_url(&config.server_url)?;
    let secret = read_secret(&config)?;
    let mut url = format!("{base_url}/admin/saas-leads");
    let mut params: Vec<String> = Vec::new();
    if let Some(f) = filter.filter(|v| !v.trim().is_empty() && v != "all") {
        params.push(format!("filter={}", encode_query_value(&f)?));
    }
    if let Some(query) = q.filter(|v| !v.trim().is_empty()) {
        params.push(format!("q={}", encode_query_value(&query)?));
    }
    if !params.is_empty() {
        url.push('?');
        url.push_str(&params.join("&"));
    }
    let client = build_http_client()?;
    let res = client
        .get(url)
        .headers(headers(&secret)?)
        .send()
        .await
        .map_err(|e| format!("Không tải được danh sách khách dùng thử: {e}"))?;
    parse_response(res).await
}

#[tauri::command]
async fn admin_approve_saas_trial(user_id: String) -> Result<Value, String> {
    let config = read_config()?;
    let (base_url, _) = validate_and_normalize_server_url(&config.server_url)?;
    let secret = read_secret(&config)?;
    let encoded_id = encode_uri_component(&user_id)?;
    let client = build_http_client()?;
    let res = client
        .post(format!("{base_url}/admin/saas-leads/{encoded_id}/approve-trial"))
        .headers(headers(&secret)?)
        .send()
        .await
        .map_err(|e| format!("Không duyệt được Trial 30 ngày: {e}"))?;
    parse_response(res).await
}

#[tauri::command]
async fn admin_update_saas_lead(input: UpdateSaasLeadInput) -> Result<Value, String> {
    let config = read_config()?;
    let (base_url, _) = validate_and_normalize_server_url(&config.server_url)?;
    let secret = read_secret(&config)?;
    let encoded_id = encode_uri_component(&input.user_id)?;
    let mut body = serde_json::Map::new();
    if let Some(st) = input.lead_status.filter(|s| !s.trim().is_empty()) {
        body.insert("lead_status".to_string(), Value::String(st));
    }
    if let Some(notes) = input.sales_notes {
        body.insert("sales_notes".to_string(), Value::String(notes));
    }
    let client = build_http_client()?;
    let res = client
        .patch(format!("{base_url}/admin/saas-leads/{encoded_id}"))
        .headers(headers(&secret)?)
        .json(&Value::Object(body))
        .send()
        .await
        .map_err(|e| format!("Không lưu được ghi chú sale: {e}"))?;
    parse_response(res).await
}

#[tauri::command]
async fn admin_reset_saas_password_code(user_id: String) -> Result<Value, String> {
    let config = read_config()?;
    let (base_url, _) = validate_and_normalize_server_url(&config.server_url)?;
    let secret = read_secret(&config)?;
    let encoded_id = encode_uri_component(&user_id)?;
    let client = build_http_client()?;
    let res = client
        .post(format!("{base_url}/admin/saas-leads/{encoded_id}/reset-password-code"))
        .headers(headers(&secret)?)
        .send()
        .await
        .map_err(|e| format!("Không tạo được mã đặt lại mật khẩu: {e}"))?;
    parse_response(res).await
}

#[tauri::command]
async fn admin_export_saas_leads_csv(filter: Option<String>, q: Option<String>) -> Result<String, String> {
    let config = read_config()?;
    let (base_url, _) = validate_and_normalize_server_url(&config.server_url)?;
    let secret = read_secret(&config)?;
    let mut url = format!("{base_url}/admin/saas-leads/export.csv");
    let mut params: Vec<String> = Vec::new();
    if let Some(f) = filter.filter(|v| !v.trim().is_empty() && v != "all") {
        params.push(format!("filter={}", encode_query_value(&f)?));
    }
    if let Some(query) = q.filter(|v| !v.trim().is_empty()) {
        params.push(format!("q={}", encode_query_value(&query)?));
    }
    if !params.is_empty() {
        url.push('?');
        url.push_str(&params.join("&"));
    }
    let client = build_http_client()?;
    let res = client
        .get(url)
        .headers(headers(&secret)?)
        .send()
        .await
        .map_err(|e| format!("Không xuất được file CSV: {e}"))?;
    let status = res.status();
    let text = res.text().await.map_err(|e| format!("Không đọc được CSV: {e}"))?;
    if !status.is_success() {
        return Err(format!("HTTP {status}: {text}"));
    }
    Ok(text)
}

#[tauri::command]
fn admin_open_zalo_url(url: String) -> Result<(), String> {
    let safe_url = validate_zalo_url(&url)?;
    #[cfg(windows)]
    {
        std::process::Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", &safe_url])
            .spawn()
            .map_err(|e| format!("Không thể mở trình duyệt Zalo: {e}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = safe_url;
        Err("Mở Zalo trực tiếp chỉ hỗ trợ trên Windows Desktop".to_string())
    }
}

#[tauri::command]
async fn admin_list_feedback(kind: Option<String>, status: Option<String>) -> Result<Value, String> {
    let config = read_config()?;
    let (base_url, _) = validate_and_normalize_server_url(&config.server_url)?;
    let secret = read_secret(&config)?;
    let mut url = format!("{base_url}/admin/feedback");
    let mut params: Vec<String> = Vec::new();
    if let Some(k) = kind.filter(|v| !v.trim().is_empty() && v != "all") {
        params.push(format!("kind={}", encode_uri_component(&k)?));
    }
    if let Some(s) = status.filter(|v| !v.trim().is_empty() && v != "all") {
        params.push(format!("status={}", encode_uri_component(&s)?));
    }
    if !params.is_empty() {
        url.push('?');
        url.push_str(&params.join("&"));
    }
    let client = build_http_client()?;
    let res = client
        .get(url)
        .headers(headers(&secret)?)
        .send()
        .await
        .map_err(|e| format!("Không tải được danh sách feedback: {e}"))?;
    parse_response(res).await
}

#[tauri::command]
async fn admin_get_feedback(id: String) -> Result<Value, String> {
    let config = read_config()?;
    let (base_url, _) = validate_and_normalize_server_url(&config.server_url)?;
    let secret = read_secret(&config)?;
    let encoded_id = encode_uri_component(&id)?;
    let client = build_http_client()?;
    let res = client
        .get(format!("{base_url}/admin/feedback/{encoded_id}"))
        .headers(headers(&secret)?)
        .send()
        .await
        .map_err(|e| format!("Không tải được chi tiết feedback: {e}"))?;
    parse_response(res).await
}

#[tauri::command]
async fn admin_update_feedback(input: UpdateFeedbackInput) -> Result<Value, String> {
    let config = read_config()?;
    let (base_url, _) = validate_and_normalize_server_url(&config.server_url)?;
    let secret = read_secret(&config)?;
    let encoded_id = encode_uri_component(&input.id)?;
    let body = serde_json::json!({
        "status": input.status,
        "admin_note": input.admin_note,
    });
    let client = build_http_client()?;
    let res = client
        .patch(format!("{base_url}/admin/feedback/{encoded_id}"))
        .headers(headers(&secret)?)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Không cập nhật được feedback: {e}"))?;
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
            admin_revoke_license,
            admin_update_license,
            admin_list_feedback,
            admin_get_feedback,
            admin_update_feedback,
            admin_list_saas_leads,
            admin_approve_saas_trial,
            admin_update_saas_lead,
            admin_reset_saas_password_code,
            admin_export_saas_leads_csv,
            admin_open_zalo_url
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

        const APP_ENTROPY: &[u8] = b"SmartCutLicenseAdmin::DPAPI::v2";

        fn blob_from_bytes(bytes: &[u8]) -> CRYPT_INTEGER_BLOB {
            CRYPT_INTEGER_BLOB {
                cbData: bytes.len() as u32,
                pbData: bytes.as_ptr() as *mut u8,
            }
        }

        pub fn protect(bytes: &[u8]) -> Result<Vec<u8>, String> {
            let mut input = blob_from_bytes(bytes);
            let mut entropy = blob_from_bytes(APP_ENTROPY);
            let mut output = CRYPT_INTEGER_BLOB {
                cbData: 0,
                pbData: ptr::null_mut(),
            };
            let ok = unsafe {
                CryptProtectData(
                    &mut input,
                    ptr::null(),
                    &mut entropy,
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

        fn unprotect_with_entropy(bytes: &[u8], entropy_opt: Option<&[u8]>) -> Result<Vec<u8>, String> {
            let mut input = blob_from_bytes(bytes);
            let mut entropy_blob;
            let entropy_ptr = match entropy_opt {
                Some(ent) => {
                    entropy_blob = blob_from_bytes(ent);
                    &mut entropy_blob as *mut CRYPT_INTEGER_BLOB
                }
                None => ptr::null_mut(),
            };
            let mut output = CRYPT_INTEGER_BLOB {
                cbData: 0,
                pbData: ptr::null_mut(),
            };
            let ok = unsafe {
                CryptUnprotectData(
                    &mut input,
                    ptr::null_mut(),
                    entropy_ptr,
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

        pub fn unprotect(bytes: &[u8]) -> Result<Vec<u8>, String> {
            unprotect_with_entropy(bytes, Some(APP_ENTROPY))
                .or_else(|_| unprotect_with_entropy(bytes, None))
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_https_for_remote_urls_and_allows_loopback_dev() {
        assert!(validate_and_normalize_server_url("https://smartcut-license.truyentungoc.workers.dev/").is_ok());
        assert!(validate_and_normalize_server_url("http://127.0.0.1:8787/").is_ok());
        assert!(validate_and_normalize_server_url("http://localhost:8787").is_ok());
        assert!(validate_and_normalize_server_url("http://evil.example.com").is_err());
        assert!(validate_and_normalize_server_url("https://user:pass@evil.example.com").is_err());
        assert!(validate_and_normalize_server_url("ftp://evil.example.com").is_err());
    }

    #[test]
    fn wipes_stored_admin_secret_when_server_origin_changes() {
        let initial = StoredConfig {
            server_url: "https://smartcut-license.truyentungoc.workers.dev".to_string(),
            protected_admin_secret: Some("CIPHERTEXT_PLACEHOLDER".to_string()),
        };

        // Saving same origin without new secret preserves existing secret
        let same_host = apply_config_update(
            initial,
            SaveConfigInput {
                server_url: "https://smartcut-license.truyentungoc.workers.dev/".to_string(),
                admin_secret: None,
            },
        )
        .unwrap();
        assert!(same_host.protected_admin_secret.is_some());

        // Changing host without re-entering secret MUST wipe old secret to prevent exfiltration!
        let changed_host = apply_config_update(
            same_host,
            SaveConfigInput {
                server_url: "https://another-server.example.com".to_string(),
                admin_secret: None,
            },
        )
        .unwrap();
        assert!(changed_host.protected_admin_secret.is_none());
    }

    #[test]
    fn url_encodes_path_and_query_parameters_safely() {
        assert_eq!(encode_uri_component("SCQ-ABCD-1234").unwrap(), "SCQ-ABCD-1234");
        assert_eq!(
            encode_uri_component("key/../../admin?x=1#frag").unwrap(),
            "key%2F..%2F..%2Fadmin%3Fx%3D1%23frag"
        );
        assert!(encode_uri_component("..").is_err());
        assert!(encode_uri_component("").is_err());
        assert_eq!(encode_query_value(".").unwrap(), ".");
        assert_eq!(encode_query_value("0912.345.678").unwrap(), "0912.345.678");
        assert!(encode_query_value("bad\0null").is_err());
    }

    #[test]
    fn validates_zalo_external_urls_strictly() {
        assert_eq!(
            validate_zalo_url("https://zalo.me/0377472967").unwrap(),
            "https://zalo.me/0377472967"
        );
        assert!(validate_zalo_url("https://zalo.me/0377472967&calc.exe").is_err());
        assert!(validate_zalo_url("http://zalo.me/0377472967").is_err());
        assert!(validate_zalo_url("https://evil.example/0377472967").is_err());
        assert!(validate_zalo_url("javascript:alert(1)").is_err());
        assert!(validate_zalo_url("https://zalo.me/123").is_err());
    }

    #[test]
    fn omits_notes_when_none_and_includes_when_some() {
        let upgrade_keep_notes = build_update_license_body(&UpdateLicenseInput {
            key: "SCQ-WEB-TEST".to_string(),
            plan: Some("subscription_1y".to_string()),
            days: Some(365),
            max_machines: Some(1),
            revoked: Some(false),
            notes: None,
        });
        assert!(upgrade_keep_notes.get("notes").is_none());
        assert_eq!(upgrade_keep_notes.get("plan").and_then(Value::as_str), Some("subscription_1y"));

        let explicit_notes = build_update_license_body(&UpdateLicenseInput {
            key: "SCQ-WEB-TEST".to_string(),
            plan: Some("subscription_1y".to_string()),
            days: Some(365),
            max_machines: Some(1),
            revoked: Some(false),
            notes: Some("Đã CK 1 năm VietQR".to_string()),
        });
        assert_eq!(
            explicit_notes.get("notes").and_then(Value::as_str),
            Some("Đã CK 1 năm VietQR")
        );
    }
}
