import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Button } from '@mui/material';
import SmartHintTooltip from '../SmartHintTooltip';
import CompanyTab from '../../Settings/CompanyTab';
import { useI18n } from '../../../i18n';
import { useQuoteStore } from '../../../stores/quoteStore';
import {
  useUiPreferencesStore,
  WORKFLOW_HINTS_STORAGE_KEY,
} from '../../../stores/uiPreferencesStore';

vi.mock('../../../platform', () => ({
  getDesktopCloudSyncManager: () => null,
  isWebPlatform: () => true,
}));

vi.mock('../../SaaS/useCloudSyncState', () => ({
  useCloudSyncState: () => ({
    syncState: { status: 'local_only' },
    session: null,
  }),
}));

vi.mock('../../../services/webGuestMode', () => ({
  isWebGuestRestricted: () => false,
  openWebAuthModal: vi.fn(),
  useWebGuestMode: () => 'none',
}));

vi.mock('../../../services/database', () => ({
  query: vi.fn().mockResolvedValue([]),
  execute: vi.fn().mockResolvedValue(undefined),
  getAppSettings: vi.fn().mockResolvedValue({
    default_deposit_percent: 50,
    show_vietqr_in_pdf: 1,
  }),
  updateAppSettings: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../services/feedbackService', () => ({
  getAutoCrashReportEnabled: () => false,
  setAutoCrashReportEnabled: vi.fn(),
}));

vi.mock('../../../services/vietQrService', () => ({
  VIETNAM_BANKS: [],
  generateVietQrDataUrl: vi.fn().mockResolvedValue(null),
  isVietQrConfigured: () => false,
}));

vi.mock('../../../services/databaseBackupService', () => ({
  backupDatabaseWithDialog: vi.fn(),
  executeDatabaseRestore: vi.fn(),
  formatBytes: (n: number) => `${n} B`,
  getDatabaseInfo: vi.fn().mockResolvedValue(null),
  pickAndValidateBackupFile: vi.fn(),
}));

describe('SmartHintTooltip & CompanyTab workflow hints toggle', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useI18n.getState().setLanguage('vi');
    useUiPreferencesStore.getState().hydrateFromStorage();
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
  });

  it('shows rich Vietnamese tooltip card when hovering an action button (default ON)', async () => {
    render(
      <SmartHintTooltip hintId="summary.saveAndPdf" enterDelay={0}>
        <Button>Lưu &amp; Xuất PDF</Button>
      </SmartHintTooltip>,
    );

    const btn = screen.getByRole('button', { name: 'Lưu & Xuất PDF' });
    fireEvent.mouseOver(btn);

    const card = await screen.findByTestId('smart-hint-tooltip-card');
    expect(card).toHaveAttribute('data-hint-id', 'summary.saveAndPdf');
    expect(card).toHaveAttribute('data-tone', 'light');
    expect(card).toHaveTextContent('Lưu báo giá & Xuất file PDF gửi khách');
    expect(card).toHaveTextContent('Tắt gợi ý trong Cài đặt → Công ty');
  });

  it('shows rich tooltip even on disabled buttons when wrapDisabled is enabled', async () => {
    render(
      <SmartHintTooltip hintId="cad.reviewParts" wrapDisabled enterDelay={0}>
        <button type="button" disabled>
          Kiểm tra part
        </button>
      </SmartHintTooltip>,
    );

    const btn = screen.getByRole('button', { name: 'Kiểm tra part' });
    expect(btn).toBeDisabled();
    fireEvent.mouseOver(btn.parentElement!);

    const card = await screen.findByTestId('smart-hint-tooltip-card');
    expect(card).toHaveAttribute('data-hint-id', 'cad.reviewParts');
    expect(card).toHaveTextContent('Kiểm tra biên dạng & Đưa thẳng vào báo giá');
  });

  it('dynamically updates workflow next-step guidance based on useQuoteStore state', async () => {
    const { rerender } = render(
      <SmartHintTooltip workflowNavId="nav.library" enterDelay={0}>
        <Button>Thư viện</Button>
      </SmartHintTooltip>,
    );

    const btn = screen.getByRole('button', { name: 'Thư viện' });
    fireEvent.mouseOver(btn);

    const nextStepEmpty = await screen.findByTestId('smart-hint-next-step');
    expect(nextStepEmpty).toHaveTextContent('Chưa có chi tiết nào');

    // Add a file missing material
    act(() => {
      useQuoteStore.setState({
        files: [
          {
            id: 'p1',
            name: 'flange.dxf',
            path: '/flange.dxf',
            size: 500,
            quantity: 4,
            selected: true,
          },
        ],
      });
    });
    rerender(
      <SmartHintTooltip workflowNavId="nav.library" enterDelay={0}>
        <Button>Thư viện</Button>
      </SmartHintTooltip>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('smart-hint-next-step')).toHaveTextContent('Còn 1 chi tiết chưa gán vật liệu');
    });

    // Assign material -> should guide user to click "Tính báo giá"
    act(() => {
      useQuoteStore.setState({
        files: [
          {
            id: 'p1',
            name: 'flange.dxf',
            path: '/flange.dxf',
            size: 500,
            quantity: 4,
            selected: true,
            materialGroup: 'Steel',
            materialThickness: 3,
          },
        ],
      });
    });
    rerender(
      <SmartHintTooltip workflowNavId="nav.library" enterDelay={0}>
        <Button>Thư viện</Button>
      </SmartHintTooltip>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('smart-hint-next-step')).toHaveTextContent('Đã đủ vật liệu');
    });
  });

  it('hides action hints completely when OFF while preserving fallbackTitle for icon-only controls', async () => {
    useUiPreferencesStore.getState().setShowWorkflowHints(false);

    render(
      <>
        <SmartHintTooltip hintId="summary.copyZalo" enterDelay={0}>
          <Button>Copy Zalo</Button>
        </SmartHintTooltip>
        <SmartHintTooltip
          hintId="cad.saveDxf"
          fallbackTitle="Save DXF (Ctrl+S)"
          wrapDisabled
          enterDelay={0}
        >
          <button type="button" aria-label="Save DXF">
            Save
          </button>
        </SmartHintTooltip>
      </>,
    );

    // Regular action button should NOT show smart-hint card when OFF
    fireEvent.mouseOver(screen.getByRole('button', { name: 'Copy Zalo' }));
    expect(screen.queryByTestId('smart-hint-tooltip-card')).toBeNull();

    // Icon-only button keeps its short fallbackTitle tooltip when OFF
    const saveBtn = screen.getByLabelText('Save DXF');
    fireEvent.mouseOver(saveBtn.parentElement!);
    expect(await screen.findByText('Save DXF (Ctrl+S)')).toBeInTheDocument();
    expect(screen.queryByTestId('smart-hint-tooltip-card')).toBeNull();
  });

  it('defaults CompanyTab workflow-hints switch to ON and toggles store + localStorage', async () => {
    render(<CompanyTab />);

    const switchRoot = await screen.findByTestId('settings-workflow-hints-switch');
    const checkbox = switchRoot.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(checkbox).toBeTruthy();
    expect(checkbox.checked).toBe(true);
    expect(useUiPreferencesStore.getState().showWorkflowHints).toBe(true);

    // Turn OFF
    fireEvent.click(checkbox);
    await waitFor(() => {
      expect(checkbox.checked).toBe(false);
    });
    expect(useUiPreferencesStore.getState().showWorkflowHints).toBe(false);
    expect(window.localStorage.getItem(WORKFLOW_HINTS_STORAGE_KEY)).toBe('false');

    // Turn ON again
    fireEvent.click(checkbox);
    await waitFor(() => {
      expect(checkbox.checked).toBe(true);
    });
    expect(useUiPreferencesStore.getState().showWorkflowHints).toBe(true);
    expect(window.localStorage.getItem(WORKFLOW_HINTS_STORAGE_KEY)).toBe('true');
  });
});
