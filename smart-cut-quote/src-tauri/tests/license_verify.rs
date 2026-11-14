use smart_cut_quote_lib::license::verify::{verify_lease_with_public_key_at, LicenseVerifyError};

const PUB_B64: &str = "11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=";
const TOKEN: &str = "eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJLRVktMSIsImZwIjoiYWJjIiwiaWF0IjoxMDAsImV4cCI6MjAwLCJwbGFuIjoic3Vic2NyaXB0aW9uXzF5In0.fbzzG8-u3yJSuNw1ZYnsIS3LgUnMIHmFDZnMqVG4b_PbyPYffMoohoZQuaw62vPA4hzc9cWT-Xe_T_dbQF6CBw";

#[test]
fn verifies_signed_lease_for_matching_fingerprint() {
    let claims = verify_lease_with_public_key_at(TOKEN, PUB_B64, "abc", 150).unwrap();
    assert_eq!(claims.sub, "KEY-1");
    assert_eq!(claims.fp, "abc");
    assert_eq!(claims.exp, 200);
    assert_eq!(claims.plan, "subscription_1y");
}

#[test]
fn rejects_lease_for_different_fingerprint() {
    let err = verify_lease_with_public_key_at(TOKEN, PUB_B64, "other", 150).unwrap_err();
    assert!(matches!(err, LicenseVerifyError::FingerprintMismatch));
}

#[test]
fn rejects_expired_lease() {
    let err = verify_lease_with_public_key_at(TOKEN, PUB_B64, "abc", 201).unwrap_err();
    assert!(matches!(err, LicenseVerifyError::Expired));
}
