# License Build And Periodic Verify Test

## Dev build - 5 minute online verify

Use this profile when testing anti-crack behavior locally:

```powershell
cd E:\DEV_CONTEXT_PROJECTs\smart-cut-quote-tauri\license-server
$env:LEASE_SECONDS='300'
npx wrangler dev --ip 127.0.0.1 --port 8787
```

```powershell
cd E:\DEV_CONTEXT_PROJECTs\smart-cut-quote-tauri\smart-cut-quote
$env:PATH='C:\Users\brand\.cargo\bin;' + $env:PATH
$env:LICENSE_SERVER_URL='http://127.0.0.1:8787'
$env:LICENSE_CHECK_INTERVAL_SECONDS='300'
$env:LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR='true'
npm run tauri build
```

Expected behavior:

- License key can be valid for a long period, for example 1 year.
- Runtime lease is short: 300 seconds in this dev profile.
- After the period, the app must verify online with the license server.
- If verify fails and fail-closed is enabled, the app locks.
- When the server is available again, use `Kiểm tra lại bản quyền` to unlock with the cached key.

## Production build - 1 week online verify

```powershell
cd E:\DEV_CONTEXT_PROJECTs\smart-cut-quote-tauri\smart-cut-quote
$env:PATH='C:\Users\brand\.cargo\bin;' + $env:PATH
$env:LICENSE_SERVER_URL='https://<worker-domain>'
$env:LICENSE_CHECK_INTERVAL_SECONDS='604800'
$env:LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR='true'
npm run tauri build
```

Expected behavior:

- Runtime lease lasts 7 days.
- User must connect to the license server at least once per period.
- Cache alone is not enough to run forever because `next_verify_due_at` forces online verification.
- Rust-side guards block paid DXF/DWG/nesting commands when license state is blocked.

## Release hardening

- Normal Windows app runs store `license_cache.bin` encrypted with DPAPI.
- Test runs can set `SCQ_LICENSE_DIR` to use readable `license_cache.json`.
- Release Rust builds use `strip = "symbols"`, thin LTO, one codegen unit, and `panic = "abort"`.
- `npm run build` obfuscates JavaScript assets after Vite build.
- Use `npm run build:no-obfuscate` only for local debugging.

## Production license server binding

Production app builds must use:

- `LICENSE_SERVER_URL=https://<production-worker-domain>`
- `SMARTCUT_LICENSE_PUBLIC_KEY=<production-ed25519-public-key>`
- `LICENSE_CHECK_INTERVAL_SECONDS=604800`
- `LICENSE_FAIL_CLOSED_ON_VERIFY_ERROR=true`
- `SMARTCUT_RELEASE_CHANNEL=production`

The private Ed25519 key only lives in Cloudflare Worker secrets. It must never be committed or embedded in the app.
