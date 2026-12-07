# Computer Use capture failure: cross-application diagnosis

2026-11-21, Asia/Bangkok. User requested investigation of why Computer Use fails. This investigation did not change CAD code or computer security/provider settings.

## Established observations

| Component/check | Evidence/result |
| --- | --- |
| Native window discovery / accessibility | Available for SmartCut and new blank Notepad. |
| SmartCut capture, prior fresh connection | `FrameArrived timed out: timed out waiting on channel`. |
| SmartCut Select click, prior fresh connection | `coordinate input geometry is unavailable`; no repeated click in this investigation. |
| Independent control | Launched a new blank classic Notepad with official CUA API; returned HWND2295492, distinct from user document HWND197764. Raised it; native capture once returned `window capture timed out: timed out waiting on channel`. |
| Control cleanup | Official Alt+F4; subsequent official window inventory confirmed HWND2295492 absent and original user Notepad197764 retained. No text entered or saved. |
| Capture capability | Read-only `GraphicsCaptureSession.IsSupported()` returned **True**. |
| Runtime | Installed public package metadata says `@oai/sky 0.7.21`; helper PID13692 started 2026-11-21 12:28:38 +07, remains responsive. Capture worker11588 exists. |
| Host/session topology | Helper13692 parent is desktop `ChatGPT.exe` PID9208, started 2026-11-19 11:46:27 +07, installed package OpenAI.Codex26.1111.2228. New IDE backend11360 started 2026-11-21 12:27:12 +07; its node_repl9396 started 12:27:56. Thus the recent session refresh did not terminate desktop host9208. |
| Environment | Windows10 IoT Enterprise LTSC build19044; NVIDIA QuadroK620, driver32.0.15.7712, reported statusOK. These metadata do not prove a GPU/OS fault. |
| Browser route | Previous fresh inventory reported `The browser access host is unavailable`; separate unavailable fallback, not established as the same root cause as native capture. |
| Logs | Read only the schema and bounded last5000 rows of Codex logs database; printed only exact diagnostic pattern matches/target names, no raw log bodies. No matching native capture diagnostics found. No credentials/session files read. |

## Conclusion and uncertainty

The same capture failure on a newly created classic Win32 application rules out a problem confined to Mini CAD canvas/WebView rendering. Native discovery/AX and prior keyboard behavior still work, so Computer Use is partially available. Its Windows.Graphics.Capture path fails to return an image. Missing native screenshot geometry is a likely explanation for the coordinate input rejection, but this causal relationship has not been verified from native implementation/logs.

The underlying reason the capture worker does not return a frame remains **unknown**. The evidence does not establish unsupported Windows, missing user approval, display driver failure, or a specific security policy. No changes to those were made. A recent helper process exists, so claiming merely that the helper was never restarted would also be incorrect.

A complete exit/relaunch of the desktop host is an untested, targeted next experiment: process9208 remained alive across the reported reopen. This differs from another IDE tab/session refresh; it is not a verified cure. Current Computer Use rules prohibit automating the Codex/ChatGPT UI, so any actual desktop-client exit must be performed by the user. Do not terminate it through shell or change capture/provider/security settings as a substitute. If failure survives a verified host restart, this cross-app reproduction and environment metadata are suitable for a runtime bug report. No report has been sent externally.

Evidence: `debug_output/cad-mvp/computer-use-diagnosis-20261121/environment.json` and `preservation.json`.21 source/SPEC/index/APPROVALS preservation checks passed. No product change/test rerun,geometry edit,source export,quote/database save,agents,commit,license/security change or package install. Actual Mini CAD click/drag/hover acceptance remains BLOCKED/UNVERIFIED.

Microsoft API reference used to verify the read-only support query: https://learn.microsoft.com/en-us/uwp/api/windows.graphics.capture.graphicscapturesession.issupported . Installed Computer Use skill documents Windows.Graphics.Capture as the screenshot backend.


## Explicit authorization and verified helper restart

User subsequently requested amendment of the local client-UI rule and authorized Windows application operation and Computer Use restart. Updated the exact plugin guidance line plus the personal recovery skill, backed up originals and retained other safety restrictions. Skill validator passed. Stopped native helper13692 after path/parent/creation-time verification and reset CUA bindings; official API reacquisition created new helper9552 under unchanged desktop host9208. SmartCut9464 and its clean4entity fixture retained. After official Maximize, one fresh native screenshot still returned `FrameArrived timed out: timed out waiting on channel`. Native helper restart is verified; capture recovery is not. No further click was replayed. Earlier statement that local rules prohibit authorized client operations is now superseded; enforced tool restrictions still apply. Evidence:`debug_output/cad-mvp/computer-use-authorized-restart-20261121/`.
