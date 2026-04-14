# Implementation Plan: Single-Part Configuration Panel

**Spec:** `docs/spec-single-part-config-panel.md`
**Date:** 2026-04-14

## Step 1: Create SinglePartPreviewContainer

**File:** `smart-cut-quote/src/components/SplitPreview/SinglePartPreviewContainer.tsx`

Create new component following the pattern of `MultiPartPreviewContainer`:

1. Import `DxfViewer`, `PartConfigurationPanel`, `getAllMaterials`, `useQuoteStore`
2. Load materials from DB on mount (same `loadMaterials()` logic as MultiPartPreviewContainer lines 128-156)
3. Read existing config from quoteStore:
   - Find file by `fileId` in `files[]`
   - Extract `materialGroup`, `materialGrade`, `materialThickness`, `quantity`
   - Convert to `SelectedMaterial` format for PartConfigurationPanel
4. Manage local state: `selectedMaterial`, `quantity` (init from store values)
5. `handleApply()`:
   - Call `updateFile(fileId, { materialGroup, materialGrade, materialThickness, quantity })`
   - Call `onFileAdvance()` callback
6. Render layout:
   ```
   Box (flex column, height 100%)
     ├── Box (flex-grow, position relative) → DxfViewer
     └── PartConfigurationPanel (materials, selectedMaterial, quantity, onApply)
   ```

**Reference:** Copy material loading logic from `MultiPartPreviewContainer.tsx` lines 84-156, adapt apply logic from lines 191-223.

## Step 2: Export from SplitPreview/index.ts

**File:** `smart-cut-quote/src/components/SplitPreview/index.ts`

Add line:
```ts
export { default as SinglePartPreviewContainer } from './SinglePartPreviewContainer';
```

## Step 3: Integrate into FileUpload.tsx

**File:** `smart-cut-quote/src/pages/FileUpload.tsx`

### 3a. Import
Add import of `SinglePartPreviewContainer` from `../components/SplitPreview`.

### 3b. Add handleAdvanceToNextFile
```ts
const handleAdvanceToNextFile = () => {
  const currentIndex = files.findIndex(f => f.id === selectedFileId);
  if (currentIndex >= 0 && currentIndex < files.length - 1) {
    setSelectedFileId(files[currentIndex + 1].id);
  }
};
```

### 3c. Replace Branch C (lines 355-364)
Replace:
```tsx
<Box sx={{ width: '100%', height: '100%', position: 'absolute', inset: 0 }}>
  <DxfViewer
    key={`dxf-${selectedFile.id}-${selectedFile.editVersion || 0}`}
    filePath={selectedFile.path}
    fileId={selectedFile.id}
  />
</Box>
```

With:
```tsx
<SinglePartPreviewContainer
  key={`single-${selectedFile.id}-${selectedFile.editVersion || 0}`}
  filePath={selectedFile.path}
  fileId={selectedFile.id}
  editVersion={selectedFile.editVersion}
  onFileAdvance={handleAdvanceToNextFile}
/>
```

## Step 4: Manual Verification

1. Upload single-part DXF → confirm PartConfigurationPanel appears below DxfViewer
2. Select material + set quantity → click Apply → verify data saved in quoteStore
3. Upload multiple single-part DXFs → Apply on first → verify auto-advances to second file
4. Upload multi-part DXF → verify MultiPartPreviewContainer still works unchanged
5. Navigate to Part Library (Step 2) → verify quantity/material from Upload page persists

## Files Changed

| File | Action |
|------|--------|
| `smart-cut-quote/src/components/SplitPreview/SinglePartPreviewContainer.tsx` | **NEW** |
| `smart-cut-quote/src/components/SplitPreview/index.ts` | Edit (add export) |
| `smart-cut-quote/src/pages/FileUpload.tsx` | Edit (import + replace Branch C + add advance handler) |
