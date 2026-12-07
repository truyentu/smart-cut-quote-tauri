# Mini CAD debug bundle inspection — 2026-11-22

Supported Tauri CLI 2.9.4 debug packaging produced unsigned NSIS and MSI artifacts, both exit 0. Actual MSI payload readback found a resource-path defect: converters install under `_up_/_up_/binaries/`, while the unchanged Rust consumers resolve `binaries/`. The runtime resource contract is **FAIL**, with an intentional RED assertion retained. This checkpoint completes the packaging probe, not installer or production acceptance.

[Plan](../../plan-mini-cad-debug-bundle.md) | [Master](../../plan-mini-cad-completion.md). Evidence: `debug_output/cad-mvp/debug-bundle-20261122/`.

## Commands and artifacts

From `smart-cut-quote/`, existing local toolchain/cache and `CARGO_NET_OFFLINE=true`, existing standalone target:

```text
node node_modules/@tauri-apps/cli/tauri.js bundle --debug --bundles nsis --ci --no-sign --config <relative-probe.config.json>
node node_modules/@tauri-apps/cli/tauri.js bundle --debug --bundles msi --ci --no-sign --config <relative-probe.config.json>
```

The retained override is the prior relative embedded-frontend probe. No frontend/Rust build, installer execution, signing, download, installation or cleanup occurred.

| Artifact under `debug_output/standalone-native-target/debug/bundle/` | Bytes | SHA-256 |
| --- | ---: | --- |
| `nsis/SmartCut - A product of T2N Group_0.1.0_x64-setup.exe` | 32852708 | `ddb6f2a01df0197de9c386a13af87e8df93f4b4f6bd3dc10fe665bd2c13dc3e4` |
| `msi/SmartCut - A product of T2N Group_0.1.0_x64_en-US.msi` | 44429312 | `5c9b9cdd001039cc4b83a044af2992b0b87c4c9032cef3264468c8e7a2c6fc7b` |

Both Authenticode statuses are `NotSigned`. The four variables actually consumed by `sign-windows-artifacts.ps1` are absent; presence flags only were recorded. Minimum monitored disk headroom: NSIS 3,104,153,600 bytes; MSI 3,075,035,136 bytes. No guard triggered.

## Executable marker and preservation

Tauri legitimately patches its three-byte bundle marker at file offset 42003720: original `UNK`, NSIS `NSS`, MSI `MSI`. The cached `tauri-utils-2.8.0/src/platform.rs` implementation is pinned. Initial `inputsConsistent:false` diagnostics remain in both result files. Normalizing only these three bytes reproduces the full original executable hash; no other byte changed.

Patched EXEs and exact original are retained separately. After each bundle the original target EXE was restored to SHA `a0086289831d1aa1f161a7ea30f288f3c620c84d07eff70dfe940b55ced91b6e`. Restoration also accounts for its Cargo hardlink. This is documented bundle-marker handling, not a change to application code.

## Actual payload and regression

Cached WiX `dark.exe` 3.14.1.8722 performed read-only decompile/CAB extraction, exit 0, with `-notidy` and a retained temporary directory. Seven DARK1059 UI/ControlEvent warnings remain in the logs. They do not establish installer UI correctness.

| MSI installed relative path | SHA-256 |
| --- | --- |
| `smart-cut-quote.exe` | `c57c6fe008860d21dbc77b501813c9d661d023bc8726d167cce1fbfdd6a99661` |
| `_up_/_up_/binaries/dxf-converter.exe` | `d27db1e02f70606a74db7145c1ad2b7892b2818073e4f3c09e799153f6c044ad` |
| `_up_/_up_/binaries/sparrow-cli.exe` | `dd050472acba6d6837ea72ec518db3fe0ca9acfe57bfdf8d84b0ea7a3d1bd8d8` |
| `resources/oda/README.md` | `2417fe9dd7b572aaa576da5cb368c968cc181f70f6aeb8bc650c4869cf56292a` |

All four payload hashes match the pinned inputs or expected MSI-marked EXE. ODA has only a README, no engine. NSIS generated script confirms the same incorrect converter destination; NSIS compressed payload was not independently extracted.

`inspect_payload.py --require-runtime-paths` exits 1 with `Installed payload is missing resource paths required by existing Rust resolvers`. The array resource config preserves relative parent components as `_up_`; this conflicts with the protected runtime consumers. Next local slice: explicit source-to-target mapping in the unprotected packaging config, then fresh isolated bundles and actual MSI path/hash readback. Preserve this failed package evidence.

## Audit and remaining gates

`node debug_output/cad-mvp/debug-bundle-20261122/audit.cjs --docs` verifies checkpoint reconciliation plus 372 frontend, 29 native, 551 protected and 15 older protected pins, HEAD/index, clean R42, prior ledgers/images/reports, fixtures/outputs/assets, 660 tool files, three resource files, installers, marker-only differences and exact restoration. Historical status bytes are retained as a suffix. No GUI observations or screenshots were taken in this slice.

Original matrix stays **20 PASS / 10 NOT_RUN**, all 46 full function contracts NOT_RUN. Prior 509 MiniCAD/typecheck/plain frontend build results retain their identical-source scope; no unrelated suite rerun. Whole-product database failures remain historical and open. Production build/channel/signing, runtime engines, install/restart/clean machine, selected publication/license/actual DB, and independent native DWG corpus/private context/regeneration/loaded graph/Save remain incomplete. User has no external CAD environment; local Rust exists. No security/license/vendor/core changes, agents, staging or commit.
