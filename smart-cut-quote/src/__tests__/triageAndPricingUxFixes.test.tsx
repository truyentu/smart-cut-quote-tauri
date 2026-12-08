import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { analyzeDxfContentForParts } from '@smart-cut/core/services/dxfPartSplitterService';
import type { MaterialStock } from '@smart-cut/core/database/types';
import { evaluateSmartAutoRouting } from '../services/dxfSmartTriageService';
import { describeCadMaterialWarning } from '../components/DxfInspector/triageMaterialHelpers';
import DwgDxfInspectorModal from '../components/DxfInspector/DwgDxfInspectorModal';
import PartConfigurationPanel from '../components/SplitPreview/PartConfigurationPanel';
import PartLibrary from '../pages/PartLibrary';
import { useI18n } from '../i18n';
import { useQuoteStore } from '../stores/quoteStore';
import { setResponsiveWidthOverrideForTests } from '../hooks/useResponsiveLayout';
import { setWebGuestLicenseState } from '../services/webGuestMode';

const dbMocks = vi.hoisted(() => ({
  materials: [] as MaterialStock[],
}));

vi.mock('../services/database', () => ({
  getAllMaterials: vi.fn(() => Promise.resolve(dbMocks.materials)),
  getAllMachines: vi.fn().mockResolvedValue([]),
  getAllOperations: vi.fn().mockResolvedValue([]),
  getAppSettings: vi.fn().mockResolvedValue({
    currency_code: 'VND',
    currency_symbol: 'VNĐ',
    cutting_pricing_mode: 'length_x_thickness',
    default_cut_rate_per_m_mm: 3000,
    cut_rates_by_material_group: { 'Mild Steel': 3000 },
    default_pierce_cost: 0,
    free_pierces: 5,
    small_hole_threshold: 0,
    free_small_holes: 0,
    small_hole_surcharge: 0,
    hole_fee_combination_mode: 'max_only',
    default_hourly_rate: 300000,
    default_price_markup: 0,
    default_material_markup: 0,
    default_tax_rate: 10,
    show_fabrication_in_quote: true,
    bending_enabled_auto: true,
    material_selection_mode: 'auto_collapse',
  }),
  getNestingSettings: vi.fn().mockResolvedValue({
    stripHeight: 1500,
    partSpacing: 5,
    timeLimit: 10,
  }),
}));

vi.mock('../services/pricingServiceV2', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/pricingServiceV2')>();
  return {
    ...actual,
    getSettings: vi.fn().mockResolvedValue({
      material_selection_mode: 'auto_collapse',
    }),
  };
});

vi.mock('../services/database/settingsRepository', () => ({
  getVolumeDiscountTiers: vi.fn().mockResolvedValue([]),
}));

vi.mock('../services/duplicateDetectionService', () => ({
  findDuplicatePartsBatch: vi.fn().mockResolvedValue(new Map()),
}));

vi.mock('../components/mini-cad/NewPartButton', () => ({
  default: () => <button type="button">New Part</button>,
}));

vi.mock('../features/photo-to-cad/components/PhotoToCadButton', () => ({
  default: () => <button type="button">From Photo</button>,
}));

vi.mock('../components/mini-cad/EditInCadButton', () => ({
  default: () => <button type="button">MiniCAD</button>,
  queueAndNavigateToMiniCad: vi.fn(),
}));

const A36_ONLY_STOCK: MaterialStock[] = [
  {
    id: 'ms_a36_1',
    name: 'Mild Steel',
    grade: 'A36',
    thickness: 1,
    sheet_width: 1500,
    sheet_max_length: 6000,
    price_per_kg: 17000,
    density: 7850,
    quantity_in_stock: 50,
    min_quantity: 5,
    cutting_speed: 6000,
    pierce_time: 0.3,
    pierce_cost: 200,
    cut_price_per_meter: 4000,
    is_active: 1,
  },
  {
    id: 'ms_a36_3',
    name: 'Mild Steel',
    grade: 'A36',
    thickness: 3,
    sheet_width: 1500,
    sheet_max_length: 6000,
    price_per_kg: 16000,
    density: 7850,
    quantity_in_stock: 80,
    min_quantity: 10,
    cutting_speed: 3200,
    pierce_time: 0.5,
    pierce_cost: 400,
    cut_price_per_meter: 9000,
    is_active: 1,
  },
  {
    id: 'ms_a36_5',
    name: 'Mild Steel',
    grade: 'A36',
    thickness: 5,
    sheet_width: 1500,
    sheet_max_length: 6000,
    price_per_kg: 16000,
    density: 7850,
    quantity_in_stock: 40,
    min_quantity: 5,
    cutting_speed: 2000,
    pierce_time: 0.8,
    pierce_cost: 600,
    cut_price_per_meter: 15000,
    is_active: 1,
  },
];

function rectPoly(handle: string, x: number, y: number, w: number, h: number): string[] {
  return [
    '0', 'LWPOLYLINE', '5', handle, '8', '0', '90', '4', '70', '1',
    '10', String(x), '20', String(y),
    '10', String(x + w), '20', String(y),
    '10', String(x + w), '20', String(y + h),
    '10', String(x), '20', String(y + h),
  ];
}

describe('4 Workshop UX & Pricing Fixes (bug3mm, ko_bao_error, gan_trung, tinh_gia)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dbMocks.materials = [...A36_ONLY_STOCK];
    setResponsiveWidthOverrideForTests(1440);
    setWebGuestLicenseState({ state: 'Active' });
    useI18n.getState().setLanguage('vi');
    useQuoteStore.setState({
      files: [],
      nestingResult: null,
      batchedNestingResults: null,
      materialCostsByType: [],
      client: null,
    });
  });

  afterEach(() => {
    cleanup();
    setResponsiveWidthOverrideForTests(null);
  });

  it('Fix #1 & #2 (bug3mm + ko_bao_error): explains Aluminum 5052 vs A36 stock mismatch with 1-click 3mm quick-apply, flags unannotated Part 3, and guards submit', async () => {
    // Reproduces Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf:
    // Part 1: "Nhôm 5052 - t=3ly - SL 12 tấm" (group mismatch against A36 stock, but 3mm exists!)
    // Part 2: "CT3 dày 7.5mm - SL 3" (thickness 7.5mm not in stock)
    // Part 3: "Khoan 4xØ10, Taro M8 x 6 lỗ, Vát 2x45°, R5, C2, KT 120x100" (NO material/thickness at all!)
    const dxf = [
      '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
      '0', 'SECTION', '2', 'ENTITIES',
      ...rectPoly('P1', 0, 0, 200, 150),
      '0', 'TEXT', '5', 'T1', '8', '0', '10', '20', '20', '70', '30', '0', '40', '6', '1', 'Nhôm 5052 - t=3ly - SL 12 tấm',
      ...rectPoly('P2', 260, 0, 160, 120),
      '0', 'TEXT', '5', 'T2', '8', '0', '10', '280', '20', '50', '30', '0', '40', '6', '1', 'CT3 dày 7.5mm - SL 3',
      ...rectPoly('P3', 480, 0, 120, 100),
      '0', 'TEXT', '5', 'T3', '8', '0', '10', '495', '20', '45', '30', '0', '40', '5', '1', 'Khoan 4xØ10, Taro M8 x 6 lỗ, Vát 2x45°, R5, C2, KT 120x100',
      '0', 'ENDSEC', '0', 'EOF',
    ].join('\n');

    const analysis = await analyzeDxfContentForParts(dxf, 'Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf');
    const routing = evaluateSmartAutoRouting(analysis, A36_ONLY_STOCK, 'Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf');

    // Unit-check describeCadMaterialWarning on Part 1 ("Nhôm 5052 - t=3ly")
    const part1Ann = routing.annotations.find((a) => a.materialGroupHint === 'Aluminum');
    expect(part1Ann?.thicknessMm).toBe(3);
    const mismatchInfo = describeCadMaterialWarning({
      annotation: part1Ann,
      selectedMaterial: undefined,
      materials: A36_ONLY_STOCK,
      language: 'vi',
    });
    expect(mismatchInfo?.kind).toBe('mismatch');
    expect(mismatchInfo?.message).toContain('Nhôm 5052');
    expect(mismatchInfo?.message).toContain('3 mm');
    expect(mismatchInfo?.quickApplyFallback).toEqual(
      expect.objectContaining({
        group: 'Mild Steel',
        grade: 'A36',
        thickness: 3,
      }),
    );

    const onConfirm = vi.fn();
    render(
      <DwgDxfInspectorModal
        open={true}
        queueItem={{
          id: 'q-bug3mm',
          dxfPath: 'vfs://Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf',
          displayName: 'Ban_Ve_Bay_Ghi_Chu_Gia_Cong.dxf',
          analysis,
          initialRouting: routing,
        }}
        initialMaterials={A36_ONLY_STOCK}
        onClose={vi.fn()}
        onConfirm={onConfirm}
      />,
    );

    await waitFor(() => {
      expect(screen.getAllByTestId(/^triage-part-row-/).length).toBe(3);
    });

    // Part 3 (unannotated) MUST show the "Thiếu độ dày / VL" warning chip on the left list!
    const missingChips = screen.getAllByTestId(/^triage-missing-mat-chip-/);
    expect(missingChips.length).toBe(1);
    expect(missingChips[0]).toHaveTextContent('Thiếu độ dày / VL');

    // Click Part 1 row -> verify mismatch detail + 1-click "Dùng nhanh: Thép thường A36 · 3 mm" button
    const rows = screen.getAllByTestId(/^triage-part-row-/);
    const part1Row = rows.find((r) => r.textContent?.includes('SL: 12'))!;
    fireEvent.click(part1Row);

    const mismatchCard = await screen.findByTestId('triage-mismatch-material-warning');
    expect(mismatchCard).toHaveTextContent('Nhôm 5052');
    expect(mismatchCard).toHaveTextContent('3 mm');

    const quickApplyBtn = screen.getByTestId('triage-quick-apply-thickness-btn');
    expect(quickApplyBtn).toHaveTextContent('3 mm');
    fireEvent.click(quickApplyBtn);

    await waitFor(() => {
      expect(part1Row).toHaveTextContent('A36 • 3mm');
    });

    // Click Push to Quote while Part 2 & Part 3 still lack thickness -> MUST NOT silently push!
    fireEvent.click(screen.getByTestId('triage-push-to-quote-btn'));
    expect(onConfirm).not.toHaveBeenCalled();

    // Soft-guard banner must appear and allow explicit override ("Vẫn đưa vào")
    const guard = await screen.findByTestId('triage-missing-material-guard');
    expect(guard).toHaveTextContent('Còn 2 chi tiết chưa chọn độ dày');

    fireEvent.click(screen.getByTestId('triage-force-push-btn'));
    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledTimes(1);
    });
  });

  it('Fix #3 (gan_trung): auto-saves in PartConfigurationPanel without Apply click and hides redundant bulk bar in PartLibrary when all materials are assigned', async () => {
    // 3a. PartConfigurationPanel with autoSave=true shows Auto-saved chip instead of Apply to Part button
    render(
      <PartConfigurationPanel
        materials={[
          { id: 'ms_a36_3', group: 'Mild Steel', grade: 'A36', thickness: 3, thicknessDisplay: '3mm' },
        ]}
        selectedMaterial={{ group: 'Mild Steel', grade: 'A36', thickness: 3 }}
        onMaterialChange={vi.fn()}
        quantity={12}
        onQuantityChange={vi.fn()}
        onApply={vi.fn()}
        autoSave={true}
      />,
    );
    expect(screen.getByTestId('part-config-autosaved-chip')).toHaveTextContent('Đã tự lưu');
    expect(screen.queryByRole('button', { name: /Áp dụng cho part/i })).toBeNull();
    cleanup();

    // 3b. PartLibrary when ALL selected parts already have material -> hides bulk bar, shows green ready bar + toggle
    useQuoteStore.setState({
      files: [
        {
          id: 'p1',
          name: 'Part1.dxf',
          path: '/Part1.dxf',
          size: 500,
          quantity: 12,
          selected: true,
          status: 'ok',
          materialGroup: 'Mild Steel',
          materialGrade: 'A36',
          materialThickness: 3,
          metadata: { cutLength: 825, pierceCount: 5, area: 30000, dimensions: { width: 200, height: 150 } },
        },
        {
          id: 'p2',
          name: 'Part2.dxf',
          path: '/Part2.dxf',
          size: 500,
          quantity: 3,
          selected: true,
          status: 'ok',
          materialGroup: 'Mild Steel',
          materialGrade: 'A36',
          materialThickness: 5,
          metadata: { cutLength: 654, pierceCount: 2, area: 19200, dimensions: { width: 160, height: 120 } },
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/library']}>
        <PartLibrary />
      </MemoryRouter>,
    );

    const readyBar = await screen.findByTestId('partlibrary-all-materials-ready-bar');
    expect(readyBar).toHaveTextContent('Đã đủ vật liệu & độ dày cho 2/2 chi tiết');
    expect(screen.queryByTestId('partlibrary-bulk-material-bar')).toBeNull();

    // Clicking "Đổi vật liệu hàng loạt" reveals the bulk bar on demand
    fireEvent.click(screen.getByTestId('partlibrary-bulk-toggle-btn'));
    expect(await screen.findByTestId('partlibrary-bulk-material-bar')).toBeInTheDocument();
  });

  it('Fix #4 (tinh_gia): auto-computes live Fabrication Cost in PartLibrary, shows clear non-truncated headers & material nesting note, and unifies Step 2 -> Step 3 CTA', async () => {
    // Part 1: 825 mm cut length, Mild Steel A36 3mm -> 0.825m * (3mm * 3000) = 7,425 VND/pc; qty 12 => 89,100 VND total fab!
    useQuoteStore.setState({
      files: [
        {
          id: 'live-p1',
          name: 'Plate_3mm.dxf',
          path: '/Plate_3mm.dxf',
          size: 500,
          quantity: 12,
          selected: true,
          status: 'ok',
          materialGroup: 'Mild Steel',
          materialGrade: 'A36',
          materialThickness: 3,
          metadata: {
            cutLength: 825,
            pierceCount: 5,
            area: 30000,
            dimensions: { width: 200, height: 150 },
          },
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/library']}>
        <PartLibrary />
      </MemoryRouter>,
    );

    // Live fabrication cost MUST populate automatically without clicking any Calculate button!
    await waitFor(() => {
      const updated = useQuoteStore.getState().files[0];
      expect(updated.unitFabricationCost).toBeCloseTo(7425, 0);
      expect(updated.totalFabricationCost).toBeCloseTo(89100, 0);
    });

    // Clear column headers + footer material-after-nesting explanation + single unified CTA button
    expect(screen.getByText('Đơn giá gia công')).toBeInTheDocument();
    expect(screen.getByText('Thành tiền gia công')).toBeInTheDocument();
    expect(screen.getByTestId('partlibrary-material-pricing-note')).toHaveTextContent(
      'chỉ gồm phí gia công',
    );
    expect(screen.getByTestId('partlibrary-material-pricing-note')).toHaveTextContent(
      'Bước 3: Bố trí cắt (Nesting)',
    );

    // Unified single CTA button ("Xếp phôi & Tính vật tư"), NO duplicate "Xem bố trí cắt" button
    const calcBtn = screen.getByTestId('partlibrary-pc-calc-btn');
    expect(calcBtn).toHaveTextContent('Xếp phôi & Tính vật tư');
    expect(screen.queryByRole('button', { name: /Xem bố trí cắt/i })).toBeNull();
  });
});
