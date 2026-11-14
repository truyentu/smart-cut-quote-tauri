# License Periodic Verify Test Log

Date: 2026-05-01

## Automated Verification

- `license-server`: `LEASE_SECONDS=300 npx vitest run`
  - Result: PASS, 5 files / 17 tests.
- Rust license tests: `cargo test --test license_verify --test license_config --test license_scheduler`
  - Result: PASS, 9 tests.
- UI license tests: `npm run test -- src/components/License/__tests__/ActivationDialog.test.tsx src/services/__tests__/licenseService.test.ts src/components/License/__tests__/LicenseStatusBadge.test.tsx`
  - Result: PASS, 3 files / 9 tests.
- Frontend build: `npm run build`
  - Result: PASS, Vite chunk-size warning only.
- Tauri build, dev anti-crack profile:
  - `LICENSE_SERVER_URL=http://127.0.0.1:8787`
  - `LICENSE_CHECK_INTERVAL_SECONDS=300`
  - `LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR=true`
  - `SMARTCUT_LICENSE_PUBLIC_KEY` from `license-server/.dev.vars`
  - Result: PASS after closing an already-running `smart-cut-quote.exe` that held the release binary.

## Manual E2E Items Still To Run

- Activate with a valid key and confirm `License hợp lệ`.
- Wait 5 minutes with server running and confirm lease refresh.
- Stop server, wait next period, confirm app locks.
- Restart server, click `Kiểm tra lại bản quyền`, confirm unlock without re-entering key.
- Test clock rollback on a disposable machine/profile.
- Test copying cache to another user/machine.
