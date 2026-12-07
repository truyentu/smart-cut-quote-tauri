# Mini CAD bundle resource mapping — 2026-11-22

The converter packaging-path regression is fixed in `smart-cut-quote/src-tauri/tauri.conf.json`. Fresh debug NSIS and MSI packaging both exit 0. The unchanged regression assertion fails on the old actual MSI readback (RED exit 1), then passes on the new actual MSI readback (GREEN exit 0). Both converter paths now match the protected Rust consumers.

[Plan](../../plan-mini-cad-resource-mapping.md) | [Master](../../plan-mini-cad-completion.md) | [Original defect](DEBUG-BUNDLE-2026-11-22.md). Evidence: `debug_output/cad-mvp/resource-mapping-20261122/`.

## Change and reference

Only `bundle.resources` changes from an array to an explicit source-to-target map:

```json
{
  "../../binaries/dxf-converter.exe": "binaries/dxf-converter.exe",
  "../../binaries/sparrow-cli.exe": "binaries/sparrow-cli.exe",
  "resources/oda/": "resources/oda/"
}
```

The installed CLI schema supports maps. Cached `tauri-utils` 2.8.0 `resources.rs` and its directory-map tests confirm nested directory preservation; map globs flatten matched files, so ODA uses a directory mapping. These references are pinned. Parsed config comparison asserts every other field remains unchanged. Inline diff review confirms this scope; no independent reviewer agent was used, per project instruction.

Protected Rust resolvers continue to request `binaries/dxf-converter.exe` and `binaries/sparrow-cli.exe`. Converter/vendor bytes, security/license, frontend and Rust code remain unchanged. ODA still contains only README, no engine.

## Fresh packages

Existing CLI 2.9.4 `bundle --debug --bundles <nsis|msi> --ci --no-sign --config <prior relative-probe.config.json>` packaged the already accepted debug executable. `CARGO_TARGET_DIR=debug_output/resource-map-native-target` contains a separate copied EXE, avoiding mutation of the prior target/hardlink. No fresh frontend/Rust or production build is claimed.

| New artifact under `debug_output/resource-map-native-target/debug/bundle/` | Bytes | SHA-256 |
| --- | ---: | --- |
| `nsis/SmartCut - A product of T2N Group_0.1.0_x64-setup.exe` | 32847746 | `b8b692bbddf8815466ac60a2559844e5e936e11d662c5d9b7c541f4b0150e93a` |
| `msi/SmartCut - A product of T2N Group_0.1.0_x64_en-US.msi` | 44433408 | `93aee8eec3fcb8e024810ee7861f0fab2173509909b50562e6224464ad74b4bc` |

Both are `NotSigned`. Minimum monitored free space: NSIS 3,127,754,752 bytes; MSI 2,997,018,624 bytes. No disk/download guard fired. The exact three-byte Tauri marker changes are retained and proven against the original complete-file hash; isolated target restored to `a0086289831d1aa1f161a7ea30f288f3c620c84d07eff70dfe940b55ced91b6e` after each run. Initial marker-drift diagnostics remain intact. Earlier standalone EXE and defective packages remain byte-for-byte preserved.

## Readback and limits

Read-only cached WiX dark.exe extraction exit 0, with temp/logs retained. The same seven DARK1059 UI warnings remain; installer UI was not run. Four application files have exactly these installed relative paths:

| MSI path | SHA-256 |
| --- | --- |
| `smart-cut-quote.exe` | `c57c6fe008860d21dbc77b501813c9d661d023bc8726d167cce1fbfdd6a99661` |
| `binaries/dxf-converter.exe` | `d27db1e02f70606a74db7145c1ad2b7892b2818073e4f3c09e799153f6c044ad` |
| `binaries/sparrow-cli.exe` | `dd050472acba6d6837ea72ec518db3fe0ca9acfe57bfdf8d84b0ea7a3d1bd8d8` |
| `resources/oda/README.md` | `2417fe9dd7b572aaa576da5cb368c968cc181f70f6aeb8bc650c4869cf56292a` |

Hashes and byte sizes match the pinned inputs/expected MSI-marked EXE. `inspect_payload.py` is byte-identical to the RED script. Exact-path assertion GREEN establishes the MSI resource layout; generated NSIS script independently shows the correct three destinations and no old converter destinations. NSIS compressed payload was not extracted. No installer, converter runtime, upgrade/uninstall, clean-machine or end-to-end installed application workflow was executed in this slice.

## Preservation audit and open work

`node debug_output/cad-mvp/resource-mapping-20261122/audit.cjs --docs` verifies 372 frontend pins; 28 unchanged native/build inputs plus the one config-only exception against its retained before snapshot; 551 protected and 15 older protected pins; HEAD/index and clean R42; 25 preceding packaging artifacts/documents; 660 cached tool and three resource hashes; prior fixtures/outputs/assets/EXEs/verification/ledgers/images; marker-only changes/restoration; package metadata; RED/GREEN; historical status suffix and unchanged matrices.

No GUI observations this slice. Original matrix stays **20 PASS / 10 NOT_RUN**, all 46 full function contracts NOT_RUN. Prior 509 MiniCAD/typecheck/plain frontend build evidence retains its unchanged application-source scope; it does not prove a new native build with the edited config. Production channel/signing/build, actual install/restart/engines, selected publication/license/actual DB, remaining manual cases, and independent DWG corpus/private context/regeneration/loaded graph/Save remain incomplete. User has no independent CAD environment; local Rust is available. No agents, staging, commit, install, download, source-file write or cleanup.
