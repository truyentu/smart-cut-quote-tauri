# Supplementary Features — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add 6 small-to-medium features that individually take 1-5 days each: Quote Revision History, Volume Discount Tiers, Part Weight Auto-Calc, Cutting Time Estimation, Quote Expiry & Follow-up, Duplicate Part Detection.

**Architecture:** Each feature is a self-contained addition. Most add a small service function + UI tweak. Revision history needs a DB migration. Volume discount needs a settings entry. Others are pure calculation additions.

**Tech Stack:** Existing stack only — no new dependencies.

---

## File Structure

```
src/
├── services/
│   └── database/
│       └── quoteRepository.ts               # MODIFY - revision history queries
│   └── calculationHelpers.ts                # NEW - weight calc, cutting time, volume discount
│   └── duplicateDetectionService.ts         # NEW - detect reused parts
├── types/
│   └── quote.ts                             # MODIFY - add revision, weight, time fields
├── components/
│   └── Summary/
│       └── QuoteRevisionHistory.tsx          # NEW - revision list popover
│   └── PartLibrary/
│       └── VolumeDiscountBadge.tsx           # NEW - shows tier pricing
│       └── PartWeightChip.tsx               # NEW - weight display chip
│       └── CuttingTimeChip.tsx              # NEW - cutting time display
│       └── DuplicatePartAlert.tsx           # NEW - alert when part was quoted before
│   └── Dashboard/
│       └── ExpiringQuotesAlert.tsx           # NEW - expiry warning banner
├── pages/
│   └── PartLibrary.tsx                      # MODIFY - add weight, time, duplicate alert
│   └── Summary.tsx                          # MODIFY - add revision history button
│   └── Dashboard.tsx                        # MODIFY - add expiring quotes alert
├── i18n/locales/
│   ├── en.ts                                # MODIFY
│   └── vi.ts                                # MODIFY
src-tauri/
├── migrations/
│   └── 011_add_quote_revisions.sql          # NEW
│   └── 012_add_volume_discount.sql          # NEW
```

---

### Task 1: Part Weight Auto-Calculation

**Files:**
- Create: `src/services/calculationHelpers.ts`
- Create: `src/components/PartLibrary/PartWeightChip.tsx`
- Modify: `src/pages/PartLibrary.tsx`

- [ ] **Step 1: Create calculationHelpers.ts**

```typescript
/**
 * Calculation Helpers
 * Shared utility functions for weight, cutting time, and volume discount
 */

/**
 * Calculate part weight from geometry and material properties
 * Weight = Area(m²) × Thickness(m) × Density(kg/m³)
 *
 * @param areaM2 - Part area in square meters
 * @param thicknessMm - Material thickness in millimeters
 * @param densityKgM3 - Material density in kg/m³ (e.g., steel=7850, stainless=7930, aluminium=2700)
 * @returns Weight in kg
 */
export function calculatePartWeight(
  areaM2: number,
  thicknessMm: number,
  densityKgM3: number
): number {
  const thicknessM = thicknessMm / 1000;
  return areaM2 * thicknessM * densityKgM3;
}

/**
 * Calculate estimated cutting time
 * Time = CuttingLength(m) / CuttingSpeed(m/min) + PierceCount × PierceTime(s) / 60
 *
 * @param cuttingLengthM - Total cutting path length in meters
 * @param cuttingSpeedMMin - Machine cutting speed in meters/minute
 * @param pierceCount - Number of pierces (holes + contour starts)
 * @param pierceTimeSec - Time per pierce in seconds
 * @param quantity - Number of parts
 * @returns Estimated time in minutes
 */
export function calculateCuttingTime(
  cuttingLengthM: number,
  cuttingSpeedMMin: number,
  pierceCount: number,
  pierceTimeSec: number,
  quantity: number
): number {
  if (cuttingSpeedMMin <= 0) return 0;
  const perPart = (cuttingLengthM / cuttingSpeedMMin) + (pierceCount * pierceTimeSec / 60);
  return perPart * quantity;
}

/**
 * Format time in minutes to human readable string
 * e.g., 125.5 → "2h 5m"
 */
export function formatCuttingTime(minutes: number): string {
  if (minutes < 1) return '< 1m';
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

/**
 * Calculate volume discount tier price
 * Returns the applicable unit price based on quantity tiers
 *
 * @param baseUnitPrice - Base price per unit
 * @param quantity - Order quantity
 * @param tiers - Discount tiers sorted by minQty ascending
 * @returns Discounted unit price
 */
export interface DiscountTier {
  minQty: number;
  discountPercent: number;
}

export function applyVolumeDiscount(
  baseUnitPrice: number,
  quantity: number,
  tiers: DiscountTier[]
): { unitPrice: number; discountPercent: number; tierLabel: string } {
  // Find the highest tier that applies
  const sortedTiers = [...tiers].sort((a, b) => b.minQty - a.minQty);
  for (const tier of sortedTiers) {
    if (quantity >= tier.minQty) {
      return {
        unitPrice: baseUnitPrice * (1 - tier.discountPercent / 100),
        discountPercent: tier.discountPercent,
        tierLabel: `${tier.minQty}+ → -${tier.discountPercent}%`,
      };
    }
  }
  return { unitPrice: baseUnitPrice, discountPercent: 0, tierLabel: '' };
}
```

- [ ] **Step 2: Create PartWeightChip**

```typescript
/**
 * PartWeightChip - displays calculated weight for a part
 */
import { Chip, Tooltip } from '@mui/material';
import ScaleIcon from '@mui/icons-material/Scale';
import { calculatePartWeight } from '../../services/calculationHelpers';

interface Props {
  areaMm2: number;     // part area from DXF in mm²
  thicknessMm: number;
  densityKgM3: number;
  quantity: number;
}

export default function PartWeightChip({ areaMm2, thicknessMm, densityKgM3, quantity }: Props) {
  const areaM2 = areaMm2 / 1_000_000;
  const unitWeight = calculatePartWeight(areaM2, thicknessMm, densityKgM3);
  const totalWeight = unitWeight * quantity;

  if (unitWeight <= 0) return null;

  const label = totalWeight >= 1
    ? `${totalWeight.toFixed(1)} kg`
    : `${(totalWeight * 1000).toFixed(0)} g`;

  return (
    <Tooltip title={`${unitWeight.toFixed(3)} kg/pc × ${quantity}`}>
      <Chip icon={<ScaleIcon />} label={label} size="small" variant="outlined" />
    </Tooltip>
  );
}
```

- [ ] **Step 3: Integrate weight display into PartLibrary.tsx**

In the parts table row, add `<PartWeightChip>` next to each part where material is assigned. Pass `areaMm2` from DXF analysis, `thicknessMm` and `densityKgM3` from the selected material.

- [ ] **Step 4: Commit**

```bash
git add src/services/calculationHelpers.ts src/components/PartLibrary/PartWeightChip.tsx src/pages/PartLibrary.tsx
git commit -m "feat: add part weight auto-calculation with display chip"
```

---

### Task 2: Cutting Time Estimation

**Files:**
- Create: `src/components/PartLibrary/CuttingTimeChip.tsx`
- Modify: `src/pages/PartLibrary.tsx`
- Modify: `src/pages/Summary.tsx`

- [ ] **Step 1: Create CuttingTimeChip**

```typescript
/**
 * CuttingTimeChip - displays estimated cutting time
 */
import { Chip, Tooltip } from '@mui/material';
import TimerIcon from '@mui/icons-material/Timer';
import { calculateCuttingTime, formatCuttingTime } from '../../services/calculationHelpers';

interface Props {
  cuttingLengthMm: number;  // total cut length from DXF in mm
  cuttingSpeedMMin: number; // from material settings
  pierceCount: number;      // from DXF analysis
  pierceTimeSec: number;    // from material settings
  quantity: number;
}

export default function CuttingTimeChip(props: Props) {
  const timeMin = calculateCuttingTime(
    props.cuttingLengthMm / 1000, // convert to meters
    props.cuttingSpeedMMin,
    props.pierceCount,
    props.pierceTimeSec,
    props.quantity
  );

  if (timeMin <= 0) return null;

  return (
    <Tooltip title={`${(timeMin / props.quantity).toFixed(1)} min/pc × ${props.quantity}`}>
      <Chip icon={<TimerIcon />} label={formatCuttingTime(timeMin)} size="small" variant="outlined" />
    </Tooltip>
  );
}
```

- [ ] **Step 2: Integrate into PartLibrary and Summary**

Add `<CuttingTimeChip>` next to each part in PartLibrary. In Summary, show total cutting time at bottom of cost breakdown.

- [ ] **Step 3: Commit**

```bash
git add src/components/PartLibrary/CuttingTimeChip.tsx src/pages/PartLibrary.tsx src/pages/Summary.tsx
git commit -m "feat: add cutting time estimation display"
```

---

### Task 3: Volume Discount Tiers

**Files:**
- Create: `src-tauri/migrations/012_add_volume_discount.sql`
- Modify: `src/services/database/settingsRepository.ts`
- Modify: `src/services/database/types.ts`
- Create: `src/components/PartLibrary/VolumeDiscountBadge.tsx`
- Modify: `src/components/Settings/PricingTab.tsx`

- [ ] **Step 1: Create migration**

```sql
-- Volume discount tiers stored as JSON in settings
INSERT OR IGNORE INTO settings (key, value) VALUES (
  'volume_discount_tiers',
  '[{"minQty":10,"discountPercent":5},{"minQty":50,"discountPercent":10},{"minQty":100,"discountPercent":15}]'
);
```

- [ ] **Step 2: Add getVolumeDiscountTiers to settingsRepository**

```typescript
export async function getVolumeDiscountTiers(): Promise<DiscountTier[]> {
  const value = await getSetting('volume_discount_tiers');
  if (!value) return [];
  try { return JSON.parse(value); } catch { return []; }
}

export async function setVolumeDiscountTiers(tiers: DiscountTier[]): Promise<void> {
  await setSetting('volume_discount_tiers', JSON.stringify(tiers));
}
```

- [ ] **Step 3: Create VolumeDiscountBadge**

Small badge that shows current discount tier and savings when quantity meets a threshold.

- [ ] **Step 4: Add tiers editor to PricingTab in Settings**

Editable table: Min Qty | Discount % | [Delete] with "Add Tier" button.

- [ ] **Step 5: Commit**

```bash
git add src-tauri/migrations/012_add_volume_discount.sql src/services/database/settingsRepository.ts src/components/PartLibrary/VolumeDiscountBadge.tsx src/components/Settings/PricingTab.tsx
git commit -m "feat: add volume discount tiers with settings UI and display badge"
```

---

### Task 4: Quote Revision History

**Files:**
- Create: `src-tauri/migrations/011_add_quote_revisions.sql`
- Modify: `src/services/database/quoteRepository.ts`
- Modify: `src/services/database/types.ts`
- Create: `src/components/Summary/QuoteRevisionHistory.tsx`
- Modify: `src/pages/Summary.tsx`

- [ ] **Step 1: Create migration**

```sql
-- Quote revision history
CREATE TABLE IF NOT EXISTS quote_revisions (
  id TEXT PRIMARY KEY,
  quote_id TEXT NOT NULL,
  revision_number INTEGER NOT NULL,
  data TEXT NOT NULL,        -- JSON snapshot of quote at this revision
  total REAL NOT NULL,
  change_summary TEXT,       -- "Changed material from Inox to Steel"
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (quote_id) REFERENCES quotes(id)
);

CREATE INDEX IF NOT EXISTS idx_revisions_quote ON quote_revisions(quote_id);
```

- [ ] **Step 2: Add revision functions to quoteRepository**

```typescript
export async function createQuoteRevision(
  quoteId: string, revisionNumber: number,
  data: string, total: number, changeSummary?: string
): Promise<void> { /* INSERT */ }

export async function getQuoteRevisions(
  quoteId: string
): Promise<QuoteRevision[]> { /* SELECT ORDER BY revision_number DESC */ }

export async function getLatestRevisionNumber(
  quoteId: string
): Promise<number> { /* SELECT MAX(revision_number) */ }
```

- [ ] **Step 3: Auto-create revision when quote is updated**

In `saveCurrentQuote()` / `updateCurrentQuote()` in quoteStore, before saving:
1. Get current revision number
2. Snapshot current data as revision N+1
3. Save new data

- [ ] **Step 4: Create QuoteRevisionHistory component**

Popover/drawer that lists revisions: v1, v2, v3 with date, total, and change summary. Click to view/compare (future feature).

- [ ] **Step 5: Add revision history button to Summary page**

Button "v{N}" or "History" next to quote number that opens revision popover.

- [ ] **Step 6: Commit**

```bash
git add src-tauri/migrations/011_add_quote_revisions.sql src/services/database/quoteRepository.ts src/services/database/types.ts src/components/Summary/QuoteRevisionHistory.tsx src/pages/Summary.tsx src/stores/quoteStore.ts
git commit -m "feat: add quote revision history with auto-snapshot on save"
```

---

### Task 5: Quote Expiry & Follow-up

**Files:**
- Create: `src/components/Dashboard/ExpiringQuotesAlert.tsx`
- Modify: `src/services/database/quoteRepository.ts`
- Modify: `src/pages/Dashboard.tsx`

- [ ] **Step 1: Add getExpiringQuotes query**

```typescript
/**
 * Get quotes expiring within N days
 * Expiry = created_at + validity_days
 */
export async function getExpiringQuotes(withinDays: number = 3): Promise<Quote[]> {
  const sql = `
    SELECT * FROM quotes
    WHERE status = 'sent' AND deleted = 0
      AND date(created_at, '+' || validity_days || ' days') <= date('now', '+' || ? || ' days')
      AND date(created_at, '+' || validity_days || ' days') >= date('now')
    ORDER BY date(created_at, '+' || validity_days || ' days') ASC
  `;
  return query<Quote>(sql, [withinDays]);
}

/**
 * Get expired quotes (past validity, still "sent")
 */
export async function getExpiredQuotes(): Promise<Quote[]> {
  const sql = `
    SELECT * FROM quotes
    WHERE status = 'sent' AND deleted = 0
      AND date(created_at, '+' || validity_days || ' days') < date('now')
  `;
  return query<Quote>(sql);
}
```

- [ ] **Step 2: Create ExpiringQuotesAlert**

Alert banner at top of Dashboard showing:
- "⚠️ 3 quotes expiring within 3 days" with list
- "❌ 2 quotes have expired" with option to mark as expired

- [ ] **Step 3: Add to Dashboard**

Render `<ExpiringQuotesAlert />` at top of Dashboard page, above the quote grid.

- [ ] **Step 4: Commit**

```bash
git add src/services/database/quoteRepository.ts src/components/Dashboard/ExpiringQuotesAlert.tsx src/pages/Dashboard.tsx
git commit -m "feat: add quote expiry alerts and follow-up on Dashboard"
```

---

### Task 6: Duplicate Part Detection

**Files:**
- Create: `src/services/duplicateDetectionService.ts`
- Create: `src/components/PartLibrary/DuplicatePartAlert.tsx`
- Modify: `src/pages/PartLibrary.tsx`

- [ ] **Step 1: Create duplicateDetectionService**

```typescript
/**
 * Duplicate Part Detection
 * Finds if a part (by filename or geometry hash) was previously quoted
 */

import { query } from './database/connection';

export interface DuplicateMatch {
  quoteNumber: string;
  quoteDate: string;
  unitPrice: number;
  quantity: number;
  clientName: string;
}

/**
 * Search previous quotes for a matching filename
 * Looks through quote JSON data for parts with same filename
 */
export async function findDuplicateParts(fileName: string): Promise<DuplicateMatch[]> {
  // Search in quote JSON data blobs
  const sql = `
    SELECT q.quote_number, q.created_at, q.data, c.company_name
    FROM quotes q
    LEFT JOIN clients c ON q.client_id = c.id
    WHERE q.deleted = 0 AND q.data IS NOT NULL
      AND q.data LIKE ?
    ORDER BY q.created_at DESC
    LIMIT 5
  `;

  // Search for filename in JSON (simple LIKE match)
  const cleanName = fileName.replace(/['"]/g, '');
  const rows = await query<any>(sql, [`%${cleanName}%`]);

  const matches: DuplicateMatch[] = [];
  for (const row of rows) {
    try {
      const data = JSON.parse(row.data);
      if (!data.parts) continue;
      const matchingPart = data.parts.find((p: any) =>
        p.name?.toLowerCase() === cleanName.toLowerCase()
      );
      if (matchingPart) {
        matches.push({
          quoteNumber: row.quote_number,
          quoteDate: row.created_at,
          unitPrice: matchingPart.costs?.unit_cost || 0,
          quantity: matchingPart.quantity || 1,
          clientName: row.company_name || '',
        });
      }
    } catch { /* skip */ }
  }

  return matches;
}
```

- [ ] **Step 2: Create DuplicatePartAlert**

Info banner shown above a part in PartLibrary when duplicate detected:
"ℹ️ This part was quoted before: QT-2026-015 on 10/03 at 45,000đ/pc for ABC Corp"

- [ ] **Step 3: Trigger detection in PartLibrary when files are loaded**

After files are loaded, run `findDuplicateParts()` for each file name. Store results in local state. Show `<DuplicatePartAlert>` for matched parts.

- [ ] **Step 4: Commit**

```bash
git add src/services/duplicateDetectionService.ts src/components/PartLibrary/DuplicatePartAlert.tsx src/pages/PartLibrary.tsx
git commit -m "feat: add duplicate part detection from previous quotes"
```

---

### Task 7: i18n + Build Verification

**Files:**
- Modify: `src/i18n/locales/en.ts`
- Modify: `src/i18n/locales/vi.ts`

- [ ] **Step 1: Add all translation keys**

EN keys to add:
```typescript
supplementary: {
  weight: 'Weight',
  weightPerPc: 'per piece',
  cuttingTime: 'Est. Cutting Time',
  cuttingTimePerPc: 'per piece',
  volumeDiscount: 'Volume Discount',
  discountApplied: 'discount applied',
  tier: 'Tier',
  revision: 'Revision',
  revisionHistory: 'Revision History',
  noRevisions: 'No revisions yet',
  currentVersion: 'Current',
  changeSummary: 'Changes',
  expiringQuotes: 'Expiring Quotes',
  quotesExpiringSoon: 'quotes expiring within 3 days',
  expiredQuotes: 'Expired Quotes',
  markExpired: 'Mark as Expired',
  duplicateFound: 'Previously Quoted',
  duplicateInfo: 'This part was quoted in {quoteNumber} on {date} at {price}/pc',
  reusePrice: 'Use Previous Price',
},
```

VI:
```typescript
supplementary: {
  weight: 'Trọng lượng',
  weightPerPc: 'mỗi cái',
  cuttingTime: 'Thời gian cắt ước tính',
  cuttingTimePerPc: 'mỗi cái',
  volumeDiscount: 'Giảm giá số lượng',
  discountApplied: 'giảm giá được áp dụng',
  tier: 'Bậc',
  revision: 'Phiên bản',
  revisionHistory: 'Lịch sử phiên bản',
  noRevisions: 'Chưa có phiên bản nào',
  currentVersion: 'Hiện tại',
  changeSummary: 'Thay đổi',
  expiringQuotes: 'Báo giá sắp hết hạn',
  quotesExpiringSoon: 'báo giá hết hạn trong 3 ngày tới',
  expiredQuotes: 'Báo giá đã hết hạn',
  markExpired: 'Đánh dấu hết hạn',
  duplicateFound: 'Đã báo giá trước đó',
  duplicateInfo: 'Part này đã được báo giá trong {quoteNumber} ngày {date} giá {price}/cái',
  reusePrice: 'Dùng giá cũ',
},
```

- [ ] **Step 2: Run build verification**

```bash
npx tsc --noEmit && npm run build
```

- [ ] **Step 3: Commit**

```bash
git add src/i18n/ src-tauri/migrations/
git commit -m "feat: add i18n for supplementary features and verify build"
```
