/**
 * Exact 2D DXF Bulge Geometry Utilities (Clean-Room TypeScript)
 *
 * DXF bulge definition: b = tan(Δθ / 4), where Δθ ∈ (-2π, 2π) is the signed
 * sweep angle from p1 to p2 (positive = CCW, negative = CW).
 */

import type { Point2D, PolylineVertex } from '../../lib/dxf-editor/types';

export const BULGE_EPS = 1e-9;
export const GEOM_EPS = 1e-7;
export const ANG_TOL = 1e-9;
const TAU = 2 * Math.PI;

export interface BulgeArc {
  center: Point2D;
  radius: number;
  /** Start angle in [0, 2π) from center to p1. */
  startAngle: number;
  /** End angle in [0, 2π) from center to p2. */
  endAngle: number;
  /** True when bulge > 0 (counter-clockwise sweep). */
  ccw: boolean;
  /** Signed sweep angle Δθ = 4 * atan(bulge) in radians (+CCW, -CW). */
  sweep: number;
}

export interface BulgedSegmentProjection {
  point: Point2D;
  distance: number;
  /** Normalized parameter along segment in [0, 1] from p1 to p2. */
  t: number;
}

export interface BulgedPolygonMetrics {
  signedArea: number;
  area: number;
  perimeter: number;
}

export function normalizeAngle(angle: number): number {
  const mod = angle % TAU;
  return mod < 0 ? mod + TAU : mod;
}

/**
 * Convert signed sweep angle (radians, +CCW / -CW) to DXF bulge factor b = tan(Δθ / 4).
 */
export function arcToBulge(signedSweep: number): number {
  if (!Number.isFinite(signedSweep) || Math.abs(signedSweep) <= ANG_TOL) return 0;
  return Math.tan(signedSweep / 4);
}

/**
 * Convert a bulged polyline segment (p1 -> p2 with bulge b) to exact arc parameters.
 * Returns null if the segment is straight (|b| <= 1e-9) or degenerate (chord <= 1e-7 mm).
 */
export function bulgeToArc(p1: Point2D, p2: Point2D, bulge?: number): BulgeArc | null {
  if (bulge === undefined || !Number.isFinite(bulge) || Math.abs(bulge) <= BULGE_EPS) {
    return null;
  }
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (!Number.isFinite(chord) || chord <= GEOM_EPS) {
    return null;
  }

  const absB = Math.abs(bulge);
  const radius = (chord * (1 + bulge * bulge)) / (4 * absB);
  if (!Number.isFinite(radius) || radius <= GEOM_EPS) {
    return null;
  }

  // Center = chordMid + ((1 - b^2) / (4 * b)) * (-dy, dx)
  const k = (1 - bulge * bulge) / (4 * bulge);
  const center: Point2D = {
    x: (p1.x + p2.x) / 2 - k * dy,
    y: (p1.y + p2.y) / 2 + k * dx,
  };
  if (!Number.isFinite(center.x) || !Number.isFinite(center.y)) {
    return null;
  }

  const startAngle = normalizeAngle(Math.atan2(p1.y - center.y, p1.x - center.x));
  const endAngle = normalizeAngle(Math.atan2(p2.y - center.y, p2.x - center.x));
  const sweep = 4 * Math.atan(bulge);

  return {
    center,
    radius,
    startAngle,
    endAngle,
    ccw: bulge > 0,
    sweep,
  };
}

/**
 * Check whether an angle (radians) lies within a BulgeArc's sweep within ±tol radians.
 */
export function angleOnBulgeArc(angle: number, arc: BulgeArc, tol = ANG_TOL): boolean {
  const absSweep = Math.abs(arc.sweep);
  const delta = arc.ccw
    ? normalizeAngle(angle - arc.startAngle)
    : normalizeAngle(arc.startAngle - angle);
  return delta <= absSweep + tol || TAU - delta <= tol;
}

/**
 * Exact midpoint of a straight or bulged segment.
 * Uses the exact sagitta identity M + (b / 2) * (dy, -dx) which is continuous as b -> 0.
 */
export function bulgeMidpoint(p1: Point2D, p2: Point2D, bulge?: number): Point2D {
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  if (bulge === undefined || !Number.isFinite(bulge) || Math.abs(bulge) <= BULGE_EPS) {
    return { x: mx, y: my };
  }
  const halfB = bulge / 2;
  return {
    x: mx + halfB * (p2.y - p1.y),
    y: my - halfB * (p2.x - p1.x),
  };
}

/**
 * Sample a polyline (possibly containing bulged arc segments) into 2D points.
 * For open polylines, includes start and end vertices.
 * For closed polylines, includes sampled closing-arc interior points without duplicating vertex[0].
 */
export function sampleBulgedPolyline(
  vertices: readonly PolylineVertex[],
  closed: boolean,
  segsPerArc = 32
): Point2D[] {
  const n = vertices.length;
  if (n === 0) return [];
  if (n === 1) return [{ x: vertices[0].x, y: vertices[0].y }];

  const steps = Math.max(1, Math.round(segsPerArc));
  const out: Point2D[] = [{ x: vertices[0].x, y: vertices[0].y }];
  const segCount = closed ? n : n - 1;

  for (let i = 0; i < segCount; i++) {
    const p1 = vertices[i];
    const nextIdx = (i + 1) % n;
    const p2 = vertices[nextIdx];
    const isClosingEnd = closed && i === segCount - 1;
    const arc = bulgeToArc(p1, p2, p1.bulge);

    if (!arc) {
      if (!isClosingEnd) {
        out.push({ x: p2.x, y: p2.y });
      }
      continue;
    }

    const limit = isClosingEnd ? steps - 1 : steps;
    for (let s = 1; s <= limit; s++) {
      if (s === steps) {
        out.push({ x: p2.x, y: p2.y });
      } else {
        const angle = arc.startAngle + (arc.sweep * s) / steps;
        out.push({
          x: arc.center.x + arc.radius * Math.cos(angle),
          y: arc.center.y + arc.radius * Math.sin(angle),
        });
      }
    }
  }

  return out;
}

/**
 * Closest point and distance from query point p to a straight or bulged polyline segment.
 */
export function pointToBulgedSegment(
  p: Point2D,
  p1: Point2D,
  p2: Point2D,
  bulge?: number
): BulgedSegmentProjection {
  const arc = bulgeToArc(p1, p2, bulge);
  if (!arc) {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len2 = dx * dx + dy * dy;
    const t =
      len2 > GEOM_EPS * GEOM_EPS
        ? Math.max(0, Math.min(1, ((p.x - p1.x) * dx + (p.y - p1.y) * dy) / len2))
        : 0;
    const closest = { x: p1.x + t * dx, y: p1.y + t * dy };
    return {
      point: closest,
      distance: Math.hypot(p.x - closest.x, p.y - closest.y),
      t,
    };
  }

  const vx = p.x - arc.center.x;
  const vy = p.y - arc.center.y;
  const rDist = Math.hypot(vx, vy);

  if (rDist > GEOM_EPS) {
    const angle = normalizeAngle(Math.atan2(vy, vx));
    if (angleOnBulgeArc(angle, arc, ANG_TOL)) {
      const closest: Point2D = {
        x: arc.center.x + (arc.radius * vx) / rDist,
        y: arc.center.y + (arc.radius * vy) / rDist,
      };
      const rawDelta = arc.ccw
        ? normalizeAngle(angle - arc.startAngle)
        : normalizeAngle(arc.startAngle - angle);
      const delta = TAU - rawDelta <= ANG_TOL ? 0 : rawDelta;
      const t = Math.max(0, Math.min(1, delta / Math.abs(arc.sweep)));
      return {
        point: closest,
        distance: Math.abs(rDist - arc.radius),
        t,
      };
    }
  } else {
    // Query point sits at arc center: equidistant (radius) to all points on arc.
    const mid = bulgeMidpoint(p1, p2, bulge);
    return { point: mid, distance: arc.radius, t: 0.5 };
  }

  const d1 = Math.hypot(p.x - p1.x, p.y - p1.y);
  const d2 = Math.hypot(p.x - p2.x, p.y - p2.y);
  return d1 <= d2
    ? { point: { x: p1.x, y: p1.y }, distance: d1, t: 0 }
    : { point: { x: p2.x, y: p2.y }, distance: d2, t: 1 };
}

/**
 * Convenience wrapper returning only the scalar Euclidean distance from p to a bulged segment.
 */
export function pointToBulgedSegmentDistance(
  p: Point2D,
  p1: Point2D,
  p2: Point2D,
  bulge?: number
): number {
  return pointToBulgedSegment(p, p1, p2, bulge).distance;
}

/**
 * Exact analytical signed area (CCW positive, CW negative), absolute area, and perimeter
 * of a polyline with optional bulged arc segments.
 * Open polylines return signedArea = 0, area = 0, and exact curve length as perimeter.
 */
export function bulgedPolygonSignedAreaAndPerimeter(
  vertices: readonly PolylineVertex[],
  closed: boolean
): BulgedPolygonMetrics {
  const n = vertices.length;
  if (n < 2) {
    return { signedArea: 0, area: 0, perimeter: 0 };
  }

  const segCount = closed ? n : n - 1;
  let perimeter = 0;
  let signedArea = 0;

  for (let i = 0; i < segCount; i++) {
    const p1 = vertices[i];
    const p2 = vertices[(i + 1) % n];
    const chord = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const arc = bulgeToArc(p1, p2, p1.bulge);

    if (arc) {
      perimeter += arc.radius * Math.abs(arc.sweep);
    } else {
      perimeter += chord;
    }

    if (closed) {
      signedArea += 0.5 * (p1.x * p2.y - p2.x * p1.y);
      if (arc) {
        signedArea += 0.5 * arc.radius * arc.radius * (arc.sweep - Math.sin(arc.sweep));
      }
    }
  }

  return {
    signedArea: closed ? signedArea : 0,
    area: closed ? Math.abs(signedArea) : 0,
    perimeter,
  };
}

/** Alias matching plan naming for convenience. */
export const bulgedPolylineAreaAndPerimeter = bulgedPolygonSignedAreaAndPerimeter;
