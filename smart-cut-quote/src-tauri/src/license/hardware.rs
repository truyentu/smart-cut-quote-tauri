use sha2::{Digest, Sha256};

#[cfg(windows)]
fn read_windows_machine_guid() -> Option<String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{
        RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ, RRF_SUBKEY_WOW6464KEY,
    };

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    let subkey = to_wide(r"SOFTWARE\Microsoft\Cryptography");
    let value_name = to_wide("MachineGuid");
    let flags = RRF_RT_REG_SZ | RRF_SUBKEY_WOW6464KEY;

    let mut byte_len: u32 = 0;
    let status = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            subkey.as_ptr(),
            value_name.as_ptr(),
            flags,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &mut byte_len,
        )
    };
    if status != ERROR_SUCCESS || byte_len == 0 || byte_len > 1024 {
        return None;
    }

    let mut buf = vec![0u16; (byte_len as usize + 1) / 2];
    let status2 = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            subkey.as_ptr(),
            value_name.as_ptr(),
            flags,
            std::ptr::null_mut(),
            buf.as_mut_ptr() as *mut core::ffi::c_void,
            &mut byte_len,
        )
    };
    if status2 != ERROR_SUCCESS {
        return None;
    }

    let nul_pos = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    let guid = String::from_utf16_lossy(&buf[..nul_pos]).trim().to_string();
    if guid.is_empty() {
        None
    } else {
        Some(guid)
    }
}

#[cfg(not(windows))]
fn read_windows_machine_guid() -> Option<String> {
    None
}

pub fn fingerprint() -> Result<String, String> {
    let hostname = whoami::fallible::hostname().unwrap_or_else(|_| "unknown-host".to_string());
    let username = whoami::username();
    let machine_guid = read_windows_machine_guid().unwrap_or_else(|| "no-machine-guid".to_string());
    let input = format!(
        "{}|{}|{}|{}|{}",
        std::env::consts::OS,
        std::env::consts::ARCH,
        machine_guid,
        hostname,
        username
    );
    let digest = Sha256::digest(input.as_bytes());
    Ok(format!("scq-{:x}", digest))
}

/// Legacy 4-field fingerprint prior to Windows MachineGuid binding.
/// Used ONLY to detect a signed legacy local cache so the client can present its
/// Ed25519-signed `previous_lease` to `/verify` for one-time server slot migration.
pub fn legacy_fingerprint() -> Result<String, String> {
    let hostname = whoami::fallible::hostname().unwrap_or_else(|_| "unknown-host".to_string());
    let username = whoami::username();
    let input = format!(
        "{}|{}|{}|{}",
        std::env::consts::OS,
        std::env::consts::ARCH,
        hostname,
        username
    );
    let digest = Sha256::digest(input.as_bytes());
    Ok(format!("scq-{:x}", digest))
}

/// Application + machine specific DPAPI optional entropy (`pOptionalEntropy`) so generic
/// CurrentUser DPAPI dumpers with NULL entropy cannot decrypt or forge `trial.bin` / `license_cache.bin`.
pub fn dpapi_entropy() -> Vec<u8> {
    let machine_guid = read_windows_machine_guid().unwrap_or_else(|| "no-machine-guid".to_string());
    let mut hasher = Sha256::new();
    hasher.update(b"SmartCutQuote::DPAPI::Entropy::v2::");
    hasher.update(machine_guid.as_bytes());
    hasher.finalize().to_vec()
}

pub fn hostname() -> String {
    whoami::fallible::hostname().unwrap_or_else(|_| "unknown-host".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fingerprint_is_stable_and_prefixed() {
        let fp1 = fingerprint().unwrap();
        let fp2 = fingerprint().unwrap();
        assert_eq!(fp1, fp2);
        assert!(fp1.starts_with("scq-"));
        assert_eq!(fp1.len(), 4 + 64);
        assert_ne!(fp1, legacy_fingerprint().unwrap());
        assert_eq!(dpapi_entropy().len(), 32);
    }

    #[cfg(windows)]
    #[test]
    fn windows_machine_guid_is_readable() {
        let guid = read_windows_machine_guid();
        assert!(guid.is_some(), "expected HKLM MachineGuid to be readable on Windows");
    }
}
