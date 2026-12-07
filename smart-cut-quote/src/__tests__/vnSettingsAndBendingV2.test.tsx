import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mui/x-data-grid/locales', () => ({ viVN: {}, enUS: {} }));

import { useI18n } from '../i18n';
import {
  resetPlatformForTests,
  setAppPlatformForTests,
  setPlatformModeForTests,
  setWebCloudSyncManagerForTests,
} from '../platform';
import { createWebPlatform } from '../platform/web/WebPlatform';
import { setResponsiveWidthOverrideForTests } from '../hooks/useResponsiveLayout';
import { getAllMaterials, getAllOperations, getAppSettings, updateAppSettings } from '../services/database';
import {
  calculatePartBendingCost,
  resolveBendingMaterialMultiplier,
} from '@smart-cut/core/services/bendingPricingService';
import {
  combinePiercingAndSmallHoleFees,
  filterDuplicateBendingOperations,
} from '@smart-cut/core/services/pricingServiceV2';
import {
  buildVn2026PricingPreset,
  DEFAULT_BENDING_MATERIAL_MULTIPLIERS,
  DEFAULT_BENDING_THICKNESS_TIERS,
} from '@smart-cut/core/services/vnWorkshopPresets';
import { computeQuoteSummary } from '../utils/summaryCalculations';
import { filterMaterialsForCadMatching } from '../services/dxfSmartTriageService';
import MaterialStockTab from '../components/Settings/MaterialStockTab';
import OperationsTab from '../components/Settings/OperationsTab';
import PricingTab from '../components/Settings/PricingTab';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const sqlWasmPath = path.resolve(testDir, '../../public/wasm/sql-wasm.wasm');

async function bootFreshWebDb() {
  resetPlatformForTests();
  setPlatformModeForTests('web');
  const platform = await createWebPlatform({
    disableIndexedDb: true,
    locateSqlWasm: () => sqlWasmPath,
    syncDebounceMs: 5000,
    skipAutoSessionInit: true,
  });
  setAppPlatformForTests(platform);
  return platform;
}

describe('VN 2026 Settings Redesign, Bending v2, Anti-Double-Charge & Single-Material Sync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useI18n.getState().setLanguage('vi');
    setResponsiveWidthOverrideForTests(1440);
  });

  afterEach(() => {
    cleanup();
    setResponsiveWidthOverrideForTests(null);
    setWebCloudSyncManagerForTests(null);
    resetPlatformForTests();
    setPlatformModeForTests(null);
    localStorage.clear();
  });

  it('computes Bending v2 across per_stroke_tier, per_meter_tier, material multipliers, and shared setup fee', () => {
    const tiers = DEFAULT_BENDING_THICKNESS_TIERS.map((t) => ({ ...t }));
    const mults = { ...DEFAULT_BENDING_MATERIAL_MULTIPLIERS };

    // Material alias resolution
    expect(resolveBendingMaterialMultiplier('Mild Steel', mults)).toBe(1.0);
    expect(resolveBendingMaterialMultiplier('Inox 304', mults)).toBe(1.4);
    expect(resolveBendingMaterialMultiplier('Nhôm 5052', mults)).toBe(1.15);

    // 1. per_stroke_tier: 5mm Inox 304 (tier 7,500 * 1.4 = 10,500/stroke), 2 strokes, setup 20,000
    // Qty = 1 => 20,000 + 21,000 = 41,000
    const singleInox5 = calculatePartBendingCost({
      quantity: 1,
      thicknessMm: 5,
      partWeightKg: 5,
      effectiveBendStrokes: 2,
      maxBendSpanMm: 800,
      materialGroup: 'Stainless Steel',
      settings: {
        bending_enabled_auto: true,
        bending_pricing_mode: 'per_stroke_tier',
        bending_thickness_tiers: tiers,
        bending_material_multipliers: mults,
        bending_setup_fee_per_part: 20000,
        bending_min_charge_per_part_type: 0,
      },
    });
    expect(singleInox5.totalBendingCost).toBe(41000);
    expect(singleInox5.unitBendingCost).toBe(41000);

    // Qty = 10 => setup fee 20,000 shared across 10 pcs => unit = 21,000 + 2,000 = 23,000
    const batchInox5 = calculatePartBendingCost({
      quantity: 10,
      thicknessMm: 5,
      partWeightKg: 5,
      effectiveBendStrokes: 2,
      maxBendSpanMm: 800,
      materialGroup: 'Stainless Steel',
      settings: {
        bending_enabled_auto: true,
        bending_pricing_mode: 'per_stroke_tier',
        bending_thickness_tiers: tiers,
        bending_material_multipliers: mults,
        bending_setup_fee_per_part: 20000,
        bending_min_charge_per_part_type: 0,
      },
    });
    expect(batchInox5.totalBendingCost).toBe(230000);
    expect(batchInox5.unitBendingCost).toBe(23000);

    // 2. per_meter_tier: 3mm Mild Steel (14,000/m, min 3,000/stroke)
    // Group B1: 1.5m * 14,000 = 21,000; Group B2: 2 short strokes 0.1m => max(3,000, 1,400) * 2 = 6,000
    const perMeterRes = calculatePartBendingCost({
      quantity: 2,
      thicknessMm: 3,
      partWeightKg: 4,
      effectiveBendStrokes: 3,
      materialGroup: 'Mild Steel',
      bendGroups: [
        {
          groupId: 'B1',
          direction: 'UP',
          angleDeg: 90,
          cadInnerRadiusMm: 2,
          effectiveInnerRadiusMm: 2,
          activeLengthMm: 1500,
          spanLengthMm: 1500,
          strokesCount: 1,
          estimatedTonnage: 15,
          segments2D: [],
        },
        {
          groupId: 'B2',
          direction: 'DOWN',
          angleDeg: 90,
          cadInnerRadiusMm: 2,
          effectiveInnerRadiusMm: 2,
          activeLengthMm: 100,
          spanLengthMm: 100,
          strokesCount: 2,
          estimatedTonnage: 2,
          segments2D: [],
        },
      ],
      settings: {
        bending_enabled_auto: true,
        bending_pricing_mode: 'per_meter_tier',
        bending_thickness_tiers: tiers,
        bending_material_multipliers: mults,
        bending_min_charge_per_stroke: 3000,
        bending_setup_fee_per_part: 0,
        bending_min_charge_per_part_type: 0,
      },
    });
    expect(perMeterRes.unitBendingCost).toBe(27000);
    expect(perMeterRes.totalBendingCost).toBe(54000);
  });

  it('prevents double-charging piercing + small-hole fees and legacy Bending operations, and applies quoteRoundingStep', () => {
    const maxOnly = combinePiercingAndSmallHoleFees(8000, 14000, 'max_only');
    expect(maxOnly.totalHoleCost).toBe(14000);
    expect(maxOnly.appliedPiercingCost).toBe(0);
    expect(maxOnly.appliedSmallHoleSurcharge).toBe(14000);

    const additive = combinePiercingAndSmallHoleFees(8000, 14000, 'additive');
    expect(additive.totalHoleCost).toBe(22000);

    expect(
      filterDuplicateBendingOperations(['Bending', 'Taro ren (M4–M10)', 'Chấn'], true)
    ).toEqual(['Taro ren (M4–M10)']);
    expect(
      filterDuplicateBendingOperations(['Bending', 'Taro ren (M4–M10)'], false)
    ).toEqual(['Bending', 'Taro ren (M4–M10)']);

    // Quote auto-rounding to 1,000 VND step
    const summary = computeQuoteSummary({
      files: [
        {
          id: 'f1',
          name: 'plate.dxf',
          path: 'p',
          size: 10,
          quantity: 1,
          operations: [],
          status: 'ok',
          selected: true,
          totalFabricationCost: 123450,
        },
      ],
      materialCostsByType: [],
      defaultMaterialMarkup: 0,
      summaryMaterialMarkup: 0,
      shipping: 0,
      taxRate: 8, // 123,450 * 1.08 = 133,326 => ceil to 1,000 => 134,000
      customerSuppliedMaterial: true,
      discountMode: 'none',
      discountValue: 0,
      quoteRoundingStep: 1000,
    });
    expect(summary.total).toBe(134000);
    expect(summary.roundingAdjustment).toBeCloseTo(674, 2);
  });

  it('runs Migration v8 cleanly with VN 2026 VND defaults and restricts CAD matching when strict fixed material is enabled', async () => {
    await bootFreshWebDb();

    const settings = await getAppSettings();
    expect(settings.currency_code).toBe('VND');
    expect(settings.currency_symbol).toBe('VNĐ');
    expect(settings.minimum_order_amount).toBe(200000);
    expect(settings.hole_fee_combination_mode).toBe('max_only');
    expect(settings.strict_fixed_material_cad_match).toBe(true);

    const mats = await getAllMaterials();
    const ms2 = mats.find((m) => m.id === 'ms_2.0');
    expect(ms2?.price_per_kg).toBe(16000);
    expect(ms2?.cut_price_per_meter).toBe(6000);
    const ss304_2 = mats.find((m) => m.id === 'ss304_2.0');
    expect(ss304_2?.price_per_kg).toBe(68000);

    const ops = await getAllOperations();
    expect(ops.some((o) => o.name === 'Bending' && Math.abs(o.cost - 2.5) < 0.01)).toBe(false);
    expect(ops.some((o) => o.name.includes('Taro ren'))).toBe(true);

    // Strict CAD matching excludes Stainless/Aluminum when shop is fixed to Mild Steel A36
    const scoped = filterMaterialsForCadMatching(mats, {
      material_selection_mode: 'fixed_default',
      default_material_group: 'Mild Steel',
      default_material_grade: 'A36',
      strict_fixed_material_cad_match: true,
    });
    expect(scoped.length).toBeGreaterThan(0);
    expect(scoped.every((m) => m.name === 'Mild Steel' && m.grade === 'A36')).toBe(true);
  });

  it('hides group tabs in MaterialStockTab when fixed_default is active and allows 1-click toggle', async () => {
    await bootFreshWebDb();
    await updateAppSettings({
      material_selection_mode: 'fixed_default',
      default_material_group: 'Mild Steel',
      default_material_grade: 'A36',
      strict_fixed_material_cad_match: true,
    });

    const { unmount } = render(<MaterialStockTab />);
    await waitFor(() => {
      expect(screen.getByTestId('material-fixed-scope-strip')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('material-group-tabs')).toBeNull();

    fireEvent.click(screen.getByTestId('material-toggle-show-all-btn'));
    expect(screen.getByTestId('material-group-tabs')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('material-collapse-fixed-btn'));
    expect(screen.getByTestId('material-fixed-scope-strip')).toBeInTheDocument();
    unmount();
  }, 15_000);

  it('renders clean OperationsTab in VND with redirect banner to Pricing and zero legacy $2.50', async () => {
    await bootFreshWebDb();
    const onNav = vi.fn();
    const { container, unmount } = render(<OperationsTab onNavigateToPricing={onNav} />);
    await waitFor(() => {
      expect(screen.getByTestId('operations-bending-redirect-banner')).toBeInTheDocument();
    });
    expect(container.textContent).not.toContain('$2.50');
    unmount();
  }, 15_000);

  it('renders redesigned PricingTab with sticky bar, live simulator, 0% markup reset, and persists Bending v2 settings', async () => {
    await bootFreshWebDb();
    await updateAppSettings({
      material_selection_mode: 'fixed_default',
      default_material_group: 'Mild Steel',
      default_material_grade: 'A36',
    });

    const { unmount } = render(<PricingTab />);
    await waitFor(() => {
      expect(screen.getByTestId('pricing-sticky-bar')).toBeInTheDocument();
      expect(screen.getByTestId('pricing-live-simulator')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('pricing-zero-markup-btn'));
    expect(screen.getByTestId('pricing-dirty-badge')).toBeInTheDocument();

    const setupInput = screen.getByTestId('bending-setup-fee-input') as HTMLInputElement;
    fireEvent.focus(setupInput);
    fireEvent.change(setupInput, { target: { value: '25000' } });
    fireEvent.blur(setupInput);

    fireEvent.click(screen.getByTestId('pricing-sticky-save-btn'));

    await waitFor(async () => {
      const saved = await getAppSettings();
      expect(saved.default_price_markup).toBe(0);
      expect(saved.bending_setup_fee_per_part).toBe(25000);
      expect(saved.bending_pricing_mode).toBe('per_stroke_tier');
    });
    unmount();

    const preset = buildVn2026PricingPreset();
    expect(preset.currency_code).toBe('VND');
    expect(preset.default_price_markup).toBe(0);
    expect(preset.hole_fee_combination_mode).toBe('max_only');
    expect(preset.quote_rounding_step).toBe(1000);
  }, 15_000);
});
