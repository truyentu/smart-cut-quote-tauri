# Hybrid Nesting Workflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the desync between Library and Nesting page by ensuring Library uses full nesting settings, renaming the button for clarity, and adding "Apply to Quote" on Nesting page to sync recalculated costs back to the store.

**Architecture:** Three targeted changes: (1) Pass `timeLimit` from DB to `runNestingWorkflowWithBatching`, (2) Add cost recalculation + "Apply to Quote" button on Nesting page, (3) Rename Library button and add i18n keys. No structural refactoring needed.

**Tech Stack:** React, TypeScript, MUI, Zustand (quoteStore), existing pricingServiceV2 functions.

---

## File Map

| File | Action | Responsibility |
|------|--------|---------------|
| `src/services/nestingService.ts` | Modify lines 372-414 | Add `timeLimit` param to `runNestingWorkflowWithBatching` |
| `src/pages/PartLibrary.tsx` | Modify lines 195-199, 817 | Pass `timeLimit` to batched nesting, rename button i18n key |
| `src/pages/Nesting.tsx` | Modify heavily | Add imports, material cost calculation, "Apply to Quote" button + UI |
| `src/i18n/locales/en.ts` | Modify lines 187, 230 | Add `calculateQuote`, `applyToQuote` keys |
| `src/i18n/locales/vi.ts` | Modify lines 189, 232 | Add `calculateQuote`, `applyToQuote` keys |

---

### Task 1: Add `timeLimit` to `runNestingWorkflowWithBatching`

**Files:**
- Modify: `src/services/nestingService.ts:372-414`

Currently the function signature is:
```typescript
async function runNestingWorkflowWithBatching(
  files: DxfFile[],
  stripHeight: number = 6000,
  partSpacing: number = 5
)
```
And the inner call at line 410-414 is:
```typescript
const nestingResult = await runNestingWorkflow(
  batchInfo.files,
  stripHeight,
  partSpacing
);
```
Both miss `timeLimit`, so the inner `runNestingWorkflow` uses its default `timeLimit = 15` instead of the DB value (60).

- [ ] **Step 1: Update function signature**

In `src/services/nestingService.ts`, change line 372-376 from:
```typescript
export async function runNestingWorkflowWithBatching(
  files: DxfFile[],
  stripHeight: number = 6000,
  partSpacing: number = 5
): Promise<BatchedNestingWorkflowResult> {
```
to:
```typescript
export async function runNestingWorkflowWithBatching(
  files: DxfFile[],
  stripHeight: number = 6000,
  partSpacing: number = 5,
  timeLimit: number = 60
): Promise<BatchedNestingWorkflowResult> {
```

- [ ] **Step 2: Pass `timeLimit` to inner `runNestingWorkflow` call**

In `src/services/nestingService.ts`, change lines 410-414 from:
```typescript
      const nestingResult = await runNestingWorkflow(
        batchInfo.files,
        stripHeight,
        partSpacing
      );
```
to:
```typescript
      const nestingResult = await runNestingWorkflow(
        batchInfo.files,
        stripHeight,
        partSpacing,
        timeLimit
      );
```

- [ ] **Step 3: Verify no TypeScript errors**

Run: `cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/smart-cut-quote && npx tsc --noEmit 2>&1 | head -20`
Expected: No new errors related to `runNestingWorkflowWithBatching`

---

### Task 2: Pass `timeLimit` from Library to batched nesting

**Files:**
- Modify: `src/pages/PartLibrary.tsx:195-199`

Currently at line 195-199:
```typescript
const batchedResult = await runNestingWorkflowWithBatching(
  selectedFiles,
  nestingSettings.stripHeight,
  nestingSettings.partSpacing
);
```
`nestingSettings` already contains `timeLimit` (loaded from DB at line 191), but it's not passed.

- [ ] **Step 1: Pass `timeLimit` to batched nesting call**

In `src/pages/PartLibrary.tsx`, change lines 195-199 from:
```typescript
      const batchedResult = await runNestingWorkflowWithBatching(
        selectedFiles,
        nestingSettings.stripHeight,
        nestingSettings.partSpacing
      );
```
to:
```typescript
      const batchedResult = await runNestingWorkflowWithBatching(
        selectedFiles,
        nestingSettings.stripHeight,
        nestingSettings.partSpacing,
        nestingSettings.timeLimit
      );
```

- [ ] **Step 2: Verify no TypeScript errors**

Run: `cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/smart-cut-quote && npx tsc --noEmit 2>&1 | head -20`
Expected: No new errors

- [ ] **Step 3: Commit**

```bash
git add src/services/nestingService.ts src/pages/PartLibrary.tsx
git commit -m "fix: pass timeLimit from DB to batched nesting workflow

Library was ignoring timeLimit when calling runNestingWorkflowWithBatching,
causing nesting to use default 15s instead of DB-configured value (60s).
Now both Library and Nesting page use the same settings from DB."
```

---

### Task 3: Rename Library button i18n keys

**Files:**
- Modify: `src/i18n/locales/en.ts:187`
- Modify: `src/i18n/locales/vi.ts:189`

The button text should change from "Run Nesting & Calculate Cost" to "Calculate Quote" since that better describes what the button actually does (nest + calculate all costs).

- [ ] **Step 1: Update English i18n**

In `src/i18n/locales/en.ts`, change line 187 from:
```typescript
    runNesting: 'Run Nesting & Calculate Cost',
```
to:
```typescript
    runNesting: 'Calculate Quote',
```

- [ ] **Step 2: Update Vietnamese i18n**

In `src/i18n/locales/vi.ts`, change line 189 from:
```typescript
    runNesting: 'Chạy Nest & Tính giá',
```
to:
```typescript
    runNesting: 'Tính báo giá',
```

- [ ] **Step 3: Update `configureHint` to reference new button name**

In `src/i18n/locales/en.ts`, change line 199 from:
```typescript
    configureHint: 'Configure materials, machines, and operations for each part. Click "Run Nesting & Calculate Cost" to process batches and calculate real costs.',
```
to:
```typescript
    configureHint: 'Configure materials, machines, and operations for each part. Click "Calculate Quote" to process batches and calculate real costs.',
```

In `src/i18n/locales/vi.ts`, change line 201 from:
```typescript
    configureHint: 'Cấu hình vật liệu, máy móc và công đoạn cho từng chi tiết. Nhấn "Chạy Nest & Tính giá" để xử lý và tính giá thực tế.',
```
to:
```typescript
    configureHint: 'Cấu hình vật liệu, máy móc và công đoạn cho từng chi tiết. Nhấn "Tính báo giá" để xử lý và tính giá thực tế.',
```

- [ ] **Step 4: Add new i18n keys for Nesting page "Apply to Quote" button**

In `src/i18n/locales/en.ts`, after line 230 (`runNesting: 'Run Nesting',`), add:
```typescript
    applyToQuote: 'Apply to Quote',
    costImpact: 'Cost Impact',
    materialCostUpdated: 'Material cost updated from new nesting result',
    appliedSuccess: 'Nesting result applied to quote successfully',
```

In `src/i18n/locales/vi.ts`, after line 232 (`runNesting: 'Chạy Nest',`), add:
```typescript
    applyToQuote: 'Áp dụng vào báo giá',
    costImpact: 'Ảnh hưởng giá',
    materialCostUpdated: 'Chi phí vật liệu đã cập nhật từ kết quả nest mới',
    appliedSuccess: 'Đã áp dụng kết quả nest vào báo giá',
```

- [ ] **Step 5: Commit**

```bash
git add src/i18n/locales/en.ts src/i18n/locales/vi.ts
git commit -m "feat: rename Library button to Calculate Quote, add Apply to Quote i18n keys"
```

---

### Task 4: Add "Apply to Quote" with cost recalculation on Nesting page

This is the main task. When user recalculates nesting on the Nesting page, they need a way to sync the new nesting result back to the quote store WITH updated material costs.

**Files:**
- Modify: `src/pages/Nesting.tsx`

**What to add:**
1. Import pricing functions + database functions + store setters
2. State for "apply" loading + success message
3. `handleApplyToQuote` function that recalculates material costs from current nesting result
4. "Apply to Quote" button + cost impact UI panel

- [ ] **Step 1: Add imports to Nesting.tsx**

In `src/pages/Nesting.tsx`, add to the existing imports at the top of the file.

After line 36 (`import { useI18n } from '../i18n';`), add:
```typescript
import SaveIcon from '@mui/icons-material/Save';
import {
  calculateMaterialCost,
  getSettings,
} from '../services/pricingServiceV2';
import {
  getAllMaterials,
  MaterialStock,
} from '../services/database';
```

- [ ] **Step 2: Add store selectors for batched results and material costs**

In `src/pages/Nesting.tsx`, after line 46 (`const setNestingResult = useQuoteStore(...)`), add:
```typescript
  const materialCostsByType = useQuoteStore((state) => state.materialCostsByType);
  const setMaterialCostsByType = useQuoteStore((state) => state.setMaterialCostsByType);
```

- [ ] **Step 3: Add state variables for apply workflow**

In `src/pages/Nesting.tsx`, after line 56 (`const [selectedBin, setSelectedBin] = useState<number>(0);`), add:
```typescript
  const [applying, setApplying] = useState(false);
  const [applySuccess, setApplySuccess] = useState(false);
  const [materials, setMaterials] = useState<MaterialStock[]>([]);
```

- [ ] **Step 4: Add useEffect to load materials**

In `src/pages/Nesting.tsx`, after the existing `loadSettings` useEffect (after line 72), add:
```typescript
  // Load materials from database for cost calculation
  useEffect(() => {
    getAllMaterials().then(setMaterials).catch(console.error);
  }, []);
```

- [ ] **Step 5: Add `handleApplyToQuote` function**

**Design note:** The Nesting page uses `runNestingWorkflow` (single run, NOT batched). When user recalculates here, only `nestingResult` in the store is updated — `batchedNestingResults` still holds OLD data from Library. Therefore, `handleApplyToQuote` must use the CURRENT `nestingResult` (which has `stripWidth`/`stripHeight`) combined with the files' material info to recalculate material cost. It determines the dominant material from files since all files on this page share nesting context.

In `src/pages/Nesting.tsx`, after the `handleStartNesting` function (after line 127), add:
```typescript
  const handleApplyToQuote = async () => {
    if (!nestingResult) return;

    setApplying(true);
    try {
      const settings = await getSettings();
      const materialMarkupMultiplier = 1 + (settings.default_material_markup || 0) / 100;
      const updatedMaterialCosts: typeof materialCostsByType = [];

      // Group files by material+thickness (same logic as Library batching)
      const materialGroups = new Map<string, { materialGroup: string; thickness: number; files: typeof files }>();
      for (const file of files) {
        const matGroup = file.materialGroup || file.material?.name || 'Unknown';
        const matThickness = file.materialThickness || file.material?.thickness || 0;
        const key = `${matGroup}-${matThickness}mm`;
        if (!materialGroups.has(key)) {
          materialGroups.set(key, { materialGroup: matGroup, thickness: matThickness, files: [] });
        }
        materialGroups.get(key)!.files.push(file);
      }

      // For each material group, calculate cost using current nestingResult dimensions
      // Note: Nesting page runs a single (non-batched) nest, so we use the single
      // nestingResult strip dimensions. For multi-material quotes, the user should
      // use Library's "Calculate Quote" which runs batched nesting per material.
      for (const [, group] of materialGroups) {
        const batchMaterial = materials.find(
          (m) => m.name === group.materialGroup && m.thickness === group.thickness
        );
        if (!batchMaterial) continue;

        const stripArea = (nestingResult.stripWidth * nestingResult.stripHeight) / 1_000_000;
        const materialCost = calculateMaterialCost(
          nestingResult.stripWidth,
          nestingResult.stripHeight,
          batchMaterial,
          1
        );
        const totalCost = materialCost * materialMarkupMultiplier;

        updatedMaterialCosts.push({
          materialGroup: group.materialGroup,
          grade: batchMaterial.grade,
          thickness: group.thickness,
          area: Math.round(stripArea * 100) / 100,
          costPerM2: Math.round((totalCost / stripArea) * 100) / 100,
          totalCost: Math.round(totalCost * 100) / 100,
          stripWidth: nestingResult.stripWidth,
          stripHeight: nestingResult.stripHeight,
        });
      }

      setMaterialCostsByType(updatedMaterialCosts);
      setApplySuccess(true);
      setTimeout(() => setApplySuccess(false), 5000);
    } catch (err: any) {
      console.error('Failed to apply nesting to quote:', err);
      setError(err.message || 'Failed to apply nesting result');
    } finally {
      setApplying(false);
    }
  };
```

- [ ] **Step 6: Add "Apply to Quote" button + Cost Impact panel to JSX**

In `src/pages/Nesting.tsx`, find the existing recalculate button block (around line 242-251). After the existing `{error && ...}` Alert block (after line 257), but BEFORE the existing `<Divider />` at line 259, add the Apply to Quote button and cost impact section:

```tsx
          {/* Apply to Quote - only show when nesting result exists */}
          {nestingResult && nestingSvgUrl && (
            <>
              <Typography variant="subtitle2" color="text.secondary">
                {t.nesting.costImpact}
              </Typography>

              {/* Current material cost summary */}
              {materialCostsByType.length > 0 && (
                <Box sx={{ p: 1, bgcolor: 'grey.50', borderRadius: 1 }}>
                  {materialCostsByType.map((mc, idx) => (
                    <Typography key={idx} variant="body2">
                      {mc.materialGroup} {mc.thickness}mm: {mc.totalCost.toLocaleString()} ₫
                      <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                        ({mc.area} m², {(mc.stripWidth || 0).toFixed(0)}×{(mc.stripHeight || 0).toFixed(0)}mm)
                      </Typography>
                    </Typography>
                  ))}
                </Box>
              )}

              <Button
                variant="contained"
                color="success"
                fullWidth
                onClick={handleApplyToQuote}
                disabled={applying || !nestingResult}
                startIcon={applying ? <CircularProgress size={20} /> : <SaveIcon />}
              >
                {applying ? 'Applying...' : t.nesting.applyToQuote}
              </Button>

              {applySuccess && (
                <Alert severity="success" onClose={() => setApplySuccess(false)}>
                  {t.nesting.appliedSuccess}
                </Alert>
              )}
            </>
          )}
```

- [ ] **Step 7: Verify TypeScript compiles**

Run: `cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/smart-cut-quote && npx tsc --noEmit 2>&1 | head -30`
Expected: No errors

- [ ] **Step 8: Commit**

```bash
git add src/pages/Nesting.tsx
git commit -m "feat: add Apply to Quote button on Nesting page

When user recalculates nesting with different parameters on the Nesting page,
they can now click 'Apply to Quote' to sync the updated material costs back
to the quote store. This fixes the desync where Nesting page recalculation
did not update costs in Library/Summary."
```

---

### Task 5: Verify full workflow end-to-end

- [ ] **Step 1: Start dev server**

Run: `cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/smart-cut-quote && npm run dev`

- [ ] **Step 2: Manual test workflow**

1. Upload DXF files
2. In Library: config material + machine + qty
3. Click "Calculate Quote" → verify nesting runs with correct timeLimit
4. Verify costs appear on DataGrid
5. Navigate to Nesting page → verify result is loaded from store
6. Adjust params (e.g., change partSpacing) → click Recalculate
7. See new SVG + utilization
8. See "Cost Impact" section with current material costs
9. Click "Apply to Quote" → verify success message
10. Navigate back to Library → verify material costs updated

- [ ] **Step 3: Final commit if any fixes needed**
