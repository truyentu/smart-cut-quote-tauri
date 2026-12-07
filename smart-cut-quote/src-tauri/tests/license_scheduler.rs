use smart_cut_quote_lib::license::error::LicenseError;
use smart_cut_quote_lib::license::guard;
use smart_cut_quote_lib::license::scheduler::{
    resolve_cached_state_with_public_key_at, resolve_verify_failure_state_with_public_key,
    select_migration_previous_lease_with_public_key, CachedStateDecision, MigrationLeaseDecision,
};
use smart_cut_quote_lib::license::{
    get_state, hardware, reset_startup_gate_for_test, set_state, storage::LicenseCache,
    LicenseState, DEFAULT_LICENSE_PUBLIC_KEY,
};

const TOKEN: &str = "eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJLRVktMSIsImZwIjoiYWJjIiwiaWF0IjoxMDAsImV4cCI6MjAwLCJwbGFuIjoic3Vic2NyaXB0aW9uXzF5In0.fbzzG8-u3yJSuNw1ZYnsIS3LgUnMIHmFDZnMqVG4b_PbyPYffMoohoZQuaw62vPA4hzc9cWT-Xe_T_dbQF6CBw";

fn cache() -> LicenseCache {
    LicenseCache {
        key: "KEY-1".into(),
        lease: TOKEN.into(),
        fingerprint: "abc".into(),
        plan: "subscription_1y".into(),
        lease_exp_ts: 200,
        license_exp_ts: 999,
        last_verified_at: 100,
        server_time_at_verify: 100,
        local_time_at_verify: 100,
        next_verify_due_at: 180,
        last_seen_local_time: 150,
    }
}

#[test]
fn cached_license_is_active_before_period_deadline() {
    let decision =
        resolve_cached_state_with_public_key_at(&cache(), DEFAULT_LICENSE_PUBLIC_KEY, "abc", 160)
            .unwrap();
    match decision {
        CachedStateDecision::Active(LicenseState::Active { next_verify_due_at, .. }) => {
            assert_eq!(next_verify_due_at, 180);
        }
        other => panic!("expected active cache, got {other:?}"),
    }
}

#[test]
fn cached_license_requires_online_verify_after_period_deadline() {
    let decision =
        resolve_cached_state_with_public_key_at(&cache(), DEFAULT_LICENSE_PUBLIC_KEY, "abc", 180)
            .unwrap();
    assert!(matches!(decision, CachedStateDecision::NeedsOnlineVerify));
}

#[test]
fn cached_license_blocks_clock_rollback() {
    let mut c = cache();
    c.last_seen_local_time = 400;
    let decision =
        resolve_cached_state_with_public_key_at(&c, DEFAULT_LICENSE_PUBLIC_KEY, "abc", 150)
            .unwrap();
    assert!(matches!(
        decision,
        CachedStateDecision::Blocked(LicenseState::Blocked { .. })
    ));
}

#[test]
fn legacy_cache_without_period_metadata_requires_online_verify() {
    let mut c = cache();
    c.next_verify_due_at = 0;
    c.server_time_at_verify = 0;
    c.local_time_at_verify = 0;
    let decision =
        resolve_cached_state_with_public_key_at(&c, DEFAULT_LICENSE_PUBLIC_KEY, "abc", 150)
            .unwrap();
    assert!(matches!(decision, CachedStateDecision::NeedsOnlineVerify));
}

#[test]
fn tampered_cache_metadata_blocks() {
    let mut c = cache();
    c.lease_exp_ts = 999_999;
    let decision =
        resolve_cached_state_with_public_key_at(&c, DEFAULT_LICENSE_PUBLIC_KEY, "abc", 150)
            .unwrap();
    assert!(matches!(
        decision,
        CachedStateDecision::Blocked(LicenseState::Blocked { .. })
    ));
}

#[test]
fn tampered_cache_key_mismatch_blocks() {
    let mut c = cache();
    c.key = "KEY-DIFFERENT".into();
    let decision =
        resolve_cached_state_with_public_key_at(&c, DEFAULT_LICENSE_PUBLIC_KEY, "abc", 150)
            .unwrap();
    assert!(matches!(
        decision,
        CachedStateDecision::Blocked(LicenseState::Blocked { .. })
    ));
}

#[test]
fn rejected_verify_error_never_falls_back_to_offline_cache() {
    let state = resolve_verify_failure_state_with_public_key(
        &cache(),
        DEFAULT_LICENSE_PUBLIC_KEY,
        "abc",
        &LicenseError::Rejected("revoked".into()),
        150,
    );
    assert!(matches!(state, LicenseState::Blocked { .. }));

    // Transient network outage STILL allows offline grace while cached lease is valid
    let grace = resolve_verify_failure_state_with_public_key(
        &cache(),
        DEFAULT_LICENSE_PUBLIC_KEY,
        "abc",
        &LicenseError::Network("timeout".into()),
        150,
    );
    assert!(matches!(grace, LicenseState::Active { .. }));
}

#[test]
fn signed_legacy_fingerprint_cache_requests_online_migration_instead_of_blocking() {
    use base64::{engine::general_purpose, Engine as _};
    use ed25519_dalek::{Signer, SigningKey};

    // RFC 8032 Vector #1 private seed matching DEFAULT_LICENSE_PUBLIC_KEY
    let seed: [u8; 32] = [
        0x9d, 0x61, 0xb1, 0x9d, 0xef, 0xfd, 0x5a, 0x60, 0xba, 0x84, 0x4a, 0xf4, 0x92, 0xec, 0x2c,
        0xc4, 0x44, 0x49, 0xc5, 0x69, 0x7b, 0x32, 0x69, 0x19, 0x70, 0x3b, 0xac, 0x03, 0x1c, 0xae,
        0x7f, 0x60,
    ];
    let signing_key = SigningKey::from_bytes(&seed);
    let legacy_fp = hardware::legacy_fingerprint().unwrap();
    let current_fp = hardware::fingerprint().unwrap();

    let b64url = |bytes: &[u8]| {
        general_purpose::STANDARD
            .encode(bytes)
            .trim_end_matches('=')
            .replace('+', "-")
            .replace('/', "_")
    };
    let header = b64url(br#"{"alg":"EdDSA","typ":"JWT"}"#);
    let payload = b64url(
        format!(
            r#"{{"sub":"KEY-MIG","fp":"{legacy_fp}","iat":100,"exp":500,"plan":"yearly"}}"#
        )
        .as_bytes(),
    );
    let msg = format!("{header}.{payload}");
    let sig = signing_key.sign(msg.as_bytes());
    let legacy_token = format!("{msg}.{}", b64url(&sig.to_bytes()));

    let legacy_cache = LicenseCache {
        key: "KEY-MIG".into(),
        lease: legacy_token,
        fingerprint: legacy_fp,
        plan: "yearly".into(),
        lease_exp_ts: 500,
        license_exp_ts: 9999,
        last_verified_at: 100,
        server_time_at_verify: 100,
        local_time_at_verify: 100,
        next_verify_due_at: 400,
        last_seen_local_time: 120,
    };

    let decision = resolve_cached_state_with_public_key_at(
        &legacy_cache,
        DEFAULT_LICENSE_PUBLIC_KEY,
        &current_fp,
        200,
    )
    .unwrap();
    assert_eq!(decision, CachedStateDecision::NeedsOnlineVerify);

    // Even when the 7-day lease has ALREADY EXPIRED (now_ts = 600 > exp = 500),
    // legacy 4-field cache MUST still return NeedsOnlineVerify (never Blocked/FingerprintMismatch)!
    let expired_decision = resolve_cached_state_with_public_key_at(
        &legacy_cache,
        DEFAULT_LICENSE_PUBLIC_KEY,
        &current_fp,
        600,
    )
    .unwrap();
    assert_eq!(expired_decision, CachedStateDecision::NeedsOnlineVerify);
}

#[test]
fn offline_verify_failure_still_blocks_clock_rollback_and_expired_subscription() {
    // 1. Rolling clock backwards while offline (or clicking Recheck offline) MUST NOT bypass clock rollback guard!
    let mut rolled_back = cache();
    rolled_back.last_seen_local_time = 400;
    let state = resolve_verify_failure_state_with_public_key(
        &rolled_back,
        DEFAULT_LICENSE_PUBLIC_KEY,
        "abc",
        &LicenseError::Network("offline".into()),
        150,
    );
    assert!(
        matches!(state, LicenseState::Blocked { .. }),
        "Clock rollback must remain Blocked during offline verify fallback, got {state:?}"
    );

    // 2. Overall subscription expiry (`license_exp_ts <= now_ts`) MUST NOT grant Active offline grace!
    let mut sub_expired = cache();
    sub_expired.license_exp_ts = 140;
    let expired_state = resolve_verify_failure_state_with_public_key(
        &sub_expired,
        DEFAULT_LICENSE_PUBLIC_KEY,
        "abc",
        &LicenseError::Network("offline".into()),
        150,
    );
    assert!(
        matches!(expired_state, LicenseState::Expired { .. }),
        "Expired subscription must not fall back to Active, got {expired_state:?}"
    );
}

#[test]
fn client_blocks_foreign_cache_from_sending_previous_lease_and_checks_signed_lic_exp() {
    use base64::{engine::general_purpose, Engine as _};
    use ed25519_dalek::{Signer, SigningKey};

    let seed: [u8; 32] = [
        0x9d, 0x61, 0xb1, 0x9d, 0xef, 0xfd, 0x5a, 0x60, 0xba, 0x84, 0x4a, 0xf4, 0x92, 0xec, 0x2c,
        0xc4, 0x44, 0x49, 0xc5, 0x69, 0x7b, 0x32, 0x69, 0x19, 0x70, 0x3b, 0xac, 0x03, 0x1c, 0xae,
        0x7f, 0x60,
    ];
    let signing_key = SigningKey::from_bytes(&seed);
    let b64url = |bytes: &[u8]| {
        general_purpose::STANDARD
            .encode(bytes)
            .trim_end_matches('=')
            .replace('+', "-")
            .replace('/', "_")
    };
    let sign_jwt = |sub: &str, fp: &str, exp: i64, lic_exp: i64| -> String {
        let header = b64url(br#"{"alg":"EdDSA","typ":"JWT"}"#);
        let payload = b64url(
            format!(
                r#"{{"sub":"{sub}","fp":"{fp}","iat":100,"exp":{exp},"plan":"yearly","lic_exp":{lic_exp}}}"#
            )
            .as_bytes(),
        );
        let msg = format!("{header}.{payload}");
        let sig = signing_key.sign(msg.as_bytes());
        format!("{msg}.{}", b64url(&sig.to_bytes()))
    };

    let current_fp = "scq-machine-b-guid";
    let local_legacy_fp = "scq-machine-b-legacy";

    // 1. Foreign cache copied from Machine A (`scq-machine-a-guid`) MUST NOT send `previous_lease`!
    let foreign_token = sign_jwt("KEY-PING", "scq-machine-a-guid", 500, 9000);
    let foreign_cache = LicenseCache {
        key: "KEY-PING".into(),
        lease: foreign_token,
        fingerprint: "scq-machine-a-guid".into(),
        plan: "yearly".into(),
        lease_exp_ts: 500,
        license_exp_ts: 9000,
        last_verified_at: 100,
        server_time_at_verify: 100,
        local_time_at_verify: 100,
        next_verify_due_at: 400,
        last_seen_local_time: 120,
    };
    let foreign_decision = select_migration_previous_lease_with_public_key(
        &foreign_cache,
        DEFAULT_LICENSE_PUBLIC_KEY,
        current_fp,
        Some(local_legacy_fp),
    );
    assert!(
        matches!(
            foreign_decision,
            MigrationLeaseDecision::ForeignOrInvalidFingerprint(_)
        ),
        "Foreign machine cache must never be eligible to send previous_lease!"
    );

    // 2. Local legacy 4-field cache with genuine Ed25519 signature IS eligible once
    let local_leg_token = sign_jwt("KEY-PING", local_legacy_fp, 500, 9000);
    let mut local_leg_cache = foreign_cache.clone();
    local_leg_cache.fingerprint = local_legacy_fp.into();
    local_leg_cache.lease = local_leg_token.clone();
    assert_eq!(
        select_migration_previous_lease_with_public_key(
            &local_leg_cache,
            DEFAULT_LICENSE_PUBLIC_KEY,
            current_fp,
            Some(local_legacy_fp),
        ),
        MigrationLeaseDecision::EligibleLegacyMigration(local_leg_token)
    );

    // 3. Tampering `license_exp_ts` in cache against signed `lic_exp` in JWT MUST block!
    let current_token = sign_jwt("KEY-PING", current_fp, 500, 2000);
    let mut tampered_lic_exp = foreign_cache;
    tampered_lic_exp.fingerprint = current_fp.into();
    tampered_lic_exp.lease = current_token;
    tampered_lic_exp.license_exp_ts = 999_999; // tampered beyond signed 2000!
    let tampered_decision = resolve_cached_state_with_public_key_at(
        &tampered_lic_exp,
        DEFAULT_LICENSE_PUBLIC_KEY,
        current_fp,
        150,
    )
    .unwrap();
    assert!(matches!(
        tampered_decision,
        CachedStateDecision::Blocked(LicenseState::Blocked { .. })
    ));
}

#[test]
fn guard_enforces_real_time_expiry_and_synchronizes_with_startup_gate() {
    // 1. Real-time Trial expiry on a 24/7 running session
    set_state(LicenseState::Trial {
        started_at: 1_000,
        trial_end: 2_000,
        days_left: 1,
    });
    assert!(guard::require_active_license_at(1_999).is_ok());
    assert!(guard::require_active_license_at(2_000).is_err());
    assert_eq!(get_state(), LicenseState::NotActivated);

    // 2. Real-time Lease expiry on a 24/7 running session
    set_state(LicenseState::Active {
        license_key: "SCQ-RT".into(),
        plan: "yearly".into(),
        lease_exp: 5_000,
        license_exp: 50_000,
        next_verify_due_at: 4_500,
    });
    assert!(guard::require_active_license_at(4_999).is_ok());
    assert!(guard::require_active_license_at(5_000).is_err());
    assert!(matches!(get_state(), LicenseState::Expired { .. }));

    // 3. Startup fail-closed check: fresh unactivated Desktop install (no LicenseCache on disk)
    //    must stay `NotActivated` and reject `ensure_active_license()` until activated via Zalo/Key!
    let dir = std::env::temp_dir().join(format!("scq-guard-race-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    std::env::set_var("SCQ_LICENSE_DIR", &dir);
    reset_startup_gate_for_test();
    assert_eq!(get_state(), LicenseState::NotActivated);

    tauri::async_runtime::block_on(async {
        let res = guard::ensure_active_license().await;
        assert!(
            res.is_err(),
            "fresh unactivated Desktop install must fail closed until activated, got {res:?}"
        );
    });
    assert_eq!(get_state(), LicenseState::NotActivated);

    std::env::remove_var("SCQ_LICENSE_DIR");
    let _ = std::fs::remove_dir_all(&dir);
}
