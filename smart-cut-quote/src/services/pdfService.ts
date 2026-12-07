/**
 * PDF Service
 * Generate and save PDF quotes with professional layout
 */

import jsPDF from 'jspdf';
import { getAppPlatform } from '../platform';
import { DxfFile, QuoteSummary } from '../types/quote';
import { getCompanyInfo, getAppSettings } from './database';
import { AppSettings, Client as DbClient, CompanyInfo } from './database/types';
import type { PointTuple, BoundingBox, InternalLine } from '../lib/dxf-converter/types';
import { allocateMaterialCostsByBatch } from '../utils/summaryCalculations';
import {
  generateVietQrDataUrl,
  isVietQrConfigured,
  resolveBankShortName,
} from './vietQrService';

// VIETNAMESE FONT SUPPORT:
import { robotoFont, fontName, fontStyle } from '../assets/fonts/roboto-font';

// Colors
const PRIMARY_BLUE = '#4A90D9';

export interface PdfGenerationOptions {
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
  clientDetails?: DbClient;
  validUntil?: Date;
  notes?: string;
  /** Override whether fabrication cost is separated from material in the parts table */
  showFabInQuote?: boolean;
  /** Override whether to draw offline VietQR payment box in the footer */
  includeVietQr?: boolean;
  /** Override tax rate % label (defaults to summary.taxRate ?? settings.default_tax_rate) */
  taxRate?: number;
}

/**
 * Convert hex color to RGB
 */
function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result
    ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16),
      }
    : { r: 0, g: 0, b: 0 };
}

/**
 * Format currency in Vietnamese style
 * Example: 1250370 -> "1,250,370 VND"
 */
function formatVND(amount: number): string {
  const rounded = Math.round(amount);
  return rounded.toLocaleString('en-US') + ' VND';
}

/**
 * Render polygon data to base64 PNG image
 * Used for multi-part DXF files that have partPolygon data instead of preview base64
 */
function renderPolygonToBase64(
  exterior: PointTuple[],
  holes: PointTuple[][] = [],
  internalLines: InternalLine[] = [],
  boundingBox?: BoundingBox,
  size: number = 100
): string | null {
  try {
    // Create offscreen canvas
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx || exterior.length === 0) return null;

    // Calculate bounds if not provided
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;

    if (boundingBox) {
      minX = boundingBox.minX;
      maxX = boundingBox.maxX;
      minY = boundingBox.minY;
      maxY = boundingBox.maxY;
    } else {
      for (const [x, y] of exterior) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
      for (const hole of holes) {
        for (const [x, y] of hole) {
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      }
    }

    const partWidth = maxX - minX;
    const partHeight = maxY - minY;

    if (partWidth === 0 || partHeight === 0) return null;

    // Clear canvas with white background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Calculate scale to fit (with padding)
    const padding = size * 0.1;
    const availableSize = size - padding * 2;
    const scale = Math.min(availableSize / partWidth, availableSize / partHeight) * 0.9;

    // Center the part
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    // Transform context
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.scale(scale, -scale); // Flip Y axis
    ctx.translate(-centerX, -centerY);

    // Draw fill for exterior (with holes cut out)
    ctx.beginPath();

    // Draw exterior (CCW for fill)
    if (exterior.length > 0) {
      ctx.moveTo(exterior[0][0], exterior[0][1]);
      for (let i = 1; i < exterior.length; i++) {
        ctx.lineTo(exterior[i][0], exterior[i][1]);
      }
      ctx.closePath();
    }

    // Draw holes (CW to cut out)
    for (const hole of holes) {
      if (hole.length > 0) {
        ctx.moveTo(hole[0][0], hole[0][1]);
        for (let i = 1; i < hole.length; i++) {
          ctx.lineTo(hole[i][0], hole[i][1]);
        }
        ctx.closePath();
      }
    }

    // Unified Light Engineering Studio sheet fill (holes cut out cleanly via evenodd)
    ctx.fillStyle = '#e8eef5';
    ctx.fill('evenodd');

    // Crisp outer cut outline
    ctx.beginPath();
    if (exterior.length > 0) {
      ctx.moveTo(exterior[0][0], exterior[0][1]);
      for (let i = 1; i < exterior.length; i++) {
        ctx.lineTo(exterior[i][0], exterior[i][1]);
      }
      ctx.closePath();
    }
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2 / scale;
    ctx.stroke();

    // Inner hole outlines (always red)
    for (const hole of holes) {
      ctx.beginPath();
      if (hole.length > 0) {
        ctx.moveTo(hole[0][0], hole[0][1]);
        for (let i = 1; i < hole.length; i++) {
          ctx.lineTo(hole[i][0], hole[i][1]);
        }
        ctx.closePath();
      }
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 1.5 / scale;
      ctx.stroke();
    }

    // Internal / bend lines
    for (const line of internalLines) {
      ctx.beginPath();
      ctx.moveTo(line.start[0], line.start[1]);
      ctx.lineTo(line.end[0], line.end[1]);
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 1.2 / scale;
      ctx.setLineDash([3 / scale, 3 / scale]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();

    // Convert to base64 PNG
    return canvas.toDataURL('image/png');
  } catch (error) {
    console.error('Error rendering polygon to base64:', error);
    return null;
  }
}

/**
 * Generate raw PDF bytes + filename without saving/sharing yet.
 * Shared by both Desktop/Web download (`generateAndSavePdf`) and Mobile Web Share (`shareOrDownloadQuotePdf`).
 */
export async function generateQuotePdfBytes(
  options: PdfGenerationOptions
): Promise<{ bytes: Uint8Array; filename: string }> {
  const {
    files,
    summary,
    quoteNumber,
    client,
    clientDetails,
    validUntil,
    notes,
    showFabInQuote: showFabOption,
    includeVietQr: includeVietQrOption,
    taxRate: taxRateOption,
  } = options;

  // Load company info and settings
  const companyInfo = await getCompanyInfo();
  const settings = await getAppSettings();

  const showFabInQuote = showFabOption ?? settings.show_fabrication_in_quote;
  const effectiveTaxRate = taxRateOption ?? summary.taxRate ?? settings.default_tax_rate;
  const shouldRenderVietQr =
    (includeVietQrOption ?? settings.show_vietqr_in_pdf ?? true) &&
    isVietQrConfigured(settings.bank_bin, settings.bank_account_no);

  let vietQrDataUrl: string | null = null;
  const qrAmount =
    summary.depositAmount && summary.depositAmount > 0
      ? summary.depositAmount
      : Math.round(summary.total);
  const qrPurpose = quoteNumber
    ? summary.depositAmount && summary.depositAmount > 0
      ? `COC ${quoteNumber}`
      : `TT ${quoteNumber}`
    : 'THANH TOAN GIA CONG';

  if (shouldRenderVietQr && settings.bank_bin && settings.bank_account_no) {
    try {
      vietQrDataUrl = await generateVietQrDataUrl(
        {
          bankBin: settings.bank_bin,
          accountNumber: settings.bank_account_no,
          amount: qrAmount,
          purpose: qrPurpose,
        },
        240
      );
    } catch (qrErr) {
      console.warn('Could not render offline VietQR for PDF:', qrErr);
    }
  }

  // Initialize PDF
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: false, // Disable compression for custom font support
  });

  // VIETNAMESE FONT SUPPORT:
  // Add custom font to jsPDF
  doc.addFileToVFS(`${fontName}.ttf`, robotoFont);
  doc.addFont(`${fontName}.ttf`, fontName, fontStyle);
  doc.setFont(fontName);

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  // ========================================
  // HEADER SECTION
  // ========================================
  y = drawHeader(doc, companyInfo, quoteNumber, validUntil, settings.default_validity_days, margin, y, contentWidth);

  // ========================================
  // BILL TO / SHIP TO SECTION
  // ========================================
  y = drawBillToShipTo(doc, client, clientDetails, margin, y, contentWidth);

  // Customer-supplied material notice banner (cut-only subcontracting)
  if (summary.customerSuppliedMaterial) {
    doc.setFillColor(255, 243, 224);
    doc.setDrawColor(255, 183, 77);
    doc.rect(margin, y - 3, contentWidth, 7, 'FD');
    doc.setFontSize(8.5);
    doc.setTextColor(180, 83, 9);
    doc.text(
      'Hình thức: Gia công cắt thuê — Vật tư do khách hàng tự cung cấp (Tiền vật liệu: 0 VND)',
      margin + 3,
      y + 1.5
    );
    doc.setTextColor(50, 50, 50);
    y += 9;
  }

  // ========================================
  // PARTS TABLE
  // ========================================
  y = drawPartsTable(doc, files, summary, showFabInQuote, margin, y, contentWidth, pageHeight);

  // ========================================
  // FOOTER SECTION (Shipping, Note, Summary, VietQR)
  // ========================================
  y = drawFooter(
    doc,
    summary,
    companyInfo,
    settings,
    effectiveTaxRate,
    showFabInQuote,
    notes,
    vietQrDataUrl,
    qrAmount,
    qrPurpose,
    margin,
    y,
    contentWidth,
    pageHeight
  );

  const pdfBlob = doc.output('blob');
  const pdfArrayBuffer = await pdfBlob.arrayBuffer();
  const bytes = new Uint8Array(pdfArrayBuffer);

  const filename = quoteNumber
    ? `${quoteNumber}.pdf`
    : `quote_${new Date().toISOString().split('T')[0]}.pdf`;

  return { bytes, filename };
}

/**
 * Generate and save PDF quote
 */
export async function generateAndSavePdf(options: PdfGenerationOptions): Promise<boolean> {
  try {
    const { bytes, filename } = await generateQuotePdfBytes(options);

    // Save / download PDF via active platform adapter (opens preview tab on Web)
    const savedPath = await getAppPlatform().dialogs.saveBinaryOutput({
      defaultFileName: filename,
      data: bytes,
      mimeType: 'application/pdf',
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
      openPreviewInBrowser: true,
    });

    if (!savedPath) {
      return false;
    }

    return true;
  } catch (error) {
    console.error('Error generating PDF:', error);
    throw error;
  }
}

export interface ShareOrDownloadPdfResult {
  method: 'shared' | 'downloaded' | 'cancelled';
  filename: string;
}

/**
 * Mobile-first PDF Share via Web Share API (`navigator.share({ files: [pdfFile] })`)
 * so workshop owners can push the PDF straight into a Zalo chat on iOS/Android.
 * Automatically falls back to standard PDF download if `navigator.canShare` / `navigator.share`
 * is unavailable or rejects with a non-AbortError.
 */
export async function shareOrDownloadQuotePdf(
  options: PdfGenerationOptions
): Promise<ShareOrDownloadPdfResult> {
  const { bytes, filename } = await generateQuotePdfBytes(options);

  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  if (nav && typeof nav.share === 'function' && typeof File !== 'undefined') {
    const copy = new Uint8Array(bytes);
    const pdfFile = new File([copy], filename, { type: 'application/pdf' });
    const canShareFiles =
      typeof nav.canShare === 'function' ? nav.canShare({ files: [pdfFile] }) : false;

    if (canShareFiles) {
      try {
        await nav.share({
          title: options.quoteNumber ? `Báo giá ${options.quoteNumber}` : 'Báo giá SmartCut',
          text: options.client?.name
            ? `Gửi báo giá cắt Laser/CNC cho ${options.client.name}`
            : 'Gửi báo giá cắt Laser/CNC từ SmartCut',
          files: [pdfFile],
        });
        return { method: 'shared', filename };
      } catch (err: unknown) {
        if (err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError') {
          return { method: 'cancelled', filename };
        }
        // Non-AbortError (e.g. WebView restriction): fall back gracefully to standard download
      }
    }
  }

  const savedPath = await getAppPlatform().dialogs.saveBinaryOutput({
    defaultFileName: filename,
    data: bytes,
    mimeType: 'application/pdf',
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
    openPreviewInBrowser: true,
  });

  return { method: savedPath ? 'downloaded' : 'cancelled', filename };
}

/**
 * Draw header section with company info and quote details
 */
function drawHeader(
  doc: jsPDF,
  companyInfo: CompanyInfo | null,
  quoteNumber: string | undefined,
  validUntil: Date | undefined,
  defaultValidityDays: number,
  margin: number,
  y: number,
  contentWidth: number
): number {
  const blue = hexToRgb(PRIMARY_BLUE);

  // Company name (large, blue)
  doc.setFontSize(20);
  doc.setFont(fontName, 'normal');
  doc.setTextColor(blue.r, blue.g, blue.b);
  doc.text(companyInfo?.company_name || 'Company Name', margin, y);

  // Company address and contact (left side)
  doc.setFontSize(9);
  doc.setFont(fontName, 'normal');
  doc.setTextColor(100, 100, 100);

  let leftY = y + 8;
  if (companyInfo?.address_line1) {
    doc.text(companyInfo.address_line1, margin, leftY);
    leftY += 4;
  }
  if (companyInfo?.address_line2 || (companyInfo?.city && companyInfo?.state)) {
    const addr2 = companyInfo.address_line2 || `${companyInfo.city || ''} ${companyInfo.state || ''} ${companyInfo.zip || ''}`.trim();
    doc.text(addr2, margin, leftY);
    leftY += 4;
  }
  if (companyInfo?.phone) {
    doc.text(`Phone: ${companyInfo.phone}`, margin, leftY);
    leftY += 4;
  }
  if (companyInfo?.email) {
    doc.text(`Email: ${companyInfo.email}`, margin, leftY);
    leftY += 4;
  }
  if (companyInfo?.website) {
    doc.text(companyInfo.website, margin, leftY);
    leftY += 4;
  }

  // Quote details (right side)
  const rightX = margin + contentWidth - 50;
  let rightY = y;

  doc.setFontSize(10);
  doc.setFont(fontName, 'normal');
  doc.setTextColor(50, 50, 50);

  if (quoteNumber) {
    doc.text('Số báo giá:', rightX, rightY);
    doc.setFont(fontName, 'normal');
    doc.text(quoteNumber, rightX + 28, rightY);
    rightY += 5;
    doc.setFont(fontName, 'normal');
  }

  doc.text('Ngày:', rightX, rightY);
  doc.setFont(fontName, 'normal');
  doc.text(new Date().toLocaleDateString('vi-VN'), rightX + 28, rightY);
  rightY += 5;

  doc.setFont(fontName, 'normal');
  doc.text('Hiệu lực đến:', rightX, rightY);
  doc.setFont(fontName, 'normal');
  const validDate = validUntil || new Date(Date.now() + defaultValidityDays * 24 * 60 * 60 * 1000);
  doc.text(validDate.toLocaleDateString('vi-VN'), rightX + 28, rightY);

  return Math.max(leftY, rightY) + 10;
}

/**
 * Draw Bill To / Ship To section
 */
function drawBillToShipTo(
  doc: jsPDF,
  client: PdfGenerationOptions['client'],
  clientDetails: DbClient | undefined,
  margin: number,
  y: number,
  contentWidth: number
): number {
  const blue = hexToRgb(PRIMARY_BLUE);
  const colWidth = contentWidth / 2 - 5;

  // Bill To header
  doc.setFillColor(blue.r, blue.g, blue.b);
  doc.rect(margin, y, colWidth, 6, 'F');
  doc.setFontSize(10);
  doc.setFont(fontName, 'normal');
  doc.setTextColor(255, 255, 255);
  doc.text('Thông tin khách hàng', margin + 3, y + 4.5);

  // Ship To header
  const shipX = margin + colWidth + 10;
  doc.rect(shipX, y, colWidth, 6, 'F');
  doc.text('Địa chỉ giao hàng', shipX + 3, y + 4.5);

  y += 10;

  // Bill To content
  doc.setFontSize(9);
  doc.setFont(fontName, 'normal');
  doc.setTextColor(50, 50, 50);

  let billY = y;
  if (client?.name || clientDetails?.company_name) {
    doc.setFont(fontName, 'normal');
    doc.text(client?.name || clientDetails?.company_name || '', margin, billY);
    doc.setFont(fontName, 'normal');
    billY += 4;
  }
  if (clientDetails?.billing_address_line1) {
    doc.text(clientDetails.billing_address_line1, margin, billY);
    billY += 4;
  }
  if (clientDetails?.billing_city || clientDetails?.billing_state) {
    const cityState = `${clientDetails.billing_city || ''} ${clientDetails.billing_state || ''} ${clientDetails.billing_zip || ''}`.trim();
    doc.text(cityState, margin, billY);
    billY += 4;
  }
  if (client?.phone || clientDetails?.phone) {
    doc.text(`Phone: ${client?.phone || clientDetails?.phone}`, margin, billY);
    billY += 4;
  }
  if (client?.email || clientDetails?.email) {
    doc.text(client?.email || clientDetails?.email || '', margin, billY);
    billY += 4;
  }

  // Ship To content
  let shipY = y;
  if (client?.name || clientDetails?.company_name) {
    doc.setFont(fontName, 'normal');
    doc.text(client?.name || clientDetails?.company_name || '', shipX, shipY);
    doc.setFont(fontName, 'normal');
    shipY += 4;
  }
  if (clientDetails?.shipping_address_line1) {
    doc.text(clientDetails.shipping_address_line1, shipX, shipY);
    shipY += 4;
  } else if (clientDetails?.billing_address_line1) {
    doc.text(clientDetails.billing_address_line1, shipX, shipY);
    shipY += 4;
  }
  if (clientDetails?.shipping_city || clientDetails?.shipping_state) {
    const cityState = `${clientDetails.shipping_city || ''} ${clientDetails.shipping_state || ''} ${clientDetails.shipping_zip || ''}`.trim();
    doc.text(cityState, shipX, shipY);
    shipY += 4;
  } else if (clientDetails?.billing_city || clientDetails?.billing_state) {
    const cityState = `${clientDetails.billing_city || ''} ${clientDetails.billing_state || ''} ${clientDetails.billing_zip || ''}`.trim();
    doc.text(cityState, shipX, shipY);
    shipY += 4;
  }

  return Math.max(billY, shipY) + 8;
}

/**
 * Draw parts table with thumbnails and operations
 */
function drawPartsTable(
  doc: jsPDF,
  files: DxfFile[],
  summary: QuoteSummary,
  showFabInQuote: boolean,
  margin: number,
  y: number,
  contentWidth: number,
  pageHeight: number
): number {
  const blue = hexToRgb(PRIMARY_BLUE);

  // Column widths
  const cols = {
    num: 8,
    name: 35,
    preview: 25,
    material: 45,
    qty: 15,
    unitFabCost: 25,
    totalFabCost: 27,
  };

  // Table header
  doc.setFillColor(blue.r, blue.g, blue.b);
  doc.rect(margin, y, contentWidth, 7, 'F');

  doc.setFontSize(8);
  doc.setFont(fontName, 'normal');
  doc.setTextColor(255, 255, 255);

  let x = margin + 2;
  doc.text('#', x, y + 5);
  x += cols.num;
  doc.text('Tên chi tiết', x, y + 5);
  x += cols.name;
  doc.text('Hình ảnh', x, y + 5);
  x += cols.preview;
  doc.text('Vật liệu', x, y + 5);
  x += cols.material;
  doc.text('SL', x, y + 5);
  x += cols.qty;
  doc.text(showFabInQuote ? 'ĐG Gia công' : 'Đơn giá', x, y + 5);
  x += cols.unitFabCost;
  doc.text(showFabInQuote ? 'TT Gia công' : 'Thành tiền', x, y + 5);

  y += 7;

  // Table rows
  doc.setTextColor(50, 50, 50);
  doc.setFont(fontName, 'normal');

  const materialAllocations = allocateMaterialCostsByBatch(
    files,
    summary.materialCostsByType,
    summary.totalMaterialCost
  );

  files.forEach((file, index) => {
    // Check if need new page
    const rowHeight = 20 + (file.operations.length > 0 ? 4 : 0);
    if (y + rowHeight > pageHeight - 60) {
      doc.addPage();
      y = margin;
    }

    // Alternating row background
    if (index % 2 === 0) {
      doc.setFillColor(245, 245, 245);
      doc.rect(margin, y, contentWidth, rowHeight, 'F');
    }

    // Draw border
    doc.setDrawColor(200, 200, 200);
    doc.rect(margin, y, contentWidth, rowHeight, 'S');

    const textY = y + 8;
    x = margin + 2;

    // Number
    doc.setFontSize(8);
    doc.text((index + 1).toString(), x, textY);
    x += cols.num;

    // Name
    const name = file.name.length > 20 ? file.name.substring(0, 17) + '...' : file.name;
    doc.text(name, x, textY);
    x += cols.name;

    // Preview thumbnail
    const previewSize = 15;
    const previewX = x + 2;
    const previewY = y + 2;

    // Try to render preview image
    let previewBase64: string | null = null;

    // Render directly from partPolygon whenever available (multi-part DXF, MiniCAD, Parametric Quick Parts)
    if (file.partPolygon) {
      previewBase64 = renderPolygonToBase64(
        file.partPolygon.exterior,
        file.partPolygon.holes || [],
        file.partPolygon.internalLines || [],
        file.partPolygon.boundingBox,
        100 // Render at 100px for better quality
      );
    } else if (file.preview && file.preview.startsWith('data:')) {
      // For regular DXF files with existing preview base64
      previewBase64 = file.preview;
    }

    if (previewBase64) {
      try {
        doc.addImage(previewBase64, 'PNG', previewX, previewY, previewSize, previewSize);
      } catch {
        // Fallback: draw placeholder rectangle
        doc.setDrawColor(150, 150, 150);
        doc.setLineDashPattern([1, 1], 0);
        doc.rect(previewX, previewY, previewSize, previewSize, 'S');
        doc.setLineDashPattern([], 0);
      }
    } else {
      // Fallback: draw placeholder rectangle
      doc.setDrawColor(150, 150, 150);
      doc.setLineDashPattern([1, 1], 0);
      doc.rect(previewX, previewY, previewSize, previewSize, 'S');
      doc.setLineDashPattern([], 0);
    }
    x += cols.preview;

    // Material (3 lines) - try material object first, then fallback to split fields
    const matName = file.material?.name || file.materialGroup;
    const matGrade = file.material?.grade || file.materialGrade;
    const matThickness = file.material?.thickness ?? file.materialThickness;
    if (matName) {
      doc.setFontSize(7);
      doc.text(matName, x, textY - 2);
      doc.text(matGrade || '', x, textY + 2);
      if (matThickness !== undefined) {
        doc.text(`${matThickness}mm`, x, textY + 6);
      }
    } else {
      doc.text('N/A', x, textY);
    }
    x += cols.material;

    // Quantity
    doc.setFontSize(8);
    doc.text(file.quantity.toString(), x, textY);
    x += cols.qty;

    // Unit & Total Cost (respects showFabInQuote toggle; uses true batch outer-area material allocation)
    const totalLineCost = showFabInQuote
      ? file.totalFabricationCost || 0
      : (file.totalFabricationCost || 0) + (materialAllocations.get(file.id) || 0);
    const unitLineCost = file.quantity > 0 ? totalLineCost / file.quantity : totalLineCost;

    doc.setFontSize(7);
    doc.text(formatVND(unitLineCost), x, textY);
    x += cols.unitFabCost;

    doc.setFont(fontName, 'normal');
    doc.text(formatVND(totalLineCost), x, textY);
    doc.setFont(fontName, 'normal');

    // Operations (if any)
    if (file.operations.length > 0) {
      doc.setFontSize(6);
      doc.setTextColor(100, 100, 100);
      const opsText = `Operations: ${file.operations.join(', ')}`;
      doc.text(opsText, margin + 10, y + rowHeight - 3);
      doc.setTextColor(50, 50, 50);
    }

    y += rowHeight;
  });

  return y + 5;
}

/**
 * Draw footer section with shipping, note, and summary
 */
function drawFooter(
  doc: jsPDF,
  summary: QuoteSummary,
  companyInfo: CompanyInfo | null,
  settings: AppSettings,
  effectiveTaxRate: number,
  showFabInQuote: boolean,
  notes: string | undefined,
  vietQrDataUrl: string | null,
  qrAmount: number,
  qrPurpose: string,
  margin: number,
  y: number,
  contentWidth: number,
  pageHeight: number
): number {
  // Estimate footer height to avoid page split inside totals/QR
  const estimatedHeight = (showFabInQuote ? 35 + summary.materialCostsByType.length * 5 : 10) + (vietQrDataUrl ? 48 : 36);
  if (y + estimatedHeight > pageHeight - margin) {
    doc.addPage();
    y = margin;
  }

  const rightColX = margin + contentWidth - 75;
  const rightEdge = margin + contentWidth;

  if (showFabInQuote) {
    // Fabrication Costs Summary
    doc.setFontSize(9.5);
    doc.setFont(fontName, 'normal');
    doc.setTextColor(50, 50, 50);
    doc.text('Chi phí gia công:', margin, y);
    doc.text(formatVND(summary.totalFabricationCost), rightEdge, y, { align: 'right' });
    y += 6;

    // Material Costs Breakdown
    doc.setFontSize(9.5);
    doc.text('Chi phí vật liệu:', margin, y);
    if (summary.customerSuppliedMaterial) {
      doc.setTextColor(180, 83, 9);
      doc.text('0 VND (Khách tự cấp tôn)', rightEdge, y, { align: 'right' });
      doc.setTextColor(50, 50, 50);
      y += 6;
    } else {
      y += 5;
      doc.setFontSize(8);
      doc.setTextColor(100, 100, 100);
      summary.materialCostsByType.forEach((material) => {
        const materialText = `${material.materialGroup} ${material.grade} (${material.thickness}mm) - ${material.area.toFixed(2)}m²`;
        doc.text(materialText, margin + 4, y);
        doc.text(formatVND(material.totalCost), rightEdge, y, { align: 'right' });
        y += 4.5;
      });
      doc.setFontSize(9);
      doc.setTextColor(50, 50, 50);
      doc.text('Tổng vật liệu:', margin, y);
      doc.text(formatVND(summary.totalMaterialCost), rightEdge, y, { align: 'right' });
      y += 7;
    }
  }

  // Note section
  if (notes || companyInfo?.phone) {
    doc.setFontSize(8);
    doc.setTextColor(100, 100, 100);
    const noteText = notes || `Nếu có câu hỏi về báo giá này, vui lòng liên hệ ${companyInfo?.phone || 'chúng tôi'}`;
    const noteLines = doc.splitTextToSize(noteText, contentWidth);
    doc.text('Ghi chú:', margin, y);
    doc.text(noteLines, margin + 16, y);
    y += noteLines.length * 4 + 4;
  }

  // Bottom 2-column block: Left = VietQR Payment Box (if configured), Right = Totals Box
  const blockStartY = y;

  // Build rows for Right Totals Box
  const summaryRows: Array<{ label: string; value: string; highlight?: boolean; color?: [number, number, number] }> = [];
  if (summary.shipping > 0) {
    summaryRows.push({ label: 'Vận chuyển:', value: formatVND(summary.shipping) });
  }
  if (summary.minimumOrderAdjustment && summary.minimumOrderAdjustment > 0) {
    summaryRows.push({
      label: 'Phụ thu đơn tối thiểu:',
      value: `+${formatVND(summary.minimumOrderAdjustment)}`,
    });
  }
  if (summary.discountAmount && summary.discountAmount > 0) {
    const pctTag = summary.discountPercent ? ` (${summary.discountPercent}%)` : '';
    summaryRows.push({
      label: `Chiết khấu${pctTag}:`,
      value: `-${formatVND(summary.discountAmount)}`,
      color: [46, 125, 50],
    });
  }
  summaryRows.push({ label: 'Tạm tính:', value: formatVND(summary.subtotal) });
  summaryRows.push({
    label: effectiveTaxRate > 0 ? `Thuế VAT (${effectiveTaxRate}%):` : 'Thuế VAT (0%):',
    value: formatVND(summary.tax),
  });
  if (summary.roundingAdjustment && Math.abs(summary.roundingAdjustment) >= 1) {
    summaryRows.push({
      label: 'Làm tròn:',
      value: `${summary.roundingAdjustment > 0 ? '+' : ''}${formatVND(summary.roundingAdjustment)}`,
    });
  }

  const hasDeposit = Boolean(summary.depositAmount && summary.depositAmount > 0 && summary.depositPercent);
  const boxHeight = summaryRows.length * 5.5 + 11 + (hasDeposit ? 6.5 : 0);

  doc.setDrawColor(200, 200, 200);
  doc.setFillColor(250, 252, 255);
  doc.rect(rightColX - 4, blockStartY - 3, rightEdge - (rightColX - 4), boxHeight, 'FD');

  let rightY = blockStartY + 2;
  doc.setFontSize(8.5);
  for (const row of summaryRows) {
    if (row.color) {
      doc.setTextColor(row.color[0], row.color[1], row.color[2]);
    } else {
      doc.setTextColor(60, 60, 60);
    }
    doc.text(row.label, rightColX, rightY);
    doc.text(row.value, rightEdge - 2, rightY, { align: 'right' });
    rightY += 5.5;
  }

  // Grand Total
  const blue = hexToRgb(PRIMARY_BLUE);
  doc.setDrawColor(blue.r, blue.g, blue.b);
  doc.line(rightColX, rightY - 2, rightEdge - 2, rightY - 2);
  rightY += 3;
  doc.setFontSize(10.5);
  doc.setTextColor(blue.r, blue.g, blue.b);
  doc.text('Tổng cộng:', rightColX, rightY);
  doc.text(formatVND(summary.total), rightEdge - 2, rightY, { align: 'right' });

  if (hasDeposit) {
    rightY += 6;
    doc.setFontSize(8.5);
    doc.setTextColor(180, 83, 9);
    doc.text(`Đặt cọc (${summary.depositPercent}%):`, rightColX, rightY);
    doc.text(formatVND(summary.depositAmount!), rightEdge - 2, rightY, { align: 'right' });
  }

  // Left: Offline VietQR Payment Box
  let leftBottomY = blockStartY + boxHeight;
  if (vietQrDataUrl) {
    const qrBoxWidth = rightColX - margin - 8;
    const qrBoxHeight = Math.max(36, boxHeight);
    doc.setDrawColor(200, 215, 235);
    doc.setFillColor(255, 255, 255);
    doc.rect(margin, blockStartY - 3, qrBoxWidth, qrBoxHeight, 'FD');

    const qrImgSize = 27;
    try {
      doc.addImage(vietQrDataUrl, 'PNG', margin + 2.5, blockStartY + 1, qrImgSize, qrImgSize);
    } catch {
      // Non-fatal if image insertion fails
    }

    const infoX = margin + qrImgSize + 5.5;
    const infoMaxW = qrBoxWidth - qrImgSize - 8;
    let infoY = blockStartY + 3.5;

    doc.setFontSize(8.5);
    doc.setTextColor(blue.r, blue.g, blue.b);
    doc.text('QUÉT MÃ VIETQR CHUYỂN KHOẢN', infoX, infoY);
    infoY += 4.5;

    doc.setFontSize(7.5);
    doc.setTextColor(50, 50, 50);
    const bankDisplay = resolveBankShortName(settings.bank_bin, settings.bank_name);
    doc.text(`Ngân hàng: ${bankDisplay}`, infoX, infoY);
    infoY += 4;
    doc.text(`STK: ${settings.bank_account_no || ''}`, infoX, infoY);
    infoY += 4;
    if (settings.bank_account_name) {
      const holderLines = doc.splitTextToSize(`Chủ TK: ${settings.bank_account_name}`, infoMaxW);
      doc.text(holderLines[0], infoX, infoY);
      infoY += 4;
    }
    doc.text(`Số tiền: ${formatVND(qrAmount)}`, infoX, infoY);
    infoY += 4;
    doc.setTextColor(100, 100, 100);
    doc.text(`ND: ${qrPurpose}`, infoX, infoY);

    leftBottomY = blockStartY - 3 + qrBoxHeight;
  }

  return Math.max(leftBottomY, blockStartY + boxHeight) + 6;
}

export default {
  generateAndSavePdf,
};
