use super::create_selected_copy;
use std::{fs, path::PathBuf, sync::atomic::{AtomicU64, Ordering}};
const ID: &str = "1f663cd8-0282-4925-9aff-9ee39e16b070";
const DXF: &str = "0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n";
fn directory() -> PathBuf {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let root = std::env::var_os("CAD_PART_TEST_ROOT").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
    let dir = root.join(format!("selected-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
    fs::create_dir_all(&dir).unwrap(); dir
}
#[test]
fn selected_new_unicode_target_roundtrips_and_retains_stage() {
    let dir = directory(); let target = dir.join("bản vẽ copy.DXF");
    let result = create_selected_copy(&target, ID, DXF).unwrap();
    // The native boundary may canonicalize the parent for safety, but the
    // caller-facing path must remain the path selected in the file picker.
    assert_eq!(result, target);
    assert_eq!(fs::read_to_string(result).unwrap(), DXF);
    assert_eq!(fs::read_dir(dir).unwrap().count(), 2);
}
#[test]
fn selected_existing_identical_and_different_targets_always_refuse() {
    for content in [DXF, "original source bytes"] {
        let dir = directory(); let target = dir.join("original.dxf"); fs::write(&target, content).unwrap();
        assert!(create_selected_copy(&target, ID, DXF).is_err());
        assert_eq!(fs::read_to_string(target).unwrap(), content);
        assert_eq!(fs::read_dir(dir).unwrap().count(), 1);
    }
}
#[test]
fn selected_rejects_invalid_paths_without_creating_directories_or_files() {
    let dir = directory(); fs::create_dir(dir.join("folder.dxf")).unwrap();
    for target in [PathBuf::from("relative.dxf"), dir.join("missing/part.dxf"), dir.join("folder.dxf"), dir.join("part.dwg"), dir.join("part.dxf:stream"), dir.join("CON.dxf"), dir.join(".dxf")] {
        assert!(create_selected_copy(&target, ID, DXF).is_err(), "{:?}", target);
    }
    assert_eq!(fs::read_dir(dir).unwrap().count(), 1);
}
#[test]
fn selected_rejects_bad_request_content_before_io() {
    let dir = directory(); let target = dir.join("part.dxf");
    for id in ["../drawing", "", "NOT-A-UUID"] { assert!(create_selected_copy(&target, id, DXF).is_err()); }
    for content in [String::new(), "x".repeat(4*1024*1024+1)] { assert!(create_selected_copy(&target, ID, &content).is_err()); }
    assert_eq!(fs::read_dir(dir).unwrap().count(), 0);
}
#[test]
fn selected_concurrent_publish_has_exactly_one_winner_even_identical_bytes() {
    let dir = directory(); let target = dir.join("race.dxf");
    let barrier = std::sync::Arc::new(std::sync::Barrier::new(4));
    let handles: Vec<_> = (0..4).map(|_| { let target=target.clone(); let barrier=barrier.clone(); std::thread::spawn(move || {barrier.wait();create_selected_copy(&target, ID, DXF)}) }).collect();
    let results: Vec<_> = handles.into_iter().map(|h|h.join().unwrap()).collect();
    assert_eq!(results.iter().filter(|r|r.is_ok()).count(), 1);
    assert_eq!(fs::read_to_string(target).unwrap(), DXF);
}
#[test]
fn selected_existing_source_hard_link_alias_refuses_without_modification() {
    let dir=directory();let source=dir.join("source.dxf");let alias=dir.join("alias.dxf");
    fs::write(&source,"immutable source").unwrap();fs::hard_link(&source,&alias).unwrap();
    assert!(create_selected_copy(&alias, ID, DXF).is_err());
    assert_eq!(fs::read_to_string(source).unwrap(),"immutable source");
}
