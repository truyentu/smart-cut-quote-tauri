# Mini CAD: audit code truc tiep, 2026-11-17

User request: "check code truc tiep xem". Read-only code review plus isolated
runtime probes; no production-source fixes, dependency installs, agents or GUI.

## Ket luan

Main app already contains a real React/Konva DXF repair editor, integrated with
FileListGrid and PartLibrary, plus /dxf-editor-test. It is inaccurate to describe
all editor functionality as design-only. The approved new CAD UI/workflows still
need runtime implementation/integration and acceptance; the existing repair
editor is a reusable foundation with concrete correctness gaps.

Native core lives separately in .worktrees/cad-p0, commit
d694e51ff33e9fc8f19c6af00bd8b2ad194908ec. No native core dependency, session
commands or projection bridge is registered in the app. Main app currently
imports DWG through an external ODA -> temporary DXF conversion path. This is
not native DWG editing or DWG Save. Full mini CAD readiness remains unaccepted.

## Findings

### P1: Layout changes reload original entities and discard edits

smart-cut-quote/src/components/dxf-editor/DxfRepairEditor.tsx:55 loads
initialEntities in an effect with width, height and sidebarOpen dependencies.
Its cleanup at line76 resets the store; line77 lists those dependencies.
Toggling the sidebar at line271 therefore runs reset and reloads the original
entities. Resizing follows the same effect path, clearing geometry edits/history.

The probe extracts and executes the actual effect callback, with its actual
dependency array: edited LINE end.x=25 returns to original10 after cleanup/setup.
This is isolated callback execution plus static dependency tracing, not a mounted
React or GUI interaction test. Fix lifecycle ownership before accepting editing.

### P1: Existing Save reconstructs a lossy DXF and directly overwrites its target

DxfRepairDialog.tsx:444 uses shared generateDxfContent; line454 invokes
write_dxf_file on filePath. smart-cut-quote/src-tauri/src/lib.rs:104 writes with
std::fs::write directly. There is no staging/readback/semantic verification,
backup, conflict detection or recovery in this function.

packages/core/src/lib/dxf-editor/utils/dxfConverter.ts:220 constructs a fresh
file, forces AC1015 at line232, recreates layer properties and handles, sets Z=0,
and excludes invisible entities at line411. The CADEntity model supports only
LINE/CIRCLE/ARC/POLYLINE with XY vertices, not the complete source document.
The shared converter drops polyline bulge at line114; the app's separate dialog
conversion also keeps only XY vertices. Its parser/conversion path can flatten
curves; it is not a native semantic-preservation path. Unsupported text is null
in the shared converter; the dialog has a separate fallback-to-POLYLINE path.

Actual shared-module export/reparse probe: two input lines including one hidden
produce one output entity; red entity color is absent and recreated layer color
is7; original ID is not retained as a handle. A polyline input bulge1 is absent
from the stored model and the reparsed output. This geometry export may suit
bounded repair tasks, but must not serve as preservation-safe source-file Save.

### P1: Tools bypass the existing Undo/Redo command mechanism

packages/core/src/lib/dxf-editor/store.ts:215/223/234 mutate entities directly
without recording commands. executeCommand at line394 is a different path.
DrawLine calls addEntity at useDrawLineTool.ts:153; Move calls updateEntity at
useMoveTool.ts:135; toolbar Delete calls deleteEntities at ui/Toolbar.tsx:65.
Keyboard Delete at DxfRepairEditor.tsx:110 uses that same direct action.
Other drawing/copy/trim/extend/join/select-drag tool paths likewise call direct
actions; having Command classes does not make those interactions undoable.

Runtime probes of the exact shared actions show update/add/delete followed by
undo do not reverse the operation; history has zero entries. Positive control:
executeCommand(new AddEntityCommand(...)) supports undo and redo correctly.
Fix wiring at operation boundaries; preserve transient previews separately.

### Native integration gap: Loaded DWG edit and encode remain deliberately blocked

crates/cad-p0/src/lib.rs explicitly declares an isolated feasibility harness.
Main smart-cut-quote/src-tauri/Cargo.toml has no cad-p0 dependency; lib.rs command
registration has conversion/read_dxf/write_dxf, no native session bridge.

crates/cad-p0/src/dependencies.rs:24 rejects dwg_source_version.is_some().
session.rs:22 defines only AddLine/MoveLine/DeleteLine. Its history is bounded
by20 entries at line223, with no byte-accounted history budget or saved-state
publication service. No save/projection module is exported or present in src.
coverage.rs:80 always adds raw-reference-coverage-unverified; classify_accounted
does not remove it. codec.rs:224 rejects encode while blockers remain. Diagnostic
vendor writes/examples are not that public production encode/session path.

These are explicit unimplemented acceptance boundaries, not defects to fix by
removing guards. Native dimension assessment still sets rendering_proven,
regeneration_proven and production_eligible false. Text/native/private/corpus
proofs and a reviewed writable profile remain necessary before loaded admission.

### Feature and deployment gaps

Existing Toolbar/EditorCanvas wire select, pan/zoom, snap, line/circle/arc,
move/copy/trim/extend/join/delete. Shared ToolType lacks rotate/scale/mirror/offset
and the editor has no complete native text/dimension/block/layer-properties
model. Advanced approved workflows are not implemented merely by retaining
their approved HTML. Existing auto-fix actions are deliberately disabled.

ODA conversion code exists at src-tauri/src/commands/dwg_converter.rs. Static
availability check found no source-bundled executable, no matching executable
under C:/Program Files/ODA, and no valid ODA_FILE_CONVERTER environment override.
AppHandle resource resolution in an installed app was not executed. No converter
was launched or installed; current-machine DWG import is therefore unverified.

## Fresh verification

Evidence directory:
[audit artifacts](../../../debug_output/cad-readiness-audit-79e26334-b6f5-4b8a-a56a-8e7f94d665f8/).

- TypeScript5.8.3: tsc --project smart-cut-quote/tsconfig.json --noEmit exits0.
- Native core: five locked/offline test binaries,36 passed/0 failed/0 ignored:
  coverage4, dimension_geometry11, renderer_writeback6, strict_codec4,
  transactions11. This includes loaded-document rejection and invalidation
  tests; PASS does not mean loaded DWG editing is enabled.
- Eight isolated probes execute actual shared TS modules via in-memory TS
  transpilation, plus the extracted original effect callback. Source hashes and
  exact results are retained in runtime-probes.json; no app source is patched.
- Frontend Vitest service suite did not reach tests: default config bundling
  hit an ancestor-directory Access denied error in esbuild. Native/runner config
  loaders then fail on __dirname in the existing ESM config. The Vite build with
  those alternative loaders also stops at config loading. No frontend suite or
  production bundle PASS is claimed, and these startup errors are distinguished
  from reproduced editor behavior. No Tauri build/GUI/independent CAD evaluation.

## Recommended execution order from code

1. Fix editor lifecycle, command/history wiring and reliable preview cancel;
   verify actual resize/sidebar/draw/modify/delete interactions.
2. Establish preservation-safe document ownership and Save semantics. Keep
   bounded geometry export separate from source-preserving Save; implement
   staging/readback/backup/conflict/recovery rather than direct overwrite.
3. Complete proofs/corpus and explicit native writable-profile admission;
   extend loaded transactions, byte history budget, saved-state and commands.
4. Bridge native session/projection/commands through Tauri to the existing UI,
   adapting the approved workspace/workflows. Avoid duplicating the canvas/tools.
5. Implement missing basic/advanced entities and layer/property operations within
   their supported profiles; preserve or reject unsupported dependencies safely.
6. Run GUI end-to-end open/edit/undo/redo/save/reopen plus independent CAD checks,
   then package and verify the supported DWG path on a clean machine.

Steps1 and the UI assessment can progress independently of native dimension
research. A bounded basic release still needs preservation evidence for anything
it retains; disabling advanced tools alone does not make source Save safe.

No production fix or gate change was made by this audit. The existing R42 native
checkpoint remains unchanged; this report corrects the overly broad previous
status description of the legacy editor.
