import type { StepUnfoldManifest, StepUnfoldRequest } from '@smart-cut/core/types';
import type { DwgConversionAdapterResult, IComputeService, IExtendedFileService } from '../types';
import { sha256Hex } from './gzipUtils';
import { mapWasmNestingToDesktopOutput, type RawWasmNestingResult } from './wasmOutputMapper';
import type { StepUnfoldWorkerResponse } from './worker/stepUnfold.worker';

/**
 * Maximum allowed STEP input size on Web SaaS (80 MB linear WASM memory safety ceiling
 * per Spec Section 6 Decision #2). Larger assemblies are guided to Desktop `.EXE`.
 */
export const MAX_WEB_STEP_BYTES = 80 * 1024 * 1024;

interface RawStepBundleFile {
  name: string;
  binary: boolean;
  data: string;
}

type RawStepMemoryBundleResponse =
  | { ok: true; manifest: StepUnfoldManifest; files: RawStepBundleFile[] }
  | { ok: false; error: string };

interface NodeStepWasmModule {
  default: (input: { module_or_path: BufferSource }) => Promise<unknown>;
  unfold_step_bytes_wasm: (stepBytes: Uint8Array, requestJson: string) => string;
}

interface NodeNestingWasmModule {
  default: (input: { module_or_path: BufferSource }) => Promise<unknown>;
  run_nesting_wasm: (jsonInput: string, configJson: string) => string;
}

let nodeStepWasmPromise: Promise<NodeStepWasmModule> | null = null;
let nodeNestingWasmPromise: Promise<NodeNestingWasmModule> | null = null;

function decodeBase64ToBytes(b64: string): Uint8Array {
  const binaryStr = atob(b64);
  const out = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    out[i] = binaryStr.charCodeAt(i);
  }
  return out;
}

function hasStepIsoHeader(bytes: Uint8Array): boolean {
  const probeLen = Math.min(4096, bytes.byteLength);
  const headText = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, probeLen));
  return headText.includes('ISO-10303-21');
}

async function loadStepWasmInNodeForTests(): Promise<NodeStepWasmModule> {
  if (!nodeStepWasmPromise) {
    nodeStepWasmPromise = (async () => {
      const fsSpecifier = ['node', 'fs/promises'].join(':');
      const pathSpecifier = ['node', 'path'].join(':');
      const urlSpecifier = ['node', 'url'].join(':');
      const fsMod = (await import(/* @vite-ignore */ fsSpecifier)) as {
        readFile: (path: string) => Promise<Uint8Array>;
      };
      const pathMod = (await import(/* @vite-ignore */ pathSpecifier)) as {
        resolve: (...parts: string[]) => string;
      };
      const urlMod = (await import(/* @vite-ignore */ urlSpecifier)) as {
        pathToFileURL: (path: string) => URL;
      };
      const cwd = (globalThis as unknown as { process: { cwd(): string } }).process.cwd();
      const wasmDir = pathMod.resolve(cwd, 'public', 'wasm');
      const glueHref = urlMod.pathToFileURL(pathMod.resolve(wasmDir, 'smart_cut_step_wasm.js')).href;
      const wasmPath = pathMod.resolve(wasmDir, 'smart_cut_step_wasm.wasm');

      const mod = (await import(/* @vite-ignore */ glueHref)) as NodeStepWasmModule;
      const wasmBytes = await fsMod.readFile(wasmPath);
      await mod.default({ module_or_path: wasmBytes });
      return mod;
    })().catch((err) => {
      nodeStepWasmPromise = null;
      throw err;
    });
  }
  return nodeStepWasmPromise;
}

async function loadNestingWasmInNodeForTests(): Promise<NodeNestingWasmModule> {
  if (!nodeNestingWasmPromise) {
    nodeNestingWasmPromise = (async () => {
      const fsSpecifier = ['node', 'fs/promises'].join(':');
      const pathSpecifier = ['node', 'path'].join(':');
      const urlSpecifier = ['node', 'url'].join(':');
      const fsMod = (await import(/* @vite-ignore */ fsSpecifier)) as {
        readFile: (path: string) => Promise<Uint8Array>;
      };
      const pathMod = (await import(/* @vite-ignore */ pathSpecifier)) as {
        resolve: (...parts: string[]) => string;
      };
      const urlMod = (await import(/* @vite-ignore */ urlSpecifier)) as {
        pathToFileURL: (path: string) => URL;
      };
      const cwd = (globalThis as unknown as { process: { cwd(): string } }).process.cwd();
      const wasmDir = pathMod.resolve(cwd, 'public', 'wasm');
      const glueHref = urlMod.pathToFileURL(pathMod.resolve(wasmDir, 'smart_cut_wasm.js')).href;
      const wasmPath = pathMod.resolve(wasmDir, 'smart_cut_wasm_bg.wasm');

      const mod = (await import(/* @vite-ignore */ glueHref)) as NodeNestingWasmModule;
      const wasmBytes = await fsMod.readFile(wasmPath);
      await mod.default({ module_or_path: wasmBytes });
      return mod;
    })().catch((err) => {
      nodeNestingWasmPromise = null;
      throw err;
    });
  }
  return nodeNestingWasmPromise;
}

export class WebComputeService implements IComputeService {
  private worker: Worker | null = null;
  private pending = new Map<string, { resolve: (val: string) => void; reject: (err: Error) => void }>();

  private stepWorker: Worker | null = null;
  private stepPending = new Map<string, { resolve: (val: string) => void; reject: (err: Error) => void }>();

  constructor(private readonly files: IExtendedFileService) {}

  private getWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./worker/smartCutCompute.worker.ts', import.meta.url), {
        type: 'module',
        credentials: 'same-origin',
      });
      this.worker.onmessage = (e: MessageEvent<{ id: string; ok: boolean; result?: string; error?: string }>) => {
        const entry = this.pending.get(e.data.id);
        if (!entry) return;
        this.pending.delete(e.data.id);
        if (e.data.ok && typeof e.data.result === 'string') {
          entry.resolve(e.data.result);
        } else {
          entry.reject(new Error(e.data.error || 'WASM Worker execution failed'));
        }
      };
      this.worker.onerror = (err) => {
        const error = new Error(err.message || 'WASM Worker crashed');
        for (const [, p] of this.pending) p.reject(error);
        this.pending.clear();
        this.worker?.terminate();
        this.worker = null;
      };
    }
    return this.worker;
  }

  private callWorker(payload: Record<string, unknown>, transfer: Transferable[] = []): Promise<string> {
    const id = crypto.randomUUID();
    const worker = this.getWorker();
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ ...payload, id }, transfer);
    });
  }

  private getStepWorker(): Worker {
    if (!this.stepWorker) {
      this.stepWorker = new Worker(new URL('./worker/stepUnfold.worker.ts', import.meta.url), {
        type: 'module',
        credentials: 'same-origin',
      });
      this.stepWorker.onmessage = (e: MessageEvent<StepUnfoldWorkerResponse>) => {
        const entry = this.stepPending.get(e.data.id);
        if (!entry) return;
        this.stepPending.delete(e.data.id);
        if (e.data.ok) {
          entry.resolve(e.data.bundleJson);
        } else {
          entry.reject(new Error(e.data.error || 'STEP WASM Worker execution failed'));
        }
      };
      this.stepWorker.onerror = (err) => {
        const error = new Error(err.message || 'STEP WASM Worker crashed');
        for (const [, p] of this.stepPending) p.reject(error);
        this.stepPending.clear();
        this.stepWorker?.terminate();
        this.stepWorker = null;
      };
    }
    return this.stepWorker;
  }

  private callStepWorker(stepBytes: Uint8Array, requestJson: string): Promise<string> {
    const id = crypto.randomUUID();
    const worker = this.getStepWorker();
    const workerCopy = new Uint8Array(stepBytes);
    return new Promise((resolve, reject) => {
      this.stepPending.set(id, { resolve, reject });
      worker.postMessage(
        {
          id,
          kind: 'unfold_step',
          stepBytes: workerCopy,
          requestJson,
        },
        [workerCopy.buffer],
      );
    });
  }

  async isDwgConversionAvailable(): Promise<boolean> {
    return true;
  }

  async convertDwgPathToDxf(
    dwgPath: string,
    options?: { targetVersion?: string; audit?: boolean },
  ): Promise<DwgConversionAdapterResult> {
    const t0 = performance.now();
    const dwgBytes = await this.files.readBinaryFile(dwgPath);
    const inputBytes = dwgBytes.byteLength;
    const workerCopy = new Uint8Array(dwgBytes);
    const dxfString = await this.callWorker(
      {
        kind: 'dwg',
        bytes: workerCopy,
        targetVersion: options?.targetVersion ?? 'ACAD2018',
        audit: options?.audit ?? true,
      },
      [workerCopy.buffer],
    );
    const origName = (dwgPath.split('/').pop() || 'drawing.dwg').replace(/\.dwg$/i, '.dxf');
    const dxfPath = await this.files.ingestTextFile(origName, dxfString);
    return {
      dxfPath,
      inputBytes,
      outputBytes: new TextEncoder().encode(dxfString).byteLength,
      elapsedMs: Math.round(performance.now() - t0),
    };
  }

  async isStepUnfoldAvailable(): Promise<boolean> {
    return true;
  }

  async unfoldStepAssembly(request: StepUnfoldRequest): Promise<StepUnfoldManifest> {
    const stepBytes = await this.files.readBinaryFile(request.stepFilePath);
    if (stepBytes.byteLength === 0) {
      throw new Error('File STEP rỗng (0 bytes).');
    }
    if (stepBytes.byteLength > MAX_WEB_STEP_BYTES) {
      throw new Error(
        `File STEP (${(stepBytes.byteLength / (1024 * 1024)).toFixed(1)} MB) vượt quá giới hạn 80 MB trên trình duyệt Web. Vui lòng mở bằng bản cài đặt SmartCut Desktop (.EXE) để xử lý lắp ghép lớn tới 250 MB.`,
      );
    }
    if (!hasStepIsoHeader(stepBytes)) {
      throw new Error('Nội dung tệp không có chữ ký chuẩn STEP ISO-10303-21 hợp lệ.');
    }

    const requestJson = JSON.stringify(request);
    let bundleJson: string;
    if (typeof Worker !== 'undefined') {
      bundleJson = await this.callStepWorker(stepBytes, requestJson);
    } else {
      const wasmMod = await loadStepWasmInNodeForTests();
      bundleJson = wasmMod.unfold_step_bytes_wasm(stepBytes, requestJson);
    }

    const parsed = JSON.parse(bundleJson) as RawStepMemoryBundleResponse;
    if (!parsed.ok) {
      throw new Error(parsed.error || 'Lỗi giải trải phẳng mô hình 3D STEP.');
    }

    // Persist emitted DXF and GLB artifacts into WebFileService VFS:
    // - `.glb` 3D preview meshes are stored silently under `vfs://temp-step/...` so transient 3D previews
    //   never trigger CloudSync mutations or consume cloud storage quota.
    // - `.dxf` 2D flat patterns are stored at `vfs://workspace/...` (silently until a quote is saved in SQLite).
    const vfsPathByFileName = new Map<string, string>();
    for (const f of parsed.files) {
      if (f.binary) {
        const rawBytes = decodeBase64ToBytes(f.data);
        if (/\.glb$/i.test(f.name) && typeof this.files.putSilentEntry === 'function') {
          const hash = await sha256Hex(rawBytes);
          const safeName = (f.name.split(/[/\\]/).pop() || 'preview.glb').replace(/[^a-zA-Z0-9._-]/g, '_');
          const vfsPath = `vfs://temp-step/${hash}/${safeName}`;
          await this.files.putSilentEntry(vfsPath, rawBytes);
          vfsPathByFileName.set(f.name, vfsPath);
        } else {
          const vfsPath = await this.files.ingestBinaryFile(f.name, rawBytes);
          vfsPathByFileName.set(f.name, vfsPath);
        }
      } else if (typeof this.files.putSilentEntry === 'function') {
        const textBytes = new TextEncoder().encode(f.data);
        const hash = await sha256Hex(textBytes);
        const safeName = (f.name.split(/[/\\]/).pop() || 'part.dxf').replace(/[^a-zA-Z0-9._-]/g, '_');
        const vfsPath = `vfs://workspace/${hash}/${safeName}`;
        await this.files.putSilentEntry(vfsPath, textBytes);
        vfsPathByFileName.set(f.name, vfsPath);
      } else {
        const vfsPath = await this.files.ingestTextFile(f.name, f.data);
        vfsPathByFileName.set(f.name, vfsPath);
      }
    }

    const manifest = parsed.manifest;
    for (const part of manifest.uniqueParts) {
      if (part.annotatedDxfPath && vfsPathByFileName.has(part.annotatedDxfPath)) {
        part.annotatedDxfPath = vfsPathByFileName.get(part.annotatedDxfPath);
      }
      if (part.cleanCutDxfPath && vfsPathByFileName.has(part.cleanCutDxfPath)) {
        part.cleanCutDxfPath = vfsPathByFileName.get(part.cleanCutDxfPath);
      }
      if (part.previewMeshGlbPath && vfsPathByFileName.has(part.previewMeshGlbPath)) {
        part.previewMeshGlbPath = vfsPathByFileName.get(part.previewMeshGlbPath);
      }
    }

    return manifest;
  }

  async runNestingIntegrated<TInput extends Record<string, unknown>, TOutput>(input: TInput): Promise<TOutput> {
    const jsonInput = String(input.json_input ?? '{}');
    const configPayload = {
      time_limit: input.time_limit ?? 15,
      seed: input.seed,
      use_early_termination: input.use_early_termination ?? true,
      n_workers: 1,
      mode: input.mode,
      multi_bin: input.multi_bin,
      part_spacing: input.part_spacing,
      sheet_margin: input.sheet_margin,
      rotation_mode: input.rotation_mode,
      enable_part_in_hole: input.enable_part_in_hole ?? true,
      enable_hybrid_rect: input.enable_hybrid_rect ?? true,
      enable_pre_pairing: input.enable_pre_pairing ?? true,
      enable_common_line: input.enable_common_line ?? false,
      common_line_kerf_mm: input.common_line_kerf_mm ?? 0,
    };
    const configJson = JSON.stringify(configPayload);
    let rawJson: string;
    if (typeof Worker !== 'undefined') {
      rawJson = await this.callWorker({
        kind: 'nesting',
        jsonInput,
        configJson,
      });
    } else {
      const wasmMod = await loadNestingWasmInNodeForTests();
      rawJson = wasmMod.run_nesting_wasm(jsonInput, configJson);
    }
    const parsed = JSON.parse(rawJson) as RawWasmNestingResult & { error?: string };
    if (parsed.error) {
      throw new Error(parsed.error);
    }
    return mapWasmNestingToDesktopOutput(parsed) as unknown as TOutput;
  }

  cancelActiveNesting(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    for (const [, p] of this.pending) {
      p.reject(new Error('Đã hủy tác vụ xếp phôi'));
    }
    this.pending.clear();

    if (this.stepWorker) {
      this.stepWorker.terminate();
      this.stepWorker = null;
    }
    for (const [, p] of this.stepPending) {
      p.reject(new Error('Đã hủy tác vụ trải phẳng 3D STEP'));
    }
    this.stepPending.clear();
  }
}
