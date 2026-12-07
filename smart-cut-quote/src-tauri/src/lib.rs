// Commands module for external executables
mod commands;

// Integrated nesting engine (replaces sparrow-cli.exe)
pub mod license;
pub mod nesting_engine;

use commands::dwg_converter::{convert_dwg_to_dxf, is_dwg_conversion_available};
use std::path::{Path, PathBuf};
use tauri_plugin_sql::{Migration, MigrationKind};

const MAX_DXF_FILE_BYTES: u64 = 50 * 1024 * 1024;
const MAX_IMAGE_FILE_BYTES: u64 = 25 * 1024 * 1024;

pub(crate) const WINDOWS_RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

pub(crate) fn is_regular_non_reparse(meta: &std::fs::Metadata) -> bool {
    if meta.file_type().is_symlink() {
        return false;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return false;
        }
    }
    true
}

pub(crate) fn is_windows_reserved_filename(file_name: &str) -> bool {
    let first_stem = file_name
        .split('.')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_uppercase();
    WINDOWS_RESERVED_NAMES.contains(&first_stem.as_str())
}

/// Shared local-disk path hygiene (`MED-02` & `LOW-02`):
/// Rejects UNC/SMB paths (`\\server\share\...`, `//...`, `\\?\...`, `\??\...`) to prevent
/// Net-NTLMv2 credential leaks, enforces absolute local `Prefix::Disk(_)`, blocks `..`,
/// NTFS Alternate Data Streams (`:`), Windows reserved device names (`CON.v1.dxf`), and
/// NTFS symlinks/junctions (`FILE_ATTRIBUTE_REPARSE_POINT = 0x400`) on existing ancestors.
pub(crate) fn validate_local_non_unc_file_path(
    raw: &str,
    label: &str,
    require_existing_parent: bool,
) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(format!("Đường dẫn {label} không hợp lệ"));
    }
    if trimmed.starts_with(r"\\") || trimmed.starts_with("//") || trimmed.starts_with(r"\??\") {
        return Err(format!(
            "Không cho phép truy cập {label} qua đường dẫn mạng UNC hoặc thiết bị hệ thống"
        ));
    }

    let path = PathBuf::from(trimmed);
    if !path.is_absolute() {
        return Err(format!(
            "Đường dẫn {label} phải là đường dẫn tuyệt đối trên ổ đĩa cục bộ"
        ));
    }
    #[cfg(windows)]
    {
        use std::path::{Component, Prefix};
        match path.components().next() {
            Some(Component::Prefix(prefix_comp))
                if matches!(prefix_comp.kind(), Prefix::Disk(_)) => {}
            _ => {
                return Err(format!(
                    "Chỉ cho phép thao tác {label} trên ổ đĩa cục bộ"
                ))
            }
        }
        if path
            .components()
            .any(|c| matches!(c, Component::ParentDir))
        {
            return Err(format!(
                "Đường dẫn {label} không được chứa thành phần '..'"
            ));
        }
    }

    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| format!("Tên {label} không hợp lệ"))?;
    if file_name.contains(':') || file_name.chars().any(|c| c.is_control()) {
        return Err(format!("Tên {label} chứa ký tự không hợp lệ"));
    }
    if is_windows_reserved_filename(file_name) {
        return Err(format!(
            "Tên {label} trùng tên thiết bị hệ thống Windows"
        ));
    }

    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            if require_existing_parent && !parent.exists() {
                return Err(format!("Không tìm thấy thư mục chứa {label}"));
            }
            for ancestor in parent.ancestors() {
                if ancestor.as_os_str().is_empty() || ancestor.parent().is_none() {
                    break;
                }
                match std::fs::symlink_metadata(ancestor) {
                    Ok(pmeta) => {
                        if !is_regular_non_reparse(&pmeta) || !pmeta.is_dir() {
                            return Err(format!(
                                "Thư mục chứa {label} không được là symlink hoặc junction"
                            ));
                        }
                    }
                    Err(_) if require_existing_parent => {
                        return Err(format!("Không tìm thấy thư mục chứa {label}"));
                    }
                    Err(_) => continue,
                }
            }
        }
    }

    Ok(path)
}

/// Validate that a user/frontend-provided path targets a regular local `.dxf` file
/// (rejecting non-DXF extensions, UNC/SMB paths, Windows device paths/names including `CON.v1.dxf`,
/// NTFS ADS `:`, and symlinks/junctions `0x400`).
pub fn validate_dxf_path(raw: &str, must_exist: bool) -> Result<PathBuf, String> {
    let path = validate_local_non_unc_file_path(raw, "file DXF", must_exist)?;
    let is_dxf = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("dxf"))
        .unwrap_or(false);
    if !is_dxf {
        return Err("Chỉ cho phép đọc/ghi file định dạng .dxf".to_string());
    }

    match std::fs::symlink_metadata(&path) {
        Ok(meta) => {
            if !is_regular_non_reparse(&meta) {
                return Err(
                    "Không cho phép đọc/ghi file DXF thông qua symlink hoặc reparse point"
                        .to_string(),
                );
            }
            if !meta.is_file() {
                return Err("Đường dẫn không phải là file DXF hợp lệ".to_string());
            }
            if must_exist && meta.len() > MAX_DXF_FILE_BYTES {
                return Err(format!(
                    "File DXF vượt quá giới hạn dung lượng {} MB",
                    MAX_DXF_FILE_BYTES / (1024 * 1024)
                ));
            }
        }
        Err(_) if must_exist => {
            return Err(format!("Không tìm thấy file DXF '{}'", path.display()));
        }
        Err(_) => {}
    }

    Ok(path)
}

/// Get database migrations
pub(crate) fn get_migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "Initial schema with all tables",
            sql: include_str!("../migrations/001_initial_schema.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "Simplify operations to only Bending",
            sql: include_str!("../migrations/002_simplify_operations.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "Add cut_price_per_meter to material_stock for length-based pricing",
            sql: include_str!("../migrations/003_add_material_pricing.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "Add nesting settings and currency symbol",
            sql: include_str!("../migrations/004_add_nesting_settings.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "Add tasks table for workflow management",
            sql: include_str!("../migrations/005_add_tasks.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "Add production tracking and soft delete",
            sql: include_str!("../migrations/006_add_production_tracking.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "Consolidate quote_revisions, tasks v2 reminder schema, material_remnants, and volume_discount_tiers",
            sql: include_str!("../migrations/012_consolidated_revisions_tasks_settings.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "Vietnam 2026 realistic VND workshop defaults and bending v2 hygiene",
            sql: include_str!("../migrations/013_vn_2026_defaults_and_bending_v2.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 9,
            description: "Dashboard tasks v3 workshop categories, due dates, snooze, and quote context",
            sql: include_str!("../migrations/014_tasks_v3_workshop_ux.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 10,
            description: "Workshop Mini-ERP v1: shop stages, delivery dates, payments, extra costs, and monthly overhead",
            sql: include_str!("../migrations/015_mini_erp_workshop_v1.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

/// Run nesting optimization using integrated engine
///
/// This replaces the old CLI-based approach with direct function call.
/// Should be called via spawn_blocking for long-running operations.
#[tauri::command]
async fn run_nesting_integrated(
    input: nesting_engine::NestingInput,
) -> Result<nesting_engine::NestingOutput, String> {
    license::guard::ensure_active_license().await?;

    // Run in blocking thread to avoid freezing UI
    tauri::async_runtime::spawn_blocking(move || nesting_engine::run_nesting_engine(input))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

/// Read DXF file content from disk (restricted to regular .dxf files <= 50 MB)
///
/// Used by DXF parser, thumbnail renderer, and DXF healing editor
#[tauri::command]
async fn read_dxf_file(path: String) -> Result<String, String> {
    license::guard::ensure_active_license().await?;
    let valid_path = validate_dxf_path(&path, true)?;
    std::fs::read_to_string(&valid_path)
        .map_err(|e| format!("Failed to read DXF file '{}': {}", valid_path.display(), e))
}

/// Write DXF file content to disk (restricted to regular .dxf files <= 50 MB)
///
/// Used by DXF healing editor and nesting DXF exporter
#[tauri::command]
async fn write_dxf_file(path: String, content: String) -> Result<(), String> {
    license::guard::ensure_active_license().await?;
    if content.len() as u64 > MAX_DXF_FILE_BYTES {
        return Err(format!(
            "Nội dung DXF vượt quá giới hạn {} MB",
            MAX_DXF_FILE_BYTES / (1024 * 1024)
        ));
    }
    let valid_path = validate_dxf_path(&path, false)?;
    if let Some(parent) = valid_path.parent() {
        if !parent.as_os_str().is_empty() && !Path::new(parent).exists() {
            return Err("Thư mục lưu file DXF không tồn tại".to_string());
        }
    }
    std::fs::write(&valid_path, content)
        .map_err(|e| format!("Failed to write DXF file '{}': {}", valid_path.display(), e))
}

fn has_valid_image_magic_bytes(bytes: &[u8]) -> bool {
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if bytes.len() >= 8 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n" {
        return true;
    }
    // JPEG: FF D8 FF
    if bytes.len() >= 3 && bytes[0..3] == [0xFF, 0xD8, 0xFF] {
        return true;
    }
    // WEBP: RIFF....WEBP
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return true;
    }
    false
}

/// Strictly validate and read a local raster image file (`.jpg`, `.jpeg`, `.png`, `.webp`)
/// up to 25 MB for Photo-to-CAD, blocking UNC/SMB paths, NTFS ADS, symlinks/junctions,
/// Windows reserved device names, and spoofed non-image files.
pub fn validate_and_read_image_bytes(raw: &str) -> Result<Vec<u8>, String> {
    let path = validate_local_non_unc_file_path(raw, "file ảnh", true)?;

    let is_allowed_ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|ext| {
            matches!(
                ext.to_ascii_lowercase().as_str(),
                "jpg" | "jpeg" | "png" | "webp"
            )
        })
        .unwrap_or(false);
    if !is_allowed_ext {
        return Err("Chỉ hỗ trợ đọc file ảnh .jpg, .jpeg, .png hoặc .webp".to_string());
    }

    let meta = std::fs::symlink_metadata(&path)
        .map_err(|_| format!("Không tìm thấy file ảnh '{}'", path.display()))?;
    if !is_regular_non_reparse(&meta) || !meta.is_file() {
        return Err("Không cho phép đọc ảnh qua symlink hoặc reparse point".to_string());
    }
    if meta.len() == 0 || meta.len() > MAX_IMAGE_FILE_BYTES {
        return Err(format!(
            "Dung lượng file ảnh không hợp lệ (tối đa {} MB)",
            MAX_IMAGE_FILE_BYTES / (1024 * 1024)
        ));
    }

    let bytes = std::fs::read(&path)
        .map_err(|e| format!("Không đọc được file ảnh '{}': {}", path.display(), e))?;
    if bytes.len() as u64 > MAX_IMAGE_FILE_BYTES || !has_valid_image_magic_bytes(&bytes) {
        return Err(
            "Nội dung file không khớp chữ ký nhị phân ảnh hợp lệ (PNG/JPEG/WEBP)".to_string(),
        );
    }

    Ok(bytes)
}

#[tauri::command]
async fn read_image_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    license::guard::ensure_active_license().await?;
    let bytes = validate_and_read_image_bytes(&path)?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    commands::feedback::install_panic_hook();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:smart_cut_quote.db", get_migrations())
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            convert_dwg_to_dxf,
            is_dwg_conversion_available,
            commands::step_unfold::is_step_unfold_available,
            commands::step_unfold::unfold_step_assembly,
            commands::step_unfold::read_step_or_glb_bytes,
            run_nesting_integrated,
            read_dxf_file,
            write_dxf_file,
            read_image_bytes,
            commands::cad_part::create_cad_part_copy,
            commands::cad_part::create_cad_selected_copy,
            commands::cad_part::replace_cad_file,
            commands::license::license_state,
            commands::license::license_config,
            commands::license::license_activate,
            commands::license::license_recheck,
            commands::license::license_deactivate,
            commands::feedback::take_pending_rust_crash,
            commands::feedback::submit_feedback_report,
            commands::feedback::submit_crash_report,
            commands::backup::get_database_info,
            commands::backup::backup_database_file,
            commands::backup::validate_backup_file,
            commands::backup::restore_database_file,
            commands::cloud_sync::saas_api_json,
            commands::cloud_sync::inspect_local_database_for_sync,
            commands::cloud_sync::compute_desktop_db_fingerprint,
            commands::cloud_sync::create_cloud_sync_safety_backup,
            commands::cloud_sync::push_desktop_workspace_to_cloud,
            commands::cloud_sync::pull_cloud_workspace_to_desktop,
            commands::cloud_sync::resolve_or_materialize_vfs_path,
            commands::cloud_sync::restore_database_snapshot_atomic
        ])
        .setup(|_| {
            std::thread::spawn(|| {
                commands::dwg_converter::cleanup_stale_dwg_temp_dirs(
                    std::time::Duration::from_secs(24 * 3600),
                );
                commands::step_unfold::cleanup_stale_step_temp_dirs(
                    std::time::Duration::from_secs(24 * 3600),
                );
            });
            tauri::async_runtime::spawn(async {
                license::scheduler::startup_check().await;
                license::scheduler::spawn_weekly_checker();
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod dxf_path_security_tests {
    use super::*;

    #[test]
    fn rejects_non_dxf_extensions_unc_ads_and_device_paths() {
        assert!(validate_dxf_path("C:\\Windows\\System32\\cmd.exe", false).is_err());
        assert!(validate_dxf_path("C:\\Users\\test\\payload.bat", false).is_err());
        assert!(validate_dxf_path("C:\\Users\\test\\notes.json", false).is_err());
        assert!(validate_dxf_path(r"\\.\PhysicalDrive0.dxf", false).is_err());
        assert!(validate_dxf_path(r"\\192.168.1.50\share\part.dxf", false).is_err());
        assert!(validate_dxf_path(r"//evil-smb/share/part.dxf", false).is_err());
        assert!(validate_dxf_path(r"\\?\UNC\evil\share\part.dxf", false).is_err());
        assert!(validate_dxf_path(r"\\?\C:\temp\part.dxf", false).is_err());
        assert!(validate_dxf_path("C:\\temp\\CON.dxf", false).is_err());
        assert!(validate_dxf_path("C:\\temp\\CON.v1.dxf", false).is_err());
        assert!(validate_dxf_path("C:\\temp\\lpt1.part.dxf", false).is_err());
        assert!(validate_dxf_path("C:\\temp\\part.dxf:ads.dxf", false).is_err());
        assert!(validate_dxf_path("C:\\temp\\..\\part.dxf", false).is_err());
        assert!(validate_dxf_path("relative\\part.dxf", false).is_err());
        assert!(validate_dxf_path("", false).is_err());
    }

    #[test]
    fn accepts_regular_dxf_file() {
        let dir = std::env::temp_dir().join(format!("scq_dxf_sec_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("part.dxf");
        std::fs::write(&file, "0\nEOF\n").unwrap();
        assert!(validate_dxf_path(&file.to_string_lossy(), true).is_ok());
        assert!(validate_dxf_path(&dir.join("new_part.DXF").to_string_lossy(), false).is_ok());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn migrations_register_ordered_versions_without_duplicate_validity_days() {
        let migrations = get_migrations();
        assert_eq!(migrations.len(), 10);
        let versions: Vec<i64> = migrations.iter().map(|m| m.version).collect();
        assert_eq!(versions, vec![1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
        let mig7 = &migrations[6];
        assert!(mig7.sql.contains("CREATE TABLE IF NOT EXISTS quote_revisions"));
        assert!(!mig7.sql.to_ascii_lowercase().contains("add column validity_days"));
        let mig8 = &migrations[7];
        assert!(mig8.sql.contains("hole_fee_combination_mode"));
        let mig9 = &migrations[8];
        assert!(mig9.sql.contains("ALTER TABLE tasks ADD COLUMN task_category"));
        let mig10 = &migrations[9];
        assert!(mig10.sql.contains("CREATE TABLE IF NOT EXISTS workshop_monthly_expenses"));
        assert!(mig10.sql.contains("ALTER TABLE quotes ADD COLUMN shop_stage"));
    }

    #[test]
    fn read_dxf_and_image_ipc_commands_wait_for_startup_check_and_enforce_realtime_expiry() {
        let dir = std::env::temp_dir().join(format!("scq_ipc_guard_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let dxf_path = dir.join("guard_part.dxf");
        std::fs::write(&dxf_path, "0\nEOF\n").unwrap();
        let png_path = dir.join("guard_img.png");
        std::fs::write(
            &png_path,
            vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D],
        )
        .unwrap();

        let lic_dir = dir.join("lic");
        std::fs::create_dir_all(&lic_dir).unwrap();
        std::env::set_var("SCQ_LICENSE_DIR", &lic_dir);
        license::reset_startup_gate_for_test();

        // 1. Fresh unactivated Desktop installs fail closed (`NotActivated`) — no anonymous offline trial!
        tauri::async_runtime::block_on(async {
            assert!(
                read_dxf_file(dxf_path.to_string_lossy().to_string())
                    .await
                    .is_err(),
                "unactivated Desktop install must reject read_dxf_file until activated via Zalo/License Key"
            );
            assert!(
                read_image_bytes(png_path.to_string_lossy().to_string())
                    .await
                    .is_err(),
                "unactivated Desktop install must reject read_image_bytes until activated"
            );
        });

        // 1b. Once activated with a valid non-expired Active lease, both commands succeed immediately
        let future_ts = license::now_ts() + 30 * 86_400;
        license::set_state(license::LicenseState::Active {
            license_key: "SCQ-WEB-EARLY".into(),
            plan: "early_access".into(),
            lease_exp: future_ts,
            license_exp: future_ts,
            next_verify_due_at: future_ts,
        });
        tauri::async_runtime::block_on(async {
            let content = read_dxf_file(dxf_path.to_string_lossy().to_string())
                .await
                .expect("read_dxf_file should succeed under active Early Access lease");
            assert_eq!(content, "0\nEOF\n");
            assert!(
                read_image_bytes(png_path.to_string_lossy().to_string())
                    .await
                    .is_ok(),
                "read_image_bytes should succeed under active Early Access lease"
            );
        });

        // 2. When Trial or Lease expires in real time on a 24/7 session, both commands AND license_state() fail closed immediately!
        license::set_state(license::LicenseState::Trial {
            started_at: 100,
            trial_end: 200, // in the past (< now_ts)
            days_left: 1,
        });
        tauri::async_runtime::block_on(async {
            let polled_trial = commands::license::license_state().await;
            assert_eq!(
                polled_trial,
                license::LicenseState::NotActivated,
                "license_state() on a 24/7 session must transition expired Trial to NotActivated immediately"
            );
            assert!(read_dxf_file(dxf_path.to_string_lossy().to_string())
                .await
                .is_err());
            assert!(read_image_bytes(png_path.to_string_lossy().to_string())
                .await
                .is_err());
        });

        license::set_state(license::LicenseState::Active {
            license_key: "SCQ-EXP-247".into(),
            plan: "monthly".into(),
            lease_exp: 9_999_999_999,
            license_exp: 200, // subscription expired (< now_ts)
            next_verify_due_at: 9_999_999_999,
        });
        tauri::async_runtime::block_on(async {
            let polled_active = commands::license::license_state().await;
            assert!(
                matches!(polled_active, license::LicenseState::Expired { .. }),
                "license_state() on a 24/7 session must transition expired subscription to Expired immediately, got {polled_active:?}"
            );
        });

        std::env::remove_var("SCQ_LICENSE_DIR");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn image_reader_validates_extension_path_and_magic_headers() {
        let dir = std::env::temp_dir().join(format!("scq_img_sec_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();

        // Valid PNG magic header
        let png_path = dir.join("sample.png");
        let png_bytes = vec![
            0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D,
        ];
        std::fs::write(&png_path, &png_bytes).unwrap();
        assert_eq!(
            validate_and_read_image_bytes(&png_path.to_string_lossy()).unwrap(),
            png_bytes
        );

        // Valid JPEG magic header
        let jpg_path = dir.join("photo.JPG");
        let jpg_bytes = vec![0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, b'J', b'F', b'I', b'F'];
        std::fs::write(&jpg_path, &jpg_bytes).unwrap();
        assert_eq!(
            validate_and_read_image_bytes(&jpg_path.to_string_lossy()).unwrap(),
            jpg_bytes
        );

        // Valid WEBP magic header
        let webp_path = dir.join("part.webp");
        let webp_bytes = b"RIFF\x10\x00\x00\x00WEBPVP8 ".to_vec();
        std::fs::write(&webp_path, &webp_bytes).unwrap();
        assert_eq!(
            validate_and_read_image_bytes(&webp_path.to_string_lossy()).unwrap(),
            webp_bytes
        );

        // Spoofed extension (.png containing MZ / text instead of image magic header)
        let fake_png = dir.join("evil.png");
        std::fs::write(&fake_png, b"MZ\x90\x00not_an_image").unwrap();
        assert!(validate_and_read_image_bytes(&fake_png.to_string_lossy()).is_err());

        // Non-image extension, UNC path, NTFS ADS, Windows device name with extra dot, relative/parent-traversal path
        assert!(validate_and_read_image_bytes(&dir.join("script.svg").to_string_lossy()).is_err());
        assert!(validate_and_read_image_bytes(r"\\192.168.1.10\share\leak.png").is_err());
        assert!(validate_and_read_image_bytes(&format!("{}:secret", png_path.display())).is_err());
        assert!(validate_and_read_image_bytes(&dir.join("CON.v1.png").to_string_lossy()).is_err());
        assert!(validate_and_read_image_bytes(r"relative\sample.png").is_err());
        assert!(
            validate_and_read_image_bytes(&format!(r"{}\..\sample.png", dir.display())).is_err()
        );

        let _ = std::fs::remove_dir_all(&dir);
    }
}
