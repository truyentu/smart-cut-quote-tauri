fn main() {
    println!("cargo:rerun-if-env-changed=LICENSE_SERVER_URL");
    println!("cargo:rerun-if-env-changed=SMARTCUT_LICENSE_PUBLIC_KEY");
    println!("cargo:rerun-if-env-changed=LICENSE_CHECK_INTERVAL_SECONDS");
    println!("cargo:rerun-if-env-changed=LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR");
    println!("cargo:rerun-if-env-changed=SMARTCUT_RELEASE_CHANNEL");
    if let Ok(url) = std::env::var("LICENSE_SERVER_URL") {
        println!("cargo:rustc-env=LICENSE_SERVER_URL={url}");
    }
    if let Ok(public_key) = std::env::var("SMARTCUT_LICENSE_PUBLIC_KEY") {
        println!("cargo:rustc-env=SMARTCUT_LICENSE_PUBLIC_KEY={public_key}");
    }
    if let Ok(interval) = std::env::var("LICENSE_CHECK_INTERVAL_SECONDS") {
        println!("cargo:rustc-env=LICENSE_CHECK_INTERVAL_SECONDS={interval}");
    }
    if let Ok(fail_closed) = std::env::var("LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR") {
        println!("cargo:rustc-env=LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR={fail_closed}");
    }
    if let Ok(channel) = std::env::var("SMARTCUT_RELEASE_CHANNEL") {
        println!("cargo:rustc-env=SMARTCUT_RELEASE_CHANNEL={channel}");
    }

    let channel = std::env::var("SMARTCUT_RELEASE_CHANNEL").unwrap_or_else(|_| "dev".into());
    if channel == "production" {
        let server = std::env::var("LICENSE_SERVER_URL").unwrap_or_default();
        let public_key = std::env::var("SMARTCUT_LICENSE_PUBLIC_KEY").unwrap_or_default();
        if server.contains("127.0.0.1") || server.contains("localhost") || server.is_empty() {
            panic!("production build requires non-local LICENSE_SERVER_URL");
        }
        if public_key.is_empty() {
            panic!("production build requires SMARTCUT_LICENSE_PUBLIC_KEY");
        }
    }
    tauri_build::build()
}
