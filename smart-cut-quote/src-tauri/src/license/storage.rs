use crate::license::error::LicenseError;
use serde::{Deserialize, Serialize};
use std::{fs, path::PathBuf};

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct LicenseCache {
    pub key: String,
    pub lease: String,
    pub fingerprint: String,
    pub plan: String,
    pub lease_exp_ts: i64,
    pub license_exp_ts: i64,
    pub last_verified_at: i64,
    #[serde(default)]
    pub server_time_at_verify: i64,
    #[serde(default)]
    pub local_time_at_verify: i64,
    #[serde(default)]
    pub next_verify_due_at: i64,
    #[serde(default)]
    pub last_seen_local_time: i64,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct TrialCache {
    pub started_at: i64,
    pub fingerprint: String,
    #[serde(default)]
    pub last_seen_local_time: i64,
}

#[cfg(windows)]
const TRIAL_ANCHOR_SUBKEY: &str = r"Software\T2NGroup\SmartCutQuote\License";
#[cfg(windows)]
const TRIAL_ANCHOR_VALUE: &str = "TrialAnchor";

fn storage_dir() -> Result<PathBuf, LicenseError> {
    #[cfg(any(test, debug_assertions))]
    if let Ok(dir) = std::env::var("SCQ_LICENSE_DIR") {
        return Ok(PathBuf::from(dir));
    }
    let base = dirs::data_local_dir()
        .ok_or_else(|| LicenseError::Storage("cannot locate local data dir".into()))?;
    Ok(base.join("SmartCutQuote").join("license"))
}

fn ensure_dir() -> Result<PathBuf, LicenseError> {
    let dir = storage_dir()?;
    fs::create_dir_all(&dir).map_err(|e| LicenseError::Storage(e.to_string()))?;
    Ok(dir)
}

fn cache_path() -> Result<PathBuf, LicenseError> {
    if using_test_storage() {
        return Ok(ensure_dir()?.join("license_cache.json"));
    }
    Ok(ensure_dir()?.join("license_cache.bin"))
}

fn trial_path() -> Result<PathBuf, LicenseError> {
    if using_test_storage() {
        return Ok(ensure_dir()?.join("trial.json"));
    }
    Ok(ensure_dir()?.join("trial.bin"))
}

#[cfg(windows)]
fn to_wide(s: &str) -> Vec<u16> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn write_hkcu_binary_anchor(subkey: &str, value_name: &str, data: &[u8]) -> Result<(), LicenseError> {
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_BINARY};

    let subkey_w = to_wide(subkey);
    let val_w = to_wide(value_name);
    let status = unsafe {
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            subkey_w.as_ptr(),
            val_w.as_ptr(),
            REG_BINARY,
            data.as_ptr() as *const core::ffi::c_void,
            data.len() as u32,
        )
    };
    if status != ERROR_SUCCESS {
        return Err(LicenseError::Storage(format!(
            "HKCU TrialAnchor write failed ({status})"
        )));
    }
    Ok(())
}

#[cfg(windows)]
fn read_hkcu_binary_anchor(subkey: &str, value_name: &str) -> Option<Vec<u8>> {
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{
        RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_BINARY,
    };

    let subkey_w = to_wide(subkey);
    let val_w = to_wide(value_name);
    let mut byte_len: u32 = 0;
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            subkey_w.as_ptr(),
            val_w.as_ptr(),
            RRF_RT_REG_BINARY,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &mut byte_len,
        )
    };
    if status != ERROR_SUCCESS || byte_len == 0 || byte_len > 16 * 1024 {
        return None;
    }

    let mut buf = vec![0u8; byte_len as usize];
    let status2 = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            subkey_w.as_ptr(),
            val_w.as_ptr(),
            RRF_RT_REG_BINARY,
            std::ptr::null_mut(),
            buf.as_mut_ptr() as *mut core::ffi::c_void,
            &mut byte_len,
        )
    };
    if status2 != ERROR_SUCCESS {
        return None;
    }
    buf.truncate(byte_len as usize);
    Some(buf)
}

fn has_existing_trial_anchor() -> Result<bool, LicenseError> {
    if using_test_storage() {
        return Ok(ensure_dir()?.join(".trial_anchor").exists());
    }
    #[cfg(windows)]
    {
        Ok(read_hkcu_binary_anchor(TRIAL_ANCHOR_SUBKEY, TRIAL_ANCHOR_VALUE).is_some())
    }
    #[cfg(not(windows))]
    {
        Ok(ensure_dir()?.join(".trial_anchor").exists())
    }
}

fn persist_trial_anchor(protected_or_raw: &[u8]) -> Result<(), LicenseError> {
    if using_test_storage() {
        let anchor_path = ensure_dir()?.join(".trial_anchor");
        return fs::write(anchor_path, protected_or_raw)
            .map_err(|e| LicenseError::Storage(e.to_string()));
    }
    #[cfg(windows)]
    {
        write_hkcu_binary_anchor(TRIAL_ANCHOR_SUBKEY, TRIAL_ANCHOR_VALUE, protected_or_raw)
    }
    #[cfg(not(windows))]
    {
        let anchor_path = ensure_dir()?.join(".trial_anchor");
        fs::write(anchor_path, protected_or_raw).map_err(|e| LicenseError::Storage(e.to_string()))
    }
}

pub fn read_cache() -> Result<Option<LicenseCache>, LicenseError> {
    read_cache_with_public_key(crate::license::public_key_b64())
}

pub fn read_cache_with_public_key(pub_b64: &str) -> Result<Option<LicenseCache>, LicenseError> {
    let path = cache_path()?;
    if !path.exists() {
        return Ok(None);
    }
    if using_test_storage() {
        let bytes = fs::read(&path).map_err(|e| LicenseError::Storage(e.to_string()))?;
        let raw = String::from_utf8(bytes).map_err(|e| LicenseError::Storage(e.to_string()))?;
        return serde_json::from_str(&raw)
            .map(Some)
            .map_err(|e| LicenseError::Storage(e.to_string()));
    }
    read_dpapi_cache_file_with_public_key(&path, pub_b64)
}

pub fn read_dpapi_cache_file_with_public_key(
    path: &std::path::Path,
    pub_b64: &str,
) -> Result<Option<LicenseCache>, LicenseError> {
    if !path.exists() {
        return Ok(None);
    }
    let bytes = fs::read(path).map_err(|e| LicenseError::Storage(e.to_string()))?;

    match crate::license::protected_store::unprotect(&bytes) {
        Ok(plain) => {
            let raw = String::from_utf8(plain).map_err(|e| LicenseError::Storage(e.to_string()))?;
            serde_json::from_str(&raw)
                .map(Some)
                .map_err(|e| LicenseError::Storage(e.to_string()))
        }
        Err(primary_err) => {
            // One-time migration for pre-v2 `license_cache.bin` (encrypted with NULL entropy):
            // ONLY accepted if the inner `lease` carries a genuine Ed25519 server signature!
            let legacy_plain = crate::license::protected_store::unprotect_legacy_null_entropy(&bytes)
                .map_err(|_| primary_err.clone())?;
            let raw = String::from_utf8(legacy_plain).map_err(|_| primary_err.clone())?;
            let cache: LicenseCache = serde_json::from_str(&raw).map_err(|_| primary_err.clone())?;
            let claims = crate::license::verify::verify_lease_signature_with_public_key(
                &cache.lease,
                pub_b64,
            )
            .map_err(|_| primary_err)?;
            if claims.sub != cache.key {
                return Err(LicenseError::Storage(
                    "Legacy DPAPI cache failed Ed25519 subject binding".into(),
                ));
            }
            // Immediately re-seal on disk with v2 app+MachineGuid DPAPI entropy
            if let Ok(reprotected_json) = serde_json::to_vec(&cache) {
                if let Ok(reprotected_bytes) = crate::license::protected_store::protect(&reprotected_json) {
                    let _ = fs::write(path, reprotected_bytes);
                }
            }
            Ok(Some(cache))
        }
    }
}

pub fn write_cache(cache: &LicenseCache) -> Result<(), LicenseError> {
    let path = cache_path()?;
    let raw = serde_json::to_vec(cache).map_err(|e| LicenseError::Storage(e.to_string()))?;
    let bytes = if using_test_storage() {
        raw
    } else {
        crate::license::protected_store::protect(&raw)?
    };
    fs::write(path, bytes).map_err(|e| LicenseError::Storage(e.to_string()))
}

pub fn write_last_seen(cache: &mut LicenseCache, now_ts: i64) -> Result<(), LicenseError> {
    if now_ts > cache.last_seen_local_time {
        cache.last_seen_local_time = now_ts;
        write_cache(cache)?;
    }
    Ok(())
}

pub fn clear_cache() -> Result<(), LicenseError> {
    let path = cache_path()?;
    if path.exists() {
        fs::remove_file(path).map_err(|e| LicenseError::Storage(e.to_string()))?;
    }
    Ok(())
}

pub fn debug_cache_path() -> Result<PathBuf, LicenseError> {
    cache_path()
}

fn using_test_storage() -> bool {
    #[cfg(any(test, debug_assertions))]
    {
        std::env::var("SCQ_LICENSE_DIR").is_ok()
    }
    #[cfg(not(any(test, debug_assertions)))]
    {
        false
    }
}

fn write_trial_record(trial: &TrialCache) -> Result<(), LicenseError> {
    let path = trial_path()?;
    let raw = serde_json::to_vec(trial).map_err(|e| LicenseError::Storage(e.to_string()))?;
    let bytes = if using_test_storage() {
        raw
    } else {
        crate::license::protected_store::protect(&raw)?
    };
    fs::write(&path, &bytes).map_err(|e| LicenseError::Storage(e.to_string()))?;
    let _ = persist_trial_anchor(&bytes);
    Ok(())
}

pub fn write_trial_last_seen(trial: &mut TrialCache, now_ts: i64) -> Result<(), LicenseError> {
    if now_ts > trial.last_seen_local_time {
        trial.last_seen_local_time = now_ts;
        write_trial_record(trial)?;
    }
    Ok(())
}

pub fn read_or_create_trial(now_ts: i64) -> Result<TrialCache, LicenseError> {
    let path = trial_path()?;
    let current_fp =
        crate::license::hardware::fingerprint().map_err(LicenseError::Storage)?;

    if path.exists() {
        let bytes = fs::read(&path).map_err(|e| LicenseError::Storage(e.to_string()))?;
        let raw = if using_test_storage() {
            String::from_utf8(bytes.clone()).map_err(|e| LicenseError::Storage(e.to_string()))?
        } else {
            let plain = crate::license::protected_store::unprotect(&bytes)?;
            String::from_utf8(plain).map_err(|e| LicenseError::Storage(e.to_string()))?
        };
        let trial: TrialCache =
            serde_json::from_str(&raw).map_err(|e| LicenseError::Storage(e.to_string()))?;
        if trial.fingerprint.trim().is_empty() || trial.fingerprint != current_fp {
            return Err(LicenseError::Storage(
                "Trial record fingerprint mismatch".into(),
            ));
        }
        // Ensure HKCU / secondary anchor is synced for existing valid trial installations
        let _ = persist_trial_anchor(&bytes);
        return Ok(trial);
    }

    // Legacy plaintext `trial.json` migration is permanently removed (HIGH-06 #2).
    // Furthermore, if `trial.bin` is missing while the HKCU TrialAnchor already exists,
    // refuse to mint a fresh 30-day trial (HIGH-06 #1).
    if has_existing_trial_anchor()? {
        return Err(LicenseError::TrialResetBlocked(
            "Trial file was deleted after trial anchor was established".into(),
        ));
    }

    let trial = TrialCache {
        started_at: now_ts,
        fingerprint: current_fp,
        last_seen_local_time: now_ts,
    };
    write_trial_record(&trial)?;
    Ok(trial)
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use windows_sys::Win32::System::Registry::{RegDeleteTreeW, HKEY_CURRENT_USER};

    #[test]
    fn hkcu_registry_trial_anchor_roundtrips_and_cleans_up() {
        let test_subkey = format!(
            r"Software\T2NGroup\SmartCutQuote\TestAnchor_{}",
            uuid::Uuid::new_v4()
        );
        assert!(read_hkcu_binary_anchor(&test_subkey, "TrialAnchor").is_none());

        let encrypted = crate::license::protected_store::protect(b"anchor-test").unwrap();
        write_hkcu_binary_anchor(&test_subkey, "TrialAnchor", &encrypted).unwrap();

        let loaded = read_hkcu_binary_anchor(&test_subkey, "TrialAnchor")
            .expect("expected HKCU binary anchor to exist");
        assert_eq!(
            crate::license::protected_store::unprotect(&loaded).unwrap(),
            b"anchor-test"
        );

        let subkey_w = to_wide(&test_subkey);
        unsafe {
            let _ = RegDeleteTreeW(HKEY_CURRENT_USER, subkey_w.as_ptr());
        }
        assert!(read_hkcu_binary_anchor(&test_subkey, "TrialAnchor").is_none());
    }
}
