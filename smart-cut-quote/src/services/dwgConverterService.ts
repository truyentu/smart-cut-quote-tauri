/**
 * DWG Conversion Service (Tauri frontend)
 *
 * Converts .dwg file paths to .dxf file paths by invoking the Rust
 * command `convert_dwg_to_dxf`, which spawns ODAFileConverter and
 * persists the resulting DXF text to a temp file (returned in `dxfPath`).
 *
 * Frontend never writes to disk — Rust owns the temp file lifecycle.
 */

import { invoke } from '@tauri-apps/api/core';

interface DwgConvertBackendResult {
  success: boolean;
  dxf: string | null;
  dxfPath: string | null;
  inputBytes: number | null;
  outputBytes: number | null;
  elapsedMs: number | null;
  error: string | null;
}

export interface DwgToDxfOptions {
  targetVersion?: 'ACAD2018' | 'ACAD2013' | 'ACAD2010';
  audit?: boolean;
}

export interface DwgToDxfResult {
  /** Path to the temp DXF file (written by Rust). */
  dxfPath: string;
  /** Original DWG path. */
  originalDwgPath: string;
  /** Filename used downstream (derived from original DWG name with .dxf ext). */
  displayName: string;
  inputBytes: number;
  outputBytes: number;
  elapsedMs: number;
}

/** Check once at startup whether DWG support is available. */
export async function isDwgConversionAvailable(): Promise<boolean> {
  try {
    return await invoke<boolean>('is_dwg_conversion_available');
  } catch {
    return false;
  }
}

/**
 * Convert a DWG file path to a DXF file path.
 *
 * Rust backend writes DXF to a temp file and returns the path; downstream
 * code that expects a real path (e.g. analyzeDxfForParts) works unchanged.
 */
export async function convertDwgPathToDxfPath(
  dwgPath: string,
  options: DwgToDxfOptions = {},
): Promise<DwgToDxfResult> {
  const result = await invoke<DwgConvertBackendResult>('convert_dwg_to_dxf', {
    path: dwgPath,
    options: {
      targetVersion: options.targetVersion,
      audit: options.audit,
    },
  });

  if (!result.success || !result.dxfPath) {
    throw new Error(result.error || 'DWG conversion failed');
  }

  const originalName = dwgPath.split(/[/\\]/).pop() || 'drawing.dwg';
  const baseName = originalName.replace(/\.dwg$/i, '');
  const displayName = `${baseName}.dxf`;

  return {
    dxfPath: result.dxfPath,
    originalDwgPath: dwgPath,
    displayName,
    inputBytes: result.inputBytes ?? 0,
    outputBytes: result.outputBytes ?? 0,
    elapsedMs: result.elapsedMs ?? 0,
  };
}

/**
 * Batch-convert multiple DWG paths → DXF paths.
 */
export async function convertDwgPathsBatch(
  dwgPaths: string[],
  options?: DwgToDxfOptions,
): Promise<Map<string, DwgToDxfResult>> {
  const map = new Map<string, DwgToDxfResult>();
  for (const p of dwgPaths) {
    const r = await convertDwgPathToDxfPath(p, options);
    map.set(p, r);
  }
  return map;
}
