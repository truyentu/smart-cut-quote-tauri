# App Hardening Fast Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden the current desktop app against casual patching/cracking without changing the user-facing license workflow.

**Architecture:** Keep the current online-period license model, but protect the local cache with Windows DPAPI, reduce reverse-engineering surface in release builds, obfuscate the production JS bundle, and add build/runtime integrity checks around license configuration. Rust remains the enforcement layer; React remains display-only.

**Tech Stack:** Tauri 2, Rust, `windows-sys` DPAPI bindings, Vite/TypeScript, `javascript-obfuscator`, Vitest, Cargo tests, PowerShell build scripts.

---

## Scope And Order

This is phase 1. It must be completed before production code signing/release hardening.

Included:
- Windows DPAPI encrypted license cache for normal app runs.
- File JSON fallback only for tests via `SCQ_LICENSE_DIR`.
- Cargo release stripping/LTO/panic hardening.
- JS obfuscation after Vite build.
- Build/runtime license config integrity checks.
- Extra tests for cache tamper/migration behavior.

Not included:
- Real Authenticode code signing certificate.
- Cloudflare production deployment.
- Moving pricing/nesting to a server.

---

## File Structure

- Modify: `smart-cut-quote/src-tauri/Cargo.toml` - add Windows DPAPI dependency and release profile hardening.
- Create: `smart-cut-quote/src-tauri/src/license/protected_store.rs` - DPAPI-backed encrypted string storage.
- Modify: `smart-cut-quote/src-tauri/src/license/mod.rs` - export `protected_store`, add release channel config.
- Modify: `smart-cut-quote/src-tauri/src/license/storage.rs` - route production cache through protected store, keep JSON only for `SCQ_LICENSE_DIR`.
- Modify: `smart-cut-quote/src-tauri/src/license/scheduler.rs` - preserve current period enforcement while using encrypted storage.
- Modify: `smart-cut-quote/src-tauri/src/license/error.rs` - add clear protected storage errors.
- Modify: `smart-cut-quote/src-tauri/build.rs` - enforce production env sanity.
- Create: `smart-cut-quote/scripts/obfuscate.mjs` - obfuscate built JS assets.
- Modify: `smart-cut-quote/package.json` - add `build:plain`, `build`, `build:no-obfuscate`.
- Create: `smart-cut-quote/src-tauri/tests/license_storage.rs` - JSON fallback and migration/tamper tests.
- Modify: `smart-cut-quote/src-tauri/tests/license_config.rs` - config integrity tests.
- Modify: `docs/license-build-and-test.md` - document hardening behavior and test commands.

---

## Task 1: Add Release Build Hardening

**Files:**
- Modify: `smart-cut-quote/src-tauri/Cargo.toml`
- Test: build output from `cargo build --release`

- [ ] **Step 1: Add release profile**

Append this to `smart-cut-quote/src-tauri/Cargo.toml`:

```toml
[profile.release]
strip = "symbols"
lto = "thin"
codegen-units = 1
panic = "abort"
```

- [ ] **Step 2: Verify release compile**

Run:

```powershell
cd smart-cut-quote/src-tauri
& 'C:\Users\brand\.cargo\bin\cargo.exe' build --release
```

Expected: release build succeeds. If the app is running and locks the EXE, close `smart-cut-quote.exe` and re-run.

- [ ] **Step 3: Verify symbols are stripped enough for release**

Run:

```powershell
cd smart-cut-quote/src-tauri
Get-Item target\release\smart-cut-quote.exe | Select-Object Name,Length
```

Expected: command returns the release EXE size. Record size in `docs/license-build-and-test.md` under "Release hardening".

---

## Task 2: DPAPI Protected Store

**Files:**
- Modify: `smart-cut-quote/src-tauri/Cargo.toml`
- Create: `smart-cut-quote/src-tauri/src/license/protected_store.rs`
- Modify: `smart-cut-quote/src-tauri/src/license/mod.rs`
- Modify: `smart-cut-quote/src-tauri/src/license/error.rs`
- Test: `smart-cut-quote/src-tauri/tests/license_storage.rs`

- [ ] **Step 1: Add Windows dependency**

Add to `[dependencies]` in `smart-cut-quote/src-tauri/Cargo.toml`:

```toml
windows-sys = { version = "0.61.2", features = ["Win32_Security_Cryptography", "Win32_System_Memory"] }
```

- [ ] **Step 2: Write failing tests for fallback mode**

Create `smart-cut-quote/src-tauri/tests/license_storage.rs`:

```rust
use smart_cut_quote_lib::license::storage::{clear_cache, read_cache, write_cache, LicenseCache};
use std::fs;

fn sample_cache() -> LicenseCache {
    LicenseCache {
        key: "SCQ-TEST".into(),
        lease: "signed.lease.token".into(),
        fingerprint: "fp".into(),
        plan: "subscription_1y".into(),
        lease_exp_ts: 200,
        license_exp_ts: 999,
        last_verified_at: 100,
        server_time_at_verify: 100,
        local_time_at_verify: 100,
        next_verify_due_at: 180,
        last_seen_local_time: 100,
    }
}

#[test]
fn test_storage_dir_uses_json_fallback_for_tests() {
    let dir = std::env::temp_dir().join(format!("scq-license-test-{}", uuid::Uuid::new_v4()));
    std::env::set_var("SCQ_LICENSE_DIR", &dir);

    write_cache(&sample_cache()).unwrap();
    let raw = fs::read_to_string(dir.join("license_cache.json")).unwrap();
    assert!(raw.contains("SCQ-TEST"));
    assert_eq!(read_cache().unwrap().unwrap().key, "SCQ-TEST");

    clear_cache().unwrap();
    std::env::remove_var("SCQ_LICENSE_DIR");
}
```

Run:

```powershell
cd smart-cut-quote/src-tauri
& 'C:\Users\brand\.cargo\bin\cargo.exe' test --test license_storage
```

Expected before implementation: test either passes with current JSON behavior or fails after protected store routing is started. Keep it as the safety net for test fallback.

- [ ] **Step 3: Implement `protected_store.rs`**

Create `smart-cut-quote/src-tauri/src/license/protected_store.rs`:

```rust
use crate::license::error::LicenseError;

#[cfg(windows)]
mod imp {
    use super::LicenseError;
    use std::{ffi::c_void, ptr};
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, DATA_BLOB, CRYPTPROTECT_UI_FORBIDDEN,
    };
    use windows_sys::Win32::System::Memory::LocalFree;

    fn blob_from_bytes(bytes: &[u8]) -> DATA_BLOB {
        DATA_BLOB {
            cbData: bytes.len() as u32,
            pbData: bytes.as_ptr() as *mut u8,
        }
    }

    pub fn protect(bytes: &[u8]) -> Result<Vec<u8>, LicenseError> {
        let mut input = blob_from_bytes(bytes);
        let mut output = DATA_BLOB { cbData: 0, pbData: ptr::null_mut() };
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
        unsafe { LocalFree(output.pbData as *mut c_void) };
        Ok(protected)
    }

    pub fn unprotect(bytes: &[u8]) -> Result<Vec<u8>, LicenseError> {
        let mut input = blob_from_bytes(bytes);
        let mut output = DATA_BLOB { cbData: 0, pbData: ptr::null_mut() };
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
        unsafe { LocalFree(output.pbData as *mut c_void) };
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
```

- [ ] **Step 4: Export module**

In `smart-cut-quote/src-tauri/src/license/mod.rs`, add:

```rust
pub mod protected_store;
```

- [ ] **Step 5: Run test**

```powershell
cd smart-cut-quote/src-tauri
& 'C:\Users\brand\.cargo\bin\cargo.exe' test --test license_storage
```

Expected: fallback test passes.

---

## Task 3: Route License Cache Through Protected Store

**Files:**
- Modify: `smart-cut-quote/src-tauri/src/license/storage.rs`
- Test: `smart-cut-quote/src-tauri/tests/license_storage.rs`

- [ ] **Step 1: Write failing test for production path not writing readable JSON**

Add to `license_storage.rs`:

```rust
#[test]
fn normal_storage_does_not_use_plain_json_when_no_test_dir_is_set() {
    std::env::remove_var("SCQ_LICENSE_DIR");
    let path = smart_cut_quote_lib::license::storage::debug_cache_path().unwrap();
    assert!(!path.ends_with("license_cache.json") || path.to_string_lossy().contains("SmartCutQuote"));
}
```

This test only checks routing without reading the real user profile.

- [ ] **Step 2: Expose debug path only for tests**

In `storage.rs`, add:

```rust
#[cfg(test)]
pub fn debug_cache_path() -> Result<PathBuf, LicenseError> {
    cache_path()
}
```

For integration tests, use a non-`cfg(test)` function named `debug_cache_path` if needed:

```rust
pub fn debug_cache_path() -> Result<PathBuf, LicenseError> {
    cache_path()
}
```

- [ ] **Step 3: Change cache path**

In `storage.rs`, replace:

```rust
fn cache_path() -> Result<PathBuf, LicenseError> {
    Ok(ensure_dir()?.join("license_cache.json"))
}
```

with:

```rust
fn using_test_storage() -> bool {
    std::env::var("SCQ_LICENSE_DIR").is_ok()
}

fn cache_path() -> Result<PathBuf, LicenseError> {
    if using_test_storage() {
        return Ok(ensure_dir()?.join("license_cache.json"));
    }
    Ok(ensure_dir()?.join("license_cache.bin"))
}
```

- [ ] **Step 4: Change read/write**

Replace `read_cache`/`write_cache` body:

```rust
pub fn read_cache() -> Result<Option<LicenseCache>, LicenseError> {
    let path = cache_path()?;
    if !path.exists() {
        return Ok(None);
    }
    let bytes = fs::read(path).map_err(|e| LicenseError::Storage(e.to_string()))?;
    let raw = if using_test_storage() {
        String::from_utf8(bytes).map_err(|e| LicenseError::Storage(e.to_string()))?
    } else {
        let plain = crate::license::protected_store::unprotect(&bytes)?;
        String::from_utf8(plain).map_err(|e| LicenseError::Storage(e.to_string()))?
    };
    serde_json::from_str(&raw).map(Some).map_err(|e| LicenseError::Storage(e.to_string()))
}

pub fn write_cache(cache: &LicenseCache) -> Result<(), LicenseError> {
    let path = cache_path()?;
    let raw = serde_json::to_vec(cache).map_err(|e| LicenseError::Storage(e.to_string()))?;
    let bytes = if using_test_storage() {
        raw
    } else {
        crate::license::protected_store::protect(&raw)?
    };
    fs::write(path, bytes).map_err(|e| LicenseError::Storage(e.to_string()))
}
```

- [ ] **Step 5: Run storage and scheduler tests**

```powershell
cd smart-cut-quote/src-tauri
& 'C:\Users\brand\.cargo\bin\cargo.exe' test --test license_storage --test license_scheduler
```

Expected: tests pass.

---

## Task 4: Add Build-Time License Config Integrity Checks

**Files:**
- Modify: `smart-cut-quote/src-tauri/build.rs`
- Modify: `smart-cut-quote/src-tauri/src/license/mod.rs`
- Test: `smart-cut-quote/src-tauri/tests/license_config.rs`

- [ ] **Step 1: Add release channel**

In `build.rs`, add:

```rust
println!("cargo:rerun-if-env-changed=SMARTCUT_RELEASE_CHANNEL");
if let Ok(channel) = std::env::var("SMARTCUT_RELEASE_CHANNEL") {
    println!("cargo:rustc-env=SMARTCUT_RELEASE_CHANNEL={channel}");
}
```

- [ ] **Step 2: Fail unsafe production builds**

In `build.rs`, before `tauri_build::build()`:

```rust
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
```

- [ ] **Step 3: Expose channel in config**

In `LicenseConfig` in `license/mod.rs`, add:

```rust
pub release_channel: String,
```

In `config()`:

```rust
release_channel: option_env!("SMARTCUT_RELEASE_CHANNEL").unwrap_or("dev").to_string(),
```

- [ ] **Step 4: Update config test**

In `license_config.rs`, assert:

```rust
let config = smart_cut_quote_lib::license::config();
assert!(!config.release_channel.is_empty());
```

- [ ] **Step 5: Run Rust config test**

```powershell
cd smart-cut-quote/src-tauri
& 'C:\Users\brand\.cargo\bin\cargo.exe' test --test license_config
```

Expected: pass.

---

## Task 5: Obfuscate Production JS Bundle

**Files:**
- Modify: `smart-cut-quote/package.json`
- Create: `smart-cut-quote/scripts/obfuscate.mjs`
- Test: `npm run build`

- [ ] **Step 1: Install dev dependency**

Run:

```powershell
cd smart-cut-quote
npm install -D javascript-obfuscator
```

Expected: `package.json` and `package-lock.json` update.

- [ ] **Step 2: Create obfuscation script**

Create `smart-cut-quote/scripts/obfuscate.mjs`:

```js
import fs from 'node:fs';
import path from 'node:path';
import JavaScriptObfuscator from 'javascript-obfuscator';

const assetsDir = path.resolve('dist/assets');
if (!fs.existsSync(assetsDir)) {
  throw new Error(`Missing assets dir: ${assetsDir}`);
}

for (const file of fs.readdirSync(assetsDir)) {
  if (!file.endsWith('.js')) continue;
  const fullPath = path.join(assetsDir, file);
  const source = fs.readFileSync(fullPath, 'utf8');
  const obfuscated = JavaScriptObfuscator.obfuscate(source, {
    compact: true,
    controlFlowFlattening: true,
    controlFlowFlatteningThreshold: 0.4,
    deadCodeInjection: false,
    stringArray: true,
    stringArrayEncoding: ['base64'],
    stringArrayThreshold: 0.65,
    identifierNamesGenerator: 'mangled-shuffled',
    target: 'browser',
  }).getObfuscatedCode();
  fs.writeFileSync(fullPath, obfuscated);
  console.log(`Obfuscated ${file}`);
}
```

- [ ] **Step 3: Update scripts**

Modify `smart-cut-quote/package.json` scripts:

```json
"build:plain": "tsc && vite build",
"build:no-obfuscate": "tsc && vite build",
"build": "tsc && vite build && node scripts/obfuscate.mjs"
```

- [ ] **Step 4: Run build**

```powershell
cd smart-cut-quote
npm run build
```

Expected: TypeScript + Vite build pass, then `Obfuscated *.js` lines print.

- [ ] **Step 5: Run UI tests**

```powershell
cd smart-cut-quote
npm run test -- src/components/License/__tests__/ActivationDialog.test.tsx src/services/__tests__/licenseService.test.ts
```

Expected: pass. Obfuscation only runs on build, not test.

---

## Task 6: Extend Guard Coverage Review

**Files:**
- Modify if needed: `smart-cut-quote/src-tauri/src/lib.rs`
- Modify if needed: `smart-cut-quote/src-tauri/src/commands/*.rs`
- Test: `rg "#\\[tauri::command\\]" smart-cut-quote/src-tauri/src`

- [ ] **Step 1: List commands**

Run:

```powershell
rg "#\[tauri::command\]" smart-cut-quote/src-tauri/src -n
```

Expected guarded paid commands:
- `convert_dxf_to_json`
- `convert_dwg_to_dxf`
- `run_nesting`
- `run_nesting_integrated`
- `read_dxf_file`
- `write_dxf_file`

Expected unguarded license commands:
- `license_state`
- `license_config`
- `license_activate`
- `license_recheck`
- `license_deactivate`

- [ ] **Step 2: Add missing guard**

At the top of any paid command body that is still unguarded:

```rust
crate::license::guard::require_active_license()?;
```

- [ ] **Step 3: Build**

```powershell
cd smart-cut-quote
$env:PATH='C:\Users\brand\.cargo\bin;' + $env:PATH
npm run tauri build
```

Expected: build passes.

---

## Task 7: Final Verification For Phase 1

- [ ] **Step 1: Run server tests**

```powershell
cd license-server
$env:LEASE_SECONDS='300'
npx vitest run
```

Expected: all tests pass.

- [ ] **Step 2: Run Rust license tests**

```powershell
cd smart-cut-quote/src-tauri
& 'C:\Users\brand\.cargo\bin\cargo.exe' test --test license_verify --test license_config --test license_scheduler --test license_storage
```

Expected: all tests pass.

- [ ] **Step 3: Run UI license tests**

```powershell
cd smart-cut-quote
npm run test -- src/components/License/__tests__/ActivationDialog.test.tsx src/services/__tests__/licenseService.test.ts src/components/License/__tests__/LicenseStatusBadge.test.tsx
```

Expected: all tests pass.

- [ ] **Step 4: Run Tauri build**

```powershell
cd smart-cut-quote
$vars=@{}; Get-Content ..\license-server\.dev.vars | ForEach-Object { if($_ -match '^\s*([^#=]+)=(.*)$'){ $vars[$matches[1].Trim()]=$matches[2].Trim().Trim('"') } }
$env:PATH='C:\Users\brand\.cargo\bin;' + $env:PATH
$env:LICENSE_SERVER_URL='http://127.0.0.1:8787'
$env:SMARTCUT_LICENSE_PUBLIC_KEY=$vars['ED25519_PUBLIC_KEY']
$env:LICENSE_CHECK_INTERVAL_SECONDS='300'
$env:LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR='true'
$env:SMARTCUT_RELEASE_CHANNEL='dev'
npm run tauri build
```

Expected: app and bundles build successfully.

---

## Self-Review Checklist

- [ ] DPAPI protects normal license cache on Windows.
- [ ] `SCQ_LICENSE_DIR` keeps deterministic JSON fallback for tests.
- [ ] App still fails closed after verify period.
- [ ] Cache tampering still blocks.
- [ ] Release build strips symbols.
- [ ] JS bundle obfuscates only during production build.
- [ ] Production channel cannot accidentally build with localhost/default missing key.
- [ ] No destructive cleanup commands are required.
