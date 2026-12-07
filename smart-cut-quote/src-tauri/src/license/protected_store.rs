use crate::license::error::LicenseError;

#[cfg(windows)]
mod imp {
    use super::LicenseError;
    use std::ptr;
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    fn blob_from_bytes(bytes: &[u8]) -> CRYPT_INTEGER_BLOB {
        CRYPT_INTEGER_BLOB {
            cbData: bytes.len() as u32,
            pbData: bytes.as_ptr() as *mut u8,
        }
    }

    pub fn protect(bytes: &[u8]) -> Result<Vec<u8>, LicenseError> {
        let entropy_vec = crate::license::hardware::dpapi_entropy();
        let mut input = blob_from_bytes(bytes);
        let mut entropy = blob_from_bytes(&entropy_vec);
        let mut output = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptProtectData(
                &mut input,
                ptr::null(),
                &mut entropy,
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 {
            return Err(LicenseError::Storage("DPAPI protect failed".into()));
        }

        let protected =
            unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
        unsafe {
            LocalFree(output.pbData as _);
        }
        Ok(protected)
    }

    fn unprotect_inner(bytes: &[u8], entropy_opt: Option<&[u8]>) -> Result<Vec<u8>, LicenseError> {
        let mut input = blob_from_bytes(bytes);
        let mut entropy_blob;
        let entropy_ptr = match entropy_opt {
            Some(ent) => {
                entropy_blob = blob_from_bytes(ent);
                &mut entropy_blob as *mut CRYPT_INTEGER_BLOB
            }
            None => ptr::null_mut(),
        };
        let mut output = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptUnprotectData(
                &mut input,
                ptr::null_mut(),
                entropy_ptr,
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 {
            return Err(LicenseError::Storage("DPAPI unprotect failed".into()));
        }

        let plain =
            unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
        unsafe {
            LocalFree(output.pbData as _);
        }
        Ok(plain)
    }

    pub fn unprotect(bytes: &[u8]) -> Result<Vec<u8>, LicenseError> {
        let entropy_vec = crate::license::hardware::dpapi_entropy();
        unprotect_inner(bytes, Some(&entropy_vec))
    }

    pub fn unprotect_legacy_null_entropy(bytes: &[u8]) -> Result<Vec<u8>, LicenseError> {
        unprotect_inner(bytes, None)
    }
}

#[cfg(not(windows))]
mod imp {
    use super::LicenseError;

    pub fn protect(_bytes: &[u8]) -> Result<Vec<u8>, LicenseError> {
        Err(LicenseError::Storage(
            "protected license store is only implemented on Windows".into(),
        ))
    }

    pub fn unprotect(_bytes: &[u8]) -> Result<Vec<u8>, LicenseError> {
        Err(LicenseError::Storage(
            "protected license store is only implemented on Windows".into(),
        ))
    }

    pub fn unprotect_legacy_null_entropy(_bytes: &[u8]) -> Result<Vec<u8>, LicenseError> {
        Err(LicenseError::Storage(
            "protected license store is only implemented on Windows".into(),
        ))
    }
}

pub fn protect(bytes: &[u8]) -> Result<Vec<u8>, LicenseError> {
    imp::protect(bytes)
}

pub fn unprotect(bytes: &[u8]) -> Result<Vec<u8>, LicenseError> {
    imp::unprotect(bytes)
}

/// Used ONLY by `storage::read_cache` for one-time migration of pre-v2 `license_cache.bin`
/// files, gated on cryptographic Ed25519 signature verification of the inner server JWT.
/// Never used for unsigned `trial.bin`.
pub fn unprotect_legacy_null_entropy(bytes: &[u8]) -> Result<Vec<u8>, LicenseError> {
    imp::unprotect_legacy_null_entropy(bytes)
}
