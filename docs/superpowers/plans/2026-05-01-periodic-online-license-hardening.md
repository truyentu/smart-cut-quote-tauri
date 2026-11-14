# Periodic Online License Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bổ sung cơ chế online verification theo period để chống crack thực dụng: hết lease ngắn thì app phải verify lại với server, nếu không verify được thì lock.

**Architecture:** License server là source of truth, cấp license dài hạn (`license_expires_at`, ví dụ 1 năm) nhưng chỉ ký runtime lease ngắn (`lease_exp`, dev 5 phút, production 1 tuần). Tauri Rust giữ enforcement chính: verify chữ ký Ed25519, machine fingerprint, anti-clock rollback, trusted cache, và guard các command quan trọng; React chỉ hiển thị activation/status/recheck UX.

**Tech Stack:** Cloudflare Worker + D1 + KV, TypeScript/Vitest, Tauri Rust, Ed25519, Windows DPAPI/keyring hoặc encryption bound theo máy, React/MUI/Vitest.

---

## Current State

- Đã có server endpoints: `license-server/src/handlers/activate.ts`, `license-server/src/handlers/verify.ts`.
- Đã có Tauri license modules: `smart-cut-quote/src-tauri/src/license/*`.
- Đã có UI: `smart-cut-quote/src/components/License/*`, `smart-cut-quote/src/services/licenseService.ts`.
- Vấn đề chính còn lại:
  - Server đang hardcode `LEASE_DAYS = 14`.
  - Cache hiện là JSON rõ trong local app data.
  - Startup đang tin lease cache còn hạn mà không phân biệt `next_verify_due_at`.
  - Khi bị blocked do verify fail, UI vẫn thiên về nhập key lại thay vì "Kiểm tra lại".
  - Lock hiện chủ yếu ở UI, các Tauri command quan trọng cần guard phía Rust.

---

## File Structure

- Modify: `license-server/src/lib/lease.ts` - helper đọc `LEASE_SECONDS`, clamp theo license expiry.
- Modify: `license-server/src/handlers/activate.ts` - dùng helper lease duration, trả `server_time`.
- Modify: `license-server/src/handlers/verify.ts` - dùng helper lease duration, trả `server_time`.
- Modify: `license-server/test/activate.test.ts` - test lease duration dev/prod.
- Modify: `license-server/test/verify.test.ts` - test lease duration và expired/revoked.
- Modify: `smart-cut-quote/src-tauri/src/license/storage.rs` - trusted cache metadata, anti-clock fields, integrity/encryption boundary.
- Modify: `smart-cut-quote/src-tauri/src/license/scheduler.rs` - state machine online period, fail-closed lock, recovery.
- Modify: `smart-cut-quote/src-tauri/src/license/api.rs` - parse `server_time`.
- Modify: `smart-cut-quote/src-tauri/src/license/mod.rs` - config/state fields for period status.
- Modify: `smart-cut-quote/src-tauri/src/commands/license.rs` - `license_recheck` recovery behavior.
- Create: `smart-cut-quote/src-tauri/src/license/guard.rs` - helper `require_active_license()`.
- Modify: `smart-cut-quote/src-tauri/src/commands/dxf_converter.rs`, `dwg_converter.rs`, `sparrow_cli.rs`, license-sensitive export/nesting command files - enforce Rust-side guard.
- Modify: `smart-cut-quote/src/services/licenseService.ts` - expose blocked reason, next verify, recheck.
- Modify: `smart-cut-quote/src/components/License/ActivationDialog.tsx` - add "Kiểm tra lại" flow when cached key exists/blocked.
- Modify: `smart-cut-quote/src/components/License/LicenseStatusBadge.tsx` - show lease/next verify status in Vietnamese.
- Modify: `smart-cut-quote/src/i18n/locales/vi.ts`, `en.ts` - language keys.
- Modify: `smart-cut-quote/src-tauri/tests/license_config.rs`, `license_verify.rs` - Rust tests.
- Create: `smart-cut-quote/src-tauri/tests/license_scheduler.rs` - anti-clock/period state tests if current module boundaries allow integration testing.

---

## Task 1: Make Server Lease Duration Configurable

**Files:**
- Create: `license-server/src/lib/lease.ts`
- Modify: `license-server/src/handlers/activate.ts`
- Modify: `license-server/src/handlers/verify.ts`
- Test: `license-server/test/activate.test.ts`
- Test: `license-server/test/verify.test.ts`

- [ ] **Step 1: Write failing tests for `LEASE_SECONDS=300`**

Run server tests with env override and assert `expires_at - server_time <= 300`.

```powershell
cd license-server
$env:LEASE_SECONDS='300'
npx vitest run test/activate.test.ts test/verify.test.ts
```

Expected before implementation: tests fail because handlers still issue 14-day lease.

- [ ] **Step 2: Add `lease.ts` helper**

```ts
export function leaseSeconds(env: { LEASE_SECONDS?: string }): number {
  const raw = env.LEASE_SECONDS;
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return 7 * 24 * 60 * 60;
}

export function computeLeaseExpiry(now: number, licenseExpiresAt: number, env: { LEASE_SECONDS?: string }) {
  return Math.min(now + leaseSeconds(env), licenseExpiresAt);
}
```

- [ ] **Step 3: Replace hardcoded `LEASE_DAYS`**

In both `activate.ts` and `verify.ts`, remove `const LEASE_DAYS = 14`, add `LEASE_SECONDS` to Env type, and compute:

```ts
const serverTime = Math.floor(Date.now() / 1000);
const exp = computeLeaseExpiry(serverTime, lic.expires_at, c.env);
```

Return:

```ts
return c.json({ lease, expires_at: exp, license_expires_at: lic.expires_at, server_time: serverTime });
```

- [ ] **Step 4: Run tests**

```powershell
cd license-server
$env:LEASE_SECONDS='300'
npx vitest run
```

Expected: all license server tests pass.

---

## Task 2: Client State Machine Must Enforce Period, Not Infinite Cache

**Files:**
- Modify: `smart-cut-quote/src-tauri/src/license/api.rs`
- Modify: `smart-cut-quote/src-tauri/src/license/storage.rs`
- Modify: `smart-cut-quote/src-tauri/src/license/scheduler.rs`
- Modify: `smart-cut-quote/src-tauri/src/license/mod.rs`
- Test: `smart-cut-quote/src-tauri/tests/license_verify.rs`
- Create/Modify: `smart-cut-quote/src-tauri/tests/license_scheduler.rs`

- [ ] **Step 1: Extend API response**

Add `server_time: i64` to activate/verify response structs.

- [ ] **Step 2: Extend `LicenseCache`**

Add fields:

```rust
pub server_time_at_verify: i64,
pub local_time_at_verify: i64,
pub next_verify_due_at: i64,
pub last_seen_local_time: i64,
```

Migration rule: if old cache lacks these fields, force online `recheck_cached_license()` instead of trusting it.

- [ ] **Step 3: Add anti-clock rollback checks**

In scheduler, before returning `Active` from cache:

```rust
if now_ts + 120 < cache.last_seen_local_time {
    return Ok(LicenseState::Blocked { reason: "Phát hiện đồng hồ hệ thống bị lùi".into() });
}
if now_ts >= cache.next_verify_due_at {
    return recheck_cached_license().await;
}
```

On every state resolution, update `last_seen_local_time = max(existing, now_ts)` only after cache integrity is valid.

- [ ] **Step 4: Fail closed after period**

Rules:
- If `now < next_verify_due_at` and lease signature/fingerprint valid: allow.
- If `now >= next_verify_due_at`: must call `/verify`.
- If `/verify` succeeds: write new lease and continue.
- If `/verify` fails and `LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR=true`: `Blocked`.
- If production later wants grace, it must be a separate explicit `OFFLINE_GRACE_SECONDS`, not hidden infinite cache.

- [ ] **Step 5: Tests**

```powershell
cd smart-cut-quote/src-tauri
& 'C:\Users\brand\.cargo\bin\cargo.exe' test --test license_verify --test license_config --test license_scheduler
```

Expected: period-expired cache cannot unlock without server verify; clock rollback blocks.

---

## Task 3: Trusted Cache Instead Of Plain JSON Trust

**Files:**
- Modify: `smart-cut-quote/src-tauri/Cargo.toml`
- Modify: `smart-cut-quote/src-tauri/src/license/storage.rs`
- Test: `smart-cut-quote/src-tauri/tests/license_scheduler.rs`

- [ ] **Step 1: Choose pragmatic Windows-first storage**

Use Windows DPAPI or `keyring` for the actual cache payload. Keep a small JSON fallback only for test mode behind `SCQ_LICENSE_DIR`.

Acceptance:
- Normal installed app does not store readable `license_cache.json`.
- Copying cache to another Windows user/machine does not decrypt or fails fingerprint check.
- Tests can still use temp file storage.

- [ ] **Step 2: Add cache integrity payload**

Store signed lease plus client metadata. Do not try to make client cache "uncrackable"; use it only as short-lived trusted storage.

Required validation order:
1. decrypt/read cache
2. verify lease Ed25519
3. verify fingerprint
4. verify `lease_exp_ts`
5. verify `next_verify_due_at`
6. verify anti-clock fields

- [ ] **Step 3: Tests**

Tamper tests:
- modified `fingerprint` blocks
- modified `lease_exp_ts` without valid signed lease blocks
- old cache schema triggers online verify

---

## Task 4: Recovery UX - Recheck Cached Key, Do Not Force Re-enter

**Files:**
- Modify: `smart-cut-quote/src/components/License/ActivationDialog.tsx`
- Modify: `smart-cut-quote/src/services/licenseService.ts`
- Modify: `smart-cut-quote/src/i18n/locales/vi.ts`
- Modify: `smart-cut-quote/src/i18n/locales/en.ts`
- Test: `smart-cut-quote/src/components/License/__tests__/ActivationDialog.test.tsx`

- [ ] **Step 1: Add UI behavior**

When state is `Blocked` because server/network verify failed and cached key exists:
- Show reason in Vietnamese.
- Primary button: `Kiểm tra lại bản quyền`.
- Secondary area: "Nếu muốn đổi key, nhập key mới".
- Clicking recheck calls `recheckLicense()`.
- If state returns `Active`, dialog closes.

- [ ] **Step 2: Add i18n keys**

Vietnamese:

```ts
recheck: 'Kiểm tra lại bản quyền',
checking: 'Đang kiểm tra...',
blockedNeedsOnline: 'Cần kết nối máy chủ bản quyền để tiếp tục sử dụng.',
enterNewKeyOptional: 'Hoặc nhập key mới nếu bạn muốn chuyển bản quyền.',
nextVerifyAt: 'Lần kiểm tra tiếp theo: {time}',
leaseValidUntil: 'Phiên bản quyền hợp lệ đến: {time}',
```

- [ ] **Step 3: Tests**

```powershell
cd smart-cut-quote
npm run test -- src/components/License/__tests__/ActivationDialog.test.tsx src/services/__tests__/licenseService.test.ts
```

Expected: blocked dialog renders recheck button; successful recheck calls `onActivated`.

---

## Task 5: Rust-Side Guard For Critical Commands

**Files:**
- Create: `smart-cut-quote/src-tauri/src/license/guard.rs`
- Modify: `smart-cut-quote/src-tauri/src/license/mod.rs`
- Modify: `smart-cut-quote/src-tauri/src/commands/dxf_converter.rs`
- Modify: `smart-cut-quote/src-tauri/src/commands/dwg_converter.rs`
- Modify: `smart-cut-quote/src-tauri/src/commands/sparrow_cli.rs`
- Modify other export/nesting command files found by `rg "#\\[tauri::command\\]" smart-cut-quote/src-tauri/src`

- [ ] **Step 1: Add guard helper**

```rust
pub fn require_active_license() -> Result<(), String> {
    match crate::license::get_state() {
        crate::license::LicenseState::Active { .. } | crate::license::LicenseState::Trial { .. } => Ok(()),
        crate::license::LicenseState::Blocked { reason } => Err(format!("License bị khóa: {reason}")),
        crate::license::LicenseState::Expired { reason } => Err(format!("License hết hạn: {reason}")),
        crate::license::LicenseState::NotActivated => Err("Chưa kích hoạt license".into()),
    }
}
```

- [ ] **Step 2: Enforce at command entry**

At the start of paid/critical commands:

```rust
crate::license::guard::require_active_license()?;
```

Do not guard `license_state`, `license_activate`, `license_recheck`, `license_config`.

- [ ] **Step 3: Build**

```powershell
cd smart-cut-quote
$env:PATH='C:\Users\brand\.cargo\bin;' + $env:PATH
npm run tauri build
```

Expected: build passes; locked license prevents backend DXF/DWG/nesting commands.

---

## Task 6: Build Profiles For Dev 5 Minutes And Production 1 Week

**Files:**
- Modify: `smart-cut-quote/src-tauri/build.rs`
- Modify: `smart-cut-quote/README.md` or create `docs/license-build-and-test.md`

- [ ] **Step 1: Define build envs**

Dev test:

```powershell
$env:LICENSE_SERVER_URL='http://127.0.0.1:8787'
$env:LICENSE_CHECK_INTERVAL_SECONDS='300'
$env:LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR='true'
```

Production:

```powershell
$env:LICENSE_SERVER_URL='https://<worker-domain>'
$env:LICENSE_CHECK_INTERVAL_SECONDS='604800'
$env:LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR='true'
```

- [ ] **Step 2: Document expected behavior**

- Dev: sau 5 phút app phải verify lại; nếu server tắt thì lock.
- Prod: sau 7 ngày app phải online verify lại; nếu không verify được thì lock theo policy hiện tại.
- License duration: key có thể 1 năm, nhưng runtime lease chỉ 5 phút/7 ngày.

---

## Task 7: End-To-End Anti-Crack Smoke Test

**Files:**
- Create: `docs/license-periodic-verify-test-log.md`

- [ ] **Step 1: Start local server with 5-minute lease**

```powershell
cd license-server
$env:LEASE_SECONDS='300'
npx wrangler dev --ip 127.0.0.1 --port 8787
```

- [ ] **Step 2: Build app with 5-minute client check**

```powershell
cd smart-cut-quote
$env:PATH='C:\Users\brand\.cargo\bin;' + $env:PATH
$env:LICENSE_SERVER_URL='http://127.0.0.1:8787'
$env:LICENSE_CHECK_INTERVAL_SECONDS='300'
$env:LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR='true'
npm run tauri build
```

- [ ] **Step 3: Verify scenarios**

- Activate with valid key: app shows `License hợp lệ`.
- Wait 5 minutes with server running: app remains active and gets new lease.
- Stop server, wait next period: app shows blocked and paid commands fail.
- Restart server, click `Kiểm tra lại bản quyền`: app active again without re-entering key.
- Set system clock backward: app blocks with Vietnamese anti-clock message.
- Copy cache to another Windows user/machine: app cannot unlock.

- [ ] **Step 4: Record results**

Write actual timestamps, key used, and pass/fail into `docs/license-periodic-verify-test-log.md`.

---

## Self-Review Checklist

- [ ] Server period configurable: `LEASE_SECONDS=300` dev, `604800` prod.
- [ ] Cache is not enough to run forever; `next_verify_due_at` forces online verify.
- [ ] If verify fails after period and fail-closed enabled, app locks.
- [ ] Restarting server + `Kiểm tra lại bản quyền` recovers without re-entering key.
- [ ] Critical Tauri commands reject when license blocked.
- [ ] Clock rollback does not extend usage.
- [ ] UI Vietnamese text is consistent when UI language is Vietnamese.
- [ ] Tests cover server lease duration, client period expiry, UI recheck, Rust guard.

---

## Execution Handoff

Plan saved to `docs/superpowers/plans/2026-05-01-periodic-online-license-hardening.md`.

Recommended execution:

1. **Inline Execution** - tốt nhất cho task này vì nhiều file đang dirty và cần kiểm soát kỹ không đụng nhầm thay đổi hiện có.
2. **Subagent-Driven** - chỉ dùng nếu chia rõ ownership: server, Rust license core, UI/tests.
