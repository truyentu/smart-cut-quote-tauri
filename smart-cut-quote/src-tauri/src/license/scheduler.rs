use crate::license::error::LicenseError;
use crate::license::{
    api, hardware, is_startup_initialized, public_key_b64, set_state, storage, verify,
    LicenseState, TRIAL_DAYS,
};
use std::{
    sync::{Once, OnceLock},
    time::Duration,
};

static WEEKLY_CHECKER: Once = Once::new();
static STARTUP_GATE: OnceLock<tauri::async_runtime::Mutex<()>> = OnceLock::new();
const CLOCK_ROLLBACK_TOLERANCE_SECONDS: i64 = 120;
const MAX_FUTURE_TRIAL_SKEW_SECONDS: i64 = 300;
const MAX_LOCAL_EXPIRY_POLL_SECONDS: u64 = 3_600;

fn startup_gate() -> &'static tauri::async_runtime::Mutex<()> {
    STARTUP_GATE.get_or_init(|| tauri::async_runtime::Mutex::new(()))
}

pub async fn mark_startup_checked() {
    let _guard = startup_gate().lock().await;
    if !is_startup_initialized() {
        set_state(crate::license::get_state());
    }
}

#[derive(Debug, Eq, PartialEq)]
pub enum CachedStateDecision {
    Active(LicenseState),
    NeedsOnlineVerify,
    Blocked(LicenseState),
}

#[derive(Debug, Eq, PartialEq)]
pub enum MigrationLeaseDecision {
    /// Cache fingerprint already matches current 5-field fingerprint; verify normally without `previous_lease`.
    SameFingerprint,
    /// Cache fingerprint matches local 4-field `legacy_fingerprint()` AND carries a valid server Ed25519 signature.
    EligibleLegacyMigration(String),
    /// Cache fingerprint belongs to a different machine (neither current nor local legacy) or has invalid signature.
    ForeignOrInvalidFingerprint(String),
}

/// Strict client-side guard for `previous_lease` (HIGH-06 follow-up):
/// Only permits sending `previous_lease` when `cache.fingerprint` matches THIS machine's
/// 4-field `legacy_fingerprint()` AND `cache.lease` carries a genuine server Ed25519 signature
/// for `(cache.key, legacy_fp)`. Any foreign machine cache is blocked locally without network leak.
pub fn select_migration_previous_lease_with_public_key(
    cache: &storage::LicenseCache,
    pub_b64: &str,
    current_fp: &str,
    legacy_fp: Option<&str>,
) -> MigrationLeaseDecision {
    if cache.fingerprint == current_fp {
        return MigrationLeaseDecision::SameFingerprint;
    }

    if let Some(leg_fp) = legacy_fp {
        if !leg_fp.is_empty() && cache.fingerprint == leg_fp {
            if let Ok(claims) =
                verify::verify_lease_signature_with_public_key(&cache.lease, pub_b64)
            {
                if claims.sub == cache.key && claims.fp == leg_fp {
                    return MigrationLeaseDecision::EligibleLegacyMigration(cache.lease.clone());
                }
            }
        }
    }

    MigrationLeaseDecision::ForeignOrInvalidFingerprint(
        "Cache license không khớp thiết bị hiện tại (fingerprint mismatch)".into(),
    )
}

pub async fn ensure_startup_checked() -> LicenseState {
    if is_startup_initialized() {
        return crate::license::get_state();
    }
    let _guard = startup_gate().lock().await;
    if !is_startup_initialized() {
        let epoch_before = crate::license::state_epoch();
        let state = match resolve_startup_state().await {
            Ok(state) => state,
            Err(err) => LicenseState::Blocked {
                reason: err.to_string(),
            },
        };
        if !is_startup_initialized() && crate::license::state_epoch() == epoch_before {
            set_state(state);
        }
    }
    crate::license::get_state()
}

pub async fn startup_check() {
    let _ = ensure_startup_checked().await;
}

pub fn spawn_weekly_checker() {
    WEEKLY_CHECKER.call_once(|| {
        std::thread::spawn(|| loop {
            let sleep_secs = std::cmp::min(
                crate::license::configured_check_interval_seconds(),
                MAX_LOCAL_EXPIRY_POLL_SECONDS,
            )
            .max(1);
            std::thread::sleep(Duration::from_secs(sleep_secs));
            let _ = tauri::async_runtime::block_on(periodic_license_tick());
        });
    });
}

/// Hourly local expiry & periodic online verification tick (`MED-03`):
/// Evaluates local expiry (`trial_end`, `lease_exp`, `license_exp`) every hour without
/// hammering `/verify`, and triggers online `recheck_cached_license()` only when `now_ts >= next_verify_due_at`
/// or `lease_exp` has expired.
pub async fn periodic_license_tick() -> Result<LicenseState, LicenseError> {
    let now_ts = crate::license::now_ts();
    let fp = hardware::fingerprint().map_err(LicenseError::Storage)?;
    if let Some(mut cache) = storage::read_cache()? {
        if cache.license_exp_ts > 0 && now_ts >= cache.license_exp_ts {
            let state = LicenseState::Expired {
                reason: "License đã hết hạn".into(),
            };
            set_state(state.clone());
            return Ok(state);
        }
        return match resolve_cached_state_at(&cache, &fp, now_ts)? {
            CachedStateDecision::Active(state) => {
                let _ = storage::write_last_seen(&mut cache, now_ts);
                set_state(state.clone());
                Ok(state)
            }
            CachedStateDecision::NeedsOnlineVerify => recheck_cached_license().await,
            CachedStateDecision::Blocked(state) => {
                set_state(state.clone());
                Ok(state)
            }
        };
    }

    // Unactivated Desktop installs fail closed as NotActivated until activated via Zalo Early Access or a License Key
    let state = LicenseState::NotActivated;
    set_state(state.clone());
    Ok(state)
}

pub async fn recheck_cached_license() -> Result<LicenseState, LicenseError> {
    let fp = hardware::fingerprint().map_err(LicenseError::Storage)?;
    let Some(mut cache) = storage::read_cache()? else {
        let state = LicenseState::NotActivated;
        set_state(state.clone());
        return Ok(state);
    };

    let legacy_fp = hardware::legacy_fingerprint().ok();
    let previous_lease = match select_migration_previous_lease_with_public_key(
        &cache,
        public_key_b64(),
        &fp,
        legacy_fp.as_deref(),
    ) {
        MigrationLeaseDecision::SameFingerprint => None,
        MigrationLeaseDecision::EligibleLegacyMigration(token) => Some(token),
        MigrationLeaseDecision::ForeignOrInvalidFingerprint(reason) => {
            let _ = storage::clear_cache();
            let state = LicenseState::Blocked { reason };
            set_state(state.clone());
            return Ok(state);
        }
    };

    match api::verify_with_previous_lease(&cache.key, &fp, previous_lease.as_deref()).await {
        Ok(resp) => {
            let claims = verify::verify_lease(&resp.lease, &fp)?;
            if claims.sub != cache.key {
                let state = LicenseState::Blocked {
                    reason: "Chứng chỉ license từ máy chủ không khớp khóa kích hoạt".into(),
                };
                set_state(state.clone());
                return Ok(state);
            }
            let now_ts = crate::license::now_ts();
            let effective_license_exp = claims.lic_exp.unwrap_or(resp.license_expires_at);
            let next_verify_due_at = std::cmp::min(
                now_ts.saturating_add(crate::license::configured_check_interval_seconds() as i64),
                claims.exp,
            );
            let updated = storage::LicenseCache {
                key: cache.key,
                lease: resp.lease,
                fingerprint: fp,
                plan: claims.plan.clone(),
                lease_exp_ts: claims.exp,
                license_exp_ts: effective_license_exp,
                last_verified_at: now_ts,
                server_time_at_verify: resp.server_time,
                local_time_at_verify: now_ts,
                next_verify_due_at,
                last_seen_local_time: now_ts,
            };
            storage::write_cache(&updated)?;
            let state = LicenseState::Active {
                license_key: updated.key,
                plan: claims.plan,
                lease_exp: updated.lease_exp_ts,
                license_exp: updated.license_exp_ts,
                next_verify_due_at: updated.next_verify_due_at,
            };
            set_state(state.clone());
            Ok(state)
        }
        Err(LicenseError::Rejected(reason)) => {
            let _ = storage::clear_cache();
            let state = LicenseState::Blocked {
                reason: format!("License bị từ chối bởi máy chủ: {reason}"),
            };
            set_state(state.clone());
            Ok(state)
        }
        Err(err) if crate::license::configured_fail_closed_on_verify_error() => {
            let state = LicenseState::Blocked {
                reason: err.to_string(),
            };
            set_state(state.clone());
            Ok(state)
        }
        Err(err) => {
            let now_ts = crate::license::now_ts();
            let state = resolve_verify_failure_state(&cache, &fp, &err, now_ts);
            if matches!(state, LicenseState::Active { .. }) {
                let _ = storage::write_last_seen(&mut cache, now_ts);
            }
            set_state(state.clone());
            Ok(state)
        }
    }
}

pub fn resolve_verify_failure_state(
    cache: &storage::LicenseCache,
    expected_fp: &str,
    err: &LicenseError,
    now_ts: i64,
) -> LicenseState {
    resolve_verify_failure_state_with_public_key(cache, public_key_b64(), expected_fp, err, now_ts)
}

pub fn resolve_verify_failure_state_with_public_key(
    cache: &storage::LicenseCache,
    pub_b64: &str,
    expected_fp: &str,
    err: &LicenseError,
    now_ts: i64,
) -> LicenseState {
    if let LicenseError::Rejected(reason) = err {
        return LicenseState::Blocked {
            reason: format!("License bị từ chối bởi máy chủ: {reason}"),
        };
    }

    if (cache.last_seen_local_time > 0
        && now_ts.saturating_add(CLOCK_ROLLBACK_TOLERANCE_SECONDS) < cache.last_seen_local_time)
        || (cache.local_time_at_verify > 0
            && now_ts.saturating_add(CLOCK_ROLLBACK_TOLERANCE_SECONDS) < cache.local_time_at_verify)
    {
        return LicenseState::Blocked {
            reason: "Phát hiện đồng hồ hệ thống bị lùi".into(),
        };
    }

    if cache.license_exp_ts > 0 && now_ts >= cache.license_exp_ts {
        return LicenseState::Expired {
            reason: "License đã hết hạn".into(),
        };
    }

    match verify::verify_lease_with_public_key_at(&cache.lease, pub_b64, expected_fp, now_ts) {
        Ok(claims)
            if claims.sub == cache.key
                && cache.lease_exp_ts == claims.exp
                && cache.plan == claims.plan
                && claims.lic_exp.map_or(true, |le| cache.license_exp_ts == le) =>
        {
            let effective_lic_exp = claims.lic_exp.unwrap_or(cache.license_exp_ts);
            if effective_lic_exp > 0 && now_ts >= effective_lic_exp {
                return LicenseState::Expired {
                    reason: "License đã hết hạn".into(),
                };
            }
            LicenseState::Active {
                license_key: cache.key.clone(),
                plan: claims.plan,
                lease_exp: claims.exp,
                license_exp: effective_lic_exp,
                next_verify_due_at: cache.next_verify_due_at,
            }
        }
        _ => LicenseState::Blocked {
            reason: err.to_string(),
        },
    }
}

async fn resolve_startup_state() -> Result<LicenseState, LicenseError> {
    let fp = hardware::fingerprint().map_err(LicenseError::Storage)?;
    if let Some(mut cache) = storage::read_cache()? {
        return match resolve_cached_state_at(&cache, &fp, crate::license::now_ts())? {
            CachedStateDecision::Active(state) => {
                storage::write_last_seen(&mut cache, crate::license::now_ts())?;
                Ok(state)
            }
            CachedStateDecision::NeedsOnlineVerify => recheck_cached_license().await,
            CachedStateDecision::Blocked(state) => Ok(state),
        };
    }

    // Desktop requires explicit Zalo Early Access or commercial License Key activation (no anonymous offline trial)
    Ok(LicenseState::NotActivated)
}

pub fn resolve_cached_state_at(
    cache: &storage::LicenseCache,
    expected_fp: &str,
    now_ts: i64,
) -> Result<CachedStateDecision, LicenseError> {
    resolve_cached_state_with_public_key_at(cache, public_key_b64(), expected_fp, now_ts)
}

pub fn resolve_cached_state_with_public_key_at(
    cache: &storage::LicenseCache,
    pub_b64: &str,
    expected_fp: &str,
    now_ts: i64,
) -> Result<CachedStateDecision, LicenseError> {
    if cache.last_seen_local_time > 0
        && now_ts.saturating_add(CLOCK_ROLLBACK_TOLERANCE_SECONDS) < cache.last_seen_local_time
    {
        return Ok(CachedStateDecision::Blocked(LicenseState::Blocked {
            reason: "Phát hiện đồng hồ hệ thống bị lùi".into(),
        }));
    }

    if cache.next_verify_due_at <= 0
        || cache.server_time_at_verify <= 0
        || cache.local_time_at_verify <= 0
    {
        return Ok(CachedStateDecision::NeedsOnlineVerify);
    }

    // Smooth upgrade path for pre-MachineGuid 4-field fingerprint caches:
    // ONLY if cache.fingerprint matches local legacy_fingerprint() AND carries a genuine
    // server-signed Ed25519 JWT for that legacy fingerprint.
    if cache.fingerprint != expected_fp {
        let legacy_fp = hardware::legacy_fingerprint().ok();
        return match select_migration_previous_lease_with_public_key(
            cache,
            pub_b64,
            expected_fp,
            legacy_fp.as_deref(),
        ) {
            MigrationLeaseDecision::EligibleLegacyMigration(_) => {
                Ok(CachedStateDecision::NeedsOnlineVerify)
            }
            MigrationLeaseDecision::SameFingerprint => Ok(CachedStateDecision::NeedsOnlineVerify),
            MigrationLeaseDecision::ForeignOrInvalidFingerprint(reason) => {
                Ok(CachedStateDecision::Blocked(LicenseState::Blocked {
                    reason,
                }))
            }
        };
    }

    let claims = match verify::verify_lease_with_public_key_at(
        &cache.lease,
        pub_b64,
        expected_fp,
        now_ts,
    ) {
        Ok(claims) => claims,
        Err(verify::LicenseVerifyError::Expired) => {
            return Ok(CachedStateDecision::NeedsOnlineVerify)
        }
        Err(err) => {
            return Ok(CachedStateDecision::Blocked(LicenseState::Blocked {
                reason: err.to_string(),
            }))
        }
    };

    if cache.key != claims.sub
        || cache.fingerprint != expected_fp
        || cache.lease_exp_ts != claims.exp
        || cache.plan != claims.plan
        || claims
            .lic_exp
            .map_or(false, |signed_lic_exp| cache.license_exp_ts != signed_lic_exp)
    {
        return Ok(CachedStateDecision::Blocked(LicenseState::Blocked {
            reason: "Cache license không khớp chữ ký".into(),
        }));
    }

    let effective_lic_exp = claims.lic_exp.unwrap_or(cache.license_exp_ts);
    if effective_lic_exp > 0 && now_ts >= effective_lic_exp {
        return Ok(CachedStateDecision::Blocked(LicenseState::Expired {
            reason: "License đã hết hạn".into(),
        }));
    }

    if now_ts >= cache.next_verify_due_at {
        return Ok(CachedStateDecision::NeedsOnlineVerify);
    }

    Ok(CachedStateDecision::Active(LicenseState::Active {
        license_key: cache.key.clone(),
        plan: claims.plan,
        lease_exp: claims.exp,
        license_exp: effective_lic_exp,
        next_verify_due_at: cache.next_verify_due_at,
    }))
}

pub fn evaluate_trial_state_at(now_ts: i64) -> Result<LicenseState, LicenseError> {
    trial_state(now_ts)
}

fn trial_state(now_ts: i64) -> Result<LicenseState, LicenseError> {
    let mut trial = match storage::read_or_create_trial(now_ts) {
        Ok(t) => t,
        Err(LicenseError::TrialResetBlocked(_)) => return Ok(LicenseState::NotActivated),
        Err(err) => {
            return Ok(LicenseState::Blocked {
                reason: format!("Dữ liệu dùng thử không hợp lệ: {err}"),
            })
        }
    };

    if trial.started_at <= 0
        || trial.started_at > now_ts.saturating_add(MAX_FUTURE_TRIAL_SKEW_SECONDS)
    {
        return Ok(LicenseState::Blocked {
            reason:
                "Phát hiện thời gian bắt đầu dùng thử không hợp lệ (đồng hồ hệ thống bị sai lệch)"
                    .into(),
        });
    }

    if trial.last_seen_local_time > 0
        && now_ts.saturating_add(CLOCK_ROLLBACK_TOLERANCE_SECONDS) < trial.last_seen_local_time
    {
        return Ok(LicenseState::Blocked {
            reason: "Phát hiện đồng hồ hệ thống bị lùi trong thời gian dùng thử".into(),
        });
    }

    let _ = storage::write_trial_last_seen(&mut trial, now_ts);

    let trial_end = trial.started_at.saturating_add(TRIAL_DAYS * 86_400);
    if now_ts >= trial_end {
        return Ok(LicenseState::NotActivated);
    }
    let seconds_left = trial_end.saturating_sub(now_ts);
    let days_left = (seconds_left.saturating_add(86_399)) / 86_400;
    Ok(LicenseState::Trial {
        started_at: trial.started_at,
        trial_end,
        days_left,
    })
}
