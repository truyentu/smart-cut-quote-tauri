/**
 * ODAFileConverter adapter.
 *
 * Spawns the ODA File Converter CLI (Windows) to convert DWG → DXF.
 * Runs in Node.js / Tauri backend only — DO NOT import from browser code.
 *
 * CLI invocation (discovered in Phase 0 spike):
 *   ODAFileConverter.exe <inputDir> <outputDir> "<version>" "DXF" "0" "<audit>" "<filter>"
 */

import { promises as fs } from 'node:fs';
import { spawn } from 'node:child_process';
import * as path from 'node:path';
import * as os from 'node:os';
import { performance } from 'node:perf_hooks';
import {
  DwgConvertError,
  type DwgConverterAdapter,
  type DwgConvertOptions,
  type DwgConvertResult,
} from './types';

const DEFAULT_BINARIES_WIN = [
  'C:/Program Files/ODA/ODAFileConverter 27.1.0/ODAFileConverter.exe',
  'C:/Program Files/ODA/ODAFileConverter 27.0.0/ODAFileConverter.exe',
  'C:/Program Files/ODA/ODAFileConverter 26.8.0/ODAFileConverter.exe',
];

const DEFAULT_TIMEOUT_MS = 60_000;

export interface OdaConverterConfig {
  /** Explicit binary path; if omitted, searches common install dirs + $ODA_FILE_CONVERTER env. */
  binaryPath?: string;
}

export class OdaConverterAdapter implements DwgConverterAdapter {
  readonly name = 'ODAFileConverter';

  private cachedBinary: string | null = null;

  constructor(private readonly config: OdaConverterConfig = {}) {}

  async isAvailable(): Promise<boolean> {
    try {
      await this.resolveBinary();
      return true;
    } catch {
      return false;
    }
  }

  async convertFile(dwgPath: string, options: DwgConvertOptions = {}): Promise<DwgConvertResult> {
    const stat = await fs.stat(dwgPath).catch(() => null);
    if (!stat || !stat.isFile()) {
      throw new DwgConvertError(`DWG not found: ${dwgPath}`, 'INVALID_INPUT');
    }
    // ODA Converter works on directories; stage the single file in a temp dir.
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'dwg-oda-'));
    const stageIn = path.join(tmpRoot, 'in');
    const stageOut = path.join(tmpRoot, 'out');
    await fs.mkdir(stageIn);
    await fs.mkdir(stageOut);

    // Normalize filename (avoid spaces/Unicode edge cases in arg passing).
    const stagedName = 'input.DWG';
    const stagedPath = path.join(stageIn, stagedName);
    await fs.copyFile(dwgPath, stagedPath);

    try {
      const result = await this.runConverter(stageIn, stageOut, options, stat.size);
      const dxfPath = path.join(stageOut, 'input.dxf');
      return await this.readAndWrap(dxfPath, stat.size, result.elapsedMs);
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
    }
  }

  async convertBuffer(dwgBuffer: Uint8Array, options: DwgConvertOptions = {}): Promise<DwgConvertResult> {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'dwg-oda-'));
    const stageIn = path.join(tmpRoot, 'in');
    const stageOut = path.join(tmpRoot, 'out');
    await fs.mkdir(stageIn);
    await fs.mkdir(stageOut);
    const stagedPath = path.join(stageIn, 'input.DWG');
    await fs.writeFile(stagedPath, dwgBuffer);
    try {
      const result = await this.runConverter(stageIn, stageOut, options, dwgBuffer.byteLength);
      const dxfPath = path.join(stageOut, 'input.dxf');
      return await this.readAndWrap(dxfPath, dwgBuffer.byteLength, result.elapsedMs);
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
    }
  }

  private async readAndWrap(
    dxfPath: string,
    inputBytes: number,
    elapsedMs: number,
  ): Promise<DwgConvertResult> {
    const dxfExists = await fs
      .stat(dxfPath)
      .then((s) => s.isFile())
      .catch(() => false);
    if (!dxfExists) {
      throw new DwgConvertError(
        `ODA Converter finished but DXF output missing: ${dxfPath}`,
        'OUTPUT_MISSING',
      );
    }
    const dxf = await fs.readFile(dxfPath, 'utf-8');
    return {
      dxf,
      inputBytes,
      outputBytes: Buffer.byteLength(dxf, 'utf-8'),
      elapsedMs,
      adapter: this.name,
    };
  }

  private async runConverter(
    inDir: string,
    outDir: string,
    options: DwgConvertOptions,
    _inputBytes: number,
  ): Promise<{ elapsedMs: number }> {
    const bin = await this.resolveBinary(options.binaryPath);
    const version = options.targetVersion ?? 'ACAD2018';
    const audit = (options.audit ?? true) ? '1' : '0';
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    // Args order (positional, per ODA docs & Phase 0 spike):
    // <inDir> <outDir> <version> <format> <recursive> <audit> <filter>
    const args = [inDir, outDir, version, 'DXF', '0', audit, '*.DWG'];

    const t0 = performance.now();
    return await new Promise((resolve, reject) => {
      const child = spawn(bin, args, { windowsHide: true });
      let stderr = '';
      const killTimer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new DwgConvertError(`ODA Converter timed out after ${timeoutMs}ms`, 'TIMEOUT'));
      }, timeoutMs);

      child.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      child.on('error', (err) => {
        clearTimeout(killTimer);
        reject(new DwgConvertError(`Failed to spawn ODA Converter: ${err.message}`, 'CONVERSION_FAILED', err));
      });
      child.on('close', (code) => {
        clearTimeout(killTimer);
        if (code !== 0) {
          reject(
            new DwgConvertError(
              `ODA Converter exited with code ${code}. stderr=${stderr.slice(0, 500)}`,
              'CONVERSION_FAILED',
            ),
          );
          return;
        }
        resolve({ elapsedMs: performance.now() - t0 });
      });
    });
  }

  private async resolveBinary(explicit?: string): Promise<string> {
    if (explicit) {
      if (await exists(explicit)) return explicit;
      throw new DwgConvertError(`ODAFileConverter not found at: ${explicit}`, 'BINARY_NOT_FOUND');
    }
    if (this.config.binaryPath && (await exists(this.config.binaryPath))) {
      return this.config.binaryPath;
    }
    if (this.cachedBinary && (await exists(this.cachedBinary))) {
      return this.cachedBinary;
    }
    const fromEnv = process.env.ODA_FILE_CONVERTER;
    if (fromEnv && (await exists(fromEnv))) {
      this.cachedBinary = fromEnv;
      return fromEnv;
    }
    for (const candidate of DEFAULT_BINARIES_WIN) {
      if (await exists(candidate)) {
        this.cachedBinary = candidate;
        return candidate;
      }
    }
    // Glob-like fallback: scan `Program Files/ODA/ODAFileConverter*`.
    const odaRoot = 'C:/Program Files/ODA';
    try {
      const entries = await fs.readdir(odaRoot);
      for (const ent of entries) {
        if (ent.toLowerCase().startsWith('odafileconverter')) {
          const p = path.join(odaRoot, ent, 'ODAFileConverter.exe');
          if (await exists(p)) {
            this.cachedBinary = p;
            return p;
          }
        }
      }
    } catch {
      // ignore
    }
    throw new DwgConvertError(
      'ODAFileConverter.exe not found. Install from https://www.opendesign.com or set $ODA_FILE_CONVERTER.',
      'BINARY_NOT_FOUND',
    );
  }
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}
