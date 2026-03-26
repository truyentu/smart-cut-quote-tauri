# Enhanced Reporting & Excel Export — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a comprehensive business reporting page with charts, KPIs, and Excel export so shop owners can track revenue, materials, clients, and quote conversion rates.

**Architecture:** New `Reports` page accessible from sidebar. Uses existing `analyticsRepository` for per-client data, adds new `reportingRepository` for aggregate business analytics. Charts via Recharts (already installed). Excel export via new `xlsx` dependency. All data from SQLite `quotes` + `clients` + `material_stock` tables.

**Tech Stack:** Recharts 3.4 (existing), xlsx (new), MUI DataGrid (existing), MUI DatePicker (new)

---

## File Structure

```
src/
├── pages/
│   └── Reports.tsx                          # NEW - Main reports page with tabs
├── components/
│   └── Reports/
│       ├── RevenueOverview.tsx              # NEW - KPI cards + revenue chart
│       ├── QuoteAnalytics.tsx               # NEW - Quote status breakdown + conversion funnel
│       ├── MaterialUsage.tsx                # NEW - Material consumption pie/bar chart
│       ├── TopClients.tsx                   # NEW - Top clients table with revenue
│       └── DateRangeFilter.tsx              # NEW - Reusable date range picker
├── services/
│   └── database/
│       └── reportingRepository.ts           # NEW - Aggregate business queries
│   └── excelExportService.ts               # NEW - Excel workbook generation
├── types/
│   └── reporting.ts                         # NEW - Report data types
├── i18n/locales/
│   ├── en.ts                                # MODIFY - Add reports translation keys
│   └── vi.ts                                # MODIFY - Add reports translation keys
src-tauri/
├── migrations/
│   └── 010_add_reporting_views.sql          # NEW - Optimized reporting views (optional)
```

---

### Task 1: Install Dependencies & Add Types

**Files:**
- Modify: `smart-cut-quote/package.json`
- Create: `src/types/reporting.ts`

- [ ] **Step 1: Install xlsx and date-picker**

```bash
cd e:/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/smart-cut-quote
npm install xlsx @mui/x-date-pickers dayjs
```

- [ ] **Step 2: Create reporting types**

Create `src/types/reporting.ts`:

```typescript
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
  totalRevenue: number;          // completed orders total
  totalQuotes: number;           // all quotes in period
  quotesAccepted: number;
  quotesRejected: number;
  quotesSent: number;
  conversionRate: number;        // accepted / (accepted + rejected) * 100
  averageOrderValue: number;
  previousPeriodRevenue: number; // for trend comparison
  revenueTrend: number;          // % change vs previous period
}

/** Monthly revenue data for line chart */
export interface MonthlyRevenue {
  month: string;        // "2026-01"
  monthLabel: string;   // "T1" or "Jan"
  revenue: number;
  quoteCount: number;
  acceptedCount: number;
}

/** Quote status distribution for pie chart */
export interface QuoteStatusBreakdown {
  status: string;       // draft, sent, accepted, rejected
  count: number;
  percentage: number;
  totalValue: number;
}

/** Material usage data */
export interface MaterialUsageData {
  materialName: string;
  grade: string;
  thickness: number;
  sheetCount: number;       // number of sheets used (from quotes)
  totalArea: number;        // m² used
  totalCost: number;
  percentage: number;       // % of total material cost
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
```

- [ ] **Step 3: Commit**

```bash
git add package.json package-lock.json src/types/reporting.ts
git commit -m "feat(reporting): add xlsx dependency and reporting types"
```

---

### Task 2: Reporting Repository (Database Queries)

**Files:**
- Create: `src/services/database/reportingRepository.ts`
- Modify: `src/services/database/index.ts` (add export)

- [ ] **Step 1: Create reportingRepository.ts**

```typescript
/**
 * Reporting Repository
 * Aggregate business analytics queries for reporting dashboard
 */

import { query } from './connection';
import type {
  RevenueKPIs,
  MonthlyRevenue,
  QuoteStatusBreakdown,
  MaterialUsageData,
  TopClientData,
} from '../../types/reporting';

/**
 * Get revenue KPIs for a date range
 * Includes trend comparison with previous equivalent period
 */
export async function getRevenueKPIs(
  fromDate: string,   // ISO date "2026-01-01"
  toDate: string
): Promise<RevenueKPIs> {
  // Calculate previous period (same duration, shifted back)
  const from = new Date(fromDate);
  const to = new Date(toDate);
  const durationMs = to.getTime() - from.getTime();
  const prevFrom = new Date(from.getTime() - durationMs).toISOString().split('T')[0];
  const prevTo = fromDate;

  // Current period
  const currentSql = `
    SELECT
      COALESCE(SUM(CASE WHEN production_status = 'completed' THEN total ELSE 0 END), 0) as revenue,
      COUNT(*) as total_quotes,
      SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) as accepted,
      SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected,
      SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) as sent,
      COALESCE(AVG(CASE WHEN production_status = 'completed' THEN total END), 0) as avg_value
    FROM quotes
    WHERE deleted = 0
      AND created_at >= ? AND created_at <= ?
  `;
  const current = await query<any>(currentSql, [fromDate, toDate + ' 23:59:59']);

  // Previous period revenue
  const prevSql = `
    SELECT COALESCE(SUM(CASE WHEN production_status = 'completed' THEN total ELSE 0 END), 0) as revenue
    FROM quotes
    WHERE deleted = 0
      AND created_at >= ? AND created_at < ?
  `;
  const prev = await query<any>(prevSql, [prevFrom, prevTo]);

  const row = current[0] || {};
  const prevRevenue = prev[0]?.revenue || 0;
  const totalDecided = (row.accepted || 0) + (row.rejected || 0);
  const conversionRate = totalDecided > 0 ? ((row.accepted || 0) / totalDecided) * 100 : 0;
  const revenue = row.revenue || 0;
  const trend = prevRevenue > 0 ? ((revenue - prevRevenue) / prevRevenue) * 100 : 0;

  return {
    totalRevenue: revenue,
    totalQuotes: row.total_quotes || 0,
    quotesAccepted: row.accepted || 0,
    quotesRejected: row.rejected || 0,
    quotesSent: row.sent || 0,
    conversionRate: Math.round(conversionRate * 100) / 100,
    averageOrderValue: row.avg_value || 0,
    previousPeriodRevenue: prevRevenue,
    revenueTrend: Math.round(trend * 100) / 100,
  };
}

/**
 * Get monthly revenue data for chart
 */
export async function getMonthlyRevenue(
  fromDate: string,
  toDate: string
): Promise<MonthlyRevenue[]> {
  const sql = `
    SELECT
      strftime('%Y-%m', created_at) as month,
      COALESCE(SUM(CASE WHEN production_status = 'completed' THEN total ELSE 0 END), 0) as revenue,
      COUNT(*) as quote_count,
      SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END) as accepted_count
    FROM quotes
    WHERE deleted = 0
      AND created_at >= ? AND created_at <= ?
    GROUP BY month
    ORDER BY month ASC
  `;
  const rows = await query<any>(sql, [fromDate, toDate + ' 23:59:59']);

  return rows.map((r: any) => {
    const [year, monthNum] = r.month.split('-');
    return {
      month: r.month,
      monthLabel: `T${parseInt(monthNum)}/${year.slice(2)}`,
      revenue: r.revenue || 0,
      quoteCount: r.quote_count || 0,
      acceptedCount: r.accepted_count || 0,
    };
  });
}

/**
 * Get quote status breakdown for pie chart
 */
export async function getQuoteStatusBreakdown(
  fromDate: string,
  toDate: string
): Promise<QuoteStatusBreakdown[]> {
  const sql = `
    SELECT
      status,
      COUNT(*) as count,
      COALESCE(SUM(total), 0) as total_value
    FROM quotes
    WHERE deleted = 0
      AND created_at >= ? AND created_at <= ?
    GROUP BY status
  `;
  const rows = await query<any>(sql, [fromDate, toDate + ' 23:59:59']);
  const totalCount = rows.reduce((sum: number, r: any) => sum + (r.count || 0), 0);

  return rows.map((r: any) => ({
    status: r.status,
    count: r.count || 0,
    percentage: totalCount > 0 ? Math.round(((r.count || 0) / totalCount) * 10000) / 100 : 0,
    totalValue: r.total_value || 0,
  }));
}

/**
 * Get material usage from quote data JSON blobs
 * Parses the `data` column which stores QuoteData as JSON
 */
export async function getMaterialUsage(
  fromDate: string,
  toDate: string
): Promise<MaterialUsageData[]> {
  // Get all quotes with their JSON data in the period
  const sql = `
    SELECT data FROM quotes
    WHERE deleted = 0 AND data IS NOT NULL
      AND created_at >= ? AND created_at <= ?
      AND (status = 'accepted' OR production_status = 'completed')
  `;
  const rows = await query<any>(sql, [fromDate, toDate + ' 23:59:59']);

  // Aggregate material usage from JSON data
  const materialMap = new Map<string, {
    name: string; grade: string; thickness: number;
    cost: number; count: number;
  }>();

  for (const row of rows) {
    try {
      const data = JSON.parse(row.data);
      if (!data.parts) continue;
      for (const part of data.parts) {
        if (!part.material) continue;
        const key = `${part.material.name}_${part.material.grade}_${part.material.thickness}`;
        const existing = materialMap.get(key) || {
          name: part.material.name,
          grade: part.material.grade,
          thickness: part.material.thickness,
          cost: 0, count: 0,
        };
        existing.cost += part.costs?.material || 0;
        existing.count += part.quantity || 1;
        materialMap.set(key, existing);
      }
    } catch { /* skip invalid JSON */ }
  }

  const materials = Array.from(materialMap.values());
  const totalCost = materials.reduce((sum, m) => sum + m.cost, 0);

  return materials
    .map(m => ({
      materialName: m.name,
      grade: m.grade,
      thickness: m.thickness,
      sheetCount: m.count,
      totalArea: 0, // TODO: calculate from nesting data if available
      totalCost: m.cost,
      percentage: totalCost > 0 ? Math.round((m.cost / totalCost) * 10000) / 100 : 0,
    }))
    .sort((a, b) => b.totalCost - a.totalCost);
}

/**
 * Get top clients by revenue
 */
export async function getTopClients(
  fromDate: string,
  toDate: string,
  limit: number = 10
): Promise<TopClientData[]> {
  const sql = `
    SELECT
      c.id as client_id,
      c.company_name,
      c.phone,
      COUNT(q.id) as total_quotes,
      SUM(CASE WHEN q.status = 'accepted' THEN 1 ELSE 0 END) as accepted_quotes,
      COALESCE(SUM(CASE WHEN q.production_status = 'completed' THEN q.total ELSE 0 END), 0) as total_revenue,
      MAX(q.created_at) as last_quote_date
    FROM clients c
    INNER JOIN quotes q ON q.client_id = c.id AND q.deleted = 0
    WHERE q.created_at >= ? AND q.created_at <= ?
    GROUP BY c.id
    ORDER BY total_revenue DESC
    LIMIT ?
  `;
  const rows = await query<any>(sql, [fromDate, toDate + ' 23:59:59', limit]);

  return rows.map((r: any) => ({
    clientId: r.client_id,
    clientName: r.company_name,
    phone: r.phone || '',
    totalQuotes: r.total_quotes || 0,
    acceptedQuotes: r.accepted_quotes || 0,
    totalRevenue: r.total_revenue || 0,
    lastQuoteDate: r.last_quote_date || '',
  }));
}
```

- [ ] **Step 2: Add export to database index**

In `src/services/database/index.ts`, add:
```typescript
export {
  getRevenueKPIs,
  getMonthlyRevenue,
  getQuoteStatusBreakdown,
  getMaterialUsage,
  getTopClients,
} from './reportingRepository';
```

- [ ] **Step 3: Commit**

```bash
git add src/services/database/reportingRepository.ts src/services/database/index.ts
git commit -m "feat(reporting): add reportingRepository with aggregate business queries"
```

---

### Task 3: Excel Export Service

**Files:**
- Create: `src/services/excelExportService.ts`

- [ ] **Step 1: Create Excel export service**

```typescript
/**
 * Excel Export Service
 * Generate Excel workbooks from report data using xlsx library
 */

import * as XLSX from 'xlsx';
import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';
import type { BusinessReport } from '../types/reporting';
import { formatCurrency } from '../lib/formatCurrency';

/**
 * Generate and save an Excel report
 */
export async function exportReportToExcel(report: BusinessReport): Promise<boolean> {
  const wb = XLSX.utils.book_new();

  // Sheet 1: KPI Summary
  const kpiData = [
    ['Business Report Summary'],
    ['Period', `${report.period.from.toLocaleDateString()} - ${report.period.to.toLocaleDateString()}`],
    [''],
    ['Metric', 'Value'],
    ['Total Revenue', report.kpis.totalRevenue],
    ['Total Quotes', report.kpis.totalQuotes],
    ['Quotes Accepted', report.kpis.quotesAccepted],
    ['Quotes Rejected', report.kpis.quotesRejected],
    ['Conversion Rate', `${report.kpis.conversionRate}%`],
    ['Avg Order Value', report.kpis.averageOrderValue],
    ['Revenue Trend', `${report.kpis.revenueTrend > 0 ? '+' : ''}${report.kpis.revenueTrend}%`],
  ];
  const wsKPI = XLSX.utils.aoa_to_sheet(kpiData);
  XLSX.utils.book_append_sheet(wb, wsKPI, 'Summary');

  // Sheet 2: Monthly Revenue
  const monthlyData = [
    ['Month', 'Revenue', 'Quotes', 'Accepted'],
    ...report.monthlyRevenue.map(m => [m.monthLabel, m.revenue, m.quoteCount, m.acceptedCount]),
  ];
  const wsMonthly = XLSX.utils.aoa_to_sheet(monthlyData);
  XLSX.utils.book_append_sheet(wb, wsMonthly, 'Monthly Revenue');

  // Sheet 3: Quote Status
  const statusData = [
    ['Status', 'Count', 'Percentage', 'Total Value'],
    ...report.quoteBreakdown.map(q => [q.status, q.count, `${q.percentage}%`, q.totalValue]),
  ];
  const wsStatus = XLSX.utils.aoa_to_sheet(statusData);
  XLSX.utils.book_append_sheet(wb, wsStatus, 'Quote Status');

  // Sheet 4: Material Usage
  const materialData = [
    ['Material', 'Grade', 'Thickness (mm)', 'Sheets Used', 'Total Cost', 'Percentage'],
    ...report.materialUsage.map(m => [
      m.materialName, m.grade, m.thickness, m.sheetCount, m.totalCost, `${m.percentage}%`,
    ]),
  ];
  const wsMaterial = XLSX.utils.aoa_to_sheet(materialData);
  XLSX.utils.book_append_sheet(wb, wsMaterial, 'Material Usage');

  // Sheet 5: Top Clients
  const clientData = [
    ['Client', 'Phone', 'Total Quotes', 'Accepted', 'Revenue', 'Last Quote'],
    ...report.topClients.map(c => [
      c.clientName, c.phone, c.totalQuotes, c.acceptedQuotes,
      c.totalRevenue, c.lastQuoteDate,
    ]),
  ];
  const wsClients = XLSX.utils.aoa_to_sheet(clientData);
  XLSX.utils.book_append_sheet(wb, wsClients, 'Top Clients');

  // Save file
  const filePath = await save({
    title: 'Export Report',
    defaultPath: `report_${new Date().toISOString().split('T')[0]}.xlsx`,
    filters: [{ name: 'Excel', extensions: ['xlsx'] }],
  });

  if (!filePath) return false;

  const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  await writeFile(filePath, new Uint8Array(buffer));
  return true;
}

/**
 * Export raw quotes list to Excel
 */
export async function exportQuotesToExcel(
  quotes: Array<{
    quoteNumber: string;
    clientName: string;
    status: string;
    total: number;
    createdAt: string;
  }>
): Promise<boolean> {
  const wb = XLSX.utils.book_new();

  const data = [
    ['Quote #', 'Client', 'Status', 'Total', 'Date'],
    ...quotes.map(q => [q.quoteNumber, q.clientName, q.status, q.total, q.createdAt]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'Quotes');

  const filePath = await save({
    title: 'Export Quotes',
    defaultPath: `quotes_${new Date().toISOString().split('T')[0]}.xlsx`,
    filters: [{ name: 'Excel', extensions: ['xlsx'] }],
  });

  if (!filePath) return false;

  const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  await writeFile(filePath, new Uint8Array(buffer));
  return true;
}
```

- [ ] **Step 2: Commit**

```bash
git add src/services/excelExportService.ts
git commit -m "feat(reporting): add Excel export service with multi-sheet workbook generation"
```

---

### Task 4: DateRangeFilter Component

**Files:**
- Create: `src/components/Reports/DateRangeFilter.tsx`

- [ ] **Step 1: Create reusable date range filter**

```typescript
/**
 * DateRangeFilter Component
 * Quick presets + custom date range picker for reports
 */

import { useState, useCallback } from 'react';
import {
  Box,
  ToggleButtonGroup,
  ToggleButton,
  TextField,
} from '@mui/material';
import type { ReportPeriod, DateRange } from '../../types/reporting';
import { useI18n } from '../../i18n';

interface Props {
  value: DateRange;
  onChange: (range: DateRange) => void;
}

function getPresetRange(preset: ReportPeriod): DateRange {
  const now = new Date();
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
  let from: Date;

  switch (preset) {
    case 'this_week': {
      const day = now.getDay();
      from = new Date(now);
      from.setDate(now.getDate() - (day === 0 ? 6 : day - 1)); // Monday
      from.setHours(0, 0, 0, 0);
      break;
    }
    case 'this_month':
      from = new Date(now.getFullYear(), now.getMonth(), 1);
      break;
    case 'last_month':
      from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      to.setTime(new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59).getTime());
      break;
    case 'this_quarter': {
      const qMonth = Math.floor(now.getMonth() / 3) * 3;
      from = new Date(now.getFullYear(), qMonth, 1);
      break;
    }
    case 'this_year':
      from = new Date(now.getFullYear(), 0, 1);
      break;
    default:
      from = new Date(now.getFullYear(), now.getMonth(), 1);
  }

  return { from, to, label: preset };
}

export default function DateRangeFilter({ value, onChange }: Props) {
  const { t } = useI18n();

  const handlePreset = useCallback((_: any, newValue: ReportPeriod | null) => {
    if (newValue && newValue !== 'custom') {
      onChange(getPresetRange(newValue));
    }
  }, [onChange]);

  const handleCustomFrom = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    onChange({ ...value, from: new Date(e.target.value), label: 'custom' });
  }, [value, onChange]);

  const handleCustomTo = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    onChange({ ...value, to: new Date(e.target.value), label: 'custom' });
  }, [value, onChange]);

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
      <ToggleButtonGroup
        value={value.label}
        exclusive
        onChange={handlePreset}
        size="small"
      >
        <ToggleButton value="this_week">{t.reports.thisWeek}</ToggleButton>
        <ToggleButton value="this_month">{t.reports.thisMonth}</ToggleButton>
        <ToggleButton value="last_month">{t.reports.lastMonth}</ToggleButton>
        <ToggleButton value="this_quarter">{t.reports.thisQuarter}</ToggleButton>
        <ToggleButton value="this_year">{t.reports.thisYear}</ToggleButton>
        <ToggleButton value="custom">{t.reports.custom}</ToggleButton>
      </ToggleButtonGroup>

      {value.label === 'custom' && (
        <Box sx={{ display: 'flex', gap: 1 }}>
          <TextField
            type="date"
            size="small"
            label={t.reports.from}
            value={value.from.toISOString().split('T')[0]}
            onChange={handleCustomFrom}
            InputLabelProps={{ shrink: true }}
          />
          <TextField
            type="date"
            size="small"
            label={t.reports.to}
            value={value.to.toISOString().split('T')[0]}
            onChange={handleCustomTo}
            InputLabelProps={{ shrink: true }}
          />
        </Box>
      )}
    </Box>
  );
}

export { getPresetRange };
```

- [ ] **Step 2: Commit**

```bash
git add src/components/Reports/DateRangeFilter.tsx
git commit -m "feat(reporting): add DateRangeFilter component with presets and custom range"
```

---

### Task 5: Report Sub-Components

**Files:**
- Create: `src/components/Reports/RevenueOverview.tsx`
- Create: `src/components/Reports/QuoteAnalytics.tsx`
- Create: `src/components/Reports/MaterialUsage.tsx`
- Create: `src/components/Reports/TopClients.tsx`

- [ ] **Step 1: Create RevenueOverview (KPI cards + line chart)**

```typescript
/**
 * RevenueOverview Component
 * KPI cards at top + monthly revenue line chart
 */

import { Box, Card, CardContent, Typography, Grid } from '@mui/material';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import TrendingDownIcon from '@mui/icons-material/TrendingDown';
import AttachMoneyIcon from '@mui/icons-material/AttachMoney';
import AssignmentIcon from '@mui/icons-material/Assignment';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import type { RevenueKPIs, MonthlyRevenue } from '../../types/reporting';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n } from '../../i18n';

interface Props {
  kpis: RevenueKPIs;
  monthlyData: MonthlyRevenue[];
}

function KPICard({ title, value, subtitle, icon, color }: {
  title: string; value: string; subtitle?: string;
  icon: React.ReactNode; color: string;
}) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <Box>
            <Typography variant="body2" color="text.secondary">{title}</Typography>
            <Typography variant="h5" fontWeight="bold" sx={{ my: 0.5 }}>{value}</Typography>
            {subtitle && (
              <Typography variant="caption" color={color}>{subtitle}</Typography>
            )}
          </Box>
          <Box sx={{ p: 1, borderRadius: 1, bgcolor: `${color}15`, color }}>
            {icon}
          </Box>
        </Box>
      </CardContent>
    </Card>
  );
}

export default function RevenueOverview({ kpis, monthlyData }: Props) {
  const { t } = useI18n();
  const trendIcon = kpis.revenueTrend >= 0
    ? <TrendingUpIcon fontSize="small" />
    : <TrendingDownIcon fontSize="small" />;
  const trendColor = kpis.revenueTrend >= 0 ? '#4caf50' : '#f44336';

  return (
    <Box>
      <Grid container spacing={2} sx={{ mb: 3 }}>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <KPICard
            title={t.reports.totalRevenue}
            value={formatCurrency(kpis.totalRevenue)}
            subtitle={`${kpis.revenueTrend > 0 ? '+' : ''}${kpis.revenueTrend}% ${t.reports.vsPrevPeriod}`}
            icon={<AttachMoneyIcon />}
            color={trendColor}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <KPICard
            title={t.reports.totalQuotes}
            value={String(kpis.totalQuotes)}
            icon={<AssignmentIcon />}
            color="#2196f3"
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <KPICard
            title={t.reports.conversionRate}
            value={`${kpis.conversionRate}%`}
            subtitle={`${kpis.quotesAccepted} / ${kpis.quotesAccepted + kpis.quotesRejected}`}
            icon={<CheckCircleIcon />}
            color="#4caf50"
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <KPICard
            title={t.reports.avgOrderValue}
            value={formatCurrency(kpis.averageOrderValue)}
            icon={trendIcon}
            color="#ff9800"
          />
        </Grid>
      </Grid>

      <Card>
        <CardContent>
          <Typography variant="h6" gutterBottom>{t.reports.revenueChart}</Typography>
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={monthlyData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="monthLabel" />
              <YAxis tickFormatter={(v) => formatCurrency(v)} />
              <Tooltip formatter={(v: number) => formatCurrency(v)} />
              <Line
                type="monotone"
                dataKey="revenue"
                stroke="#4A90D9"
                strokeWidth={2}
                dot={{ r: 4 }}
                name={t.reports.revenue}
              />
            </LineChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>
    </Box>
  );
}
```

- [ ] **Step 2: Create QuoteAnalytics (pie chart + status table)**

```typescript
/**
 * QuoteAnalytics Component
 * Quote status breakdown with pie chart
 */

import { Box, Card, CardContent, Typography, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow } from '@mui/material';
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import type { QuoteStatusBreakdown } from '../../types/reporting';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n } from '../../i18n';

const STATUS_COLORS: Record<string, string> = {
  draft: '#9e9e9e',
  sent: '#2196f3',
  accepted: '#4caf50',
  rejected: '#f44336',
  expired: '#ff9800',
};

interface Props {
  data: QuoteStatusBreakdown[];
}

export default function QuoteAnalytics({ data }: Props) {
  const { t } = useI18n();

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" gutterBottom>{t.reports.quoteBreakdown}</Typography>
        <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
          <Box sx={{ flex: 1, minWidth: 250 }}>
            <ResponsiveContainer width="100%" height={250}>
              <PieChart>
                <Pie
                  data={data}
                  dataKey="count"
                  nameKey="status"
                  cx="50%"
                  cy="50%"
                  outerRadius={90}
                  label={({ status, percentage }) => `${status} ${percentage}%`}
                >
                  {data.map((entry) => (
                    <Cell key={entry.status} fill={STATUS_COLORS[entry.status] || '#ccc'} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </Box>
          <Box sx={{ flex: 1, minWidth: 300 }}>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{t.reports.status}</TableCell>
                    <TableCell align="right">{t.reports.count}</TableCell>
                    <TableCell align="right">%</TableCell>
                    <TableCell align="right">{t.reports.totalValue}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data.map(row => (
                    <TableRow key={row.status}>
                      <TableCell>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          <Box sx={{ width: 12, height: 12, borderRadius: '50%',
                            bgcolor: STATUS_COLORS[row.status] || '#ccc' }} />
                          {row.status}
                        </Box>
                      </TableCell>
                      <TableCell align="right">{row.count}</TableCell>
                      <TableCell align="right">{row.percentage}%</TableCell>
                      <TableCell align="right">{formatCurrency(row.totalValue)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Box>
        </Box>
      </CardContent>
    </Card>
  );
}
```

- [ ] **Step 3: Create MaterialUsage (bar chart)**

```typescript
/**
 * MaterialUsage Component
 * Material consumption breakdown with bar chart
 */

import { Card, CardContent, Typography, Box } from '@mui/material';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import type { MaterialUsageData } from '../../types/reporting';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n } from '../../i18n';

interface Props {
  data: MaterialUsageData[];
}

export default function MaterialUsage({ data }: Props) {
  const { t } = useI18n();

  const chartData = data.slice(0, 10).map(m => ({
    name: `${m.materialName} ${m.grade} ${m.thickness}mm`,
    cost: m.totalCost,
    sheets: m.sheetCount,
  }));

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" gutterBottom>{t.reports.materialUsage}</Typography>
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={chartData} layout="vertical" margin={{ left: 120 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis type="number" tickFormatter={(v) => formatCurrency(v)} />
            <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 12 }} />
            <Tooltip formatter={(v: number) => formatCurrency(v)} />
            <Bar dataKey="cost" fill="#4A90D9" radius={[0, 4, 4, 0]} name={t.reports.cost} />
          </BarChart>
        </ResponsiveContainer>
      </CardContent>
    </Card>
  );
}
```

- [ ] **Step 4: Create TopClients (table)**

```typescript
/**
 * TopClients Component
 * Leaderboard table of top clients by revenue
 */

import {
  Card, CardContent, Typography, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, Chip,
} from '@mui/material';
import type { TopClientData } from '../../types/reporting';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n } from '../../i18n';

interface Props {
  data: TopClientData[];
}

export default function TopClients({ data }: Props) {
  const { t } = useI18n();

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" gutterBottom>{t.reports.topClients}</Typography>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>#</TableCell>
                <TableCell>{t.reports.client}</TableCell>
                <TableCell>{t.reports.phone}</TableCell>
                <TableCell align="right">{t.reports.quotes}</TableCell>
                <TableCell align="right">{t.reports.accepted}</TableCell>
                <TableCell align="right">{t.reports.revenue}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.map((client, index) => (
                <TableRow key={client.clientId}>
                  <TableCell>
                    {index < 3 ? (
                      <Chip
                        label={index + 1}
                        size="small"
                        color={index === 0 ? 'warning' : index === 1 ? 'default' : 'default'}
                        sx={index === 0 ? { bgcolor: '#ffd700', color: '#000' } :
                            index === 1 ? { bgcolor: '#c0c0c0' } :
                            { bgcolor: '#cd7f32', color: '#fff' }}
                      />
                    ) : index + 1}
                  </TableCell>
                  <TableCell><strong>{client.clientName}</strong></TableCell>
                  <TableCell>{client.phone}</TableCell>
                  <TableCell align="right">{client.totalQuotes}</TableCell>
                  <TableCell align="right">{client.acceptedQuotes}</TableCell>
                  <TableCell align="right">
                    <strong>{formatCurrency(client.totalRevenue)}</strong>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      </CardContent>
    </Card>
  );
}
```

- [ ] **Step 5: Commit**

```bash
git add src/components/Reports/
git commit -m "feat(reporting): add RevenueOverview, QuoteAnalytics, MaterialUsage, TopClients components"
```

---

### Task 6: Reports Page + Routing

**Files:**
- Create: `src/pages/Reports.tsx`
- Modify: `src/App.tsx` (add route)
- Modify: `src/components/Layout/Sidebar.tsx` (add menu item)

- [ ] **Step 1: Create Reports page**

```typescript
/**
 * Reports Page
 * Business analytics dashboard with charts, KPIs, and Excel export
 */

import { useState, useEffect, useCallback } from 'react';
import { Box, Typography, Button, CircularProgress, Alert, Tabs, Tab } from '@mui/material';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import DateRangeFilter, { getPresetRange } from '../components/Reports/DateRangeFilter';
import RevenueOverview from '../components/Reports/RevenueOverview';
import QuoteAnalytics from '../components/Reports/QuoteAnalytics';
import MaterialUsage from '../components/Reports/MaterialUsage';
import TopClients from '../components/Reports/TopClients';
import {
  getRevenueKPIs,
  getMonthlyRevenue,
  getQuoteStatusBreakdown,
  getMaterialUsage,
  getTopClients,
} from '../services/database';
import { exportReportToExcel } from '../services/excelExportService';
import type { DateRange, BusinessReport } from '../types/reporting';
import { useI18n } from '../i18n';

export default function Reports() {
  const { t } = useI18n();
  const [dateRange, setDateRange] = useState<DateRange>(getPresetRange('this_month'));
  const [report, setReport] = useState<BusinessReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState(0);
  const [exporting, setExporting] = useState(false);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const fromStr = dateRange.from.toISOString().split('T')[0];
      const toStr = dateRange.to.toISOString().split('T')[0];

      const [kpis, monthly, breakdown, materials, clients] = await Promise.all([
        getRevenueKPIs(fromStr, toStr),
        getMonthlyRevenue(fromStr, toStr),
        getQuoteStatusBreakdown(fromStr, toStr),
        getMaterialUsage(fromStr, toStr),
        getTopClients(fromStr, toStr, 10),
      ]);

      setReport({
        period: dateRange,
        kpis,
        monthlyRevenue: monthly,
        quoteBreakdown: breakdown,
        materialUsage: materials,
        topClients: clients,
      });
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, [dateRange]);

  useEffect(() => { loadReport(); }, [loadReport]);

  const handleExport = async () => {
    if (!report) return;
    setExporting(true);
    try {
      await exportReportToExcel(report);
    } catch (err) {
      setError(`Export failed: ${err}`);
    } finally {
      setExporting(false);
    }
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
        <Typography variant="h5" fontWeight="bold">{t.reports.title}</Typography>
        <Button
          variant="outlined"
          startIcon={exporting ? <CircularProgress size={16} /> : <FileDownloadIcon />}
          onClick={handleExport}
          disabled={!report || exporting}
        >
          {t.reports.exportExcel}
        </Button>
      </Box>

      <DateRangeFilter value={dateRange} onChange={setDateRange} />

      {error && <Alert severity="error" sx={{ my: 2 }}>{error}</Alert>}

      {loading ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
          <CircularProgress />
        </Box>
      ) : report ? (
        <Box sx={{ mt: 3 }}>
          <Tabs value={activeTab} onChange={(_, v) => setActiveTab(v)} sx={{ mb: 2 }}>
            <Tab label={t.reports.overview} />
            <Tab label={t.reports.quotes} />
            <Tab label={t.reports.materials} />
            <Tab label={t.reports.clients} />
          </Tabs>

          {activeTab === 0 && (
            <RevenueOverview kpis={report.kpis} monthlyData={report.monthlyRevenue} />
          )}
          {activeTab === 1 && (
            <QuoteAnalytics data={report.quoteBreakdown} />
          )}
          {activeTab === 2 && (
            <MaterialUsage data={report.materialUsage} />
          )}
          {activeTab === 3 && (
            <TopClients data={report.topClients} />
          )}
        </Box>
      ) : null}
    </Box>
  );
}
```

- [ ] **Step 2: Add route to App.tsx**

In `src/App.tsx`, add:
```typescript
import Reports from './pages/Reports';
// ... inside Routes:
<Route path="/reports" element={<Reports />} />
```

- [ ] **Step 3: Add sidebar menu item**

In `src/components/Layout/Sidebar.tsx`, add a "Reports" / "Báo cáo" navigation item with `BarChartIcon` pointing to `/reports`.

- [ ] **Step 4: Commit**

```bash
git add src/pages/Reports.tsx src/App.tsx src/components/Layout/Sidebar.tsx
git commit -m "feat(reporting): add Reports page with tabs, routing, and sidebar navigation"
```

---

### Task 7: i18n Translation Keys

**Files:**
- Modify: `src/i18n/locales/en.ts`
- Modify: `src/i18n/locales/vi.ts`

- [ ] **Step 1: Add English translation keys**

Add to the `reports` section of `en.ts`:
```typescript
reports: {
  title: 'Business Reports',
  exportExcel: 'Export Excel',
  overview: 'Overview',
  quotes: 'Quotes',
  materials: 'Materials',
  clients: 'Clients',
  // Date range
  thisWeek: 'This Week',
  thisMonth: 'This Month',
  lastMonth: 'Last Month',
  thisQuarter: 'This Quarter',
  thisYear: 'This Year',
  custom: 'Custom',
  from: 'From',
  to: 'To',
  // KPIs
  totalRevenue: 'Total Revenue',
  totalQuotes: 'Total Quotes',
  conversionRate: 'Conversion Rate',
  avgOrderValue: 'Avg Order Value',
  vsPrevPeriod: 'vs prev period',
  // Charts
  revenueChart: 'Revenue Trend',
  revenue: 'Revenue',
  quoteBreakdown: 'Quote Status Breakdown',
  materialUsage: 'Material Usage',
  topClients: 'Top Clients',
  // Table
  status: 'Status',
  count: 'Count',
  totalValue: 'Total Value',
  cost: 'Cost',
  client: 'Client',
  phone: 'Phone',
  accepted: 'Accepted',
},
```

- [ ] **Step 2: Add Vietnamese translation keys**

Add to the `reports` section of `vi.ts`:
```typescript
reports: {
  title: 'Báo cáo kinh doanh',
  exportExcel: 'Xuất Excel',
  overview: 'Tổng quan',
  quotes: 'Báo giá',
  materials: 'Vật liệu',
  clients: 'Khách hàng',
  thisWeek: 'Tuần này',
  thisMonth: 'Tháng này',
  lastMonth: 'Tháng trước',
  thisQuarter: 'Quý này',
  thisYear: 'Năm nay',
  custom: 'Tùy chỉnh',
  from: 'Từ',
  to: 'Đến',
  totalRevenue: 'Tổng doanh thu',
  totalQuotes: 'Tổng báo giá',
  conversionRate: 'Tỷ lệ chốt',
  avgOrderValue: 'Giá trị TB',
  vsPrevPeriod: 'so kỳ trước',
  revenueChart: 'Xu hướng doanh thu',
  revenue: 'Doanh thu',
  quoteBreakdown: 'Phân bổ trạng thái báo giá',
  materialUsage: 'Sử dụng vật liệu',
  topClients: 'Top khách hàng',
  status: 'Trạng thái',
  count: 'Số lượng',
  totalValue: 'Tổng giá trị',
  cost: 'Chi phí',
  client: 'Khách hàng',
  phone: 'Điện thoại',
  accepted: 'Đã chốt',
},
```

- [ ] **Step 3: Commit**

```bash
git add src/i18n/locales/en.ts src/i18n/locales/vi.ts
git commit -m "feat(reporting): add i18n translations for reports (EN + VI)"
```

---

### Task 8: Build Verification

- [ ] **Step 1: Run TypeScript check**

```bash
cd e:/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/smart-cut-quote
npx tsc --noEmit
```
Expected: No errors

- [ ] **Step 2: Run Vite build**

```bash
npm run build
```
Expected: Build succeeds

- [ ] **Step 3: Fix any build errors found in steps 1-2**

- [ ] **Step 4: Final commit if fixes were needed**

```bash
git add -A
git commit -m "fix(reporting): resolve build errors"
```
