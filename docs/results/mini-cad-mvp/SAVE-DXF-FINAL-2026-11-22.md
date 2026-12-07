# Save/Save As gate — updated 2026-11-23

**DXF core PASS for the bounded licensed diagnostic profile.** Save/Save As are implemented and enabled for the supported DXF workflow. Native Save As cancel/retry, managed Ctrl+S replacement, retained Undo/Redo, dirty-close Save and reopen/readback passed. Opened source files first route through Save As; the original source remains intact.

See [Save recheck](SAVE-DXF-RECHECK-2026-11-23.md) for implementation, Windows path fixes, tests, hashes and exact acceptance boundaries. Native injected faults and full application restart remain NOT_RUN. Native DWG Save and production release remain BLOCKED; the 46 frozen contracts are not promoted by this bounded acceptance.
