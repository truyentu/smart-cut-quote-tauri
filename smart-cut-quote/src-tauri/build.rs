const RFC8032_TEST_PUBLIC_KEY: &str = "11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=";

fn main() {
    println!("cargo:rerun-if-env-changed=LICENSE_SERVER_URL");
    println!("cargo:rerun-if-env-changed=SMARTCUT_LICENSE_PUBLIC_KEY");
    println!("cargo:rerun-if-env-changed=LICENSE_CHECK_INTERVAL_SECONDS");
    println!("cargo:rerun-if-env-changed=LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR");
    println!("cargo:rerun-if-env-changed=SMARTCUT_RELEASE_CHANNEL");
    println!("cargo:rerun-if-env-changed=SMARTCUT_ALLOW_DEV_RELEASE");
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
    if let Ok(allow_dev) = std::env::var("SMARTCUT_ALLOW_DEV_RELEASE") {
        println!("cargo:rustc-env=SMARTCUT_ALLOW_DEV_RELEASE={allow_dev}");
    }

    let profile = std::env::var("PROFILE").unwrap_or_default();
    let allow_dev_release = std::env::var("SMARTCUT_ALLOW_DEV_RELEASE")
        .map(|v| matches!(v.to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
        .unwrap_or(false);

    // Release builds without SMARTCUT_ALLOW_DEV_RELEASE always stamp channel = "production"
    // even if a developer shell defaulted SMARTCUT_RELEASE_CHANNEL="dev".
    let effective_channel = if profile == "release" && !allow_dev_release {
        "production".to_string()
    } else {
        std::env::var("SMARTCUT_RELEASE_CHANNEL").unwrap_or_else(|_| "dev".into())
    };
    println!("cargo:rustc-env=SMARTCUT_RELEASE_CHANNEL={effective_channel}");

    let must_enforce_prod_config =
        effective_channel.eq_ignore_ascii_case("production") || (profile == "release" && !allow_dev_release);

    if must_enforce_prod_config {
        let server = std::env::var("LICENSE_SERVER_URL").unwrap_or_default();
        let public_key = std::env::var("SMARTCUT_LICENSE_PUBLIC_KEY").unwrap_or_default();
        if !server.starts_with("https://")
            || server.contains("127.0.0.1")
            || server.contains("localhost")
        {
            panic!(
                "Release/production build requires an HTTPS non-local LICENSE_SERVER_URL (got '{}'). \
                 Set SMARTCUT_ALLOW_DEV_RELEASE=1 only for local non-shipping release benchmarks.",
                server
            );
        }
        if public_key.trim().is_empty() || public_key.trim() == RFC8032_TEST_PUBLIC_KEY {
            panic!(
                "Release/production build requires a real production SMARTCUT_LICENSE_PUBLIC_KEY \
                 (cannot be empty or the public RFC 8032 test vector key)."
            );
        }
    }
    tauri_build::build()
}
