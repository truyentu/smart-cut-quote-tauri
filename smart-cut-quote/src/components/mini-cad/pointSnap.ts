/**
 * Extended 8-Mode 2D Object Snap Engine (F-OSNAP-EXTENDED)
 *
 * Clean-room TypeScript implementation with explicit geometric tolerances:
 * - EPS = 1e-7 mm
 * - ANG_TOL = 1e-9 rad
 * - DET_TOL = 1e-9
 */

import type { CADEntity, Point2D, SnapResult } from '../../lib/dxf-editor/types';
import { arcPoint, arcSweep } from './curveGeometry';
import {
  ANG_TOL,
  GEOM_EPS,
  angleOnBulgeArc,
  bulgeMidpoint,
  bulgeToArc,
  normalizeAngle,
  pointToBulgedSegment,
  type BulgeArc,
} from './bulgeGeometry';
import { asAnyCadEntity, isHatchEntity } from './cadEntities';
import {
  ellipseEndpoints,
  ellipseQuadrantPoints,
  intersectLineWithEllipse,
  intersectLineWithSpline,
  pointToEllipseDistance,
  pointToSplineDistance,
  splineEndpoints,
} from './ellipseSplineGeometry';
import {
  intersectInfiniteGuideWithEntity,
  perpendicularFootOnGuide,
  pointToInfiniteGuide,
} from './xlineRayGeometry';

export type PointSnapMode =
  | 'endpoint'
  | 'midpoint'
  | 'center'
  | 'intersection'
  | 'quadrant'
  | 'perpendicular'
  | 'tangent'
  | 'nearest';

export const pointSnapModes: PointSnapMode[] = [
  'endpoint',
  'midpoint',
  'center',
  'intersection',
  'quadrant',
  'perpendicular',
  'tangent',
  'nearest',
];

export const DEFAULT_EXTENDED_SNAP_MODES: PointSnapMode[] = [
  'endpoint',
  'midpoint',
  'center',
  'intersection',
  'quadrant',
];

export interface PointSnapOptions {
  /** Snap aperture in CSS pixels. Defaults to 8 for backward compatibility. */
  aperturePx?: number;
  /** Active command base point (required for perpendicular & tangent snaps). */
  basePoint?: Point2D | null;
  /** Ignore HATCH entities as snap references. Defaults to true. */
  ignoreHatch?: boolean;
}

const EPS = GEOM_EPS; // 1e-7 mm
const DET_TOL = 1e-9;
const TIE_PX = 0.25;
const TAU = 2 * Math.PI;

const EXACT_MODE_RANK: Record<Exclude<PointSnapMode, 'nearest'>, number> = {
  endpoint: 0,
  midpoint: 1,
  center: 2,
  intersection: 3,
  quadrant: 4,
  perpendicular: 5,
  tangent: 6,
};

const CARDINAL_ANGLES: ReadonlyArray<{ angle: number; cos: number; sin: number }> = [
  { angle: 0, cos: 1, sin: 0 },
  { angle: Math.PI / 2, cos: 0, sin: 1 },
  { angle: Math.PI, cos: -1, sin: 0 },
  { angle: 1.5 * Math.PI, cos: 0, sin: -1 },
];

type LinearPrim = {
  kind: 'seg' | 'ray' | 'xline';
  origin: Point2D;
  /** Unit direction vector. */
  dir: Point2D;
  /** Segment length for kind === 'seg', Infinity otherwise. */
  length: number;
  end?: Point2D;
  entityId: string;
  entityOrder: number;
  polyIndex?: number;
  polyCount?: number;
  polyClosed?: boolean;
};

type CircularPrim = {
  kind: 'circ';
  center: Point2D;
  radius: number;
  full: boolean;
  startAngle: number;
  /** Signed sweep (+CCW, -CW). For full circles, 2π. */
  sweep: number;
  ccw: boolean;
  startPoint?: Point2D;
  endPoint?: Point2D;
  entityId: string;
  entityOrder: number;
  polyIndex?: number;
  polyCount?: number;
  polyClosed?: boolean;
};

type CurvePrim = LinearPrim | CircularPrim;

interface ScoredCandidate {
  point: Point2D;
  type: PointSnapMode;
  entityId: string;
  distance: number;
  entityOrder: number;
  modeRank: number;
}

function isFinitePoint(p: Point2D | null | undefined): p is Point2D {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
}

function angleOnCircular(angle: number, c: CircularPrim, tol = ANG_TOL): boolean {
  if (c.full) return true;
  const absSweep = Math.abs(c.sweep);
  const delta = c.ccw
    ? normalizeAngle(angle - c.startAngle)
    : normalizeAngle(c.startAngle - angle);
  return delta <= absSweep + tol || TAU - delta <= tol;
}

function closestPointOnCircular(p: Point2D, c: CircularPrim): { point: Point2D; distance: number } {
  const vx = p.x - c.center.x;
  const vy = p.y - c.center.y;
  const rDist = Math.hypot(vx, vy);

  if (rDist > EPS) {
    const angle = normalizeAngle(Math.atan2(vy, vx));
    if (angleOnCircular(angle, c, ANG_TOL)) {
      const pt = {
        x: c.center.x + (c.radius * vx) / rDist,
        y: c.center.y + (c.radius * vy) / rDist,
      };
      return { point: pt, distance: Math.abs(rDist - c.radius) };
    }
  } else if (c.full) {
    return { point: { x: c.center.x + c.radius, y: c.center.y }, distance: c.radius };
  } else {
    const midAngle = c.startAngle + c.sweep / 2;
    return {
      point: {
        x: c.center.x + c.radius * Math.cos(midAngle),
        y: c.center.y + c.radius * Math.sin(midAngle),
      },
      distance: c.radius,
    };
  }

  // Outside arc sweep: compare distance to endpoints.
  const sp = c.startPoint ?? {
    x: c.center.x + c.radius * Math.cos(c.startAngle),
    y: c.center.y + c.radius * Math.sin(c.startAngle),
  };
  const ep = c.endPoint ?? {
    x: c.center.x + c.radius * Math.cos(c.startAngle + c.sweep),
    y: c.center.y + c.radius * Math.sin(c.startAngle + c.sweep),
  };
  const d1 = Math.hypot(p.x - sp.x, p.y - sp.y);
  const d2 = Math.hypot(p.x - ep.x, p.y - ep.y);
  return d1 <= d2 ? { point: sp, distance: d1 } : { point: ep, distance: d2 };
}

function closestPointOnLinear(p: Point2D, l: LinearPrim): { point: Point2D; distance: number } {
  const vx = p.x - l.origin.x;
  const vy = p.y - l.origin.y;
  let s = vx * l.dir.x + vy * l.dir.y;
  if (l.kind === 'seg') {
    s = Math.max(0, Math.min(l.length, s));
  } else if (l.kind === 'ray') {
    s = Math.max(0, s);
  }
  const pt = { x: l.origin.x + s * l.dir.x, y: l.origin.y + s * l.dir.y };
  return { point: pt, distance: Math.hypot(p.x - pt.x, p.y - pt.y) };
}

function inLinearDomain(s: number, l: LinearPrim): boolean {
  if (l.kind === 'xline') return Number.isFinite(s);
  if (l.kind === 'ray') return Number.isFinite(s) && s >= -EPS;
  return Number.isFinite(s) && s >= -EPS && s <= l.length + EPS;
}

function intersectLinearLinear(a: LinearPrim, b: LinearPrim): Point2D[] {
  const det = a.dir.x * b.dir.y - a.dir.y * b.dir.x;
  if (Math.abs(det) <= DET_TOL) return [];

  const rx = b.origin.x - a.origin.x;
  const ry = b.origin.y - a.origin.y;
  const sa = (rx * b.dir.y - ry * b.dir.x) / det;
  const sb = (rx * a.dir.y - ry * a.dir.x) / det;

  if (!inLinearDomain(sa, a) || !inLinearDomain(sb, b)) return [];
  const pt = { x: a.origin.x + sa * a.dir.x, y: a.origin.y + sa * a.dir.y };
  return isFinitePoint(pt) ? [pt] : [];
}

function intersectLinearCircular(l: LinearPrim, c: CircularPrim): Point2D[] {
  const fx = l.origin.x - c.center.x;
  const fy = l.origin.y - c.center.y;
  const sMid = -(fx * l.dir.x + fy * l.dir.y);
  const hx = l.origin.x + sMid * l.dir.x;
  const hy = l.origin.y + sMid * l.dir.y;
  const dPerp = Math.hypot(hx - c.center.x, hy - c.center.y);

  if (dPerp > c.radius + EPS) return [];

  const roots: number[] =
    dPerp >= c.radius - EPS
      ? [sMid]
      : (() => {
          const halfChord = Math.sqrt(Math.max(0, c.radius * c.radius - dPerp * dPerp));
          return [sMid - halfChord, sMid + halfChord];
        })();

  const out: Point2D[] = [];
  for (const s of roots) {
    if (!inLinearDomain(s, l)) continue;
    const pt = { x: l.origin.x + s * l.dir.x, y: l.origin.y + s * l.dir.y };
    if (!isFinitePoint(pt)) continue;
    const angle = normalizeAngle(Math.atan2(pt.y - c.center.y, pt.x - c.center.x));
    if (angleOnCircular(angle, c, ANG_TOL)) {
      out.push(pt);
    }
  }
  return out;
}

function intersectCircularCircular(a: CircularPrim, b: CircularPrim): Point2D[] {
  const dx = b.center.x - a.center.x;
  const dy = b.center.y - a.center.y;
  const d = Math.hypot(dx, dy);

  // Coincident / concentric circles have no discrete intersections.
  if (d <= EPS) return [];
  if (d > a.radius + b.radius + EPS || d < Math.abs(a.radius - b.radius) - EPS) return [];

  const proj = (a.radius * a.radius - b.radius * b.radius + d * d) / (2 * d);
  const h2 = a.radius * a.radius - proj * proj;
  const ux = dx / d;
  const uy = dy / d;
  const mx = a.center.x + proj * ux;
  const my = a.center.y + proj * uy;

  const rawPoints: Point2D[] =
    h2 <= EPS * EPS
      ? [{ x: mx, y: my }]
      : (() => {
          const h = Math.sqrt(h2);
          return [
            { x: mx - h * uy, y: my + h * ux },
            { x: mx + h * uy, y: my - h * ux },
          ];
        })();

  const out: Point2D[] = [];
  for (const pt of rawPoints) {
    if (!isFinitePoint(pt)) continue;
    const angA = normalizeAngle(Math.atan2(pt.y - a.center.y, pt.x - a.center.x));
    const angB = normalizeAngle(Math.atan2(pt.y - b.center.y, pt.x - b.center.x));
    if (angleOnCircular(angA, a, ANG_TOL) && angleOnCircular(angB, b, ANG_TOL)) {
      out.push(pt);
    }
  }
  return out;
}

function areAdjacentSamePolylineSegments(a: CurvePrim, b: CurvePrim): boolean {
  if (a.entityId !== b.entityId) return false;
  if (a.polyIndex === undefined || b.polyIndex === undefined || a.polyCount === undefined) {
    return true;
  }
  const diff = Math.abs(a.polyIndex - b.polyIndex);
  if (diff <= 1) return true;
  if (a.polyClosed && diff === a.polyCount - 1) return true;
  return false;
}

function extractPrimitives(entities: readonly CADEntity[], ignoreHatch: boolean): CurvePrim[] {
  const prims: CurvePrim[] = [];

  for (let order = 0; order < entities.length; order++) {
    const raw = entities[order];
    if (!raw.visible) continue;
    if (ignoreHatch && isHatchEntity(raw)) continue;

    const e = asAnyCadEntity(raw);
    if (e.type === 'LINE') {
      const dx = e.end.x - e.start.x;
      const dy = e.end.y - e.start.y;
      const len = Math.hypot(dx, dy);
      if (len > EPS) {
        prims.push({
          kind: 'seg',
          origin: e.start,
          dir: { x: dx / len, y: dy / len },
          length: len,
          end: e.end,
          entityId: e.id,
          entityOrder: order,
        });
      }
    } else if (e.type === 'CIRCLE') {
      if (Number.isFinite(e.radius) && e.radius > EPS && isFinitePoint(e.center)) {
        prims.push({
          kind: 'circ',
          center: e.center,
          radius: e.radius,
          full: true,
          startAngle: 0,
          sweep: TAU,
          ccw: true,
          entityId: e.id,
          entityOrder: order,
        });
      }
    } else if (e.type === 'ARC') {
      if (Number.isFinite(e.radius) && e.radius > EPS && isFinitePoint(e.center)) {
        const sweep = arcSweep(e);
        if (sweep > ANG_TOL) {
          prims.push({
            kind: 'circ',
            center: e.center,
            radius: e.radius,
            full: false,
            startAngle: normalizeAngle(e.startAngle),
            sweep,
            ccw: true,
            startPoint: arcPoint(e, e.startAngle),
            endPoint: arcPoint(e, e.endAngle),
            entityId: e.id,
            entityOrder: order,
          });
        }
      }
    } else if (e.type === 'POLYLINE') {
      const verts = e.vertices;
      const n = verts.length;
      if (n < 2) continue;
      const segCount = e.closed ? n : n - 1;
      for (let i = 0; i < segCount; i++) {
        const p1 = verts[i];
        const p2 = verts[(i + 1) % n];
        const bulgeArc: BulgeArc | null = bulgeToArc(p1, p2, p1.bulge);
        if (bulgeArc) {
          prims.push({
            kind: 'circ',
            center: bulgeArc.center,
            radius: bulgeArc.radius,
            full: false,
            startAngle: bulgeArc.startAngle,
            sweep: bulgeArc.sweep,
            ccw: bulgeArc.ccw,
            startPoint: { x: p1.x, y: p1.y },
            endPoint: { x: p2.x, y: p2.y },
            entityId: e.id,
            entityOrder: order,
            polyIndex: i,
            polyCount: segCount,
            polyClosed: e.closed,
          });
        } else {
          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          const len = Math.hypot(dx, dy);
          if (len > EPS) {
            prims.push({
              kind: 'seg',
              origin: { x: p1.x, y: p1.y },
              dir: { x: dx / len, y: dy / len },
              length: len,
              end: { x: p2.x, y: p2.y },
              entityId: e.id,
              entityOrder: order,
              polyIndex: i,
              polyCount: segCount,
              polyClosed: e.closed,
            });
          }
        }
      }
    } else if (e.type === 'XLINE' || e.type === 'RAY') {
      const len = Math.hypot(e.direction.x, e.direction.y);
      if (len > EPS && isFinitePoint(e.origin)) {
        prims.push({
          kind: e.type === 'XLINE' ? 'xline' : 'ray',
          origin: e.origin,
          dir: { x: e.direction.x / len, y: e.direction.y / len },
          length: Infinity,
          entityId: e.id,
          entityOrder: order,
        });
      }
    }
  }

  return prims;
}

function selectBestExact(candidates: readonly ScoredCandidate[]): SnapResult | null {
  if (candidates.length === 0) return null;

  let minDist = Infinity;
  for (const c of candidates) {
    if (c.distance < minDist) minDist = c.distance;
  }

  // Tie window: candidates within < 0.25 px of the closest exact candidate
  // are broken by canonical mode order, then distance/entity draw order.
  let winner: ScoredCandidate | null = null;
  for (const c of candidates) {
    if (c.distance - minDist >= TIE_PX) continue;
    if (!winner) {
      winner = c;
      continue;
    }
    if (c.modeRank !== winner.modeRank) {
      if (c.modeRank < winner.modeRank) winner = c;
      continue;
    }
    if (Math.abs(c.distance - winner.distance) > 1e-6) {
      if (c.distance < winner.distance) winner = c;
      continue;
    }
    if (c.entityOrder < winner.entityOrder) {
      winner = c;
    }
  }

  if (!winner) return null;
  return {
    point: { x: winner.point.x, y: winner.point.y },
    type: winner.type,
    entityId: winner.entityId,
    distance: winner.distance,
  };
}

export function pointSnap(
  point: Point2D,
  entities: CADEntity[],
  zoom: number,
  modes: readonly PointSnapMode[],
  options?: PointSnapOptions
): SnapResult | null {
  if (!isFinitePoint(point) || !Number.isFinite(zoom) || zoom <= 0 || modes.length === 0) {
    return null;
  }

  const aperturePx = options?.aperturePx ?? 8;
  if (!Number.isFinite(aperturePx) || aperturePx <= 0) return null;

  const ignoreHatch = options?.ignoreHatch !== false;
  const basePoint = isFinitePoint(options?.basePoint) ? options!.basePoint! : null;
  const modeSet = new Set<PointSnapMode>(modes);

  const wantEnd = modeSet.has('endpoint');
  const wantMid = modeSet.has('midpoint');
  const wantCen = modeSet.has('center');
  const wantInt = modeSet.has('intersection');
  const wantQua = modeSet.has('quadrant');
  const wantPer = modeSet.has('perpendicular') && basePoint !== null;
  const wantTan = modeSet.has('tangent') && basePoint !== null;
  const wantNea = modeSet.has('nearest');

  const directExact: ScoredCandidate[] = [];
  const rimCenters: ScoredCandidate[] = [];

  const pushDirect = (
    pt: Point2D,
    type: Exclude<PointSnapMode, 'nearest'>,
    entityId: string,
    entityOrder: number
  ) => {
    if (!isFinitePoint(pt)) return;
    const distance = Math.hypot(point.x - pt.x, point.y - pt.y) * zoom;
    if (Number.isFinite(distance) && distance <= aperturePx) {
      directExact.push({
        point: pt,
        type,
        entityId,
        distance,
        entityOrder,
        modeRank: EXACT_MODE_RANK[type],
      });
    }
  };

  // Pass 1: Per-entity exact point snaps (END, MID, direct CEN, rim CEN, QUA, PER, TAN).
  for (let order = 0; order < entities.length; order++) {
    const raw = entities[order];
    if (!raw.visible) continue;
    if (ignoreHatch && isHatchEntity(raw)) continue;

    const e = asAnyCadEntity(raw);

    if (e.type === 'LINE') {
      if (wantEnd) {
        pushDirect(e.start, 'endpoint', e.id, order);
        pushDirect(e.end, 'endpoint', e.id, order);
      }
      if (wantMid) {
        pushDirect(
          { x: (e.start.x + e.end.x) / 2, y: (e.start.y + e.end.y) / 2 },
          'midpoint',
          e.id,
          order
        );
      }
      if (wantPer && basePoint) {
        const dx = e.end.x - e.start.x;
        const dy = e.end.y - e.start.y;
        const len2 = dx * dx + dy * dy;
        const len = Math.sqrt(len2);
        if (len > EPS) {
          const rawT = ((basePoint.x - e.start.x) * dx + (basePoint.y - e.start.y) * dy) / len2;
          const tTol = EPS / len;
          if (rawT >= -tTol && rawT <= 1 + tTol) {
            const t = Math.max(0, Math.min(1, rawT));
            const foot = { x: e.start.x + t * dx, y: e.start.y + t * dy };
            if (Math.hypot(foot.x - basePoint.x, foot.y - basePoint.y) > EPS) {
              pushDirect(foot, 'perpendicular', e.id, order);
            }
          }
        }
      }
    } else if (e.type === 'CIRCLE' || e.type === 'ARC') {
      if (!isFinitePoint(e.center) || !Number.isFinite(e.radius) || e.radius <= EPS) continue;
      const isArc = e.type === 'ARC';
      const sweep = isArc ? arcSweep(e) : TAU;
      if (isArc && sweep <= ANG_TOL) continue;

      const circ: CircularPrim = {
        kind: 'circ',
        center: e.center,
        radius: e.radius,
        full: !isArc,
        startAngle: isArc ? normalizeAngle(e.startAngle) : 0,
        sweep,
        ccw: true,
        startPoint: isArc ? arcPoint(e, e.startAngle) : undefined,
        endPoint: isArc ? arcPoint(e, e.endAngle) : undefined,
        entityId: e.id,
        entityOrder: order,
      };

      if (isArc && wantEnd) {
        pushDirect(circ.startPoint!, 'endpoint', e.id, order);
        pushDirect(circ.endPoint!, 'endpoint', e.id, order);
      }
      if (isArc && wantMid) {
        pushDirect(arcPoint(e, e.startAngle + sweep / 2), 'midpoint', e.id, order);
      }
      if (wantCen) {
        const centerDistPx = Math.hypot(point.x - e.center.x, point.y - e.center.y) * zoom;
        if (Number.isFinite(centerDistPx) && centerDistPx <= aperturePx) {
          directExact.push({
            point: e.center,
            type: 'center',
            entityId: e.id,
            distance: centerDistPx,
            entityOrder: order,
            modeRank: EXACT_MODE_RANK.center,
          });
        } else {
          const rimDistPx = closestPointOnCircular(point, circ).distance * zoom;
          if (Number.isFinite(rimDistPx) && rimDistPx <= aperturePx) {
            rimCenters.push({
              point: e.center,
              type: 'center',
              entityId: e.id,
              distance: rimDistPx,
              entityOrder: order,
              modeRank: EXACT_MODE_RANK.center,
            });
          }
        }
      }
      if (wantQua) {
        for (const q of CARDINAL_ANGLES) {
          if (circ.full || angleOnCircular(q.angle, circ, ANG_TOL)) {
            pushDirect(
              { x: e.center.x + e.radius * q.cos, y: e.center.y + e.radius * q.sin },
              'quadrant',
              e.id,
              order
            );
          }
        }
      }
      if (wantPer && basePoint) {
        const vx = basePoint.x - e.center.x;
        const vy = basePoint.y - e.center.y;
        const d = Math.hypot(vx, vy);
        if (d > EPS) {
          const ux = vx / d;
          const uy = vy / d;
          const angNear = normalizeAngle(Math.atan2(uy, ux));
          const angFar = normalizeAngle(angNear + Math.PI);
          const nearPt = { x: e.center.x + e.radius * ux, y: e.center.y + e.radius * uy };
          const farPt = { x: e.center.x - e.radius * ux, y: e.center.y - e.radius * uy };
          if (
            (circ.full || angleOnCircular(angNear, circ, ANG_TOL)) &&
            Math.hypot(nearPt.x - basePoint.x, nearPt.y - basePoint.y) > EPS
          ) {
            pushDirect(nearPt, 'perpendicular', e.id, order);
          }
          if (
            (circ.full || angleOnCircular(angFar, circ, ANG_TOL)) &&
            Math.hypot(farPt.x - basePoint.x, farPt.y - basePoint.y) > EPS
          ) {
            pushDirect(farPt, 'perpendicular', e.id, order);
          }
        }
      }
      if (wantTan && basePoint) {
        const dx = basePoint.x - e.center.x;
        const dy = basePoint.y - e.center.y;
        const d = Math.hypot(dx, dy);
        if (d > e.radius + EPS) {
          const alpha = Math.atan2(dy, dx);
          const beta = Math.acos(Math.max(-1, Math.min(1, e.radius / d)));
          for (const theta of [normalizeAngle(alpha + beta), normalizeAngle(alpha - beta)]) {
            if (circ.full || angleOnCircular(theta, circ, ANG_TOL)) {
              pushDirect(
                {
                  x: e.center.x + e.radius * Math.cos(theta),
                  y: e.center.y + e.radius * Math.sin(theta),
                },
                'tangent',
                e.id,
                order
              );
            }
          }
        }
      }
    } else if (e.type === 'POLYLINE') {
      const verts = e.vertices;
      const n = verts.length;
      if (wantEnd) {
        for (const v of verts) {
          pushDirect({ x: v.x, y: v.y }, 'endpoint', e.id, order);
        }
      }
      if (n >= 2) {
        const segCount = e.closed ? n : n - 1;
        for (let i = 0; i < segCount; i++) {
          const p1 = verts[i];
          const p2 = verts[(i + 1) % n];
          if (wantMid) {
            pushDirect(bulgeMidpoint(p1, p2, p1.bulge), 'midpoint', e.id, order);
          }
          const bulgeArc = bulgeToArc(p1, p2, p1.bulge);
          if (bulgeArc) {
            if (wantCen) {
              const centerDistPx =
                Math.hypot(point.x - bulgeArc.center.x, point.y - bulgeArc.center.y) * zoom;
              if (Number.isFinite(centerDistPx) && centerDistPx <= aperturePx) {
                directExact.push({
                  point: bulgeArc.center,
                  type: 'center',
                  entityId: e.id,
                  distance: centerDistPx,
                  entityOrder: order,
                  modeRank: EXACT_MODE_RANK.center,
                });
              } else {
                const rimDistPx = pointToBulgedSegment(point, p1, p2, p1.bulge).distance * zoom;
                if (Number.isFinite(rimDistPx) && rimDistPx <= aperturePx) {
                  rimCenters.push({
                    point: bulgeArc.center,
                    type: 'center',
                    entityId: e.id,
                    distance: rimDistPx,
                    entityOrder: order,
                    modeRank: EXACT_MODE_RANK.center,
                  });
                }
              }
            }
            if (wantQua) {
              for (const q of CARDINAL_ANGLES) {
                if (angleOnBulgeArc(q.angle, bulgeArc, ANG_TOL)) {
                  pushDirect(
                    {
                      x: bulgeArc.center.x + bulgeArc.radius * q.cos,
                      y: bulgeArc.center.y + bulgeArc.radius * q.sin,
                    },
                    'quadrant',
                    e.id,
                    order
                  );
                }
              }
            }
            if (wantPer && basePoint) {
              const vx = basePoint.x - bulgeArc.center.x;
              const vy = basePoint.y - bulgeArc.center.y;
              const d = Math.hypot(vx, vy);
              if (d > EPS) {
                const ux = vx / d;
                const uy = vy / d;
                const angNear = normalizeAngle(Math.atan2(uy, ux));
                const angFar = normalizeAngle(angNear + Math.PI);
                const nearPt = {
                  x: bulgeArc.center.x + bulgeArc.radius * ux,
                  y: bulgeArc.center.y + bulgeArc.radius * uy,
                };
                const farPt = {
                  x: bulgeArc.center.x - bulgeArc.radius * ux,
                  y: bulgeArc.center.y - bulgeArc.radius * uy,
                };
                if (
                  angleOnBulgeArc(angNear, bulgeArc, ANG_TOL) &&
                  Math.hypot(nearPt.x - basePoint.x, nearPt.y - basePoint.y) > EPS
                ) {
                  pushDirect(nearPt, 'perpendicular', e.id, order);
                }
                if (
                  angleOnBulgeArc(angFar, bulgeArc, ANG_TOL) &&
                  Math.hypot(farPt.x - basePoint.x, farPt.y - basePoint.y) > EPS
                ) {
                  pushDirect(farPt, 'perpendicular', e.id, order);
                }
              }
            }
            if (wantTan && basePoint) {
              const dx = basePoint.x - bulgeArc.center.x;
              const dy = basePoint.y - bulgeArc.center.y;
              const d = Math.hypot(dx, dy);
              if (d > bulgeArc.radius + EPS) {
                const alpha = Math.atan2(dy, dx);
                const beta = Math.acos(Math.max(-1, Math.min(1, bulgeArc.radius / d)));
                for (const theta of [normalizeAngle(alpha + beta), normalizeAngle(alpha - beta)]) {
                  if (angleOnBulgeArc(theta, bulgeArc, ANG_TOL)) {
                    pushDirect(
                      {
                        x: bulgeArc.center.x + bulgeArc.radius * Math.cos(theta),
                        y: bulgeArc.center.y + bulgeArc.radius * Math.sin(theta),
                      },
                      'tangent',
                      e.id,
                      order
                    );
                  }
                }
              }
            }
          } else if (wantPer && basePoint) {
            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const len2 = dx * dx + dy * dy;
            const len = Math.sqrt(len2);
            if (len > EPS) {
              const rawT = ((basePoint.x - p1.x) * dx + (basePoint.y - p1.y) * dy) / len2;
              const tTol = EPS / len;
              if (rawT >= -tTol && rawT <= 1 + tTol) {
                const t = Math.max(0, Math.min(1, rawT));
                const foot = { x: p1.x + t * dx, y: p1.y + t * dy };
                if (Math.hypot(foot.x - basePoint.x, foot.y - basePoint.y) > EPS) {
                  pushDirect(foot, 'perpendicular', e.id, order);
                }
              }
            }
          }
        }
      }
    } else if (e.type === 'ELLIPSE') {
      if (wantCen && isFinitePoint(e.center)) {
        const centerDistPx = Math.hypot(point.x - e.center.x, point.y - e.center.y) * zoom;
        if (Number.isFinite(centerDistPx) && centerDistPx <= aperturePx) {
          directExact.push({
            point: e.center,
            type: 'center',
            entityId: e.id,
            distance: centerDistPx,
            entityOrder: order,
            modeRank: EXACT_MODE_RANK.center,
          });
        } else {
          const rimDistPx = pointToEllipseDistance(point, e).distance * zoom;
          if (Number.isFinite(rimDistPx) && rimDistPx <= aperturePx) {
            rimCenters.push({
              point: e.center,
              type: 'center',
              entityId: e.id,
              distance: rimDistPx,
              entityOrder: order,
              modeRank: EXACT_MODE_RANK.center,
            });
          }
        }
      }
      if (wantQua) {
        for (const q of ellipseQuadrantPoints(e)) {
          pushDirect(q, 'quadrant', e.id, order);
        }
      }
      if (wantEnd) {
        const eps = ellipseEndpoints(e);
        if (eps) {
          pushDirect(eps[0], 'endpoint', e.id, order);
          pushDirect(eps[1], 'endpoint', e.id, order);
        }
      }
    } else if (e.type === 'SPLINE') {
      if (wantEnd) {
        const eps = splineEndpoints(e);
        if (eps) {
          pushDirect(eps[0], 'endpoint', e.id, order);
          pushDirect(eps[1], 'endpoint', e.id, order);
        }
      }
    } else if (e.type === 'XLINE' || e.type === 'RAY') {
      const len = Math.hypot(e.direction.x, e.direction.y);
      if (len > EPS && isFinitePoint(e.origin)) {
        if (e.type === 'RAY' && wantEnd) {
          pushDirect(e.origin, 'endpoint', e.id, order);
        }
        if (wantPer && basePoint) {
          const foot = perpendicularFootOnGuide(basePoint, e);
          if (foot && Math.hypot(foot.x - basePoint.x, foot.y - basePoint.y) > EPS) {
            pushDirect(foot, 'perpendicular', e.id, order);
          }
        }
      }
    }
  }

  // Pass 2: Pairwise curve intersections (INT).
  let cachedPrims: CurvePrim[] | null = null;
  if (wantInt) {
    cachedPrims = extractPrimitives(entities, ignoreHatch);
    for (let i = 0; i < cachedPrims.length; i++) {
      const a = cachedPrims[i];
      if (a.kind === 'xline' || a.kind === 'ray') continue;
      for (let j = i + 1; j < cachedPrims.length; j++) {
        const b = cachedPrims[j];
        if (b.kind === 'xline' || b.kind === 'ray') continue;
        if (a.entityId === b.entityId && areAdjacentSamePolylineSegments(a, b)) continue;

        let pts: Point2D[] = [];
        if (a.kind !== 'circ' && b.kind !== 'circ') {
          pts = intersectLinearLinear(a, b);
        } else if (a.kind !== 'circ' && b.kind === 'circ') {
          pts = intersectLinearCircular(a, b);
        } else if (a.kind === 'circ' && b.kind !== 'circ') {
          pts = intersectLinearCircular(b, a);
        } else if (a.kind === 'circ' && b.kind === 'circ') {
          pts = intersectCircularCircular(a, b);
        }

        const primaryOrder = Math.min(a.entityOrder, b.entityOrder);
        const primaryEntityId = a.entityOrder <= b.entityOrder ? a.entityId : b.entityId;
        for (const pt of pts) {
          pushDirect(pt, 'intersection', primaryEntityId, primaryOrder);
        }
      }
    }

    // Intersections involving ELLIPSE / SPLINE with finite linear segments, and XLINE/RAY with all entities.
    const visibleAny = entities
      .map((raw, order) => ({ raw, any: asAnyCadEntity(raw), order }))
      .filter(({ raw }) => raw.visible && !(ignoreHatch && isHatchEntity(raw)));

    for (const item of visibleAny) {
      if (item.any.type === 'ELLIPSE' || item.any.type === 'SPLINE') {
        for (const prim of cachedPrims) {
          if (prim.kind !== 'seg') continue;
          const primaryOrder = Math.min(prim.entityOrder, item.order);
          const primaryEntityId = prim.entityOrder <= item.order ? prim.entityId : item.any.id;
          const hits =
            item.any.type === 'ELLIPSE'
              ? intersectLineWithEllipse(prim.origin, prim.dir, item.any, 0, prim.length)
              : intersectLineWithSpline(prim.origin, prim.dir, item.any, 0, prim.length);
          for (const hit of hits) {
            pushDirect(hit.point, 'intersection', primaryEntityId, primaryOrder);
          }
        }
      } else if (item.any.type === 'XLINE' || item.any.type === 'RAY') {
        for (const other of visibleAny) {
          if (other.order === item.order) continue;
          if ((other.any.type === 'XLINE' || other.any.type === 'RAY') && other.order < item.order) {
            continue;
          }
          const pts = intersectInfiniteGuideWithEntity(item.any, other.any);
          const primaryOrder = Math.min(item.order, other.order);
          const primaryEntityId = item.order <= other.order ? item.any.id : other.any.id;
          for (const pt of pts) {
            pushDirect(pt, 'intersection', primaryEntityId, primaryOrder);
          }
        }
      }
    }
  }

  // Tier 0: Direct exact snaps win over rim-triggered center and nearest.
  const bestDirect = selectBestExact(directExact);
  if (bestDirect) return bestDirect;

  // Tier 1: Rim-triggered center snaps win over nearest.
  const bestRimCenter = selectBestExact(rimCenters);
  if (bestRimCenter) return bestRimCenter;

  // Tier 2: Nearest (NEA) — strictly evaluated AFTER all exact snaps so it never masks them.
  if (!wantNea) return null;

  const prims = cachedPrims ?? extractPrimitives(entities, ignoreHatch);
  type NearestMatch = { point: Point2D; entityId: string; distance: number; entityOrder: number };
  let bestNearest: NearestMatch | null = null;

  const considerNearest = (pt: Point2D, worldDist: number, entityId: string, entityOrder: number) => {
    const distPx = worldDist * zoom;
    if (!Number.isFinite(distPx) || distPx > aperturePx) return;
    if (
      !bestNearest ||
      distPx < bestNearest.distance - 1e-6 ||
      (Math.abs(distPx - bestNearest.distance) <= 1e-6 && entityOrder < bestNearest.entityOrder)
    ) {
      bestNearest = {
        point: pt,
        entityId,
        distance: distPx,
        entityOrder,
      };
    }
  };

  for (const prim of prims) {
    if (prim.kind === 'xline' || prim.kind === 'ray') continue;
    const res =
      prim.kind === 'circ' ? closestPointOnCircular(point, prim) : closestPointOnLinear(point, prim);
    considerNearest(res.point, res.distance, prim.entityId, prim.entityOrder);
  }

  for (let order = 0; order < entities.length; order++) {
    const raw = entities[order];
    if (!raw.visible) continue;
    if (ignoreHatch && isHatchEntity(raw)) continue;
    const e = asAnyCadEntity(raw);
    if (e.type === 'ELLIPSE') {
      const proj = pointToEllipseDistance(point, e);
      considerNearest(proj.point, proj.distance, e.id, order);
    } else if (e.type === 'SPLINE') {
      const proj = pointToSplineDistance(point, e);
      considerNearest(proj.point, proj.distance, e.id, order);
    } else if (e.type === 'XLINE' || e.type === 'RAY') {
      const proj = pointToInfiniteGuide(point, e);
      considerNearest(proj.point, proj.distance, e.id, order);
    }
  }

  const nearestWinner = bestNearest as NearestMatch | null;
  if (!nearestWinner) return null;
  return {
    point: { x: nearestWinner.point.x, y: nearestWinner.point.y },
    type: 'nearest',
    entityId: nearestWinner.entityId,
    distance: nearestWinner.distance,
  };
}
