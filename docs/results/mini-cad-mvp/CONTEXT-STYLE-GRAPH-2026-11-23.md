# Context / Tolerance / ByBlock / Native Graph acceptance — 2026-11-23

Decision: **BOUNDED_LOCAL_PASS_EXTERNAL_OPEN. Master incomplete.** The approved sequence was executed through all locally available stages. External DWG/AUDIT and production admission retain specific missing dependencies. No product code, license policy, source drawing or native admission policy was changed.

The [per-case ledger](CONTEXT-STYLE-GRAPH-CASE-LEDGER-2026-11-23.md) contains **70 rows: 54 PASS, 1 LIMITATION, 15 BLOCKED**. These are cases in this checkpoint, not a replacement or recomputation of the historical 46 frozen full contracts. Individual Rust tests, corpus inventory, native UI and external dependencies are deliberately labeled by evidence layer.

## Fresh verification

| Verification | Result | Evidence |
| --- | --- | --- |
| Full MiniCAD regression | 46 files / 542 tests PASS, exit0, 270.92s | `minicad-tests.log` |
| Native internal document/graph/raw filing | 32/32 PASS, exit0: transactions11, references7, raw filing14 | `native-graph-tests.log` |
| Corpus admission guards | 8/8 PASS, exit0 | `corpus-tests.log` |
| Independent DXF readback | 10 groups PASS, exit0 | `verify-readback.mjs`, `disk-readback.json` |
| xref writer probe | external=true and xref name refused before entity serialization | `xref-writer-probe.ts`, `.log` |
| Native Windows observations | 99 timestamped AX snapshots | `observations.json` |
| Source preservation | All7 SHA256 pins unchanged; native tracked worktree still clean | `baseline-hashes.json`, `disk-readback.json`, `native-status-before/after.txt` |

All filenames above are relative to `debug_output/cad-mvp/context-style-graph-20261123/`. Reproduction commands:

```powershell
# From smart-cut-quote/
node node_modules/vitest/vitest.mjs run src/components/mini-cad --maxWorkers=1 --no-file-parallelism

# From .worktrees/cad-p0/
python scripts/cad-p0.py test --manifest-path crates/cad-p0/Cargo.toml --locked --offline --test transactions --test references --test raw_filing_preservation -- --test-threads=1
python scripts/cad-p0.py test --manifest-path crates/cad-p0/Cargo.toml --locked --offline --test fixtures -- --test-threads=1

# From project root
node debug_output/cad-mvp/context-style-graph-20261123/verify-readback.mjs
node debug_output/cad-mvp/context-style-graph-20261123/reconcile.mjs
```

## Native context and numeric boundary results

CTX-01 selection change invalidates a valid Transform Preview and disables Apply; Cancel leaves7 entities and no committed history. CTX-02 switching away/back discards pending ARC points/candidate. CTX-03 selection change discards staged General Properties without a partial write.

CTX-04 input-focused Ctrl+Z first clears the CAD draft; the next Ctrl+Z undoes the committed ARC and Ctrl+Shift+Z restores it. This records command-draft-first behavior, not ordinary text-editor Undo semantics. CTX-05 Layer Manager filter text `UNDO`, Enter and Close do not execute a CAD command or change the clean7-entity/1-selected document/history. Other modal combinations are not inferred from this case.

TOL-01 ARC points `(0,0),(0.01,0),(0.005,h)`: h=9.9e-8 refuses with two accepted points retained; correction h=1.01e-7 previews/commits. Independent disk geometry: center `(0.005,-123.76237618712379)`, radius123.76237628812378, CCW angles90.002314749492→90 degrees. The below-threshold Preview did not expose a specific diagnostic; refusal evidence is disabled Accept and absent geometry candidate.

TOL-02 Circle3P `(0,0),(1000,0),(0.001,h)`: h=9.9e-7 refuses, h=1.01e-6 previews/commits. Disk center `(500,-495049.0099004851)`, radius495049.2624006732. TOL-03 Circle2P `(999999.9998,999999.9998)` to `(1000000,999999.9998)` succeeds after rejecting an endpoint x=1000000.0001; disk center x=999999.9998999999 and radius0.00010000000474974513 retain actual input floating-point precision.

All three entities were exported and reopened natively as a clean3-entity document. The Windows Save picker did not adopt a UIA `set_value` filename change: the actual successful output was the previously nonexistent `debug_output/cad-mvp/native-ctl-recheck-20261123/Drawing4-copy.dxf`. This actual path was observed on native reopen and its bytes were copied create-only to the current evidence directory as `tolerance-export.dxf`. No existing file was overwritten. Subsequent file Open used normal focused text entry.

## ByBlock/xref results and export limitation

A disposable7-entity fixture based on the pinned styled export changes only LINE14 style codes to62=0,6=BYBLOCK,370=-2 and removes its truecolor420 override. Native UI displays all three fields as `ByBlock (preserved)` and the existing color option is disabled for new assignment; inheritance is visibly unresolved, not guessed.

Advanced Geometry changes LINE14 endpoint `(50,20)`→`(55,20)` through Preview/Apply/Undo/Redo. Native Export and reopen preserve all three raw ByBlock tokens, entity handle14, count and other entities. Independent parser/raw checks confirm the changed endpoint, unchanged entity code pairs/handles and unchanged layer/linetype semantics.

**DISK-02 LIMITATION:** an initial stricter all-record identity assertion failed because styled Export intentionally regenerates LTYPE/LAYER resource handles and HANDSEED (`dxfStyles.ts:71–79`). Four resource handles change23/24/25/26→27/28/29/2A and HANDSEED27→2B. The finalized readback checks verify entity identity, style/resource semantics, uniqueness and valid HANDSEED; they do not certify full native graph identity. The initial assertion and resulting scope correction are retained explicitly in `disk-readback.json`.

Separate disposable xref-name `REF|0` and flags16 fixtures are rejected at native Open with explicit diagnostics. Returning to the existing document retains7 entities, LINE14 selection/endpoint55/ByBlock and clean idle history. Component/model whole-set guards and a direct current-source writer probe pass separately. These are refusal contracts; xref editing, attachment, INSERT/BLOCK inheritance resolution and loaded native Save are not enabled.

## Native graph scope

The ledger gives each of the32 Rust tests a separate row. Generated-profile DocumentSession full-snapshot Undo/Redo, saved state, batch failure, cross-session/stale epoch, no-op/Redo, preview Cancel, Delete owner membership/identity, history limits, branch identity and invalid/locked targets pass. Read-only graph inventory detects inbound DIMASSOC/Hatch/XRecord/XData, dangling references, duplicate membership, cycles, binding mismatches, unknown coverage and unsupported versions. Selected raw filing families pass one/two-pass codec checks.

Loaded DWG and unknown references remain deliberately refused by the draft session. These isolated native tests are not a production frontend integration or independent CAD semantic/regeneration certification. GR-INTEGRATION-01/02 remain BLOCKED pending preservation admission; the loaded native Save guard was not changed.

## Remaining dependencies, individually recorded

- DWG-01: no AutoCAD/BricsCAD/ODA evaluator found in PATH, standard uninstall registry or the Autodesk directory executable scan. Installed PowerMill/PowerShape folders do not establish a DWG AUDIT capability.
- Corpus: all15 retained file hashes/signatures/sizes verify;4 files have external-acceptance provenance, covering2/6 required groups. Missing: `r2018-geometry`, `r2018-annotation`, `r2018-opaque`, `r2013-metadata`. Eight Rust tests confirm corpus requirements cannot be weakened.
- DWG-03: original baseline/regeneration, independent open-save-reopen comparison, AUDIT, text/font/fit behavior and private-context/DIMASSOC/companion/BTag/annotation viewport evidence each have their own BLOCKED row.
- PROD-01/02: all9 checked production/signing variables absent; existing build script refuses at `SMARTCUT_RELEASE_CHANNEL` before build/signing/network. Three inspected EXEs are NotSigned. Guard refusal passes; build/signing admission does not.
- PROD-03: no independent clean Windows target or signed production package is provisioned. No credentials, certificate, service or security-policy workaround was created.

## Retained state

No source Save, cleanup, deletion, commit, staging or app restart. The original two dirty tabs remain; scratch Drawing4 and edited ByBlock fixture also remain dirty in memory. Clean tolerance and ByBlock copies were opened in additional tabs; active ByBlock copy is clean7 entities/1 selected with endpoint55 and preserved ByBlock. Original styled export remains clean. The isolated native tracked worktree is unchanged; seven source/fixture/executable pins match baseline. No new product defect was demonstrated, so no product build/typecheck was required for this evidence-only slice.
