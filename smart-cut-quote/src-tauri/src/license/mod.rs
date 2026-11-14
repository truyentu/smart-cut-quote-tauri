use serde::{Deserialize, Serialize};
use std::sync::{Mutex, OnceLock};

pub mod api;
pub mod error;
pub mod guard;
pub mod hardware;
pub mod protected_store;
pub mod scheduler;
pub mod storage;
pub mod verify;

pub const TRIAL_DAYS: i64 = 7;
pub const DEFAULT_CHECK_INTERVAL_SECONDS: u64 = 7 * 24 * 60 * 60;
pub const DEFAULT_LICENSE_PUBLIC_KEY: &str = "11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=";

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct LicenseConfig {
    pub check_interval_seconds: u64,
    pub fail_closed_on_verify_error: bool,
    pub server_url: String,
    pub release_channel: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(tag = "state")]
pub enum LicenseState {
    Active {
        license_key: String,
        plan: String,
        lease_exp: i64,
        license_exp: i64,
        next_verify_due_at: i64,
    },
    Trial {
        started_at: i64,
        trial_end: i64,
        days_left: i64,
    },
    NotActivated,
    Expired {
        reason: String,
    },
    Blocked {
        reason: String,
    },
}

static LICENSE_STATE: OnceLock<Mutex<LicenseState>> = OnceLock::new();

fn state_cell() -> &'static Mutex<LicenseState> {
    LICENSE_STATE.get_or_init(|| Mutex::new(LicenseState::NotActivated))
}

pub fn get_state() -> LicenseState {
    state_cell().lock().unwrap().clone()
}

pub fn set_state(next: LicenseState) {
    *state_cell().lock().unwrap() = next;
}

pub fn public_key_b64() -> &'static str {
    option_env!("SMARTCUT_LICENSE_PUBLIC_KEY").unwrap_or(DEFAULT_LICENSE_PUBLIC_KEY)
}

pub fn server_url() -> &'static str {
    option_env!("LICENSE_SERVER_URL").unwrap_or("http://127.0.0.1:8787")
}

pub fn configured_check_interval_seconds() -> u64 {
    option_env!("LICENSE_CHECK_INTERVAL_SECONDS")
        .and_then(|raw| raw.parse::<u64>().ok())
        .filter(|value| *value > 0)
        .unwrap_or(DEFAULT_CHECK_INTERVAL_SECONDS)
}

pub fn configured_fail_closed_on_verify_error() -> bool {
    matches!(
        option_env!("LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR")
            .unwrap_or("false")
            .to_ascii_lowercase()
            .as_str(),
        "1" | "true" | "yes" | "on"
    )
}

pub fn config() -> LicenseConfig {
    LicenseConfig {
        check_interval_seconds: configured_check_interval_seconds(),
        fail_closed_on_verify_error: configured_fail_closed_on_verify_error(),
        server_url: server_url().to_string(),
        release_channel: option_env!("SMARTCUT_RELEASE_CHANNEL").unwrap_or("dev").to_string(),
    }
}

pub fn now_ts() -> i64 {
    chrono::Utc::now().timestamp()
}
