use crate::license::{get_state, now_ts, scheduler, set_state, storage, LicenseState};

/// Synchronously enforce real-time expiry (`now_ts` vs `lease_exp`, `license_exp`, `trial_end`)
/// against the current in-memory `LicenseState`, transitioning expired states immediately.
pub fn require_active_license_at(now_ts: i64) -> Result<(), String> {
    match get_state() {
        LicenseState::Active {
            lease_exp,
            license_exp,
            ..
        } => {
            if license_exp > 0 && now_ts >= license_exp {
                let reason = "License đã hết hạn".to_string();
                set_state(LicenseState::Expired {
                    reason: reason.clone(),
                });
                return Err(format!("License hết hạn: {reason}"));
            }
            if now_ts >= lease_exp {
                let reason =
                    "Chứng chỉ phiên (lease) đã hết hạn, cần xác thực lại trực tuyến".to_string();
                set_state(LicenseState::Expired {
                    reason: reason.clone(),
                });
                return Err(format!("License hết hạn: {reason}"));
            }
            Ok(())
        }
        LicenseState::Trial { trial_end, .. } => {
            if now_ts >= trial_end {
                set_state(LicenseState::NotActivated);
                return Err("Thời gian dùng thử đã hết hạn, vui lòng kích hoạt license".into());
            }
            Ok(())
        }
        LicenseState::Blocked { reason } => Err(format!("License bị khóa: {reason}")),
        LicenseState::Expired { reason } => Err(format!("License hết hạn: {reason}")),
        LicenseState::NotActivated => Err("Chưa kích hoạt license".into()),
    }
}

pub fn require_active_license() -> Result<(), String> {
    require_active_license_at(now_ts())
}

/// Async guard for protected Tauri IPC commands (`read_dxf_file`, `write_dxf_file`,
/// `read_image_bytes`, `run_nesting_integrated`, `convert_dwg_to_dxf`, `cad_part::*`):
/// 1. Synchronizes with `scheduler::ensure_startup_checked()` so early IPC calls cannot
///    race ahead of `startup_check()`.
/// 2. If a valid subscription's short-lived `lease_exp` just rolled over on a 24/7 machine,
///    attempts an online `recheck_cached_license()` renewal once before failing closed.
/// 3. Enforces real-time `now_ts()` bounds on `lease_exp`, `license_exp`, and `trial_end`.
pub async fn ensure_active_license() -> Result<(), String> {
    let state = scheduler::ensure_startup_checked().await;
    let current_now = now_ts();

    if let LicenseState::Active {
        lease_exp,
        license_exp,
        ..
    } = state
    {
        if current_now >= lease_exp
            && (license_exp <= 0 || current_now < license_exp)
            && storage::read_cache().ok().flatten().is_some()
        {
            let _ = scheduler::recheck_cached_license().await;
        }
    }

    require_active_license_at(now_ts())
}
