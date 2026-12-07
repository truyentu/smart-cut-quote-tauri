/**
 * Async RPC Client for the Lazy Photo-to-2D-CAD Web Worker.
 *
 * - Spawns `photoCad.worker.ts` lazily on first trace call in browser/WebView2.
 * - Serializes queued jobs sequentially so multi-photo batches & slider drags never spike RAM.
 * - Supports `AbortSignal` cancellation for superseded slider/caliper edits.
 * - Automatically executes in-process (`initCadSolver` + `traceWorkshopPhoto`) when `typeof Worker === 'undefined'`
 *   (e.g., inside Vitest jsdom/node unit tests).
 */

import type {
  CalibrationConfig,
  DxfExportOptions,
  RgbaImage,
  TraceParams,
  TracePipelineOutput,
} from '../core/types';
import { initCadSolver, traceWorkshopPhoto } from '../core/vision/tracePipeline';
import type {
  PhotoCadWorkerRequestMessage,
  PhotoCadWorkerResponseMessage,
} from './photoCad.worker';

export interface PhotoTraceRequest {
  image: RgbaImage;
  calibration: CalibrationConfig;
  params: TraceParams;
  dxfOptions?: DxfExportOptions;
}

interface PendingJob {
  id: number;
  req: PhotoTraceRequest;
  signal?: AbortSignal;
  resolve: (output: TracePipelineOutput) => void;
  reject: (reason: unknown) => void;
  aborted: boolean;
  cleanupAbort?: () => void;
}

let workerInstance: Worker | null = null;
let nextRequestId = 1;
let activeJob: PendingJob | null = null;
const jobQueue: PendingJob[] = [];

function createAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('Photo trace request aborted', 'AbortError');
  }
  const err = new Error('Photo trace request aborted');
  err.name = 'AbortError';
  return err;
}

function getOrCreateWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('./photoCad.worker.ts', import.meta.url), {
      type: 'module',
      credentials: 'same-origin',
    });
    workerInstance.onmessage = (event: MessageEvent<PhotoCadWorkerResponseMessage>) => {
      const resp = event.data;
      if (!activeJob || resp.id !== activeJob.id) {
        return;
      }
      const job = activeJob;
      activeJob = null;
      job.cleanupAbort?.();
      if (!job.aborted) {
        if (resp.ok) {
          job.resolve(resp.output);
        } else {
          job.reject(new Error(resp.error));
        }
      }
      pumpQueue();
    };
    workerInstance.onerror = (event: ErrorEvent) => {
      const err = new Error(event.message || 'Photo-to-CAD worker error');
      const failed = activeJob;
      activeJob = null;
      if (failed) {
        failed.cleanupAbort?.();
        if (!failed.aborted) failed.reject(err);
      }
      // Reset broken worker instance before pumping next job
      disposeWorkerInternal();
      pumpQueue();
    };
  }
  return workerInstance;
}

function disposeWorkerInternal(): void {
  if (workerInstance) {
    workerInstance.terminate();
    workerInstance = null;
  }
}

function pumpQueue(): void {
  if (activeJob) return;
  while (jobQueue.length > 0) {
    const next = jobQueue.shift()!;
    if (next.aborted || next.signal?.aborted) {
      next.cleanupAbort?.();
      continue;
    }
    activeJob = next;
    try {
      const worker = getOrCreateWorker();
      const payload: PhotoCadWorkerRequestMessage = {
        id: next.id,
        type: 'trace',
        image: next.req.image,
        calibration: next.req.calibration,
        params: next.req.params,
        dxfOptions: next.req.dxfOptions,
      };
      worker.postMessage(payload);
    } catch (err) {
      activeJob = null;
      next.cleanupAbort?.();
      if (!next.aborted) next.reject(err);
      continue;
    }
    return;
  }
}

/**
 * Executes the Photo-to-2D-CAD pipeline off-main-thread via lazy module Web Worker
 * (or directly in-process when `Worker` is unavailable in Vitest/Node).
 */
export async function runPhotoTraceAsync(
  req: PhotoTraceRequest,
  signal?: AbortSignal
): Promise<TracePipelineOutput> {
  if (signal?.aborted) {
    throw createAbortError();
  }

  // Fallback for Vitest (jsdom/node) or environments without Web Workers
  if (typeof Worker === 'undefined') {
    await initCadSolver();
    if (signal?.aborted) {
      throw createAbortError();
    }
    return traceWorkshopPhoto(req.image, req.calibration, req.params, {
      dxfOptions: req.dxfOptions,
    });
  }

  return new Promise<TracePipelineOutput>((resolve, reject) => {
    const job: PendingJob = {
      id: nextRequestId++,
      req,
      signal,
      resolve,
      reject,
      aborted: false,
    };

    if (signal) {
      const onAbort = () => {
        if (job.aborted) return;
        job.aborted = true;
        job.cleanupAbort?.();
        // Remove immediately if still queued
        const qIdx = jobQueue.indexOf(job);
        if (qIdx >= 0) {
          jobQueue.splice(qIdx, 1);
        }
        reject(createAbortError());
      };
      signal.addEventListener('abort', onAbort, { once: true });
      job.cleanupAbort = () => signal.removeEventListener('abort', onAbort);
    }

    jobQueue.push(job);
    pumpQueue();
  });
}

/**
 * Terminates the lazy Photo-to-CAD Web Worker and rejects any queued jobs (call on modal unmount/dispose).
 */
export function disposePhotoCadWorker(): void {
  const abortErr = createAbortError();
  if (activeJob) {
    const job = activeJob;
    activeJob = null;
    job.aborted = true;
    job.cleanupAbort?.();
    job.reject(abortErr);
  }
  while (jobQueue.length > 0) {
    const job = jobQueue.shift()!;
    job.aborted = true;
    job.cleanupAbort?.();
    job.reject(abortErr);
  }
  disposeWorkerInternal();
}
