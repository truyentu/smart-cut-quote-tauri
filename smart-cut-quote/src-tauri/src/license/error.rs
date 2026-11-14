use std::fmt;

#[derive(Debug)]
pub enum LicenseError {
    Storage(String),
    Network(String),
    Response(String),
    InvalidLease(String),
}

impl fmt::Display for LicenseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            LicenseError::Storage(msg) => write!(f, "storage error: {msg}"),
            LicenseError::Network(msg) => write!(f, "network error: {msg}"),
            LicenseError::Response(msg) => write!(f, "invalid server response: {msg}"),
            LicenseError::InvalidLease(msg) => write!(f, "invalid lease: {msg}"),
        }
    }
}

impl std::error::Error for LicenseError {}

impl From<crate::license::verify::LicenseVerifyError> for LicenseError {
    fn from(value: crate::license::verify::LicenseVerifyError) -> Self {
        LicenseError::InvalidLease(value.to_string())
    }
}
