# Local development license provisioning

User authorization: create a new license using this application's source code. This provisions the existing Worker/API; it adds no alternate licensing implementation. Execute inline, without agents or commits.

## Scope

Use the existing license-server Worker, fresh Ed25519 credentials and admin secret, loopback-only runtime, independent local D1/KV state and a development license. Secrets remain in ignored local files. Preserve the original production configuration, public-key default, application cache, native executable, open CAD sessions and all prior evidence. A new dev client must be built with the fresh public key to use this issuer; changing a shell variable cannot change an already running executable.

## Tasks

- [x] Install the locked license-server dependencies using the existing Node/npm tools; record command/exit and available disk. Do not remove files or replace lockfiles. Evidence: 85 packages, npm exit 0, Node 24.22.3; `npm-ci.log`.
- [x] Inspect installed Wrangler help; generate new local credentials without printing private material; create an ignored local configuration and persistent dev state. Wrangler 4.84.1; fresh key self-check PASS; `config-provisioning.json`.
- [x] Apply the existing schema to local state and start the existing Worker on 127.0.0.1:8787. Verify `/health` and unauthenticated admin rejection. Migration exit 0; health 200/admin 401.
- [x] Create a development license through the authenticated existing admin API. Verify activation, signed token and re-verification with an isolated diagnostic fingerprint; retain only sanitized results in reports and credentials in ignored files. `license-verification.json`: activate/verify 200, unbound 403, invalid key 404, signature/tamper checks PASS.
- [x] Prepare/build the dev client with the matching public key when disk/toolchain permit. Do not overwrite the running binary or reset its cache. Record separately whether a license was issued, service verified, client built, native activation observed and DXF output accepted. Cargo exit 0; separate executable; native AX `License active` and online cache refresh observed. DXF output NOT_RUN on this profile.
- [x] Update checkpoint/gates with exact evidence and remaining steps. Existing MiniCAD tests/build results do not prove activation or DXF publication. Report: `docs/results/mini-cad-mvp/LOCAL-DEVELOPMENT-LICENSE-2026-11-23.md`; audit checks all 547 unchanged pins.

## Verification

Cryptographic verification must use the newly generated public key and check returned subject/fingerprint, expiration and plan. Admin access without a secret must return 401. Wrong/unregistered keys must not activate. HTTP success alone is insufficient. Never publish private keys/admin secrets or use the repository's deterministic test signing key as the new issuer.

Keep the original 547 source/config/spec/fixture pins unchanged unless a demonstrated product fix becomes necessary. If dependencies or client build cannot fit, preserve partial work and report the specific capacity gate; do not clean user files.
