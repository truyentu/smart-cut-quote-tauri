/**
 * DWG Converter — Types and Interfaces
 *
 * Wraps external DWG → DXF conversion tools (e.g. ODAFileConverter)
 * so the downstream pipeline (dxf-parser, part splitter, nesting)
 * can keep consuming DXF text without modification.
 */

export type DwgTargetDxfVersion =
  | 'ACAD2018'
  | 'ACAD2013'
  | 'ACAD2010'
  | 'ACAD2007'
  | 'ACAD2004'
  | 'ACAD2000';

export interface DwgConvertOptions {
  /** DXF version to emit. Default: ACAD2018 (best support in dxf-parser 1.1.2). */
  targetVersion?: DwgTargetDxfVersion;
  /** Enable ODA audit/repair pass. Default: true. */
  audit?: boolean;
  /** Override converter binary path. */
  binaryPath?: string;
  /** Timeout in ms. Default: 60_000. */
  timeoutMs?: number;
}

export interface DwgConvertResult {
  /** Converted DXF content (ASCII text). */
  dxf: string;
  /** Source DWG size in bytes. */
  inputBytes: number;
  /** DXF output size in bytes. */
  outputBytes: number;
  /** Conversion wall-clock time in ms. */
  elapsedMs: number;
  /** Converter used. */
  adapter: string;
}

export class DwgConvertError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'BINARY_NOT_FOUND'
      | 'CONVERSION_FAILED'
      | 'TIMEOUT'
      | 'INVALID_INPUT'
      | 'OUTPUT_MISSING',
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'DwgConvertError';
  }
}

/**
 * Abstract adapter so we can swap backends (ODAFileConverter, acadrust, ...).
 */
export interface DwgConverterAdapter {
  readonly name: string;
  /** Convert a DWG file on disk to DXF text. */
  convertFile(dwgPath: string, options?: DwgConvertOptions): Promise<DwgConvertResult>;
  /** Convert a DWG buffer to DXF text (writes to temp file internally). */
  convertBuffer(dwgBuffer: Uint8Array, options?: DwgConvertOptions): Promise<DwgConvertResult>;
  /** Check whether this adapter can run in current environment. */
  isAvailable(): Promise<boolean>;
}
