# File/session local fault and revision checkpoint — 2026-11-22

Acceptance suite `node node_modules/vitest/vitest.mjs run --config .acceptance/file-session-async-20261122.config.ts` completed with **47/47 tests PASS** across 4 files in 19.06s using the suite's single-worker configuration. It covers delayed read/picker ownership, A→B→A, edits/layer revision while waiting, retry/cancel, picker/write/newer-revision export-and-close retention and no receipt publication.

This is automated event-path evidence. Native callback timing, injected filesystem/export fault and actual R→R+1 interleaving remain **NOT_RUN** because the native harness has no supported fault-injection control and the user has no external CAD environment. No product source/config/deployment change was made.

Evidence log: `debug_output/cad-mvp/completion-local-20261122/file-session-async.log`. Existing native file/session evidence remains in `debug_output/cad-mvp/file-session-async-20261122/`.
