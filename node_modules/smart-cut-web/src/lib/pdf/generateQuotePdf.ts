/**
 * Generate Quote PDF
 *
 * Creates a professional PDF quote document
 */

import jsPDF from 'jspdf';
import type { QuoteSummary } from '@/lib/pricing/types';
import type { DxfFile, WorkshopSettings } from '@/stores/quoteStore';

interface GeneratePdfOptions {
  workshopSettings: WorkshopSettings;
  files: DxfFile[];
  quoteSummary: QuoteSummary;
  customerName?: string;
  customerPhone?: string;
  orderNumber?: string;
}

export function generateQuotePDF(options: GeneratePdfOptions): void {
  const {
    workshopSettings,
    files,
    quoteSummary,
    customerName,
    customerPhone,
    orderNumber,
  } = options;

  const doc = new jsPDF();

  // Vietnamese font support (using default fonts with ASCII fallback)
  let yPosition = 20;

  // Header - Workshop Info
  doc.setFontSize(20);
  doc.setFont('helvetica', 'bold');
  doc.text(workshopSettings.name, 105, yPosition, { align: 'center' });

  yPosition += 10;
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('BAO GIA GIA CONG LASER', 105, yPosition, { align: 'center' });

  yPosition += 15;

  // Order Info (if available)
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');

  if (orderNumber) {
    doc.text(`Ma don hang: ${orderNumber}`, 20, yPosition);
    yPosition += 7;
  }

  doc.text(`Ngay: ${new Date().toLocaleDateString('vi-VN')}`, 20, yPosition);
  yPosition += 7;

  if (customerName) {
    doc.text(`Khach hang: ${customerName}`, 20, yPosition);
    yPosition += 7;
  }

  if (customerPhone) {
    doc.text(`SDT: ${customerPhone}`, 20, yPosition);
    yPosition += 7;
  }

  yPosition += 5;

  // Horizontal line
  doc.setLineWidth(0.5);
  doc.line(20, yPosition, 190, yPosition);

  yPosition += 10;

  // Parts List
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text('CHI TIET SAN PHAM', 20, yPosition);

  yPosition += 10;

  // Table header
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('Ten file', 20, yPosition);
  doc.text('So luong', 100, yPosition);
  doc.text('Don gia', 140, yPosition, { align: 'right' });
  doc.text('Thanh tien', 180, yPosition, { align: 'right' });

  yPosition += 7;

  // Table rows
  doc.setFont('helvetica', 'normal');
  quoteSummary.parts.forEach((part) => {
    const file = files.find((f) => f.id === part.partId);
    if (!file) return;

    // Check if we need a new page
    if (yPosition > 270) {
      doc.addPage();
      yPosition = 20;
    }

    // File name (truncate if too long)
    const fileName =
      file.name.length > 40 ? file.name.substring(0, 37) + '...' : file.name;
    doc.text(fileName, 20, yPosition);

    // Quantity
    doc.text(part.quantity.toString(), 100, yPosition);

    // Unit price
    doc.text(formatCurrency(part.breakdown.unitCost), 140, yPosition, {
      align: 'right',
    });

    // Total
    doc.text(formatCurrency(part.breakdown.totalCost), 180, yPosition, {
      align: 'right',
    });

    yPosition += 7;
  });

  yPosition += 5;

  // Cost Breakdown
  doc.setLineWidth(0.3);
  doc.line(20, yPosition, 190, yPosition);

  yPosition += 10;

  doc.setFont('helvetica', 'bold');
  doc.text('CHI TIET GIA', 20, yPosition);

  yPosition += 10;

  doc.setFont('helvetica', 'normal');

  // Material cost
  doc.text('Chi phi vat lieu:', 20, yPosition);
  doc.text(formatCurrency(quoteSummary.totalMaterialCost), 180, yPosition, {
    align: 'right',
  });
  yPosition += 7;

  // Cutting cost
  doc.text('Chi phi cat:', 20, yPosition);
  doc.text(formatCurrency(quoteSummary.totalCuttingCost), 180, yPosition, {
    align: 'right',
  });
  yPosition += 7;

  // Piercing cost
  doc.text('Chi phi khoan:', 20, yPosition);
  doc.text(formatCurrency(quoteSummary.totalPiercingCost), 180, yPosition, {
    align: 'right',
  });
  yPosition += 7;

  // Operations cost
  doc.text('Chi phi gia cong:', 20, yPosition);
  doc.text(formatCurrency(quoteSummary.totalOperationsCost), 180, yPosition, {
    align: 'right',
  });
  yPosition += 7;

  // Small hole surcharge (only if > 0)
  if (quoteSummary.totalSmallHoleSurcharge > 0) {
    doc.text('Phu phi lo nho:', 20, yPosition);
    doc.text(formatCurrency(quoteSummary.totalSmallHoleSurcharge), 180, yPosition, {
      align: 'right',
    });
    yPosition += 7;
  }

  // Subtotal
  yPosition += 3;
  doc.setFont('helvetica', 'bold');
  doc.text('Tam tinh:', 20, yPosition);
  doc.text(formatCurrency(quoteSummary.subtotal), 180, yPosition, {
    align: 'right',
  });
  yPosition += 10;

  doc.setFont('helvetica', 'normal');

  // Markup
  if (quoteSummary.priceMarkupAmount > 0) {
    doc.text(
      `Phu phi web (${workshopSettings.pricing.webMarkupPercentage}%):`,
      20,
      yPosition
    );
    doc.text(formatCurrency(quoteSummary.priceMarkupAmount), 180, yPosition, {
      align: 'right',
    });
    yPosition += 7;
  }

  // Referral discount
  if (quoteSummary.referralDiscount > 0) {
    doc.setTextColor(0, 150, 0); // Green
    doc.text('Giam gia gioi thieu:', 20, yPosition);
    doc.text(`-${formatCurrency(quoteSummary.referralDiscount)}`, 180, yPosition, {
      align: 'right',
    });
    doc.setTextColor(0, 0, 0); // Reset to black
    yPosition += 7;
  }

  // Shipping
  if (quoteSummary.shipping > 0) {
    doc.text('Phi van chuyen:', 20, yPosition);
    doc.text(formatCurrency(quoteSummary.shipping), 180, yPosition, {
      align: 'right',
    });
    yPosition += 7;
  }

  // Tax
  if (quoteSummary.tax > 0) {
    doc.text(`Thue VAT (${workshopSettings.pricing.taxRate}%):`, 20, yPosition);
    doc.text(formatCurrency(quoteSummary.tax), 180, yPosition, {
      align: 'right',
    });
    yPosition += 7;
  }

  // Total
  yPosition += 5;
  doc.setLineWidth(0.5);
  doc.line(20, yPosition, 190, yPosition);

  yPosition += 10;

  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('TONG CONG:', 20, yPosition);
  doc.text(formatCurrency(quoteSummary.total), 180, yPosition, {
    align: 'right',
  });

  // Footer
  yPosition += 20;

  doc.setFontSize(9);
  doc.setFont('helvetica', 'italic');
  doc.setTextColor(100, 100, 100);

  if (yPosition > 250) {
    doc.addPage();
    yPosition = 20;
  }

  doc.text('Luu y:', 20, yPosition);
  yPosition += 7;

  doc.setFont('helvetica', 'normal');
  doc.text('- Gia tren la gia uoc tinh, co the thay doi sau khi xac nhan don hang', 25, yPosition);
  yPosition += 5;
  doc.text('- Thoi gian giao hang: 3-5 ngay lam viec', 25, yPosition);
  yPosition += 5;
  doc.text('- Vui long kiem tra ky file DXF truoc khi dat hang', 25, yPosition);

  // Save PDF
  const fileName = orderNumber
    ? `BaoGia_${orderNumber}.pdf`
    : `BaoGia_${new Date().getTime()}.pdf`;

  doc.save(fileName);
}

/**
 * Format currency to VND
 */
function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    minimumFractionDigits: 0,
  }).format(amount * 23000); // Mock exchange rate
}
