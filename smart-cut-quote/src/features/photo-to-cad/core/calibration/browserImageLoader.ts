/**
 * Browser / Tauri WebView2 Image Loader for Photo-to-2D-CAD.
 *
 * - Zero Node-only dependencies (`node:fs`, `jpeg-js`, `pngjs`, `heic2any` excluded for lean production bundle).
 * - Decodes `.jpg/.jpeg/.png/.webp` (and `.heic/.heif` when Windows HEIF Image Extensions codec is installed)
 *   via native `createImageBitmap` / `HTMLImageElement` + `<canvas>`.
 * - Auto-inspects EXIF metadata via `exifr` to detect Zalo/chat compression & low-resolution warnings.
 * - Provides clear, actionable Vietnamese guidance if a `.heic/.heif` photo cannot be decoded natively.
 */

import exifr from 'exifr';
import type { RgbaImage } from '../types';

export interface ExifQualityAnalysis {
  orientation: number;
  hasExif: boolean;
  cameraModel?: string;
  isLikelyZaloCompressed: boolean;
  exifWarning?: string;
}

/**
 * Applies standard EXIF orientation tags (1..8) to a raw RGBA pixel buffer.
 */
export function applyExifOrientation(image: RgbaImage, orientation: number): RgbaImage {
  if (!Number.isInteger(orientation) || orientation <= 1 || orientation > 8) {
    return image;
  }

  const sw = image.width;
  const sh = image.height;
  const swapDims = orientation >= 5 && orientation <= 8;
  const dw = swapDims ? sh : sw;
  const dh = swapDims ? sw : sh;
  const src = image.data;
  const dst = new Uint8ClampedArray(dw * dh * 4);

  for (let sy = 0; sy < sh; sy++) {
    for (let sx = 0; sx < sw; sx++) {
      let dx: number;
      let dy: number;
      switch (orientation) {
        case 2:
          dx = sw - 1 - sx;
          dy = sy;
          break;
        case 3:
          dx = sw - 1 - sx;
          dy = sh - 1 - sy;
          break;
        case 4:
          dx = sx;
          dy = sh - 1 - sy;
          break;
        case 5:
          dx = sy;
          dy = sx;
          break;
        case 6:
          dx = sh - 1 - sy;
          dy = sx;
          break;
        case 7:
          dx = sh - 1 - sy;
          dy = sw - 1 - sx;
          break;
        case 8:
          dx = sy;
          dy = sw - 1 - sx;
          break;
        default:
          dx = sx;
          dy = sy;
      }
      const si = (sy * sw + sx) * 4;
      const di = (dy * dw + dx) * 4;
      dst[di] = src[si];
      dst[di + 1] = src[si + 1];
      dst[di + 2] = src[si + 2];
      dst[di + 3] = src[si + 3];
    }
  }

  return {
    width: dw,
    height: dh,
    data: dst,
    filename: image.filename,
    exifWarning: image.exifWarning,
  };
}

function parseOrientationValue(raw: unknown): number {
  if (typeof raw === 'number' && raw >= 1 && raw <= 8) return Math.trunc(raw);
  if (typeof raw === 'string') {
    const lower = raw.toLowerCase();
    if (lower.includes('90 cw')) return 6;
    if (lower.includes('270 cw') || lower.includes('90 ccw')) return 8;
    if (lower.includes('180')) return 3;
  }
  return 1;
}

/**
 * Inspects image resolution, filename, and EXIF metadata to flag Zalo/chat compression
 * or stripped camera metadata that can degrade sub-pixel metrology precision.
 */
export function analyzeExifAndQuality(
  width: number,
  height: number,
  exif: Record<string, unknown> | null | undefined,
  filename?: string
): ExifQualityAnalysis {
  const orientation = parseOrientationValue(exif?.Orientation);
  const make = typeof exif?.Make === 'string' ? exif.Make.trim() : '';
  const model = typeof exif?.Model === 'string' ? exif.Model.trim() : '';
  const cameraModel = [make, model].filter(Boolean).join(' ') || undefined;
  const hasExif = Boolean(
    exif && (make || model || exif.DateTimeOriginal || exif.FocalLength || exif.ExposureTime)
  );

  const longEdge = Math.max(width, height);
  const shortEdge = Math.min(width, height);
  const nameLower = (filename ?? '').toLowerCase();
  const isJpegName = /\.jpe?g$/i.test(nameLower);
  const zaloNameHint = /zalo|^z\d{10,}|pasted|clipboard/i.test(nameLower);
  const isLowRes = longEdge < 1000 || shortEdge < 640;
  const isLikelyZaloCompressed =
    (!hasExif && (zaloNameHint || isLowRes)) || (isJpegName && !hasExif && longEdge <= 1600);

  let exifWarning: string | undefined;
  if (isLowRes && !hasExif) {
    exifWarning = `Ảnh độ phân giải thấp không có EXIF (${width}×${height} px — có thể bị nén qua Zalo/chat). Nên xin ảnh gốc HD để đạt độ chính xác ±0.5 mm.`;
  } else if (isLowRes) {
    exifWarning = `Ảnh độ phân giải thấp (${width}×${height} px). Nên chụp từ 1200 px trở lên để bắt rõ lỗ bulông nhỏ.`;
  } else if (isLikelyZaloCompressed) {
    exifWarning = `Không tìm thấy EXIF máy ảnh (${width}×${height} px — có thể đã nén qua Zalo/clipboard). Kiểm tra kỹ viền và nên dùng ảnh gốc HD nếu có.`;
  }

  return {
    orientation,
    hasExif,
    cameraModel,
    isLikelyZaloCompressed,
    exifWarning,
  };
}

function isHeicFilenameOrMime(filename?: string, mimeType?: string): boolean {
  if (filename && /\.hei[cf]$/i.test(filename)) return true;
  if (mimeType && /image\/hei[cf]/i.test(mimeType)) return true;
  return false;
}

function isHeicMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const ftyp = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
  if (ftyp !== 'ftyp') return false;
  const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
  return ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand);
}

function inferMimeType(filename: string, explicitMime?: string): string {
  if (explicitMime && explicitMime.startsWith('image/')) return explicitMime;
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.heic')) return 'image/heic';
  if (lower.endsWith('.heif')) return 'image/heif';
  return 'image/jpeg';
}

async function safeParseExif(source: Blob | Uint8Array): Promise<Record<string, unknown> | null> {
  try {
    const parsed = await exifr.parse(source, {
      pick: ['Orientation', 'Make', 'Model', 'DateTimeOriginal', 'FocalLength', 'ExposureTime'],
      translateValues: false,
    });
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function decodeBlobInBrowser(
  blob: Blob
): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  // Modern Chromium/WebView2 applies EXIF orientation automatically via `createImageBitmap`
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    try {
      if (typeof OffscreenCanvas !== 'undefined' && typeof document === 'undefined') {
        const off = new OffscreenCanvas(bitmap.width, bitmap.height);
        const ctx = off.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('Không thể khởi tạo OffscreenCanvas 2D.');
        ctx.drawImage(bitmap, 0, 0);
        const imgData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
        return { width: imgData.width, height: imgData.height, data: imgData.data };
      }
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Không thể khởi tạo Canvas 2D để giải mã ảnh.');
      ctx.drawImage(bitmap, 0, 0);
      const imgData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      return { width: imgData.width, height: imgData.height, data: imgData.data };
    } finally {
      bitmap.close();
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('Không thể khởi tạo Canvas 2D để giải mã ảnh.');
        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        resolve({ width: imgData.width, height: imgData.height, data: imgData.data });
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Trình duyệt không thể giải mã tệp ảnh này.'));
    };
    img.src = url;
  });
}

async function decodeWithHeicGuard(
  blob: Blob,
  filename: string,
  headerBytes: Uint8Array,
  mimeType?: string
): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  const isHeic = isHeicFilenameOrMime(filename, mimeType || blob.type) || isHeicMagicBytes(headerBytes);
  try {
    return await decodeBlobInBrowser(blob);
  } catch (err) {
    if (isHeic) {
      throw new Error(
        `Không thể giải mã ảnh HEIC/HEIF ("${filename}") trên máy Windows này do thiếu codec HEIF hệ thống. Vui lòng chuyển ảnh sang JPG/PNG hoặc cài "HEIF Image Extensions" từ Microsoft Store rồi thử lại.`
      );
    }
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Không thể đọc tệp ảnh "${filename}": ${detail}`);
  }
}

/**
 * Decodes a browser `File` (`.jpg/.jpeg/.png/.webp/.heic/.heif`) into an EXIF-oriented `RgbaImage`.
 */
export async function loadImageFromFile(file: File): Promise<RgbaImage> {
  const filename = file.name || 'photo.jpg';
  const [exif, headerBuf] = await Promise.all([
    safeParseExif(file),
    file.slice(0, 16).arrayBuffer(),
  ]);
  const headerBytes = new Uint8Array(headerBuf);
  const decoded = await decodeWithHeicGuard(file, filename, headerBytes, file.type);
  const quality = analyzeExifAndQuality(decoded.width, decoded.height, exif, filename);
  return {
    width: decoded.width,
    height: decoded.height,
    data: decoded.data,
    filename,
    exifWarning: quality.exifWarning,
  };
}

/**
 * Decodes raw image bytes (`Uint8Array`, e.g., from `@tauri-apps/plugin-fs` `readFile`)
 * into an EXIF-oriented `RgbaImage`.
 */
export async function loadImageFromBytes(
  bytes: Uint8Array,
  filename: string,
  mimeType?: string
): Promise<RgbaImage> {
  const resolvedMime = inferMimeType(filename, mimeType);
  const copy = bytes.slice();
  const blob = new Blob([copy.buffer], { type: resolvedMime });
  const exif = await safeParseExif(copy);
  const headerBytes = copy.subarray(0, Math.min(16, copy.length));
  const decoded = await decodeWithHeicGuard(blob, filename, headerBytes, resolvedMime);
  const quality = analyzeExifAndQuality(decoded.width, decoded.height, exif, filename);
  return {
    width: decoded.width,
    height: decoded.height,
    data: decoded.data,
    filename,
    exifWarning: quality.exifWarning,
  };
}
