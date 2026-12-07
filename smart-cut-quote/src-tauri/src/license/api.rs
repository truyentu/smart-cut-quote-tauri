use crate::license::error::LicenseError;
use serde::{Deserialize, Serialize};
use std::time::Duration;

const HTTP_TIMEOUT_SECONDS: u64 = 15;
const HTTP_CONNECT_TIMEOUT_SECONDS: u64 = 10;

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
    #[serde(skip_serializing_if = "Option::is_none")]
    previous_lease: Option<&'a str>,
}

#[derive(Debug, Serialize)]
struct DeactivateReq<'a> {
    key: &'a str,
    fingerprint: &'a str,
    lease: &'a str,
}

#[derive(Clone, Debug, Deserialize)]
pub struct LeaseResp {
    pub lease: String,
    pub expires_at: i64,
    pub license_expires_at: i64,
    pub server_time: i64,
}

fn build_client() -> Result<reqwest::Client, LicenseError> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(HTTP_TIMEOUT_SECONDS))
        .connect_timeout(Duration::from_secs(HTTP_CONNECT_TIMEOUT_SECONDS))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| LicenseError::Network(format!("http client init failed: {e}")))
}

fn validated_endpoint(path: &str) -> Result<String, LicenseError> {
    let base = crate::license::server_url().trim_end_matches('/');
    if base.is_empty() {
        return Err(LicenseError::Network(
            "license server URL is not configured for this build".into(),
        ));
    }
    Ok(format!("{base}{path}"))
}

async fn handle_lease_response(
    action: &str,
    response: reqwest::Response,
) -> Result<LeaseResp, LicenseError> {
    let status = response.status();
    if status.is_success() {
        return response
            .json::<LeaseResp>()
            .await
            .map_err(|e| LicenseError::Response(e.to_string()));
    }

    let body = response.text().await.unwrap_or_default();
    let detail = serde_json::from_str::<serde_json::Value>(&body)
        .ok()
        .and_then(|v| v.get("error").and_then(|e| e.as_str()).map(str::to_string))
        .unwrap_or_else(|| format!("{action} status {status}"));

    if matches!(status.as_u16(), 401 | 403 | 404 | 409) {
        return Err(LicenseError::Rejected(detail));
    }

    Err(LicenseError::Network(format!("{action} status {status}: {detail}")))
}

pub async fn activate(key: &str, fp: &str, os: &str, host: &str) -> Result<LeaseResp, LicenseError> {
    let url = validated_endpoint("/activate")?;
    let response = build_client()?
        .post(url)
        .json(&ActivateReq { key, fingerprint: fp, os, hostname: host })
        .send()
        .await
        .map_err(|e| LicenseError::Network(e.to_string()))?;

    handle_lease_response("activate", response).await
}

pub async fn verify(key: &str, fp: &str) -> Result<LeaseResp, LicenseError> {
    verify_with_previous_lease(key, fp, None).await
}

pub async fn verify_with_previous_lease(
    key: &str,
    fp: &str,
    previous_lease: Option<&str>,
) -> Result<LeaseResp, LicenseError> {
    let url = validated_endpoint("/verify")?;
    let response = build_client()?
        .post(url)
        .json(&VerifyReq {
            key,
            fingerprint: fp,
            previous_lease,
        })
        .send()
        .await
        .map_err(|e| LicenseError::Network(e.to_string()))?;

    handle_lease_response("verify", response).await
}

pub async fn deactivate(key: &str, fp: &str, lease: &str) -> Result<(), LicenseError> {
    let url = validated_endpoint("/deactivate")?;
    let response = build_client()?
        .post(url)
        .json(&DeactivateReq {
            key,
            fingerprint: fp,
            lease,
        })
        .send()
        .await
        .map_err(|e| LicenseError::Network(e.to_string()))?;

    let status = response.status();
    if status.is_success() {
        return Ok(());
    }

    let body = response.text().await.unwrap_or_default();
    let detail = serde_json::from_str::<serde_json::Value>(&body)
        .ok()
        .and_then(|v| v.get("error").and_then(|e| e.as_str()).map(str::to_string))
        .unwrap_or_else(|| format!("deactivate status {status}"));

    if matches!(status.as_u16(), 401 | 403 | 404 | 409 | 429) {
        return Err(LicenseError::Rejected(detail));
    }
    Err(LicenseError::Network(format!(
        "deactivate status {status}: {detail}"
    )))
}
