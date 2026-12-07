import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  runNestingWorkflowWithBatching: vi.fn(),
  generateDxfThumbnail: vi.fn().mockResolvedValue('data:image/png;base64,THUMB'),
}));

vi.mock('@mui/x-data-grid/locales', () => ({ viVN: {}, enUS: {} }));
vi.mock('../services/pdfService', () => ({
  generateAndSavePdf: vi.fn().mockResolvedValue(true),
  shareOrDownloadQuotePdf: vi.fn().mockResolvedValue({ method: 'download' }),
}));
vi.mock('../services/excelExportService', () => ({
  exportQuoteDetailToExcel: vi.fn().mockResolvedValue(true),
  exportBusinessReportToExcel: vi.fn().mockResolvedValue(true),
}));
vi.mock('../services/jobSheetPdfService', () => ({
  generateAndSaveJobSheetPdf: vi.fn().mockResolvedValue(true),
}));
vi.mock('../services/vietQrService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/vietQrService')>();
  return {
    ...actual,
    generateVietQrDataUrl: vi.fn().mockResolvedValue('data:image/png;base64,VIETQR'),
  };
});
vi.mock('../services/nestingService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/nestingService')>();
  return {
    ...actual,
    runNestingWorkflowWithBatching: mocks.runNestingWorkflowWithBatching,
  };
});
vi.mock('../services/thumbnailService', () => ({
  generateDxfThumbnail: mocks.generateDxfThumbnail,
}));
vi.mock('../components/Viewer/DxfThumbnail', () => ({
  default: () => <div data-testid="mock-dxf-thumb" />,
}));
vi.mock('../components/Viewer/PartThumbnail', () => ({
  default: () => <div data-testid="mock-part-thumb" />,
}));
vi.mock('../components/Viewer/DxfViewer', () => ({
  default: () => <div data-testid="mock-dxf-viewer" />,
}));

import { useI18n } from '../i18n';
import { useQuoteStore } from '../stores/quoteStore';
import {
  resetPlatformForTests,
  setAppPlatformForTests,
  setPlatformModeForTests,
  setWebCloudSyncManagerForTests,
} from '../platform';
import { createWebPlatform } from '../platform/web/WebPlatform';
import { saveStoredSaasSession, setSaasApiBaseUrlForTests } from '../platform/web/saasApiClient';
import {
  resetWebGuestModeForTests,
  setWebGuestLicenseState,
} from '../services/webGuestMode';
import { setResponsiveWidthOverrideForTests } from '../hooks/useResponsiveLayout';
import { getAppSettings } from '../services/database';
import PricingTab from '../components/Settings/PricingTab';
import PartLibrary from '../pages/PartLibrary';
import PreviewDialog from '../components/Dialogs/PreviewDialog';
import Summary from '../pages/Summary';
import type { DxfFile } from '../types/quote';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const sqlWasmPath = path.resolve(testDir, '../../public/wasm/sql-wasm.wasm');

async function bootInMemoryWebPlatform() {
  resetPlatformForTests();
  setPlatformModeForTests('web');
  const platform = await createWebPlatform({
    disableIndexedDb: true,
    locateSqlWasm: () => sqlWasmPath,
    syncDebounceMs: 5000,
    skipAutoSessionInit: true,
  });
  setAppPlatformForTests(platform);
  await platform.database.execute(
    `INSERT OR REPLACE INTO settings (key, value) VALUES
      ('currency_symbol', '₫'),
      ('currency_code', 'VND'),
      ('default_price_markup', '0'),
      ('free_pierces', '5')`
  );
  return platform;
}

function makeBentFile(overrides?: Partial<DxfFile>): DxfFile {
  return {
    id: 'bent-part-1',
    name: 'Mang_cap_U200.dxf',
    path: 'vfs://workspace/aaa/Mang_cap_U200.dxf',
    size: 1024,
    quantity: 4,
    selected: true,
    status: 'ok',
    operations: [],
    materialGroup: 'Mild Steel',
    materialGrade: 'A36',
    materialThickness: 2,
    machine: 'default_laser',
    metadata: {
      cutLength: 600,
      pierceCount: 1,
      area: 20000,
      dimensions: { width: 200, height: 100 },
    },
    sheetMetalMeta: {
      sourceFormat: 'dxf_2d',
      classification: 'folded_sheet',
      detectedThicknessMm: 2,
      netAreaMm2: 20000,
      partWeightKg: 0.314,
      chirality: 'symmetric',
      autoRippedSeamCount: 0,
      autoRippedLengthMm: 0,
      countersinkCount: 0,
      formingFeatureCount: 0,
      bendGroups: [],
      effectiveBendStrokes: 2,
      maxBendSpanMm: 100,
      maxRequiredTonnage: 2.5,
      lockMirrorInNesting: false,
      dfmWarnings: [],
    },
    ...overrides,
  };
}

describe('Milestone 1 — Bending UI, Live Stroke Override & Strict Guest Anti-DOM-Leak', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useI18n.getState().setLanguage('vi');
    useQuoteStore.getState().resetQuote();
    resetWebGuestModeForTests();
    saveStoredSaasSession(null);
    setSaasApiBaseUrlForTests('http://mock-saas.local');
    setResponsiveWidthOverrideForTests(1440);
  });

  afterEach(() => {
    cleanup();
    setResponsiveWidthOverrideForTests(null);
    setSaasApiBaseUrlForTests(null);
    setWebCloudSyncManagerForTests(null);
    resetPlatformForTests();
    setPlatformModeForTests(null);
    resetWebGuestModeForTests();
    saveStoredSaasSession(null);
    localStorage.clear();
  });

  it('renders BendingConfigSection in PricingTab (360px mobile & 1440px PC) and saves bending rates + compensation mode to SQLite', async () => {
    await bootInMemoryWebPlatform();
    setWebGuestLicenseState({ state: 'Active' });

    // 1. Mobile 360px: expanding shop bend deduction rules renders mobile cards (NOT wide <table>)
    setResponsiveWidthOverrideForTests(360);
    const { unmount: unmountMobile } = render(<PricingTab />);
    await waitFor(() => {
      expect(screen.getByTestId('bending-config-section')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('bending-toggle-shop-rules-btn'));
    expect(screen.getByTestId('bending-shop-rules-mobile')).toBeInTheDocument();
    unmountMobile();

    // 2. PC 1440px: edit base rate & switch mode to k_factor, click Save -> persists to SQLite
    setResponsiveWidthOverrideForTests(1440);
    render(<PricingTab />);
    await waitFor(() => {
      expect(screen.getByTestId('bending-base-rate-input')).toBeInTheDocument();
    });

    const baseRateInput = screen.getByTestId('bending-base-rate-input') as HTMLInputElement;
    fireEvent.change(baseRateInput, { target: { value: '4500' } });

    const kFactorRadio = screen.getByDisplayValue('k_factor');
    fireEvent.click(kFactorRadio);

    // Keystroke-by-keystroke decimal typing: clear -> '0' -> '0.' -> '0.41' must NOT hijack '0' to '0.1'
    const kInput = screen.getByTestId('bending-default-k-input') as HTMLInputElement;
    fireEvent.focus(kInput);
    fireEvent.change(kInput, { target: { value: '' } });
    expect(kInput.value).toBe('');
    fireEvent.change(kInput, { target: { value: '0' } });
    expect(kInput.value).toBe('0');
    fireEvent.change(kInput, { target: { value: '0.' } });
    expect(kInput.value).toBe('0.');
    fireEvent.change(kInput, { target: { value: '0.41' } });
    expect(kInput.value).toBe('0.41');
    fireEvent.blur(kInput);

    // Threshold typing: '1' -> '1500' must NOT hijack '1' to '100'
    const spanThresholdInput = screen.getByTestId(
      'bending-long-span-threshold-input'
    ) as HTMLInputElement;
    fireEvent.focus(spanThresholdInput);
    fireEvent.change(spanThresholdInput, { target: { value: '1' } });
    expect(spanThresholdInput.value).toBe('1');
    fireEvent.change(spanThresholdInput, { target: { value: '1500' } });
    fireEvent.blur(spanThresholdInput);

    fireEvent.click(screen.getByTestId('pricing-save-settings-btn'));

    await waitFor(async () => {
      const saved = await getAppSettings();
      expect(saved.bending_base_rate_per_stroke).toBe(4500);
      expect(saved.bend_compensation_mode).toBe('k_factor');
      expect(saved.default_k_factor).toBeCloseTo(0.41, 3);
      expect(saved.bending_long_span_threshold_mm).toBe(1500);
    });
  });

  it('preserves proportional markup & volume-discount split between Gia công cắt and Công chấn, applies EditCostPanel edits, and updates Mobile Bottom Sheet thickness + strokes together', async () => {
    const platform = await bootInMemoryWebPlatform();
    setWebGuestLicenseState({ state: 'Active' });

    // Realistic VN workshop setup: default_price_markup = 45% + 20% volume discount at qty >= 4 (explicitly testing linear_legacy bending formula)
    await platform.database.execute(
      `INSERT OR REPLACE INTO settings (key, value) VALUES
        ('default_price_markup', '45'),
        ('bending_pricing_mode', 'linear_legacy'),
        ('volume_discount_tiers', '[{"minQty":4,"discountPercent":20}]')`
    );
    await platform.database.execute(
      `INSERT OR REPLACE INTO material_stock
       (id, name, grade, thickness, sheet_width, sheet_max_length, price_per_kg, density, quantity_in_stock, min_quantity, cutting_speed, pierce_time, pierce_cost, cut_price_per_meter, is_active)
       VALUES
       ('ms_a36_2', 'Mild Steel', 'A36', 2, 1220, 2440, 20000, 7850, 10, 1, 3000, 0.5, 1000, 6000, 1),
       ('ms_a36_4', 'Mild Steel', 'A36', 4, 1220, 2440, 20000, 7850, 10, 1, 2000, 0.8, 1500, 12000, 1)`
    );

    const part = makeBentFile(); // qty = 4, cutLength = 600mm, 2 strokes
    useQuoteStore.setState({ files: [part] });

    mocks.runNestingWorkflowWithBatching.mockImplementation(async (selectedFiles: DxfFile[]) => ({
      success: true,
      totalBatches: 1,
      successfulBatches: 1,
      batches: [
        {
          batchKey: 'Mild Steel|A36|2',
          materialGroup: 'Mild Steel',
          materialGrade: 'A36',
          materialThickness: 2,
          files: selectedFiles,
          nestingResult: {
            success: true,
            svgUrl: 'blob:mock-svg',
            data: {
              stripWidth: 1200,
              stripHeight: 1000,
              utilization: 0.5,
              itemsPlaced: 4,
              placements: [],
              svgPath: 'blob:mock-svg',
            },
          },
        },
      ],
    }));

    setResponsiveWidthOverrideForTests(1440);
    const { unmount: unmountPc } = render(
      <MemoryRouter initialEntries={['/library']}>
        <PartLibrary />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('partlibrary-pc-calc-btn')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('partlibrary-pc-calc-btn'));

    // Raw cut = 14,400; Raw bend = 24,000; Subtotal = 38,400
    // Effective multiplier = 1.45 * 0.80 = 1.16
    // Marked-up + discounted cut = 16,704; bend = 27,840; totalFab = 44,544
    await waitFor(() => {
      const updated = useQuoteStore.getState().files[0];
      expect(updated.totalFabricationCost).toBeCloseTo(44544, 0);
      expect(updated.bendingCost).toBeCloseTo(27840, 0);
    });

    // Open EditCostPanel -> cutCost MUST be 16,704 (NOT inflated or clamped to 0!) and bendCost = 27,840
    fireEvent.click(screen.getByTestId('partlibrary-edit-cost-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('edit-cost-dialog')).toBeInTheDocument();
    });
    const dialogInputs = screen
      .getByTestId('edit-cost-dialog')
      .querySelectorAll('input[type="number"]');
    const values = Array.from(dialogInputs).map((el) => Number((el as HTMLInputElement).value));
    expect(values).toContain(16704);
    expect(values).toContain(27840);

    // Edit Công chấn markup (+10% on 27,840 => 30,624) and click "Áp dụng" -> updates store & Summary basis
    const bendBaseIdx = Array.from(dialogInputs).findIndex(
      (el) => Number((el as HTMLInputElement).value) === 27840
    );
    expect(bendBaseIdx).toBeGreaterThanOrEqual(0);
    const bendMarkupInput = dialogInputs[bendBaseIdx + 1] as HTMLInputElement;
    fireEvent.change(bendMarkupInput, { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: /Áp dụng/i }));

    await waitFor(() => {
      const applied = useQuoteStore.getState().files[0];
      expect(applied.bendingCost).toBeCloseTo(30624, 0);
      expect(applied.totalFabricationCost).toBeCloseTo(16704 + 30624, 0);
    });
    unmountPc();

    // Now switch to Mobile 360px, open Bottom Sheet, change thickness 2mm -> 4mm AND strokes 2 -> 3 together!
    setResponsiveWidthOverrideForTests(360);
    const { unmount: unmountMob } = render(
      <MemoryRouter initialEntries={['/library']}>
        <PartLibrary />
      </MemoryRouter>
    );
    await waitFor(() => {
      expect(screen.getByTestId('partlibrary-mobile-mat-btn-0')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('partlibrary-mobile-mat-btn-0'));
    await waitFor(() => {
      expect(screen.getByTestId('partlibrary-material-sheet')).toBeInTheDocument();
    });

    // Select 4 mm chip and click '+' on bend strokes (2 -> 3)
    fireEvent.click(screen.getByText('4 mm'));
    const sheetEl = screen.getByTestId('partlibrary-material-sheet');
    const sheetButtons = sheetEl.querySelectorAll('button');
    // The '+' IconButton in section 4 (Bend Strokes) increments draftBendStrokes 2 -> 3
    const plusBtn = Array.from(sheetButtons).find(
      (b) => b.querySelector('[data-testid="AddIcon"]') !== null
    );
    expect(plusBtn).toBeTruthy();
    fireEvent.click(plusBtn!);
    fireEvent.click(screen.getByTestId('partlibrary-material-sheet-apply-btn'));

    // With 4mm thickness: kThick = 1 + (4-2)*0.25 = 1.5; raw bend = 3 * 3000 * 1.5 * 4 = 54,000
    // Effective multiplier = 1.16 => bendingCost = 54,000 * 1.16 = 62,640 (NOT 2mm's 41,760!)
    await waitFor(() => {
      const updated = useQuoteStore.getState().files[0];
      expect(updated.materialThickness).toBe(4);
      expect(updated.sheetMetalMeta?.manualBendStrokesOverride).toBe(3);
      expect(updated.bendingCost).toBeCloseTo(62640, 0);
    });
    unmountMob();
  });

  it('calculates bendingCost in PartLibrary, updates live on manual Số chấn override, and displays Công chấn in EditCostPanel', async () => {
    const platform = await bootInMemoryWebPlatform();
    setWebGuestLicenseState({ state: 'Active' });
    setResponsiveWidthOverrideForTests(1440);

    // Ensure Mild Steel A36 2mm exists in SQLite material_stock
    await platform.database.execute(
      `INSERT OR REPLACE INTO material_stock
       (id, name, grade, thickness, sheet_width, sheet_max_length, price_per_kg, density, quantity_in_stock, min_quantity, cutting_speed, pierce_time, pierce_cost, cut_price_per_meter, is_active)
       VALUES ('ms_a36_2', 'Mild Steel', 'A36', 2, 1220, 2440, 20000, 7850, 10, 1, 3000, 0.5, 1000, 6000, 1)`
    );

    const part = makeBentFile();
    useQuoteStore.setState({ files: [part] });

    mocks.runNestingWorkflowWithBatching.mockImplementation(async (selectedFiles: DxfFile[]) => ({
      success: true,
      totalBatches: 1,
      successfulBatches: 1,
      batches: [
        {
          batchKey: 'Mild Steel|A36|2',
          materialGroup: 'Mild Steel',
          materialGrade: 'A36',
          materialThickness: 2,
          files: selectedFiles,
          nestingResult: {
            success: true,
            svgUrl: 'blob:mock-svg',
            data: {
              stripWidth: 1200,
              stripHeight: 1000,
              utilization: 0.5,
              itemsPlaced: 4,
              placements: [],
              svgPath: 'blob:mock-svg',
            },
          },
        },
      ],
    }));

    render(
      <MemoryRouter initialEntries={['/library']}>
        <PartLibrary />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('partlibrary-bend-input-bent-part-1')).toBeInTheDocument();
    });

    // Run Calculate & Nest:
    // Cut = 0.6m * (2mm * 3000) * 4 = 14,400 VND; Bend = 2 strokes * 3000 * 4 = 24,000 VND => Total = 38,400 VND
    fireEvent.click(screen.getByTestId('partlibrary-pc-calc-btn'));

    await waitFor(() => {
      const updated = useQuoteStore.getState().files[0];
      expect(updated.bendingCost).toBe(24000);
      expect(updated.totalFabricationCost).toBe(38400);
    });

    // Live manual override: change Số chấn from 2 -> 5 strokes
    // New Bend = 5 * 3000 * 4 = 60,000 VND => Total = 14,400 + 60,000 = 74,400 VND!
    const bendInput = screen.getByTestId('partlibrary-bend-input-bent-part-1') as HTMLInputElement;
    fireEvent.change(bendInput, { target: { value: '5' } });
    fireEvent.blur(bendInput);

    await waitFor(() => {
      const updated = useQuoteStore.getState().files[0];
      expect(updated.sheetMetalMeta?.manualBendStrokesOverride).toBe(5);
      expect(updated.bendingCost).toBe(60000);
      expect(updated.totalFabricationCost).toBe(74400);
    });

    // Open EditCostPanel -> must show separated Công chấn (5 nhát) line item!
    fireEvent.click(screen.getByTestId('partlibrary-edit-cost-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('edit-cost-dialog')).toBeInTheDocument();
      expect(document.body.textContent).toContain('Công chấn (5 nhát)');
    });
  });

  it('displays compact Chấn badge on MobilePartLibraryView (360px) and leaks ZERO bendingCost / fabricationCost in Web Guest & PendingZalo modes', async () => {
    await bootInMemoryWebPlatform();
    setWebGuestLicenseState({ state: 'NotActivated' });

    const canaryPart = makeBentFile({
      bendingCost: 654321,
      unitFabricationCost: 876543,
      totalFabricationCost: 3506172,
    });
    useQuoteStore.setState({
      files: [canaryPart],
      materialCostsByType: [
        {
          materialGroup: 'Mild Steel',
          grade: 'A36',
          thickness: 2,
          area: 0.5,
          costPerM2: 314000,
          totalCost: 918273,
        },
      ],
    });

    const logSpy = vi.spyOn(console, 'log');
    const assertNoCanaryLeak = () => {
      const html = document.body.innerHTML;
      for (const secret of [
        '654321',
        '654,321',
        '654.321',
        '876543',
        '876,543',
        '876.543',
        '3506172',
        '3,506,172',
        '3.506.172',
        '918273',
        '918,273',
      ]) {
        expect(html).not.toContain(secret);
      }
      for (const call of logSpy.mock.calls) {
        const serialized = JSON.stringify(call);
        expect(serialized).not.toContain('654321');
        expect(serialized).not.toContain('3506172');
      }
    };

    try {
      // 1. Mobile 360px Guest PartLibrary: shows compact Chấn: 2 badge, leaks 0 prices
      setResponsiveWidthOverrideForTests(360);
      const { unmount: u1 } = render(
        <MemoryRouter initialEntries={['/library']}>
          <PartLibrary />
        </MemoryRouter>
      );
      await waitFor(() => {
        expect(screen.getByTestId('partlibrary-mobile-bend-badge-0')).toBeInTheDocument();
      });
      assertNoCanaryLeak();
      u1();

      // 2. PC 1440px PendingZalo PartLibrary + PreviewDialog Cost Detail + Summary: leaks 0 prices
      setWebGuestLicenseState({
        state: 'PendingZalo',
        zalo_verify_code: 'SC-9999',
        zalo_contact_phone: '0377.472.967',
      });
      setResponsiveWidthOverrideForTests(1440);
      const { unmount: u2 } = render(
        <MemoryRouter initialEntries={['/library']}>
          <PartLibrary />
          <PreviewDialog file={canaryPart} open onClose={vi.fn()} />
        </MemoryRouter>
      );
      await waitFor(() => {
        expect(screen.getByTestId('partlibrary-masked-grand-fab')).toBeInTheDocument();
      });
      // Switch PreviewDialog to Cost Detail tab (index 1)
      fireEvent.click(screen.getByRole('tab', { name: /Cost Detail/i }));
      assertNoCanaryLeak();
      u2();

      const { unmount: u3 } = render(
        <MemoryRouter initialEntries={['/summary']}>
          <Summary />
        </MemoryRouter>
      );
      await waitFor(() => {
        expect(screen.getByTestId('summary-masked-footer-total')).toBeInTheDocument();
      });
      assertNoCanaryLeak();
      u3();
    } finally {
      logSpy.mockRestore();
    }
  });
});
