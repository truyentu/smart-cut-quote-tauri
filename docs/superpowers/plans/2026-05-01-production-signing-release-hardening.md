# Production Signing Release Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create a repeatable production release pipeline that signs SmartCut binaries/installers and prevents accidental dev-license builds from being shipped.

**Architecture:** Build production artifacts through a dedicated PowerShell script that requires production license server URL, production Ed25519 public key, production verify period, and a Windows code-signing certificate. After Tauri builds MSI/NSIS artifacts, a signing script signs the EXE and installers with `signtool.exe`, verifies Authenticode signatures, and writes a release manifest for audit.

**Tech Stack:** Tauri 2, PowerShell 7, Windows SDK `signtool.exe`, Authenticode certificate from Windows cert store or PFX, Cloudflare Worker production license server, Cargo/Vite existing build.

---

## Prerequisites

This plan starts after `docs/superpowers/plans/2026-05-01-app-hardening-fast.md` is implemented and verified.

Required before production release:
- A real Cloudflare Worker production URL for license verification.
- A production Ed25519 public key matching the production Worker private key.
- A Windows code-signing certificate installed in the Windows cert store or available as a protected PFX.
- Windows SDK installed so `signtool.exe` exists.

The scripts must fail loudly if any prerequisite is missing.

---

## File Structure

- Create: `smart-cut-quote/scripts/build-production.ps1` - production-only Tauri build with safe env checks.
- Create: `smart-cut-quote/scripts/sign-windows-artifacts.ps1` - sign EXE/MSI/NSIS outputs.
- Create: `smart-cut-quote/scripts/verify-release.ps1` - verify signatures, embedded config, and artifact presence.
- Create: `smart-cut-quote/release/README.md` - operator instructions without secrets.
- Create: `smart-cut-quote/release/release.env.example.ps1` - example env names only.
- Modify: `smart-cut-quote/src-tauri/build.rs` - enforce production channel invariants if not already done by phase 1.
- Modify: `smart-cut-quote/src-tauri/tauri.conf.json` - set production-friendly publisher metadata if needed.
- Create: `docs/release-production-checklist.md` - manual release checklist.
- Create/Append: `docs/license-build-and-test.md` - production profile notes.

---

## Task 1: Production Release Environment Template

**Files:**
- Create: `smart-cut-quote/release/README.md`
- Create: `smart-cut-quote/release/release.env.example.ps1`
- Create: `docs/release-production-checklist.md`

- [ ] **Step 1: Create env example**

Create `smart-cut-quote/release/release.env.example.ps1`:

```powershell
# Copy this file to a private location outside git before filling values.
# Do not commit real secrets or certificate passwords.

$env:SMARTCUT_RELEASE_CHANNEL = 'production'
$env:LICENSE_SERVER_URL = 'https://license.example.com'
$env:SMARTCUT_LICENSE_PUBLIC_KEY = '<base64-ed25519-public-key>'
$env:LICENSE_CHECK_INTERVAL_SECONDS = '604800'
$env:LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR = 'true'

# Choose one signing mode:
# 1) Cert store thumbprint:
$env:SMARTCUT_SIGN_CERT_THUMBPRINT = '<windows-cert-thumbprint>'

# 2) PFX file:
$env:SMARTCUT_SIGN_PFX_PATH = 'C:\secure\smartcut-code-signing.pfx'
$env:SMARTCUT_SIGN_PFX_PASSWORD = '<pfx-password>'

$env:SMARTCUT_TIMESTAMP_URL = 'http://timestamp.digicert.com'
```

- [ ] **Step 2: Create release README**

Create `smart-cut-quote/release/README.md`:

```markdown
# SmartCut Production Release

Production builds must be created with `scripts/build-production.ps1`.

Required:
- `SMARTCUT_RELEASE_CHANNEL=production`
- `LICENSE_SERVER_URL` must not be localhost
- `SMARTCUT_LICENSE_PUBLIC_KEY` must be set
- `LICENSE_CHECK_INTERVAL_SECONDS=604800`
- `LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR=true`
- A code-signing certificate must be available by thumbprint or PFX

Never commit real certificate passwords, `.pfx` files, or production private keys.
```

- [ ] **Step 3: Create checklist**

Create `docs/release-production-checklist.md`:

```markdown
# Production Release Checklist

- [ ] Production license server deployed.
- [ ] `/health` returns `{ "ok": true }`.
- [ ] Production Ed25519 public key is available.
- [ ] Production app build uses non-local `LICENSE_SERVER_URL`.
- [ ] Verify period is `604800` seconds.
- [ ] Fail-closed is enabled.
- [ ] Code signing certificate is installed or PFX path is available.
- [ ] `scripts/build-production.ps1` completes.
- [ ] `scripts/verify-release.ps1` completes.
- [ ] MSI signature is valid.
- [ ] NSIS setup signature is valid.
- [ ] Release manifest archived.
```

---

## Task 2: Production Build Script

**Files:**
- Create: `smart-cut-quote/scripts/build-production.ps1`
- Modify: `smart-cut-quote/src-tauri/build.rs`
- Test: run script with missing env and with dev URL to confirm fail-fast.

- [ ] **Step 1: Create `build-production.ps1`**

Create `smart-cut-quote/scripts/build-production.ps1`:

```powershell
$ErrorActionPreference = 'Stop'

function Require-Env($name) {
  $value = [Environment]::GetEnvironmentVariable($name, 'Process')
  if ([string]::IsNullOrWhiteSpace($value)) {
    throw "Missing required environment variable: $name"
  }
  return $value
}

$channel = Require-Env 'SMARTCUT_RELEASE_CHANNEL'
if ($channel -ne 'production') {
  throw "SMARTCUT_RELEASE_CHANNEL must be production"
}

$server = Require-Env 'LICENSE_SERVER_URL'
if ($server -match 'localhost|127\.0\.0\.1') {
  throw "Production LICENSE_SERVER_URL must not be localhost: $server"
}

$publicKey = Require-Env 'SMARTCUT_LICENSE_PUBLIC_KEY'
$interval = Require-Env 'LICENSE_CHECK_INTERVAL_SECONDS'
$failClosed = Require-Env 'LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR'

if ($interval -ne '604800') {
  throw "Production LICENSE_CHECK_INTERVAL_SECONDS must be 604800"
}
if ($failClosed.ToLowerInvariant() -ne 'true') {
  throw "Production LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR must be true"
}

$env:PATH = 'C:\Users\brand\.cargo\bin;' + $env:PATH

Push-Location (Join-Path $PSScriptRoot '..')
try {
  npm run tauri build
  & "$PSScriptRoot\sign-windows-artifacts.ps1"
  & "$PSScriptRoot\verify-release.ps1"
}
finally {
  Pop-Location
}
```

- [ ] **Step 2: Confirm build.rs production checks**

If phase 1 already added this, verify it exists. Otherwise add to `smart-cut-quote/src-tauri/build.rs` before `tauri_build::build()`:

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

- [ ] **Step 3: Test fail-fast with missing env**

Run:

```powershell
cd smart-cut-quote
Remove-Item Env:\SMARTCUT_RELEASE_CHANNEL -ErrorAction SilentlyContinue
.\scripts\build-production.ps1
```

Expected: fails with `Missing required environment variable: SMARTCUT_RELEASE_CHANNEL`.

- [ ] **Step 4: Test fail-fast with localhost**

Run:

```powershell
cd smart-cut-quote
$env:SMARTCUT_RELEASE_CHANNEL='production'
$env:LICENSE_SERVER_URL='http://127.0.0.1:8787'
$env:SMARTCUT_LICENSE_PUBLIC_KEY='dummy'
$env:LICENSE_CHECK_INTERVAL_SECONDS='604800'
$env:LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR='true'
.\scripts\build-production.ps1
```

Expected: fails with `Production LICENSE_SERVER_URL must not be localhost`.

---

## Task 3: Windows Artifact Signing Script

**Files:**
- Create: `smart-cut-quote/scripts/sign-windows-artifacts.ps1`
- Test: `Get-Command signtool.exe`

- [ ] **Step 1: Create signing script**

Create `smart-cut-quote/scripts/sign-windows-artifacts.ps1`:

```powershell
$ErrorActionPreference = 'Stop'

function Find-Signtool {
  $cmd = Get-Command signtool.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }

  $kits = "${env:ProgramFiles(x86)}\Windows Kits\10\bin"
  if (Test-Path $kits) {
    $candidate = Get-ChildItem $kits -Recurse -Filter signtool.exe |
      Where-Object { $_.FullName -match '\\x64\\signtool\.exe$' } |
      Sort-Object FullName -Descending |
      Select-Object -First 1
    if ($candidate) { return $candidate.FullName }
  }
  throw 'signtool.exe not found. Install Windows SDK.'
}

function Sign-File($path) {
  if (-not (Test-Path $path)) {
    throw "Missing artifact to sign: $path"
  }

  $signtool = Find-Signtool
  $timestamp = $env:SMARTCUT_TIMESTAMP_URL
  if ([string]::IsNullOrWhiteSpace($timestamp)) {
    $timestamp = 'http://timestamp.digicert.com'
  }

  if (-not [string]::IsNullOrWhiteSpace($env:SMARTCUT_SIGN_CERT_THUMBPRINT)) {
    & $signtool sign /fd SHA256 /td SHA256 /tr $timestamp /sha1 $env:SMARTCUT_SIGN_CERT_THUMBPRINT $path
  }
  elseif (-not [string]::IsNullOrWhiteSpace($env:SMARTCUT_SIGN_PFX_PATH)) {
    if ([string]::IsNullOrWhiteSpace($env:SMARTCUT_SIGN_PFX_PASSWORD)) {
      throw 'SMARTCUT_SIGN_PFX_PASSWORD is required when SMARTCUT_SIGN_PFX_PATH is set.'
    }
    & $signtool sign /fd SHA256 /td SHA256 /tr $timestamp /f $env:SMARTCUT_SIGN_PFX_PATH /p $env:SMARTCUT_SIGN_PFX_PASSWORD $path
  }
  else {
    throw 'Set SMARTCUT_SIGN_CERT_THUMBPRINT or SMARTCUT_SIGN_PFX_PATH.'
  }
}

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$release = Join-Path $root 'src-tauri\target\release'
$exe = Join-Path $release 'smart-cut-quote.exe'
$msi = Get-ChildItem (Join-Path $release 'bundle\msi') -Filter '*.msi' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$nsis = Get-ChildItem (Join-Path $release 'bundle\nsis') -Filter '*.exe' | Sort-Object LastWriteTime -Descending | Select-Object -First 1

Sign-File $exe
Sign-File $msi.FullName
Sign-File $nsis.FullName
```

- [ ] **Step 2: Verify signtool presence**

Run:

```powershell
Get-Command signtool.exe -ErrorAction SilentlyContinue
```

Expected: shows path, or document Windows SDK install requirement in final notes.

---

## Task 4: Release Verification Script

**Files:**
- Create: `smart-cut-quote/scripts/verify-release.ps1`
- Test: run after a signed build.

- [ ] **Step 1: Create verification script**

Create `smart-cut-quote/scripts/verify-release.ps1`:

```powershell
$ErrorActionPreference = 'Stop'

function Assert-Signed($path) {
  if (-not (Test-Path $path)) {
    throw "Missing artifact: $path"
  }
  $sig = Get-AuthenticodeSignature $path
  if ($sig.Status -ne 'Valid') {
    throw "Invalid signature for $path. Status=$($sig.Status)"
  }
  Write-Output "Signature valid: $path"
}

$root = Resolve-Path (Join-Path $PSScriptRoot '..')
$release = Join-Path $root 'src-tauri\target\release'
$exe = Join-Path $release 'smart-cut-quote.exe'
$msi = Get-ChildItem (Join-Path $release 'bundle\msi') -Filter '*.msi' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$nsis = Get-ChildItem (Join-Path $release 'bundle\nsis') -Filter '*.exe' | Sort-Object LastWriteTime -Descending | Select-Object -First 1

Assert-Signed $exe
Assert-Signed $msi.FullName
Assert-Signed $nsis.FullName

$manifestDir = Join-Path $root 'release\manifests'
New-Item -ItemType Directory -Force -Path $manifestDir | Out-Null
$manifest = [ordered]@{
  generated_at = (Get-Date).ToString('o')
  release_channel = $env:SMARTCUT_RELEASE_CHANNEL
  license_server_url = $env:LICENSE_SERVER_URL
  check_interval_seconds = $env:LICENSE_CHECK_INTERVAL_SECONDS
  fail_closed = $env:LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR
  artifacts = @(
    @{ path = $exe; sha256 = (Get-FileHash $exe -Algorithm SHA256).Hash },
    @{ path = $msi.FullName; sha256 = (Get-FileHash $msi.FullName -Algorithm SHA256).Hash },
    @{ path = $nsis.FullName; sha256 = (Get-FileHash $nsis.FullName -Algorithm SHA256).Hash }
  )
}

$manifestPath = Join-Path $manifestDir ("release-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + ".json")
$manifest | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 $manifestPath
Write-Output "Release manifest written: $manifestPath"
```

- [ ] **Step 2: Run verification after signing**

Run:

```powershell
cd smart-cut-quote
.\scripts\verify-release.ps1
```

Expected: all signatures valid and a manifest JSON created.

---

## Task 5: Production License Server And Key Binding

**Files:**
- Modify: `docs/license-build-and-test.md`
- Modify: `docs/release-production-checklist.md`

- [ ] **Step 1: Document production server deployment**

Append to `docs/license-build-and-test.md`:

```markdown
## Production license server binding

Production app builds must use:

- `LICENSE_SERVER_URL=https://<production-worker-domain>`
- `SMARTCUT_LICENSE_PUBLIC_KEY=<production-ed25519-public-key>`
- `LICENSE_CHECK_INTERVAL_SECONDS=604800`
- `LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR=true`
- `SMARTCUT_RELEASE_CHANNEL=production`

The private Ed25519 key only lives in Cloudflare Worker secrets. It must never be committed or embedded in the app.
```

- [ ] **Step 2: Add release checklist health commands**

Append to `docs/release-production-checklist.md`:

```markdown
## Production health checks

```powershell
Invoke-RestMethod "$env:LICENSE_SERVER_URL/health"
```

Expected:

```json
{"ok":true}
```
```

- [ ] **Step 3: Verify local docs render**

Run:

```powershell
Get-Content docs/license-build-and-test.md -TotalCount 80
Get-Content docs/release-production-checklist.md -TotalCount 80
```

Expected: no broken code fences.

---

## Task 6: Full Production Release Dry Run

**Files:**
- Output: `smart-cut-quote/release/manifests/*.json`

- [ ] **Step 1: Load private production env**

Run from a private env file outside git:

```powershell
. C:\secure\smartcut-production-release.env.ps1
```

Expected:

```powershell
$env:SMARTCUT_RELEASE_CHANNEL
```

prints `production`.

- [ ] **Step 2: Run production build**

```powershell
cd smart-cut-quote
.\scripts\build-production.ps1
```

Expected:
- Tauri build succeeds.
- EXE, MSI, NSIS setup are signed.
- `verify-release.ps1` passes.
- release manifest is written.

- [ ] **Step 3: Install on clean machine/profile**

Install the MSI:

```powershell
Start-Process '.\src-tauri\target\release\bundle\msi\SmartCut - A product of T2N Group_0.1.0_x64_en-US.msi'
```

Manual expected behavior:
- Windows shows verified publisher from signing certificate.
- App starts.
- License activation uses production server.
- Periodic verify uses 7-day interval.

---

## Task 7: Final Verification Matrix

- [ ] `license-server`: production Worker `/health` returns OK.
- [ ] `smart-cut-quote`: `npm run test -- src/components/License/__tests__/ActivationDialog.test.tsx src/services/__tests__/licenseService.test.ts`.
- [ ] `smart-cut-quote/src-tauri`: `cargo test --test license_verify --test license_config --test license_scheduler --test license_storage`.
- [ ] `smart-cut-quote`: `scripts/build-production.ps1`.
- [ ] `smart-cut-quote`: `scripts/verify-release.ps1`.
- [ ] Manual: install MSI, activate production key, restart app.
- [ ] Manual: stop network after activation, confirm app remains active before 7-day due time.
- [ ] Manual: force short production-like staging interval in a staging build, confirm fail-closed.

---

## Self-Review Checklist

- [ ] Production build cannot use localhost license server.
- [ ] Production build cannot omit public key.
- [ ] Production build uses 604800-second verify period.
- [ ] Production build has fail-closed enabled.
- [ ] EXE, MSI, and NSIS setup are signed.
- [ ] Signature verification fails the release if any artifact is unsigned.
- [ ] Release manifest includes artifact hashes and license config.
- [ ] Secrets and PFX files are not committed.
- [ ] Instructions are operator-friendly and repeatable.
