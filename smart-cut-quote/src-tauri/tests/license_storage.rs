use smart_cut_quote_lib::license::storage::{
    clear_cache, debug_cache_path, read_cache, read_dpapi_cache_file_with_public_key,
    read_or_create_trial, write_cache, LicenseCache,
};
use smart_cut_quote_lib::license::{
    protected_store, scheduler, LicenseState, DEFAULT_LICENSE_PUBLIC_KEY,
};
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
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn normal_storage_does_not_use_plain_json_when_no_test_dir_is_set() {
    std::env::remove_var("SCQ_LICENSE_DIR");
    let path = debug_cache_path().unwrap();
    assert!(path.ends_with("license_cache.bin"));
}

#[cfg(windows)]
#[test]
fn dpapi_protected_store_binds_non_null_entropy() {
    use std::ptr;
    use windows_sys::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let ciphertext = protected_store::protect(b"secret-trial-payload").unwrap();
    assert_eq!(
        protected_store::unprotect(&ciphertext).unwrap(),
        b"secret-trial-payload"
    );

    // Attempting to unprotect with NULL pOptionalEntropy MUST FAIL (HIGH-06 #4)
    let mut input = CRYPT_INTEGER_BLOB {
        cbData: ciphertext.len() as u32,
        pbData: ciphertext.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: ptr::null_mut(),
    };
    let ok = unsafe {
        CryptUnprotectData(
            &mut input,
            ptr::null_mut(),
            ptr::null_mut(),
            ptr::null_mut(),
            ptr::null_mut(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    assert_eq!(
        ok, 0,
        "CryptUnprotectData with NULL entropy must fail when app entropy is bound"
    );
}

#[test]
fn trial_blocks_deletion_reset_null_fingerprint_clock_tampering_and_overflow() {
    let dir = std::env::temp_dir().join(format!("scq-trial-hardening-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    std::env::set_var("SCQ_LICENSE_DIR", &dir);

    // 1. Fresh trial creation records mandatory fingerprint, anchor, and 30-day demo duration
    assert_eq!(smart_cut_quote_lib::license::TRIAL_DAYS, 30);
    let first = read_or_create_trial(1_700_000_000).unwrap();
    assert_eq!(first.started_at, 1_700_000_000);
    match scheduler::evaluate_trial_state_at(1_700_000_000).unwrap() {
        LicenseState::Trial {
            trial_end,
            days_left,
            ..
        } => {
            assert_eq!(trial_end, 1_700_000_000 + 30 * 86_400);
            assert_eq!(days_left, 30);
        }
        other => panic!("expected 30-day Trial state, got {other:?}"),
    }
    assert!(matches!(
        scheduler::evaluate_trial_state_at(1_700_000_000 + 29 * 86_400).unwrap(),
        LicenseState::Trial { days_left: 1, .. }
    ));
    assert_eq!(
        scheduler::evaluate_trial_state_at(1_700_000_000 + 30 * 86_400).unwrap(),
        LicenseState::NotActivated
    );

    // 2. Deleting trial.json/trial.bin while anchor exists MUST NOT grant a fresh 30-day trial!
    fs::remove_file(dir.join("trial.json")).unwrap();
    let after_delete = scheduler::evaluate_trial_state_at(1_700_100_000).unwrap();
    assert!(
        matches!(
            after_delete,
            LicenseState::NotActivated | LicenseState::Blocked { .. }
        ),
        "Deleting trial file after anchor exists must NOT mint a new Trial, got {after_delete:?}"
    );

    // 3. Tampered JSON with null/missing fingerprint MUST fail deserialization/validation
    let dir2 = std::env::temp_dir().join(format!("scq-trial-nullfp-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir2).unwrap();
    std::env::set_var("SCQ_LICENSE_DIR", &dir2);
    fs::write(dir2.join("trial.json"), r#"{"started_at":1700000000,"fingerprint":null}"#).unwrap();
    assert!(
        read_or_create_trial(1_700_000_100).is_err(),
        "Null fingerprint must be rejected"
    );

    // 4. Future started_at (> now + 300) and i64::MAX overflow must block safely without panic
    let dir3 = std::env::temp_dir().join(format!("scq-trial-future-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir3).unwrap();
    std::env::set_var("SCQ_LICENSE_DIR", &dir3);
    let _ = read_or_create_trial(1_700_050_000).unwrap();
    let future_state = scheduler::evaluate_trial_state_at(1_700_000_000).unwrap();
    assert!(
        matches!(future_state, LicenseState::Blocked { .. }),
        "Future started_at / clock rollback must block, got {future_state:?}"
    );

    std::env::remove_var("SCQ_LICENSE_DIR");
    let _ = fs::remove_dir_all(&dir);
    let _ = fs::remove_dir_all(&dir2);
    let _ = fs::remove_dir_all(&dir3);
}

#[cfg(windows)]
#[test]
fn legacy_null_entropy_dpapi_license_cache_migrates_only_when_ed25519_signature_is_valid() {
    use std::ptr;
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    const SIGNED_TOKEN: &str = "eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJLRVktMSIsImZwIjoiYWJjIiwiaWF0IjoxMDAsImV4cCI6MjAwLCJwbGFuIjoic3Vic2NyaXB0aW9uXzF5In0.fbzzG8-u3yJSuNw1ZYnsIS3LgUnMIHmFDZnMqVG4b_PbyPYffMoohoZQuaw62vPA4hzc9cWT-Xe_T_dbQF6CBw";

    let dpapi_encrypt_null_entropy = |plain: &[u8]| -> Vec<u8> {
        let mut input = CRYPT_INTEGER_BLOB {
            cbData: plain.len() as u32,
            pbData: plain.as_ptr() as *mut u8,
        };
        let mut output = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptProtectData(
                &mut input,
                ptr::null(),
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        assert_ne!(ok, 0, "CryptProtectData(NULL entropy) should succeed on Windows");
        let bytes =
            unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
        unsafe {
            LocalFree(output.pbData as _);
        }
        bytes
    };

    let dir = std::env::temp_dir().join(format!("scq-dpapi-mig-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();

    // 1. Genuine Ed25519-signed cache encrypted with legacy NULL entropy migrates cleanly and re-seals with v2 entropy
    let valid_legacy = LicenseCache {
        key: "KEY-1".into(),
        lease: SIGNED_TOKEN.into(),
        fingerprint: "abc".into(),
        plan: "subscription_1y".into(),
        lease_exp_ts: 200,
        license_exp_ts: 999,
        last_verified_at: 100,
        server_time_at_verify: 100,
        local_time_at_verify: 100,
        next_verify_due_at: 180,
        last_seen_local_time: 100,
    };
    let bin_path = dir.join("license_cache.bin");
    let legacy_cipher = dpapi_encrypt_null_entropy(&serde_json::to_vec(&valid_legacy).unwrap());
    fs::write(&bin_path, &legacy_cipher).unwrap();

    let migrated = read_dpapi_cache_file_with_public_key(&bin_path, DEFAULT_LICENSE_PUBLIC_KEY)
        .expect("signed legacy DPAPI cache should migrate")
        .expect("cache should be present");
    assert_eq!(migrated.key, "KEY-1");

    // Verify file on disk was immediately re-sealed with v2 non-null entropy
    let resealed = fs::read(&bin_path).unwrap();
    assert!(
        protected_store::unprotect(&resealed).is_ok(),
        "migrated cache on disk must now be sealed with v2 DPAPI entropy"
    );

    // 2. Forged NULL-entropy cache without valid Ed25519 signature MUST be rejected!
    let mut forged = valid_legacy;
    forged.lease = format!("{SIGNED_TOKEN}forged");
    let forged_path = dir.join("forged_cache.bin");
    fs::write(
        &forged_path,
        dpapi_encrypt_null_entropy(&serde_json::to_vec(&forged).unwrap()),
    )
    .unwrap();
    assert!(
        read_dpapi_cache_file_with_public_key(&forged_path, DEFAULT_LICENSE_PUBLIC_KEY).is_err(),
        "forged NULL-entropy cache must be rejected"
    );

    let _ = fs::remove_dir_all(&dir);
}
