import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  saveBinaryOutput: vi.fn().mockResolvedValue(true),
  exportQuoteDetailToExcel: vi.fn().mockResolvedValue(true),
  generateAndSaveJobSheetPdf: vi.fn().mockResolvedValue(true),
  generateVietQrDataUrl: vi.fn().mockResolvedValue('data:image/png;base64,VIETQR_MOCK'),
  loadImageFromFile: vi.fn(),
  runPhotoTraceAsync: vi.fn(),
  runNestingWorkflowWithBatching: vi.fn(),
}));

vi.mock('@mui/x-data-grid/locales', () => ({ viVN: {}, enUS: {} }));
vi.mock('../../services/excelExportService', () => ({
  exportQuoteDetailToExcel: mocks.exportQuoteDetailToExcel,
  exportBusinessReportToExcel: vi.fn().mockResolvedValue(true),
}));
vi.mock('../../services/jobSheetPdfService', () => ({
  generateAndSaveJobSheetPdf: mocks.generateAndSaveJobSheetPdf,
}));
vi.mock('../../services/vietQrService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/vietQrService')>();
  return {
    ...actual,
    generateVietQrDataUrl: mocks.generateVietQrDataUrl,
  };
});
vi.mock('../../features/photo-to-cad/core/calibration/browserImageLoader', () => ({
  loadImageFromFile: mocks.loadImageFromFile,
  loadImageFromBytes: mocks.loadImageFromFile,
}));
vi.mock('../../features/photo-to-cad/worker/photoCadWorkerClient', () => ({
  runPhotoTraceAsync: mocks.runPhotoTraceAsync,
  disposePhotoCadWorker: vi.fn(),
}));
vi.mock('../../services/nestingService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/nestingService')>();
  return {
    ...actual,
    runNestingWorkflowWithBatching: mocks.runNestingWorkflowWithBatching,
  };
});
vi.mock('../../components/Viewer/DxfThumbnail', () => ({
  default: () => <div data-testid="mock-dxf-thumb" />,
}));
vi.mock('../../components/Viewer/PartThumbnail', () => ({
  default: () => <div data-testid="mock-part-thumb" />,
}));
vi.mock('../../components/Viewer/SvgViewer', () => ({
  default: ({ svgPath }: { svgPath: string }) => (
    <div data-testid="mock-svg-viewer" data-svg={svgPath} />
  ),
}));
vi.mock('../../components/mini-cad/MiniCadCanvas', () => ({
  MiniCadCanvas: () => <div data-testid="mock-minicad-canvas" />,
}));

import { useI18n } from '../../i18n';
import { useQuoteStore } from '../../stores/quoteStore';
import { clearCadWorkspaceForTenantReset } from '../../components/mini-cad/workspaceSession';
import {
  resetPlatformForTests,
  setAppPlatformForTests,
  setPlatformModeForTests,
  setWebCloudSyncManagerForTests,
} from '../index';
import { createWebPlatform } from '../web/WebPlatform';
import { saveStoredSaasSession, setSaasApiBaseUrlForTests } from '../web/saasApiClient';
import {
  resetWebGuestModeForTests,
  setWebGuestLicenseState,
  subscribeWebAuthModal,
  type WebGuestPromptRequest,
} from '../../services/webGuestMode';
import {
  getMobileSafeSnackbarProps,
  resolveResponsiveLayout,
  setResponsiveWidthOverrideForTests,
} from '../../hooks/useResponsiveLayout';
import { processAndSplitDxfFiles } from '../../services/dxfPartSplitterService';
import { useEditorStore } from '../../lib/dxf-editor/store';
import { resetCadDrawing } from '../../components/mini-cad/workspaceSession';
import { generateDxfContent } from '../../lib/dxf-editor/utils';
import App from '../../App';
import AppLayout from '../../components/Layout/AppLayout';
import PartLibrary from '../../pages/PartLibrary';
import Nesting from '../../pages/Nesting';
import Summary from '../../pages/Summary';
import MiniCad from '../../pages/MiniCad';
import SaasPendingZaloScreen from '../../components/SaaS/SaasPendingZaloScreen';
import QuickPartDialog from '../../components/QuickPart/QuickPartDialog';
import { PhotoToCadModal } from '../../features/photo-to-cad/components/PhotoToCadModal';
import { ClientQuickPickerBar } from '../../components/Client/ClientQuickPickerSheet';
import DateRangeFilter, { buildDateRange } from '../../components/Reports/DateRangeFilter';
import MaterialUsageTable from '../../components/Reports/MaterialUsageTable';
import TopClientsTable from '../../components/Reports/TopClientsTable';
import MaterialStockTab from '../../components/Settings/MaterialStockTab';
import MachineTab from '../../components/Settings/MachineTab';
import OperationsTab from '../../components/Settings/OperationsTab';
import PricingTab from '../../components/Settings/PricingTab';
import { shareOrDownloadQuotePdf } from '../../services/pdfService';
import { getAllSavedQuotes } from '../../services/quoteService';
import type { DxfFile, QuoteSummary } from '../../types/quote';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const sqlWasmPath = path.resolve(testDir, '../../../public/wasm/sql-wasm.wasm');

async function bootInMemoryWebPlatform() {
  resetPlatformForTests();
  setPlatformModeForTests('web');
  const platform = await createWebPlatform({
    disableIndexedDb: true,
    locateSqlWasm: () => sqlWasmPath,
    syncDebounceMs: 5000,
    skipAutoSessionInit: true,
  });
  platform.dialogs.saveBinaryOutput = mocks.saveBinaryOutput;
  setAppPlatformForTests(platform);
  await platform.database.execute(
    `INSERT OR REPLACE INTO settings (key, value) VALUES
      ('bank_bin', '970436'),
      ('bank_name', 'Vietcombank'),
      ('bank_account_no', '0123456789'),
      ('bank_account_name', 'XUONG LASER TEST'),
      ('show_vietqr_in_pdf', 'true'),
      ('currency_symbol', '₫'),
      ('currency_code', 'VND')`,
  );
  return platform;
}

function seedSampleFilesIntoStore(): DxfFile[] {
  const sampleFiles: DxfFile[] = [
    {
      id: 'mobile-part-1',
      name: 'Ban_ma_4_lo.dxf',
      path: '/vfs/Ban_ma_4_lo.dxf',
      size: 1024,
      quantity: 4,
      selected: true,
      status: 'ok',
      materialGroup: 'Mild Steel',
      materialGrade: 'SS400',
      materialThickness: 3,
      unitFabricationCost: 777777,
      totalFabricationCost: 888888,
      operations: [],
      metadata: {
        area: 21600,
        cutLength: 750,
        pierceCount: 5,
        dimensions: { width: 180, height: 120 },
      },
    },
  ];
  useQuoteStore.setState({
    files: sampleFiles,
    materialCostsByType: [
      {
        materialGroup: 'Mild Steel',
        grade: 'SS400',
        thickness: 3,
        area: 0.45,
        costPerM2: 333333,
        totalCost: 999999,
        stripWidth: 600,
        stripHeight: 750,
      },
    ],
  });
  return sampleFiles;
}

describe('SmartCut Mobile Companion (Batch 1 + Batch 2 Responsive Mobile & Tablet)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useI18n.getState().setLanguage('vi');
    useQuoteStore.getState().resetQuote();
    clearCadWorkspaceForTenantReset();
    resetWebGuestModeForTests();
    saveStoredSaasSession(null);
    setSaasApiBaseUrlForTests('http://mock-saas.local');
    setResponsiveWidthOverrideForTests(null);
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

  it('resolves Web breakpoints accurately and locks Desktop Tauri permanently to desktop mode', () => {
    expect(resolveResponsiveLayout(360, true)).toMatchObject({
      isMobile: true,
      isNarrowMobile: true,
      isTablet: false,
      isDesktop: false,
    });
    expect(resolveResponsiveLayout(390, true)).toMatchObject({
      isMobile: true,
      isNarrowMobile: false,
      isTablet: false,
      isDesktop: false,
    });
    expect(resolveResponsiveLayout(768, true)).toMatchObject({
      isMobile: false,
      isTablet: true,
      isDesktop: false,
    });
    expect(resolveResponsiveLayout(1024, true)).toMatchObject({
      isMobile: false,
      isTablet: false,
      isDesktop: true,
    });
    // Desktop Windows (.EXE/.MSI) NEVER switches to mobile layout even in a narrow window
    expect(resolveResponsiveLayout(360, false)).toMatchObject({
      isMobile: false,
      isTablet: false,
      isDesktop: true,
      isTouchLayout: false,
    });
  });

  it('switches Shell layout cleanly across Mobile Hub, Mobile Quote Flow, Tablet, PC & Desktop Tauri', async () => {
    await bootInMemoryWebPlatform();

    // 1. Web Mobile (390px) on Hub route (/): hides Sidebar, shows compact mobile header + 4-tab bottom nav, hides stepper
    setResponsiveWidthOverrideForTests(390);
    const { unmount: unmountHub } = render(
      <MemoryRouter initialEntries={['/']}>
        <AppLayout licenseState={{ state: 'NotActivated' }}>
          <div data-testid="hub-content">Hub</div>
        </AppLayout>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('mobile-header-toolbar')).toBeTruthy();
    expect(screen.getByTestId('mobile-bottom-nav')).toBeTruthy();
    expect(screen.queryByTestId('desktop-sidebar')).toBeNull();
    expect(screen.queryByTestId('mobile-stepper')).toBeNull();
    unmountHub();

    // 2. Web Mobile (390px) on Quote Workflow (/upload): shows 1-row mobile stepper + sticky action slot, hides bottom nav
    const { unmount: unmountWorkflow } = render(
      <MemoryRouter initialEntries={['/upload']}>
        <AppLayout licenseState={{ state: 'NotActivated' }}>
          <div data-testid="upload-content">Upload</div>
        </AppLayout>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('mobile-stepper')).toBeTruthy();
    expect(screen.getByTestId('mobile-sticky-action-slot')).toBeTruthy();
    expect(screen.queryByTestId('mobile-bottom-nav')).toBeNull();
    unmountWorkflow();

    // 3. Web Tablet (768px): shows 68px Tablet Rail, no mobile bottom nav
    setResponsiveWidthOverrideForTests(768);
    const { unmount: unmountTablet } = render(
      <MemoryRouter initialEntries={['/']}>
        <AppLayout licenseState={{ state: 'NotActivated' }}>
          <div>Tablet</div>
        </AppLayout>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('tablet-sidebar-rail')).toBeTruthy();
    expect(screen.queryByTestId('mobile-bottom-nav')).toBeNull();
    unmountTablet();

    // 4. Web PC (1440px): keeps 100% original desktop Sidebar rail
    setResponsiveWidthOverrideForTests(1440);
    const { unmount: unmountPc } = render(
      <MemoryRouter initialEntries={['/']}>
        <AppLayout licenseState={{ state: 'NotActivated' }}>
          <div>PC</div>
        </AppLayout>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('desktop-sidebar')).toBeTruthy();
    expect(screen.queryByTestId('mobile-header-toolbar')).toBeNull();
    expect(screen.queryByTestId('mobile-bottom-nav')).toBeNull();
    unmountPc();

    // 5. Desktop Tauri (.EXE/.MSI) even at 390px: keeps 100% original desktop shell
    setPlatformModeForTests('tauri');
    setResponsiveWidthOverrideForTests(390);
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppLayout licenseState={{ state: 'NotActivated' }}>
          <div>Desktop App</div>
        </AppLayout>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('desktop-sidebar')).toBeTruthy();
    expect(screen.queryByTestId('mobile-bottom-nav')).toBeNull();
  });

  it('renders SaasPendingZaloScreen as 1-column without QR on mobile (<768px) and 2-column with QR on PC', () => {
    setPlatformModeForTests('web');

    // Mobile 390px: 1-column, NO QR
    setResponsiveWidthOverrideForTests(390);
    const { unmount } = render(
      <SaasPendingZaloScreen
        asDialog
        open
        disableInternalPoll
        zaloVerifyCode="SC-9421"
        zaloContactPhone="0377.472.967"
        companyName="Xưởng Cơ Khí Test"
        phoneDisplay="0912345678"
        onVerified={vi.fn()}
        onLoggedOut={vi.fn()}
        onCloseToPreview={vi.fn()}
      />,
    );
    expect(screen.getByTestId('pending-zalo-mobile-single-col')).toBeTruthy();
    expect(screen.queryByTestId('pending-zalo-two-col')).toBeNull();
    expect(screen.getByTestId('pending-zalo-code').textContent).toContain('SC-9421');
    expect(screen.getByTestId('pending-zalo-copy-open-btn')).toBeTruthy();
    expect(screen.getByTestId('pending-zalo-close-preview-btn')).toBeTruthy();
    unmount();

    // PC 1440px: 2-column WITH QR
    setResponsiveWidthOverrideForTests(1440);
    render(
      <SaasPendingZaloScreen
        asDialog
        open
        disableInternalPoll
        zaloVerifyCode="SC-9421"
        zaloContactPhone="0377.472.967"
        companyName="Xưởng Cơ Khí Test"
        phoneDisplay="0912345678"
        onVerified={vi.fn()}
        onLoggedOut={vi.fn()}
        onCloseToPreview={vi.fn()}
      />,
    );
    expect(screen.getByTestId('pending-zalo-two-col')).toBeTruthy();
    expect(screen.queryByTestId('pending-zalo-mobile-single-col')).toBeNull();
  });

  it('renders PartLibrary Mobile Cards & Summary Mobile in Guest Mode with ZERO real price leaks in DOM and locked exports', async () => {
    await bootInMemoryWebPlatform();
    setResponsiveWidthOverrideForTests(390);
    setWebGuestLicenseState({ state: 'NotActivated' });
    seedSampleFilesIntoStore();

    const authPrompts: WebGuestPromptRequest[] = [];
    const unsub = subscribeWebAuthModal((req) => authPrompts.push(req));

    // 1. PartLibrary Mobile Cards
    const { container: libContainer, unmount: unmountLib } = render(
      <MemoryRouter initialEntries={['/library']}>
        <PartLibrary />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('partlibrary-mobile-cards')).toBeTruthy();
    });
    expect(screen.getByTestId('partlibrary-masked-total-cost')).toBeTruthy();
    expect(screen.getByTestId('partlibrary-masked-grand-fab')).toBeTruthy();
    // Anti-DOM-leak: NONE of the real unit/total fabrication prices appear anywhere in DOM HTML
    expect(libContainer.innerHTML).not.toContain('777,777');
    expect(libContainer.innerHTML).not.toContain('888,888');
    expect(libContainer.innerHTML).not.toContain('777777');
    expect(libContainer.innerHTML).not.toContain('888888');

    // Open Material/Thickness Bottom Sheet via 1-tap button
    fireEvent.click(screen.getByTestId('partlibrary-mobile-mat-btn-0'));
    await waitFor(() => {
      expect(screen.getByTestId('partlibrary-material-sheet')).toBeTruthy();
    });
    unmountLib();

    // 2. Summary Mobile in Guest Mode
    const { container: sumContainer } = render(
      <MemoryRouter initialEntries={['/summary']}>
        <Summary />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('summary-mobile-view')).toBeTruthy();
    });
    expect(screen.getByTestId('summary-guest-unlock-card')).toBeTruthy();
    expect(screen.queryByTestId('summary-edit-cost-btn')).toBeNull(); // hidden on < 768px mobile
    // Anti-DOM-leak: ZERO real price values in DOM
    expect(sumContainer.innerHTML).not.toContain('888,888');
    expect(sumContainer.innerHTML).not.toContain('999,999');
    expect(sumContainer.innerHTML).not.toContain('1,888,887');
    expect(sumContainer.innerHTML).not.toContain('VIETQR_MOCK');

    // Clicking locked Share PDF & Copy Zalo buttons opens Auth Modal instead of exporting
    fireEvent.click(screen.getByTestId('summary-save-pdf-btn'));
    fireEvent.click(screen.getByTestId('summary-copy-zalo-btn'));
    expect(authPrompts.map((p) => p.reason)).toEqual(['export_pdf', 'copy_zalo']);
    expect(mocks.saveBinaryOutput).not.toHaveBeenCalled();

    unsub();
  });

  it('uses Web Share API (navigator.share) for PDF sharing when supported, and falls back to file download otherwise', async () => {
    await bootInMemoryWebPlatform();
    const files = seedSampleFilesIntoStore();
    const mockSummary: QuoteSummary = {
      totalFabricationCost: 888888,
      totalMaterialCost: 999999,
      materialCostsByType: useQuoteStore.getState().materialCostsByType,
      shipping: 0,
      subtotal: 1888887,
      tax: 188889,
      total: 2077776,
    };

    const originalShare = navigator.share;
    const originalCanShare = navigator.canShare;

    // Case 1: Web Share API supported -> invokes navigator.share({ files: [File] })
    const shareSpy = vi.fn().mockResolvedValue(undefined);
    const canShareSpy = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'share', { configurable: true, value: shareSpy });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: canShareSpy });

    try {
      const resShare = await shareOrDownloadQuotePdf({
        files,
        summary: mockSummary,
        quoteNumber: 'Q-2026-001',
        includeVietQr: false,
      });
      expect(resShare.method).toBe('shared');
      expect(canShareSpy).toHaveBeenCalled();
      expect(shareSpy).toHaveBeenCalledTimes(1);
      const sharedArg = shareSpy.mock.calls[0][0] as { files?: File[] };
      expect(sharedArg.files?.[0]).toBeInstanceOf(File);
      expect(sharedArg.files?.[0].type).toBe('application/pdf');
      expect(mocks.saveBinaryOutput).not.toHaveBeenCalled();

      // Case 2: Web Share API unavailable -> falls back cleanly to saveBinaryOutput download
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined });

      const resFallback = await shareOrDownloadQuotePdf({
        files,
        summary: mockSummary,
        quoteNumber: 'Q-2026-001',
        includeVietQr: false,
      });
      expect(resFallback.method).toBe('downloaded');
      expect(mocks.saveBinaryOutput).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(navigator, 'share', { configurable: true, value: originalShare });
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: originalCanShare });
    }
  });

  it('redirects MiniCAD on mobile (<768px) to QuickPart/PhotoToCAD without mounting Canvas, while Desktop Tauri keeps full MiniCAD', async () => {
    await bootInMemoryWebPlatform();
    setResponsiveWidthOverrideForTests(390);

    const { unmount } = render(
      <MemoryRouter initialEntries={['/cad']}>
        <MiniCad />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('minicad-mobile-redirect')).toBeTruthy();
    expect(screen.getByTestId('minicad-mobile-quickpart-btn')).toBeTruthy();
    expect(screen.getByTestId('minicad-mobile-photo-btn')).toBeTruthy();
    expect(screen.queryByTestId('mock-minicad-canvas')).toBeNull();
    unmount();

    // Desktop Tauri non-regression: even at 390px renders full MiniCAD canvas
    setPlatformModeForTests('tauri');
    render(
      <MemoryRouter initialEntries={['/cad']}>
        <MiniCad />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('mock-minicad-canvas')).toBeTruthy();
    expect(screen.queryByTestId('minicad-mobile-redirect')).toBeNull();
  });

  it('supports Batch 2 mobile flows: QuickPart 2-Step Wizard, PhotoToCad 3-Step Camera-First, Client Quick Picker, Reports & Settings Cards', async () => {
    await bootInMemoryWebPlatform();
    setResponsiveWidthOverrideForTests(390);
    setWebGuestLicenseState({ state: 'NotActivated' });

    // 1. QuickPartDialog Mobile 2-Step Wizard
    const { unmount: unmountQp } = render(
      <QuickPartDialog open onClose={vi.fn()} />,
    );
    expect(screen.getByTestId('quickpart-mobile-wizard')).toBeTruthy();
    expect(screen.getByTestId('quickpart-mobile-step1')).toBeTruthy();
    fireEvent.click(screen.getByTestId('quickpart-template-card-flange'));
    expect(screen.getByTestId('quickpart-mobile-step2')).toBeTruthy();
    expect(screen.getByTestId('quickpart-mobile-pinned-preview')).toBeTruthy();
    expect(screen.getByTestId('quickpart-mobile-submit-btn')).toBeTruthy();
    unmountQp();

    // 2. PhotoToCadModal Mobile 3-Step Camera-First (rear camera capture="environment")
    const { unmount: unmountPhoto } = render(
      <MemoryRouter>
        <PhotoToCadModal open onClose={vi.fn()} origin="/upload" />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('photo-cad-mobile-wizard')).toBeTruthy();
    expect(screen.getByTestId('photo-cad-mobile-step1')).toBeTruthy();
    const camInput = screen.getByTestId('photo-cad-camera-input') as HTMLInputElement;
    expect(camInput.getAttribute('capture')).toBe('environment');
    expect(camInput.getAttribute('accept')).toBe('image/*');
    unmountPhoto();

    // 3. Client Quick Picker Bottom Sheet (default KHÁCH LẺ + quick-add Name + Phone only)
    const { unmount: unmountClient } = render(
      <MemoryRouter>
        <ClientQuickPickerBar />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('client-quick-picker-trigger').textContent).toContain('KHÁCH LẺ');
    fireEvent.click(screen.getByTestId('client-quick-picker-trigger'));
    await waitFor(() => {
      expect(screen.getByTestId('client-quick-picker-sheet')).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId('client-quick-open-add-btn'));
    fireEvent.change(screen.getByTestId('client-quick-add-name'), {
      target: { value: 'Xưởng Cơ Khí Bình Dương' },
    });
    fireEvent.change(screen.getByTestId('client-quick-add-phone'), {
      target: { value: '0988111222' },
    });
    fireEvent.click(screen.getByTestId('client-quick-add-submit'));
    await waitFor(() => {
      expect(useQuoteStore.getState().client?.name).toBe('Xưởng Cơ Khí Bình Dương');
    });
    unmountClient();

    // 4. Reports Mobile: horizontal Date Chips + Ranked Material & Top Clients Cards (Guest masked)
    const { container: rptContainer, unmount: unmountRpt } = render(
      <div>
        <DateRangeFilter value={buildDateRange('this_month')} onChange={vi.fn()} />
        <MaterialUsageTable
          data={[
            {
              materialName: 'Mild Steel',
              grade: 'SS400',
              thickness: 3,
              sheetCount: 5,
              totalArea: 14.8,
              totalCost: 12345678,
              percentage: 65,
            },
          ]}
        />
        <TopClientsTable
          data={[
            {
              clientId: 'c1',
              clientName: 'Công Ty ABC',
              phone: '0909000111',
              totalQuotes: 8,
              acceptedQuotes: 6,
              totalRevenue: 45678900,
              lastQuoteDate: '2026-11-28',
            },
          ]}
        />
      </div>,
    );
    expect(screen.getByTestId('reports-date-chips-mobile')).toBeTruthy();
    expect(screen.getByTestId('reports-material-mobile-cards')).toBeTruthy();
    expect(screen.getByTestId('reports-clients-mobile-cards')).toBeTruthy();
    expect(rptContainer.innerHTML).not.toContain('12,345,678');
    expect(rptContainer.innerHTML).not.toContain('45,678,900');
    unmountRpt();

    // 5. Settings Mobile Cards + Quick Price Bottom Sheet
    const { unmount: unmountMat } = render(<MaterialStockTab />);
    await waitFor(() => {
      expect(screen.getByTestId('settings-materials-mobile-cards')).toBeTruthy();
    });
    const firstQuickEditBtn = document.querySelector(
      '[data-testid^="settings-material-quick-edit-"]',
    ) as HTMLElement | null;
    expect(firstQuickEditBtn).not.toBeNull();
    fireEvent.click(firstQuickEditBtn!);
    await waitFor(() => {
      expect(screen.getByTestId('settings-material-quick-sheet')).toBeTruthy();
    });
    unmountMat();

    const { unmount: unmountMach } = render(<MachineTab />);
    await waitFor(() => {
      expect(screen.getByTestId('settings-machines-mobile-cards')).toBeTruthy();
    });
    unmountMach();

    render(<OperationsTab />);
    await waitFor(() => {
      expect(screen.getByTestId('settings-operations-mobile-cards')).toBeTruthy();
    });
  });

  it('persists PhotoToCadModal outputs to real WebFileService vfs:// (never memory://), auto-applies caliper on Step 2->3, and prevents duplicate add', async () => {
    const platform = await bootInMemoryWebPlatform();
    setResponsiveWidthOverrideForTests(390);
    setWebGuestLicenseState({ state: 'Active' });

    mocks.loadImageFromFile.mockResolvedValue({
      width: 100,
      height: 80,
      data: new Uint8ClampedArray(100 * 80 * 4).fill(255),
    });

    mocks.runPhotoTraceAsync.mockImplementation(async (req: { calibration: { mode: string; referenceMm?: number } }) => {
      const isCal = req.calibration.mode === 'manual-reference' && (req.calibration.referenceMm ?? 0) > 0;
      const w = isCal ? (req.calibration.referenceMm as number) : 100;
      const h = w * 0.8;
      return {
        calibration: {
          rectifiedImage: {
            width: 100,
            height: 80,
            data: new Uint8ClampedArray(100 * 80 * 4).fill(255),
            filename: 'ban_ma_photo.png',
          },
          mmPerPx: w / 100,
          detectedMarkers: [],
          warnings: [],
          homography: null,
          scaleStatus: isCal ? 'calibrated-manual' : 'estimated-uncalibrated',
        },
        primitives: [
          {
            id: 'outer-1',
            type: 'POLYLINE',
            role: 'outer',
            layer: '0',
            closed: true,
            vertices: [
              { x: 0, y: 0 },
              { x: w, y: 0 },
              { x: w, y: h },
              { x: 0, y: h },
            ],
          },
        ],
        report: {
          widthMm: w,
          heightMm: h,
          areaMm2: w * h,
          cutPerimeterMm: 2 * (w + h),
          outerCount: 1,
          holeCount: 0,
          slotCount: 0,
          holes: [],
          warnings: [],
          scaleStatus: isCal ? 'calibrated-manual' : 'estimated-uncalibrated',
          bboxMm: { minX: 0, minY: 0, maxX: w, maxY: h },
        },
        dxfText: '',
      };
    });

    const onAdded = vi.fn();
    render(
      <MemoryRouter>
        <PhotoToCadModal open onClose={vi.fn()} origin="/upload" onAddedToQuote={onAdded} />
      </MemoryRouter>,
    );

    // Step 1: Capture/pick photo
    const fileInput = screen.getByTestId('photo-cad-camera-input') as HTMLInputElement;
    const samplePhoto = new File([new Uint8Array([1, 2, 3])], 'ban_ma_photo.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [samplePhoto] } });

    await waitFor(() => {
      expect(screen.getByTestId('photo-cad-mobile-step2')).toBeTruthy();
    });

    // Step 2: Enter caliper mm WITHOUT tapping "Áp dụng" first -> tapping "Xem biên dạng & Xác nhận" must auto-apply!
    const caliperInput = screen.getByTestId('photo-caliper-mm-input') as HTMLInputElement;
    fireEvent.change(caliperInput, { target: { value: '150' } });
    fireEvent.click(screen.getByTestId('photo-cad-mobile-to-step3-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('photo-cad-mobile-step3')).toBeTruthy();
      const addBtn = screen.getByTestId('photo-add-to-quote-btn') as HTMLButtonElement;
      expect(addBtn.disabled).toBe(false);
    });

    // Step 3: Commit -> must write real vfs://workspace/... readable by WebFileService (NOT memory://)
    fireEvent.click(screen.getByTestId('photo-add-to-quote-btn'));

    await waitFor(() => {
      expect(onAdded).toHaveBeenCalledTimes(1);
    });

    const quoteFiles = useQuoteStore.getState().files;
    expect(quoteFiles.length).toBe(1);
    expect(quoteFiles[0].path.startsWith('vfs://workspace/')).toBe(true);
    expect(quoteFiles[0].path.startsWith('memory://')).toBe(false);
    const persistedText = await platform.files.readTextFile(quoteFiles[0].path);
    expect(persistedText).toContain('SECTION');
    expect(persistedText).toContain('EOF');

    // Duplicate add must be prevented once item is marked added
    await waitFor(() => {
      const addBtn = screen.getByTestId('photo-add-to-quote-btn') as HTMLButtonElement;
      expect(addBtn.disabled).toBe(true);
    });
  });

  it('saves Mobile Unlocked Summary quote to SQLite using default walk-in KHÁCH LẺ when store.client is null, and renders Deposit/VietQR cleanly with zero double colons', async () => {
    await bootInMemoryWebPlatform();
    setResponsiveWidthOverrideForTests(390);
    setWebGuestLicenseState({ state: 'Active' });
    seedSampleFilesIntoStore();
    useQuoteStore.setState({ client: null });

    // Avoid real jsdom Web Share API issues by letting fallback trigger saveBinaryOutput
    const originalShare = navigator.share;
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });

    try {
      const { container } = render(
        <MemoryRouter initialEntries={['/summary']}>
          <Summary />
        </MemoryRouter>,
      );

      await waitFor(() => {
        expect(screen.getByTestId('summary-mobile-view')).toBeTruthy();
        expect(screen.getByTestId('summary-mobile-deposit-vietqr')).toBeTruthy();
      });

      // Verify NO double colon bug ("Total Fabrication::" / "Tổng gia công::")
      expect(container.textContent).not.toContain('::');

      // Click mobile Share PDF CTA -> must auto-resolve cash_sales walk-in client and persist quote to SQLite!
      fireEvent.click(screen.getByTestId('summary-save-pdf-btn'));

      await waitFor(async () => {
        const saved = await getAllSavedQuotes();
        expect(saved.length).toBe(1);
        expect(saved[0].quoteNumber).toBeTruthy();
        expect(mocks.saveBinaryOutput).toHaveBeenCalledTimes(1);
      });
      expect(useQuoteStore.getState().client).not.toBeNull();
    } finally {
      Object.defineProperty(navigator, 'share', { configurable: true, value: originalShare });
    }
  });

  it('allows clearing & retyping quantity in Mobile PartLibrary and exposes EditCostPanel & MiniCAD button on Tablet (>=768px) while hiding both on Mobile (<768px)', async () => {
    await bootInMemoryWebPlatform();
    setWebGuestLicenseState({ state: 'Active' });
    seedSampleFilesIntoStore();

    // 1. Mobile 390px: backspace to empty then type 25; EditCost & MiniCAD trigger hidden completely
    setResponsiveWidthOverrideForTests(390);
    const { unmount } = render(
      <MemoryRouter initialEntries={['/library']}>
        <PartLibrary />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('partlibrary-mobile-qty-input-0')).toBeTruthy();
    });
    expect(screen.queryByTestId('partlibrary-edit-cost-btn')).toBeNull();
    expect(screen.queryByTestId('partlibrary-tablet-minicad-btn-0')).toBeNull();

    const qtyInput = screen.getByTestId('partlibrary-mobile-qty-input-0') as HTMLInputElement;
    fireEvent.focus(qtyInput);
    fireEvent.change(qtyInput, { target: { value: '' } });
    expect(qtyInput.value).toBe('');
    fireEvent.change(qtyInput, { target: { value: '25' } });
    fireEvent.blur(qtyInput);
    expect(useQuoteStore.getState().files[0].quantity).toBe(25);
    unmount();

    // 2. Tablet 768px: both EditCost button AND MiniCAD button are exposed; narrowing to Mobile hides them
    setResponsiveWidthOverrideForTests(768);
    render(
      <MemoryRouter initialEntries={['/library']}>
        <Routes>
          <Route path="/library" element={<PartLibrary />} />
          <Route path="/cad" element={<MiniCad />} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('partlibrary-tablet-view')).toBeTruthy();
      expect(screen.getByTestId('partlibrary-edit-cost-btn')).toBeTruthy();
      expect(screen.getByTestId('partlibrary-tablet-minicad-btn-0')).toBeTruthy();
    });

    // Narrowing viewport down to Mobile (< 768px) immediately hides Tablet MiniCAD trigger
    setResponsiveWidthOverrideForTests(390);
    await waitFor(() => {
      expect(screen.queryByTestId('partlibrary-tablet-minicad-btn-0')).toBeNull();
    });
  });

  it('keeps Nesting mobile Re-nest button visible and auto-updates materialCostsByType on preset re-nest', async () => {
    await bootInMemoryWebPlatform();
    setResponsiveWidthOverrideForTests(390);
    setWebGuestLicenseState({ state: 'Active' });
    const files = seedSampleFilesIntoStore();

    mocks.runNestingWorkflowWithBatching.mockResolvedValue({
      batches: [
        {
          batchKey: 'Mild Steel|A36|3',
          materialGroup: 'Mild Steel',
          materialGrade: 'A36',
          materialThickness: 3,
          files,
          nestingResult: {
            success: true,
            svgUrl: 'blob:mock-svg-1500x3000',
            data: {
              stripWidth: 3000,
              stripHeight: 1500,
              utilization: 0.62,
              itemsPlaced: 4,
              svgString: '<svg width="3000" height="1500"></svg>',
              placements: [],
            },
          },
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={['/nesting']}>
        <Nesting />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('nesting-mobile-view')).toBeTruthy();
    });

    // Switch to 1500x3000 preset and run nesting
    fireEvent.click(screen.getByText('1500×3000'));
    fireEvent.click(screen.getByTestId('nesting-mobile-run-btn'));

    await waitFor(() => {
      expect(mocks.runNestingWorkflowWithBatching).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('nesting-mobile-next-btn')).toBeTruthy();
      // Re-nest button MUST remain visible (not replaced by Apply Cost)
      expect(screen.getByTestId('nesting-mobile-run-btn')).toBeTruthy();
      // materialCostsByType MUST be auto-synced with new 3000x1500 sheet dimensions
      const mats = useQuoteStore.getState().materialCostsByType;
      expect(mats.length).toBe(1);
      expect(mats[0].stripWidth).toBe(3000);
      expect(mats[0].stripHeight).toBe(1500);
    });
  });

  it('renders Tablet 768px SaasPendingZaloScreen in 2 columns, PricingTab mobile discount tiers without table overflow, and persists MaterialStockTab Quick Price edits', async () => {
    await bootInMemoryWebPlatform();

    // 1. Tablet 768px PendingZalo 2-column grid
    setResponsiveWidthOverrideForTests(768);
    const { unmount: unmountZalo } = render(
      <SaasPendingZaloScreen
        asDialog
        open
        disableInternalPoll
        zaloVerifyCode="SC-7680"
        zaloContactPhone="0377.472.967"
        companyName="Xưởng Tablet"
        phoneDisplay="0912345678"
        onVerified={vi.fn()}
        onLoggedOut={vi.fn()}
        onCloseToPreview={vi.fn()}
      />,
    );
    const twoCol = screen.getByTestId('pending-zalo-two-col');
    expect(window.getComputedStyle(twoCol).gridTemplateColumns).toBe('1fr 1fr');
    unmountZalo();

    // 2. PricingTab on 360px mobile renders responsive flex rows (NOT wide <table>) when adding a discount tier
    setResponsiveWidthOverrideForTests(360);
    const { unmount: unmountPricing } = render(<PricingTab />);
    await waitFor(() => {
      expect(screen.getByTestId('pricing-add-discount-tier-btn')).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId('pricing-add-discount-tier-btn'));
    expect(screen.getByTestId('pricing-discount-tiers-mobile')).toBeTruthy();
    unmountPricing();

    // 3. MaterialStockTab Quick Price Bottom Sheet saves new price to SQLite and persists across remount
    const { unmount: unmountMat1 } = render(<MaterialStockTab />);
    await waitFor(() => {
      expect(screen.getByTestId('settings-materials-mobile-cards')).toBeTruthy();
    });
    const quickEditBtn = document.querySelector(
      '[data-testid^="settings-material-quick-edit-"]',
    ) as HTMLElement;
    fireEvent.click(quickEditBtn);
    await waitFor(() => {
      expect(screen.getByTestId('settings-material-quick-sheet')).toBeTruthy();
    });
    const sheetInputs = screen
      .getByTestId('settings-material-quick-sheet')
      .querySelectorAll('input');
    fireEvent.change(sheetInputs[0], { target: { value: '48500' } });
    fireEvent.click(screen.getByTestId('settings-material-quick-save-btn'));
    await waitFor(() => {
      expect(screen.queryByTestId('settings-material-quick-sheet')).toBeNull();
    });
    unmountMat1();

    render(<MaterialStockTab />);
    await waitFor(() => {
      expect(screen.getByTestId('settings-materials-mobile-cards').textContent).toContain('48,500');
    });
  });

  it('anchors the Trial-unlocked Snackbar to top on Web Mobile (<768px) so Sticky Bottom Bar is unobstructed, while keeping bottom on PC (>=1024px)', async () => {
    const platform = await bootInMemoryWebPlatform();
    const nowSec = Math.floor(Date.now() / 1000);
    const pendingState = {
      state: 'PendingZalo' as const,
      zalo_verify_code: 'SC-TOAST',
      zalo_contact_phone: '0377472967',
      phone_display: '0912345678',
      company_name: 'Xưởng Toast Test',
    };
    const trialState = {
      state: 'Trial' as const,
      started_at: nowSec,
      trial_end: nowSec + 30 * 86_400,
      days_left: 30,
    };

    // 1. Mobile 390px -> Snackbar anchors to TOP (never covers Sticky Thumb Action Bar)
    platform.license.getState = vi.fn().mockResolvedValue(pendingState);
    platform.license.recheck = vi.fn().mockResolvedValue(trialState);
    setResponsiveWidthOverrideForTests(390);
    window.history.pushState({}, '', '/');

    const { unmount } = render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('pending-zalo-check-btn')).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId('pending-zalo-check-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('web-guest-unlocked-toast')).toBeTruthy();
    });
    const mobileSnackbar = screen.getByTestId('web-guest-unlocked-snackbar');
    expect(mobileSnackbar.className).toContain('MuiSnackbar-anchorOriginTopCenter');
    expect(mobileSnackbar.className).not.toContain('MuiSnackbar-anchorOriginBottomCenter');
    unmount();

    // 2. PC 1440px -> keeps original bottom-center anchor
    platform.license.getState = vi.fn().mockResolvedValue(pendingState);
    platform.license.recheck = vi.fn().mockResolvedValue(trialState);
    setResponsiveWidthOverrideForTests(1440);

    render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId('pending-zalo-check-btn')).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId('pending-zalo-check-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('web-guest-unlocked-toast')).toBeTruthy();
    });
    const pcSnackbar = screen.getByTestId('web-guest-unlocked-snackbar');
    expect(pcSnackbar.className).toContain('MuiSnackbar-anchorOriginBottomCenter');
    expect(pcSnackbar.className).not.toContain('MuiSnackbar-anchorOriginTopCenter');
  });

  it('completes multi-part Forgiving DXF edit & Apply round-trip via MiniCAD from Tablet PartLibrary while preserving quantity=7', async () => {
    const platform = await bootInMemoryWebPlatform();
    resetCadDrawing();
    setWebGuestLicenseState({ state: 'Active' });

    // Create a genuine 2-part DXF (Part 1: 100x80 at x=[0..100], Part 2: 120x60 at x=[200..320])
    const twoPartDxf = generateDxfContent([
      {
        id: 'poly-part-1',
        type: 'POLYLINE',
        layer: '0',
        color: '#FFFFFF',
        visible: true,
        locked: false,
        closed: true,
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 80 },
          { x: 0, y: 80 },
        ],
      },
      {
        id: 'poly-part-2',
        type: 'POLYLINE',
        layer: '0',
        color: '#FFFFFF',
        visible: true,
        locked: false,
        closed: true,
        vertices: [
          { x: 200, y: 0 },
          { x: 320, y: 0 },
          { x: 320, y: 60 },
          { x: 200, y: 60 },
        ],
      },
    ]);

    const vfsPath = await platform.files.ingestTextFile('two_parts_sheet.dxf', twoPartDxf);
    const { files: splitFiles, analysisResults } = await processAndSplitDxfFiles([vfsPath]);
    expect(splitFiles.length).toBe(2);
    expect(splitFiles[0].isFromMultiPart).toBe(true);
    expect(splitFiles[1].isFromMultiPart).toBe(true);

    // Customize Part 2 quantity to confirm Forgiving Apply preserves user settings
    splitFiles[1].quantity = 7;
    useQuoteStore.setState({
      files: splitFiles,
      dxfAnalysisResults: analysisResults,
    });

    setResponsiveWidthOverrideForTests(768);
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 768 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 900 });

    render(
      <MemoryRouter initialEntries={['/library']}>
        <Routes>
          <Route path="/library" element={<PartLibrary />} />
          <Route path="/cad" element={<MiniCad />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('partlibrary-tablet-minicad-btn-1')).toBeTruthy();
    });

    // Open MiniCAD on Part 2 from Tablet PartLibrary
    fireEvent.click(screen.getByTestId('partlibrary-tablet-minicad-btn-1'));
    const invDialog = await screen.findByRole('dialog', { name: 'DXF inventory' });
    fireEvent.click(within(invDialog).getByRole('button', { name: 'Mở chế độ tương thích (Forgiving DXF)' }));

    await waitFor(() => {
      expect(useEditorStore.getState().entities.size).toBeGreaterThanOrEqual(2);
    });

    // Edit Part 2 geometry in editor store (widen x=[200..320] -> x=[200..440], width 120 -> 240)
    const loadedEntities = useEditorStore.getState().getEntitiesArray();
    const part2Entity = loadedEntities.find(
      (e) => e.type === 'POLYLINE' && e.vertices.some((v) => v.x >= 300),
    );
    expect(part2Entity).toBeTruthy();
    act(() => {
      useEditorStore.getState().updateEntity(part2Entity!.id, {
        vertices: [
          { x: 200, y: 0 },
          { x: 440, y: 0 },
          { x: 440, y: 60 },
          { x: 200, y: 60 },
        ],
      });
    });

    // Apply back to Quote via MiniCAD Forgiving Apply -> updates Part 2 to 240mm, bumps editVersion, preserves quantity=7
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra thay đổi' }));
    const applyDialog = await screen.findByRole('dialog', { name: 'Apply vào báo giá' });
    fireEvent.click(within(applyDialog).getByRole('button', { name: 'Apply vào báo giá' }));

    await waitFor(() => {
      expect(screen.getByTestId('partlibrary-tablet-view')).toBeTruthy();
      const updatedFiles = useQuoteStore.getState().files;
      expect(updatedFiles.length).toBe(2);
      const widenedPart = updatedFiles.find(
        (f) => Math.round(f.metadata?.dimensions?.width || 0) === 240,
      );
      expect(widenedPart).toBeTruthy();
      expect(widenedPart?.editVersion).toBeGreaterThanOrEqual(1);
      expect(widenedPart?.quantity).toBe(7);
    });
  });

  it('positions Settings mobile Snackbars below Mobile Header (top-center) so 4-tab Bottom Nav is never obstructed, while keeping PC defaults', async () => {
    await bootInMemoryWebPlatform();
    setResponsiveWidthOverrideForTests(360);

    // Verify helper preserves desktop/PC anchorOrigin untouched
    expect(getMobileSafeSnackbarProps(false)).toEqual({
      anchorOrigin: { vertical: 'bottom', horizontal: 'left' },
    });
    expect(getMobileSafeSnackbarProps(true).anchorOrigin).toEqual({
      vertical: 'top',
      horizontal: 'center',
    });

    render(<MaterialStockTab />);
    await waitFor(() => {
      expect(screen.getByTestId('settings-materials-mobile-cards')).toBeTruthy();
    });
    const quickEditBtn = document.querySelector(
      '[data-testid^="settings-material-quick-edit-"]',
    ) as HTMLElement;
    fireEvent.click(quickEditBtn);
    await waitFor(() => {
      expect(screen.getByTestId('settings-material-quick-sheet')).toBeTruthy();
    });
    fireEvent.click(screen.getByTestId('settings-material-quick-save-btn'));
    await waitFor(() => {
      const snack = screen.getByTestId('settings-material-success-snackbar');
      expect(snack.className).toContain('MuiSnackbar-anchorOriginTopCenter');
      expect(snack.className).not.toContain('MuiSnackbar-anchorOriginBottomLeft');
    });
  });
});
