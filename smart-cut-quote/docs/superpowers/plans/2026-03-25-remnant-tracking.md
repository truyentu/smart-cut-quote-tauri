# Remnant Tracking & Nesting — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Track leftover material remnants after each cut job, allow nesting new parts onto remnants instead of fresh sheets, and auto-suggest remnant usage when material matches.

**Architecture:** New `remnants` DB table stores remaining sheet dimensions, material info, and location. When running nesting, user can choose "Use Remnant" which sets strip dimensions from the selected remnant instead of a full sheet. After cutting, app prompts to record the remnant. Remnant lifecycle: Created → Available → Used/Discarded.

**Tech Stack:** SQLite (existing), Zustand (existing), MUI 7 (existing)

---

## File Structure

```
src/
├── services/
│   └── database/
│       └── remnantRepository.ts             # NEW - CRUD for material remnants
│   └── remnantService.ts                    # NEW - matching logic, suggestions
├── types/
│   └── remnant.ts                           # NEW - Remnant type definitions
├── stores/
│   └── quoteStore.ts                        # MODIFY - add remnant selection state
├── components/
│   └── Remnants/
│       ├── RemnantInventory.tsx             # NEW - Full inventory management page component
│       ├── RemnantCard.tsx                  # NEW - Single remnant display card
│       ├── AddRemnantDialog.tsx             # NEW - Create remnant dialog
│       ├── RemnantSuggestionBanner.tsx      # NEW - "Remnant available!" banner in Nesting
│       └── RecordRemnantDialog.tsx          # NEW - Post-nesting remnant recording
├── pages/
│   └── Nesting.tsx                          # MODIFY - add remnant suggestions + selection
│   └── Settings.tsx                         # MODIFY - add Remnants tab or link
├── i18n/locales/
│   ├── en.ts                                # MODIFY
│   └── vi.ts                                # MODIFY
src-tauri/
├── migrations/
│   └── 013_add_remnants.sql                 # NEW
```

---

### Task 1: Database Migration + Types

**Files:**
- Create: `src-tauri/migrations/013_add_remnants.sql`
- Create: `src/types/remnant.ts`

- [ ] **Step 1: Create migration**

```sql
-- Material remnant tracking
CREATE TABLE IF NOT EXISTS remnants (
  id TEXT PRIMARY KEY,
  -- Material identification (matches material_stock)
  material_stock_id TEXT,      -- FK to material_stock
  material_name TEXT NOT NULL,
  material_grade TEXT NOT NULL,
  thickness REAL NOT NULL,     -- mm

  -- Dimensions
  width REAL NOT NULL,         -- mm (shorter dimension)
  length REAL NOT NULL,        -- mm (longer dimension)
  area REAL GENERATED ALWAYS AS (width * length / 1000000.0) STORED, -- m²

  -- Weight
  density REAL NOT NULL DEFAULT 7850,  -- kg/m³
  weight REAL GENERATED ALWAYS AS (width * length * thickness * density / 1000000000.0) STORED, -- kg

  -- Location tracking
  location TEXT,               -- "Rack B, Slot 14"

  -- Status
  status TEXT NOT NULL DEFAULT 'available',  -- available, reserved, used, discarded
  source_quote_id TEXT,        -- quote that produced this remnant
  used_in_quote_id TEXT,       -- quote that consumed this remnant

  -- Metadata
  notes TEXT,
  photo_path TEXT,             -- optional photo of remnant
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),

  FOREIGN KEY (material_stock_id) REFERENCES material_stock(id)
);

CREATE INDEX IF NOT EXISTS idx_remnants_material ON remnants(material_name, material_grade, thickness);
CREATE INDEX IF NOT EXISTS idx_remnants_status ON remnants(status);
```

- [ ] **Step 2: Create remnant types**

Create `src/types/remnant.ts`:

```typescript
/**
 * Remnant Tracking Types
 */

export type RemnantStatus = 'available' | 'reserved' | 'used' | 'discarded';

export interface Remnant {
  id: string;
  materialStockId?: string;
  materialName: string;
  materialGrade: string;
  thickness: number;          // mm
  width: number;              // mm
  length: number;             // mm
  area: number;               // m² (auto-calculated)
  weight: number;             // kg (auto-calculated)
  density: number;            // kg/m³
  location?: string;
  status: RemnantStatus;
  sourceQuoteId?: string;
  usedInQuoteId?: string;
  notes?: string;
  photoPath?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface RemnantInput {
  materialStockId?: string;
  materialName: string;
  materialGrade: string;
  thickness: number;
  width: number;
  length: number;
  density?: number;
  location?: string;
  notes?: string;
  sourceQuoteId?: string;
}

/** Suggestion when a remnant matches current nesting material */
export interface RemnantSuggestion {
  remnant: Remnant;
  /** Estimated savings vs using a full sheet (VND) */
  estimatedSavings: number;
  /** Whether all parts would fit on this remnant (rough estimate) */
  likelyFits: boolean;
}
```

- [ ] **Step 3: Commit**

```bash
git add src-tauri/migrations/013_add_remnants.sql src/types/remnant.ts
git commit -m "feat(remnants): add remnants table migration and type definitions"
```

---

### Task 2: Remnant Repository

**Files:**
- Create: `src/services/database/remnantRepository.ts`
- Modify: `src/services/database/index.ts`

- [ ] **Step 1: Create remnantRepository.ts**

```typescript
/**
 * Remnant Repository
 * CRUD for material remnant inventory
 */

import { query, execute } from './connection';
import type { Remnant, RemnantInput, RemnantStatus } from '../../types/remnant';
import { v4 as uuid } from 'uuid';

export async function getAllRemnants(status?: RemnantStatus): Promise<Remnant[]> {
  const sql = status
    ? 'SELECT * FROM remnants WHERE status = ? ORDER BY created_at DESC'
    : 'SELECT * FROM remnants ORDER BY status ASC, created_at DESC';
  const params = status ? [status] : [];
  const rows = await query<any>(sql, params);
  return rows.map(parseRow);
}

export async function getRemnantById(id: string): Promise<Remnant | null> {
  const rows = await query<any>('SELECT * FROM remnants WHERE id = ?', [id]);
  return rows.length > 0 ? parseRow(rows[0]) : null;
}

/**
 * Find available remnants matching a material specification
 * Used to suggest remnants during nesting
 */
export async function findMatchingRemnants(
  materialName: string,
  grade: string,
  thickness: number,
  minWidth?: number,
  minLength?: number
): Promise<Remnant[]> {
  let sql = `
    SELECT * FROM remnants
    WHERE status = 'available'
      AND material_name = ? AND material_grade = ? AND thickness = ?
  `;
  const params: any[] = [materialName, grade, thickness];

  if (minWidth) {
    sql += ' AND width >= ?';
    params.push(minWidth);
  }
  if (minLength) {
    sql += ' AND length >= ?';
    params.push(minLength);
  }

  sql += ' ORDER BY area ASC'; // smallest matching remnant first (minimize waste)
  const rows = await query<any>(sql, params);
  return rows.map(parseRow);
}

export async function createRemnant(input: RemnantInput): Promise<Remnant> {
  const id = uuid();
  await execute(
    `INSERT INTO remnants (id, material_stock_id, material_name, material_grade,
     thickness, width, length, density, location, notes, source_quote_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, input.materialStockId || null, input.materialName, input.materialGrade,
      input.thickness, input.width, input.length, input.density || 7850,
      input.location || null, input.notes || null, input.sourceQuoteId || null,
    ]
  );
  const created = await getRemnantById(id);
  return created!;
}

export async function updateRemnantStatus(
  id: string,
  status: RemnantStatus,
  usedInQuoteId?: string
): Promise<void> {
  if (usedInQuoteId) {
    await execute(
      `UPDATE remnants SET status = ?, used_in_quote_id = ?, updated_at = datetime('now') WHERE id = ?`,
      [status, usedInQuoteId, id]
    );
  } else {
    await execute(
      `UPDATE remnants SET status = ?, updated_at = datetime('now') WHERE id = ?`,
      [status, id]
    );
  }
}

export async function updateRemnant(id: string, updates: Partial<RemnantInput>): Promise<void> {
  const sets: string[] = [];
  const params: any[] = [];

  if (updates.width !== undefined) { sets.push('width = ?'); params.push(updates.width); }
  if (updates.length !== undefined) { sets.push('length = ?'); params.push(updates.length); }
  if (updates.location !== undefined) { sets.push('location = ?'); params.push(updates.location); }
  if (updates.notes !== undefined) { sets.push('notes = ?'); params.push(updates.notes); }

  if (sets.length === 0) return;
  sets.push("updated_at = datetime('now')");
  params.push(id);

  await execute(`UPDATE remnants SET ${sets.join(', ')} WHERE id = ?`, params);
}

export async function deleteRemnant(id: string): Promise<void> {
  await execute('DELETE FROM remnants WHERE id = ?', [id]);
}

/** Get remnant inventory summary */
export async function getRemnantSummary(): Promise<{
  available: number; totalArea: number; totalValue: number;
}> {
  const sql = `
    SELECT
      COUNT(*) as available,
      COALESCE(SUM(area), 0) as total_area
    FROM remnants
    WHERE status = 'available'
  `;
  const rows = await query<any>(sql);
  const row = rows[0] || {};
  return {
    available: row.available || 0,
    totalArea: row.total_area || 0,
    totalValue: 0, // TODO: calculate from material prices
  };
}

function parseRow(row: any): Remnant {
  return {
    id: row.id,
    materialStockId: row.material_stock_id,
    materialName: row.material_name,
    materialGrade: row.material_grade,
    thickness: row.thickness,
    width: row.width,
    length: row.length,
    area: row.area,
    weight: row.weight,
    density: row.density,
    location: row.location,
    status: row.status as RemnantStatus,
    sourceQuoteId: row.source_quote_id,
    usedInQuoteId: row.used_in_quote_id,
    notes: row.notes,
    photoPath: row.photo_path,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
```

- [ ] **Step 2: Add exports to database/index.ts**

```typescript
export {
  getAllRemnants,
  getRemnantById,
  findMatchingRemnants,
  createRemnant,
  updateRemnantStatus,
  updateRemnant,
  deleteRemnant,
  getRemnantSummary,
} from './remnantRepository';
```

- [ ] **Step 3: Commit**

```bash
git add src/services/database/remnantRepository.ts src/services/database/index.ts
git commit -m "feat(remnants): add remnantRepository with matching and inventory queries"
```

---

### Task 3: Remnant Matching Service

**Files:**
- Create: `src/services/remnantService.ts`

- [ ] **Step 1: Create remnantService.ts**

```typescript
/**
 * Remnant Service
 * Business logic for remnant matching and suggestions
 */

import { findMatchingRemnants, createRemnant } from './database';
import type { Remnant, RemnantInput, RemnantSuggestion } from '../types/remnant';
import type { DxfFile } from '../types/quote';

/**
 * Find remnant suggestions for the current nesting job
 * Checks if any available remnant matches the material being used
 *
 * @param files - Parts to be nested
 * @returns List of matching remnants with savings estimates
 */
export async function suggestRemnants(
  files: DxfFile[]
): Promise<RemnantSuggestion[]> {
  // Group files by material to find what materials are needed
  const materialGroups = new Map<string, {
    name: string; grade: string; thickness: number;
    totalArea: number; files: DxfFile[];
  }>();

  for (const f of files) {
    if (!f.materialGroup || !f.materialGrade || !f.materialThickness) continue;
    const key = `${f.materialGroup}_${f.materialGrade}_${f.materialThickness}`;
    const existing = materialGroups.get(key) || {
      name: f.materialGroup, grade: f.materialGrade,
      thickness: f.materialThickness, totalArea: 0, files: [],
    };
    // Rough area estimate from bounding box (mm²)
    existing.totalArea += (f.boundingBox?.width || 100) * (f.boundingBox?.height || 100) * (f.quantity || 1);
    existing.files.push(f);
    materialGroups.set(key, existing);
  }

  const suggestions: RemnantSuggestion[] = [];

  for (const [, group] of materialGroups) {
    const remnants = await findMatchingRemnants(
      group.name, group.grade, group.thickness
    );

    for (const remnant of remnants) {
      const remnantAreaMm2 = remnant.width * remnant.length;
      const likelyFits = group.totalArea < remnantAreaMm2 * 0.9; // 90% of remnant area

      // Estimate savings: full sheet cost - remnant pro-rata cost
      // Since remnant is "free" (already paid for), savings ≈ full sheet material cost
      const estimatedSavings = remnant.area * remnant.thickness / 1000 * remnant.density * 50;
      // Rough: area(m²) × thickness(m) × density(kg/m³) × price_per_kg(~50k VND)
      // Actual price should come from material_stock table

      suggestions.push({ remnant, estimatedSavings, likelyFits });
    }
  }

  return suggestions.sort((a, b) => {
    // Prefer remnants that likely fit, then by smallest area (minimize waste)
    if (a.likelyFits !== b.likelyFits) return a.likelyFits ? -1 : 1;
    return a.remnant.area - b.remnant.area;
  });
}

/**
 * Calculate remnant dimensions after a nesting job
 * The "leftover" is the unused portion of the sheet
 *
 * @param sheetWidth - Full sheet width (mm)
 * @param sheetLength - Full sheet length (mm) or strip height
 * @param usedLength - Length used by nesting (strip_width from result)
 * @returns Remnant width and length, or null if too small
 */
export function calculateRemnantDimensions(
  sheetWidth: number,
  sheetLength: number,
  usedLength: number,
  minDimension: number = 100 // minimum remnant size in mm
): { width: number; length: number } | null {
  const remainingLength = sheetLength - usedLength;

  if (remainingLength < minDimension || sheetWidth < minDimension) {
    return null; // Remnant too small to be useful
  }

  return {
    width: sheetWidth,
    length: Math.round(remainingLength),
  };
}

/**
 * Record a remnant after completing a nesting/cutting job
 */
export async function recordPostCutRemnant(
  input: RemnantInput
): Promise<Remnant> {
  return createRemnant(input);
}
```

- [ ] **Step 2: Commit**

```bash
git add src/services/remnantService.ts
git commit -m "feat(remnants): add remnant matching service with suggestions and post-cut recording"
```

---

### Task 4: Remnant UI Components

**Files:**
- Create: `src/components/Remnants/RemnantCard.tsx`
- Create: `src/components/Remnants/AddRemnantDialog.tsx`
- Create: `src/components/Remnants/RemnantSuggestionBanner.tsx`
- Create: `src/components/Remnants/RecordRemnantDialog.tsx`
- Create: `src/components/Remnants/RemnantInventory.tsx`

- [ ] **Step 1: Create RemnantCard**

MUI Card showing: material name/grade/thickness, dimensions (W × L), area, weight, location, status chip (green=available, gray=used, red=discarded).

- [ ] **Step 2: Create AddRemnantDialog**

MUI Dialog form: material dropdown (from material_stock), width, length, location, notes. Auto-calculates area and weight.

- [ ] **Step 3: Create RemnantSuggestionBanner**

Alert/banner shown in Nesting page when matching remnants exist:
"💡 Có miếng Inox 304 3mm (800×1220mm) phù hợp! Dùng remnant này sẽ tiết kiệm ~820,000đ"
With "Sử dụng remnant" and "Bỏ qua" buttons.

When user clicks "Use remnant":
- Set strip dimensions to remnant width × length
- Mark remnant as "reserved"
- Show indicator in nesting UI

- [ ] **Step 4: Create RecordRemnantDialog**

Post-nesting dialog shown after successful nesting:
"Phần thừa sau khi cắt: ~800 × 1220mm. Lưu vào kho?"
With fields: auto-filled dimensions, location, notes, "Save" / "Discard" buttons.

- [ ] **Step 5: Create RemnantInventory**

Full-page component (or tab in Settings):
- Header: "Kho phế liệu" with summary (X pieces, Y m², ~Z VND)
- Filter: by material, status
- Grid of RemnantCards
- "Add Remnant" button (for manual entry)
- Each card has: Edit, Use in Quote, Discard actions

- [ ] **Step 6: Commit**

```bash
git add src/components/Remnants/
git commit -m "feat(remnants): add RemnantCard, AddDialog, SuggestionBanner, RecordDialog, Inventory UI"
```

---

### Task 5: Nesting Page Integration

**Files:**
- Modify: `src/pages/Nesting.tsx`
- Modify: `src/stores/quoteStore.ts`

- [ ] **Step 1: Add remnant state to quoteStore**

```typescript
// In quoteStore state:
selectedRemnant: Remnant | null;
setSelectedRemnant: (remnant: Remnant | null) => void;
```

- [ ] **Step 2: Integrate remnant suggestions into Nesting page**

At top of Nesting page, before nesting controls:
1. Call `suggestRemnants(files)` to check for matching remnants
2. If matches found, show `<RemnantSuggestionBanner>`
3. When user selects a remnant, update strip dimensions from remnant
4. After nesting completes, show `<RecordRemnantDialog>` to save the leftover

- [ ] **Step 3: When nesting with remnant, mark it as "used"**

After successful nesting + user confirms "Use this result":
- Call `updateRemnantStatus(remnantId, 'used', currentQuoteId)`
- Calculate remaining remnant from nesting result
- If remaining area > minimum, offer to record new remnant

- [ ] **Step 4: Commit**

```bash
git add src/pages/Nesting.tsx src/stores/quoteStore.ts
git commit -m "feat(remnants): integrate remnant suggestions and recording into Nesting workflow"
```

---

### Task 6: Routing + Navigation + i18n

**Files:**
- Modify: `src/App.tsx` (add route)
- Modify: `src/components/Layout/Sidebar.tsx` (add menu item)
- Modify: `src/i18n/locales/en.ts`
- Modify: `src/i18n/locales/vi.ts`

- [ ] **Step 1: Add Remnants page route**

Create a simple page wrapper or add as a tab in Settings:
```typescript
// Option A: Dedicated page
<Route path="/remnants" element={<RemnantInventoryPage />} />

// Option B: Settings tab (simpler)
// Add "Remnants" tab in Settings page
```

- [ ] **Step 2: Add sidebar navigation**

Add "Remnants" / "Kho phế liệu" item with `InventoryIcon` in sidebar.

- [ ] **Step 3: Add i18n keys**

EN:
```typescript
remnants: {
  title: 'Remnant Inventory',
  addRemnant: 'Add Remnant',
  width: 'Width (mm)',
  length: 'Length (mm)',
  location: 'Storage Location',
  available: 'Available',
  reserved: 'Reserved',
  used: 'Used',
  discarded: 'Discarded',
  suggestion: 'Matching remnant available!',
  savings: 'Estimated savings',
  useRemnant: 'Use Remnant',
  ignore: 'Skip',
  recordRemnant: 'Save Remaining Material',
  recordPrompt: 'Would you like to save the leftover material as a remnant?',
  tooSmall: 'Remnant too small to save',
  summary: '{count} pieces, {area} m²',
  discard: 'Discard',
  markUsed: 'Mark as Used',
},
```

VI:
```typescript
remnants: {
  title: 'Kho phế liệu',
  addRemnant: 'Thêm phế liệu',
  width: 'Rộng (mm)',
  length: 'Dài (mm)',
  location: 'Vị trí lưu trữ',
  available: 'Có sẵn',
  reserved: 'Đang giữ',
  used: 'Đã dùng',
  discarded: 'Đã bỏ',
  suggestion: 'Có phế liệu phù hợp!',
  savings: 'Ước tính tiết kiệm',
  useRemnant: 'Dùng phế liệu',
  ignore: 'Bỏ qua',
  recordRemnant: 'Lưu phần thừa',
  recordPrompt: 'Bạn có muốn lưu phần vật liệu thừa vào kho?',
  tooSmall: 'Phế liệu quá nhỏ để lưu',
  summary: '{count} miếng, {area} m²',
  discard: 'Bỏ đi',
  markUsed: 'Đánh dấu đã dùng',
},
```

- [ ] **Step 4: Build verification**

```bash
npx tsc --noEmit && npm run build
```

- [ ] **Step 5: Commit**

```bash
git add src/App.tsx src/components/Layout/Sidebar.tsx src/i18n/
git commit -m "feat(remnants): add routing, navigation, and i18n translations"
```
