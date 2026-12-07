import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const exportMocks = vi.hoisted(() => ({
  generateAndSavePdf: vi.fn().mockResolvedValue(true),
  exportQuoteDetailToExcel: vi.fn().mockResolvedValue(true),
  generateAndSaveJobSheetPdf: vi.fn().mockResolvedValue(true),
  exportActiveNestingSheetToDxf: vi.fn().mockResolvedValue({ cancelled: false, path: 'sheet1.dxf' }),
  exportAllNestingSheetsToFolder: vi.fn().mockResolvedValue({ cancelled: false, folder: 'out', count: 2 }),
  exportCompositeNestingToDxf: vi.fn().mockResolvedValue({ cancelled: false, path: 'comp.dxf' }),
  generateVietQrDataUrl: vi.fn().mockResolvedValue('data:image/png;base64,VIETQR_MOCK'),
}));

vi.mock('@mui/x-data-grid/locales', () => ({ viVN: {}, enUS: {} }));
vi.mock('../../services/pdfService', () => ({
  generateAndSavePdf: exportMocks.generateAndSavePdf,
}));
vi.mock('../../services/excelExportService', () => ({
  exportQuoteDetailToExcel: exportMocks.exportQuoteDetailToExcel,
  exportBusinessReportToExcel: vi.fn().mockResolvedValue(true),
}));
vi.mock('../../services/jobSheetPdfService', () => ({
  generateAndSaveJobSheetPdf: exportMocks.generateAndSaveJobSheetPdf,
}));
vi.mock('../../services/nestingDxfExportService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/nestingDxfExportService')>();
  return {
    ...actual,
    exportActiveNestingSheetToDxf: exportMocks.exportActiveNestingSheetToDxf,
    exportAllNestingSheetsToFolder: exportMocks.exportAllNestingSheetsToFolder,
    exportCompositeNestingToDxf: exportMocks.exportCompositeNestingToDxf,
  };
});
vi.mock('../../services/vietQrService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/vietQrService')>();
  return {
    ...actual,
    generateVietQrDataUrl: exportMocks.generateVietQrDataUrl,
  };
});
vi.mock('../../components/Viewer/DxfThumbnail', () => ({
  default: () => <div data-testid="mock-dxf-thumb" />,
}));
vi.mock('../../components/Viewer/DxfViewer', () => ({
  default: () => <div data-testid="mock-dxf-viewer" />,
}));
vi.mock('../../components/Viewer/SvgViewer', () => ({
  default: ({ svgPath }: { svgPath: string }) => (
    <div data-testid="mock-svg-viewer" data-svg={svgPath} />
  ),
}));
vi.mock('../../components/mini-cad/MiniCadCanvas', () => ({
  MiniCadCanvas: () => <div data-testid="mock-minicad-canvas" />,
}));

import { initDatabase } from '@smart-cut/core/database/connection';
import { initFileService } from '@smart-cut/core/platform';
import { useI18n } from '../../i18n';
import { useQuoteStore } from '../../stores/quoteStore';
import { useEditorStore } from '../../lib/dxf-editor/store';
import {
  clearCadWorkspaceForTenantReset,
  getCadWorkspace,
} from '../../components/mini-cad/workspaceSession';
import {
  resetPlatformForTests,
  setAppPlatformForTests,
  setPlatformModeForTests,
  setWebCloudSyncManagerForTests,
} from '../index';
import { createWebSqliteDatabase } from '../web/WebSqliteDatabase';
import { WebFileService } from '../web/WebFileService';
import { CloudSyncManager } from '../web/CloudSyncManager';
import { WebLicenseService } from '../web/WebLicenseService';
import { createWebPlatform } from '../web/WebPlatform';
import { gzipDecompress, sha256Hex } from '../web/gzipUtils';
import {
  saveStoredSaasSession,
  setSaasApiBaseUrlForTests,
  type SaasMeResponse,
} from '../web/saasApiClient';
import {
  resetWebGuestModeForTests,
  setWebGuestLicenseState,
  subscribeWebAuthModal,
  type WebGuestPromptRequest,
} from '../../services/webGuestMode';
import {
  GUEST_SAMPLE_PARTS,
  loadThreeSamplePartsIntoQuote,
} from '../../services/guestSamplePartsService';
import PartLibrary from '../../pages/PartLibrary';
import Nesting from '../../pages/Nesting';
import Summary from '../../pages/Summary';
import MiniCad from '../../pages/MiniCad';
import DesktopCloudAuthDialog from '../../components/SaaS/DesktopCloudAuthDialog';
import SaasAuthGate from '../../components/SaaS/SaasAuthGate';
import SaasPendingZaloScreen from '../../components/SaaS/SaasPendingZaloScreen';
import PreviewDialog from '../../components/Dialogs/PreviewDialog';
import { PlotModal } from '../../components/mini-cad/PlotModal';
import { getLayerDocument } from '../../components/mini-cad/layerDocument';
import { getCadAuxDocument } from '../../components/mini-cad/cadEntities';
import { getWebCloudSyncManager } from '../web/WebPlatform';
import { loadStoredSaasSession } from '../web/saasApiClient';
import CompanyTab from '../../components/Settings/CompanyTab';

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
  setAppPlatformForTests(platform);
  // Seed Vietnamese bank settings so VietQR WOULD render unless blocked by Guest mode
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

describe('SmartCut Web SaaS Guest Mode (Anti-DOM-Leak, MiniCAD Export Locks, Phone-Only Register, 2-Col PC Zalo, Draft Carry-Over & Tenant Isolation)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useI18n.getState().setLanguage('vi');
    useQuoteStore.getState().resetQuote();
    clearCadWorkspaceForTenantReset();
    resetWebGuestModeForTests();
    saveStoredSaasSession(null);
    setSaasApiBaseUrlForTests('http://mock-saas.local');
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    setSaasApiBaseUrlForTests(null);
    setWebCloudSyncManagerForTests(null);
    resetPlatformForTests();
    setPlatformModeForTests(null);
    resetWebGuestModeForTests();
    saveStoredSaasSession(null);
    localStorage.clear();
  });

  it('loads 3 valid built-in DXF sample parts into VFS & quoteStore for 1-click Guest trial', async () => {
    await bootInMemoryWebPlatform();
    expect(GUEST_SAMPLE_PARTS).toHaveLength(3);

    const { files } = await loadThreeSamplePartsIntoQuote();
    expect(files).toHaveLength(3);
    for (const f of files) {
      expect(f.path.startsWith('vfs://workspace/')).toBe(true);
      expect(f.metadata?.dimensions?.width).toBeGreaterThan(100);
      expect(f.metadata?.dimensions?.height).toBeGreaterThan(100);
      expect(f.metadata?.cutLength).toBeGreaterThan(400);
      expect(f.metadata?.pierceCount).toBeGreaterThanOrEqual(3);
      expect(f.materialGroup).toBeTruthy();
      expect(f.machine).toBeTruthy();
    }
    const store = useQuoteStore.getState();
    expect(store.files).toHaveLength(3);
    expect(store.client).not.toBeNull();
    expect(store.files.map((f) => f.quantity)).toEqual([4, 3, 5]);
  });

  it('masks ALL prices in PartLibrary DOM (anti-F12 leak) & blocks EditCostPanel in Web Guest mode, while Desktop renders real prices', async () => {
    await bootInMemoryWebPlatform();
    setWebGuestLicenseState({ state: 'NotActivated' });

    useQuoteStore.setState({
      files: [
        {
          id: 'part-canary-1',
          name: 'Ban_ma_canary.dxf',
          path: 'vfs://workspace/aaa/Ban_ma_canary.dxf',
          size: 512,
          quantity: 4,
          selected: true,
          materialGroup: 'Mild Steel',
          materialGrade: 'A36',
          materialThickness: 2.0,
          machine: 'default_laser',
          unitFabricationCost: 739150,
          totalFabricationCost: 2956600,
          metadata: {
            cutLength: 850,
            pierceCount: 5,
            area: 21600,
            dimensions: { width: 180, height: 120 },
          },
        },
      ],
    });

    const authRequests: WebGuestPromptRequest[] = [];
    const unsub = subscribeWebAuthModal((req) => authRequests.push(req));

    const { unmount } = render(
      <MemoryRouter>
        <PartLibrary />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('partlibrary-masked-grand-fab')).toBeInTheDocument();
    });

    // ZERO real price digits anywhere in DOM HTML or textContent!
    const html = document.body.innerHTML;
    expect(html).not.toContain('739,150');
    expect(html).not.toContain('739.150');
    expect(html).not.toContain('739150');
    expect(html).not.toContain('2,956,600');
    expect(html).not.toContain('2.956.600');
    expect(html).not.toContain('2956600');

    // Clicking Edit Cost MUST NOT open EditCostPanel and MUST open Auth modal!
    fireEvent.click(screen.getByTestId('partlibrary-edit-cost-btn'));
    expect(screen.queryByText('Edit Cost Breakdown')).not.toBeInTheDocument();
    expect(authRequests.some((r) => r.reason === 'edit_cost')).toBe(true);
    unsub();
    unmount();

    // Desktop Windows mode MUST show real prices with ZERO masking!
    setPlatformModeForTests('tauri');
    setWebGuestLicenseState({
      state: 'Trial',
      started_at: 1000,
      trial_end: 9999999999,
      days_left: 30,
    });
    render(
      <MemoryRouter>
        <PartLibrary />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(document.body.textContent).toMatch(/2[,.]956[,.]600/);
    });
    expect(screen.queryByTestId('partlibrary-masked-grand-fab')).not.toBeInTheDocument();
  });

  it('masks material cost in Nesting DOM & locks ALL DXF/JobSheet exports in Web Guest mode, while preserving SVG & utilization', async () => {
    await bootInMemoryWebPlatform();
    setWebGuestLicenseState({ state: 'NotActivated' });

    useQuoteStore.setState({
      files: [
        {
          id: 'part-nest-1',
          name: 'Mat_bich_D150.dxf',
          path: 'vfs://workspace/bbb/Mat_bich_D150.dxf',
          size: 512,
          quantity: 3,
          selected: true,
          materialGroup: 'Mild Steel',
          materialGrade: 'A36',
          materialThickness: 2.0,
          metadata: { cutLength: 900, pierceCount: 6, area: 14000, dimensions: { width: 150, height: 150 } },
        },
      ],
      nestingSvgUrl: 'blob:mock-nesting-svg',
      nestingResult: {
        stripWidth: 1200,
        stripHeight: 1500,
        utilization: 0.784,
        itemsPlaced: 3,
        placements: [],
        computationTimeSecs: 0.5,
        multiBinResult: {
          totalSheets: 2,
          overallUtilization: 0.784,
          unplacedItemIds: [],
          usableRemnantWidth: 600,
          usableRemnantHeight: 1220,
          bins: [
            { binIndex: 0, maxWidth: 2440, height: 1220, utilization: 0.8, itemsPlaced: 2, placements: [] },
            { binIndex: 1, maxWidth: 2440, height: 1220, utilization: 0.6, itemsPlaced: 1, placements: [] },
          ],
        },
      },
      materialCostsByType: [
        {
          materialGroup: 'Mild Steel',
          grade: 'A36',
          thickness: 2.0,
          area: 1.8,
          costPerM2: 2673833,
          totalCost: 4812900,
          stripWidth: 1200,
          stripHeight: 1500,
        },
      ],
    });

    const authRequests: WebGuestPromptRequest[] = [];
    const unsub = subscribeWebAuthModal((req) => authRequests.push(req));

    const { unmount } = render(
      <MemoryRouter>
        <Nesting />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('nesting-masked-material-cost')).toBeInTheDocument();
    });

    // Utilization & area ARE shown, while real material cost is NEVER in DOM!
    expect(document.body.textContent).toContain('78.4%');
    expect(document.body.textContent).toContain('1.8 m²');
    expect(document.body.innerHTML).not.toContain('4,812,900');
    expect(document.body.innerHTML).not.toContain('4.812.900');
    expect(document.body.innerHTML).not.toContain('4812900');

    // Clicking DXF Export and JobSheet Export MUST block & open Auth modal
    fireEvent.click(screen.getByTestId('nesting-export-dxf-btn'));
    fireEvent.click(screen.getByTestId('nesting-export-jobsheet-btn'));

    expect(exportMocks.exportActiveNestingSheetToDxf).not.toHaveBeenCalled();
    expect(exportMocks.exportAllNestingSheetsToFolder).not.toHaveBeenCalled();
    expect(exportMocks.exportCompositeNestingToDxf).not.toHaveBeenCalled();
    expect(exportMocks.generateAndSaveJobSheetPdf).not.toHaveBeenCalled();
    expect(authRequests.map((r) => r.reason)).toEqual(['export_dxf', 'export_jobsheet']);

    unsub();
    unmount();

    // Desktop mode shows real material cost cleanly
    setPlatformModeForTests('tauri');
    render(
      <MemoryRouter>
        <Nesting />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(document.body.textContent).toMatch(/4[,.]812[,.]900/);
    });
    expect(screen.queryByTestId('nesting-masked-material-cost')).not.toBeInTheDocument();
  });

  it('masks ALL prices & VietQR in Summary DOM, blocks all 5 export/edit actions + saveCurrentQuote, stays masked in PendingZalo, and unlocks in-place when approved', async () => {
    await bootInMemoryWebPlatform();
    setWebGuestLicenseState({ state: 'NotActivated' });

    useQuoteStore.setState({
      client: { id: 'cash_sales', name: 'KHÁCH LẺ', company: 'KHÁCH LẺ' },
      files: [
        {
          id: 'sum-part-1',
          name: 'Ke_goc_L.dxf',
          path: 'vfs://workspace/ccc/Ke_goc_L.dxf',
          size: 256,
          quantity: 5,
          selected: true,
          materialGroup: 'Mild Steel',
          materialGrade: 'A36',
          materialThickness: 2.0,
          unitFabricationCost: 246900,
          totalFabricationCost: 1234500,
          metadata: { cutLength: 700, pierceCount: 3, area: 16800, dimensions: { width: 200, height: 140 } },
        },
      ],
      materialCostsByType: [
        {
          materialGroup: 'Mild Steel',
          grade: 'A36',
          thickness: 2.0,
          area: 1.5,
          costPerM2: 2304467,
          totalCost: 3456700,
          stripWidth: 1000,
          stripHeight: 1500,
        },
      ],
    });

    const authRequests: WebGuestPromptRequest[] = [];
    const unsub = subscribeWebAuthModal((req) => authRequests.push(req));
    const clipWriteSpy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: clipWriteSpy },
      configurable: true,
    });

    render(
      <MemoryRouter>
        <Summary />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('summary-guest-unlock-card')).toBeInTheDocument();
    });
    expect(screen.getByTestId('summary-guest-unlock-card')).toHaveTextContent(
      /Vui lòng đăng ký qua SĐT Zalo \(Miễn phí trải nghiệm sớm - Đầy đủ tính năng\) để xem báo giá chi tiết & xuất file/i,
    );

    // Anti-DOM-leak assertion: NONE of the real prices or VietQR may exist in DOM!
    const guestHtml = document.body.innerHTML;
    for (const leaked of ['246,900', '246.900', '1,234,500', '1.234.500', '3,456,700', '3.456.700', '4,691,200', '4.691.200', '5,160,320', '5.160.320']) {
      expect(guestHtml).not.toContain(leaked);
    }
    expect(screen.queryByAltText('VietQR NAPAS 247')).not.toBeInTheDocument();
    expect(exportMocks.generateVietQrDataUrl).not.toHaveBeenCalled();

    // All 5 export/edit actions blocked & open Auth Modal
    fireEvent.click(screen.getByTestId('summary-save-pdf-btn'));
    fireEvent.click(screen.getByTestId('summary-copy-zalo-btn'));
    fireEvent.click(screen.getByTestId('summary-export-excel-btn'));
    fireEvent.click(screen.getByTestId('summary-export-jobsheet-btn'));
    fireEvent.click(screen.getByTestId('summary-edit-cost-btn'));

    expect(exportMocks.generateAndSavePdf).not.toHaveBeenCalled();
    expect(clipWriteSpy).not.toHaveBeenCalled();
    expect(exportMocks.exportQuoteDetailToExcel).not.toHaveBeenCalled();
    expect(exportMocks.generateAndSaveJobSheetPdf).not.toHaveBeenCalled();
    expect(screen.queryByText('Edit Cost Breakdown')).not.toBeInTheDocument();
    expect(authRequests.map((r) => r.reason)).toEqual([
      'export_pdf',
      'copy_zalo',
      'export_excel',
      'export_jobsheet',
      'edit_cost',
    ]);

    // Defense-in-depth: direct store saveCurrentQuote() also rejects while Guest!
    await expect(useQuoteStore.getState().saveCurrentQuote('bypass')).rejects.toThrow(
      /đăng ký qua SĐT Zalo/i,
    );

    // Transition to PendingZalo preview -> STILL masked & locked!
    act(() => {
      setWebGuestLicenseState({
        state: 'PendingZalo',
        zalo_verify_code: 'SC-ABCD',
        zalo_contact_phone: '0377472967',
        phone_display: '0912345678',
        company_name: 'Xưởng Test',
      });
    });
    expect(screen.getByTestId('summary-guest-unlock-card')).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain('1,234,500');
    expect(document.body.innerHTML).not.toContain('1.234.500');

    // Admin approves Zalo -> license becomes Trial -> SAME mounted Summary immediately unlocks real prices & VietQR!
    act(() => {
      setWebGuestLicenseState({
        state: 'Trial',
        started_at: 1000,
        trial_end: 9999999999,
        days_left: 30,
      });
    });

    await waitFor(() => {
      expect(screen.queryByTestId('summary-guest-unlock-card')).not.toBeInTheDocument();
      expect(document.body.textContent).toMatch(/1[,.]234[,.]500/);
      expect(document.body.textContent).toMatch(/3[,.]456[,.]700/);
      expect(screen.getByAltText('VietQR NAPAS 247')).toBeInTheDocument();
    });
    expect(exportMocks.generateVietQrDataUrl).toHaveBeenCalled();
    unsub();
  });

  it('allows full 2D drawing & Add-to-Quote in MiniCAD Guest mode while blocking ALL external DXF/PDF export paths (buttons, Ctrl+S, command line SAVE/EXPORT*, Close dialog, Plot PDF)', async () => {
    const platform = await bootInMemoryWebPlatform();
    setWebGuestLicenseState({ state: 'NotActivated' });

    const saveTargetSpy = vi.spyOn(platform.dialogs, 'pickSaveTargetPath');
    const createSelectedSpy = vi.spyOn(platform.files, 'createCadSelectedCopy');

    const authRequests: WebGuestPromptRequest[] = [];
    const unsub = subscribeWebAuthModal((req) => authRequests.push(req));

    render(
      <MemoryRouter initialEntries={['/cad']}>
        <MiniCad />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('minicad-guest-auth-btn')).toBeInTheDocument();

    // Draw a 100x60 rectangle using CAD command line (full 2D drawing works for Guest!)
    const cmdInput = screen.getByLabelText('CAD command');
    const submitCmd = (cmd: string) => {
      fireEvent.change(cmdInput, { target: { value: cmd } });
      fireEvent.submit(cmdInput.closest('form')!);
    };
    submitCmd('REC');
    submitCmd('0,0');
    submitCmd('100,60');

    expect(useEditorStore.getState().entities.size).toBeGreaterThan(0);

    // 1. All 4 toolbar export buttons blocked & open Auth modal
    fireEvent.click(screen.getByLabelText('Save DXF'));
    fireEvent.click(screen.getByLabelText('Save DXF As'));
    fireEvent.click(screen.getByLabelText('Export DXF copy'));
    fireEvent.click(screen.getByLabelText('Export Forgiving DXF'));
    expect(authRequests.length).toBe(4);

    // 2. Keyboard shortcuts Ctrl+S and Ctrl+Shift+S blocked
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true, shiftKey: true });
    expect(authRequests.length).toBe(6);

    // 3. Typed command line SAVE, SAVEAS, EXPORTCOPY, EXPORTFORGIVING, EXPORTDXF all blocked
    submitCmd('SAVE');
    submitCmd('SAVEAS');
    submitCmd('EXPORTCOPY');
    submitCmd('EXPORTFORGIVING');
    submitCmd('EXPORTDXF');
    expect(authRequests.length).toBe(11);

    // 4. Tab Close Dialog Save & Export copy & close both blocked
    const activeTabId = getCadWorkspace().id;
    const closeBtn = document.querySelector<HTMLButtonElement>('.cad-tab-close');
    expect(activeTabId).toBeTruthy();
    if (closeBtn) {
      fireEvent.click(closeBtn);
      await waitFor(() => {
        expect(screen.getByRole('dialog', { name: 'Đóng bản vẽ có thay đổi' })).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole('button', { name: /🔒 Save/i }));
      expect(authRequests.length).toBe(12);

      // Reopen close dialog and test Export copy & close
      fireEvent.click(closeBtn);
      await waitFor(() => {
        expect(screen.getByRole('dialog', { name: 'Đóng bản vẽ có thay đổi' })).toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole('button', { name: /🔒 Export copy & close/i }));
      expect(authRequests.length).toBe(13);
    }

    // 5. Plot PDF Modal (Ctrl+P -> Export PDF) blocked
    fireEvent.keyDown(window, { key: 'p', ctrlKey: true });
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Plot / Export PDF' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /🔒 Export PDF/i }));
    expect(authRequests.length).toBe(14);
    // PlotModal MUST auto-close before opening Auth Modal so the Auth Modal is never trapped behind z-index 1500
    expect(screen.queryByRole('button', { name: 'Đóng' })).not.toBeInTheDocument();

    // Confirm ZERO external file save/export calls ever executed!
    expect(saveTargetSpy).not.toHaveBeenCalled();
    expect(createSelectedSpy).not.toHaveBeenCalled();
    expect(authRequests.every((r) => r.reason === 'minicad_export')).toBe(true);

    // 6. "Kiểm tra part" (Add to Quote flow) STILL WORKS for Guest!
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra part' }));
    await waitFor(() => {
      expect(screen.getByText(/Thêm 1 part vào báo giá/i)).toBeInTheDocument();
    });

    unsub();
  });

  it('removes Email field from BOTH Web SaasAuthGate & DesktopCloudAuthDialog Register forms, preserves Legacy Email Login, and renders 2-Column PC Pending Zalo Modal with Close-to-Preview', async () => {
    setPlatformModeForTests('web');
    const fakeLogin = vi.fn().mockResolvedValue({
      access_token: 'tok_legacy',
      user: { id: 'u_old', email: 'old-client@workshop.vn', company_name: 'Xưởng Email Cũ', phone: null },
      license: {
        key: 'SCQ-OLD-001',
        plan: 'subscription_1y',
        status: 'Active',
        issued_at: 1000,
        expires_at: 9999999999,
        days_left: 365,
        revoked: false,
      },
      workspace: {
        id: 'ws_old',
        db_revision: 3,
        db_sha256: null,
        db_size_bytes: 0,
        storage_used_bytes: 0,
        storage_quota_bytes: 524_288_000,
        updated_at: 1000,
      },
      server_time: 1000,
    });
    setWebCloudSyncManagerForTests({
      loginAccount: fakeLogin,
      registerAccount: vi.fn(),
    } as unknown as CloudSyncManager);

    const onAuthenticated = vi.fn();
    const { unmount: unmountAuth } = render(
      <SaasAuthGate asDialog open initialTab="register" onAuthenticated={onAuthenticated} onClose={() => {}} />,
    );

    // Register form MUST have ONLY Company + Phone + Password + Confirm Password (ZERO Email field!)
    expect(screen.getByTestId('saas-reg-company')).toBeInTheDocument();
    expect(screen.getByTestId('saas-reg-phone')).toBeInTheDocument();
    expect(screen.getByTestId('saas-reg-password')).toBeInTheDocument();
    expect(screen.getByTestId('saas-reg-confirm-password')).toBeInTheDocument();
    expect(screen.queryByTestId('saas-reg-email')).not.toBeInTheDocument();

    // Legacy Email login MUST still work on Login tab
    fireEvent.click(screen.getByTestId('saas-tab-login'));
    fireEvent.change(screen.getByTestId('saas-login-email'), {
      target: { value: 'old-client@workshop.vn' },
    });
    fireEvent.change(screen.getByTestId('saas-login-password'), {
      target: { value: 'LegacyPass#2025' },
    });
    fireEvent.click(screen.getByTestId('saas-login-submit'));
    await waitFor(() => expect(fakeLogin).toHaveBeenCalledTimes(1));
    expect(fakeLogin).toHaveBeenCalledWith({
      identifier: 'old-client@workshop.vn',
      password: 'LegacyPass#2025',
    });
    unmountAuth();

    // DesktopCloudAuthDialog Register tab also MUST NOT have an Email input
    setPlatformModeForTests('tauri');
    const { unmount: unmountDesk } = render(<DesktopCloudAuthDialog open onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('desktop-cloud-tab-register'));
    expect(screen.getByTestId('desktop-cloud-reg-company')).toBeInTheDocument();
    expect(screen.getByTestId('desktop-cloud-reg-phone')).toBeInTheDocument();
    expect(screen.queryByTestId('desktop-cloud-reg-email')).not.toBeInTheDocument();
    unmountDesk();

    // 2-Column PC Pending Zalo Dialog check
    setPlatformModeForTests('web');
    const onCloseToPreview = vi.fn();
    render(
      <SaasPendingZaloScreen
        asDialog
        open
        disableInternalPoll
        zaloVerifyCode="SC-8K2P"
        zaloContactPhone="0377472967"
        phoneDisplay="0912345678"
        companyName="Xưởng Cơ Khí PC"
        onVerified={() => {}}
        onLoggedOut={() => {}}
        onCloseToPreview={onCloseToPreview}
      />,
    );

    expect(screen.getByTestId('pending-zalo-two-col')).toBeInTheDocument();
    expect(screen.getByTestId('pending-zalo-col-pc')).toHaveTextContent(/Ctrl\+V/i);
    expect(screen.getByTestId('pending-zalo-copy-open-btn')).toHaveTextContent(
      /Copy tin nhắn mẫu & Mở Zalo 0377\.472\.967/i,
    );
    expect(screen.getByTestId('pending-zalo-col-mobile')).toHaveTextContent(
      /Quét QR bằng Zalo trên điện thoại → chỉ cần nhắn đúng mã\s*SC-8K2P\s*rồi bấm Gửi/i,
    );
    expect(screen.getByRole('img', { name: /Zalo QR 0377472967/i })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('pending-zalo-close-preview-btn'));
    expect(onCloseToPreview).toHaveBeenCalledTimes(1);
  });

  it('carries over Guest quote draft + VFS + SQLite + MiniCAD seamlessly across Register -> PendingZalo -> Admin Approval -> Cloud Sync, wipes completely on Logout, and never mixes Guest data into existing Cloud accounts', async () => {
    setPlatformModeForTests('web');

    interface UserRec {
      id: string;
      phone: string;
      password: string;
      company: string;
      wid: string;
      approved: boolean;
      dbRevision: number;
      dbGzBytes: Uint8Array | null;
      dbSha256: string | null;
      files: Map<string, Uint8Array>;
    }
    const users = new Map<string, UserRec>();
    const tokens = new Map<string, string>();

    const toMe = (u: UserRec): SaasMeResponse => {
      const nowSec = Math.floor(Date.now() / 1000);
      return {
        user: {
          id: u.id,
          email: null,
          company_name: u.company,
          phone: u.phone,
          phone_e164: `+84${u.phone.slice(1)}`,
          phone_display: u.phone,
          lead_status: u.approved ? 'trial_active' : 'pending_zalo',
        },
        license: {
          key: `SCQ-WEB-${u.id}`,
          plan: u.approved ? 'trial_30d' : 'trial_pending',
          status: u.approved ? 'Trial' : 'PendingZalo',
          issued_at: nowSec,
          expires_at: u.approved ? nowSec + 30 * 86400 : nowSec,
          days_left: u.approved ? 30 : 0,
          revoked: false,
        },
        verification: {
          status: u.approved ? 'verified' : 'pending_zalo',
          zalo_verify_code: 'SC-55AB',
          zalo_contact_phone: '0377472967',
          verified_at: u.approved ? nowSec : null,
        },
        workspace: {
          id: u.wid,
          db_revision: u.dbRevision,
          db_sha256: u.dbSha256,
          db_size_bytes: u.dbGzBytes?.byteLength ?? 0,
          storage_used_bytes: u.dbGzBytes?.byteLength ?? 0,
          storage_quota_bytes: 524_288_000,
          updated_at: nowSec,
        },
        server_time: nowSec,
      };
    };

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      if (url.pathname === '/saas/auth/register' && req.method === 'POST') {
        const body = (await req.json()) as { phone: string; password: string; company_name: string };
        const rec: UserRec = {
          id: `u_${users.size + 1}`,
          phone: body.phone,
          password: body.password,
          company: body.company_name,
          wid: `ws_guest_carry_${users.size + 1}`,
          approved: false, // Real production starts at PendingZalo!
          dbRevision: 0,
          dbGzBytes: null,
          dbSha256: null,
          files: new Map(),
        };
        users.set(rec.phone, rec);
        const tok = `tok_${rec.wid}`;
        tokens.set(tok, rec.phone);
        return Response.json({ access_token: tok, ...toMe(rec) }, { status: 201 });
      }
      if (url.pathname === '/saas/auth/login' && req.method === 'POST') {
        const body = (await req.json()) as { identifier: string; password: string };
        const rec = users.get(body.identifier);
        if (!rec || rec.password !== body.password) {
          return Response.json({ error: 'invalid_credentials' }, { status: 401 });
        }
        const tok = `tok_${rec.wid}`;
        tokens.set(tok, rec.phone);
        return Response.json({ access_token: tok, ...toMe(rec) }, { status: 200 });
      }
      const auth = req.headers.get('Authorization') || '';
      const phone = tokens.get(auth.replace(/^Bearer\s+/i, '').trim());
      const rec = phone ? users.get(phone) : undefined;
      if (!rec) return Response.json({ error: 'invalid_token' }, { status: 401 });

      if (url.pathname === '/saas/me') {
        return Response.json(toMe(rec));
      }
      const fileMatch = /^\/saas\/workspace\/files\/([0-9a-f]{64})$/.exec(url.pathname);
      if (fileMatch) {
        const sha = fileMatch[1];
        if (req.method === 'PUT') {
          if (!rec.approved) return Response.json({ error: 'pending_zalo_verification' }, { status: 403 });
          const bytes = new Uint8Array(await req.arrayBuffer());
          rec.files.set(sha, bytes);
          return Response.json({ ok: true, sha256: sha, size_bytes: bytes.byteLength, deduplicated: false, storage_used_bytes: bytes.byteLength });
        }
        if (req.method === 'GET') {
          const b = rec.files.get(sha);
          if (!b) return Response.json({ error: 'file_not_found' }, { status: 404 });
          return new Response(b.slice().buffer, { status: 200 });
        }
      }
      if (url.pathname === '/saas/workspace/db' && req.method === 'PUT') {
        if (!rec.approved) return Response.json({ error: 'pending_zalo_verification' }, { status: 403 });
        const bytes = new Uint8Array(await req.arrayBuffer());
        rec.dbRevision += 1;
        rec.dbGzBytes = bytes;
        rec.dbSha256 = await sha256Hex(bytes);
        return Response.json({
          ok: true,
          db_revision: rec.dbRevision,
          db_sha256: rec.dbSha256,
          db_size_bytes: bytes.byteLength,
          storage_used_bytes: bytes.byteLength,
          updated_at: Math.floor(Date.now() / 1000),
        });
      }
      if (url.pathname === '/saas/workspace/db' && req.method === 'GET') {
        if (!rec.dbGzBytes) return Response.json({ error: 'workspace_db_empty' }, { status: 404 });
        return new Response(rec.dbGzBytes.slice().buffer, {
          status: 200,
          headers: {
            'Content-Type': 'application/gzip',
            'X-DB-Revision': String(rec.dbRevision),
            'X-DB-Sha256': rec.dbSha256 || '',
          },
        });
      }
      return Response.json({ error: 'not_found' }, { status: 404 });
    }) as typeof fetch;

    const db = await createWebSqliteDatabase({
      disableIndexedDb: true,
      locateFile: () => sqlWasmPath,
    });
    const vfs = new WebFileService({ disableIndexedDb: true });
    initDatabase(db);
    initFileService(vfs);

    const sync = new CloudSyncManager(db, vfs, {
      debounceMs: 5000,
      onRemoteDataApplied: async (opts) => {
        const store = useQuoteStore.getState();
        const hasActiveDraft =
          store.files.length > 0 || store.client !== null || store.currentQuoteId !== null;
        if (opts?.resetDraft || !hasActiveDraft) {
          store.resetQuote();
        }
        if (opts?.resetDraft) {
          clearCadWorkspaceForTenantReset();
        }
      },
    });
    const lic = new WebLicenseService(sync);

    // --- STEP A: Guest works locally (VFS DXF + SQLite custom client + active nested quote draft + MiniCAD drawing) ---
    const guestDxf = GUEST_SAMPLE_PARTS[0].dxfContent;
    const guestVfsPath = await vfs.ingestTextFile('guest_flange.dxf', guestDxf);
    await db.execute(
      `INSERT INTO clients (id, company_name, phone, quote_prefix) VALUES ('cli_guest_1', 'Khách Hàng Guest A', '0988777666', 'KG')`,
    );
    useQuoteStore.setState({
      client: { id: 'cli_guest_1', name: 'Khách Hàng Guest A', company: 'Khách Hàng Guest A' },
      files: [
        {
          id: 'draft-f1',
          name: 'guest_flange.dxf',
          path: guestVfsPath,
          size: guestDxf.length,
          quantity: 4,
          selected: true,
          unitFabricationCost: 150000,
          totalFabricationCost: 600000,
        },
      ],
      materialCostsByType: [
        {
          materialGroup: 'Mild Steel',
          grade: 'A36',
          thickness: 2,
          area: 1.2,
          costPerM2: 500000,
          totalCost: 600000,
          stripWidth: 1000,
          stripHeight: 1200,
        },
      ],
    });
    useEditorStore.getState().addEntity({
      id: 'cad-line-guest-1',
      type: 'LINE',
      layer: '0',
      color: '#ffffff',
      visible: true,
      locked: false,
      start: { x: 0, y: 0 },
      end: { x: 120, y: 0 },
    });

    // --- STEP B: Guest registers by VN phone -> PendingZalo -> EVERYTHING preserved! ---
    const auth = await sync.registerAccount({
      phone: '0912345678',
      password: 'GuestPassword#2026',
      company_name: 'Xưởng Laser Guest Mới',
    });
    expect(auth.license.status).toBe('PendingZalo');
    expect(sync.getState().status).toBe('readonly');
    expect(sync.shouldWarnBeforeUnload()).toBe(false);

    // Draft quote, VFS file, SQLite client, and MiniCAD drawing MUST ALL STILL BE PRESENT!
    expect(useQuoteStore.getState().files).toHaveLength(1);
    expect(useQuoteStore.getState().files[0].totalFabricationCost).toBe(600000);
    expect(await vfs.readTextFile(guestVfsPath)).toBe(guestDxf);
    expect(
      await db.query<{ company_name: string }>('SELECT company_name FROM clients WHERE id = ?', ['cli_guest_1']),
    ).toEqual([{ company_name: 'Khách Hàng Guest A' }]);
    expect(useEditorStore.getState().entities.has('cad-line-guest-1')).toBe(true);

    // --- STEP C: Admin approves Zalo -> recheck() unlocks Trial in Local-First mode (ZERO cloud uploads!) ---
    const userRec = users.get('0912345678')!;
    userRec.approved = true;
    const nextLic = await lic.recheck();
    expect(nextLic.state).toBe('Trial');
    expect(sync.getState().status).toBe('local');
    expect(sync.getState().revision).toBe(0);

    // Local-First PDPL guarantee: ZERO workshop files or DB bytes were pushed to server!
    expect(userRec.files.size).toBe(0);
    expect(userRec.dbRevision).toBe(0);
    expect(userRec.dbGzBytes).toBeNull();
    // Guest's local SQLite client, VFS DXF, quote draft & MiniCAD drawing remain 100% intact locally!
    expect(
      await db.query<{ company_name: string }>('SELECT company_name FROM clients WHERE id = ?', ['cli_guest_1']),
    ).toEqual([{ company_name: 'Khách Hàng Guest A' }]);
    expect(await vfs.readTextFile(guestVfsPath)).toBe(guestDxf);
    expect(useQuoteStore.getState().files[0].id).toBe('draft-f1');
    expect(useEditorStore.getState().entities.has('cad-line-guest-1')).toBe(true);

    // --- STEP D: Normal Logout signs out license session WITHOUT deleting local workshop data! ---
    const afterLogout = await lic.deactivate();
    expect(afterLogout.state).toBe('NotActivated');
    expect(localStorage.getItem('smartcut_saas_active_workspace_id')).toBeNull();
    expect(
      await db.query<{ company_name: string }>('SELECT company_name FROM clients WHERE id = ?', ['cli_guest_1']),
    ).toEqual([{ company_name: 'Khách Hàng Guest A' }]);
    expect(await vfs.readTextFile(guestVfsPath)).toBe(guestDxf);

    // --- STEP E: Explicit Shared-PC Wipe (`wipeLocalBrowserDataConfirmed`) clears SQLite, VFS, quoteStore & MiniCAD ---
    await sync.wipeLocalBrowserDataConfirmed();
    expect(
      await db.query<{ id: string }>('SELECT id FROM clients WHERE id = ?', ['cli_guest_1']),
    ).toEqual([]);
    await expect(vfs.readTextFile(guestVfsPath)).rejects.toThrow();
    expect(useQuoteStore.getState().files).toEqual([]);
    expect(useQuoteStore.getState().client).toBeNull();
    expect(useEditorStore.getState().entities.size).toBe(0);

    sync.dispose();
  });

  it('masks real fabrication costs inside PreviewDialog Cost Detail tab on Web Guest (anti-DOM-leak) while showing them on Desktop Tauri', () => {
    setPlatformModeForTests('web');
    setWebGuestLicenseState({ state: 'NotActivated' });

    const sampleFile = {
      id: 'preview-leak-1',
      name: 'secret_part.dxf',
      path: 'vfs://preview/secret_part.dxf',
      size: 120,
      quantity: 3,
      unitFabricationCost: 432198.75,
      totalFabricationCost: 1296596.25,
      selected: true,
    };

    const { rerender } = render(
      <PreviewDialog file={sampleFile} open onClose={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole('tab', { name: /Cost Detail/i }));
    expect(screen.getByTestId('preview-dialog-cost-locked')).toBeInTheDocument();
    expect(document.body.textContent || '').not.toContain('432198');
    expect(document.body.textContent || '').not.toContain('1296596');
    expect(document.body.textContent || '').not.toContain('$0.00');

    // Desktop Tauri must NEVER mask prices inside PreviewDialog
    setPlatformModeForTests('tauri');
    setWebGuestLicenseState({ state: 'NotActivated' });
    rerender(<PreviewDialog file={sampleFile} open onClose={vi.fn()} />);

    expect(screen.queryByTestId('preview-dialog-cost-locked')).not.toBeInTheDocument();
    expect(document.body.textContent || '').toContain('432198.75');
    expect(document.body.textContent || '').toContain('1296596.25');
  });

  it('closes PlotModal before opening Web Auth Modal when Guest clicks Export PDF, and keeps Auth/PendingZalo dialogs above MiniCAD z-index (1500)', () => {
    setPlatformModeForTests('web');
    setWebGuestLicenseState({ state: 'NotActivated' });

    const requests: WebGuestPromptRequest[] = [];
    const unsub = subscribeWebAuthModal((req) => requests.push(req));
    const onClosePlot = vi.fn();

    const entities = new Map([
      [
        'l1',
        {
          id: 'l1',
          type: 'LINE' as const,
          layer: '0',
          color: '#ffffff',
          visible: true,
          locked: false,
          start: { x: 0, y: 0 },
          end: { x: 100, y: 0 },
        },
      ],
    ]);

    render(
      <PlotModal
        open
        entities={entities}
        layerDoc={getLayerDocument(entities)}
        auxDoc={getCadAuxDocument(entities)}
        drawingTitle="Guest_Part"
        onClose={onClosePlot}
      />,
    );

    const exportBtn = screen.getByRole('button', { name: /Export PDF/i });
    fireEvent.click(exportBtn);

    expect(onClosePlot).toHaveBeenCalledTimes(1);
    expect(requests.at(-1)?.reason).toBe('minicad_export');

    // Verify SaasAuthGate dialog renders above MiniCAD .cad-modal-backdrop (z-index: 1500)
    render(<SaasAuthGate asDialog open onClose={vi.fn()} onAuthenticated={vi.fn()} />);
    const authDialog = screen.getByTestId('saas-auth-gate');
    expect(Number(window.getComputedStyle(authDialog).zIndex)).toBeGreaterThan(1500);
    unsub();
  });

  it('preserves MiniCAD-only Guest draftSessionId across registration (even when QuoteStore is empty) and auto-syncs when approval arrives via WebLicenseService.getState()', async () => {
    await bootInMemoryWebPlatform();
    const syncMgr = getWebCloudSyncManager()!;
    const lic = new WebLicenseService(syncMgr);

    let approved = false;
    let dbRevision = 0;
    let uploadedDbBytes: Uint8Array | null = null;
    const nowSec = Math.floor(Date.now() / 1000);

    const buildMe = (): SaasMeResponse => ({
      user: {
        id: 'u_cad_only',
        email: null,
        company_name: 'Xưởng MiniCAD Guest',
        phone: '0933445566',
        phone_e164: '+84933445566',
        phone_display: '0933445566',
        lead_status: approved ? 'trial_active' : 'pending_zalo',
      },
      license: {
        key: 'SCQ-WEB-CADONLY',
        plan: approved ? 'trial_30d' : 'trial_pending',
        status: approved ? 'Trial' : 'PendingZalo',
        issued_at: nowSec,
        expires_at: approved ? nowSec + 30 * 86400 : nowSec,
        days_left: approved ? 30 : 0,
        revoked: false,
      },
      verification: {
        status: approved ? 'verified' : 'pending_zalo',
        zalo_verify_code: 'SC-CAD1',
        zalo_contact_phone: '0377472967',
        verified_at: approved ? nowSec : null,
      },
      workspace: {
        id: 'ws_cad_only',
        db_revision: dbRevision,
        db_sha256: null,
        db_size_bytes: uploadedDbBytes?.byteLength ?? 0,
        storage_used_bytes: uploadedDbBytes?.byteLength ?? 0,
        storage_quota_bytes: 524_288_000,
        updated_at: nowSec,
      },
      server_time: nowSec,
    });

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      if (url.pathname === '/saas/auth/register' && req.method === 'POST') {
        return Response.json({ access_token: 'tok_cad_only', ...buildMe() }, { status: 201 });
      }
      if (url.pathname === '/saas/me') {
        return Response.json(buildMe());
      }
      if (url.pathname === '/saas/workspace/db' && req.method === 'PUT') {
        uploadedDbBytes = new Uint8Array(await req.arrayBuffer());
        dbRevision += 1;
        return Response.json({
          ok: true,
          db_revision: dbRevision,
          db_sha256: await sha256Hex(uploadedDbBytes),
          db_size_bytes: uploadedDbBytes.byteLength,
          storage_used_bytes: uploadedDbBytes.byteLength,
          updated_at: nowSec,
        });
      }
      return Response.json({ error: 'not_found' }, { status: 404 });
    }) as typeof fetch;

    // Guest starts with EMPTY QuoteStore and opens MiniCAD bound to initial draftSessionId
    useQuoteStore.getState().resetQuote();
    const initialDraftId = useQuoteStore.getState().draftSessionId;
    expect(useQuoteStore.getState().files).toEqual([]);
    expect(useQuoteStore.getState().client).toBeNull();

    // Register from MiniCAD -> PendingZalo -> draftSessionId MUST NOT regenerate!
    await syncMgr.registerAccount({
      phone: '0933445566',
      password: 'Password#2026',
      company_name: 'Xưởng MiniCAD Guest',
    });
    expect(useQuoteStore.getState().draftSessionId).toBe(initialDraftId);
    expect(syncMgr.getState().status).toBe('readonly');

    // Simulate >30s elapsed (user returned from Zalo tab -> visibilitychange calls getState())
    approved = true;
    const stored = loadStoredSaasSession()!;
    saveStoredSaasSession({ ...stored, fetchedAtMs: Date.now() - 60_000 });

    const freshState = await lic.getState();
    expect(freshState.state).toBe('Trial');
    // Local-First: transitions cleanly from 'readonly' to 'local' with ZERO cloud PUT uploads!
    expect(syncMgr.getState().status).toBe('local');
    expect(syncMgr.getState().revision).toBe(0);
    expect(dbRevision).toBe(0);
    expect(useQuoteStore.getState().draftSessionId).toBe(initialDraftId);
  });

  it('prevents tenant data leakage across 401 session expiry and multi-tab logout (StorageEvent wipes Tab 2 RAM DB/VFS/QuoteStore/MiniCAD)', async () => {
    const platform = await bootInMemoryWebPlatform();
    const syncMgr = getWebCloudSyncManager()!;

    // Seed an active authenticated session in Tab 2
    const nowSec = Math.floor(Date.now() / 1000);
    const wsId = 'ws_tenant_secret';
    const meA: SaasMeResponse = {
      user: { id: 'u_a', email: null, company_name: 'Xưởng Mật A', phone: '0911223344' },
      license: {
        key: 'SCQ-A',
        plan: 'trial_30d',
        status: 'Trial',
        issued_at: nowSec,
        expires_at: nowSec + 86400 * 30,
        days_left: 30,
        revoked: false,
      },
      workspace: {
        id: wsId,
        db_revision: 1,
        db_sha256: null,
        db_size_bytes: 0,
        storage_used_bytes: 0,
        storage_quota_bytes: 524_288_000,
        updated_at: nowSec,
      },
      server_time: nowSec,
    };

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      const url = new URL(req.url);
      if (url.pathname === '/saas/auth/register') {
        return Response.json(
          { access_token: 'tok_a', ...meA, workspace: { ...meA.workspace, db_revision: 0 } },
          { status: 201 },
        );
      }
      if (url.pathname === '/saas/workspace/db' && req.method === 'PUT') {
        const bytes = new Uint8Array(await req.arrayBuffer());
        return Response.json({
          ok: true,
          db_revision: 1,
          db_sha256: await sha256Hex(bytes),
          db_size_bytes: bytes.byteLength,
          storage_used_bytes: bytes.byteLength,
          updated_at: nowSec,
        });
      }
      return Response.json({ error: 'invalid_token' }, { status: 401 });
    }) as typeof fetch;

    await syncMgr.registerAccount({
      phone: '0911223344',
      password: 'Password#2026',
      company_name: 'Xưởng Mật A',
    });

    const secretVfs = await platform.files.ingestTextFile('secret_a.dxf', '0\nEOF\n');
    await platform.database.execute(
      `INSERT INTO clients (id, company_name, phone, quote_prefix) VALUES ('cli_secret_a', 'Khách Mật A', '0999888777', 'MA')`,
    );
    useQuoteStore.setState({
      files: [{ id: 'f-sec', name: 'secret_a.dxf', path: secretVfs, size: 6, quantity: 1 }],
    });
    useEditorStore.getState().addEntity({
      id: 'cad-secret-a',
      type: 'LINE',
      layer: '0',
      color: '#ffffff',
      visible: true,
      locked: false,
      start: { x: 0, y: 0 },
      end: { x: 50, y: 0 },
    });

    // 1. Local-First PDPL protection: 401 session expiry clears auth token WITHOUT deleting local workshop data!
    await syncMgr.handleUnauthorizedSession();
    expect(syncMgr.hasDetachedAuthenticatedWorkspace()).toBe(false);
    expect(
      await platform.database.query<{ id: string }>('SELECT id FROM clients WHERE id = ?', ['cli_secret_a']),
    ).toEqual([{ id: 'cli_secret_a' }]);
    expect(await platform.files.readTextFile(secretVfs)).toBe('0\nEOF\n');

    // Explicit Shared-PC wipe (`wipeLocalBrowserDataConfirmed`) clears SQLite, VFS, quoteStore & MiniCAD completely!
    await syncMgr.wipeLocalBrowserDataConfirmed();
    expect(syncMgr.hasDetachedAuthenticatedWorkspace()).toBe(false);
    expect(localStorage.getItem(`smartcut_saas_pending_${wsId}`)).toBeNull();
    expect(
      await platform.database.query<{ id: string }>('SELECT id FROM clients WHERE id = ?', ['cli_secret_a']),
    ).toEqual([]);
    await expect(platform.files.readTextFile(secretVfs)).rejects.toThrow();
    expect(useQuoteStore.getState().files).toEqual([]);
    expect(useEditorStore.getState().entities.size).toBe(0);

    // 2. Multi-tab logout: Tab 2 clears auth session state on StorageEvent while preserving local IndexedDB/VFS safely!
    await syncMgr.registerAccount({
      phone: '0911223344',
      password: 'Password#2026',
      company_name: 'Xưởng Mật A',
    });
    const tab2Vfs = await platform.files.ingestTextFile('tab2_secret.dxf', '0\nEOF\n');
    await platform.database.execute(
      `INSERT INTO clients (id, company_name, phone, quote_prefix) VALUES ('cli_tab2', 'Khách Tab 2', '0988111222', 'T2')`,
    );
    useQuoteStore.setState({
      files: [{ id: 'f-tab2', name: 'tab2_secret.dxf', path: tab2Vfs, size: 6, quantity: 1 }],
    });

    let clearedEventFired = false;
    const onCleared = () => {
      clearedEventFired = true;
    };
    window.addEventListener('smartcut-saas-session-cleared', onCleared);

    localStorage.removeItem('smartcut_saas_session_v1');
    localStorage.removeItem('smartcut_saas_active_workspace_id');
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'smartcut_saas_session_v1',
        oldValue: 'prev',
        newValue: null,
      }),
    );

    await waitFor(() => {
      expect(clearedEventFired).toBe(true);
    });
    window.removeEventListener('smartcut-saas-session-cleared', onCleared);

    expect(syncMgr.getState().workspaceId).toBeNull();
    // Local-First safety: signing out in Tab 1 NEVER destroys unsaved workshop data stored locally on this PC!
    expect(
      await platform.database.query<{ id: string }>('SELECT id FROM clients WHERE id = ?', ['cli_tab2']),
    ).toEqual([{ id: 'cli_tab2' }]);
    expect(await platform.files.readTextFile(tab2Vfs)).toBe('0\nEOF\n');
  });

  it('deduplicates 3 built-in sample parts on repeated clicks and gates .db backup/restore in CompanyTab for Guest', async () => {
    const platform = await bootInMemoryWebPlatform();
    setWebGuestLicenseState({ state: 'NotActivated' });

    // Seed a user-uploaded custom file first
    useQuoteStore.setState({
      files: [
        {
          id: 'custom-user-1',
          name: 'custom_customer_part.dxf',
          path: 'vfs://custom/custom_customer_part.dxf',
          size: 100,
          quantity: 2,
        },
      ],
    });

    await loadThreeSamplePartsIntoQuote();
    expect(useQuoteStore.getState().files).toHaveLength(4); // 1 custom + 3 samples

    // Clicking "Tải 3 chi tiết mẫu chạy thử" a second time MUST NOT duplicate to 7 files!
    await loadThreeSamplePartsIntoQuote();
    expect(useQuoteStore.getState().files).toHaveLength(4);
    expect(useQuoteStore.getState().files.some((f) => f.name === 'custom_customer_part.dxf')).toBe(
      true,
    );

    // CompanyTab backup & restore buttons MUST be gated behind Auth Modal in Guest mode
    const backupSpy = vi.spyOn(platform.backup, 'backupWithDialog');
    const restoreSpy = vi.spyOn(platform.backup, 'pickAndValidateBackupFile');
    const requests: WebGuestPromptRequest[] = [];
    const unsub = subscribeWebAuthModal((req) => requests.push(req));

    render(<CompanyTab />);
    const backupBtn = await screen.findByTestId('company-backup-db-btn');
    const restoreBtn = await screen.findByTestId('company-restore-db-btn');
    fireEvent.click(backupBtn);
    fireEvent.click(restoreBtn);

    expect(backupSpy).not.toHaveBeenCalled();
    expect(restoreSpy).not.toHaveBeenCalled();
    expect(requests.length).toBeGreaterThanOrEqual(2);
    unsub();
  });
});
