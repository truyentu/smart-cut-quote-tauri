# Styled DXF resource identity implementation plan

> Execute inline, sequentially under the user's approval to proceed with remaining tasks. Apply executing-plans, TDD and verification-before-completion. Preserve the existing dirty workspace, native worktree, sessions and source drawings. No agents, staging, commits or production policy changes.

**Goal:** Close DISK-02 for the supported AC1015/AC1021 DXF profile by retaining LAYER/LTYPE resource handles through edits/export/reopen.

**Architecture:** Retain validated resource-handle metadata on DxfDocument at read time. Match LAYER by stable in-session layer ID (so rename retains identity) and LTYPE by canonical supported name. Allocate new identities only for new resources/entities, above both source maxHandle and HANDSEED. Keep loaded supported linetypes even when temporarily unused. Do not introduce opaque graph/block/xref support.

**Tech stack:** TypeScript, Vitest, existing DXF parser/writer and independent raw DXF readback.

## Design and alternatives

1. **Chosen: retain validated identity metadata.** Minimal parser/writer change; stable layer IDs already survive immutable snapshots and rename. Both rich and legacy resources are captured. Existing pure writer remains side-effect free.
2. Patch complete raw TABLE records. More invasive; rename/style/delete/create and count/order rules require a larger editor. Full byte identity is outside this task.
3. Continue regenerating all resource handles. Leaves the approved identity gap open.

Acceptance: existing entity/resource handles survive geometry/style/rename changes; deletion does not recycle identities; new layers/linetypes/entities have globally unique handles >= source HANDSEED and > original maxHandle; no-op preserves source bytes; seed never decreases; repeated export/reopen does not drift identity. A source already at final valid HANDSEED permits edits without allocations but refuses additions. Legacy conversion retains both supported resource identities. Source bytes remain unchanged. This is supported DXF resource identity, not loaded DWG/private graph preservation.

## Tasks

- [x] Pin source module/fixture hashes and tracked native status in a new evidence directory; retain before-images of already-untracked modules.
- [x] Add `smart-cut-quote/src/components/mini-cad/__tests__/dxfResourceIdentity.test.ts` with 10 real export/reopen tests including the low-seed boundary.
- [x] Run new tests first and retain expected identity/seed failures.
- [x] Extend `DxfDocument` with optional typed resource handle maps. Populate both rich and legacy paths only after existing handle/schema validation.
- [x] Update `writeStyledDxf` to reuse handles, keep loaded supported linetypes, and honor seed while allocating. No change to eligibility, file I/O or native DWG policy.
- [x] Focused regression48 tests; final full MiniCAD47files/552tests, TypeScript and isolated frontend build PASS.
- [x] Independent current-source writer artifact: 9 raw/parser disk-readback groups PASS.
- [ ] Native Export/reopen of the new writer: BLOCKED by license verify403. Fresh-process Open/edit PASS, Undo restored clean state before closing that agent-created instance.
- [ ] Preserve old dev-session registry across source update: FAILED/OPEN DEV-HMR-01. Hot reload reset tabs; exact unsaved revisions/history not certified recovered. Original window left running; disk inputs intact.
- [x] Self-review boundary cases and update report/status/ledger with evidence layers. Historical ledger evidence remains immutable; external gates are not promoted.

Checkpoint: [resource identity report](results/mini-cad-mvp/RESOURCE-HANDLES-2026-11-23.md), [case ledger](results/mini-cad-mvp/RESOURCE-HANDLES-CASE-LEDGER-2026-11-23.md). New slice35rows:18PASS/16BLOCKED/1OPEN. The implementation is verified at writer level; native acceptance and master completion remain open.

Commands from `smart-cut-quote/`:

```powershell
node node_modules/vitest/vitest.mjs run src/components/mini-cad/__tests__/dxfResourceIdentity.test.ts --maxWorkers=1 --no-file-parallelism
node node_modules/vitest/vitest.mjs run src/components/mini-cad --maxWorkers=1 --no-file-parallelism
node node_modules/typescript/bin/tsc --noEmit
node node_modules/vite/bin/vite.js build --outDir ../debug_output/cad-mvp/resource-handles-20261123/frontend-dist
```

## External remainder

The previous preflight established no independent CAD evaluator, four missing licensed/provenanced specimen groups, no production service/signer/clean machine. Do not repeatedly re-run those same unavailable actions or weaken their gates. This implementation closes the locally actionable resource identity gap; loaded DWG integration and release remain dependency-blocked.
