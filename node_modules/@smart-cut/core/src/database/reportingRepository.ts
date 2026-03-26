/**
 * Reporting Repository
 * Aggregate queries for business analytics
 */

import { query } from './connection';
import type {
  RevenueKPIs,
  MonthlyRevenue,
  QuoteStatusBreakdown,
  MaterialUsageData,
  TopClientData,
  DateRange,
} from '../types/reporting';

/**
 * Get revenue KPIs for a date range
 */
export async function getRevenueKPIs(range: DateRange): Promise<RevenueKPIs> {
  const from = range.from.toISOString();
  const to = range.to.toISOString();

  // Current period stats
  const rows = await query<{
    total_revenue: number;
    total_quotes: number;
    accepted: number;
    rejected: number;
    sent: number;
    avg_order: number;
  }>(`
    SELECT
      COALESCE(SUM(CASE WHEN status = 'accepted' THEN total ELSE 0 END), 0) as total_revenue,
      COUNT(*) as total_quotes,
      SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) as accepted,
      SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected,
      SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) as sent,
      COALESCE(AVG(CASE WHEN status = 'accepted' THEN total END), 0) as avg_order
    FROM quotes
    WHERE (deleted = 0 OR deleted IS NULL)
      AND created_at >= ? AND created_at <= ?
  `, [from, to]);

  // Previous period (same duration before from)
  const durationMs = range.to.getTime() - range.from.getTime();
  const prevFrom = new Date(range.from.getTime() - durationMs).toISOString();

  const prevRows = await query<{ prev_revenue: number }>(`
    SELECT COALESCE(SUM(CASE WHEN status = 'accepted' THEN total ELSE 0 END), 0) as prev_revenue
    FROM quotes
    WHERE (deleted = 0 OR deleted IS NULL)
      AND created_at >= ? AND created_at < ?
  `, [prevFrom, from]);

  const r = rows[0] || { total_revenue: 0, total_quotes: 0, accepted: 0, rejected: 0, sent: 0, avg_order: 0 };
  const prevRevenue = prevRows[0]?.prev_revenue || 0;
  const totalQuotes = r.total_quotes || 0;
  const accepted = r.accepted || 0;

  return {
    totalRevenue: r.total_revenue,
    totalQuotes,
    quotesAccepted: accepted,
    quotesRejected: r.rejected || 0,
    quotesSent: r.sent || 0,
    conversionRate: totalQuotes > 0 ? (accepted / totalQuotes) * 100 : 0,
    averageOrderValue: r.avg_order || 0,
    previousPeriodRevenue: prevRevenue,
    revenueTrend: prevRevenue > 0
      ? ((r.total_revenue - prevRevenue) / prevRevenue) * 100
      : r.total_revenue > 0 ? 100 : 0,
  };
}

/**
 * Get monthly revenue data for chart
 */
export async function getMonthlyRevenue(range: DateRange): Promise<MonthlyRevenue[]> {
  const from = range.from.toISOString();
  const to = range.to.toISOString();

  const rows = await query<{
    month: string;
    revenue: number;
    quote_count: number;
    accepted_count: number;
  }>(`
    SELECT
      strftime('%Y-%m', created_at) as month,
      COALESCE(SUM(CASE WHEN status = 'accepted' THEN total ELSE 0 END), 0) as revenue,
      COUNT(*) as quote_count,
      SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) as accepted_count
    FROM quotes
    WHERE (deleted = 0 OR deleted IS NULL)
      AND created_at >= ? AND created_at <= ?
    GROUP BY strftime('%Y-%m', created_at)
    ORDER BY month ASC
  `, [from, to]);

  return rows.map(r => ({
    month: r.month,
    monthLabel: formatMonthLabel(r.month),
    revenue: r.revenue,
    quoteCount: r.quote_count,
    acceptedCount: r.accepted_count,
  }));
}

/**
 * Get quote status breakdown for pie chart
 */
export async function getQuoteStatusBreakdown(range: DateRange): Promise<QuoteStatusBreakdown[]> {
  const from = range.from.toISOString();
  const to = range.to.toISOString();

  const rows = await query<{
    status: string;
    count: number;
    total_value: number;
  }>(`
    SELECT
      status,
      COUNT(*) as count,
      COALESCE(SUM(total), 0) as total_value
    FROM quotes
    WHERE (deleted = 0 OR deleted IS NULL)
      AND created_at >= ? AND created_at <= ?
    GROUP BY status
    ORDER BY count DESC
  `, [from, to]);

  const totalCount = rows.reduce((sum, r) => sum + r.count, 0);

  return rows.map(r => ({
    status: r.status,
    count: r.count,
    percentage: totalCount > 0 ? (r.count / totalCount) * 100 : 0,
    totalValue: r.total_value,
  }));
}

/**
 * Get material usage breakdown
 * Parses the JSON `data` column from quotes to extract material info
 */
export async function getMaterialUsage(range: DateRange): Promise<MaterialUsageData[]> {
  const from = range.from.toISOString();
  const to = range.to.toISOString();

  // Get accepted quotes with their data blobs
  const rows = await query<{ data: string; total: number }>(`
    SELECT data, total
    FROM quotes
    WHERE (deleted = 0 OR deleted IS NULL)
      AND status = 'accepted'
      AND data IS NOT NULL
      AND created_at >= ? AND created_at <= ?
  `, [from, to]);

  // Aggregate material usage from quote data JSON
  const materialMap = new Map<string, MaterialUsageData>();

  for (const row of rows) {
    try {
      const data = JSON.parse(row.data);
      if (!data.parts || !Array.isArray(data.parts)) continue;

      for (const part of data.parts) {
        const matName = part.material_name || part.materialName || 'Unknown';
        const grade = part.material_grade || part.materialGrade || '';
        const thickness = part.thickness || 0;
        const key = `${matName}_${grade}_${thickness}`;

        const existing = materialMap.get(key) || {
          materialName: matName,
          grade,
          thickness,
          sheetCount: 0,
          totalArea: 0,
          totalCost: 0,
          percentage: 0,
        };

        existing.sheetCount += part.sheet_count || part.sheetCount || 1;
        existing.totalArea += part.area || 0;
        existing.totalCost += part.material_cost || part.materialCost || 0;
        materialMap.set(key, existing);
      }
    } catch {
      // Skip invalid JSON
    }
  }

  const materials = Array.from(materialMap.values());
  const totalCost = materials.reduce((sum, m) => sum + m.totalCost, 0);

  // Calculate percentages
  for (const m of materials) {
    m.percentage = totalCost > 0 ? (m.totalCost / totalCost) * 100 : 0;
  }

  return materials.sort((a, b) => b.totalCost - a.totalCost);
}

/**
 * Get top clients by revenue
 */
export async function getTopClients(range: DateRange, limit: number = 10): Promise<TopClientData[]> {
  const from = range.from.toISOString();
  const to = range.to.toISOString();

  const rows = await query<{
    client_id: string;
    company_name: string;
    phone: string;
    total_quotes: number;
    accepted_quotes: number;
    total_revenue: number;
    last_quote_date: string;
  }>(`
    SELECT
      c.id as client_id,
      COALESCE(c.company_name, 'Unknown') as company_name,
      COALESCE(c.phone, '') as phone,
      COUNT(q.id) as total_quotes,
      SUM(CASE WHEN q.status = 'accepted' THEN 1 ELSE 0 END) as accepted_quotes,
      COALESCE(SUM(CASE WHEN q.status = 'accepted' THEN q.total ELSE 0 END), 0) as total_revenue,
      MAX(q.created_at) as last_quote_date
    FROM clients c
    INNER JOIN quotes q ON q.client_id = c.id
    WHERE (q.deleted = 0 OR q.deleted IS NULL)
      AND q.created_at >= ? AND q.created_at <= ?
    GROUP BY c.id
    ORDER BY total_revenue DESC
    LIMIT ?
  `, [from, to, limit]);

  return rows.map(r => ({
    clientId: r.client_id,
    clientName: r.company_name,
    phone: r.phone,
    totalQuotes: r.total_quotes,
    acceptedQuotes: r.accepted_quotes,
    totalRevenue: r.total_revenue,
    lastQuoteDate: r.last_quote_date,
  }));
}

/**
 * Fetch full business report for a date range
 */
export async function getBusinessReport(range: DateRange) {
  const [kpis, monthlyRevenue, quoteBreakdown, materialUsage, topClients] = await Promise.all([
    getRevenueKPIs(range),
    getMonthlyRevenue(range),
    getQuoteStatusBreakdown(range),
    getMaterialUsage(range),
    getTopClients(range),
  ]);

  return { period: range, kpis, monthlyRevenue, quoteBreakdown, materialUsage, topClients };
}

// Helper
function formatMonthLabel(yyyymm: string): string {
  const [year, month] = yyyymm.split('-');
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const idx = parseInt(month, 10) - 1;
  return `${monthNames[idx] || month} ${year}`;
}

export default {
  getRevenueKPIs,
  getMonthlyRevenue,
  getQuoteStatusBreakdown,
  getMaterialUsage,
  getTopClients,
  getBusinessReport,
};
