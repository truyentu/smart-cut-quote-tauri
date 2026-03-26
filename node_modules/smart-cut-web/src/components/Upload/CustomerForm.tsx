'use client';

import { useState } from 'react';
import { customerInfoSchema, isValidPhone, type CustomerInfo } from '@/lib/utils';

interface CustomerFormProps {
  onSubmit: (data: CustomerFormData) => void;
  onValidateReferral?: (code: string) => Promise<{
    valid: boolean;
    discountPercentage?: number;
    message?: string;
  }>;
  disabled?: boolean;
}

export interface CustomerFormData {
  name: string;
  phone: string;
  notes?: string;
  referralCode?: string;
}

export function CustomerForm({
  onSubmit,
  onValidateReferral,
  disabled = false,
}: CustomerFormProps) {
  const [formData, setFormData] = useState<CustomerFormData>({
    name: '',
    phone: '',
    notes: '',
    referralCode: '',
  });

  const [errors, setErrors] = useState<Partial<Record<keyof CustomerFormData, string>>>({});
  const [referralStatus, setReferralStatus] = useState<{
    checking: boolean;
    valid: boolean | null;
    message: string | null;
    discountPercentage?: number;
  }>({
    checking: false,
    valid: null,
    message: null,
  });

  const validateForm = (): boolean => {
    try {
      customerInfoSchema.parse({
        name: formData.name,
        phone: formData.phone,
        notes: formData.notes,
      });
      setErrors({});
      return true;
    } catch (error: any) {
      const fieldErrors: Partial<Record<keyof CustomerFormData, string>> = {};
      error.errors?.forEach((err: any) => {
        const field = err.path[0] as keyof CustomerFormData;
        fieldErrors[field] = err.message;
      });
      setErrors(fieldErrors);
      return false;
    }
  };

  const handleReferralCheck = async () => {
    const code = formData.referralCode?.trim().toUpperCase();
    if (!code || !onValidateReferral) return;

    setReferralStatus({ checking: true, valid: null, message: null });

    try {
      const result = await onValidateReferral(code);
      setReferralStatus({
        checking: false,
        valid: result.valid,
        message: result.message || null,
        discountPercentage: result.discountPercentage,
      });

      if (!result.valid) {
        setErrors((prev) => ({
          ...prev,
          referralCode: result.message || 'Mã giới thiệu không hợp lệ',
        }));
      } else {
        setErrors((prev) => {
          const { referralCode, ...rest } = prev;
          return rest;
        });
      }
    } catch (error) {
      setReferralStatus({
        checking: false,
        valid: false,
        message: 'Không thể kiểm tra mã giới thiệu',
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    // If referral code is provided but not validated, require validation
    if (formData.referralCode && referralStatus.valid !== true) {
      setErrors((prev) => ({
        ...prev,
        referralCode: 'Vui lòng kiểm tra mã giới thiệu trước khi gửi',
      }));
      return;
    }

    onSubmit(formData);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Name field */}
      <div>
        <label htmlFor="name" className="block text-sm font-medium text-gray-700 mb-2">
          Họ và tên <span className="text-red-500">*</span>
        </label>
        <input
          id="name"
          type="text"
          value={formData.name}
          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
          disabled={disabled}
          className={`
            w-full px-4 py-3 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500
            ${errors.name ? 'border-red-500' : 'border-gray-300'}
            ${disabled ? 'opacity-50 cursor-not-allowed' : ''}
          `}
          placeholder="Nguyễn Văn A"
        />
        {errors.name && (
          <p className="mt-1 text-xs text-red-600">{errors.name}</p>
        )}
      </div>

      {/* Phone field */}
      <div>
        <label htmlFor="phone" className="block text-sm font-medium text-gray-700 mb-2">
          Số điện thoại <span className="text-red-500">*</span>
        </label>
        <input
          id="phone"
          type="tel"
          value={formData.phone}
          onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
          disabled={disabled}
          className={`
            w-full px-4 py-3 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500
            ${errors.phone ? 'border-red-500' : 'border-gray-300'}
            ${disabled ? 'opacity-50 cursor-not-allowed' : ''}
          `}
          placeholder="0912345678"
        />
        {errors.phone && (
          <p className="mt-1 text-xs text-red-600">{errors.phone}</p>
        )}
      </div>

      {/* Referral code field */}
      <div>
        <label htmlFor="referralCode" className="block text-sm font-medium text-gray-700 mb-2">
          Mã giới thiệu (nếu có)
        </label>
        <div className="flex gap-2">
          <input
            id="referralCode"
            type="text"
            value={formData.referralCode}
            onChange={(e) => {
              setFormData({ ...formData, referralCode: e.target.value.toUpperCase() });
              setReferralStatus({ checking: false, valid: null, message: null });
            }}
            disabled={disabled || referralStatus.checking}
            className={`
              flex-1 px-4 py-3 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 uppercase
              ${errors.referralCode ? 'border-red-500' : 'border-gray-300'}
              ${disabled ? 'opacity-50 cursor-not-allowed' : ''}
            `}
            placeholder="ABCD-1234"
          />
          {onValidateReferral && formData.referralCode && (
            <button
              type="button"
              onClick={handleReferralCheck}
              disabled={disabled || referralStatus.checking}
              className="px-4 py-3 bg-blue-500 text-white rounded-lg hover:bg-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {referralStatus.checking ? 'Đang kiểm tra...' : 'Kiểm tra'}
            </button>
          )}
        </div>

        {/* Referral validation feedback */}
        {referralStatus.valid === true && (
          <div className="mt-2 p-3 bg-green-50 border border-green-200 rounded-lg">
            <p className="text-sm text-green-800">
              {referralStatus.message || `Mã hợp lệ! Giảm ${referralStatus.discountPercentage}%`}
            </p>
          </div>
        )}
        {referralStatus.valid === false && (
          <p className="mt-1 text-xs text-red-600">{referralStatus.message}</p>
        )}
        {errors.referralCode && !referralStatus.message && (
          <p className="mt-1 text-xs text-red-600">{errors.referralCode}</p>
        )}
      </div>

      {/* Notes field */}
      <div>
        <label htmlFor="notes" className="block text-sm font-medium text-gray-700 mb-2">
          Ghi chú (tùy chọn)
        </label>
        <textarea
          id="notes"
          value={formData.notes}
          onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
          disabled={disabled}
          rows={4}
          maxLength={500}
          className={`
            w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none
            ${disabled ? 'opacity-50 cursor-not-allowed' : ''}
          `}
          placeholder="Yêu cầu đặc biệt, thời gian giao hàng mong muốn..."
        />
        <div className="mt-1 text-right">
          <span className="text-xs text-gray-500">
            {formData.notes?.length || 0}/500
          </span>
        </div>
      </div>

      {/* Submit button */}
      <button
        type="submit"
        disabled={disabled}
        className="w-full px-6 py-4 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
      >
        Gửi đơn báo giá
      </button>
    </form>
  );
}
