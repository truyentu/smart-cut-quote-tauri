use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime};
use tauri::Manager;

/// Maximum allowed STEP input size on Desktop (250 MB).
const MAX_DESKTOP_STEP_BYTES: u64 = 250 * 1024 * 1024;
/// Maximum allowed binary `.glb` preview mesh size (50 MB).
const MAX_GLB_PREVIEW_BYTES: u64 = 50 * 1024 * 1024;
/// Maximum allowed `manifest.json` size emitted by sidecar (32 MB).
const MAX_STEP_MANIFEST_BYTES: u64 = 32 * 1024 * 1024;
/// Hard wall-clock timeout for `smartcut-step-unfold.exe` sidecar execution.
const STEP_SIDECAR_TIMEOUT: Duration = Duration::from_secs(120);

const SIDECAR_EXE_NAME: &str = "smartcut-step-unfold.exe";

fn is_trusted_step_sidecar(path: &Path) -> bool {
    let matches_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .map(|n| n.eq_ignore_ascii_case(SIDECAR_EXE_NAME))
        .unwrap_or(false);
    if !matches_name {
        return false;
    }
    match std::fs::symlink_metadata(path) {
        Ok(meta) => meta.is_file() && meta.len() > 65_536 && crate::is_regular_non_reparse(&meta),
        Err(_) => false,
    }
}

pub fn resolve_step_unfold_sidecar(app_handle: Option<&tauri::AppHandle>) -> Option<PathBuf> {
    if let Some(handle) = app_handle {
        if let Ok(bundled) = handle.path().resolve(
            format!("resources/step-unfold/{SIDECAR_EXE_NAME}"),
            tauri::path::BaseDirectory::Resource,
        ) {
            if is_trusted_step_sidecar(&bundled) {
                return Some(bundled);
            }
        }
    }

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            for rel in [
                PathBuf::from(SIDECAR_EXE_NAME),
                PathBuf::from("resources")
                    .join("step-unfold")
                    .join(SIDECAR_EXE_NAME),
            ] {
                let candidate = exe_dir.join(rel);
                if is_trusted_step_sidecar(&candidate) {
                    return Some(candidate);
                }
            }
        }
    }

    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let dev_candidates = [
        manifest_dir
            .join("resources")
            .join("step-unfold")
            .join(SIDECAR_EXE_NAME),
        manifest_dir
            .parent()
            .and_then(|p| p.parent())
            .map(|repo_root| repo_root.join("binaries").join(SIDECAR_EXE_NAME))
            .unwrap_or_default(),
    ];
    for candidate in dev_candidates {
        if !candidate.as_os_str().is_empty() && is_trusted_step_sidecar(&candidate) {
            return Some(candidate);
        }
    }

    None
}

fn has_iso_10303_21_signature(header_bytes: &[u8]) -> bool {
    let text = String::from_utf8_lossy(header_bytes);
    text.contains("ISO-10303-21")
}

fn has_valid_glb_v2_magic(bytes: &[u8]) -> bool {
    bytes.len() >= 12
        && &bytes[0..4] == b"glTF"
        && u32::from_le_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]) == 2
}

/// Validate that `raw` points to a regular local `.step` / `.stp` file (`<= 250 MB`)
/// with a genuine `ISO-10303-21` header, blocking UNC/SMB, ADS, reserved device names, and symlinks.
pub fn validate_step_input_path(raw: &str) -> Result<PathBuf, String> {
    let path = crate::validate_local_non_unc_file_path(raw, "file STEP", true)?;
    let is_step_ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|ext| matches!(ext.to_ascii_lowercase().as_str(), "step" | "stp"))
        .unwrap_or(false);
    if !is_step_ext {
        return Err("Chỉ hỗ trợ đọc file mô hình 3D định dạng .step hoặc .stp".to_string());
    }

    let meta = std::fs::symlink_metadata(&path)
        .map_err(|_| format!("Không tìm thấy file STEP '{}'", path.display()))?;
    if !crate::is_regular_non_reparse(&meta) || !meta.is_file() {
        return Err("Không cho phép đọc file STEP qua symlink hoặc reparse point".to_string());
    }
    let len = meta.len();
    if len == 0 || len > MAX_DESKTOP_STEP_BYTES {
        return Err(format!(
            "Dung lượng file STEP không hợp lệ (tối đa {} MB trên Desktop)",
            MAX_DESKTOP_STEP_BYTES / (1024 * 1024)
        ));
    }

    let mut f = std::fs::File::open(&path)
        .map_err(|e| format!("Không thể mở file STEP '{}': {e}", path.display()))?;
    let mut head = [0u8; 4096];
    let n = f
        .read(&mut head)
        .map_err(|e| format!("Không đọc được phần đầu file STEP '{}': {e}", path.display()))?;
    if !has_iso_10303_21_signature(&head[..n]) {
        return Err(
            "Nội dung file không có chữ ký chuẩn STEP ISO-10303-21 hợp lệ".to_string(),
        );
    }

    Ok(path)
}

/// Validate and read a binary `.glb` preview mesh or `.step`/`.stp` model from local disk.
pub fn validate_and_read_step_or_glb_bytes(raw: &str) -> Result<Vec<u8>, String> {
    let path = crate::validate_local_non_unc_file_path(raw, "file 3D", true)?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();

    let max_bytes = match ext.as_str() {
        "glb" => MAX_GLB_PREVIEW_BYTES,
        "step" | "stp" => MAX_DESKTOP_STEP_BYTES,
        _ => return Err("Chỉ hỗ trợ đọc nhị phân cho file .glb, .step hoặc .stp".to_string()),
    };

    let meta = std::fs::symlink_metadata(&path)
        .map_err(|_| format!("Không tìm thấy file 3D '{}'", path.display()))?;
    if !crate::is_regular_non_reparse(&meta) || !meta.is_file() {
        return Err("Không cho phép đọc file 3D qua symlink hoặc reparse point".to_string());
    }
    if meta.len() == 0 || meta.len() > max_bytes {
        return Err(format!(
            "Dung lượng file 3D vượt quá giới hạn {} MB",
            max_bytes / (1024 * 1024)
        ));
    }

    let bytes = std::fs::read(&path)
        .map_err(|e| format!("Không đọc được file 3D '{}': {e}", path.display()))?;
    if ext == "glb" {
        if !has_valid_glb_v2_magic(&bytes) {
            return Err("Nội dung file .glb không khớp định dạng glTF 2.0 hợp lệ".to_string());
        }
    } else {
        let probe_len = bytes.len().min(4096);
        if !has_iso_10303_21_signature(&bytes[..probe_len]) {
            return Err(
                "Nội dung file STEP không khớp chữ ký ISO-10303-21 hợp lệ".to_string(),
            );
        }
    }

    Ok(bytes)
}

/// Sweep stale `%TEMP%/scq-step-*` workspaces older than `max_age`, skipping symlinks/reparse points.
pub fn cleanup_stale_step_temp_dirs(max_age: Duration) {
    let root = std::env::temp_dir();
    let now = SystemTime::now();
    let Ok(entries) = std::fs::read_dir(&root) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name_str) = name.to_str() else {
            continue;
        };
        if !name_str.starts_with("scq-step-") {
            continue;
        }
        let path = entry.path();
        let Ok(meta) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        if !meta.is_dir() || !crate::is_regular_non_reparse(&meta) {
            continue;
        }
        let Ok(modified) = meta.modified() else {
            continue;
        };
        if let Ok(age) = now.duration_since(modified) {
            if age >= max_age {
                let _ = std::fs::remove_dir_all(&path);
            }
        }
    }
}

fn run_sidecar_with_timeout(
    cmd: &mut Command,
    timeout: Duration,
) -> Result<(std::process::ExitStatus, String, String), String> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Không thể khởi chạy sidecar STEP ({SIDECAR_EXE_NAME}): {e}"))?;

    let stdout_handle = child.stdout.take().map(|mut pipe| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = (&mut pipe).take(16_384).read_to_end(&mut buf);
            String::from_utf8_lossy(&buf).into_owned()
        })
    });
    let stderr_handle = child.stderr.take().map(|mut pipe| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = (&mut pipe).take(16_384).read_to_end(&mut buf);
            String::from_utf8_lossy(&buf).into_owned()
        })
    });

    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let stdout = stdout_handle.and_then(|h| h.join().ok()).unwrap_or_default();
                let stderr = stderr_handle.and_then(|h| h.join().ok()).unwrap_or_default();
                return Ok((status, stdout, stderr));
            }
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    let _ = stdout_handle.map(|h| h.join());
                    let _ = stderr_handle.map(|h| h.join());
                    return Err(format!(
                        "Quá thời gian xử lý mô hình STEP sau {} giây",
                        timeout.as_secs()
                    ));
                }
                std::thread::sleep(Duration::from_millis(40));
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("Lỗi khi chờ tiến trình trải phẳng STEP: {e}"));
            }
        }
    }
}

fn verify_emitted_artifact_path(raw_opt: Option<&str>, expected_out_dir: &Path) -> Result<(), String> {
    let Some(raw) = raw_opt else {
        return Ok(());
    };
    let candidate = PathBuf::from(raw);
    let meta = std::fs::symlink_metadata(&candidate)
        .map_err(|_| format!("Không tìm thấy tệp kết xuất từ sidecar STEP: {raw}"))?;
    if !meta.is_file() || !crate::is_regular_non_reparse(&meta) {
        return Err(format!("Tệp kết xuất từ sidecar STEP không hợp lệ: {raw}"));
    }
    let canon_dir = std::fs::canonicalize(expected_out_dir)
        .unwrap_or_else(|_| expected_out_dir.to_path_buf());
    let canon_file = std::fs::canonicalize(&candidate).unwrap_or(candidate);
    if !canon_file.starts_with(&canon_dir) {
        return Err("Tệp kết xuất STEP nằm ngoài thư mục cách ly cho phép".to_string());
    }
    Ok(())
}

pub fn unfold_step_assembly_blocking(
    app_handle: Option<&tauri::AppHandle>,
    mut request: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let req_obj = request
        .as_object_mut()
        .ok_or_else(|| "Yêu cầu StepUnfoldRequest không đúng định dạng JSON object".to_string())?;

    let raw_step_path = req_obj
        .get("stepFilePath")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Thiếu trường stepFilePath trong StepUnfoldRequest".to_string())?;

    let valid_step_path = validate_step_input_path(raw_step_path)?;
    req_obj.insert(
        "stepFilePath".to_string(),
        serde_json::Value::String(valid_step_path.to_string_lossy().into_owned()),
    );

    let sidecar_bin = resolve_step_unfold_sidecar(app_handle).ok_or_else(|| {
        format!(
            "Không tìm thấy bộ giải trải phẳng 3D ({SIDECAR_EXE_NAME}) trong gói cài đặt Desktop"
        )
    })?;

    let stage_root = std::env::temp_dir().join(format!("scq-step-{}", uuid::Uuid::new_v4()));
    let out_dir = stage_root.join("out");
    std::fs::create_dir_all(&out_dir)
        .map_err(|e| format!("Không tạo được thư mục tạm cho STEP: {e}"))?;

    let req_json_path = stage_root.join("request.json");
    let serialized_req = serde_json::to_vec(&request)
        .map_err(|e| format!("Không thể tuần tự hóa StepUnfoldRequest: {e}"))?;
    std::fs::write(&req_json_path, &serialized_req)
        .map_err(|e| format!("Không ghi được request.json tạm: {e}"))?;

    let mut cmd = Command::new(&sidecar_bin);
    cmd.arg("--request")
        .arg(&req_json_path)
        .arg("--output-dir")
        .arg(&out_dir);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }

    let (status, stdout, stderr) = run_sidecar_with_timeout(&mut cmd, STEP_SIDECAR_TIMEOUT)?;
    if !status.success() {
        // Parse structured JSON error if sidecar emitted one
        for stream in [&stderr, &stdout] {
            if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(stream.trim()) {
                if let Some(err_msg) = parsed.get("error").and_then(|v| v.as_str()) {
                    return Err(format!("Lỗi giải trải phẳng STEP: {err_msg}"));
                }
            }
        }
        let detail = if !stderr.trim().is_empty() {
            stderr.trim()
        } else {
            stdout.trim()
        };
        return Err(format!(
            "Sidecar trải phẳng STEP kết thúc với mã lỗi {:?}: {}",
            status.code(),
            detail.chars().take(400).collect::<String>()
        ));
    }

    let manifest_path = out_dir.join("manifest.json");
    let manifest_meta = std::fs::symlink_metadata(&manifest_path)
        .map_err(|_| "Sidecar STEP đã chạy xong nhưng thiếu manifest.json đầu ra".to_string())?;
    if !manifest_meta.is_file() || !crate::is_regular_non_reparse(&manifest_meta) {
        return Err("manifest.json đầu ra không phải tệp thông thường hợp lệ".to_string());
    }
    if manifest_meta.len() == 0 || manifest_meta.len() > MAX_STEP_MANIFEST_BYTES {
        return Err("Kích thước manifest.json vượt ngoài ngưỡng an toàn".to_string());
    }

    let manifest_bytes = std::fs::read(&manifest_path)
        .map_err(|e| format!("Không đọc được manifest.json từ sidecar STEP: {e}"))?;
    let manifest_json: serde_json::Value = serde_json::from_slice(&manifest_bytes)
        .map_err(|e| format!("Dữ liệu manifest.json từ sidecar STEP bị hỏng: {e}"))?;

    if let Some(parts) = manifest_json
        .get("uniqueParts")
        .and_then(|v| v.as_array())
    {
        for part in parts {
            verify_emitted_artifact_path(
                part.get("annotatedDxfPath").and_then(|v| v.as_str()),
                &out_dir,
            )?;
            verify_emitted_artifact_path(
                part.get("cleanCutDxfPath").and_then(|v| v.as_str()),
                &out_dir,
            )?;
            verify_emitted_artifact_path(
                part.get("previewMeshGlbPath").and_then(|v| v.as_str()),
                &out_dir,
            )?;
        }
    }

    Ok(manifest_json)
}

#[tauri::command]
pub async fn is_step_unfold_available(app_handle: tauri::AppHandle) -> bool {
    resolve_step_unfold_sidecar(Some(&app_handle)).is_some()
}

#[tauri::command(rename_all = "camelCase")]
pub async fn unfold_step_assembly(
    app_handle: tauri::AppHandle,
    request: serde_json::Value,
) -> Result<serde_json::Value, String> {
    crate::license::guard::ensure_active_license().await?;

    tauri::async_runtime::spawn_blocking(move || {
        unfold_step_assembly_blocking(Some(&app_handle), request)
    })
    .await
    .map_err(|e| format!("Task join error: {e}"))?
}

#[tauri::command]
pub async fn read_step_or_glb_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    crate::license::guard::ensure_active_license().await?;
    let bytes = validate_and_read_step_or_glb_bytes(&path)?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn step_input_validator_blocks_unc_ads_reserved_and_spoofed_files() {
        assert!(validate_step_input_path(r"\\192.168.1.25\share\bracket.step").is_err());
        assert!(validate_step_input_path(r"//evil-smb/share/bracket.stp").is_err());
        assert!(validate_step_input_path("C:\\temp\\CON.step").is_err());
        assert!(validate_step_input_path("C:\\temp\\part.step:secret.step").is_err());
        assert!(validate_step_input_path("C:\\temp\\..\\part.step").is_err());
        assert!(validate_step_input_path("C:\\Windows\\System32\\cmd.exe").is_err());

        let temp_dir =
            std::env::temp_dir().join(format!("scq_step_sec_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&temp_dir).unwrap();

        let spoofed = temp_dir.join("spoofed.step");
        std::fs::write(&spoofed, b"MZ\x90\x00not_an_iso_10303_21_file").unwrap();
        assert!(validate_step_input_path(&spoofed.to_string_lossy()).is_err());

        let valid = temp_dir.join("valid.stp");
        std::fs::write(
            &valid,
            b"ISO-10303-21;\nHEADER;\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n",
        )
        .unwrap();
        assert!(validate_step_input_path(&valid.to_string_lossy()).is_ok());
    }

    #[test]
    fn sidecar_cli_executes_multilevel_assembly_end_to_end() {
        let sidecar = resolve_step_unfold_sidecar(None)
            .expect("Expected smartcut-step-unfold.exe sidecar in dev/resources or binaries/");
        assert!(sidecar.exists());

        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let fixture_step = manifest_dir
            .parent()
            .unwrap()
            .parent()
            .unwrap()
            .join("step-unfold-engine")
            .join("tests")
            .join("fixtures")
            .join("assembly_multilevel_lr.step");
        assert!(
            fixture_step.exists(),
            "Fixture STEP missing at {}",
            fixture_step.display()
        );

        let request = serde_json::json!({
            "requestId": "rust-sidecar-e2e-01",
            "stepFilePath": fixture_step.to_string_lossy(),
            "displayFileName": "assembly_multilevel_lr.step",
            "materialGroup": "steel_mild",
            "densityKgPerDm3": 7.85,
            "utsMpa": 420.0,
            "hasDirectionalSurface": false,
            "compensationMode": "shop_bend_deduction",
            "defaultKFactor": 0.42,
            "shopRules": [],
            "dxfExportVariant": "cypcut_annotated"
        });

        let manifest = unfold_step_assembly_blocking(None, request)
            .expect("Sidecar unfold_step_assembly_blocking must succeed");
        assert_eq!(manifest["totalRawOccurrences"], 7);
        let unique_parts = manifest["uniqueParts"].as_array().unwrap();
        assert_eq!(unique_parts.len(), 5);

        let unfolded_count = unique_parts
            .iter()
            .filter(|p| p["unfoldSuccess"].as_bool() == Some(true))
            .count();
        assert_eq!(unfolded_count, 3);

        // Verify GLB binary reader & DXF readability on first unfolded sheet part
        let first_sheet = unique_parts
            .iter()
            .find(|p| p["unfoldSuccess"].as_bool() == Some(true))
            .unwrap();
        let glb_path = first_sheet["previewMeshGlbPath"].as_str().unwrap();
        let glb_bytes = validate_and_read_step_or_glb_bytes(glb_path)
            .expect("Must validate and read emitted .glb v2 preview mesh");
        assert_eq!(&glb_bytes[0..4], b"glTF");

        let dxf_path = first_sheet["annotatedDxfPath"].as_str().unwrap();
        assert!(crate::validate_dxf_path(dxf_path, true).is_ok());
    }

    #[test]
    fn sidecar_cli_handles_vietnamese_unicode_step_path_end_to_end() {
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let fixture_step = manifest_dir
            .parent()
            .unwrap()
            .parent()
            .unwrap()
            .join("step-unfold-engine")
            .join("tests")
            .join("fixtures")
            .join("l_bracket_90deg.step");
        assert!(fixture_step.exists());

        let vn_dir = std::env::temp_dir()
            .join(format!("scq_step_vn_{}", uuid::Uuid::new_v4()))
            .join("Tủ_điện_Xưởng_VN");
        std::fs::create_dir_all(&vn_dir).unwrap();
        let vn_step = vn_dir.join("Vách_trái_90độ.step");
        std::fs::copy(&fixture_step, &vn_step).unwrap();

        let request = serde_json::json!({
            "requestId": "rust-sidecar-unicode-vn-01",
            "stepFilePath": vn_step.to_string_lossy(),
            "displayFileName": "Vách_trái_90độ.step",
            "materialGroup": "Mild Steel",
            "densityKgPerDm3": 7.85,
            "utsMpa": 420.0,
            "hasDirectionalSurface": false,
            "compensationMode": "shop_bend_deduction",
            "defaultKFactor": 0.38,
            "shopRules": [],
            "dxfExportVariant": "cypcut_annotated"
        });

        let manifest = unfold_step_assembly_blocking(None, request)
            .expect("Sidecar must handle Vietnamese UTF-8 STEP file paths on Windows");
        let unique_parts = manifest["uniqueParts"].as_array().unwrap();
        assert_eq!(unique_parts.len(), 1);
        assert_eq!(unique_parts[0]["unfoldSuccess"], true);
        let w = unique_parts[0]["flatWidthMm"].as_f64().unwrap();
        let h = unique_parts[0]["flatHeightMm"].as_f64().unwrap();
        assert!((w - 140.0).abs() <= 0.15, "expected width 140.0, got {w}");
        assert!((h - 106.6).abs() <= 0.15, "expected height 106.6, got {h}");

        let clean_dxf = unique_parts[0]["cleanCutDxfPath"].as_str().unwrap();
        assert!(crate::validate_dxf_path(clean_dxf, true).is_ok());
    }
}
