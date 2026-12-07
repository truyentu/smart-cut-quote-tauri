/**
 * Analytic DXF Ellipse & Cubic Fit/CV Spline Geometry Engine (Clean-Room TypeScript)
 *
 * Contracts:
 * - #17 F-ELLIPSE-ANALYTIC (ELLIPSE / EL): DXF-compliant majorAxis & ratio ∈ (1e-4, 1] normalization,
 *   Center and Axis-End creation, elliptical arcs, exact evaluation, quadrants, closest-point & line intersection.
 * - #18 F-SPLINE-FIT-CV (SPLINE / SPL): degree-3 open/closed Fit Points (exact natural/periodic cubic B-spline
 *   interpolation) and Control Vertices (exact Cox-de Boor / periodic cubic B-spline) authoring & evaluation.
 *
 * Explicit tolerances:
 * - EPS = 1e-7 mm
 * - COORD_LIMIT = 1e6 mm (±1,000,000 mm)
 * - ANG_TOL = 1e-9 rad
 * - ELLIPSE_MIN_RATIO = 1e-4
 */

import type { BoundingBox, Point2D } from '../../lib/dxf-editor/types';
import { ANG_TOL, GEOM_EPS, normalizeAngle } from './bulgeGeometry';
import type { CncIntent, EllipseCadEntity, SplineCadEntity } from './cadEntities';

export const ELLIPSE_SPLINE_EPS = GEOM_EPS; // 1e-7 mm
export const ELLIPSE_COORD_LIMIT = 1e6; // ±1,000,000 mm
export const ELLIPSE_MIN_RATIO = 1e-4;
export const ELLIPSE_ANG_TOL = ANG_TOL; // 1e-9 rad

const EPS = ELLIPSE_SPLINE_EPS;
const COORD_LIMIT = ELLIPSE_COORD_LIMIT;
const TAU = 2 * Math.PI;
const HALF_PI = Math.PI / 2;

let nextGeneratedId = 1;

function makeEntityId(prefix: 'ellipse' | 'spline', explicitId?: string): string {
  if (explicitId && explicitId.trim().length > 0) {
    return explicitId;
  }
  return `${prefix}-${nextGeneratedId++}`;
}

function isValidCoord(v: number): boolean {
  return Number.isFinite(v) && Math.abs(v) <= COORD_LIMIT;
}

function isValidPoint(p: Point2D | null | undefined): p is Point2D {
  return !!p && isValidCoord(p.x) && isValidCoord(p.y);
}

function assertPoint(p: Point2D | null | undefined, label: string): Point2D {
  if (!isValidPoint(p)) {
    throw new Error(`${label} phải có tọa độ hữu hạn trong ±1.000.000 mm.`);
  }
  return { x: p.x, y: p.y };
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function cleanZero(v: number): number {
  return Math.abs(v) < 1e-15 ? 0 : v;
}

// ============================================================================
// #17 F-ELLIPSE-ANALYTIC — Analytic DXF Ellipse & Elliptical Arc
// ============================================================================

export interface CreateNormalizedEllipseParams {
  id?: string;
  center: Point2D;
  axis1EndpointOrLen: Point2D | number;
  axis2Len: number;
  rotationDeg?: number;
  startParam?: number;
  endParam?: number;
  layer: string;
  color: string;
  lineType?: string;
  lineWeight?: string;
  visible?: boolean;
  locked?: boolean;
  cncIntent?: CncIntent;
}

export interface EllipseAxisEndOptions {
  id?: string;
  startParam?: number;
  endParam?: number;
  layer: string;
  color: string;
  lineType?: string;
  lineWeight?: string;
  visible?: boolean;
  locked?: boolean;
  cncIntent?: CncIntent;
}

export interface EllipseProjection {
  point: Point2D;
  distance: number;
  /** Parameter in radians along the ellipse (CCW from majorAxis). */
  param: number;
}

export interface EllipseRadii {
  /** Semi-major axis length a = |majorAxis|. */
  a: number;
  /** Semi-minor axis length b = a * ratio. */
  b: number;
  /** Major axis orientation in radians (CCW from +X). */
  rotation: number;
}

export interface LineEllipseIntersection {
  point: Point2D;
  /** Parameter along the line O + t * D. */
  lineT: number;
  /** Parameter in radians on the ellipse. */
  ellipseParam: number;
}

/**
 * Returns the CCW parameter sweep of an ellipse in [0, 2π].
 * Full ellipses return 2π.
 */
export function ellipseSweep(ellipse: Pick<EllipseCadEntity, 'startParam' | 'endParam'>): number {
  const diff = ellipse.endParam - ellipse.startParam;
  if (!Number.isFinite(diff)) return 0;
  if (Math.abs(diff) >= TAU - ELLIPSE_ANG_TOL) {
    return TAU;
  }
  return normalizeAngle(diff);
}

/** True when the ellipse spans a complete 2π closed loop. */
export function isFullEllipse(ellipse: Pick<EllipseCadEntity, 'startParam' | 'endParam'>): boolean {
  return ellipseSweep(ellipse) >= TAU - ELLIPSE_ANG_TOL;
}

/** Returns semi-major length a, semi-minor length b, and major-axis rotation (rad). */
export function ellipseRadii(ellipse: Pick<EllipseCadEntity, 'majorAxis' | 'ratio'>): EllipseRadii {
  const a = Math.hypot(ellipse.majorAxis.x, ellipse.majorAxis.y);
  const b = a * ellipse.ratio;
  const rotation = Math.atan2(ellipse.majorAxis.y, ellipse.majorAxis.x);
  return { a, b, rotation };
}

/** Returns the minor axis vector relative to center (+90° CCW from majorAxis, scaled by ratio). */
export function ellipseMinorAxis(ellipse: Pick<EllipseCadEntity, 'majorAxis' | 'ratio'>): Point2D {
  return {
    x: cleanZero(-ellipse.majorAxis.y * ellipse.ratio),
    y: cleanZero(ellipse.majorAxis.x * ellipse.ratio),
  };
}

/** Checks whether parameter angle `paramRad` lies on the ellipse's active span within ±tol. */
export function paramOnEllipse(
  paramRad: number,
  ellipse: Pick<EllipseCadEntity, 'startParam' | 'endParam'>,
  tol = ELLIPSE_ANG_TOL
): boolean {
  if (isFullEllipse(ellipse)) return true;
  const sweep = ellipseSweep(ellipse);
  const delta = normalizeAngle(paramRad - ellipse.startParam);
  return delta <= sweep + tol || TAU - delta <= tol;
}

/**
 * Create a DXF-compliant normalized analytic ELLIPSE or elliptical arc.
 *
 * Normalization invariant (DXF Group 11/21/40):
 * - |majorAxis| = a = max(r1, r2)
 * - ratio = min(r1, r2) / a ∈ (1e-4, 1]
 * - When r2 > r1, majorAxis is rotated +90° CCW to length r2, and elliptical arc parameters
 *   startParam/endParam are shifted by -π/2 so the geometric curve remains identical.
 */
export function createNormalizedEllipse(params: CreateNormalizedEllipseParams): EllipseCadEntity {
  const center = assertPoint(params.center, 'Tâm ELLIPSE');

  let r1: number;
  let ux: number;
  let uy: number;

  if (typeof params.axis1EndpointOrLen === 'number') {
    r1 = params.axis1EndpointOrLen;
    if (!Number.isFinite(r1) || r1 <= EPS || r1 > COORD_LIMIT) {
      throw new Error('Bán trục thứ nhất của ELLIPSE phải hữu hạn, > 1e-7 mm và ≤ 1.000.000 mm.');
    }
    const rotDeg = params.rotationDeg ?? 0;
    if (!Number.isFinite(rotDeg)) {
      throw new Error('Góc xoay ELLIPSE phải là số hữu hạn.');
    }
    const rotRad = (rotDeg * Math.PI) / 180;
    ux = Math.cos(rotRad);
    uy = Math.sin(rotRad);
  } else {
    const ep = assertPoint(params.axis1EndpointOrLen, 'Đầu mút trục thứ nhất của ELLIPSE');
    const vx = ep.x - center.x;
    const vy = ep.y - center.y;
    r1 = Math.hypot(vx, vy);
    if (!Number.isFinite(r1) || r1 <= EPS || r1 > COORD_LIMIT) {
      throw new Error('Độ dài bán trục thứ nhất của ELLIPSE phải > 1e-7 mm và ≤ 1.000.000 mm.');
    }
    ux = vx / r1;
    uy = vy / r1;
  }

  const r2 = params.axis2Len;
  if (!Number.isFinite(r2) || r2 <= EPS || r2 > COORD_LIMIT) {
    throw new Error('Bán trục thứ hai của ELLIPSE phải hữu hạn, > 1e-7 mm và ≤ 1.000.000 mm.');
  }

  const a = Math.max(r1, r2);
  const b = Math.min(r1, r2);
  const ratio = Math.min(1, b / a);

  if (!Number.isFinite(ratio) || ratio <= ELLIPSE_MIN_RATIO) {
    throw new Error(
      `Tỉ lệ bán trục ELLIPSE (${ratio.toExponential(2)}) phải lớn hơn ${ELLIPSE_MIN_RATIO} để tránh suy biến.`
    );
  }

  // Validate parameter span (default full ellipse [0, 2π]).
  const hasExplicitSpan = params.startParam !== undefined || params.endParam !== undefined;
  let rawStart = params.startParam ?? 0;
  let rawEnd = params.endParam ?? TAU;

  if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) {
    throw new Error('Tham số góc bắt đầu/kết thúc của ELLIPSE phải là số hữu hạn.');
  }

  let isFull = !hasExplicitSpan;
  let sweep = TAU;

  if (hasExplicitSpan) {
    const rawDiff = rawEnd - rawStart;
    if (Math.abs(rawDiff) <= ELLIPSE_ANG_TOL) {
      throw new Error('Cung ELLIPSE suy biến (startParam trùng endParam).');
    }
    if (Math.abs(rawDiff) >= TAU - ELLIPSE_ANG_TOL) {
      isFull = true;
      sweep = TAU;
    } else {
      sweep = normalizeAngle(rawDiff);
      if (sweep <= ELLIPSE_ANG_TOL) {
        throw new Error('Cung ELLIPSE suy biến (góc quét bằng 0).');
      }
      if (sweep >= TAU - ELLIPSE_ANG_TOL) {
        isFull = true;
        sweep = TAU;
      }
    }
  }

  // Normalize so majorAxis always has magnitude a = max(r1, r2) and ratio <= 1.
  let majorAxis: Point2D;
  let startParam: number;
  let endParam: number;

  if (r2 > r1) {
    // Rotate axis 1 by +90° CCW to align with the longer axis 2, and shift parameter by -π/2.
    majorAxis = {
      x: cleanZero(-uy * r2),
      y: cleanZero(ux * r2),
    };
    if (isFull) {
      startParam = 0;
      endParam = TAU;
    } else {
      startParam = normalizeAngle(rawStart - HALF_PI);
      endParam = startParam + sweep;
    }
  } else {
    majorAxis = {
      x: cleanZero(ux * r1),
      y: cleanZero(uy * r1),
    };
    if (isFull) {
      startParam = 0;
      endParam = TAU;
    } else {
      startParam = normalizeAngle(rawStart);
      endParam = startParam + sweep;
    }
  }

  const entity: EllipseCadEntity = {
    id: makeEntityId('ellipse', params.id),
    type: 'ELLIPSE',
    center,
    majorAxis,
    ratio,
    startParam,
    endParam,
    layer: params.layer,
    color: params.color,
    visible: params.visible ?? true,
    locked: params.locked ?? false,
    cncIntent: params.cncIntent ?? 'cut',
  };
  if (params.lineType !== undefined) entity.lineType = params.lineType;
  if (params.lineWeight !== undefined) entity.lineWeight = params.lineWeight;

  return entity;
}

/**
 * Create a DXF-normalized analytic ELLIPSE from the two opposite endpoints of Axis 1
 * and the half-length (radius) of Axis 2 (`Axis-End` authoring mode).
 */
export function createEllipseFromAxisEnd(
  axisEnd1: Point2D,
  axisEnd2: Point2D,
  otherAxisRadius: number,
  options: EllipseAxisEndOptions
): EllipseCadEntity {
  const p1 = assertPoint(axisEnd1, 'Đầu mút 1 của trục ELLIPSE');
  const p2 = assertPoint(axisEnd2, 'Đầu mút 2 của trục ELLIPSE');
  const span = dist(p1, p2);
  if (!Number.isFinite(span) || span <= 2 * EPS) {
    throw new Error('Hai đầu mút trục ELLIPSE phải cách nhau lớn hơn 2e-7 mm.');
  }
  const center: Point2D = {
    x: (p1.x + p2.x) / 2,
    y: (p1.y + p2.y) / 2,
  };
  return createNormalizedEllipse({
    ...options,
    center,
    axis1EndpointOrLen: p2,
    axis2Len: otherAxisRadius,
  });
}

/**
 * Evaluate exact 2D point on an analytic DXF ellipse at parameter `paramRad` (radians):
 * P(t) = center + majorAxis * cos(t) + rot90CCW(majorAxis) * ratio * sin(t).
 */
export function evaluateEllipsePoint(ellipse: EllipseCadEntity, paramRad: number): Point2D {
  const c = Math.cos(paramRad);
  const s = Math.sin(paramRad);
  const mx = ellipse.majorAxis.x;
  const my = ellipse.majorAxis.y;
  const nx = -my * ellipse.ratio;
  const ny = mx * ellipse.ratio;
  return {
    x: ellipse.center.x + mx * c + nx * s,
    y: ellipse.center.y + my * c + ny * s,
  };
}

/**
 * Return the start and end points of an elliptical arc, or null for a full closed ellipse.
 */
export function ellipseEndpoints(ellipse: EllipseCadEntity): [Point2D, Point2D] | null {
  if (isFullEllipse(ellipse)) return null;
  const sweep = ellipseSweep(ellipse);
  return [
    evaluateEllipsePoint(ellipse, ellipse.startParam),
    evaluateEllipsePoint(ellipse, ellipse.startParam + sweep),
  ];
}

/**
 * Uniformly sample an ellipse or elliptical arc into `segments + 1` points (`segments` chords).
 * For a full ellipse, the final point matches the first point exactly so polyline renderers close cleanly.
 */
export function sampleEllipsePoints(ellipse: EllipseCadEntity, segments = 72): Point2D[] {
  const steps = Math.max(1, Math.round(segments));
  const full = isFullEllipse(ellipse);
  const sweep = full ? TAU : ellipseSweep(ellipse);
  const start = ellipse.startParam;
  const out: Point2D[] = [];

  for (let i = 0; i <= steps; i++) {
    if (i === steps && full) {
      out.push({ x: out[0].x, y: out[0].y });
    } else {
      const t = start + (sweep * i) / steps;
      out.push(evaluateEllipsePoint(ellipse, t));
    }
  }
  return out;
}

/**
 * Return the principal-axis quadrant points (parameters 0, π/2, π, 3π/2) that lie on the ellipse.
 * Full ellipses return all 4 quadrants; elliptical arcs return only quadrants within the active sweep.
 */
export function ellipseQuadrantPoints(ellipse: EllipseCadEntity): Point2D[] {
  const quadParams = [0, HALF_PI, Math.PI, 1.5 * Math.PI];
  const pts: Point2D[] = [];
  for (const t of quadParams) {
    if (paramOnEllipse(t, ellipse, ELLIPSE_ANG_TOL)) {
      pts.push(evaluateEllipsePoint(ellipse, t));
    }
  }
  return pts;
}

/**
 * Exact axis-aligned bounding box of a full ellipse or elliptical arc.
 */
export function ellipseBoundingBox(ellipse: EllipseCadEntity): BoundingBox {
  const mx = ellipse.majorAxis.x;
  const my = ellipse.majorAxis.y;
  const nx = -my * ellipse.ratio;
  const ny = mx * ellipse.ratio;

  if (isFullEllipse(ellipse)) {
    const halfW = Math.hypot(mx, nx);
    const halfH = Math.hypot(my, ny);
    return {
      minX: ellipse.center.x - halfW,
      maxX: ellipse.center.x + halfW,
      minY: ellipse.center.y - halfH,
      maxY: ellipse.center.y + halfH,
    };
  }

  // Extrema of x(t) = cx + mx cos t + nx sin t occur at tan(t) = nx / mx.
  // Extrema of y(t) = cy + my cos t + ny sin t occur at tan(t) = ny / my.
  const sweep = ellipseSweep(ellipse);
  const candidateParams: number[] = [ellipse.startParam, ellipse.startParam + sweep];
  const tx = Math.atan2(nx, mx);
  const ty = Math.atan2(ny, my);
  for (const base of [tx, tx + Math.PI, ty, ty + Math.PI]) {
    if (paramOnEllipse(base, ellipse, ELLIPSE_ANG_TOL)) {
      candidateParams.push(base);
    }
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const t of candidateParams) {
    const p = evaluateEllipsePoint(ellipse, t);
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Closest point, Euclidean distance, and ellipse parameter from a query point to an
 * analytic ellipse or elliptical arc using multi-start safeguarded Newton-Raphson.
 */
export function pointToEllipseDistance(
  point: Point2D,
  ellipse: EllipseCadEntity
): EllipseProjection {
  const { a, b } = ellipseRadii(ellipse);
  if (a <= EPS || b <= EPS) {
    const c = { x: ellipse.center.x, y: ellipse.center.y };
    return { point: c, distance: dist(point, c), param: ellipse.startParam };
  }

  const ux = ellipse.majorAxis.x / a;
  const uy = ellipse.majorAxis.y / a;
  const vx = -uy;
  const vy = ux;

  const relX = point.x - ellipse.center.x;
  const relY = point.y - ellipse.center.y;
  const lx = relX * ux + relY * uy;
  const ly = relX * vx + relY * vy;

  const full = isFullEllipse(ellipse);
  const sweep = full ? TAU : ellipseSweep(ellipse);
  const tStart = full ? 0 : ellipse.startParam;
  const tEnd = tStart + sweep;

  const sqDistLocal = (t: number): number => {
    const dx = a * Math.cos(t) - lx;
    const dy = b * Math.sin(t) - ly;
    return dx * dx + dy * dy;
  };

  // Special case: circular ellipse (a ≈ b).
  if (Math.abs(a - b) <= EPS * Math.max(1, a)) {
    const r = Math.hypot(lx, ly);
    const angle = r > EPS ? normalizeAngle(Math.atan2(ly, lx)) : normalizeAngle(tStart);
    if (full || paramOnEllipse(angle, ellipse, ELLIPSE_ANG_TOL)) {
      const param = full ? angle : tStart + Math.min(sweep, normalizeAngle(angle - tStart));
      const pt = evaluateEllipsePoint(ellipse, param);
      return { point: pt, distance: dist(point, pt), param };
    }
    const pStart = evaluateEllipsePoint(ellipse, tStart);
    const pEnd = evaluateEllipsePoint(ellipse, tEnd);
    const d1 = dist(point, pStart);
    const d2 = dist(point, pEnd);
    return d1 <= d2
      ? { point: pStart, distance: d1, param: tStart }
      : { point: pEnd, distance: d2, param: tEnd };
  }

  // Coarse grid scan over [tStart, tEnd] to bracket every possible local minimum (even inside evolute).
  const coarseSteps = 64;
  const stepSize = sweep / coarseSteps;
  const samplesT: number[] = [];
  const samplesD2: number[] = [];
  for (let i = 0; i <= coarseSteps; i++) {
    const t = tStart + i * stepSize;
    samplesT.push(t);
    samplesD2.push(sqDistLocal(t));
  }

  const b2MinusA2 = b * b - a * a;

  // Safeguarded Newton-Raphson refinement inside bracket [lo, hi].
  const refineInBracket = (tInit: number, lo: number, hi: number): { t: number; d2: number } => {
    let t = Math.max(lo, Math.min(hi, tInit));
    let bestT = t;
    let bestD2 = sqDistLocal(t);

    for (let iter = 0; iter < 24; iter++) {
      const ct = Math.cos(t);
      const st = Math.sin(t);
      // g(t) = 0.5 * d/dt [(a cos t - lx)^2 + (b sin t - ly)^2]
      const g = b2MinusA2 * st * ct + a * lx * st - b * ly * ct;
      // g'(t)
      const gp = b2MinusA2 * (ct * ct - st * st) + a * lx * ct + b * ly * st;

      if (Math.abs(g) < 1e-13 * a * a) {
        break;
      }

      let nextT: number;
      if (gp > 1e-12) {
        nextT = t - g / gp;
      } else {
        // Non-convex region: step gently downhill within bracket.
        nextT = g > 0 ? (t + lo) * 0.5 : (t + hi) * 0.5;
      }

      if (nextT < lo || nextT > hi || !Number.isFinite(nextT)) {
        nextT = g > 0 ? (t + lo) * 0.5 : (t + hi) * 0.5;
      }

      const nextD2 = sqDistLocal(nextT);
      if (nextD2 < bestD2) {
        bestD2 = nextD2;
        bestT = nextT;
        if (Math.abs(nextT - t) < 1e-13) {
          t = nextT;
          break;
        }
        t = nextT;
      } else {
        // Dampened fallback toward golden-section within bracket.
        const mid = g > 0 ? (t + lo) * 0.5 : (t + hi) * 0.5;
        const midD2 = sqDistLocal(mid);
        if (midD2 < bestD2) {
          bestD2 = midD2;
          bestT = mid;
          t = mid;
        } else {
          break;
        }
      }
    }

    // Tight 1D golden-section polish around bestT to guarantee exact minimum even at inflection/cusps.
    const phi = 0.6180339887498949;
    let gLo = Math.max(lo, bestT - stepSize * 0.25);
    let gHi = Math.min(hi, bestT + stepSize * 0.25);
    let x1 = gHi - phi * (gHi - gLo);
    let x2 = gLo + phi * (gHi - gLo);
    let f1 = sqDistLocal(x1);
    let f2 = sqDistLocal(x2);
    for (let k = 0; k < 28; k++) {
      if (gHi - gLo < 1e-13) break;
      if (f1 < f2) {
        gHi = x2;
        x2 = x1;
        f2 = f1;
        x1 = gHi - phi * (gHi - gLo);
        f1 = sqDistLocal(x1);
      } else {
        gLo = x1;
        x1 = x2;
        f1 = f2;
        x2 = gLo + phi * (gHi - gLo);
        f2 = sqDistLocal(x2);
      }
    }
    const gMid = 0.5 * (gLo + gHi);
    const gMidD2 = sqDistLocal(gMid);
    if (gMidD2 < bestD2) {
      bestD2 = gMidD2;
      bestT = gMid;
    }

    return { t: bestT, d2: bestD2 };
  };

  let globalBestT = samplesT[0];
  let globalBestD2 = samplesD2[0];

  // Collect all local minima on the coarse grid + endpoints.
  for (let i = 0; i <= coarseSteps; i++) {
    const prevIdx = i === 0 ? (full ? coarseSteps - 1 : 0) : i - 1;
    const nextIdx = i === coarseSteps ? (full ? 1 : coarseSteps) : i + 1;
    const isLocalMin =
      samplesD2[i] <= samplesD2[prevIdx] + 1e-12 &&
      samplesD2[i] <= samplesD2[nextIdx] + 1e-12;
    if (isLocalMin || i === 0 || i === coarseSteps) {
      const lo = full ? samplesT[i] - stepSize : Math.max(tStart, samplesT[i] - stepSize);
      const hi = full ? samplesT[i] + stepSize : Math.min(tEnd, samplesT[i] + stepSize);
      const refined = refineInBracket(samplesT[i], lo, hi);
      if (refined.d2 < globalBestD2) {
        globalBestD2 = refined.d2;
        globalBestT = refined.t;
      }
    }
  }

  // Always check exact arc endpoints.
  for (const epT of [tStart, tEnd]) {
    const epD2 = sqDistLocal(epT);
    if (epD2 < globalBestD2) {
      globalBestD2 = epD2;
      globalBestT = epT;
    }
  }

  const finalParam = full ? normalizeAngle(globalBestT) : globalBestT;
  const pt = evaluateEllipsePoint(ellipse, finalParam);
  return {
    point: pt,
    distance: dist(point, pt),
    param: finalParam,
  };
}

/**
 * Exact analytical intersection of a parametric line/ray/segment `O + t * D` (`t ∈ [tMin, tMax]`)
 * with an analytic ellipse or elliptical arc.
 */
export function intersectLineWithEllipse(
  origin: Point2D,
  unitDir: Point2D,
  ellipse: EllipseCadEntity,
  tMin = -Infinity,
  tMax = Infinity
): LineEllipseIntersection[] {
  const { a, b } = ellipseRadii(ellipse);
  if (a <= EPS || b <= EPS) return [];

  const ux = ellipse.majorAxis.x / a;
  const uy = ellipse.majorAxis.y / a;
  const vx = -uy;
  const vy = ux;

  // Map line into normalized ellipse space where ellipse is the unit circle X^2 + Y^2 = 1.
  const rx = origin.x - ellipse.center.x;
  const ry = origin.y - ellipse.center.y;
  const ox = (rx * ux + ry * uy) / a;
  const oy = (rx * vx + ry * vy) / b;
  const dx = (unitDir.x * ux + unitDir.y * uy) / a;
  const dy = (unitDir.x * vx + unitDir.y * vy) / b;

  const A = dx * dx + dy * dy;
  if (A <= 1e-24) return [];

  // Project origin onto normalized line to avoid catastrophic cancellation in discriminant.
  const tClosest = -(ox * dx + oy * dy) / A;
  const cx = ox + tClosest * dx;
  const cy = oy + tClosest * dy;
  const dist2Norm = cx * cx + cy * cy;

  const tangentTol = Math.max(1e-11, (2 * EPS) / Math.max(b, EPS));
  if (dist2Norm > 1 + tangentTol) {
    return [];
  }

  const results: LineEllipseIntersection[] = [];
  const rawRoots: number[] = [];

  if (dist2Norm >= 1 - tangentTol) {
    rawRoots.push(tClosest);
  } else {
    const halfSpan = Math.sqrt(Math.max(0, 1 - dist2Norm) / A);
    rawRoots.push(tClosest - halfSpan, tClosest + halfSpan);
  }

  const angTol = Math.max(ELLIPSE_ANG_TOL, EPS / Math.max(b, 1));
  for (const t of rawRoots) {
    if (!Number.isFinite(t) || t < tMin - EPS || t > tMax + EPS) continue;
    const clampedT = Math.max(tMin, Math.min(tMax, t));
    const nx = ox + clampedT * dx;
    const ny = oy + clampedT * dy;
    const param = normalizeAngle(Math.atan2(ny, nx));
    if (!paramOnEllipse(param, ellipse, angTol)) continue;

    const pt: Point2D = {
      x: origin.x + clampedT * unitDir.x,
      y: origin.y + clampedT * unitDir.y,
    };
    if (!isValidPoint(pt)) continue;
    if (results.every((r) => dist(r.point, pt) > EPS)) {
      results.push({ point: pt, lineT: clampedT, ellipseParam: param });
    }
  }

  return results.sort((i1, i2) => i1.lineT - i2.lineT);
}

// ============================================================================
// #18 F-SPLINE-FIT-CV — Cubic Fit & Control-Vertex Splines
// ============================================================================

export type SplineCreationMethod = 'fit' | 'cv';

export interface CreateCubicSplineParams {
  id?: string;
  points: readonly Point2D[];
  method: SplineCreationMethod;
  closed: boolean;
  layer: string;
  color: string;
  lineType?: string;
  lineWeight?: string;
  visible?: boolean;
  locked?: boolean;
  cncIntent?: CncIntent;
}

export interface SplineProjection {
  point: Point2D;
  distance: number;
}

export interface LineSplineIntersection {
  point: Point2D;
  lineT: number;
}

/**
 * Standard Thomas algorithm for a strictly diagonally dominant tridiagonal system:
 * lower[i] * x[i-1] + diag[i] * x[i] + upper[i] * x[i+1] = rhs[i].
 */
function solveTridiagonal(
  lower: readonly number[],
  diag: readonly number[],
  upper: readonly number[],
  rhs: readonly number[]
): number[] {
  const n = diag.length;
  const cPrime = new Array<number>(n);
  const dPrime = new Array<number>(n);

  cPrime[0] = n > 1 ? upper[0] / diag[0] : 0;
  dPrime[0] = rhs[0] / diag[0];

  for (let i = 1; i < n; i++) {
    const denom = diag[i] - lower[i] * cPrime[i - 1];
    cPrime[i] = i < n - 1 ? upper[i] / denom : 0;
    dPrime[i] = (rhs[i] - lower[i] * dPrime[i - 1]) / denom;
  }

  const x = new Array<number>(n);
  x[n - 1] = dPrime[n - 1];
  for (let i = n - 2; i >= 0; i--) {
    x[i] = dPrime[i] - cPrime[i] * x[i + 1];
  }
  return x;
}

/**
 * Solve the periodic uniform cubic B-spline interpolation system via Sherman-Morrison:
 * P[(k-1) mod n] + 4 * P[k] + P[(k+1) mod n] = 6 * Q[k] for k = 0..n-1 (n >= 3).
 */
function solveClosedPeriodicCubicInterpolation(fitPoints: readonly Point2D[]): Point2D[] {
  const n = fitPoints.length;
  const gamma = -4;

  const lower = new Array<number>(n).fill(1);
  const diag = new Array<number>(n).fill(4);
  const upper = new Array<number>(n).fill(1);
  lower[0] = 0;
  upper[n - 1] = 0;
  diag[0] = 4 - gamma; // 8
  diag[n - 1] = 4 - 1 / gamma; // 4.25

  const u = new Array<number>(n).fill(0);
  u[0] = gamma;
  u[n - 1] = 1;

  const z = solveTridiagonal(lower, diag, upper, u);
  const vDotZ = z[0] + z[n - 1] / gamma;

  const rhsX = fitPoints.map((p) => 6 * p.x);
  const rhsY = fitPoints.map((p) => 6 * p.y);
  const yx = solveTridiagonal(lower, diag, upper, rhsX);
  const yy = solveTridiagonal(lower, diag, upper, rhsY);

  const factorX = (yx[0] + yx[n - 1] / gamma) / (1 + vDotZ);
  const factorY = (yy[0] + yy[n - 1] / gamma) / (1 + vDotZ);

  const cps: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    cps.push({
      x: yx[i] - factorX * z[i],
      y: yy[i] - factorY * z[i],
    });
  }
  return cps;
}

/**
 * Find knot span index `s` such that knots[s] <= u < knots[s + 1] for clamped B-spline.
 */
function findClampedKnotSpan(nMinus1: number, degree: number, u: number, knots: readonly number[]): number {
  if (u >= knots[nMinus1 + 1]) {
    return nMinus1;
  }
  if (u <= knots[degree]) {
    return degree;
  }
  let low = degree;
  let high = nMinus1 + 1;
  let mid = (low + high) >> 1;
  while (u < knots[mid] || u >= knots[mid + 1]) {
    if (u < knots[mid]) {
      high = mid;
    } else {
      low = mid;
    }
    mid = (low + high) >> 1;
  }
  return mid;
}

/**
 * Compute the `degree + 1` non-vanishing Cox-de Boor B-spline basis functions N_{span-degree..span, degree}(u).
 */
function evaluateBSplineBasis(
  span: number,
  u: number,
  degree: number,
  knots: readonly number[]
): number[] {
  const N = new Array<number>(degree + 1).fill(0);
  const left = new Array<number>(degree + 1).fill(0);
  const right = new Array<number>(degree + 1).fill(0);
  N[0] = 1;

  for (let j = 1; j <= degree; j++) {
    left[j] = u - knots[span + 1 - j];
    right[j] = knots[span + j] - u;
    let saved = 0;
    for (let r = 0; r < j; r++) {
      const denom = right[r + 1] + left[j - r];
      const temp = denom > 1e-15 ? N[r] / denom : 0;
      N[r] = saved + right[r + 1] * temp;
      saved = left[j - r] * temp;
    }
    N[j] = saved;
  }
  return N;
}

/**
 * Build a clamped uniform knot vector of length `cpCount + degree + 1` spanning [0, 1].
 */
export function buildClampedUniformKnots(cpCount: number, degree: number): number[] {
  const effDeg = Math.min(degree, Math.max(1, cpCount - 1));
  const numSpans = cpCount - effDeg;
  const knots: number[] = [];
  for (let i = 0; i <= effDeg; i++) knots.push(0);
  for (let j = 1; j < numSpans; j++) knots.push(j / numSpans);
  for (let i = 0; i <= effDeg; i++) knots.push(1);
  return knots;
}

/**
 * Build a uniform periodic knot vector for a closed cubic spline with `cpCount` control points.
 */
function buildPeriodicUniformKnots(cpCount: number, degree = 3): number[] {
  const len = cpCount + degree + 1;
  const knots: number[] = [];
  for (let i = 0; i < len; i++) {
    knots.push(i);
  }
  return knots;
}

/**
 * Solve exact open natural cubic B-spline interpolation passing through all `fitPoints` (n >= 3)
 * with centripetal (square-root chord) parameterization.
 * Produces `n + 2` control points and clamped knot vector of length `n + 6`.
 */
function solveOpenNaturalCubicInterpolation(fitPoints: readonly Point2D[]): {
  controlPoints: Point2D[];
  knots: number[];
} {
  const n = fitPoints.length;
  // Centripetal parameterization prevents cusps/overshoot across uneven span lengths.
  const params = new Array<number>(n);
  params[0] = 0;
  let total = 0;
  for (let i = 1; i < n; i++) {
    total += Math.sqrt(dist(fitPoints[i - 1], fitPoints[i]));
    params[i] = total;
  }
  for (let i = 1; i < n - 1; i++) {
    params[i] /= total;
  }
  params[n - 1] = 1;

  // Clamped cubic knot vector: [0,0,0,0, t_1, ..., t_{n-2}, 1,1,1,1] (length n + 6).
  const knots: number[] = [0, 0, 0, 0];
  for (let i = 1; i < n - 1; i++) {
    knots.push(params[i]);
  }
  knots.push(1, 1, 1, 1);

  const m = n + 2; // control point count: P_0 .. P_{n+1}
  const lower = new Array<number>(n).fill(0);
  const diag = new Array<number>(n).fill(0);
  const upper = new Array<number>(n).fill(0);
  const rhsX = new Array<number>(n).fill(0);
  const rhsY = new Array<number>(n).fill(0);

  // Row 0: natural boundary C''(0) = 0 => (t_1 + t_2) * P_1 - t_1 * P_2 = t_2 * Q_0
  const t1 = params[1];
  const t2 = params[2]; // For n === 3, params[2] === 1
  diag[0] = t1 + t2;
  upper[0] = -t1;
  rhsX[0] = t2 * fitPoints[0].x;
  rhsY[0] = t2 * fitPoints[0].y;

  // Rows 1 .. n - 2: exact interpolation C(t_k) = Q_k
  for (let k = 1; k <= n - 2; k++) {
    const tk = params[k];
    const span = findClampedKnotSpan(m - 1, 3, tk, knots);
    const basis = evaluateBSplineBasis(span, tk, 3, knots);
    // At knot t_k = knots[k + 3], span is k + 3 and non-zero basis entries are for P_k, P_{k+1}, P_{k+2},
    // corresponding to unknowns X_{k-1}, X_k, X_{k+1}.
    lower[k] = basis[0];
    diag[k] = basis[1];
    upper[k] = basis[2];
    rhsX[k] = fitPoints[k].x;
    rhsY[k] = fitPoints[k].y;
  }

  // Row n - 1: natural boundary C''(1) = 0 => -h1 * P_{n-1} + (h1 + h2) * P_n = h2 * Q_{n-1}
  const h1 = 1 - params[n - 2];
  const h2 = 1 - params[n - 3]; // For n === 3, params[0] === 0 => h2 === 1
  lower[n - 1] = -h1;
  diag[n - 1] = h1 + h2;
  rhsX[n - 1] = h2 * fitPoints[n - 1].x;
  rhsY[n - 1] = h2 * fitPoints[n - 1].y;

  const innerX = solveTridiagonal(lower, diag, upper, rhsX);
  const innerY = solveTridiagonal(lower, diag, upper, rhsY);

  const controlPoints: Point2D[] = [{ x: fitPoints[0].x, y: fitPoints[0].y }];
  for (let i = 0; i < n; i++) {
    controlPoints.push({ x: innerX[i], y: innerY[i] });
  }
  controlPoints.push({ x: fitPoints[n - 1].x, y: fitPoints[n - 1].y });

  return { controlPoints, knots };
}

/**
 * Evaluate a clamped B-spline at parameter `u` in [knots[deg], knots[cpCount]].
 */
function evaluateOpenBSplineAt(
  controlPoints: readonly Point2D[],
  knots: readonly number[],
  degree: number,
  u: number
): Point2D {
  const m = controlPoints.length;
  const effDeg = Math.min(degree, m - 1);
  const span = findClampedKnotSpan(m - 1, effDeg, u, knots);
  const basis = evaluateBSplineBasis(span, u, effDeg, knots);
  let x = 0;
  let y = 0;
  for (let j = 0; j <= effDeg; j++) {
    const cp = controlPoints[span - effDeg + j];
    x += basis[j] * cp.x;
    y += basis[j] * cp.y;
  }
  return { x, y };
}

/**
 * Evaluate a periodic uniform cubic B-spline on span `k ∈ {0..n-1}` at local `s ∈ [0, 1]`.
 */
function evaluatePeriodicCubicSpanAt(
  controlPoints: readonly Point2D[],
  spanIndex: number,
  s: number
): Point2D {
  const n = controlPoints.length;
  const p0 = controlPoints[(spanIndex - 1 + n) % n];
  const p1 = controlPoints[spanIndex % n];
  const p2 = controlPoints[(spanIndex + 1) % n];
  const p3 = controlPoints[(spanIndex + 2) % n];

  const s2 = s * s;
  const s3 = s2 * s;
  const om = 1 - s;
  const b0 = (om * om * om) / 6;
  const b1 = (3 * s3 - 6 * s2 + 4) / 6;
  const b2 = (-3 * s3 + 3 * s2 + 3 * s + 1) / 6;
  const b3 = s3 / 6;

  return {
    x: b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x,
    y: b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y,
  };
}

/**
 * Create a cubic (`degree = 3`) open or closed SPLINE in either `fit` (Fit Points)
 * or `cv` (Control Vertices) mode.
 *
 * Always populates valid `controlPoints` and `knots`; populates `fitPoints` when `method === 'fit'`.
 */
export function createCubicSpline(params: CreateCubicSplineParams): SplineCadEntity {
  if (!Array.isArray(params.points) || params.points.length < 3) {
    throw new Error('SPLINE bậc 3 yêu cầu tối thiểu 3 điểm phân biệt.');
  }

  const pts = params.points.map((p, idx) => assertPoint(p, `Điểm SPLINE #${idx + 1}`));

  for (let i = 0; i < pts.length - 1; i++) {
    if (dist(pts[i], pts[i + 1]) <= EPS) {
      throw new Error(
        `Hai điểm liên tiếp #${i + 1} và #${i + 2} của SPLINE bị trùng nhau (≤ 1e-7 mm).`
      );
    }
  }
  if (params.closed && dist(pts[pts.length - 1], pts[0]) <= EPS) {
    throw new Error('SPLINE kín có điểm cuối trùng điểm đầu (≤ 1e-7 mm).');
  }

  let controlPoints: Point2D[];
  let knots: number[];
  let fitPoints: Point2D[] | undefined;

  if (params.method === 'fit') {
    fitPoints = pts.map((p) => ({ x: p.x, y: p.y }));
    if (params.closed) {
      controlPoints = solveClosedPeriodicCubicInterpolation(fitPoints);
      knots = buildPeriodicUniformKnots(controlPoints.length, 3);
    } else {
      const solved = solveOpenNaturalCubicInterpolation(fitPoints);
      controlPoints = solved.controlPoints;
      knots = solved.knots;
    }
  } else {
    controlPoints = pts.map((p) => ({ x: p.x, y: p.y }));
    knots = params.closed
      ? buildPeriodicUniformKnots(controlPoints.length, 3)
      : buildClampedUniformKnots(controlPoints.length, 3);
  }

  const entity: SplineCadEntity = {
    id: makeEntityId('spline', params.id),
    type: 'SPLINE',
    degree: 3,
    controlPoints,
    knots,
    closed: params.closed,
    layer: params.layer,
    color: params.color,
    visible: params.visible ?? true,
    locked: params.locked ?? false,
    cncIntent: params.cncIntent ?? 'cut',
  };
  if (fitPoints !== undefined) entity.fitPoints = fitPoints;
  if (params.lineType !== undefined) entity.lineType = params.lineType;
  if (params.lineWeight !== undefined) entity.lineWeight = params.lineWeight;

  return entity;
}

/**
 * Resolve normalized (controlPoints, knots, degree) for evaluation.
 * If `spline.fitPoints` has >= 3 points, ensures exact interpolation through `fitPoints`
 * even if a caller constructed or edited `fitPoints` without recomputing `controlPoints`.
 */
function resolveSplineEvaluationData(spline: SplineCadEntity): {
  controlPoints: Point2D[];
  knots: number[];
  degree: number;
  periodic: boolean;
} {
  const hasFit = Array.isArray(spline.fitPoints) && spline.fitPoints.length >= 3;
  if (hasFit) {
    const fps = spline.fitPoints!;
    if (spline.closed) {
      // Check if existing controlPoints already match the periodic interpolation solution.
      const cps =
        spline.controlPoints.length === fps.length &&
        fps.every((q, k) => dist(evaluatePeriodicCubicSpanAt(spline.controlPoints, k, 0), q) <= 1e-5)
          ? spline.controlPoints
          : solveClosedPeriodicCubicInterpolation(fps);
      return {
        controlPoints: cps,
        knots: buildPeriodicUniformKnots(cps.length, 3),
        degree: 3,
        periodic: true,
      };
    }

    // Open fit spline: verify whether stored (controlPoints, knots) already interpolate fitPoints.
    const validExisting =
      spline.controlPoints.length === fps.length + 2 &&
      Array.isArray(spline.knots) &&
      spline.knots.length === spline.controlPoints.length + 4 &&
      dist(spline.controlPoints[0], fps[0]) <= 1e-5 &&
      dist(spline.controlPoints[spline.controlPoints.length - 1], fps[fps.length - 1]) <= 1e-5 &&
      fps.every((q, k) => {
        if (k === 0 || k === fps.length - 1) return true;
        const uk = spline.knots![k + 3];
        return dist(evaluateOpenBSplineAt(spline.controlPoints, spline.knots!, 3, uk), q) <= 1e-5;
      });

    if (validExisting) {
      return {
        controlPoints: spline.controlPoints,
        knots: spline.knots!,
        degree: 3,
        periodic: false,
      };
    }

    const solved = solveOpenNaturalCubicInterpolation(fps);
    return {
      controlPoints: solved.controlPoints,
      knots: solved.knots,
      degree: 3,
      periodic: false,
    };
  }

  // Control-vertex (CV) mode
  const cps = spline.controlPoints;
  if (cps.length < 2) {
    return { controlPoints: [...cps], knots: [], degree: 1, periodic: false };
  }
  const reqDeg = Math.max(1, Math.min(spline.degree || 3, 3));
  if (spline.closed && cps.length >= 3) {
    return {
      controlPoints: cps,
      knots: buildPeriodicUniformKnots(cps.length, 3),
      degree: 3,
      periodic: true,
    };
  }
  const effDeg = Math.min(reqDeg, cps.length - 1);
  const expectedKnotLen = cps.length + effDeg + 1;
  const knots =
    Array.isArray(spline.knots) && spline.knots.length === expectedKnotLen
      ? spline.knots
      : buildClampedUniformKnots(cps.length, effDeg);

  return {
    controlPoints: cps,
    knots,
    degree: effDeg,
    periodic: false,
  };
}

/**
 * Sample a cubic Fit or CV spline into dense 2D polyline points.
 * - Fit splines pass EXACTLY through every point in `fitPoints` at span boundaries.
 * - CV splines evaluate exact Cox-de Boor (open) or periodic uniform cubic B-spline (closed).
 * - Closed splines append the start point at the end to close cleanly.
 */
export function sampleSplinePoints(spline: SplineCadEntity, segmentsPerSpan = 24): Point2D[] {
  const steps = Math.max(1, Math.round(segmentsPerSpan));
  const data = resolveSplineEvaluationData(spline);
  const cps = data.controlPoints;
  if (cps.length === 0) return [];
  if (cps.length === 1) return [{ x: cps[0].x, y: cps[0].y }];

  const out: Point2D[] = [];

  if (data.periodic) {
    const n = cps.length;
    for (let k = 0; k < n; k++) {
      for (let j = 0; j < steps; j++) {
        out.push(evaluatePeriodicCubicSpanAt(cps, k, j / steps));
      }
    }
    if (out.length > 0) {
      out.push({ x: out[0].x, y: out[0].y });
    }
    return out;
  }

  // Open clamped B-spline: sample each non-zero knot span with `steps` subdivisions.
  const { knots, degree } = data;
  const uMin = knots[degree];
  const uMax = knots[cps.length];

  // Collect distinct knot breaks inside [uMin, uMax].
  const breaks: number[] = [uMin];
  for (let i = degree + 1; i <= cps.length; i++) {
    if (knots[i] > breaks[breaks.length - 1] + 1e-12) {
      breaks.push(knots[i]);
    }
  }
  if (breaks[breaks.length - 1] < uMax - 1e-12) {
    breaks.push(uMax);
  }

  for (let s = 0; s < breaks.length - 1; s++) {
    const a = breaks[s];
    const b = breaks[s + 1];
    const startIdx = s === 0 ? 0 : 1;
    for (let j = startIdx; j <= steps; j++) {
      const u = j === steps ? b : a + ((b - a) * j) / steps;
      out.push(evaluateOpenBSplineAt(cps, knots, degree, u));
    }
  }

  return out;
}

/**
 * Return the editable polygon vertices for selection overlay preview:
 * `fitPoints` when present, otherwise `controlPoints`.
 */
export function splinePreviewPolygon(spline: SplineCadEntity): Point2D[] {
  const src =
    Array.isArray(spline.fitPoints) && spline.fitPoints.length > 0
      ? spline.fitPoints
      : spline.controlPoints;
  return src.map((p) => ({ x: p.x, y: p.y }));
}

/**
 * Return start and end points of an open spline, or null for a closed spline.
 */
export function splineEndpoints(spline: SplineCadEntity): [Point2D, Point2D] | null {
  if (spline.closed) return null;
  const pts = sampleSplinePoints(spline, 4);
  if (pts.length < 2) return null;
  return [pts[0], pts[pts.length - 1]];
}

/**
 * Axis-aligned bounding box of a spline computed from dense curve sampling.
 */
export function splineBoundingBox(spline: SplineCadEntity, segmentsPerSpan = 24): BoundingBox {
  const pts = sampleSplinePoints(spline, segmentsPerSpan);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Closest point and Euclidean distance from query point `point` to a cubic Fit/CV spline,
 * using coarse span sampling followed by exact 1D golden-section refinement on the parametric curve.
 */
export function pointToSplineDistance(point: Point2D, spline: SplineCadEntity): SplineProjection {
  const data = resolveSplineEvaluationData(spline);
  const cps = data.controlPoints;
  if (cps.length === 0) {
    return { point: { x: 0, y: 0 }, distance: Infinity };
  }
  if (cps.length === 1) {
    return { point: { x: cps[0].x, y: cps[0].y }, distance: dist(point, cps[0]) };
  }

  const refineGolden = (
    evalFn: (t: number) => Point2D,
    loInit: number,
    hiInit: number
  ): { point: Point2D; d2: number } => {
    const phi = 0.6180339887498949;
    let lo = loInit;
    let hi = hiInit;
    let x1 = hi - phi * (hi - lo);
    let x2 = lo + phi * (hi - lo);
    const d2At = (t: number) => {
      const q = evalFn(t);
      const dx = q.x - point.x;
      const dy = q.y - point.y;
      return dx * dx + dy * dy;
    };
    let f1 = d2At(x1);
    let f2 = d2At(x2);

    for (let iter = 0; iter < 56; iter++) {
      if (hi - lo < 1e-14) break;
      if (f1 < f2) {
        hi = x2;
        x2 = x1;
        f2 = f1;
        x1 = hi - phi * (hi - lo);
        f1 = d2At(x1);
      } else {
        lo = x1;
        x1 = x2;
        f1 = f2;
        x2 = lo + phi * (hi - lo);
        f2 = d2At(x2);
      }
    }

    // Compare exact bracket endpoints alongside converged interior midpoint so boundary minima hit ~0 error.
    let bestPt = evalFn(0.5 * (lo + hi));
    let bestLocalD2 = (bestPt.x - point.x) ** 2 + (bestPt.y - point.y) ** 2;
    for (const edgeT of [loInit, hiInit]) {
      const edgePt = evalFn(edgeT);
      const edgeD2 = (edgePt.x - point.x) ** 2 + (edgePt.y - point.y) ** 2;
      if (edgeD2 < bestLocalD2) {
        bestLocalD2 = edgeD2;
        bestPt = edgePt;
      }
    }
    return { point: bestPt, d2: bestLocalD2 };
  };

  let bestPoint: Point2D = { x: cps[0].x, y: cps[0].y };
  let bestD2 = Infinity;

  const stepsPerSpan = 24;

  if (data.periodic) {
    const n = cps.length;
    for (let k = 0; k < n; k++) {
      let spanBestIdx = 0;
      let spanBestD2 = Infinity;
      for (let j = 0; j <= stepsPerSpan; j++) {
        const q = evaluatePeriodicCubicSpanAt(cps, k, j / stepsPerSpan);
        const dx = q.x - point.x;
        const dy = q.y - point.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < spanBestD2) {
          spanBestD2 = d2;
          spanBestIdx = j;
        }
      }
      const lo = Math.max(0, (spanBestIdx - 1) / stepsPerSpan);
      const hi = Math.min(1, (spanBestIdx + 1) / stepsPerSpan);
      const refined = refineGolden((s) => evaluatePeriodicCubicSpanAt(cps, k, s), lo, hi);
      if (refined.d2 < bestD2) {
        bestD2 = refined.d2;
        bestPoint = refined.point;
      }
    }
  } else {
    const { knots, degree } = data;
    const uMin = knots[degree];
    const uMax = knots[cps.length];
    const breaks: number[] = [uMin];
    for (let i = degree + 1; i <= cps.length; i++) {
      if (knots[i] > breaks[breaks.length - 1] + 1e-12) {
        breaks.push(knots[i]);
      }
    }
    if (breaks[breaks.length - 1] < uMax - 1e-12) {
      breaks.push(uMax);
    }

    for (let s = 0; s < breaks.length - 1; s++) {
      const a = breaks[s];
      const b = breaks[s + 1];
      let spanBestIdx = 0;
      let spanBestD2 = Infinity;
      for (let j = 0; j <= stepsPerSpan; j++) {
        const u = a + ((b - a) * j) / stepsPerSpan;
        const q = evaluateOpenBSplineAt(cps, knots, degree, u);
        const dx = q.x - point.x;
        const dy = q.y - point.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < spanBestD2) {
          spanBestD2 = d2;
          spanBestIdx = j;
        }
      }
      const lo = a + ((b - a) * Math.max(0, spanBestIdx - 1)) / stepsPerSpan;
      const hi = a + ((b - a) * Math.min(stepsPerSpan, spanBestIdx + 1)) / stepsPerSpan;
      const refined = refineGolden((u) => evaluateOpenBSplineAt(cps, knots, degree, u), lo, hi);
      if (refined.d2 < bestD2) {
        bestD2 = refined.d2;
        bestPoint = refined.point;
      }
    }
  }

  return {
    point: bestPoint,
    distance: Math.sqrt(bestD2),
  };
}

/**
 * Intersect a parametric line/ray/segment `O + t * D` (`t ∈ [tMin, tMax]`) with a spline,
 * refining each sign-change bracket via bisection directly on the exact parametric spline.
 */
export function intersectLineWithSpline(
  origin: Point2D,
  unitDir: Point2D,
  spline: SplineCadEntity,
  tMin = -Infinity,
  tMax = Infinity
): LineSplineIntersection[] {
  const data = resolveSplineEvaluationData(spline);
  const cps = data.controlPoints;
  if (cps.length < 2) return [];

  // Signed distance from line O + t * D: cross(D, P - O) = D.x*(P.y - O.y) - D.y*(P.x - O.x).
  const signedDist = (p: Point2D): number =>
    unitDir.x * (p.y - origin.y) - unitDir.y * (p.x - origin.x);
  const lineParam = (p: Point2D): number =>
    (p.x - origin.x) * unitDir.x + (p.y - origin.y) * unitDir.y;

  const hits: LineSplineIntersection[] = [];

  const recordHit = (pt: Point2D) => {
    const t = lineParam(pt);
    if (!Number.isFinite(t) || t < tMin - EPS || t > tMax + EPS) return;
    if (!isValidPoint(pt)) return;
    if (hits.every((h) => dist(h.point, pt) > 1e-5)) {
      hits.push({ point: pt, lineT: Math.max(tMin, Math.min(tMax, t)) });
    }
  };

  const scanSpan = (evalFn: (u: number) => Point2D, a: number, b: number) => {
    const subSteps = 32;
    let prevU = a;
    let prevP = evalFn(a);
    let prevF = signedDist(prevP);

    if (Math.abs(prevF) <= EPS) {
      recordHit(prevP);
    }

    for (let j = 1; j <= subSteps; j++) {
      const curU = j === subSteps ? b : a + ((b - a) * j) / subSteps;
      const curP = evalFn(curU);
      const curF = signedDist(curP);

      if (Math.abs(curF) <= EPS) {
        recordHit(curP);
      } else if ((prevF < 0 && curF > 0) || (prevF > 0 && curF < 0)) {
        // Bisection on exact parametric curve to machine precision.
        let lo = prevU;
        let hi = curU;
        let fLo = prevF;
        for (let iter = 0; iter < 48; iter++) {
          const mid = 0.5 * (lo + hi);
          const pMid = evalFn(mid);
          const fMid = signedDist(pMid);
          if (Math.abs(fMid) <= 1e-12 || hi - lo <= 1e-13) {
            recordHit(pMid);
            break;
          }
          if ((fLo < 0 && fMid < 0) || (fLo > 0 && fMid > 0)) {
            lo = mid;
            fLo = fMid;
          } else {
            hi = mid;
          }
          if (iter === 47) {
            recordHit(evalFn(0.5 * (lo + hi)));
          }
        }
      }

      prevU = curU;
      prevP = curP;
      prevF = curF;
    }
  };

  if (data.periodic) {
    for (let k = 0; k < cps.length; k++) {
      scanSpan((s) => evaluatePeriodicCubicSpanAt(cps, k, s), 0, 1);
    }
  } else {
    const { knots, degree } = data;
    const uMin = knots[degree];
    const uMax = knots[cps.length];
    const breaks: number[] = [uMin];
    for (let i = degree + 1; i <= cps.length; i++) {
      if (knots[i] > breaks[breaks.length - 1] + 1e-12) {
        breaks.push(knots[i]);
      }
    }
    if (breaks[breaks.length - 1] < uMax - 1e-12) {
      breaks.push(uMax);
    }
    for (let s = 0; s < breaks.length - 1; s++) {
      scanSpan((u) => evaluateOpenBSplineAt(cps, knots, degree, u), breaks[s], breaks[s + 1]);
    }
  }

  return hits.sort((h1, h2) => h1.lineT - h2.lineT);
}
