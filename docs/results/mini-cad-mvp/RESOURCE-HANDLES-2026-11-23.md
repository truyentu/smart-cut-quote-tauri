# Styled DXF resource identity — 2026-11-23

Decision: **Supported writer identity PASS; native Export BLOCKED; dev session incident OPEN. Master incomplete.**

The implementation closes the automated writer limitation recorded as DISK-02 in the previous [checkpoint](CONTEXT-STYLE-GRAPH-2026-11-23.md). It preserves validated LAYER/LTYPE handles and HANDSEED across supported AC1015/AC1021 DXF edits. This does not certify loaded DWG/private graph identity or native Export/reopen of this revision.

## Native dev-session incident

**DEV-HMR-01 remains OPEN.** Editing the parser/writer while the existing native QA app used the Vite dev server caused its workspace tab/session metadata to reinitialize. The old window initially still exposed seven tabs, including prior dirty drawings; after settling it exposed only Drawing1 while the active seven-entity geometry remained visible. A subsequent Open in that old instance returned `CAD workspace is detached`.

The exact previous unsaved revisions/history cannot be certified recovered. This run must not claim preservation of the prior dirty tabs. The original window was left running; no guessed reconstruction, source-file overwrite or forced restart was performed. Disk source/fixture/executable pins remain intact. The observed scope is the dev hot-reload path; production behavior was not established. See [bug tracker](../../BUG_TRACKER.md).

## Implementation

- `dxfDocument.ts` retains resource identities after existing schema and duplicate-handle validation, for both rich and legacy input.
- `dxfStyles.ts` matches layers by stable in-session ID, including rename; supported linetypes use canonical names. Existing unused Dashed is retained.
- Only new resources/entities allocate handles, above the original maximum and at or above source HANDSEED. Geometry-only edits keep a low or final valid seed unchanged. Exhaustion refuses additions.
- Deleted/recreated layers receive new identities; no-op exports preserve bytes. The existing eligibility, native file I/O, DWG admission and license policies were not changed.

## Fresh verification

All evidence below is in `debug_output/cad-mvp/resource-handles-20261123/`.

| Verification | Result | Evidence |
| --- | --- | --- |
| Identity regression red phase | 8 expected failures before the fix; low-seed follow-up also failed before its correction | `red.log`, `low-seed-red.log` |
| Identity regression green phase | 10/10 PASS, exit0 | `green.log`, `green.exit.txt` |
| Final full MiniCAD suite | 47 files / 552 tests PASS, exit0, 303.36s | `full-minicad-final.log`, `.exit.txt` |
| Final product TypeScript | `tsc --noEmit` PASS, exit0 | `typecheck-final.log`, `.exit.txt` |
| Frontend build | PASS, exit0, isolated output; existing served/embedded assets untouched | `build.log`, `build.exit.txt`, `frontend-dist/` |
| Independent disk readback | 9 groups PASS | `verify-disk.mjs`, `disk-readback.json` |
| Native observations | 28 timestamped observations; fresh-process Open/edit PASS, Export blocked | `observations.json`, `native-outcome.json` |
| Ledger reconciliation | 35 rows: 18 PASS / 16 BLOCKED / 1 OPEN | `reconcile.mjs`, `case-ledger.json` |

Build emits the existing large-chunk warning; Vitest emits Node experimental localStorage warnings. Neither command failed. This is a frontend build, not a signed production Tauri package. Tests use real parser/writer export/reopen; native file dialogs and license admission remain separate evidence layers.

The independent artifact `writer-test-output.dxf` was produced create-only by the current-source pure writer. It retains Continuous=23, Dashed=24, layer0=25, CUT_NATIVE_FINAL=26 and HANDSEED=27. Only LINE14 endpoint group11 changes 50→57; all other raw pairs match the disposable input, including the three raw ByBlock style tokens. An independent dxf-parser read sees AC1021/mm, seven entities and the expected endpoint. This artifact is not a native Export receipt.

## Native acceptance boundary

A separately launched QA instance successfully opened the disposable seven-entity/two-layer input. Advanced Geometry Preview/Apply changed LINE endpoint50→57 while Properties retained raw ByBlock. Native Export then refused with **`License bị khóa: network error: verify status 403 Forbidden`**. The requested output was not created, so native Export/reopen remains BLOCKED.

Undo restored endpoint50 and the clean document. Only the agent-created QA instance and its console were closed normally; inventory confirmed the original window remained. No license workaround was attempted.

## Source safety and review

The two edited source modules were already untracked; before-images were retained instead of restoring them from Git. Self-review compared those before-images to the current modules and checked allocation, rename, delete/recreate, exhaustion, legacy conversion and byte-preserving no-op boundaries. No independent reviewer or agent was used under the user's no-delegation instruction.

Five prior fixture/executable/unmodified-module SHA256 pins remain unchanged. The other two prior pins are the intentional parser/writer edits. The disposable native input is identical to its pinned ByBlock source. Native tracked-worktree status is unchanged. No staging, commit, cleanup, deletion or source drawing overwrite was performed. Session-metadata preservation failed as described above.

## Remaining work

1. Diagnose and fix DEV-HMR-01 with reproducible dev-session ownership tests; certify dirty tabs/history across module reload before another live-source update against a dirty QA app.
2. Repeat native styled Export/reopen with the new writer when valid license admission is available.
3. The previous 15 external/integration BLOCKED cases remain individually retained: loaded DWG graph/Save integration, independent CAD evaluator, four missing provenanced corpus groups, regeneration/roundtrip/AUDIT/text/private-context checks, production service/configuration, signing and clean-machine validation.

The [current slice ledger](RESOURCE-HANDLES-CASE-LEDGER-2026-11-23.md) includes those 15 retained blockers, the new native Export blocker and the HMR issue. Its counts are not a recomputation of historical full-contract totals. Historical ledgers remain unchanged.
