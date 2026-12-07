# MiniCAD dev hot-reload session preservation

Approved scope: user prioritizes fixing DEV-HMR-01. Execute inline and sequentially; no agents, staging, commits, cleanup or source drawing writes.

## Design

Module re-evaluation currently recreates workspace state (`attached`, tabs, active workspace, counters and listeners) and the layer metadata WeakMap. Mounted React effects and session command objects can still refer to the previous module state. The fix retains the state objects through Vite `import.meta.hot.data`, while allowing module functions to re-evaluate. Existing dirty tab/controller/history/map identities remain authoritative. Re-evaluation advances the context token so outstanding asynchronous work cannot attach a result from the previous module generation. Cache state eagerly: a propagated update need not call dispose on every dependency. Guard the data property as well as hot, because the Vitest HMR stub lacks data.

Alternatives: a global singleton would leak dev state outside module ownership and complicate tests; serializing documents would lose command closures, WeakMap identity and Undo/Redo. Retaining only the plain workspace/layer state objects through Vite is the smallest scoped correction. It is dev-memory preservation, not browser refresh, process restart or crash recovery. The editor and quote store modules themselves are outside this fix's reload scope.

## Safety

Develop and trigger test changes only in a small source copy under `debug_output/cad-mvp/dev-hmr-20261123/`. Reuse installed dependencies; do not duplicate Cargo targets. Before copying the verified fix into the live source, disconnect only the confirmed project Vite server on port1420 so it cannot send another reload into the existing dirty native window. Leave that window running and do not restart port1420 during this task. The previous lost tab registry cannot be reconstructed from guesses.

## Steps

- [x] Pin source hashes and copy source/configs into the isolated sandbox.
- [x] Reproduce using Vite's actual HMR module runner: six expected failures / one pass; includes the exact detached-workspace error and layer WeakMap loss.
- [x] Retain workspace and layer state with eager HMR data caching; invalidate old async context. No new disk persistence or native admission hook.
- [x] Verify repeated parser/writer, session, layer and workspace module updates; dirty active/inactive tabs, geometry, selection/camera/settings, Undo/Redo, source/receipts, handoff, subscribers and layer metadata: 21/21 checks PASS.
- [x] Verify detached-route reload, detach/reattach lifecycle, new/switch/close/Open after update, and context token invalidation.
- [x] Integrated workspace UI regression10/10; final full MiniCAD47files/552tests, typecheck and isolated frontend build PASS. Earlier sandbox run was aborted after the missing-data Vitest stub failure; final source includes the guard.
- [x] Integrate with confirmed project Vite11412/port1420 disconnected; no native process stopped. Do not restart that server during this task. Final hashes recorded.
- [x] Update bug tracker, report and status; preserve historical evidence.
- [ ] Native/browser React Fast Refresh GUI acceptance: BLOCKED_TOOL. Computer Use could not verify whether the current Chrome URL was allowed and stopped before controlling the browser. No alternate UI transport attempted. The temporary isolated port1425 server was stopped.

Report: [DEV-HMR-SESSION-2026-11-23](results/mini-cad-mvp/DEV-HMR-SESSION-2026-11-23.md). Code fix and automated HMR acceptance complete; native GUI acceptance and earlier unrecovered session state remain open.
