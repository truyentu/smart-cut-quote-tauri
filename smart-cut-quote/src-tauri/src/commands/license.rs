use crate::license::{self, api, hardware, scheduler, storage, verify, LicenseConfig, LicenseState};

#[tauri::command]
pub async fn license_state() -> LicenseState {
    let _ = license::guard::ensure_active_license().await;
    license::get_state()
}

#[tauri::command]
pub fn license_config() -> LicenseConfig {
    license::config()
}

#[tauri::command]
pub async fn license_activate(key: String) -> Result<LicenseState, String> {
    let normalized_key = key.trim().to_uppercase();
    if normalized_key.is_empty() {
        return Err("missing license key".into());
    }

    let fp = hardware::fingerprint().map_err(|e| e.to_string())?;
    let host = hardware::hostname();
    let resp = api::activate(&normalized_key, &fp, std::env::consts::OS, &host)
        .await
        .map_err(|e| e.to_string())?;
    let claims = verify::verify_lease(&resp.lease, &fp).map_err(|e| e.to_string())?;
    if claims.sub != normalized_key {
        return Err("lease key mismatch".into());
    }
    let now_ts = license::now_ts();
    let effective_license_exp = claims.lic_exp.unwrap_or(resp.license_expires_at);
    let next_verify_due_at = std::cmp::min(
        now_ts.saturating_add(license::configured_check_interval_seconds() as i64),
        claims.exp,
    );

    let cache = storage::LicenseCache {
        key: normalized_key.clone(),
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
    storage::write_cache(&cache).map_err(|e| e.to_string())?;

    let state = LicenseState::Active {
        license_key: normalized_key,
        plan: claims.plan,
        lease_exp: claims.exp,
        license_exp: effective_license_exp,
        next_verify_due_at,
    };
    license::set_state(state.clone());
    scheduler::mark_startup_checked().await;
    Ok(state)
}

#[tauri::command]
pub async fn license_recheck() -> Result<LicenseState, String> {
    let state = scheduler::recheck_cached_license()
        .await
        .map_err(|e| e.to_string())?;
    scheduler::mark_startup_checked().await;
    Ok(state)
}

#[tauri::command]
pub async fn license_deactivate() -> Result<LicenseState, String> {
    if let Ok(Some(cache)) = storage::read_cache() {
        let current_fp = hardware::fingerprint().ok();
        let legacy_fp = hardware::legacy_fingerprint().ok();
        let matches_local = current_fp.as_deref() == Some(cache.fingerprint.as_str())
            || legacy_fp.as_deref() == Some(cache.fingerprint.as_str());
        if matches_local && !cache.lease.trim().is_empty() {
            // Best-effort server slot release (`POST /deactivate`); even if offline,
            // local cache is still cleared so user can deactivate locally.
            let _ = api::deactivate(&cache.key, &cache.fingerprint, &cache.lease).await;
        }
    }
    storage::clear_cache().map_err(|e| e.to_string())?;
    let state = LicenseState::NotActivated;
    license::set_state(state.clone());
    scheduler::mark_startup_checked().await;
    Ok(state)
}
