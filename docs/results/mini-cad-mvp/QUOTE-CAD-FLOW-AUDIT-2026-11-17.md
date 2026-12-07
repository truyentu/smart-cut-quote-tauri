# Quote → Mini CAD integration audit

2026-11-17. User asks whether the new CAD is connected to the main quote workflow, which still opens legacy Healing through Edit DXF. This is a source audit and integration recommendation, not an approved new runtime contract or implemented bridge.

## Confirmed current wiring

| Entry | Current handler / destination | Finding |
| --- | --- | --- |
| Upload file row Edit / Fix | `FileListGrid.tsx:126` → `handleOpenHealing` → `DxfRepairDialog` at `:392` | Still legacy Healing. Supplies original source path and optional part-isolation metadata. |
| Part Library Edit DXF | `PartLibrary.tsx:832` → `setEditFilePath(file.path)` → `DxfRepairDialog` at `:983` | Still legacy Healing. Does not supply the same part-isolation context as Upload. |
| Sidebar Mini CAD / dev entry | `Sidebar.tsx:35`, `App.tsx:126` → `/cad` | Navigation exists. No quote/file/part handoff. |
| Mini CAD mount / unmount | `MiniCad.tsx:25-28` resets shared editor store on both boundaries | Starts a blank scratch; simply redirecting Edit DXF here will not load the selected drawing. |
| Mini CAD file operations | `MiniCad.tsx:82-83` | Open/Export disabled. No verified file output or return-to-quote callback. |
| Mini CAD return navigation | `MiniCad.tsx:75` | Library/Nesting/Quote header buttons disabled; no explicit return-to-origin action. |

The new CAD is connected at the menu level only. It has not replaced the legacy editor in Upload/Library and has not completed document or business-result integration.

Legacy `DxfRepairDialog.tsx:394-484` regenerates DXF and calls `write_dxf_file` using the source path. Its callbacks refresh thumbnails/reparse parts. This path must not be reused as the new bounded export/verified-return contract. `quoteStore.ts:326` reanalysis currently matches settings by `partIndex`; topology changes need a stronger identity/mapping policy. FileUpload selected row is local component state and needs explicit restoration when returning from a route.

## Proposed flow

Recommended: a full-page `/cad` workspace in the same app, opened with an explicit document session and return context. Other options are embedding the new workspace inside the old dialog (restricted space and inherited lifecycle) or a separate window (additional synchronization and ownership work). The existing approved CAD layout remains the workspace foundation; this proposal supplies missing integration actions.

`Upload / Part Library → selected file/part → Edit in Mini CAD → inventory/qualification → edit → Apply to quote → original page and selected row`

- Keep the existing quote layout, current quote, customer, material, quantity, operations and stage. Sidebar Mini CAD continues as standalone drawing access; row Edit opens the selected drawing.
- Use a session handoff containing quote/draft identity, file/source identity, expected version/hash, selected part identity if any, origin route and return view context. Resolve actual source data through the document service. URLs carry a session ID, not a rendered entity array or arbitrary path as the complete document.
- Do not unconditionally reset document/history when mounting the route. Loading/inventory cancellation, errors and stale results preserve the previous session. One active document is sufficient for the first integration; multi-tab support is a separate task. Dirty departure uses explicit keep/cancel/discard/export choices supported by the current capability.
- Add clear filename/context, **Back to quote**, **Apply to quote** and separate **Export DXF copy** actions. Apply is enabled only for an eligible document (scratch or qualified source) and verified output pipeline; it is not source-overwriting Save or Save Quote to the database.
- Apply stages a new working DXF copy, verifies/reopens it and computes fresh geometry/contour/metadata results. Only then publish the new working version to the intended quote/file and restore the origin view. Refresh thumbnail, bounds, area, cut length and pierce counts. Preserve user settings for unambiguously matched parts. Invalidate dependent nesting and cost summaries so stale calculations cannot be used. Failure/cancel leaves the quote/source unchanged and editor available; a stale quote/source version cannot be silently overwritten.
- For a multi-part source, initially open the complete document and focus/highlight the selected part. This is a view focus, not permission to edit or overwrite an isolated fragment as the full drawing. Keep sibling parts/context; unsupported or unproven writes stay read-only/rejected. If edits split/merge/reorder parts, resolve mapping before publishing user material/quantity settings; do not transfer them blindly by array index.

## User requirement: both create-new and edit-existing

The user explicitly requires a direct entry for drawing a new part as well as editing an uploaded file. Both use the same Mini CAD workspace, geometry/history engine and verified output pipeline. This requirement extends the proposed integration; the action placement and return semantics below are recommendations, not implemented controls or a new frozen UI approval.

| Mode | Main-app entry | CAD document | Business action |
| --- | --- | --- | --- |
| Create new | **Draw new part** beside Upload actions and in Part Library | New explicit mm scratch session; no input file required | **Add to quote** inserts new part entries after verified output/analysis. Does not replace an existing row. |
| Edit existing | Row **Edit in Mini CAD** in Upload / Part Library | Qualified selected source with optional selected-part focus | **Apply changes** updates the intended working version/affected entries after verification and mapping. |

- Keep **Mini CAD** in the sidebar as an independent workspace entry. Opening the workspace resumes its current session when available; creating a fresh drawing is an explicit **New** action. Repeated navigation cannot silently clear a drawing.
- **Draw new part** from Upload/Library binds the new session to that quote or unsaved quote draft and its return context. A saved database quote ID is not required; do not implicitly save/create a quote merely to draw. Preserve current customer, stage and file list.
- Standalone drawing is available without a quote or uploaded DXF. It supports New/Open/Export as their capabilities become available. **Add to quote** requires an explicitly chosen destination; do not silently attach it to some other active quote. Returning without adding leaves the quote unchanged.
- For new drawings, verify/create a working DXF copy, analyze contours/units and show the detected part result before insertion. An empty document or unfinished/open contour is not automatically a valid manufacturing part. Multiple detected parts must be identified rather than assuming every drawing represents exactly one part. Reuse the existing input profile and manufacturing eligibility checks.
- Add publishes new stable file/part IDs, derived metadata and refreshed thumbnails while retaining all existing quote rows. Materials, quantities and operations remain explicit user settings. Apply handles existing-row identity/mapping. Both actions invalidate affected derived nesting/cost results and reject stale destination context; errors retain the drawing and quote state. Prevent duplicate insertion for the same completed Add request.
- New/Open/leave during a dirty session must preserve the current document until the user has chosen a supported keep/cancel/discard/export path. Route entry itself is not a New command. Multi-document tabs remain outside the initial one-session integration.

Required acceptance additions: create from Upload with an unsaved quote draft, create from Library, independent drawing without a quote, Add versus Apply semantics, existing-file editing, dirty re-entry/New, invalid/open contours, multiple detected parts, failed export/analysis, stale target and duplicate Add. Source hash and sibling-part preservation remain required for edits; no native DWG gate is relaxed.

## Transition recommendation

Keep the old editor clearly labelled **DXF Healing (legacy)** during migration. Enable **Edit in Mini CAD** when file qualification, session handoff and verified return work. Once that flow passes acceptance, make it the default Edit DXF entry. Reuse useful Healing algorithms as commands/panels inside Mini CAD with atomic history and eligibility; do not embed the old mutable editor as the new product implementation.

Next implementation slice should join M2 bounded DXF Open/export-copy/reopen with a small Quote ↔ CAD session bridge, then verified **Add new parts / Apply existing edits** paths. Test Upload and Library entries, cancelled/failed loads, dirty return, correct source/part, working-copy integrity, stale-result rejection and downstream invalidation. Native DWG/production Save gates remain unchanged. No product code, frozen design or approval registry was modified in this audit.
