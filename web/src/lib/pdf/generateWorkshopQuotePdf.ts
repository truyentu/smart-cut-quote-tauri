/**
 * Generate Workshop Quote PDF
 *
 * Professional layout matching the desktop Tauri app:
 * - Vietnamese Roboto font support
 * - Company header + quote details
 * - Bill To / Ship To section
 * - Parts table with thumbnails, material, and costs
 * - Material cost breakdown
 * - Summary box with tax + grand total
 */

import jsPDF from 'jspdf';
import type { DxfFile, MaterialCostByType, SummaryAdjustments } from '@/stores/quoteStore';
import type { WorkshopClient } from '@/lib/types/client';
import { robotoFont, fontName, fontStyle } from '@/lib/assets/fonts/roboto-font';

// Colors
const PRIMARY_BLUE = '#4A90D9';

export interface WorkshopQuotePdfOptions {
  workshopName: string;
  client: WorkshopClient | null;
  files: DxfFile[];
  materialCostsByType: MaterialCostByType[];
  adjustments: SummaryAdjustments;
  quoteNumber?: string;
  validityDays?: number;
}

// ===== Helper Functions =====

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

function formatVND(amount: number): string {
  const rounded = Math.round(amount);
  return rounded.toLocaleString('en-US') + ' VND';
}

/**
 * Render polygon data to base64 PNG image for part thumbnails
 */
function renderPolygonToBase64(
  exterior: [number, number][],
  holes: [number, number][][] = [],
  internalLines: { start: [number, number]; end: [number, number] }[] = [],
  boundingBox?: { minX: number; minY: number; maxX: number; maxY: number },
  size: number = 100,
): string | null {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx || exterior.length === 0) return null;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

    if (boundingBox) {
      minX = boundingBox.minX;
      maxX = boundingBox.maxX;
      minY = boundingBox.minY;
      maxY = boundingBox.maxY;
    } else {
      for (const [x, y] of exterior) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
    }

    const partWidth = maxX - minX;
    const partHeight = maxY - minY;
    if (partWidth === 0 || partHeight === 0) return null;

    // White background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);

    // Scale to fit with padding
    const padding = size * 0.1;
    const availableSize = size - padding * 2;
    const scale = Math.min(availableSize / partWidth, availableSize / partHeight) * 0.9;
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.scale(scale, -scale);
    ctx.translate(-centerX, -centerY);

    // Fill exterior with holes
    ctx.beginPath();
    if (exterior.length > 0) {
      ctx.moveTo(exterior[0][0], exterior[0][1]);
      for (let i = 1; i < exterior.length; i++) ctx.lineTo(exterior[i][0], exterior[i][1]);
      ctx.closePath();
    }
    for (const hole of holes) {
      if (hole.length > 0) {
        ctx.moveTo(hole[0][0], hole[0][1]);
        for (let i = 1; i < hole.length; i++) ctx.lineTo(hole[i][0], hole[i][1]);
        ctx.closePath();
      }
    }
    ctx.fillStyle = '#e3f2fd';
    ctx.fill('evenodd');

    // Exterior outline
    ctx.beginPath();
    if (exterior.length > 0) {
      ctx.moveTo(exterior[0][0], exterior[0][1]);
      for (let i = 1; i < exterior.length; i++) ctx.lineTo(exterior[i][0], exterior[i][1]);
      ctx.closePath();
    }
    ctx.strokeStyle = '#1976d2';
    ctx.lineWidth = 2 / scale;
    ctx.stroke();

    // Hole outlines
    for (const hole of holes) {
      ctx.beginPath();
      if (hole.length > 0) {
        ctx.moveTo(hole[0][0], hole[0][1]);
        for (let i = 1; i < hole.length; i++) ctx.lineTo(hole[i][0], hole[i][1]);
        ctx.closePath();
      }
      ctx.strokeStyle = '#d32f2f';
      ctx.lineWidth = 1.5 / scale;
      ctx.stroke();
    }

    // Internal lines
    for (const line of internalLines) {
      ctx.beginPath();
      ctx.moveTo(line.start[0], line.start[1]);
      ctx.lineTo(line.end[0], line.end[1]);
      ctx.strokeStyle = '#FF9800';
      ctx.lineWidth = 1 / scale;
      ctx.setLineDash([3 / scale, 3 / scale]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

// ===== Section Renderers =====

function drawHeader(
  doc: jsPDF,
  workshopName: string,
  quoteNumber: string | undefined,
  validityDays: number,
  margin: number,
  y: number,
  contentWidth: number,
): number {
  const blue = hexToRgb(PRIMARY_BLUE);

  // Company name (large, blue)
  doc.setFontSize(20);
  doc.setFont(fontName, fontStyle);
  doc.setTextColor(blue.r, blue.g, blue.b);
  doc.text(workshopName, margin, y);

  // Quote details (right side)
  const rightX = margin + contentWidth - 50;
  let rightY = y;

  doc.setFontSize(10);
  doc.setFont(fontName, fontStyle);
  doc.setTextColor(50, 50, 50);

  if (quoteNumber) {
    doc.text('Quote #:', rightX, rightY);
    doc.text(quoteNumber, rightX + 28, rightY);
    rightY += 5;
  }

  doc.text('Ngày:', rightX, rightY);
  doc.text(new Date().toLocaleDateString('vi-VN'), rightX + 28, rightY);
  rightY += 5;

  doc.text('Hiệu lực đến:', rightX, rightY);
  const validDate = new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000);
  doc.text(validDate.toLocaleDateString('vi-VN'), rightX + 28, rightY);

  return Math.max(y + 10, rightY) + 10;
}

function drawBillToShipTo(
  doc: jsPDF,
  client: WorkshopClient | null,
  margin: number,
  y: number,
  contentWidth: number,
): number {
  const blue = hexToRgb(PRIMARY_BLUE);
  const colWidth = contentWidth / 2 - 5;

  // Bill To header
  doc.setFillColor(blue.r, blue.g, blue.b);
  doc.rect(margin, y, colWidth, 6, 'F');
  doc.setFontSize(10);
  doc.setFont(fontName, fontStyle);
  doc.setTextColor(255, 255, 255);
  doc.text('Thông tin khách hàng', margin + 3, y + 4.5);

  // Ship To header
  const shipX = margin + colWidth + 10;
  doc.rect(shipX, y, colWidth, 6, 'F');
  doc.text('Địa chỉ giao hàng', shipX + 3, y + 4.5);

  y += 10;

  doc.setFontSize(9);
  doc.setFont(fontName, fontStyle);
  doc.setTextColor(50, 50, 50);

  let billY = y;
  if (client) {
    doc.text(client.company_name, margin, billY);
    billY += 4;
    if (client.billing_address_line1) {
      doc.text(client.billing_address_line1, margin, billY);
      billY += 4;
    }
    if (client.billing_city || client.billing_state) {
      const cityState = `${client.billing_city || ''} ${client.billing_state || ''} ${client.billing_zip || ''}`.trim();
      doc.text(cityState, margin, billY);
      billY += 4;
    }
    if (client.phone) {
      doc.text(`Phone: ${client.phone}`, margin, billY);
      billY += 4;
    }
    if (client.email) {
      doc.text(client.email, margin, billY);
      billY += 4;
    }
  } else {
    doc.text('Khách lẻ', margin, billY);
    billY += 4;
  }

  // Ship To content
  let shipY = y;
  if (client) {
    doc.text(client.company_name, shipX, shipY);
    shipY += 4;
    if (client.shipping_address_line1) {
      doc.text(client.shipping_address_line1, shipX, shipY);
      shipY += 4;
    } else if (client.billing_address_line1) {
      doc.text(client.billing_address_line1, shipX, shipY);
      shipY += 4;
    }
    if (client.shipping_city || client.shipping_state) {
      const cityState = `${client.shipping_city || ''} ${client.shipping_state || ''} ${client.shipping_zip || ''}`.trim();
      doc.text(cityState, shipX, shipY);
      shipY += 4;
    } else if (client.billing_city || client.billing_state) {
      const cityState = `${client.billing_city || ''} ${client.billing_state || ''} ${client.billing_zip || ''}`.trim();
      doc.text(cityState, shipX, shipY);
      shipY += 4;
    }
  }

  return Math.max(billY, shipY) + 8;
}

function drawPartsTable(
  doc: jsPDF,
  files: DxfFile[],
  showFabrication: boolean,
  margin: number,
  y: number,
  contentWidth: number,
  pageHeight: number,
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
  doc.setFont(fontName, fontStyle);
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

  if (showFabrication) {
    doc.text('ĐG Gia công', x, y + 5);
    x += cols.unitFabCost;
  }
  doc.text('TT Gia công', x, y + 5);

  y += 7;

  // Table rows
  doc.setTextColor(50, 50, 50);
  doc.setFont(fontName, fontStyle);

  const partsWithCosts = files.filter((f) => f.totalFabricationCost && f.totalFabricationCost > 0);

  partsWithCosts.forEach((file, index) => {
    const rowHeight = 20 + (file.operations && file.operations.length > 0 ? 4 : 0);
    if (y + rowHeight > pageHeight - 60) {
      doc.addPage();
      y = margin;
    }

    // Alternating row background
    if (index % 2 === 0) {
      doc.setFillColor(245, 245, 245);
      doc.rect(margin, y, contentWidth, rowHeight, 'F');
    }

    // Border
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

    let previewBase64: string | null = null;

    // Render from polygon data (multi-part or single-part with polygon)
    if (file.partPolygon) {
      previewBase64 = renderPolygonToBase64(
        file.partPolygon.exterior,
        file.partPolygon.holes || [],
        file.partPolygon.internalLines || [],
        file.partPolygon.boundingBox,
        100,
      );
    }

    if (previewBase64) {
      try {
        doc.addImage(previewBase64, 'PNG', previewX, previewY, previewSize, previewSize);
      } catch {
        doc.setDrawColor(150, 150, 150);
        doc.setLineDashPattern([1, 1], 0);
        doc.rect(previewX, previewY, previewSize, previewSize, 'S');
        doc.setLineDashPattern([], 0);
      }
    } else {
      doc.setDrawColor(150, 150, 150);
      doc.setLineDashPattern([1, 1], 0);
      doc.rect(previewX, previewY, previewSize, previewSize, 'S');
      doc.setLineDashPattern([], 0);
    }
    x += cols.preview;

    // Material (3 lines)
    const matName = file.materialGroup;
    const matGrade = file.materialGrade;
    const matThickness = file.materialThickness;
    if (matName) {
      doc.setFontSize(7);
      doc.text(matName, x, textY - 2);
      doc.text(matGrade || '', x, textY + 2);
      if (matThickness !== undefined) {
        doc.text(`${matThickness}mm`, x, textY + 6);
      }
    } else if (file.material) {
      doc.setFontSize(7);
      doc.text(file.material.name, x, textY - 2);
      if (file.material.thickness) {
        doc.text(`${file.material.thickness}mm`, x, textY + 2);
      }
    } else {
      doc.text('N/A', x, textY);
    }
    x += cols.material;

    // Quantity
    doc.setFontSize(8);
    doc.text(file.quantity.toString(), x, textY);
    x += cols.qty;

    // Unit Fabrication Cost
    if (showFabrication) {
      doc.setFontSize(7);
      doc.text(formatVND(file.unitFabricationCost || 0), x, textY);
      x += cols.unitFabCost;
    }

    // Total Fabrication Cost
    doc.setFontSize(7);
    doc.text(formatVND(file.totalFabricationCost || 0), x, textY);

    // Operations
    if (file.operations && file.operations.length > 0) {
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

function drawFooter(
  doc: jsPDF,
  files: DxfFile[],
  materialCostsByType: MaterialCostByType[],
  adjustments: SummaryAdjustments,
  workshopName: string,
  notes: string | undefined,
  margin: number,
  y: number,
  contentWidth: number,
  pageHeight: number,
): number {
  // Check if need new page
  if (y + 60 > pageHeight - margin) {
    doc.addPage();
    y = margin;
  }

  const rightColX = margin + contentWidth - 70;

  // Calculate totals
  const fabrication = files.reduce((sum, f) => sum + (f.totalFabricationCost || 0), 0);
  const material = materialCostsByType.reduce((sum, mc) => sum + (mc.totalCost || 0), 0);
  const markupAmount = material * (adjustments.materialMarkup / 100);
  const subtotal = fabrication + material + markupAmount;
  const shipping = adjustments.shipping || 0;
  const discount = adjustments.discount || 0;
  const taxAmount = (subtotal + shipping - discount) * (adjustments.taxRate / 100);
  const grandTotal = subtotal + shipping + taxAmount - discount;

  // Fabrication cost
  if (adjustments.showFabrication) {
    doc.setFontSize(10);
    doc.setFont(fontName, fontStyle);
    doc.setTextColor(50, 50, 50);
    doc.text('Chi phí gia công:', margin, y);
    doc.text(formatVND(fabrication), rightColX + 50, y, { align: 'right' });
    y += 8;
  }

  // Material costs breakdown
  doc.setFontSize(10);
  doc.setFont(fontName, fontStyle);
  doc.setTextColor(50, 50, 50);
  doc.text('Chi phí vật liệu:', margin, y);
  y += 6;

  doc.setFontSize(8);
  doc.setTextColor(100, 100, 100);
  materialCostsByType.forEach((mc) => {
    const materialText = `${mc.materialGroup} ${mc.grade || ''} (${mc.thickness}mm) - ${mc.area.toFixed(2)}m²`;
    doc.text(materialText, margin + 5, y);
    doc.text(formatVND(mc.totalCost), rightColX + 50, y, { align: 'right' });
    y += 5;
  });

  doc.setFontSize(9);
  doc.setFont(fontName, fontStyle);
  doc.setTextColor(50, 50, 50);
  doc.text('Tổng vật liệu:', margin, y);
  doc.text(formatVND(material), rightColX + 50, y, { align: 'right' });
  y += 8;

  // Material markup
  if (adjustments.materialMarkup > 0) {
    doc.setFontSize(9);
    doc.text(`Markup vật liệu (${adjustments.materialMarkup}%):`, margin, y);
    doc.text(formatVND(markupAmount), rightColX + 50, y, { align: 'right' });
    y += 6;
  }

  // Shipping
  if (shipping > 0) {
    doc.setFontSize(9);
    doc.text('Vận chuyển:', rightColX, y);
    doc.text(formatVND(shipping), rightColX + 50, y, { align: 'right' });
    y += 8;
  }

  // Note section
  if (notes) {
    doc.setFontSize(8);
    doc.setTextColor(100, 100, 100);
    const noteLines = doc.splitTextToSize(notes, 90);
    doc.text('Ghi chú:', margin, y);
    doc.text(noteLines, margin + 18, y);
    y += noteLines.length * 4 + 5;
  }

  // Summary box
  doc.setDrawColor(200, 200, 200);
  const boxHeight = 25 + (adjustments.discount > 0 ? 6 : 0);
  doc.rect(rightColX - 5, y - 3, 75, boxHeight, 'S');

  // Sub Total
  doc.setFontSize(9);
  doc.setFont(fontName, fontStyle);
  doc.setTextColor(50, 50, 50);
  doc.text('Tạm tính:', rightColX, y);
  doc.text(formatVND(subtotal), rightColX + 65, y, { align: 'right' });
  y += 6;

  // Discount
  if (adjustments.discount > 0) {
    doc.text('Giảm giá:', rightColX, y);
    doc.text(`-${formatVND(discount)}`, rightColX + 65, y, { align: 'right' });
    y += 6;
  }

  // Tax
  doc.text(`Thuế (${adjustments.taxRate}%):`, rightColX, y);
  doc.text(formatVND(taxAmount), rightColX + 65, y, { align: 'right' });
  y += 6;

  // Grand Total
  const blue = hexToRgb(PRIMARY_BLUE);
  doc.setFontSize(11);
  doc.setFont(fontName, fontStyle);
  doc.setTextColor(blue.r, blue.g, blue.b);
  doc.text('Tổng cộng:', rightColX, y);
  doc.text(formatVND(grandTotal), rightColX + 65, y, { align: 'right' });
  y += 15;

  // Page footer
  doc.setFontSize(7);
  doc.setTextColor(150, 150, 150);
  doc.text(`Generated by ${workshopName} - SmartCut Quote System`, 105, 290, { align: 'center' });

  return y;
}

// ===== Main Export =====

export function generateWorkshopQuotePdf(options: WorkshopQuotePdfOptions): void {
  const {
    workshopName,
    client,
    files,
    materialCostsByType,
    adjustments,
    quoteNumber,
    validityDays = 7,
  } = options;

  // Initialize PDF
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: false, // Required for custom font support
  });

  // Vietnamese font support
  doc.addFileToVFS(`${fontName}.ttf`, robotoFont);
  doc.addFont(`${fontName}.ttf`, fontName, fontStyle);
  doc.setFont(fontName);

  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  // ========================================
  // HEADER
  // ========================================
  y = drawHeader(doc, workshopName, quoteNumber, validityDays, margin, y, contentWidth);

  // ========================================
  // BILL TO / SHIP TO
  // ========================================
  y = drawBillToShipTo(doc, client, margin, y, contentWidth);

  // ========================================
  // PARTS TABLE
  // ========================================
  y = drawPartsTable(doc, files, adjustments.showFabrication, margin, y, contentWidth, pageHeight);

  // ========================================
  // FOOTER (costs + summary)
  // ========================================
  y = drawFooter(
    doc, files, materialCostsByType, adjustments, workshopName,
    adjustments.notes, margin, y, contentWidth, pageHeight,
  );

  // ========================================
  // SAVE PDF
  // ========================================
  const fileName = quoteNumber ? `Quote_${quoteNumber}.pdf` : `Quote_${new Date().getTime()}.pdf`;
  doc.save(fileName);
}
