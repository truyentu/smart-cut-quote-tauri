# Native DXF publication on licensed dev client — 2026-11-23

Status: **UNVERIFIED / NOT_RUN**. This is a runtime boundary, not a license failure.

The new local license is still provisioned and previously verified: Worker health/activation/reverification and Ed25519 checks passed, and the matching dev client previously showed `License active`. The next planned action was selected DXF publication followed by opening the output and comparing entity geometry/layer/style data.

Before any CAD input in this continuation, the official Computer Use runtime failed to initialize with:

```text
failed to write kernel assets: The system cannot find the path specified. (os error 3)
```

Recovery followed `desktop-app-recovery`: a fresh runtime initialization failed, a fresh `cua.getState()` failed, then one JavaScript runtime reset plus a fresh `getState()` failed again. No previous HWND, screenshot, AX index, coordinate, focus state or modal was reused. No CAD click, typing, export, file dialog, overwrite or close was sent after the error. The dev app, license Worker and source sessions were preserved.

This run therefore cannot promote DXF publication or reopen/readback. The native boundary is recorded in `debug_output/cad-mvp/license-diagnostic-20261123/native-publication-recovery.json`. Repair/reconnect the official runtime before retrying; then inventory the unique dev executable window and inspect a fresh frame before one action at a time. Do not use the old native handles or coordinates. License, Save, quote/Library, DWG/AUDIT and production gates remain otherwise unchanged.
