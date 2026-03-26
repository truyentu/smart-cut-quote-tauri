'use client';

import { useState } from 'react';
import { formatFileSize } from '@/lib/utils';
import type { DxfFile } from '@/stores/quoteStore';
import { DxfPreview } from '../DxfPreview';
import { DxfPreviewDialog } from '../DxfPreviewDialog';

interface FileListProps {
  files: DxfFile[];
  onRemove: (id: string) => void;
  onQuantityChange: (id: string, quantity: number) => void;
  disabled?: boolean;
}

export function FileList({
  files,
  onRemove,
  onQuantityChange,
  disabled = false,
}: FileListProps) {
  const [previewFile, setPreviewFile] = useState<DxfFile | null>(null);

  if (files.length === 0) {
    return null;
  }

  return (
    <>
      <div className="space-y-3">
        <h3 className="text-sm font-medium text-gray-900">
          File đã chọn ({files.length})
        </h3>

        <div className="space-y-2">
          {files.map((file) => (
            <div
              key={file.id}
              className="flex items-center gap-3 p-3 bg-white border border-gray-200 rounded-lg hover:border-gray-300 transition-colors"
            >
              {/* DXF Preview Thumbnail */}
              <div className="flex-shrink-0">
                {file.content ? (
                  <DxfPreview
                    dxfContent={file.content}
                    width={64}
                    height={64}
                    className="border border-gray-200 rounded"
                    clickable
                    onClick={() => setPreviewFile(file)}
                  />
                ) : (
                <svg
                  className="h-16 w-16 text-blue-500"
                  fill="currentColor"
                  viewBox="0 0 20 20"
                >
                  <path
                    fillRule="evenodd"
                    d="M4 4a2 2 0 012-2h4.586A2 2 0 0112 2.586L15.414 6A2 2 0 0116 7.414V16a2 2 0 01-2 2H6a2 2 0 01-2-2V4z"
                    clipRule="evenodd"
                  />
                </svg>
              )}
            </div>

            {/* File info */}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-gray-900 truncate">
                {file.name}
              </p>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-xs text-gray-500">
                  {formatFileSize(file.size)}
                </span>
                {file.material && (
                  <>
                    <span className="text-xs text-gray-400">•</span>
                    <span className="text-xs text-gray-600">
                      {file.material.name} ({file.material.thickness}mm)
                    </span>
                  </>
                )}
              </div>

              {/* Status/Error */}
              {file.status === 'error' && file.errorMessage && (
                <p className="text-xs text-red-600 mt-1">{file.errorMessage}</p>
              )}
            </div>

            {/* Quantity input */}
            <div className="flex items-center gap-2">
              <label htmlFor={`qty-${file.id}`} className="text-xs text-gray-600">
                SL:
              </label>
              <input
                id={`qty-${file.id}`}
                type="number"
                min="1"
                max="999"
                value={file.quantity}
                onChange={(e) => {
                  const value = parseInt(e.target.value);
                  if (value > 0 && value <= 999) {
                    onQuantityChange(file.id, value);
                  }
                }}
                disabled={disabled}
                className="w-16 px-2 py-1 text-sm border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
              />
            </div>

            {/* Status indicator */}
            <div className="flex-shrink-0">
              {file.status === 'pending' && (
                <div className="h-2 w-2 rounded-full bg-gray-300" />
              )}
              {file.status === 'processing' && (
                <div className="h-2 w-2 rounded-full bg-yellow-400 animate-pulse" />
              )}
              {file.status === 'completed' && (
                <svg className="h-5 w-5 text-green-500" fill="currentColor" viewBox="0 0 20 20">
                  <path
                    fillRule="evenodd"
                    d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
                    clipRule="evenodd"
                  />
                </svg>
              )}
              {file.status === 'error' && (
                <svg className="h-5 w-5 text-red-500" fill="currentColor" viewBox="0 0 20 20">
                  <path
                    fillRule="evenodd"
                    d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                    clipRule="evenodd"
                  />
                </svg>
              )}
            </div>

            {/* Remove button */}
            <button
              onClick={() => onRemove(file.id)}
              disabled={disabled}
              className="flex-shrink-0 p-1 text-gray-400 hover:text-red-600 transition-colors disabled:opacity-50"
              title="Xóa file"
            >
              <svg className="h-5 w-5" fill="currentColor" viewBox="0 0 20 20">
                <path
                  fillRule="evenodd"
                  d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z"
                  clipRule="evenodd"
                />
              </svg>
            </button>
          </div>
        ))}
      </div>
    </div>

    {/* Preview Dialog */}
    {previewFile && (
      <DxfPreviewDialog
        isOpen={!!previewFile}
        onClose={() => setPreviewFile(null)}
        dxfContent={previewFile.content}
        fileName={previewFile.name}
      />
    )}
    </>
  );
}
