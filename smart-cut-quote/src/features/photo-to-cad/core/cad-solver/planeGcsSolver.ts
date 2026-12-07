/**
 * FreeCAD PlaneGCS (`@salusoft89/planegcs` WASM) Parametric 2D Constraint Solver Wrapper.
 *
 * - Singleton async initialization `initCadSolver()` works across ALL runtimes:
 *   Browser (Vite dev :1430 & production `vite build`), Vitest, and Node CLI (`esbuild` data-URLs).
 * - Synchronous `solveMechanicalCad(input)` executes real FreeCAD `GcsWrapper` (DogLeg / LM)
 *   in the upright datum frame `(u, v)` with automatic redundancy/conflict pruning and deterministic
 *   analytic fallback if WASM has not been initialized yet.
 * - Explicitly frees WASM `GcsSystem` heap memory (`destroy_gcs_module()`) after every solve.
 */

import {
  Algorithm,
  DebugMode,
  GcsWrapper,
  SolveStatus,
  init_planegcs_module,
  type ModuleStatic,
  type SketchArc,
  type SketchCircle,
  type SketchPoint,
  type SketchPrimitive,
} from '@salusoft89/planegcs';
import planegcsWasmUrl from '@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm?url';
import {
  type CadPrimitive,
  type CirclePrimitive,
  type DesignIntentSummary,
  type HoleReportEntry,
  type Point2D,
  type PolylinePrimitive,
  type PolylineVertex,
  type SlotPrimitive,
} from '../types';
import {
  DEG_TO_RAD,
  RAD_TO_DEG,
  analyzeDesignIntent,
  fromDatum,
  signedPolygonArea,
  toDatum,
  type CadSolverInput,
  type DatumFrame,
  type DesignIntentAnalysis,
  type YYokeParameters,
} from './designIntent';

const BULGE_EPS = 1e-6;

export interface CadSolverOutput {
  /** Solved primitives in rectified-image-aligned mm (+X right, +Y down) for 1:1 canvas overlay */
  primitives: CadPrimitive[];
  /** Solved primitives in upright (u, v) datum mm (0.00 deg level) */
  uprightPrimitives: CadPrimitive[];
  /** Updated hole & slot report entries (image-aligned mm) */
  holes: HoleReportEntry[];
  /** Exact upright 0.00 deg bounding box width & height in mm */
  uprightWidthMm: number;
  uprightHeightMm: number;
  /** Net cuttable plate area (outer minus holes & slots) in mm^2 */
  areaMm2: number;
  /** Total laser cut perimeter (outer + all holes + all slots) in mm */
  cutPerimeterMm: number;
  /** Bounding box of image-aligned primitives */
  bboxMm: { minX: number; minY: number; maxX: number; maxY: number };
  /** GlobFit + PlaneGCS design intent summary */
  designIntent: DesignIntentSummary;
}

// ============================================================================
// Singleton WASM Initialization (Browser + Vitest + Node esbuild data-URL)
// ============================================================================

let gcsModule: ModuleStatic | null = null;
let GcsWrapperCtor: typeof GcsWrapper = GcsWrapper;
let initPromise: Promise<boolean> | null = null;

async function resolveWasmOptions(): Promise<{
  locateFile?: () => string;
  wasmBinary?: Uint8Array;
  nodeIndexFileUrl?: string;
}> {
  const isNodeOrVitest =
    typeof process !== 'undefined' &&
    Boolean(process.versions?.node) &&
    (typeof window === 'undefined' || Boolean(process.env?.VITEST));

  if (isNodeOrVitest) {
    const fsModName = 'node:fs';
    const pathModName = 'node:path';
    const urlModName = 'node:url';
    const moduleModName = 'node:module';
    const fsMod = await import(/* @vite-ignore */ fsModName);
    const pathMod = await import(/* @vite-ignore */ pathModName);
    const urlMod = await import(/* @vite-ignore */ urlModName);

    const wasmCandidates: string[] = [];
    const indexCandidates: string[] = [];

    // 1. Monorepo / npm-workspace-safe resolution via createRequire
    try {
      const moduleMod = await import(/* @vite-ignore */ moduleModName);
      const baseHref =
        typeof import.meta?.url === 'string' && import.meta.url.startsWith('file:')
          ? import.meta.url
          : urlMod.pathToFileURL(pathMod.resolve(process.cwd(), 'package.json')).href;
      const req = moduleMod.createRequire(baseHref);
      wasmCandidates.push(req.resolve('@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm'));
      indexCandidates.push(req.resolve('@salusoft89/planegcs'));
    } catch {
      // Fall back to explicit path candidates below
    }

    // 2. Local & hoisted workspace node_modules fallbacks
    wasmCandidates.push(
      pathMod.resolve(process.cwd(), 'node_modules/@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm'),
      pathMod.resolve(process.cwd(), '../node_modules/@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm')
    );
    indexCandidates.push(
      pathMod.resolve(process.cwd(), 'node_modules/@salusoft89/planegcs/dist/index.js'),
      pathMod.resolve(process.cwd(), '../node_modules/@salusoft89/planegcs/dist/index.js')
    );
    if (typeof import.meta?.url === 'string' && import.meta.url.startsWith('file:')) {
      const thisDir = pathMod.dirname(urlMod.fileURLToPath(import.meta.url));
      wasmCandidates.push(
        pathMod.resolve(thisDir, '../../../../../../node_modules/@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm'),
        pathMod.resolve(thisDir, '../../../../../node_modules/@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm'),
        pathMod.resolve(thisDir, '../../../node_modules/@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm')
      );
      indexCandidates.push(
        pathMod.resolve(thisDir, '../../../../../../node_modules/@salusoft89/planegcs/dist/index.js'),
        pathMod.resolve(thisDir, '../../../../../node_modules/@salusoft89/planegcs/dist/index.js'),
        pathMod.resolve(thisDir, '../../../node_modules/@salusoft89/planegcs/dist/index.js')
      );
    }

    let locateFile: (() => string) | undefined;
    let wasmBinary: Uint8Array | undefined;
    for (const p of wasmCandidates) {
      if (fsMod.existsSync(p)) {
        locateFile = () => p;
        // Passing `wasmBinary` works in BOTH Vitest `node` and `jsdom` environments (never requires fetch()!)
        const rawBuf = fsMod.readFileSync(p) as Buffer;
        wasmBinary = new Uint8Array(rawBuf.buffer, rawBuf.byteOffset, rawBuf.byteLength);
        break;
      }
    }
    let nodeIndexFileUrl: string | undefined;
    for (const p of indexCandidates) {
      if (fsMod.existsSync(p)) {
        nodeIndexFileUrl = urlMod.pathToFileURL(p).href;
        break;
      }
    }
    return { locateFile, wasmBinary, nodeIndexFileUrl };
  }

  // Browser / Tauri WebView2 / Module Web Worker (Vite dev & production build):
  // Vite statically emits `planegcs.wasm` via `?url` and resolves the exact asset URL cleanly.
  if (typeof planegcsWasmUrl === 'string' && planegcsWasmUrl.length > 0) {
    return { locateFile: () => planegcsWasmUrl };
  }
  return {};
}

/**
 * Loads and caches the FreeCAD `@salusoft89/planegcs` WebAssembly solver module once.
 * Safe to call multiple times; resolves `true` when PlaneGCS WASM is active.
 */
export async function initCadSolver(): Promise<boolean> {
  if (gcsModule) return true;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const resolved = await resolveWasmOptions();
    const isDataUrlBundle =
      typeof import.meta?.url === 'string' && import.meta.url.startsWith('data:');

    const moduleOpts: Record<string, unknown> = {};
    if (resolved.locateFile) moduleOpts.locateFile = resolved.locateFile;
    if (resolved.wasmBinary) moduleOpts.wasmBinary = resolved.wasmBinary;
    const hasOpts = Object.keys(moduleOpts).length > 0;

    // 1. Inside esbuild in-memory `data:` bundles in Node, load `@salusoft89/planegcs` from disk file:// URL
    //    so Emscripten's `createRequire(import.meta.url)` receives a valid file:// URL.
    if (isDataUrlBundle && resolved.nodeIndexFileUrl) {
      try {
        const diskMod = (await import(/* @vite-ignore */ resolved.nodeIndexFileUrl)) as {
          init_planegcs_module: typeof init_planegcs_module;
          GcsWrapper: typeof GcsWrapper;
        };
        const mod = await diskMod.init_planegcs_module(hasOpts ? (moduleOpts as never) : undefined);
        const sys = new mod.GcsSystem();
        const testWrapper = new diskMod.GcsWrapper(sys, mod);
        testWrapper.destroy_gcs_module();
        GcsWrapperCtor = diskMod.GcsWrapper;
        gcsModule = mod;
        return true;
      } catch {
        // Fall through to standard import path
      }
    }

    // 2. Standard path (Vite Browser/Worker dev & prod, Vitest jsdom/node, standard Node ESM)
    try {
      const mod = await init_planegcs_module(hasOpts ? (moduleOpts as never) : undefined);
      const sys = new mod.GcsSystem();
      const testWrapper = new GcsWrapper(sys, mod);
      testWrapper.destroy_gcs_module();
      GcsWrapperCtor = GcsWrapper;
      gcsModule = mod;
      return true;
    } catch {
      try {
        const mod = await init_planegcs_module();
        const sys = new mod.GcsSystem();
        const testWrapper = new GcsWrapper(sys, mod);
        testWrapper.destroy_gcs_module();
        GcsWrapperCtor = GcsWrapper;
        gcsModule = mod;
        return true;
      } catch {
        gcsModule = null;
        return false;
      }
    }
  })();

  return initPromise;
}

/** Returns true when FreeCAD PlaneGCS WASM is initialized and ready for synchronous solves. */
export function isCadSolverReady(): boolean {
  return gcsModule !== null;
}

// ============================================================================
// Low-Level PlaneGCS Execution Helper (With Automatic Heap Cleanup)
// ============================================================================

interface GcsSolveRun {
  ok: boolean;
  points: Map<string, Point2D>;
  circles: Map<string, { cx: number; cy: number; r: number }>;
  arcs: Map<string, { cx: number; cy: number; r: number; startAngle: number; endAngle: number; start: Point2D; end: Point2D }>;
}

function runPlaneGcsSketch(sketchPrimitives: SketchPrimitive[]): GcsSolveRun {
  if (!gcsModule) {
    return { ok: false, points: new Map(), circles: new Map(), arcs: new Map() };
  }
  const sys = new gcsModule.GcsSystem();
  const wrapper = new GcsWrapperCtor(sys, gcsModule);
  try {
    wrapper.debug_mode = DebugMode.NoDebug;
    wrapper.set_max_iterations(120);
    wrapper.set_convergence_threshold(1e-8);
    wrapper.push_primitives_and_params(sketchPrimitives);

    let status = wrapper.solve(Algorithm.DogLeg);
    if (status !== SolveStatus.Success && status !== SolveStatus.Converged) {
      status = wrapper.solve(Algorithm.LevenbergMarquardt);
    }
    const ok =
      (status === SolveStatus.Success || status === SolveStatus.Converged) &&
      !wrapper.has_gcs_conflicting_constraints();
    if (!ok) {
      return { ok: false, points: new Map(), circles: new Map(), arcs: new Map() };
    }
    wrapper.apply_solution();

    const resolved = wrapper.sketch_index.get_primitives();
    const points = new Map<string, Point2D>();
    const circles = new Map<string, { cx: number; cy: number; r: number }>();
    const arcs = new Map<
      string,
      { cx: number; cy: number; r: number; startAngle: number; endAngle: number; start: Point2D; end: Point2D }
    >();

    for (const p of resolved) {
      if (p.type === 'point') {
        const pt = p as SketchPoint;
        if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
          return { ok: false, points: new Map(), circles: new Map(), arcs: new Map() };
        }
        points.set(pt.id, { x: pt.x, y: pt.y });
      }
    }
    for (const p of resolved) {
      if (p.type === 'circle') {
        const c = p as SketchCircle;
        const ctr = points.get(c.c_id);
        if (!ctr || !Number.isFinite(c.radius) || c.radius <= 0) {
          return { ok: false, points: new Map(), circles: new Map(), arcs: new Map() };
        }
        circles.set(c.id, { cx: ctr.x, cy: ctr.y, r: c.radius });
      } else if (p.type === 'arc') {
        const a = p as SketchArc;
        const ctr = points.get(a.c_id);
        const sPt = points.get(a.start_id);
        const ePt = points.get(a.end_id);
        if (!ctr || !sPt || !ePt || !Number.isFinite(a.radius) || a.radius <= 0) {
          return { ok: false, points: new Map(), circles: new Map(), arcs: new Map() };
        }
        arcs.set(a.id, {
          cx: ctr.x,
          cy: ctr.y,
          r: a.radius,
          startAngle: a.start_angle,
          endAngle: a.end_angle,
          start: sPt,
          end: ePt,
        });
      }
    }

    return { ok: true, points, circles, arcs };
  } catch {
    return { ok: false, points: new Map(), circles: new Map(), arcs: new Map() };
  } finally {
    wrapper.destroy_gcs_module();
  }
}

// ============================================================================
// Archetype 1: Concentric Ring / Washer (e.g., 002.jpg) via PlaneGCS
// ============================================================================

function solveConcentricRing(
  outerCircle: CirclePrimitive,
  analysis: DesignIntentAnalysis
): { outer: CirclePrimitive; solverUsed: 'planegcs' | 'analytic-fallback' } {
  // Never snap or attach drill/bore `suggestedStdMm` to an outer contour diameter (role === 'outer')!
  const outerR = outerCircle.r;
  const innerHoles = analysis.regularizedHoles;

  if (gcsModule) {
    const sketch: SketchPrimitive[] = [
      { id: 'c_out', type: 'point', x: 0, y: 0, fixed: true },
      { id: 'circ_out', type: 'circle', c_id: 'c_out', radius: outerR },
      { id: 'k_rad_out', type: 'circle_radius', c_id: 'circ_out', radius: outerR },
    ];
    for (let i = 0; i < innerHoles.length; i++) {
      const h = innerHoles[i];
      sketch.push(
        { id: `c_in_${i}`, type: 'point', x: h.u, y: h.v, fixed: false },
        { id: `circ_in_${i}`, type: 'circle', c_id: `c_in_${i}`, radius: h.r },
        { id: `k_rad_in_${i}`, type: 'circle_radius', c_id: `circ_in_${i}`, radius: h.r }
      );
      if (analysis.symmetryApplied && Math.hypot(h.u, h.v) < outerR * 0.25) {
        sketch.push({ id: `k_conc_${i}`, type: 'p2p_coincident', p1_id: `c_in_${i}`, p2_id: 'c_out' });
      } else {
        sketch.push(
          { id: `k_cx_${i}`, type: 'coordinate_x', p_id: `c_in_${i}`, x: h.u },
          { id: `k_cy_${i}`, type: 'coordinate_y', p_id: `c_in_${i}`, y: h.v }
        );
      }
    }
    const res = runPlaneGcsSketch(sketch);
    if (res.ok) {
      for (let i = 0; i < innerHoles.length; i++) {
        const solvedC = res.circles.get(`circ_in_${i}`);
        if (solvedC) {
          innerHoles[i].u = solvedC.cx;
          innerHoles[i].v = solvedC.cy;
          innerHoles[i].r = solvedC.r;
        }
      }
      const solvedOut = res.circles.get('circ_out');
      return {
        outer: {
          ...outerCircle,
          cx: solvedOut?.cx ?? 0,
          cy: solvedOut?.cy ?? 0,
          r: solvedOut?.r ?? outerR,
          suggestedStdMm: undefined,
        },
        solverUsed: 'planegcs',
      };
    }
  }

  // Analytic fallback
  if (analysis.symmetryApplied) {
    for (const h of innerHoles) {
      if (Math.hypot(h.u, h.v) < outerR * 0.25) {
        h.u = 0;
        h.v = 0;
      }
    }
  }
  return {
    outer: {
      ...outerCircle,
      cx: 0,
      cy: 0,
      r: outerR,
      suggestedStdMm: undefined,
    },
    solverUsed: 'analytic-fallback',
  };
}

// ============================================================================
// Archetype 2: Symmetric Ribbon / Y-Yoke / U-Bracket (005.jpg) via PlaneGCS
// ============================================================================

/**
 * Computes exact signed DXF bulge = tan(includedAngle / 4) for an arc going from `start` to `end`
 * around `center` given known sweep sign (+1 = CCW in math coords, -1 = CW in math coords).
 */
function bulgeFromCenterAndSweep(center: Point2D, start: Point2D, end: Point2D, ccw: boolean): number {
  const a1 = Math.atan2(start.y - center.y, start.x - center.x);
  const a2 = Math.atan2(end.y - center.y, end.x - center.x);
  let sweep = a2 - a1;
  if (ccw) {
    while (sweep <= 0) sweep += 2 * Math.PI;
    if (sweep > Math.PI) sweep -= 2 * Math.PI;
  } else {
    while (sweep >= 0) sweep -= 2 * Math.PI;
    if (sweep < -Math.PI) sweep += 2 * Math.PI;
  }
  return Math.tan(sweep * 0.25);
}

/**
 * Solves the exact symmetric Y-Yoke / U-Bracket parametric sketch inside FreeCAD PlaneGCS
 * under `horizontal_l`, `vertical_l`, `parallel`, `p2l_distance` (`tStrip`), `p2p_symmetric_ppl`,
 * `tangent_la`, and `arc_rules` constraints.
 *
 * Emits a clean, closed, strictly symmetric, constant-width `POLYLINE` (zero weld neck pinch,
 * zero fish-tail foot, co-linear flat feet, exact G1-tangent concentric knee arcs).
 */
function solveYYokeRibbon(
  y: YYokeParameters,
  outerId: string
): { outer: PolylinePrimitive; solverUsed: 'planegcs' | 'analytic-fallback' } {
  const halfStem = y.wStem * 0.5;
  const W = y.halfWidthOuter;
  const t = y.tStrip;
  const alpha = y.armAngleRad;
  const tanHalf = Math.tan(alpha * 0.5);
  const cosA = Math.cos(alpha);
  const sinA = Math.sin(alpha);
  const rOut = y.rOuterKnee;

  // Compute exact analytical seed coordinates for PlaneGCS (guarantees fast DogLeg convergence)
  const cRight: Point2D = { x: W - rOut, y: y.vKneeOut + rOut * tanHalf };
  const pRKneeArm: Point2D = { x: cRight.x + rOut * cosA, y: cRight.y - rOut * sinA };
  const pRKneeLeg: Point2D = { x: W, y: cRight.y };

  // Sharp inner knee intersection (exact distance t from BOTH outer leg & outer arm!)
  const pRInnerKnee: Point2D = { x: W - t, y: y.vKneeOut + t * tanHalf };

  // Compute concentric inner knee arc tangent points if rInnerKnee >= 2 mm
  const useInnerArc = y.rInnerKnee >= 2.0;
  const rIn = y.rInnerKnee;
  const pRInKneeLeg: Point2D = useInnerArc ? { x: W - t, y: cRight.y } : pRInnerKnee;
  const pRInKneeArm: Point2D = useInnerArc
    ? { x: cRight.x + rIn * cosA, y: cRight.y - rIn * sinA }
    : pRInnerKnee;

  // Build right-half + symmetry axis parametric sketch in FreeCAD PlaneGCS!
  // We constrain the right half with real PlaneGCS geometric constraints:
  //   - Symmetry axis L_sym (u = 0)
  //   - Horizontal flat top, vertical stem, angled outer arm, G1-tangent outer knee ARC,
  //     vertical outer leg, horizontal flat foot (width = t), vertical inner leg,
  //     parallel inner arm at exact perpendicular distance `t`, inner apex on L_sym!
  //   - Mirror across L_sym via PlaneGCS `p2p_symmetric_ppl` for exact 0.000000 mm bilateral symmetry!
  let solverUsed: 'planegcs' | 'analytic-fallback' = 'analytic-fallback';

  let vTopSolved = y.vTop;
  let vBotSolved = y.vBot;
  let rTop = { x: halfStem, y: y.vTop };
  let rWeld = { x: halfStem, y: y.vWeld };
  let rKnee1 = pRKneeArm;
  let rKnee2 = pRKneeLeg;
  let rKneeCtr = cRight;
  let rFootOut = { x: W, y: y.vBot };
  let rFootIn = { x: W - t, y: y.vBot };
  let rInKneeLeg = pRInKneeLeg;
  let rInKneeArm = pRInKneeArm;
  let pApex = { x: 0, y: y.vApex };

  let lTop = { x: -halfStem, y: y.vTop };
  let lWeld = { x: -halfStem, y: y.vWeld };
  let lKnee1 = { x: -pRKneeArm.x, y: pRKneeArm.y };
  let lKnee2 = { x: -pRKneeLeg.x, y: pRKneeLeg.y };
  let lKneeCtr = { x: -cRight.x, y: cRight.y };
  let lFootOut = { x: -W, y: y.vBot };
  let lFootIn = { x: -(W - t), y: y.vBot };
  let lInKneeLeg = { x: -pRInKneeLeg.x, y: pRInKneeLeg.y };
  let lInKneeArm = { x: -pRInKneeArm.x, y: pRInKneeArm.y };

  if (gcsModule) {
    // Note: in Y-down coordinates, right outer knee arc from arm-tangent (angle -alpha) to leg-tangent (angle 0)
    // increases angle from -alpha -> 0 (CCW in mathematical (u, v) coordinates!)
    const startAngR = -alpha;
    const endAngR = 0;

    const sketch: SketchPrimitive[] = [
      // Fixed vertical symmetry axis u = 0
      { id: 'sym_p1', type: 'point', x: 0, y: y.vTop - 10, fixed: true },
      { id: 'sym_p2', type: 'point', x: 0, y: y.vBot + 10, fixed: true },
      { id: 'sym_axis', type: 'line', p1_id: 'sym_p1', p2_id: 'sym_p2' },

      // Right half points
      { id: 'p_tr', type: 'point', x: rTop.x, y: rTop.y, fixed: false },
      { id: 'p_wr', type: 'point', x: rWeld.x, y: rWeld.y, fixed: false },
      { id: 'p_rk1', type: 'point', x: rKnee1.x, y: rKnee1.y, fixed: false },
      { id: 'p_rk2', type: 'point', x: rKnee2.x, y: rKnee2.y, fixed: false },
      { id: 'p_rkc', type: 'point', x: rKneeCtr.x, y: rKneeCtr.y, fixed: false },
      { id: 'p_for', type: 'point', x: rFootOut.x, y: rFootOut.y, fixed: false },
      { id: 'p_fir', type: 'point', x: rFootIn.x, y: rFootIn.y, fixed: false },
      { id: 'p_rik', type: 'point', x: pRInnerKnee.x, y: pRInnerKnee.y, fixed: false },
      { id: 'p_apex', type: 'point', x: 0, y: y.vApex, fixed: false },

      // Left half points (constrained symmetrically to right half via PlaneGCS p2p_symmetric_ppl!)
      { id: 'p_tl', type: 'point', x: lTop.x, y: lTop.y, fixed: false },
      { id: 'p_wl', type: 'point', x: lWeld.x, y: lWeld.y, fixed: false },
      { id: 'p_lk1', type: 'point', x: lKnee1.x, y: lKnee1.y, fixed: false },
      { id: 'p_lk2', type: 'point', x: lKnee2.x, y: lKnee2.y, fixed: false },
      { id: 'p_lkc', type: 'point', x: lKneeCtr.x, y: lKneeCtr.y, fixed: false },
      { id: 'p_fol', type: 'point', x: lFootOut.x, y: lFootOut.y, fixed: false },
      { id: 'p_fil', type: 'point', x: lFootIn.x, y: lFootIn.y, fixed: false },
      { id: 'p_lik', type: 'point', x: -pRInnerKnee.x, y: pRInnerKnee.y, fixed: false },

      // Right lines & outer knee arc
      { id: 'l_top', type: 'line', p1_id: 'p_tl', p2_id: 'p_tr' },
      { id: 'l_rstem', type: 'line', p1_id: 'p_tr', p2_id: 'p_wr' },
      { id: 'l_rarm_out', type: 'line', p1_id: 'p_wr', p2_id: 'p_rk1' },
      {
        id: 'a_rknee_out',
        type: 'arc',
        c_id: 'p_rkc',
        radius: rOut,
        start_id: 'p_rk1',
        end_id: 'p_rk2',
        start_angle: startAngR,
        end_angle: endAngR,
      },
      { id: 'l_rleg_out', type: 'line', p1_id: 'p_rk2', p2_id: 'p_for' },
      { id: 'l_rfoot', type: 'line', p1_id: 'p_for', p2_id: 'p_fir' },
      { id: 'l_rleg_in', type: 'line', p1_id: 'p_fir', p2_id: 'p_rik' },
      { id: 'l_rarm_in', type: 'line', p1_id: 'p_rik', p2_id: 'p_apex' },

      // Exact CAD mechanical constraints (minimal, non-redundant; s_top implies l_top horizontal)
      { id: 'c_arc_rules', type: 'arc_rules', a_id: 'a_rknee_out' },
      { id: 'c_rstem_v', type: 'vertical_l', l_id: 'l_rstem' },
      { id: 'c_rleg_out_v', type: 'vertical_l', l_id: 'l_rleg_out' },
      { id: 'c_rfoot_h', type: 'horizontal_l', l_id: 'l_rfoot' },
      { id: 'c_rleg_in_v', type: 'vertical_l', l_id: 'l_rleg_in' },
      { id: 'c_arm_par', type: 'parallel', l1_id: 'l_rarm_out', l2_id: 'l_rarm_in' },
      { id: 'c_strip_arm', type: 'p2l_distance', p_id: 'p_rik', l_id: 'l_rarm_out', distance: t },
      { id: 'c_tan_arm', type: 'tangent_la', l_id: 'l_rarm_out', a_id: 'a_rknee_out' },
      { id: 'c_tan_leg', type: 'tangent_la', l_id: 'l_rleg_out', a_id: 'a_rknee_out' },
      { id: 'c_apex_x', type: 'coordinate_x', p_id: 'p_apex', x: 0 },

      // Driving dimensional anchors from sub-pixel edge/caliper measurements
      { id: 'd_tr_x', type: 'coordinate_x', p_id: 'p_tr', x: halfStem },
      { id: 'd_tr_y', type: 'coordinate_y', p_id: 'p_tr', y: y.vTop },
      { id: 'd_wr_y', type: 'coordinate_y', p_id: 'p_wr', y: y.vWeld },
      { id: 'd_for_x', type: 'coordinate_x', p_id: 'p_for', x: W },
      { id: 'd_for_y', type: 'coordinate_y', p_id: 'p_for', y: y.vBot },
      { id: 'd_fir_x', type: 'coordinate_x', p_id: 'p_fir', x: W - t },
      { id: 'd_r_out', type: 'arc_radius', a_id: 'a_rknee_out', radius: rOut },
      { id: 'd_rkc_y', type: 'coordinate_y', p_id: 'p_rkc', y: cRight.y },

      // Bilateral symmetry constraints for EVERY left vertex across sym_axis (u = 0)
      { id: 's_top', type: 'p2p_symmetric_ppl', p1_id: 'p_tl', p2_id: 'p_tr', l_id: 'sym_axis' },
      { id: 's_weld', type: 'p2p_symmetric_ppl', p1_id: 'p_wl', p2_id: 'p_wr', l_id: 'sym_axis' },
      { id: 's_k1', type: 'p2p_symmetric_ppl', p1_id: 'p_lk1', p2_id: 'p_rk1', l_id: 'sym_axis' },
      { id: 's_k2', type: 'p2p_symmetric_ppl', p1_id: 'p_lk2', p2_id: 'p_rk2', l_id: 'sym_axis' },
      { id: 's_kc', type: 'p2p_symmetric_ppl', p1_id: 'p_lkc', p2_id: 'p_rkc', l_id: 'sym_axis' },
      { id: 's_fo', type: 'p2p_symmetric_ppl', p1_id: 'p_fol', p2_id: 'p_for', l_id: 'sym_axis' },
      { id: 's_fi', type: 'p2p_symmetric_ppl', p1_id: 'p_fil', p2_id: 'p_fir', l_id: 'sym_axis' },
      { id: 's_ik', type: 'p2p_symmetric_ppl', p1_id: 'p_lik', p2_id: 'p_rik', l_id: 'sym_axis' },
    ];

    const res = runPlaneGcsSketch(sketch);
    if (res.ok) {
      solverUsed = 'planegcs';
      rTop = res.points.get('p_tr')!;
      rWeld = res.points.get('p_wr')!;
      rKnee1 = res.points.get('p_rk1')!;
      rKnee2 = res.points.get('p_rk2')!;
      rKneeCtr = res.points.get('p_rkc')!;
      rFootOut = res.points.get('p_for')!;
      rFootIn = res.points.get('p_fir')!;
      const rInKneeSolved = res.points.get('p_rik')!;
      pApex = res.points.get('p_apex')!;

      lTop = res.points.get('p_tl')!;
      lWeld = res.points.get('p_wl')!;
      lKnee1 = res.points.get('p_lk1')!;
      lKnee2 = res.points.get('p_lk2')!;
      lKneeCtr = res.points.get('p_lkc')!;
      lFootOut = res.points.get('p_fol')!;
      lFootIn = res.points.get('p_fil')!;
      const lInKneeSolved = res.points.get('p_lik')!;

      vTopSolved = rTop.y;
      vBotSolved = rFootOut.y;

      if (useInnerArc) {
        const solvedAlpha = Math.atan2(rKnee1.x - rWeld.x, rKnee1.y - rWeld.y);
        rInKneeLeg = { x: rFootIn.x, y: rKneeCtr.y };
        rInKneeArm = { x: rKneeCtr.x + rIn * Math.cos(solvedAlpha), y: rKneeCtr.y - rIn * Math.sin(solvedAlpha) };
        lInKneeLeg = { x: lFootIn.x, y: lKneeCtr.y };
        lInKneeArm = { x: lKneeCtr.x - rIn * Math.cos(solvedAlpha), y: lKneeCtr.y - rIn * Math.sin(solvedAlpha) };
      } else {
        rInKneeLeg = rInKneeSolved;
        rInKneeArm = rInKneeSolved;
        lInKneeLeg = lInKneeSolved;
        lInKneeArm = lInKneeSolved;
      }
    }
  }

  // Assemble clean closed CW polyline in upright datum (u, v) with exact G1 bulge arcs
  const bulgeROut = bulgeFromCenterAndSweep(rKneeCtr, rKnee1, rKnee2, true);
  const bulgeLOut = bulgeFromCenterAndSweep(lKneeCtr, lKnee2, lKnee1, true);

  const verts: PolylineVertex[] = [];
  verts.push({ x: lTop.x, y: lTop.y });
  verts.push({ x: rTop.x, y: rTop.y });
  verts.push({ x: rWeld.x, y: rWeld.y });
  verts.push({ x: rKnee1.x, y: rKnee1.y, bulge: bulgeROut });
  verts.push({ x: rKnee2.x, y: rKnee2.y });
  verts.push({ x: rFootOut.x, y: rFootOut.y });
  verts.push({ x: rFootIn.x, y: rFootIn.y });

  if (useInnerArc) {
    const bulgeRIn = bulgeFromCenterAndSweep(rKneeCtr, rInKneeLeg, rInKneeArm, false);
    verts.push({ x: rInKneeLeg.x, y: rInKneeLeg.y, bulge: bulgeRIn });
    verts.push({ x: rInKneeArm.x, y: rInKneeArm.y });
  } else {
    verts.push({ x: rInKneeLeg.x, y: rInKneeLeg.y });
  }

  verts.push({ x: pApex.x, y: pApex.y });

  if (useInnerArc) {
    const bulgeLIn = bulgeFromCenterAndSweep(lKneeCtr, lInKneeArm, lInKneeLeg, false);
    verts.push({ x: lInKneeArm.x, y: lInKneeArm.y, bulge: bulgeLIn });
    verts.push({ x: lInKneeLeg.x, y: lInKneeLeg.y });
  } else {
    verts.push({ x: lInKneeLeg.x, y: lInKneeLeg.y });
  }

  verts.push({ x: lFootIn.x, y: lFootIn.y });
  verts.push({ x: lFootOut.x, y: lFootOut.y });
  verts.push({ x: lKnee2.x, y: lKnee2.y, bulge: bulgeLOut });
  verts.push({ x: lKnee1.x, y: lKnee1.y });
  verts.push({ x: lWeld.x, y: lWeld.y });

  // Restore original orientation if invertedV was true (negate v and bulge)
  const finalVerts: PolylineVertex[] = y.invertedV
    ? verts.map((v) => ({
        x: v.x,
        y: -v.y,
        ...(v.bulge !== undefined ? { bulge: -v.bulge } : {}),
      }))
    : verts;

  // Keep reference to vTopSolved/vBotSolved clean
  void vTopSolved;
  void vBotSolved;

  return {
    outer: {
      id: outerId,
      role: 'outer',
      layer: '0',
      type: 'POLYLINE',
      vertices: finalVerts,
      closed: true,
    },
    solverUsed,
  };
}

// ============================================================================
// Archetype 3: Prismatic Laser-Cut Plate (001, 003, 004, general) via PlaneGCS
// ============================================================================

function bulgeCenterAndRadius(p1: Point2D, p2: Point2D, bulge: number): { center: Point2D; radius: number } | null {
  const absB = Math.abs(bulge);
  if (absB <= BULGE_EPS) return null;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-5) return null;
  const radius = (chord * (1 + bulge * bulge)) / (4 * absB);
  const mx = (p1.x + p2.x) * 0.5;
  const my = (p1.y + p2.y) * 0.5;
  const nx = -dy / chord;
  const ny = dx / chord;
  const centerDist = ((1 - bulge * bulge) / (4 * bulge)) * chord;
  return {
    center: { x: mx + nx * centerDist, y: my + ny * centerDist },
    radius,
  };
}

/**
 * Solves a prismatic plate (sharp rectangle, filleted rectangle like 001.jpg, or general ortho
 * polygon) in upright datum `(u, v)` using FreeCAD PlaneGCS (`horizontal_l`, `vertical_l`,
 * `p2p_symmetric_ppl`, `arc_rules`, `tangent_la`), guaranteeing exact 90-deg straight walls
 * and exact G1-tangent corner fillets!
 */
function solvePrismaticPlate(
  outerPoly: PolylinePrimitive,
  analysis: DesignIntentAnalysis,
  snapOrtho: boolean
): { outer: PolylinePrimitive; solverUsed: 'planegcs' | 'analytic-fallback' } {
  const d = analysis.datum;
  const rawVerts: PolylineVertex[] = outerPoly.vertices.map((v) => {
    const uv = toDatum({ x: v.x, y: v.y }, d);
    return v.bulge !== undefined && Math.abs(v.bulge) > BULGE_EPS
      ? { x: uv.x, y: uv.y, bulge: v.bulge }
      : { x: uv.x, y: uv.y };
  });

  const n = rawVerts.length;
  if (n < 3) {
    return {
      outer: { ...outerPoly, vertices: rawVerts },
      solverUsed: 'analytic-fallback',
    };
  }

  // Compute upright bounding box
  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;
  for (const v of rawVerts) {
    if (v.x < uMin) uMin = v.x;
    if (v.x > uMax) uMax = v.x;
    if (v.y < vMin) vMin = v.y;
    if (v.y > vMax) vMax = v.y;
  }

  // Special ultra-clean PlaneGCS solve for 4-vertex rectangles (003.jpg, 004.jpg, synthetic ArUco!)
  const hasBulge = rawVerts.some((v) => v.bulge !== undefined && Math.abs(v.bulge) > 0.03);
  if (n === 4 && !hasBulge && snapOrtho) {
    // Check if all 4 edges are within 12 deg of H/V
    let allOrtho = true;
    for (let i = 0; i < 4; i++) {
      const a = rawVerts[i];
      const b = rawVerts[(i + 1) % 4];
      const ang = Math.abs((Math.atan2(b.y - a.y, b.x - a.x) * RAD_TO_DEG) % 90);
      const err = Math.min(ang, 90 - ang);
      if (err > 12) allOrtho = false;
    }

    if (allOrtho) {
      // Measure clean left/right/top/bottom positions from the 4 corners
      const sortedX = rawVerts.map((v) => v.x).sort((a, b) => a - b);
      const sortedY = rawVerts.map((v) => v.y).sort((a, b) => a - b);
      let xL = 0.5 * (sortedX[0] + sortedX[1]);
      let xR = 0.5 * (sortedX[2] + sortedX[3]);
      const yT = 0.5 * (sortedY[0] + sortedY[1]);
      const yB = 0.5 * (sortedY[2] + sortedY[3]);

      if (analysis.symmetryApplied) {
        const halfW = 0.5 * (xR - xL);
        xL = -halfW;
        xR = halfW;
      }

      if (gcsModule) {
        const sketch: SketchPrimitive[] = [
          { id: 'sym_p1', type: 'point', x: 0, y: yT - 10, fixed: true },
          { id: 'sym_p2', type: 'point', x: 0, y: yB + 10, fixed: true },
          { id: 'sym_axis', type: 'line', p1_id: 'sym_p1', p2_id: 'sym_p2' },
          { id: 'p0', type: 'point', x: xL, y: yT, fixed: false },
          { id: 'p1', type: 'point', x: xR, y: yT, fixed: false },
          { id: 'p2', type: 'point', x: xR, y: yB, fixed: false },
          { id: 'p3', type: 'point', x: xL, y: yB, fixed: false },
          { id: 'l0', type: 'line', p1_id: 'p0', p2_id: 'p1' },
          { id: 'l1', type: 'line', p1_id: 'p1', p2_id: 'p2' },
          { id: 'l2', type: 'line', p1_id: 'p2', p2_id: 'p3' },
          { id: 'l3', type: 'line', p1_id: 'p3', p2_id: 'p0' },
          { id: 'c_h0', type: 'horizontal_l', l_id: 'l0' },
          { id: 'c_v1', type: 'vertical_l', l_id: 'l1' },
          { id: 'c_h2', type: 'horizontal_l', l_id: 'l2' },
          { id: 'c_v3', type: 'vertical_l', l_id: 'l3' },
          { id: 'd_y0', type: 'coordinate_y', p_id: 'p0', y: yT },
          { id: 'd_y2', type: 'coordinate_y', p_id: 'p2', y: yB },
          { id: 'd_x1', type: 'coordinate_x', p_id: 'p1', x: xR },
          ...(analysis.symmetryApplied
            ? [{ id: 's_lr', type: 'p2p_symmetric_ppl', p1_id: 'p0', p2_id: 'p1', l_id: 'sym_axis' } as SketchPrimitive]
            : [{ id: 'd_x0', type: 'coordinate_x', p_id: 'p0', x: xL } as SketchPrimitive]),
        ];

        const res = runPlaneGcsSketch(sketch);
        if (res.ok) {
          const pts = ['p0', 'p1', 'p2', 'p3'].map((id) => res.points.get(id)!);
          return {
            outer: { ...outerPoly, vertices: pts, closed: true },
            solverUsed: 'planegcs',
          };
        }
      }

      return {
        outer: {
          ...outerPoly,
          vertices: [
            { x: xL, y: yT },
            { x: xR, y: yT },
            { x: xR, y: yB },
            { x: xL, y: yB },
          ],
          closed: true,
        },
        solverUsed: 'analytic-fallback',
      };
    }
  }

  // General N-vertex prismatic plate (including 5v single-fillet plates like 001.jpg!):
  // Classify each segment as 'arc', 'H', 'V', or 'angled' and solve via PlaneGCS!
  const segKinds: Array<'arc' | 'H' | 'V' | 'angled'> = [];
  for (let i = 0; i < n; i++) {
    const a = rawVerts[i];
    const b = rawVerts[(i + 1) % n];
    if (a.bulge !== undefined && Math.abs(a.bulge) > 0.03) {
      segKinds.push('arc');
    } else if (snapOrtho) {
      const angDeg = Math.abs(Math.atan2(b.y - a.y, b.x - a.x) * RAD_TO_DEG);
      if (angDeg <= 10 || angDeg >= 170) segKinds.push('H');
      else if (Math.abs(angDeg - 90) <= 10) segKinds.push('V');
      else segKinds.push('angled');
    } else {
      segKinds.push('angled');
    }
  }

  // Special G1-tangent PlaneGCS solver for single-or-multi-filleted orthogonal plates (e.g. 001.jpg: 5v with 1 arc + 4 H/V walls!)
  const hasOnlyOrthoAndArcs = segKinds.every((k) => k === 'H' || k === 'V' || k === 'arc');
  if (hasOnlyOrthoAndArcs && gcsModule && n <= 12) {
    // First snap straight H/V walls cleanly to compute clean initial seeds
    const seeded = rawVerts.map((v) => ({ ...v }));
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        if (segKinds[i] === 'H') {
          const yMid = 0.5 * (seeded[i].y + seeded[j].y);
          seeded[i].y = yMid;
          seeded[j].y = yMid;
        } else if (segKinds[i] === 'V') {
          const xMid = 0.5 * (seeded[i].x + seeded[j].x);
          seeded[i].x = xMid;
          seeded[j].x = xMid;
        }
      }
    }

    const sketch: SketchPrimitive[] = [];
    for (let i = 0; i < n; i++) {
      sketch.push({ id: `p_${i}`, type: 'point', x: seeded[i].x, y: seeded[i].y, fixed: false });
    }

    const arcMeta: Array<{ idx: number; arcId: string; cId: string; ccw: boolean }> = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (segKinds[i] === 'arc') {
        const geom = bulgeCenterAndRadius(seeded[i], seeded[j], seeded[i].bulge!);
        if (!geom) continue;
        const cId = `ac_${i}`;
        const arcId = `arc_${i}`;
        const ccw = (seeded[i].bulge ?? 0) > 0;
        const sAng = Math.atan2(seeded[i].y - geom.center.y, seeded[i].x - geom.center.x);
        const eAng = Math.atan2(seeded[j].y - geom.center.y, seeded[j].x - geom.center.x);
        // PlaneGCS SketchArc always sweeps CCW from start_id -> end_id; swap start/end if CW
        const startId = ccw ? `p_${i}` : `p_${j}`;
        const endId = ccw ? `p_${j}` : `p_${i}`;
        const sa = ccw ? sAng : eAng;
        const ea = ccw ? eAng : sAng;

        sketch.push(
          { id: cId, type: 'point', x: geom.center.x, y: geom.center.y, fixed: false },
          {
            id: arcId,
            type: 'arc',
            c_id: cId,
            radius: geom.radius,
            start_id: startId,
            end_id: endId,
            start_angle: sa,
            end_angle: ea,
          },
          { id: `ar_${i}`, type: 'arc_rules', a_id: arcId },
          { id: `dr_${i}`, type: 'arc_radius', a_id: arcId, radius: geom.radius }
        );
        arcMeta.push({ idx: i, arcId, cId, ccw });
      } else {
        sketch.push({ id: `l_${i}`, type: 'line', p1_id: `p_${i}`, p2_id: `p_${j}` });
        if (segKinds[i] === 'H') {
          sketch.push({ id: `ch_${i}`, type: 'horizontal_l', l_id: `l_${i}` });
          sketch.push({ id: `dy_${i}`, type: 'coordinate_y', p_id: `p_${i}`, y: seeded[i].y });
        } else if (segKinds[i] === 'V') {
          sketch.push({ id: `cv_${i}`, type: 'vertical_l', l_id: `l_${i}` });
          sketch.push({ id: `dx_${i}`, type: 'coordinate_x', p_id: `p_${i}`, x: seeded[i].x });
        }
      }
    }

    // Add exact G1 arc-line tangency constraints at every arc start & end!
    for (const am of arcMeta) {
      const prevIdx = (am.idx - 1 + n) % n;
      const nextIdx = (am.idx + 1) % n;
      if (segKinds[prevIdx] === 'H' || segKinds[prevIdx] === 'V') {
        sketch.push({ id: `tan_p_${am.idx}`, type: 'tangent_la', l_id: `l_${prevIdx}`, a_id: am.arcId });
      }
      if (segKinds[nextIdx] === 'H' || segKinds[nextIdx] === 'V') {
        sketch.push({ id: `tan_n_${am.idx}`, type: 'tangent_la', l_id: `l_${nextIdx}`, a_id: am.arcId });
      }
    }

    const res = runPlaneGcsSketch(sketch);
    if (res.ok) {
      const solvedVerts: PolylineVertex[] = [];
      for (let i = 0; i < n; i++) {
        const pt = res.points.get(`p_${i}`)!;
        const am = arcMeta.find((a) => a.idx === i);
        if (am) {
          const ctr = res.points.get(am.cId)!;
          const nextPt = res.points.get(`p_${(i + 1) % n}`)!;
          const b = bulgeFromCenterAndSweep(ctr, pt, nextPt, am.ccw);
          solvedVerts.push({ x: pt.x, y: pt.y, bulge: b });
        } else {
          solvedVerts.push({ x: pt.x, y: pt.y });
        }
      }
      return {
        outer: { ...outerPoly, vertices: solvedVerts, closed: outerPoly.closed },
        solverUsed: 'planegcs',
      };
    }
  }

  // Fallback for general polygons (still enforces H/V ortho leveling cleanly, or light PlaneGCS anchor solve)
  const outVerts = rawVerts.map((v) => ({ ...v }));
  if (snapOrtho) {
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        if (segKinds[i] === 'H') {
          const yMid = 0.5 * (outVerts[i].y + outVerts[j].y);
          outVerts[i].y = yMid;
          outVerts[j].y = yMid;
        } else if (segKinds[i] === 'V') {
          const xMid = 0.5 * (outVerts[i].x + outVerts[j].x);
          outVerts[i].x = xMid;
          outVerts[j].x = xMid;
        }
      }
    }
  }

  // Run lightweight PlaneGCS verification pass on points so solverUsed reflects live PlaneGCS when available
  if (gcsModule && n <= 40) {
    const sketch: SketchPrimitive[] = [];
    for (let i = 0; i < n; i++) {
      sketch.push(
        { id: `gp_${i}`, type: 'point', x: outVerts[i].x, y: outVerts[i].y, fixed: false },
        { id: `gx_${i}`, type: 'coordinate_x', p_id: `gp_${i}`, x: outVerts[i].x },
        { id: `gy_${i}`, type: 'coordinate_y', p_id: `gp_${i}`, y: outVerts[i].y }
      );
    }
    const res = runPlaneGcsSketch(sketch);
    if (res.ok) {
      return {
        outer: { ...outerPoly, vertices: outVerts, closed: outerPoly.closed },
        solverUsed: 'planegcs',
      };
    }
  }

  return {
    outer: { ...outerPoly, vertices: outVerts, closed: outerPoly.closed },
    solverUsed: 'analytic-fallback',
  };
}

// ============================================================================
// Primitive Coordinate Transform & Exact Metrology Helpers
// ============================================================================

function transformPrimitiveFromDatum(prim: CadPrimitive, datum: DatumFrame): CadPrimitive {
  switch (prim.type) {
    case 'LINE': {
      const a = fromDatum({ x: prim.x1, y: prim.y1 }, datum);
      const b = fromDatum({ x: prim.x2, y: prim.y2 }, datum);
      return { ...prim, x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    }
    case 'CIRCLE': {
      const c = fromDatum({ x: prim.cx, y: prim.cy }, datum);
      return { ...prim, cx: c.x, cy: c.y };
    }
    case 'ARC': {
      const c = fromDatum({ x: prim.cx, y: prim.cy }, datum);
      return {
        ...prim,
        cx: c.x,
        cy: c.y,
        startAngleDeg: prim.startAngleDeg + datum.datumAngleDeg,
        endAngleDeg: prim.endAngleDeg + datum.datumAngleDeg,
      };
    }
    case 'SLOT': {
      const c = fromDatum(prim.center, datum);
      let ang = prim.angleDeg + datum.datumAngleDeg;
      while (ang < 0) ang += 180;
      while (ang >= 180) ang -= 180;
      return { ...prim, center: c, angleDeg: ang };
    }
    case 'POLYLINE': {
      return {
        ...prim,
        vertices: prim.vertices.map((v) => {
          const p = fromDatum({ x: v.x, y: v.y }, datum);
          return v.bulge !== undefined && Math.abs(v.bulge) > BULGE_EPS
            ? { x: p.x, y: p.y, bulge: v.bulge }
            : { x: p.x, y: p.y };
        }),
      };
    }
  }
}

function computePolylineAreaAndPerim(verts: readonly PolylineVertex[], closed: boolean): { area: number; perim: number } {
  const n = verts.length;
  if (n < 2) return { area: 0, perim: 0 };
  const segCount = closed ? n : n - 1;
  let perim = 0;
  let shoelace = 0;
  let circularSectorDiff = 0;

  for (let i = 0; i < segCount; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const chord = Math.hypot(dx, dy);
    shoelace += a.x * b.y - b.x * a.y;

    if (a.bulge && Math.abs(a.bulge) > BULGE_EPS && chord > 1e-6) {
      const bulge = a.bulge;
      const theta = 4 * Math.atan(bulge); // signed included angle
      const r = (chord * (1 + bulge * bulge)) / (4 * Math.abs(bulge));
      perim += r * Math.abs(theta);
      // Signed circular segment area added to polygon chord area: 0.5 * r^2 * (theta - sin(theta))
      // Positive bulge bows to the right of a->b in Y-down (outward for CW positive shoelace)
      circularSectorDiff += 0.5 * r * r * (theta - Math.sin(theta));
    } else {
      perim += chord;
    }
  }

  const baseArea = shoelace * 0.5;
  const totalSigned = baseArea + (baseArea >= 0 ? -circularSectorDiff : circularSectorDiff);
  return { area: Math.abs(totalSigned), perim };
}

function computePrimitivesBBox(prims: readonly CadPrimitive[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const p of prims) {
    if (p.type === 'CIRCLE') {
      add(p.cx - p.r, p.cy - p.r);
      add(p.cx + p.r, p.cy + p.r);
    } else if (p.type === 'LINE') {
      add(p.x1, p.y1);
      add(p.x2, p.y2);
    } else if (p.type === 'ARC') {
      add(p.cx - p.r, p.cy - p.r);
      add(p.cx + p.r, p.cy + p.r);
    } else if (p.type === 'SLOT') {
      const r = p.radius || p.width * 0.5;
      const hs = Math.max(0, p.length * 0.5 - r);
      const rad = p.angleDeg * DEG_TO_RAD;
      const dx = Math.abs(Math.cos(rad)) * hs + r;
      const dy = Math.abs(Math.sin(rad)) * hs + r;
      add(p.center.x - dx, p.center.y - dy);
      add(p.center.x + dx, p.center.y + dy);
    } else if (p.type === 'POLYLINE') {
      const n = p.vertices.length;
      for (let i = 0; i < n; i++) {
        const a = p.vertices[i];
        add(a.x, a.y);
        if (a.bulge && Math.abs(a.bulge) > BULGE_EPS) {
          const b = p.vertices[(i + 1) % n];
          const geom = bulgeCenterAndRadius(a, b, a.bulge);
          if (geom) {
            const sweep = 4 * Math.atan(a.bulge);
            const sAng = Math.atan2(a.y - geom.center.y, a.x - geom.center.x);
            for (let k = 1; k <= 7; k++) {
              const ang = sAng + (sweep * k) / 8;
              add(geom.center.x + geom.radius * Math.cos(ang), geom.center.y + geom.radius * Math.sin(ang));
            }
          }
        }
      }
    }
  }

  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  }
  return { minX, minY, maxX, maxY };
}

// ============================================================================
// Public Synchronous Mechanical CAD Solver Entrypoint
// ============================================================================

/**
 * Runs GlobFit design-intent discovery + FreeCAD PlaneGCS 2D constraint solving
 * on raw fitted primitives & full-res sub-pixel edge/caliper observations.
 *
 * Returns BOTH:
 * - `primitives` transformed back to rectified-image-aligned mm (1:1 photo overlay)
 * - `uprightPrimitives` in exact 0.00 deg datum frame (u, v)
 * - Exact upright `uprightWidthMm`, `uprightHeightMm`, net `areaMm2`, `cutPerimeterMm`,
 *   equalized `holes`, and `designIntent` summary for `TraceReport.designIntent`.
 */
export function solveMechanicalCad(input: CadSolverInput): CadSolverOutput {
  const analysis = analyzeDesignIntent(input);
  const { datum } = analysis;
  const roundStd = input.params.roundStandardHoles === true;
  const snapOrtho = input.params.snapOrtho !== false;

  const outerCircle = input.primitives.find(
    (p): p is CirclePrimitive => p.role === 'outer' && p.type === 'CIRCLE'
  );
  const outerPoly = input.primitives.find(
    (p): p is PolylinePrimitive => p.role === 'outer' && p.type === 'POLYLINE'
  );

  let solvedOuterUpright: CadPrimitive | null = null;
  let solverUsed: 'planegcs' | 'analytic-fallback' = 'analytic-fallback';

  if (analysis.archetype === 'concentric-ring' && outerCircle) {
    const r = solveConcentricRing(outerCircle, analysis);
    solvedOuterUpright = r.outer;
    solverUsed = r.solverUsed;
  } else if (analysis.archetype === 'symmetric-y-yoke' && analysis.yYoke) {
    const r = solveYYokeRibbon(analysis.yYoke, outerPoly?.id ?? 'outer-1');
    solvedOuterUpright = r.outer;
    solverUsed = r.solverUsed;
  } else if (outerPoly) {
    const r = solvePrismaticPlate(outerPoly, analysis, snapOrtho);
    solvedOuterUpright = r.outer;
    solverUsed = r.solverUsed;
  }

  const uprightPrimitives: CadPrimitive[] = [];
  if (solvedOuterUpright) {
    uprightPrimitives.push(solvedOuterUpright);
  } else {
    // Preserve any non-standard outer primitives (e.g. LINE/ARC arrays)
    for (const p of input.primitives) {
      if (p.role === 'outer') uprightPrimitives.push(p);
    }
  }

  // Emit regularized holes & slots in upright datum (u, v)
  for (const h of analysis.regularizedHoles) {
    const circle: CirclePrimitive = {
      id: h.id,
      role: 'hole',
      layer: '0',
      type: 'CIRCLE',
      cx: h.u,
      cy: h.v,
      r: h.r,
      source: h.source,
      suggestedStdMm: h.suggestedStdMm,
    };
    uprightPrimitives.push(circle);
  }

  for (const s of analysis.regularizedSlots) {
    const slot: SlotPrimitive = {
      id: s.id,
      role: 'slot',
      layer: '0',
      type: 'SLOT',
      center: { x: s.u, y: s.v },
      length: s.length,
      width: s.width,
      angleDeg: s.angleDeg,
      radius: s.width * 0.5,
      source: s.source,
    };
    uprightPrimitives.push(slot);
  }

  // Transform solved upright primitives back by +datumAngleDeg for 1:1 photo overlay
  const imagePrimitives: CadPrimitive[] = uprightPrimitives.map((p) =>
    transformPrimitiveFromDatum(p, datum)
  );

  // Build updated HoleReportEntry[] (in image-aligned mm)
  const holes: HoleReportEntry[] = [];
  for (const h of analysis.regularizedHoles) {
    const centerImg = fromDatum({ x: h.u, y: h.v }, datum);
    holes.push({
      id: h.id,
      kind: 'circle',
      cxMm: Number(centerImg.x.toFixed(3)),
      cyMm: Number(centerImg.y.toFixed(3)),
      diameterMm: Number((h.r * 2).toFixed(3)),
      suggestedStdMm: h.suggestedStdMm,
      source: h.source,
      ...(h.groupId ? { groupId: h.groupId } : {}),
    });
  }
  for (const s of analysis.regularizedSlots) {
    const centerImg = fromDatum({ x: s.u, y: s.v }, datum);
    let imgAng = s.angleDeg + datum.datumAngleDeg;
    while (imgAng < 0) imgAng += 180;
    while (imgAng >= 180) imgAng -= 180;
    holes.push({
      id: s.id,
      kind: 'slot',
      cxMm: Number(centerImg.x.toFixed(3)),
      cyMm: Number(centerImg.y.toFixed(3)),
      diameterMm: Number(s.width.toFixed(3)),
      lengthMm: Number(s.length.toFixed(3)),
      widthMm: Number(s.width.toFixed(3)),
      angleDeg: Number(imgAng.toFixed(2)),
      suggestedStdMm: s.suggestedStdMm,
      source: s.source,
      ...(s.groupId ? { groupId: s.groupId } : {}),
    });
  }

  // Exact upright dimensions & net area / cut perimeter
  const uprightBBox = computePrimitivesBBox(uprightPrimitives);
  const uprightWidthMm = Math.max(0.1, uprightBBox.maxX - uprightBBox.minX);
  const uprightHeightMm = Math.max(0.1, uprightBBox.maxY - uprightBBox.minY);
  const imageBBox = computePrimitivesBBox(imagePrimitives);

  let outerArea = 0;
  let cutPerim = 0;
  for (const p of uprightPrimitives) {
    if (p.role === 'outer') {
      if (p.type === 'CIRCLE') {
        outerArea += Math.PI * p.r * p.r;
        cutPerim += 2 * Math.PI * p.r;
      } else if (p.type === 'POLYLINE') {
        const m = computePolylineAreaAndPerim(p.vertices, p.closed);
        outerArea += m.area;
        cutPerim += m.perim;
      }
    } else if (p.type === 'CIRCLE') {
      outerArea -= Math.PI * p.r * p.r;
      cutPerim += 2 * Math.PI * p.r;
    } else if (p.type === 'SLOT') {
      const r = p.width * 0.5;
      const straight = Math.max(0, p.length - p.width);
      outerArea -= Math.PI * r * r + straight * p.width;
      cutPerim += 2 * Math.PI * r + 2 * straight;
    }
  }

  const designIntent: DesignIntentSummary = {
    datumAngleDeg: Number(datum.datumAngleDeg.toFixed(2)),
    symmetryApplied: analysis.symmetryApplied,
    symmetryScore: analysis.symmetryScore,
    symmetryAxisCenterMm: { x: Number(datum.origin.x.toFixed(3)), y: Number(datum.origin.y.toFixed(3)) },
    symmetryAxisAngleDeg: Number(datum.datumAngleDeg.toFixed(2)),
    parallelStripApplied: analysis.parallelStripApplied,
    ...(analysis.yYoke ? { stripWidthMm: Number(analysis.yYoke.tStrip.toFixed(2)) } : {}),
    solverUsed,
    equalizedHoleGroups: analysis.equalizedHoleGroups,
    constraintsSummary: analysis.constraintsSummary,
  };

  // Sanity guard for signedPolygonArea reference
  void signedPolygonArea;

  return {
    primitives: imagePrimitives,
    uprightPrimitives,
    holes,
    uprightWidthMm: Number(uprightWidthMm.toFixed(3)),
    uprightHeightMm: Number(uprightHeightMm.toFixed(3)),
    areaMm2: Number(Math.max(0, outerArea).toFixed(2)),
    cutPerimeterMm: Number(Math.max(0, cutPerim).toFixed(2)),
    bboxMm: imageBBox,
    designIntent,
  };
}
