# MiniCAD File/session async acceptance plan

Execute inline with executing-plans; writing-plans supplies this bounded plan under the approved master. No agents, staging/commits, install/download, deletion/cleanup. Retain the existing branch and dirty tree per master: a new clean worktree omits the runnable untracked editor.

**Goal:** Verify canceled/stale Open and asynchronous errors preserve the owning drawing/source/history, and report exactly which native interleavings remain unobserved.

**Architecture:** Exercise real useCadFiles/workspaceSession/DXF codec and real MiniCad controls. Only picker/native read/create are mocked in deterministic tests. Native UI uses an actual disposable DXF copy to provoke a source conflict between inventory and confirmation. Do not add runtime fault hooks or change license/security guards.

**Tech stack:** React19, Zustand, Vitest4.1.1/Testing Library, existing Tauri app and official Sky.

## Execution

- [x] Prepare debug_output/cad-mvp/file-session-async-20261122/baseline.json: pin373existing frontend files, source fixture, deployment and previous selection checkpoint/evidence; snapshot status/master/matrices/gates/checklist before edits.
- [x] Add isolated acceptance tests in smart-cut-quote/.acceptance/file-session-async-20261122.test.tsx plus explicit config. Deferred promises cover picker/read/confirm success and rejection after Cancel, old completion while a newer request owns the lock, A→B→A, edits/layer revision while waiting, detach/remount and current error retry. Assert exact entity/history/source/baseline/receipt ownership and no fake tab publication. Include actual UI blocking and close-on-export failure/newer-revision retention. Keep default source suite unchanged; record explicit command.
- [x] Run explicit acceptance plus maintained dxfOpenFlow/workspaceTabs/dxfFileSession suites. On any demonstrated product bug: systematic debugging, reviewed minimal design, RED/GREEN fix, full MiniCAD/typecheck/build and native verification before claiming fixed. Harness errors are diagnosed separately.
- [x] Native: observe unique existing HWND329284; preserve source4clean/Redo/settings and other sessions. Open new copied fixture, retain inventory, append only to this disposable copy, confirm to provoke source-hash rejection; then retry and cancel inventory. Inspect source/session/history; no file save or export. Do not infer race timing from ordinary native actions.
- [x] Fresh preservation audit: source/native/protected/deployment/HEAD/index/prior proof/source fixture unchanged; acceptance files/logs pinned. Prepend status, append master/gates/checklist and write report docs/results/mini-cad-mvp/FILE-SESSION-ASYNC-2026-11-22.md. Matrices unchanged unless full native criteria are demonstrated. Record missing controlled native race/fault evidence explicitly.

Commands from smart-cut-quote: `node node_modules/vitest/vitest.mjs run --config .acceptance/file-session-async-20261122.config.ts`; typecheck if product source changes. Evidence and verifier under the new slice only; never execute pinned old audits without redirecting their outputs.

## Execution notes

Bounded plan executed:47PASS/4files;25observations/20returnedinputs/0errors. One appended LF altered hash and caused strict framing refusal on retry; a separate unchanged before-copy supplied the valid retry/Escape. Native callback timing/export fault injection remains NOT_RUN; checkbox completion covers this bounded plan, not full native acceptance. No product changes. See FILE-SESSION-ASYNC report for harness corrections and limits.
