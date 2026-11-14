use crate::license::error::LicenseError;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
struct ActivateReq<'a> {
    key: &'a str,
    fingerprint: &'a str,
    os: &'a str,
    hostname: &'a str,
}

#[derive(Debug, Serialize)]
struct VerifyReq<'a> {
    key: &'a str,
    fingerprint: &'a str,
}

#[derive(Clone, Debug, Deserialize)]
pub struct LeaseResp {
    pub lease: String,
    pub expires_at: i64,
    pub license_expires_at: i64,
    pub server_time: i64,
}

pub async fn activate(key: &str, fp: &str, os: &str, host: &str) -> Result<LeaseResp, LicenseError> {
    let url = format!("{}/activate", crate::license::server_url().trim_end_matches('/'));
    let response = reqwest::Client::new()
        .post(url)
        .json(&ActivateReq { key, fingerprint: fp, os, hostname: host })
        .send()
        .await
        .map_err(|e| LicenseError::Network(e.to_string()))?;

    if !response.status().is_success() {
        return Err(LicenseError::Network(format!("activate status {}", response.status())));
    }

    response.json::<LeaseResp>().await.map_err(|e| LicenseError::Response(e.to_string()))
}

pub async fn verify(key: &str, fp: &str) -> Result<LeaseResp, LicenseError> {
    let url = format!("{}/verify", crate::license::server_url().trim_end_matches('/'));
    let response = reqwest::Client::new()
        .post(url)
        .json(&VerifyReq { key, fingerprint: fp })
        .send()
        .await
        .map_err(|e| LicenseError::Network(e.to_string()))?;

    if !response.status().is_success() {
        return Err(LicenseError::Network(format!("verify status {}", response.status())));
    }

    response.json::<LeaseResp>().await.map_err(|e| LicenseError::Response(e.to_string()))
}
