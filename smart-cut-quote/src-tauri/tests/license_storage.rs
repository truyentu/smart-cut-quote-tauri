use smart_cut_quote_lib::license::storage::{clear_cache, debug_cache_path, read_cache, write_cache, LicenseCache};
use std::fs;

fn sample_cache() -> LicenseCache {
    LicenseCache {
        key: "SCQ-TEST".into(),
        lease: "signed.lease.token".into(),
        fingerprint: "fp".into(),
        plan: "subscription_1y".into(),
        lease_exp_ts: 200,
        license_exp_ts: 999,
        last_verified_at: 100,
        server_time_at_verify: 100,
        local_time_at_verify: 100,
        next_verify_due_at: 180,
        last_seen_local_time: 100,
    }
}

#[test]
fn test_storage_dir_uses_json_fallback_for_tests() {
    let dir = std::env::temp_dir().join(format!("scq-license-test-{}", uuid::Uuid::new_v4()));
    std::env::set_var("SCQ_LICENSE_DIR", &dir);

    write_cache(&sample_cache()).unwrap();
    let raw = fs::read_to_string(dir.join("license_cache.json")).unwrap();
    assert!(raw.contains("SCQ-TEST"));
    assert_eq!(read_cache().unwrap().unwrap().key, "SCQ-TEST");

    clear_cache().unwrap();
    std::env::remove_var("SCQ_LICENSE_DIR");
}

#[test]
fn normal_storage_does_not_use_plain_json_when_no_test_dir_is_set() {
    std::env::remove_var("SCQ_LICENSE_DIR");
    let path = debug_cache_path().unwrap();
    assert!(path.ends_with("license_cache.bin"));
}
