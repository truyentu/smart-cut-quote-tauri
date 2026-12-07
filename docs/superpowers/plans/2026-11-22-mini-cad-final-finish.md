# MiniCAD Final Finish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline execution) to execute this plan task-by-task with verification checkpoints. Steps use checkbox syntax and must be updated only when the named evidence exists.

**Goal:** Hoàn tất toàn bộ phần MiniCAD còn mở trong phạm vi có thể kiểm chứng, tách rõ DXF profile đã đủ bằng chứng khỏi các gate native DWG/Save/release còn phụ thuộc môi trường bên ngoài, và kết thúc bằng một quyết định release có truy vết.

**Architecture:** Giữ React/Konva + Zustand + TypeScript làm editor/session layer; giữ immutable document snapshots, per-document revision/history và managed-copy DXF persistence. Native DWG chỉ được nối vào khi preservation/corpus/independent-AUDIT gate đạt; không dùng DXF projection để tuyên bố DWG preservation. Mọi thao tác async đều bind theo document ID + revision, mọi publish đều stage → flush → reread → verify → publish.

**Tech Stack:** React 19, TypeScript 5.8, Zustand, Konva, Vitest 4, Testing Library, Vite 7, Tauri 2/Rust hiện có, Computer Use official Sky target HWND 329284, PowerShell, portable Git.

**Execution review (2026-11-22):** User selected inline execution. Retain the current `codex/mini-cad-completion-20261122` branch and untracked MiniCAD files. The installed Vitest 4.1.1 supports `--maxWorkers=1 --no-file-parallelism`; old `poolOptions` commands below have been corrected. Existing passing checks are reused when source-identical; no redundant whole-suite reruns are required. Task 4 must reconcile already accepted native branches before repeating them. Task 6 is dependency-gated by successful native publication in Task 5; it must not relabel Export as Save. Task 3 uses existing injected `DxfIO` and deferred promises in tests, not the illustrative nonexistent API from the initial plan.

---

## 0. Baseline, scope lock và evidence ledger

**Files:**
- Read: `docs/PROJECT_STATUS.md`
- Read: `docs/plan-mini-cad-completion.md`
- Read: `docs/mini-cad-mvp-acceptance-matrix.md`
- Read: `docs/APPROVALS.md`
- Create: `docs/results/mini-cad-mvp/FINAL-FINISH-BASELINE-2026-11-22.md`
- Create/append: `debug_output/cad-mvp/final-finish-20261122/`

- [x] Chụp baseline source/config/fixture hashes bằng portable Git và SHA-256, không staging/commit/delete. Evidence: `debug_output/cad-mvp/final-finish-20261122/baseline-hashes.json` (547 pins), `baseline-git-status.txt`.

Run from `smart-cut-quote-tauri`:

```powershell
$git = 'C:\Users\Kamira\.agents\tools\git\cmd\git.exe'
& $git status --short --branch
Get-FileHash 'smart-cut-quote/src/pages/MiniCad.tsx','smart-cut-quote/src/components/mini-cad/workspaceSession.ts','smart-cut-quote/src/components/mini-cad/dxfFileSession.ts' -Algorithm SHA256
```

Expected: branch/status/hashes được lưu; working tree dirty hiện tại được giữ nguyên.

- [x] Ghi inventory hiện tại vào baseline: **20 PASS / 10 NOT_RUN**, **46 full contracts NOT_RUN**, Selection/Snap focused **20/20 PASS**, File/session acceptance **47/47 PASS**, DXF destination/workspace **21/21 PASS**, TypeScript exit 0, `build:plain` exit 0; full suite worker-default hang là **không phải** PASS/FAIL.

- [x] Tạo bảng ledger tại `docs/results/mini-cad-mvp/FINAL-FINISH-BASELINE-2026-11-22.md`, giữ nguyên case-level matrix snapshot và hashes để đối chiếu.

- [x] Chạy self-review scope: không thêm Text/Dimension/Hatch/Block/Fillet/Chamfer/Array/Stretch; không đổi approval registry; không claim opaque/native UUID khi UI không expose.

**Gate:** Không được chuyển sang implementation nếu baseline thiếu hash, status hoặc provenance.

---

## 1. Ổn định full MiniCAD automated suite

**Files:**
- Read/modify only if required by failing evidence: `smart-cut-quote/vitest.config.ts`
- Test inventory: `smart-cut-quote/src/components/mini-cad/__tests__/`
- Create: `docs/results/mini-cad-mvp/AUTOMATED-SUITE-FINAL-2026-11-22.md`

- [x] Đọc config Vitest và liệt kê 42 test files hiện hành; không dùng lệnh tổng đang treo làm bằng chứng.

- [x] Chạy full MiniCAD suite với một worker và từng file tuần tự. Latest 2026-11-23: 44 files/527 tests PASS, exit 0; `save-final-minicad-tests.log`:

```powershell
node node_modules/vitest/vitest.mjs run src/components/mini-cad --maxWorkers=1 --no-file-parallelism --reporter=verbose
```

Expected: process thoát, có summary PASS/FAIL và không timeout do worker spawn.

- [x] Kiểm tra CLI thực tế: Vitest 4.1.1 hỗ trợ `--maxWorkers=1 --no-file-parallelism`; default pool là forks. Không dùng `poolOptions` đã lỗi thời.

- [ ] Dùng kết quả từng file trong full suite cho các nhóm `workspace|session|fileRequestOwnership|dxfOpenFlow|dxfFileSession|dxfDestination|selectionSnap|precision|curves|transform|layers|quote`; chỉ chạy lại nhóm khi có failure hoặc source thay đổi.

- [ ] Nếu có FAIL, áp dụng systematic debugging: tái hiện bằng một file test duy nhất, ghi RED output, sửa tối thiểu ở đúng module, rồi chạy lại file và nhóm phụ thuộc. Không sửa source chỉ để làm matrix xanh.

- [ ] Chạy typecheck/build:

```powershell
npm exec tsc -- --noEmit
npm run build:plain
```

Expected: cả hai exit 0; build report số module và output directory.

- [ ] Ghi report PASS/FAIL theo từng command; không gộp “suite hang” thành PASS.

**Gate:** Task 1 chỉ PASS khi focused suite, typecheck và build có exit code rõ ràng. Test failure chưa được sửa giữ FAIL và chặn release.

---

## 2. Native local acceptance còn thiếu: Selection/Snap/Cancel

**Files:**
- Read/modify only for confirmed defect: `smart-cut-quote/src/components/mini-cad/pointerSelection.ts`, `pointSnap.ts`, `SnapSettingsDialog.tsx`, `MiniCadCanvas.tsx`, `session.ts`
- Tests: `selectionSnap.test.tsx`, `precisionModes.test.tsx`, `precisionInput.test.tsx`
- Evidence: `docs/results/mini-cad-mvp/SELECTION-SNAP-FINAL-2026-11-22.md`
- Debug output: `debug_output/cad-mvp/selection-snap-final-20261122/`

- [ ] Reinitialize official Sky target HWND 329284; record client size/DPI and source fixture hash before input.

- [ ] Verify Shift add/toggle/remove with three visible entities. Evidence must show selection count and final source unchanged after cleanup. If held Shift cannot be represented by Computer Use, record `NOT_RUN` with the exact input limitation.

- [ ] Verify Center override consumption/reset during a real point prompt. A successful override must be consumed exactly once; Escape/Back must clear pending override and leave committed history unchanged.

- [ ] Verify hover/live snap overlay and mid-drag Escape/cancel only when the runtime exposes both pointer move and held input. Coordinate click errors or missing geometry are evidence of tool limitation, not product PASS.

- [ ] Repeat at compact viewport, maximized viewport, pan offset and available DPI. Record actual observed size; do not claim exact unavailable resize.

- [ ] Run focused automated selection/snap tests after native observations. Expected: existing 20/20 remains PASS or a specific regression is diagnosed.

- [ ] Restore original fixture to 4 entities, 0 selected, current layer CUT, Select tool, empty command, Advanced Properties closed; close disposable copies and record final screenshot/hash.

**Gate:** Only promote native cases whose input path and postcondition are both observable. Unsupported Shift/held-input/hover cases remain NOT_RUN.

---

## 3. Native file/session async fault and revision branches

**Files:**
- Read/modify only for confirmed defect: `smart-cut-quote/src/components/mini-cad/useCadFiles.ts`, `dxfFileSession.ts`, `workspaceSession.ts`, `CadFileDialogs.tsx`, `CadCloseDialog.tsx`
- Tests: `fileRequestOwnership.test.tsx`, `dxfFileSession.test.ts`, `exportClose.test.tsx`, `exportCloseUi.test.tsx`, `dxfOpenFlow.test.tsx`
- Evidence: `docs/results/mini-cad-mvp/FILE-SESSION-FAULT-REVISION-2026-11-22.md`

- [x] Retain existing private test-only `DxfIO` injection and deferred promise controls. `dxfFileSession.test.ts` covers returned/disk/source-after/path/write failures; no production injection hook is added.

- [x] Audit existing failure invariants in `dxfFileSession.test.ts`, `exportClose.test.tsx`, `exportCloseUi.test.tsx` and `.acceptance/file-session-async-20261122.test.tsx`. The original illustrative `exportCopy({fault: ...})` API does not exist; use the actual injected `DxfIO`/session API. Add RED tests only for a demonstrated missing invariant, then implement the minimal correction.

- [x] Automated acceptance covers delayed A→B→A open results, stale close confirmation after revision R+1, canceled picker, malformed input, valid retry after Escape, and newer revision arriving while export is pending.

- [x] Focused acceptance isolated: 47/47 tests, 4 files, exit 0; native timing/fault assertions remain NOT_RUN.

- [ ] Attempt native fault/timing only if the supported runtime provides the injection path. If no supported native injection exists, mark the native rows `NOT_RUN` and retain automated PASS as supplementary evidence.

- [ ] Verify failed/canceled operations leave source open and source bytes unchanged; close only the disposable copy after evidence capture.

**Gate:** No stale result may publish to a different document/revision. Native fault rows without supported injection remain NOT_RUN.

---

## 4. Remaining native Curves/Transforms/Layers branches

**Files:**
- Read/modify only for confirmed defect: `curveGeometry.ts`, `CurvePanel.tsx`, `transformGeometry.ts`, `transformController.ts`, `layerDocument.ts`, `layerController.ts`, `AdvancedPropertiesPanel.tsx`
- Tests: `curvesRuntime.test.tsx`, `curveGeometry.test.ts`, `transformRuntime.test.tsx`, `transformGeometry.test.ts`, `layersRuntime.test.tsx`, `layersCanvas.test.tsx`, `advancedRuntime.test.tsx`, `advancedProperties.test.ts`
- Evidence: `docs/results/mini-cad-mvp/NATIVE-CURVES-TRANSFORMS-LAYERS-FINAL-2026-11-22.md`

- [x] Reconcile accepted native branches before rerun: `NATIVE-CURVES-TRANSFORMS-LAYERS-FINAL-2026-11-22.md` maps lower-bound/Rotate/Mirror/Scale/Match/Isolate/flags/eligibility to existing native evidence. Remaining full-contract gaps stay open; do not repeat accepted slices without source changes or unresolved concerns.

- [ ] For every accepted transform, inspect geometry and styles before/after and verify Undo/Redo. Do not use screenshot appearance as a substitute for coordinate readback.

- [ ] Compare all vertices/styles in model tests where the native UI does not expose opaque IDs; label this as model evidence, not native identity evidence.

- [ ] Claim exact UUID/entity identity only if the Advanced Properties/native UI exposes the value and it is inspected in the same session.

- [ ] Preserve the final source fixture and close scratch tabs. Any product fix must have a RED test, minimal patch, focused regression, typecheck and build.

**Gate:** Curves/Transforms/Layers promotion is per-case. Unsupported opaque identity remains NOT_RUN.

---

## 5. DXF destination and public managed-copy publication

**Files:**
- `smart-cut-quote/src/components/mini-cad/dxfDocument.ts`
- `smart-cut-quote/src/components/mini-cad/dxfFileSession.ts`
- `smart-cut-quote/src/components/mini-cad/useCadFiles.ts`
- `smart-cut-quote/src/components/mini-cad/CadFileDialogs.tsx`
- `smart-cut-quote/src-tauri/src/commands/cad_part_file.rs`
- Tests: `dxfDestination.test.tsx`, `dxfFileSession.test.ts`, `dxfOpenFlow.test.tsx`
- Evidence: `docs/results/mini-cad-mvp/DXF-PUBLICATION-FINAL-2026-11-22.md`

- [ ] Run successful selected destination with a disposable qualified DXF, reopen the actual output, and compare entity geometry, layer flags, styles, file size and output hash.

- [ ] Verify Cancel leaves source path, baseline, dirty marker, tab ownership and history unchanged.

- [ ] Verify refusal for existing target and nonexistent parent; no overwrite and no partial target are allowed.

- [x] Run Rust helper tests (12/12 PASS, exit 0; `backend-tests.log`) for create-only and concurrency behavior using the installed offline toolchain; record exact Cargo command from the crate.

- [ ] Retry native selected publication only if the existing license service is available. If the service returns the known license/network error, record `BLOCKED` with response and do not alter license/security config.

**Gate:** DXF profile may be marked PASS only with successful output readback plus negative target guards. License-gated native publication remains BLOCKED.

---

## 6. DXF Save/Save As and dirty-close completion

**Dependencies:** Task 5 successful managed-copy profile; native DWG Save is a separate gate.

**Files:**
- `smart-cut-quote/src/components/mini-cad/useCadFiles.ts`
- `workspaceSession.ts`
- `CadCloseDialog.tsx`
- `CadFileDialogs.tsx`
- `dxfFileSession.ts`
- Tests: create `saveSession.test.tsx`, extend `exportClose.test.tsx`, `fileRequestOwnership.test.tsx`
- Evidence: `docs/results/mini-cad-mvp/SAVE-DXF-FINAL-2026-11-22.md`

- [x] Define and test the save/session invariant (bounded DXF profile; report: `SAVE-DXF-RECHECK-2026-11-23.md`):

```text
capture(documentId, revision R)
stage temp in destination directory
flush + reread + verify staged output
check current document/revision before native dispatch and after async readback
mark saved/path only after publish
if revision is R+1, keep dirty and open
```

An already dispatched native write is not cancellable by the frontend guard. Late R+1 results cannot mark saved or close the tab; no disk rollback claim is made.

- [x] Add tests for Save cancel, existing target, missing parent, write failure, readback mismatch, publication failure, stale R+1, and recovery after retry. Frontend Save tests plus Rust copy/selected/replace tests; 44 files/527 MiniCAD tests and 14 Rust persistence tests PASS.

- [x] Wire dirty-close Save/Discard/Cancel. Save failure/cancel/stale result must keep the tab open; Discard closes only the selected tab; Cancel leaves every field unchanged. Native successful Save-close and automated refusal paths verified.

- [ ] Verify restart/reopen for the DXF managed copy and compare readback to the saved revision. Do not label this native DWG preservation.

Reopen in the existing native process PASS: LINE 5/CIRCLE 2, AC1015/mm, layer/style readback. Full application restart and native injected write/readback/stale faults remain NOT_RUN.

- [x] Run focused tests, full single-thread MiniCAD suite, typecheck and build. Latest: 44 files/527 tests PASS, TypeScript noEmit and build:plain exit 0; 14 Rust persistence tests PASS. Evidence: `SAVE-DXF-RECHECK-2026-11-23.md`.

**Gate:** DXF Save is PASS only after verified publish and reopen. Production DWG Save remains disabled while Task 7 is blocked.

---

## 7. Native DWG preservation/corpus admission (external gate)

**Files:**
- Read: `docs/plan-mini-cad-p0-native-dwg.md`
- Read: `docs/research-mini-cad-p0-native-dwg.md`
- Existing native worktree: `.worktrees/cad-p0/`
- Evidence: `docs/results/mini-cad-p0/` and `docs/results/mini-cad-mvp/DWG-GATE-FINAL-2026-11-22.md`

- [x] Run supported local Rust/Python diagnostics (378 Rust + 122 Python PASS, exit 0) with the existing lockfile/offline configuration; record toolchain versions and commands.

- [x] Inventory required external specimens/evaluators for AC1027/AC1032, private data, ownership/reference graph, regeneration, Unicode, layouts, blocks, dimensions, hatches and proxy objects.

- [x] Prepare the documented handoff `DWG-GATE-FINAL-2026-11-22.md` containing fixture hashes, expected semantic diffs, audit checklist, run command and output directory. Do not fabricate external evidence.

- [x] If external AutoCAD/BricsCAD/AUDIT and specimens remain unavailable (current user constraint: none available), mark G4/G5 `BLOCKED`; do not enable native loaded editing or production DWG Save. Rechecked 2026-11-23: R42 unchanged, corpus 2/6; external admission remains BLOCKED.

- [ ] Only after external preservation admission passes, implement native document transaction bridge; required files are the native worktree files identified by its plan, plus Tauri bridge files. Keep this as a dependency-gated phase, not a DXF shortcut.

**Gate:** Missing external CAD/corpus is an explicit BLOCKED gate, never a PASS.

---

## 8. SmartCut quote/Library integration

**Files:**
- `smart-cut-quote/src/components/mini-cad/quoteBridge.ts`
- `quoteEditBridge.ts`
- `quoteEditTarget.ts`
- `NewPartButton.tsx`
- `partDocument.ts`
- Tests: `quoteBridge.test.ts`, `quoteApply.test.ts`, `quoteAdd.test.ts`, `quoteEditFlow.test.tsx`, `newPartFlow.test.tsx`, `libraryReturn.test.tsx`
- Native/database references: `smart-cut-quote/src-tauri/src/commands/cad_part.rs`, `license.rs`

- [x] Run non-default quote/Library/Apply flow with a qualified DXF and verify settings, quantity, part identity, no duplicate rows and idempotent retry. Evidence: `docs/results/mini-cad-mvp/QUOTE-LIBRARY-DB-RECHECK-2026-11-23.md` and `debug_output/cad-mvp/quote-db-acceptance-20261123/quote-db-recheck-20261123.json`.

- [x] Verify stale/disk/idempotency guards and refusal before output I/O for unsupported ARC/layer/style content through the quote bridge/apply and DXF profile tests; native acceptance uses the qualified LINE/CIRCLE fixture. Evidence: `integration-green.log`, `quoteApply.test.ts`, `quoteBridge.test.ts`, `dxfDocument`/`dxfStyles` tests.

- [x] Verify database readback after Apply and restart/reload using the real SQLite DB in read-only mode. Local license profile was active; evidence: `QUOTE-LIBRARY-DB-RECHECK-2026-11-23.md` and `quote-db-recheck-20261123.json`.

- [x] Add fault/restart acceptance: automated Apply fault/revision tests preserve the source row and document; native cancel-review/retry plus restart/reapply produced one quote and the same part ID. Native external fault injection remains unavailable.

- [x] Run isolated quote tests and then the MiniCAD single-thread suite: 6 files/30 tests PASS and 44 files/528 tests PASS; typecheck and `build:plain` also PASS. Evidence: `integration-green.log`, `minicad-full.log`, `typecheck.log`, `build.log`.

**Gate:** Mock/store tests supplement but do not replace actual database readback.

---

## 9. Production Tauri package and clean-machine verification

**Files:**
- `smart-cut-quote/src-tauri/tauri.conf.json`
- `smart-cut-quote/src-tauri/Cargo.toml`
- `smart-cut-quote/package.json`
- `smart-cut-quote/src-tauri/src/commands/mod.rs`
- `docs/results/mini-cad-mvp/RELEASE-FINAL-2026-11-22.md`

- [ ] Build supported production artifact with the installed Rust/Node toolchains and existing lockfiles; do not install/download dependencies implicitly.

- [ ] Verify bundle resource mapping for converter binaries and ODA resources by extracting/inspecting a disposable package; compare payload hashes to source.

- [ ] Record signing status, certificate identity, package hashes, version, target architecture and build command. Unsigned debug/development ZIP is not production evidence.

- [ ] Install on a clean Windows machine or isolated clean profile, launch embedded `tauri.localhost`, open qualified DXF, run LINE/CIRCLE/Undo/Redo, and capture logs.

- [ ] Run independent reopen/AUDIT on produced DXF. If clean machine, signer, license or independent CAD is unavailable, mark the corresponding gate BLOCKED and retain the development snapshot evidence only.

**Gate:** No production release claim from localhost/debug snapshot alone.

---

## 10. Final matrix, audit and release decision

**Files:**
- Update: `docs/mini-cad-mvp-acceptance-matrix.json`
- Update: `docs/mini-cad-mvp-acceptance-matrix.md`
- Update: `docs/PROJECT_STATUS.md`
- Create: `docs/results/mini-cad-mvp/FINAL-FINISH-2026-11-22.md`
- Create: `docs/results/mini-cad-mvp/COMPLETION-GATES-2026-11-22.md`

- [x] Reconcile all 30 original MVP cases and 46 contracts in `case-ledger.json`; every original MVP case and all 46 full contracts against evidence paths. A historical test count cannot promote a live case without current provenance.

- [x] Final verification uses fresh 515-test suite, isolated 47-test acceptance and typecheck/build on unchanged source; `verification.json` confirms 547 pins unchanged. Reproduction commands:

```powershell
Set-Location 'smart-cut-quote'
node node_modules/vitest/vitest.mjs run src/components/mini-cad --maxWorkers=1 --no-file-parallelism --reporter=verbose
npm exec tsc -- --noEmit
npm run build:plain
```

Expected: commands exit with recorded codes; any failure is listed with its first reproducer and blocking task.

- [x] Run the final self-review scans: no placeholder matches; 30 MVP cases/46 contracts reconciled in `case-ledger.json`; required missing evidence remains open.

```powershell
$patterns = @(('TO'+'DO'),('T'+'BD'),('implement '+'later'),('fill '+'in details'),('similar '+'to Task'),('appropriate '+'error handling'))
Select-String -Path docs/superpowers/plans/2026-11-22-mini-cad-final-finish.md -Pattern $patterns
rg -n "NOT_RUN|BLOCKED|PASS|FAIL" docs/results/mini-cad-mvp docs/PROJECT_STATUS.md
```

Expected: first command returns no plan placeholder matches; second command shows each unresolved gate with evidence.

- [x] Verify source immutability: 547/547 pins unchanged, native R42 clean; source fixture hash unchanged; no native source overwrite; no recursive cleanup; no unapproved deletion.

- [x] Recorded `INTERNAL_PASS_EXTERNAL_OPEN` for local diagnostics only; master incomplete. Available outcomes:
  - `PASS_PROFILE`: bounded DXF profile and required local tests/build/package gates pass.
  - `INTERNAL_PASS_EXTERNAL_OPEN`: local implementation is verified, but external CAD/AUDIT/license/database/clean-machine gates remain open.
  - `NO_GO`: a required local invariant fails.
  - `BLOCKED`: execution cannot proceed because the named external dependency is unavailable.

- [x] Update `PROJECT_STATUS.md` with current phase, completed tasks, unresolved gates, evidence links and this plan path. Historical body bytes preserved. Master is incomplete while required gates remain NOT_RUN/BLOCKED.

---

### Inline checkpoint - 2026-11-23 SmartCut quote/Library DB acceptance

Task 8 local licensed SQLite acceptance is PASS. Non-default Library -> MiniCAD -> Apply -> restart/reload -> Calculate Quote -> Summary -> update flow preserved one quote/one part identity, recalculated fabrication/material totals, and passed read-only DB verification. Evidence: `docs/results/mini-cad-mvp/QUOTE-LIBRARY-DB-RECHECK-2026-11-23.md` and `debug_output/cad-mvp/quote-db-acceptance-20261123/quote-db-recheck-20261123.json`. Native DWG/AUDIT, production signing/clean-machine and unsupported native input branches remain open.

## Dependency order and stop rules

1. Tasks 0→1 are mandatory before further claims.
2. Tasks 2→4 may proceed with local Computer Use and automated tests; unsupported input remains NOT_RUN.
3. Tasks 5→6 establish the qualified DXF persistence profile.
4. Task 7 is a hard dependency for native DWG editing/Save and is currently externally blocked.
5. Task 8 depends on a passing persistence profile and available license/database.
6. Task 9 depends on package resources, signing and clean-machine environment.
7. Task 10 is the only place that can change overall completion status.
8. Any FAIL in a local invariant stops promotion until a RED/GREEN regression resolves it.
9. Any missing external evidence is recorded as BLOCKED/NOT_RUN; it is never converted to PASS by model tests or screenshots.

## Completion definition

Plan is complete only when:
- local focused/full MiniCAD tests, TypeScript and build have explicit exit codes;
- every promoted MVP row links to current evidence;
- DXF managed-copy Save/publication has readback and negative-path proof;
- SmartCut integration has real database/license readback or is explicitly BLOCKED;
- production/clean-machine evidence exists or is explicitly BLOCKED;
- native DWG preservation/Save has independent corpus/AUDIT evidence or remains explicitly BLOCKED;
- `PROJECT_STATUS.md`, acceptance matrix and final report agree.





## Inline checkpoint ? 2026-11-22

Task 0 and Task 1 verified. Bounded native Center override consumption/cancel observed; other native input assertions remain NOT_RUN. Local backend/native diagnostics PASS. Tasks 5-9 retain the explicit publication/Save/external-CAD/license/database/production gates. Full report: `docs/results/mini-cad-mvp/FINAL-FINISH-2026-11-22.md`; gate ledger: `COMPLETION-GATES-2026-11-22.md`. Master is **incomplete**; audit PASS does not promote missing acceptance.

### Later inline follow-up

2026-11-23 local license: user authorized creating a new license after confirming no existing service. `LOCAL-DEVELOPMENT-LICENSE-2026-11-23.md` records a fresh local Ed25519 issuer using the existing Worker, local D1/KV, authenticated license issuance, signature/negative-path verification, a separately built matching dev executable and native AX `License active`. Existing source/config pins and old executable remain unchanged. The historical Task 5 network gate is recovered for this dev profile; selected DXF output/readback is still NOT_RUN and is the next task. Save/DWG/production gates stay open. Use the isolated dev license profile and re-inventory windows; do not reuse old handles. No heavy follow-up while disk remains critically low.

2026-11-23 selection/input: `SELECTION-INPUT-HISTORY-2026-11-23.md` records repeated LINE/CIRCLE click idempotence, additive three-entity selection, nonempty-command Ctrl+Y/Ctrl+Shift+Z, draft-first/document-second Ctrl+Z and exact restored LINE UUID/geometry/styles. Fresh focused regressions 28/28 PASS, 2 files; all 547 pins unchanged. Four clean entities and original Circle prompt/exact draft/compact window restored. No product changes; Task 2 remains partial and master incomplete. Target a missing supported case or changed prerequisite next; avoid repeating accepted slices.

2026-11-23: `SNAP-CANCEL-BACK-2026-11-23.md` records bounded native Circle 2P Back with Center, candidate-first Back ordering, no-candidate Center refusal and Escape/Cancel with four clean entities/Redo available. Focused regressions 59/59 PASS; no source changes. Original Circle prompt and exact command draft restored in the compact window. Preserve draft on resume. Task 2 remains partial; unsupported input and external gates unchanged.

`PICKER-SNAP-HISTORY-2026-11-22.md` records recovered File name input/submission, fresh license-network refusal, committed Center Start 95,35 mm, and empty-command Ctrl+Z/Ctrl+Shift+Z preserving UUID/exact geometry. Original matrix remains 20 PASS/10 NOT_RUN; 46 full contracts NOT_RUN. Task 5 is blocked by the legitimate license service; do not retry unchanged service conditions. The disposable tab was restored clean before a user-input guard prevented closing it; the latest frame has Circle pending and 4 entities. No further input until the window is available. Master incomplete; no product changes or security/config bypass.
