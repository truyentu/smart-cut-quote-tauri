import { describe, expect, it } from 'vitest';
import {
  buildVietQrPayload,
  computeEmvCrc16,
  generateVietQrDataUrl,
  isVietQrConfigured,
  sanitizeVietQrText,
} from '../vietQrService';
import {
  computeQuoteSummary,
  formatZaloQuoteText,
  roundTotalToStep,
} from '../../utils/summaryCalculations';
import type { DxfFile, MaterialCostByType } from '../../types/quote';

const sampleFiles: DxfFile[] = [
  {
    id: 'p1',
    name: 'BanMa_200x300.dxf',
    path: 'C:/parts/BanMa_200x300.dxf',
    size: 1024,
    quantity: 10,
    operations: ['Bending'],
    status: 'ok',
    materialGroup: 'Mild Steel',
    materialGrade: 'A36',
    materialThickness: 5,
    unitFabricationCost: 35000,
    totalFabricationCost: 350000,
    metadata: {
      cutLength: 1200,
      pierceCount: 5,
      area: 60000,
      dimensions: { width: 300, height: 200 },
    },
  },
];

const sampleMaterials: MaterialCostByType[] = [
  {
    materialGroup: 'Mild Steel',
    grade: 'A36',
    thickness: 5,
    area: 1.5,
    costPerM2: 400000,
    totalCost: 600000, // Includes 20% default markup -> base = 500,000
  },
];

describe('vietQrService (Offline EMVCo / NAPAS 247)', () => {
  it('computes standard CRC-16/CCITT-FALSE', () => {
    // Known test vector: "123456789" -> 0x29B1
    expect(computeEmvCrc16('123456789')).toBe('29B1');
  });

  it('builds a valid dynamic VietQR payload with verified CRC', () => {
    const payload = buildVietQrPayload({
      bankBin: '970436',
      accountNumber: '0123456789',
      amount: 550000,
      purpose: 'Cọc báo giá Q-2026-001',
    });

    expect(payload.startsWith('000201010212')).toBe(true);
    expect(payload).toContain('A000000727');
    expect(payload).toContain('970436');
    expect(payload).toContain('0123456789');
    expect(payload).toContain('QRIBFTTA');
    expect(payload).toContain('5303704');
    expect(payload).toContain('5406550000');
    expect(payload).toContain('5802VN');
    expect(payload).toContain('Coc bao gia Q-2026-001');

    // Verify trailing CRC matches payload[:-4]
    const body = payload.slice(0, -4);
    const crc = payload.slice(-4);
    expect(body.endsWith('6304')).toBe(true);
    expect(computeEmvCrc16(body)).toBe(crc);
  });

  it('sanitizes Vietnamese diacritics cleanly', () => {
    expect(sanitizeVietQrText('Đặt cọc đơn hàng #123!')).toBe('Dat coc don hang 123');
  });

  it('validates bank config & renders an offline PNG data URL', async () => {
    expect(isVietQrConfigured('970436', '0123456789')).toBe(true);
    expect(isVietQrConfigured('9704', '0123456789')).toBe(false);
    expect(isVietQrConfigured('970436', '12')).toBe(false);

    const dataUrl = await generateVietQrDataUrl({
      bankBin: '970422',
      accountNumber: '9988776655',
      amount: 1000000,
      purpose: 'COC Q01',
    });
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);
  });
});

describe('summaryCalculations (Package 1 Commercial Logic)', () => {
  it('zeros material cost cleanly in customer-supplied material mode', () => {
    const res = computeQuoteSummary({
      files: sampleFiles,
      materialCostsByType: sampleMaterials,
      defaultMaterialMarkup: 20,
      summaryMaterialMarkup: 10,
      shipping: 50000,
      taxRate: 8,
      customerSuppliedMaterial: true,
      discountMode: 'none',
      discountValue: 0,
      depositPercent: 50,
    });

    expect(res.customerSuppliedMaterial).toBe(true);
    expect(res.totalMaterialCost).toBe(0);
    expect(res.materialCostsByType[0].totalCost).toBe(0);
    expect(res.subtotal).toBe(400000); // 350k fab + 50k shipping
    expect(res.taxRate).toBe(8);
    expect(res.tax).toBe(32000);
    expect(res.total).toBe(432000);
    expect(res.depositAmount).toBe(216000);
  });

  it('hits exact target_total when closing a rounded deal under 8% VAT', () => {
    const res = computeQuoteSummary({
      files: sampleFiles,
      materialCostsByType: sampleMaterials,
      defaultMaterialMarkup: 20,
      summaryMaterialMarkup: 0,
      shipping: 0,
      taxRate: 8,
      customerSuppliedMaterial: false,
      discountMode: 'target_total',
      discountValue: 1000000, // Natural total = 950,000 * 1.08 = 1,026,000
      depositPercent: 30,
    });

    expect(res.total).toBe(1000000);
    expect(Math.round(res.subtotal + res.tax)).toBe(1000000);
    expect(res.discountAmount).toBeGreaterThan(20000);
    expect(res.roundingAdjustment).toBe(0);
    expect(res.depositAmount).toBe(300000);
  });

  it('supports rounding UP above natural total cleanly', () => {
    const res = computeQuoteSummary({
      files: sampleFiles,
      materialCostsByType: sampleMaterials,
      defaultMaterialMarkup: 20,
      summaryMaterialMarkup: 0,
      shipping: 0,
      taxRate: 0,
      customerSuppliedMaterial: false,
      discountMode: 'target_total',
      discountValue: 1000000, // Natural = 950,000 -> +50,000 rounding
      depositPercent: 0,
    });

    expect(res.total).toBe(1000000);
    expect(res.roundingAdjustment).toBe(50000);
    expect(res.discountAmount).toBe(0);
  });

  it('rounds amounts to step boundaries cleanly', () => {
    expect(roundTotalToStep(1247830, 50000, 'nearest')).toBe(1250000);
    expect(roundTotalToStep(1247830, 100000, 'down')).toBe(1200000);
  });

  it('formats crisp Zalo quote summary text with bank info and customer-supplied notice', () => {
    const summary = computeQuoteSummary({
      files: sampleFiles,
      materialCostsByType: sampleMaterials,
      defaultMaterialMarkup: 20,
      summaryMaterialMarkup: 0,
      shipping: 0,
      taxRate: 0,
      customerSuppliedMaterial: true,
      discountMode: 'percent',
      discountValue: 10,
      depositPercent: 50,
    });

    const msg = formatZaloQuoteText({
      companyName: 'Xưởng Laser Tân Tiến',
      companyPhone: '0909123456',
      quoteNumber: 'Q-2026-088',
      clientName: 'Anh Minh',
      files: sampleFiles,
      summary,
      showFabInQuote: true,
      validityDays: 7,
      bankInfo: {
        bankName: 'Vietcombank',
        accountNo: '0123456789',
        accountName: 'NGUYEN VAN A',
      },
      formatAmount: (n) => `${Math.round(n).toLocaleString('en-US')} ₫`,
    });

    expect(msg).toContain('Q-2026-088');
    expect(msg).toContain('Khách hàng tự cấp vật tư');
    expect(msg).toContain('BanMa_200x300.dxf');
    expect(msg).toContain('Chiết khấu (10%)');
    expect(msg).toContain('Không xuất hóa đơn (0%)');
    expect(msg).toContain('TỔNG CỘNG: 315,000 ₫');
    expect(msg).toContain('Đặt cọc (50%): 157,500 ₫');
    expect(msg).toContain('Vietcombank - STK: 0123456789');
  });
});
