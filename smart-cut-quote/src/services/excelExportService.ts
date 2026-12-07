/**
 * Excel Export Service (Hardened with ExcelJS + Formula Injection Neutralization)
 * Export business reports and quote data to Excel (.xlsx)
 */

import ExcelJS from 'exceljs';
import { getAppPlatform } from '../platform';
import type { BusinessReport, MiniErpReport } from '../types/reporting';
import type { DxfFile, QuoteSummary } from '../types/quote';
import { getWorkshopStageMeta } from '@smart-cut/core/services/miniErpHelpers';
import { getCompanyInfo, getAppSettings } from './database';
import { formatCurrency } from '../lib/formatCurrency';
import { allocateMaterialCostsByBatch } from '../utils/summaryCalculations';
import { resolveBankShortName } from './vietQrService';

export interface QuoteExcelExportOptions {
  files: DxfFile[];
  summary: QuoteSummary;
  quoteNumber?: string;
  client?: {
    id: string;
    name: string;
    company?: string;
    email?: string;
    phone?: string;
  };
  showFabInQuote: boolean;
  notes?: string;
}

type CellValue = string | number | null | undefined;

/**
 * Neutralize spreadsheet Formula Injection (CWE-1236) for string cells.
 * Numeric values stay real Excel numbers so customer sums/formatting work normally.
 */
export function sanitizeExcelCell(value: CellValue): string | number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (value === null || value === undefined) {
    return '';
  }
  const str = String(value);
  if (/^[\t\r]/.test(str) || /^[\s]*[=+\-@]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function appendSanitizedRows(
  sheet: ExcelJS.Worksheet,
  rows: CellValue[][],
  colWidths?: number[],
): void {
  for (const row of rows) {
    sheet.addRow(row.map(sanitizeExcelCell));
  }
  if (colWidths) {
    sheet.columns = colWidths.map((width) => ({ width }));
  }
}

/**
 * Pure workbook builder for customer-facing itemized Quote Detail (testable without Tauri dialog).
 */
export function buildQuoteDetailWorkbook(
  options: QuoteExcelExportOptions,
  companyInfo: {
    company_name?: string | null;
    address_line1?: string | null;
    phone?: string | null;
    email?: string | null;
  } | null,
  settings: {
    default_validity_days?: number;
    default_tax_rate?: number;
    bank_bin?: string;
    bank_name?: string;
    bank_account_no?: string;
    bank_account_name?: string;
  },
): ExcelJS.Workbook {
  const { files, summary, quoteNumber, client, showFabInQuote, notes } = options;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'SmartCut';
  wb.created = new Date();

  const validDays = settings.default_validity_days || 7;
  const today = new Date();
  const validUntil = new Date(Date.now() + validDays * 24 * 60 * 60 * 1000);
  const taxRate = summary.taxRate ?? settings.default_tax_rate ?? 0;

  // Sheet 1: Báo giá chi tiết
  const rows: (string | number)[][] = [
    [companyInfo?.company_name || 'BÁO GIÁ GIA CÔNG CNC/LASER'],
    [
      companyInfo?.address_line1 || '',
      '',
      '',
      '',
      '',
      'Số báo giá:',
      quoteNumber || 'NHÁP',
    ],
    [
      companyInfo?.phone ? `ĐT: ${companyInfo.phone}` : '',
      companyInfo?.email ? `Email: ${companyInfo.email}` : '',
      '',
      '',
      '',
      'Ngày báo giá:',
      today.toLocaleDateString('vi-VN'),
    ],
    [
      '',
      '',
      '',
      '',
      '',
      'Hiệu lực đến:',
      validUntil.toLocaleDateString('vi-VN'),
    ],
    [''],
    ['Khách hàng:', client?.name || 'Khách lẻ', '', 'SĐT:', client?.phone || ''],
    [
      'Hình thức:',
      summary.customerSuppliedMaterial
        ? 'Gia công cắt thuê (Khách hàng tự cấp vật tư)'
        : 'Gia công trọn gói (Bao gồm vật tư)',
    ],
    [''],
    [
      'STT',
      'Tên chi tiết',
      'Kích thước (mm)',
      'Vật liệu',
      'Độ dày (mm)',
      'Số lượng',
      'Công đoạn',
      showFabInQuote ? 'ĐG Gia công (VND)' : 'Đơn giá (VND)',
      showFabInQuote ? 'TT Gia công (VND)' : 'Thành tiền (VND)',
    ],
  ];

  const materialAllocations = allocateMaterialCostsByBatch(
    files,
    summary.materialCostsByType,
    summary.totalMaterialCost,
  );

  files.forEach((file, idx) => {
    const dimText = file.metadata?.dimensions
      ? `${file.metadata.dimensions.width.toFixed(1)} x ${file.metadata.dimensions.height.toFixed(1)}`
      : '';
    const matLabel = [
      file.material?.name || file.materialGroup || '',
      file.material?.grade || file.materialGrade || '',
    ]
      .filter(Boolean)
      .join(' ');
    const thickness = file.material?.thickness ?? file.materialThickness ?? '';

    const lineTotal = showFabInQuote
      ? file.totalFabricationCost || 0
      : (file.totalFabricationCost || 0) + (materialAllocations.get(file.id) || 0);
    const unitPrice = file.quantity > 0 ? lineTotal / file.quantity : lineTotal;

    rows.push([
      idx + 1,
      file.name,
      dimText,
      matLabel || 'N/A',
      thickness,
      file.quantity,
      file.operations.join(', '),
      Math.round(unitPrice),
      Math.round(lineTotal),
    ]);
  });

  rows.push(['']);

  if (showFabInQuote) {
    rows.push(['', '', '', '', '', '', '', 'Tổng gia công:', Math.round(summary.totalFabricationCost)]);
    if (summary.customerSuppliedMaterial) {
      rows.push(['', '', '', '', '', '', '', 'Vật tư (Khách cấp):', 0]);
    } else {
      summary.materialCostsByType.forEach((m) => {
        rows.push([
          '',
          `Vật liệu: ${m.materialGroup} ${m.grade} (${m.thickness}mm) - ${m.area.toFixed(2)} m²`,
          '',
          '',
          '',
          '',
          '',
          'Chi phí VL:',
          Math.round(m.totalCost),
        ]);
      });
      rows.push(['', '', '', '', '', '', '', 'Tổng vật liệu:', Math.round(summary.totalMaterialCost)]);
    }
  }

  if (summary.shipping > 0) {
    rows.push(['', '', '', '', '', '', '', 'Phí vận chuyển:', Math.round(summary.shipping)]);
  }
  if (summary.minimumOrderAdjustment && summary.minimumOrderAdjustment > 0) {
    rows.push(['', '', '', '', '', '', '', 'Phụ thu đơn tối thiểu:', Math.round(summary.minimumOrderAdjustment)]);
  }
  if (summary.discountAmount && summary.discountAmount > 0) {
    const pctLabel = summary.discountPercent ? ` (${summary.discountPercent}%)` : '';
    rows.push([
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      `Chiết khấu${pctLabel}:`,
      -Math.round(summary.discountAmount),
    ]);
  }
  rows.push(['', '', '', '', '', '', '', 'Tạm tính:', Math.round(summary.subtotal)]);
  rows.push(['', '', '', '', '', '', '', `Thuế VAT (${taxRate}%):`, Math.round(summary.tax)]);
  if (summary.roundingAdjustment && Math.abs(summary.roundingAdjustment) >= 1) {
    rows.push(['', '', '', '', '', '', '', 'Điều chỉnh làm tròn:', Math.round(summary.roundingAdjustment)]);
  }
  rows.push(['', '', '', '', '', '', '', 'TỔNG CỘNG (VND):', Math.round(summary.total)]);

  if (summary.depositAmount && summary.depositAmount > 0 && summary.depositPercent) {
    rows.push([
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      `Đặt cọc (${summary.depositPercent}%):`,
      Math.round(summary.depositAmount),
    ]);
  }

  if (settings.bank_account_no) {
    rows.push(['']);
    rows.push([
      'Thông tin chuyển khoản:',
      `${resolveBankShortName(settings.bank_bin, settings.bank_name)} — STK: ${settings.bank_account_no}${
        settings.bank_account_name ? ` — Chủ TK: ${settings.bank_account_name}` : ''
      }`,
    ]);
  }

  if (notes && notes.trim()) {
    rows.push(['Ghi chú:', notes.trim()]);
  }

  const wsQuote = wb.addWorksheet('Bao gia');
  appendSanitizedRows(wsQuote, rows, [6, 28, 16, 20, 12, 10, 18, 20, 20]);
  wsQuote.getRow(1).font = { bold: true, size: 13 };
  wsQuote.getRow(9).font = { bold: true };

  // Sheet 2: Thông số kỹ thuật & Tôn
  const techRows: (string | number)[][] = [
    ['STT', 'Tên chi tiết', 'Chiều dài cắt (mm)', 'Số lỗ đâm', 'Diện tích (mm²)', 'SL', 'Tổng chiều dài cắt (m)'],
  ];
  files.forEach((f, idx) => {
    const cutMm = f.metadata?.cutLength || 0;
    techRows.push([
      idx + 1,
      f.name,
      Math.round(cutMm),
      f.metadata?.pierceCount || 0,
      Math.round(f.metadata?.area || 0),
      f.quantity,
      Math.round(((cutMm * f.quantity) / 1000) * 100) / 100,
    ]);
  });

  const wsTech = wb.addWorksheet('Thong so ky thuat');
  appendSanitizedRows(wsTech, techRows, [6, 28, 18, 12, 16, 8, 22]);
  wsTech.getRow(1).font = { bold: true };

  return wb;
}

/**
 * Export customer-facing itemized Quote Detail to Excel (.xlsx)
 */
export async function exportQuoteDetailToExcel(
  options: QuoteExcelExportOptions,
): Promise<boolean> {
  const [companyInfo, settings] = await Promise.all([getCompanyInfo(), getAppSettings()]);
  const wb = buildQuoteDetailWorkbook(options, companyInfo, settings);

  const defaultName = options.quoteNumber
    ? `BaoGia_${options.quoteNumber}`
    : `BaoGia_${formatDateForFilename(new Date())}`;

  return saveWorkbook(wb, defaultName);
}

/**
 * Pure workbook builder for the 3-sheet Mini-ERP Management Report (Vietnamese & Formula-Injection safe).
 */
export function buildMiniErpWorkbook(
  report: MiniErpReport,
  companyName?: string | null,
): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SmartCut';
  wb.created = new Date();

  const { kpis, expense, period, fiveMonthTrend, stageRevenueBreakdown, jobWatchlist } = report;
  const shopTitle = companyName?.trim() || 'XƯỞNG GIA CÔNG CNC LASER & KIM LOẠI TẤM';
  const roundVnd = (n: number) => Math.round(Number(n) || 0);

  // ==================== SHEET 1: TÀI CHÍNH & LÃI - LỖ (P&L) ====================
  const wsPnl = wb.addWorksheet('1_Tai_Chinh_Lai_Lo');
  const pnlRows: CellValue[][] = [
    [`BÁO CÁO QUẢN TRỊ TÀI CHÍNH & HÒA VỐN — ${shopTitle}`],
    ['Kỳ báo cáo:', `${formatDateDisplay(period.from)} — ${formatDateDisplay(period.to)}`, 'Tháng định phí:', report.activeMonthKey],
    [''],
    ['I. CHỈ SỐ TÀI CHÍNH TỔNG QUAN', 'Giá trị (VNĐ)', 'Ghi chú'],
    ['Tổng Doanh thu đã chốt', roundVnd(kpis.totalRevenue), `Tỷ lệ chốt: ${kpis.conversionRate.toFixed(1)}% (${kpis.acceptedQuotes}/${kpis.totalQuotes} đơn)`],
    ['  • Phần Vật tư Tôn (Bao tôn)', roundVnd(kpis.steelRevenue), `${kpis.steelSharePct}% doanh thu`],
    ['  • Phần Công gia công (Laser/Chấn/Phụ)', roundVnd(kpis.fabricationRevenue), `${kpis.fabricationSharePct}% doanh thu`],
    ['Tiền Thực thu về tài khoản/két', roundVnd(kpis.cashCollected), `Đạt ${kpis.cashRatioPct.toFixed(1)}% doanh thu kỳ`],
    ['Tổng Khách hàng còn nợ (Phải thu)', roundVnd(kpis.totalReceivable), `${kpis.overdueClientCount} khách hàng quá hạn`],
    ['Tổng Chi phí phát sinh / Làm lại', roundVnd(kpis.totalExtraCost), 'Sơn/mạ ngoài hoặc cắt bù phôi hỏng'],
    ['Lãi gộp Gia công thực tế', roundVnd(kpis.grossProfit), 'Doanh thu - Vốn tôn - Phát sinh'],
    ['Định phí Vận hành xưởng trong kỳ', roundVnd(kpis.monthlyOverhead), `Đạt ${kpis.breakEvenRatioPct.toFixed(1)}% mốc Hòa vốn`],
    ['Lãi ròng Xưởng (Ước tính)', roundVnd(kpis.netProfit), `Biên lãi ròng: ${kpis.netMarginPct.toFixed(1)}%`],
    [''],
    ['II. CHI TIẾT ĐỊNH PHÍ THÁNG (' + expense.monthKey + ')', 'Số tiền (VNĐ)', ''],
    ['1. Thuê mặt bằng nhà xưởng', roundVnd(expense.rentCost), ''],
    ['2. Quỹ lương thợ & quản lý', roundVnd(expense.payrollCost), ''],
    ['3. Điện sản xuất 3 pha', roundVnd(expense.electricityCost), ''],
    ['4. Khí cắt Nitơ lỏng / Oxy', roundVnd(expense.gasCost), ''],
    ['5. Bép cắt, kính bảo vệ, phụ tùng', roundVnd(expense.consumablesCost), ''],
    ['6. Trả góp / Khấu hao máy & Khác', roundVnd(expense.machineLoanCost), ''],
    ['Tổng Định phí tháng', roundVnd(expense.totalOverhead), ''],
    [''],
    ['III. CƠ CẤU NGUỒN THU THEO CÔNG ĐOẠN', 'Số tiền (VNĐ)', 'Tỷ trọng (%)'],
    ...stageRevenueBreakdown.map((s) => [s.labelVi, roundVnd(s.amount), `${s.percentage.toFixed(1)}%`]),
    [''],
    ['IV. XU HƯỚNG 5 THÁNG GẦN NHẤT', 'Doanh thu (VNĐ)', 'Vốn tôn (VNĐ)', 'Phát sinh (VNĐ)', 'Lãi gộp (VNĐ)', 'Định phí (VNĐ)', 'Lãi ròng (VNĐ)'],
    ...fiveMonthTrend.map((m) => [
      m.monthKey,
      roundVnd(m.revenue),
      roundVnd(m.steelCost),
      roundVnd(m.extraCost),
      roundVnd(m.grossProfit),
      roundVnd(m.fixedOverhead),
      roundVnd(m.netProfit),
    ]),
    [''],
    ['V. ĐỐI CHIẾU LÃI GỘP DỰ TOÁN VS THỰC TẾ TỪNG ĐƠN'],
    ['Số BG', 'Khách hàng', 'Hình thức tôn', 'Doanh thu (VNĐ)', 'Vốn tôn (VNĐ)', 'Lãi Dự toán (VNĐ)', 'Phát sinh (VNĐ)', 'Ghi chú phát sinh', 'Lãi Thực tế (VNĐ)', 'Biên thực (%)'],
    ...jobWatchlist.map((j) => [
      j.quoteNumber,
      j.clientName,
      j.isCustomerSupplied ? 'Khách cấp tôn' : 'Xưởng bao tôn',
      roundVnd(j.total),
      roundVnd(j.steelCost),
      roundVnd(j.estimatedGross),
      roundVnd(j.extraCost),
      j.extraCostNote,
      roundVnd(j.actualGross),
      `${j.actualMarginPct.toFixed(1)}%`,
    ]),
  ];
  appendSanitizedRows(wsPnl, pnlRows, [36, 24, 18, 18, 18, 18, 18, 28, 18, 14]);
  wsPnl.eachRow((row) => {
    row.eachCell((cell) => {
      if (typeof cell.value === 'number') {
        cell.numFmt = '#,##0';
      }
    });
  });
  wsPnl.getRow(1).font = { bold: true, size: 13 };
  wsPnl.getRow(4).font = { bold: true };
  wsPnl.getRow(13).font = { bold: true };

  // ==================== SHEET 2: CÔNG NỢ & THU TIỀN ====================
  const wsDebt = wb.addWorksheet('2_Cong_No_Khach_Hang');
  const debtRows: CellValue[][] = [
    ['I. TỔNG HỢP CÔNG NỢ GOM THEO KHÁCH HÀNG'],
    ['Khách hàng', 'SĐT Zalo', 'Số đơn nợ', 'Danh sách BG', 'Tổng đặt (VNĐ)', 'Đã trả (VNĐ)', 'Còn nợ (VNĐ)', 'Tình trạng'],
    ...report.customerDebts.map((c) => [
      c.clientName,
      c.phone,
      c.orderCount,
      c.orderNumbers.join(', '),
      roundVnd(c.totalOrdered),
      roundVnd(c.totalPaid),
      roundVnd(c.totalDebt),
      c.isOverdue ? `Quá hạn ${c.maxOverdueDays} ngày` : 'Đang trong hạn',
    ]),
    [''],
    ['II. CHI TIẾT THU TIỀN TỪNG ĐƠN HÀNG'],
    ['Số BG', 'Khách hàng', 'Trạm sản xuất', 'Hẹn giao', 'Tổng đơn (VNĐ)', 'Đã thu (VNĐ)', 'Còn phải thu (VNĐ)', 'Hình thức', 'Ghi chú thu tiền'],
    ...report.orderPayments.map((o) => [
      o.quoteNumber,
      o.clientName,
      getWorkshopStageMeta(o.shopStage).labelVi,
      o.deliveryDueDate || '',
      roundVnd(o.total),
      roundVnd(o.paidAmount),
      roundVnd(o.remainingDebt),
      o.paymentMethod === 'cash' ? 'Tiền mặt' : o.paymentMethod === 'bank_transfer' ? 'CK Ngân hàng' : '',
      o.paymentNote,
    ]),
  ];
  appendSanitizedRows(wsDebt, debtRows, [24, 16, 18, 22, 18, 18, 18, 16, 30]);
  wsDebt.eachRow((row) => {
    row.eachCell((cell) => {
      if (typeof cell.value === 'number') {
        cell.numFmt = '#,##0';
      }
    });
  });
  wsDebt.getRow(1).font = { bold: true, size: 12 };
  wsDebt.getRow(2).font = { bold: true };

  // ==================== SHEET 3: SẢN LƯỢNG MÁY, TÔN & ĐỀ XÊ ====================
  const wsProd = wb.addWorksheet('3_May_Ton_De_Xe');
  const { telemetry, sheetConsumption } = report;
  const hasTrackedOtd = telemetry.otdDeliveredCount > 0 || telemetry.lateOrdersCount > 0;
  const prodRows: CellValue[][] = [
    ['I. THÔNG SỐ SẢN LƯỢNG MÁY & HIỆU SUẤT XƯỞNG'],
    ['Chỉ tiêu', 'Giá trị', 'Ghi chú'],
    ['Tổng chiều dài cắt Laser Fiber (mét)', Number(telemetry.laserCutMeters.toFixed(1)), `${telemetry.laserPierceCount} lỗ mồi`],
    ['Giờ chạy tia Laser ước tính (giờ)', Number(telemetry.laserBeamHours.toFixed(1)), `Chu kỳ kiểm kính bảo vệ: ${telemetry.laserMaintenanceCycleHours} giờ`],
    ['Tổng sản lượng Chấn CNC (nhát chấn)', telemetry.bendingStrokes, `${telemetry.bentPartTypesCount} mã chi tiết có chấn`],
    [
      'Hiệu suất Xếp tấm Nesting TB (%)',
      telemetry.avgNestingUtilizationPct > 0 ? `${telemetry.avgNestingUtilizationPct.toFixed(1)}%` : '—',
      telemetry.avgNestingUtilizationPct > 0 ? `Tỷ lệ phế/xương TB: ${telemetry.avgScrapPct.toFixed(1)}%` : 'Chưa có dữ liệu xếp tấm',
    ],
    [
      'Tỷ lệ Giao hàng Đúng hẹn OTD (%)',
      hasTrackedOtd ? `${telemetry.otdRatePct.toFixed(1)}%` : '—',
      hasTrackedOtd
        ? `${telemetry.lateOrdersCount} đơn trễ (${telemetry.lateOutsourceCount} kẹt sơn/mạ ngoài)`
        : 'Chưa có đơn theo dõi hạn giao',
    ],
    [''],
    ['II. THỐNG KÊ TÔN TIÊU THỤ, KHO ĐỀ XÊ & CẢNH BÁO TỒN KHO'],
    ['Vật liệu', 'Mác', 'Độ dày (mm)', 'Quy cách', 'Số tấm đã cắt', 'Khối lượng (kg)', 'Nesting TB (%)', 'Đề xê tái sử dụng', 'Diện tích đề xê (m²)', 'Tồn kho (tấm)', 'Trạng thái kho'],
    ...sheetConsumption.map((r) => [
      r.materialGroup,
      r.grade,
      r.thickness,
      r.sheetSpec,
      r.sheetsUsed,
      r.weightKg,
      r.avgUtilizationPct > 0 ? `${r.avgUtilizationPct.toFixed(1)}%` : '—',
      r.remnantCount > 0 ? `${r.remnantCount} mảnh` : '0',
      Number(r.remnantAreaM2.toFixed(2)),
      r.stockLeft ?? '',
      r.stockStatus === 'critical'
        ? 'Cảnh báo đỏ (Cần nhập gấp)'
        : r.stockStatus === 'low'
          ? 'Sắp chạm đáy'
          : r.stockStatus === 'ok'
            ? 'Đủ tồn kho'
            : 'Ngoài kho',
    ]),
  ];
  appendSanitizedRows(wsProd, prodRows, [24, 14, 12, 20, 14, 16, 14, 18, 18, 14, 24]);
  wsProd.getRow(1).font = { bold: true, size: 12 };
  wsProd.getRow(2).font = { bold: true };
  wsProd.getRow(10).font = { bold: true };

  return wb;
}

/**
 * Export the 3-sheet Workshop Mini-ERP Management Report to Excel (.xlsx)
 */
export async function exportMiniErpReportToExcel(report: MiniErpReport): Promise<boolean> {
  const companyInfo = await getCompanyInfo().catch(() => null);
  const wb = buildMiniErpWorkbook(report, companyInfo?.company_name);
  return saveWorkbook(
    wb,
    `Bao_Cao_Quan_Tri_Xuong_${report.activeMonthKey}`,
  );
}

/**
 * Export a full business report to Excel (legacy compatibility)
 */
export async function exportBusinessReportToExcel(report: BusinessReport): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SmartCut';
  wb.created = new Date();

  addKPISheet(wb, report);
  addMonthlyRevenueSheet(wb, report);
  addQuoteBreakdownSheet(wb, report);
  addMaterialUsageSheet(wb, report);
  addTopClientsSheet(wb, report);

  await saveWorkbook(
    wb,
    `Business_Report_${formatDateForFilename(report.period.from)}_to_${formatDateForFilename(report.period.to)}`,
  );
}

/**
 * Export raw quotes data to Excel
 */
export async function exportQuotesToExcel(quotes: any[]): Promise<void> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SmartCut';
  wb.created = new Date();

  const headers = [
    '#',
    'Quote Number',
    'Client',
    'Status',
    'Subtotal',
    'Tax',
    'Discount',
    'Total',
    'Created',
    'Valid Until',
    'Production',
  ];

  const rows: CellValue[][] = [
    headers,
    ...quotes.map((q, idx) => [
      idx + 1,
      q.quote_number || q.quoteNumber || '',
      q.client_name || q.clientName || '',
      q.status || '',
      q.subtotal || 0,
      q.tax_rate ? `${q.tax_rate}%` : '0%',
      q.discount || 0,
      q.total || 0,
      formatDateDisplay(q.created_at || q.createdAt),
      q.validity_days ? `${q.validity_days} days` : '',
      q.production_status || q.productionStatus || '',
    ]),
  ];

  const colWidths = headers.map((header, colIdx) => {
    const maxLen = Math.max(
      header.length,
      ...rows.slice(1).map((r) => String(r[colIdx] ?? '').length),
    );
    return Math.min(maxLen + 2, 40);
  });

  const ws = wb.addWorksheet('Quotes');
  appendSanitizedRows(ws, rows, colWidths);
  ws.getRow(1).font = { bold: true };

  await saveWorkbook(wb, 'Quotes_Export');
}

// ===== Sheet builders =====

function addKPISheet(wb: ExcelJS.Workbook, report: BusinessReport) {
  const { kpis, period } = report;
  const data: CellValue[][] = [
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

  const ws = wb.addWorksheet('KPIs');
  appendSanitizedRows(ws, data, [25, 30]);
  ws.getRow(1).font = { bold: true };
  ws.getRow(4).font = { bold: true };
}

function addMonthlyRevenueSheet(wb: ExcelJS.Workbook, report: BusinessReport) {
  const header = ['Month', 'Revenue', 'Total Quotes', 'Accepted Quotes'];
  const rows = report.monthlyRevenue.map((m) => [
    m.monthLabel,
    m.revenue,
    m.quoteCount,
    m.acceptedCount,
  ]);

  const ws = wb.addWorksheet('Monthly Revenue');
  appendSanitizedRows(ws, [header, ...rows], [15, 18, 14, 16]);
  ws.getRow(1).font = { bold: true };
}

function addQuoteBreakdownSheet(wb: ExcelJS.Workbook, report: BusinessReport) {
  const header = ['Status', 'Count', 'Percentage', 'Total Value'];
  const rows = report.quoteBreakdown.map((q) => [
    q.status,
    q.count,
    `${q.percentage.toFixed(1)}%`,
    q.totalValue,
  ]);

  const ws = wb.addWorksheet('Quote Status');
  appendSanitizedRows(ws, [header, ...rows], [12, 10, 12, 18]);
  ws.getRow(1).font = { bold: true };
}

function addMaterialUsageSheet(wb: ExcelJS.Workbook, report: BusinessReport) {
  const header = ['Material', 'Grade', 'Thickness (mm)', 'Sheets', 'Area (m²)', 'Cost', 'Share (%)'];
  const rows = report.materialUsage.map((m) => [
    m.materialName,
    m.grade,
    m.thickness,
    m.sheetCount,
    m.totalArea.toFixed(2),
    m.totalCost,
    `${m.percentage.toFixed(1)}%`,
  ]);

  const ws = wb.addWorksheet('Material Usage');
  appendSanitizedRows(ws, [header, ...rows], [16, 10, 14, 8, 12, 18, 10]);
  ws.getRow(1).font = { bold: true };
}

function addTopClientsSheet(wb: ExcelJS.Workbook, report: BusinessReport) {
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

  const ws = wb.addWorksheet('Top Clients');
  appendSanitizedRows(ws, [header, ...rows], [4, 24, 14, 12, 10, 18, 14]);
  ws.getRow(1).font = { bold: true };
}

// ===== Helpers =====

async function saveWorkbook(wb: ExcelJS.Workbook, defaultName: string): Promise<boolean> {
  const safeDefaultName = defaultName.replace(/[\\/:*?"<>|]/g, '_');
  const buffer = await wb.xlsx.writeBuffer();
  const savedPath = await getAppPlatform().dialogs.saveBinaryOutput({
    defaultFileName: `${safeDefaultName}.xlsx`,
    data: new Uint8Array(buffer as ArrayBuffer),
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filters: [{ name: 'Excel', extensions: ['xlsx'] }],
  });
  return Boolean(savedPath);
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
  exportMiniErpReportToExcel,
  buildMiniErpWorkbook,
  exportQuotesToExcel,
  exportQuoteDetailToExcel,
};
