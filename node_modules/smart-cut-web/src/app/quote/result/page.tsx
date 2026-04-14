'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuoteStore } from '@/stores/quoteStore';
import type { QuoteSummary } from '@/lib/pricing/types';
import { generateQuotePDF } from '@/lib/pdf/generateQuotePdf';
import './styles.css';

// Mock data generator for testing
function generateMockQuoteSummary(
  files: any[],
  selectedMaterial: any,
  pricingSettings: any,
  referralDiscount: number
): QuoteSummary {
  // Calculate mock costs for each file
  const parts = files.map((file) => {
    // Mock metadata (in real app, from WASM nesting)
    const area = 50000; // 50,000 mm² ≈ 0.05 m²
    const cutLength = 500; // 500mm
    const pierceCount = 4;

    // Material cost calculation
    const areaM2 = area / 1_000_000;
    const volumeM3 = areaM2 * (selectedMaterial.thickness / 1000);
    const weightKg = volumeM3 * selectedMaterial.density;
    const materialCost = weightKg * selectedMaterial.pricePerKg * file.quantity;

    // Cutting cost
    const cutLengthM = (cutLength * file.quantity) / 1000;
    const cuttingTime = cutLengthM / (selectedMaterial.cuttingSpeed || 10); // minutes
    const cuttingCost = (cuttingTime / 60) * 100; // Assuming $100/hour

    // Piercing cost
    const piercingCost = pierceCount * (selectedMaterial.pierceCost || 0.5) * file.quantity;

    // Operations cost (mock)
    const operationsCost = 5 * file.quantity;

    // Subtotal
    const subtotal = materialCost + cuttingCost + piercingCost + operationsCost;

    // Markup
    const markup = subtotal * (pricingSettings.webMarkupPercentage / 100);

    // Unit cost
    const unitCost = (subtotal + markup) / file.quantity;
    const totalCost = subtotal + markup;

    return {
      partId: file.id,
      quantity: file.quantity,
      breakdown: {
        material: materialCost,
        cutting: cuttingCost,
        piercing: piercingCost,
        operations: operationsCost,
        smallHoleSurcharge: 0,
        subtotal,
        markup,
        unitCost,
        totalCost,
      },
    };
  });

  // Calculate totals
  const totalMaterialCost = parts.reduce((sum, p) => sum + p.breakdown.material, 0);
  const totalCuttingCost = parts.reduce((sum, p) => sum + p.breakdown.cutting, 0);
  const totalPiercingCost = parts.reduce((sum, p) => sum + p.breakdown.piercing, 0);
  const totalOperationsCost = parts.reduce((sum, p) => sum + p.breakdown.operations, 0);

  const subtotal = totalMaterialCost + totalCuttingCost + totalPiercingCost + totalOperationsCost;

  const materialMarkupAmount = totalMaterialCost * (pricingSettings.materialMarkupPercentage / 100);
  const priceMarkupAmount = parts.reduce((sum, p) => sum + p.breakdown.markup, 0);

  const subtotalAfterMarkup = subtotal + materialMarkupAmount + priceMarkupAmount;

  // Referral discount
  const referralDiscountAmount = subtotalAfterMarkup * (referralDiscount / 100);

  // Shipping
  const shipping = pricingSettings.defaultShipping || 0;

  // Tax
  const taxableAmount = subtotalAfterMarkup - referralDiscountAmount + shipping;
  const tax = taxableAmount * (pricingSettings.taxRate / 100);

  // Final total
  const total = taxableAmount + tax;

  return {
    parts,
    totalMaterialCost,
    totalCuttingCost,
    totalPiercingCost,
    totalOperationsCost,
    totalSmallHoleSurcharge: 0,
    subtotal,
    materialMarkupAmount,
    priceMarkupAmount,
    referralDiscount: referralDiscountAmount,
    subtotalAfterMarkup,
    shipping,
    tax,
    total,
  };
}

export default function QuoteResultPage() {
  const router = useRouter();
  const {
    files,
    selectedMaterial,
    workshopSettings,
    quoteSummary,
    setQuoteSummary,
    referralDiscount,
    nestingResult,
  } = useQuoteStore();

  const [mockSummary, setMockSummary] = useState<QuoteSummary | null>(null);

  useEffect(() => {
    // Validate required data
    if (!files.length || !selectedMaterial || !workshopSettings) {
      router.push('/quote');
      return;
    }

    // Generate mock quote summary if not already exists
    if (!quoteSummary) {
      const mock = generateMockQuoteSummary(
        files,
        selectedMaterial,
        workshopSettings.pricing,
        referralDiscount
      );
      setMockSummary(mock);
      setQuoteSummary(mock);
    } else {
      setMockSummary(quoteSummary);
    }
  }, [files, selectedMaterial, workshopSettings, quoteSummary, referralDiscount, router, setQuoteSummary]);

  if (!mockSummary || !workshopSettings) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
          <p className="mt-4 text-gray-600">Đang tải kết quả...</p>
        </div>
      </div>
    );
  }

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('vi-VN', {
      style: 'currency',
      currency: 'VND',
      minimumFractionDigits: 0,
    }).format(amount * 23000); // Mock exchange rate
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">Kết quả báo giá</h1>
              <p className="text-sm text-gray-600 mt-1">{workshopSettings.name}</p>
            </div>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="space-y-6">
          {/* Nesting Preview */}
          <div className="bg-white rounded-lg shadow-sm p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-900">Bố trí cắt tối ưu</h2>
              {nestingResult && (
                <div className="text-sm">
                  <span className="text-gray-600">Tỷ lệ sử dụng vật liệu: </span>
                  <span className="font-semibold text-green-600">
                    {nestingResult.utilization.toFixed(1)}%
                  </span>
                </div>
              )}
            </div>
            <div className="nesting-preview-container">
              {nestingResult && nestingResult.svg ? (
                <>
                  <div
                    className="nesting-svg-container"
                    dangerouslySetInnerHTML={{ __html: nestingResult.svg }}
                  />
                  {/* Debug button in dev mode */}
                  {typeof window !== 'undefined' && (
                    <button
                      onClick={() => {
                        console.log('=== SVG DEBUG ===');
                        console.log('SVG Length:', nestingResult.svg.length);
                        console.log('SVG Content:', nestingResult.svg);
                        console.log('================');
                      }}
                      className="mt-2 text-xs text-gray-500 hover:text-gray-700 underline"
                    >
                      Debug SVG ({nestingResult.svg.length} bytes)
                    </button>
                  )}
                </>
              ) : (
                <div className="flex items-center justify-center p-8">
                  <div className="text-center">
                    <svg
                      className="w-16 h-16 text-gray-400 mx-auto mb-4"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M4 5a1 1 0 011-1h4a1 1 0 011 1v7a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM14 5a1 1 0 011-1h4a1 1 0 011 1v7a1 1 0 01-1 1h-4a1 1 0 01-1-1V5zM4 16a1 1 0 011-1h4a1 1 0 011 1v3a1 1 0 01-1 1H5a1 1 0 01-1-1v-3zM14 16a1 1 0 011-1h4a1 1 0 011 1v3a1 1 0 01-1 1h-4a1 1 0 01-1-1v-3z"
                      />
                    </svg>
                    <p className="text-sm text-gray-500">
                      Không có kết quả nesting
                    </p>
                  </div>
                </div>
              )}
            </div>
            {nestingResult && (
              <div className="mt-4 grid grid-cols-3 gap-4 text-sm">
                <div className="bg-gray-50 rounded-lg p-3">
                  <span className="text-gray-600">Chiều rộng tấm:</span>
                  <div className="font-semibold text-gray-900">
                    {nestingResult.stripWidth?.toFixed(0) || "N/A"} mm
                  </div>
                </div>
                <div className="bg-gray-50 rounded-lg p-3">
                  <span className="text-gray-600">Chiều cao tấm:</span>
                  <div className="font-semibold text-gray-900">
                    {nestingResult.stripHeight?.toFixed(0) || "N/A"} mm
                  </div>
                </div>
                <div className="bg-gray-50 rounded-lg p-3">
                  <span className="text-gray-600">Số chi tiết:</span>
                  <div className="font-semibold text-gray-900">
                    {nestingResult.placements?.length || 0}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Parts List */}
          <div className="bg-white rounded-lg shadow-sm p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Chi tiết sản phẩm</h2>
            <div className="space-y-3">
              {mockSummary.parts.map((part, index) => {
                const file = files.find((f) => f.id === part.partId);
                if (!file) return null;

                return (
                  <div key={part.partId} className="border border-gray-200 rounded-lg p-4">
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <h3 className="font-medium text-gray-900">{file.name}</h3>
                        <div className="mt-2 grid grid-cols-2 gap-4 text-sm">
                          <div>
                            <span className="text-gray-600">Số lượng:</span>{' '}
                            <span className="font-medium text-gray-900">{part.quantity}</span>
                          </div>
                          <div>
                            <span className="text-gray-600">Vật liệu:</span>{' '}
                            <span className="font-medium text-gray-900">{selectedMaterial?.name}</span>
                          </div>
                          <div>
                            <span className="text-gray-600">Giá đơn vị:</span>{' '}
                            <span className="font-medium text-gray-900">
                              {formatCurrency(part.breakdown.unitCost)}
                            </span>
                          </div>
                          <div>
                            <span className="text-gray-600">Tổng:</span>{' '}
                            <span className="font-semibold text-blue-600">
                              {formatCurrency(part.breakdown.totalCost)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Cost Breakdown */}
          <div className="bg-white rounded-lg shadow-sm p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Chi tiết giá</h2>
            <div className="space-y-3">
              {/* Base costs */}
              <div className="flex justify-between text-sm">
                <span className="text-gray-600">Chi phí vật liệu</span>
                <span className="font-medium">{formatCurrency(mockSummary.totalMaterialCost)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-600">Chi phí cắt</span>
                <span className="font-medium">{formatCurrency(mockSummary.totalCuttingCost)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-600">Chi phí khoan</span>
                <span className="font-medium">{formatCurrency(mockSummary.totalPiercingCost)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-600">Chi phí gia công</span>
                <span className="font-medium">{formatCurrency(mockSummary.totalOperationsCost)}</span>
              </div>

              <div className="border-t pt-3">
                <div className="flex justify-between text-sm font-medium">
                  <span className="text-gray-700">Tạm tính</span>
                  <span>{formatCurrency(mockSummary.subtotal)}</span>
                </div>
              </div>

              {/* Markups */}
              {mockSummary.priceMarkupAmount > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600">
                    Phụ phí web ({workshopSettings.pricing.webMarkupPercentage}%)
                  </span>
                  <span className="font-medium">{formatCurrency(mockSummary.priceMarkupAmount)}</span>
                </div>
              )}

              {/* Referral discount */}
              {mockSummary.referralDiscount > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-green-600">Giảm giá giới thiệu (-{referralDiscount}%)</span>
                  <span className="font-medium text-green-600">
                    -{formatCurrency(mockSummary.referralDiscount)}
                  </span>
                </div>
              )}

              {/* Shipping */}
              {mockSummary.shipping > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600">Phí vận chuyển</span>
                  <span className="font-medium">{formatCurrency(mockSummary.shipping)}</span>
                </div>
              )}

              {/* Tax */}
              {mockSummary.tax > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-gray-600">Thuế VAT ({workshopSettings.pricing.taxRate}%)</span>
                  <span className="font-medium">{formatCurrency(mockSummary.tax)}</span>
                </div>
              )}

              {/* Total */}
              <div className="border-t pt-3">
                <div className="flex justify-between">
                  <span className="text-lg font-semibold text-gray-900">Tổng cộng</span>
                  <span className="text-2xl font-bold text-blue-600">
                    {formatCurrency(mockSummary.total)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="space-y-3">
            {/* Download PDF Button */}
            <button
              onClick={() => {
                generateQuotePDF({
                  workshopSettings,
                  files,
                  quoteSummary: mockSummary,
                });
              }}
              className="w-full px-6 py-3 bg-green-600 text-white font-medium rounded-lg hover:bg-green-700 transition-colors flex items-center justify-center gap-2"
            >
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                />
              </svg>
              Tải báo giá PDF
            </button>

            <div className="flex gap-4">
              <button
                onClick={() => router.push('/quote')}
                className="flex-1 px-6 py-3 bg-gray-200 text-gray-700 font-medium rounded-lg hover:bg-gray-300 transition-colors"
              >
                Quay lại chỉnh sửa
              </button>
              <button
                onClick={() => {
                  router.push('/quote/submit');
                }}
                className="flex-1 px-6 py-3 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 transition-colors"
              >
                Tiếp tục đặt hàng
              </button>
            </div>
          </div>

          {/* Info box */}
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
            <div className="flex items-start gap-3">
              <svg
                className="h-5 w-5 text-blue-600 flex-shrink-0 mt-0.5"
                fill="currentColor"
                viewBox="0 0 20 20"
              >
                <path
                  fillRule="evenodd"
                  d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
                  clipRule="evenodd"
                />
              </svg>
              <div className="text-sm text-blue-800">
                <p className="font-medium mb-1">Lưu ý:</p>
                <ul className="space-y-1 list-disc list-inside">
                  <li>Giá trên là giá ước tính, có thể thay đổi sau khi xác nhận đơn hàng</li>
                  <li>Thời gian giao hàng: 3-5 ngày làm việc</li>
                  <li>Vui lòng kiểm tra kỹ file DXF trước khi đặt hàng</li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
