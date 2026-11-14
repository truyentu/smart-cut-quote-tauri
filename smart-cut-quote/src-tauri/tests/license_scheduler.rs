use smart_cut_quote_lib::license::scheduler::{resolve_cached_state_at, CachedStateDecision};
use smart_cut_quote_lib::license::{storage::LicenseCache, LicenseState};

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
    let decision = resolve_cached_state_at(&cache(), "abc", 160).unwrap();
    match decision {
        CachedStateDecision::Active(LicenseState::Active { next_verify_due_at, .. }) => {
            assert_eq!(next_verify_due_at, 180);
        }
        other => panic!("expected active cache, got {other:?}"),
    }
}

#[test]
fn cached_license_requires_online_verify_after_period_deadline() {
    let decision = resolve_cached_state_at(&cache(), "abc", 180).unwrap();
    assert!(matches!(decision, CachedStateDecision::NeedsOnlineVerify));
}

#[test]
fn cached_license_blocks_clock_rollback() {
    let mut c = cache();
    c.last_seen_local_time = 400;
    let decision = resolve_cached_state_at(&c, "abc", 150).unwrap();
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
    let decision = resolve_cached_state_at(&c, "abc", 150).unwrap();
    assert!(matches!(decision, CachedStateDecision::NeedsOnlineVerify));
}

#[test]
fn tampered_cache_metadata_blocks() {
    let mut c = cache();
    c.lease_exp_ts = 999_999;
    let decision = resolve_cached_state_at(&c, "abc", 150).unwrap();
    assert!(matches!(
        decision,
        CachedStateDecision::Blocked(LicenseState::Blocked { .. })
    ));
}
