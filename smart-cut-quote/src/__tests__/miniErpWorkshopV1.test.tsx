import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useI18n } from '../i18n';
import {
  resetPlatformForTests,
  setAppPlatformForTests,
  setPlatformModeForTests,
  setWebCloudSyncManagerForTests,
} from '../platform';
import { createWebPlatform } from '../platform/web/WebPlatform';
import { setResponsiveWidthOverrideForTests } from '../hooks/useResponsiveLayout';
import { setWebGuestLicenseState } from '../services/webGuestMode';
import {
  execute,
  getAllTasks,
  getMaterialUsage,
  getMiniErpReport,
  getPreviousMonthlyExpense,
  getQuoteById,
  getRevenueKPIs,
  query,
  recordQuotePayment,
  saveMaterialRemnant,
  updateQuoteDeliveryDueDate,
  updateQuoteExtraCost,
  updateQuoteShopStage,
  upsertMonthlyExpense,
} from '@smart-cut/core/database';
import {
  buildZaloDebtMessage,
  formatMonthKey,
  getPreviousMonthKey,
} from '@smart-cut/core/services/miniErpHelpers';
import { buildDateRange } from '../components/Reports/DateRangeFilter';
import { buildMiniErpWorkbook } from '../services/excelExportService';
import Reports from '../pages/Reports';
import QuoteGrid from '../components/Dashboard/QuoteGrid';
import { useQuoteStore } from '../stores/quoteStore';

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

async function seedWorkshopFixtures(options?: { dangerousClientName?: string }) {
  const client1Name = options?.dangerousClientName || 'Công ty M&E Đại Phát';
  await execute(
    `INSERT OR REPLACE INTO clients (id, company_name, phone, email) VALUES
     ('cli_daiphat', ?, '0903.888.111', 'daiphat@example.com'),
     ('cli_namviet', 'Cơ khí Nam Việt', '0933.222.999', 'namviet@example.com')`,
    [client1Name],
  );

  // Replace seeded rows for these 2 specs so test assertions are deterministic
  await execute(
    `DELETE FROM material_stock WHERE (name = 'Mild Steel' AND grade = 'A36' AND thickness = 3.0)
     OR (name = 'Stainless Steel' AND grade = '304' AND thickness = 1.5)`,
  );
  await execute(
    `INSERT OR REPLACE INTO material_stock
     (id, name, grade, thickness, sheet_width, sheet_max_length, price_per_kg, density, quantity_in_stock, min_quantity, cutting_speed, pierce_time, pierce_cost, cut_price_per_meter, is_active)
     VALUES
     ('ms_3mm', 'Mild Steel', 'A36', 3.0, 1500, 6000, 18500, 7850, 14, 5, 2800, 0.5, 1000, 9000, 1),
     ('sus_15mm', 'Stainless Steel', '304', 1.5, 1220, 2440, 68000, 7930, 2, 5, 3500, 0.4, 800, 6500, 1)`,
  );

  // Seed reusable remnants for Inox 304 1.5mm
  await saveMaterialRemnant({
    material_group: 'Stainless Steel',
    material_grade: '304',
    material_thickness: 1.5,
    width: 1200,
    height: 750,
    quantity: 2,
    label: 'Đề xê tủ điện',
    is_remnant: true,
  });

  const q1Data = JSON.stringify({
    client: { id: 'cli_daiphat', name: client1Name, company: client1Name, phone: '0903.888.111' },
    files: [
      {
        id: 'f1',
        name: 'vo_tu_dien.dxf',
        quantity: 10,
        materialGroup: 'Stainless Steel',
        materialGrade: '304',
        materialThickness: 1.5,
        operations: ['Bending', 'Taro M6'],
        bendingCost: 14_000_000,
        totalFabricationCost: 47_000_000,
        metadata: { cutLength: 150_000, pierceCount: 40, area: 350_000, dimensions: { width: 700, height: 500 } },
        sheetMetalMeta: { effectiveBendStrokes: 4 },
      },
    ],
    nestingResult: { stripWidth: 1220, stripHeight: 2440, utilization: 0.78, itemsPlaced: 10, placements: [], svgPath: '' },
    summary: {
      totalFabricationCost: 47_000_000,
      totalMaterialCost: 71_000_000,
      customerSuppliedMaterial: false,
      shipping: 0,
      subtotal: 118_000_000,
      tax: 0,
      total: 118_000_000,
      materialCostsByType: [
        {
          materialGroup: 'Stainless Steel',
          grade: '304',
          thickness: 1.5,
          area: 6.2,
          costPerM2: 11_451_613,
          totalCost: 71_000_000,
          stripWidth: 1220,
          stripHeight: 2440,
        },
      ],
    },
  });

  const q2Data = JSON.stringify({
    client: { id: 'cli_daiphat', name: client1Name, company: client1Name, phone: '0903.888.111' },
    files: [
      {
        id: 'f2',
        name: 'gia_do_3mm.dxf',
        quantity: 20,
        materialGroup: 'Mild Steel',
        materialGrade: 'A36',
        materialThickness: 3.0,
        operations: [],
        bendingCost: 0,
        totalFabricationCost: 12_000_000,
        metadata: { cutLength: 60_000, pierceCount: 15, area: 120_000, dimensions: { width: 400, height: 300 } },
      },
    ],
    nestingResult: { stripWidth: 1500, stripHeight: 6000, utilization: 0.80, itemsPlaced: 20, placements: [], svgPath: '' },
    summary: {
      totalFabricationCost: 12_000_000,
      totalMaterialCost: 18_000_000,
      customerSuppliedMaterial: false,
      shipping: 0,
      subtotal: 30_000_000,
      tax: 0,
      total: 30_000_000,
      materialCostsByType: [
        {
          materialGroup: 'Mild Steel',
          grade: 'A36',
          thickness: 3.0,
          area: 9.0,
          costPerM2: 2_000_000,
          totalCost: 18_000_000,
          stripWidth: 1500,
          stripHeight: 6000,
        },
      ],
    },
  });

  // Customer-supplied material order (cut-only subcontracting)
  const q3Data = JSON.stringify({
    client: { id: 'cli_namviet', name: 'Cơ khí Nam Việt', company: 'Cơ khí Nam Việt', phone: '0933.222.999' },
    files: [
      {
        id: 'f3',
        name: 'mat_bich_khach_cap.dxf',
        quantity: 5,
        materialGroup: 'Mild Steel',
        materialGrade: 'A36',
        materialThickness: 3.0,
        operations: [],
        bendingCost: 11_000_000,
        totalFabricationCost: 54_000_000,
        metadata: { cutLength: 80_000, pierceCount: 20, area: 200_000, dimensions: { width: 500, height: 400 } },
        sheetMetalMeta: { effectiveBendStrokes: 2 },
      },
    ],
    nestingResult: { stripWidth: 1500, stripHeight: 6000, utilization: 0.74, itemsPlaced: 5, placements: [], svgPath: '' },
    summary: {
      totalFabricationCost: 54_000_000,
      totalMaterialCost: 0,
      customerSuppliedMaterial: true,
      shipping: 0,
      subtotal: 54_000_000,
      tax: 0,
      total: 54_000_000,
      materialCostsByType: [],
    },
  });

  await execute(
    `INSERT INTO quotes (id, quote_number, client_id, status, subtotal, total, data, shop_stage, paid_amount, extra_cost, extra_cost_note, payment_due_date, created_at)
     VALUES
     ('q_erp_1', 'BG-2026-024', 'cli_daiphat', 'accepted', 118000000, 118000000, ?, 'delivered', 59000000, 4200000, 'Thuê mạ kẽm nhúng nóng', '2020-01-01', datetime('now')),
     ('q_erp_2', 'BG-2026-029', 'cli_daiphat', 'accepted', 30000000, 30000000, ?, 'laser_cut', 15000000, 0, NULL, NULL, datetime('now')),
     ('q_erp_3', 'BG-2026-027', 'cli_namviet', 'accepted', 54000000, 54000000, ?, 'delivered', 54000000, 0, NULL, NULL, datetime('now')),
     ('q_erp_4', 'BG-2026-030', 'cli_namviet', 'sent', 25000000, 25000000, NULL, NULL, 0, 0, NULL, NULL, datetime('now'))`,
    [q1Data, q2Data, q3Data],
  );
}

describe('Workshop Mini-ERP v1 — Migration v10, Core P&L/Debt/Telemetry, Dashboard Touchpoints & 3-Sheet Excel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useI18n.getState().setLanguage('vi');
    setResponsiveWidthOverrideForTests(1440);
    setWebGuestLicenseState({ state: 'Active' });
  });

  afterEach(() => {
    cleanup();
    setResponsiveWidthOverrideForTests(null);
    setWebCloudSyncManagerForTests(null);
    setWebGuestLicenseState({ state: 'Active' });
  });

  it('applies Migration v10, fixes legacy reportingRepository UTC/material bugs, and computes full Mini-ERP P&L, Group-By Debt & Remnant Telemetry', async () => {
    await bootFreshWebDb();
    await seedWorkshopFixtures();

    // Verify Migration v10 columns & table exist
    const tables = await query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='workshop_monthly_expenses'",
    );
    expect(tables.length).toBe(1);

    const range = buildDateRange('this_month');
    const monthKey = formatMonthKey(range.to);
    const prevKey = getPreviousMonthKey(monthKey);

    // Save previous month + current month overhead & verify 1-click Copy Previous Month
    await upsertMonthlyExpense({
      monthKey: prevKey,
      rentCost: 20_000_000,
      payrollCost: 50_000_000,
      electricityCost: 10_000_000,
      gasCost: 5_000_000,
      consumablesCost: 3_000_000,
      machineLoanCost: 10_000_000,
    });
    const prevLoaded = await getPreviousMonthlyExpense(monthKey);
    expect(prevLoaded?.totalOverhead).toBe(98_000_000);

    await upsertMonthlyExpense({
      monthKey,
      rentCost: 25_000_000,
      payrollCost: 55_000_000,
      electricityCost: 12_000_000,
      gasCost: 6_500_000,
      consumablesCost: 4_000_000,
      machineLoanCost: 12_500_000,
    });

    // Legacy reportingRepository fixes: UTC-safe KPIs + modern materialCostsByType parsing
    const legacyKpis = await getRevenueKPIs(range);
    expect(legacyKpis.totalRevenue).toBe(202_000_000);
    expect(legacyKpis.quotesAccepted).toBe(3);

    const legacyMaterials = await getMaterialUsage(range);
    expect(legacyMaterials.length).toBe(2);
    expect(legacyMaterials[0].materialName).toBe('Stainless Steel');
    expect(legacyMaterials[0].totalCost).toBe(71_000_000);

    // Full Mini-ERP report verification
    const report = await getMiniErpReport(range);
    expect(report.kpis.totalRevenue).toBe(202_000_000);
    expect(report.kpis.steelRevenue).toBe(89_000_000); // 71M + 18M + 0 (customer-supplied)
    expect(report.kpis.fabricationRevenue).toBe(113_000_000);
    expect(report.kpis.totalExtraCost).toBe(4_200_000);
    expect(report.kpis.grossProfit).toBe(108_800_000); // 202M - 89M - 4.2M
    expect(report.kpis.monthlyOverhead).toBe(115_000_000);
    expect(report.kpis.netProfit).toBe(-6_200_000); // 108.8M - 115M (below break-even!)
    expect(report.kpis.cashCollected).toBe(128_000_000); // 59M + 15M + 54M
    expect(report.kpis.totalReceivable).toBe(74_000_000); // 59M + 15M
    expect(report.customerSuppliedOrderCount).toBe(1);
    expect(report.customerSuppliedRevenue).toBe(54_000_000);

    // True Group-By Client Debt Rollup: M&E Đại Phát merges BG-2026-024 + BG-2026-029 into 1 client row
    expect(report.customerDebts.length).toBe(1);
    const daiPhatDebt = report.customerDebts[0];
    expect(daiPhatDebt.orderCount).toBe(2);
    expect(daiPhatDebt.orderNumbers).toContain('BG-2026-024');
    expect(daiPhatDebt.orderNumbers).toContain('BG-2026-029');
    expect(daiPhatDebt.totalDebt).toBe(74_000_000);
    expect(daiPhatDebt.isOverdue).toBe(true);

    // Zalo debt reconciliation message
    const zaloMsg = buildZaloDebtMessage(daiPhatDebt, 'Xưởng Laser Hùng Phát');
    expect(zaloMsg).toContain('Công ty M&E Đại Phát');
    expect(zaloMsg).toContain('BG-2026-024');
    expect(zaloMsg).toContain('74,000,000 VNĐ');

    // Tab 3 Telemetry + Stock + Remnants reconciliation
    expect(report.telemetry.laserCutMeters).toBeCloseTo(3100, 1); // (150*10 + 60*20 + 80*5)
    expect(report.telemetry.bendingStrokes).toBe(50); // 4*10 + 2*5
    const susRow = report.sheetConsumption.find((r) => r.materialGroup === 'Stainless Steel');
    expect(susRow).toBeDefined();
    expect(susRow?.remnantCount).toBe(2);
    expect(susRow?.remnantAreaM2).toBeCloseTo(1.8, 2);
    expect(susRow?.stockStatus).toBe('critical');
    expect(susRow?.stockLeft).toBe(2);
  });

  it('builds a Formula-Injection-safe 3-sheet Excel workbook from MiniErpReport', async () => {
    await bootFreshWebDb();
    await seedWorkshopFixtures({ dangerousClientName: '=HYPERLINK("http://evil.test","Click")' });
    const report = await getMiniErpReport(buildDateRange('this_month'));

    const wb = buildMiniErpWorkbook(report, 'Xưởng SmartCut');
    expect(wb.worksheets.map((ws) => ws.name)).toEqual([
      '1_Tai_Chinh_Lai_Lo',
      '2_Cong_No_Khach_Hang',
      '3_May_Ton_De_Xe',
    ]);

    const debtSheet = wb.getWorksheet('2_Cong_No_Khach_Hang')!;
    const clientCellVal = String(debtSheet.getRow(3).getCell(1).value || '');
    expect(clientCellVal.startsWith("'=HYPERLINK")).toBe(true);

    const prodSheet = wb.getWorksheet('3_May_Ton_De_Xe')!;
    expect(prodSheet.rowCount).toBeGreaterThanOrEqual(11);
  });

  it('renders 3-tab <Reports /> UI, pins Debt/Restock/Laser tasks to SQLite tasks, and masks financial values in Web Guest mode', async () => {
    await bootFreshWebDb();
    await seedWorkshopFixtures();

    render(
      <MemoryRouter initialEntries={['/reports']}>
        <Reports />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('mini-erp-tab-pnl')).toBeInTheDocument();
    });

    // Tab 1: verify KPI revenue renders & edit overhead live
    expect(screen.getByTestId('kpi-total-revenue').textContent).toContain('202,000,000');

    fireEvent.click(screen.getByTestId('reports-overhead-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('mini-erp-overhead-dialog')).toBeInTheDocument();
    });
    fireEvent.change(screen.getByTestId('overhead-rent-input'), { target: { value: '30000000' } });
    fireEvent.click(screen.getByTestId('overhead-save-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('reports-overhead-btn').textContent).toContain('30.0tr');
    });

    // Switch to Tab 2 -> Pin debt collection task to SQLite `tasks`
    fireEvent.click(screen.getByTestId('mini-erp-tab-btn-receivables'));
    await waitFor(() => {
      expect(screen.getByTestId('mini-erp-tab-receivables')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('pin-debt-task-btn-cli_daiphat'));

    // Switch to Tab 3 -> Pin laser lens check & restock task to SQLite `tasks`
    fireEvent.click(screen.getByTestId('mini-erp-tab-btn-production'));
    await waitFor(() => {
      expect(screen.getByTestId('mini-erp-tab-production')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('remind-laser-maint-btn'));
    const restockBtn = screen.getByTestId('restock-btn-stainless steel|304|1.50');
    fireEvent.click(restockBtn);

    await waitFor(async () => {
      const tasks = await getAllTasks();
      const categories = tasks.map((t) => t.taskCategory);
      expect(categories).toContain('payment');
      expect(categories).toContain('machine');
      expect(categories).toContain('material');
    });

    // Verify Web Guest Anti-Leak masking
    cleanup();
    setWebGuestLicenseState({ state: 'NotActivated' });
    render(
      <MemoryRouter initialEntries={['/reports']}>
        <Reports />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('mini-erp-tab-pnl')).toBeInTheDocument();
    });
    expect(screen.getByTestId('kpi-total-revenue').textContent).not.toContain('202,000,000');
  });

  it('supports Dashboard <QuoteGrid /> 1-tap direct stage jump, delivery date, payment & extra cost persistence', async () => {
    await bootFreshWebDb();
    await seedWorkshopFixtures();

    // Test direct DB helper & UI touchpoints
    await updateQuoteShopStage('q_erp_2', 'ready_ship');
    await updateQuoteDeliveryDueDate('q_erp_2', '2026-12-08');
    await recordQuotePayment('q_erp_2', {
      paidAmount: 20_000_000,
      paymentMethod: 'cash',
      paymentNote: 'Thu cọc đợt 2',
    });
    await updateQuoteExtraCost('q_erp_2', {
      extraCost: 1_500_000,
      extraCostNote: 'Gửi sơn tĩnh điện ngoài',
    });

    const updated = await getQuoteById('q_erp_2');
    expect(updated?.shop_stage).toBe('ready_ship');
    expect(updated?.production_status).toBe('in_production');
    expect(updated?.delivery_due_date).toBe('2026-12-08');
    expect(updated?.paid_amount).toBe(20_000_000);
    expect(updated?.extra_cost).toBe(1_500_000);

    // Render QuoteGrid and verify 1-tap Stage Picker Popover jumps directly to 'delivered'
    await useQuoteStore.getState().loadAllSavedQuotes();
    render(
      <MemoryRouter>
        <QuoteGrid
          title="Đơn hàng xưởng"
          data={[
            {
              id: 'q_erp_2',
              quoteNo: 'BG-2026-029',
              clientName: 'Công ty M&E Đại Phát',
              company: 'Công ty M&E Đại Phát',
              amount: 30_000_000,
              status: 'accepted',
              productionStatus: 'in_production',
              shopStage: 'ready_ship',
              deliveryDueDate: '2026-12-08',
              paidAmount: 20_000_000,
              extraCost: 1_500_000,
              date: '03/12/2026',
              createdBy: 'ADMIN',
            },
          ]}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId('quote-stage-btn-q_erp_2'));
    await waitFor(() => {
      expect(screen.getByTestId('stage-option-delivered')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('stage-option-delivered'));

    await waitFor(async () => {
      const afterJump = await getQuoteById('q_erp_2');
      expect(afterJump?.shop_stage).toBe('delivered');
      expect(afterJump?.production_status).toBe('completed');
    });
  });
});
