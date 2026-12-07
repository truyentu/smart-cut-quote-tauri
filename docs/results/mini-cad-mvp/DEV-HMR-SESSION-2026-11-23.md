# MiniCAD dev HMR session fix — 2026-11-23

**Implemented in project source; automated acceptance PASS. Native/browser GUI acceptance remains OPEN.** The previous lost tab registry is not recovered by this fix. Master release gates remain incomplete.

## Problem and change

A parser/writer dependency update re-evaluated `workspaceSession.ts`, recreating its active drawing, tabs, attachment flag, context/version counters and listeners. Mounted React code still had the prior attachment cleanup and editor state. This explains the original Drawing1 reset and `CAD workspace is detached` error. Re-evaluating `layerDocument.ts` also recreated the WeakMap that binds immutable entity snapshots to layer metadata, affecting old Undo/Redo commands.

Both modules now retain their state objects in Vite `import.meta.hot.data`. Functions re-evaluate against those shared state objects; existing tabs, controllers, entity maps, histories and metadata remain authoritative. Workspace re-evaluation increments context/version so old async ownership is rejected even if geometry is unchanged. The cache is populated immediately: relying only on dispose is insufficient when Vite propagates a dependency change to an accepting boundary. The guard checks hot.data too, because Vitest exposes a hot stub without that property.

Changed product modules:

- `smart-cut-quote/src/components/mini-cad/workspaceSession.ts`
- `smart-cut-quote/src/components/mini-cad/layerDocument.ts`

Added `smart-cut-quote/scripts/test-cad-hmr.mjs` as a repeatable regression command. Each run creates a small isolated source copy, reuses installed dependencies and mutates only that copy. No Cargo targets, packages or credentials are installed/copied.

## Verification

Evidence directory: `debug_output/cad-mvp/dev-hmr-20261123/`.

The [per-case ledger](DEV-HMR-SESSION-CASE-LEDGER-2026-11-23.md) contains44rows:26PASS/17BLOCKED/1OPEN, including16 retained native-Export/external blockers. These are this slice's evidence cases, not historical full-contract totals.

| Check | Result | Evidence |
| --- | --- | --- |
| Original defect reproduced before fix | Six expected failures / one pass; exact detached error plus layer metadata loss | `hmr-red.json`, `hmr-red-final.log`, exit1 |
| Final integrated real Vite HMR | **21/21 PASS**, exit0; eight delivered updates through generation9 | `integrated-hmr-complete/hmr-result.json`, `integrated-hmr-complete.log`, `.exit.txt` |
| Integrated React tab lifecycle regression | **10/10 PASS**, exit0 | `integrated-workspace-final.log`, `.exit.txt` |
| Final integrated full MiniCAD | **47 files / 552 tests PASS**, exit0, 275.13s | `full-minicad-final.log`, `.exit.txt` |
| Final TypeScript | **PASS**, exit0 | `typecheck-final.log`, `.exit.txt` |
| Final isolated frontend build | **PASS**, exit0 | `build-final.log`, `.exit.txt`, `frontend-dist-final/` |

The HMR regression uses Vite7's actual transport and module re-evaluation, with a self-accepting test entry. It verifies parser/writer, workspace, layer and session dependency updates; active/inactive dirty tabs; geometry/history/camera/selection/settings; source/receipt/notice; quote handoff; old subscribers and unsubscribe; monotonic layer revision; layer and geometry Undo/Redo; original detach closure; detached-route reload; and subsequent New/Open/Close. It does not run a native WebView or browser React Fast Refresh.

An earlier sandbox suite and one focused integrated run failed at module import because Vitest's hot stub lacks data. Those logs are retained; the final guard fixes that failure. The completed full-suite result above is from the final integrated source. Vite emits the existing large-chunk warning; Vitest emits the existing experimental localStorage warning; final commands exit0.

Reproduction from the project root:

```powershell
node smart-cut-quote/scripts/test-cad-hmr.mjs
# An optional argument selects a new evidence directory; do not reuse an old one.

# From smart-cut-quote/
node node_modules/vitest/vitest.mjs run src/components/mini-cad --maxWorkers=1 --no-file-parallelism
node node_modules/typescript/bin/tsc --noEmit
```

## GUI and existing-session boundary

Computer Use inventory succeeded. Selecting the existing Chrome window was then refused: **“Computer Use has been stopped for this turn because it could not verify whether the current browser URL is allowed.”** No browser action or alternate UI transport followed. Native/browser GUI HMR acceptance remains `BLOCKED_TOOL`; no successful screenshot or native outcome is inferred from the automated checks.

Before integration, the confirmed project Vite process11412 listening on port1420 was stopped to prevent another update into existing dirty native windows. Its identity and reason are recorded in `live-vite-disconnect.json`. Port1420 was not restarted; no native app process was stopped. The temporary isolated test server on port1425 was stopped. Existing native windows have not been verified with the new module generation.

The prior unsaved tabs/history from the original incident remain uncertified and are not reconstructed. This correction protects sessions initialized with the corrected modules during supported HMR updates. It is not full-page refresh, process restart, crash recovery, or reload support for the shared editor/quote store modules themselves. Existing controller instances retain their command closures; changing controller implementation code takes effect in newly created controllers, while existing committed history is retained.

## Safety, review and next acceptance

Before-images of the two already-untracked modules and baseline hashes are retained. Self-review checked the state migration, old/new API ownership, eager cache lifecycle and production/no-HMR guards. No agents, staging, commit, cleanup, source drawing write, native admission or license policy change occurred. Final source hashes, unchanged parser/writer/shared-core pins and ledger reconciliation are recorded alongside the evidence.

Next acceptance is a disposable native/browser session with two dirty drawings and both Undo/Redo branches: trigger a parser/style update, verify tabs and geometry, switch both ways, exercise history, then New/Open/Close. Keep the previous native windows untouched until their remaining unsaved state has been preserved. The styled native Export403 and DWG/AUDIT/corpus/production dependencies from earlier checkpoints remain unchanged.
