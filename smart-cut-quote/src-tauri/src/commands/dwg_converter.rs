use acadrust::entities::EntityType;
use acadrust::objects::ObjectType;
use acadrust::{CadDocument, DwgReader, DxfReader, DxfVersion, DxfWriter};
use serde::{Deserialize, Serialize};
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime};
use tauri::Manager;

/// Maximum allowed DWG input file size (100 MB) to prevent resource exhaustion.
const MAX_DWG_BYTES: u64 = 100 * 1024 * 1024;
/// Maximum allowed unpacked DXF output file size (50 MB) against DWG decompression bombs (`MED-01`).
const MAX_CONVERTED_DXF_BYTES: u64 = 50 * 1024 * 1024;
/// Maximum exploded entity count when expanding ModelSpace `INSERT` blocks.
const MAX_EXPLODED_ENTITIES: usize = 50_000;
/// Maximum nested block explosion passes.
const MAX_INSERT_EXPLODE_PASSES: usize = 4;
/// Hard wall-clock timeout for optional external `ODAFileConverter.exe` fallback (`MED-01`).
const ODA_PROCESS_TIMEOUT: Duration = Duration::from_secs(60);

/// Allowed target DXF versions.
const ALLOWED_TARGET_VERSIONS: &[&str] = &[
    "ACAD2018", "ACAD2013", "ACAD2010", "ACAD2007", "ACAD2004", "ACAD2000", "ACAD14", "ACAD12",
];

/// Options for DWG -> DXF conversion.
#[derive(Serialize, Deserialize, Debug, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DwgConvertOptions {
    /// Target DXF version (e.g. "ACAD2018"). Default: "ACAD2018".
    #[serde(default)]
    pub target_version: Option<String>,
    /// Enable audit/repair pass. Default: true.
    #[serde(default)]
    pub audit: Option<bool>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DwgConvertResult {
    pub success: bool,
    /// Omitted over IPC (`None`) to avoid serializing tens of MB of ASCII DXF across WebView IPC (`MED-01`).
    pub dxf: Option<String>,
    /// Path to a persisted DXF file written by the backend (in OS temp dir).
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

/// Bounded in-memory writer that aborts immediately if serialized DXF exceeds `max_bytes` (`MED-01`).
struct BoundedVecWriter {
    buf: Vec<u8>,
    max_bytes: usize,
}

impl BoundedVecWriter {
    fn with_limit(capacity: usize, max_bytes: usize) -> Self {
        Self {
            buf: Vec::with_capacity(capacity.min(max_bytes)),
            max_bytes,
        }
    }
}

impl Write for BoundedVecWriter {
    fn write(&mut self, data: &[u8]) -> std::io::Result<usize> {
        if self.buf.len().saturating_add(data.len()) > self.max_bytes {
            return Err(std::io::Error::new(
                std::io::ErrorKind::FileTooLarge,
                format!(
                    "Converted DXF exceeded maximum allowed size ({} MB)",
                    self.max_bytes / (1024 * 1024)
                ),
            ));
        }
        self.buf.extend_from_slice(data);
        Ok(data.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// Default optional ODA binary search paths (used only as fallback if native engine declines).
const DEFAULT_BINARIES: &[&str] = &[
    r"C:\Program Files\ODA\ODAFileConverter 27.1.0\ODAFileConverter.exe",
    r"C:\Program Files\ODA\ODAFileConverter 27.0.0\ODAFileConverter.exe",
    r"C:\Program Files\ODA\ODAFileConverter 26.8.0\ODAFileConverter.exe",
];

fn is_trusted_oda_binary(path: &Path) -> bool {
    let matches_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .map(|n| n.eq_ignore_ascii_case("ODAFileConverter.exe"))
        .unwrap_or(false);
    if !matches_name {
        return false;
    }
    match std::fs::symlink_metadata(path) {
        Ok(meta) => meta.is_file() && crate::is_regular_non_reparse(&meta),
        Err(_) => false,
    }
}

fn validate_target_version(raw: Option<&str>) -> Result<&'static str, String> {
    let requested = raw.unwrap_or("ACAD2018").trim();
    ALLOWED_TARGET_VERSIONS
        .iter()
        .copied()
        .find(|allowed| allowed.eq_ignore_ascii_case(requested))
        .ok_or_else(|| format!("Unsupported target DXF version: '{}'", requested))
}

fn map_dxf_version(target: &str) -> DxfVersion {
    // Note: versions >= AC1021 write UTF-8 ASCII DXF cleanly so SmartCut's UTF-8 reader
    // preserves Vietnamese/Unicode layer & text names even when reading legacy R14/R2000 DWGs.
    match target {
        "ACAD12" => DxfVersion::AC1009,
        "ACAD14" | "ACAD2000" | "ACAD2004" | "ACAD2007" => DxfVersion::AC1021,
        "ACAD2010" => DxfVersion::AC1024,
        "ACAD2013" => DxfVersion::AC1027,
        _ => DxfVersion::AC1032,
    }
}

fn sanitize_stem(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | ' ') {
                c
            } else {
                '_'
            }
        })
        .take(80)
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty()
        || !trimmed.chars().any(|c| c.is_ascii_alphanumeric())
        || crate::is_windows_reserved_filename(trimmed)
    {
        "drawing".to_string()
    } else {
        trimmed.to_string()
    }
}

/// Sweep stale SmartCut DWG conversion directories (`scq-dwg-*` and `dwg-oda-*`) inside `%TEMP%`
/// older than `max_age` (`MED-01`), skipping symlinks/reparse points.
pub fn cleanup_stale_dwg_temp_dirs(max_age: Duration) {
    cleanup_stale_dwg_dirs_in(&std::env::temp_dir(), max_age);
}

fn cleanup_stale_dwg_dirs_in(root: &Path, max_age: Duration) {
    let now = SystemTime::now();
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name_str) = name.to_str() else {
            continue;
        };
        if !(name_str.starts_with("scq-dwg-") || name_str.starts_with("dwg-oda-")) {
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

/// Maximum MINSERT array cells expanded for a single grid block reference.
const MAX_MINSERT_CELLS: usize = 2048;

fn attribute_to_standalone_text(
    attr: &acadrust::entities::AttributeEntity,
    fallback_layer: &str,
) -> Option<EntityType> {
    if attr.flags.invisible {
        return None;
    }
    let val = attr.value.trim();
    if val.is_empty() {
        return None;
    }

    let tag_upper = attr.tag.trim().to_ascii_uppercase();
    let is_pure_int = val.chars().all(|c| c.is_ascii_digit());
    let is_pure_num = val
        .chars()
        .all(|c| c.is_ascii_digit() || matches!(c, '.' | ','));

    let formatted = if is_pure_int
        && matches!(
            tag_upper.as_str(),
            "SL" | "S/L" | "QTY" | "QUANTITY" | "SOLUONG" | "SO_LUONG" | "PCS"
        ) {
        format!("QTY: {val}")
    } else if is_pure_num
        && matches!(
            tag_upper.as_str(),
            "T" | "THK" | "THICKNESS" | "DODAY" | "DO_DAY" | "DAY"
        ) {
        format!("t={val}mm")
    } else {
        val.to_string()
    };

    let height = if attr.height.is_finite() && attr.height > 0.0 {
        attr.height
    } else {
        2.5
    };
    let mut text = acadrust::entities::Text::with_value(formatted, attr.insertion_point)
        .with_height(height)
        .with_rotation(attr.rotation);
    text.common.layer = if attr.common.layer.trim().is_empty() {
        fallback_layer.to_string()
    } else {
        attr.common.layer.clone()
    };
    if !attr.text_style.trim().is_empty() {
        text.style = attr.text_style.clone();
    }
    Some(EntityType::Text(text))
}

/// Expand explodable `INSERT` and `MINSERT` block references in `*Model_Space`
/// (up to `MAX_INSERT_EXPLODE_PASSES`) so parts drawn inside AutoCAD blocks, dynamic blocks,
/// or array grids are exposed as concrete geometry (`LINE`, `ARC`, `CIRCLE`, `LWPOLYLINE`,
/// `SPLINE`, etc.) while preserving attached `ATTRIB` annotations as standalone `TEXT` entities.
fn explode_model_space_inserts(doc: &mut CadDocument) {
    for _ in 0..MAX_INSERT_EXPLODE_PASSES {
        if doc.entity_count() >= MAX_EXPLODED_ENTITIES {
            break;
        }
        let inserts: Vec<(acadrust::Handle, acadrust::entities::Insert)> = doc
            .model_space_entities()
            .filter_map(|e| match e {
                EntityType::Insert(ins) => Some((ins.common.handle, ins.clone())),
                _ => None,
            })
            .collect();

        if inserts.is_empty() {
            break;
        }

        let mut exploded_any = false;
        for (handle, ins) in inserts {
            let mut expanded_parts: Vec<EntityType> = Vec::new();
            let cols = ins.column_count.max(1) as usize;
            let rows = ins.row_count.max(1) as usize;

            if ins.is_minsert() || cols > 1 || rows > 1 {
                if cols.saturating_mul(rows) > MAX_MINSERT_CELLS {
                    continue;
                }
                let cos_r = ins.rotation.cos();
                let sin_r = ins.rotation.sin();
                let mut overflowed = false;
                for r in 0..rows {
                    for c in 0..cols {
                        let lx = (c as f64) * ins.column_spacing;
                        let ly = (r as f64) * ins.row_spacing;
                        let dx = lx * cos_r - ly * sin_r;
                        let dy = lx * sin_r + ly * cos_r;
                        let pos = acadrust::types::Vector3::new(
                            ins.insert_point.x + dx,
                            ins.insert_point.y + dy,
                            ins.insert_point.z,
                        );
                        let mut cell = acadrust::entities::Insert::new(ins.block_name.clone(), pos)
                            .with_scale(ins.x_scale(), ins.y_scale(), ins.z_scale())
                            .with_rotation(ins.rotation)
                            .with_normal(ins.normal);
                        cell.common.layer = ins.common.layer.clone();
                        let cell_parts = doc.explode_entity(&EntityType::Insert(cell));
                        if doc
                            .entity_count()
                            .saturating_add(expanded_parts.len())
                            .saturating_add(cell_parts.len())
                            > MAX_EXPLODED_ENTITIES
                        {
                            overflowed = true;
                            break;
                        }
                        expanded_parts.extend(cell_parts);
                    }
                    if overflowed {
                        break;
                    }
                }
                if overflowed {
                    break;
                }
            } else {
                expanded_parts = doc.explode_entity(&EntityType::Insert(ins.clone()));
            }

            let attrib_texts: Vec<EntityType> = ins
                .attributes
                .iter()
                .filter_map(|a| attribute_to_standalone_text(a, &ins.common.layer))
                .collect();

            if expanded_parts.is_empty() && attrib_texts.is_empty() {
                continue;
            }
            let total_added = expanded_parts.len().saturating_add(attrib_texts.len());
            if doc.entity_count().saturating_add(total_added) > MAX_EXPLODED_ENTITIES {
                break;
            }

            let _ = doc.remove_entity(handle);
            for part in expanded_parts {
                let _ = doc.add_entity(part);
            }
            for txt in attrib_texts {
                let _ = doc.add_entity(txt);
            }
            exploded_any = true;
        }

        if !exploded_any {
            break;
        }
    }
}

/// Remove opaque DWG-only non-graphical object records (`raw_dxf_codes: None`, such as undecoded
/// `ASSOC2DCONSTRAINTGROUP`) that have no DXF representation and are unused by 2D CAM/quoting.
fn sanitize_document_for_dxf_export(doc: &mut CadDocument) {
    doc.objects.retain(|_, obj| {
        !matches!(
            obj,
            ObjectType::Unknown {
                raw_dxf_codes: None,
                ..
            }
        )
    });
}

/// Pure-Rust native DWG -> ASCII UTF-8 DXF conversion powered by embedded `acadrust`.
/// Supports AutoCAD DWG R11/R12 (`AC1009`) through R2018+ (`AC1032`), plus misnamed DXF streams.
pub fn convert_dwg_bytes_native(
    bytes: &[u8],
    target_version: &str,
    audit: bool,
) -> Result<Vec<u8>, String> {
    if bytes.is_empty() || bytes.len() as u64 > MAX_DWG_BYTES {
        return Err(format!(
            "DWG file size out of allowed bounds (1 byte .. {} MB)",
            MAX_DWG_BYTES / (1024 * 1024)
        ));
    }

    let mut doc = match DwgReader::from_stream(Cursor::new(bytes)).read() {
        Ok(mut d) => {
            if audit {
                let _ = d.repair();
            }
            d
        }
        Err(strict_err) => {
            // Try failsafe DWG recovery, and if the file is actually a misnamed ASCII/Binary DXF, recover that too.
            match DwgReader::from_stream(Cursor::new(bytes)).recover() {
                Ok(recovered) => recovered.document,
                Err(_) => match DxfReader::from_reader(Cursor::new(bytes.to_vec()))
                    .and_then(|r| r.recover())
                {
                    Ok(recovered_dxf) => recovered_dxf.document,
                    Err(_) => {
                        return Err(format!("Không đọc được cấu trúc file DWG: {strict_err}"));
                    }
                },
            }
        }
    };

    explode_model_space_inserts(&mut doc);
    sanitize_document_for_dxf_export(&mut doc);
    if audit {
        let _ = doc.repair();
    }

    let out_ver = map_dxf_version(target_version);
    let est_cap = (doc.entity_count() + 64).saturating_mul(512);
    let mut writer = BoundedVecWriter::with_limit(est_cap, MAX_CONVERTED_DXF_BYTES as usize);

    DxfWriter::new(&doc)
        .with_version(out_ver)
        .write_to_writer(&mut writer)
        .map_err(|e| format!("Lỗi kết xuất DXF từ DWG: {e}"))?;

    if writer.buf.is_empty() {
        return Err("Kết quả chuyển đổi DWG sang DXF rỗng".to_string());
    }

    Ok(writer.buf)
}

fn run_command_with_timeout(
    cmd: &mut Command,
    timeout: Duration,
) -> Result<(std::process::ExitStatus, String), String> {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn ODAFileConverter: {e}"))?;

    let stderr_handle = child.stderr.take().map(|mut pipe| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = (&mut pipe).take(8192).read_to_end(&mut buf);
            String::from_utf8_lossy(&buf).into_owned()
        })
    });

    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let stderr = stderr_handle
                    .and_then(|h| h.join().ok())
                    .unwrap_or_default();
                return Ok((status, stderr));
            }
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    let _ = stderr_handle.map(|h| h.join());
                    return Err(format!(
                        "ODAFileConverter timed out after {} seconds (possible hung or corrupt DWG)",
                        timeout.as_secs()
                    ));
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("Failed while waiting for ODAFileConverter: {e}"));
            }
        }
    }
}

fn resolve_oda_fallback_binary(app_handle: &tauri::AppHandle) -> Option<PathBuf> {
    if let Ok(bundled) = app_handle
        .path()
        .resolve("resources/oda/ODAFileConverter.exe", tauri::path::BaseDirectory::Resource)
    {
        if is_trusted_oda_binary(&bundled) {
            return Some(bundled);
        }
    }
    #[cfg(any(test, debug_assertions))]
    if let Ok(env_path) = std::env::var("ODA_FILE_CONVERTER") {
        let path = PathBuf::from(env_path);
        if is_trusted_oda_binary(&path) {
            return Some(path);
        }
    }
    for candidate in DEFAULT_BINARIES {
        let path = PathBuf::from(candidate);
        if is_trusted_oda_binary(&path) {
            return Some(path);
        }
    }
    let oda_root = PathBuf::from(r"C:\Program Files\ODA");
    if let Ok(entries) = std::fs::read_dir(&oda_root) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let name_str = name.to_string_lossy().to_lowercase();
            if name_str.starts_with("odafileconverter") {
                let candidate = entry.path().join("ODAFileConverter.exe");
                if is_trusted_oda_binary(&candidate) {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

fn persist_converted_dxf(input_path: &Path, dxf_bytes: &[u8]) -> Result<PathBuf, String> {
    let raw_stem = input_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("drawing");
    let original_stem = sanitize_stem(raw_stem);
    let persist_dir = std::env::temp_dir().join(format!("scq-dwg-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&persist_dir)
        .map_err(|e| format!("Failed to create persist dir: {e}"))?;
    let persist_path = persist_dir.join(format!("{original_stem}.dxf"));
    if let Err(e) = std::fs::write(&persist_path, dxf_bytes) {
        let _ = std::fs::remove_dir_all(&persist_dir);
        return Err(format!("Failed to persist DXF: {e}"));
    }
    Ok(persist_path)
}

fn convert_via_oda_fallback(
    binary: &Path,
    input_path: &Path,
    target_version: &str,
    audit: bool,
) -> Result<Vec<u8>, String> {
    let temp_root = std::env::temp_dir().join(format!("dwg-oda-{}", uuid::Uuid::new_v4()));
    let stage_in = temp_root.join("in");
    let stage_out = temp_root.join("out");
    std::fs::create_dir_all(&stage_in).map_err(|e| format!("Failed to create temp dir: {e}"))?;
    if let Err(e) = std::fs::create_dir_all(&stage_out) {
        let _ = std::fs::remove_dir_all(&temp_root);
        return Err(format!("Failed to create temp dir: {e}"));
    }

    let staged_path = stage_in.join("input.DWG");
    if let Err(e) = std::fs::copy(input_path, &staged_path) {
        let _ = std::fs::remove_dir_all(&temp_root);
        return Err(format!("Failed to stage DWG: {e}"));
    }

    let audit_flag = if audit { "1" } else { "0" };
    let mut cmd = Command::new(binary);
    cmd.arg(&stage_in)
        .arg(&stage_out)
        .arg(target_version)
        .arg("DXF")
        .arg("0")
        .arg(audit_flag)
        .arg("*.DWG");

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }

    let res = (|| -> Result<Vec<u8>, String> {
        let (status, stderr) = run_command_with_timeout(&mut cmd, ODA_PROCESS_TIMEOUT)?;
        if !status.success() {
            return Err(format!(
                "ODAFileConverter exited with status {:?}. stderr={}",
                status.code(),
                stderr.chars().take(500).collect::<String>()
            ));
        }
        let dxf_path = stage_out.join("input.dxf");
        let dxf_meta = std::fs::symlink_metadata(&dxf_path)
            .map_err(|_| "ODAFileConverter ran but valid DXF output missing".to_string())?;
        if !dxf_meta.is_file() || !crate::is_regular_non_reparse(&dxf_meta) {
            return Err("Invalid ODA output file metadata".to_string());
        }
        let output_bytes = dxf_meta.len();
        if output_bytes == 0 || output_bytes > MAX_CONVERTED_DXF_BYTES {
            return Err(format!(
                "Converted DXF output size ({} bytes) out of allowed bounds (max {} MB)",
                output_bytes,
                MAX_CONVERTED_DXF_BYTES / (1024 * 1024)
            ));
        }
        std::fs::read(&dxf_path).map_err(|e| format!("Failed reading converted DXF: {e}"))
    })();

    let _ = std::fs::remove_dir_all(&temp_root);
    res
}

/// Convert a DWG file on disk to DXF using the built-in native Rust `acadrust` engine
/// (with optional fallback to `ODAFileConverter.exe` if present).
#[tauri::command(rename_all = "camelCase")]
pub async fn convert_dwg_to_dxf(
    app_handle: tauri::AppHandle,
    path: String,
    options: Option<DwgConvertOptions>,
) -> Result<DwgConvertResult, String> {
    crate::license::guard::ensure_active_license().await?;

    tauri::async_runtime::spawn_blocking(move || {
        convert_dwg_blocking(Some(&app_handle), path, options.unwrap_or_default())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

fn convert_dwg_blocking(
    app_handle: Option<&tauri::AppHandle>,
    path: String,
    options: DwgConvertOptions,
) -> Result<DwgConvertResult, String> {
    let input_path = match crate::validate_local_non_unc_file_path(&path, "file DWG", true) {
        Ok(p) => p,
        Err(msg) => return Ok(fail(msg)),
    };
    let is_dwg_ext = input_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("dwg"))
        .unwrap_or(false);
    if !is_dwg_ext {
        return Ok(fail("Only .dwg files are supported for conversion".to_string()));
    }

    let input_meta = match std::fs::symlink_metadata(&input_path) {
        Ok(m) if m.is_file() && crate::is_regular_non_reparse(&m) => m,
        Ok(_) => return Ok(fail(format!("Not a regular file: {}", path))),
        Err(e) => return Ok(fail(format!("DWG not found '{}': {}", path, e))),
    };
    let input_bytes = input_meta.len();
    if input_bytes == 0 || input_bytes > MAX_DWG_BYTES {
        return Ok(fail(format!(
            "DWG file size out of allowed bounds (1 byte .. {} MB)",
            MAX_DWG_BYTES / (1024 * 1024)
        )));
    }

    let target_version = match validate_target_version(options.target_version.as_deref()) {
        Ok(v) => v,
        Err(msg) => return Ok(fail(msg)),
    };
    let audit = options.audit.unwrap_or(true);

    let start = Instant::now();
    let raw_dwg = match std::fs::read(&input_path) {
        Ok(b) => b,
        Err(e) => return Ok(fail(format!("Failed to read DWG '{}': {e}", input_path.display()))),
    };

    let dxf_bytes = match convert_dwg_bytes_native(&raw_dwg, target_version, audit) {
        Ok(bytes) => bytes,
        Err(native_err) => {
            if let Some(oda_bin) = app_handle.and_then(resolve_oda_fallback_binary) {
                match convert_via_oda_fallback(&oda_bin, &input_path, target_version, audit) {
                    Ok(bytes) => bytes,
                    Err(oda_err) => {
                        return Ok(fail(format!("{native_err} (ODA fallback: {oda_err})")));
                    }
                }
            } else {
                return Ok(fail(native_err));
            }
        }
    };

    let elapsed_ms = start.elapsed().as_millis();
    let output_bytes = dxf_bytes.len() as u64;
    let persist_path = match persist_converted_dxf(&input_path, &dxf_bytes) {
        Ok(p) => p,
        Err(msg) => return Ok(fail(msg)),
    };

    Ok(DwgConvertResult {
        success: true,
        dxf: None,
        dxf_path: Some(persist_path.to_string_lossy().to_string()),
        input_bytes: Some(input_bytes),
        output_bytes: Some(output_bytes),
        elapsed_ms: Some(elapsed_ms),
        error: None,
    })
}

/// Report whether DWG conversion is available. Always `true` because the native Rust
/// `acadrust` DWG engine (R12–R2018+) is embedded directly inside SmartCut.
#[tauri::command(rename_all = "camelCase")]
pub async fn is_dwg_conversion_available() -> Result<bool, String> {
    Ok(true)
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

#[cfg(test)]
mod tests {
    use super::*;
    use acadrust::entities::{Block, BlockEnd, Circle, Insert, Line, LwPolyline};
    use acadrust::tables::BlockRecord;
    use acadrust::types::{Vector2, Vector3};
    use acadrust::DwgWriter;

    #[test]
    fn target_version_enforces_allowlist() {
        assert_eq!(validate_target_version(None).unwrap(), "ACAD2018");
        assert_eq!(validate_target_version(Some("acad2013")).unwrap(), "ACAD2013");
        assert!(validate_target_version(Some("--help")).is_err());
        assert!(validate_target_version(Some("ACAD2018 && calc")).is_err());
    }

    #[test]
    fn sanitize_stem_strips_traversal_reserved_names_and_special_chars() {
        assert_eq!(sanitize_stem("..\\..\\evil"), "______evil");
        assert_eq!(sanitize_stem("..."), "drawing");
        assert_eq!(sanitize_stem("CON"), "drawing");
        assert_eq!(sanitize_stem("lpt1"), "drawing");
        assert_eq!(sanitize_stem("Flange DN200_v2"), "Flange DN200_v2");
    }

    #[test]
    fn command_timeout_kills_hung_child_process() {
        let mut cmd = if cfg!(windows) {
            let mut c = Command::new("powershell.exe");
            c.args(["-NoProfile", "-Command", "Start-Sleep -Seconds 10"]);
            c
        } else {
            let mut c = Command::new("sleep");
            c.arg("10");
            c
        };
        let err = run_command_with_timeout(&mut cmd, Duration::from_millis(200))
            .expect_err("hung child process must time out and be killed");
        assert!(err.contains("timed out"));
    }

    #[test]
    fn stale_dwg_temp_cleanup_removes_only_aged_prefixed_dirs() {
        let root = std::env::temp_dir().join(format!("scq_cleanup_root_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        let dwg_dir = root.join("scq-dwg-old");
        let keep_dir = root.join("unrelated-folder");
        std::fs::create_dir_all(&dwg_dir).unwrap();
        std::fs::create_dir_all(&keep_dir).unwrap();
        std::thread::sleep(Duration::from_millis(60));

        cleanup_stale_dwg_dirs_in(&root, Duration::from_millis(20));
        assert!(!dwg_dir.exists(), "aged scq-dwg-* dir should be removed");
        assert!(keep_dir.exists(), "unrelated dir must never be touched");

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn trusted_binary_rejects_arbitrary_executables() {
        let dir = std::env::temp_dir().join(format!("scq_oda_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let fake_cmd = dir.join("cmd.exe");
        std::fs::write(&fake_cmd, b"stub").unwrap();
        assert!(!is_trusted_oda_binary(&fake_cmd));

        let fake_oda = dir.join("ODAFileConverter.exe");
        std::fs::write(&fake_oda, b"stub").unwrap();
        assert!(is_trusted_oda_binary(&fake_oda));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn native_dwg_engine_converts_multi_version_dwgs_and_explodes_blocks_without_oda() {
        for ver in [
            DxfVersion::AC1015, // AutoCAD 2000
            DxfVersion::AC1018, // AutoCAD 2004
            DxfVersion::AC1021, // AutoCAD 2007
            DxfVersion::AC1024, // AutoCAD 2010
            DxfVersion::AC1027, // AutoCAD 2013
            DxfVersion::AC1032, // AutoCAD 2018+
        ] {
            let mut doc = CadDocument::with_version(ver);
            // Outer plate 200x100 closed LWPOLYLINE + bolt hole R=10
            let mut poly = LwPolyline::from_points(vec![
                Vector2::new(0.0, 0.0),
                Vector2::new(200.0, 0.0),
                Vector2::new(200.0, 100.0),
                Vector2::new(0.0, 100.0),
            ]);
            poly.is_closed = true;
            doc.add_entity(EntityType::LwPolyline(poly)).unwrap();
            doc.add_entity(EntityType::Circle(Circle::from_coords(50.0, 50.0, 0.0, 10.0)))
                .unwrap();

            // Also add a second part inside a BLOCK + INSERT at (300, 0)
            let mut record = BlockRecord::new("BRACKET_BLK");
            let rec_h = doc.allocate_handle();
            record.handle = rec_h;
            let blk_h = doc.allocate_handle();
            let end_h = doc.allocate_handle();
            record.block_entity_handle = blk_h;
            record.block_end_handle = end_h;
            doc.block_records.add(record).unwrap();

            let mut blk = Block::new("BRACKET_BLK", Vector3::ZERO);
            blk.common.handle = blk_h;
            blk.common.owner_handle = rec_h;
            doc.add_entity(EntityType::Block(blk)).unwrap();

            let mut blk_line = Line::from_coords(0.0, 0.0, 0.0, 80.0, 0.0, 0.0);
            blk_line.common.owner_handle = rec_h;
            let line_h = doc.add_entity(EntityType::Line(blk_line)).unwrap();
            doc.block_records
                .get_mut("BRACKET_BLK")
                .unwrap()
                .entity_handles
                .push(line_h);

            let mut blk_end = BlockEnd::new();
            blk_end.common.handle = end_h;
            blk_end.common.owner_handle = rec_h;
            doc.add_entity(EntityType::BlockEnd(blk_end)).unwrap();

            let ins = Insert::new("BRACKET_BLK", Vector3::new(300.0, 0.0, 0.0));
            doc.add_entity(EntityType::Insert(ins)).unwrap();

            let dwg_bytes = DwgWriter::write_to_vec(&doc)
                .unwrap_or_else(|e| panic!("DwgWriter failed for {ver:?}: {e}"));
            assert!(dwg_bytes.starts_with(b"AC10"), "must be binary AutoCAD DWG");

            let dir = std::env::temp_dir().join(format!("scq_native_dwg_{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&dir).unwrap();
            let dwg_file = dir.join("LaserPlate_2026.dwg");
            std::fs::write(&dwg_file, &dwg_bytes).unwrap();

            let res = convert_dwg_blocking(
                None,
                dwg_file.to_string_lossy().to_string(),
                DwgConvertOptions::default(),
            )
            .unwrap();

            assert!(res.success, "conversion failed for {ver:?}: {:?}", res.error);
            let out_path = PathBuf::from(res.dxf_path.expect("dxf_path required"));
            let dxf_text = std::fs::read_to_string(&out_path).expect("valid UTF-8 ASCII DXF");
            assert!(dxf_text.contains("LWPOLYLINE"));
            assert!(dxf_text.contains("CIRCLE"));
            assert!(dxf_text.contains("LINE"));

            // Verify roundtrip read back via DxfReader
            let parsed = DxfReader::from_reader(Cursor::new(dxf_text.into_bytes()))
                .unwrap()
                .read()
                .unwrap();
            assert!(parsed.model_space_entities().count() >= 3);

            if let Some(parent) = out_path.parent() {
                let _ = std::fs::remove_dir_all(parent);
            }
            let _ = std::fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn bounded_writer_blocks_decompression_bombs_immediately() {
        let mut w = BoundedVecWriter::with_limit(16, 64);
        assert!(w.write_all(&[b'A'; 64]).is_ok());
        assert!(w.write_all(&[b'B'; 1]).is_err());
    }

    #[test]
    fn real_autocad_dwg_fixtures_convert_cleanly_to_utf8_dxf() {
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let repo_root = manifest_dir.parent().and_then(|p| p.parent()).unwrap();
        let sample_dxf = repo_root.join("docs").join("test.DXF");
        if sample_dxf.exists() {
            let doc = DxfReader::from_file(&sample_dxf).unwrap().read().unwrap();
            let dwg_bytes = DwgWriter::write_to_vec(&doc).unwrap();
            let qa_dir = repo_root.join("debug_output").join("dwg-qa");
            std::fs::create_dir_all(&qa_dir).unwrap();
            std::fs::write(qa_dir.join("test_5parts_autocad2018.dwg"), &dwg_bytes).unwrap();

            let roundtrip_dxf = convert_dwg_bytes_native(&dwg_bytes, "ACAD2018", true).unwrap();
            std::fs::write(qa_dir.join("test_5parts_from_dwg.dxf"), &roundtrip_dxf).unwrap();
        }

        let Some(cargo_home) = std::env::var_os("CARGO_HOME").map(PathBuf::from) else {
            return;
        };
        let checkouts = cargo_home.join("git").join("checkouts");
        let Ok(dirs) = std::fs::read_dir(&checkouts) else {
            return;
        };
        let Some(acadrust_dir) = dirs
            .flatten()
            .find(|e| e.file_name().to_string_lossy().starts_with("acadrust-"))
            .and_then(|e| std::fs::read_dir(e.path()).ok())
            .and_then(|mut sub| sub.find_map(|s| s.ok().map(|x| x.path())))
        else {
            return;
        };
        let fixtures_root = acadrust_dir.join("tests");
        for rel in [
            "anonymous-names.dwg",
            "mpolygon-fixture.dwg",
            r"fixtures\issue177\annotative_2018.dwg",
            r"fixtures\dynamic-blocks\lookup.dwg",
            r"fixtures\associative\dimassoc-perpendicular.dwg",
            r"fixtures\associative\r2010-v2-inline-group.dwg",
        ] {
            let p = fixtures_root.join(rel);
            if !p.exists() {
                continue;
            }
            let bytes = std::fs::read(&p).unwrap();
            let dxf_bytes = convert_dwg_bytes_native(&bytes, "ACAD2018", true)
                .unwrap_or_else(|e| panic!("Failed converting real fixture {rel}: {e}"));
            let dxf_str = std::str::from_utf8(&dxf_bytes)
                .unwrap_or_else(|e| panic!("Non-UTF8 DXF for {rel}: {e}"));
            assert!(dxf_str.contains("ENTITIES"), "missing ENTITIES in {rel}");
            assert!(dxf_str.contains("EOF"), "missing EOF in {rel}");
        }
    }

    #[test]
    fn native_dwg_explodes_minsert_and_preserves_insert_attributes_as_text() {
        use acadrust::entities::AttributeEntity;

        let mut doc = CadDocument::with_version(DxfVersion::AC1032);

        // Define block PLATE_BLK (100x80 closed LWPOLYLINE)
        let mut record = BlockRecord::new("PLATE_BLK");
        let rec_h = doc.allocate_handle();
        record.handle = rec_h;
        let blk_h = doc.allocate_handle();
        let end_h = doc.allocate_handle();
        record.block_entity_handle = blk_h;
        record.block_end_handle = end_h;
        doc.block_records.add(record).unwrap();

        let mut blk = Block::new("PLATE_BLK", Vector3::ZERO);
        blk.common.handle = blk_h;
        blk.common.owner_handle = rec_h;
        doc.add_entity(EntityType::Block(blk)).unwrap();

        let mut poly = LwPolyline::from_points(vec![
            Vector2::new(0.0, 0.0),
            Vector2::new(100.0, 0.0),
            Vector2::new(100.0, 80.0),
            Vector2::new(0.0, 80.0),
        ]);
        poly.is_closed = true;
        poly.common.owner_handle = rec_h;
        let poly_h = doc.add_entity(EntityType::LwPolyline(poly)).unwrap();
        doc.block_records
            .get_mut("PLATE_BLK")
            .unwrap()
            .entity_handles
            .push(poly_h);

        let mut blk_end = BlockEnd::new();
        blk_end.common.handle = end_h;
        blk_end.common.owner_handle = rec_h;
        doc.add_entity(EntityType::BlockEnd(blk_end)).unwrap();

        // 1. Single INSERT with attached ATTRIB (QTY = 15, NOTE = Inox 304 t=2mm)
        let mut single_ins = Insert::new("PLATE_BLK", Vector3::new(0.0, 0.0, 0.0));
        let mut attr_qty = AttributeEntity::new("QTY".to_string(), "15".to_string());
        attr_qty.insertion_point = Vector3::new(50.0, 40.0, 0.0);
        attr_qty.height = 5.0;
        let mut attr_note =
            AttributeEntity::new("NOTE".to_string(), "Inox 304 t=2mm".to_string());
        attr_note.insertion_point = Vector3::new(50.0, 25.0, 0.0);
        attr_note.height = 5.0;
        single_ins.attributes.push(attr_qty);
        single_ins.attributes.push(attr_note);
        doc.add_entity(EntityType::Insert(single_ins)).unwrap();

        // 2. MINSERT 2x2 grid array of PLATE_BLK starting at (300, 0)
        let minsert = Insert::new("PLATE_BLK", Vector3::new(300.0, 0.0, 0.0))
            .with_array(2, 2, 150.0, 120.0);
        doc.add_entity(EntityType::Insert(minsert)).unwrap();

        let dwg_bytes = DwgWriter::write_to_vec(&doc).expect("write test DWG");
        let dxf_bytes = convert_dwg_bytes_native(&dwg_bytes, "ACAD2018", true)
            .expect("convert DWG to DXF");
        let parsed = DxfReader::from_reader(Cursor::new(dxf_bytes))
            .unwrap()
            .read()
            .unwrap();

        let poly_count = parsed
            .model_space_entities()
            .filter(|e| matches!(e, EntityType::LwPolyline(_)))
            .count();
        assert_eq!(
            poly_count, 5,
            "1 single INSERT + 2x2 MINSERT must yield 5 exploded LWPOLYLINEs"
        );

        let texts: Vec<String> = parsed
            .model_space_entities()
            .filter_map(|e| match e {
                EntityType::Text(t) => Some(t.value.clone()),
                _ => None,
            })
            .collect();
        assert!(
            texts.iter().any(|v| v.contains("QTY") && v.contains("15")),
            "expected preserved QTY ATTRIB as TEXT, got {texts:?}"
        );
        assert!(
            texts.iter().any(|v| v.contains("Inox 304 t=2mm")),
            "expected preserved NOTE ATTRIB as TEXT, got {texts:?}"
        );
    }

    #[test]
    fn generate_realistic_multipart_dwg_samples_and_verify_conversion() {
        use acadrust::entities::{
            AttributeEntity, Circle, Ellipse, Leader, Line, LwVertex, MText, Text,
        };
        use acadrust::tables::Layer;

        // Resolve <repo_root>/debug_output/dwg-dxf-multipart-samples
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let out_dir = manifest_dir
            .parent() // smart-cut-quote
            .and_then(|p| p.parent()) // smart-cut-quote-tauri
            .and_then(|p| p.parent()) // smart+quote
            .unwrap()
            .join("debug_output")
            .join("dwg-dxf-multipart-samples");
        std::fs::create_dir_all(&out_dir).expect("create sample output dir");

        let make_rect = |x: f64, y: f64, w: f64, h: f64, layer: &str| -> LwPolyline {
            let mut p = LwPolyline::from_points(vec![
                Vector2::new(x, y),
                Vector2::new(x + w, y),
                Vector2::new(x + w, y + h),
                Vector2::new(x, y + h),
            ]);
            p.is_closed = true;
            p.common.layer = layer.to_string();
            p
        };

        // ====================================================================
        // SAMPLE 1: Don_Hang_Khung_A3_Nhieu_Do_Day.dwg
        // A3 Frame (840x594) + 3x3 BOM Grid + 6 Parts (holes, bulge slot,
        // BEND_UP/BEND_DOWN, ELLIPSE, LEADER arrow) + 2 Material Group Headers
        // ====================================================================
        let mut doc1 = CadDocument::with_version(DxfVersion::AC1032);
        doc1.header.insertion_units = 4; // Millimeters
        for lname in ["BEND_UP", "BEND_DOWN"] {
            let _ = doc1.layers.add(Layer::new(lname));
        }

        // A3 Drawing frame on layer "0" (MUST be auto-excluded by frame filter!)
        doc1.add_entity(EntityType::LwPolyline(make_rect(0.0, 0.0, 840.0, 594.0, "0")))
            .unwrap();
        // Title block text outside parts (bottom-right)
        let mut title_txt =
            Text::with_value("KHUNG TEN BAN VE - KHACH A".to_string(), Vector3::new(620.0, 125.0, 0.0))
                .with_height(5.0);
        title_txt.common.layer = "0".to_string();
        doc1.add_entity(EntityType::Text(title_txt)).unwrap();

        // 3x3 BOM table grid at bottom-right (600..825, 15..105)
        let bom_labels = [
            "STT", "MA CT", "GHI CHU",
            "1", "P1", "Inox",
            "2", "P2", "Thep",
        ];
        for r in 0..3usize {
            for c in 0..3usize {
                let cx = 600.0 + (c as f64) * 75.0;
                let cy = 15.0 + (r as f64) * 30.0;
                doc1.add_entity(EntityType::LwPolyline(make_rect(cx, cy, 75.0, 30.0, "0")))
                    .unwrap();
                let cell_txt = Text::with_value(
                    bom_labels[r * 3 + c].to_string(),
                    Vector3::new(cx + 8.0, cy + 10.0, 0.0),
                )
                .with_height(4.0);
                doc1.add_entity(EntityType::Text(cell_txt)).unwrap();
            }
        }

        // --- TOP ROW: Group Header "INOX 304 DÀY 2MM" ---
        doc1.add_entity(EntityType::Text(
            Text::with_value("INOX 304 DÀY 2MM".to_string(), Vector3::new(310.0, 540.0, 0.0))
                .with_height(10.0),
        ))
        .unwrap();

        // Part 1: 140x100 base plate with 4 bolt holes (R=5)
        doc1.add_entity(EntityType::LwPolyline(make_rect(60.0, 390.0, 140.0, 100.0, "0")))
            .unwrap();
        for (hx, hy) in [(80.0, 410.0), (180.0, 410.0), (180.0, 470.0), (80.0, 470.0)] {
            doc1.add_entity(EntityType::Circle(Circle::from_coords(hx, hy, 0.0, 5.0)))
                .unwrap();
        }
        doc1.add_entity(EntityType::Text(
            Text::with_value("P1 - SL: 4 cái".to_string(), Vector3::new(90.0, 368.0, 0.0))
                .with_height(5.0),
        ))
        .unwrap();

        // Part 2: 140x100 bracket with stadium slot (LWPOLYLINE with bulge=1 semicircles!)
        doc1.add_entity(EntityType::LwPolyline(make_rect(250.0, 390.0, 140.0, 100.0, "0")))
            .unwrap();
        let mut slot = LwPolyline::new();
        slot.is_closed = true;
        slot.vertices = vec![
            LwVertex::with_bulge(Vector2::new(300.0, 435.0), 0.0),
            LwVertex::with_bulge(Vector2::new(340.0, 435.0), 1.0),
            LwVertex::with_bulge(Vector2::new(340.0, 445.0), 0.0),
            LwVertex::with_bulge(Vector2::new(300.0, 445.0), 1.0),
        ];
        doc1.add_entity(EntityType::LwPolyline(slot)).unwrap();
        doc1.add_entity(EntityType::Text(
            Text::with_value("P2 - x10".to_string(), Vector3::new(285.0, 368.0, 0.0))
                .with_height(5.0),
        ))
        .unwrap();

        // Part 3: 140x100 folded sheet plate with BEND_UP + BEND_DOWN lines
        doc1.add_entity(EntityType::LwPolyline(make_rect(440.0, 390.0, 140.0, 100.0, "0")))
            .unwrap();
        let mut bend_up = Line::from_coords(480.0, 390.0, 0.0, 480.0, 490.0, 0.0);
        bend_up.common.layer = "BEND_UP".to_string();
        doc1.add_entity(EntityType::Line(bend_up)).unwrap();
        let mut bend_down = Line::from_coords(540.0, 390.0, 0.0, 540.0, 490.0, 0.0);
        bend_down.common.layer = "BEND_DOWN".to_string();
        doc1.add_entity(EntityType::Line(bend_down)).unwrap();
        doc1.add_entity(EntityType::Text(
            Text::with_value("P3 - 2 cái".to_string(), Vector3::new(475.0, 368.0, 0.0))
                .with_height(5.0),
        ))
        .unwrap();

        // --- BOTTOM ROW: Group Header "THÉP ĐEN SS400 DÀY 5LY" ---
        doc1.add_entity(EntityType::Text(
            Text::with_value("THÉP ĐEN SS400 DÀY 5LY".to_string(), Vector3::new(260.0, 315.0, 0.0))
                .with_height(10.0),
        ))
        .unwrap();

        // Part 4: Oval flange (ELLIPSE 140x77 mm centered at 130, 220)
        doc1.add_entity(EntityType::Ellipse(Ellipse::from_center_axes(
            Vector3::new(130.0, 220.0, 0.0),
            Vector3::new(70.0, 0.0, 0.0),
            0.55,
        )))
        .unwrap();
        doc1.add_entity(EntityType::Text(
            Text::with_value("P4 - SL: 6".to_string(), Vector3::new(95.0, 155.0, 0.0))
                .with_height(5.0),
        ))
        .unwrap();

        // Part 5: 130x90 plate with center R=20 cutout + LEADER arrow pointing into part
        doc1.add_entity(EntityType::LwPolyline(make_rect(250.0, 175.0, 130.0, 90.0, "0")))
            .unwrap();
        doc1.add_entity(EntityType::Circle(Circle::from_coords(315.0, 220.0, 0.0, 20.0)))
            .unwrap();
        let mut leader = Leader::new();
        leader.vertices = vec![
            Vector3::new(315.0, 220.0, 0.0), // Arrow tip directly inside Part 5
            Vector3::new(260.0, 145.0, 0.0),
            Vector3::new(240.0, 145.0, 0.0), // Tail near text
        ];
        doc1.add_entity(EntityType::Leader(leader)).unwrap();
        doc1.add_entity(EntityType::Text(
            Text::with_value("SL: 8 cái".to_string(), Vector3::new(242.0, 145.0, 0.0))
                .with_height(5.0),
        ))
        .unwrap();

        // Part 6: 100x100 square gusset with inside text "SL: 12 tấm"
        doc1.add_entity(EntityType::LwPolyline(make_rect(430.0, 175.0, 100.0, 100.0, "0")))
            .unwrap();
        doc1.add_entity(EntityType::Text(
            Text::with_value("SL: 12 tấm".to_string(), Vector3::new(450.0, 220.0, 0.0))
                .with_height(5.0),
        ))
        .unwrap();

        let sample1_dwg = DwgWriter::write_to_vec(&doc1).expect("write Sample 1 DWG");
        let sample1_dxf = convert_dwg_bytes_native(&sample1_dwg, "ACAD2018", true)
            .expect("convert Sample 1 DWG -> DXF");
        std::fs::write(out_dir.join("Don_Hang_Khung_A3_Nhieu_Do_Day.dwg"), &sample1_dwg).unwrap();
        std::fs::write(
            out_dir.join("Don_Hang_Khung_A3_Nhieu_Do_Day.converted.dxf"),
            &sample1_dxf,
        )
        .unwrap();

        // ====================================================================
        // SAMPLE 2: Ban_Ve_Font_TCVN3_Lap_Hinh_Block.dwg
        // 8 identical rotated L-brackets (0/90/180/270) + 1 INSERT w/ TCVN3 ATTRIB
        // + 1 MINSERT 2x2 grid + 1 fake *Paper_Space border
        // ====================================================================
        let mut doc2 = CadDocument::with_version(DxfVersion::AC1032);
        doc2.header.insertion_units = 4; // Millimeters

        // 8 rotated L-brackets (100x80 with 2 off-center bolt holes)
        let l_pts = [
            (0.0, 0.0),
            (100.0, 0.0),
            (100.0, 40.0),
            (40.0, 40.0),
            (40.0, 80.0),
            (0.0, 80.0),
        ];
        let l_holes = [(20.0, 20.0), (80.0, 20.0)];
        let angles_deg = [0.0_f64, 90.0, 180.0, 270.0, 0.0, 90.0, 180.0, 270.0];
        for (idx, deg) in angles_deg.iter().enumerate() {
            let col = (idx % 4) as f64;
            let row = (idx / 4) as f64;
            let ox = 150.0 + col * 200.0;
            let oy = 150.0 + row * 200.0;
            let rad = deg.to_radians();
            let (c, s) = (rad.cos(), rad.sin());
            let rot = |x: f64, y: f64| Vector2::new(ox + x * c - y * s, oy + x * s + y * c);

            let mut poly = LwPolyline::from_points(l_pts.iter().map(|&(x, y)| rot(x, y)).collect());
            poly.is_closed = true;
            doc2.add_entity(EntityType::LwPolyline(poly)).unwrap();
            for &(hx, hy) in &l_holes {
                let p = rot(hx, hy);
                doc2.add_entity(EntityType::Circle(Circle::from_coords(p.x, p.y, 0.0, 6.0)))
                    .unwrap();
            }
        }

        // Helper to register a block definition cleanly
        let add_block_rect = |doc: &mut CadDocument, name: &str, w: f64, h: f64| {
            let mut record = BlockRecord::new(name);
            let rec_h = doc.allocate_handle();
            record.handle = rec_h;
            let blk_h = doc.allocate_handle();
            let end_h = doc.allocate_handle();
            record.block_entity_handle = blk_h;
            record.block_end_handle = end_h;
            doc.block_records.add(record).unwrap();

            let mut blk = Block::new(name, Vector3::ZERO);
            blk.common.handle = blk_h;
            blk.common.owner_handle = rec_h;
            doc.add_entity(EntityType::Block(blk)).unwrap();

            let mut poly = LwPolyline::from_points(vec![
                Vector2::new(0.0, 0.0),
                Vector2::new(w, 0.0),
                Vector2::new(w, h),
                Vector2::new(0.0, h),
            ]);
            poly.is_closed = true;
            poly.common.owner_handle = rec_h;
            let poly_h = doc.add_entity(EntityType::LwPolyline(poly)).unwrap();
            doc.block_records.get_mut(name).unwrap().entity_handles.push(poly_h);

            let mut blk_end = BlockEnd::new();
            blk_end.common.handle = end_h;
            blk_end.common.owner_handle = rec_h;
            doc.add_entity(EntityType::BlockEnd(blk_end)).unwrap();
        };

        // Block 1: GUSSET_BLK (150x110) inserted once with TCVN3 ATTRIB + VNI MText note
        add_block_rect(&mut doc2, "GUSSET_BLK", 150.0, 110.0);
        let mut ins_gusset = Insert::new("GUSSET_BLK", Vector3::new(100.0, 520.0, 0.0));
        // Classic TCVN3 encoded string: "Tôn mạ kẽm dày 1.5ly - SL: 25 cái"
        let mut attr_tcvn3 = AttributeEntity::new(
            "NOTE".to_string(),
            "T\u{00ab}n m\u{00b9} k\u{00cf}m d\u{00b5}y 1.5ly - SL: 25 c\u{00b8}i".to_string(),
        );
        attr_tcvn3.insertion_point = Vector3::new(120.0, 570.0, 0.0);
        attr_tcvn3.height = 5.0;
        ins_gusset.attributes.push(attr_tcvn3);
        doc2.add_entity(EntityType::Insert(ins_gusset)).unwrap();

        // Explicit MTEXT with inline .VnArial font tag + VNI text for group header
        let mut mtext_vni = MText::new();
        mtext_vni.value = "{\\fVNI-Times;The\u{00f9}p \u{00f1}en da\u{00f8}y 5ly}".to_string();
        mtext_vni.insertion_point = Vector3::new(450.0, 460.0, 0.0);
        mtext_vni.height = 8.0;
        doc2.add_entity(EntityType::MText(Box::new(mtext_vni))).unwrap();

        // Block 2: SHIM_BLK (70x50) placed as 2x2 MINSERT array (4 identical instances!)
        add_block_rect(&mut doc2, "SHIM_BLK", 70.0, 50.0);
        let minsert_shims = Insert::new("SHIM_BLK", Vector3::new(400.0, 520.0, 0.0))
            .with_array(2, 2, 100.0, 80.0);
        doc2.add_entity(EntityType::Insert(minsert_shims)).unwrap();

        // Add a fake *Paper_Space rectangle (420x297) — MUST be ignored by ModelSpace pipeline!
        if let Some(ps_handle) = doc2.block_records.get("*Paper_Space").map(|b| b.handle) {
            let mut ps_border = make_rect(0.0, 0.0, 420.0, 297.0, "0");
            ps_border.common.owner_handle = ps_handle;
            ps_border.common.entity_mode = Some(1);
            let ps_ent_h = doc2.add_entity(EntityType::LwPolyline(ps_border)).unwrap();
            if let Some(ps_rec) = doc2.block_records.get_mut("*Paper_Space") {
                ps_rec.entity_handles.push(ps_ent_h);
            }
        }

        let sample2_dwg = DwgWriter::write_to_vec(&doc2).expect("write Sample 2 DWG");
        let sample2_dxf = convert_dwg_bytes_native(&sample2_dwg, "ACAD2018", true)
            .expect("convert Sample 2 DWG -> DXF");
        std::fs::write(out_dir.join("Ban_Ve_Font_TCVN3_Lap_Hinh_Block.dwg"), &sample2_dwg)
            .unwrap();
        std::fs::write(
            out_dir.join("Ban_Ve_Font_TCVN3_Lap_Hinh_Block.converted.dxf"),
            &sample2_dxf,
        )
        .unwrap();

        // Quick sanity check on converted DXFs
        assert!(sample1_dxf.len() > 2000);
        assert!(sample2_dxf.len() > 2000);
    }
}
