'use client';

import { useState } from 'react';
import { useQuoteStore } from '@/stores/quoteStore';

interface ReferralInputProps {
  disabled?: boolean;
}

export function ReferralInput({ disabled = false }: ReferralInputProps) {
  const [code, setCode] = useState('');
  const [isValidating, setIsValidating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const {
    referralCode,
    referralDiscount,
    validateReferralCode,
    workshopSettings
  } = useQuoteStore();

  const handleValidate = async () => {
    if (!code.trim()) {
      setError('Vui lòng nhập mã giới thiệu');
      return;
    }

    if (!workshopSettings?.id) {
      setError('Không tìm thấy thông tin xưởng');
      return;
    }

    setIsValidating(true);
    setError(null);

    try {
      const response = await fetch('/api/referral/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: code.toUpperCase(),
          workshopId: workshopSettings.id,
        }),
      });

      const data = await response.json();

      if (data.valid) {
        validateReferralCode(code.toUpperCase(), data.discountPercentage);
        setError(null);
      } else {
        setError(data.message || 'Mã giới thiệu không hợp lệ');
        validateReferralCode('', 0); // Reset
      }
    } catch (err) {
      console.error('Error validating referral:', err);
      setError('Không thể xác minh mã giới thiệu. Vui lòng thử lại');
    } finally {
      setIsValidating(false);
    }
  };

  const handleClear = () => {
    setCode('');
    setError(null);
    validateReferralCode('', 0);
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !disabled && !isValidating) {
      handleValidate();
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <label htmlFor="referral-code" className="text-sm font-medium text-gray-900">
          Mã giới thiệu (tùy chọn)
        </label>
        {referralCode && referralDiscount > 0 && (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800">
            ✓ -{referralDiscount}%
          </span>
        )}
      </div>

      <div className="flex gap-2">
        <input
          id="referral-code"
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          onKeyPress={handleKeyPress}
          disabled={disabled || isValidating || !!referralCode}
          placeholder="Nhập mã giới thiệu"
          className="flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:bg-gray-100 uppercase"
          maxLength={20}
        />

        {!referralCode ? (
          <button
            onClick={handleValidate}
            disabled={disabled || isValidating || !code.trim()}
            className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors font-medium"
          >
            {isValidating ? 'Đang kiểm tra...' : 'Áp dụng'}
          </button>
        ) : (
          <button
            onClick={handleClear}
            disabled={disabled}
            className="px-6 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 disabled:opacity-50 transition-colors font-medium"
          >
            Hủy
          </button>
        )}
      </div>

      {/* Error message */}
      {error && (
        <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg">
          <svg className="h-5 w-5 text-red-400 flex-shrink-0 mt-0.5" fill="currentColor" viewBox="0 0 20 20">
            <path
              fillRule="evenodd"
              d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
              clipRule="evenodd"
            />
          </svg>
          <p className="text-sm text-red-800">{error}</p>
        </div>
      )}

      {/* Success message */}
      {referralCode && referralDiscount > 0 && (
        <div className="flex items-start gap-2 p-3 bg-green-50 border border-green-200 rounded-lg">
          <svg className="h-5 w-5 text-green-400 flex-shrink-0 mt-0.5" fill="currentColor" viewBox="0 0 20 20">
            <path
              fillRule="evenodd"
              d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
              clipRule="evenodd"
            />
          </svg>
          <div className="text-sm">
            <p className="font-medium text-green-900">Mã giới thiệu đã được áp dụng!</p>
            <p className="text-green-700 mt-1">
              Bạn sẽ được giảm giá <span className="font-semibold">{referralDiscount}%</span> trên tổng đơn hàng
            </p>
          </div>
        </div>
      )}

      {/* Helper text */}
      {!referralCode && !error && (
        <p className="text-xs text-gray-500">
          Nhập mã giới thiệu từ bạn bè để nhận ưu đãi đặc biệt
        </p>
      )}
    </div>
  );
}
