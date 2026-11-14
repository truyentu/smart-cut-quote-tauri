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
}

fn storage_dir() -> Result<PathBuf, LicenseError> {
    if let Ok(dir) = std::env::var("SCQ_LICENSE_DIR") {
        return Ok(PathBuf::from(dir));
    }
    let base = dirs::data_local_dir().ok_or_else(|| LicenseError::Storage("cannot locate local data dir".into()))?;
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
    Ok(ensure_dir()?.join("trial.json"))
}

pub fn read_cache() -> Result<Option<LicenseCache>, LicenseError> {
    let path = cache_path()?;
    if !path.exists() {
        return Ok(None);
    }
    let bytes = fs::read(path).map_err(|e| LicenseError::Storage(e.to_string()))?;
    let raw = if using_test_storage() {
        String::from_utf8(bytes).map_err(|e| LicenseError::Storage(e.to_string()))?
    } else {
        let plain = crate::license::protected_store::unprotect(&bytes)?;
        String::from_utf8(plain).map_err(|e| LicenseError::Storage(e.to_string()))?
    };
    serde_json::from_str(&raw).map(Some).map_err(|e| LicenseError::Storage(e.to_string()))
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
    std::env::var("SCQ_LICENSE_DIR").is_ok()
}

pub fn read_or_create_trial(now_ts: i64) -> Result<TrialCache, LicenseError> {
    let path = trial_path()?;
    if path.exists() {
        let raw = fs::read_to_string(path).map_err(|e| LicenseError::Storage(e.to_string()))?;
        return serde_json::from_str(&raw).map_err(|e| LicenseError::Storage(e.to_string()));
    }

    let trial = TrialCache { started_at: now_ts };
    let raw = serde_json::to_string_pretty(&trial).map_err(|e| LicenseError::Storage(e.to_string()))?;
    fs::write(path, raw).map_err(|e| LicenseError::Storage(e.to_string()))?;
    Ok(trial)
}
