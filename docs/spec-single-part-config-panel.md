# Spec: Single-Part Configuration Panel on Upload Page

**Date:** 2026-04-14
**Status:** Approved

## Problem

When uploading a multi-part DXF file, the Upload page (Step 1) shows a `PartConfigurationPanel` with Material + Quantity + Apply controls for each part. However, when uploading a single-part DXF file, the Upload page only shows a `DxfViewer` with no configuration controls. Users must wait until Step 2 (Part Library) to set quantity and material for single-part files.

This creates an inconsistent UX between single-part and multi-part workflows.

## Solution

Create a new `SinglePartPreviewContainer` component that wraps `DxfViewer` + `PartConfigurationPanel`, mirroring the pattern of `MultiPartPreviewContainer`.

## Architecture

### New Component

**File:** `smart-cut-quote/src/components/SplitPreview/SinglePartPreviewContainer.tsx`

**Props:**
```ts
interface SinglePartPreviewContainerProps {
  filePath: string;            // DXF file path for DxfViewer
  fileId: string;              // File ID in quoteStore
  editVersion?: number;        // Force re-render when file edited
  onFileAdvance?: () => void;  // Callback to auto-advance to next file
}
```

**Responsibilities:**
1. Load materials from DB via `getAllMaterials()` (same as MultiPartPreviewContainer)
2. Read existing config from quoteStore (materialGroup, materialGrade, materialThickness, quantity)
3. Render: DxfViewer (top, flex-grow) + PartConfigurationPanel (bottom, fixed)
4. On Apply: call `updateFile(fileId, { materialGroup, materialGrade, materialThickness, quantity })` then call `onFileAdvance()`

### Changes to FileUpload.tsx

Replace Branch C (single-part DxfViewer) with `SinglePartPreviewContainer`.

Add `handleAdvanceToNextFile()`: find the next file in `files[]` after `selectedFileId` and call `setSelectedFileId()`. If no next file, stay on current.

### Export

Add export to `SplitPreview/index.ts`.

### No Changes Required

- `PartConfigurationPanel` — reused as-is
- `MultiPartPreviewContainer` — unchanged
- `DxfViewer` — unchanged (used inside SinglePartPreviewContainer)
- `quoteStore` — unchanged (already has `updateFile`)
- `MaterialSelector` — unchanged (used inside PartConfigurationPanel)

## Behavior

1. User uploads single-part DXF file
2. Upload page shows DxfViewer preview + PartConfigurationPanel at bottom
3. User selects Material (group/grade/thickness) and sets Quantity
4. User clicks Apply → data saved to quoteStore → auto-advance to next file in list
5. If no next file, stays on current file

## Data Flow

```
SinglePartPreviewContainer
  ├── DxfViewer (filePath, fileId)  — renders DXF canvas
  └── PartConfigurationPanel (materials, quantity, onApply)
        ├── MaterialSelector — 3-level dropdown
        ├── Quantity TextField
        └── Apply Button
              │
              ▼
        updateFile(fileId, { materialGroup, materialGrade, materialThickness, quantity })
              │
              ▼
        onFileAdvance() → FileUpload setSelectedFileId(nextFileId)
```
