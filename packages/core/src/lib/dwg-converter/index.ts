/**
 * DWG Converter — Public entry point.
 *
 * Usage:
 *   import { convertDwgFile } from '@smart-cut/core/lib/dwg-converter';
 *   const { dxf } = await convertDwgFile('/path/to/drawing.dwg');
 *
 * Node/Tauri backend only. For browsers, call the backend API endpoint
 * (e.g. Next.js /api/dwg-to-dxf) which uses this module server-side.
 */

export * from './types';
export { OdaConverterAdapter } from './odaAdapter';

import { OdaConverterAdapter } from './odaAdapter';
import type {
  DwgConverterAdapter,
  DwgConvertOptions,
  DwgConvertResult,
} from './types';

let defaultAdapter: DwgConverterAdapter | null = null;

/** Lazily construct a default adapter (ODAFileConverter). */
export function getDefaultAdapter(): DwgConverterAdapter {
  if (!defaultAdapter) {
    defaultAdapter = new OdaConverterAdapter();
  }
  return defaultAdapter;
}

/** Override the default adapter (useful for tests or swapping to acadrust). */
export function setDefaultAdapter(adapter: DwgConverterAdapter): void {
  defaultAdapter = adapter;
}

/** Convert a DWG file on disk to DXF text using the default adapter. */
export async function convertDwgFile(
  dwgPath: string,
  options?: DwgConvertOptions,
): Promise<DwgConvertResult> {
  return getDefaultAdapter().convertFile(dwgPath, options);
}

/** Convert a DWG buffer to DXF text using the default adapter. */
export async function convertDwgBuffer(
  dwgBuffer: Uint8Array,
  options?: DwgConvertOptions,
): Promise<DwgConvertResult> {
  return getDefaultAdapter().convertBuffer(dwgBuffer, options);
}

/** Check whether DWG conversion is available in the current environment. */
export async function isDwgConversionAvailable(): Promise<boolean> {
  return getDefaultAdapter().isAvailable();
}
