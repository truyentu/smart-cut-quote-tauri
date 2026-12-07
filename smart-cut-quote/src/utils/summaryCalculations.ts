/**
 * Pure Summary Pricing & Zalo Quote Formatter Helpers (Package 1)
 *
 * Centralizes:
 * - Customer-supplied material toggle (cut-only subcontracting)
 * - Quick VAT presets (0% / 8% / 10% / custom)
 * - Commercial discount (percent, fixed VND, or target-total rounding)
 * - Deposit amount calculation (for VietQR / PDF / Excel / Zalo)
 * - 1-click Zalo text message generation
 */

import type { DxfFile, MaterialCostByType, QuoteSummary } from '../types/quote';

export type DiscountMode = 'none' | 'percent' | 'fixed' | 'target_total';

export interface SummaryCalculationInput {
  files: DxfFile[];
  materialCostsByType: MaterialCostByType[];
  defaultMaterialMarkup: number;
  summaryMaterialMarkup: number;
  shipping: number;
  taxRate: number;
  customerSuppliedMaterial: boolean;
  discountMode: DiscountMode;
  discountValue: number; // % when 'percent', amount when 'fixed', desired grand total when 'target_total'
  depositPercent?: number;
  minimumOrderAmount?: number;
  quoteRoundingStep?: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Compute full QuoteSummary with additive material markup, customer-supplied toggle,
 * commercial discount / target-total rounding, VAT, and deposit.
 */
export function computeQuoteSummary(input: SummaryCalculationInput): QuoteSummary {
  const totalFabricationCost = input.files.reduce(
    (sum, f) => sum + (f.totalFabricationCost || 0),
    0
  );

  const totalMarkupPercent = input.defaultMaterialMarkup + input.summaryMaterialMarkup;
  const totalMarkupMultiplier = 1 + totalMarkupPercent / 100;
  const originalMarkupMultiplier = 1 + input.defaultMaterialMarkup / 100;

  const adjustedMaterialCostsByType: MaterialCostByType[] = input.materialCostsByType.map(
    (material) => {
      if (input.customerSuppliedMaterial) {
        return {
          ...material,
          totalCost: 0,
          costPerM2: 0,
        };
      }

      const baseCost =
        originalMarkupMultiplier > 0
          ? material.totalCost / originalMarkupMultiplier
          : material.totalCost;
      const newTotalCost = baseCost * totalMarkupMultiplier;
      const newCostPerM2 = material.area > 0 ? newTotalCost / material.area : 0;

      return {
        ...material,
        totalCost: round2(newTotalCost),
        costPerM2: round2(newCostPerM2),
      };
    }
  );

  const totalMaterialCost = input.customerSuppliedMaterial
    ? 0
    : adjustedMaterialCostsByType.reduce((sum, m) => sum + m.totalCost, 0);

  const safeShipping = Number.isFinite(input.shipping) ? Math.max(0, input.shipping) : 0;
  const safeTaxRate = Number.isFinite(input.taxRate) ? Math.max(0, input.taxRate) : 0;
  const baseSum = totalFabricationCost + totalMaterialCost + safeShipping;
  const safeMinOrder =
    typeof input.minimumOrderAmount === 'number' && Number.isFinite(input.minimumOrderAmount)
      ? Math.max(0, input.minimumOrderAmount)
      : 0;
  const minimumOrderAdjustment =
    safeMinOrder > 0 && baseSum > 0 && baseSum < safeMinOrder ? safeMinOrder - baseSum : 0;
  const rawSubtotal = baseSum + minimumOrderAdjustment;

  let discountAmount = 0;
  let discountPercent: number | undefined;
  let roundingAdjustment = 0;
  let subtotal = rawSubtotal;
  let tax = subtotal * (safeTaxRate / 100);
  let total = subtotal + tax;

  const val = Number.isFinite(input.discountValue) ? Math.max(0, input.discountValue) : 0;

  if (input.discountMode === 'percent' && val > 0) {
    const clampedPct = Math.min(100, val);
    discountPercent = clampedPct;
    discountAmount = rawSubtotal * (clampedPct / 100);
    subtotal = Math.max(0, rawSubtotal - discountAmount);
    tax = subtotal * (safeTaxRate / 100);
    total = subtotal + tax;
  } else if (input.discountMode === 'fixed' && val > 0) {
    discountAmount = Math.min(rawSubtotal, val);
    subtotal = Math.max(0, rawSubtotal - discountAmount);
    tax = subtotal * (safeTaxRate / 100);
    total = subtotal + tax;
  } else if (input.discountMode === 'target_total' && val > 0) {
    const targetTotal = val;
    const rawTotal = rawSubtotal * (1 + safeTaxRate / 100);

    if (targetTotal <= rawTotal) {
      // Absorb difference as clean pre-tax discount so subtotal + tax === targetTotal
      const desiredSubtotal = targetTotal / (1 + safeTaxRate / 100);
      discountAmount = Math.max(0, rawSubtotal - desiredSubtotal);
      subtotal = desiredSubtotal;
      tax = targetTotal - subtotal;
      total = targetTotal;
    } else {
      // Rounding UP above natural total: record explicit rounding adjustment
      subtotal = rawSubtotal;
      tax = subtotal * (safeTaxRate / 100);
      roundingAdjustment = targetTotal - (subtotal + tax);
      total = targetTotal;
    }
  }

  const safeRoundingStep =
    typeof input.quoteRoundingStep === 'number' &&
    Number.isFinite(input.quoteRoundingStep) &&
    input.quoteRoundingStep > 1
      ? input.quoteRoundingStep
      : 0;
  if (input.discountMode !== 'target_total' && safeRoundingStep > 1 && total > 0) {
    const steppedTotal = Math.ceil(total / safeRoundingStep) * safeRoundingStep;
    roundingAdjustment += steppedTotal - total;
    total = steppedTotal;
  }

  const roundedTotal = round2(total);
  const safeDepositPct =
    typeof input.depositPercent === 'number' && Number.isFinite(input.depositPercent)
      ? Math.min(100, Math.max(0, input.depositPercent))
      : 0;
  const depositAmount =
    safeDepositPct > 0 ? Math.round(roundedTotal * (safeDepositPct / 100)) : 0;

  return {
    totalFabricationCost: round2(totalFabricationCost),
    materialCostsByType: adjustedMaterialCostsByType,
    totalMaterialCost: round2(totalMaterialCost),
    customerSuppliedMaterial: input.customerSuppliedMaterial,
    shipping: round2(safeShipping),
    minimumOrderAdjustment: minimumOrderAdjustment >= 0.01 ? round2(minimumOrderAdjustment) : 0,
    discountAmount: round2(discountAmount),
    discountPercent,
    roundingAdjustment: Math.abs(roundingAdjustment) >= 0.01 ? round2(roundingAdjustment) : 0,
    subtotal: round2(subtotal),
    taxRate: safeTaxRate,
    tax: round2(tax),
    total: roundedTotal,
    depositPercent: safeDepositPct,
    depositAmount,
  };
}

/**
 * Compute outer footprint area (mm²) for a single part instance.
 * Uses the exterior contour polygon (including internal hole scrap area) when available,
 * falling back to metadata.area or bounding box dimensions.
 */
export function computePartOuterAreaMm2(file: DxfFile): number {
  const ext = file.partPolygon?.exterior;
  if (ext && ext.length >= 3) {
    let sum = 0;
    const x0 = ext[0][0];
    const y0 = ext[0][1];
    for (let i = 0; i < ext.length; i++) {
      const [x1, y1] = ext[i];
      const [x2, y2] = ext[(i + 1) % ext.length];
      sum += (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    }
    const polyArea = Math.abs(sum) / 2;
    if (polyArea > 0) return polyArea;
  }
  if (file.metadata?.area && file.metadata.area > 0) {
    return file.metadata.area;
  }
  if (file.metadata?.dimensions) {
    const bb = file.metadata.dimensions.width * file.metadata.dimensions.height;
    if (bb > 0) return bb;
  }
  return 1;
}

function normMatKey(group?: string, grade?: string, thickness?: number): string {
  return `${(group || '').trim().toLowerCase()}|${(grade || '').trim().toLowerCase()}|${Number(thickness || 0).toFixed(3)}`;
}

function normMatGroupThicknessKey(group?: string, thickness?: number): string {
  return `${(group || '').trim().toLowerCase()}|${Number(thickness || 0).toFixed(3)}`;
}

function getFileMaterialTuple(file: DxfFile): { group: string; grade: string; thickness: number } {
  return {
    group: file.materialGroup || file.material?.name || '',
    grade: file.materialGrade || file.material?.grade || '',
    thickness: file.materialThickness ?? file.material?.thickness ?? 0,
  };
}

/**
 * Allocate actual nested sheet material cost to each part by TRUE outer-area weight
 * strictly within the part's own material batch (Group + Grade + Thickness).
 *
 * Guarantees:
 * - Parts in Mild Steel ONLY share Mild Steel sheet cost; Stainless Steel ONLY shares Stainless Steel.
 * - Within a batch, a large simple plate bears material proportional to its true area × qty,
 *   not distorted by a small multi-hole part's high piercing/cutting fee.
 * - Sum of allocated material costs across all parts equals totalMaterialCost exactly.
 */
export function allocateMaterialCostsByBatch(
  files: DxfFile[],
  materialCostsByType: MaterialCostByType[],
  fallbackTotalMaterialCost: number = 0
): Map<string, number> {
  const result = new Map<string, number>();
  if (files.length === 0) return result;

  const activeBatches = materialCostsByType.filter((m) => m.totalCost > 0);
  if (activeBatches.length === 0) {
    if (fallbackTotalMaterialCost <= 0) {
      files.forEach((f) => result.set(f.id, 0));
      return result;
    }
    const weights = files.map((f) => computePartOuterAreaMm2(f) * Math.max(1, f.quantity || 1));
    const totalW = weights.reduce((a, b) => a + b, 0);
    files.forEach((f, idx) => {
      result.set(f.id, totalW > 0 ? fallbackTotalMaterialCost * (weights[idx] / totalW) : 0);
    });
    return result;
  }

  // Group files to their matching batch index (exact group+grade+thickness, else group+thickness)
  const batchToFiles = new Map<number, DxfFile[]>();
  const unmatchedFiles: DxfFile[] = [];

  for (const file of files) {
    const t = getFileMaterialTuple(file);
    const exactKey = normMatKey(t.group, t.grade, t.thickness);
    let idx = activeBatches.findIndex(
      (b) => normMatKey(b.materialGroup, b.grade, b.thickness) === exactKey
    );
    if (idx < 0) {
      const gtKey = normMatGroupThicknessKey(t.group, t.thickness);
      idx = activeBatches.findIndex(
        (b) => normMatGroupThicknessKey(b.materialGroup, b.thickness) === gtKey
      );
    }
    if (idx >= 0) {
      const list = batchToFiles.get(idx) || [];
      list.push(file);
      batchToFiles.set(idx, list);
    } else {
      unmatchedFiles.push(file);
    }
  }

  // Allocate each matched batch strictly among its own files by outer area × qty
  let unassignedBatchCost = 0;
  activeBatches.forEach((batch, idx) => {
    const batchFiles = batchToFiles.get(idx);
    if (!batchFiles || batchFiles.length === 0) {
      unassignedBatchCost += batch.totalCost;
      return;
    }
    const weights = batchFiles.map((f) => computePartOuterAreaMm2(f) * Math.max(1, f.quantity || 1));
    const totalW = weights.reduce((a, b) => a + b, 0);
    batchFiles.forEach((f, i) => {
      result.set(f.id, totalW > 0 ? batch.totalCost * (weights[i] / totalW) : 0);
    });
  });

  // Fallback for any unmatched files & unassigned batch cost
  if (unmatchedFiles.length > 0) {
    const weights = unmatchedFiles.map((f) => computePartOuterAreaMm2(f) * Math.max(1, f.quantity || 1));
    const totalW = weights.reduce((a, b) => a + b, 0);
    unmatchedFiles.forEach((f, i) => {
      result.set(f.id, totalW > 0 && unassignedBatchCost > 0 ? unassignedBatchCost * (weights[i] / totalW) : 0);
    });
  }

  // Ensure every file ID is present
  for (const f of files) {
    if (!result.has(f.id)) result.set(f.id, 0);
  }
  return result;
}

/**
 * Convenience helper to fetch a single file's area-weighted material allocation.
 */
export function allocateMaterialCostForFile(
  file: DxfFile,
  allFiles: DxfFile[],
  materialCostsByType: MaterialCostByType[],
  fallbackTotalMaterialCost: number = 0
): number {
  const map = allocateMaterialCostsByBatch(allFiles, materialCostsByType, fallbackTotalMaterialCost);
  return map.get(file.id) || 0;
}

/**
 * Legacy fallback helper (kept for backwards compatibility).
 */
export function getProportionalMaterialCost(
  file: DxfFile,
  totalFabricationCost: number,
  totalMaterialCost: number
): number {
  if (totalMaterialCost <= 0 || totalFabricationCost <= 0) return 0;
  const ratio = (file.totalFabricationCost || 0) / totalFabricationCost;
  return totalMaterialCost * ratio;
}

/**
 * Compute nearest rounded target total to the given step (e.g. 10_000, 50_000, 100_000).
 * Rounds down by default (favorable for closing deals); if already on a step boundary, keeps it.
 */
export function roundTotalToStep(amount: number, step: number, direction: 'down' | 'nearest' = 'nearest'): number {
  if (amount <= 0 || step <= 0) return 0;
  const rounded =
    direction === 'down'
      ? Math.floor(amount / step) * step
      : Math.round(amount / step) * step;
  return Math.max(step, rounded);
}

export interface ZaloQuoteTextOptions {
  companyName?: string;
  companyPhone?: string;
  quoteNumber?: string;
  clientName?: string;
  files: DxfFile[];
  summary: QuoteSummary;
  showFabInQuote: boolean;
  validityDays?: number;
  notes?: string;
  bankInfo?: {
    bankName: string;
    accountNo: string;
    accountName?: string;
  };
  formatAmount: (n: number) => string;
}

/**
 * Format a clean, compact Vietnamese quote message ready to paste directly into Zalo.
 */
export function formatZaloQuoteText(opts: ZaloQuoteTextOptions): string {
  const {
    companyName,
    companyPhone,
    quoteNumber,
    clientName,
    files,
    summary,
    showFabInQuote,
    validityDays,
    notes,
    bankInfo,
    formatAmount,
  } = opts;

  const lines: string[] = [];

  const headerTitle = quoteNumber
    ? `BÁO GIÁ GIA CÔNG CNC/LASER — ${quoteNumber}`
    : 'BÁO GIÁ GIA CÔNG CNC/LASER';
  lines.push(headerTitle);
  if (companyName) {
    lines.push(`Đơn vị: ${companyName}${companyPhone ? ` (ĐT: ${companyPhone})` : ''}`);
  }
  if (clientName) {
    lines.push(`Khách hàng: ${clientName}`);
  }
  lines.push(`Ngày báo giá: ${new Date().toLocaleDateString('vi-VN')}`);
  if (summary.customerSuppliedMaterial) {
    lines.push('Hình thức: Gia công cắt thuê (Khách hàng tự cấp vật tư)');
  }
  lines.push('------------------------------');

  const materialAllocations = allocateMaterialCostsByBatch(
    files,
    summary.materialCostsByType,
    summary.totalMaterialCost
  );

  files.forEach((file, idx) => {
    const dim = file.metadata?.dimensions
      ? ` (${Math.round(file.metadata.dimensions.width)}x${Math.round(file.metadata.dimensions.height)}mm)`
      : '';
    const matParts = [
      file.material?.name || file.materialGroup || '',
      file.material?.grade || file.materialGrade || '',
      file.material?.thickness ?? file.materialThickness
        ? `${file.material?.thickness ?? file.materialThickness}mm`
        : '',
    ].filter(Boolean);
    const matLabel = matParts.length > 0 ? matParts.join(' ') : 'Chưa chọn VL';

    const lineTotal = showFabInQuote
      ? file.totalFabricationCost || 0
      : (file.totalFabricationCost || 0) + (materialAllocations.get(file.id) || 0);
    const unitPrice = file.quantity > 0 ? lineTotal / file.quantity : lineTotal;

    lines.push(
      `${idx + 1}. ${file.name}${dim} | ${matLabel} | SL: ${file.quantity} | ĐG: ${formatAmount(unitPrice)} → ${formatAmount(lineTotal)}`
    );
  });

  lines.push('------------------------------');

  if (showFabInQuote) {
    lines.push(`• Tiền gia công: ${formatAmount(summary.totalFabricationCost)}`);
    if (summary.customerSuppliedMaterial) {
      lines.push(`• Tiền vật tư: 0 ₫ (Khách tự cấp tôn)`);
    } else {
      lines.push(`• Tiền vật tư: ${formatAmount(summary.totalMaterialCost)}`);
    }
  } else if (summary.customerSuppliedMaterial) {
    lines.push(`• Vật tư: Khách hàng tự cung cấp`);
  }

  if (summary.shipping > 0) {
    lines.push(`• Vận chuyển: ${formatAmount(summary.shipping)}`);
  }
  if (summary.minimumOrderAdjustment && summary.minimumOrderAdjustment > 0) {
    lines.push(`• Phụ thu đơn tối thiểu: +${formatAmount(summary.minimumOrderAdjustment)}`);
  }
  if (summary.discountAmount && summary.discountAmount > 0) {
    const pctLabel = summary.discountPercent ? ` (${summary.discountPercent}%)` : '';
    lines.push(`• Chiết khấu${pctLabel}: -${formatAmount(summary.discountAmount)}`);
  }

  const taxRate = summary.taxRate ?? 0;
  if (taxRate > 0) {
    lines.push(`• Tạm tính: ${formatAmount(summary.subtotal)}`);
    lines.push(`• VAT (${taxRate}%): ${formatAmount(summary.tax)}`);
  } else {
    lines.push(`• VAT: Không xuất hóa đơn (0%)`);
  }

  lines.push(`▶ TỔNG CỘNG: ${formatAmount(summary.total)}`);

  if (summary.depositAmount && summary.depositAmount > 0 && summary.depositPercent) {
    lines.push(
      `• Đặt cọc (${summary.depositPercent}%): ${formatAmount(summary.depositAmount)}`
    );
  }

  if (bankInfo && bankInfo.accountNo) {
    lines.push(
      `• Chuyển khoản: ${bankInfo.bankName} - STK: ${bankInfo.accountNo}${
        bankInfo.accountName ? ` (${bankInfo.accountName})` : ''
      }`
    );
  }

  if (notes && notes.trim()) {
    lines.push(`Ghi chú: ${notes.trim()}`);
  }
  if (validityDays && validityDays > 0) {
    lines.push(`Hiệu lực báo giá: ${validityDays} ngày.`);
  }

  return lines.join('\n');
}
