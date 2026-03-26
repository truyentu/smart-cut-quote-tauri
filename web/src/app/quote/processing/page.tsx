'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuoteStore } from '@/stores/quoteStore';
import { initWasm, runNesting } from '@/lib/wasm/nestingEngine';

interface ProcessingStep {
  label: string;
  progress: number;
  duration: number; // ms to complete this step
}

const PROCESSING_STEPS: ProcessingStep[] = [
  { label: 'Đang phân tích DXF...', progress: 30, duration: 2000 },
  { label: 'Đang tối ưu bố trí...', progress: 60, duration: 3000 },
  { label: 'Đang tính giá...', progress: 90, duration: 2000 },
  { label: 'Hoàn tất!', progress: 100, duration: 1000 },
];

const MAX_TIMEOUT = 30000; // 30 seconds max

export default function ProcessingPage() {
  const router = useRouter();
  const { files, selectedMaterial, workshopSettings, setNestingResult } = useQuoteStore();

  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Validate required data
    if (!files.length || !selectedMaterial || !workshopSettings) {
      router.push('/quote');
      return;
    }

    // Overall timeout handler
    const timeoutId = setTimeout(() => {
      setError('Quá trình xử lý mất quá nhiều thời gian. Vui lòng thử lại.');
    }, MAX_TIMEOUT);

    // Run WASM processing
    async function runWasmProcessing() {
      try {
        // Step 1: Initialize WASM
        setCurrentStepIndex(0);
        setProgress(30);
        await initWasm();
        console.log('✅ WASM initialized');

        // Step 2: Run nesting optimization
        setCurrentStepIndex(1);
        setProgress(60);

        const result = await runNesting(
          files.map(f => ({
            id: f.id,
            name: f.name,
            content: f.content,
            quantity: f.quantity,
          })),
          {
            stripWidth: 3000, // Default strip width (will be optimized)
            stripHeight: 1500, // Default 1500mm strip height
            spacing: 1.0, // 1mm spacing between parts
            timeLimitSecs: 60, // 1 minute for web
            useEarlyTermination: true,
            mode: 'quick', // Web always uses quick mode for fast response
          }
        );

        console.log('✅ Nesting completed:', result);
        console.log('📊 SVG length:', result.svg?.length || 0);
        console.log('📊 Utilization:', result.utilization, '%');
        console.log('📊 Strip:', result.stripWidth, 'x', result.stripHeight, 'mm');

        // Step 3: Save result to store
        setCurrentStepIndex(2);
        setProgress(90);

        setNestingResult({
          svg: result.svg,
          utilization: result.utilization,
          stripWidth: result.stripWidth,
          stripHeight: result.stripHeight,
          placements: result.placements,
          multiBinResult: result.multiBinResult,
        });

        console.log('✅ Nesting result saved to store');

        // Step 4: Complete
        setCurrentStepIndex(3);
        setProgress(100);

        // Navigate to result page
        setTimeout(() => {
          clearTimeout(timeoutId);
          router.push('/quote/result');
        }, 500);

      } catch (err) {
        console.error('❌ Processing failed:', err);
        setError(`Xử lý thất bại: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    runWasmProcessing();

    return () => {
      clearTimeout(timeoutId);
    };
  }, [files, selectedMaterial, workshopSettings, router, setNestingResult]);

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
                onClick={() => router.push('/quote')}
                className="mt-4 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
              >
                Quay lại
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const currentStep = PROCESSING_STEPS[currentStepIndex];

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <div className="max-w-2xl w-full mx-4">
        {/* Processing Card */}
        <div className="bg-white rounded-lg shadow-lg p-8">
          {/* Header */}
          <div className="text-center mb-8">
            <h1 className="text-2xl font-bold text-gray-900 mb-2">
              Đang xử lý báo giá
            </h1>
            <p className="text-sm text-gray-600">
              Vui lòng đợi trong giây lát...
            </p>
          </div>

          {/* Animated Spinner */}
          <div className="flex justify-center mb-8">
            <div className="relative w-24 h-24">
              {/* Outer rotating circle */}
              <div className="absolute inset-0 border-4 border-blue-200 rounded-full animate-spin border-t-blue-600"></div>
              {/* Inner pulsing circle */}
              <div className="absolute inset-3 bg-blue-50 rounded-full flex items-center justify-center">
                <svg
                  className="w-10 h-10 text-blue-600 animate-pulse"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                  />
                </svg>
              </div>
            </div>
          </div>

          {/* Progress Bar */}
          <div className="mb-6">
            <div className="flex justify-between items-center mb-2">
              <span className="text-sm font-medium text-gray-700">
                {currentStep.label}
              </span>
              <span className="text-sm font-semibold text-blue-600">
                {progress}%
              </span>
            </div>
            <div className="w-full bg-gray-200 rounded-full h-3 overflow-hidden">
              <div
                className="bg-gradient-to-r from-blue-500 to-blue-600 h-3 rounded-full transition-all duration-500 ease-out"
                style={{ width: `${progress}%` }}
              >
                {/* Animated shine effect */}
                <div className="h-full w-full bg-gradient-to-r from-transparent via-white to-transparent opacity-30 animate-shimmer"></div>
              </div>
            </div>
          </div>

          {/* Step List */}
          <div className="space-y-3">
            {PROCESSING_STEPS.map((step, index) => {
              const isCompleted = index < currentStepIndex;
              const isCurrent = index === currentStepIndex;

              return (
                <div
                  key={index}
                  className={`flex items-center gap-3 p-3 rounded-lg transition-colors ${
                    isCurrent ? 'bg-blue-50 border border-blue-200' : 'bg-gray-50'
                  }`}
                >
                  {/* Step icon */}
                  <div className="flex-shrink-0">
                    {isCompleted ? (
                      <div className="w-6 h-6 rounded-full bg-green-500 flex items-center justify-center">
                        <svg
                          className="w-4 h-4 text-white"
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
                    ) : isCurrent ? (
                      <div className="w-6 h-6 rounded-full border-2 border-blue-600 flex items-center justify-center">
                        <div className="w-2 h-2 rounded-full bg-blue-600 animate-ping"></div>
                      </div>
                    ) : (
                      <div className="w-6 h-6 rounded-full border-2 border-gray-300 bg-white"></div>
                    )}
                  </div>

                  {/* Step label */}
                  <span
                    className={`text-sm font-medium ${
                      isCompleted
                        ? 'text-green-700'
                        : isCurrent
                        ? 'text-blue-700'
                        : 'text-gray-500'
                    }`}
                  >
                    {step.label}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Processing Info */}
          <div className="mt-6 pt-6 border-t border-gray-200">
            <div className="flex items-start gap-2 text-sm text-gray-600">
              <svg
                className="h-5 w-5 text-blue-500 flex-shrink-0 mt-0.5"
                fill="currentColor"
                viewBox="0 0 20 20"
              >
                <path
                  fillRule="evenodd"
                  d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z"
                  clipRule="evenodd"
                />
              </svg>
              <p>
                Hệ thống đang phân tích <strong>{files.length}</strong> file DXF và tối ưu hóa
                bố trí cắt để cho bạn mức giá tốt nhất.
              </p>
            </div>
          </div>
        </div>

        {/* Workshop Info */}
        {workshopSettings && (
          <div className="mt-4 text-center text-sm text-gray-600">
            <p>
              {workshopSettings.name} • {selectedMaterial?.name}
            </p>
          </div>
        )}
      </div>

      {/* Add shimmer animation CSS */}
      <style jsx>{`
        @keyframes shimmer {
          0% {
            transform: translateX(-100%);
          }
          100% {
            transform: translateX(100%);
          }
        }
        .animate-shimmer {
          animation: shimmer 2s infinite;
        }
      `}</style>
    </div>
  );
}
