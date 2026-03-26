/**
 * Reporting Types
 * Data structures for business analytics and reporting
 */

export type ReportPeriod = 'this_week' | 'this_month' | 'last_month' | 'this_quarter' | 'this_year' | 'custom';

export interface DateRange {
  from: Date;
  to: Date;
  label: ReportPeriod;
}

/** KPI summary cards data */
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

/** Full report data bundle */
export interface BusinessReport {
  period: DateRange;
  kpis: RevenueKPIs;
  monthlyRevenue: MonthlyRevenue[];
  quoteBreakdown: QuoteStatusBreakdown[];
  materialUsage: MaterialUsageData[];
  topClients: TopClientData[];
}
