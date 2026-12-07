/**
 * Object Snap Tracking (OTRACK F11) & Polar Tracking (F10) Solver (F-OTRACK-POLAR)
 *
 * Clean-room TypeScript implementation with explicit tolerances:
 * - EPS = 1e-7 mm
 * - DET_TOL = 1e-9
 * - OTRACK toggle / single ray capture = 8 CSS px
 * - OTRACK two-ray virtual intersection capture = 10 CSS px
 * - Polar capture = ±4° when radial distance > 1e-7 mm
 */

import type { Point2D } from '../../lib/dxf-editor/types';

export type PolarIncrementDeg = 90 | 45 | 30 | 15;
export const POLAR_INCREMENTS: readonly PolarIncrementDeg[] = [90, 45, 30, 15];

export const OTRACK_MAX_POINTS = 2;
export const OTRACK_TOGGLE_PX = 8;
export const OTRACK_RAY_PX = 8;
export const OTRACK_INTERSECTION_PX = 10;
export const POLAR_TOLERANCE_DEG = 4;

const EPS = 1e-7;
const DET_TOL = 1e-9;
const LIMIT = 1e6;

export interface AlignmentRay {
  origin: Point2D;
  /** Ray direction angle in degrees [0, 360). */
  angleDeg: number;
  /** Unit direction vector along angleDeg. */
  direction: Point2D;
}

export interface OtrackPolarInput {
  cursor: Point2D;
  zoom: number;
  basePoint?: Point2D | null;
  otrackEnabled: boolean;
  otrackPoints: readonly Point2D[];
  polarEnabled: boolean;
  polarAngle: PolarIncrementDeg;
  /** Mutual exclusion guard: if Ortho (F8) is active, Polar (F10) rays are suppressed. */
  orthoEnabled?: boolean;
  rayCapturePx?: number;
  intersectionCapturePx?: number;
  polarToleranceDeg?: number;
}

export interface OtrackPolarResult {
  kind: 'otrack-intersection' | 'otrack-ray' | 'polar';
  point: Point2D;
  /** Primary ray angle in degrees [0, 360). */
  rayAngleDeg: number;
  /** Distance in mm (from basePoint when present, else from primary ray origin). */
  distance: number;
  /** Active alignment rays to render as dashed overlays (1 for ray/polar, 2 for intersection). */
  rays: AlignmentRay[];
  /** Human-readable tooltip string matching CAD-PRECISION-UX-B01. */
  tooltip: string;
}

function isFinitePoint(p: Point2D | null | undefined): p is Point2D {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
}

function withinLimit(p: Point2D): boolean {
  return isFinitePoint(p) && Math.abs(p.x) <= LIMIT && Math.abs(p.y) <= LIMIT;
}

function formatNum(value: number): string {
  const normalized = Math.abs(value) < 1e-9 ? 0 : value;
  return normalized.toFixed(3).replace(/\.?0+$/, '') || '0';
}

export function normalizeDeg(deg: number): number {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

/** Exact unit direction vector for degree angles, eliminating sin/cos noise on cardinal axes. */
export function unitVectorForDeg(angleDeg: number): Point2D {
  const deg = normalizeDeg(angleDeg);
  if (Math.abs(deg) < 1e-9 || Math.abs(deg - 360) < 1e-9) return { x: 1, y: 0 };
  if (Math.abs(deg - 90) < 1e-9) return { x: 0, y: 1 };
  if (Math.abs(deg - 180) < 1e-9) return { x: -1, y: 0 };
  if (Math.abs(deg - 270) < 1e-9) return { x: 0, y: -1 };
  const rad = (deg * Math.PI) / 180;
  return { x: Math.cos(rad), y: Math.sin(rad) };
}

/**
 * Acquire a new OTRACK reference point (`+`) or toggle off an existing one.
 * - If candidate lies within `togglePx` (default 8 CSS px) of an existing point, removes the closest match.
 * - Otherwise appends the point, retaining at most 2 points via FIFO replacement.
 */
export function acquireOrToggleOtrackPoint(
  existing: readonly Point2D[],
  candidate: Point2D,
  zoom: number,
  togglePx = OTRACK_TOGGLE_PX
): Point2D[] {
  if (!withinLimit(candidate) || !Number.isFinite(zoom) || zoom <= 0) {
    return existing.map(p => ({ x: p.x, y: p.y }));
  }

  let matchIdx = -1;
  let matchDistPx = Infinity;
  for (let i = 0; i < existing.length; i++) {
    const p = existing[i];
    const distPx = Math.hypot(candidate.x - p.x, candidate.y - p.y) * zoom;
    if (distPx <= togglePx && distPx < matchDistPx) {
      matchDistPx = distPx;
      matchIdx = i;
    }
  }

  if (matchIdx >= 0) {
    return existing
      .filter((_, idx) => idx !== matchIdx)
      .map(p => ({ x: p.x, y: p.y }));
  }

  const next = [...existing.map(p => ({ x: p.x, y: p.y })), { x: candidate.x, y: candidate.y }];
  return next.length > OTRACK_MAX_POINTS ? next.slice(next.length - OTRACK_MAX_POINTS) : next;
}

/**
 * Return unique alignment axis angles in [0, 180) degrees for OTRACK rays.
 * Always includes orthogonal axes (0°, 90°); adds Polar increment axes when Polar is ON.
 */
export function getOtrackAxisAnglesDeg(
  polarEnabled: boolean,
  polarAngle: PolarIncrementDeg
): number[] {
  const axes = new Set<number>([0, 90]);
  if (polarEnabled) {
    const step = polarAngle;
    for (let deg = 0; deg < 180; deg += step) {
      axes.add(deg);
    }
  }
  return [...axes].sort((a, b) => a - b);
}

/**
 * Return full directed ray angles in [0, 360) degrees for OTRACK alignment rays.
 */
export function getOtrackRayAnglesDeg(
  polarEnabled: boolean,
  polarAngle: PolarIncrementDeg
): number[] {
  const axes = getOtrackAxisAnglesDeg(polarEnabled, polarAngle);
  const rays = new Set<number>();
  for (const a of axes) {
    rays.add(a);
    rays.add((a + 180) % 360);
  }
  return [...rays].sort((a, b) => a - b);
}

/**
 * Standalone Polar Tracking solver (F10): snaps cursor onto nearest k * polarAngle ray
 * from basePoint when angular deviation <= toleranceDeg (default 4°) and dist > 1e-7 mm.
 */
export function solvePolarTracking(
  cursor: Point2D,
  basePoint: Point2D,
  polarAngle: PolarIncrementDeg,
  toleranceDeg = POLAR_TOLERANCE_DEG
): OtrackPolarResult | null {
  if (!withinLimit(cursor) || !withinLimit(basePoint)) return null;

  const vx = cursor.x - basePoint.x;
  const vy = cursor.y - basePoint.y;
  const radialDist = Math.hypot(vx, vy);
  if (!Number.isFinite(radialDist) || radialDist <= EPS) return null;

  const cursorDeg = normalizeDeg((Math.atan2(vy, vx) * 180) / Math.PI);
  const snappedDeg = normalizeDeg(Math.round(cursorDeg / polarAngle) * polarAngle);
  const rawDiff = Math.abs(cursorDeg - snappedDeg);
  const angDiff = Math.min(rawDiff, 360 - rawDiff);

  if (angDiff > toleranceDeg + 1e-9) return null;

  const dir = unitVectorForDeg(snappedDeg);
  const projDist = vx * dir.x + vy * dir.y;
  if (!Number.isFinite(projDist) || projDist <= EPS) return null;

  const point: Point2D = {
    x: basePoint.x + projDist * dir.x,
    y: basePoint.y + projDist * dir.y,
  };
  if (!withinLimit(point)) return null;

  return {
    kind: 'polar',
    point,
    rayAngleDeg: snappedDeg,
    distance: projDist,
    rays: [{ origin: { x: basePoint.x, y: basePoint.y }, angleDeg: snappedDeg, direction: dir }],
    tooltip: `Polar: ${formatNum(projDist)} < ${snappedDeg}°`,
  };
}

/**
 * Solve OTRACK (F11) virtual intersections, OTRACK alignment rays, and Polar Tracking (F10)
 * in strict CAD-PRECISION-UX-B01 precedence:
 *   1. Two-ray OTRACK virtual Tracking Intersection (<= 10 CSS px)
 *   2. Single OTRACK alignment ray projection (<= 8 CSS px)
 *   3. Polar Tracking ray capture from basePoint (±4°, radial dist > 1e-7 mm)
 */
export function solveOtrackAndPolar(input: OtrackPolarInput): OtrackPolarResult | null {
  const {
    cursor,
    zoom,
    basePoint = null,
    otrackEnabled,
    otrackPoints,
    polarEnabled,
    polarAngle,
    orthoEnabled = false,
    rayCapturePx = OTRACK_RAY_PX,
    intersectionCapturePx = OTRACK_INTERSECTION_PX,
    polarToleranceDeg = POLAR_TOLERANCE_DEG,
  } = input;

  if (!withinLimit(cursor) || !Number.isFinite(zoom) || zoom <= 0) {
    return null;
  }

  const activePolar = polarEnabled && !orthoEnabled;
  const validOtrackPoints = otrackEnabled ? otrackPoints.filter(withinLimit) : [];
  const axisAngles = getOtrackAxisAnglesDeg(activePolar, polarAngle);

  // 1. OTRACK two-ray virtual Tracking Intersection (<= 10 CSS px)
  if (validOtrackPoints.length >= 2) {
    const p0 = validOtrackPoints[0];
    const p1 = validOtrackPoints[1];

    let bestInt: {
      point: Point2D;
      distPx: number;
      isOrthogonalPair: boolean;
      ray0: AlignmentRay;
      ray1: AlignmentRay;
    } | null = null;

    for (const a0 of axisAngles) {
      const u0 = unitVectorForDeg(a0);
      for (const a1 of axisAngles) {
        if (a0 === a1) continue;
        const u1 = unitVectorForDeg(a1);
        const det = u0.x * u1.y - u0.y * u1.x;
        if (Math.abs(det) <= DET_TOL) continue;

        const rx = p1.x - p0.x;
        const ry = p1.y - p0.y;
        const t0 = (rx * u1.y - ry * u1.x) / det;
        const t1 = (rx * u0.y - ry * u0.x) / det;

        const pt: Point2D = {
          x: p0.x + t0 * u0.x,
          y: p0.y + t0 * u0.y,
        };
        if (!withinLimit(pt)) continue;

        const distPx = Math.hypot(cursor.x - pt.x, cursor.y - pt.y) * zoom;
        if (!Number.isFinite(distPx) || distPx > intersectionCapturePx) continue;

        const dirDeg0 = t0 >= -EPS ? a0 : normalizeDeg(a0 + 180);
        const dirDeg1 = t1 >= -EPS ? a1 : normalizeDeg(a1 + 180);
        const isOrthogonalPair = (a0 === 0 || a0 === 90) && (a1 === 0 || a1 === 90);

        if (
          !bestInt ||
          distPx < bestInt.distPx - 1e-6 ||
          (Math.abs(distPx - bestInt.distPx) <= 1e-6 &&
            isOrthogonalPair &&
            !bestInt.isOrthogonalPair)
        ) {
          bestInt = {
            point: pt,
            distPx,
            isOrthogonalPair,
            ray0: {
              origin: { x: p0.x, y: p0.y },
              angleDeg: dirDeg0,
              direction: unitVectorForDeg(dirDeg0),
            },
            ray1: {
              origin: { x: p1.x, y: p1.y },
              angleDeg: dirDeg1,
              direction: unitVectorForDeg(dirDeg1),
            },
          };
        }
      }
    }

    if (bestInt) {
      const dist = isFinitePoint(basePoint)
        ? Math.hypot(bestInt.point.x - basePoint.x, bestInt.point.y - basePoint.y)
        : Math.hypot(bestInt.point.x - p0.x, bestInt.point.y - p0.y);
      return {
        kind: 'otrack-intersection',
        point: bestInt.point,
        rayAngleDeg: bestInt.ray0.angleDeg,
        distance: dist,
        rays: [bestInt.ray0, bestInt.ray1],
        tooltip: `Tracking Intersection: ${formatNum(bestInt.point.x)}, ${formatNum(bestInt.point.y)}`,
      };
    }
  }

  // 2. OTRACK single alignment ray projection (<= 8 CSS px)
  if (validOtrackPoints.length >= 1) {
    let bestRay: {
      point: Point2D;
      perpPx: number;
      isOrthogonal: boolean;
      originOrder: number;
      ray: AlignmentRay;
      alongDist: number;
    } | null = null;

    for (let i = 0; i < validOtrackPoints.length; i++) {
      const origin = validOtrackPoints[i];
      const vx = cursor.x - origin.x;
      const vy = cursor.y - origin.y;

      for (const axisDeg of axisAngles) {
        const u = unitVectorForDeg(axisDeg);
        const s = vx * u.x + vy * u.y;
        const proj: Point2D = {
          x: origin.x + s * u.x,
          y: origin.y + s * u.y,
        };
        if (!withinLimit(proj)) continue;

        const perpPx = Math.hypot(cursor.x - proj.x, cursor.y - proj.y) * zoom;
        if (!Number.isFinite(perpPx) || perpPx > rayCapturePx) continue;

        const dirDeg = s >= -EPS ? axisDeg : normalizeDeg(axisDeg + 180);
        const isOrthogonal = axisDeg === 0 || axisDeg === 90;

        if (
          !bestRay ||
          perpPx < bestRay.perpPx - 1e-6 ||
          (Math.abs(perpPx - bestRay.perpPx) <= 1e-6 &&
            ((isOrthogonal && !bestRay.isOrthogonal) ||
              (isOrthogonal === bestRay.isOrthogonal && i < bestRay.originOrder)))
        ) {
          bestRay = {
            point: proj,
            perpPx,
            isOrthogonal,
            originOrder: i,
            ray: {
              origin: { x: origin.x, y: origin.y },
              angleDeg: dirDeg,
              direction: unitVectorForDeg(dirDeg),
            },
            alongDist: Math.abs(s),
          };
        }
      }
    }

    if (bestRay) {
      const dist = isFinitePoint(basePoint)
        ? Math.hypot(bestRay.point.x - basePoint.x, bestRay.point.y - basePoint.y)
        : bestRay.alongDist;
      return {
        kind: 'otrack-ray',
        point: bestRay.point,
        rayAngleDeg: bestRay.ray.angleDeg,
        distance: dist,
        rays: [bestRay.ray],
        tooltip: `Tracking: ${formatNum(bestRay.alongDist)} < ${bestRay.ray.angleDeg}°`,
      };
    }
  }

  // 3. Polar Tracking (F10) from basePoint
  if (activePolar && isFinitePoint(basePoint)) {
    return solvePolarTracking(cursor, basePoint, polarAngle, polarToleranceDeg);
  }

  return null;
}
