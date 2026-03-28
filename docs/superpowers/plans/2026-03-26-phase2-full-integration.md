# Phase 2: Full Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wire the WASM nesting engine, cost calculation pipeline, and quote CRUD into the existing web workshop pages so a workshop owner can upload DXF → configure → Calculate Quote → save/manage quotes entirely in-browser.

**Architecture:** Bottom-up integration: (1) Supabase migration for quotes table, (2) Store enhancements, (3) DXF metadata extraction on upload, (4) WASM nesting wired into Calculate Quote, (5) WASM nesting wired into Nesting page, (6) Quote save flow, (7) Quote detail page. Each task builds on the previous but produces a testable increment.

**Tech Stack:** Next.js 14, TypeScript, Zustand, Supabase (PostgREST), @smart-cut/core (DXF converter), WASM nesting engine (Rust-compiled), shadcn/ui.

---

## File Map

| File | Action | Responsibility |
|------|--------|---------------|
| `supabase/migrations/007_create_workshop_quotes.sql` | Create | Workshop quotes table + RPC for quote number |
| `web/src/stores/quoteStore.ts` | Modify | Add batchedNestingResults, saveQuote action, resetQuote |
| `web/src/lib/dxf/extractMetadata.ts` | Create | Parse DXF content → extract cutLength, pierceCount, area, boundingBox |
| `web/src/app/(workshop)/parts/page.tsx` | Modify | Wire handleCalculateQuote to WASM + cost pipeline |
| `web/src/app/(workshop)/nesting/page.tsx` | Modify | Wire handleRunNesting to WASM engine |
| `web/src/app/(workshop)/quotes/page.tsx` | Modify | Clickable rows, New Quote navigation, status filter |
| `web/src/app/(workshop)/quotes/[id]/page.tsx` | Create | Quote detail view with status management |

---

### Task 1: Supabase Migration — workshop_quotes Table

**Files:**
- Create: `supabase/migrations/007_create_workshop_quotes.sql`

This table doesn't exist yet. The quotes page queries it but gets empty results. We need the table + an RPC function for auto-incrementing quote numbers.

- [ ] **Step 1: Create the migration file**

Create `supabase/migrations/007_create_workshop_quotes.sql`:

```sql
-- Workshop quotes table
CREATE TABLE IF NOT EXISTS workshop_quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id UUID NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
  quote_number VARCHAR(50) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'draft',
  data JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT valid_status CHECK (status IN ('draft', 'sent', 'accepted', 'rejected'))
);

-- Index for workshop queries
CREATE INDEX idx_workshop_quotes_workshop_id ON workshop_quotes(workshop_id);
CREATE INDEX idx_workshop_quotes_status ON workshop_quotes(workshop_id, status);

-- Auto-update updated_at
CREATE TRIGGER set_workshop_quotes_updated_at
  BEFORE UPDATE ON workshop_quotes
  FOR EACH ROW
  EXECUTE FUNCTION update_updated_at_column();

-- RPC: Generate next quote number for a workshop
-- Format: QT-YYYY-0001
CREATE OR REPLACE FUNCTION generate_quote_number(p_workshop_id UUID)
RETURNS TEXT AS $$
DECLARE
  current_year TEXT;
  next_num INTEGER;
  result TEXT;
BEGIN
  current_year := to_char(now(), 'YYYY');

  SELECT COUNT(*) + 1 INTO next_num
  FROM workshop_quotes
  WHERE workshop_id = p_workshop_id
    AND quote_number LIKE 'QT-' || current_year || '-%';

  result := 'QT-' || current_year || '-' || lpad(next_num::TEXT, 4, '0');
  RETURN result;
END;
$$ LANGUAGE plpgsql;

-- Enable RLS
ALTER TABLE workshop_quotes ENABLE ROW LEVEL SECURITY;

-- RLS policy: workshop members can CRUD their own quotes
CREATE POLICY "workshop_quotes_access" ON workshop_quotes
  FOR ALL
  USING (
    workshop_id IN (
      SELECT workshop_id FROM workshop_members
      WHERE user_id = auth.uid()
    )
  );
```

- [ ] **Step 2: Apply the migration**

Run:
```bash
cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri && npx supabase db push
```

If running locally with Supabase CLI. Otherwise, apply via Supabase Dashboard SQL Editor.

- [ ] **Step 3: Verify table exists**

Run this SQL in Supabase Dashboard or via `psql`:
```sql
SELECT * FROM workshop_quotes LIMIT 1;
SELECT generate_quote_number('00000000-0000-0000-0000-000000000000');
```

Expected: Empty result for SELECT, and a quote number like `QT-2026-0001` from the function.

- [ ] **Step 4: Commit**

```bash
cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri
git add supabase/migrations/007_create_workshop_quotes.sql
git commit -m "feat: add workshop_quotes table migration with quote number generator"
```

---

### Task 2: Enhance quoteStore — batchedNestingResults + saveQuote + resetQuote

**Files:**
- Modify: `web/src/stores/quoteStore.ts`

Currently `setBatchedNestingResults` is a no-op (line 353-355). We need it to actually store data, plus add `saveQuote` and `resetQuote` actions.

- [ ] **Step 1: Add `batchedNestingResults` to state interface**

In `web/src/stores/quoteStore.ts`, find the `QuoteState` interface (line 102). Add after `materialCostsByType` (line 133):

```typescript
  // Batched nesting (per material+thickness group)
  batchedNestingResults: Record<string, NestingResult> | null;
```

- [ ] **Step 2: Add `batchedNestingResults` to initial state**

In `web/src/stores/quoteStore.ts`, find `initialState` (line 188). Add after `materialCostsByType: [],` (line 202):

```typescript
  batchedNestingResults: null,
```

- [ ] **Step 3: Add saveQuote and resetQuote to QuoteActions interface**

In `web/src/stores/quoteStore.ts`, find `QuoteActions` interface (line 142). Add before the `// Utils` comment (line 181):

```typescript
  // Quote persistence
  saveQuote: (workshopId: string) => Promise<{ id: string; quoteNumber: string }>;
  resetQuote: () => void;
```

- [ ] **Step 4: Implement setBatchedNestingResults**

In `web/src/stores/quoteStore.ts`, replace the current no-op at line 353-355:

```typescript
  setBatchedNestingResults: (_results) => {
    // TODO: Apply batched nesting results per material type
  },
```

with:

```typescript
  setBatchedNestingResults: (results) => set({ batchedNestingResults: results }),
```

- [ ] **Step 5: Implement saveQuote action**

In `web/src/stores/quoteStore.ts`, add after the `submitOrder` action (after line 435), before `// Utils`:

```typescript
  // Quote persistence
  saveQuote: async (workshopId: string) => {
    set({ isLoading: true, error: null });

    try {
      const state = get();

      // Generate quote number via RPC
      const { data: quoteNumber, error: rpcError } = await (
        await import('@/lib/supabase/client')
      ).supabase.rpc('generate_quote_number', { p_workshop_id: workshopId });

      if (rpcError) throw new Error(`Failed to generate quote number: ${rpcError.message}`);

      const quoteData = {
        clientName: state.customerName || 'Walk-in',
        clientPhone: state.customerPhone || '',
        files: state.files.map((f) => ({
          id: f.id,
          name: f.name,
          quantity: f.quantity,
          materialGroup: f.materialGroup,
          materialGrade: f.materialGrade,
          materialThickness: f.materialThickness,
          machine: f.machine,
          operations: f.operations,
          unitFabricationCost: f.unitFabricationCost,
          totalFabricationCost: f.totalFabricationCost,
          priceMarkup: f.priceMarkup,
          metadata: f.metadata,
        })),
        nestingResult: state.nestingResult
          ? {
              utilization: state.nestingResult.utilization,
              stripWidth: state.nestingResult.stripWidth,
              stripHeight: state.nestingResult.stripHeight,
              // SVG is large — store separately or omit
            }
          : null,
        materialCostsByType: state.materialCostsByType,
        totalFabricationCost: state.files.reduce(
          (sum, f) => sum + (f.totalFabricationCost || 0),
          0
        ),
        totalMaterialCost: state.materialCostsByType.reduce(
          (sum, mc) => sum + (mc.totalCost || 0),
          0
        ),
        totalCost:
          state.files.reduce((sum, f) => sum + (f.totalFabricationCost || 0), 0) +
          state.materialCostsByType.reduce((sum, mc) => sum + (mc.totalCost || 0), 0),
      };

      const { data: insertedQuote, error: insertError } = await (
        await import('@/lib/supabase/client')
      ).supabase
        .from('workshop_quotes')
        .insert({
          workshop_id: workshopId,
          quote_number: quoteNumber,
          status: 'draft',
          data: quoteData,
        })
        .select('id, quote_number')
        .single();

      if (insertError) throw new Error(`Failed to save quote: ${insertError.message}`);

      set({ isLoading: false });
      return { id: insertedQuote.id, quoteNumber: insertedQuote.quote_number };
    } catch (error: any) {
      console.error('Save quote error:', error);
      set({ error: error.message, isLoading: false });
      throw error;
    }
  },

  resetQuote: () => set({ ...initialState }),
```

- [ ] **Step 6: Verify TypeScript compiles**

Run:
```bash
cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/web && npx tsc --noEmit 2>&1 | head -20
```
Expected: No new errors related to quoteStore.

- [ ] **Step 7: Commit**

```bash
cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri
git add web/src/stores/quoteStore.ts
git commit -m "feat: add batchedNestingResults, saveQuote, resetQuote to quoteStore"
```

---

### Task 3: DXF Metadata Extraction on Upload

**Files:**
- Create: `web/src/lib/dxf/extractMetadata.ts`
- Modify: `web/src/stores/quoteStore.ts` (addFiles action)

Currently `file.metadata` is undefined until nesting runs. We want to extract cutLength, pierceCount, area, boundingBox immediately on upload so the Part Library shows dimensions and cut length before any nesting.

- [ ] **Step 1: Create extractMetadata utility**

Create `web/src/lib/dxf/extractMetadata.ts`:

```typescript
/**
 * Extract geometric metadata from DXF file content
 * Uses @smart-cut/core DXF converter to parse and analyze geometry
 */

import { convertSingleDxf } from '@smart-cut/core';

export interface DxfMetadata {
  cutLength: number;      // mm - total perimeter of all contours
  pierceCount: number;    // number of closed contours (each needs 1 pierce)
  area: number;           // mm² - bounding box area
  boundingBox: {
    width: number;        // mm
    height: number;       // mm
  };
}

/**
 * Extract metadata from a single DXF file content string.
 * Returns null if parsing fails.
 */
export async function extractDxfMetadata(
  filename: string,
  content: string
): Promise<DxfMetadata | null> {
  try {
    const result = await convertSingleDxf(filename, content, {
      stripHeight: 6000,
    });

    if (!result.success || !result.json) {
      console.warn(`DXF metadata extraction failed for ${filename}:`, result.errors);
      return null;
    }

    // result.json is a SparrowJson with items[]
    const items = result.json.items || [];
    if (items.length === 0) {
      console.warn(`No items found in DXF: ${filename}`);
      return null;
    }

    // Aggregate across all items (a DXF may contain multiple parts)
    // For the primary item (first one), extract its bounding box
    const primaryItem = items[0];
    const bbox = primaryItem.metadata?.boundingBox;

    // Calculate cut length from polygon perimeters
    let totalCutLength = 0;
    let totalPierceCount = 0;

    for (const item of items) {
      // Each item has a shape with outer + inner contours
      // outer contour = 1 pierce, each inner (hole) = 1 pierce
      const outerPoints = item.shape?.outer || [];
      totalCutLength += calculatePerimeter(outerPoints);
      totalPierceCount += 1; // outer contour

      const innerContours = item.shape?.inner || [];
      for (const inner of innerContours) {
        totalCutLength += calculatePerimeter(inner);
        totalPierceCount += 1; // each hole
      }
    }

    const width = bbox?.width || 0;
    const height = bbox?.height || 0;

    return {
      cutLength: Math.round(totalCutLength * 100) / 100,
      pierceCount: totalPierceCount,
      area: Math.round(width * height * 100) / 100,
      boundingBox: {
        width: Math.round(width * 100) / 100,
        height: Math.round(height * 100) / 100,
      },
    };
  } catch (error) {
    console.error(`Failed to extract metadata from ${filename}:`, error);
    return null;
  }
}

/**
 * Calculate perimeter of a polygon defined by [x,y] coordinate pairs.
 * SparrowJson stores shapes as arrays of [x,y] points.
 */
function calculatePerimeter(points: number[][]): number {
  if (!points || points.length < 2) return 0;

  let perimeter = 0;
  for (let i = 0; i < points.length; i++) {
    const current = points[i];
    const next = points[(i + 1) % points.length];
    const dx = next[0] - current[0];
    const dy = next[1] - current[1];
    perimeter += Math.sqrt(dx * dx + dy * dy);
  }
  return perimeter;
}
```

- [ ] **Step 2: Wire metadata extraction into quoteStore.addFiles**

In `web/src/stores/quoteStore.ts`, modify the `addFiles` action (lines 299-325).

Replace the current implementation:

```typescript
  addFiles: async (fileList) => {
    set({ isLoading: true });

    try {
      const newFiles: DxfFile[] = await Promise.all(
        Array.from(fileList).map(async (file) => {
          const content = await file.text();
          return {
            id: `file-${Date.now()}-${Math.random()}`,
            name: file.name,
            content,
            size: file.size,
            quantity: 1,
            material: null,
            status: 'completed' as const,
          };
        })
      );

      set((state) => ({
        files: [...state.files, ...newFiles],
        isLoading: false,
      }));
    } catch (error: any) {
      set({ error: error.message, isLoading: false });
    }
  },
```

with:

```typescript
  addFiles: async (fileList) => {
    set({ isLoading: true });

    try {
      const { extractDxfMetadata } = await import('@/lib/dxf/extractMetadata');

      const newFiles: DxfFile[] = await Promise.all(
        Array.from(fileList).map(async (file) => {
          const content = await file.text();
          const id = `file-${Date.now()}-${Math.random().toString(36).slice(2)}`;

          // Extract metadata (non-blocking — if it fails, file still gets added)
          let metadata: DxfFile['metadata'] = undefined;
          let status: DxfFile['status'] = 'completed';
          let errorMessage: string | undefined;

          try {
            const meta = await extractDxfMetadata(file.name, content);
            if (meta) {
              metadata = meta;
            } else {
              status = 'error';
              errorMessage = 'Failed to parse DXF geometry';
            }
          } catch (err) {
            console.warn(`Metadata extraction failed for ${file.name}:`, err);
            // Don't mark as error — file can still be used, just without metadata
          }

          return {
            id,
            name: file.name,
            content,
            size: file.size,
            quantity: 1,
            material: null,
            status,
            errorMessage,
            metadata,
          };
        })
      );

      set((state) => ({
        files: [...state.files, ...newFiles],
        isLoading: false,
      }));
    } catch (error: any) {
      set({ error: error.message, isLoading: false });
    }
  },
```

- [ ] **Step 3: Verify TypeScript compiles**

Run:
```bash
cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/web && npx tsc --noEmit 2>&1 | head -20
```
Expected: No errors.

- [ ] **Step 4: Test manually**

Start dev server, upload a DXF file. In browser console, check:
```javascript
// The file should now have metadata immediately after upload
useQuoteStore.getState().files[0].metadata
// Expected: { cutLength: X, pierceCount: Y, area: Z, boundingBox: { width: W, height: H } }
```

- [ ] **Step 5: Commit**

```bash
cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri
git add web/src/lib/dxf/extractMetadata.ts web/src/stores/quoteStore.ts
git commit -m "feat: extract DXF metadata on upload for immediate display in Part Library"
```

---

### Task 4: Wire WASM Nesting into "Calculate Quote" (Part Library)

**Files:**
- Modify: `web/src/app/(workshop)/parts/page.tsx`

This is the core integration task. The `handleCalculateQuote` function (lines 138-161) is currently a TODO stub. We wire it to: (1) batch files by material+thickness, (2) call WASM per batch, (3) calculate fabrication + material costs, (4) update store.

- [ ] **Step 1: Add imports**

In `web/src/app/(workshop)/parts/page.tsx`, add after the existing imports (after line 15):

```typescript
import { runNesting, initWasm } from '@/lib/wasm/nestingEngine';
import type { DxfFileData, NestingConfig, NestingResult as WasmNestingResult } from '@/lib/wasm/nestingEngine';
import {
  calculateCuttingCost,
  calculatePiercingCost,
  calculateOperationsCost,
  calculateMaterialCost,
} from '@/lib/pricing/calculator';
import type { Material } from '@/lib/pricing/types';
```

- [ ] **Step 2: Add store selectors for nesting results**

In `web/src/app/(workshop)/parts/page.tsx`, add after the existing store selectors (after line 34):

```typescript
  const setNestingResult = useQuoteStore((s) => s.setNestingResult);
  const setBatchedNestingResults = useQuoteStore((s) => s.setBatchedNestingResults);
  const setMaterialCostsByType = useQuoteStore((s) => s.setMaterialCostsByType);
```

- [ ] **Step 3: Replace handleCalculateQuote with full implementation**

In `web/src/app/(workshop)/parts/page.tsx`, replace the entire `handleCalculateQuote` function (lines 138-161) with:

```typescript
  // Calculate Quote (nesting + costs)
  const handleCalculateQuote = async () => {
    setIsCalculating(true);
    setCalcError(null);
    setCalcSuccess(false);

    try {
      // 1. Filter valid files with material assigned
      const validFiles = files.filter(
        (f) => f.status !== 'error' && f.materialGroup && f.materialThickness
      );
      if (validFiles.length === 0) {
        throw new Error('No valid files with material assigned. Please assign materials first.');
      }

      // 2. Load nesting settings from workshop_settings
      let stripHeight = 6000;
      let partSpacing = 5;
      let timeLimit = 60;

      if (currentWorkshop) {
        const { data: settings } = await supabase
          .from('workshop_settings' as never)
          .select('key, value')
          .eq('workshop_id', currentWorkshop.workshop_id)
          .in('key', ['nesting_strip_height', 'nesting_part_spacing', 'nesting_time_limit']) as unknown as {
          data: { key: string; value: string }[] | null;
        };

        if (settings) {
          for (const s of settings) {
            if (s.key === 'nesting_strip_height') stripHeight = parseFloat(s.value) || 6000;
            if (s.key === 'nesting_part_spacing') partSpacing = parseFloat(s.value) || 5;
            if (s.key === 'nesting_time_limit') timeLimit = parseFloat(s.value) || 60;
          }
        }
      }

      // 3. Group files by materialGroup + thickness
      const batches = new Map<
        string,
        { materialGroup: string; grade: string; thickness: number; files: typeof validFiles }
      >();

      for (const file of validFiles) {
        const key = `${file.materialGroup}-${file.materialThickness}mm`;
        if (!batches.has(key)) {
          batches.set(key, {
            materialGroup: file.materialGroup!,
            grade: file.materialGrade || '',
            thickness: file.materialThickness!,
            files: [],
          });
        }
        batches.get(key)!.files.push(file);
      }

      console.log(`Batching: ${batches.size} batch(es) from ${validFiles.length} files`);

      // 4. Initialize WASM
      await initWasm();

      // 5. Run nesting per batch
      const batchedResults: Record<string, WasmNestingResult> = {};
      let bestBatchKey = '';
      let bestUtilization = -1;

      for (const [batchKey, batch] of batches) {
        try {
          console.log(`Nesting batch "${batchKey}": ${batch.files.length} files`);

          const dxfFiles: DxfFileData[] = batch.files.map((f) => ({
            id: f.id,
            name: f.name,
            content: f.content,
            quantity: f.quantity,
          }));

          const config: NestingConfig = {
            stripWidth: 0, // Auto from content
            stripHeight,
            spacing: partSpacing,
            timeLimitSecs: timeLimit,
            mode: 'production',
            useEarlyTermination: true,
            seed: 42,
          };

          const result = await runNesting(dxfFiles, config);
          batchedResults[batchKey] = result;

          if (result.utilization > bestUtilization) {
            bestUtilization = result.utilization;
            bestBatchKey = batchKey;
          }

          console.log(`Batch "${batchKey}": ${(result.utilization * 100).toFixed(1)}% utilization`);
        } catch (err) {
          console.error(`Batch "${batchKey}" failed:`, err);
          // Continue with other batches
        }
      }

      if (Object.keys(batchedResults).length === 0) {
        throw new Error('All nesting batches failed. Check DXF files and try again.');
      }

      // 6. Store nesting results
      setBatchedNestingResults(batchedResults);
      if (bestBatchKey && batchedResults[bestBatchKey]) {
        setNestingResult(batchedResults[bestBatchKey]);
      }

      // 7. Load markup settings
      let priceMarkup = 20;
      let materialMarkup = 0;

      if (currentWorkshop) {
        const { data: markupSettings } = await supabase
          .from('workshop_settings' as never)
          .select('key, value')
          .eq('workshop_id', currentWorkshop.workshop_id)
          .in('key', ['default_price_markup', 'default_material_markup']) as unknown as {
          data: { key: string; value: string }[] | null;
        };

        if (markupSettings) {
          for (const s of markupSettings) {
            if (s.key === 'default_price_markup') priceMarkup = parseFloat(s.value) || 20;
            if (s.key === 'default_material_markup') materialMarkup = parseFloat(s.value) || 0;
          }
        }
      }

      // 8. Calculate fabrication costs per file
      for (const file of validFiles) {
        if (!file.metadata) continue;

        // Find machine for cutting speed calculation
        const machine = machines.find((m) => m.id === file.machine || m.name === file.machine);
        const hourlyRate = machine?.hourlyRate || 0;
        const cuttingSpeed = getMaterialSpec(
          file.materialGroup || '',
          file.materialGrade || '',
          file.materialThickness || 0
        )?.cutting_speed || 2000; // m/min default

        // Price per meter = hourly_rate / (cutting_speed * 60)
        const cutPricePerMeter = hourlyRate > 0 && cuttingSpeed > 0
          ? hourlyRate / (cuttingSpeed * 60)
          : 0;

        const cuttingCost = calculateCuttingCost(
          file.metadata.cutLength,
          cutPricePerMeter,
          file.quantity
        );

        const pierceCost = getMaterialSpec(
          file.materialGroup || '',
          file.materialGrade || '',
          file.materialThickness || 0
        )?.pierce_cost || 0;

        const piercingCost = calculatePiercingCost(
          file.metadata.pierceCount,
          pierceCost,
          file.quantity
        );

        const operationsCost = file.operations
          ? calculateOperationsCost(file.operations, operations, {
              quantity: file.quantity,
              area: file.metadata.area,
              length: file.metadata.cutLength,
              count: file.metadata.pierceCount,
              hourlyRate,
            })
          : 0;

        const subtotal = cuttingCost + piercingCost + operationsCost;
        const fileMarkup = file.priceMarkup ?? priceMarkup;
        const totalFabCost = subtotal * (1 + fileMarkup / 100);
        const unitFabCost = file.quantity > 0 ? totalFabCost / file.quantity : 0;

        updateFile(file.id, {
          unitFabricationCost: Math.round(unitFabCost * 100) / 100,
          totalFabricationCost: Math.round(totalFabCost * 100) / 100,
        });
      }

      // 9. Calculate material costs per batch
      const materialMarkupMultiplier = 1 + materialMarkup / 100;
      const updatedMaterialCosts: typeof materialCostsByType = [];

      for (const [batchKey, batch] of batches) {
        const nestResult = batchedResults[batchKey];
        if (!nestResult) continue;

        const matSpec = getMaterialSpec(batch.materialGroup, batch.grade, batch.thickness);
        if (!matSpec) continue;

        const mat: Material = {
          id: matSpec.id,
          name: matSpec.name,
          grade: matSpec.grade,
          thickness: matSpec.thickness,
          pricePerKg: matSpec.price_per_kg || 0,
          density: matSpec.density || 7850,
        };

        const baseMaterialCost = calculateMaterialCost(
          nestResult.stripWidth,
          nestResult.stripHeight,
          mat,
          1 // per sheet, not per quantity
        );

        const totalMatCost = baseMaterialCost * materialMarkupMultiplier;
        const stripArea = (nestResult.stripWidth * nestResult.stripHeight) / 1_000_000;

        updatedMaterialCosts.push({
          materialGroup: batch.materialGroup,
          grade: batch.grade,
          thickness: batch.thickness,
          area: Math.round(stripArea * 100) / 100,
          totalCost: Math.round(totalMatCost * 100) / 100,
        });
      }

      setMaterialCostsByType(updatedMaterialCosts);

      // 10. Success
      setCalcSuccess(true);
      setTimeout(() => setCalcSuccess(false), 5000);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Calculation failed';
      console.error('Calculate Quote error:', err);
      setCalcError(message);
    } finally {
      setIsCalculating(false);
    }
  };
```

- [ ] **Step 4: Verify TypeScript compiles**

Run:
```bash
cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/web && npx tsc --noEmit 2>&1 | head -30
```
Expected: No errors.

- [ ] **Step 5: Test manually**

1. Start dev server: `cd web && npm run dev`
2. Upload 2+ DXF files
3. Assign same material+thickness to 2 files, different material to 1
4. Click "Calculate Quote"
5. Verify:
   - Loading spinner shows
   - Console logs show 2 batches
   - Unit Cost and Total Cost columns populate
   - CostSummary shows totals
   - No errors

- [ ] **Step 6: Commit**

```bash
cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri
git add web/src/app/\(workshop\)/parts/page.tsx
git commit -m "feat: wire WASM nesting + cost calculation into Calculate Quote button"
```

---

### Task 5: Wire WASM Nesting into Nesting Page

**Files:**
- Modify: `web/src/app/(workshop)/nesting/page.tsx`

The Nesting page handler (lines 90-114) currently shows an error message. Wire it to call the real WASM engine.

- [ ] **Step 1: Add WASM import**

In `web/src/app/(workshop)/nesting/page.tsx`, add after line 20 (`import { Play, Save, Loader2, RefreshCw } from 'lucide-react';`):

```typescript
import { runNesting, initWasm } from '@/lib/wasm/nestingEngine';
import type { DxfFileData, NestingConfig } from '@/lib/wasm/nestingEngine';
```

- [ ] **Step 2: Replace handleRunNesting with real implementation**

In `web/src/app/(workshop)/nesting/page.tsx`, replace the `handleRunNesting` function (lines 90-114) with:

```typescript
  // Run nesting
  const handleRunNesting = async () => {
    setIsNesting(true);
    setError(null);
    try {
      if (files.length === 0) {
        throw new Error('No files to nest. Upload DXF files first.');
      }

      await initWasm();

      const dxfFiles: DxfFileData[] = files
        .filter((f) => f.status !== 'error')
        .map((f) => ({
          id: f.id,
          name: f.name,
          content: f.content,
          quantity: f.quantity,
        }));

      if (dxfFiles.length === 0) {
        throw new Error('No valid DXF files to nest.');
      }

      const config: NestingConfig = {
        stripWidth: 0,
        stripHeight,
        spacing: partSpacing,
        timeLimitSecs: timeLimit,
        mode: nestingMode,
        useEarlyTermination: true,
        seed: 42,
      };

      console.log('Running nesting with params:', config);
      const result = await runNesting(dxfFiles, config);

      setNestingResult(result);
      setHasLibraryResult(false); // This is a fresh result, not from Library
      console.log(
        `Nesting complete: ${(result.utilization * 100).toFixed(1)}% utilization, ` +
        `${result.computationTimeSecs.toFixed(2)}s`
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Nesting failed';
      console.error('Nesting failed:', err);
      setError(message);
    } finally {
      setIsNesting(false);
    }
  };
```

- [ ] **Step 3: Verify TypeScript compiles**

Run:
```bash
cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/web && npx tsc --noEmit 2>&1 | head -20
```
Expected: No errors.

- [ ] **Step 4: Test manually**

1. Upload DXF files via Part Library
2. Navigate to Nesting page
3. Click "Run Nesting"
4. Verify:
   - SVG visualization appears
   - Utilization badge shows percentage
   - Strip dimensions shown
   - No errors

- [ ] **Step 5: Commit**

```bash
cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri
git add web/src/app/\(workshop\)/nesting/page.tsx
git commit -m "feat: wire WASM nesting engine into Nesting page Run Nesting button"
```

---

### Task 6: Quote Save Flow + Quotes Page Enhancement

**Files:**
- Modify: `web/src/app/(workshop)/parts/page.tsx` (add Save as Quote button)
- Modify: `web/src/app/(workshop)/quotes/page.tsx` (clickable rows, New Quote)

- [ ] **Step 1: Add "Save as Quote" button to Part Library**

In `web/src/app/(workshop)/parts/page.tsx`, add state and handler. After the existing state declarations (after line 43 `const [showEditCost, setShowEditCost] = useState(false);`):

```typescript
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const saveQuote = useQuoteStore((s) => s.saveQuote);
```

After the `handleCalculateQuote` function, add:

```typescript
  // Save as Quote
  const handleSaveQuote = async () => {
    if (!currentWorkshop) {
      setCalcError('No workshop context. Please log in.');
      return;
    }

    setIsSaving(true);
    setCalcError(null);

    try {
      const result = await saveQuote(currentWorkshop.workshop_id);
      setSaveSuccess(`Quote ${result.quoteNumber} saved successfully!`);
      setTimeout(() => setSaveSuccess(null), 5000);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to save quote';
      setCalcError(message);
    } finally {
      setIsSaving(false);
    }
  };
```

- [ ] **Step 2: Add Save as Quote button to header UI**

In `web/src/app/(workshop)/parts/page.tsx`, find the button group in the header (around line 183-207). Add a Save button between "Edit Cost" and "Calculate Quote". Replace the `<div className="flex gap-2">` block:

```typescript
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => setShowEditCost(true)}
              disabled={files.every((f) => !f.totalFabricationCost)}
            >
              Edit Cost
            </Button>
            <Button
              variant="outline"
              onClick={handleSaveQuote}
              disabled={isSaving || files.every((f) => !f.totalFabricationCost)}
            >
              {isSaving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                'Save as Quote'
              )}
            </Button>
            <Button
              onClick={handleCalculateQuote}
              disabled={isCalculating || files.length === 0}
            >
              {isCalculating ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Processing...
                </>
              ) : (
                <>
                  <Calculator className="mr-2 h-4 w-4" />
                  Calculate Quote
                </>
              )}
            </Button>
          </div>
```

- [ ] **Step 3: Add save success message to messages section**

In `web/src/app/(workshop)/parts/page.tsx`, after the `calcSuccess` alert (after line 221), add:

```typescript
      {saveSuccess && (
        <Alert>
          <AlertDescription>{saveSuccess}</AlertDescription>
        </Alert>
      )}
```

- [ ] **Step 4: Enhance Quotes page — clickable rows + New Quote**

Replace the entire content of `web/src/app/(workshop)/quotes/page.tsx` with:

```typescript
'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useWorkshopStore } from '@/stores/workshopStore';
import { useQuoteStore } from '@/stores/quoteStore';
import { supabase } from '@/lib/supabase/client';
import { Plus, FileText, Loader2 } from 'lucide-react';

interface Quote {
  id: string;
  quote_number: string;
  client_name: string;
  status: string;
  total_cost: number;
  created_at: string;
}

const STATUS_TABS = ['all', 'draft', 'sent', 'accepted', 'rejected'] as const;

export default function QuotesPage() {
  const router = useRouter();
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);
  const resetQuote = useQuoteStore((s) => s.resetQuote);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<(typeof STATUS_TABS)[number]>('all');

  useEffect(() => {
    if (!currentWorkshop) return;

    const loadQuotes = async () => {
      try {
        const { data, error } = await supabase
          .from('workshop_quotes')
          .select('id, quote_number, status, data, created_at')
          .eq('workshop_id', currentWorkshop.workshop_id)
          .order('created_at', { ascending: false })
          .limit(50);

        if (error) throw error;

        setQuotes(
          (data || []).map((q: any) => ({
            id: q.id,
            quote_number: q.quote_number || '—',
            client_name: q.data?.clientName || 'Unknown',
            status: q.status || 'draft',
            total_cost: q.data?.totalCost || 0,
            created_at: q.created_at,
          }))
        );
      } catch (err) {
        console.error('Failed to load quotes:', err);
      } finally {
        setLoading(false);
      }
    };
    loadQuotes();
  }, [currentWorkshop]);

  const filteredQuotes =
    activeTab === 'all'
      ? quotes
      : quotes.filter((q) => q.status === activeTab);

  const handleNewQuote = () => {
    resetQuote();
    router.push('/parts');
  };

  const handleQuoteClick = (quoteId: string) => {
    router.push(`/quotes/${quoteId}`);
  };

  const formatDate = (dateStr: string) => new Date(dateStr).toLocaleDateString('vi-VN');
  const formatCurrency = (val: number) => val.toLocaleString('vi-VN');

  const statusColor = (status: string) => {
    switch (status) {
      case 'sent':
        return 'default' as const;
      case 'accepted':
        return 'default' as const;
      case 'draft':
        return 'secondary' as const;
      case 'rejected':
        return 'destructive' as const;
      default:
        return 'outline' as const;
    }
  };

  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Quotes</h1>
        <Button onClick={handleNewQuote}>
          <Plus className="mr-2 h-4 w-4" /> New Quote
        </Button>
      </div>

      {/* Status tabs */}
      <div className="flex gap-1">
        {STATUS_TABS.map((tab) => (
          <Button
            key={tab}
            variant={activeTab === tab ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveTab(tab)}
            className="capitalize"
          >
            {tab}
            {tab !== 'all' && (
              <Badge variant="outline" className="ml-1 text-[10px]">
                {quotes.filter((q) => q.status === tab).length}
              </Badge>
            )}
          </Button>
        ))}
      </div>

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center justify-center h-32">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : filteredQuotes.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-32 text-muted-foreground">
              <FileText className="h-8 w-8 mb-2" />
              <p>
                {activeTab === 'all'
                  ? 'No quotes yet. Create your first quote.'
                  : `No ${activeTab} quotes.`}
              </p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Quote #</TableHead>
                  <TableHead>Client</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredQuotes.map((quote) => (
                  <TableRow
                    key={quote.id}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() => handleQuoteClick(quote.id)}
                  >
                    <TableCell className="font-medium">
                      {quote.quote_number}
                    </TableCell>
                    <TableCell>{quote.client_name}</TableCell>
                    <TableCell>
                      <Badge variant={statusColor(quote.status)}>
                        {quote.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {formatCurrency(quote.total_cost)} ₫
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {formatDate(quote.created_at)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
```

- [ ] **Step 5: Verify TypeScript compiles**

Run:
```bash
cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/web && npx tsc --noEmit 2>&1 | head -20
```

- [ ] **Step 6: Test manually**

1. Upload DXFs, assign materials, Calculate Quote
2. Click "Save as Quote" → verify success message with quote number
3. Navigate to Quotes page → verify new quote appears
4. Click status tabs → verify filtering
5. Click "New Quote" → verify redirects to parts page with reset state

- [ ] **Step 7: Commit**

```bash
cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri
git add web/src/app/\(workshop\)/parts/page.tsx web/src/app/\(workshop\)/quotes/page.tsx
git commit -m "feat: add Save as Quote to Part Library + enhance Quotes page with tabs and navigation"
```

---

### Task 7: Quote Detail Page

**Files:**
- Create: `web/src/app/(workshop)/quotes/[id]/page.tsx`

- [ ] **Step 1: Create the quote detail page**

Create `web/src/app/(workshop)/quotes/[id]/page.tsx`:

```typescript
'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Separator } from '@/components/ui/separator';
import { useWorkshopStore } from '@/stores/workshopStore';
import { supabase } from '@/lib/supabase/client';
import { ArrowLeft, Copy, Loader2, Send, Check, X } from 'lucide-react';

interface QuoteData {
  clientName: string;
  clientPhone?: string;
  files: {
    id: string;
    name: string;
    quantity: number;
    materialGroup?: string;
    materialGrade?: string;
    materialThickness?: number;
    machine?: string;
    operations?: string[];
    unitFabricationCost?: number;
    totalFabricationCost?: number;
    metadata?: {
      cutLength: number;
      pierceCount: number;
      area: number;
      boundingBox: { width: number; height: number };
    };
  }[];
  nestingResult?: {
    utilization: number;
    stripWidth: number;
    stripHeight: number;
  };
  materialCostsByType: {
    materialGroup: string;
    grade: string;
    thickness: number;
    area: number;
    totalCost: number;
  }[];
  totalFabricationCost: number;
  totalMaterialCost: number;
  totalCost: number;
}

interface QuoteRecord {
  id: string;
  quote_number: string;
  status: string;
  data: QuoteData;
  created_at: string;
  updated_at: string;
}

export default function QuoteDetailPage() {
  const params = useParams();
  const router = useRouter();
  const currentWorkshop = useWorkshopStore((s) => s.currentWorkshop);

  const [quote, setQuote] = useState<QuoteRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const quoteId = params.id as string;

  useEffect(() => {
    if (!quoteId) return;

    const loadQuote = async () => {
      try {
        const { data, error: fetchError } = await supabase
          .from('workshop_quotes')
          .select('*')
          .eq('id', quoteId)
          .single();

        if (fetchError) throw fetchError;
        setQuote(data as QuoteRecord);
      } catch (err) {
        console.error('Failed to load quote:', err);
        setError('Failed to load quote details');
      } finally {
        setLoading(false);
      }
    };
    loadQuote();
  }, [quoteId]);

  const handleStatusChange = async (newStatus: string) => {
    if (!quote) return;
    setUpdating(true);
    setError(null);

    try {
      const { error: updateError } = await supabase
        .from('workshop_quotes')
        .update({ status: newStatus })
        .eq('id', quote.id);

      if (updateError) throw updateError;
      setQuote({ ...quote, status: newStatus });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to update status';
      setError(message);
    } finally {
      setUpdating(false);
    }
  };

  const handleDuplicate = async () => {
    if (!quote || !currentWorkshop) return;
    setUpdating(true);
    setError(null);

    try {
      const { data: newNumber, error: rpcError } = await supabase.rpc(
        'generate_quote_number',
        { p_workshop_id: currentWorkshop.workshop_id }
      );

      if (rpcError) throw rpcError;

      const { data: newQuote, error: insertError } = await supabase
        .from('workshop_quotes')
        .insert({
          workshop_id: currentWorkshop.workshop_id,
          quote_number: newNumber,
          status: 'draft',
          data: quote.data,
        })
        .select('id')
        .single();

      if (insertError) throw insertError;
      router.push(`/quotes/${newQuote.id}`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to duplicate';
      setError(message);
    } finally {
      setUpdating(false);
    }
  };

  const formatCurrency = (val: number) => val.toLocaleString('vi-VN');
  const formatDate = (dateStr: string) =>
    new Date(dateStr).toLocaleString('vi-VN');

  const statusColor = (status: string) => {
    switch (status) {
      case 'sent': return 'default' as const;
      case 'accepted': return 'default' as const;
      case 'draft': return 'secondary' as const;
      case 'rejected': return 'destructive' as const;
      default: return 'outline' as const;
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!quote) {
    return (
      <div className="p-6">
        <Alert variant="destructive">
          <AlertDescription>Quote not found.</AlertDescription>
        </Alert>
        <Button variant="ghost" className="mt-4" onClick={() => router.push('/quotes')}>
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to Quotes
        </Button>
      </div>
    );
  }

  const data = quote.data;

  return (
    <div className="p-6 space-y-4 max-w-4xl">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => router.push('/quotes')}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold">{quote.quote_number}</h1>
            <p className="text-sm text-muted-foreground">
              {data.clientName} · {formatDate(quote.created_at)}
            </p>
          </div>
          <Badge variant={statusColor(quote.status)} className="ml-2">
            {quote.status}
          </Badge>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleDuplicate}
            disabled={updating}
          >
            <Copy className="mr-1 h-3 w-3" /> Duplicate
          </Button>
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Status Actions */}
      <Card>
        <CardContent className="py-3 flex items-center gap-2">
          <span className="text-sm font-medium mr-2">Change status:</span>
          {quote.status === 'draft' && (
            <Button
              size="sm"
              onClick={() => handleStatusChange('sent')}
              disabled={updating}
            >
              <Send className="mr-1 h-3 w-3" /> Mark as Sent
            </Button>
          )}
          {quote.status === 'sent' && (
            <>
              <Button
                size="sm"
                variant="default"
                onClick={() => handleStatusChange('accepted')}
                disabled={updating}
              >
                <Check className="mr-1 h-3 w-3" /> Accept
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => handleStatusChange('rejected')}
                disabled={updating}
              >
                <X className="mr-1 h-3 w-3" /> Reject
              </Button>
            </>
          )}
          {(quote.status === 'accepted' || quote.status === 'rejected') && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleStatusChange('draft')}
              disabled={updating}
            >
              Revert to Draft
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Parts Table */}
      <Card>
        <CardHeader className="py-3">
          <CardTitle className="text-sm">
            Parts ({data.files?.length || 0})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Material</TableHead>
                <TableHead className="text-center">Qty</TableHead>
                <TableHead className="text-right">Unit Cost</TableHead>
                <TableHead className="text-right">Total Cost</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data.files || []).map((file) => (
                <TableRow key={file.id}>
                  <TableCell className="font-medium">{file.name}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {file.materialGroup}
                    {file.materialGrade ? ` ${file.materialGrade}` : ''}
                    {file.materialThickness ? ` ${file.materialThickness}mm` : ''}
                  </TableCell>
                  <TableCell className="text-center">{file.quantity}</TableCell>
                  <TableCell className="text-right font-mono">
                    {file.unitFabricationCost
                      ? `${formatCurrency(file.unitFabricationCost)} ₫`
                      : '—'}
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {file.totalFabricationCost
                      ? `${formatCurrency(file.totalFabricationCost)} ₫`
                      : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Cost Summary */}
      <Card>
        <CardHeader className="py-3">
          <CardTitle className="text-sm">Cost Summary</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="flex justify-between text-sm">
            <span>Fabrication Cost</span>
            <span className="font-mono">
              {formatCurrency(data.totalFabricationCost || 0)} ₫
            </span>
          </div>

          {/* Material costs by type */}
          {(data.materialCostsByType || []).map((mc, idx) => (
            <div key={idx} className="flex justify-between text-sm text-muted-foreground">
              <span className="ml-4">
                {mc.materialGroup} {mc.grade} {mc.thickness}mm ({mc.area} m²)
              </span>
              <span className="font-mono">{formatCurrency(mc.totalCost)} ₫</span>
            </div>
          ))}
          <div className="flex justify-between text-sm">
            <span>Material Cost</span>
            <span className="font-mono">
              {formatCurrency(data.totalMaterialCost || 0)} ₫
            </span>
          </div>

          {/* Nesting info */}
          {data.nestingResult && (
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>
                Nesting: {(data.nestingResult.utilization * 100).toFixed(1)}%
                utilization ({data.nestingResult.stripWidth?.toFixed(0)} ×{' '}
                {data.nestingResult.stripHeight?.toFixed(0)} mm)
              </span>
            </div>
          )}

          <Separator />

          <div className="flex justify-between font-bold text-lg">
            <span>Total</span>
            <span className="font-mono">
              {formatCurrency(data.totalCost || 0)} ₫
            </span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
```

- [ ] **Step 2: Verify TypeScript compiles**

Run:
```bash
cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/web && npx tsc --noEmit 2>&1 | head -20
```

- [ ] **Step 3: Test manually**

1. Navigate to Quotes page
2. Click on a saved quote row
3. Verify detail page loads with:
   - Quote number, client name, date, status badge
   - Parts table with costs
   - Cost summary with fabrication + material + total
4. Click "Mark as Sent" → verify status changes
5. Click "Duplicate" → verify new quote created

- [ ] **Step 4: Commit**

```bash
cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri
git add web/src/app/\(workshop\)/quotes/\[id\]/page.tsx
git commit -m "feat: add Quote Detail page with status management and duplication"
```

---

### Task 8: End-to-End Verification

No code changes. This is a manual smoke test of the complete workflow.

- [ ] **Step 1: Full workflow test**

1. Navigate to workshop dashboard
2. Go to Part Library → verify empty state
3. Go to Upload → upload 3 DXF files
4. Go to Part Library:
   - Verify files show with metadata (cut length, dimensions)
   - Assign materials (2 files same material, 1 different)
   - Assign machines
   - Set quantities
5. Click "Calculate Quote":
   - Verify loading spinner
   - Verify console shows 2 batches
   - Verify unit costs + total costs appear
   - Verify CostSummary footer updates
6. Navigate to Nesting page:
   - Verify SVG loads from Library result
   - Verify "Loaded from Part Library" message
   - Adjust params → click "Recalculate"
   - Verify new SVG appears
   - Click "Apply to Quote" → verify success
   - Navigate back to Part Library → verify material costs updated
7. Click "Save as Quote" → verify success message
8. Navigate to Quotes → verify quote in list
9. Click quote → verify detail page
10. Change status Draft → Sent → Accepted
11. Click Duplicate → verify new draft created
12. Click "New Quote" → verify state reset

- [ ] **Step 2: Commit final verification note**

If any fixes were needed during testing, commit them:
```bash
cd /e/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri
git add -A
git commit -m "fix: integration fixes from end-to-end testing"
```
