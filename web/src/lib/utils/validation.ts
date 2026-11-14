/**
 * Validation Utilities
 */

import { z } from 'zod';

/**
 * Validate Vietnamese phone number
 * Format: 0XXXXXXXXX (10-11 digits)
 */
export function isValidPhone(phone: string): boolean {
  const phoneRegex = /^0[0-9]{9,10}$/;
  return phoneRegex.test(phone);
}

/**
 * Validate email
 */
export function isValidEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

/**
 * Validate DXF or DWG file (CAD file).
 */
export function isValidDxfFile(file: File): boolean {
  const validExtensions = ['.dxf', '.dwg'];
  const lower = file.name.toLowerCase();
  return validExtensions.some((ext) => lower.endsWith(ext));
}

/**
 * True if file is a DWG that needs server-side conversion.
 */
export function isDwgFile(file: File): boolean {
  return file.name.toLowerCase().endsWith('.dwg');
}

/**
 * Validate file size
 */
export function isValidFileSize(file: File, maxSizeMB: number = 10): boolean {
  const maxSizeBytes = maxSizeMB * 1024 * 1024;
  return file.size <= maxSizeBytes;
}

// ===== Zod Schemas =====

/**
 * Customer info schema
 */
export const customerInfoSchema = z.object({
  name: z
    .string()
    .min(2, 'Tên phải có ít nhất 2 ký tự')
    .max(100, 'Tên quá dài'),
  phone: z
    .string()
    .regex(/^0[0-9]{9,10}$/, 'Số điện thoại không hợp lệ (định dạng: 0XXXXXXXXX)'),
  notes: z.string().max(500, 'Ghi chú quá dài').optional(),
});

export type CustomerInfo = z.infer<typeof customerInfoSchema>;

/**
 * Referral code schema
 */
export const referralCodeSchema = z
  .string()
  .min(3, 'Mã giới thiệu quá ngắn')
  .max(50, 'Mã giới thiệu quá dài')
  .regex(/^[A-Z0-9-]+$/, 'Mã giới thiệu chỉ chứa chữ in hoa, số và dấu gạch ngang')
  .optional();

/**
 * File upload schema
 */
export const fileUploadSchema = z.object({
  name: z.string(),
  size: z.number().max(10 * 1024 * 1024, 'File quá lớn (tối đa 10MB)'),
  type: z.string(),
});
