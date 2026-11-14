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
        let mut input = blob_from_bytes(bytes);
        let mut output = CRYPT_INTEGER_BLOB { cbData: 0, pbData: ptr::null_mut() };
        let ok = unsafe {
            CryptProtectData(
                &mut input,
                ptr::null(),
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 {
            return Err(LicenseError::Storage("DPAPI protect failed".into()));
        }

        let protected = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
        unsafe {
            LocalFree(output.pbData as _);
        }
        Ok(protected)
    }

    pub fn unprotect(bytes: &[u8]) -> Result<Vec<u8>, LicenseError> {
        let mut input = blob_from_bytes(bytes);
        let mut output = CRYPT_INTEGER_BLOB { cbData: 0, pbData: ptr::null_mut() };
        let ok = unsafe {
            CryptUnprotectData(
                &mut input,
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 {
            return Err(LicenseError::Storage("DPAPI unprotect failed".into()));
        }

        let plain = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
        unsafe {
            LocalFree(output.pbData as _);
        }
        Ok(plain)
    }
}

#[cfg(not(windows))]
mod imp {
    use super::LicenseError;

    pub fn protect(_bytes: &[u8]) -> Result<Vec<u8>, LicenseError> {
        Err(LicenseError::Storage("protected license store is only implemented on Windows".into()))
    }

    pub fn unprotect(_bytes: &[u8]) -> Result<Vec<u8>, LicenseError> {
        Err(LicenseError::Storage("protected license store is only implemented on Windows".into()))
    }
}

pub fn protect(bytes: &[u8]) -> Result<Vec<u8>, LicenseError> {
    imp::protect(bytes)
}

pub fn unprotect(bytes: &[u8]) -> Result<Vec<u8>, LicenseError> {
    imp::unprotect(bytes)
}
