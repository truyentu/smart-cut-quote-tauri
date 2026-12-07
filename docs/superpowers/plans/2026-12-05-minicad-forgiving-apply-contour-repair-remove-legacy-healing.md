# MiniCAD Forgiving Quote Apply, Open-Contour Auto-Fix & Legacy DXF Healing Removal Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `brand-dev-kit:subagent-driven-development` (recommended) or `brand-dev-kit:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nâng cấp MiniCAD để xử lý trọn vẹn bản vẽ DWG/DXF thực tế (sửa hộp thoại `DXF inventory`, hỗ trợ **Save & Apply cập nhật ngược vào báo giá** cho cả **Forgiving DXF** đơn/đa part, tích hợp công cụ **Kiểm tra & Tự động vá biên hở / Open Contour** trong 1 bước Undo), sau đó gỡ hoàn toàn các cửa gọi **`DXF Healing (legacy)`** để thống nhất một trình sửa CAD duy nhất.

**Architecture:**
1. Giữ nguyên nhánh **Strict DXF** hiện tại (`inspectDxf` + `writeDxfCopy` + `applyCadParts` theo handle gốc) để đảm bảo 100% không thoái lui 35 hợp đồng MiniCAD cũ.
2. Bổ sung nhánh **Forgiving DXF** đầy đủ (`DxfSource.forgiving = true`) giữ nguyên `editTarget`, ghi round-trip bằng `writeForgivingDxf`, phân tích lại các part cắt bằng chính engine sản xuất `analyzeDxfContentForParts` (`@smart-cut/core/services/dxfPartSplitterService`), và hỗ trợ cả cập nhật 1-1 (`applyCadParts`) lẫn đổi số part sau khi vá biên hở (`replaceCadPartGroup`).
3. Xây dựng engine sửa biên hở thuần hình học `contourRepair.ts` + hộp thoại `ContourRepairDialog.tsx` + overlay đánh dấu lỗi trên `MiniCadCanvas.tsx`, nối trực tiếp nút đỏ **`Fix`** ở `FileListGrid` vào MiniCAD và gỡ bỏ hoàn toàn `DXF Healing (legacy)` ở `FileListGrid`, `PartLibrary`, và `MobilePartLibraryView`.

**Tech Stack:** TypeScript 5.8, React 19, Zustand (`useEditorStore`, `useQuoteStore`), React-Konva (`MiniCadCanvas`), MUI v7, Vitest 4 + React Testing Library.

---

## File Structure & Responsibilities

### New Files
- `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/contourRepair.ts` — Pure CNC open-contour & geometry defect detector + safe auto-fix engine (ignores annotations/bend lines/locked layers, zero duplicate IDs).
- `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/ContourRepairDialog.tsx` — Accessible modal/panel for scanning, inspecting, zooming to defects, and committing 1-Undo auto-fix.
- `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/__tests__/forgivingInventoryDialog.test.tsx` — Unit tests for `DXF inventory` dialog fallback metadata & honest error messaging.
- `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/__tests__/forgivingQuoteApply.test.tsx` — End-to-end tests for Forgiving DXF open → edit → Save As & Apply back to Quote (single-part, multi-part Vietnamese `Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf`, and broken open-contour repaired into multiple parts).
- `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/__tests__/contourRepair.test.ts` — Pure geometry unit tests for `auditContourRepair` (gap closing, open polyline closing, line-to-arc endpoint snap, micro slivers, locked layers, annotation exclusion).
- `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/__tests__/contourRepairFlow.test.tsx` — UI integration tests for `Fix` button → MiniCAD auto-open Contour Repair → Auto-Fix → Undo/Redo → Apply to Quote.

### Modified Files
- `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/dxfDocument.ts` — Split size > 4 MiB vs UTF-8 non-ASCII strict rejection messages.
- `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/CadFileDialogs.tsx` — Fallback `units` & `Entity Breakdown` to `forgiving.inventory`; calm compatibility notice when Forgiving succeeds; red `role="alert"` only when file cannot be opened.
- `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/dxfFileSession.ts` — Add `forgiving?: boolean` on `DxfSource`.
- `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/workspaceSession.ts` — Bounding-box fallback selection when opening multi-part Forgiving DXF whose original handles are non-hex (e.g. `P1`, `H1`).
- `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/useCadFiles.ts` — Preserve `pending.target` in `confirmForgiving()`, set `forgiving: true`, and route `saveDocument()` / `saveAs()` through `writeForgivingDxf` for Forgiving/extended drawings.
- `smart-cut-quote-tauri/smart-cut-quote/src/stores/quoteStore.ts` — Add `replaceCadPartGroup()` for verified Apply when part count changes (e.g., 1 broken open-contour row repaired into N parts).
- `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/quoteEditBridge.ts` — Add `createForgivingApplyRequest()` and Forgiving branch inside `applyDrawingToQuote()`.
- `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/session.ts` — Add `contourRepairIssues` / `contourRepairHighlightIds`, UI action `'open-contour-repair'`, commands `REPAIR` / `HEAL` / `CHECKCONTOUR`, and `applyContourRepair()` 1-step Undo commit.
- `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/MiniCadCanvas.tsx` — Render defect markers & gap bridge overlays for `contourRepairIssues`.
- `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/CadIcons.tsx` & `CadRibbon.tsx` — Add `repair` icon & "Vá biên hở" ribbon button next to `Overkill`.
- `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/EditInCadButton.tsx` — Optional `autoOpenContourRepair` prop / reusable handoff helper.
- `smart-cut-quote-tauri/smart-cut-quote/src/pages/MiniCad.tsx` — Wire async Forgiving `reviewChanges()`, `ContourRepairDialog`, `autoOpenContourRepair` navigation state, and part-count change summary in Apply dialog.
- `smart-cut-quote-tauri/smart-cut-quote/src/components/FileList/FileListGrid.tsx` — Route red `Fix` button to MiniCAD (`autoOpenContourRepair: true`); remove `DXF Healing (legacy)` button & `DxfRepairDialog`.
- `smart-cut-quote-tauri/smart-cut-quote/src/pages/PartLibrary.tsx` & `smart-cut-quote-tauri/smart-cut-quote/src/components/PartLibrary/MobilePartLibraryView.tsx` — Remove `DXF Healing (legacy)` button & `DxfRepairDialog`; wire Tablet edit button to MiniCAD.
- Tests updated: `quoteEditFlow.test.tsx`, `webMobileResponsive.test.tsx`, `dwgDxfInspectorAndRouting.test.tsx`.

### Protected Shared Modules (NEVER Delete)
- `smart-cut-quote-tauri/packages/core/src/lib/dxf-editor/*` — Core `useEditorStore` & geometry helpers used by MiniCAD.
- `smart-cut-quote-tauri/smart-cut-quote/src/components/dxf-editor/overlays/SelectionBox.tsx` & `SnapIndicator.tsx` — Imported directly by `MiniCadCanvas.tsx`.
- `smart-cut-quote-tauri/packages/core/src/services/dxfValidationService.ts` & `dxfParserService.ts` — Used by `FileListGrid` validation column.

---

## Task 1: Sửa hộp thoại `DXF inventory` & tách rõ thông báo lỗi Strict DXF

**Files:**
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/dxfDocument.ts:23-25`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/CadFileDialogs.tsx:10-97`
- Test: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/__tests__/forgivingInventoryDialog.test.tsx`

- [ ] **Step 1: Viết unit test mô tả lỗi hiển thị hiện tại (failing test)**

Create `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/__tests__/forgivingInventoryDialog.test.tsx`:

```tsx
import { readFileSync } from 'node:fs';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CadFileDialogs } from '../CadFileDialogs';
import { inspectDxf } from '../dxfDocument';
import { inspectForgivingDxf } from '../forgivingDxfCodec';
import type { useCadFiles } from '../useCadFiles';

const sampleViDxf = readFileSync(
  '../../SmartCut_Test_DXF_DWG/01_DWG_DXF_MultiPart_Samples/Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf',
  'utf8',
);

function makeFilesProp(content: string): ReturnType<typeof useCadFiles> {
  const strict = inspectDxf(content);
  const forgiving = strict.document ? null : inspectForgivingDxf(content);
  return {
    busy: false,
    pending: {
      path: 'vfs://workspace/hash/Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf',
      sha256: 'abc',
      ...strict,
      forgiving: forgiving && forgiving.ok && !forgiving.framingError ? forgiving : null,
      rawContent: content,
    },
    error: '',
    operation: 'open',
    locked: () => true,
    blocked: true,
    requestOpen: vi.fn(),
    exportCopy: vi.fn(),
    exportForgiving: vi.fn(),
    save: vi.fn(),
    saveAs: vi.fn(),
    dismiss: vi.fn(),
    confirm: vi.fn(),
    confirmForgiving: vi.fn(),
    dirty: false,
  };
}

afterEach(cleanup);

describe('CadFileDialogs — DXF inventory UX for Forgiving DXF', () => {
  it('shows accurate units (mm), entity breakdown (15 entities), no misleading ≤4 MiB red alert for Vietnamese UTF-8 DXF', () => {
    render(<CadFileDialogs files={makeFilesProp(sampleViDxf)} />);
    const dialog = screen.getByRole('dialog', { name: 'DXF inventory' });

    expect(dialog).toHaveTextContent('AC1021');
    expect(dialog).toHaveTextContent('mm');
    expect(dialog).not.toHaveTextContent('Đơn vị chưa hỗ trợ');
    expect(dialog).toHaveTextContent('15 entities');
    expect(dialog).toHaveTextContent('LWPOLYLINE: 3');
    expect(dialog).toHaveTextContent('CIRCLE: 6');
    expect(dialog).toHaveTextContent('DIMENSION: 2');
    expect(dialog).toHaveTextContent('TEXT: 4');

    // No scary red alert when Forgiving mode succeeded; must not blame ≤4 MiB
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(dialog).not.toHaveTextContent('≤4 MiB');

    // Contract #35 button order preserved
    const buttons = within(dialog).getAllByRole('button');
    expect(buttons[0]).toHaveTextContent('Giữ bản vẽ hiện tại');
    expect(buttons[1]).toHaveTextContent('Mở chế độ tương thích (Forgiving DXF)');
  });

  it('still shows red role=alert when both Strict and Forgiving fail on truncated DXF', () => {
    const broken = sampleViDxf.replace(/0\r?\nEOF\r?\n?$/, '');
    render(<CadFileDialogs files={makeFilesProp(broken)} />);
    const dialog = screen.getByRole('dialog', { name: 'DXF inventory' });
    expect(within(dialog).getByRole('alert')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Forgiving DXF/ })).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Chạy test để xác nhận fail đúng lỗi hiện tại**

Run (cwd: `smart-cut-quote-tauri/smart-cut-quote`):
```powershell
npx vitest run src/components/mini-cad/__tests__/forgivingInventoryDialog.test.tsx
```
Expected: FAIL (`Đơn vị chưa hỗ trợ`, `0 entities`, red `alert` with `≤4 MiB`).

- [ ] **Step 3: Tách lý do kiểm tra trong `dxfDocument.ts` và fallback metadata trong `CadFileDialogs.tsx`**

In `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/dxfDocument.ts`, replace line 24:

```ts
  if (content.length > 4 * 1024 * 1024) fail('Chỉ hỗ trợ Strict ASCII DXF ≤4 MiB');
  if (/[^\x09\x0a\x0d\x20-\x7e]/.test(content)) fail('File chứa ký tự UTF-8/tiếng Việt ngoài ASCII 7-bit');
```

In `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/CadFileDialogs.tsx`, update lines 11–76:

```tsx
  const { inventory, issues, path, document, forgiving } = files.pending;
  const canForgiving = !document && !!forgiving && forgiving.ok && !forgiving.framingError;
  const unsupportedEntries = Object.entries(forgiving?.dxfMeta?.unsupportedCounts ?? {});
  const displayVersion = inventory.version || forgiving?.inventory.version || 'Chưa xác định version';
  const displayUnits = inventory.units ?? forgiving?.inventory.units ?? null;
  const displayUnitLabel =
    displayUnits === 4
      ? 'mm'
      : displayUnits === 1
        ? 'inch'
        : displayUnits === 0 || displayUnits === null
          ? 'Unitless / chưa khai báo'
          : `Đơn vị #${displayUnits}`;
  const displayCounts =
    Object.keys(inventory.counts).length > 0
      ? inventory.counts
      : (forgiving?.inventory.counts ?? {});
  const totalEntities = Object.values(displayCounts).reduce((a, b) => a + b, 0);
```

And update the JSX render inside `CadFileDialogs.tsx`:

```tsx
        <p className="acad-dialog-lead">
          {displayVersion} · {displayUnitLabel} · {totalEntities} entities
        </p>
        <fieldset className="acad-groupbox">
          <legend>Entity Breakdown</legend>
          <ul className="acad-options-summary">
            {Object.entries(displayCounts).map(([type, count]) => (
              <li key={type}>
                {type}: {count}
              </li>
            ))}
          </ul>
        </fieldset>
        {!canForgiving && issues.length > 0 ? (
          <p role="alert" className="acad-dialog-error">Không mở file: {issues.join('; ')}</p>
        ) : document ? (
          <p className="acad-dialog-lead">
            {document.layers ? `${document.layers.layers.size} layers · style có kiểm tra` : 'Layer 0'} · WCS XY ·
            Line/Circle/Arc/straight Polyline. Giữ file nguồn; Export tạo bản copy mới.
          </p>
        ) : null}
        {canForgiving && forgiving && (
          <p className="cad-forgiving-summary acad-dialog-notice">
            Chế độ tương thích (Forgiving DXF · {forgiving.inventory.version}): nạp được {forgiving.entities.length}{' '}
            đối tượng 2D, {forgiving.layerDoc?.layers.size ?? 1} layer
            {forgiving.auxDoc?.blocks.size ? `, ${forgiving.auxDoc.blocks.size} block` : ''}
            {unsupportedEntries.length > 0
              ? ` · bảo toàn passthrough: ${unsupportedEntries.map(([k, v]) => `${k}×${v}`).join(', ')}`
              : ''}
            {issues.length > 0 ? ` (${issues[0]})` : ''}.
          </p>
        )}
```

- [ ] **Step 4: Chạy test mới và test hồi quy cũ**

Run:
```powershell
npx vitest run src/components/mini-cad/__tests__/forgivingInventoryDialog.test.tsx src/components/mini-cad/__tests__/dxfOpenFlow.test.tsx src/components/mini-cad/__tests__/workflowCompletionIntegration.test.tsx
```
Expected: ALL PASS (including Contract #35 `3DSOLID` + button order + truncated DXF framing check).

- [ ] **Step 5: Commit**

```powershell
git add src/components/mini-cad/dxfDocument.ts src/components/mini-cad/CadFileDialogs.tsx src/components/mini-cad/__tests__/forgivingInventoryDialog.test.tsx
git commit -m "fix(mini-cad): display accurate Forgiving DXF inventory and split UTF-8 strict error"
```

---

## Task 2: Giữ `editTarget` khi mở Forgiving DXF + Hỗ trợ `Save`/`Save As` cho Forgiving DXF

**Files:**
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/dxfFileSession.ts:22`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/workspaceSession.ts:207-212`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/useCadFiles.ts:222-274,388-463`
- Test: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/__tests__/forgivingQuoteApply.test.tsx` (Phase 1 tests)

- [ ] **Step 1: Viết failing test kiểm tra giữ `editTarget`, auto-select part mục tiêu có handle không phải hex (`P1`/`H1`), và `Save As` thành công trên Forgiving DXF**

Create `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/__tests__/forgivingQuoteApply.test.tsx`:

```tsx
import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import { useQuoteStore } from '../../../stores/quoteStore';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { analyzeDxfContentForParts, createDxfFilesFromParts } from '../../../services/dxfPartSplitterService';
import { getCadWorkspace, resetCadDrawing } from '../workspaceSession';
import EditInCadButton from '../EditInCadButton';
import MiniCad from '../../../pages/MiniCad';

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock('../MiniCadCanvas', () => ({ MiniCadCanvas: () => <div aria-label="CAD canvas" /> }));

const sampleViDxf = readFileSync(
  '../../SmartCut_Test_DXF_DWG/01_DWG_DXF_MultiPart_Samples/Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf',
  'utf8',
);

let vfs: Map<string, string>;
const quote = () => useQuoteStore.getState();
const editor = () => useEditorStore.getState();

function Origin({ fileId }: { fileId: string }) {
  const location = useLocation();
  return (
    <>
      <EditInCadButton fileId={fileId} origin="/upload" />
      <output data-testid="return-state">{JSON.stringify(location.state)}</output>
    </>
  );
}

beforeEach(async () => {
  quote().resetQuote();
  resetCadDrawing();
  vfs = new Map([['Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf', sampleViDxf]]);
  const analysis = await analyzeDxfContentForParts(sampleViDxf, 'Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf');
  const partFiles = createDxfFilesFromParts(
    { ...analysis, originalFilePath: 'Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf' },
    'bay-1',
  );
  partFiles[0].quantity = 12;
  partFiles[0].operations = ['Tap M8'];
  partFiles[1].quantity = 3;
  quote().addFiles(partFiles);

  vi.mocked(invoke).mockReset().mockImplementation(async (cmd, args: any) => {
    if (cmd === 'read_dxf_file') return vfs.get(args.path);
    if (cmd === 'create_cad_part_copy') {
      const copyPath = `copy-${args.requestId ?? '1'}.dxf`;
      vfs.set(copyPath, args.content);
      return { path: copyPath, content: args.content };
    }
    if (cmd === 'create_cad_selected_copy') {
      vfs.set(args.path, args.content);
      return { path: args.path, content: args.content };
    }
    if (cmd === 'replace_cad_file') {
      vfs.set(args.path, args.content);
      return { path: args.path, content: args.content };
    }
    throw new Error(`Unexpected invoke: ${cmd}`);
  });
  vi.mocked(save).mockReset().mockResolvedValue('Ban_Ve_Bay_Ghi_Chu_Gia_Cong-save-as.dxf');
});

afterEach(cleanup);

describe('Forgiving DXF editTarget preservation & Save As', () => {
  it('preserves editTarget and allows Save As when opening Vietnamese multi-part DXF in Forgiving mode', async () => {
    const targetId = quote().files[0].id;
    render(
      <MemoryRouter initialEntries={['/upload']}>
        <Routes>
          <Route path="/upload" element={<Origin fileId={targetId} />} />
          <Route path="/cad" element={<MiniCad />} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit in Mini CAD' }));
    const dialog = await screen.findByRole('dialog', { name: 'DXF inventory' });
    fireEvent.click(screen.getByRole('button', { name: 'Mở chế độ tương thích (Forgiving DXF)' }));

    await waitFor(() => expect(editor().entities.size).toBe(15));
    expect(getCadWorkspace().source?.forgiving).toBe(true);
    expect(getCadWorkspace().editTarget?.fileId).toBe(targetId);
    expect(screen.getByRole('button', { name: 'Kiểm tra thay đổi' })).toBeInTheDocument();
    // Auto-selected Part 1 entities via bbox fallback despite non-hex P1/H1 handles
    expect(editor().selectedIds.size).toBeGreaterThanOrEqual(5);

    // Save As succeeds using Forgiving writer instead of failing with strict "Entity chưa hỗ trợ"
    fireEvent.click(screen.getByRole('button', { name: 'Save DXF As' }));
    await waitFor(() =>
      expect(vfs.has('Ban_Ve_Bay_Ghi_Chu_Gia_Cong-save-as.dxf')).toBe(true),
    );
    expect(vfs.get('Ban_Ve_Bay_Ghi_Chu_Gia_Cong-save-as.dxf')).toContain('Nhôm 5052');
  });
});
```

- [ ] **Step 2: Chạy test xác nhận fail**

Run:
```powershell
npx vitest run src/components/mini-cad/__tests__/forgivingQuoteApply.test.tsx
```
Expected: FAIL (`editTarget` is `null`, `Save DXF As` throws strict entity error).

- [ ] **Step 3: Cập nhật `dxfFileSession.ts`, `workspaceSession.ts`, `useCadFiles.ts`**

1. In `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/dxfFileSession.ts` line 22:

```ts
export interface DxfSource {
  path: string;
  sha256: string;
  document: DxfDocument;
  managed?: boolean;
  forgiving?: boolean;
  stepShas?: string[];
}
```

2. In `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/workspaceSession.ts` lines 207–212, add a bounding-box fallback when handle matching finds 0 entities on a multi-part Forgiving DXF:

```ts
  if (target) {
    const row = target.files.find(f => f.id === target.fileId)!;
    const handles = new Set((row.originalEntityIds ?? []).map(h => h.replace(/^handle-/i, '').toUpperCase()));
    let matched = entities.filter(e => !row.isFromMultiPart || handles.has(e.id.slice(4).toUpperCase()));
    if (matched.length === 0 && row.isFromMultiPart && row.partPolygon?.boundingBox) {
      const bb = row.partPolygon.boundingBox;
      const pad = 0.5;
      const inBox = (x: number, y: number) =>
        x >= bb.minX - pad && x <= bb.maxX + pad && y >= bb.minY - pad && y <= bb.maxY + pad;
      matched = entities.filter(e => {
        if (e.type === 'LINE') return inBox(e.start.x, e.start.y) && inBox(e.end.x, e.end.y);
        if (e.type === 'CIRCLE' || e.type === 'ARC') return inBox(e.center.x, e.center.y);
        if (e.type === 'POLYLINE') return e.vertices.length > 0 && e.vertices.every(v => inBox(v.x, v.y));
        return false;
      });
    }
    useEditorStore.getState().setSelection(matched.map(e => e.id));
  }
```

3. In `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/useCadFiles.ts`:
- In `confirmForgiving()` (lines 236–264):
  - Set `forgiving: true` on `forgivingSource`.
  - Validate `pending.target` via `assertQuoteTarget` just like `confirm()` does.
  - Call `openCadSource(forgivingSource, pending.target ?? null)`.
- Add helper `shouldUseForgivingSave(source, map)` that returns `true` when `source?.forgiving === true`, `getCadAuxDocument(map).dxfMeta !== null`, `getCadAuxDocument(map).blocks.size > 0`, or any entity in `map` is extended (`isExtendedCadEntity(e)`).
- In `saveAs()` and `saveDocument()`: if `shouldUseForgivingSave(source, map)` is true, serialize with `writeForgivingDxf(map, layers, aux, aux.dxfMeta)`, verify with `inspectForgivingDxf(content)`, persist via `selectedDxfIO(path).create(...)` (for `save-as`) or `nativeDxfIO.replace(source.path, ...)` (for `save`), verify readback `actual === content`, construct `next: DxfSource` with `managed: true, forgiving: true`, and call `markCadSaved(next)`.

```ts
function shouldUseForgivingSave(source: DxfSource | null, map: Map<string, import('../../lib/dxf-editor/types').CADEntity>): boolean {
  if (source?.forgiving) return true;
  const aux = getCadAuxDocument(map);
  if (aux.dxfMeta !== null || aux.blocks.size > 0) return true;
  for (const e of map.values()) {
    if (!['LINE', 'CIRCLE', 'ARC', 'POLYLINE'].includes(e.type)) return true;
  }
  return false;
}
```

- [ ] **Step 4: Chạy test xác nhận pass**

Run:
```powershell
npx vitest run src/components/mini-cad/__tests__/forgivingQuoteApply.test.tsx src/components/mini-cad/__tests__/quoteEditFlow.test.tsx
```
Expected: ALL PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/components/mini-cad/dxfFileSession.ts src/components/mini-cad/workspaceSession.ts src/components/mini-cad/useCadFiles.ts src/components/mini-cad/__tests__/forgivingQuoteApply.test.tsx
git commit -m "feat(mini-cad): preserve editTarget and enable Forgiving Save/Save As"
```

---

## Task 3: Cầu nối Apply vào Báo giá cho Forgiving DXF (1-1 & Đổi số part sau khi vá)

**Files:**
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/stores/quoteStore.ts:30-36,121-148`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/quoteEditBridge.ts:1-79`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/pages/MiniCad.tsx:461-487,1327-1336`
- Test: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/__tests__/forgivingQuoteApply.test.tsx`

- [ ] **Step 1: Mở rộng `forgivingQuoteApply.test.tsx` với 3 kịch bản Apply**

Append to `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/__tests__/forgivingQuoteApply.test.tsx`:

1. **Multi-part Vietnamese DXF edit → Apply**: Open `Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf`, widen Part 1 polygon (`200x150` → `250x150`), click `Kiểm tra thay đổi` → `Apply vào báo giá` → assert `quote().files` still has 3 parts, Part 1 dimensions updated to `250 × 150`, `quantity === 12`, `operations === ['Tap M8']`, `editVersion === 1`, original file untouched, new working copy saved with Vietnamese `TEXT` preserved.
2. **Broken open-contour single row → fixed in MiniCAD → Apply splits cleanly into 2 parts**: Seed quote with 1 error row (`status: 'error', hasOpenContours: true`), edit/close in MiniCAD so file has 2 closed rectangles, click `Kiểm tra thay đổi` → dialog shows `1 → 2 part` → click `Apply vào báo giá` → assert `quote().files` now has 2 `status: 'ok'` multi-part rows with `hasOpenContours: false`, preserving `material`/`quantity` from source row.
3. **Unfixed open contour rejected cleanly**: Modify a polyline to `closed: false`, click `Kiểm tra thay đổi` → shows Vietnamese error instructing user to run Contour Repair (`Vá biên hở`) before Apply.

- [ ] **Step 2: Chạy test xác nhận fail**

Run:
```powershell
npx vitest run src/components/mini-cad/__tests__/forgivingQuoteApply.test.tsx
```
Expected: FAIL on the 3 new Apply tests.

- [ ] **Step 3: Thêm `replaceCadPartGroup` vào `quoteStore.ts`**

In `smart-cut-quote-tauri/smart-cut-quote/src/stores/quoteStore.ts`:
- Add to `QuoteState`:
  ```ts
  replaceCadPartGroup: (
    target: QuoteEditTarget,
    requestId: string,
    signature: string,
    replacements: DxfFile[],
  ) => string[];
  ```
- Implement right after `applyCadParts`:
  ```ts
  replaceCadPartGroup: (target, requestId, signature, replacements) => {
    const state = get();
    if (state.draftSessionId !== target.draftId) throw new Error('Báo giá đích đã thay đổi.');
    const receipt = state.cadReceipts.get(requestId);
    if (receipt) {
      if (receipt.signature !== signature) throw new Error('Apply request conflict.');
      return [...receipt.ids];
    }
    assertQuoteTarget(target, state.draftSessionId, state.files);
    if (!replacements.length || new Set(replacements.map(f => f.id)).size !== replacements.length) {
      throw new Error('Danh sách part thay thế không hợp lệ.');
    }
    const targetIdSet = new Set(target.files.map(f => f.id));
    const firstIndex = state.files.findIndex(f => targetIdSet.has(f.id));
    if (firstIndex < 0) throw new Error('Không tìm thấy nhóm part đích trong báo giá.');
    const nextFiles: DxfFile[] = [];
    let inserted = false;
    for (const f of state.files) {
      if (targetIdSet.has(f.id)) {
        if (!inserted) {
          nextFiles.push(...replacements);
          inserted = true;
        }
        continue;
      }
      nextFiles.push(f);
    }
    const ids = replacements.map(f => f.id);
    const receipts = new Map(state.cadReceipts);
    const analysis = new Map(state.dxfAnalysisResults);
    receipts.set(requestId, { signature, ids });
    analysis.delete(target.sourcePath);
    for (const old of target.files) {
      analysis.delete(old.path);
      if (old.originalFilePath) analysis.delete(old.originalFilePath);
    }
    set({
      files: nextFiles,
      cadReceipts: receipts,
      dxfAnalysisResults: analysis,
      nestingResult: null,
      nestingSvgUrl: null,
      batchedNestingResults: null,
      summary: null,
      materialCostsByType: [],
      showSplitPreview: false,
    });
    return ids;
  },
  ```

- [ ] **Step 4: Cài đặt `createForgivingApplyRequest` và nhánh Forgiving trong `quoteEditBridge.ts`**

In `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/quoteEditBridge.ts`:
- Extend `ApplyRequest`:
  ```ts
  export interface ApplyRequest {
    mode?: 'strict' | 'forgiving';
    requestId: string;
    target: QuoteEditTarget;
    source: DxfSource;
    entities: CADEntity[];
    fingerprint: string;
    signature: string;
    parts: ScratchPart[];
    rowPartIndices: number[];
    /** Populated for Forgiving DXF apply: pre-serialized & verified round-trip DXF content. */
    forgivingContent?: string;
    forgivingLayerDoc?: LayerDocument;
    forgivingAuxDoc?: CadAuxDocument;
    /** Populated when Forgiving Apply produces replacement rows (1-to-1 or changed part count). */
    forgivingDraftUpdates?: DxfFile[];
    partCountChanged?: boolean;
    verifiedSource?: DxfSource;
  }
  ```
- Implement deterministic part matcher `matchForgivingPartsToRows(oldRows: DxfFile[], newParts: SplitPartResult[])`:
  1. First match by `originalEntityIds` Jaccard overlap (`> 0`).
  2. For remaining unmatched rows/parts, greedily pair by smallest normalized bounding-box centroid distance + size delta (`hypot(cx1 - cx2, cy1 - cy2) + 0.5 * (|w1 - w2| + |h1 - h2|)`).
  3. Build `ScratchPart[]` from `SplitPartResult[]` (calculating exact net area via `Math.abs(calculateSignedArea(p.exteriorPolygon)) - holesArea`, `cutLength = p.estimatedCutLength`, `pierceCount = 1 + p.holeCount`, `holeDetails`, `polygon = { exterior, holes, internalLines, boundingBox }`).
  4. Build `DxfFile[]` preserving `quantity`, `material`, `machine`, `operations`, `materialGroup`, `materialGrade`, `materialThickness`, `priceMarkup`, `selected`, `sheetMetalMeta.manualBendStrokesOverride`, bumping `editVersion: (old.editVersion || 0) + 1`, resetting `status: 'ok'`, `hasOpenContours: false`, `preview: undefined`, and clearing stale cost fields.
- Implement `export async function createForgivingApplyRequest(target, source, entitiesMap, layers, aux): Promise<ApplyRequest>`:
  1. `assertQuoteTarget` & `pathKey(source.path) === pathKey(target.sourcePath)`.
  2. Serialize via `writeForgivingDxf(entitiesMap, layers, aux, aux.dxfMeta)`.
  3. Verify framing via `inspectForgivingDxf(content)` (`ok && !framingError`).
  4. Analyze via `await analyzeDxfContentForParts(content, baseFileName)`.
  5. If `analysis.hasOpenContours || analysis.partCount === 0`, throw `'Bản vẽ còn biên hở hoặc không có biên cắt kín hợp lệ. Hãy chạy công cụ "Vá biên hở" (REPAIR) trước khi Apply vào báo giá.'`.
  6. Run matcher and return `ApplyRequest` with `mode: 'forgiving'`.
- In `applyDrawingToQuote(request, io, currentEntities, assertLive)`:
  - When `request.mode === 'forgiving'`:
    1. Run `checkTarget()`.
    2. Persist `const persisted = await io.create(request.requestId, request.forgivingContent!)`, assert `persisted.path && persisted.content === request.forgivingContent`.
    3. Verify readback `const actual = await io.read(persisted.path); if (actual !== persisted.content) throw ...`.
    4. Re-inspect with `inspectForgivingDxf(actual)` and build `verifiedSource: DxfSource` with `forgiving: true, managed: false`.
    5. Stamp `path: persisted.path`, `size: new TextEncoder().encode(actual).length`, and `originalFilePath: persisted.path` (when multi-part) onto every row in `updates`.
    6. Call `clearFileListParseCache(request.target.sourcePath)` and `clearFileListParseCache(persisted.path)`.
    7. Call `applyCadParts(...)` if `updates.length === request.target.files.length && !request.partCountChanged`, otherwise call `replaceCadPartGroup(...)`.

- [ ] **Step 5: Nối `reviewChanges()` và hộp thoại `Apply vào báo giá` trong `MiniCad.tsx`**

In `smart-cut-quote-tauri/smart-cut-quote/src/pages/MiniCad.tsx`:
- Make `reviewChanges()` `async`:
  - If `workspace.source.forgiving`: call `await createForgivingApplyRequest(workspace.editTarget, workspace.source, entities, layerDoc, auxDoc)` (with `setBusy(true)` / `finally { setBusy(false) }`).
  - Else: keep existing strict `assertLayerPersistence(entities)` + `createApplyRequest(...)`.
- In `applyToQuote()` (line 482): handle case where `request.target.fileId` was replaced when `partCountChanged` by selecting `ids[0]` for `captureQuoteEdit` and `cadSelectedId`.
- In `applyPreview` dialog JSX (line 1327–1335):
  - When `applyPreview.partCountChanged`: display a clear notice (`Số part sau chỉnh sửa: ${applyPreview.target.files.length} → ${applyPreview.parts.length} part`) and list all `applyPreview.parts` cleanly without crashing on `rowPartIndices[i]`!

- [ ] **Step 6: Chạy toàn bộ test Quote Apply (strict + forgiving)**

Run:
```powershell
npx vitest run src/components/mini-cad/__tests__/forgivingQuoteApply.test.tsx src/components/mini-cad/__tests__/quoteApply.test.ts src/components/mini-cad/__tests__/quoteEditFlow.test.tsx
```
Expected: ALL PASS.

- [ ] **Step 7: Commit**

```powershell
git add src/stores/quoteStore.ts src/components/mini-cad/quoteEditBridge.ts src/pages/MiniCad.tsx src/components/mini-cad/__tests__/forgivingQuoteApply.test.tsx
git commit -m "feat(mini-cad): support Forgiving DXF Apply back to Quote (single & multi-part)"
```

---

## Task 4: Engine kiểm tra & tự động vá biên hở chuẩn CNC (`contourRepair.ts`)

**Files:**
- Create: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/contourRepair.ts`
- Test: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/__tests__/contourRepair.test.ts`

- [ ] **Step 1: Viết bộ unit test đầy đủ cho `auditContourRepair` (TDD)**

Create `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/__tests__/contourRepair.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { CADEntity } from '../../../lib/dxf-editor/types';
import { auditContourRepair } from '../contourRepair';

const base = { layer: '0', color: '#a4e7c2', visible: true, locked: false };

describe('auditContourRepair', () => {
  it('closes a 0.35mm corner gap between two LINEs by snapping to midpoint without duplicating entities', () => {
    const entities: CADEntity[] = [
      { ...base, id: 'l1', type: 'LINE', start: { x: 0, y: 0 }, end: { x: 100, y: 0 } },
      { ...base, id: 'l2', type: 'LINE', start: { x: 100, y: 0.35 }, end: { x: 100, y: 60 } },
      { ...base, id: 'l3', type: 'LINE', start: { x: 100, y: 60 }, end: { x: 0, y: 60 } },
      { ...base, id: 'l4', type: 'LINE', start: { x: 0, y: 60 }, end: { x: 0, y: 0 } },
    ];
    const audit = auditContourRepair(entities, { tolerance: 0.5 });
    expect(audit.issues).toHaveLength(1);
    expect(audit.issues[0].kind).toBe('gap');
    expect(audit.issues[0].autoFixable).toBe(true);
    expect(audit.fixedCount).toBe(1);
    expect(audit.afterEntities).toHaveLength(4);
    // Re-auditing afterEntities yields 0 issues
    const recheck = auditContourRepair(audit.afterEntities, { tolerance: 0.5 });
    expect(recheck.issues).toHaveLength(0);
  });

  it('closes an unclosed POLYLINE whose start/end gap is within tolerance', () => {
    const entities: CADEntity[] = [
      {
        ...base,
        id: 'p1',
        type: 'POLYLINE',
        closed: false,
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 50 },
          { x: 0, y: 50 },
          { x: 0, y: 0.2 },
        ],
      },
    ];
    const audit = auditContourRepair(entities, { tolerance: 0.5 });
    expect(audit.issues[0].kind).toBe('open-polyline');
    expect(audit.fixedCount).toBe(1);
    const fixed = audit.afterEntities[0];
    expect(fixed.type === 'POLYLINE' && fixed.closed).toBe(true);
    expect(auditContourRepair(audit.afterEntities, { tolerance: 0.5 }).issues).toHaveLength(0);
  });

  it('snaps LINE endpoint onto ARC endpoint without distorting ARC radius or center', () => {
    const arc: CADEntity = {
      ...base,
      id: 'a1',
      type: 'ARC',
      center: { x: 50, y: 0 },
      radius: 50,
      startAngle: 0,
      endAngle: Math.PI,
    };
    const line: CADEntity = {
      ...base,
      id: 'l1',
      type: 'LINE',
      start: { x: 0, y: 0 },
      end: { x: 99.8, y: 0.1 }, // 0.223mm gap from arc start (100, 0)
    };
    const audit = auditContourRepair([arc, line], { tolerance: 0.5 });
    expect(audit.fixedCount).toBe(1);
    const outArc = audit.afterEntities.find(e => e.id === 'a1')!;
    const outLine = audit.afterEntities.find(e => e.id === 'l1')!;
    expect(outArc.type === 'ARC' && outArc.radius).toBe(50);
    expect(outLine.type === 'LINE' && outLine.end.x).toBeCloseTo(100, 6);
    expect(outLine.type === 'LINE' && outLine.end.y).toBeCloseTo(0, 6);
  });

  it('ignores non-cutting bend/center/annotation entities and skips locked entities', () => {
    const entities: CADEntity[] = [
      { ...base, id: 'bend1', layer: 'BEND_UP', type: 'LINE', start: { x: 0, y: 30 }, end: { x: 100, y: 30 } },
      { ...base, id: 'locked1', locked: true, type: 'LINE', start: { x: 0, y: 0 }, end: { x: 10, y: 0 } },
    ];
    const audit = auditContourRepair(entities, { tolerance: 0.5 }, e => !e.locked);
    expect(audit.issues.some(i => i.entityIds.includes('bend1'))).toBe(false);
    expect(audit.skippedLockedCount).toBe(1);
  });

  it('flags dangling endpoints larger than tolerance as manual-only issues with exact location', () => {
    const entities: CADEntity[] = [
      { ...base, id: 'l1', type: 'LINE', start: { x: 0, y: 0 }, end: { x: 100, y: 0 } },
      { ...base, id: 'l2', type: 'LINE', start: { x: 100, y: 15 }, end: { x: 100, y: 60 } },
    ];
    const audit = auditContourRepair(entities, { tolerance: 0.5 });
    expect(audit.issues.some(i => i.kind === 'dangling' && !i.autoFixable)).toBe(true);
    expect(audit.fixedCount).toBe(0);
  });
});
```

- [ ] **Step 2: Chạy test xác nhận fail**

Run:
```powershell
npx vitest run src/components/mini-cad/__tests__/contourRepair.test.ts
```
Expected: FAIL (`Cannot find module '../contourRepair'`).

- [ ] **Step 3: Viết `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/contourRepair.ts`**

Implement full pure engine exporting:
- Constants: `CONTOUR_REPAIR_MIN_TOLERANCE = 1e-4`, `CONTOUR_REPAIR_MAX_TOLERANCE = 10`, `CONTOUR_REPAIR_PRESETS = [{ label: '0.05 mm', value: 0.05 }, { label: '0.2 mm', value: 0.2 }, { label: '0.5 mm', value: 0.5 }, { label: '1.0 mm', value: 1.0 }, { label: '2.0 mm', value: 2.0 }]`.
- Types: `ContourRepairIssueKind = 'gap' | 'open-polyline' | 'micro' | 'dangling'`, `ContourRepairIssue`, `ContourRepairOptions`, `ContourRepairAuditResult`.
- `auditContourRepair(entities, options, isEditable, cncIntents?, blocks?)`:
  1. Validate `tolerance` in `[CONTOUR_REPAIR_MIN_TOLERANCE, CONTOUR_REPAIR_MAX_TOLERANCE]`.
  2. Partition cuttable vs non-cutting entities using `partitionCncCutInventory` + `isAnnotationLineType` + `isNonCuttingSheetMetalLayer` (`@smart-cut/core/lib/dxf-converter/lineClassifier`). Keep non-cutting and locked entities verbatim in `afterEntities`.
  3. Stage A — Remove degenerate `micro` entities (`LINE` length ≤ `1e-3 mm`, `POLYLINE` with `< 2` vertices or total perimeter ≤ `1e-3 mm`).
  4. Stage B — Detect `open-polyline` (`POLYLINE` with `closed === false`):
     - Compute `d = dist(first, last)`.
     - If `d <= tolerance`: mark `autoFixable: true`; in `afterEntities`, set `closed = true` (and pop redundant last vertex if `d <= 1e-4` and `vertices.length >= 4`).
     - Else if `vertices.length >= 3`: leave endpoints to enter Stage C (it may connect to other LINE/ARC segments to form a composite closed contour!). Only report as `open-polyline` (manual) if both ends remain unconnected after Stage C.
  5. Stage C — Build endpoint connectivity graph for all remaining open cut entities (`LINE`, `ARC`, open `POLYLINE`):
     - Two endpoints within `CONNECTED_EPS = 1e-3` mm (or `1e-2` mm when an `ARC` is involved) are already connected.
     - Collect all degree-1 (unconnected) endpoints.
     - Greedily pair nearest unconnected endpoints from distinct entities (or same open polyline) with distance `<= tolerance`:
       - `LINE`–`LINE` / `LINE`–open-`POLYLINE` / open-`POLYLINE`–open-`POLYLINE`: move both endpoints to exact midpoint `((p1+p2)/2)`.
       - `LINE`/open-`POLYLINE`–`ARC`: move the `LINE`/`POLYLINE` endpoint to the exact `ARC` endpoint (preserving arc center/radius/angles!).
       - `ARC`–`ARC`: if `d <= tolerance`, mark `autoFixable: true` by inserting a short closing `LINE` segment only when `d > 1e-3 mm` (with fresh unique ID `repair-bridge-${counter}`), never warping either arc.
     - Any remaining degree-1 endpoint is recorded as `kind: 'dangling'`, `autoFixable: false`, with exact `location` and `entityIds`.
  6. Assert `new Set(afterEntities.map(e => e.id)).size === afterEntities.length`.

- [ ] **Step 4: Chạy test xác nhận pass**

Run:
```powershell
npx vitest run src/components/mini-cad/__tests__/contourRepair.test.ts
```
Expected: ALL PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/components/mini-cad/contourRepair.ts src/components/mini-cad/__tests__/contourRepair.test.ts
git commit -m "feat(mini-cad): add pure CNC open-contour & gap repair engine"
```

---

## Task 5: UI `ContourRepairDialog`, Marker trên Canvas, Ribbon & Nối tự động mở từ nút `Fix`

**Files:**
- Create: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/ContourRepairDialog.tsx`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/session.ts`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/MiniCadCanvas.tsx`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/CadIcons.tsx`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/CadRibbon.tsx`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/pages/MiniCad.tsx`
- Test: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/__tests__/contourRepairFlow.test.tsx`

- [ ] **Step 1: Viết integration test cho luồng `Fix` → MiniCAD Auto-Open Contour Repair → Auto-Fix (1 Undo) → Apply về báo giá**

Create `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/__tests__/contourRepairFlow.test.tsx`:

```tsx
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { invoke } from '@tauri-apps/api/core';
import { useQuoteStore } from '../../../stores/quoteStore';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { resetCadDrawing } from '../workspaceSession';
import FileListGrid from '../../FileList/FileListGrid';
import MiniCad from '../../../pages/MiniCad';

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock('../MiniCadCanvas', () => ({ MiniCadCanvas: () => <div aria-label="CAD canvas" /> }));

// Open rectangle DXF with 0.4mm corner gap + Vietnamese text note (triggers Forgiving + Open Contour)
const openContourDxf = [
  '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1021', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LINE', '5', '10', '8', '0', '10', '0', '20', '0', '30', '0', '11', '100', '21', '0', '31', '0',
  '0', 'LINE', '5', '11', '8', '0', '10', '100', '20', '0.4', '30', '0', '11', '100', '21', '60', '31', '0',
  '0', 'LINE', '5', '12', '8', '0', '10', '100', '20', '60', '30', '0', '11', '0', '21', '60', '31', '0',
  '0', 'LINE', '5', '13', '8', '0', '10', '0', '20', '60', '30', '0', '11', '0', '21', '0', '31', '0',
  '0', 'TEXT', '5', '14', '8', '0', '10', '10', '20', '30', '30', '0', '40', '5', '1', 'Tấm gá dày 3ly',
  '0', 'ENDSEC', '0', 'EOF', '',
].join('\n');

let vfs: Map<string, string>;

beforeEach(() => {
  useQuoteStore.getState().resetQuote();
  resetCadDrawing();
  vfs = new Map([['open-plate.dxf', openContourDxf]]);
  useQuoteStore.getState().addFiles([
    {
      id: 'broken-1',
      name: 'open-plate.dxf',
      path: 'open-plate.dxf',
      size: openContourDxf.length,
      quantity: 5,
      operations: [],
      status: 'error',
      hasOpenContours: true,
    },
  ]);

  vi.mocked(invoke).mockReset().mockImplementation(async (cmd, args: any) => {
    if (cmd === 'read_dxf_file') return vfs.get(args.path);
    if (cmd === 'create_cad_part_copy') {
      const p = `fixed-${args.requestId ?? '1'}.dxf`;
      vfs.set(p, args.content);
      return { path: p, content: args.content };
    }
    throw new Error(`Unexpected invoke: ${cmd}`);
  });
});

afterEach(cleanup);

describe('Open Contour Repair in MiniCAD + Fix handoff', () => {
  it('auto-fixes open gap in 1 Undo step, supports Undo/Redo, and Applies back to Quote cleanly', async () => {
    render(
      <MemoryRouter initialEntries={['/upload']}>
        <Routes>
          <Route path="/upload" element={<FileListGrid />} />
          <Route path="/cad" element={<MiniCad />} />
        </Routes>
      </MemoryRouter>,
    );

    const fixBtn = await screen.findByRole('button', { name: /Fix/i });
    fireEvent.click(fixBtn);

    // Open in Forgiving mode
    await screen.findByRole('dialog', { name: 'DXF inventory' });
    fireEvent.click(screen.getByRole('button', { name: 'Mở chế độ tương thích (Forgiving DXF)' }));

    // Contour Repair dialog opens automatically because of autoOpenContourRepair
    const repairDialog = await screen.findByRole('dialog', { name: 'Kiểm tra & Vá biên hở' });
    expect(repairDialog).toHaveTextContent(/Gap/i);

    fireEvent.click(within(repairDialog).getByRole('button', { name: /Tự động vá/i }));
    await waitFor(() => expect(useEditorStore.getState().undoStack).toHaveLength(1));

    // Close repair dialog and Apply to Quote
    fireEvent.click(within(repairDialog).getByRole('button', { name: 'Đóng' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra thay đổi' }));
    const applyDialog = await screen.findByRole('dialog', { name: 'Apply vào báo giá' });
    fireEvent.click(within(applyDialog).getByRole('button', { name: 'Apply vào báo giá' }));

    await waitFor(() => {
      const updated = useQuoteStore.getState().files[0];
      expect(updated.status).toBe('ok');
      expect(updated.hasOpenContours).toBe(false);
      expect(updated.quantity).toBe(5);
      expect(updated.editVersion).toBe(1);
    });
  });
});
```

- [ ] **Step 2: Chạy test xác nhận fail**

Run:
```powershell
npx vitest run src/components/mini-cad/__tests__/contourRepairFlow.test.tsx
```
Expected: FAIL (`Fix` still opens legacy `DxfRepairDialog`, no `Kiểm tra & Vá biên hở` dialog).

- [ ] **Step 3: Tích hợp vào `session.ts`, `MiniCadCanvas.tsx`, `CadIcons.tsx`, `CadRibbon.tsx`**

1. In `session.ts`:
   - Add `'open-contour-repair'` to `UiAction`.
   - Add `contourRepairIssues: ContourRepairIssue[]` and `contourRepairHighlightIds: string[]` to session snapshot (default `[]`, cleared in `cancel()`).
   - Add `REPAIR|HEAL|CHECKCONTOUR` to command regex and handler (`if (['REPAIR', 'HEAL', 'CHECKCONTOUR'].includes(keyword)) { cancel(); requestUiAction('open-contour-repair'); return; }`).
   - Add `setContourRepairOverlay(issues, highlightIds)` and `applyContourRepair(audit: ContourRepairAuditResult)`:
     ```ts
     function applyContourRepair(audit: ContourRepairAuditResult): boolean {
       if (audit.fixedCount === 0) {
         update({ contourRepairIssues: audit.issues, contourRepairHighlightIds: [], message: 'REPAIR: Không có lỗi tự động vá được trong dung sai hiện tại.' });
         return false;
       }
       const after = new Map<string, CADEntity>();
       for (const e of audit.afterEntities) after.set(e.id, e);
       commit('REPAIR_CONTOURS', after);
       update({
         contourRepairIssues: [],
         contourRepairHighlightIds: [],
         message: `REPAIR: Đã vá ${audit.fixedCount} lỗi biên hở (1 bước Undo).`,
       });
       return true;
     }
     ```
2. In `MiniCadCanvas.tsx`:
   - Render Konva overlay markers inside the top overlay `<Layer>` for each `issue` in `interaction.contourRepairIssues`:
     - Target `<Circle>` at `issue.location` (`radius={8 / camera.zoom}`, `stroke={issue.autoFixable ? '#f59e0b' : '#ef4444'}`, `strokeWidth={2 / camera.zoom}`).
     - When `issue.endpoint2` exists: dashed connector `<Line points={[issue.location.x, issue.location.y, issue.endpoint2.x, issue.endpoint2.y]} stroke="#ef4444" dash={[4 / camera.zoom, 2 / camera.zoom]} strokeWidth={1.5 / camera.zoom} />`.
3. In `CadIcons.tsx` & `CadRibbon.tsx`:
   - Add `'repair'` icon to `CadIcons.tsx`.
   - Add `contourRepairOpen: boolean` & `onOpenContourRepair(): void` props to `CadRibbon.tsx`, placing the **"Vá biên hở"** button right beside **Overkill** in both the Home mini-utilities column and the Drawing Utilities panel.
4. Create `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/ContourRepairDialog.tsx`:
   - Follows exact visual & keyboard accessibility structure of `OverkillDialog.tsx` (`role="dialog"`, `aria-label="Kiểm tra & Vá biên hở"`, Esc closes, Tab focus trap).
   - Auto-scans on open with default `0.5 mm` tolerance, shows preset chips (`0.05` .. `2.0 mm`), lists each issue with severity badge (`Auto-Fix` vs `Thủ công`), clicking an issue calls `onLocateIssue(issue)` (zooms camera to `issue.location` + selects `issue.entityIds`), button `Tự động vá (${audit.fixedCount} lỗi)` calls `onApply(audit)`.
5. In `MiniCad.tsx`:
   - Add `contourRepairOpen` state + `pendingAutoRepairRef` (read from `location.state?.autoOpenContourRepair`).
   - Open `ContourRepairDialog` automatically in `onOpen` callback when `pendingAutoRepairRef.current` is true!
   - Handle `uiAction === 'open-contour-repair'` from session command line.

- [ ] **Step 4: Tạm nối `FileListGrid` nút `Fix` sang MiniCAD (chi tiết đầy đủ ở Task 6) và chạy test**

Run:
```powershell
npx vitest run src/components/mini-cad/__tests__/contourRepairFlow.test.tsx src/components/mini-cad/__tests__/contourRepair.test.ts
```
Expected: ALL PASS.

- [ ] **Step 5: Commit**

```powershell
git add src/components/mini-cad/ContourRepairDialog.tsx src/components/mini-cad/session.ts src/components/mini-cad/MiniCadCanvas.tsx src/components/mini-cad/CadIcons.tsx src/components/mini-cad/CadRibbon.tsx src/pages/MiniCad.tsx src/components/mini-cad/__tests__/contourRepairFlow.test.tsx
git commit -m "feat(mini-cad): add ContourRepairDialog, canvas defect markers, and Fix handoff"
```

---

## Task 6: Gỡ bỏ toàn bộ nút `DXF Healing (legacy)` khỏi Upload, PartLibrary & Tablet View

**Files:**
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/EditInCadButton.tsx`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/components/FileList/FileListGrid.tsx`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/pages/PartLibrary.tsx`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/components/PartLibrary/MobilePartLibraryView.tsx`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/components/mini-cad/__tests__/quoteEditFlow.test.tsx`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/platform/__tests__/webMobileResponsive.test.tsx`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/__tests__/dwgDxfInspectorAndRouting.test.tsx`

- [ ] **Step 1: Tạo helper `openFileInMiniCad` trong `EditInCadButton.tsx`**

Export a reusable function so `FileListGrid` (`Fix` button) and `PartLibrary` (Tablet card edit button) share one consistent handoff path:

```tsx
export function queueAndNavigateToMiniCad(
  navigate: ReturnType<typeof useNavigate>,
  fileId: string,
  origin: CadOrigin['route'],
  options?: { autoOpenContourRepair?: boolean },
) {
  const target = captureQuoteEdit(fileId, origin);
  queueQuoteEdit(target);
  navigate('/cad', {
    state: {
      cadEditId: target.handoffId,
      ...(options?.autoOpenContourRepair ? { autoOpenContourRepair: true } : {}),
    },
  });
}
```

- [ ] **Step 2: Gỡ `DXF Healing (legacy)` & `DxfRepairDialog` khỏi `FileListGrid.tsx`**

In `smart-cut-quote-tauri/smart-cut-quote/src/components/FileList/FileListGrid.tsx`:
- Remove imports: `EditIcon`, `DxfRepairDialog`, `PartIsolationInfo`, `analyzeDxfForParts`, `calculatePolygonPerimeter`.
- Remove states & handlers: `healingDialogOpen`, `selectedFilePath`, `selectedPartIsolation`, `handleOpenHealing`, `handleCloseHealing`, `handleSaveHealing`, `handleSaveComplete`, and the `<DxfRepairDialog ... />` block (lines 633–642).
- Remove the `DXF Healing (legacy)` pencil `<Tooltip>/<IconButton>` block (lines 597–608).
- Update the red **`Fix`** button (`onClick`) at line 572 to call `queueAndNavigateToMiniCad(navigate, file.id, '/upload', { autoOpenContourRepair: true })`.

- [ ] **Step 3: Gỡ `DXF Healing (legacy)` & `DxfRepairDialog` khỏi `PartLibrary.tsx` và chuyển nút Tablet sang MiniCAD**

1. In `smart-cut-quote-tauri/smart-cut-quote/src/pages/PartLibrary.tsx`:
   - Remove `DxfRepairDialog`, `PartIsolationInfo`, `editFilePath`, `editPartIsolation`, `handleOpenDxfRepair`, `handleCloseDxfRepair`, `handleDxfRepairSaveComplete`, the Desktop `DXF Healing (legacy)` pencil button (lines 1547–1559), and both `<DxfRepairDialog />` mounts (lines 1723, 2078).
   - Add `handleOpenMiniCadFromTablet = useCallback((file: DxfFile) => { queueAndNavigateToMiniCad(navigate, file.id, '/library'); }, [navigate]);` and pass `onOpenMiniCad={isTablet ? handleOpenMiniCadFromTablet : undefined}` to `<MobilePartLibraryView />`.
2. In `smart-cut-quote-tauri/smart-cut-quote/src/components/PartLibrary/MobilePartLibraryView.tsx`:
   - Rename prop `onOpenDxfRepair` → `onOpenMiniCad`.
   - Keep button visible on Tablet (`isTablet && onOpenMiniCad`) and hidden on Mobile (`< 768px`), with `data-testid={`partlibrary-tablet-minicad-btn-${idx}`}` and tooltip `Mở Mini CAD` / `Edit in Mini CAD`.

- [ ] **Step 4: Cập nhật 3 file test cũ còn tham chiếu `DXF Healing (legacy)` / `DxfRepairDialog`**

1. `quoteEditFlow.test.tsx`:
   - Remove `vi.mock('../../dxf-editor/DxfRepairDialog', ...)`.
   - Update line 82–87 test: assert `expect(screen.queryByRole('button', { name: 'DXF Healing (legacy)' })).not.toBeInTheDocument()` and `Edit in Mini CAD` opens the source cleanly.
2. `webMobileResponsive.test.tsx`:
   - Update Tablet PartLibrary responsive test (lines 768–821): assert `partlibrary-tablet-minicad-btn-0` is hidden on Mobile (390px), visible on Tablet (768px), and clicking it navigates into `/cad` with `editTarget` handoff.
   - Replace legacy `DxfRepairDialog` multi-part test (lines 995–1120) with equivalent MiniCAD Forgiving multi-part edit + Apply round-trip test from Tablet `PartLibrary`!
3. `dwgDxfInspectorAndRouting.test.tsx`:
   - Remove unused `vi.mock('../components/dxf-editor/DxfRepairDialog', ...)`.

- [ ] **Step 5: Chạy toàn bộ test suite & TypeScript build check**

Run (cwd: `smart-cut-quote-tauri/smart-cut-quote`):
```powershell
npx vitest run
npm run build:plain
npm run build:web:plain
```
Expected: 100% tests PASS, zero TypeScript / Vite build errors for both Desktop & Web targets.

- [ ] **Step 6: Commit**

```powershell
git add src/components/mini-cad/EditInCadButton.tsx src/components/FileList/FileListGrid.tsx src/pages/PartLibrary.tsx src/components/PartLibrary/MobilePartLibraryView.tsx src/components/mini-cad/__tests__/quoteEditFlow.test.tsx src/platform/__tests__/webMobileResponsive.test.tsx src/__tests__/dwgDxfInspectorAndRouting.test.tsx
git commit -m "refactor(ui): remove legacy DXF Healing entrypoints and unify editing in MiniCAD"
```

---

## Task 7 (Approval-Gated): Dọn dẹp file legacy đã ngừng sử dụng

> **SAFETY GATE (Brand Global Rules):** KHÔNG tự ý xóa bất kỳ file nào cho tới khi nhận được **xác nhận xóa tường minh từ người dùng** cho danh sách file chính xác dưới đây.

**Files dự kiến dọn sau khi Task 1–6 đã pass và người dùng duyệt xóa:**
1. Chuyển 2 file overlay dùng chung ra khỏi `components/dxf-editor/overlays/`:
   - Copy `src/components/dxf-editor/overlays/SelectionBox.tsx` và `SnapIndicator.tsx` sang `src/components/mini-cad/overlays/` và đổi import trong `MiniCadCanvas.tsx`.
2. Sau khi xác minh không còn bất kỳ import nào trong `src/`, trình người dùng danh sách chính xác để xin phép xóa:
   - `smart-cut-quote-tauri/smart-cut-quote/src/components/dxf-editor/` (toàn bộ thư mục legacy repair UI: `DxfRepairDialog.tsx`, `DxfRepairEditor.tsx`, `EditorCanvas.tsx`, `ui/`, `overlays/`)
   - `smart-cut-quote-tauri/smart-cut-quote/src/components/DxfHealing/` (`DxfHealingDialog.tsx`, `DxfCanvas.tsx`, v.v.)
   - `smart-cut-quote-tauri/smart-cut-quote/src/pages/FileHealing.tsx`
   - `smart-cut-quote-tauri/smart-cut-quote/src/pages/DxfEditorTest.tsx` (và route `/dxf-editor-test` trong `App.tsx` + 4 dòng mock trong test)
3. **Giữ nguyên (KHÔNG xóa):**
   - `smart-cut-quote-tauri/packages/core/src/lib/dxf-editor/*` (store & geometry lõi của MiniCAD)
   - `smart-cut-quote-tauri/packages/core/src/services/dxfValidationService.ts` & `dxfParserService.ts`

- [ ] **Step 1: Di chuyển 2 overlay dùng chung & kiểm tra tham chiếu còn sót**
- [ ] **Step 2: Xin xác nhận xóa file tường minh từ người dùng với danh sách đường dẫn tuyệt đối**
- [ ] **Step 3: Xóa các file đã được duyệt, cập nhật `App.tsx` & 4 test mock `DxfEditorTest`**
- [ ] **Step 4: Chạy lại `npx vitest run`, `npm run build:plain`, `npm run build:web:plain` và commit**

---

## Task 8: Photo-to-CAD → Thêm thẳng vào Báo giá từ mọi điểm vào (kể cả `origin === 'minicad'`)

**Files:**
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/features/photo-to-cad/components/PhotoToCadModal.tsx`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/features/photo-to-cad/components/PhotoToCadButton.tsx`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/pages/MiniCad.tsx`
- Modify: `smart-cut-quote-tauri/smart-cut-quote/src/pages/FileUpload.tsx`
- Test: `smart-cut-quote-tauri/smart-cut-quote/src/features/photo-to-cad/__tests__/photoCadDirectQuoteFromMiniCad.test.tsx`

- [ ] **Step 1: Viết test kiểm tra mở `PhotoToCadModal` với `origin="minicad"` vẫn hiển thị ô SL, nút `Xác nhận kích thước chuẩn mm`, nút `Thêm vào Báo giá`, tự áp dụng thước kẹp khi `onBlur`, và tự đóng modal khi thêm xong ảnh cuối**
- [ ] **Step 2: Cập nhật `PhotoToCadModal.tsx`**:
  - Gỡ điều kiện ẩn `origin !== 'minicad'` khỏi:
    - cảnh báo Scale Safety Gate (`scale-safety-gate-warning`)
    - nút `Xác nhận kích thước hiện tại là chuẩn mm` (`photo-confirm-manual-scale-btn`)
    - ô `Số lượng báo giá (SL)` (`photo-quantity-input`)
    - nút **`Thêm vào Báo giá`** (`photo-add-to-quote-btn`) & nút **`Thêm tất cả ảnh đã chuẩn (N)`** (`photo-batch-add-btn`) — hiển thị song song cạnh nút **`Đưa vào Tab MiniCAD mới`** (`photo-open-minicad-primary-btn`)!
  - Thêm `onBlur` tự động áp dụng thước kẹp (`handleApplyManualCaliper`) trên ô nhập mm Desktop (`photo-caliper-mm-input`) khi người dùng nhập giá trị hợp lệ khác giá trị hiện tại.
  - Truyền `hasRemainingPending` vào `onAddedToQuote?.(addedIds, { hasRemainingPending })` để caller chỉ tự đóng modal khi **không còn ảnh chờ** trong hàng đợi (tránh đóng modal giữa chừng khi thêm nhiều ảnh).
- [ ] **Step 3: Cập nhật `MiniCad.tsx`, `FileUpload.tsx`, `PhotoToCadButton.tsx`**:
  - Trong `MiniCad.tsx`: truyền `onAddedToQuote` cho `<PhotoToCadModal>` để cập nhật `workspace.notice` + hiện thông báo rõ ràng kèm điều hướng/chỉ dẫn về báo giá, và tự đóng modal khi không còn ảnh chờ.
  - Trong `FileUpload.tsx` & `PhotoToCadButton.tsx`: chỉ đóng modal khi `!meta?.hasRemainingPending`, đồng thời đảm bảo `PhotoToCadButton` (Desktop toolbar) cũng tự đóng modal sau khi thêm xong ảnh cuối.
- [ ] **Step 4: Chạy test mới + toàn bộ test `photo-to-cad` & `webMobileResponsive`**

Run:
```powershell
npx vitest run src/features/photo-to-cad/__tests__ src/platform/__tests__/webMobileResponsive.test.tsx
```
Expected: ALL PASS.

