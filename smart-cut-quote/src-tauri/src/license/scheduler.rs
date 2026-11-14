use crate::license::{api, hardware, set_state, storage, verify, LicenseState, TRIAL_DAYS};
use std::{sync::Once, time::Duration};

static WEEKLY_CHECKER: Once = Once::new();
const CLOCK_ROLLBACK_TOLERANCE_SECONDS: i64 = 120;

#[derive(Debug, Eq, PartialEq)]
pub enum CachedStateDecision {
    Active(LicenseState),
    NeedsOnlineVerify,
    Blocked(LicenseState),
}

pub async fn startup_check() {
    let state = match resolve_startup_state().await {
        Ok(state) => state,
        Err(err) => LicenseState::Blocked { reason: err.to_string() },
    };
    set_state(state);
}

pub fn spawn_weekly_checker() {
    WEEKLY_CHECKER.call_once(|| {
        std::thread::spawn(|| loop {
            std::thread::sleep(Duration::from_secs(crate::license::configured_check_interval_seconds()));
            let _ = tauri::async_runtime::block_on(recheck_cached_license());
        });
    });
}

pub async fn recheck_cached_license() -> Result<LicenseState, crate::license::error::LicenseError> {
    let fp = hardware::fingerprint().map_err(crate::license::error::LicenseError::Storage)?;
    let Some(cache) = storage::read_cache()? else {
        let state = trial_state(crate::license::now_ts())?;
        set_state(state.clone());
        return Ok(state);
    };

    match api::verify(&cache.key, &fp).await {
        Ok(resp) => {
            let claims = verify::verify_lease(&resp.lease, &fp)?;
            let now_ts = crate::license::now_ts();
            let next_verify_due_at = std::cmp::min(
                now_ts + crate::license::configured_check_interval_seconds() as i64,
                resp.expires_at,
            );
            let updated = storage::LicenseCache {
                key: cache.key,
                lease: resp.lease,
                fingerprint: fp,
                plan: claims.plan.clone(),
                lease_exp_ts: resp.expires_at,
                license_exp_ts: resp.license_expires_at,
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
        Err(err) if crate::license::configured_fail_closed_on_verify_error() => {
            let state = LicenseState::Blocked { reason: err.to_string() };
            set_state(state.clone());
            Ok(state)
        }
        Err(err) => match verify::verify_lease(&cache.lease, &fp) {
            Ok(claims) => {
                let state = LicenseState::Active {
                    license_key: cache.key,
                    plan: claims.plan,
                    lease_exp: cache.lease_exp_ts,
                    license_exp: cache.license_exp_ts,
                    next_verify_due_at: cache.next_verify_due_at,
                };
                set_state(state.clone());
                Ok(state)
            }
            Err(_) => {
                let state = LicenseState::Blocked { reason: err.to_string() };
                set_state(state.clone());
                Ok(state)
            }
        },
    }
}

async fn resolve_startup_state() -> Result<LicenseState, crate::license::error::LicenseError> {
    let fp = hardware::fingerprint().map_err(crate::license::error::LicenseError::Storage)?;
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

    trial_state(crate::license::now_ts())
}

pub fn resolve_cached_state_at(
    cache: &storage::LicenseCache,
    expected_fp: &str,
    now_ts: i64,
) -> Result<CachedStateDecision, crate::license::error::LicenseError> {
    if cache.last_seen_local_time > 0 && now_ts + CLOCK_ROLLBACK_TOLERANCE_SECONDS < cache.last_seen_local_time {
        return Ok(CachedStateDecision::Blocked(LicenseState::Blocked {
            reason: "Phát hiện đồng hồ hệ thống bị lùi".into(),
        }));
    }

    if cache.next_verify_due_at <= 0 || cache.server_time_at_verify <= 0 || cache.local_time_at_verify <= 0 {
        return Ok(CachedStateDecision::NeedsOnlineVerify);
    }

    let claims = match verify::verify_lease_at(&cache.lease, expected_fp, now_ts) {
        Ok(claims) => claims,
        Err(verify::LicenseVerifyError::Expired) => return Ok(CachedStateDecision::NeedsOnlineVerify),
        Err(err) => {
            return Ok(CachedStateDecision::Blocked(LicenseState::Blocked {
                reason: err.to_string(),
            }))
        }
    };

    if cache.fingerprint != expected_fp || cache.lease_exp_ts != claims.exp || cache.plan != claims.plan {
        return Ok(CachedStateDecision::Blocked(LicenseState::Blocked {
            reason: "Cache license không khớp chữ ký".into(),
        }));
    }

    if now_ts >= cache.next_verify_due_at {
        return Ok(CachedStateDecision::NeedsOnlineVerify);
    }

    Ok(CachedStateDecision::Active(LicenseState::Active {
        license_key: cache.key.clone(),
        plan: claims.plan,
        lease_exp: cache.lease_exp_ts,
        license_exp: cache.license_exp_ts,
        next_verify_due_at: cache.next_verify_due_at,
    }))
}

fn trial_state(now_ts: i64) -> Result<LicenseState, crate::license::error::LicenseError> {
    let trial = storage::read_or_create_trial(now_ts)?;
    let trial_end = trial.started_at + TRIAL_DAYS * 86_400;
    if now_ts >= trial_end {
        return Ok(LicenseState::NotActivated);
    }
    let seconds_left = trial_end - now_ts;
    let days_left = (seconds_left + 86_399) / 86_400;
    Ok(LicenseState::Trial { started_at: trial.started_at, trial_end, days_left })
}
