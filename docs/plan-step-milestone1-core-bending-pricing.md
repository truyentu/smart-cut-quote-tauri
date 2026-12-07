# STEP Sheet Metal Unfolding — Milestone 1 (Core Fixes, Dual Bend Compensation & Smart Bending Pricing) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use brand-dev-kit:subagent-driven-development (recommended) or brand-dev-kit:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix two existing DXF geometry/classification bugs (`ARC` bounding box inflation and `BEND` layer swallowing), introduce the canonical `SheetMetalPartMeta` & `StepUnfoldContract` types, persist Dual Bend-Compensation rules (`Bảng trừ tôn xưởng VN` + `K-Factor / DIN 6935`) and Smart Bending Pricing settings in SQLite, extract collinear 2D bend strokes automatically from DXF `BEND` layers, and wire interactive Bending Cost calculation into `PartLibrary`, `EditCostPanel`, and `PricingTab` with zero Web Guest DOM price leaks.

**Architecture:** All pure geometry fixes, collinear bend grouping, sign-safe CAD-to-shop neutral-radius math ($R_{n,\text{shop}}$), and smart bending cost formulas live in `@smart-cut/core` so both Desktop Tauri and Web SaaS share 100% identical logic. SQLite `settings` stores JSON-serialized `ShopBendDeductionRule[]` and scalar bending rate settings via `settingsRepository.ts` (zero destructive DB schema migrations required, 100% compatible with Cloud Sync). React UI in `PricingTab.tsx`, `PartLibrary.tsx`, `MobilePartLibraryView.tsx`, and `EditCostPanel.tsx` consumes the shared core services while strictly preserving `GuestLockedPriceBadge` anti-DOM-leak protections.

**Tech Stack:** TypeScript 5.8, `@smart-cut/core`, React 19, MUI v7, Zustand 5, SQLite (`sql.js` Web / `@tauri-apps/plugin-sql` Desktop), Vitest 4.

**Spec Reference:** [`docs/spec-step-sheet-metal-unfolding.md`](./spec-step-sheet-metal-unfolding.md) (Sections 2, 4, and 6 — Milestone 1)

---

## File Structure & Responsibility Map

### Created Files
- `packages/core/src/types/stepUnfold.ts` — Canonical TypeScript types for `SheetMetalPartMeta`, `BendLineGroupMeta`, `ShopBendDeductionRule`, `BendCompensationMode`, `StepUnfoldRequest`, `StepUnfoldManifest`, and `StepDfmWarning`.
- `packages/core/src/services/bendCompensationService.ts` — Default 18-row Vietnamese shop V-die bend deduction table (`DEFAULT_SHOP_BEND_RULES`), rule interpolation, DIN 6935 K-factor formula, and sign-safe CAD-to-shop neutral radius & trim setback math ($R_{n,\text{shop}}$, $BA_{\text{shop}}(\theta) > 0$, $\Delta_{\text{trim/side}}(\theta)$).
- `packages/core/src/services/bendingPricingService.ts` — Collinear 2D bend-line grouping (`groupCollinearBendSegments`) and Smart Bending Cost calculator (`calculatePartBendingCost`, `estimatePartWeightKg`, `estimateAirBendingTonnage`).
- `smart-cut-quote/src/services/bendingPricingService.ts` — Thin barrel re-exporting `@smart-cut/core/services/bendingPricingService` and `@smart-cut/core/services/bendCompensationService` for frontend imports.
- `smart-cut-quote/src/components/Settings/BendingConfigSection.tsx` — Focused UI card inside `PricingTab` for configuring Smart Bending Pricing parameters + Dual Bend-Compensation mode (`Bảng trừ tôn 90° theo cối V` editable table & `K-Factor / DIN 6935`).
- `smart-cut-quote/src/__tests__/milestone1CoreGeometryFixes.test.ts` — Unit tests for `contourBuilder.ts` (`ARC` exact bounds) and `lineClassifier.ts` (`BEND` layer priority over `DASHDOT`).
- `smart-cut-quote/src/__tests__/milestone1BendingPricingAndCompensation.test.ts` — Unit tests for `bendCompensationService.ts`, `bendingPricingService.ts`, collinear 2D bend extraction in `dxfPartSplitterService.ts`, and `settingsRepository.ts` round-trip persistence.

### Modified Files
- `packages/core/src/lib/dxf-converter/contourBuilder.ts` — Fix `getEntityPointsForBounds` for `ARC` so `arcEntity.center` is never included; compute exact start/end + cardinal quadrant extrema inside `[startAngle, endAngle]`.
- `packages/core/src/lib/dxf-converter/lineClassifier.ts` — Check explicit sheet-metal layer names (`BEND*`, `IV_BEND*`, `COUNTERSINK_MARK`, `FORMING_MARK`, `BEND_NOTE`) *before* `ANNOTATION_LINE_TYPES` so `DASHDOT` bend lines classify as `'bend'` instead of `'centerline'`.
- `packages/core/src/types/quote.ts` — Re-export `./stepUnfold` and add optional `sheetMetalMeta?: SheetMetalPartMeta` and `bendingCost?: number` to `DxfFile`.
- `packages/core/src/database/types.ts` — Add bending pricing & compensation fields to `AppSettings`.
- `packages/core/src/database/settingsRepository.ts` — Read/write defaults and JSON serialization for the new bending fields in `getAppSettings()` and `updateAppSettings()`.
- `packages/core/src/services/dxfPartSplitterService.ts` — Separate explicit non-cutting layers (`BEND*`, `IV_BEND*`, `COUNTERSINK_MARK`, `FORMING_MARK`, `BEND_NOTE`) before `buildContours` (so continuous bend lines never inflate laser `cutLength`) and populate `sheetMetalMeta` via `groupCollinearBendSegments` for each detected 2D part.
- `packages/core/src/services/pricingServiceV2.ts` — Integrate `calculatePartBendingCost` into `calculatePartCost` cleanly without passing `pierceCount`/`cutLength` as fake bend counts.
- `packages/core/src/services/editCostService.ts` — Separate laser fabrication vs bending cost line items (or annotate bend stroke count cleanly) when `file.bendingCost > 0`.
- `smart-cut-quote/src/components/Settings/PricingTab.tsx` — Mount `<BendingConfigSection />` cleanly inside `PricingTab`.
- `smart-cut-quote/src/pages/PartLibrary.tsx` — Add `bendingCost` into `handleRunNestingAndCalculateCost`, add compact editable `Chấn (Bends)` column/input (`manualBendStrokesOverride` draft-safe numeric input) that triggers recalculation, while preserving `GuestLockedPriceBadge` in Web Guest mode and `0px` horizontal overflow.

---

## Task 1: Fix `ARC` Bounding Box Inflation & `BEND` Layer Classification Priority

**Files:**
- Modify: `packages/core/src/lib/dxf-converter/contourBuilder.ts:69-75`
- Modify: `packages/core/src/lib/dxf-converter/lineClassifier.ts:330-355`
- Test: `smart-cut-quote/src/__tests__/milestone1CoreGeometryFixes.test.ts`

- [x] **Step 1: Write the failing unit tests for `ARC` bounds and `BEND` layer priority**

Create `smart-cut-quote/src/__tests__/milestone1CoreGeometryFixes.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { buildContours } from '@smart-cut/core/lib/dxf-converter/contourBuilder';
import { classifyDxfEntities } from '@smart-cut/core/lib/dxf-converter/lineClassifier';
import type { DxfArcEntity, DxfEntity, DxfLineEntity } from '@smart-cut/core/lib/dxf-converter/types';

describe('Milestone 1 — Core DXF Geometry & Classification Fixes', () => {
  it('computes exact ARC bounding box without including distant arc center', () => {
    // Shallow arc: radius = 500mm centered at (0, -400), sweeping 80° to 100° near top y ≈ +100
    const deg80 = (80 * Math.PI) / 180;
    const deg100 = (100 * Math.PI) / 180;
    const startX = 500 * Math.cos(deg80);
    const startY = -400 + 500 * Math.sin(deg80); // ~92.40
    const endX = 500 * Math.cos(deg100);
    const endY = -400 + 500 * Math.sin(deg100); // ~92.40

    const shallowArc: DxfArcEntity = {
      type: 'ARC',
      center: { x: 0, y: -400 },
      radius: 500,
      startAngle: deg80,
      endAngle: deg100,
    };
    const bottomClosingLine: DxfLineEntity = {
      type: 'LINE',
      vertices: [
        { x: endX, y: endY },
        { x: startX, y: startY },
      ],
    };

    const contours = buildContours([shallowArc, bottomClosingLine], {
      tolerance: 0.5,
      autoClose: true,
    });

    expect(contours.length).toBe(1);
    const bb = contours[0].boundingBox;
    // Peak at 90° is y = -400 + 500 = +100; minY is ~92.40 (NOT -400!)
    expect(bb.maxY).toBeCloseTo(100, 2);
    expect(bb.minY).toBeCloseTo(startY, 2);
    expect(bb.height).toBeCloseTo(100 - startY, 2);
    expect(bb.width).toBeCloseTo(startX - endX, 2);
  });

  it('handles ARC angle wrap-around across 0° / 360° accurately', () => {
    const deg350 = (350 * Math.PI) / 180;
    const deg10 = (10 * Math.PI) / 180;
    const arc: DxfArcEntity = {
      type: 'ARC',
      center: { x: 100, y: 50 },
      radius: 40,
      startAngle: deg350,
      endAngle: deg10,
    };
    const closeLine: DxfLineEntity = {
      type: 'LINE',
      vertices: [
        { x: 100 + 40 * Math.cos(deg10), y: 50 + 40 * Math.sin(deg10) },
        { x: 100 + 40 * Math.cos(deg350), y: 50 + 40 * Math.sin(deg350) },
      ],
    };

    const contours = buildContours([arc, closeLine], { tolerance: 0.5, autoClose: true });
    expect(contours.length).toBe(1);
    // Passes 0° cardinal point => maxX = 100 + 40 = 140; minX = 100 + 40*cos(10°) ≈ 139.39
    expect(contours[0].boundingBox.maxX).toBeCloseTo(140, 2);
    expect(contours[0].boundingBox.minX).toBeCloseTo(100 + 40 * Math.cos(deg10), 2);
  });

  it('classifies DASHDOT and DASHED entities on BEND_UP / BEND_DOWN layers as bend (not centerline)', () => {
    const outerBox: DxfEntity = {
      type: 'LWPOLYLINE',
      closed: true,
      layer: '0',
      vertices: [
        { x: 0, y: 0 },
        { x: 200, y: 0 },
        { x: 200, y: 100 },
        { x: 0, y: 100 },
      ],
    } as DxfEntity;

    const bendUp: DxfLineEntity = {
      type: 'LINE',
      layer: 'BEND_UP',
      lineType: 'DASHDOT',
      vertices: [
        { x: 50, y: 0 },
        { x: 50, y: 100 },
      ],
    };

    const bendDown: DxfLineEntity = {
      type: 'LINE',
      layer: 'IV_BEND_DOWN',
      lineType: 'DASHED',
      vertices: [
        { x: 150, y: 0 },
        { x: 150, y: 100 },
      ],
    };

    const result = classifyDxfEntities([outerBox, bendUp, bendDown]);
    const classifiedBendUp = result.entities.find((e) => e.entity === bendUp);
    const classifiedBendDown = result.entities.find((e) => e.entity === bendDown);

    expect(classifiedBendUp?.lineType).toBe('bend');
    expect(classifiedBendUp?.source).toBe('layer');
    expect(classifiedBendDown?.lineType).toBe('bend');
    expect(classifiedBendDown?.source).toBe('layer');
  });
});
```

- [x] **Step 2: Run Vitest to verify the new tests fail**

Run: `npx --prefix "c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\smart-cut-quote" vitest run src/__tests__/milestone1CoreGeometryFixes.test.ts`
Expected: FAIL (`bb.minY` is `-400` instead of `~92.40`, and `classifiedBendUp?.lineType` is `'centerline'` instead of `'bend'`).

- [x] **Step 3: Implement exact `ARC` bounds in `contourBuilder.ts` and layer-first check in `lineClassifier.ts`**

In `packages/core/src/lib/dxf-converter/contourBuilder.ts`, add helper `getArcExtremaPoints` above `getEntityPointsForBounds` and update `case 'ARC':`:

```ts
function normalizeAngleRad(angleRaw: number): number {
  const twoPi = Math.PI * 2;
  // dxf-parser stores ARC startAngle/endAngle in radians; if degrees (> 2π + 0.01), convert safely
  const rad = Math.abs(angleRaw) > twoPi + 0.01 ? (angleRaw * Math.PI) / 180 : angleRaw;
  return ((rad % twoPi) + twoPi) % twoPi;
}

function isAngleInCcwSweep(angle: number, start: number, end: number): boolean {
  const eps = 1e-9;
  if (Math.abs(end - start) < eps) return true;
  if (start < end) {
    return angle >= start - eps && angle <= end + eps;
  }
  // Wraps across 2π -> 0
  return angle >= start - eps || angle <= end + eps;
}

function getArcExtremaPoints(arcEntity: DxfArcEntity, fullEntity: DxfEntity): Point2D[] {
  const pts: Point2D[] = [getStartPoint(fullEntity), getEndPoint(fullEntity)];
  const start = normalizeAngleRad(arcEntity.startAngle);
  const end = normalizeAngleRad(arcEntity.endAngle);
  const cardinalAngles = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2];

  for (const a of cardinalAngles) {
    if (isAngleInCcwSweep(a, start, end)) {
      pts.push({
        x: arcEntity.center.x + arcEntity.radius * Math.cos(a),
        y: arcEntity.center.y + arcEntity.radius * Math.sin(a),
      });
    }
  }
  return pts;
}
```

And replace lines 69–75 (`case 'ARC':`) in `packages/core/src/lib/dxf-converter/contourBuilder.ts` with:

```ts
    case 'ARC': {
      const arcEntity = entity as DxfArcEntity;
      points.push(...getArcExtremaPoints(arcEntity, entity));
      break;
    }
```

In `packages/core/src/lib/dxf-converter/lineClassifier.ts`, add explicit layer helper and check it **before** `ANNOTATION_LINE_TYPES` (around line 333):

```ts
function classifyExplicitSheetMetalLayer(layerName?: string): LineType | null {
  if (!layerName) return null;
  const upper = layerName.trim().toUpperCase();
  if (
    upper === 'BEND_NOTE' ||
    upper === 'COUNTERSINK_MARK' ||
    upper === 'FORMING_MARK' ||
    upper.includes('CENTER') ||
    upper.includes('CONSTRUCTION')
  ) {
    return 'centerline';
  }
  if (upper.includes('BEND')) {
    return 'bend';
  }
  return null;
}
```

Inside `classifyEntities` in `packages/core/src/lib/dxf-converter/lineClassifier.ts` (right before `// Check 1: Annotation linetype`):

```ts
        // Check 0: Explicit sheet-metal / CAD layer semantics (highest priority — before DASHDOT check)
        const explicitLayerType = classifyExplicitSheetMetalLayer(entity.layer);
        if (explicitLayerType && !isPartOfContour) {
          return {
            id: entityId,
            entity,
            lineType: explicitLayerType,
            confidence: 0.98,
            source: 'layer' as const,
            isPartOfContour: false,
            visible: true,
          };
        }
```

- [x] **Step 4: Run Vitest to verify Task 1 passes**

Run: `npx --prefix "c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\smart-cut-quote" vitest run src/__tests__/milestone1CoreGeometryFixes.test.ts`
Expected: PASS (`3/3` tests passing).

---

## Task 2: Canonical `stepUnfold.ts` Contracts, Dual Bend-Compensation Math & Smart Bending Pricing Engine

**Files:**
- Create: `packages/core/src/types/stepUnfold.ts`
- Modify: `packages/core/src/types/quote.ts:1-76`
- Create: `packages/core/src/services/bendCompensationService.ts`
- Create: `packages/core/src/services/bendingPricingService.ts`
- Create: `smart-cut-quote/src/services/bendingPricingService.ts`
- Test: `smart-cut-quote/src/__tests__/milestone1BendingPricingAndCompensation.test.ts`

- [x] **Step 1: Write failing unit tests for Dual Bend-Compensation ($R_{n,\text{shop}}$) and Smart Bending Pricing**

Create `smart-cut-quote/src/__tests__/milestone1BendingPricingAndCompensation.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  computeAngleScaledBendAllowance,
  computeDin6935KFactor,
  DEFAULT_SHOP_BEND_RULES,
  resolveShopBendRule,
} from '@smart-cut/core/services/bendCompensationService';
import {
  calculatePartBendingCost,
  estimateAirBendingTonnage,
  groupCollinearBendSegments,
} from '@smart-cut/core/services/bendingPricingService';

describe('Milestone 1 — Dual Bend Compensation & Smart Bending Pricing', () => {
  it('reproduces exact shop 90° total flat length regardless of CAD inner radius (including R_CAD = 0)', () => {
    // 2.0mm Mild Steel on V16 die: shop rule BD_90 = 3.4mm
    const rule = resolveShopBendRule('Mild Steel', 2.0, DEFAULT_SHOP_BEND_RULES);
    expect(rule.vDieWidthMm).toBe(16);
    expect(rule.bendDeduction90Mm).toBeCloseTo(3.4, 3);

    // Case A: CAD drawn with R_CAD = 2.0mm, two flanges with OML = 50mm + 50mm at 90°
    // In CAD, each flange planar length is L_OML - (R_CAD + t)*tan(45°) = 50 - 4 = 46mm
    const compCadR2 = computeAngleScaledBendAllowance({
      angleDeg: 90,
      thicknessMm: 2.0,
      cadInnerRadiusMm: 2.0,
      materialGroup: 'Mild Steel',
      mode: 'shop_bend_deduction',
      defaultKFactor: 0.38,
      shopRules: DEFAULT_SHOP_BEND_RULES,
    });
    expect(compCadR2.bendAllowanceShopMm).toBeGreaterThan(0);
    const flatLenR2 =
      2 * (50 - (2.0 + 2.0) * 1.0 - compCadR2.trimSetbackPerSideMm) +
      compCadR2.bendAllowanceShopMm;
    expect(flatLenR2).toBeCloseTo(100 - 3.4, 4); // Exact 96.60 mm!

    // Case B: Sharp-corner STEP with R_CAD = 0 at obtuse bend θ = 135° on 3.0mm Mild Steel (V24)
    const compSharpObtuse = computeAngleScaledBendAllowance({
      angleDeg: 135,
      thicknessMm: 3.0,
      cadInnerRadiusMm: 0,
      materialGroup: 'Mild Steel',
      mode: 'shop_bend_deduction',
      defaultKFactor: 0.38,
      shopRules: DEFAULT_SHOP_BEND_RULES,
    });
    // Sign-safe guarantee: bendAllowanceShopMm MUST remain strictly positive!
    expect(compSharpObtuse.bendAllowanceShopMm).toBeGreaterThan(2.0);
    expect(compSharpObtuse.trimSetbackPerSideMm).toBeGreaterThan(0);
  });

  it('computes DIN 6935 K-factor bounded safely within [0.1, 0.5]', () => {
    const k = computeDin6935KFactor(2.0, 2.0);
    // k_DIN = 0.65 + 0.5*log10(1) = 0.65 => ANSI K = 0.325
    expect(k).toBeCloseTo(0.325, 3);
  });

  it('groups split collinear 2D bend segments along the same axis into 1 physical stroke', () => {
    const groups = groupCollinearBendSegments([
      // Split along x = 80 with a cutout gap between y=40 and y=60 -> should merge into 1 stroke!
      { start: [80, 0], end: [80, 40], layer: 'BEND_UP' },
      { start: [80, 60], end: [80, 120], layer: 'BEND_UP' },
      // Second distinct bend at x = 220 (DOWN)
      { start: [220, 0], end: [220, 120], layer: 'BEND_DOWN' },
    ]);

    expect(groups.length).toBe(2);
    expect(groups[0].direction).toBe('UP');
    expect(groups[0].activeLengthMm).toBeCloseTo(100, 2);
    expect(groups[0].spanLengthMm).toBeCloseTo(120, 2);
    expect(groups[0].strokesCount).toBe(1);
    expect(groups[1].direction).toBe('DOWN');
  });

  it('calculates Smart Bending Cost with thickness, long-span (>1.2m), heavy (>20kg), and manual stroke override', () => {
    // 4mm steel, 1500mm span (>1200mm => 1.5x), 25kg weight (>20kg => 1.8x), 2 strokes, qty = 3
    const res = calculatePartBendingCost({
      quantity: 3,
      thicknessMm: 4.0,
      partWeightKg: 25,
      effectiveBendStrokes: 2,
      maxBendSpanMm: 1500,
      settings: {
        bending_enabled_auto: true,
        bending_base_rate_per_stroke: 3000,
        bending_thickness_factor_per_mm: 0.25, // 1 + (4-2)*0.25 = 1.5x
        bending_long_span_threshold_mm: 1200,
        bending_long_span_multiplier: 1.5,
        bending_heavy_part_threshold_kg: 20,
        bending_heavy_part_multiplier: 1.8,
        bending_min_charge_per_part_type: 0,
      },
    });
    // Per stroke = 3000 * 1.5 (thick) * 1.5 (span) * 1.8 (heavy) = 12,150 VND
    // Unit = 2 * 12,150 = 24,300 VND; Total (qty 3) = 72,900 VND
    expect(res.unitBendingCost).toBeCloseTo(24300, 2);
    expect(res.totalBendingCost).toBeCloseTo(72900, 2);

    // Tonnage sanity check on 4mm Mild Steel (420 MPa), V32, L=1500mm
    const tons = estimateAirBendingTonnage(4.0, 1500, 32, 420);
    expect(tons).toBeGreaterThan(40);
  });
});
```

- [x] **Step 2: Run Vitest to confirm failure**

Run: `npx --prefix "c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\smart-cut-quote" vitest run src/__tests__/milestone1BendingPricingAndCompensation.test.ts`
Expected: FAIL (`Cannot find module '@smart-cut/core/services/bendCompensationService'`).

- [x] **Step 3: Create `packages/core/src/types/stepUnfold.ts` and extend `packages/core/src/types/quote.ts`**

Create `packages/core/src/types/stepUnfold.ts`:

```ts
export type PartChirality = 'symmetric' | 'left' | 'right';

export type StepBodyClassification =
  | 'flat_sheet'
  | 'folded_sheet'
  | 'closed_tube_or_profile'
  | 'solid_or_hardware'
  | 'freeform_non_developable';

export type StepDfmWarningCode =
  | 'AUTO_RIPPED_CLOSED_CORNER'
  | 'ZERO_RADIUS_SHARP_BEND_SYNTHESIZED'
  | 'COUNTERSINK_MIN_DIAMETER_APPLIED'
  | 'FORMING_FEATURE_SUPPRESSED'
  | 'FLANGE_SHORTER_THAN_VDIE_MIN'
  | 'JOGGLE_OFFSET_TOOLING_REQUIRED'
  | 'HOLE_NEAR_BEND_DISTORTION'
  | 'POTENTIAL_PRESS_BRAKE_COLLISION'
  | 'MIRROR_PAIR_OPPOSITE_BEND_HANDEDNESS'
  | 'SURFACE_GRAIN_OR_CSINK_NO_MIRROR';

export interface StepDfmWarning {
  code: StepDfmWarningCode;
  severity: 'info' | 'warning' | 'error';
  messageVi: string;
  messageEn: string;
  relatedFeatureIds?: string[];
}

export interface BendLineGroupMeta {
  groupId: string;
  direction: 'UP' | 'DOWN' | 'HEM_UP' | 'HEM_DOWN' | 'STEP_CONE';
  angleDeg: number;
  cadInnerRadiusMm: number;
  effectiveInnerRadiusMm: number;
  activeLengthMm: number;
  spanLengthMm: number;
  strokesCount: number;
  estimatedTonnage: number;
  segments2D: { start: [number, number]; end: [number, number] }[];
}

export interface SheetMetalPartMeta {
  sourceFormat: 'step_3d' | 'dxf_2d';
  sourceStepFileName?: string;
  stepSolidId?: string;
  canonicalGeometryHash?: string;
  classification: StepBodyClassification;
  detectedThicknessMm: number;
  netAreaMm2: number;
  partWeightKg: number;
  chirality: PartChirality;
  mirrorPartnerFileId?: string;
  autoRippedSeamCount: number;
  autoRippedLengthMm: number;
  countersinkCount: number;
  formingFeatureCount: number;
  bendGroups: BendLineGroupMeta[];
  effectiveBendStrokes: number;
  manualBendStrokesOverride?: number;
  maxBendSpanMm: number;
  maxRequiredTonnage: number;
  lockMirrorInNesting: boolean;
  isometricThumbDataUrl?: string;
  dfmWarnings: StepDfmWarning[];
}

export type BendCompensationMode = 'shop_bend_deduction' | 'k_factor' | 'din_6935';

export interface ShopBendDeductionRule {
  materialGroup: string;
  thicknessMm: number;
  vDieWidthMm: number;
  bendDeduction90Mm: number;
  hemDeductionMm?: number;
}

export interface StepUnfoldRequest {
  requestId: string;
  stepFilePath: string;
  displayFileName: string;
  materialGroup: string;
  densityKgPerDm3: number;
  utsMpa: number;
  hasDirectionalSurface: boolean;
  compensationMode: BendCompensationMode;
  defaultKFactor: number;
  shopRules: ShopBendDeductionRule[];
  dxfExportVariant: 'cypcut_annotated' | 'clean_cut_only';
}

export interface StepExtractedPartItem {
  partId: string;
  partName: string;
  bomQuantity: number;
  classification: StepBodyClassification;
  unfoldSuccess: boolean;
  unfoldErrorMessage?: string;
  bbox3DMm: { x: number; y: number; z: number };
  flatWidthMm?: number;
  flatHeightMm?: number;
  previewMeshGlbPath?: string;
  annotatedDxfPath?: string;
  cleanCutDxfPath?: string;
  meta: SheetMetalPartMeta;
}

export interface StepUnfoldManifest {
  requestId: string;
  sourceFileName: string;
  unitScaleToMm: number;
  totalRawOccurrences: number;
  uniqueParts: StepExtractedPartItem[];
  elapsedMs: number;
}
```

In `packages/core/src/types/quote.ts`, add `export * from './stepUnfold';` at the top (plus `import type { SheetMetalPartMeta } from './stepUnfold';`) and add to `DxfFile`:

```ts
  bendingCost?: number;
  sheetMetalMeta?: SheetMetalPartMeta;
```

- [x] **Step 4: Implement `bendCompensationService.ts` and `bendingPricingService.ts`**

Create `packages/core/src/services/bendCompensationService.ts`:

```ts
import type { BendCompensationMode, ShopBendDeductionRule } from '../types/stepUnfold';

export const DEFAULT_SHOP_BEND_RULES: ShopBendDeductionRule[] = [
  // Mild Steel (CT3 / SS400) — V ≈ 8t, BD_90 ≈ 1.7t
  { materialGroup: 'Mild Steel', thicknessMm: 0.8, vDieWidthMm: 6, bendDeduction90Mm: 1.4 },
  { materialGroup: 'Mild Steel', thicknessMm: 1.0, vDieWidthMm: 8, bendDeduction90Mm: 1.7 },
  { materialGroup: 'Mild Steel', thicknessMm: 1.2, vDieWidthMm: 10, bendDeduction90Mm: 2.0 },
  { materialGroup: 'Mild Steel', thicknessMm: 1.5, vDieWidthMm: 12, bendDeduction90Mm: 2.6 },
  { materialGroup: 'Mild Steel', thicknessMm: 2.0, vDieWidthMm: 16, bendDeduction90Mm: 3.4 },
  { materialGroup: 'Mild Steel', thicknessMm: 2.5, vDieWidthMm: 20, bendDeduction90Mm: 4.2 },
  { materialGroup: 'Mild Steel', thicknessMm: 3.0, vDieWidthMm: 24, bendDeduction90Mm: 5.0 },
  { materialGroup: 'Mild Steel', thicknessMm: 4.0, vDieWidthMm: 32, bendDeduction90Mm: 6.8 },
  { materialGroup: 'Mild Steel', thicknessMm: 5.0, vDieWidthMm: 40, bendDeduction90Mm: 8.5 },
  { materialGroup: 'Mild Steel', thicknessMm: 6.0, vDieWidthMm: 50, bendDeduction90Mm: 10.2 },
  // Stainless Steel (SUS304) — higher springback & inner radius (~0.21V)
  { materialGroup: 'Stainless Steel', thicknessMm: 1.0, vDieWidthMm: 8, bendDeduction90Mm: 1.8 },
  { materialGroup: 'Stainless Steel', thicknessMm: 1.2, vDieWidthMm: 10, bendDeduction90Mm: 2.2 },
  { materialGroup: 'Stainless Steel', thicknessMm: 1.5, vDieWidthMm: 12, bendDeduction90Mm: 2.7 },
  { materialGroup: 'Stainless Steel', thicknessMm: 2.0, vDieWidthMm: 16, bendDeduction90Mm: 3.6 },
  { materialGroup: 'Stainless Steel', thicknessMm: 3.0, vDieWidthMm: 24, bendDeduction90Mm: 5.4 },
  // Aluminum (A5052)
  { materialGroup: 'Aluminum', thicknessMm: 1.5, vDieWidthMm: 12, bendDeduction90Mm: 2.4 },
  { materialGroup: 'Aluminum', thicknessMm: 2.0, vDieWidthMm: 16, bendDeduction90Mm: 3.2 },
  { materialGroup: 'Aluminum', thicknessMm: 3.0, vDieWidthMm: 24, bendDeduction90Mm: 4.8 },
];

export function getAirBendRadiusRatio(materialGroup: string): number {
  const g = materialGroup.toLowerCase();
  if (g.includes('stainless') || g.includes('inox')) return 0.21;
  if (g.includes('aluminum') || g.includes('nhôm')) return 0.13;
  return 0.16; // Mild Steel, Galvanized, Copper fallback
}

export function computeDin6935KFactor(innerRadiusMm: number, thicknessMm: number): number {
  const safeT = Math.max(thicknessMm, 0.1);
  const safeR = Math.max(innerRadiusMm, 0.05 * safeT);
  const kDin = 0.65 + 0.5 * Math.log10(safeR / safeT);
  const ansiK = kDin / 2.0;
  return Math.min(0.5, Math.max(0.1, ansiK));
}

export function resolveShopBendRule(
  materialGroup: string,
  thicknessMm: number,
  rules: ShopBendDeductionRule[] = DEFAULT_SHOP_BEND_RULES
): ShopBendDeductionRule {
  const safeT = Math.max(thicknessMm, 0.1);
  const groupRules = rules
    .filter((r) => r.materialGroup.toLowerCase() === materialGroup.toLowerCase())
    .sort((a, b) => a.thicknessMm - b.thicknessMm);

  const pool = groupRules.length > 0 ? groupRules : DEFAULT_SHOP_BEND_RULES.filter((r) => r.materialGroup === 'Mild Steel');

  for (const r of pool) {
    if (Math.abs(r.thicknessMm - safeT) < 1e-3) {
      return r;
    }
  }

  if (safeT <= pool[0].thicknessMm) {
    const scale = safeT / pool[0].thicknessMm;
    return {
      materialGroup,
      thicknessMm: safeT,
      vDieWidthMm: Math.round(pool[0].vDieWidthMm * scale * 10) / 10,
      bendDeduction90Mm: Math.round(pool[0].bendDeduction90Mm * scale * 100) / 100,
    };
  }

  const last = pool[pool.length - 1];
  if (safeT >= last.thicknessMm) {
    const scale = safeT / last.thicknessMm;
    return {
      materialGroup,
      thicknessMm: safeT,
      vDieWidthMm: Math.round(last.vDieWidthMm * scale * 10) / 10,
      bendDeduction90Mm: Math.round(last.bendDeduction90Mm * scale * 100) / 100,
    };
  }

  // Linear interpolation between bracketing thicknesses
  for (let i = 0; i < pool.length - 1; i++) {
    const lo = pool[i];
    const hi = pool[i + 1];
    if (safeT >= lo.thicknessMm && safeT <= hi.thicknessMm) {
      const ratio = (safeT - lo.thicknessMm) / (hi.thicknessMm - lo.thicknessMm);
      return {
        materialGroup,
        thicknessMm: safeT,
        vDieWidthMm: lo.vDieWidthMm + ratio * (hi.vDieWidthMm - lo.vDieWidthMm),
        bendDeduction90Mm: lo.bendDeduction90Mm + ratio * (hi.bendDeduction90Mm - lo.bendDeduction90Mm),
      };
    }
  }

  return {
    materialGroup,
    thicknessMm: safeT,
    vDieWidthMm: safeT * 8,
    bendDeduction90Mm: safeT * 1.7,
  };
}

export interface AngleScaledCompensationResult {
  vDieWidthMm: number;
  actualInnerRadiusMm: number;
  neutralRadiusShopMm: number;
  bendAllowanceShopMm: number;
  trimSetbackPerSideMm: number;
  effectiveKFactor: number;
}

export function computeAngleScaledBendAllowance(params: {
  angleDeg: number;
  thicknessMm: number;
  cadInnerRadiusMm: number;
  materialGroup: string;
  mode: BendCompensationMode;
  defaultKFactor: number;
  shopRules?: ShopBendDeductionRule[];
}): AngleScaledCompensationResult {
  const safeT = Math.max(params.thicknessMm, 0.1);
  const clampedAngleDeg = Math.min(179.0, Math.max(0.5, Math.abs(params.angleDeg)));
  const thetaRad = (clampedAngleDeg * Math.PI) / 180;
  const rule = resolveShopBendRule(params.materialGroup, safeT, params.shopRules);
  const vDieWidthMm = rule.vDieWidthMm;
  const airRadius = getAirBendRadiusRatio(params.materialGroup) * vDieWidthMm;

  let actualInnerRadiusMm = airRadius;
  let neutralRadiusShopMm: number;

  if (params.mode === 'shop_bend_deduction') {
    const rawRn = (2 / Math.PI) * (2 * (actualInnerRadiusMm + safeT) - rule.bendDeduction90Mm);
    neutralRadiusShopMm = Math.max(0.1 * safeT, rawRn);
  } else if (params.mode === 'din_6935') {
    actualInnerRadiusMm = params.cadInnerRadiusMm > 1e-3 ? params.cadInnerRadiusMm : airRadius;
    const kDin = computeDin6935KFactor(actualInnerRadiusMm, safeT);
    neutralRadiusShopMm = actualInnerRadiusMm + kDin * safeT;
  } else {
    actualInnerRadiusMm = params.cadInnerRadiusMm > 1e-3 ? params.cadInnerRadiusMm : airRadius;
    const safeK = Math.min(0.5, Math.max(0.1, params.defaultKFactor || 0.38));
    neutralRadiusShopMm = actualInnerRadiusMm + safeK * safeT;
  }

  const bendAllowanceShopMm = thetaRad * neutralRadiusShopMm;
  const trimSetbackPerSideMm = (actualInnerRadiusMm - Math.max(0, params.cadInnerRadiusMm)) * Math.tan(thetaRad / 2);
  const effectiveKFactor = Math.min(0.5, Math.max(0.05, (neutralRadiusShopMm - actualInnerRadiusMm) / safeT));

  return {
    vDieWidthMm,
    actualInnerRadiusMm,
    neutralRadiusShopMm,
    bendAllowanceShopMm,
    trimSetbackPerSideMm,
    effectiveKFactor,
  };
}
```

Create `packages/core/src/services/bendingPricingService.ts`:

```ts
import type { BendLineGroupMeta } from '../types/stepUnfold';

export interface Raw2DBendSegment {
  start: [number, number];
  end: [number, number];
  layer?: string;
}

export interface BendingPricingSettingsSlice {
  bending_enabled_auto?: boolean;
  bending_base_rate_per_stroke?: number;
  bending_thickness_factor_per_mm?: number;
  bending_long_span_threshold_mm?: number;
  bending_long_span_multiplier?: number;
  bending_heavy_part_threshold_kg?: number;
  bending_heavy_part_multiplier?: number;
  bending_min_charge_per_part_type?: number;
}

export function estimatePartWeightKg(
  areaMm2: number,
  thicknessMm: number,
  densityKgPerM3OrDm3: number = 7850
): number {
  if (areaMm2 <= 0 || thicknessMm <= 0) return 0;
  // MaterialStock.density in DB can be 7850 (kg/m³) or 7.85 (kg/dm³ / g/cm³)
  const densityKgPerM3 = densityKgPerM3OrDm3 > 100 ? densityKgPerM3OrDm3 : densityKgPerM3OrDm3 * 1000;
  const volumeM3 = (areaMm2 * thicknessMm) / 1_000_000_000;
  return Math.round(volumeM3 * densityKgPerM3 * 1000) / 1000;
}

export function estimateAirBendingTonnage(
  thicknessMm: number,
  activeLengthMm: number,
  vDieWidthMm: number,
  utsMpa: number = 420
): number {
  if (thicknessMm <= 0 || activeLengthMm <= 0 || vDieWidthMm <= 0) return 0;
  const tons = (1.42 * utsMpa * thicknessMm * thicknessMm * activeLengthMm) / (1000 * vDieWidthMm);
  return Math.round(tons * 100) / 100;
}

function parseBendDirectionFromLayer(layer?: string): 'UP' | 'DOWN' {
  const upper = (layer || '').toUpperCase();
  if (upper.includes('DOWN')) return 'DOWN';
  return 'UP';
}

/**
 * Groups collinear 2D bend segments (e.g. split across cutouts) into physical press-brake strokes.
 */
export function groupCollinearBendSegments(
  segments: Raw2DBendSegment[],
  angleToleranceDeg: number = 1.5,
  offsetToleranceMm: number = 1.0,
  maxSpanMm: number = 2500
): BendLineGroupMeta[] {
  const valid = segments.filter((s) => {
    const len = Math.hypot(s.end[0] - s.start[0], s.end[1] - s.start[1]);
    return len >= 2.0;
  });
  if (valid.length === 0) return [];

  const angleTolRad = (angleToleranceDeg * Math.PI) / 180;
  type Bucket = {
    dirVec: [number, number];
    normalVec: [number, number];
    signedOffset: number;
    direction: 'UP' | 'DOWN';
    items: { seg: Raw2DBendSegment; tMin: number; tMax: number; len: number }[];
  };

  const buckets: Bucket[] = [];

  for (const seg of valid) {
    const dx = seg.end[0] - seg.start[0];
    const dy = seg.end[1] - seg.start[1];
    const len = Math.hypot(dx, dy);
    // Canonicalize unit direction into [0, π) so opposite segment orientations match
    let ux = dx / len;
    let uy = dy / len;
    if (uy < -1e-6 || (Math.abs(uy) <= 1e-6 && ux < 0)) {
      ux = -ux;
      uy = -uy;
    }
    const nx = -uy;
    const ny = ux;
    const offset = seg.start[0] * nx + seg.start[1] * ny;
    const p1 = seg.start[0] * ux + seg.start[1] * uy;
    const p2 = seg.end[0] * ux + seg.end[1] * uy;
    const tMin = Math.min(p1, p2);
    const tMax = Math.max(p1, p2);
    const bendDir = parseBendDirectionFromLayer(seg.layer);

    let matched: Bucket | null = null;
    for (const b of buckets) {
      if (b.direction !== bendDir) continue;
      const dot = Math.abs(ux * b.dirVec[0] + uy * b.dirVec[1]);
      const angleDiff = Math.acos(Math.min(1, dot));
      if (angleDiff <= angleTolRad && Math.abs(offset - b.signedOffset) <= offsetToleranceMm) {
        const curMin = Math.min(tMin, ...b.items.map((it) => it.tMin));
        const curMax = Math.max(tMax, ...b.items.map((it) => it.tMax));
        if (curMax - curMin <= maxSpanMm) {
          matched = b;
          break;
        }
      }
    }

    if (matched) {
      matched.items.push({ seg, tMin, tMax, len });
    } else {
      buckets.push({
        dirVec: [ux, uy],
        normalVec: [nx, ny],
        signedOffset: offset,
        direction: bendDir,
        items: [{ seg, tMin, tMax, len }],
      });
    }
  }

  return buckets.map((b, idx) => {
    const minT = Math.min(...b.items.map((i) => i.tMin));
    const maxT = Math.max(...b.items.map((i) => i.tMax));
    const activeLengthMm = b.items.reduce((acc, i) => acc + i.len, 0);
    const spanLengthMm = Math.max(activeLengthMm, maxT - minT);

    return {
      groupId: `B${idx + 1}`,
      direction: b.direction,
      angleDeg: 90,
      cadInnerRadiusMm: 0,
      effectiveInnerRadiusMm: 0,
      activeLengthMm: Math.round(activeLengthMm * 100) / 100,
      spanLengthMm: Math.round(spanLengthMm * 100) / 100,
      strokesCount: 1,
      estimatedTonnage: 0,
      segments2D: b.items.map((i) => ({ start: i.seg.start, end: i.seg.end })),
    };
  });
}

export interface BendingCostResult {
  effectiveStrokes: number;
  unitBendingCost: number;
  totalBendingCost: number;
}

export function calculatePartBendingCost(params: {
  quantity: number;
  thicknessMm: number;
  partWeightKg: number;
  effectiveBendStrokes: number;
  manualBendStrokesOverride?: number;
  bendGroups?: BendLineGroupMeta[];
  maxBendSpanMm?: number;
  settings: BendingPricingSettingsSlice;
}): BendingCostResult {
  const enabled = params.settings.bending_enabled_auto !== false;
  const strokes =
    params.manualBendStrokesOverride !== undefined && params.manualBendStrokesOverride >= 0
      ? Math.round(params.manualBendStrokesOverride)
      : Math.max(0, Math.round(params.effectiveBendStrokes));

  if (!enabled || strokes <= 0 || params.quantity <= 0) {
    return { effectiveStrokes: strokes, unitBendingCost: 0, totalBendingCost: 0 };
  }

  const baseRate = params.settings.bending_base_rate_per_stroke ?? 3000;
  const thickAlpha = params.settings.bending_thickness_factor_per_mm ?? 0.25;
  const longSpanThreshold = params.settings.bending_long_span_threshold_mm ?? 1200;
  const longSpanMult = params.settings.bending_long_span_multiplier ?? 1.5;
  const heavyThreshold = params.settings.bending_heavy_part_threshold_kg ?? 20;
  const heavyMult = params.settings.bending_heavy_part_multiplier ?? 1.8;
  const minCharge = params.settings.bending_min_charge_per_part_type ?? 0;

  const kThick = 1 + Math.max(0, params.thicknessMm - 2.0) * thickAlpha;
  const kHeavy = params.partWeightKg > heavyThreshold ? heavyMult : 1.0;

  const resolveSpanMult = (spanMm: number): number => {
    if (spanMm > longSpanThreshold * 2) return Math.max(longSpanMult * 1.45, 2.2);
    if (spanMm > longSpanThreshold) return longSpanMult;
    return 1.0;
  };

  let unitCost = 0;
  if (
    params.manualBendStrokesOverride === undefined &&
    params.bendGroups &&
    params.bendGroups.length > 0
  ) {
    for (const g of params.bendGroups) {
      const kSpan = resolveSpanMult(g.spanLengthMm);
      unitCost += g.strokesCount * baseRate * kThick * kSpan * kHeavy;
    }
  } else {
    const kSpan = resolveSpanMult(params.maxBendSpanMm ?? 0);
    unitCost = strokes * baseRate * kThick * kSpan * kHeavy;
  }

  const rawTotal = Math.max(minCharge, unitCost * params.quantity);
  const finalUnit = rawTotal / params.quantity;

  return {
    effectiveStrokes: strokes,
    unitBendingCost: Math.round(finalUnit * 100) / 100,
    totalBendingCost: Math.round(rawTotal * 100) / 100,
  };
}
```

Create barrel `smart-cut-quote/src/services/bendingPricingService.ts`:

```ts
export * from '@smart-cut/core/services/bendCompensationService';
export * from '@smart-cut/core/services/bendingPricingService';
```

- [x] **Step 5: Run Vitest to verify Task 2 passes**

Run: `npx --prefix "c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\smart-cut-quote" vitest run src/__tests__/milestone1BendingPricingAndCompensation.test.ts`
Expected: PASS (`4/4` tests passing).

---

## Task 3: Persist Dual Bend-Compensation & Bending Pricing Settings in SQLite (`settingsRepository.ts`)

**Files:**
- Modify: `packages/core/src/database/types.ts:20-56`
- Modify: `packages/core/src/database/settingsRepository.ts:35-215`
- Modify: `smart-cut-quote/src/__tests__/milestone1BendingPricingAndCompensation.test.ts`

- [x] **Step 1: Add failing test for `getAppSettings` / `updateAppSettings` bending settings round-trip**

Append to `smart-cut-quote/src/__tests__/milestone1BendingPricingAndCompensation.test.ts`:

```ts
import { vi } from 'vitest';
import * as dbConn from '@smart-cut/core/database/connection';
import { getAppSettings, updateAppSettings } from '@smart-cut/core/database/settingsRepository';

describe('Milestone 1 — SQLite Settings Persistence for Bending & Compensation', () => {
  it('persists and reloads bend_compensation_mode, shop_bend_deduction_rules, and bending pricing rates', async () => {
    const store = new Map<string, string>();
    const querySpy = vi.spyOn(dbConn, 'query').mockImplementation(async () => {
      return Array.from(store.entries()).map(([key, value]) => ({ key, value })) as any;
    });
    const execSpy = vi.spyOn(dbConn, 'execute').mockImplementation(async (_sql: string, params?: any[]) => {
      if (params && params.length >= 2) {
        store.set(String(params[0]), String(params[1]));
      }
      return { rowsAffected: 1 } as any;
    });

    try {
      const defaults = await getAppSettings();
      expect(defaults.bend_compensation_mode).toBe('shop_bend_deduction');
      expect(defaults.bending_base_rate_per_stroke).toBe(3000);
      expect(defaults.shop_bend_deduction_rules?.length).toBeGreaterThanOrEqual(18);

      await updateAppSettings({
        bend_compensation_mode: 'k_factor',
        default_k_factor: 0.42,
        bending_base_rate_per_stroke: 4500,
        shop_bend_deduction_rules: [
          { materialGroup: 'Stainless Steel', thicknessMm: 2.0, vDieWidthMm: 16, bendDeduction90Mm: 3.7 },
        ],
      });

      const reloaded = await getAppSettings();
      expect(reloaded.bend_compensation_mode).toBe('k_factor');
      expect(reloaded.default_k_factor).toBeCloseTo(0.42, 3);
      expect(reloaded.bending_base_rate_per_stroke).toBe(4500);
      expect(reloaded.shop_bend_deduction_rules?.[0]?.bendDeduction90Mm).toBeCloseTo(3.7, 3);
    } finally {
      querySpy.mockRestore();
      execSpy.mockRestore();
    }
  });
});
```

- [x] **Step 2: Run Vitest to verify it fails**

Run: `npx --prefix "c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\smart-cut-quote" vitest run src/__tests__/milestone1BendingPricingAndCompensation.test.ts`
Expected: FAIL (missing properties on `AppSettings`).

- [x] **Step 3: Extend `AppSettings` in `packages/core/src/database/types.ts` and `settingsRepository.ts`**

In `packages/core/src/database/types.ts`, import `BendCompensationMode` and `ShopBendDeductionRule` from `../types/stepUnfold` and add to `AppSettings`:

```ts
  // Sheet Metal Unfolding & Smart Bending Pricing (Milestone 1)
  bend_compensation_mode?: BendCompensationMode;
  default_k_factor?: number;
  shop_bend_deduction_rules?: ShopBendDeductionRule[];
  bending_enabled_auto?: boolean;
  bending_base_rate_per_stroke?: number;
  bending_thickness_factor_per_mm?: number;
  bending_long_span_threshold_mm?: number;
  bending_long_span_multiplier?: number;
  bending_heavy_part_threshold_kg?: number;
  bending_heavy_part_multiplier?: number;
  bending_min_charge_per_part_type?: number;
```

In `packages/core/src/database/settingsRepository.ts`, parse these keys with safe fallbacks (`DEFAULT_SHOP_BEND_RULES`, `'shop_bend_deduction'`, `0.38`, `true`, `3000`, `0.25`, `1200`, `1.5`, `20`, `1.8`, `0`) inside `getAppSettings()` and serialize them inside `updateAppSettings()`.

- [x] **Step 4: Run Vitest to verify Task 3 passes**

Run: `npx --prefix "c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\smart-cut-quote" vitest run src/__tests__/milestone1BendingPricingAndCompensation.test.ts`
Expected: PASS.

---

## Task 4: Auto-Extract 2D `BEND` Layers in `dxfPartSplitterService.ts` & Wire `pricingServiceV2.ts` / `editCostService.ts`

**Files:**
- Modify: `packages/core/src/services/dxfPartSplitterService.ts:410-675`
- Modify: `packages/core/src/services/pricingServiceV2.ts:400-480`
- Modify: `packages/core/src/services/editCostService.ts:69-85`
- Modify: `smart-cut-quote/src/__tests__/milestone1BendingPricingAndCompensation.test.ts`

- [x] **Step 1: Write failing test for 2D DXF with `BEND_UP` / `BEND_DOWN` layers**

Append to `smart-cut-quote/src/__tests__/milestone1BendingPricingAndCompensation.test.ts`:

```ts
import * as corePlatform from '@smart-cut/core/platform';
import { processAndSplitDxfFiles } from '@smart-cut/core/services/dxfPartSplitterService';

const SAMPLE_2D_BEND_DXF = [
  '0', 'SECTION', '2', 'ENTITIES',
  // Closed 200x100 outer contour on Layer 0 (perimeter = 600mm)
  '0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1',
  '10', '0', '20', '0',
  '10', '200', '20', '0',
  '10', '200', '20', '100',
  '10', '0', '20', '100',
  // Continuous bend line 1 on BEND_UP (length = 100mm) — MUST NOT add to cutLength!
  '0', 'LINE', '8', 'BEND_UP', '6', 'CONTINUOUS',
  '10', '40', '20', '0', '11', '40', '21', '100',
  // Dashed bend line 2 on BEND_DOWN (length = 100mm)
  '0', 'LINE', '8', 'BEND_DOWN', '6', 'DASHDOT',
  '10', '160', '20', '0', '11', '160', '21', '100',
  '0', 'ENDSEC', '0', 'EOF',
].join('\n');

describe('Milestone 1 — 2D DXF Bend Layer Extraction & CutLength Isolation', () => {
  it('excludes BEND_UP/BEND_DOWN lines from laser cutLength while extracting 2 bend strokes', async () => {
    const fsSpy = vi.spyOn(corePlatform, 'getFileService').mockReturnValue({
      readTextFile: async () => SAMPLE_2D_BEND_DXF,
    } as any);

    try {
      const { files } = await processAndSplitDxfFiles(['vfs://test/u_channel_200x100.dxf']);
      expect(files.length).toBe(1);
      const part = files[0];
      expect(part.metadata?.cutLength).toBeCloseTo(600, 1);
      expect(part.metadata?.pierceCount).toBe(1);
      expect(part.sheetMetalMeta?.effectiveBendStrokes).toBe(2);
      expect(part.sheetMetalMeta?.maxBendSpanMm).toBeCloseTo(100, 1);
    } finally {
      fsSpy.mockRestore();
    }
  });
});
```

- [x] **Step 2: Run Vitest to confirm failure**

Run: `npx --prefix "c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\smart-cut-quote" vitest run src/__tests__/milestone1BendingPricingAndCompensation.test.ts`
Expected: FAIL (`cutLength` includes continuous `BEND_UP` lines and `sheetMetalMeta` is `undefined`).

- [x] **Step 3: Separate non-cutting layers before `buildContours` and populate `sheetMetalMeta` + `pricingServiceV2`**

In `packages/core/src/services/dxfPartSplitterService.ts`:
1. Partition `typeFilteredEntities` into:
   - `bendLayerEntities` (`entity.layer` matching `/bend/i` excluding `BEND_NOTE`),
   - `nonCuttingMarkEntities` (`COUNTERSINK_MARK`, `FORMING_MARK`, `BEND_NOTE`),
   - `cuttingCandidateEntities` (everything else, then passed to `filterOutAnnotationLineTypes`).
2. For each detected part in `analyzeDxfForParts`, collect `bendLayerEntities` whose midpoint lies inside (or within `1.0 mm` of) `part.boundingBox`, run `groupCollinearBendSegments(...)`, and attach `sheetMetalMeta` (`sourceFormat: 'dxf_2d'`, `effectiveBendStrokes`, `bendGroups`, `maxBendSpanMm`) in `createDxfFilesFromParts`.
3. In `packages/core/src/services/pricingServiceV2.ts` (`calculatePartCost`), accept optional `sheetMetalMeta` / `manualBendStrokesOverride` and add `bendingCost` cleanly to `PartCost` without mixing `pierceCount` into bending.
4. In `packages/core/src/services/editCostService.ts` (`buildEditCostState`), include bend stroke summary in the fabrication line label when `(file.sheetMetalMeta?.manualBendStrokesOverride ?? file.sheetMetalMeta?.effectiveBendStrokes ?? 0) > 0` (e.g., `${file.name} (x${file.quantity}) - Gia công + ${strokes} chấn`).

- [x] **Step 4: Run Vitest to confirm Task 4 passes**

Run: `npx --prefix "c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\smart-cut-quote" vitest run src/__tests__/milestone1BendingPricingAndCompensation.test.ts`
Expected: PASS.

---

## Task 5: Build `<BendingConfigSection />` in `PricingTab.tsx` & Interactive Bend Strokes in `PartLibrary.tsx`

**Files:**
- Create: `smart-cut-quote/src/components/Settings/BendingConfigSection.tsx`
- Modify: `smart-cut-quote/src/components/Settings/PricingTab.tsx`
- Modify: `smart-cut-quote/src/pages/PartLibrary.tsx`
- Modify: `smart-cut-quote/src/components/PartLibrary/MobilePartLibraryView.tsx`

- [x] **Step 1: Create `BendingConfigSection.tsx` and mount in `PricingTab.tsx`**

Implement `BendingConfigSection.tsx` with:
- Toggle `Tự động tính công chấn khi có đường chấn` (`bending_enabled_auto`).
- Compact responsive inputs (`inputMode="decimal"`, `0px` horizontal overflow at `360px`!) for `Đơn giá cơ sở (VNĐ/nhát)`, `% cộng thêm mỗi mm dày > 2mm`, `Ngưỡng chấn dài (mm)` + `Hệ số chấn dài`, `Ngưỡng phôi nặng 2 thợ (kg)` + `Hệ số 2 thợ`.
- Radio selector for **Chế độ bù giãn tôn (`Bend Compensation`)**:
  - `Bảng trừ tôn xưởng VN (Độ dày + Cối V -> Số mm trừ ở 90°)` (collapsible editable table preloaded with `DEFAULT_SHOP_BEND_RULES` + button `Khôi phục mặc định xưởng VN`).
  - `Hệ số K-Factor cố định` (`default_k_factor`).
  - `Tự động chuẩn DIN 6935`.

- [x] **Step 2: Wire `bendingCost` & editable `Số chấn` (`manualBendStrokesOverride`) in `PartLibrary.tsx` & `MobilePartLibraryView.tsx`**

In `PartLibrary.tsx`:
1. In `handleRunNestingAndCalculateCost` (lines 421–489):
   - Compute `partWeightKg = estimatePartWeightKg(file.metadata?.area || 0, material.thickness, material.density)`.
   - Compute `bendRes = calculatePartBendingCost({ quantity: file.quantity, thicknessMm: material.thickness, partWeightKg, effectiveBendStrokes: file.sheetMetalMeta?.effectiveBendStrokes || 0, manualBendStrokesOverride: file.sheetMetalMeta?.manualBendStrokesOverride, bendGroups: file.sheetMetalMeta?.bendGroups, maxBendSpanMm: file.sheetMetalMeta?.maxBendSpanMm, settings })`.
   - Add `bendRes.totalBendingCost` to `fabricationSubtotal` and save `bendingCost: bendRes.totalBendingCost` on `updateFile(file.id, ...)`.
2. Add a compact `Chấn` (`Bends`) column (`width: 78`) in the DataGrid using a draft-safe numeric input (matching `QuantityDraftInput` pattern on lines 105–154) allowing the user to type `0..999` strokes per part (`updateFile(file.id, { sheetMetalMeta: { ...(file.sheetMetalMeta || default2DMeta), manualBendStrokesOverride: nextVal } })`), and display a compact `Chấn: N` badge on `MobilePartLibraryView.tsx` when `N > 0`.
3. **Anti-DOM-Leak check:** Never render `file.bendingCost` into the DOM when `guestRestricted` (`useWebGuestMode() !== 'none'`) is true!

- [x] **Step 3: Run TypeScript typecheck, full Vitest suite, and Desktop/Web build check**

Run:
1. `npx --prefix "c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\smart-cut-quote" tsc --noEmit`
2. `npx --prefix "c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\smart-cut-quote" vitest run`
3. `npm --prefix "c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\smart-cut-quote" run build:no-obfuscate`

Expected: `0` TypeScript errors, `100%` Vitest tests passing (including `webMobileResponsive.test.tsx` and `webGuestModeFlow.test.tsx`), clean Vite build `exit 0`.

---

## Master Program Roadmap (Handoff to Subsequent Milestones)

Once Milestone 1 passes all gates above, proceed sequentially through Separate Dedicated Plans referencing [`docs/spec-step-sheet-metal-unfolding.md`](./spec-step-sheet-metal-unfolding.md):
1. **Milestone 1 (This Plan):** Core Geometry Fixes, Dual Bend-Compensation Rules & Smart Bending Pricing.
2. **Milestone 2 (`docs/plan-step-milestone2-cpp-occt-shsp-engine.md`):** C++20 `OCCT 7.8` + `Clipper2` 9-Stage `SHSP` Engine (`smartcut-step-unfold.exe` Sidecar + `smart_cut_step_wasm.wasm` Worker) & 156-STEP Benchmark Suite *(Recommended to execute with `/boost` enabled)*.
3. **Milestone 3 (`docs/plan-step-milestone3-inspector-ui-and-quota.md`):** `StepAssemblyInspectorModal.tsx` (`Three.js` 3D ↔ 2D Split-View, BOM Tree) + Guest Export Lock & Trial `3 STEP/day` Quota Gate.
4. **Milestone 4 (`docs/plan-step-milestone4-cypcut-dxf-and-pdf-cards.md`):** Multi-Layer CypCut `.DXF` ZIP Exporter & 3D/2D `Bending Instruction Cards` inside Workshop Job-Sheet PDF.

> **Ready-to-Use `/boost` Prompts:** Xem trọn bộ 4 câu lệnh `/boost` đã tối ưu sẵn cho từng Milestone (1 → 4) tại **Mục 7** của [`docs/spec-step-sheet-metal-unfolding.md`](./spec-step-sheet-metal-unfolding.md#7-bộ-prompt-tối-ưu-để-chạy-boost-cho-từng-milestone-copy-paste-playbook).
