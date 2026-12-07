# Smart Quote / Computer Use after reboot

2026-11-17. User authorized reopening Smart Quote after reboot and asked whether the new CAD UI affects the main quote UI. Evidence: `debug_output/cad-mvp/reboot-20261117/`.

## Observed result

- Official `@oai/sky` initialization and window inventory work again. The previous kernel-assets os error3 is not reproduced after reboot.
- The retained SmartCut debug executable was launched through the official API. Its application window was selected from returned inventory by exact executable/title; the companion console was not selected or automated. GDI independently identified PID5952, window66752, executable SHA256 `665ec638aaea4d9e554d58eb92c628584da7738ddebd47f8941890129f98efae`.
- The app opens at `http://localhost:1420/`. Accessibility identifies the Dashboard, quote/task tables and existing Upload/Library/Nesting/Summary stepper. The system menu/maximize action was observed through official keyboard input and resulting Restore control.
- Native screenshot still returns `FrameArrived timed out: timed out waiting on channel`. Indexed click on the fresh sidebar CAD button returns `coordinate input geometry is unavailable`; subsequent observation confirms the dashboard is still active. Tab does not establish editable document focus, so app-content typing was not attempted. No CAD command was accepted or claimed.
- With a fresh official selection, the existing scoped GDI capture succeeds. Image `20261117T094912-ec6e309a.png` was opened and inspected: actual light Dashboard with left navigation, quote controls and stepper; no CAD shell replacing the dashboard. Client1080×1857, DPI96, foreground/81 hit checks pass. Image SHA256 `20890a260a71ef871dd0132c934cee3915a834f49f0ef578b64714ab7eb9c34d`. Original capture sidecar remains untouched.

Computer Use is **partly recovered**: launch/inventory/accessibility/system keyboard and GDI observation work; native capture and pointer input remain unavailable. This does not accept `/cad` desktop startup or any CAD workflow. Existing MVP live statuses remain unchanged.

## Main UI isolation

Source inspection of `App.tsx`, `Sidebar.tsx`, `MiniCad.css` and optional renderer appearance confirms:

- `/cad` mounts its dedicated MiniCad workspace outside quote `AppLayout`. `/`, `/client`, `/upload`, `/library`, `/nesting`, `/summary`, `/settings`, `/reports` retain the original layout/pages.
- Main UI changes associated with CAD are its sidebar entry and a development-only entry button. The production frontend used here shows the sidebar icon; the dev button is absent.
- CAD styles use `.mini-cad` or `.cad-*` selectors. The shared entity renderer retains `appearance="light"` by default; CAD opts into dark rendering.
- This verifies routing/layout separation and the observed dashboard, not every quote workflow or an absolute absence of regressions in shared dependencies/state.

The reboot stopped the earlier task-local server. A new hidden loopback host PID10400 serves the already built full frontend, with SPA fallback for all app routes and **no root-to-CAD redirect**. The prior `serve-cad.cjs` test-only redirect was not restarted or edited. No fresh build, dependency install, product source change or native admission change. The SmartCut app is left open on the dashboard for the user.

Current artifacts: `computer-use-result.json`, `dashboard-accessibility.json`, original GDI PNG/sidecar, `visual-inspection.json`, `verification.json`, server launch/logs. Next direct CAD test still requires a supported method of focusing/operating the canvas or command input; do not substitute DOM/store injection for real input.
