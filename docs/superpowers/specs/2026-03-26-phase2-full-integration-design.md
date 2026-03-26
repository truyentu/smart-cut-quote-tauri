# Phase 2: Full Integration — Design Spec

## Goal

Wire the existing WASM nesting engine, cost calculation pipeline, and quote CRUD into the web workshop pages built in Phase 1. After Phase 2, a workshop owner can: upload DXF → configure parts → Calculate Quote (batch nesting + costs) → view/adjust nesting → edit costs → save as quote → manage quotes. All in browser.

## Context

Phase 1 delivered:
- 5 workshop pages (Dashboard, Part Library, Nesting, Quotes, Settings) — UI complete
- WASM nesting engine (`nestingEngine.ts`, 330 lines) — code correct, binary present (584KB), **never called**
- Web pricing calculator (`calculator.ts`, 356 lines) — all formulas implemented
- SupabaseDatabase adapter — SQL→PostgREST working
- Quote store (Zustand) — state shape ready, `nestingResult` exposed but never populated
- Supabase migrations — all tables + RPC functions deployed

Phase 2 is **integration work** — connecting existing pieces, not building new ones.

## Non-Goals

- PDF export (Phase 3)
- Customer portal changes (separate track)
- Auth guard / middleware (polish, not core)
- Desktop-to-web sync
- Mobile responsive (Phase 3)

---

## Architecture

### Data Flow (End-to-End)

```
1. Upload DXF files → quoteStore.files[]
   ↓
2. Parse DXF on upload → extract metadata (cutLength, pierceCount, area, boundingBox)
   ↓
3. Part Library: user configs material + machine + qty + operations
   ↓
4. "Calculate Quote" button:
   a. Group files by (materialGroup + thickness)
   b. Per batch: convert DXF → sparrow JSON → WASM runNesting()
   c. Store batchedNestingResults[] + best nestingResult in quoteStore
   d. Per file: calculate fabrication cost (cutting + piercing + operations + markup)
   e. Per batch: calculate material cost from nesting strip dimensions
   f. Update quoteStore: files[].unitFabricationCost, materialCostsByType[]
   ↓
5. UI auto-updates: DataGrid shows costs, CostSummary shows totals
   ↓
6. (Optional) Nesting page: view SVG, adjust params, Recalculate, Apply to Quote
   ↓
7. Edit Cost panel: adjust markup, see profit estimation
   ↓
8. "Save as Quote": persist to workshop_quotes table with auto-generated quote number
   ↓
9. Quotes page: list quotes, click to view detail, change status
```

### Key Integration Points

| What | From | To | How |
|------|------|----|-----|
| DXF parsing | File upload | quoteStore.files[].metadata | `convertDxfToJson()` from @smart-cut/core on upload |
| Nesting | "Calculate Quote" button | quoteStore.nestingResult | `runNesting()` from nestingEngine.ts |
| Fabrication cost | Post-nesting | quoteStore.files[].unitFabricationCost | Web calculator functions |
| Material cost | Post-nesting | quoteStore.materialCostsByType[] | Web calculator + nesting strip dimensions |
| Save quote | "Save as Quote" button | workshop_quotes table | Supabase insert via adapter |
| Quote list | Quotes page | UI | Supabase select (already working) |
| Quote detail | Quote row click | Detail page | New page, Supabase select by id |

---

## Component Design

### 1. DXF Metadata Extraction (on Upload)

**Where:** `quoteStore.addFiles()` action (lines 299-325)

**Current:** Files added with raw content only. No metadata until nesting runs.

**Change:** After adding file to store, immediately parse DXF content and extract:
- `cutLength` (total cutting path length in mm)
- `pierceCount` (number of contours = pierce points)
- `area` (bounding box area in mm²)
- `boundingBox` (width × height in mm)

**Implementation:** Call `convertDxfToJson()` from @smart-cut/core's DXF converter. This function already exists and is used by the WASM nesting pipeline. Extract geometry info from the conversion result.

**Fallback:** If conversion fails (malformed DXF), set `file.status = 'error'` with descriptive message. Don't block other files.

**Result:** Part Library shows cut length + dimensions immediately after upload, before any nesting.

---

### 2. Batched WASM Nesting (Calculate Quote)

**Where:** `handleCalculateQuote()` in `parts/page.tsx` (lines 138-161, currently TODO stub)

**Flow:**
```typescript
async function handleCalculateQuote() {
  // 1. Filter valid files (status !== 'error', has material assigned)
  // 2. Load nesting settings from workshop_settings table
  // 3. Group files by materialGroup + thickness
  // 4. For each batch:
  //    a. Prepare DxfFileData[] for WASM (name, content, quantity)
  //    b. Build NestingConfig from settings
  //    c. Call runNesting(batchFiles, config) from nestingEngine.ts
  //    d. Store result in batchedResults[]
  // 5. Select best batch (highest utilization) → setNestingResult()
  // 6. Calculate fabrication costs per file (see §3)
  // 7. Calculate material costs per batch (see §4)
  // 8. Update store with all costs
}
```

**Batching logic:** Group by `file.materialGroup + '-' + file.materialThickness + 'mm'`. Each batch runs a separate WASM nesting call. Different materials/thicknesses should never mix on the same sheet.

**NestingConfig mapping:**
```typescript
{
  strip_height: settings.nesting_strip_height || 6000,     // mm
  part_spacing: settings.nesting_part_spacing || 5,         // mm
  time_limit: settings.nesting_time_limit || 60,            // seconds
  mode: 'production',
  n_workers: 1,                                             // browser = single thread
  use_early_termination: true,
  seed: 42
}
```

**Error handling:** If a batch fails, log error but continue with remaining batches. Show partial results + warning.

**Store updates after success:**
- `quoteStore.nestingResult` ← best batch result
- New state: `quoteStore.batchedNestingResults` ← all batch results (add to store if not exists)

---

### 3. Fabrication Cost Calculation

**Where:** Inside `handleCalculateQuote()`, after nesting completes.

**Per-file calculation using web calculator functions:**
```
cuttingCost = calculateCuttingCost(file.metadata.cutLength, machine.cutting_speed, machine.hourly_rate, file.quantity)
piercingCost = calculatePiercingCost(file.metadata.pierceCount, machine.pierce_cost, file.quantity)
operationsCost = calculateOperationsCost(file.operations, file.metadata, file.quantity, allOperations)
subtotal = cuttingCost + piercingCost + operationsCost
totalFabricationCost = subtotal × (1 + priceMarkup / 100)
unitFabricationCost = totalFabricationCost / file.quantity
```

**Data sources:**
- `file.metadata` — from DXF extraction (§1)
- `machine` — looked up from `machines` table by `file.machine`
- `allOperations` — loaded from `operations` table
- `priceMarkup` — from `file.priceMarkup` or `settings.default_price_markup`

**Store updates:**
- `file.unitFabricationCost` ← calculated
- `file.totalFabricationCost` ← calculated

---

### 4. Material Cost Calculation

**Where:** Inside `handleCalculateQuote()`, after nesting completes.

**Per-batch calculation:**
```
stripArea_m2 = (nestingResult.stripWidth × nestingResult.stripHeight) / 1_000_000
volume_m3 = stripArea_m2 × (thickness_mm / 1000)
weight_kg = volume_m3 × density_kg_m3
baseCost = weight_kg × price_per_kg
totalMaterialCost = baseCost × (1 + materialMarkup / 100)
```

**Data sources:**
- `nestingResult.stripWidth/Height` — from WASM result
- Material properties — from `material_stock` table (density, price_per_kg)
- `materialMarkup` — from `settings.default_material_markup`

**Store updates:**
- `quoteStore.materialCostsByType[]` ← array of `{ materialGroup, grade, thickness, area, costPerM2, totalCost, stripWidth, stripHeight }`

---

### 5. Nesting Page Integration

**Where:** `nesting/page.tsx` (lines 90-114, currently TODO stub)

**"Run Nesting" handler:**
```typescript
async function handleRunNesting() {
  // 1. Collect files from quoteStore
  // 2. Build NestingConfig from local UI state (stripHeight, partSpacing, timeLimit, nestingMode)
  // 3. Call runNesting(files, config) — single run, not batched
  // 4. setNestingResult(result) — updates store, SVG renders automatically
}
```

**Key difference from Library:**
- Library: batched (per material+thickness), auto-calculates costs
- Nesting page: single run (all files), adjustable params, NO auto-cost calculation
- Cost sync happens via existing "Apply to Quote" button (already implemented)

**No changes needed to Apply to Quote** — it already works if nestingResult is populated.

---

### 6. Quote CRUD

#### 6a. Save Quote

**Where:** New "Save as Quote" button in Part Library or Edit Cost panel

**Flow:**
1. User clicks "Save as Quote"
2. Generate quote number via RPC `ws_generate_quote_number(workshop_id, 'QT')`
3. Build quote data object:
   ```typescript
   {
     quote_number: generated,
     status: 'draft',
     data: {
       clientName: customerName || 'Walk-in',
       files: files.map(f => ({ name, quantity, material, machine, operations, costs })),
       nestingResult: nestingResult,
       materialCostsByType: materialCostsByType,
       totalFabricationCost: sumOfAllFabCosts,
       totalMaterialCost: sumOfAllMatCosts,
       totalCost: fab + mat,
       priceMarkup: defaultMarkup,
       materialMarkup: defaultMatMarkup,
     },
     workshop_id: currentWorkshopId
   }
   ```
4. Insert into `workshop_quotes` table via Supabase
5. Show success notification with quote number
6. Navigate to quotes list

#### 6b. Quote List Enhancement

**Where:** `quotes/page.tsx`

**Changes:**
- Table rows clickable → navigate to `/workshop/quotes/[id]`
- "New Quote" button → navigate to `/workshop/parts` (upload + library flow)
- Add status filter tabs: All / Draft / Sent / Accepted / Rejected

#### 6c. Quote Detail Page

**Where:** New page `web/src/app/(workshop)/quotes/[id]/page.tsx`

**Features:**
- Read quote data from `workshop_quotes` table by id
- Display: quote number, client name, date, status badge
- Parts table: name, material, qty, unit cost, total cost
- Cost summary: fabrication subtotal, material subtotal, markup, total
- Status change buttons: Draft → Sent → Accepted/Rejected
- "Duplicate as New Quote" button → copy data, new quote number, status=draft

---

### 7. Store Changes

**Add to quoteStore:**
```typescript
// New state
batchedNestingResults: BatchedNestingResult[] | null;  // if not already present

// New actions
setBatchedNestingResults: (batches: BatchedNestingResult[]) => void;
saveQuote: (workshopId: string) => Promise<{ id: string; quoteNumber: string }>;
resetQuote: () => void;  // clear all state for new quote
```

**BatchedNestingResult type:**
```typescript
interface BatchedNestingResult {
  batchKey: string;          // "SS304-3mm"
  materialGroup: string;
  materialThickness: number;
  fileIds: string[];
  nestingResult: NestingResult;
}
```

---

## File Map

| File | Action | Responsibility |
|------|--------|---------------|
| `web/src/stores/quoteStore.ts` | Modify | Add batchedNestingResults, saveQuote, resetQuote |
| `web/src/app/(workshop)/parts/page.tsx` | Modify | Wire Calculate Quote handler |
| `web/src/app/(workshop)/nesting/page.tsx` | Modify | Wire Run Nesting handler |
| `web/src/app/(workshop)/quotes/page.tsx` | Modify | Clickable rows, status tabs, New Quote |
| `web/src/app/(workshop)/quotes/[id]/page.tsx` | Create | Quote detail view |
| `web/src/lib/wasm/nestingEngine.ts` | No change | Already complete |
| `web/src/lib/pricing/calculator.ts` | No change | Already complete |
| `web/src/lib/supabase/database.ts` | No change | Already working |

**Total new files: 1** (quote detail page)
**Total modified files: 4**

---

## Error Handling

| Scenario | Behavior |
|----------|----------|
| WASM fails to load | Show error banner: "Nesting engine failed to load. Please refresh." |
| WASM nesting timeout | Per-batch: skip failed batch, continue others. Show warning listing failed batches. |
| DXF parse fails | Mark file as error, exclude from nesting. Show per-file error. |
| No material assigned | Exclude from batch grouping. Show warning: "X files have no material assigned." |
| No machine assigned | Calculate without cutting/piercing cost. Show warning. |
| Supabase save fails | Show error with retry button. Don't clear local state. |
| Quote number generation fails | Fallback: `QT-${Date.now()}`. Show warning. |

---

## Testing Strategy

**Manual testing (no unit tests for integration wiring):**

1. Upload 3 DXF files → verify metadata appears in Library immediately
2. Assign 2 files SS304 3mm, 1 file Aluminum 2mm → Calculate Quote
   - Verify: 2 batch nesting runs (not 1)
   - Verify: costs appear in DataGrid
   - Verify: CostSummary shows totals
3. Navigate to Nesting → verify SVG loads from Library result
4. Adjust partSpacing → Recalculate → verify new SVG
5. Click Apply to Quote → navigate back to Library → verify material costs updated
6. Open Edit Cost → adjust markup → verify profit recalculates
7. Click Save as Quote → verify quote appears in Quotes list with correct number
8. Click quote row → verify detail page shows correct data
9. Change status Draft → Sent → verify badge updates
10. Duplicate quote → verify new draft created

---

## Risk Mitigation

| Risk | Mitigation |
|------|-----------|
| WASM binary incompatible with browser | `testWasm()` already exists — call on app init, show clear error if fails |
| DXF→sparrow conversion fails | Already handled in nestingEngine.ts with try/catch. Add per-file error status |
| Cost calculation differences web vs desktop | Use same formulas (web calculator matches desktop pricingServiceV2 logic) |
| Supabase adapter can't handle quote save | Quote save is simple INSERT — well within adapter's capability |
| Large DXF files slow parsing | Parse async, show progress per file |
