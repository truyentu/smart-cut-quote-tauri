/**
 * Reporting & Workshop Mini-ERP Types
 * Data structures for business analytics, P&L break-even, receivables, and shopfloor telemetry.
 */

export type ReportPeriod = 'this_week' | 'this_month' | 'last_month' | 'this_quarter' | 'this_year' | 'custom';

export interface DateRange {
  from: Date;
  to: Date;
  label: ReportPeriod;
}

/** KPI summary cards data (legacy BusinessReport contract — kept intact for compatibility) */
export interface RevenueKPIs {
  totalRevenue: number;
  totalQuotes: number;
  quotesAccepted: number;
  quotesRejected: number;
  quotesSent: number;
  conversionRate: number;
  averageOrderValue: number;
  previousPeriodRevenue: number;
  revenueTrend: number;
}

/** Monthly revenue data for line chart */
export interface MonthlyRevenue {
  month: string;
  monthLabel: string;
  revenue: number;
  quoteCount: number;
  acceptedCount: number;
}

/** Quote status distribution for pie chart */
export interface QuoteStatusBreakdown {
  status: string;
  count: number;
  percentage: number;
  totalValue: number;
}

/** Material usage data */
export interface MaterialUsageData {
  materialName: string;
  grade: string;
  thickness: number;
  sheetCount: number;
  totalArea: number;
  totalCost: number;
  percentage: number;
}

/** Top client data */
export interface TopClientData {
  clientId: string;
  clientName: string;
  phone: string;
  totalQuotes: number;
  acceptedQuotes: number;
  totalRevenue: number;
  lastQuoteDate: string;
}

/** Full legacy report data bundle */
export interface BusinessReport {
  period: DateRange;
  kpis: RevenueKPIs;
  monthlyRevenue: MonthlyRevenue[];
  quoteBreakdown: QuoteStatusBreakdown[];
  materialUsage: MaterialUsageData[];
  topClients: TopClientData[];
}

// ============================================================================
// Workshop Mini-ERP v1 Types
// ============================================================================

export type WorkshopStage =
  | 'waiting_cut'
  | 'laser_cut'
  | 'bending'
  | 'outsource'
  | 'ready_ship'
  | 'delivered';

export type PaymentMethod = 'bank_transfer' | 'cash';

export interface WorkshopMonthlyExpense {
  monthKey: string; // YYYY-MM
  rentCost: number;
  payrollCost: number;
  electricityCost: number;
  gasCost: number;
  consumablesCost: number;
  machineLoanCost: number;
  totalOverhead: number;
  notes?: string | null;
  updatedAt?: string | null;
}

export interface WorkshopMonthlyExpenseInput {
  monthKey: string;
  rentCost: number;
  payrollCost: number;
  electricityCost: number;
  gasCost: number;
  consumablesCost: number;
  machineLoanCost: number;
  notes?: string;
}

export interface MiniErpKpis {
  totalRevenue: number;
  steelRevenue: number;
  fabricationRevenue: number;
  steelSharePct: number;
  fabricationSharePct: number;
  cashCollected: number;
  cashRatioPct: number;
  totalReceivable: number;
  overdueClientCount: number;
  overdueOrderCount: number;
  totalExtraCost: number;
  grossProfit: number;
  monthlyOverhead: number;
  netProfit: number;
  netMarginPct: number;
  breakEvenRatioPct: number;
  conversionRate: number;
  totalQuotes: number;
  acceptedQuotes: number;
  paidInFullCount: number;
  unpaidOrderCount: number;
  overheadConfigured: boolean;
}

export interface FiveMonthTrendPoint {
  monthKey: string; // YYYY-MM
  shortLabel: string; // e.g. T12
  revenue: number;
  steelCost: number;
  extraCost: number;
  grossProfit: number;
  fixedOverhead: number;
  netProfit: number;
  isCurrent: boolean;
}

export interface StageRevenueItem {
  key: 'steel' | 'laser' | 'bending' | 'operations';
  labelVi: string;
  labelEn: string;
  amount: number;
  percentage: number;
  color: string;
}

export interface JobMarginRow {
  quoteId: string;
  quoteNumber: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  total: number;
  steelCost: number;
  isCustomerSupplied: boolean;
  estimatedGross: number;
  estimatedMarginPct: number;
  extraCost: number;
  extraCostNote: string;
  actualGross: number;
  actualMarginPct: number;
  shopStage: WorkshopStage;
  deliveryDueDate: string | null;
  createdAt: string;
}

export interface CustomerDebtSummary {
  clientId: string;
  clientName: string;
  phone: string;
  orderCount: number;
  orderIds: string[];
  orderNumbers: string[];
  totalOrdered: number;
  totalPaid: number;
  totalDebt: number;
  isOverdue: boolean;
  maxOverdueDays: number;
  primaryQuoteId: string;
}

export interface OrderPaymentRow {
  quoteId: string;
  quoteNumber: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  shopStage: WorkshopStage;
  deliveryDueDate: string | null;
  total: number;
  paidAmount: number;
  remainingDebt: number;
  paymentMethod: PaymentMethod | null;
  paymentNote: string;
  paymentDueDate: string | null;
  isOverdue: boolean;
  overdueDays: number;
  createdAt: string;
}

export interface WorkshopTelemetry {
  laserCutMeters: number;
  laserPierceCount: number;
  laserBeamHours: number;
  laserMaintenanceCycleHours: number;
  bendingStrokes: number;
  bentPartTypesCount: number;
  avgNestingUtilizationPct: number;
  avgScrapPct: number;
  otdDeliveredCount: number;
  otdOnTimeCount: number;
  otdRatePct: number;
  lateOrdersCount: number;
  lateOutsourceCount: number;
}

export interface SheetConsumptionRow {
  key: string;
  materialGroup: string;
  grade: string;
  thickness: number;
  sheetSpec: string;
  sheetsUsed: number;
  weightKg: number;
  totalAreaM2: number;
  avgUtilizationPct: number;
  materialCost: number;
  remnantCount: number;
  remnantAreaM2: number;
  stockLeft: number | null;
  minStock: number | null;
  stockStatus: 'ok' | 'low' | 'critical' | 'untracked';
}

export interface MiniErpReport {
  period: DateRange;
  activeMonthKey: string;
  expense: WorkshopMonthlyExpense;
  kpis: MiniErpKpis;
  fiveMonthTrend: FiveMonthTrendPoint[];
  stageRevenueBreakdown: StageRevenueItem[];
  customerSuppliedOrderCount: number;
  customerSuppliedRevenue: number;
  jobWatchlist: JobMarginRow[];
  customerDebts: CustomerDebtSummary[];
  orderPayments: OrderPaymentRow[];
  telemetry: WorkshopTelemetry;
  sheetConsumption: SheetConsumptionRow[];
}
