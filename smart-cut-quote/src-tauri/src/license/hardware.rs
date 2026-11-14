use sha2::{Digest, Sha256};

pub fn fingerprint() -> Result<String, String> {
    let hostname = whoami::fallible::hostname().unwrap_or_else(|_| "unknown-host".to_string());
    let username = whoami::username();
    let input = format!("{}|{}|{}|{}", std::env::consts::OS, std::env::consts::ARCH, hostname, username);
    let digest = Sha256::digest(input.as_bytes());
    Ok(format!("scq-{:x}", digest))
}

pub fn hostname() -> String {
    whoami::fallible::hostname().unwrap_or_else(|_| "unknown-host".to_string())
}
