use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Command;
use tauri::Manager;

/// Options for DWG -> DXF conversion.
#[derive(Serialize, Deserialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct DwgConvertOptions {
    /// Target DXF version (e.g. "ACAD2018"). Default: "ACAD2018".
    #[serde(default)]
    pub target_version: Option<String>,
    /// Enable audit/repair pass. Default: true.
    #[serde(default)]
    pub audit: Option<bool>,
    /// Override ODAFileConverter binary path.
    #[serde(default)]
    pub binary_path: Option<String>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DwgConvertResult {
    pub success: bool,
    /// DXF text (UTF-8) on success. None on failure.
    pub dxf: Option<String>,
    /// Path to a persisted DXF file written by the backend (in OS temp dir).
    /// Frontend can feed this directly into the existing DXF pipeline without
    /// needing fs write permissions on its own.
    pub dxf_path: Option<String>,
    /// DWG input size in bytes.
    pub input_bytes: Option<u64>,
    /// DXF output size in bytes.
    pub output_bytes: Option<u64>,
    /// Wall-clock conversion time in ms.
    pub elapsed_ms: Option<u128>,
    /// Error message on failure.
    pub error: Option<String>,
}

/// Default binary search paths (Windows-only; project scope limits to Windows).
const DEFAULT_BINARIES: &[&str] = &[
    r"C:\Program Files\ODA\ODAFileConverter 27.1.0\ODAFileConverter.exe",
    r"C:\Program Files\ODA\ODAFileConverter 27.0.0\ODAFileConverter.exe",
    r"C:\Program Files\ODA\ODAFileConverter 26.8.0\ODAFileConverter.exe",
];

fn resolve_binary(app_handle: &tauri::AppHandle, explicit: Option<&str>) -> Option<PathBuf> {
    if let Some(p) = explicit {
        let path = PathBuf::from(p);
        if path.is_file() {
            return Some(path);
        }
    }
    // Priority 1: bundled resource (production install — user does not need ODA installed).
    if let Ok(bundled) = app_handle
        .path()
        .resolve("resources/oda/ODAFileConverter.exe", tauri::path::BaseDirectory::Resource)
    {
        if bundled.is_file() {
            return Some(bundled);
        }
    }
    // Priority 2: env override.
    if let Ok(env_path) = std::env::var("ODA_FILE_CONVERTER") {
        let path = PathBuf::from(env_path);
        if path.is_file() {
            return Some(path);
        }
    }
    // Priority 3: well-known install paths (dev convenience / fallback).
    for candidate in DEFAULT_BINARIES {
        let path = PathBuf::from(candidate);
        if path.is_file() {
            return Some(path);
        }
    }
    // Priority 4: glob-like scan of "C:\Program Files\ODA\ODAFileConverter*".
    let oda_root = PathBuf::from(r"C:\Program Files\ODA");
    if let Ok(entries) = std::fs::read_dir(&oda_root) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name_str = name.to_string_lossy().to_lowercase();
            if name_str.starts_with("odafileconverter") {
                let candidate = entry.path().join("ODAFileConverter.exe");
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

/// Convert a DWG file on disk to DXF text using ODAFileConverter.
///
/// Strategy:
///   1. Stage the single DWG inside a fresh temp directory (ODA Converter
///      operates on whole folders).
///   2. Spawn ODAFileConverter.exe with positional args
///      <inDir> <outDir> <version> DXF 0 <audit> *.DWG
///   3. Read back the generated DXF text.
///   4. Cleanup temp dir.
#[tauri::command(rename_all = "camelCase")]
pub async fn convert_dwg_to_dxf(
    app_handle: tauri::AppHandle,
    path: String,
    options: Option<DwgConvertOptions>,
) -> Result<DwgConvertResult, String> {
    crate::license::guard::require_active_license()?;

    tauri::async_runtime::spawn_blocking(move || {
        convert_dwg_blocking(&app_handle, path, options.unwrap_or_default())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

fn convert_dwg_blocking(
    app_handle: &tauri::AppHandle,
    path: String,
    options: DwgConvertOptions,
) -> Result<DwgConvertResult, String> {
    let input_path = PathBuf::from(&path);
    let input_meta = match std::fs::metadata(&input_path) {
        Ok(m) if m.is_file() => m,
        Ok(_) => {
            return Ok(fail(format!("Not a file: {}", path)));
        }
        Err(e) => {
            return Ok(fail(format!("DWG not found '{}': {}", path, e)));
        }
    };
    let input_bytes = input_meta.len();

    let binary = match resolve_binary(app_handle, options.binary_path.as_deref()) {
        Some(p) => p,
        None => {
            return Ok(fail(
                "ODAFileConverter.exe not found. Install from https://www.opendesign.com or set ODA_FILE_CONVERTER env var.".to_string(),
            ));
        }
    };

    // Build a unique temp dir.
    let temp_root = std::env::temp_dir().join(format!("dwg-oda-{}", uuid::Uuid::new_v4()));
    let stage_in = temp_root.join("in");
    let stage_out = temp_root.join("out");
    if let Err(e) = std::fs::create_dir_all(&stage_in) {
        return Ok(fail(format!("Failed to create temp dir: {}", e)));
    }
    if let Err(e) = std::fs::create_dir_all(&stage_out) {
        let _ = std::fs::remove_dir_all(&temp_root);
        return Ok(fail(format!("Failed to create temp dir: {}", e)));
    }

    // Normalize staged filename to avoid Unicode/space arg issues.
    let staged_name = "input.DWG";
    let staged_path = stage_in.join(staged_name);
    if let Err(e) = std::fs::copy(&input_path, &staged_path) {
        let _ = std::fs::remove_dir_all(&temp_root);
        return Ok(fail(format!("Failed to stage DWG: {}", e)));
    }

    let target_version = options.target_version.unwrap_or_else(|| "ACAD2018".to_string());
    let audit = if options.audit.unwrap_or(true) { "1" } else { "0" };

    let start = std::time::Instant::now();
    let mut cmd = Command::new(&binary);
    cmd.arg(&stage_in)
        .arg(&stage_out)
        .arg(&target_version)
        .arg("DXF")
        .arg("0")
        .arg(audit)
        .arg("*.DWG");

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW so the GUI window from ODA doesn't flash up.
        cmd.creation_flags(0x08000000);
    }

    let output = match cmd.output() {
        Ok(out) => out,
        Err(e) => {
            let _ = std::fs::remove_dir_all(&temp_root);
            return Ok(fail(format!("Failed to spawn ODAFileConverter: {}", e)));
        }
    };

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        let _ = std::fs::remove_dir_all(&temp_root);
        return Ok(fail(format!(
            "ODAFileConverter exited with status {:?}. stderr={}",
            output.status.code(),
            stderr.chars().take(500).collect::<String>()
        )));
    }

    let dxf_path = stage_out.join("input.dxf");
    if !dxf_path.is_file() {
        let _ = std::fs::remove_dir_all(&temp_root);
        return Ok(fail(format!(
            "ODAFileConverter ran but DXF output missing at {}",
            dxf_path.display()
        )));
    }

    let dxf = match std::fs::read_to_string(&dxf_path) {
        Ok(s) => s,
        Err(e) => {
            let _ = std::fs::remove_dir_all(&temp_root);
            return Ok(fail(format!("Failed to read DXF output: {}", e)));
        }
    };

    let output_bytes = dxf.as_bytes().len() as u64;
    let elapsed_ms = start.elapsed().as_millis();

    // Persist DXF to a stable temp file so the frontend can reference it by
    // path without needing fs write permissions on its own.
    let original_stem = input_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("drawing");
    let persist_dir = std::env::temp_dir().join(format!("scq-dwg-{}", uuid::Uuid::new_v4()));
    if let Err(e) = std::fs::create_dir_all(&persist_dir) {
        let _ = std::fs::remove_dir_all(&temp_root);
        return Ok(fail(format!("Failed to create persist dir: {}", e)));
    }
    let persist_path = persist_dir.join(format!("{}.dxf", original_stem));
    if let Err(e) = std::fs::write(&persist_path, &dxf) {
        let _ = std::fs::remove_dir_all(&temp_root);
        let _ = std::fs::remove_dir_all(&persist_dir);
        return Ok(fail(format!("Failed to persist DXF: {}", e)));
    }

    // Cleanup conversion temp (ignore errors — OS will eventually reclaim).
    let _ = std::fs::remove_dir_all(&temp_root);

    Ok(DwgConvertResult {
        success: true,
        dxf: Some(dxf),
        dxf_path: Some(persist_path.to_string_lossy().to_string()),
        input_bytes: Some(input_bytes),
        output_bytes: Some(output_bytes),
        elapsed_ms: Some(elapsed_ms),
        error: None,
    })
}

/// Report whether the ODAFileConverter binary can be located.
#[tauri::command(rename_all = "camelCase")]
pub async fn is_dwg_conversion_available(
    app_handle: tauri::AppHandle,
) -> Result<bool, String> {
    Ok(resolve_binary(&app_handle, None).is_some())
}

fn fail(msg: String) -> DwgConvertResult {
    DwgConvertResult {
        success: false,
        dxf: None,
        dxf_path: None,
        input_bytes: None,
        output_bytes: None,
        elapsed_ms: None,
        error: Some(msg),
    }
}
