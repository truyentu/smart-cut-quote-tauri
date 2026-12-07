use base64::{engine::general_purpose, Engine as _};
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use serde::{Deserialize, Serialize};
use std::fmt;

const MAX_FUTURE_IAT_SKEW_SECONDS: i64 = 300;

#[derive(Deserialize)]
struct JwtHeader {
    alg: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct LeaseClaims {
    pub sub: String,
    pub fp: String,
    pub iat: i64,
    pub exp: i64,
    pub plan: String,
    #[serde(default)]
    pub lic_exp: Option<i64>,
}

#[derive(Debug, Eq, PartialEq)]
pub enum LicenseVerifyError {
    BadToken,
    BadPublicKey,
    BadSignature,
    InvalidPayload,
    FingerprintMismatch,
    Expired,
}

impl fmt::Display for LicenseVerifyError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            LicenseVerifyError::BadToken => write!(f, "bad token"),
            LicenseVerifyError::BadPublicKey => write!(f, "bad public key"),
            LicenseVerifyError::BadSignature => write!(f, "bad signature"),
            LicenseVerifyError::InvalidPayload => write!(f, "invalid payload"),
            LicenseVerifyError::FingerprintMismatch => write!(f, "fingerprint mismatch"),
            LicenseVerifyError::Expired => write!(f, "expired"),
        }
    }
}

impl std::error::Error for LicenseVerifyError {}

/// Verify Ed25519 signature, `alg == "EdDSA"`, and structural claim sanity (`exp > iat`)
/// without checking fingerprint equality or `exp >= now_ts` (used to validate historical
/// server-signed `previous_lease` tokens during one-time legacy cache/fingerprint migration).
pub fn verify_lease_signature_with_public_key(
    token: &str,
    pub_b64: &str,
) -> Result<LeaseClaims, LicenseVerifyError> {
    let mut parts = token.split('.');
    let header = parts.next().ok_or(LicenseVerifyError::BadToken)?;
    let payload = parts.next().ok_or(LicenseVerifyError::BadToken)?;
    let sig = parts.next().ok_or(LicenseVerifyError::BadToken)?;
    if parts.next().is_some() {
        return Err(LicenseVerifyError::BadToken);
    }

    let header_bytes = base64url_decode(header).map_err(|_| LicenseVerifyError::BadToken)?;
    let parsed_header: JwtHeader =
        serde_json::from_slice(&header_bytes).map_err(|_| LicenseVerifyError::BadToken)?;
    if parsed_header.alg != "EdDSA" {
        return Err(LicenseVerifyError::BadToken);
    }

    if pub_b64.trim().is_empty() {
        return Err(LicenseVerifyError::BadPublicKey);
    }
    let public_key = general_purpose::STANDARD
        .decode(pub_b64)
        .map_err(|_| LicenseVerifyError::BadPublicKey)?;
    let public_key: [u8; 32] = public_key
        .as_slice()
        .try_into()
        .map_err(|_| LicenseVerifyError::BadPublicKey)?;
    let verifying_key = VerifyingKey::from_bytes(&public_key).map_err(|_| LicenseVerifyError::BadPublicKey)?;

    let sig = base64url_decode(sig).map_err(|_| LicenseVerifyError::BadToken)?;
    let sig: [u8; 64] = sig
        .as_slice()
        .try_into()
        .map_err(|_| LicenseVerifyError::BadToken)?;
    let signature = Signature::from_bytes(&sig);
    let signed = format!("{header}.{payload}");
    verifying_key
        .verify(signed.as_bytes(), &signature)
        .map_err(|_| LicenseVerifyError::BadSignature)?;

    let payload = base64url_decode(payload).map_err(|_| LicenseVerifyError::BadToken)?;
    let claims: LeaseClaims = serde_json::from_slice(&payload).map_err(|_| LicenseVerifyError::InvalidPayload)?;
    if claims.exp <= claims.iat {
        return Err(LicenseVerifyError::InvalidPayload);
    }
    Ok(claims)
}

pub fn verify_lease_with_public_key_at(
    token: &str,
    pub_b64: &str,
    expected_fp: &str,
    now_ts: i64,
) -> Result<LeaseClaims, LicenseVerifyError> {
    let claims = verify_lease_signature_with_public_key(token, pub_b64)?;
    if claims.iat > now_ts.saturating_add(MAX_FUTURE_IAT_SKEW_SECONDS) {
        return Err(LicenseVerifyError::InvalidPayload);
    }
    if claims.fp != expected_fp {
        return Err(LicenseVerifyError::FingerprintMismatch);
    }
    if claims.exp < now_ts {
        return Err(LicenseVerifyError::Expired);
    }
    Ok(claims)
}

pub fn verify_lease_at(token: &str, expected_fp: &str, now_ts: i64) -> Result<LeaseClaims, LicenseVerifyError> {
    verify_lease_with_public_key_at(token, crate::license::public_key_b64(), expected_fp, now_ts)
}

pub fn verify_lease(token: &str, expected_fp: &str) -> Result<LeaseClaims, LicenseVerifyError> {
    verify_lease_at(token, expected_fp, crate::license::now_ts())
}

fn base64url_decode(input: &str) -> Result<Vec<u8>, base64::DecodeError> {
    let normalized = input.replace('-', "+").replace('_', "/");
    let padded = format!("{}{}", normalized, "=".repeat((4 - normalized.len() % 4) % 4));
    general_purpose::STANDARD.decode(padded)
}
