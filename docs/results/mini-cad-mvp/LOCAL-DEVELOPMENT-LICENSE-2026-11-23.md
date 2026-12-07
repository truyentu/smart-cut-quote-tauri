# Local development license — 2026-11-23

**License issued and native dev client active.** User explicitly authorized creating a new license from this application's source after confirming that no service had been provisioned. This is a new local development issuer using the existing Worker and existing native license verification; it does not restore old credentials or alter production admission.

Evidence and local operations: `debug_output/cad-mvp/license-diagnostic-20261123/`.

## Confirmed diagnosis and provisioning

- Before provisioning, Windows listener query succeeded with zero listeners on 8787. TCP and public `/health` timed out. Workspace license-server dependencies, local vars/state and corresponding diagnostic-process environment names were absent. The exported-command guard runs before output I/O. This explains the prior localhost network refusal; no MiniCAD defect was established.
- Installed the existing lockfile with Node 24.22.3/npm 11.20.0: 85 packages, exit 0, scripts disabled. Installed Wrangler 4.84.1 help was inspected before invocation. `package.json`, lockfiles and the original `wrangler.toml` remain unchanged.
- Generated fresh Ed25519 credentials and a random admin secret in ignored local files. Key self-check passed. A separate ignored Worker config uses the existing entry point, separate local D1/KV identities and state. Original production binding IDs/configuration were not modified.
- Existing migration `0001_init.sql` applied locally: six statements, exit 0. Existing Worker started with `--local`, bound to 127.0.0.1:8787. No remote deployment, account login or production operation.
- Created one `development` license through the authenticated existing admin endpoint: 365 days, two machine slots (isolated diagnostic plus this development machine), 300-second runtime leases. Expiration is 2027-11-23 in Asia/Bangkok. Key and secrets are retained only in ignored local files, not this report.

## Verification

| Check | Observed result |
| --- | --- |
| Public health | 200, `ok: true` |
| Admin request without secret | 401 |
| Unknown license activation | 404 |
| Diagnostic activation and re-verification | 200 / 200 |
| Unbound fingerprint verification | 403 |
| Fresh Ed25519 signature and subject/fingerprint/plan/expiry | PASS |
| Altered signature | Rejected |
| Authenticated database license readback | Exactly one license, not revoked |
| Actual development-machine activation | 200, signed response verified |
| Matching native dev executable | Cargo exit 0, 1m16s; new executable, original executable hash unchanged |
| Native startup | Official Computer Use AX header shows the issued license and `License active` |

The native profile uses the documented `SCQ_LICENSE_DIR` test storage in an isolated folder. Its cache was provisioned from the real local `/activate` response after signature/claims validation, using the format in the existing `license_activate` command. Native startup independently validates the signature/fingerprint and rechecks online. No cache/trial reset, arbitrary Active-state assignment or guard removal was used. The original application license directory was not read or modified by the provisioning scripts.

The official Computer Use startup snapshot is `native-startup.json`, target window 2885214 from the returned dev executable path. The AX tree identifies `http://localhost:1420/` and `License active`. The accompanying frame was partially occluded by another app; native acceptance here is AX status plus signed-cache/service evidence, not an unoccluded screenshot claim. No UI input was sent to an activation/authentication dialog or to any original CAD session. The dev app remains open at its dashboard.

Build profile: localhost issuer, new public key, 300-second online checks, fail-closed true, `dev` channel. Cargo emitted two expected output-path warnings because `-o` selected a separate executable. Original executable SHA-256 remains `f9f9c068784f2857e8677416eca2360fda623dc34d1ae774cfe6df77d2c94674`; dev executable SHA-256 is `92c42dd7e6b761cef13848e29dc19290133b8e20e98493b5d536fd6807e11805`.

## Resume

After a machine restart, run `Start-LicenseService.ps1`, then `Start-DevClient.ps1` from the evidence folder. These launch existing installed components; the service uses its persistent local state and the app uses its separate license cache. Do not rerun key generation or cache provisioning over these files. The existing frontend service on port 1420 is also needed by this debug client. `license.local.json` holds the issued key; `.dev.vars` holds issuer/admin secrets. All are Git-ignored. Do not copy them into docs or commit them.

The already-running old executable embeds the old public key and cannot accept the new issuer. Use the dev executable/profile for follow-up verification. This local result unblocks retrying DXF publication under a changed prerequisite; **DXF output/reopen, Save/Save As, actual quote/Library DB Apply/restart, DWG corpus/AUDIT and production release remain unaccepted**. No MiniCAD test/source/config changes; prior full MiniCAD regressions remain retained. No file deletion, cleanup, staging, commit or agents. Disk became low during the build; no further heavy build/package/test job was started.
