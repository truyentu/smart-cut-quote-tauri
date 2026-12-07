/**
 * Dedicated Module Web Worker for Photo-to-2D-CAD heavy vision & FreeCAD PlaneGCS WASM solves.
 * Keeps React/MUI UI completely responsive while processing full-res 1920×2560 workshop photos.
 */

import type {
  CalibrationConfig,
  DxfExportOptions,
  RgbaImage,
  TraceParams,
  TracePipelineOutput,
} from '../core/types';
import { initCadSolver, traceWorkshopPhoto } from '../core/vision/tracePipeline';

export interface PhotoCadWorkerRequestMessage {
  id: number;
  type: 'trace';
  image: RgbaImage;
  calibration: CalibrationConfig;
  params: TraceParams;
  dxfOptions?: DxfExportOptions;
}

export type PhotoCadWorkerResponseMessage =
  | {
      id: number;
      ok: true;
      output: TracePipelineOutput;
    }
  | {
      id: number;
      ok: false;
      error: string;
    };

interface MinimalWorkerScope {
  onmessage: ((event: MessageEvent<PhotoCadWorkerRequestMessage>) => void) | null;
  postMessage: (message: PhotoCadWorkerResponseMessage) => void;
}

const workerScope = self as unknown as MinimalWorkerScope;

let solverInitPromise: Promise<boolean> | null = null;

function ensureSolverReady(): Promise<boolean> {
  if (!solverInitPromise) {
    solverInitPromise = initCadSolver();
  }
  return solverInitPromise;
}

workerScope.onmessage = async (event: MessageEvent<PhotoCadWorkerRequestMessage>) => {
  const msg = event.data;
  if (!msg || msg.type !== 'trace') return;

  try {
    await ensureSolverReady();
    const output = traceWorkshopPhoto(msg.image, msg.calibration, msg.params, {
      dxfOptions: msg.dxfOptions,
    });
    // Strip heavy debugMasks from worker postMessage payload when unneeded? Keep it light or include as-is;
    // structured clone copies debugMasks quickly (~1 MB) so Mask overlay toggle works in UI!
    workerScope.postMessage({
      id: msg.id,
      ok: true,
      output,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    workerScope.postMessage({
      id: msg.id,
      ok: false,
      error: message,
    });
  }
};
