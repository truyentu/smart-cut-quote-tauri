/**
 * Reporting Repository
 * Aggregate queries for business analytics (with UTC-safe date filtering & modern QuoteSummary parsing)
 */

import { query } from './connection';
import { formatMonthKey, parseSqliteDateSafe } from '../services/miniErpHelpers';
import type {
  RevenueKPIs,
  MonthlyRevenue,
  QuoteStatusBreakdown,
  MaterialUsageData,
  TopClientData,
  DateRange,
} from '../types/reporting';

interface RawQuoteRow {
  id: string;
  client_id: string | null;
  status: string;
  total: number;
  data: string | null;
  created_at: string | null;
}

function isInDateRange(createdAt: string | null | undefined, fromMs: number, toMs: number): boolean {
  const parsed = parseSqliteDateSafe(createdAt);
  if (!parsed) return false;
  const ts = parsed.getTime();
  return ts >= fromMs && ts <= toMs;
}

async function fetchNonDeletedQuotes(): Promise<RawQuoteRow[]> {
  return query<RawQuoteRow>(`
    SELECT id, client_id, status, total, data, created_at
    FROM quotes
    WHERE (deleted = 0 OR deleted IS NULL)
  `);
}

/**
 * Get revenue KPIs for a date range (UTC/UTC+7 safe)
 */
export async function getRevenueKPIs(range: DateRange): Promise<RevenueKPIs> {
  const fromMs = range.from.getTime();
  const toMs = range.to.getTime();
  const durationMs = Math.max(1, toMs - fromMs);
  const prevFromMs = fromMs - durationMs;

  const allRows = await fetchNonDeletedQuotes();

  let totalRevenue = 0;
  let totalQuotes = 0;
  let accepted = 0;
  let rejected = 0;
  let sent = 0;
  let prevRevenue = 0;

  for (const row of allRows) {
    const parsed = parseSqliteDateSafe(row.created_at);
    if (!parsed) continue;
    const ts = parsed.getTime();
    const amount = Number(row.total) || 0;

    if (ts >= fromMs && ts <= toMs) {
      totalQuotes += 1;
      if (row.status === 'accepted') {
        accepted += 1;
        totalRevenue += amount;
      } else if (row.status === 'rejected') {
        rejected += 1;
      } else if (row.status === 'sent') {
        sent += 1;
      }
    } else if (ts >= prevFromMs && ts < fromMs) {
      if (row.status === 'accepted') {
        prevRevenue += amount;
      }
    }
  }

  return {
    totalRevenue,
    totalQuotes,
    quotesAccepted: accepted,
    quotesRejected: rejected,
    quotesSent: sent,
    conversionRate: totalQuotes > 0 ? (accepted / totalQuotes) * 100 : 0,
    averageOrderValue: accepted > 0 ? totalRevenue / accepted : 0,
    previousPeriodRevenue: prevRevenue,
    revenueTrend:
      prevRevenue > 0
        ? ((totalRevenue - prevRevenue) / prevRevenue) * 100
        : totalRevenue > 0
          ? 100
          : 0,
  };
}

/**
 * Get monthly revenue data for chart (UTC/UTC+7 safe)
 */
export async function getMonthlyRevenue(range: DateRange): Promise<MonthlyRevenue[]> {
  const fromMs = range.from.getTime();
  const toMs = range.to.getTime();
  const allRows = await fetchNonDeletedQuotes();

  const bucketMap = new Map<
    string,
    { revenue: number; quoteCount: number; acceptedCount: number }
  >();

  for (const row of allRows) {
    const parsed = parseSqliteDateSafe(row.created_at);
    if (!parsed) continue;
    const ts = parsed.getTime();
    if (ts < fromMs || ts > toMs) continue;

    const month = formatMonthKey(parsed);
    const existing = bucketMap.get(month) || { revenue: 0, quoteCount: 0, acceptedCount: 0 };
    existing.quoteCount += 1;
    if (row.status === 'accepted') {
      existing.acceptedCount += 1;
      existing.revenue += Number(row.total) || 0;
    }
    bucketMap.set(month, existing);
  }

  return Array.from(bucketMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, stats]) => ({
      month,
      monthLabel: formatMonthLabel(month),
      revenue: stats.revenue,
      quoteCount: stats.quoteCount,
      acceptedCount: stats.acceptedCount,
    }));
}

/**
 * Get quote status breakdown for pie chart
 */
export async function getQuoteStatusBreakdown(range: DateRange): Promise<QuoteStatusBreakdown[]> {
  const fromMs = range.from.getTime();
  const toMs = range.to.getTime();
  const allRows = await fetchNonDeletedQuotes();

  const statusMap = new Map<string, { count: number; totalValue: number }>();
  let totalCount = 0;

  for (const row of allRows) {
    if (!isInDateRange(row.created_at, fromMs, toMs)) continue;
    totalCount += 1;
    const key = row.status || 'draft';
    const existing = statusMap.get(key) || { count: 0, totalValue: 0 };
    existing.count += 1;
    existing.totalValue += Number(row.total) || 0;
    statusMap.set(key, existing);
  }

  return Array.from(statusMap.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .map(([status, stats]) => ({
      status,
      count: stats.count,
      percentage: totalCount > 0 ? (stats.count / totalCount) * 100 : 0,
      totalValue: stats.totalValue,
    }));
}

/**
 * Get material usage breakdown.
 * Reads modern `summary.materialCostsByType` first, then falls back to `files` or legacy `data.parts`.
 */
export async function getMaterialUsage(range: DateRange): Promise<MaterialUsageData[]> {
  const fromMs = range.from.getTime();
  const toMs = range.to.getTime();
  const allRows = await fetchNonDeletedQuotes();

  const materialMap = new Map<string, MaterialUsageData>();

  const addEntry = (
    materialName: string,
    grade: string,
    thickness: number,
    sheetCount: number,
    totalArea: number,
    totalCost: number,
  ) => {
    const key = `${materialName.toLowerCase()}_${grade.toLowerCase()}_${thickness}`;
    const existing = materialMap.get(key) || {
      materialName,
      grade,
      thickness,
      sheetCount: 0,
      totalArea: 0,
      totalCost: 0,
      percentage: 0,
    };
    existing.sheetCount += sheetCount;
    existing.totalArea += totalArea;
    existing.totalCost += totalCost;
    materialMap.set(key, existing);
  };

  for (const row of allRows) {
    if (row.status !== 'accepted' || !row.data) continue;
    if (!isInDateRange(row.created_at, fromMs, toMs)) continue;

    try {
      const data = JSON.parse(row.data);

      // 1. Modern QuoteSummary.materialCostsByType
      const byType = data?.summary?.materialCostsByType;
      if (Array.isArray(byType) && byType.length > 0) {
        const isCustomerSupplied = Boolean(data?.summary?.customerSuppliedMaterial);
        for (const item of byType) {
          const matName = item.materialGroup || item.materialName || 'Unknown';
          const grade = item.grade || '';
          const thickness = Number(item.thickness) || 0;
          const areaM2 = Math.max(0, Number(item.area) || 0);
          const sheetAreaM2 =
            item.stripWidth && item.stripHeight
              ? (Number(item.stripWidth) * Number(item.stripHeight)) / 1_000_000
              : 2.9768; // 1220x2440 default
          const sheets = areaM2 > 0 ? Math.max(1, Math.ceil(areaM2 / Math.max(0.5, sheetAreaM2))) : 1;
          const cost = isCustomerSupplied ? 0 : Math.max(0, Number(item.totalCost) || 0);
          addEntry(matName, grade, thickness, sheets, areaM2, cost);
        }
        continue;
      }

      // 2. Modern `files` array fallback (if materialCostsByType wasn't stored)
      if (Array.isArray(data?.files) && data.files.length > 0) {
        for (const f of data.files) {
          const matName = f.material?.name || f.materialGroup || 'Unknown';
          const grade = f.material?.grade || f.materialGrade || '';
          const thickness = Number(f.material?.thickness ?? f.materialThickness) || 0;
          const qty = Math.max(1, Number(f.quantity) || 1);
          const partAreaMm2 = Number(f.metadata?.area) || 0;
          const areaM2 = (partAreaMm2 / 1_000_000) * qty;
          addEntry(matName, grade, thickness, Math.max(1, Math.ceil(areaM2 / 2.9768)), areaM2, 0);
        }
        continue;
      }

      // 3. Legacy `data.parts` fallback
      if (Array.isArray(data?.parts) && data.parts.length > 0) {
        for (const part of data.parts) {
          const matName = part.material_name || part.materialName || part.material?.name || 'Unknown';
          const grade = part.material_grade || part.materialGrade || part.material?.grade || '';
          const thickness = Number(part.thickness ?? part.material?.thickness) || 0;
          const sheets = Number(part.sheet_count || part.sheetCount) || 1;
          const area = Number(part.area) || 0;
          const cost = Number(part.material_cost || part.materialCost || part.costs?.material) || 0;
          addEntry(matName, grade, thickness, sheets, area, cost);
        }
      }
    } catch {
      // Skip malformed JSON
    }
  }

  const materials = Array.from(materialMap.values());
  const totalCost = materials.reduce((sum, m) => sum + m.totalCost, 0);
  const totalArea = materials.reduce((sum, m) => sum + m.totalArea, 0);

  for (const m of materials) {
    m.percentage =
      totalCost > 0
        ? (m.totalCost / totalCost) * 100
        : totalArea > 0
          ? (m.totalArea / totalArea) * 100
          : 0;
  }

  return materials.sort((a, b) => b.totalCost - a.totalCost || b.totalArea - a.totalArea);
}

/**
 * Get top clients by revenue (UTC/UTC+7 safe)
 */
export async function getTopClients(range: DateRange, limit: number = 10): Promise<TopClientData[]> {
  const fromMs = range.from.getTime();
  const toMs = range.to.getTime();

  const [quotes, clients] = await Promise.all([
    fetchNonDeletedQuotes(),
    query<{ id: string; company_name: string; phone: string | null }>(
      'SELECT id, company_name, phone FROM clients',
    ),
  ]);

  const clientLookup = new Map(clients.map((c) => [c.id, c]));
  const agg = new Map<string, TopClientData>();

  for (const q of quotes) {
    if (!isInDateRange(q.created_at, fromMs, toMs)) continue;

    let clientId = q.client_id || '';
    let clientName = '';
    let phone = '';

    if (clientId && clientLookup.has(clientId)) {
      const c = clientLookup.get(clientId)!;
      clientName = c.company_name || 'Unknown';
      phone = c.phone || '';
    } else if (q.data) {
      try {
        const parsed = JSON.parse(q.data);
        clientName = parsed?.client?.company || parsed?.client?.name || 'Unknown';
        phone = parsed?.client?.phone || '';
        clientId = parsed?.client?.id || `inline_${clientName}`;
      } catch {
        clientName = 'Unknown';
        clientId = `inline_${q.id}`;
      }
    } else {
      continue;
    }

    const existing = agg.get(clientId) || {
      clientId,
      clientName,
      phone,
      totalQuotes: 0,
      acceptedQuotes: 0,
      totalRevenue: 0,
      lastQuoteDate: q.created_at || '',
    };

    existing.totalQuotes += 1;
    if (q.status === 'accepted') {
      existing.acceptedQuotes += 1;
      existing.totalRevenue += Number(q.total) || 0;
    }
    if ((q.created_at || '') > existing.lastQuoteDate) {
      existing.lastQuoteDate = q.created_at || '';
    }
    agg.set(clientId, existing);
  }

  return Array.from(agg.values())
    .sort((a, b) => b.totalRevenue - a.totalRevenue)
    .slice(0, limit);
}

/**
 * Fetch full legacy business report for a date range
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
