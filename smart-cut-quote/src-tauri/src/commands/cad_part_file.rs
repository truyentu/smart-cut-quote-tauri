use std::{fs, io::{self, Write}, path::{Path, PathBuf}, sync::atomic::{AtomicU64, Ordering}, time::{SystemTime, UNIX_EPOCH}};

#[cfg(test)]
use super::cad_fault_harness::{io_error, FaultError, FaultPhase, FaultPlan};

fn regular(metadata: &fs::Metadata) -> bool {
    if metadata.file_type().is_symlink() { return false; }
    #[cfg(windows)] { use std::os::windows::fs::MetadataExt; if metadata.file_attributes() & 0x400 != 0 { return false; } }
    true
}

fn verify_existing(path: &Path, content: &str) -> io::Result<()> {
    let metadata = fs::symlink_metadata(path)?;
    if !regular(&metadata) || !metadata.is_file() || fs::read(path)? != content.as_bytes() {
        return Err(io::Error::new(io::ErrorKind::AlreadyExists, "CAD request target exists with different bytes/type"));
    }
    Ok(())
}

/// Create-only managed copy. Retains staging evidence, never renames over an existing target.
pub fn create_part_copy(directory: &Path, request_id: &str, content: &str) -> io::Result<PathBuf> {
    let valid_id = request_id.len() == 36 && request_id.bytes().enumerate().all(|(i, c)| if [8, 13, 18, 23].contains(&i) { c == b'-' } else { c.is_ascii_hexdigit() && !c.is_ascii_uppercase() });
    if !valid_id || content.is_empty() || content.len() > 4 * 1024 * 1024 {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "Invalid CAD request ID/content size"));
    }
    fs::create_dir_all(directory)?;
    let metadata = fs::symlink_metadata(directory)?;
    if !regular(&metadata) || !metadata.is_dir() { return Err(io::Error::new(io::ErrorKind::InvalidInput, "CAD directory is not a regular directory")); }
    let requested_target = directory.join(format!("{}.dxf", request_id));
    let directory = directory.canonicalize()?;
    let target = directory.join(format!("{}.dxf", request_id));
    match fs::symlink_metadata(&target) {
        Ok(_) => { verify_existing(&target, content)?; return Ok(requested_target); },
        Err(e) if e.kind() == io::ErrorKind::NotFound => {},
        Err(e) => return Err(e),
    }
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let timestamp = SystemTime::now().duration_since(UNIX_EPOCH).map_err(io::Error::other)?.as_nanos();
    let stage = directory.join(format!("{}.{}.{}.{}.stage", request_id, std::process::id(), timestamp, NEXT.fetch_add(1, Ordering::Relaxed)));
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&stage)?;
    file.write_all(content.as_bytes())?; file.sync_all()?; drop(file);
    verify_existing(&stage, content)?;
    match fs::hard_link(&stage, &target) {
        Ok(()) => {},
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}, // identical concurrent retry is allowed
        Err(e) => return Err(e),
    }
    verify_existing(&target, content)?;
    Ok(requested_target)
}

/// A selected destination is always create-only, including identical retries.
/// Staging files remain beside the target for recovery and inspection.
pub fn create_selected_copy(target: &Path, request_id: &str, content: &str) -> io::Result<PathBuf> {
    let valid_id = request_id.len() == 36 && request_id.bytes().enumerate().all(|(i, c)| if [8, 13, 18, 23].contains(&i) { c == b'-' } else { c.is_ascii_hexdigit() && !c.is_ascii_uppercase() });
    let name = target.file_name().and_then(|s| s.to_str()).unwrap_or("");
    let stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL") || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && matches!(stem.as_bytes()[3], b'1'..=b'9'));
    if !valid_id || content.is_empty() || content.len() > 4 * 1024 * 1024 || !target.is_absolute()
        || name.is_empty() || name.starts_with('.') || name.ends_with([' ', '.']) || name.chars().any(|c| c.is_control() || "<>:\"/\\|?*".contains(c)) || reserved
        || !target.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("dxf")) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "Invalid selected CAD destination/request/content"));
    }
    // Keep the caller-facing path exactly as selected. The canonical parent is
    // still used for validation and the actual write, but its Windows extended
    // prefix must not leak into the session/UI path returned to the caller.
    let requested_target = target.to_path_buf();
    let parent = target.parent().ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Missing CAD parent directory"))?;
    let metadata = fs::symlink_metadata(parent)?;
    if !regular(&metadata) || !metadata.is_dir() { return Err(io::Error::new(io::ErrorKind::InvalidInput, "Selected CAD parent is not a regular directory")); }
    let parent = parent.canonicalize()?;
    let target = parent.join(name);
    match fs::symlink_metadata(&target) {
        Ok(_) => return Err(io::Error::new(io::ErrorKind::AlreadyExists, "Selected CAD target already exists; choose a new name")),
        Err(e) if e.kind() == io::ErrorKind::NotFound => {},
        Err(e) => return Err(e),
    }
    static NEXT_SELECTED: AtomicU64 = AtomicU64::new(0);
    let timestamp = SystemTime::now().duration_since(UNIX_EPOCH).map_err(io::Error::other)?.as_nanos();
    let stage = parent.join(format!("{}.{}.{}.{}.stage", request_id, std::process::id(), timestamp, NEXT_SELECTED.fetch_add(1, Ordering::Relaxed)));
    let publish = || -> io::Result<()> {
        let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&stage)?;
        file.write_all(content.as_bytes())?; file.sync_all()?; drop(file);
        verify_existing(&stage, content)?;
        fs::hard_link(&stage, &target)?;
        verify_existing(&target, content)
    };
    publish().map_err(|e| io::Error::new(e.kind(), format!("{}; CAD recovery stage: {}", e, stage.display())))?;
    Ok(requested_target)
}

/// Replace an existing regular managed file through a same-directory staged file.
/// The target must already exist; missing targets are rejected so Save cannot silently become Save As.
pub fn replace_existing_file(target: &Path, request_id: &str, content: &str) -> io::Result<PathBuf> {
    let valid_id = request_id.len() == 36 && request_id.bytes().enumerate().all(|(i, c)| if [8, 13, 18, 23].contains(&i) { c == b'-' } else { c.is_ascii_hexdigit() && !c.is_ascii_uppercase() });
    if !valid_id || content.is_empty() || content.len() > 4 * 1024 * 1024 || !target.is_absolute()
        || !target.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("dxf")) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "Invalid managed CAD target/request/content"));
    }
    // Keep the caller-facing path exactly as supplied. `canonicalize` on Windows
    // may add the `\\?\\` extended prefix, which would leak into the managed
    // session path even though the replacement itself succeeded.
    let requested_target = target.to_path_buf();
    let metadata = fs::symlink_metadata(target)?;
    if !regular(&metadata) || !metadata.is_file() { return Err(io::Error::new(io::ErrorKind::InvalidInput, "Managed CAD target is not a regular file")); }
    let parent = target.parent().ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Missing CAD parent directory"))?;
    let parent = parent.canonicalize()?;
    let target = parent.join(target.file_name().ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Missing CAD target name"))?);
    static NEXT_REPLACE: AtomicU64 = AtomicU64::new(0);
    let timestamp = SystemTime::now().duration_since(UNIX_EPOCH).map_err(io::Error::other)?.as_nanos();
    let stage = parent.join(format!("{}.{}.{}.{}.save-stage", request_id, std::process::id(), timestamp, NEXT_REPLACE.fetch_add(1, Ordering::Relaxed)));
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&stage)?;
    file.write_all(content.as_bytes())?; file.sync_all()?; drop(file);
    verify_existing(&stage, content)?;
    #[cfg(windows)] {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::{ReplaceFileW, REPLACEFILE_IGNORE_MERGE_ERRORS};
        let target_w: Vec<u16> = target.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
        let stage_w: Vec<u16> = stage.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
        let replaced = unsafe { ReplaceFileW(target_w.as_ptr(), stage_w.as_ptr(), std::ptr::null(), REPLACEFILE_IGNORE_MERGE_ERRORS, std::ptr::null_mut(), std::ptr::null_mut()) };
        if replaced == 0 { return Err(io::Error::last_os_error()); }
    }
    #[cfg(not(windows))]
    { fs::rename(&stage, &target)?; }
    verify_existing(&target, content)?;
    Ok(requested_target)
}

/// Test-only equivalent of managed Save.  It follows the same staging and
/// publication boundaries as `replace_existing_file`, but allows deterministic
/// failures at each boundary without changing production code paths.
#[cfg(test)]
pub fn replace_existing_file_with_backend(
    target: &Path,
    request_id: &str,
    content: &str,
    plan: &FaultPlan,
) -> io::Result<PathBuf> {
    let valid_id = request_id.len() == 36 && request_id.bytes().enumerate().all(|(i, c)| if [8, 13, 18, 23].contains(&i) { c == b'-' } else { c.is_ascii_hexdigit() && !c.is_ascii_uppercase() });
    if !valid_id || content.is_empty() || content.len() > 4 * 1024 * 1024 || !target.is_absolute()
        || !target.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("dxf")) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "Invalid managed CAD target/request/content"));
    }
    let requested_target = target.to_path_buf();
    let metadata = fs::symlink_metadata(target)?;
    if !regular(&metadata) || !metadata.is_file() {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "Managed CAD target is not a regular file"));
    }
    let parent = target.parent().ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Missing CAD parent directory"))?.canonicalize()?;
    let target = parent.join(target.file_name().ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Missing CAD target name"))?);
    static NEXT_FAULT_REPLACE: AtomicU64 = AtomicU64::new(0);
    let timestamp = SystemTime::now().duration_since(UNIX_EPOCH).map_err(io::Error::other)?.as_nanos();
    let stage = parent.join(format!("{}.{}.{}.{}.save-stage", request_id, std::process::id(), timestamp, NEXT_FAULT_REPLACE.fetch_add(1, Ordering::Relaxed)));

    if let Some(fault) = plan.take(FaultPhase::BeforeRead) {
        return Err(io_error(fault));
    }
    if let Some(fault) = plan.take(FaultPhase::AfterInventory) {
        return Err(io_error(fault));
    }
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&stage)?;
    file.write_all(content.as_bytes())?;
    if let Some(fault) = plan.take(FaultPhase::AfterStageWrite) {
        match fault {
            FaultError::Corrupt(bytes) => {
                file.set_len(0)?;
                file.write_all(&bytes)?;
                file.sync_all()?;
            }
            FaultError::Exit(code) => std::process::exit(code),
            other => return Err(io_error(other)),
        }
    }
    file.sync_all()?;
    if let Some(fault) = plan.take(FaultPhase::AfterStageSync) {
        match fault {
            FaultError::Exit(code) => std::process::exit(code),
            other => return Err(io_error(other)),
        }
    }
    drop(file);
    verify_existing(&stage, content)?;
    if let Some(fault) = plan.take(FaultPhase::BeforePublish) {
        match fault {
            FaultError::Exit(code) => std::process::exit(code),
            other => return Err(io_error(other)),
        }
    }
    #[cfg(windows)] {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::{ReplaceFileW, REPLACEFILE_IGNORE_MERGE_ERRORS};
        let target_w: Vec<u16> = target.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
        let stage_w: Vec<u16> = stage.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
        let replaced = unsafe { ReplaceFileW(target_w.as_ptr(), stage_w.as_ptr(), std::ptr::null(), REPLACEFILE_IGNORE_MERGE_ERRORS, std::ptr::null_mut(), std::ptr::null_mut()) };
        if replaced == 0 { return Err(io::Error::last_os_error()); }
    }
    #[cfg(not(windows))]
    { fs::rename(&stage, &target)?; }
    if let Some(fault) = plan.take(FaultPhase::AfterPublish) {
        match fault {
            FaultError::Corrupt(bytes) => { fs::write(&target, bytes)?; }
            FaultError::Exit(code) => std::process::exit(code),
            other => return Err(io_error(other)),
        }
    }
    if let Some(fault) = plan.take(FaultPhase::BeforeFinalReadback) {
        match fault {
            FaultError::Corrupt(bytes) => { fs::write(&target, bytes)?; }
            FaultError::Exit(code) => std::process::exit(code),
            other => return Err(io_error(other)),
        }
    }
    let actual = fs::read(&target)?;
    if let Some(fault) = plan.take(FaultPhase::AfterFinalReadback) {
        match fault {
            FaultError::Corrupt(bytes) if actual != bytes => return Err(io::Error::new(io::ErrorKind::InvalidData, "CAD final readback differs (corrupt)")),
            FaultError::Corrupt(_) => return Err(io::Error::new(io::ErrorKind::InvalidData, "CAD final readback differs (corrupt)")),
            FaultError::Exit(code) => std::process::exit(code),
            other => return Err(io_error(other)),
        }
    }
    if actual != content.as_bytes() {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "CAD final readback differs"));
    }
    Ok(requested_target)
}

/// Test-only equivalent of create-only Export.  The source path is never
/// opened for writing; only the selected destination and its recovery stage
/// are touched.
#[cfg(test)]
pub fn create_selected_copy_with_backend(
    target: &Path,
    request_id: &str,
    content: &str,
    plan: &FaultPlan,
) -> io::Result<PathBuf> {
    let valid_id = request_id.len() == 36 && request_id.bytes().enumerate().all(|(i, c)| if [8, 13, 18, 23].contains(&i) { c == b'-' } else { c.is_ascii_hexdigit() && !c.is_ascii_uppercase() });
    let name = target.file_name().and_then(|s| s.to_str()).unwrap_or("");
    if !valid_id || content.is_empty() || content.len() > 4 * 1024 * 1024 || !target.is_absolute()
        || name.is_empty() || !target.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("dxf")) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "Invalid selected CAD destination/request/content"));
    }
    let requested_target = target.to_path_buf();
    let parent = target.parent().ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "Missing CAD parent directory"))?;
    let metadata = fs::symlink_metadata(parent)?;
    if !regular(&metadata) || !metadata.is_dir() { return Err(io::Error::new(io::ErrorKind::InvalidInput, "Selected CAD parent is not a regular directory")); }
    let parent = parent.canonicalize()?;
    let target = parent.join(name);
    match fs::symlink_metadata(&target) {
        Ok(_) => return Err(io::Error::new(io::ErrorKind::AlreadyExists, "Selected CAD target already exists; choose a new name")),
        Err(e) if e.kind() == io::ErrorKind::NotFound => {},
        Err(e) => return Err(e),
    }
    static NEXT_FAULT_SELECTED: AtomicU64 = AtomicU64::new(0);
    let timestamp = SystemTime::now().duration_since(UNIX_EPOCH).map_err(io::Error::other)?.as_nanos();
    let stage = parent.join(format!("{}.{}.{}.{}.stage", request_id, std::process::id(), timestamp, NEXT_FAULT_SELECTED.fetch_add(1, Ordering::Relaxed)));
    if let Some(fault) = plan.take(FaultPhase::BeforeRead) { return Err(io_error(fault)); }
    if let Some(fault) = plan.take(FaultPhase::AfterInventory) { return Err(io_error(fault)); }
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&stage)?;
    file.write_all(content.as_bytes())?;
    if let Some(fault) = plan.take(FaultPhase::AfterStageWrite) {
        match fault {
            FaultError::Corrupt(bytes) => { file.set_len(0)?; file.write_all(&bytes)?; file.sync_all()?; }
            FaultError::Exit(code) => std::process::exit(code),
            other => return Err(io_error(other)),
        }
    }
    file.sync_all()?;
    if let Some(fault) = plan.take(FaultPhase::AfterStageSync) {
        match fault {
            FaultError::Exit(code) => std::process::exit(code),
            other => return Err(io_error(other)),
        }
    }
    drop(file);
    verify_existing(&stage, content)?;
    if let Some(fault) = plan.take(FaultPhase::BeforePublish) {
        match fault {
            FaultError::Exit(code) => std::process::exit(code),
            other => return Err(io_error(other)),
        }
    }
    fs::hard_link(&stage, &target)?;
    if let Some(fault) = plan.take(FaultPhase::AfterPublish) {
        match fault {
            FaultError::Corrupt(bytes) => { fs::write(&target, bytes)?; }
            FaultError::Exit(code) => std::process::exit(code),
            other => return Err(io_error(other)),
        }
    }
    let actual = fs::read(&target)?;
    if actual != content.as_bytes() {
        return Err(io::Error::new(io::ErrorKind::InvalidData, "CAD selected final readback differs"));
    }
    Ok(requested_target)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, sync::atomic::{AtomicU64, Ordering}};
    static NEXT: AtomicU64 = AtomicU64::new(0);
    const ID: &str = "1f663cd8-0282-4925-9aff-9ee39e16b070";
    const DXF: &str = "0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n";
    fn directory() -> PathBuf {
        let root = std::env::var_os("CAD_PART_TEST_ROOT").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
        let result = root.join(format!("cad-copy-test-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
        fs::create_dir_all(&result).unwrap(); result
    }
    #[test]
    fn create_and_retry_read_real_disk_bytes() {
        let dir = directory();
        let path = create_part_copy(&dir, ID, DXF).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), DXF);
        assert_eq!(create_part_copy(&dir, ID, DXF).unwrap(), path);
        assert_eq!(fs::read_dir(dir).unwrap().count(), 2); // final + retained stage
    }
    #[test]
    fn collision_never_overwrites_existing_file() {
        let dir = directory(); let target = dir.join(format!("{}.dxf", ID));
        fs::write(&target, "source drawing bytes").unwrap();
        assert!(create_part_copy(&dir, ID, DXF).is_err());
        assert_eq!(fs::read_to_string(target).unwrap(), "source drawing bytes");
    }
    #[test]
    fn edited_retry_cannot_reuse_request() {
        let dir = directory(); let path = create_part_copy(&dir, ID, DXF).unwrap();
        assert!(create_part_copy(&dir, ID, "different").is_err());
        assert_eq!(fs::read_to_string(path).unwrap(), DXF);
    }
    #[test]
    fn rejects_paths_and_empty_or_oversized_content_before_creating_files() {
        let dir = directory();
        for id in ["../drawing", "C:/drawing", "", "not-a-uuid"] { assert!(create_part_copy(&dir, id, DXF).is_err()); }
        assert!(create_part_copy(&dir, ID, "").is_err());
        assert!(create_part_copy(&dir, ID, &"x".repeat(4 * 1024 * 1024 + 1)).is_err());
        assert_eq!(fs::read_dir(dir).unwrap().count(), 0);
    }
    #[test]
    fn rejects_non_regular_destination() {
        let dir = directory(); fs::create_dir(dir.join(format!("{}.dxf", ID))).unwrap();
        assert!(create_part_copy(&dir, ID, DXF).is_err());
    }
    #[test]
    fn concurrent_identical_requests_publish_one_final_file() {
        let dir = directory();
        let handles: Vec<_> = (0..4).map(|_| { let d = dir.clone(); std::thread::spawn(move || create_part_copy(&d, ID, DXF)) }).collect();
        let paths: Vec<_> = handles.into_iter().map(|h| h.join().unwrap().unwrap()).collect();
        assert!(paths.iter().all(|p| p == &paths[0]));
        assert_eq!(fs::read_to_string(&paths[0]).unwrap(), DXF);
    }

    #[test]
    fn replace_existing_file_stages_and_replaces_only_the_existing_regular_target() {
        let dir = directory();
        let target = dir.join("managed.dxf");
        fs::write(&target, "old bytes").unwrap();
        let replaced = replace_existing_file(&target, ID, DXF).unwrap();
        assert_eq!(replaced, target);
        assert_eq!(fs::read_to_string(&target).unwrap(), DXF);
    }

    #[test]
    fn replace_existing_file_rejects_missing_target_without_creating_output() {
        let dir = directory();
        let target = dir.join("missing.dxf");
        assert!(replace_existing_file(&target, ID, DXF).is_err());
        assert!(!target.exists());
        assert_eq!(fs::read_dir(dir).unwrap().count(), 0);
    }

    #[test]
    fn write_zero_after_stage_write_preserves_managed_target() {
        let dir = directory();
        let target = dir.join("managed.dxf");
        fs::write(&target, "old bytes").unwrap();
        let plan = super::FaultPlan::fail_once(super::FaultPhase::AfterStageWrite, super::FaultError::WriteZero);
        let result = super::replace_existing_file_with_backend(&target, ID, DXF, &plan);
        assert!(result.is_err());
        assert_eq!(fs::read_to_string(&target).unwrap(), "old bytes");
    }

    #[test]
    fn corrupt_final_readback_rejects_receipt_and_keeps_published_bytes_explicit() {
        let dir = directory();
        let target = dir.join("managed.dxf");
        fs::write(&target, "old bytes").unwrap();
        let plan = super::FaultPlan::corrupt_once(super::FaultPhase::AfterPublish, b"corrupt disk bytes".to_vec());
        let result = super::replace_existing_file_with_backend(&target, ID, DXF, &plan);
        assert!(result.is_err());
        assert_eq!(fs::read_to_string(&target).unwrap(), "corrupt disk bytes");
        assert!(result.unwrap_err().to_string().contains("readback"));
    }

    #[test]
    fn selected_sync_failure_keeps_destination_absent_and_source_untouched() {
        let dir = directory();
        let source = dir.join("source.dxf");
        let target = dir.join("exported.dxf");
        fs::write(&source, "source bytes").unwrap();
        let plan = super::FaultPlan::fail_once(super::FaultPhase::AfterStageSync, super::FaultError::WriteZero);
        assert!(super::create_selected_copy_with_backend(&target, ID, DXF, &plan).is_err());
        assert!(!target.exists());
        assert_eq!(fs::read_to_string(source).unwrap(), "source bytes");
    }

    #[test]
    fn selected_publish_failure_keeps_destination_absent_and_source_untouched() {
        let dir = directory();
        let source = dir.join("source.dxf");
        let target = dir.join("exported.dxf");
        fs::write(&source, "source bytes").unwrap();
        let plan = super::FaultPlan::fail_once(super::FaultPhase::BeforePublish, super::FaultError::Io(io::ErrorKind::PermissionDenied, "simulated publish refusal"));
        assert!(super::create_selected_copy_with_backend(&target, ID, DXF, &plan).is_err());
        assert!(!target.exists());
        assert_eq!(fs::read_to_string(source).unwrap(), "source bytes");
    }

    fn child_phase() -> Option<super::FaultPhase> {
        match std::env::var("CAD_TEST_FAULT_PHASE").ok()?.as_str() {
            "AfterStageSync" => Some(super::FaultPhase::AfterStageSync),
            "BeforePublish" => Some(super::FaultPhase::BeforePublish),
            "AfterPublish" => Some(super::FaultPhase::AfterPublish),
            _ => None,
        }
    }

    #[test]
    fn crash_child_persistence() {
        let Some(phase) = child_phase() else { return; };
        let root = PathBuf::from(std::env::var("CAD_TEST_FAULT_CHILD_ROOT").unwrap());
        let target = root.join("managed.dxf");
        let plan = super::FaultPlan::exit_once(phase, 91);
        let _ = super::replace_existing_file_with_backend(&target, ID, DXF, &plan);
    }

    #[test]
    fn crash_child_export() {
        let Some(phase) = child_phase() else { return; };
        if std::env::var("CAD_TEST_FAULT_CHILD_KIND").ok().as_deref() != Some("export") { return; }
        let root = PathBuf::from(std::env::var("CAD_TEST_FAULT_CHILD_ROOT").unwrap());
        let target = root.join("exported.dxf");
        let plan = super::FaultPlan::exit_once(phase, 91);
        let _ = super::create_selected_copy_with_backend(&target, ID, DXF, &plan);
    }

    #[test]
    fn crash_durability_preserves_complete_managed_target() {
        for phase in ["AfterStageSync", "BeforePublish", "AfterPublish"] {
            let dir = directory();
            let target = dir.join("managed.dxf");
            fs::write(&target, "old bytes").unwrap();
            let status = std::process::Command::new(std::env::current_exe().unwrap())
                .arg("crash_child_persistence")
                .env("CAD_TEST_FAULT_PHASE", phase)
                .env("CAD_TEST_FAULT_CHILD_ROOT", &dir)
                .status().unwrap();
            assert_eq!(status.code(), Some(91), "child phase {phase} should exit at the injected boundary");
            let bytes = fs::read(&target).unwrap();
            assert!(bytes == b"old bytes" || bytes == DXF.as_bytes(), "phase {phase} published partial bytes");
        }
    }

    #[test]
    fn crash_durability_preserves_export_source() {
        for phase in ["AfterStageSync", "BeforePublish", "AfterPublish"] {
            let dir = directory();
            let source = dir.join("source.dxf");
            let target = dir.join("exported.dxf");
            fs::write(&source, "source bytes").unwrap();
            let status = std::process::Command::new(std::env::current_exe().unwrap())
                .arg("crash_child_export")
                .env("CAD_TEST_FAULT_PHASE", phase)
                .env("CAD_TEST_FAULT_CHILD_KIND", "export")
                .env("CAD_TEST_FAULT_CHILD_ROOT", &dir)
                .status().unwrap();
            assert_eq!(status.code(), Some(91), "export child phase {phase} should exit at the injected boundary");
            assert_eq!(fs::read(&source).unwrap(), b"source bytes");
            if target.exists() { assert_eq!(fs::read(&target).unwrap(), DXF.as_bytes()); }
        }
    }
}

#[cfg(test)]
#[path = "cad_selected_tests.rs"]
mod selected_tests;
