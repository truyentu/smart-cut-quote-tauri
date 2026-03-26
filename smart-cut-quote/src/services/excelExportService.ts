/**
 * Excel Export Service
 * Export business reports and quote data to Excel (.xlsx)
 */

import * as XLSX from 'xlsx';
import { save } from '@tauri-apps/plugin-dialog';
import { writeFile } from '@tauri-apps/plugin-fs';
import type { BusinessReport } from '../types/reporting';
import { formatCurrency } from '../lib/formatCurrency';

/**
 * Export a full business report to Excel
 */
export async function exportBusinessReportToExcel(report: BusinessReport): Promise<void> {
  const wb = XLSX.utils.book_new();

  // Sheet 1: KPIs Summary
  addKPISheet(wb, report);

  // Sheet 2: Monthly Revenue
  addMonthlyRevenueSheet(wb, report);

  // Sheet 3: Quote Status Breakdown
  addQuoteBreakdownSheet(wb, report);

  // Sheet 4: Material Usage
  addMaterialUsageSheet(wb, report);

  // Sheet 5: Top Clients
  addTopClientsSheet(wb, report);

  // Save file
  await saveWorkbook(wb, `Business_Report_${formatDateForFilename(report.period.from)}_to_${formatDateForFilename(report.period.to)}`);
}

/**
 * Export raw quotes data to Excel
 */
export async function exportQuotesToExcel(quotes: any[]): Promise<void> {
  const wb = XLSX.utils.book_new();

  const data = quotes.map((q, idx) => ({
    '#': idx + 1,
    'Quote Number': q.quote_number || q.quoteNumber || '',
    'Client': q.client_name || q.clientName || '',
    'Status': q.status || '',
    'Subtotal': q.subtotal || 0,
    'Tax': q.tax_rate ? `${q.tax_rate}%` : '0%',
    'Discount': q.discount || 0,
    'Total': q.total || 0,
    'Created': formatDateDisplay(q.created_at || q.createdAt),
    'Valid Until': q.validity_days ? `${q.validity_days} days` : '',
    'Production': q.production_status || q.productionStatus || '',
  }));

  const ws = XLSX.utils.json_to_sheet(data);
  autoFitColumns(ws, data);
  XLSX.utils.book_append_sheet(wb, ws, 'Quotes');

  await saveWorkbook(wb, 'Quotes_Export');
}

// ===== Sheet builders =====

function addKPISheet(wb: XLSX.WorkBook, report: BusinessReport) {
  const { kpis, period } = report;
  const data = [
    ['Business Report Summary'],
    ['Period', `${formatDateDisplay(period.from)} — ${formatDateDisplay(period.to)}`],
    [''],
    ['Key Metric', 'Value'],
    ['Total Revenue', formatCurrency(kpis.totalRevenue)],
    ['Total Quotes', kpis.totalQuotes],
    ['Quotes Accepted', kpis.quotesAccepted],
    ['Quotes Rejected', kpis.quotesRejected],
    ['Quotes Sent (Pending)', kpis.quotesSent],
    ['Conversion Rate', `${kpis.conversionRate.toFixed(1)}%`],
    ['Average Order Value', formatCurrency(kpis.averageOrderValue)],
    ['Previous Period Revenue', formatCurrency(kpis.previousPeriodRevenue)],
    ['Revenue Trend', `${kpis.revenueTrend >= 0 ? '+' : ''}${kpis.revenueTrend.toFixed(1)}%`],
  ];

  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [{ wch: 25 }, { wch: 30 }];
  XLSX.utils.book_append_sheet(wb, ws, 'KPIs');
}

function addMonthlyRevenueSheet(wb: XLSX.WorkBook, report: BusinessReport) {
  const header = ['Month', 'Revenue', 'Total Quotes', 'Accepted Quotes'];
  const rows = report.monthlyRevenue.map(m => [
    m.monthLabel,
    m.revenue,
    m.quoteCount,
    m.acceptedCount,
  ]);

  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  ws['!cols'] = [{ wch: 15 }, { wch: 18 }, { wch: 14 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Monthly Revenue');
}

function addQuoteBreakdownSheet(wb: XLSX.WorkBook, report: BusinessReport) {
  const header = ['Status', 'Count', 'Percentage', 'Total Value'];
  const rows = report.quoteBreakdown.map(q => [
    q.status,
    q.count,
    `${q.percentage.toFixed(1)}%`,
    q.totalValue,
  ]);

  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  ws['!cols'] = [{ wch: 12 }, { wch: 10 }, { wch: 12 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Quote Status');
}

function addMaterialUsageSheet(wb: XLSX.WorkBook, report: BusinessReport) {
  const header = ['Material', 'Grade', 'Thickness (mm)', 'Sheets', 'Area (m²)', 'Cost', 'Share (%)'];
  const rows = report.materialUsage.map(m => [
    m.materialName,
    m.grade,
    m.thickness,
    m.sheetCount,
    m.totalArea.toFixed(2),
    m.totalCost,
    `${m.percentage.toFixed(1)}%`,
  ]);

  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  ws['!cols'] = [{ wch: 16 }, { wch: 10 }, { wch: 14 }, { wch: 8 }, { wch: 12 }, { wch: 18 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Material Usage');
}

function addTopClientsSheet(wb: XLSX.WorkBook, report: BusinessReport) {
  const header = ['#', 'Client', 'Phone', 'Total Quotes', 'Accepted', 'Revenue', 'Last Quote'];
  const rows = report.topClients.map((c, i) => [
    i + 1,
    c.clientName,
    c.phone,
    c.totalQuotes,
    c.acceptedQuotes,
    c.totalRevenue,
    formatDateDisplay(c.lastQuoteDate),
  ]);

  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  ws['!cols'] = [{ wch: 4 }, { wch: 24 }, { wch: 14 }, { wch: 12 }, { wch: 10 }, { wch: 18 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Top Clients');
}

// ===== Helpers =====

async function saveWorkbook(wb: XLSX.WorkBook, defaultName: string) {
  const filePath = await save({
    defaultPath: `${defaultName}.xlsx`,
    filters: [{ name: 'Excel', extensions: ['xlsx'] }],
  });

  if (!filePath) return; // User cancelled

  const buffer = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  await writeFile(filePath, new Uint8Array(buffer));
}

function autoFitColumns(ws: XLSX.WorkSheet, data: Record<string, any>[]) {
  if (data.length === 0) return;
  const keys = Object.keys(data[0]);
  ws['!cols'] = keys.map(key => {
    const maxLen = Math.max(
      key.length,
      ...data.map(row => String(row[key] ?? '').length)
    );
    return { wch: Math.min(maxLen + 2, 40) };
  });
}

function formatDateForFilename(date: Date | string): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatDateDisplay(date: Date | string | undefined): string {
  if (!date) return '';
  const d = typeof date === 'string' ? new Date(date) : date;
  return d.toLocaleDateString('vi-VN');
}

export default {
  exportBusinessReportToExcel,
  exportQuotesToExcel,
};
