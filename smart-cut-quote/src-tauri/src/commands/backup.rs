//! Safe 1-Click SQLite Database Backup & Restore Commands (Package 3)
//!
//! Guarantees:
//! - Resolves the exact `smart_cut_quote.db` path used by `tauri-plugin-sql`.
//! - Validates SQLite magic header ("SQLite format 3\0"), page size alignment,
//!   and SmartCut schema table signatures before allowing any restore.
//! - Always creates an automatic pre-restore snapshot (`.pre_restore_<timestamp>.bak`)
//!   inside `<app_data_dir>/backups/` before touching the live database.
//! - Uses staged file write + verification to avoid half-written files.

use chrono::Local;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::Manager;

const DB_FILENAME: &str = "smart_cut_quote.db";
const SQLITE_MAGIC: &[u8; 16] = b"SQLite format 3\0";
const REQUIRED_SCHEMA_MARKERS: [&[u8]; 3] = [b"settings", b"material_stock", b"quotes"];
const MAX_BACKUP_BYTES: u64 = 256 * 1024 * 1024; // 256 MB hard cap against OOM DoS
const ALLOWED_BACKUP_EXTENSIONS: &[&str] = &["db", "bak", "sqlite", "sqlite3"];

fn validate_user_backup_extension(path: &Path) -> Result<(), String> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if ALLOWED_BACKUP_EXTENSIONS.contains(&ext.as_str()) {
        Ok(())
    } else {
        Err("Chỉ cho phép file sao lưu có đuôi .db, .bak hoặc .sqlite".to_string())
    }
}

fn ensure_not_symlink(path: &Path) -> Result<(), String> {
    let raw = path.to_string_lossy();
    let _ = crate::validate_local_non_unc_file_path(&raw, "file sao lưu", false)?;
    if let Ok(meta) = fs::symlink_metadata(path) {
        if !crate::is_regular_non_reparse(&meta) {
            return Err(
                "Không cho phép thao tác sao lưu/khôi phục qua symlink hoặc reparse point"
                    .to_string(),
            );
        }
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseInfo {
    pub path: String,
    pub exists: bool,
    pub size_bytes: u64,
    pub modified_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupResult {
    pub destination_path: String,
    pub size_bytes: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupValidationResult {
    pub valid: bool,
    pub size_bytes: u64,
    pub sha256: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreResult {
    pub restored_from: String,
    pub safety_backup_path: String,
    pub size_bytes: u64,
}

pub(crate) fn resolve_db_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let config_candidate = app
        .path()
        .app_config_dir()
        .map(|d| d.join(DB_FILENAME))
        .ok();
    let data_candidate = app
        .path()
        .app_data_dir()
        .map(|d| d.join(DB_FILENAME))
        .ok();

    if let Some(ref p) = config_candidate {
        if p.exists() {
            return Ok(p.clone());
        }
    }
    if let Some(ref p) = data_candidate {
        if p.exists() {
            return Ok(p.clone());
        }
    }

    config_candidate
        .or(data_candidate)
        .ok_or_else(|| "Không thể xác định thư mục cơ sở dữ liệu ứng dụng".to_string())
}

pub(crate) fn resolve_safety_backup_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .or_else(|_| app.path().app_config_dir())
        .map_err(|e| format!("Không thể xác định thư mục lưu dự phòng: {}", e))?;
    Ok(base.join("backups"))
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{:02x}", b)).collect()
}

fn contains_subslice(haystack: &[u8], needle: &[u8]) -> bool {
    if needle.is_empty() || needle.len() > haystack.len() {
        return false;
    }
    haystack.windows(needle.len()).any(|w| w == needle)
}

/// Core pure validation of a candidate SmartCut SQLite backup file.
pub fn validate_sqlite_backup_path(path: &Path) -> BackupValidationResult {
    let meta = match fs::symlink_metadata(path) {
        Ok(m) => m,
        Err(e) => {
            return BackupValidationResult {
                valid: false,
                size_bytes: 0,
                sha256: String::new(),
                error: Some(format!("Không thể đọc thông tin file backup: {}", e)),
            };
        }
    };

    if !crate::is_regular_non_reparse(&meta) || !meta.is_file() {
        return BackupValidationResult {
            valid: false,
            size_bytes: 0,
            sha256: String::new(),
            error: Some("Đường dẫn sao lưu không phải file hợp lệ (từ chối symlink/thư mục)".to_string()),
        };
    }

    if meta.len() > MAX_BACKUP_BYTES {
        return BackupValidationResult {
            valid: false,
            size_bytes: meta.len(),
            sha256: String::new(),
            error: Some(format!(
                "File backup vượt quá dung lượng cho phép ({} MB)",
                MAX_BACKUP_BYTES / (1024 * 1024)
            )),
        };
    }

    let bytes = match fs::read(path) {
        Ok(b) => b,
        Err(e) => {
            return BackupValidationResult {
                valid: false,
                size_bytes: 0,
                sha256: String::new(),
                error: Some(format!("Không thể đọc file backup: {}", e)),
            };
        }
    };

    let size_bytes = bytes.len() as u64;
    let hash = sha256_hex(&bytes);

    if bytes.len() < 100 || &bytes[..16] != SQLITE_MAGIC {
        return BackupValidationResult {
            valid: false,
            size_bytes,
            sha256: hash,
            error: Some("File không đúng định dạng cơ sở dữ liệu SQLite (.db)".to_string()),
        };
    }

    // Read SQLite page size (big-endian u16 at offset 16; value 1 means 65536)
    let raw_page_size = u16::from_be_bytes([bytes[16], bytes[17]]) as u64;
    let page_size = if raw_page_size == 1 { 65536 } else { raw_page_size };
    if page_size < 512 || !page_size.is_power_of_two() || size_bytes < page_size || size_bytes % page_size != 0 {
        return BackupValidationResult {
            valid: false,
            size_bytes,
            sha256: hash,
            error: Some("File SQLite bị lỗi kích thước trang hoặc bị hỏng (corrupt)".to_string()),
        };
    }

    // Verify SmartCut core schema markers exist inside the SQLite file
    for marker in REQUIRED_SCHEMA_MARKERS {
        if !contains_subslice(&bytes, marker) {
            return BackupValidationResult {
                valid: false,
                size_bytes,
                sha256: hash,
                error: Some(format!(
                    "File SQLite này không phải bản sao lưu của SmartCut (thiếu bảng '{}')",
                    String::from_utf8_lossy(marker)
                )),
            };
        }
    }

    BackupValidationResult {
        valid: true,
        size_bytes,
        sha256: hash,
        error: None,
    }
}

/// Core pure backup copy using staged temp file + magic verification.
pub fn copy_db_to_backup(source: &Path, destination: &Path) -> Result<BackupResult, String> {
    if !source.exists() {
        return Err("Không tìm thấy file cơ sở dữ liệu SmartCut để sao lưu".to_string());
    }

    if let (Ok(src_canon), Ok(dst_canon)) = (fs::canonicalize(source), fs::canonicalize(destination)) {
        if src_canon == dst_canon {
            return Err("Không thể ghi đè trực tiếp lên file cơ sở dữ liệu đang chạy".to_string());
        }
    }

    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Không thể tạo thư mục đích: {}", e))?;
    }

    let staging = destination.with_extension("db.tmp_backup");
    fs::copy(source, &staging)
        .map_err(|e| format!("Không thể sao chép file cơ sở dữ liệu: {}", e))?;

    let validation = validate_sqlite_backup_path(&staging);
    if !validation.valid {
        let _ = fs::remove_file(&staging);
        return Err(validation
            .error
            .unwrap_or_else(|| "Bản sao lưu tạo ra không hợp lệ".to_string()));
    }

    // Replace destination atomically (remove existing destination first on Windows)
    if destination.exists() {
        fs::remove_file(destination)
            .map_err(|e| format!("Không thể thay thế file backup cũ: {}", e))?;
    }
    fs::rename(&staging, destination).map_err(|e| {
        let _ = fs::remove_file(&staging);
        format!("Không thể hoàn tất lưu file backup: {}", e)
    })?;

    Ok(BackupResult {
        destination_path: destination.to_string_lossy().into_owned(),
        size_bytes: validation.size_bytes,
        sha256: validation.sha256,
    })
}

/// Core pure restore: validates candidate, takes safety snapshot, removes WAL/SHM, and swaps DB.
pub fn restore_db_from_backup(
    source_backup: &Path,
    live_db: &Path,
    safety_dir: &Path,
) -> Result<RestoreResult, String> {
    let validation = validate_sqlite_backup_path(source_backup);
    if !validation.valid {
        return Err(validation
            .error
            .unwrap_or_else(|| "File sao lưu không hợp lệ".to_string()));
    }

    if let (Ok(src_canon), Ok(live_canon)) = (fs::canonicalize(source_backup), fs::canonicalize(live_db)) {
        if src_canon == live_canon {
            return Err("File sao lưu trùng với cơ sở dữ liệu đang chạy".to_string());
        }
    }

    fs::create_dir_all(safety_dir)
        .map_err(|e| format!("Không thể tạo thư mục lưu dự phòng an toàn: {}", e))?;

    let timestamp = Local::now().format("%Y%m%d_%H%M%S");
    let safety_path = safety_dir.join(format!("smart_cut_quote.pre_restore_{}.bak", timestamp));

    if live_db.exists() {
        fs::copy(live_db, &safety_path).map_err(|e| {
            format!(
                "Không thể tạo bản dự phòng an toàn trước khi khôi phục: {}",
                e
            )
        })?;
        // Also snapshot -wal / -shm sidecars alongside safety_path (`MED-05`)
        for suffix in ["-wal", "-shm"] {
            let mut live_sidecar_os = live_db.as_os_str().to_os_string();
            live_sidecar_os.push(suffix);
            let live_sidecar = PathBuf::from(live_sidecar_os);
            if live_sidecar.exists() {
                let mut safety_sidecar_os = safety_path.as_os_str().to_os_string();
                safety_sidecar_os.push(suffix);
                let _ = fs::copy(&live_sidecar, PathBuf::from(safety_sidecar_os));
            }
        }
    }

    if let Some(parent) = live_db.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Không thể tạo thư mục cơ sở dữ liệu: {}", e))?;
    }

    let staging = live_db.with_extension("db.restore_staging");
    fs::copy(source_backup, &staging)
        .map_err(|e| format!("Không thể chuẩn bị file khôi phục: {}", e))?;

    // MED-05: Atomically displace `live_db` BEFORE touching `-wal` / `-shm`!
    // If Windows locks `live_db` (OS error 32), `rename` fails immediately while `-wal`
    // remains 100% untouched on disk (zero uncommitted WAL data loss!).
    let displaced_live = live_db.with_extension("db.restore_old");
    let had_live_db = live_db.exists();
    if had_live_db {
        let _ = fs::remove_file(&displaced_live);
        fs::rename(live_db, &displaced_live).map_err(|e| {
            let _ = fs::remove_file(&staging);
            format!(
                "Không thể thay thế file cơ sở dữ liệu đang mở (vui lòng thử lại): {}",
                e
            )
        })?;
    }

    if let Err(e) = fs::rename(&staging, live_db) {
        let _ = fs::remove_file(&staging);
        // Rollback displaced live DB back into place immediately
        if had_live_db && displaced_live.exists() {
            let _ = fs::rename(&displaced_live, live_db);
        } else if safety_path.exists() {
            let _ = fs::copy(&safety_path, live_db);
        }
        return Err(format!(
            "Không thể hoàn tất khôi phục cơ sở dữ liệu: {}",
            e
        ));
    }

    // Only NOW (after live_db has been exclusively replaced!) clean up stale WAL/SHM and displaced old DB
    for suffix in ["-wal", "-shm"] {
        let mut os = live_db.as_os_str().to_os_string();
        os.push(suffix);
        let sidecar = PathBuf::from(os);
        if sidecar.exists() {
            let _ = fs::remove_file(&sidecar);
        }
    }
    if displaced_live.exists() {
        let _ = fs::remove_file(&displaced_live);
    }

    Ok(RestoreResult {
        restored_from: source_backup.to_string_lossy().into_owned(),
        safety_backup_path: safety_path.to_string_lossy().into_owned(),
        size_bytes: validation.size_bytes,
    })
}

#[tauri::command]
pub async fn get_database_info(app: tauri::AppHandle) -> Result<DatabaseInfo, String> {
    let db_path = resolve_db_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        if !db_path.exists() {
            return Ok(DatabaseInfo {
                path: db_path.to_string_lossy().into_owned(),
                exists: false,
                size_bytes: 0,
                modified_at: None,
            });
        }
        let meta = fs::metadata(&db_path)
            .map_err(|e| format!("Không thể đọc thông tin cơ sở dữ liệu: {}", e))?;
        let modified_at = meta.modified().ok().map(|t| {
            let dt: chrono::DateTime<Local> = t.into();
            dt.to_rfc3339()
        });
        Ok(DatabaseInfo {
            path: db_path.to_string_lossy().into_owned(),
            exists: true,
            size_bytes: meta.len(),
            modified_at,
        })
    })
    .await
    .map_err(|e| format!("Lỗi tác vụ hệ thống: {}", e))?
}

#[tauri::command]
pub async fn backup_database_file(
    app: tauri::AppHandle,
    destination_path: String,
) -> Result<BackupResult, String> {
    let db_path = resolve_db_path(&app)?;
    let dest = PathBuf::from(destination_path);
    validate_user_backup_extension(&dest)?;
    ensure_not_symlink(&dest)?;
    tauri::async_runtime::spawn_blocking(move || copy_db_to_backup(&db_path, &dest))
        .await
        .map_err(|e| format!("Lỗi tác vụ sao lưu: {}", e))?
}

#[tauri::command]
pub async fn validate_backup_file(source_path: String) -> Result<BackupValidationResult, String> {
    let src = PathBuf::from(source_path);
    validate_user_backup_extension(&src)?;
    ensure_not_symlink(&src)?;
    tauri::async_runtime::spawn_blocking(move || Ok(validate_sqlite_backup_path(&src)))
        .await
        .map_err(|e| format!("Lỗi kiểm tra file sao lưu: {}", e))?
}

#[tauri::command]
pub async fn restore_database_file(
    app: tauri::AppHandle,
    source_path: String,
) -> Result<RestoreResult, String> {
    let db_path = resolve_db_path(&app)?;
    let safety_dir = resolve_safety_backup_dir(&app)?;
    let src = PathBuf::from(source_path);
    validate_user_backup_extension(&src)?;
    ensure_not_symlink(&src)?;
    tauri::async_runtime::spawn_blocking(move || restore_db_from_backup(&src, &db_path, &safety_dir))
        .await
        .map_err(|e| format!("Lỗi tác vụ khôi phục: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_fake_smartcut_sqlite(tag: &[u8]) -> Vec<u8> {
        let mut buf = vec![0u8; 4096];
        buf[..16].copy_from_slice(SQLITE_MAGIC);
        // Page size = 4096 (0x1000)
        buf[16] = 0x10;
        buf[17] = 0x00;
        let schema = b"CREATE TABLE settings; CREATE TABLE material_stock; CREATE TABLE quotes;";
        buf[100..100 + schema.len()].copy_from_slice(schema);
        buf[300..300 + tag.len()].copy_from_slice(tag);
        buf
    }

    #[test]
    fn validates_valid_sqlite_and_rejects_corrupt_files() {
        let dir = std::env::temp_dir().join(format!("scq_backup_test_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();

        let valid_path = dir.join("valid.db");
        fs::write(&valid_path, build_fake_smartcut_sqlite(b"V1")).unwrap();
        let res = validate_sqlite_backup_path(&valid_path);
        assert!(res.valid, "expected valid backup, got error: {:?}", res.error);
        assert_eq!(res.size_bytes, 4096);

        let corrupt_path = dir.join("corrupt.db");
        fs::write(&corrupt_path, b"not a sqlite file").unwrap();
        let bad = validate_sqlite_backup_path(&corrupt_path);
        assert!(!bad.valid);

        let foreign_sqlite = dir.join("other.db");
        let mut other = vec![0u8; 4096];
        other[..16].copy_from_slice(SQLITE_MAGIC);
        other[16] = 0x10;
        other[17] = 0x00;
        fs::write(&foreign_sqlite, &other).unwrap();
        let bad_schema = validate_sqlite_backup_path(&foreign_sqlite);
        assert!(!bad_schema.valid);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn backup_and_restore_preserves_bytes_and_creates_safety_snapshot() {
        let dir = std::env::temp_dir().join(format!("scq_restore_test_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();

        let live_db = dir.join("smart_cut_quote.db");
        let backup_dest = dir.join("SmartCut_Backup.db");
        let safety_dir = dir.join("backups");

        let v1 = build_fake_smartcut_sqlite(b"LIVE_DATA_V1");
        let v2 = build_fake_smartcut_sqlite(b"BACKUP_DATA_V2");

        fs::write(&live_db, &v1).unwrap();
        let backup_res = copy_db_to_backup(&live_db, &backup_dest).unwrap();
        assert_eq!(backup_res.size_bytes, 4096);
        assert_eq!(fs::read(&backup_dest).unwrap(), v1);

        // Prepare another backup file V2 and restore over live_db (which still holds V1)
        let v2_path = dir.join("v2_backup.db");
        fs::write(&v2_path, &v2).unwrap();

        let restore_res = restore_db_from_backup(&v2_path, &live_db, &safety_dir).unwrap();
        assert_eq!(fs::read(&live_db).unwrap(), v2);
        assert!(Path::new(&restore_res.safety_backup_path).exists());
        assert_eq!(fs::read(&restore_res.safety_backup_path).unwrap(), v1);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_non_backup_extensions_and_unc_paths() {
        assert!(validate_user_backup_extension(Path::new("C:\\temp\\backup.db")).is_ok());
        assert!(validate_user_backup_extension(Path::new("C:\\temp\\backup.bak")).is_ok());
        assert!(validate_user_backup_extension(Path::new("C:\\temp\\backup.sqlite")).is_ok());
        assert!(validate_user_backup_extension(Path::new("C:\\temp\\evil.exe")).is_err());
        assert!(validate_user_backup_extension(Path::new("C:\\temp\\script.ps1")).is_err());
        assert!(ensure_not_symlink(Path::new(r"\\192.168.1.1\share\backup.db")).is_err());
        assert!(ensure_not_symlink(Path::new("C:\\temp\\CON.v1.db")).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn locked_live_db_preserves_wal_sidecar_without_data_loss() {
        use std::os::windows::fs::OpenOptionsExt;

        let dir = std::env::temp_dir().join(format!("scq_wal_lock_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();

        let live_db = dir.join("smart_cut_quote.db");
        let mut wal_os = live_db.as_os_str().to_os_string();
        wal_os.push("-wal");
        let wal_path = PathBuf::from(wal_os);
        let candidate = dir.join("candidate.db");
        let safety_dir = dir.join("backups");

        fs::write(&live_db, build_fake_smartcut_sqlite(b"LIVE")).unwrap();
        fs::write(&wal_path, b"UNCOMMITTED_WAL_FRAMES_DO_NOT_LOSE").unwrap();
        fs::write(&candidate, build_fake_smartcut_sqlite(b"CANDIDATE")).unwrap();

        // Hold `live_db` open allowing reads (`FILE_SHARE_READ = 1`) so safety snapshot `fs::copy`
        // succeeds, while disallowing `FILE_SHARE_DELETE` so `fs::rename(live_db, ...)` fails with OS error 32!
        let locked_handle = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .share_mode(1)
            .open(&live_db)
            .expect("open with FILE_SHARE_READ only");

        let res = restore_db_from_backup(&candidate, &live_db, &safety_dir);
        assert!(res.is_err(), "restore must fail cleanly while live_db is locked");
        assert!(
            wal_path.exists(),
            "WAL sidecar MUST NOT be deleted when live_db cannot be replaced!"
        );
        assert_eq!(
            fs::read(&wal_path).unwrap(),
            b"UNCOMMITTED_WAL_FRAMES_DO_NOT_LOSE"
        );

        drop(locked_handle);
        // Once unlocked, restore succeeds AND cleans up stale -wal
        let ok_res = restore_db_from_backup(&candidate, &live_db, &safety_dir).unwrap();
        assert!(!wal_path.exists(), "stale WAL removed after successful DB swap");
        assert!(Path::new(&format!("{}-wal", ok_res.safety_backup_path)).exists());

        let _ = fs::remove_dir_all(&dir);
    }
}
