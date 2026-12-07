/**
 * DWG Conversion Service (Cross-Platform: Tauri Desktop + Browser WASM)
 *
 * Converts .dwg paths (AutoCAD R12 through R2018+) to .dxf paths via the active
 * PlatformAdapter (`src-tauri` native `acadrust` on Desktop, `smart-cut-wasm`
 * Web Worker on Browser).
 */

import { getAppPlatform } from '../platform';

export interface DwgToDxfOptions {
  targetVersion?: 'ACAD2018' | 'ACAD2013' | 'ACAD2010';
  audit?: boolean;
}

export interface DwgToDxfResult {
  /** Path to the converted DXF file (temp path on Desktop, vfs:// path on Web). */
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
    return await getAppPlatform().compute.isDwgConversionAvailable();
  } catch {
    return false;
  }
}

/**
 * Convert a DWG file path to a DXF file path.
 */
export async function convertDwgPathToDxfPath(
  dwgPath: string,
  options: DwgToDxfOptions = {},
): Promise<DwgToDxfResult> {
  const result = await getAppPlatform().compute.convertDwgPathToDxf(dwgPath, {
    targetVersion: options.targetVersion,
    audit: options.audit,
  });

  const originalName = dwgPath.split(/[/\\]/).pop() || 'drawing.dwg';
  const baseName = originalName.replace(/\.dwg$/i, '');
  const displayName = `${baseName}.dxf`;

  return {
    dxfPath: result.dxfPath,
    originalDwgPath: dwgPath,
    displayName,
    inputBytes: result.inputBytes,
    outputBytes: result.outputBytes,
    elapsedMs: result.elapsedMs,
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
