'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuoteStore } from '@/stores/quoteStore';
import {
  FileUpload,
  FileList,
  MaterialSelector,
  StageIndicator,
  CustomerForm,
  ReferralInput,
  type CustomerFormData,
} from '@/components/Upload';
import { getSubdomainClient } from '@/lib/utils';
import type { Material } from '@/lib/pricing/types';

export default function QuotePage() {
  const router = useRouter();
  const {
    currentStage,
    workshopSettings,
    files,
    selectedMaterial,
    loadWorkshopSettings,
    addFiles,
    removeFile,
    setFileQuantity,
    setFileMaterial,
    validateReferralCode,
    submitOrder,
  } = useQuoteStore();

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Load workshop settings on mount
  useEffect(() => {
    const init = async () => {
      try {
        setIsLoading(true);
        const subdomain = getSubdomainClient();
        if (!subdomain) {
          setError('Không thể xác định xưởng. Vui lòng kiểm tra địa chỉ website.');
          setIsLoading(false);
          return;
        }
        await loadWorkshopSettings(subdomain);
      } catch (err) {
        console.error('Failed to load workshop settings:', err);
        setError('Không thể tải cấu hình xưởng. Vui lòng thử lại sau.');
      } finally {
        setIsLoading(false);
      }
    };

    init();
  }, [loadWorkshopSettings]);

  // Handle file upload
  const handleFilesAdded = async (newFiles: File[]) => {
    try {
      // Add to store (will read files internally)
      await addFiles(newFiles);
    } catch (err) {
      console.error('Failed to read files:', err);
      setError('Không thể đọc file. Vui lòng thử lại.');
    }
  };

  // Handle material selection for a file
  const handleMaterialSelect = (material: Material) => {
    // Apply to all files for now (can be per-file later)
    files.forEach((file) => {
      setFileMaterial(file.id, material);
    });
  };

  // Handle referral code validation
  const handleReferralValidation = async (code: string) => {
    if (!workshopSettings) {
      return { valid: false, message: 'Chưa tải được cấu hình xưởng' };
    }

    // Validate referral code (mock validation for now)
    const isValid = code.length >= 6;
    const discount = isValid ? workshopSettings.referral.discountPercentage : 0;

    if (isValid) {
      validateReferralCode(code, discount);
    }

    return {
      valid: isValid,
      discountPercentage: discount,
      message: isValid ? 'Mã giới thiệu hợp lệ' : 'Mã giới thiệu không hợp lệ'
    };
  };

  // Handle customer form submission
  const handleSubmitOrder = async (customerData: CustomerFormData) => {
    try {
      await submitOrder();
      // Success handling is done in the store
    } catch (error) {
      console.error('Failed to submit order:', error);
      setError('Không thể gửi đơn hàng. Vui lòng thử lại.');
    }
  };

  // Loading state
  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
          <p className="mt-4 text-gray-600">Đang tải...</p>
        </div>
      </div>
    );
  }

  // Error state
  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="max-w-md p-6 bg-white rounded-lg shadow-lg">
          <div className="flex items-start gap-3">
            <svg
              className="h-6 w-6 text-red-500 flex-shrink-0 mt-0.5"
              fill="currentColor"
              viewBox="0 0 20 20"
            >
              <path
                fillRule="evenodd"
                d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                clipRule="evenodd"
              />
            </svg>
            <div>
              <h3 className="text-lg font-semibold text-gray-900">Có lỗi xảy ra</h3>
              <p className="mt-2 text-sm text-gray-600">{error}</p>
              <button
                onClick={() => window.location.reload()}
                className="mt-4 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
              >
                Thử lại
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // No workshop settings
  if (!workshopSettings) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="max-w-md p-6 bg-white rounded-lg shadow-lg text-center">
          <h3 className="text-lg font-semibold text-gray-900">
            Không tìm thấy xưởng
          </h3>
          <p className="mt-2 text-sm text-gray-600">
            Vui lòng kiểm tra lại địa chỉ website hoặc liên hệ với xưởng.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="flex items-center justify-between">
            <div>
              {workshopSettings.logoUrl && (
                <img
                  src={workshopSettings.logoUrl}
                  alt={workshopSettings.name}
                  className="h-12 w-auto"
                />
              )}
              <h1 className="text-2xl font-bold text-gray-900">
                {workshopSettings.name}
              </h1>
              <p className="text-sm text-gray-600 mt-1">
                Báo giá gia công laser tự động
              </p>
            </div>
          </div>
        </div>
      </header>

      {/* Stage indicator */}
      <div className="bg-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <StageIndicator currentStage={currentStage} />
        </div>
      </div>

      {/* Main content */}
      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Upload stage */}
        {currentStage === 'upload' && (
          <div className="space-y-6">
            <div className="bg-white rounded-lg shadow-sm p-6">
              <h2 className="text-xl font-semibold text-gray-900 mb-6">
                Tải lên file DXF
              </h2>
              <FileUpload onFilesAdded={handleFilesAdded} />
            </div>

            {files.length > 0 && (
              <>
                <div className="bg-white rounded-lg shadow-sm p-6">
                  <FileList
                    files={files}
                    onRemove={removeFile}
                    onQuantityChange={setFileQuantity}
                  />
                </div>

                {/* Material selector - show after files uploaded */}
                {workshopSettings?.materials && (
                  <div className="bg-white rounded-lg shadow-sm p-6">
                    <h2 className="text-xl font-semibold text-gray-900 mb-6">
                      Chọn vật liệu
                    </h2>
                    <MaterialSelector
                      materials={workshopSettings.materials}
                      selectedMaterialId={selectedMaterial?.id}
                      onSelect={handleMaterialSelect}
                    />
                  </div>
                )}

                {/* Referral input - show after material selected */}
                {selectedMaterial && (
                  <div className="bg-white rounded-lg shadow-sm p-6">
                    <ReferralInput />
                  </div>
                )}

                {/* Continue button - show after material selected */}
                {selectedMaterial && (
                  <div className="flex justify-end">
                    <button
                      onClick={() => {
                        // Navigate to processing page using Next.js router
                        router.push('/quote/processing');
                      }}
                      className="px-6 py-3 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-colors"
                    >
                      Tiếp tục
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Configure stage */}
        {currentStage === 'configure' && workshopSettings.materials && (
          <div className="space-y-6">
            <div className="bg-white rounded-lg shadow-sm p-6">
              <h2 className="text-xl font-semibold text-gray-900 mb-6">
                Chọn vật liệu
              </h2>
              <MaterialSelector
                materials={workshopSettings.materials}
                selectedMaterialId={selectedMaterial?.id}
                onSelect={handleMaterialSelect}
              />
            </div>

            <div className="bg-white rounded-lg shadow-sm p-6">
              <FileList
                files={files}
                onRemove={removeFile}
                onQuantityChange={setFileQuantity}
              />
            </div>

            <div className="bg-white rounded-lg shadow-sm p-6">
              <ReferralInput />
            </div>

            <div className="flex justify-end">
              <button
                onClick={() => {
                  // Navigate to processing page
                  router.push('/quote/processing');
                }}
                disabled={!selectedMaterial}
                className="px-6 py-3 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                Tiếp tục
              </button>
            </div>
          </div>
        )}

        {/* Submit stage */}
        {currentStage === 'submit' && (
          <div className="bg-white rounded-lg shadow-sm p-6">
            <h2 className="text-xl font-semibold text-gray-900 mb-6">
              Thông tin liên hệ
            </h2>
            <CustomerForm
              onSubmit={handleSubmitOrder}
              onValidateReferral={handleReferralValidation}
            />
          </div>
        )}

        {/* Confirmation stage */}
        {currentStage === 'confirmation' && (
          <div className="bg-white rounded-lg shadow-sm p-8 text-center">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-green-100 mb-4">
              <svg
                className="w-8 h-8 text-green-600"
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
            <h2 className="text-2xl font-bold text-gray-900 mb-2">
              Đơn hàng đã được gửi!
            </h2>
            <p className="text-gray-600 mb-6">
              Xưởng sẽ liên hệ với bạn sớm nhất có thể.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="px-6 py-3 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 transition-colors"
            >
              Tạo báo giá mới
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
