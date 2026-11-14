'use client';

import { useCallback, useRef, useState } from 'react';
import { isValidDxfFile, isValidFileSize, formatFileSize } from '@/lib/utils';
import { isDwgFile } from '@/lib/utils/validation';
import { convertDwgFileToDxfFile } from '@/lib/dwg/convertDwgClient';

interface FileUploadProps {
  onFilesAdded: (files: File[]) => void;
  maxFiles?: number;
  maxSizeMB?: number;
  disabled?: boolean;
}

export function FileUpload({
  onFilesAdded,
  maxFiles = 10,
  maxSizeMB = 10,
  disabled = false,
}: FileUploadProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [convertingDwg, setConvertingDwg] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const validateFiles = useCallback(
    (files: File[]): { valid: File[]; errors: string[] } => {
      const valid: File[] = [];
      const errors: string[] = [];

      for (const file of files) {
        // Check file type (.dxf or .dwg)
        if (!isValidDxfFile(file)) {
          errors.push(`${file.name}: Chỉ chấp nhận file .dxf hoặc .dwg`);
          continue;
        }

        // Check file size
        if (!isValidFileSize(file, maxSizeMB)) {
          errors.push(`${file.name}: Vượt quá ${maxSizeMB}MB (${formatFileSize(file.size)})`);
          continue;
        }

        valid.push(file);
      }

      // Check max files
      if (valid.length > maxFiles) {
        errors.push(`Chỉ được tải tối đa ${maxFiles} file cùng lúc`);
        return { valid: valid.slice(0, maxFiles), errors };
      }

      return { valid, errors };
    },
    [maxFiles, maxSizeMB]
  );

  const handleFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;

      const fileArray = Array.from(files);
      const { valid, errors } = validateFiles(fileArray);

      if (errors.length > 0) {
        setError(errors.join('\n'));
        setTimeout(() => setError(null), 5000);
      }

      if (valid.length === 0) return;

      // Convert any .dwg files to .dxf via backend before handing off.
      const dwgFiles = valid.filter(isDwgFile);
      if (dwgFiles.length > 0) {
        setConvertingDwg(true);
        setError(null);
        try {
          const converted: File[] = [];
          for (const f of valid) {
            if (isDwgFile(f)) {
              converted.push(await convertDwgFileToDxfFile(f));
            } else {
              converted.push(f);
            }
          }
          onFilesAdded(converted);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          setError(`Lỗi chuyển đổi DWG: ${msg}`);
          setTimeout(() => setError(null), 8000);
        } finally {
          setConvertingDwg(false);
        }
      } else {
        onFilesAdded(valid);
        setError(null);
      }
    },
    [validateFiles, onFilesAdded]
  );

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(false);

      if (disabled) return;
      handleFiles(e.dataTransfer.files);
    },
    [disabled, handleFiles]
  );

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      handleFiles(e.target.files);
      // Reset input value to allow re-uploading same file
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    },
    [handleFiles]
  );

  const handleClick = useCallback(() => {
    if (!disabled && inputRef.current) {
      inputRef.current.click();
    }
  }, [disabled]);

  return (
    <div className="w-full">
      {/* Upload zone - Compact version */}
      <div
        onClick={handleClick}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        className={`
          relative border-2 border-dashed rounded-lg p-6 text-center cursor-pointer
          transition-all duration-200 ease-in-out
          ${isDragging ? 'border-blue-500 bg-blue-50' : 'border-gray-300 hover:border-gray-400'}
          ${disabled ? 'opacity-50 cursor-not-allowed' : ''}
        `}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".dxf,.DXF,.dwg,.DWG"
          multiple
          onChange={handleInputChange}
          disabled={disabled || convertingDwg}
          className="hidden"
        />

        {/* Compact layout */}
        <div className="flex items-center justify-center gap-4">
          {/* Upload icon */}
          <svg
            className="h-10 w-10 text-gray-400 flex-shrink-0"
            stroke="currentColor"
            fill="none"
            viewBox="0 0 48 48"
          >
            <path
              d="M28 8H12a4 4 0 00-4 4v20m32-12v8m0 0v8a4 4 0 01-4 4H12a4 4 0 01-4-4v-4m32-4l-3.172-3.172a4 4 0 00-5.656 0L28 28M8 32l9.172-9.172a4 4 0 015.656 0L28 28m0 0l4 4m4-24h8m-4-4v8m-12 4h.02"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>

          {/* Text */}
          <div className="text-left">
            <p className="text-sm font-medium text-gray-900">
              {convertingDwg ? (
                <>Đang chuyển đổi DWG → DXF…</>
              ) : (
                <>
                  Kéo thả file DXF/DWG vào đây hoặc{' '}
                  <span className="text-blue-600 hover:text-blue-700">chọn từ máy tính</span>
                </>
              )}
            </p>
            <p className="text-xs text-gray-500 mt-1">
              Tối đa {maxFiles} file, mỗi file {maxSizeMB}MB
            </p>
          </div>
        </div>
      </div>

      {/* Error message */}
      {error && (
        <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-lg">
          <div className="flex items-start">
            <svg
              className="h-5 w-5 text-red-400 mt-0.5 mr-2 flex-shrink-0"
              fill="currentColor"
              viewBox="0 0 20 20"
            >
              <path
                fillRule="evenodd"
                d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.707 7.293a1 1 0 00-1.414 1.414L8.586 10l-1.293 1.293a1 1 0 101.414 1.414L10 11.414l1.293 1.293a1 1 0 001.414-1.414L11.414 10l1.293-1.293a1 1 0 00-1.414-1.414L10 8.586 8.707 7.293z"
                clipRule="evenodd"
              />
            </svg>
            <p className="text-sm text-red-800 whitespace-pre-line">{error}</p>
          </div>
        </div>
      )}
    </div>
  );
}
