'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useQuoteStore } from '@/stores/quoteStore';

export default function ConfirmationPage() {
  const router = useRouter();
  const {
    orderNumber,
    customerName,
    customerPhone,
    workshopSettings,
    quoteSummary,
    reset
  } = useQuoteStore();

  useEffect(() => {
    // Redirect if no order
    if (!orderNumber) {
      router.push('/quote');
    }
  }, [orderNumber, router]);

  const handleNewQuote = () => {
    reset();
    router.push('/quote');
  };

  if (!orderNumber || !workshopSettings || !quoteSummary) {
    return null;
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
              <h1 className="text-2xl font-bold text-gray-900">{workshopSettings.name}</h1>
              <p className="text-sm text-gray-600 mt-1">Báo giá gia công laser</p>
            </div>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="bg-white rounded-lg shadow-lg p-8">
          {/* Success Icon */}
          <div className="text-center mb-6">
            <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-green-100 mb-4">
              <svg
                className="w-12 h-12 text-green-600"
                fill="currentColor"
                viewBox="0 0 20 20"
              >
                <path
                  fillRule="evenodd"
                  d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                  clipRule="evenodd"
                />
              </svg>
            </div>
            <h2 className="text-3xl font-bold text-gray-900 mb-2">
              Đơn hàng đã được gửi!
            </h2>
            <p className="text-gray-600">
              Cảm ơn bạn đã sử dụng dịch vụ của chúng tôi
            </p>
          </div>

          {/* Order Details */}
          <div className="border-t border-b border-gray-200 py-6 my-6 space-y-3">
            <div className="flex justify-between">
              <span className="text-gray-600">Mã đơn hàng:</span>
              <span className="font-semibold text-gray-900">{orderNumber}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Khách hàng:</span>
              <span className="font-medium text-gray-900">{customerName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Số điện thoại:</span>
              <span className="font-medium text-gray-900">{customerPhone}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Tổng giá trị:</span>
              <span className="font-bold text-blue-600 text-lg">
                {formatCurrency(quoteSummary.total)}
              </span>
            </div>
          </div>

          {/* Next Steps */}
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-6">
            <h3 className="font-semibold text-blue-900 mb-3">Các bước tiếp theo:</h3>
            <ol className="space-y-2 text-sm text-blue-800">
              <li className="flex items-start gap-2">
                <span className="font-semibold min-w-[20px]">1.</span>
                <span>Xưởng sẽ liên hệ với bạn trong vòng <strong>24 giờ</strong> để xác nhận đơn hàng</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-semibold min-w-[20px]">2.</span>
                <span>Sau khi xác nhận, đơn hàng sẽ được sản xuất trong <strong>3-5 ngày làm việc</strong></span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-semibold min-w-[20px]">3.</span>
                <span>Bạn sẽ nhận được thông báo khi đơn hàng hoàn thành và sẵn sàng giao</span>
              </li>
            </ol>
          </div>

          {/* Contact Info */}
          <div className="bg-gray-50 rounded-lg p-4 mb-6">
            <h3 className="font-semibold text-gray-900 mb-2">Cần hỗ trợ?</h3>
            <p className="text-sm text-gray-600">
              Nếu có bất kỳ thắc mắc nào về đơn hàng, vui lòng liên hệ:
            </p>
            <div className="mt-3 space-y-1 text-sm">
              <p className="text-gray-700">
                <strong>Xưởng:</strong> {workshopSettings.name}
              </p>
              {/* Add workshop contact info if available */}
            </div>
          </div>

          {/* Actions */}
          <div className="space-y-3">
            <button
              onClick={handleNewQuote}
              className="w-full px-6 py-3 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 transition-colors"
            >
              Tạo báo giá mới
            </button>
            <button
              onClick={() => window.print()}
              className="w-full px-6 py-3 bg-gray-200 text-gray-700 font-medium rounded-lg hover:bg-gray-300 transition-colors"
            >
              In xác nhận đơn hàng
            </button>
          </div>

          {/* Email Notification Notice */}
          <div className="mt-6 text-center">
            <p className="text-xs text-gray-500">
              Thông tin chi tiết đơn hàng đã được gửi qua số điện thoại của bạn
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
