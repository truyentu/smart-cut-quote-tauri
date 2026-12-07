# Mini CAD new part Implementation Plan

> Execute inline using `executing-plans`; user approved implementation. No delegation, index changes, native DWG admission or approved UI package changes.

**Goal:** Upload/Library → Vẽ part mới → Mini CAD → verified DXF copy → atomic Add to the same quote draft → return and focus the new rows.

**Architecture:** Keep one in-memory CAD document with its own retained editor snapshot and command controller. A bounded scratch serializer reuses dxf-writer/parser and existing contour/containment modules. A narrowly scoped native command publishes a create-only managed DXF; the frontend compares actual readback with the captured document before the quote store accepts the batch.

**Tech Stack:** React, Zustand, TypeScript/Vitest, existing DXF geometry modules, Rust std filesystem/Tauri.

Scope: new scratch LINE/CIRCLE in mm, layer0, mint color. Export profile AC1021 (supports layer truecolor420), chosen to preserve the current scratch appearance rather than silently map it to AC1015 ACI. This does not qualify loaded DXF/DWG or overwrite Save. Open contours, duplicate/branched/intersecting/touching boundaries and unsupported state are rejected; there is no auto-healing. Multiple disjoint parts and holes are retained. Analytic mm² area and mm perimeter drive metadata; circle polygons are rendering/nesting approximations.

## Task 1 — qualification and semantic readback

Files: `smart-cut-quote/src/components/mini-cad/partDocument.ts`, `__tests__/partDocument.test.ts`.

- [x] RED: test rectangle with circle hole, multiple parts, exact area/perimeter, open line, duplicate, crossing/tangent contours, invalid coordinates, altered readback and mm/color metadata.
- [x] Run focused Vitest; confirm missing implementation failure.
- [x] Implement `preparePartDocument(entities)` returning `{content, parts}` and `verifyPartReadback(expected, content)`; compare every supported entity and header/layer property after parsing. Strict tolerance1e-7mm; no filtering or repair.
- [x] GREEN: run qualification tests and existing scratch tests.

```ts
const prepared = preparePartDocument(entities);
verifyPartReadback(entities, prepared.content);
expect(prepared.parts[0].area).toBeCloseTo(10000 - Math.PI * 100);
```

## Task 2 — create-only native copy

Files: `smart-cut-quote/src-tauri/src/commands/cad_part.rs`, `cad_part_file.rs`, `commands/mod.rs`, `lib.rs`.

- [x] RED: filesystem tests exercise create, retry, mismatch, preexisting target, invalid identifier and bounded content. Source/target bytes must never be overwritten.
- [x] Implement a pure std helper: appData/cad-parts, UUID request name, create_new staging, write_all/sync_all, actual disk readback, same-directory hard_link no-replace publication. Retain stage artifacts. Retry succeeds only if existing final bytes match. Reject reparse/symlink targets.
- [x] Register `create_cad_part_copy(requestId, content)` under existing license guard; no arbitrary path input or broad capabilities.
- [x] GREEN: standalone rustc filesystem tests, then native cargo check/build offline.

## Task 3 — quote transaction and retained session

Files: `smart-cut-quote/src/stores/quoteStore.ts`, `components/mini-cad/quoteBridge.ts`, `workspaceSession.ts`, corresponding tests.

- [x] RED: unsaved draft identity, stale destination rejection, idempotent receipt, all-part append, unchanged old rows/settings, nesting/cost invalidation; persistence failures must leave quote untouched.
- [x] Add `draftSessionId` rotated on reset/load and `addCadParts(expectedDraft, requestId, files)` atomic action. Retain receipt on success; reject conflicting duplicate IDs.
- [x] Retain one CAD editor snapshot on detach; restore on attach; explicit new drawing is the only reset. Origin context stores draft ID + `/upload` or `/library`. New Part entry resumes an existing dirty drawing with a visible notice; it never discards silently.
- [x] `addDrawingToQuote` captures immutable entities, validates, awaits native write/readback, verifies, checks destination again, then commits. Retry uses the same request until geometry changes; pending UI disables duplicate actions.
- [x] GREEN: bridge/store/session tests.

## Task 4 — UI entry, Add preview, return focus

Files: `pages/MiniCad.tsx`, `MiniCad.css`, `FileUpload.tsx`, `PartLibrary.tsx`, new `components/mini-cad/NewPartButton.tsx`, workspace/integration tests.

- [x] RED: route departure/reentry retains entities/history; invalid geometry cannot Add; preview reports part count; failed persistence retains drawing; successful Add returns to origin and retry cannot append twice.
- [x] Add Vẽ part mới buttons to Upload and Library (including empty Library). Keep legacy Edit/Healing untouched.
- [x] Mini CAD shows destination, Back (keeps drawing), explicit geometry preview and Add. Add displays pending/error; commit uses the preview document fingerprint. Standalone CAD defaults destination to current draft and `/upload`.
- [x] Return via route state `{cadAddedIds}`; Upload selects new first row, Library highlights and scrolls new first row without deselecting old parts.
- [x] GREEN: mounted tests, focused regressions, TypeScript, frontend build.

## Task 5 — runtime, review, checkpoint

- [x] Build native app offline if available disk/toolchain permit. Do not delete build outputs or overwrite a running executable.
- [x] Use official Computer Use input + guarded capture-only GDI to inspect real app; record unavailable input/capture as BLOCKED rather than desktop PASS. Existing approval for launch/control persists.
- [x] Inline review against this plan; check no duplicate Add, stale draft, geometry/readback corruption, route cleanup, invalid contours, path collision or source overwrite.
- [x] Write evidence/report in `docs/results/mini-cad-mvp/`; prepend status preserving historical bytes. Verify Git index/native worktree/approved package hashes unchanged. No commit/staging without a task-specific reason in this dirty workspace.

Commands (from app folder; installed Node24 at `../../.tools/node-v24.22.3-win-x64/node.exe`):

```powershell
& $node node_modules/vitest/vitest.mjs run --configLoader native --maxWorkers=1 src/components/mini-cad/__tests__
& $node node_modules/typescript/bin/tsc --project tsconfig.json --noEmit
& $node node_modules/vite/bin/vite.js build --configLoader native --outDir ../debug_output/cad-mvp/quote-add-20261117/frontend-dist --emptyOutDir false
```

Self-review: includes new/standalone entry, unsaved quote, retention, multipart/holes, strict qualification, verified managed copy, atomic stale/idempotent Add and return selection. Existing-file Mini CAD Apply, general DXF Open/export-to-user-location and native DWG remain outside this slice.

Runtime checkpoint2026-11-18: agent-operated Upload→New Part→CIRCLE→Review→Add→Upload Preview observed. A filesystem-scope Preview defect was reproduced and fixed using the existing native reader;3 Preview/thumbnail regression cases,56 aggregate frontend tests,TypeScript,frontend build and8 capture guard tests pass. Rust/native artifacts unchanged since the earlier verified build. See [native report](results/mini-cad-mvp/NEW-PART-2026-11-17.md). Pointer/snaps,Library-origin Add,multipart and general file workflows still need live acceptance.
