use crate::license::{self, api, hardware, scheduler, storage, verify, LicenseConfig, LicenseState};

#[tauri::command]
pub fn license_state() -> LicenseState {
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
    let now_ts = license::now_ts();
    let next_verify_due_at = std::cmp::min(
        now_ts + license::configured_check_interval_seconds() as i64,
        resp.expires_at,
    );

    let cache = storage::LicenseCache {
        key: normalized_key.clone(),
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
    storage::write_cache(&cache).map_err(|e| e.to_string())?;

    let state = LicenseState::Active {
        license_key: normalized_key,
        plan: claims.plan,
        lease_exp: resp.expires_at,
        license_exp: resp.license_expires_at,
        next_verify_due_at,
    };
    license::set_state(state.clone());
    Ok(state)
}

#[tauri::command]
pub async fn license_recheck() -> Result<LicenseState, String> {
    scheduler::recheck_cached_license().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn license_deactivate() -> Result<LicenseState, String> {
    storage::clear_cache().map_err(|e| e.to_string())?;
    let state = LicenseState::NotActivated;
    license::set_state(state.clone());
    Ok(state)
}
