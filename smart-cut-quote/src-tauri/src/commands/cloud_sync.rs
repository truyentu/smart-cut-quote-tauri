//! Desktop Optional Two-Way Cloud Sync Engine (`Phase 3B`)
//!
//! Responsibilities:
//! 1. Atomic SQLite snapshot export/import using SQLite's native Online Backup API
//!    (`sqlite3_backup_init`) + `:memory:` `sqlite3_serialize` / `sqlite3_deserialize`
//!    and `PRAGMA wal_checkpoint(TRUNCATE)` — zero Windows file-lock errors (`OS error 32`),
//!    zero manual `-wal`/`-shm` deletions, and zero temporary `.db` file deletions.
//! 2. Bidirectional `_scq_migrations` (Web `sql.js`) <-> `_sqlx_migrations` (Desktop `sqlx`
//!    with exact `SHA-384` checksums) reconciliation so snapshots round-trip cleanly across
//!    Web SaaS and Desktop `.exe`/`.msi` restarts.
//! 3. Bidirectional CAD & image path mapping:
//!    - Desktop -> Cloud/Web: hashes real on-disk `.dxf` / `.png` / `.jpg` / `.webp` files
//!      (`SHA-256`), uploads to `/saas/workspace/files/:sha256`, populates `_scq_vfs_manifest`,
//!      and rewrites exported snapshot paths to `vfs://workspace/<sha256>/<safe_filename>`
//!      without mutating local Windows paths inside the live `smart_cut_quote.db`.
//!    - Web/Cloud -> Desktop: downloads & SHA-256-verifies all VFS blobs into
//!      `<app_data_dir>/cloud-vfs-cache/<sha256>/<safe_filename>` and rewrites `vfs://`
//!      references to absolute local Windows paths so every native Tauri/Rust command
//!      (`read_dxf_file`, `write_dxf_file`, `replace_cad_file`, `read_image_bytes`,
//!      `run_nesting_integrated`, MiniCAD, Photo-to-CAD, PDF/CAM export) works 100% offline.
//! 4. Logical database + referenced CAD file SHA-256 fingerprinting to eliminate spurious
//!    cloud uploads when no real business data changed.

use chrono::Local;
use flate2::{read::GzDecoder, write::GzEncoder, Compression};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256, Sha384};
use sqlx::{
    sqlite::SqliteConnectOptions,
    ConnectOptions, Connection, Row, SqliteConnection,
};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    ffi::{c_void, CString},
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::Manager;

use super::backup::{
    resolve_db_path, resolve_safety_backup_dir, validate_sqlite_backup_path, BackupResult,
    RestoreResult,
};

const DEFAULT_PROD_SAAS_URL: &str = "https://smartcut-license.truyentungoc.workers.dev";
const SQLITE_MAGIC: &[u8; 16] = b"SQLite format 3\0";
const MAX_UNCOMPRESSED_SQLITE_BYTES: usize = 256 * 1024 * 1024;
const MAX_SYNC_CAD_FILE_BYTES: u64 = 50 * 1024 * 1024;
const ALLOWED_SYNC_EXTENSIONS: &[&str] = &["dxf", "png", "jpg", "jpeg", "webp"];

static STAGE_SEQ: AtomicU64 = AtomicU64::new(1);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaasJsonHttpResponse {
    pub status: u16,
    pub body: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalUserDataSummary {
    pub exists: bool,
    pub quotes_count: i64,
    pub custom_clients_count: i64,
    pub remnants_count: i64,
    pub has_user_data: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DesktopPushOutcome {
    #[serde(rename_all = "camelCase")]
    Ok {
        db_revision: i64,
        db_sha256: String,
        db_size_bytes: i64,
        storage_used_bytes: i64,
        updated_at: i64,
        logical_fingerprint: String,
        uploaded_hashes: Vec<String>,
        safety_backup_path: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    Conflict {
        expected_revision: i64,
        latest_revision: i64,
        latest_sha256: Option<String>,
        updated_at: i64,
        uploaded_hashes: Vec<String>,
        safety_backup_path: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    HttpError {
        status: u16,
        code: String,
        uploaded_hashes: Vec<String>,
        safety_backup_path: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    NetworkError {
        message: String,
        uploaded_hashes: Vec<String>,
        safety_backup_path: Option<String>,
    },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopPullOutcome {
    pub kind: String,
    pub status: u16,
    pub error_code: Option<String>,
    pub db_revision: i64,
    pub materialized_files: usize,
    pub logical_fingerprint: String,
    pub cached_hashes: Vec<String>,
    pub safety_backup_path: Option<String>,
}

pub fn resolve_saas_server_url() -> String {
    #[cfg(any(test, debug_assertions))]
    if let Ok(override_url) = std::env::var("SCQ_SAAS_API_URL") {
        let trimmed = override_url.trim().trim_end_matches('/');
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }

    if let Some(env_url) = option_env!("VITE_SAAS_API_URL") {
        let trimmed = env_url.trim().trim_end_matches('/');
        if trimmed.starts_with("https://") {
            return trimmed.to_string();
        }
    }

    let lic_url = crate::license::server_url().trim().trim_end_matches('/');
    if lic_url.starts_with("https://") {
        return lic_url.to_string();
    }

    DEFAULT_PROD_SAAS_URL.to_string()
}

pub(crate) fn resolve_cloud_vfs_cache_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .or_else(|_| app.path().app_config_dir())
        .map_err(|e| format!("Không thể xác định thư mục bộ nhớ đệm đám mây: {e}"))?;
    Ok(base.join("cloud-vfs-cache"))
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn is_hex_sha256(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f' | b'A'..=b'F'))
}

pub fn sanitize_vfs_leaf_filename(raw_name: &str) -> Result<String, String> {
    let leaf = raw_name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("part.dxf")
        .trim();
    let cleaned: String = leaf
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches(['.', ' ']);
    let candidate = if trimmed.is_empty() {
        "part.dxf".to_string()
    } else {
        trimmed.to_string()
    };

    let ext = Path::new(&candidate)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();

    let with_allowed_ext = if ALLOWED_SYNC_EXTENSIONS.contains(&ext.as_str()) {
        candidate
    } else if ext.is_empty() {
        format!("{candidate}.dxf")
    } else {
        return Err(format!(
            "Từ chối đồng bộ định dạng tệp không nằm trong danh sách CAD/ảnh cho phép (.{ext})"
        ));
    };

    if crate::is_windows_reserved_filename(&with_allowed_ext) {
        Ok(format!("_{with_allowed_ext}"))
    } else {
        Ok(with_allowed_ext)
    }
}

pub fn parse_vfs_workspace_uri(uri: &str) -> Option<(String, String)> {
    let rest = uri.trim().strip_prefix("vfs://workspace/")?;
    let (sha_part, name_part) = rest.split_once('/')?;
    if !is_hex_sha256(sha_part) || name_part.trim().is_empty() {
        return None;
    }
    let safe_leaf = sanitize_vfs_leaf_filename(name_part).ok()?;
    Some((sha_part.to_ascii_lowercase(), safe_leaf))
}

fn infer_content_type(leaf_name: &str) -> &'static str {
    let lower = leaf_name.to_ascii_lowercase();
    if lower.ends_with(".dxf") {
        "application/dxf"
    } else if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else {
        "application/octet-stream"
    }
}

pub fn gzip_compress_bytes(raw: &[u8]) -> Result<Vec<u8>, String> {
    let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
    encoder
        .write_all(raw)
        .map_err(|e| format!("Không thể nén dữ liệu gzip: {e}"))?;
    encoder
        .finish()
        .map_err(|e| format!("Không thể hoàn tất luồng nén gzip: {e}"))
}

pub fn gzip_decompress_bounded(gz_bytes: &[u8], max_bytes: usize) -> Result<Vec<u8>, String> {
    if gz_bytes.len() < 18 || gz_bytes[0] != 0x1f || gz_bytes[1] != 0x8b {
        return Err("Dữ liệu tải về không đúng định dạng nén GZIP".into());
    }
    let decoder = GzDecoder::new(gz_bytes);
    let mut limited = decoder.take((max_bytes as u64).saturating_add(1));
    let mut out = Vec::new();
    limited
        .read_to_end(&mut out)
        .map_err(|e| format!("Không thể giải nén dữ liệu đám mây: {e}"))?;
    if out.len() > max_bytes {
        return Err(format!(
            "Bản chụp cơ sở dữ liệu sau giải nén vượt quá giới hạn an toàn ({} MB)",
            max_bytes / (1024 * 1024)
        ));
    }
    Ok(out)
}

/// Atomically persist verified CAD/image bytes into `<cache_dir>/<sha256>/<safe_leaf>`
/// without ever invoking `fs::remove_file` (`stage` renames/replaces directly into `target`).
pub fn write_verified_vfs_cache_blob(
    cache_dir: &Path,
    sha256: &str,
    safe_leaf: &str,
    bytes: &[u8],
) -> Result<PathBuf, String> {
    if !is_hex_sha256(sha256) {
        return Err("Mã băm SHA-256 của file VFS không hợp lệ".into());
    }
    let normalized_sha = sha256.to_ascii_lowercase();
    let validated_leaf = sanitize_vfs_leaf_filename(safe_leaf)?;
    let actual_sha = sha256_hex(bytes);
    if actual_sha != normalized_sha {
        return Err(format!(
            "Nội dung file CAD/ảnh không khớp chữ ký SHA-256 ({} != {})",
            &actual_sha[..12],
            &normalized_sha[..12]
        ));
    }

    let bucket_dir = cache_dir.join(&normalized_sha);
    fs::create_dir_all(&bucket_dir)
        .map_err(|e| format!("Không thể tạo thư mục đệm file CAD: {e}"))?;
    let dir_meta = fs::symlink_metadata(&bucket_dir)
        .map_err(|e| format!("Không thể kiểm tra thư mục đệm file CAD: {e}"))?;
    if !crate::is_regular_non_reparse(&dir_meta) || !dir_meta.is_dir() {
        return Err("Thư mục đệm file CAD không được là symlink hoặc reparse point".into());
    }

    let target = bucket_dir.join(&validated_leaf);
    if let Ok(existing_meta) = fs::symlink_metadata(&target) {
        if !crate::is_regular_non_reparse(&existing_meta) {
            return Err("File đệm CAD hiện có là symlink không an toàn".into());
        }
        if existing_meta.is_file() {
            if let Ok(existing_bytes) = fs::read(&target) {
                if sha256_hex(&existing_bytes) == normalized_sha {
                    return Ok(target);
                }
            }
        }
    }

    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seq = STAGE_SEQ.fetch_add(1, Ordering::Relaxed);
    let stage = bucket_dir.join(format!(
        ".stage_{}_{}_{}_{}",
        std::process::id(),
        nanos,
        seq,
        validated_leaf
    ));

    {
        let mut f = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&stage)
            .map_err(|e| format!("Không thể tạo file tạm VFS: {e}"))?;
        f.write_all(bytes)
            .map_err(|e| format!("Không thể ghi nội dung file VFS: {e}"))?;
        f.sync_all()
            .map_err(|e| format!("Không thể đồng bộ đĩa cho file VFS: {e}"))?;
    }

    let readback =
        fs::read(&stage).map_err(|e| format!("Không thể đọc kiểm tra lại file VFS: {e}"))?;
    if sha256_hex(&readback) != normalized_sha {
        return Err("Kiểm tra đọc lại file VFS thất bại (SHA-256 sai lệch)".into());
    }

    if target.exists() {
        #[cfg(windows)]
        {
            use std::os::windows::ffi::OsStrExt;
            use windows_sys::Win32::Storage::FileSystem::{
                ReplaceFileW, REPLACEFILE_IGNORE_MERGE_ERRORS,
            };
            let target_w: Vec<u16> = target
                .as_os_str()
                .encode_wide()
                .chain(std::iter::once(0))
                .collect();
            let stage_w: Vec<u16> = stage
                .as_os_str()
                .encode_wide()
                .chain(std::iter::once(0))
                .collect();
            let ok = unsafe {
                ReplaceFileW(
                    target_w.as_ptr(),
                    stage_w.as_ptr(),
                    std::ptr::null(),
                    REPLACEFILE_IGNORE_MERGE_ERRORS,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                )
            };
            if ok == 0 {
                return Err(format!(
                    "Không thể cập nhật nguyên tử file đệm CAD: {}",
                    std::io::Error::last_os_error()
                ));
            }
        }
        #[cfg(not(windows))]
        {
            fs::rename(&stage, &target)
                .map_err(|e| format!("Không thể cập nhật file đệm CAD: {e}"))?;
        }
    } else {
        fs::rename(&stage, &target).map_err(|e| {
            // Concurrent writer may have published identical content just now
            if let Ok(existing) = fs::read(&target) {
                if sha256_hex(&existing) == normalized_sha {
                    return String::new();
                }
            }
            format!("Không thể hoàn tất lưu file đệm CAD: {e}")
        }).or_else(|msg| {
            if msg.is_empty() {
                Ok(())
            } else {
                Err(msg)
            }
        })?;
    }

    Ok(target)
}

fn sanitize_owner_segment(raw_id: &str) -> String {
    let cleaned: String = raw_id
        .trim()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '_' | '-') {
                c
            } else {
                '_'
            }
        })
        .take(80)
        .collect();
    let trimmed = cleaned.trim_matches(['.', '_', ' ']);
    let candidate = if trimmed.is_empty() {
        "quote".to_string()
    } else {
        trimmed.to_string()
    };
    if crate::is_windows_reserved_filename(&candidate) {
        format!("_{candidate}")
    } else {
        candidate
    }
}

/// Publish an isolated per-quote (or `_company`) working copy at
/// `<work_root>/<safe_owner>/<sha256[..12]>/<safe_leaf>` without `fs::remove_file`,
/// so in-place edits (`write_dxf_file` / MiniCAD `replace_cad_file`) never mutate other
/// quotes, `quote_revisions`, or the immutable content-addressed `cloud-vfs-cache`.
pub fn write_isolated_working_file(
    work_root: &Path,
    owner_id: &str,
    sha256: &str,
    safe_leaf: &str,
    bytes: &[u8],
) -> Result<PathBuf, String> {
    if !is_hex_sha256(sha256) {
        return Err("Mã băm SHA-256 của file làm việc không hợp lệ".into());
    }
    let normalized_sha = sha256.to_ascii_lowercase();
    let validated_leaf = sanitize_vfs_leaf_filename(safe_leaf)?;
    let safe_owner = sanitize_owner_segment(owner_id);
    let sha_prefix = &normalized_sha[..12];

    let bucket_dir = work_root.join(&safe_owner).join(sha_prefix);
    fs::create_dir_all(&bucket_dir)
        .map_err(|e| format!("Không thể tạo thư mục làm việc cho bản vẽ CAD: {e}"))?;
    let dir_meta = fs::symlink_metadata(&bucket_dir)
        .map_err(|e| format!("Không thể kiểm tra thư mục làm việc CAD: {e}"))?;
    if !crate::is_regular_non_reparse(&dir_meta) || !dir_meta.is_dir() {
        return Err("Thư mục làm việc CAD không được là symlink hoặc reparse point".into());
    }

    let target = bucket_dir.join(&validated_leaf);
    if let Ok(existing_meta) = fs::symlink_metadata(&target) {
        if !crate::is_regular_non_reparse(&existing_meta) {
            return Err("File làm việc CAD hiện có là symlink không an toàn".into());
        }
        if existing_meta.is_file() {
            if let Ok(existing_bytes) = fs::read(&target) {
                if sha256_hex(&existing_bytes) == normalized_sha {
                    return Ok(target);
                }
            }
        }
    }

    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seq = STAGE_SEQ.fetch_add(1, Ordering::Relaxed);
    let stage = bucket_dir.join(format!(
        ".stage_work_{}_{}_{}_{}",
        std::process::id(),
        nanos,
        seq,
        validated_leaf
    ));

    {
        let mut f = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&stage)
            .map_err(|e| format!("Không thể tạo file tạm làm việc CAD: {e}"))?;
        f.write_all(bytes)
            .map_err(|e| format!("Không thể ghi nội dung file làm việc CAD: {e}"))?;
        f.sync_all()
            .map_err(|e| format!("Không thể đồng bộ đĩa cho file làm việc CAD: {e}"))?;
    }

    let readback = fs::read(&stage)
        .map_err(|e| format!("Không thể đọc kiểm tra lại file làm việc CAD: {e}"))?;
    if sha256_hex(&readback) != normalized_sha {
        return Err("Kiểm tra đọc lại file làm việc CAD thất bại (SHA-256 sai lệch)".into());
    }

    if target.exists() {
        #[cfg(windows)]
        {
            use std::os::windows::ffi::OsStrExt;
            use windows_sys::Win32::Storage::FileSystem::{
                ReplaceFileW, REPLACEFILE_IGNORE_MERGE_ERRORS,
            };
            let target_w: Vec<u16> = target
                .as_os_str()
                .encode_wide()
                .chain(std::iter::once(0))
                .collect();
            let stage_w: Vec<u16> = stage
                .as_os_str()
                .encode_wide()
                .chain(std::iter::once(0))
                .collect();
            let ok = unsafe {
                ReplaceFileW(
                    target_w.as_ptr(),
                    stage_w.as_ptr(),
                    std::ptr::null(),
                    REPLACEFILE_IGNORE_MERGE_ERRORS,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                )
            };
            if ok == 0 {
                return Err(format!(
                    "Không thể cập nhật nguyên tử file làm việc CAD: {}",
                    std::io::Error::last_os_error()
                ));
            }
        }
        #[cfg(not(windows))]
        {
            fs::rename(&stage, &target)
                .map_err(|e| format!("Không thể cập nhật file làm việc CAD: {e}"))?;
        }
    } else {
        fs::rename(&stage, &target)
            .map_err(|e| {
                if let Ok(existing) = fs::read(&target) {
                    if sha256_hex(&existing) == normalized_sha {
                        return String::new();
                    }
                }
                format!("Không thể hoàn tất lưu file làm việc CAD: {e}")
            })
            .or_else(|msg| if msg.is_empty() { Ok(()) } else { Err(msg) })?;
    }

    Ok(target)
}

async fn check_sqlite_integrity(conn: &mut SqliteConnection) -> Result<(), String> {
    let row = sqlx::query("PRAGMA integrity_check;")
        .fetch_one(&mut *conn)
        .await
        .map_err(|e| format!("Lỗi chạy PRAGMA integrity_check: {e}"))?;
    let status: String = row.try_get(0).unwrap_or_default();
    if !status.eq_ignore_ascii_case("ok") {
        return Err(format!("Cơ sở dữ liệu SQLite không toàn vẹn: {status}"));
    }
    Ok(())
}

async fn assert_smartcut_tables_exist(conn: &mut SqliteConnection) -> Result<(), String> {
    for required in ["settings", "material_stock", "quotes"] {
        let found = sqlx::query(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1",
        )
        .bind(required)
        .fetch_optional(&mut *conn)
        .await
        .map_err(|e| format!("Lỗi kiểm tra cấu trúc bảng '{required}': {e}"))?;
        if found.is_none() {
            return Err(format!(
                "Bản chụp SQLite thiếu bảng bắt buộc của SmartCut: '{required}'"
            ));
        }
    }
    Ok(())
}

/// Synchronize `_scq_migrations` (Web `sql.js`), `_sqlx_migrations` (Desktop `tauri-plugin-sql`
/// with exact `SHA-384` checksums), and `_scq_vfs_manifest` so snapshots open cleanly on both runtimes.
pub async fn reconcile_migrations_in_db(conn: &mut SqliteConnection) -> Result<(), String> {
    sqlx::raw_sql(
        r#"
        PRAGMA foreign_keys = ON;
        CREATE TABLE IF NOT EXISTS _scq_migrations (
            version INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS _sqlx_migrations (
            version BIGINT PRIMARY KEY,
            description TEXT NOT NULL,
            installed_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            success BOOLEAN NOT NULL,
            checksum BLOB NOT NULL,
            execution_time BIGINT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS _scq_vfs_manifest (
            vfs_path TEXT PRIMARY KEY,
            sha256 TEXT NOT NULL,
            size_bytes INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );
        "#,
    )
    .execute(&mut *conn)
    .await
    .map_err(|e| format!("Không thể khởi tạo bảng metadata đồng bộ: {e}"))?;

    let mut applied = HashSet::<i64>::new();
    for row in sqlx::query("SELECT version FROM _scq_migrations")
        .fetch_all(&mut *conn)
        .await
        .unwrap_or_default()
    {
        if let Ok(v) = row.try_get::<i64, _>(0) {
            applied.insert(v);
        }
    }
    for row in sqlx::query("SELECT version FROM _sqlx_migrations WHERE success = 1")
        .fetch_all(&mut *conn)
        .await
        .unwrap_or_default()
    {
        if let Ok(v) = row.try_get::<i64, _>(0) {
            applied.insert(v);
        }
    }

    // Also detect already-migrated schemas that came from older backups without migration tables
    let has_quote_revisions = sqlx::query(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'quote_revisions' LIMIT 1",
    )
    .fetch_optional(&mut *conn)
    .await
    .ok()
    .flatten()
    .is_some();
    if has_quote_revisions {
        for v in 1..=7 {
            applied.insert(v);
        }
    }

    let web_mig_names: HashMap<i64, &'static str> = HashMap::from([
        (1, "001_initial_schema.sql"),
        (2, "002_simplify_operations.sql"),
        (3, "003_add_material_pricing.sql"),
        (4, "004_add_nesting_settings.sql"),
        (5, "005_add_tasks.sql"),
        (6, "006_add_production_tracking.sql"),
        (7, "012_consolidated_revisions_tasks_settings.sql"),
    ]);

    for mig in crate::get_migrations() {
        if !applied.contains(&mig.version) {
            sqlx::raw_sql(mig.sql)
                .execute(&mut *conn)
                .await
                .map_err(|e| format!("Lỗi áp dụng migration v{}: {e}", mig.version))?;
            applied.insert(mig.version);
        }

        let checksum = Sha384::digest(mig.sql.as_bytes()).to_vec();
        let web_name = web_mig_names
            .get(&mig.version)
            .copied()
            .unwrap_or(mig.description);

        sqlx::query("INSERT OR IGNORE INTO _scq_migrations (version, name) VALUES (?, ?)")
            .bind(mig.version)
            .bind(web_name)
            .execute(&mut *conn)
            .await
            .map_err(|e| format!("Lỗi ghi nhận _scq_migrations v{}: {e}", mig.version))?;

        sqlx::query(
            r#"
            INSERT INTO _sqlx_migrations (version, description, success, checksum, execution_time)
            VALUES (?, ?, 1, ?, 0)
            ON CONFLICT(version) DO UPDATE SET
                description = excluded.description,
                success = 1,
                checksum = excluded.checksum
            "#,
        )
        .bind(mig.version)
        .bind(mig.description)
        .bind(checksum)
        .execute(&mut *conn)
        .await
        .map_err(|e| format!("Lỗi đồng bộ _sqlx_migrations v{}: {e}", mig.version))?;
    }

    Ok(())
}

/// Online non-blocking snapshot of a disk SQLite database (including active WAL frames)
/// into an isolated `:memory:` `SqliteConnection`.
pub async fn snapshot_disk_db_to_memory(db_path: &Path) -> Result<SqliteConnection, String> {
    let mut mem_conn = SqliteConnectOptions::new()
        .in_memory(true)
        .connect()
        .await
        .map_err(|e| format!("Không thể mở SQLite trong bộ nhớ: {e}"))?;

    if !db_path.exists() {
        reconcile_migrations_in_db(&mut mem_conn).await?;
        check_sqlite_integrity(&mut mem_conn).await?;
        return Ok(mem_conn);
    }

    let mut disk_conn = SqliteConnectOptions::new()
        .filename(db_path)
        .create_if_missing(false)
        .busy_timeout(Duration::from_secs(10))
        .connect()
        .await
        .map_err(|e| format!("Không thể mở cơ sở dữ liệu cục bộ để chụp snapshot: {e}"))?;

    {
        let mut dst_lock = mem_conn
            .lock_handle()
            .await
            .map_err(|e| format!("Lỗi khóa kết nối bộ nhớ: {e}"))?;
        let mut src_lock = disk_conn
            .lock_handle()
            .await
            .map_err(|e| format!("Lỗi khóa kết nối đĩa: {e}"))?;
        let c_main = CString::new("main").unwrap();

        unsafe {
            let backup = libsqlite3_sys::sqlite3_backup_init(
                dst_lock.as_raw_handle().as_ptr(),
                c_main.as_ptr(),
                src_lock.as_raw_handle().as_ptr(),
                c_main.as_ptr(),
            );
            if backup.is_null() {
                return Err("Không thể khởi tạo tiến trình sqlite3_backup sang bộ nhớ".into());
            }
            let step_rc = libsqlite3_sys::sqlite3_backup_step(backup, -1);
            let finish_rc = libsqlite3_sys::sqlite3_backup_finish(backup);
            if step_rc != libsqlite3_sys::SQLITE_DONE || finish_rc != libsqlite3_sys::SQLITE_OK {
                return Err(format!(
                    "Lỗi sao chép snapshot SQLite sang bộ nhớ (step={step_rc}, finish={finish_rc})"
                ));
            }
        }
    }

    let _ = disk_conn.close().await;
    reconcile_migrations_in_db(&mut mem_conn).await?;
    check_sqlite_integrity(&mut mem_conn).await?;
    Ok(mem_conn)
}

/// Export an in-memory SQLite database into a clean rollback-journal (`0x01`/`0x01`) byte vector
/// 100% compatible with both `sql.js` WASM and desktop `sqlx`.
pub async fn serialize_memory_db(conn: &mut SqliteConnection) -> Result<Vec<u8>, String> {
    let _ = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE);")
        .execute(&mut *conn)
        .await;
    let _ = sqlx::query("PRAGMA journal_mode = DELETE;")
        .execute(&mut *conn)
        .await;
    check_sqlite_integrity(conn).await?;

    let mut lock = conn
        .lock_handle()
        .await
        .map_err(|e| format!("Lỗi khóa bộ nhớ khi xuất SQLite: {e}"))?;
    let c_main = CString::new("main").unwrap();
    let mut size: libsqlite3_sys::sqlite3_int64 = 0;

    let mut bytes = unsafe {
        let ptr = libsqlite3_sys::sqlite3_serialize(
            lock.as_raw_handle().as_ptr(),
            c_main.as_ptr(),
            &mut size,
            0,
        );
        if ptr.is_null() || size <= 0 {
            return Err("Không thể tuần tự hóa cơ sở dữ liệu SQLite từ bộ nhớ".into());
        }
        let slice = std::slice::from_raw_parts(ptr as *const u8, size as usize);
        let copied = slice.to_vec();
        libsqlite3_sys::sqlite3_free(ptr as *mut c_void);
        copied
    };

    if bytes.len() < 100 || &bytes[..16] != SQLITE_MAGIC {
        return Err("Bản xuất SQLite không có header hợp lệ".into());
    }
    // Guarantee rollback journal header markers for Web `sql.js` WASM compatibility
    bytes[18] = 1;
    bytes[19] = 1;
    Ok(bytes)
}

/// Load & validate raw SQLite bytes into an isolated `:memory:` connection.
pub async fn deserialize_bytes_to_memory_db(bytes: &[u8]) -> Result<SqliteConnection, String> {
    if bytes.len() < 100 || &bytes[..16] != SQLITE_MAGIC {
        return Err("Dữ liệu không đúng định dạng cơ sở dữ liệu SQLite 3".into());
    }
    if bytes.len() > MAX_UNCOMPRESSED_SQLITE_BYTES {
        return Err("Dung lượng cơ sở dữ liệu vượt quá giới hạn an toàn 256 MB".into());
    }

    let raw_page_size = u16::from_be_bytes([bytes[16], bytes[17]]) as usize;
    let page_size = if raw_page_size == 1 { 65536 } else { raw_page_size };
    if page_size < 512
        || !page_size.is_power_of_two()
        || bytes.len() < page_size
        || bytes.len() % page_size != 0
    {
        return Err("Cấu trúc trang (page size) của file SQLite bị hỏng".into());
    }

    let mut normalized = bytes.to_vec();
    // Normalize WAL read/write format flags (2 -> 1) before deserializing into `:memory:` VFS
    if normalized[18] == 2 {
        normalized[18] = 1;
    }
    if normalized[19] == 2 {
        normalized[19] = 1;
    }

    let mut mem_conn = SqliteConnectOptions::new()
        .in_memory(true)
        .connect()
        .await
        .map_err(|e| format!("Không thể khởi tạo bộ nhớ kiểm tra SQLite: {e}"))?;

    {
        let mut lock = mem_conn
            .lock_handle()
            .await
            .map_err(|e| format!("Lỗi khóa kết nối bộ nhớ: {e}"))?;
        let c_main = CString::new("main").unwrap();
        let len = normalized.len();

        unsafe {
            let raw_buf = libsqlite3_sys::sqlite3_malloc64(len as u64) as *mut u8;
            if raw_buf.is_null() {
                return Err("Không đủ bộ nhớ RAM để nạp bản chụp SQLite".into());
            }
            std::ptr::copy_nonoverlapping(normalized.as_ptr(), raw_buf, len);
            let flags = libsqlite3_sys::SQLITE_DESERIALIZE_FREEONCLOSE
                | libsqlite3_sys::SQLITE_DESERIALIZE_RESIZEABLE;
            let rc = libsqlite3_sys::sqlite3_deserialize(
                lock.as_raw_handle().as_ptr(),
                c_main.as_ptr(),
                raw_buf,
                len as i64,
                len as i64,
                flags,
            );
            if rc != libsqlite3_sys::SQLITE_OK {
                return Err(format!("Không thể giải mã bản chụp SQLite (rc={rc})"));
            }
        }
    }

    check_sqlite_integrity(&mut mem_conn).await?;
    assert_smartcut_tables_exist(&mut mem_conn).await?;
    reconcile_migrations_in_db(&mut mem_conn).await?;
    check_sqlite_integrity(&mut mem_conn).await?;
    Ok(mem_conn)
}

/// Atomically overwrite the live disk `smart_cut_quote.db` from a fully validated `:memory:` DB
/// using SQLite's page-level `sqlite3_backup` API + `PRAGMA wal_checkpoint(TRUNCATE)`.
/// Transitions through rollback journal mode before `sqlite3_backup_step` so any valid source
/// SQLite `page_size` (`512..65536`) applies cleanly without `SQLITE_READONLY (8)`.
pub async fn commit_memory_db_to_disk(
    mem_conn: &mut SqliteConnection,
    live_db: &Path,
) -> Result<u64, String> {
    if let Some(parent) = live_db.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Không thể tạo thư mục cơ sở dữ liệu: {e}"))?;
    }

    let mut disk_conn = SqliteConnectOptions::new()
        .filename(live_db)
        .create_if_missing(true)
        .busy_timeout(Duration::from_secs(15))
        .connect()
        .await
        .map_err(|e| format!("Không thể mở cơ sở dữ liệu đích để cập nhật: {e}"))?;

    let _ = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE);")
        .execute(&mut disk_conn)
        .await;
    let _ = sqlx::query("PRAGMA journal_mode = DELETE;")
        .execute(&mut disk_conn)
        .await;

    {
        let mut dst_lock = disk_conn
            .lock_handle()
            .await
            .map_err(|e| format!("Lỗi khóa cơ sở dữ liệu đích: {e}"))?;
        let mut src_lock = mem_conn
            .lock_handle()
            .await
            .map_err(|e| format!("Lỗi khóa cơ sở dữ liệu nguồn trong bộ nhớ: {e}"))?;
        let c_main = CString::new("main").unwrap();

        unsafe {
            let backup = libsqlite3_sys::sqlite3_backup_init(
                dst_lock.as_raw_handle().as_ptr(),
                c_main.as_ptr(),
                src_lock.as_raw_handle().as_ptr(),
                c_main.as_ptr(),
            );
            if backup.is_null() {
                return Err("Không thể khởi tạo cập nhật nguyên tử vào smart_cut_quote.db".into());
            }
            let step_rc = libsqlite3_sys::sqlite3_backup_step(backup, -1);
            let finish_rc = libsqlite3_sys::sqlite3_backup_finish(backup);
            if step_rc != libsqlite3_sys::SQLITE_DONE || finish_rc != libsqlite3_sys::SQLITE_OK {
                return Err(format!(
                    "Không thể ghi nguyên tử dữ liệu vào smart_cut_quote.db (step={step_rc}, finish={finish_rc})"
                ));
            }
        }
    }

    let _ = sqlx::query("PRAGMA journal_mode = WAL;")
        .execute(&mut disk_conn)
        .await;
    let _ = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE);")
        .execute(&mut disk_conn)
        .await;
    check_sqlite_integrity(&mut disk_conn).await?;
    disk_conn
        .close()
        .await
        .map_err(|e| format!("Lỗi đóng kết nối sau khi cập nhật cơ sở dữ liệu: {e}"))?;

    let len = fs::metadata(live_db).map(|m| m.len()).unwrap_or(0);
    Ok(len)
}

async fn create_tagged_safety_backup_from_disk(
    live_db: &Path,
    safety_dir: &Path,
    tag_prefix: &str,
) -> Result<Option<BackupResult>, String> {
    if !live_db.exists() {
        return Ok(None);
    }

    fs::create_dir_all(safety_dir)
        .map_err(|e| format!("Không thể tạo thư mục sao lưu an toàn: {e}"))?;

    let mut mem_conn = snapshot_disk_db_to_memory(live_db).await?;
    let clean_bytes = serialize_memory_db(&mut mem_conn).await?;
    let _ = mem_conn.close().await;

    let stamp = Local::now().format("%Y%m%d_%H%M%S_%3f");
    let seq = STAGE_SEQ.fetch_add(1, Ordering::Relaxed);
    let dest = safety_dir.join(format!("smart_cut_quote.{tag_prefix}_{stamp}_{seq}.bak"));
    let stage = safety_dir.join(format!(
        ".stage_{tag_prefix}_{}_{}.bak",
        std::process::id(),
        seq
    ));

    {
        let mut f = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&stage)
            .map_err(|e| format!("Không thể tạo file sao lưu tạm thời: {e}"))?;
        f.write_all(&clean_bytes)
            .map_err(|e| format!("Không thể ghi file sao lưu an toàn: {e}"))?;
        f.sync_all()
            .map_err(|e| format!("Không thể đồng bộ đĩa cho bản sao lưu: {e}"))?;
    }

    let validation = validate_sqlite_backup_path(&stage);
    if !validation.valid {
        return Err(validation
            .error
            .unwrap_or_else(|| "Bản sao lưu an toàn tạo ra không hợp lệ".into()));
    }

    fs::rename(&stage, &dest)
        .map_err(|e| format!("Không thể hoàn tất lưu bản sao lưu an toàn: {e}"))?;

    Ok(Some(BackupResult {
        destination_path: dest.to_string_lossy().into_owned(),
        size_bytes: validation.size_bytes,
        sha256: validation.sha256,
    }))
}

/// Create a verified `.pre_cloud_sync_<timestamp>.bak` safety backup of `live_db` inside `safety_dir`
/// without closing or interrupting live WAL connections.
pub async fn create_pre_sync_safety_backup_from_disk(
    live_db: &Path,
    safety_dir: &Path,
) -> Result<Option<BackupResult>, String> {
    create_tagged_safety_backup_from_disk(live_db, safety_dir, "pre_cloud_sync").await
}

pub async fn inspect_local_user_data_file(db_path: &Path) -> Result<LocalUserDataSummary, String> {
    if !db_path.exists() {
        return Ok(LocalUserDataSummary {
            exists: false,
            quotes_count: 0,
            custom_clients_count: 0,
            remnants_count: 0,
            has_user_data: false,
        });
    }

    let mut conn = snapshot_disk_db_to_memory(db_path).await?;
    let quotes_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM quotes")
        .fetch_one(&mut conn)
        .await
        .unwrap_or(0);
    let custom_clients_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM clients WHERE id != 'cash_sales'")
            .fetch_one(&mut conn)
            .await
            .unwrap_or(0);
    let remnants_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM material_remnants")
        .fetch_one(&mut conn)
        .await
        .unwrap_or(0);
    let _ = conn.close().await;

    Ok(LocalUserDataSummary {
        exists: true,
        quotes_count,
        custom_clients_count,
        remnants_count,
        has_user_data: quotes_count > 0 || custom_clients_count > 0 || remnants_count > 0,
    })
}

fn collect_paths_from_quote_json(val: &Value, out: &mut Vec<String>) {
    if let Some(files) = val.get("files").and_then(Value::as_array) {
        for item in files {
            if let Some(p) = item.get("path").and_then(Value::as_str) {
                if !p.trim().is_empty() {
                    out.push(p.trim().to_string());
                }
            }
            if let Some(op) = item.get("originalFilePath").and_then(Value::as_str) {
                if !op.trim().is_empty() {
                    out.push(op.trim().to_string());
                }
            }
        }
    }
    if let Some(sources) = val
        .get("nestingResult")
        .and_then(|n| n.get("itemSources"))
        .and_then(Value::as_array)
    {
        for src in sources {
            if let Some(p) = src.get("path").and_then(Value::as_str) {
                if !p.trim().is_empty() {
                    out.push(p.trim().to_string());
                }
            }
            if let Some(op) = src.get("originalFilePath").and_then(Value::as_str) {
                if !op.trim().is_empty() {
                    out.push(op.trim().to_string());
                }
            }
        }
    }
}

fn rewrite_paths_in_quote_json<F>(val: &mut Value, mut mapper: F) -> bool
where
    F: FnMut(&str) -> Option<String>,
{
    let mut changed = false;
    if let Some(files) = val.get_mut("files").and_then(Value::as_array_mut) {
        for item in files {
            for key in ["path", "originalFilePath"] {
                if let Some(cur) = item.get(key).and_then(Value::as_str).map(str::to_string) {
                    if let Some(next) = mapper(&cur) {
                        if next != cur {
                            item[key] = Value::String(next);
                            changed = true;
                        }
                    }
                }
            }
        }
    }
    if let Some(sources) = val
        .get_mut("nestingResult")
        .and_then(|n| n.get_mut("itemSources"))
        .and_then(Value::as_array_mut)
    {
        for src in sources {
            for key in ["path", "originalFilePath"] {
                if let Some(cur) = src.get(key).and_then(Value::as_str).map(str::to_string) {
                    if let Some(next) = mapper(&cur) {
                        if next != cur {
                            src[key] = Value::String(next);
                            changed = true;
                        }
                    }
                }
            }
        }
    }
    changed
}

fn canonicalize_single_path_for_fingerprint(raw_path: &str, cache_dir: &Path) -> Option<String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some((sha, leaf)) = parse_vfs_workspace_uri(trimmed) {
        let candidate = cache_dir.join(&sha).join(&leaf);
        if let Ok(bytes) = fs::read(&candidate) {
            return Some(format!("vfs://workspace/{}/{}", sha256_hex(&bytes), leaf));
        }
        return Some(format!("vfs://workspace/{sha}/{leaf}"));
    }
    let path_obj = Path::new(trimmed);
    if path_obj.is_absolute() {
        if let Ok(meta) = fs::symlink_metadata(path_obj) {
            if crate::is_regular_non_reparse(&meta)
                && meta.is_file()
                && meta.len() > 0
                && meta.len() <= MAX_SYNC_CAD_FILE_BYTES
            {
                if let Ok(bytes) = fs::read(path_obj) {
                    let leaf = path_obj
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("part.dxf");
                    if let Ok(safe_leaf) = sanitize_vfs_leaf_filename(leaf) {
                        return Some(format!(
                            "vfs://workspace/{}/{}",
                            sha256_hex(&bytes),
                            safe_leaf
                        ));
                    }
                }
            }
        }
    }
    None
}

/// Canonicalize a single quote JSON value for logical fingerprinting so `C:\...\cloud-vfs-cache\<sha>\part.dxf`
/// and `vfs://workspace/<sha>/part.dxf` produce the EXACT SAME logical hash when content matches!
fn canonicalize_quote_json_for_fingerprint(raw_json: &str, cache_dir: &Path) -> String {
    let Ok(mut parsed) = serde_json::from_str::<Value>(raw_json) else {
        return raw_json.to_string();
    };
    let _ = rewrite_paths_in_quote_json(&mut parsed, |p| {
        canonicalize_single_path_for_fingerprint(p, cache_dir)
    });
    serde_json::to_string(&parsed).unwrap_or_else(|_| raw_json.to_string())
}

/// Deterministic SHA-256 over business data + referenced local CAD/image file contents.
/// Eliminates spurious cloud uploads when opening Dashboard, running backups, or executing 0-row DML.
pub async fn compute_logical_db_fingerprint_from_conn(
    conn: &mut SqliteConnection,
    cache_dir: &Path,
) -> Result<String, String> {
    let mut hasher = Sha256::new();

    let scalar_queries: &[(&str, &str)] = &[
        (
            "company_info",
            "SELECT COALESCE(company_name,''), COALESCE(business_no,''), COALESCE(address_line1,''), COALESCE(address_line2,''), COALESCE(city,''), COALESCE(state,''), COALESCE(zip,''), COALESCE(country,''), COALESCE(phone,''), COALESCE(email,''), COALESCE(website,''), COALESCE(logo_path,'') FROM company_info ORDER BY id",
        ),
        (
            "settings",
            "SELECT key, value FROM settings WHERE key != 'last_backup_at' ORDER BY key",
        ),
        (
            "material_stock",
            "SELECT id, name, grade, CAST(thickness AS TEXT), CAST(sheet_width AS TEXT), CAST(sheet_max_length AS TEXT), CAST(price_per_kg AS TEXT), CAST(density AS TEXT), CAST(COALESCE(quantity_in_stock,0) AS TEXT), CAST(COALESCE(min_quantity,0) AS TEXT), CAST(COALESCE(cutting_speed,0) AS TEXT), CAST(COALESCE(pierce_time,0) AS TEXT), CAST(COALESCE(pierce_cost,0) AS TEXT), CAST(COALESCE(cut_price_per_meter,0) AS TEXT), CAST(COALESCE(is_active,1) AS TEXT) FROM material_stock ORDER BY id",
        ),
        (
            "material_remnants",
            "SELECT id, material_group, material_grade, CAST(material_thickness AS TEXT), CAST(width AS TEXT), CAST(height AS TEXT), CAST(quantity AS TEXT), COALESCE(label,''), CAST(is_remnant AS TEXT) FROM material_remnants ORDER BY id",
        ),
        (
            "machines",
            "SELECT id, name, CAST(hourly_rate AS TEXT), CAST(COALESCE(max_sheet_width,0) AS TEXT), CAST(COALESCE(max_sheet_length,0) AS TEXT), CAST(COALESCE(power_kw,0) AS TEXT), CAST(COALESCE(is_active,1) AS TEXT) FROM machines ORDER BY id",
        ),
        (
            "operations",
            "SELECT id, name, cost_type, CAST(cost AS TEXT), CAST(COALESCE(time_minutes,0) AS TEXT), COALESCE(description,''), CAST(COALESCE(is_active,1) AS TEXT) FROM operations ORDER BY id",
        ),
        (
            "clients",
            "SELECT id, company_name, COALESCE(phone,''), COALESCE(email,''), COALESCE(business_no,''), COALESCE(billing_address_line1,''), COALESCE(quote_prefix,'Q'), CAST(COALESCE(additional_price_markup,0) AS TEXT), CAST(COALESCE(additional_material_markup,0) AS TEXT), CAST(COALESCE(is_active,1) AS TEXT) FROM clients ORDER BY id",
        ),
        (
            "client_contacts",
            "SELECT id, client_id, name, COALESCE(phone,''), COALESCE(email,''), CAST(COALESCE(is_primary,0) AS TEXT) FROM client_contacts ORDER BY id",
        ),
        (
            "quote_counter",
            "SELECT prefix, CAST(last_number AS TEXT) FROM quote_counter ORDER BY prefix",
        ),
        (
            "tasks",
            "SELECT id, type, title, COALESCE(description,''), priority, status, COALESCE(quote_id,''), COALESCE(quote_name,''), COALESCE(client_name,'') FROM tasks ORDER BY id",
        ),
    ];

    for (tag, sql) in scalar_queries {
        hasher.update(format!("##TABLE:{tag}\n").as_bytes());
        let rows = sqlx::query(sql)
            .fetch_all(&mut *conn)
            .await
            .map_err(|e| format!("Lỗi đọc bảng '{tag}' khi tính chữ ký dữ liệu: {e}"))?;
        for r in rows {
            let col_count = r.len();
            for i in 0..col_count {
                let val: String = r.try_get(i).unwrap_or_default();
                if *tag == "company_info" && i == 11 && !val.is_empty() {
                    let canon_logo = canonicalize_single_path_for_fingerprint(&val, cache_dir)
                        .unwrap_or_else(|| val.clone());
                    hasher.update(canon_logo.as_bytes());
                } else {
                    hasher.update(val.as_bytes());
                }
                hasher.update(b"\x1f");
            }
            hasher.update(b"\n");
        }
    }

    hasher.update(b"##TABLE:quotes\n");
    let quote_rows = sqlx::query(
        "SELECT id, quote_number, COALESCE(client_id,''), COALESCE(status,''), CAST(COALESCE(validity_days,7) AS TEXT), CAST(COALESCE(price_markup,0) AS TEXT), CAST(COALESCE(material_markup,0) AS TEXT), CAST(COALESCE(tax_rate,0) AS TEXT), CAST(COALESCE(discount,0) AS TEXT), CAST(COALESCE(hidden_discount,0) AS TEXT), CAST(COALESCE(subtotal,0) AS TEXT), CAST(COALESCE(total,0) AS TEXT), COALESCE(notes,''), COALESCE(reference,''), COALESCE(data,''), COALESCE(production_status,''), CAST(COALESCE(deleted,0) AS TEXT) FROM quotes ORDER BY id",
    )
    .fetch_all(&mut *conn)
    .await
    .map_err(|e| format!("Lỗi đọc bảng quotes khi tính chữ ký dữ liệu: {e}"))?;

    for r in quote_rows {
        for i in 0..17 {
            let raw_val: String = r.try_get(i).unwrap_or_default();
            if i == 14 && !raw_val.is_empty() {
                let canon = canonicalize_quote_json_for_fingerprint(&raw_val, cache_dir);
                hasher.update(canon.as_bytes());
            } else {
                hasher.update(raw_val.as_bytes());
            }
            hasher.update(b"\x1f");
        }
        hasher.update(b"\n");
    }

    hasher.update(b"##TABLE:quote_revisions\n");
    let rev_rows = sqlx::query(
        "SELECT id, quote_id, CAST(revision_number AS TEXT), COALESCE(data,''), CAST(total AS TEXT), COALESCE(change_summary,'') FROM quote_revisions ORDER BY id",
    )
    .fetch_all(&mut *conn)
    .await
    .map_err(|e| format!("Lỗi đọc bảng quote_revisions khi tính chữ ký dữ liệu: {e}"))?;

    for r in rev_rows {
        for i in 0..6 {
            let raw_val: String = r.try_get(i).unwrap_or_default();
            if i == 3 && !raw_val.is_empty() {
                let canon = canonicalize_quote_json_for_fingerprint(&raw_val, cache_dir);
                hasher.update(canon.as_bytes());
            } else {
                hasher.update(raw_val.as_bytes());
            }
            hasher.update(b"\x1f");
        }
        hasher.update(b"\n");
    }

    let digest = hasher.finalize();
    Ok(digest.iter().map(|b| format!("{b:02x}")).collect())
}

#[derive(Debug, Clone)]
pub struct PreparedCloudUploadBlob {
    pub sha256: String,
    #[allow(dead_code)]
    pub vfs_path: String,
    pub content_type: &'static str,
    pub bytes: Vec<u8>,
}

/// Normalize local Windows paths (`C:\...\part.dxf`, images, or cached VFS paths) inside an
/// exported `:memory:` DB into `vfs://workspace/<sha256>/<safe_leaf>` and populate `_scq_vfs_manifest`
/// strictly with actively referenced & verified blobs (pruning stale/deleted orphan manifest rows).
pub async fn prepare_memory_db_for_cloud_export(
    conn: &mut SqliteConnection,
    cache_dir: &Path,
) -> Result<Vec<PreparedCloudUploadBlob>, String> {
    let mut blobs_by_sha = BTreeMap::<String, PreparedCloudUploadBlob>::new();
    let mut previous_manifest_lookup = HashMap::<String, (String, i64)>::new();
    let mut exported_manifest = BTreeMap::<String, (String, i64)>::new();

    // Read previous manifest ONLY for resolving `vfs://` URIs whose content was edited on Web
    for row in sqlx::query("SELECT vfs_path, sha256, size_bytes FROM _scq_vfs_manifest")
        .fetch_all(&mut *conn)
        .await
        .unwrap_or_default()
    {
        let vp: String = row.try_get(0).unwrap_or_default();
        let sha: String = row.try_get::<String, _>(1).unwrap_or_default().to_ascii_lowercase();
        let sz: i64 = row.try_get(2).unwrap_or(0);
        if !vp.is_empty() && is_hex_sha256(&sha) {
            previous_manifest_lookup.insert(vp, (sha, sz));
        }
    }

    let mut resolve_path_to_vfs = |raw_path: &str| -> Option<String> {
        let trimmed = raw_path.trim();
        if trimmed.is_empty() {
            return None;
        }

        // Case 1: Already a `vfs://workspace/<sha>/<leaf>` URI
        if let Some((uri_sha, safe_leaf)) = parse_vfs_workspace_uri(trimmed) {
            let effective_cached_sha = previous_manifest_lookup
                .get(trimmed)
                .map(|(s, _)| s.clone())
                .unwrap_or_else(|| uri_sha.clone());
            let disk_candidate = cache_dir.join(&effective_cached_sha).join(&safe_leaf);
            let fallback_candidate = cache_dir.join(&uri_sha).join(&safe_leaf);
            let chosen_disk = if disk_candidate.exists() {
                Some(disk_candidate)
            } else if fallback_candidate.exists() {
                Some(fallback_candidate)
            } else {
                None
            };

            if let Some(disk_file) = chosen_disk {
                if let Ok(bytes) = fs::read(&disk_file) {
                    if !bytes.is_empty() && (bytes.len() as u64) <= MAX_SYNC_CAD_FILE_BYTES {
                        let actual_sha = sha256_hex(&bytes);
                        let vfs_uri = format!("vfs://workspace/{actual_sha}/{safe_leaf}");
                        let _ = write_verified_vfs_cache_blob(
                            cache_dir,
                            &actual_sha,
                            &safe_leaf,
                            &bytes,
                        );
                        exported_manifest.insert(
                            vfs_uri.clone(),
                            (actual_sha.clone(), bytes.len() as i64),
                        );
                        blobs_by_sha
                            .entry(actual_sha.clone())
                            .or_insert_with(|| PreparedCloudUploadBlob {
                                sha256: actual_sha,
                                vfs_path: vfs_uri.clone(),
                                content_type: infer_content_type(&safe_leaf),
                                bytes,
                            });
                        return Some(vfs_uri);
                    }
                }
            }
            return Some(trimmed.to_string());
        }

        // Case 2: Local Windows filesystem path (`C:\...\*.dxf`, `*.png`, `*.jpg`, `*.jpeg`, `*.webp`)
        let Ok(valid_path) =
            crate::validate_local_non_unc_file_path(trimmed, "file CAD/ảnh đồng bộ", true)
        else {
            return None;
        };
        let Ok(meta) = fs::symlink_metadata(&valid_path) else {
            return None;
        };
        if !crate::is_regular_non_reparse(&meta)
            || !meta.is_file()
            || meta.len() == 0
            || meta.len() > MAX_SYNC_CAD_FILE_BYTES
        {
            return None;
        }
        let leaf = valid_path.file_name()?.to_str()?;
        let safe_leaf = sanitize_vfs_leaf_filename(leaf).ok()?;
        let bytes = fs::read(&valid_path).ok()?;
        let sha = sha256_hex(&bytes);
        let vfs_uri = format!("vfs://workspace/{sha}/{safe_leaf}");

        // Populate local cache too so subsequent reads/comparisons hit cache in O(1)
        let _ = write_verified_vfs_cache_blob(cache_dir, &sha, &safe_leaf, &bytes);

        exported_manifest.insert(vfs_uri.clone(), (sha.clone(), bytes.len() as i64));
        blobs_by_sha
            .entry(sha.clone())
            .or_insert_with(|| PreparedCloudUploadBlob {
                sha256: sha,
                vfs_path: vfs_uri.clone(),
                content_type: infer_content_type(&safe_leaf),
                bytes,
            });
        Some(vfs_uri)
    };

    // 1. Rewrite `quotes.data`
    let quote_rows = sqlx::query("SELECT id, data FROM quotes WHERE data IS NOT NULL")
        .fetch_all(&mut *conn)
        .await
        .map_err(|e| format!("Lỗi đọc quotes khi chuẩn bị đồng bộ: {e}"))?;
    for row in quote_rows {
        let id: String = row.try_get(0).unwrap_or_default();
        let data_str: String = row.try_get(1).unwrap_or_default();
        let Ok(mut json_val) = serde_json::from_str::<Value>(&data_str) else {
            continue;
        };
        if rewrite_paths_in_quote_json(&mut json_val, &mut resolve_path_to_vfs) {
            let next_data = serde_json::to_string(&json_val)
                .map_err(|e| format!("Lỗi tuần tự hóa JSON báo giá '{id}': {e}"))?;
            sqlx::query("UPDATE quotes SET data = ? WHERE id = ?")
                .bind(next_data)
                .bind(id)
                .execute(&mut *conn)
                .await
                .map_err(|e| format!("Lỗi cập nhật đường dẫn VFS cho báo giá: {e}"))?;
        }
    }

    // 2. Rewrite `quote_revisions.data`
    let rev_rows = sqlx::query("SELECT id, data FROM quote_revisions WHERE data IS NOT NULL")
        .fetch_all(&mut *conn)
        .await
        .unwrap_or_default();
    for row in rev_rows {
        let id: String = row.try_get(0).unwrap_or_default();
        let data_str: String = row.try_get(1).unwrap_or_default();
        let Ok(mut json_val) = serde_json::from_str::<Value>(&data_str) else {
            continue;
        };
        if rewrite_paths_in_quote_json(&mut json_val, &mut resolve_path_to_vfs) {
            if let Ok(next_data) = serde_json::to_string(&json_val) {
                let _ = sqlx::query("UPDATE quote_revisions SET data = ? WHERE id = ?")
                    .bind(next_data)
                    .bind(id)
                    .execute(&mut *conn)
                    .await;
            }
        }
    }

    // 3. Rewrite `company_info.logo_path` if present
    let logo_rows =
        sqlx::query("SELECT id, logo_path FROM company_info WHERE logo_path IS NOT NULL")
            .fetch_all(&mut *conn)
            .await
            .unwrap_or_default();
    for row in logo_rows {
        let id: i64 = row.try_get(0).unwrap_or(0);
        let logo: String = row.try_get(1).unwrap_or_default();
        if let Some(next_logo) = resolve_path_to_vfs(&logo) {
            if next_logo != logo {
                let _ = sqlx::query("UPDATE company_info SET logo_path = ? WHERE id = ?")
                    .bind(next_logo)
                    .bind(id)
                    .execute(&mut *conn)
                    .await;
            }
        }
    }

    // 4. Replace `_scq_vfs_manifest` inside exported `:memory:` DB with ONLY active verified blobs
    sqlx::query("DELETE FROM _scq_vfs_manifest")
        .execute(&mut *conn)
        .await
        .map_err(|e| format!("Lỗi làm sạch _scq_vfs_manifest khi xuất đám mây: {e}"))?;

    let now_sec = chrono::Utc::now().timestamp();
    for (vfs_path, (sha, sz)) in &exported_manifest {
        sqlx::query(
            r#"
            INSERT INTO _scq_vfs_manifest (vfs_path, sha256, size_bytes, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(vfs_path) DO UPDATE SET
                sha256 = excluded.sha256,
                size_bytes = excluded.size_bytes,
                updated_at = excluded.updated_at
            "#,
        )
        .bind(vfs_path)
        .bind(sha)
        .bind(*sz)
        .bind(now_sec)
        .execute(&mut *conn)
        .await
        .map_err(|e| format!("Lỗi cập nhật _scq_vfs_manifest: {e}"))?;
    }

    Ok(blobs_by_sha.into_values().collect())
}

/// Collect all `(vfs_path -> effective_sha256, safe_leaf, required_by_manifest)` entries from
/// an incoming Cloud SQLite `:memory:` DB, materialize blobs into `cache_dir`, and rewrite
/// `vfs://workspace/...` references to real local Windows paths!
pub async fn materialize_vfs_and_rewrite_db_for_desktop<F, Fut>(
    conn: &mut SqliteConnection,
    cache_dir: &Path,
    mut fetch_blob: F,
) -> Result<(usize, Vec<String>), String>
where
    F: FnMut(String) -> Fut,
    Fut: std::future::Future<Output = Result<Option<Vec<u8>>, String>>,
{
    // Map `vfs_path -> (effective_sha256, safe_leaf, is_in_manifest)`
    let mut vfs_targets = BTreeMap::<String, (String, String, bool)>::new();

    for row in sqlx::query("SELECT vfs_path, sha256 FROM _scq_vfs_manifest")
        .fetch_all(&mut *conn)
        .await
        .unwrap_or_default()
    {
        let vp: String = row.try_get(0).unwrap_or_default();
        let manifest_sha: String = row
            .try_get::<String, _>(1)
            .unwrap_or_default()
            .to_ascii_lowercase();
        if let Some((_url_sha, safe_leaf)) = parse_vfs_workspace_uri(&vp) {
            if is_hex_sha256(&manifest_sha) {
                vfs_targets.insert(vp, (manifest_sha, safe_leaf, true));
            }
        }
    }

    let mut discovered_paths = Vec::<String>::new();
    for row in sqlx::query("SELECT data FROM quotes WHERE data IS NOT NULL")
        .fetch_all(&mut *conn)
        .await
        .unwrap_or_default()
    {
        let data_str: String = row.try_get(0).unwrap_or_default();
        if let Ok(val) = serde_json::from_str::<Value>(&data_str) {
            collect_paths_from_quote_json(&val, &mut discovered_paths);
        }
    }
    for row in sqlx::query("SELECT data FROM quote_revisions WHERE data IS NOT NULL")
        .fetch_all(&mut *conn)
        .await
        .unwrap_or_default()
    {
        let data_str: String = row.try_get(0).unwrap_or_default();
        if let Ok(val) = serde_json::from_str::<Value>(&data_str) {
            collect_paths_from_quote_json(&val, &mut discovered_paths);
        }
    }
    for row in sqlx::query("SELECT logo_path FROM company_info WHERE logo_path IS NOT NULL")
        .fetch_all(&mut *conn)
        .await
        .unwrap_or_default()
    {
        let lp: String = row.try_get(0).unwrap_or_default();
        if !lp.trim().is_empty() {
            discovered_paths.push(lp.trim().to_string());
        }
    }

    for p in discovered_paths {
        if vfs_targets.contains_key(&p) {
            continue;
        }
        if let Some((url_sha, safe_leaf)) = parse_vfs_workspace_uri(&p) {
            vfs_targets.insert(p, (url_sha, safe_leaf, false));
        }
    }

    // Download each unique SHA-256 at most once (skipping blobs already verified in local disk cache!)
    let mut downloaded_by_sha = HashMap::<String, Vec<u8>>::new();
    let mut unique_shas = BTreeMap::<String, (String, bool)>::new();
    for (_vp, (sha, leaf, required)) in &vfs_targets {
        let entry = unique_shas
            .entry(sha.clone())
            .or_insert_with(|| (leaf.clone(), *required));
        if *required {
            entry.1 = true;
        }
    }

    let mut materialized_count = 0usize;
    let mut vfs_to_immutable_cache_path = HashMap::<String, String>::new();
    let mut vfs_to_resolved_blob = HashMap::<String, (String, String)>::new();

    for (sha, (sample_leaf, required_in_manifest)) in &unique_shas {
        let existing_candidate = cache_dir.join(sha).join(sample_leaf);
        let mut already_valid_bytes: Option<Vec<u8>> = None;
        if existing_candidate.exists() {
            if let Ok(disk_bytes) = fs::read(&existing_candidate) {
                if sha256_hex(&disk_bytes) == *sha {
                    already_valid_bytes = Some(disk_bytes);
                }
            }
        }

        if let Some(bytes) = already_valid_bytes {
            downloaded_by_sha.insert(sha.clone(), bytes);
        } else {
            match fetch_blob(sha.clone()).await? {
                Some(bytes) => {
                    let actual_sha = sha256_hex(&bytes);
                    if actual_sha != *sha {
                        return Err(format!(
                            "File CAD tải từ đám mây không khớp chữ ký SHA-256 ({} != {})",
                            &actual_sha[..12],
                            &sha[..12]
                        ));
                    }
                    downloaded_by_sha.insert(sha.clone(), bytes);
                }
                None if !*required_in_manifest => {
                    continue;
                }
                None => {
                    return Err(format!(
                        "Không tìm thấy file CAD bắt buộc trên đám mây (SHA-256: {}...)",
                        &sha[..12]
                    ));
                }
            }
        }
    }

    for (vfs_path, (sha, safe_leaf, _req)) in &vfs_targets {
        if let Some(bytes) = downloaded_by_sha.get(sha) {
            let local_file = write_verified_vfs_cache_blob(cache_dir, sha, safe_leaf, bytes)?;
            vfs_to_immutable_cache_path
                .insert(vfs_path.clone(), local_file.to_string_lossy().into_owned());
            vfs_to_resolved_blob.insert(vfs_path.clone(), (sha.clone(), safe_leaf.clone()));
            materialized_count += 1;
        }
    }

    let work_root = cache_dir
        .parent()
        .unwrap_or(cache_dir)
        .join("cloud-workspace-files");

    // Rewrite `vfs://workspace/...` inside `:memory:` DB to isolated per-quote local Windows paths
    // so in-place edits (`write_dxf_file` / `replace_cad_file`) never mutate other quotes or cache!
    let quote_rows = sqlx::query("SELECT id, data FROM quotes WHERE data IS NOT NULL")
        .fetch_all(&mut *conn)
        .await
        .map_err(|e| format!("Lỗi đọc quotes khi ánh xạ đường dẫn cục bộ: {e}"))?;
    for row in quote_rows {
        let id: String = row.try_get(0).unwrap_or_default();
        let data_str: String = row.try_get(1).unwrap_or_default();
        let Ok(mut json_val) = serde_json::from_str::<Value>(&data_str) else {
            continue;
        };
        let mut mapper_err: Option<String> = None;
        let changed = rewrite_paths_in_quote_json(&mut json_val, |p| {
            let Some((sha, safe_leaf)) = vfs_to_resolved_blob.get(p) else {
                return None;
            };
            let Some(bytes) = downloaded_by_sha.get(sha) else {
                return None;
            };
            match write_isolated_working_file(&work_root, &id, sha, safe_leaf, bytes) {
                Ok(isolated_path) => Some(isolated_path.to_string_lossy().into_owned()),
                Err(e) => {
                    mapper_err = Some(e);
                    None
                }
            }
        });
        if let Some(err) = mapper_err {
            return Err(err);
        }
        if changed {
            let next_data = serde_json::to_string(&json_val)
                .map_err(|e| format!("Lỗi lưu JSON báo giá '{id}': {e}"))?;
            sqlx::query("UPDATE quotes SET data = ? WHERE id = ?")
                .bind(next_data)
                .bind(id)
                .execute(&mut *conn)
                .await
                .map_err(|e| format!("Lỗi cập nhật đường dẫn cục bộ cho báo giá: {e}"))?;
        }
    }

    // Historical `quote_revisions` point to the immutable `cloud-vfs-cache/<sha>/<leaf>`
    let rev_rows = sqlx::query("SELECT id, data FROM quote_revisions WHERE data IS NOT NULL")
        .fetch_all(&mut *conn)
        .await
        .unwrap_or_default();
    for row in rev_rows {
        let id: String = row.try_get(0).unwrap_or_default();
        let data_str: String = row.try_get(1).unwrap_or_default();
        let Ok(mut json_val) = serde_json::from_str::<Value>(&data_str) else {
            continue;
        };
        if rewrite_paths_in_quote_json(&mut json_val, |p| {
            vfs_to_immutable_cache_path.get(p).cloned()
        }) {
            if let Ok(next_data) = serde_json::to_string(&json_val) {
                let _ = sqlx::query("UPDATE quote_revisions SET data = ? WHERE id = ?")
                    .bind(next_data)
                    .bind(id)
                    .execute(&mut *conn)
                    .await;
            }
        }
    }

    let logo_rows =
        sqlx::query("SELECT id, logo_path FROM company_info WHERE logo_path IS NOT NULL")
            .fetch_all(&mut *conn)
            .await
            .unwrap_or_default();
    for row in logo_rows {
        let id: i64 = row.try_get(0).unwrap_or(0);
        let lp: String = row.try_get(1).unwrap_or_default();
        if let Some((sha, safe_leaf)) = vfs_to_resolved_blob.get(lp.trim()) {
            if let Some(bytes) = downloaded_by_sha.get(sha) {
                let local_lp =
                    write_isolated_working_file(&work_root, "_company", sha, safe_leaf, bytes)?;
                let _ = sqlx::query("UPDATE company_info SET logo_path = ? WHERE id = ?")
                    .bind(local_lp.to_string_lossy().as_ref())
                    .bind(id)
                    .execute(&mut *conn)
                    .await;
            }
        }
    }

    let cached_hashes: Vec<String> = downloaded_by_sha.into_keys().collect();
    Ok((materialized_count, cached_hashes))
}

fn build_http_client(timeout_secs: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .connect_timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| format!("Không thể khởi tạo kết nối HTTPS: {e}"))
}

fn validate_saas_endpoint(endpoint: &str) -> Result<String, String> {
    let trimmed = endpoint.trim();
    if !trimmed.starts_with("/saas/") || trimmed.contains("..") || trimmed.contains("://") {
        return Err("Endpoint đồng bộ đám mây không hợp lệ".into());
    }
    Ok(format!("{}{}", resolve_saas_server_url(), trimmed))
}

async fn close_tauri_sql_plugin_pool(app: &tauri::AppHandle) {
    if let Some(instances) = app.try_state::<tauri_plugin_sql::DbInstances>() {
        let mut guard = instances.0.write().await;
        if let Some(pool) = guard.remove("sqlite:smart_cut_quote.db") {
            drop(pool);
        }
    }
}

/// Run an async SQLite / HTTP workflow on a dedicated worker thread and await its result
/// cleanly on Tauri's async runtime (avoids rustc HRTB `Send`/`Executor` lifetime limitations
/// on `&mut SqliteConnection` inside `#[tauri::command]` futures and keeps heavy GZIP/SHA-256
/// work off Tokio's main reactor threads).
async fn run_isolated_async<T, F, Fut>(work: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Fut + Send + 'static,
    Fut: std::future::Future<Output = Result<T, String>>,
{
    let handle = std::thread::spawn(move || tauri::async_runtime::block_on(work()));
    tauri::async_runtime::spawn_blocking(move || {
        handle
            .join()
            .map_err(|_| "Tác vụ đồng bộ đám mây gặp lỗi bất ngờ (thread panic)".to_string())?
    })
    .await
    .map_err(|e| format!("Lỗi điều phối tác vụ đồng bộ: {e}"))?
}

#[tauri::command]
pub async fn saas_api_json(
    endpoint: String,
    method: String,
    token: Option<String>,
    body_json: Option<String>,
) -> Result<SaasJsonHttpResponse, String> {
    run_isolated_async(move || async move {
        let url = validate_saas_endpoint(&endpoint)?;
        let client = build_http_client(25)?;
        let upper_method = method.trim().to_ascii_uppercase();

        let mut req = match upper_method.as_str() {
            "GET" => client.get(&url),
            "POST" => client.post(&url),
            "PATCH" => client.patch(&url),
            "DELETE" => client.delete(&url),
            _ => return Err(format!("Phương thức HTTP không được hỗ trợ: {upper_method}")),
        };

        if let Some(tok) = token.as_ref().map(|s| s.trim()).filter(|s| !s.is_empty()) {
            req = req.header("Authorization", format!("Bearer {tok}"));
        }
        if let Some(body) = body_json {
            req = req.header("Content-Type", "application/json").body(body);
        }

        let resp = req
            .send()
            .await
            .map_err(|e| format!("NETWORK_ERROR: Không kết nối được máy chủ đám mây: {e}"))?;

        let status = resp.status().as_u16();
        let body = resp
            .text()
            .await
            .map_err(|e| format!("NETWORK_ERROR: Không đọc được phản hồi từ đám mây: {e}"))?;

        Ok(SaasJsonHttpResponse { status, body })
    })
    .await
}

#[tauri::command]
pub async fn inspect_local_database_for_sync(
    app: tauri::AppHandle,
) -> Result<LocalUserDataSummary, String> {
    let db_path = resolve_db_path(&app)?;
    run_isolated_async(move || async move { inspect_local_user_data_file(&db_path).await }).await
}

#[tauri::command]
pub async fn compute_desktop_db_fingerprint(app: tauri::AppHandle) -> Result<String, String> {
    let db_path = resolve_db_path(&app)?;
    let cache_dir = resolve_cloud_vfs_cache_dir(&app)?;
    run_isolated_async(move || async move {
        let mut mem_conn = snapshot_disk_db_to_memory(&db_path).await?;
        let fp = compute_logical_db_fingerprint_from_conn(&mut mem_conn, &cache_dir).await?;
        let _ = mem_conn.close().await;
        Ok(fp)
    })
    .await
}

#[tauri::command]
pub async fn create_cloud_sync_safety_backup(
    app: tauri::AppHandle,
) -> Result<Option<BackupResult>, String> {
    let db_path = resolve_db_path(&app)?;
    let safety_dir = resolve_safety_backup_dir(&app)?;
    run_isolated_async(move || async move {
        create_pre_sync_safety_backup_from_disk(&db_path, &safety_dir).await
    })
    .await
}

#[tauri::command]
pub async fn push_desktop_workspace_to_cloud(
    app: tauri::AppHandle,
    token: String,
    expected_revision: u64,
    known_uploaded_hashes: Vec<String>,
    take_safety_backup: bool,
) -> Result<DesktopPushOutcome, String> {
    let clean_token = token.trim().to_string();
    if clean_token.is_empty() {
        return Err("Thiếu token xác thực phiên đám mây".into());
    }

    let db_path = resolve_db_path(&app)?;
    let safety_dir = resolve_safety_backup_dir(&app)?;
    let cache_dir = resolve_cloud_vfs_cache_dir(&app)?;

    run_isolated_async(move || async move {
        let safety_backup_path = if take_safety_backup {
            create_pre_sync_safety_backup_from_disk(&db_path, &safety_dir)
                .await?
                .map(|b| b.destination_path)
        } else {
            None
        };

        let mut mem_conn = snapshot_disk_db_to_memory(&db_path).await?;
        let logical_fingerprint =
            compute_logical_db_fingerprint_from_conn(&mut mem_conn, &cache_dir).await?;
        let upload_blobs = prepare_memory_db_for_cloud_export(&mut mem_conn, &cache_dir).await?;
        let sqlite_bytes = serialize_memory_db(&mut mem_conn).await?;
        let _ = mem_conn.close().await;

        let gz_bytes = gzip_compress_bytes(&sqlite_bytes)?;
        let client = build_http_client(60)?;
        let base_url = resolve_saas_server_url();

        let mut known_set: HashSet<String> = known_uploaded_hashes
            .into_iter()
            .map(|h| h.to_ascii_lowercase())
            .collect();

        // 1. Upload any un-uploaded CAD/image blobs by SHA-256
        for blob in upload_blobs {
            if known_set.contains(&blob.sha256) {
                continue;
            }
            let file_url = format!("{base_url}/saas/workspace/files/{}", blob.sha256);
            let resp = match client
                .put(&file_url)
                .header("Authorization", format!("Bearer {clean_token}"))
                .header("Content-Type", blob.content_type)
                .body(blob.bytes)
                .send()
                .await
            {
                Ok(r) => r,
                Err(e) => {
                    return Ok(DesktopPushOutcome::NetworkError {
                        message: format!("NETWORK_ERROR: Tải file CAD lên đám mây thất bại: {e}"),
                        uploaded_hashes: known_set.into_iter().collect(),
                        safety_backup_path,
                    });
                }
            };

            let status = resp.status().as_u16();
            if !(200..300).contains(&status) {
                let text = resp.text().await.unwrap_or_default();
                let code = serde_json::from_str::<Value>(&text)
                    .ok()
                    .and_then(|v| v.get("error").and_then(Value::as_str).map(str::to_string))
                    .unwrap_or_else(|| format!("http_{status}"));
                return Ok(DesktopPushOutcome::HttpError {
                    status,
                    code,
                    uploaded_hashes: known_set.into_iter().collect(),
                    safety_backup_path,
                });
            }
            known_set.insert(blob.sha256);
        }

        // 2. Upload gzipped SQLite snapshot with optimistic lock `X-Expected-Revision`
        let db_url = format!("{base_url}/saas/workspace/db");
        let resp = match client
            .put(&db_url)
            .header("Authorization", format!("Bearer {clean_token}"))
            .header("Content-Type", "application/gzip")
            .header("X-Expected-Revision", expected_revision.to_string())
            .body(gz_bytes.clone())
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => {
                return Ok(DesktopPushOutcome::NetworkError {
                    message: format!(
                        "NETWORK_ERROR: Đồng bộ cơ sở dữ liệu lên đám mây thất bại: {e}"
                    ),
                    uploaded_hashes: known_set.into_iter().collect(),
                    safety_backup_path,
                });
            }
        };

        let status = resp.status().as_u16();
        let body_text = resp.text().await.unwrap_or_default();
        let json_val = serde_json::from_str::<Value>(&body_text).unwrap_or(Value::Null);

        if status == 409 {
            let expected_rev = json_val
                .get("expected_revision")
                .and_then(Value::as_i64)
                .unwrap_or(expected_revision as i64);
            let latest_rev = json_val
                .get("latest_revision")
                .and_then(Value::as_i64)
                .unwrap_or((expected_revision + 1) as i64);
            let latest_sha = json_val
                .get("latest_sha256")
                .and_then(Value::as_str)
                .map(str::to_string);
            let updated_at = json_val
                .get("updated_at")
                .and_then(Value::as_i64)
                .unwrap_or_else(|| chrono::Utc::now().timestamp());

            return Ok(DesktopPushOutcome::Conflict {
                expected_revision: expected_rev,
                latest_revision: latest_rev,
                latest_sha256: latest_sha,
                updated_at,
                uploaded_hashes: known_set.into_iter().collect(),
                safety_backup_path,
            });
        }

        if !(200..300).contains(&status) {
            let code = json_val
                .get("error")
                .and_then(Value::as_str)
                .map(str::to_string)
                .unwrap_or_else(|| format!("http_{status}"));
            return Ok(DesktopPushOutcome::HttpError {
                status,
                code,
                uploaded_hashes: known_set.into_iter().collect(),
                safety_backup_path,
            });
        }

        let db_revision = json_val
            .get("db_revision")
            .and_then(Value::as_i64)
            .unwrap_or((expected_revision + 1) as i64);
        let db_sha256 = json_val
            .get("db_sha256")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(|| sha256_hex(&gz_bytes));
        let db_size_bytes = json_val
            .get("db_size_bytes")
            .and_then(Value::as_i64)
            .unwrap_or(gz_bytes.len() as i64);
        let storage_used_bytes = json_val
            .get("storage_used_bytes")
            .and_then(Value::as_i64)
            .unwrap_or(0);
        let updated_at = json_val
            .get("updated_at")
            .and_then(Value::as_i64)
            .unwrap_or_else(|| chrono::Utc::now().timestamp());

        Ok(DesktopPushOutcome::Ok {
            db_revision,
            db_sha256,
            db_size_bytes,
            storage_used_bytes,
            updated_at,
            logical_fingerprint,
            uploaded_hashes: known_set.into_iter().collect(),
            safety_backup_path,
        })
    })
    .await
}

#[tauri::command]
pub async fn pull_cloud_workspace_to_desktop(
    app: tauri::AppHandle,
    token: String,
    expected_min_revision: u64,
    take_safety_backup: bool,
) -> Result<DesktopPullOutcome, String> {
    let clean_token = token.trim().to_string();
    if clean_token.is_empty() {
        return Err("Thiếu token xác thực phiên đám mây".into());
    }

    let db_path = resolve_db_path(&app)?;
    let safety_dir = resolve_safety_backup_dir(&app)?;
    let cache_dir = resolve_cloud_vfs_cache_dir(&app)?;
    let app_clone = app.clone();

    run_isolated_async(move || async move {
        let client = build_http_client(60)?;
        let base_url = resolve_saas_server_url();

        // 1. Download remote gzipped SQLite BEFORE touching live DB
        let db_url = format!("{base_url}/saas/workspace/db");
        let resp = client
            .get(&db_url)
            .header("Authorization", format!("Bearer {clean_token}"))
            .send()
            .await
            .map_err(|e| format!("NETWORK_ERROR: Không thể tải dữ liệu đám mây: {e}"))?;

        let status = resp.status().as_u16();
        if status == 404 {
            let text = resp.text().await.unwrap_or_default();
            let err_code = serde_json::from_str::<Value>(&text)
                .ok()
                .and_then(|v| v.get("error").and_then(Value::as_str).map(str::to_string));

            if err_code.as_deref() == Some("workspace_db_empty") && expected_min_revision == 0 {
                let mut empty_mem = SqliteConnectOptions::new()
                    .in_memory(true)
                    .connect()
                    .await
                    .map_err(|e| format!("Lỗi khởi tạo SQLite rỗng: {e}"))?;
                reconcile_migrations_in_db(&mut empty_mem).await?;
                let fp =
                    compute_logical_db_fingerprint_from_conn(&mut empty_mem, &cache_dir).await?;
                let safety_backup_path = if take_safety_backup {
                    create_pre_sync_safety_backup_from_disk(&db_path, &safety_dir)
                        .await?
                        .map(|b| b.destination_path)
                } else {
                    None
                };
                close_tauri_sql_plugin_pool(&app_clone).await;
                commit_memory_db_to_disk(&mut empty_mem, &db_path).await?;
                let _ = empty_mem.close().await;
                return Ok(DesktopPullOutcome {
                    kind: "ok".into(),
                    status: 200,
                    error_code: None,
                    db_revision: 0,
                    materialized_files: 0,
                    logical_fingerprint: fp,
                    cached_hashes: Vec::new(),
                    safety_backup_path,
                });
            }

            return Ok(DesktopPullOutcome {
                kind: "http_error".into(),
                status: 404,
                error_code: Some(err_code.unwrap_or_else(|| "workspace_db_not_found".into())),
                db_revision: 0,
                materialized_files: 0,
                logical_fingerprint: String::new(),
                cached_hashes: Vec::new(),
                safety_backup_path: None,
            });
        }

        if !(200..300).contains(&status) {
            let text = resp.text().await.unwrap_or_default();
            let err_code = serde_json::from_str::<Value>(&text)
                .ok()
                .and_then(|v| v.get("error").and_then(Value::as_str).map(str::to_string))
                .unwrap_or_else(|| format!("http_{status}"));
            return Ok(DesktopPullOutcome {
                kind: "http_error".into(),
                status,
                error_code: Some(err_code),
                db_revision: 0,
                materialized_files: 0,
                logical_fingerprint: String::new(),
                cached_hashes: Vec::new(),
                safety_backup_path: None,
            });
        }

        let header_rev = resp
            .headers()
            .get("x-db-revision")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<i64>().ok())
            .unwrap_or(expected_min_revision as i64);
        let header_sha = resp
            .headers()
            .get("x-db-sha256")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.trim().to_ascii_lowercase());

        let gz_bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("NETWORK_ERROR: Đứt kết nối khi tải bản chụp SQLite: {e}"))?;

        if let Some(expected_sha) = header_sha.as_deref().filter(|s| !s.is_empty()) {
            let actual_gz_sha = sha256_hex(&gz_bytes);
            if actual_gz_sha != expected_sha {
                return Err(
                    "Mã kiểm tra toàn vẹn SHA-256 của bản chụp đám mây không khớp".into(),
                );
            }
        }

        // 2. Decompress, validate integrity & migrations, and materialize all VFS CAD/image blobs BEFORE touching live DB!
        let sqlite_bytes = gzip_decompress_bounded(&gz_bytes, MAX_UNCOMPRESSED_SQLITE_BYTES)?;
        let mut mem_conn = deserialize_bytes_to_memory_db(&sqlite_bytes).await?;

        let token_clone = clean_token.clone();
        let base_clone = base_url.clone();
        let client_clone = client.clone();

        let (materialized_files, cached_hashes) =
            materialize_vfs_and_rewrite_db_for_desktop(&mut mem_conn, &cache_dir, move |sha| {
                let c = client_clone.clone();
                let b = base_clone.clone();
                let t = token_clone.clone();
                async move {
                    let url = format!("{b}/saas/workspace/files/{sha}");
                    let r = c
                        .get(&url)
                        .header("Authorization", format!("Bearer {t}"))
                        .send()
                        .await
                        .map_err(|e| {
                            format!("NETWORK_ERROR: Không tải được file CAD ({sha}): {e}")
                        })?;
                    if r.status().as_u16() == 404 {
                        return Ok(None);
                    }
                    if !r.status().is_success() {
                        return Err(format!(
                            "Lỗi tải file CAD từ đám mây (HTTP {})",
                            r.status().as_u16()
                        ));
                    }
                    let raw = r
                        .bytes()
                        .await
                        .map_err(|e| format!("NETWORK_ERROR: Lỗi đọc luồng file CAD: {e}"))?;
                    if (raw.len() as u64) > MAX_SYNC_CAD_FILE_BYTES {
                        return Err("File CAD tải về vượt quá giới hạn 50 MB".into());
                    }
                    Ok(Some(raw.to_vec()))
                }
            })
            .await?;

        check_sqlite_integrity(&mut mem_conn).await?;
        let logical_fingerprint =
            compute_logical_db_fingerprint_from_conn(&mut mem_conn, &cache_dir).await?;

        // 3. Optional pre-sync safety backup of current local DB, then atomic commit into `smart_cut_quote.db`
        let safety_backup_path = if take_safety_backup {
            create_pre_sync_safety_backup_from_disk(&db_path, &safety_dir)
                .await?
                .map(|b| b.destination_path)
        } else {
            None
        };

        close_tauri_sql_plugin_pool(&app_clone).await;
        commit_memory_db_to_disk(&mut mem_conn, &db_path).await?;
        let _ = mem_conn.close().await;

        Ok(DesktopPullOutcome {
            kind: "ok".into(),
            status: 200,
            error_code: None,
            db_revision: header_rev,
            materialized_files,
            logical_fingerprint,
            cached_hashes,
            safety_backup_path,
        })
    })
    .await
}

#[tauri::command]
pub async fn resolve_or_materialize_vfs_path(
    app: tauri::AppHandle,
    path: String,
    token: Option<String>,
) -> Result<String, String> {
    let trimmed = path.trim().to_string();
    if !trimmed.starts_with("vfs://workspace/") {
        return Ok(trimmed);
    }

    let (sha, safe_leaf) = parse_vfs_workspace_uri(&trimmed)
        .ok_or_else(|| format!("Đường dẫn VFS không hợp lệ: {trimmed}"))?;
    let cache_dir = resolve_cloud_vfs_cache_dir(&app)?;
    let candidate = cache_dir.join(&sha).join(&safe_leaf);

    if candidate.exists() {
        if let Ok(existing) = fs::read(&candidate) {
            if sha256_hex(&existing) == sha {
                return Ok(candidate.to_string_lossy().into_owned());
            }
        }
    }

    let Some(tok) = token.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) else {
        return Err(format!(
            "File CAD đám mây chưa có trong bộ nhớ đệm cục bộ: {safe_leaf}"
        ));
    };

    run_isolated_async(move || async move {
        let client = build_http_client(30)?;
        let url = format!("{}/saas/workspace/files/{sha}", resolve_saas_server_url());
        let resp = client
            .get(&url)
            .header("Authorization", format!("Bearer {tok}"))
            .send()
            .await
            .map_err(|e| format!("Không thể tải file CAD từ đám mây: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!(
                "Không tìm thấy file CAD trên đám mây (HTTP {})",
                resp.status().as_u16()
            ));
        }

        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Lỗi đọc nội dung file CAD từ đám mây: {e}"))?;
        if (bytes.len() as u64) > MAX_SYNC_CAD_FILE_BYTES {
            return Err("File CAD vượt quá giới hạn 50 MB".into());
        }

        let materialized = write_verified_vfs_cache_blob(&cache_dir, &sha, &safe_leaf, &bytes)?;
        Ok(materialized.to_string_lossy().into_owned())
    })
    .await
}

/// Pure testable cross-platform `.db` backup restore:
/// - Validates `.db`/`.bak`/`.sqlite` extension, regular non-symlink local path, SQLite integrity,
///   and required SmartCut tables;
/// - Reconciles BOTH `_scq_migrations` and `_sqlx_migrations` (`SHA-384`) so `.db` files exported
///   from SmartCut Web SaaS (`https://smartcut-app.pages.dev`) restore cleanly onto Desktop without
///   `duplicate column name` errors when `tauri-plugin-sql` reloads;
/// - Best-effort materializes any `vfs://workspace/...` CAD/image paths from local `cache_dir` or
///   optional `fetch_blob` (ignoring missing remote blobs so offline `.db` restore always works);
/// - Creates an automatic `.pre_restore_<timestamp>.bak` safety backup and commits via
///   `sqlite3_backup` + `PRAGMA wal_checkpoint(TRUNCATE)` with zero `fs::remove_file` calls.
pub async fn restore_desktop_db_snapshot_from_file<F, Fut>(
    source_backup: &Path,
    live_db: &Path,
    safety_dir: &Path,
    cache_dir: &Path,
    mut fetch_blob_optional: F,
) -> Result<RestoreResult, String>
where
    F: FnMut(String) -> Fut,
    Fut: std::future::Future<Output = Option<Vec<u8>>>,
{
    let ext = source_backup
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if !matches!(ext.as_str(), "db" | "bak" | "sqlite" | "sqlite3") {
        return Err("Chỉ cho phép file sao lưu có đuôi .db, .bak hoặc .sqlite".into());
    }

    let valid_src = crate::validate_local_non_unc_file_path(
        &source_backup.to_string_lossy(),
        "file sao lưu",
        true,
    )?;
    let meta = fs::symlink_metadata(&valid_src)
        .map_err(|e| format!("Không thể đọc thông tin file sao lưu: {e}"))?;
    if !crate::is_regular_non_reparse(&meta) || !meta.is_file() {
        return Err("Đường dẫn sao lưu không phải file hợp lệ (từ chối symlink/thư mục)".into());
    }
    if meta.len() > MAX_UNCOMPRESSED_SQLITE_BYTES as u64 {
        return Err("File sao lưu vượt quá dung lượng cho phép (256 MB)".into());
    }

    if let (Ok(src_canon), Ok(live_canon)) = (fs::canonicalize(&valid_src), fs::canonicalize(live_db))
    {
        if src_canon == live_canon {
            return Err("File sao lưu trùng với cơ sở dữ liệu đang chạy".into());
        }
    }

    let raw_bytes =
        fs::read(&valid_src).map_err(|e| format!("Không thể đọc file sao lưu: {e}"))?;
    let mut mem_conn = deserialize_bytes_to_memory_db(&raw_bytes).await?;

    // Clear `_scq_vfs_manifest` mandatory flags ONLY on local-restore copy before best-effort
    // materialization so offline restore of a Web `.db` backup never fails if a CAD blob isn't online,
    // while still mapping any blobs available in `cache_dir` or cloud!
    let manifest_hints: HashMap<String, String> = sqlx::query("SELECT vfs_path, sha256 FROM _scq_vfs_manifest")
        .fetch_all(&mut mem_conn)
        .await
        .unwrap_or_default()
        .into_iter()
        .filter_map(|r| {
            let vp: String = r.try_get(0).ok()?;
            let sha: String = r.try_get::<String, _>(1).ok()?.to_ascii_lowercase();
            if !vp.is_empty() && is_hex_sha256(&sha) {
                Some((vp, sha))
            } else {
                None
            }
        })
        .collect();

    sqlx::query("DELETE FROM _scq_vfs_manifest")
        .execute(&mut mem_conn)
        .await
        .ok();

    // Re-insert ONLY manifest entries whose blobs are actually resolvable right now
    for (vp, sha) in &manifest_hints {
        if let Some((_url_sha, safe_leaf)) = parse_vfs_workspace_uri(vp) {
            let cached = cache_dir.join(sha).join(&safe_leaf);
            let has_local = cached
                .exists()
                .then(|| fs::read(&cached).ok())
                .flatten()
                .map(|b| sha256_hex(&b) == *sha)
                .unwrap_or(false);
            if has_local {
                let sz = fs::metadata(&cached).map(|m| m.len() as i64).unwrap_or(0);
                let _ = sqlx::query(
                    "INSERT OR IGNORE INTO _scq_vfs_manifest (vfs_path, sha256, size_bytes, updated_at) VALUES (?, ?, ?, ?)",
                )
                .bind(vp)
                .bind(sha)
                .bind(sz)
                .bind(chrono::Utc::now().timestamp())
                .execute(&mut mem_conn)
                .await;
            } else if let Some(remote_bytes) = fetch_blob_optional(sha.clone()).await {
                if sha256_hex(&remote_bytes) == *sha {
                    if write_verified_vfs_cache_blob(cache_dir, sha, &safe_leaf, &remote_bytes)
                        .is_ok()
                    {
                        let _ = sqlx::query(
                            "INSERT OR IGNORE INTO _scq_vfs_manifest (vfs_path, sha256, size_bytes, updated_at) VALUES (?, ?, ?, ?)",
                        )
                        .bind(vp)
                        .bind(sha)
                        .bind(remote_bytes.len() as i64)
                        .bind(chrono::Utc::now().timestamp())
                        .execute(&mut mem_conn)
                        .await;
                    }
                }
            }
        }
    }

    let _ = materialize_vfs_and_rewrite_db_for_desktop(&mut mem_conn, cache_dir, |sha| {
        let fut = fetch_blob_optional(sha);
        async move { Ok(fut.await) }
    })
    .await?;

    check_sqlite_integrity(&mut mem_conn).await?;

    let safety_backup_path = create_tagged_safety_backup_from_disk(live_db, safety_dir, "pre_restore")
        .await?
        .map(|b| b.destination_path)
        .unwrap_or_default();

    let committed_len = commit_memory_db_to_disk(&mut mem_conn, live_db).await?;
    let _ = mem_conn.close().await;

    Ok(RestoreResult {
        restored_from: valid_src.to_string_lossy().into_owned(),
        safety_backup_path,
        size_bytes: committed_len,
    })
}

#[tauri::command]
pub async fn restore_database_snapshot_atomic(
    app: tauri::AppHandle,
    source_path: String,
    token: Option<String>,
) -> Result<RestoreResult, String> {
    let db_path = resolve_db_path(&app)?;
    let safety_dir = resolve_safety_backup_dir(&app)?;
    let cache_dir = resolve_cloud_vfs_cache_dir(&app)?;
    let clean_token = token.map(|t| t.trim().to_string()).filter(|t| !t.is_empty());
    let app_clone = app.clone();

    run_isolated_async(move || async move {
        close_tauri_sql_plugin_pool(&app_clone).await;
        let client_opt = clean_token.as_ref().and_then(|_| build_http_client(25).ok());
        let base_url = resolve_saas_server_url();

        restore_desktop_db_snapshot_from_file(
            Path::new(&source_path),
            &db_path,
            &safety_dir,
            &cache_dir,
            move |sha| {
                let c_opt = client_opt.clone();
                let tok_opt = clean_token.clone();
                let b = base_url.clone();
                async move {
                    let (Some(client), Some(tok)) = (c_opt, tok_opt) else {
                        return None;
                    };
                    let url = format!("{b}/saas/workspace/files/{sha}");
                    let resp = client
                        .get(&url)
                        .header("Authorization", format!("Bearer {tok}"))
                        .send()
                        .await
                        .ok()?;
                    if !resp.status().is_success() {
                        return None;
                    }
                    let raw = resp.bytes().await.ok()?;
                    if (raw.len() as u64) > MAX_SYNC_CAD_FILE_BYTES {
                        return None;
                    }
                    Some(raw.to_vec())
                }
            },
        )
        .await
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::migrate::{Migration as SqlxMig, MigrationSource, MigrationType, Migrator};
    use sqlx::sqlite::SqliteJournalMode;
    use sqlx::SqlitePool;
    use std::future::Future;
    use std::pin::Pin;

    #[derive(Debug)]
    struct TestMigList;
    impl MigrationSource<'static> for TestMigList {
        fn resolve(
            self,
        ) -> Pin<Box<dyn Future<Output = Result<Vec<SqlxMig>, sqlx::error::BoxDynError>> + Send>>
        {
            Box::pin(async move {
                let mut out = Vec::new();
                for m in crate::get_migrations() {
                    out.push(SqlxMig::new(
                        m.version,
                        m.description.into(),
                        MigrationType::ReversibleUp,
                        m.sql.into(),
                        false,
                    ));
                }
                Ok(out)
            })
        }
    }

    fn make_test_dir(prefix: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "scq_phase3b_{}_{}_{}",
            prefix,
            std::process::id(),
            STAGE_SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn bidirectional_cad_path_mapping_and_in_place_edit_roundtrip() {
        tauri::async_runtime::block_on(async {
            let dir = make_test_dir("vfs_roundtrip");
            let live_db = dir.join("smart_cut_quote.db");
            let cache_dir = dir.join("cloud-vfs-cache");
            let customer_dir = dir.join("customer_drawings");
            fs::create_dir_all(&customer_dir).unwrap();

            let dxf_v1 = "0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n10\n50\n20\n50\n40\n25\n0\nENDSEC\n0\nEOF\n";
            let local_dxf = customer_dir.join("Mặt Bích 10mm.dxf");
            fs::write(&local_dxf, dxf_v1).unwrap();

            // 1. Initialize live Desktop WAL database with a quote referencing a Windows local path (including Vietnamese filename!)
            let mut init_mem = snapshot_disk_db_to_memory(&live_db).await.unwrap();
            let quote_json = serde_json::json!({
                "client": { "id": "cash_sales", "name": "Xưởng Cơ Khí A" },
                "files": [{
                    "id": "f1",
                    "name": "Mặt Bích 10mm.dxf",
                    "path": local_dxf.to_string_lossy(),
                    "originalFilePath": local_dxf.to_string_lossy(),
                    "quantity": 5
                }],
                "nestingResult": {
                    "itemSources": [{
                        "itemId": 0,
                        "fileId": "f1",
                        "name": "Mặt Bích 10mm.dxf",
                        "path": local_dxf.to_string_lossy()
                    }]
                }
            });
            sqlx::query(
                "INSERT INTO quotes (id, quote_number, client_id, status, subtotal, total, data) VALUES ('q1', 'Q00001', 'cash_sales', 'sent', 1000, 1100, ?)",
            )
            .bind(quote_json.to_string())
            .execute(&mut init_mem)
            .await
            .unwrap();
            commit_memory_db_to_disk(&mut init_mem, &live_db).await.unwrap();
            let _ = init_mem.close().await;

            // 2. Export Desktop -> Cloud: local Windows path becomes `vfs://workspace/<sha>/<safe_leaf>`, live DB stays untouched!
            let mut export_mem = snapshot_disk_db_to_memory(&live_db).await.unwrap();
            let fp_before =
                compute_logical_db_fingerprint_from_conn(&mut export_mem, &cache_dir)
                    .await
                    .unwrap();
            let blobs = prepare_memory_db_for_cloud_export(&mut export_mem, &cache_dir)
                .await
                .unwrap();
            assert_eq!(blobs.len(), 1);
            let expected_sha_v1 = sha256_hex(dxf_v1.as_bytes());
            assert_eq!(blobs[0].sha256, expected_sha_v1);
            assert!(blobs[0].vfs_path.starts_with(&format!(
                "vfs://workspace/{expected_sha_v1}/"
            )));
            assert!(blobs[0].vfs_path.ends_with(".dxf"));

            let exported_sqlite = serialize_memory_db(&mut export_mem).await.unwrap();
            let gz = gzip_compress_bytes(&exported_sqlite).unwrap();
            let _ = export_mem.close().await;

            // Verify live Desktop DB STILL keeps its original local Windows path untouched!
            let mut verify_live = snapshot_disk_db_to_memory(&live_db).await.unwrap();
            let live_data: String =
                sqlx::query_scalar("SELECT data FROM quotes WHERE id = 'q1'")
                    .fetch_one(&mut verify_live)
                    .await
                    .unwrap();
            assert!(live_data.contains("customer_drawings"));
            let _ = verify_live.close().await;

            // 3. Import Cloud -> Second Clean Desktop Machine: materializes VFS into `cloud-vfs-cache` and rewrites paths to real Windows paths!
            let dir2 = make_test_dir("desktop2_pull");
            let live_db2 = dir2.join("smart_cut_quote.db");
            let cache_dir2 = dir2.join("cloud-vfs-cache");
            let cloud_store: HashMap<String, Vec<u8>> = blobs
                .into_iter()
                .map(|b| (b.sha256, b.bytes))
                .collect();

            let unz = gzip_decompress_bounded(&gz, MAX_UNCOMPRESSED_SQLITE_BYTES).unwrap();
            let mut import_mem = deserialize_bytes_to_memory_db(&unz).await.unwrap();
            let (mat_count, _) = materialize_vfs_and_rewrite_db_for_desktop(
                &mut import_mem,
                &cache_dir2,
                |sha| {
                    let found = cloud_store.get(&sha).cloned();
                    async move { Ok(found) }
                },
            )
            .await
            .unwrap();
            assert_eq!(mat_count, 1);

            let fp_after_pull =
                compute_logical_db_fingerprint_from_conn(&mut import_mem, &cache_dir2)
                    .await
                    .unwrap();
            assert_eq!(
                fp_before, fp_after_pull,
                "Logical fingerprint must match across Desktop #1 and Desktop #2 after VFS <-> local cache mapping!"
            );

            commit_memory_db_to_disk(&mut import_mem, &live_db2)
                .await
                .unwrap();
            let _ = import_mem.close().await;

            // Verify Desktop #2's `read_dxf_file` validator (`crate::validate_dxf_path`) accepts the materialized path!
            let pool2 = SqlitePool::connect_with(
                SqliteConnectOptions::new().filename(&live_db2),
            )
            .await
            .unwrap();
            // Also prove `tauri-plugin-sql`'s exact `Migrator::run` succeeds on restart with 0 errors!
            let migrator = Migrator::new(TestMigList).await.unwrap();
            migrator
                .run(&pool2)
                .await
                .expect("sqlx Migrator::run must pass cleanly after cloud import");

            let pulled_data: String =
                sqlx::query_scalar("SELECT data FROM quotes WHERE id = 'q1'")
                    .fetch_one(&pool2)
                    .await
                    .unwrap();
            pool2.close().await;

            let pulled_json: Value = serde_json::from_str(&pulled_data).unwrap();
            let desktop2_dxf_path = pulled_json["files"][0]["path"].as_str().unwrap();
            let valid_dxf = crate::validate_dxf_path(desktop2_dxf_path, true)
                .expect("materialized VFS path must pass strict validate_dxf_path");
            assert_eq!(fs::read_to_string(&valid_dxf).unwrap(), dxf_v1);

            // 4. Simulate in-place MiniCAD Save on Desktop #2 (`replace_existing_file`), changing file bytes on disk!
            let dxf_v2 = "0\nSECTION\n2\nENTITIES\n0\nLINE\n10\n0\n20\n0\n11\n300\n21\n150\n0\nENDSEC\n0\nEOF\n";
            fs::write(&valid_dxf, dxf_v2).unwrap();

            let mut reexport_mem = snapshot_disk_db_to_memory(&live_db2).await.unwrap();
            let fp_after_cad_edit =
                compute_logical_db_fingerprint_from_conn(&mut reexport_mem, &cache_dir2)
                    .await
                    .unwrap();
            assert_ne!(
                fp_after_cad_edit, fp_after_pull,
                "In-place CAD file edit on disk must change logical fingerprint so sync triggers!"
            );
            let blobs_v2 = prepare_memory_db_for_cloud_export(&mut reexport_mem, &cache_dir2)
                .await
                .unwrap();
            assert_eq!(blobs_v2.len(), 1);
            assert_eq!(blobs_v2[0].sha256, sha256_hex(dxf_v2.as_bytes()));
            let _ = reexport_mem.close().await;
        });
    }

    #[test]
    fn wal_uncheckpointed_frames_and_web_only_migrations_roundtrip_atomically() {
        tauri::async_runtime::block_on(async {
            let dir = make_test_dir("wal_and_web_mig");
            let live_db = dir.join("smart_cut_quote.db");
            let safety_dir = dir.join("backups");

            // 1. Create a live WAL-mode DB with active uncheckpointed WAL frames (`Q_LOCAL_WAL`)
            let pool = SqlitePool::connect_with(
                SqliteConnectOptions::new()
                    .filename(&live_db)
                    .create_if_missing(true)
                    .journal_mode(SqliteJournalMode::Wal),
            )
            .await
            .unwrap();
            let migrator = Migrator::new(TestMigList).await.unwrap();
            migrator.run(&pool).await.unwrap();
            sqlx::query(
                "INSERT INTO quotes (id, quote_number, client_id, status, total) VALUES ('q_wal', 'Q-WAL-99', 'cash_sales', 'sent', 888000)",
            )
            .execute(&pool)
            .await
            .unwrap();

            // Take pre-sync safety backup WHILE pool is still open in WAL mode!
            let safety = create_pre_sync_safety_backup_from_disk(&live_db, &safety_dir)
                .await
                .unwrap()
                .expect("safety backup created");
            assert!(Path::new(&safety.destination_path).exists());

            // Verify safety backup captured the uncheckpointed WAL row `Q-WAL-99`!
            let backup_bytes = fs::read(&safety.destination_path).unwrap();
            let mut backup_mem = deserialize_bytes_to_memory_db(&backup_bytes).await.unwrap();
            let saved_qno: String =
                sqlx::query_scalar("SELECT quote_number FROM quotes WHERE id = 'q_wal'")
                    .fetch_one(&mut backup_mem)
                    .await
                    .unwrap();
            assert_eq!(saved_qno, "Q-WAL-99");
            let _ = backup_mem.close().await;

            pool.close().await;

            // 2. Simulate a Web-created SQLite DB (which ONLY has `_scq_migrations` and NO `_sqlx_migrations`!)
            let mut web_mem = SqliteConnectOptions::new()
                .in_memory(true)
                .connect()
                .await
                .unwrap();
            sqlx::raw_sql(
                "CREATE TABLE _scq_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL);",
            )
            .execute(&mut web_mem)
            .await
            .unwrap();
            for m in crate::get_migrations() {
                sqlx::raw_sql(m.sql).execute(&mut web_mem).await.unwrap();
                sqlx::query("INSERT INTO _scq_migrations (version, name) VALUES (?, ?)")
                    .bind(m.version)
                    .bind(m.description)
                    .execute(&mut web_mem)
                    .await
                    .unwrap();
            }
            sqlx::query(
                "INSERT INTO quotes (id, quote_number, client_id, status, total) VALUES ('q_web', 'Q-WEB-01', 'cash_sales', 'sent', 3428)",
            )
            .execute(&mut web_mem)
            .await
            .unwrap();
            let web_raw_bytes = serialize_memory_db(&mut web_mem).await.unwrap();
            let _ = web_mem.close().await;

            // 3. Reject corrupt bytes cleanly BEFORE touching `live_db`!
            assert!(deserialize_bytes_to_memory_db(b"corrupt_not_sqlite").await.is_err());

            // 4. Import Web DB over `live_db` (which previously had `q_wal` + `-wal` file!)
            let mut imported = deserialize_bytes_to_memory_db(&web_raw_bytes).await.unwrap();
            commit_memory_db_to_disk(&mut imported, &live_db).await.unwrap();
            let _ = imported.close().await;

            // 5. Reopen `live_db` with `SqlitePool` + `Migrator::run` (simulating Desktop restart):
            //    - `Migrator::run` MUST succeed without `duplicate column name`!
            //    - `q_web` MUST exist and stale `q_wal` MUST NOT leak back from `-wal`!
            let reopened = SqlitePool::connect_with(
                SqliteConnectOptions::new()
                    .filename(&live_db)
                    .journal_mode(SqliteJournalMode::Wal),
            )
            .await
            .unwrap();
            let migrator2 = Migrator::new(TestMigList).await.unwrap();
            migrator2
                .run(&reopened)
                .await
                .expect("Migrator::run on Web-imported DB must succeed cleanly");

            let quotes: Vec<String> =
                sqlx::query_scalar("SELECT quote_number FROM quotes ORDER BY quote_number")
                    .fetch_all(&reopened)
                    .await
                    .unwrap();
            assert_eq!(quotes, vec!["Q-WEB-01".to_string()]);
            reopened.close().await;
        });
    }

    #[test]
    fn blocks_executable_extensions_and_reserved_names_in_vfs_sanitizer() {
        assert!(sanitize_vfs_leaf_filename("payload.exe").is_err());
        assert!(sanitize_vfs_leaf_filename("script.ps1").is_err());
        assert!(sanitize_vfs_leaf_filename("trick.dxf.bat").is_err());
        assert_eq!(sanitize_vfs_leaf_filename("CON.dxf").unwrap(), "_CON.dxf");
        assert_eq!(
            sanitize_vfs_leaf_filename("khuôn số 9.DXF").unwrap(),
            "khu_n_s__9.DXF"
        );
    }

    #[test]
    fn prunes_orphan_vfs_manifest_entries_so_new_workspace_never_bricks_with_404() {
        tauri::async_runtime::block_on(async {
            let dir = make_test_dir("prune_orphan_manifest");
            let live_db = dir.join("smart_cut_quote.db");
            let cache_dir = dir.join("cloud-vfs-cache");

            // Simulate a DB that previously pulled `orphan.dxf` from Account A (present in `_scq_vfs_manifest`),
            // then the user deleted that quote locally and now pushes a new quote `active.dxf` to Account B!
            let active_dxf_bytes = b"0\nSECTION\n2\nENTITIES\n0\nPOINT\n10\n1\n20\n2\n0\nENDSEC\n0\nEOF\n";
            let active_local = dir.join("active.dxf");
            fs::write(&active_local, active_dxf_bytes).unwrap();

            let orphan_sha = "deadbeef".repeat(8);
            let mut mem = snapshot_disk_db_to_memory(&live_db).await.unwrap();
            sqlx::query(
                "INSERT INTO _scq_vfs_manifest (vfs_path, sha256, size_bytes, updated_at) VALUES (?, ?, 128, 1700000000)",
            )
            .bind(format!("vfs://workspace/{orphan_sha}/orphan.dxf"))
            .bind(&orphan_sha)
            .execute(&mut mem)
            .await
            .unwrap();

            let q_json = serde_json::json!({
                "client": { "id": "cash_sales", "name": "Khách Lẻ" },
                "files": [{
                    "id": "f_active",
                    "name": "active.dxf",
                    "path": active_local.to_string_lossy(),
                    "quantity": 1
                }]
            });
            sqlx::query(
                "INSERT INTO quotes (id, quote_number, client_id, status, total, data) VALUES ('q_act', 'Q00009', 'cash_sales', 'sent', 5000, ?)",
            )
            .bind(q_json.to_string())
            .execute(&mut mem)
            .await
            .unwrap();

            let blobs = prepare_memory_db_for_cloud_export(&mut mem, &cache_dir)
                .await
                .unwrap();
            assert_eq!(blobs.len(), 1);
            let exported_bytes = serialize_memory_db(&mut mem).await.unwrap();
            let _ = mem.close().await;

            // Account B's blob store ONLY has `blobs` (`active.dxf`), NOT `orphan_sha`!
            let account_b_store: HashMap<String, Vec<u8>> = blobs
                .into_iter()
                .map(|b| (b.sha256, b.bytes))
                .collect();

            // Pulling from Account B onto a clean Desktop MUST NOT fail with 404 on `orphan_sha`!
            let dir_pull = make_test_dir("account_b_pull");
            let mut pulled_mem = deserialize_bytes_to_memory_db(&exported_bytes).await.unwrap();
            let res = materialize_vfs_and_rewrite_db_for_desktop(
                &mut pulled_mem,
                &dir_pull.join("cloud-vfs-cache"),
                |sha| {
                    let found = account_b_store.get(&sha).cloned();
                    async move { Ok(found) }
                },
            )
            .await;
            assert!(
                res.is_ok(),
                "Pulling Account B must succeed without 404 on deleted quote's orphan manifest entry, got: {res:?}"
            );
            let _ = pulled_mem.close().await;
        });
    }

    #[test]
    fn isolates_per_quote_working_files_across_desktop_and_web_minicad_inplace_edits() {
        tauri::async_runtime::block_on(async {
            let v1 = "0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n10\n10\n20\n10\n40\n5\n0\nENDSEC\n0\nEOF\n";
            let v2 = "0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n10\n20\n20\n20\n40\n15\n0\nENDSEC\n0\nEOF\n";
            let v3 = "0\nSECTION\n2\nENTITIES\n0\nCIRCLE\n10\n30\n20\n30\n40\n25\n0\nENDSEC\n0\nEOF\n";
            let sha_v1 = sha256_hex(v1.as_bytes());
            let vfs_v1 = format!("vfs://workspace/{sha_v1}/ban_ma.dxf");

            // Cloud initially has Q1 (accepted) + Q1 revision #1 + Q2 (draft) ALL sharing `vfs_v1`!
            let dir = make_test_dir("multi_quote_isolation");
            let live_db = dir.join("smart_cut_quote.db");
            let cache_dir = dir.join("cloud-vfs-cache");

            let mut cloud_mem = snapshot_disk_db_to_memory(&live_db).await.unwrap();
            sqlx::query(
                "INSERT INTO _scq_vfs_manifest (vfs_path, sha256, size_bytes, updated_at) VALUES (?, ?, ?, 1700000000)",
            )
            .bind(&vfs_v1)
            .bind(&sha_v1)
            .bind(v1.len() as i64)
            .execute(&mut cloud_mem)
            .await
            .unwrap();

            for (qid, qno, st) in [("q1", "Q00001", "accepted"), ("q2", "Q00002", "draft")] {
                let qjson = serde_json::json!({
                    "client": { "id": "cash_sales", "name": "Khách" },
                    "files": [{ "id": format!("f_{qid}"), "name": "ban_ma.dxf", "path": vfs_v1, "quantity": 2 }]
                });
                sqlx::query(
                    "INSERT INTO quotes (id, quote_number, client_id, status, total, data) VALUES (?, ?, 'cash_sales', ?, 1000, ?)",
                )
                .bind(qid)
                .bind(qno)
                .bind(st)
                .bind(qjson.to_string())
                .execute(&mut cloud_mem)
                .await
                .unwrap();
            }
            let rev_json = serde_json::json!({
                "files": [{ "id": "f_q1", "name": "ban_ma.dxf", "path": vfs_v1, "quantity": 2 }]
            });
            sqlx::query(
                "INSERT INTO quote_revisions (id, quote_id, revision_number, data, total) VALUES ('rev_q1_1', 'q1', 1, ?, 1000)",
            )
            .bind(rev_json.to_string())
            .execute(&mut cloud_mem)
            .await
            .unwrap();

            let mut cloud_blobs: HashMap<String, Vec<u8>> =
                HashMap::from([(sha_v1.clone(), v1.as_bytes().to_vec())]);

            // Pull onto Desktop
            materialize_vfs_and_rewrite_db_for_desktop(&mut cloud_mem, &cache_dir, |sha| {
                let found = cloud_blobs.get(&sha).cloned();
                async move { Ok(found) }
            })
            .await
            .unwrap();
            commit_memory_db_to_disk(&mut cloud_mem, &live_db).await.unwrap();
            let _ = cloud_mem.close().await;

            // User edits ONLY Q2's file in-place on Desktop (simulating DxfRepairDialog / MiniCAD Ctrl+S) to V2!
            let mut desk_mem = snapshot_disk_db_to_memory(&live_db).await.unwrap();
            let q1_data_str: String =
                sqlx::query_scalar("SELECT data FROM quotes WHERE id = 'q1'")
                    .fetch_one(&mut desk_mem)
                    .await
                    .unwrap();
            let q2_data_str: String =
                sqlx::query_scalar("SELECT data FROM quotes WHERE id = 'q2'")
                    .fetch_one(&mut desk_mem)
                    .await
                    .unwrap();
            let _ = desk_mem.close().await;

            let q1_path = serde_json::from_str::<Value>(&q1_data_str).unwrap()["files"][0]["path"]
                .as_str()
                .unwrap()
                .to_string();
            let q2_path = serde_json::from_str::<Value>(&q2_data_str).unwrap()["files"][0]["path"]
                .as_str()
                .unwrap()
                .to_string();

            fs::write(&q2_path, v2).unwrap();

            // Q1's file on Desktop AND immutable cache `<cache_dir>/<sha_v1>/ban_ma.dxf` MUST still be V1!
            assert_eq!(
                fs::read_to_string(&q1_path).unwrap(),
                v1,
                "In-place edit of Q2 must NOT mutate accepted Q1's CAD file!"
            );
            assert_eq!(
                fs::read_to_string(cache_dir.join(&sha_v1).join("ban_ma.dxf")).unwrap(),
                v1,
                "Content-addressed cache bucket must remain immutable (sha_v1)!"
            );

            // Push Desktop -> Cloud: Q1 stays sha_v1, Q2 becomes sha_v2!
            let mut export_mem = snapshot_disk_db_to_memory(&live_db).await.unwrap();
            let pushed_blobs = prepare_memory_db_for_cloud_export(&mut export_mem, &cache_dir)
                .await
                .unwrap();
            for b in pushed_blobs {
                cloud_blobs.insert(b.sha256, b.bytes);
            }
            let sha_v2 = sha256_hex(v2.as_bytes());
            let vfs_v2 = format!("vfs://workspace/{sha_v2}/ban_ma.dxf");

            let exp_q1: String =
                sqlx::query_scalar("SELECT data FROM quotes WHERE id = 'q1'")
                    .fetch_one(&mut export_mem)
                    .await
                    .unwrap();
            let exp_q2: String =
                sqlx::query_scalar("SELECT data FROM quotes WHERE id = 'q2'")
                    .fetch_one(&mut export_mem)
                    .await
                    .unwrap();
            assert!(exp_q1.contains(&vfs_v1));
            assert!(exp_q2.contains(&vfs_v2));

            // Now simulate Web MiniCAD editing Q2 in-place to V3:
            // Web keeps `quotes.data` path = `vfs_v2`, while updating `_scq_vfs_manifest[vfs_v2].sha256 = sha_v3`!
            let sha_v3 = sha256_hex(v3.as_bytes());
            cloud_blobs.insert(sha_v3.clone(), v3.as_bytes().to_vec());
            sqlx::query("UPDATE _scq_vfs_manifest SET sha256 = ?, size_bytes = ? WHERE vfs_path = ?")
                .bind(&sha_v3)
                .bind(v3.len() as i64)
                .bind(&vfs_v2)
                .execute(&mut export_mem)
                .await
                .unwrap();
            let web_saved_bytes = serialize_memory_db(&mut export_mem).await.unwrap();
            let _ = export_mem.close().await;

            // Pull back onto Desktop: Q2 MUST now read V3 while Q1 STILL reads V1!
            let mut pull2_mem = deserialize_bytes_to_memory_db(&web_saved_bytes).await.unwrap();
            materialize_vfs_and_rewrite_db_for_desktop(&mut pull2_mem, &cache_dir, |sha| {
                let found = cloud_blobs.get(&sha).cloned();
                async move { Ok(found) }
            })
            .await
            .unwrap();
            commit_memory_db_to_disk(&mut pull2_mem, &live_db).await.unwrap();
            let _ = pull2_mem.close().await;

            let mut final_mem = snapshot_disk_db_to_memory(&live_db).await.unwrap();
            let fq1: String = sqlx::query_scalar("SELECT data FROM quotes WHERE id = 'q1'")
                .fetch_one(&mut final_mem)
                .await
                .unwrap();
            let fq2: String = sqlx::query_scalar("SELECT data FROM quotes WHERE id = 'q2'")
                .fetch_one(&mut final_mem)
                .await
                .unwrap();
            let _ = final_mem.close().await;

            let fq1_path = serde_json::from_str::<Value>(&fq1).unwrap()["files"][0]["path"]
                .as_str()
                .unwrap()
                .to_string();
            let fq2_path = serde_json::from_str::<Value>(&fq2).unwrap()["files"][0]["path"]
                .as_str()
                .unwrap()
                .to_string();
            assert_eq!(fs::read_to_string(&fq1_path).unwrap(), v1);
            assert_eq!(fs::read_to_string(&fq2_path).unwrap(), v3);
        });
    }

    #[test]
    fn commits_different_sqlite_page_sizes_over_wal_and_canonicalizes_logo_fingerprint() {
        tauri::async_runtime::block_on(async {
            let dir = make_test_dir("pagesize_and_logo");
            let live_db = dir.join("smart_cut_quote.db");
            let cache_dir = dir.join("cloud-vfs-cache");

            // 1. Initialize live_db in WAL mode with default 4096 page size
            let mut init_mem = snapshot_disk_db_to_memory(&live_db).await.unwrap();
            commit_memory_db_to_disk(&mut init_mem, &live_db).await.unwrap();
            let _ = init_mem.close().await;

            // 2. Build a valid SmartCut SQLite DB with page_size = 1024 and commit over WAL live_db!
            let mut ps1024 = SqliteConnectOptions::new()
                .in_memory(true)
                .connect()
                .await
                .unwrap();
            sqlx::raw_sql("PRAGMA page_size = 1024; VACUUM;")
                .execute(&mut ps1024)
                .await
                .unwrap();
            reconcile_migrations_in_db(&mut ps1024).await.unwrap();

            let png_bytes: Vec<u8> = vec![
                0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49,
                0x48, 0x44, 0x52,
            ];
            let local_logo = dir.join("logo.png");
            fs::write(&local_logo, &png_bytes).unwrap();
            sqlx::query(
                "INSERT INTO company_info (company_name, logo_path) VALUES ('Kamira', ?)",
            )
            .bind(local_logo.to_string_lossy().as_ref())
            .execute(&mut ps1024)
            .await
            .unwrap();

            commit_memory_db_to_disk(&mut ps1024, &live_db)
                .await
                .expect("commit_memory_db_to_disk must handle 1024->4096 WAL page size cleanly");
            let _ = ps1024.close().await;

            // 3. Verify `company_info.logo_path` canonicalizes across Desktop #1 and Desktop #2!
            let mut exp_mem = snapshot_disk_db_to_memory(&live_db).await.unwrap();
            let fp_desk1 = compute_logical_db_fingerprint_from_conn(&mut exp_mem, &cache_dir)
                .await
                .unwrap();
            let blobs = prepare_memory_db_for_cloud_export(&mut exp_mem, &cache_dir)
                .await
                .unwrap();
            let exported = serialize_memory_db(&mut exp_mem).await.unwrap();
            let _ = exp_mem.close().await;

            let dir2 = make_test_dir("logo_desk2");
            let cache2 = dir2.join("cloud-vfs-cache");
            let store: HashMap<String, Vec<u8>> =
                blobs.into_iter().map(|b| (b.sha256, b.bytes)).collect();
            let mut imp_mem = deserialize_bytes_to_memory_db(&exported).await.unwrap();
            materialize_vfs_and_rewrite_db_for_desktop(&mut imp_mem, &cache2, |sha| {
                let found = store.get(&sha).cloned();
                async move { Ok(found) }
            })
            .await
            .unwrap();
            let fp_desk2 = compute_logical_db_fingerprint_from_conn(&mut imp_mem, &cache2)
                .await
                .unwrap();
            let _ = imp_mem.close().await;

            assert_eq!(
                fp_desk1, fp_desk2,
                "Logical fingerprint must match across Desktop #1 and Desktop #2 even when company_info.logo_path differs locally!"
            );
        });
    }

    #[test]
    fn restores_web_backup_reconciles_sqlx_migrations_and_materializes_cached_vfs() {
        tauri::async_runtime::block_on(async {
            let dir = make_test_dir("web_backup_restore");
            let live_db = dir.join("smart_cut_quote.db");
            let safety_dir = dir.join("backups");
            let cache_dir = dir.join("cloud-vfs-cache");
            let web_backup_file = dir.join("SmartCut_Web_Backup.db");

            // 1. Seed live_db with existing Desktop quote `Q-DESK-OLD`
            let mut init_mem = snapshot_disk_db_to_memory(&live_db).await.unwrap();
            sqlx::query(
                "INSERT INTO quotes (id, quote_number, client_id, status, total) VALUES ('qd', 'Q-DESK-OLD', 'cash_sales', 'sent', 500)",
            )
            .execute(&mut init_mem)
            .await
            .unwrap();
            commit_memory_db_to_disk(&mut init_mem, &live_db).await.unwrap();
            let _ = init_mem.close().await;

            // 2. Construct a Web-exported `.db` backup (ONLY `_scq_migrations`, NO `_sqlx_migrations`!)
            //    referencing BOTH an available VFS CAD blob AND a missing offline VFS CAD blob!
            let dxf_bytes = b"0\nSECTION\n2\nENTITIES\n0\nLINE\n10\n0\n20\n0\n11\n50\n21\n50\n0\nENDSEC\n0\nEOF\n";
            let sha_cached = sha256_hex(dxf_bytes);
            let vfs_cached = format!("vfs://workspace/{sha_cached}/cached_part.dxf");
            let sha_missing = "99".repeat(32);
            let vfs_missing = format!("vfs://workspace/{sha_missing}/offline_missing.dxf");

            let mut web_mem = SqliteConnectOptions::new()
                .in_memory(true)
                .connect()
                .await
                .unwrap();
            sqlx::raw_sql(
                r#"
                CREATE TABLE _scq_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL);
                CREATE TABLE _scq_vfs_manifest (vfs_path TEXT PRIMARY KEY, sha256 TEXT NOT NULL, size_bytes INTEGER NOT NULL, updated_at INTEGER NOT NULL);
                "#,
            )
            .execute(&mut web_mem)
            .await
            .unwrap();
            for m in crate::get_migrations() {
                sqlx::raw_sql(m.sql).execute(&mut web_mem).await.unwrap();
                sqlx::query("INSERT INTO _scq_migrations (version, name) VALUES (?, ?)")
                    .bind(m.version)
                    .bind(m.description)
                    .execute(&mut web_mem)
                    .await
                    .unwrap();
            }
            sqlx::query("INSERT INTO _scq_vfs_manifest VALUES (?, ?, ?, 1700000000)")
                .bind(&vfs_cached)
                .bind(&sha_cached)
                .bind(dxf_bytes.len() as i64)
                .execute(&mut web_mem)
                .await
                .unwrap();
            sqlx::query("INSERT INTO _scq_vfs_manifest VALUES (?, ?, 256, 1700000000)")
                .bind(&vfs_missing)
                .bind(&sha_missing)
                .execute(&mut web_mem)
                .await
                .unwrap();

            let web_q_json = serde_json::json!({
                "client": { "id": "cash_sales", "name": "Khách Web" },
                "files": [
                    { "id": "f1", "name": "cached_part.dxf", "path": vfs_cached, "quantity": 1 },
                    { "id": "f2", "name": "offline_missing.dxf", "path": vfs_missing, "quantity": 1 }
                ]
            });
            sqlx::query(
                "INSERT INTO quotes (id, quote_number, client_id, status, total, data) VALUES ('qw', 'Q-WEB-RESTORED', 'cash_sales', 'sent', 7777, ?)",
            )
            .bind(web_q_json.to_string())
            .execute(&mut web_mem)
            .await
            .unwrap();

            let raw_web_db = serialize_memory_db(&mut web_mem).await.unwrap();
            let _ = web_mem.close().await;
            fs::write(&web_backup_file, &raw_web_db).unwrap();

            // 3. Restore Web `.db` backup onto Desktop (providing `sha_cached` and `None` for `sha_missing`)
            let restore_res = restore_desktop_db_snapshot_from_file(
                &web_backup_file,
                &live_db,
                &safety_dir,
                &cache_dir,
                |sha| {
                    let out = if sha == sha_cached {
                        Some(dxf_bytes.to_vec())
                    } else {
                        None
                    };
                    async move { out }
                },
            )
            .await
            .expect("Web .db backup restore must succeed cleanly even when 1 blob is offline");

            assert!(Path::new(&restore_res.safety_backup_path).exists());

            // 4. Reopen with `tauri-plugin-sql`'s exact `Migrator::run` -> MUST pass with 0 `duplicate column` errors!
            let pool = SqlitePool::connect_with(
                SqliteConnectOptions::new()
                    .filename(&live_db)
                    .journal_mode(SqliteJournalMode::Wal),
            )
            .await
            .unwrap();
            let migrator = Migrator::new(TestMigList).await.unwrap();
            migrator
                .run(&pool)
                .await
                .expect("Migrator::run after restoring Web .db backup must pass cleanly");

            let q_data: String =
                sqlx::query_scalar("SELECT data FROM quotes WHERE id = 'qw'")
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            pool.close().await;

            let parsed: Value = serde_json::from_str(&q_data).unwrap();
            let f1_path = parsed["files"][0]["path"].as_str().unwrap();
            assert!(
                crate::validate_dxf_path(f1_path, true).is_ok(),
                "Materialized cached_part.dxf must be a valid local Windows DXF path: {f1_path}"
            );
        });
    }
}
