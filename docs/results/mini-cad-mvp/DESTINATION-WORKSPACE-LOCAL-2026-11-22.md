# MiniCAD destination/workspace ownership regression — 2026-11-22

Focused Vitest run completed with **21/21 tests PASS** across `dxfDestination.test.tsx` and `workspaceTabs.test.tsx`, single worker, 7.92s. This covers selected create-only destination guards, cancel/error retention, stale context/revision protection and independent tab ownership/history behavior.

Native selected-output publication remains license-gated; native filesystem fault/R+1 timing and external DWG/Save remain NOT_RUN. No product source/config/deployment changes.

Evidence: `debug_output/cad-mvp/completion-local-20261122/destination-workspace.log`.
