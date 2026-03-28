/**
 * Generate Workshop Quote PDF
 *
 * Creates a PDF for workshop quotes using fabrication costs + material costs
 * from the desktop-style quoting workflow.
 */

import jsPDF from 'jspdf';
import type { DxfFile, MaterialCostByType, SummaryAdjustments } from '@/stores/quoteStore';
import type { WorkshopClient } from '@/lib/types/client';

interface WorkshopQuotePdfOptions {
  workshopName: string;
  client: WorkshopClient | null;
  files: DxfFile[];
  materialCostsByType: MaterialCostByType[];
  adjustments: SummaryAdjustments;
  quoteNumber?: string;
}

export function generateWorkshopQuotePdf(options: WorkshopQuotePdfOptions): void {
  const { workshopName, client, files, materialCostsByType, adjustments, quoteNumber } = options;

  const doc = new jsPDF();
  let y = 20;

  const fmt = (v: number) => Math.round(v).toLocaleString('vi-VN') + ' d';

  // ===== HEADER =====
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text(workshopName, 105, y, { align: 'center' });
  y += 8;

  doc.setFontSize(12);
  doc.text('QUOTE / BAO GIA', 105, y, { align: 'center' });
  y += 12;

  // ===== QUOTE INFO =====
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');

  if (quoteNumber) {
    doc.text(`Quote #: ${quoteNumber}`, 20, y);
  }
  doc.text(`Date: ${new Date().toLocaleDateString('vi-VN')}`, 150, y);
  y += 6;

  // Client info
  if (client) {
    doc.setFont('helvetica', 'bold');
    doc.text('Client:', 20, y);
    doc.setFont('helvetica', 'normal');
    doc.text(client.company_name, 45, y);
    y += 5;
    if (client.phone) {
      doc.text(`Phone: ${client.phone}`, 45, y);
      y += 5;
    }
    if (client.email) {
      doc.text(`Email: ${client.email}`, 45, y);
      y += 5;
    }
  } else {
    doc.text('Client: Walk-in', 20, y);
    y += 5;
  }

  y += 3;

  // ===== SEPARATOR =====
  doc.setLineWidth(0.4);
  doc.line(20, y, 190, y);
  y += 8;

  // ===== PARTS TABLE =====
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('PARTS / CHI TIET', 20, y);
  y += 8;

  // Table header
  doc.setFontSize(8);
  doc.setFillColor(240, 240, 240);
  doc.rect(20, y - 4, 170, 7, 'F');
  doc.text('Part Name', 22, y);
  doc.text('Material', 80, y);
  doc.text('Qty', 115, y, { align: 'center' });

  if (adjustments.showFabrication) {
    doc.text('Unit Cost', 140, y, { align: 'right' });
  }
  doc.text('Total', 185, y, { align: 'right' });
  y += 7;

  // Table rows
  const partsWithCosts = files.filter((f) => f.totalFabricationCost && f.totalFabricationCost > 0);
  doc.setFont('helvetica', 'normal');

  for (const file of partsWithCosts) {
    if (y > 265) {
      doc.addPage();
      y = 20;
    }

    const name = file.name.length > 30 ? file.name.substring(0, 27) + '...' : file.name;
    const mat =
      `${file.materialGroup || ''} ${file.materialThickness ? file.materialThickness + 'mm' : ''}`.trim();

    doc.text(name, 22, y);
    doc.text(mat || '-', 80, y);
    doc.text(String(file.quantity), 115, y, { align: 'center' });

    if (adjustments.showFabrication) {
      doc.text(fmt(file.unitFabricationCost || 0), 140, y, { align: 'right' });
    }
    doc.text(fmt(file.totalFabricationCost || 0), 185, y, { align: 'right' });
    y += 6;
  }

  y += 3;
  doc.setLineWidth(0.2);
  doc.line(20, y, 190, y);
  y += 8;

  // ===== COST BREAKDOWN =====
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('COST BREAKDOWN / CHI PHI', 20, y);
  y += 8;

  doc.setFontSize(9);

  // Calculate totals
  const fabrication = files.reduce((sum, f) => sum + (f.totalFabricationCost || 0), 0);
  const material = materialCostsByType.reduce((sum, mc) => sum + (mc.totalCost || 0), 0);
  const subtotal = fabrication + material;
  const markupAmount = material * (adjustments.materialMarkup / 100);
  const afterMarkup = subtotal + markupAmount;
  const shipping = adjustments.shipping || 0;
  const taxAmount = (afterMarkup + shipping) * (adjustments.taxRate / 100);
  const discount = adjustments.discount || 0;
  const grandTotal = afterMarkup + shipping + taxAmount - discount;

  const addLine = (label: string, value: number, bold = false) => {
    if (bold) doc.setFont('helvetica', 'bold');
    else doc.setFont('helvetica', 'normal');
    doc.text(label, 110, y);
    doc.text(fmt(value), 185, y, { align: 'right' });
    y += 6;
  };

  if (adjustments.showFabrication) {
    addLine('Fabrication / Gia cong:', fabrication);
  }
  addLine('Material / Vat lieu:', material);
  y += 2;
  addLine('Subtotal:', subtotal, true);

  if (adjustments.materialMarkup > 0) {
    addLine(`Material Markup (${adjustments.materialMarkup}%):`, markupAmount);
  }
  if (shipping > 0) {
    addLine('Shipping / Van chuyen:', shipping);
  }
  if (adjustments.taxRate > 0) {
    addLine(`Tax / Thue (${adjustments.taxRate}%):`, taxAmount);
  }
  if (discount > 0) {
    addLine('Discount / Giam gia:', -discount);
  }

  // Grand total
  y += 3;
  doc.setLineWidth(0.5);
  doc.line(110, y, 190, y);
  y += 8;

  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text('TOTAL:', 110, y);
  doc.text(fmt(grandTotal), 185, y, { align: 'right' });
  y += 10;

  // ===== NOTES =====
  if (adjustments.notes) {
    if (y > 250) {
      doc.addPage();
      y = 20;
    }
    doc.setFontSize(9);
    doc.setFont('helvetica', 'italic');
    doc.setTextColor(80, 80, 80);
    doc.text('Notes:', 20, y);
    y += 5;
    doc.setFont('helvetica', 'normal');

    // Wrap long notes
    const lines = doc.splitTextToSize(adjustments.notes, 160);
    doc.text(lines, 20, y);
    y += lines.length * 4 + 5;
    doc.setTextColor(0, 0, 0);
  }

  // ===== FOOTER =====
  if (y > 255) {
    doc.addPage();
    y = 20;
  }
  y += 5;
  doc.setFontSize(8);
  doc.setTextColor(120, 120, 120);
  doc.text(`Generated by ${workshopName} - SmartCut Quote System`, 105, 285, { align: 'center' });
  doc.setTextColor(0, 0, 0);

  // Save
  const fileName = quoteNumber ? `Quote_${quoteNumber}.pdf` : `Quote_${new Date().getTime()}.pdf`;

  doc.save(fileName);
}
