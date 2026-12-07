/**
 * Workshop Mini-ERP Repository
 * - Monthly Fixed Operating Overhead CRUD (`workshop_monthly_expenses`)
 * - Zero-entry P&L + Break-Even + 5-Month Trend + Job Margin Watchlist
 * - True Group-By Client Receivables & Per-Order Payment Log
 * - Machine Telemetry (Laser / Press Brake / Nesting / OTD) + Sheet Stock + Remnants
 */

import { execute, query } from './connection';
import type { MaterialRemnant, MaterialStock } from './types';
import {
  computeMonthlyExpenseTotal,
  computeOrderOverdueDays,
  createEmptyMonthlyExpense,
  formatMonthKey,
  getPreviousMonthKey,
  getTrailingMonthKeys,
  parseSqliteDateSafe,
  resolveWorkshopStage,
} from '../services/miniErpHelpers';
import type {
  CustomerDebtSummary,
  DateRange,
  FiveMonthTrendPoint,
  JobMarginRow,
  MiniErpReport,
  OrderPaymentRow,
  PaymentMethod,
  SheetConsumptionRow,
  StageRevenueItem,
  WorkshopMonthlyExpense,
  WorkshopMonthlyExpenseInput,
} from '../types/reporting';

interface RawExpenseRow {
  month_key: string;
  rent_cost: number;
  payroll_cost: number;
  electricity_cost: number;
  gas_cost: number;
  consumables_cost: number;
  machine_loan_cost: number;
  notes: string | null;
  updated_at: string | null;
}

interface RawErpQuoteRow {
  id: string;
  quote_number: string;
  client_id: string | null;
  status: string;
  total: number;
  data: string | null;
  production_status: string | null;
  production_started_at: string | null;
  production_completed_at: string | null;
  shop_stage: string | null;
  delivery_due_date: string | null;
  paid_amount: number | null;
  payment_method: string | null;
  payment_note: string | null;
  payment_due_date: string | null;
  extra_cost: number | null;
  extra_cost_note: string | null;
  created_at: string | null;
  updated_at: string | null;
}

function mapExpenseRow(row: RawExpenseRow): WorkshopMonthlyExpense {
  const rentCost = Number(row.rent_cost) || 0;
  const payrollCost = Number(row.payroll_cost) || 0;
  const electricityCost = Number(row.electricity_cost) || 0;
  const gasCost = Number(row.gas_cost) || 0;
  const consumablesCost = Number(row.consumables_cost) || 0;
  const machineLoanCost = Number(row.machine_loan_cost) || 0;

  return {
    monthKey: row.month_key,
    rentCost,
    payrollCost,
    electricityCost,
    gasCost,
    consumablesCost,
    machineLoanCost,
    totalOverhead: computeMonthlyExpenseTotal({
      rentCost,
      payrollCost,
      electricityCost,
      gasCost,
      consumablesCost,
      machineLoanCost,
    }),
    notes: row.notes,
    updatedAt: row.updated_at,
  };
}

/**
 * Get monthly workshop fixed overhead for a given YYYY-MM month key
 */
export async function getMonthlyExpense(monthKey: string): Promise<WorkshopMonthlyExpense | null> {
  try {
    const rows = await query<RawExpenseRow>(
      'SELECT * FROM workshop_monthly_expenses WHERE month_key = ?',
      [monthKey],
    );
    return rows.length > 0 ? mapExpenseRow(rows[0]) : null;
  } catch {
    return null;
  }
}

/**
 * Get previous month's workshop overhead (for 1-click "Copy last month")
 */
export async function getPreviousMonthlyExpense(
  monthKey: string,
): Promise<WorkshopMonthlyExpense | null> {
  const prevKey = getPreviousMonthKey(monthKey);
  const exact = await getMonthlyExpense(prevKey);
  if (exact) return exact;

  // Fallback to most recent configured month before monthKey
  try {
    const rows = await query<RawExpenseRow>(
      'SELECT * FROM workshop_monthly_expenses WHERE month_key < ? ORDER BY month_key DESC LIMIT 1',
      [monthKey],
    );
    return rows.length > 0 ? mapExpenseRow(rows[0]) : null;
  } catch {
    return null;
  }
}

/**
 * Create or update monthly fixed operating overhead for YYYY-MM
 */
export async function upsertMonthlyExpense(
  input: WorkshopMonthlyExpenseInput,
): Promise<WorkshopMonthlyExpense> {
  const rentCost = Math.max(0, Number(input.rentCost) || 0);
  const payrollCost = Math.max(0, Number(input.payrollCost) || 0);
  const electricityCost = Math.max(0, Number(input.electricityCost) || 0);
  const gasCost = Math.max(0, Number(input.gasCost) || 0);
  const consumablesCost = Math.max(0, Number(input.consumablesCost) || 0);
  const machineLoanCost = Math.max(0, Number(input.machineLoanCost) || 0);

  await execute(
    `INSERT INTO workshop_monthly_expenses (
       month_key, rent_cost, payroll_cost, electricity_cost,
       gas_cost, consumables_cost, machine_loan_cost, notes, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(month_key) DO UPDATE SET
       rent_cost = excluded.rent_cost,
       payroll_cost = excluded.payroll_cost,
       electricity_cost = excluded.electricity_cost,
       gas_cost = excluded.gas_cost,
       consumables_cost = excluded.consumables_cost,
       machine_loan_cost = excluded.machine_loan_cost,
       notes = excluded.notes,
       updated_at = datetime('now')`,
    [
      input.monthKey,
      rentCost,
      payrollCost,
      electricityCost,
      gasCost,
      consumablesCost,
      machineLoanCost,
      input.notes?.trim() || null,
    ],
  );

  return {
    monthKey: input.monthKey,
    rentCost,
    payrollCost,
    electricityCost,
    gasCost,
    consumablesCost,
    machineLoanCost,
    totalOverhead: computeMonthlyExpenseTotal({
      rentCost,
      payrollCost,
      electricityCost,
      gasCost,
      consumablesCost,
      machineLoanCost,
    }),
    notes: input.notes?.trim() || null,
    updatedAt: new Date().toISOString(),
  };
}

function normalizeMatKey(group: string, grade: string, thickness: number): string {
  const g = (group || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const gr = (grade || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const t = Number(thickness || 0).toFixed(2);
  return `${g}|${gr}|${t}`;
}

function defaultDensityForMaterial(group: string): number {
  const lower = (group || '').toLowerCase();
  if (lower.includes('inox') || lower.includes('stainless') || lower.includes('sus')) return 7930;
  if (lower.includes('nhôm') || lower.includes('nhom') || lower.includes('alum')) return 2700;
  if (lower.includes('đồng') || lower.includes('dong') || lower.includes('copper') || lower.includes('brass')) return 8500;
  return 7850;
}

interface ParsedQuoteAnalytics {
  clientName: string;
  clientPhone: string;
  steelCost: number;
  isCustomerSupplied: boolean;
  laserRev: number;
  bendRev: number;
  opsRev: number;
  cutMeters: number;
  pierceCount: number;
  beamHours: number;
  bendStrokes: number;
  bentPartTypes: number;
  utilizationPct: number | null;
  materialItems: Array<{
    materialGroup: string;
    grade: string;
    thickness: number;
    areaM2: number;
    sheetCount: number;
    cost: number;
    utilizationPct: number | null;
  }>;
}

function extractQuoteAnalytics(
  row: RawErpQuoteRow,
  stockList: MaterialStock[],
): ParsedQuoteAnalytics {
  const total = Math.max(0, Number(row.total) || 0);
  const result: ParsedQuoteAnalytics = {
    clientName: '',
    clientPhone: '',
    steelCost: 0,
    isCustomerSupplied: false,
    laserRev: total,
    bendRev: 0,
    opsRev: 0,
    cutMeters: 0,
    pierceCount: 0,
    beamHours: 0,
    bendStrokes: 0,
    bentPartTypes: 0,
    utilizationPct: null,
    materialItems: [],
  };

  if (!row.data) return result;

  try {
    const parsed = JSON.parse(row.data);
    result.clientName = parsed?.client?.company || parsed?.client?.name || '';
    result.clientPhone = parsed?.client?.phone || '';

    const summary = parsed?.summary;
    const files: any[] = Array.isArray(parsed?.files) ? parsed.files : [];
    const nesting = parsed?.nestingResult;

    result.isCustomerSupplied = Boolean(summary?.customerSuppliedMaterial);
    const rawMaterialCost = result.isCustomerSupplied
      ? 0
      : Math.max(0, Number(summary?.totalMaterialCost) || 0);
    result.steelCost = Math.min(total, rawMaterialCost);

    const rawUtil = Number(nesting?.utilization);
    if (Number.isFinite(rawUtil) && rawUtil > 0) {
      result.utilizationPct = rawUtil <= 1 ? rawUtil * 100 : Math.min(100, rawUtil);
    }

    // Parse files for laser/bend/ops telemetry & revenue decomposition
    let bendTotal = 0;
    let opsTotal = 0;

    for (const f of files) {
      const qty = Math.max(1, Number(f.quantity) || 1);
      const cutLengthMm = Math.max(0, Number(f.metadata?.cutLength) || 0);
      const pierces = Math.max(0, Number(f.metadata?.pierceCount) || 0);
      const totalCutMm = cutLengthMm * qty;
      const totalPierces = pierces * qty;

      result.cutMeters += totalCutMm / 1000;
      result.pierceCount += totalPierces;

      // Match cutting speed & pierce time from stock (fallback 2500 mm/min, 0.5s/pierce)
      const matGroup = f.material?.name || f.materialGroup || '';
      const matGrade = f.material?.grade || f.materialGrade || '';
      const matThick = Number(f.material?.thickness ?? f.materialThickness) || 0;
      const matchedStock = stockList.find(
        (s) =>
          s.name.toLowerCase() === matGroup.toLowerCase() &&
          Math.abs(s.thickness - matThick) < 0.05 &&
          (!matGrade || s.grade.toLowerCase() === matGrade.toLowerCase()),
      );
      const speedMmPerMin = Math.max(200, Number(f.material?.cuttingSpeed ?? matchedStock?.cutting_speed) || 2500);
      const pierceSec = Math.max(0.1, Number(matchedStock?.pierce_time) || 0.5);
      result.beamHours += totalCutMm / speedMmPerMin / 60 + (totalPierces * pierceSec) / 3600;

      // Bending strokes & bending revenue
      const strokesPerPart = Math.max(
        0,
        Number(
          f.sheetMetalMeta?.manualBendStrokesOverride ??
            f.sheetMetalMeta?.effectiveBendStrokes ??
            0,
        ) || 0,
      );
      if (strokesPerPart > 0) {
        result.bendStrokes += strokesPerPart * qty;
        result.bentPartTypes += 1;
      }
      const partBendCost = Math.max(0, Number(f.bendingCost) || 0);
      bendTotal += partBendCost;

      // Estimate secondary operations share if part has non-bending operations
      const extraOps = Array.isArray(f.operations)
        ? f.operations.filter((op: string) => !/bend|chấn/i.test(String(op)))
        : [];
      if (extraOps.length > 0) {
        const partFab = Math.max(0, Number(f.totalFabricationCost) || 0);
        const nonBendFab = Math.max(0, partFab - partBendCost);
        opsTotal += Math.round(nonBendFab * 0.22);
      }
    }

    const fabPool = Math.max(0, total - result.steelCost);
    result.bendRev = Math.min(fabPool, Math.round(bendTotal));
    result.opsRev = Math.min(Math.max(0, fabPool - result.bendRev), Math.round(opsTotal));
    result.laserRev = Math.max(0, fabPool - result.bendRev - result.opsRev);

    // Extract material usage rows (modern summary.materialCostsByType -> files fallback)
    const byType = summary?.materialCostsByType;
    if (Array.isArray(byType) && byType.length > 0) {
      for (const item of byType) {
        const matGroup = item.materialGroup || item.materialName || 'Unknown';
        const grade = item.grade || '';
        const thickness = Number(item.thickness) || 0;
        const areaM2 = Math.max(0, Number(item.area) || 0);
        const matchedStock = stockList.find(
          (s) =>
            s.name.toLowerCase() === matGroup.toLowerCase() &&
            Math.abs(s.thickness - thickness) < 0.05 &&
            (!grade || s.grade.toLowerCase() === grade.toLowerCase()),
        );
        const stockSheetArea = matchedStock
          ? (matchedStock.sheet_width * matchedStock.sheet_max_length) / 1_000_000
          : item.stripWidth && item.stripHeight
            ? (Number(item.stripWidth) * Number(item.stripHeight)) / 1_000_000
            : 2.9768;
        const sheets = areaM2 > 0 ? Math.max(1, Math.ceil(areaM2 / Math.max(0.5, stockSheetArea))) : 1;
        result.materialItems.push({
          materialGroup: matGroup,
          grade,
          thickness,
          areaM2,
          sheetCount: sheets,
          cost: result.isCustomerSupplied ? 0 : Math.max(0, Number(item.totalCost) || 0),
          utilizationPct: result.utilizationPct,
        });
      }
    } else if (files.length > 0) {
      for (const f of files) {
        const matGroup = f.material?.name || f.materialGroup || 'Unknown';
        const grade = f.material?.grade || f.materialGrade || '';
        const thickness = Number(f.material?.thickness ?? f.materialThickness) || 0;
        const qty = Math.max(1, Number(f.quantity) || 1);
        const areaM2 = ((Number(f.metadata?.area) || 0) / 1_000_000) * qty;
        result.materialItems.push({
          materialGroup: matGroup,
          grade,
          thickness,
          areaM2,
          sheetCount: areaM2 > 0 ? Math.max(1, Math.ceil(areaM2 / 2.9768)) : 1,
          cost: 0,
          utilizationPct: result.utilizationPct,
        });
      }
    }
  } catch {
    // Keep safe defaults on malformed JSON
  }

  return result;
}

/**
 * Full Mini-ERP Control Center aggregator (Tabs 1, 2, 3)
 */
export async function getMiniErpReport(range: DateRange): Promise<MiniErpReport> {
  const now = new Date();
  const fromMs = range.from.getTime();
  const toMs = range.to.getTime();
  const activeMonthKey = formatMonthKey(range.to);
  const trailingMonthKeys = getTrailingMonthKeys(range.to, 5);

  const [quotes, clients, stockList, remnants, allExpenses] = await Promise.all([
    query<RawErpQuoteRow>(
      `SELECT id, quote_number, client_id, status, total, data,
              production_status, production_started_at, production_completed_at,
              shop_stage, delivery_due_date, paid_amount, payment_method,
              payment_note, payment_due_date, extra_cost, extra_cost_note,
              created_at, updated_at
       FROM quotes
       WHERE (deleted = 0 OR deleted IS NULL)
       ORDER BY created_at DESC`,
    ),
    query<{ id: string; company_name: string; phone: string | null }>(
      'SELECT id, company_name, phone FROM clients',
    ),
    query<MaterialStock>('SELECT * FROM material_stock WHERE is_active = 1'),
    query<MaterialRemnant>('SELECT * FROM material_remnants WHERE quantity > 0').catch(
      () => [] as MaterialRemnant[],
    ),
    query<RawExpenseRow>('SELECT * FROM workshop_monthly_expenses').catch(
      () => [] as RawExpenseRow[],
    ),
  ]);

  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const expenseMap = new Map<string, WorkshopMonthlyExpense>(
    allExpenses.map((r) => [r.month_key, mapExpenseRow(r)]),
  );

  const activeExpense = expenseMap.get(activeMonthKey) || createEmptyMonthlyExpense(activeMonthKey);
  const overheadConfigured = expenseMap.has(activeMonthKey) && activeExpense.totalOverhead > 0;

  // Determine effective period overhead (for quarter/year, sum months in range; otherwise active month)
  let periodOverhead = activeExpense.totalOverhead;
  if (range.label === 'this_quarter' || range.label === 'this_year') {
    const startY = range.from.getFullYear();
    const startM = range.from.getMonth();
    const endY = range.to.getFullYear();
    const endM = range.to.getMonth();
    let sumOverhead = 0;
    let cursor = new Date(startY, startM, 1);
    const endMonthDate = new Date(endY, endM, 1);
    while (cursor <= endMonthDate) {
      const mk = formatMonthKey(cursor);
      const monthExp = expenseMap.get(mk);
      sumOverhead += monthExp ? monthExp.totalOverhead : activeExpense.totalOverhead;
      cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    }
    periodOverhead = sumOverhead;
  }

  // Monthly 5-month accumulators
  const trendBuckets = new Map<
    string,
    { revenue: number; steelCost: number; extraCost: number }
  >(trailingMonthKeys.map((mk) => [mk, { revenue: 0, steelCost: 0, extraCost: 0 }]));

  // Period accumulators
  let totalQuotesInPeriod = 0;
  let acceptedQuotesInPeriod = 0;
  let totalRevenue = 0;
  let totalSteel = 0;
  let totalLaserRev = 0;
  let totalBendRev = 0;
  let totalOpsRev = 0;
  let totalExtraCost = 0;
  let periodCashCollected = 0;
  let paidInFullCount = 0;
  let unpaidOrderCount = 0;
  let customerSuppliedOrderCount = 0;
  let customerSuppliedRevenue = 0;

  // Telemetry accumulators
  let laserCutMeters = 0;
  let laserPierceCount = 0;
  let laserBeamHours = 0;
  let bendingStrokes = 0;
  let bentPartTypesCount = 0;
  let utilWeightedSum = 0;
  let utilWeightCount = 0;
  let otdDeliveredCount = 0;
  let otdOnTimeCount = 0;
  let lateOrdersCount = 0;
  let lateOutsourceCount = 0;

  const jobWatchlist: JobMarginRow[] = [];
  const orderPaymentsMap = new Map<string, OrderPaymentRow>();
  const customerDebtMap = new Map<string, CustomerDebtSummary>();
  const sheetAggMap = new Map<
    string,
    {
      materialGroup: string;
      grade: string;
      thickness: number;
      sheetsUsed: number;
      totalAreaM2: number;
      materialCost: number;
      utilSum: number;
      utilCount: number;
    }
  >();

  for (const q of quotes) {
    const createdDate = parseSqliteDateSafe(q.created_at);
    const createdTs = createdDate ? createdDate.getTime() : 0;
    const inPeriod = createdDate !== null && createdTs >= fromMs && createdTs <= toMs;

    if (inPeriod) {
      totalQuotesInPeriod += 1;
    }

    if (q.status !== 'accepted') continue;

    const analytics = extractQuoteAnalytics(q, stockList);
    const dbClient = q.client_id ? clientMap.get(q.client_id) : undefined;
    const clientName = dbClient?.company_name || analytics.clientName || 'Khách lẻ';
    const clientPhone = dbClient?.phone || analytics.clientPhone || '';
    const clientKey = q.client_id || `inline_${clientName.toLowerCase()}`;

    const total = Math.max(0, Number(q.total) || 0);
    const paidAmount = Math.max(0, Math.min(total, Number(q.paid_amount) || 0));
    const remainingDebt = Math.max(0, total - paidAmount);
    const extraCost = Math.max(0, Number(q.extra_cost) || 0);
    const shopStage = resolveWorkshopStage(q.shop_stage, q.production_status, q.status);
    const overdueDays = computeOrderOverdueDays(
      {
        total,
        paidAmount,
        shopStage,
        paymentDueDate: q.payment_due_date,
        deliveryDueDate: q.delivery_due_date,
        productionCompletedAt: q.production_completed_at,
        updatedAt: q.updated_at,
        createdAt: q.created_at,
      },
      now,
    );

    // 1. Feed trailing 5-month trend (even if outside current week/month selection!)
    if (createdDate) {
      const mk = formatMonthKey(createdDate);
      const bucket = trendBuckets.get(mk);
      if (bucket) {
        bucket.revenue += total;
        bucket.steelCost += analytics.steelCost;
        bucket.extraCost += extraCost;
      }
    }

    // 2. Feed Customer Debt Rollup across ALL accepted unpaid orders (never lose older debt!)
    if (remainingDebt > 0) {
      const existingDebt = customerDebtMap.get(clientKey) || {
        clientId: clientKey,
        clientName,
        phone: clientPhone,
        orderCount: 0,
        orderIds: [],
        orderNumbers: [],
        totalOrdered: 0,
        totalPaid: 0,
        totalDebt: 0,
        isOverdue: false,
        maxOverdueDays: 0,
        primaryQuoteId: q.id,
      };
      existingDebt.orderCount += 1;
      existingDebt.orderIds.push(q.id);
      existingDebt.orderNumbers.push(q.quote_number);
      existingDebt.totalOrdered += total;
      existingDebt.totalPaid += paidAmount;
      existingDebt.totalDebt += remainingDebt;
      if (overdueDays > 0) {
        existingDebt.isOverdue = true;
        if (overdueDays >= existingDebt.maxOverdueDays) {
          existingDebt.maxOverdueDays = overdueDays;
          existingDebt.primaryQuoteId = q.id;
        }
      }
      customerDebtMap.set(clientKey, existingDebt);
    }

    // Add to Order Payment Table if in period OR still has unpaid debt
    if (inPeriod || remainingDebt > 0) {
      orderPaymentsMap.set(q.id, {
        quoteId: q.id,
        quoteNumber: q.quote_number,
        clientId: clientKey,
        clientName,
        clientPhone,
        shopStage,
        deliveryDueDate: q.delivery_due_date || null,
        total,
        paidAmount,
        remainingDebt,
        paymentMethod: (q.payment_method as PaymentMethod) || null,
        paymentNote: q.payment_note || '',
        paymentDueDate: q.payment_due_date || null,
        isOverdue: overdueDays > 0,
        overdueDays,
        createdAt: q.created_at || '',
      });
    }

    if (!inPeriod) continue;

    // 3. Period P&L, Stage Breakdown, Watchlist & Telemetry
    acceptedQuotesInPeriod += 1;
    totalRevenue += total;
    totalSteel += analytics.steelCost;
    totalLaserRev += analytics.laserRev;
    totalBendRev += analytics.bendRev;
    totalOpsRev += analytics.opsRev;
    totalExtraCost += extraCost;
    periodCashCollected += paidAmount;

    if (remainingDebt <= 0) {
      paidInFullCount += 1;
    } else {
      unpaidOrderCount += 1;
    }

    if (analytics.isCustomerSupplied) {
      customerSuppliedOrderCount += 1;
      customerSuppliedRevenue += total;
    }

    const estimatedGross = total - analytics.steelCost;
    const actualGross = estimatedGross - extraCost;

    jobWatchlist.push({
      quoteId: q.id,
      quoteNumber: q.quote_number,
      clientId: clientKey,
      clientName,
      clientPhone,
      total,
      steelCost: analytics.steelCost,
      isCustomerSupplied: analytics.isCustomerSupplied,
      estimatedGross,
      estimatedMarginPct: total > 0 ? (estimatedGross / total) * 100 : 0,
      extraCost,
      extraCostNote: q.extra_cost_note || '',
      actualGross,
      actualMarginPct: total > 0 ? (actualGross / total) * 100 : 0,
      shopStage,
      deliveryDueDate: q.delivery_due_date || null,
      createdAt: q.created_at || '',
    });

    // Machine & Nesting Telemetry
    laserCutMeters += analytics.cutMeters;
    laserPierceCount += analytics.pierceCount;
    laserBeamHours += analytics.beamHours;
    bendingStrokes += analytics.bendStrokes;
    bentPartTypesCount += analytics.bentPartTypes;
    if (analytics.utilizationPct !== null) {
      utilWeightedSum += analytics.utilizationPct;
      utilWeightCount += 1;
    }

    // OTD (On-Time Delivery) calculation
    if (q.delivery_due_date) {
      const dueDate = parseSqliteDateSafe(q.delivery_due_date);
      if (dueDate) {
        const dueEnd = new Date(
          dueDate.getFullYear(),
          dueDate.getMonth(),
          dueDate.getDate(),
          23,
          59,
          59,
        ).getTime();

        if (shopStage === 'delivered') {
          otdDeliveredCount += 1;
          const completedAt =
            parseSqliteDateSafe(q.production_completed_at) ||
            parseSqliteDateSafe(q.updated_at) ||
            now;
          if (completedAt.getTime() <= dueEnd) {
            otdOnTimeCount += 1;
          } else {
            lateOrdersCount += 1;
          }
        } else if (now.getTime() > dueEnd) {
          lateOrdersCount += 1;
          if (shopStage === 'outsource') {
            lateOutsourceCount += 1;
          }
        }
      }
    } else if (shopStage === 'delivered') {
      otdDeliveredCount += 1;
      otdOnTimeCount += 1;
    }

    // Material consumption aggregation
    for (const mi of analytics.materialItems) {
      const mKey = normalizeMatKey(mi.materialGroup, mi.grade, mi.thickness);
      const existing = sheetAggMap.get(mKey) || {
        materialGroup: mi.materialGroup,
        grade: mi.grade,
        thickness: mi.thickness,
        sheetsUsed: 0,
        totalAreaM2: 0,
        materialCost: 0,
        utilSum: 0,
        utilCount: 0,
      };
      existing.sheetsUsed += mi.sheetCount;
      existing.totalAreaM2 += mi.areaM2;
      existing.materialCost += mi.cost;
      if (mi.utilizationPct !== null) {
        existing.utilSum += mi.utilizationPct;
        existing.utilCount += 1;
      }
      sheetAggMap.set(mKey, existing);
    }
  }

  // Build customer debts sorted by overdue desc then debt desc
  const customerDebts = Array.from(customerDebtMap.values()).sort(
    (a, b) => Number(b.isOverdue) - Number(a.isOverdue) || b.totalDebt - a.totalDebt,
  );
  const orderPayments = Array.from(orderPaymentsMap.values()).sort(
    (a, b) => Number(b.isOverdue) - Number(a.isOverdue) || b.remainingDebt - a.remainingDebt,
  );

  const totalReceivable = customerDebts.reduce((s, c) => s + c.totalDebt, 0);
  const overdueClientCount = customerDebts.filter((c) => c.isOverdue).length;
  const overdueOrderCount = orderPayments.filter((o) => o.isOverdue).length;

  const fabricationRevenue = Math.max(0, totalRevenue - totalSteel);
  const grossProfit = totalRevenue - totalSteel - totalExtraCost;
  const netProfit = grossProfit - periodOverhead;

  // Build 5-month trend array
  const fiveMonthTrend: FiveMonthTrendPoint[] = trailingMonthKeys.map((mk) => {
    const b = trendBuckets.get(mk) || { revenue: 0, steelCost: 0, extraCost: 0 };
    const monthGross = b.revenue - b.steelCost - b.extraCost;
    const monthExp = expenseMap.get(mk)?.totalOverhead ?? activeExpense.totalOverhead;
    const [, mm] = mk.split('-');
    return {
      monthKey: mk,
      shortLabel: `T${mm}`,
      revenue: b.revenue,
      steelCost: b.steelCost,
      extraCost: b.extraCost,
      grossProfit: monthGross,
      fixedOverhead: monthExp,
      netProfit: monthGross - monthExp,
      isCurrent: mk === activeMonthKey,
    };
  });

  // Build stage revenue breakdown
  const stageRevenueBreakdown: StageRevenueItem[] = [
    {
      key: 'steel',
      labelVi: 'Vật tư Tôn (Đơn bao tôn)',
      labelEn: 'Sheet Metal Material',
      amount: totalSteel,
      percentage: totalRevenue > 0 ? (totalSteel / totalRevenue) * 100 : 0,
      color: '#64748b',
    },
    {
      key: 'laser',
      labelVi: 'Công cắt Laser Fiber',
      labelEn: 'Fiber Laser Cutting',
      amount: totalLaserRev,
      percentage: totalRevenue > 0 ? (totalLaserRev / totalRevenue) * 100 : 0,
      color: '#1976d2',
    },
    {
      key: 'bending',
      labelVi: 'Công chấn CNC',
      labelEn: 'CNC Press Brake Bending',
      amount: totalBendRev,
      percentage: totalRevenue > 0 ? (totalBendRev / totalRevenue) * 100 : 0,
      color: '#d97706',
    },
    {
      key: 'operations',
      labelVi: 'Công đoạn phụ (Taro/Hàn/Khác)',
      labelEn: 'Secondary Operations',
      amount: totalOpsRev,
      percentage: totalRevenue > 0 ? (totalOpsRev / totalRevenue) * 100 : 0,
      color: '#16a34a',
    },
  ];

  // Build Sheet Consumption + Remnant Reuse + Material Stock reconciliation
  const remnantByMatKey = new Map<string, { count: number; areaM2: number }>();
  for (const rem of remnants) {
    const rKey = normalizeMatKey(rem.material_group, rem.material_grade, rem.material_thickness);
    const ex = remnantByMatKey.get(rKey) || { count: 0, areaM2: 0 };
    const qty = Math.max(0, Number(rem.quantity) || 0);
    ex.count += qty;
    ex.areaM2 += ((Number(rem.width) * Number(rem.height)) / 1_000_000) * qty;
    remnantByMatKey.set(rKey, ex);
  }

  // Also include low-stock materials from `material_stock` that have stock < min_quantity even if 0 cut this period
  for (const s of stockList) {
    if (s.quantity_in_stock < s.min_quantity) {
      const mKey = normalizeMatKey(s.name, s.grade, s.thickness);
      if (!sheetAggMap.has(mKey)) {
        sheetAggMap.set(mKey, {
          materialGroup: s.name,
          grade: s.grade,
          thickness: s.thickness,
          sheetsUsed: 0,
          totalAreaM2: 0,
          materialCost: 0,
          utilSum: 0,
          utilCount: 0,
        });
      }
    }
  }

  const sheetConsumption: SheetConsumptionRow[] = Array.from(sheetAggMap.entries())
    .map(([key, item]) => {
      const matchingStocks = stockList.filter(
        (s) =>
          s.name.toLowerCase() === item.materialGroup.toLowerCase() &&
          Math.abs(s.thickness - item.thickness) < 0.05 &&
          (!item.grade || s.grade.toLowerCase() === item.grade.toLowerCase()),
      );
      const matchedStock =
        matchingStocks.length > 0
          ? matchingStocks.sort(
              (a, b) =>
                (a.quantity_in_stock - a.min_quantity) -
                (b.quantity_in_stock - b.min_quantity),
            )[0]
          : undefined;
      const remInfo = remnantByMatKey.get(key) || { count: 0, areaM2: 0 };
      const density = matchedStock?.density || defaultDensityForMaterial(item.materialGroup);
      const weightKg = Math.round(item.totalAreaM2 * (item.thickness / 1000) * density);
      const spec = matchedStock
        ? `${item.thickness}mm · ${matchedStock.sheet_width}×${matchedStock.sheet_max_length}`
        : `${item.thickness}mm`;

      let stockStatus: SheetConsumptionRow['stockStatus'] = 'untracked';
      const stockLeft = matchedStock ? matchedStock.quantity_in_stock : null;
      const minStock = matchedStock ? matchedStock.min_quantity : null;
      if (stockLeft !== null && minStock !== null) {
        if (stockLeft <= Math.max(2, Math.floor(minStock * 0.5)) && stockLeft < minStock) {
          stockStatus = 'critical';
        } else if (stockLeft < minStock) {
          stockStatus = 'low';
        } else {
          stockStatus = 'ok';
        }
      }

      return {
        key,
        materialGroup: item.materialGroup,
        grade: item.grade,
        thickness: item.thickness,
        sheetSpec: spec,
        sheetsUsed: item.sheetsUsed,
        weightKg,
        totalAreaM2: item.totalAreaM2,
        avgUtilizationPct: item.utilCount > 0 ? item.utilSum / item.utilCount : 0,
        materialCost: item.materialCost,
        remnantCount: remInfo.count,
        remnantAreaM2: remInfo.areaM2,
        stockLeft,
        minStock,
        stockStatus,
      };
    })
    .sort((a, b) => b.sheetsUsed - a.sheetsUsed || b.materialCost - a.materialCost);

  const avgNestingUtilizationPct = utilWeightCount > 0 ? utilWeightedSum / utilWeightCount : 0;
  const otdTotalBase = otdDeliveredCount + lateOrdersCount;
  const otdRatePct = otdTotalBase > 0 ? (otdOnTimeCount / otdTotalBase) * 100 : 100;

  return {
    period: range,
    activeMonthKey,
    expense: activeExpense,
    kpis: {
      totalRevenue,
      steelRevenue: totalSteel,
      fabricationRevenue,
      steelSharePct: totalRevenue > 0 ? Math.round((totalSteel / totalRevenue) * 100) : 0,
      fabricationSharePct:
        totalRevenue > 0 ? 100 - Math.round((totalSteel / totalRevenue) * 100) : 0,
      cashCollected: periodCashCollected,
      cashRatioPct: totalRevenue > 0 ? (periodCashCollected / totalRevenue) * 100 : 0,
      totalReceivable,
      overdueClientCount,
      overdueOrderCount,
      totalExtraCost,
      grossProfit,
      monthlyOverhead: periodOverhead,
      netProfit,
      netMarginPct: totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0,
      breakEvenRatioPct:
        periodOverhead > 0 ? (grossProfit / periodOverhead) * 100 : grossProfit > 0 ? 100 : 0,
      conversionRate:
        totalQuotesInPeriod > 0 ? (acceptedQuotesInPeriod / totalQuotesInPeriod) * 100 : 0,
      totalQuotes: totalQuotesInPeriod,
      acceptedQuotes: acceptedQuotesInPeriod,
      paidInFullCount,
      unpaidOrderCount,
      overheadConfigured,
    },
    fiveMonthTrend,
    stageRevenueBreakdown,
    customerSuppliedOrderCount,
    customerSuppliedRevenue,
    jobWatchlist,
    customerDebts,
    orderPayments,
    telemetry: {
      laserCutMeters,
      laserPierceCount,
      laserBeamHours,
      laserMaintenanceCycleHours: 100,
      bendingStrokes,
      bentPartTypesCount,
      avgNestingUtilizationPct,
      avgScrapPct: avgNestingUtilizationPct > 0 ? Math.max(0, 100 - avgNestingUtilizationPct) : 0,
      otdDeliveredCount,
      otdOnTimeCount,
      otdRatePct,
      lateOrdersCount,
      lateOutsourceCount,
    },
    sheetConsumption,
  };
}

export default {
  getMonthlyExpense,
  getPreviousMonthlyExpense,
  upsertMonthlyExpense,
  getMiniErpReport,
};
