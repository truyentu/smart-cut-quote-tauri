'use client';

export type QuoteStage = 'upload' | 'configure' | 'processing' | 'result' | 'submit' | 'confirmation';

interface Stage {
  id: QuoteStage;
  label: string;
  description: string;
}

const STAGES: Stage[] = [
  {
    id: 'upload',
    label: 'Tải file',
    description: 'Upload file DXF',
  },
  {
    id: 'configure',
    label: 'Cấu hình',
    description: 'Chọn vật liệu & số lượng',
  },
  {
    id: 'processing',
    label: 'Xử lý',
    description: 'Tính toán tối ưu',
  },
  {
    id: 'result',
    label: 'Báo giá',
    description: 'Xem kết quả',
  },
  {
    id: 'submit',
    label: 'Thông tin',
    description: 'Nhập thông tin liên hệ',
  },
  {
    id: 'confirmation',
    label: 'Hoàn tất',
    description: 'Xác nhận đơn hàng',
  },
];

interface StageIndicatorProps {
  currentStage: QuoteStage;
}

export function StageIndicator({ currentStage }: StageIndicatorProps) {
  const currentIndex = STAGES.findIndex((s) => s.id === currentStage);

  return (
    <div className="w-full py-6">
      <div className="max-w-4xl mx-auto">
        {/* Progress bar */}
        <div className="relative">
          {/* Background line */}
          <div className="absolute top-5 left-0 w-full h-0.5 bg-gray-200" />

          {/* Progress line */}
          <div
            className="absolute top-5 left-0 h-0.5 bg-blue-500 transition-all duration-500"
            style={{
              width: `${(currentIndex / (STAGES.length - 1)) * 100}%`,
            }}
          />

          {/* Stages */}
          <div className="relative flex justify-between">
            {STAGES.map((stage, index) => {
              const isActive = index === currentIndex;
              const isCompleted = index < currentIndex;
              const isPending = index > currentIndex;

              return (
                <div key={stage.id} className="flex flex-col items-center">
                  {/* Circle */}
                  <div
                    className={`
                      relative z-10 flex items-center justify-center w-10 h-10 rounded-full border-2 transition-all duration-300
                      ${
                        isCompleted
                          ? 'bg-blue-500 border-blue-500'
                          : isActive
                          ? 'bg-white border-blue-500 ring-4 ring-blue-100'
                          : 'bg-white border-gray-300'
                      }
                    `}
                  >
                    {isCompleted ? (
                      <svg
                        className="w-5 h-5 text-white"
                        fill="currentColor"
                        viewBox="0 0 20 20"
                      >
                        <path
                          fillRule="evenodd"
                          d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                          clipRule="evenodd"
                        />
                      </svg>
                    ) : (
                      <span
                        className={`
                          text-sm font-semibold
                          ${isActive ? 'text-blue-500' : 'text-gray-400'}
                        `}
                      >
                        {index + 1}
                      </span>
                    )}
                  </div>

                  {/* Label */}
                  <div className="mt-3 text-center max-w-[120px]">
                    <p
                      className={`
                        text-xs font-medium
                        ${isActive ? 'text-blue-600' : isCompleted ? 'text-gray-700' : 'text-gray-400'}
                      `}
                    >
                      {stage.label}
                    </p>
                    <p
                      className={`
                        text-xs mt-1
                        ${isActive ? 'text-gray-600' : 'text-gray-400'}
                      `}
                    >
                      {stage.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
