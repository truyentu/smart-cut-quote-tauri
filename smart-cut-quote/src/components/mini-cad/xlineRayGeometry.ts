/**
 * Infinite Construction Lines (XLINE) & Semi-Infinite Rays (RAY) Geometry Engine
 * Contract #20: F-XLINE-RAY-CONSTRUCT (CAD-PATTERN-DRAW-B01)
 *
 * Clean-room TypeScript implementation with explicit geometric tolerances:
 * - EPS = 1e-7 mm
 * - COORD_LIMIT = 1e6 mm (±1,000,000 mm)
 * - ANG_TOL = 1e-9 rad
 *
 * Semantics & CNC Contour Safety:
 * - XLINE & RAY are always created with `cncIntent: 'non-cut'`.
 * - Exact Liang-Barsky / Cyrus-Beck clipping to viewport bounds for infinite rendering.
 * - Full OSNAP support (PER, NEA, INT) against LINE, CIRCLE, ARC, bulged POLYLINE,
 *   ELLIPSE, SPLINE, XLINE, and RAY.
 * - Exact Trim Promotion Lifecycle:
 *   - Trimming one infinite tail of XLINE -> RAY (`cncIntent: 'non-cut'`).
 *   - Trimming a finite middle span of XLINE -> 2 opposite RAYs (`cncIntent: 'non-cut'`).
 *   - Trimming the infinite tail of RAY -> finite LINE (`cncIntent: 'cut'`, CNC eligible!).
 *   - Trimming the finite origin end of RAY -> RAY with origin shifted to cut point.
 * - CNC cut-inventory partitioning automatically excludes XLINE/RAY and `cncIntent: 'non-cut'`.
 */

import type { BoundingBox, LineEntity, Point2D } from '../../lib/dxf-editor/types';
import { ANG_TOL, GEOM_EPS, angleOnBulgeArc, bulgeToArc, normalizeAngle } from './bulgeGeometry';
import type { AnyCadEntity, BlockDefinition, CncIntent, RayCadEntity, XLineCadEntity } from './cadEntities';
import { angleOnArc } from './curveGeometry';
import { intersectLineWithEllipse, intersectLineWithSpline } from './ellipseSplineGeometry';
import { expandInsertPrimitives } from './blockEngine';

export const XLINE_EPS = GEOM_EPS; // 1e-7 mm
export const XLINE_COORD_LIMIT = 1e6; // ±1,000,000 mm
export const XLINE_ANG_TOL = ANG_TOL; // 1e-9 rad
export const XLINE_DEFAULT_PICK_TOL = 2; // mm

const EPS = XLINE_EPS;
const COORD_LIMIT = XLINE_COORD_LIMIT;
const DET_TOL = 1e-11;

let nextGuideId = 1;

function makeGuideId(prefix: 'xline' | 'ray' | 'line', explicitId?: string): string {
  if (explicitId && explicitId.trim().length > 0) {
    return explicitId;
  }
  return `${prefix}-${nextGuideId++}`;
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

function cleanZero(v: number): number {
  return Math.abs(v) < 1e-15 ? 0 : v;
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function dot(a: Point2D, b: Point2D): number {
  return a.x * b.x + a.y * b.y;
}

function cross(a: Point2D, b: Point2D): number {
  return a.x * b.y - a.y * b.x;
}

function normalizeDirection(vec: Point2D, label: string): Point2D {
  if (!Number.isFinite(vec.x) || !Number.isFinite(vec.y)) {
    throw new Error(`${label} có vector hướng không hữu hạn.`);
  }
  const len = Math.hypot(vec.x, vec.y);
  if (!Number.isFinite(len) || len <= EPS) {
    throw new Error(`${label} có vector hướng suy biến (≤ 1e-7 mm).`);
  }
  return {
    x: cleanZero(vec.x / len),
    y: cleanZero(vec.y / len),
  };
}

function unitFromAngleDeg(angleDeg: number, label: string): Point2D {
  if (!Number.isFinite(angleDeg)) {
    throw new Error(`${label} phải có góc hữu hạn.`);
  }
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cleanZero(Math.cos(rad)),
    y: cleanZero(Math.sin(rad)),
  };
}

// ============================================================================
// Public Types
// ============================================================================

export type XLineMode = 'hor' | 'ver' | 'ang' | 'twoPoint';

export interface CreateXLineParams {
  id?: string;
  origin: Point2D;
  mode: XLineMode;
  secondPoint?: Point2D;
  angleDeg?: number;
  layer: string;
  color: string;
  lineType?: string;
  lineWeight?: string;
  visible?: boolean;
  locked?: boolean;
}

export interface GuideStyleOptions {
  id?: string;
  layer?: string;
  color?: string;
  lineType?: string;
  lineWeight?: string;
  visible?: boolean;
  locked?: boolean;
}

export interface CreateRayParams {
  id?: string;
  origin: Point2D;
  secondPoint?: Point2D;
  angleDeg?: number;
  layer: string;
  color: string;
  lineType?: string;
  lineWeight?: string;
  visible?: boolean;
  locked?: boolean;
}

export interface InfiniteGuideProjection {
  point: Point2D;
  distance: number;
  /** Signed distance along unit direction from origin (always >= 0 for RAY). */
  paramT: number;
}

export type PromotedLineEntity = LineEntity & {
  lineType?: string;
  lineWeight?: string;
  cncIntent?: CncIntent;
};

export interface TrimInfiniteGuideResult {
  result: Array<XLineCadEntity | RayCadEntity | PromotedLineEntity>;
}

export interface CncCutInventory {
  cutReadyCount: number;
  nonCutCount: number;
  etchCount: number;
  cutEntities: AnyCadEntity[];
  nonCutEntities: AnyCadEntity[];
  etchEntities: AnyCadEntity[];
}

// ============================================================================
// 1. Creation Helpers: XLINE, Offset XLINE, RAY
// ============================================================================

/**
 * Create an infinite construction line (`XLINE`) tagged `cncIntent: 'non-cut'`
 * with normalized unit direction vector.
 */
export function createXLine(params: CreateXLineParams): XLineCadEntity {
  const origin = assertPoint(params.origin, 'Điểm gốc XLINE');

  let direction: Point2D;
  if (params.mode === 'hor') {
    direction = { x: 1, y: 0 };
  } else if (params.mode === 'ver') {
    direction = { x: 0, y: 1 };
  } else if (params.mode === 'ang') {
    if (params.angleDeg === undefined) {
      throw new Error('XLINE chế độ Ang yêu cầu nhập góc angleDeg.');
    }
    direction = unitFromAngleDeg(params.angleDeg, 'XLINE');
  } else if (params.mode === 'twoPoint') {
    const p2 = assertPoint(params.secondPoint, 'Điểm thứ hai của XLINE');
    direction = normalizeDirection({ x: p2.x - origin.x, y: p2.y - origin.y }, 'XLINE');
  } else {
    throw new Error(`Chế độ XLINE không hợp lệ: ${String(params.mode)}`);
  }

  const entity: XLineCadEntity = {
    id: makeGuideId('xline', params.id),
    type: 'XLINE',
    origin,
    direction,
    layer: params.layer,
    color: params.color,
    visible: params.visible ?? true,
    locked: params.locked ?? false,
    cncIntent: 'non-cut',
  };
  if (params.lineType !== undefined) entity.lineType = params.lineType;
  if (params.lineWeight !== undefined) entity.lineWeight = params.lineWeight;

  return entity;
}

/**
 * Create a parallel construction `XLINE` offset from a `LINE`, `XLINE`, or `RAY`
 * by `distance > 1e-7 mm` toward `sidePoint` (`XLINE Offset` mode).
 */
export function createOffsetXLine(
  source: LineEntity | XLineCadEntity | RayCadEntity,
  distance: number,
  sidePoint: Point2D,
  style: GuideStyleOptions = {}
): XLineCadEntity {
  if (!Number.isFinite(distance) || distance <= EPS || distance > COORD_LIMIT) {
    throw new Error('Khoảng cách Offset XLINE phải hữu hạn, > 1e-7 mm và ≤ 1.000.000 mm.');
  }
  const side = assertPoint(sidePoint, 'Điểm chọn phía Offset XLINE');

  let baseOrigin: Point2D;
  let dir: Point2D;
  if (source.type === 'LINE') {
    const start = assertPoint(source.start, 'Điểm đầu LINE nguồn');
    const end = assertPoint(source.end, 'Điểm cuối LINE nguồn');
    baseOrigin = start;
    dir = normalizeDirection({ x: end.x - start.x, y: end.y - start.y }, 'LINE nguồn');
  } else {
    baseOrigin = assertPoint(source.origin, `Điểm gốc ${source.type} nguồn`);
    dir = normalizeDirection(source.direction, `${source.type} nguồn`);
  }

  const signedSide = cross(dir, { x: side.x - baseOrigin.x, y: side.y - baseOrigin.y });
  if (Math.abs(signedSide) <= EPS) {
    throw new Error('Điểm chọn phía nằm trùng trên đường nguồn; không xác định được phía Offset.');
  }

  const sign = signedSide > 0 ? 1 : -1;
  // Left unit normal of dir is (-dir.y, dir.x).
  const offsetOrigin = assertPoint(
    {
      x: baseOrigin.x - dir.y * distance * sign,
      y: baseOrigin.y + dir.x * distance * sign,
    },
    'Điểm gốc XLINE sau Offset'
  );

  const srcStyled = source as { lineType?: string; lineWeight?: string };
  const entity: XLineCadEntity = {
    id: makeGuideId('xline', style.id),
    type: 'XLINE',
    origin: offsetOrigin,
    direction: dir,
    layer: style.layer ?? source.layer,
    color: style.color ?? source.color,
    visible: style.visible ?? true,
    locked: style.locked ?? false,
    cncIntent: 'non-cut',
  };
  const lineType = style.lineType ?? srcStyled.lineType;
  const lineWeight = style.lineWeight ?? srcStyled.lineWeight;
  if (lineType !== undefined) entity.lineType = lineType;
  if (lineWeight !== undefined) entity.lineWeight = lineWeight;

  return entity;
}

/**
 * Create a semi-infinite construction ray (`RAY`) starting at `origin`,
 * tagged `cncIntent: 'non-cut'` with normalized unit direction vector.
 */
export function createRay(params: CreateRayParams): RayCadEntity {
  const origin = assertPoint(params.origin, 'Điểm gốc RAY');

  let direction: Point2D;
  if (params.secondPoint !== undefined) {
    const p2 = assertPoint(params.secondPoint, 'Điểm hướng của RAY');
    direction = normalizeDirection({ x: p2.x - origin.x, y: p2.y - origin.y }, 'RAY');
  } else if (params.angleDeg !== undefined) {
    direction = unitFromAngleDeg(params.angleDeg, 'RAY');
  } else {
    throw new Error('RAY yêu cầu điểm hướng secondPoint hoặc góc angleDeg.');
  }

  const entity: RayCadEntity = {
    id: makeGuideId('ray', params.id),
    type: 'RAY',
    origin,
    direction,
    layer: params.layer,
    color: params.color,
    visible: params.visible ?? true,
    locked: params.locked ?? false,
    cncIntent: 'non-cut',
  };
  if (params.lineType !== undefined) entity.lineType = params.lineType;
  if (params.lineWeight !== undefined) entity.lineWeight = params.lineWeight;

  return entity;
}

// ============================================================================
// 2. Viewport Clipping (Liang-Barsky / Cyrus-Beck)
// ============================================================================

/**
 * Exact Liang-Barsky / Cyrus-Beck clipping of an `XLINE` or `RAY` against a world-space
 * viewport bounding box `[minX, maxX] × [minY, maxY]` for finite canvas rendering.
 * Returns `[pStart, pEnd]` ordered along the guide's direction, or `null` if outside the viewport.
 */
export function clipInfiniteGuideToViewport(
  entity: XLineCadEntity | RayCadEntity,
  bounds: BoundingBox
): [Point2D, Point2D] | null {
  if (
    !Number.isFinite(bounds.minX) ||
    !Number.isFinite(bounds.minY) ||
    !Number.isFinite(bounds.maxX) ||
    !Number.isFinite(bounds.maxY) ||
    bounds.maxX < bounds.minX ||
    bounds.maxY < bounds.minY
  ) {
    return null;
  }

  const ox = entity.origin.x;
  const oy = entity.origin.y;
  if (!Number.isFinite(ox) || !Number.isFinite(oy)) return null;

  const dirLen = Math.hypot(entity.direction.x, entity.direction.y);
  if (!Number.isFinite(dirLen) || dirLen <= EPS) return null;
  const dx = entity.direction.x / dirLen;
  const dy = entity.direction.y / dirLen;

  let tMin = entity.type === 'RAY' ? 0 : -Infinity;
  let tMax = Infinity;

  // Clip against X slab [minX, maxX]
  if (Math.abs(dx) <= 1e-12) {
    if (ox < bounds.minX - EPS || ox > bounds.maxX + EPS) {
      return null;
    }
  } else {
    const tx1 = (bounds.minX - ox) / dx;
    const tx2 = (bounds.maxX - ox) / dx;
    tMin = Math.max(tMin, Math.min(tx1, tx2));
    tMax = Math.min(tMax, Math.max(tx1, tx2));
  }

  // Clip against Y slab [minY, maxY]
  if (Math.abs(dy) <= 1e-12) {
    if (oy < bounds.minY - EPS || oy > bounds.maxY + EPS) {
      return null;
    }
  } else {
    const ty1 = (bounds.minY - oy) / dy;
    const ty2 = (bounds.maxY - oy) / dy;
    tMin = Math.max(tMin, Math.min(ty1, ty2));
    tMax = Math.min(tMax, Math.max(ty1, ty2));
  }

  if (!Number.isFinite(tMin) || !Number.isFinite(tMax) || tMax - tMin <= EPS) {
    return null;
  }

  return [
    { x: ox + tMin * dx, y: oy + tMin * dy },
    { x: ox + tMax * dx, y: oy + tMax * dy },
  ];
}

// ============================================================================
// 3. Projection & OSNAP Helpers (PER / NEA / INT)
// ============================================================================

/**
 * Project a query point onto an `XLINE` (`t ∈ (-∞, +∞)`) or `RAY` (`t ∈ [0, +∞)`).
 * Supports `NEA` (nearest) and `PER` (perpendicular foot when `paramT > 0` or on `XLINE`).
 */
export function pointToInfiniteGuide(
  point: Point2D,
  entity: XLineCadEntity | RayCadEntity
): InfiniteGuideProjection {
  const dir = normalizeDirection(entity.direction, entity.type);
  const rawT = dot({ x: point.x - entity.origin.x, y: point.y - entity.origin.y }, dir);
  const paramT = entity.type === 'RAY' ? Math.max(0, rawT) : rawT;
  const closest: Point2D = {
    x: entity.origin.x + paramT * dir.x,
    y: entity.origin.y + paramT * dir.y,
  };
  return {
    point: closest,
    distance: dist(point, closest),
    paramT,
  };
}

/**
 * Exact perpendicular foot from `basePoint` onto an `XLINE` or `RAY` for `PER` OSNAP.
 * Returns `null` for a `RAY` when the perpendicular foot falls strictly behind its origin (`t < -EPS`).
 */
export function perpendicularFootOnGuide(
  basePoint: Point2D,
  entity: XLineCadEntity | RayCadEntity
): Point2D | null {
  const dir = normalizeDirection(entity.direction, entity.type);
  const t = dot({ x: basePoint.x - entity.origin.x, y: basePoint.y - entity.origin.y }, dir);
  if (entity.type === 'RAY' && t < -EPS) {
    return null;
  }
  const clampedT = entity.type === 'RAY' ? Math.max(0, t) : t;
  const pt: Point2D = {
    x: entity.origin.x + clampedT * dir.x,
    y: entity.origin.y + clampedT * dir.y,
  };
  return isValidPoint(pt) ? pt : null;
}

/**
 * Well-conditioned line/ray intersection against a circle.
 * Returns all valid parameters `t >= tMin` along `O + t * D`.
 */
function intersectGuideWithCircleParams(
  origin: Point2D,
  dir: Point2D,
  tMin: number,
  center: Point2D,
  radius: number
): number[] {
  if (!Number.isFinite(radius) || radius <= EPS) return [];
  const tCenter = dot({ x: center.x - origin.x, y: center.y - origin.y }, dir);
  const closestX = origin.x + tCenter * dir.x;
  const closestY = origin.y + tCenter * dir.y;
  const perpDist = Math.hypot(closestX - center.x, closestY - center.y);

  if (perpDist > radius + EPS) return [];

  const roots: number[] = [];
  if (Math.abs(perpDist - radius) <= EPS) {
    if (tCenter >= tMin - EPS) roots.push(Math.max(tMin, tCenter));
    return roots;
  }

  const halfChord = Math.sqrt(Math.max(0, radius * radius - perpDist * perpDist));
  const t1 = tCenter - halfChord;
  const t2 = tCenter + halfChord;
  if (t1 >= tMin - EPS) roots.push(Math.max(tMin, t1));
  if (t2 >= tMin - EPS) roots.push(Math.max(tMin, t2));
  return roots;
}

/**
 * Compute all exact geometric intersection points between an `XLINE` or `RAY` and another entity.
 * Supports `LINE`, `CIRCLE`, `ARC`, straight & bulged `POLYLINE`, `ELLIPSE`, `SPLINE`, `XLINE`, and `RAY`.
 * Results are deduplicated within `EPS` and sorted ascending along the guide's direction.
 */
export function intersectInfiniteGuideWithEntity(
  guide: XLineCadEntity | RayCadEntity,
  other: AnyCadEntity
): Point2D[] {
  if (!other.visible) return [];
  if (guide.id && other.id && guide.id === other.id) return [];

  const origin = guide.origin;
  if (!isValidPoint(origin)) return [];
  const dir = normalizeDirection(guide.direction, guide.type);
  const tMin = guide.type === 'RAY' ? 0 : -Infinity;

  const hits: Array<{ point: Point2D; t: number }> = [];

  const addHit = (t: number, pt?: Point2D) => {
    if (!Number.isFinite(t) || t < tMin - EPS) return;
    const clampedT = Math.max(tMin, t);
    const p = pt ?? { x: origin.x + clampedT * dir.x, y: origin.y + clampedT * dir.y };
    if (!isValidPoint(p)) return;
    if (hits.every((h) => dist(h.point, p) > 1e-6)) {
      hits.push({ point: p, t: clampedT });
    }
  };

  const intersectSegment = (p1: Point2D, p2: Point2D) => {
    const vx = p2.x - p1.x;
    const vy = p2.y - p1.y;
    const segLen = Math.hypot(vx, vy);
    if (!Number.isFinite(segLen) || segLen <= EPS) return;
    const ux = vx / segLen;
    const uy = vy / segLen;
    const denom = cross(dir, { x: ux, y: uy });
    if (Math.abs(denom) <= DET_TOL) return;
    const delta = { x: p1.x - origin.x, y: p1.y - origin.y };
    const t = cross(delta, { x: ux, y: uy }) / denom;
    const u = cross(delta, dir) / denom;
    if (u >= -EPS && u <= segLen + EPS) {
      addHit(t);
    }
  };

  switch (other.type) {
    case 'LINE': {
      intersectSegment(other.start, other.end);
      break;
    }

    case 'XLINE':
    case 'RAY': {
      const otherDir = normalizeDirection(other.direction, other.type);
      const denom = cross(dir, otherDir);
      if (Math.abs(denom) <= DET_TOL) break;
      const delta = { x: other.origin.x - origin.x, y: other.origin.y - origin.y };
      const t = cross(delta, otherDir) / denom;
      const u = cross(delta, dir) / denom;
      const uMin = other.type === 'RAY' ? 0 : -Infinity;
      if (u >= uMin - EPS) {
        addHit(t);
      }
      break;
    }

    case 'CIRCLE': {
      const ts = intersectGuideWithCircleParams(origin, dir, tMin, other.center, other.radius);
      for (const t of ts) addHit(t);
      break;
    }

    case 'ARC': {
      const ts = intersectGuideWithCircleParams(origin, dir, tMin, other.center, other.radius);
      for (const t of ts) {
        const pt = { x: origin.x + t * dir.x, y: origin.y + t * dir.y };
        const angle = normalizeAngle(Math.atan2(pt.y - other.center.y, pt.x - other.center.x));
        if (angleOnArc(angle, other)) {
          addHit(t, pt);
        }
      }
      break;
    }

    case 'POLYLINE': {
      const verts = other.vertices;
      const n = verts.length;
      if (n < 2) break;
      const segCount = other.closed ? n : n - 1;
      for (let i = 0; i < segCount; i++) {
        const p1 = verts[i];
        const p2 = verts[(i + 1) % n];
        const arc = bulgeToArc(p1, p2, p1.bulge);
        if (!arc) {
          intersectSegment(p1, p2);
        } else {
          const ts = intersectGuideWithCircleParams(origin, dir, tMin, arc.center, arc.radius);
          const angTol = Math.max(XLINE_ANG_TOL, EPS / Math.max(arc.radius, 1));
          for (const t of ts) {
            const pt = { x: origin.x + t * dir.x, y: origin.y + t * dir.y };
            const angle = normalizeAngle(Math.atan2(pt.y - arc.center.y, pt.x - arc.center.x));
            if (angleOnBulgeArc(angle, arc, angTol)) {
              addHit(t, pt);
            }
          }
        }
      }
      break;
    }

    case 'ELLIPSE': {
      const ellipseHits = intersectLineWithEllipse(origin, dir, other, tMin, Infinity);
      for (const h of ellipseHits) {
        addHit(h.lineT, h.point);
      }
      break;
    }

    case 'SPLINE': {
      const splineHits = intersectLineWithSpline(origin, dir, other, tMin, Infinity);
      for (const h of splineHits) {
        addHit(h.lineT, h.point);
      }
      break;
    }

    default:
      break;
  }

  hits.sort((a, b) => a.t - b.t);
  return hits.map((h) => h.point);
}

// ============================================================================
// 4. Trim Promotion Lifecycle: XLINE -> RAY -> LINE
// ============================================================================

function buildPromotedRay(
  template: XLineCadEntity | RayCadEntity,
  origin: Point2D,
  direction: Point2D,
  idOverride?: string
): RayCadEntity {
  const ray: RayCadEntity = {
    id: idOverride ?? template.id,
    type: 'RAY',
    origin: assertPoint(origin, 'Điểm gốc RAY sau Trim'),
    direction: normalizeDirection(direction, 'RAY sau Trim'),
    layer: template.layer,
    color: template.color,
    visible: template.visible,
    locked: template.locked,
    cncIntent: 'non-cut',
  };
  if (template.lineType !== undefined) ray.lineType = template.lineType;
  if (template.lineWeight !== undefined) ray.lineWeight = template.lineWeight;
  return ray;
}

function buildPromotedLine(
  template: XLineCadEntity | RayCadEntity,
  start: Point2D,
  end: Point2D,
  idOverride?: string
): PromotedLineEntity {
  const pStart = assertPoint(start, 'Điểm đầu LINE sau Trim');
  const pEnd = assertPoint(end, 'Điểm cuối LINE sau Trim');
  if (dist(pStart, pEnd) <= EPS) {
    throw new Error('Đoạn LINE sau khi Trim có chiều dài suy biến (≤ 1e-7 mm).');
  }
  const line: PromotedLineEntity = {
    id: idOverride ?? template.id,
    type: 'LINE',
    start: pStart,
    end: pEnd,
    layer: template.layer,
    color: template.color,
    visible: template.visible,
    locked: template.locked,
    cncIntent: 'cut',
  };
  if (template.lineType !== undefined) line.lineType = template.lineType;
  if (template.lineWeight !== undefined) line.lineWeight = template.lineWeight;
  return line;
}

/**
 * Trim an infinite `XLINE` or semi-infinite `RAY` against cutting boundaries at `pick`.
 *
 * Trim Promotion Lifecycle:
 * - `XLINE`:
 *   - Trim either infinite tail -> single `RAY` (`cncIntent: 'non-cut'`).
 *   - Trim finite middle span between 2 cuts -> 2 opposite `RAY`s (`cncIntent: 'non-cut'`).
 * - `RAY`:
 *   - Trim infinite tail -> finite `LINE` `[origin, cutPoint]` (`cncIntent: 'cut'`, CNC eligible!).
 *   - Trim finite origin end `[origin, cutPoint]` -> `RAY` with `origin` shifted to `cutPoint`.
 *   - Trim finite interior span between 2 cuts -> promoted finite `LINE` + shifted `RAY`.
 */
export function trimInfiniteGuide(
  guide: XLineCadEntity | RayCadEntity,
  boundaries: readonly AnyCadEntity[],
  pick: Point2D,
  maxPickDist = XLINE_DEFAULT_PICK_TOL
): TrimInfiniteGuideResult {
  assertPoint(pick, 'Điểm chọn Trim');
  if (!Number.isFinite(maxPickDist) || maxPickDist < 0) {
    throw new Error('Dung sai chọn Trim phải là số không âm hữu hạn.');
  }
  if (!guide.visible || guide.locked) {
    throw new Error('Đường dựng hình phải đang hiển thị và không bị khóa.');
  }

  const origin = assertPoint(guide.origin, `Điểm gốc ${guide.type}`);
  const dir = normalizeDirection(guide.direction, guide.type);

  const proj = pointToInfiniteGuide(pick, guide);
  if (proj.distance > maxPickDist) {
    throw new Error(
      `Điểm chọn quá xa ${guide.type} (vượt dung sai ${maxPickDist} mm).`
    );
  }

  const pickT = dot({ x: pick.x - origin.x, y: pick.y - origin.y }, dir);
  if (guide.type === 'RAY' && pickT < -EPS) {
    throw new Error('Điểm chọn nằm phía sau điểm gốc của RAY.');
  }

  // Collect all unique intersection parameters along guide.
  const rawCuts: number[] = [];
  for (const boundary of boundaries) {
    const pts = intersectInfiniteGuideWithEntity(guide, boundary);
    for (const pt of pts) {
      const t = dot({ x: pt.x - origin.x, y: pt.y - origin.y }, dir);
      if (guide.type === 'RAY' && t <= EPS) continue;
      rawCuts.push(t);
    }
  }
  rawCuts.sort((a, b) => a - b);

  const cuts: number[] = [];
  for (const t of rawCuts) {
    if (cuts.length === 0 || t - cuts[cuts.length - 1] > EPS) {
      cuts.push(t);
    }
  }

  if (cuts.length === 0) {
    throw new Error(`Không có giao điểm biên hợp lệ để Trim ${guide.type}.`);
  }

  if (cuts.some((t) => Math.abs(t - pickT) <= EPS)) {
    throw new Error('Điểm chọn trùng đúng giao điểm biên; hãy chọn rõ phía cần cắt bỏ.');
  }

  const at = (t: number): Point2D => ({
    x: origin.x + t * dir.x,
    y: origin.y + t * dir.y,
  });

  if (guide.type === 'XLINE') {
    const firstCut = cuts[0];
    const lastCut = cuts[cuts.length - 1];

    // Case 1a: Trim negative infinite tail (-∞, firstCut) -> keep RAY [firstCut, +∞) along +dir.
    if (pickT < firstCut) {
      return {
        result: [buildPromotedRay(guide, at(firstCut), dir)],
      };
    }

    // Case 1b: Trim positive infinite tail (lastCut, +∞) -> keep RAY (-∞, lastCut] along -dir.
    if (pickT > lastCut) {
      return {
        result: [buildPromotedRay(guide, at(lastCut), { x: -dir.x, y: -dir.y })],
      };
    }

    // Case 1c: Trim middle finite span (lo, hi) -> keep 2 opposite RAYs.
    let lo = firstCut;
    let hi = lastCut;
    for (let i = 0; i < cuts.length - 1; i++) {
      if (pickT > cuts[i] && pickT < cuts[i + 1]) {
        lo = cuts[i];
        hi = cuts[i + 1];
        break;
      }
    }

    const leftRay = buildPromotedRay(guide, at(lo), { x: -dir.x, y: -dir.y }, guide.id);
    const rightRay = buildPromotedRay(
      guide,
      at(hi),
      dir,
      makeGuideId('ray', guide.id ? `${guide.id}-split` : undefined)
    );
    return {
      result: [leftRay, rightRay],
    };
  }

  // guide.type === 'RAY' (domain [0, +∞), all cuts > EPS)
  const firstCut = cuts[0];
  const lastCut = cuts[cuts.length - 1];

  // Case 2a: Trim infinite tail (lastCut, +∞) -> promote kept [0, lastCut] to finite LINE (`cncIntent: 'cut'`)!
  if (pickT > lastCut) {
    return {
      result: [buildPromotedLine(guide, origin, at(lastCut))],
    };
  }

  // Case 2b: Trim finite origin end [0, firstCut) -> shift RAY.origin to at(firstCut).
  if (pickT < firstCut) {
    return {
      result: [buildPromotedRay(guide, at(firstCut), dir)],
    };
  }

  // Case 2c: Trim interior finite span (lo, hi) between 2 positive cuts -> promoted LINE [0, lo] + shifted RAY [hi, +∞).
  let lo = firstCut;
  let hi = lastCut;
  for (let i = 0; i < cuts.length - 1; i++) {
    if (pickT > cuts[i] && pickT < cuts[i + 1]) {
      lo = cuts[i];
      hi = cuts[i + 1];
      break;
    }
  }

  const promotedLine = buildPromotedLine(guide, origin, at(lo), guide.id);
  const tailRay = buildPromotedRay(
    guide,
    at(hi),
    dir,
    makeGuideId('ray', guide.id ? `${guide.id}-tail` : undefined)
  );
  return {
    result: [promotedLine, tailRay],
  };
}

// ============================================================================
// 5. CNC Cut-Contour Inventory Isolation
// ============================================================================

const ALWAYS_NON_CUT_TYPES = new Set<string>([
  'XLINE',
  'RAY',
  'DIMENSION',
  'MLEADER',
  'HATCH',
  'CENTERMARK',
  'CENTERLINE',
]);
const DEFAULT_NON_CUT_TYPES = new Set<string>([
  'XLINE',
  'RAY',
  'TEXT',
  'MTEXT',
  'DIMENSION',
  'MLEADER',
  'HATCH',
  'CENTERMARK',
  'CENTERLINE',
]);

/**
 * Partition entities into CNC cut-ready contours, etch/marking entities, and non-cut
 * construction/annotation geometry.
 *
 * Infinite `XLINE` and semi-infinite `RAY` guides, `DIMENSION`, `MLEADER`, `HATCH`,
 * and any entity explicitly marked `cncIntent === 'non-cut'` are ALWAYS excluded from
 * `cutEntities` so they never corrupt CNC bounding-box, nesting, or quote calculations.
 * `TEXT`/`MTEXT` on `ETCH` (`cncIntent === 'etch'`) are classified under `etchEntities`,
 * while `TEXT`/`MTEXT` on `NOTE`/`DIM`/other layers stay `nonCutEntities`.
 * `INSERT` references inspect expanded primitives when `blocks` is provided.
 */
export function partitionCncCutInventory(
  entities: readonly AnyCadEntity[],
  auxCncIntents?: ReadonlyMap<string, CncIntent>,
  blocks?: ReadonlyMap<string, BlockDefinition>
): CncCutInventory {
  const cutEntities: AnyCadEntity[] = [];
  const nonCutEntities: AnyCadEntity[] = [];
  const etchEntities: AnyCadEntity[] = [];

  for (const entity of entities) {
    if (ALWAYS_NON_CUT_TYPES.has(entity.type)) {
      nonCutEntities.push(entity);
      continue;
    }

    const explicitIntent =
      (entity as { cncIntent?: CncIntent }).cncIntent ?? auxCncIntents?.get(entity.id);

    if (entity.type === 'TEXT' || entity.type === 'MTEXT') {
      if (
        explicitIntent === 'etch' ||
        (explicitIntent === undefined && entity.layer.trim().toUpperCase().includes('ETCH'))
      ) {
        etchEntities.push(entity);
      } else {
        nonCutEntities.push(entity);
      }
      continue;
    }

    if (entity.type === 'INSERT') {
      if (explicitIntent === 'non-cut') {
        nonCutEntities.push(entity);
      } else if (explicitIntent === 'etch') {
        etchEntities.push(entity);
      } else if (blocks) {
        const expanded = expandInsertPrimitives(entity, blocks);
        if (expanded.length === 0) {
          nonCutEntities.push(entity);
        } else {
          const sub = partitionCncCutInventory(expanded, auxCncIntents, blocks);
          if (sub.cutReadyCount > 0) {
            cutEntities.push(entity);
          } else if (sub.etchCount > 0) {
            etchEntities.push(entity);
          } else {
            nonCutEntities.push(entity);
          }
        }
      } else {
        cutEntities.push(entity);
      }
      continue;
    }

    if (explicitIntent === 'non-cut') {
      nonCutEntities.push(entity);
    } else if (explicitIntent === 'etch') {
      etchEntities.push(entity);
    } else if (explicitIntent === 'cut') {
      cutEntities.push(entity);
    } else if (DEFAULT_NON_CUT_TYPES.has(entity.type)) {
      nonCutEntities.push(entity);
    } else {
      cutEntities.push(entity);
    }
  }

  return {
    cutReadyCount: cutEntities.length,
    nonCutCount: nonCutEntities.length,
    etchCount: etchEntities.length,
    cutEntities,
    nonCutEntities,
    etchEntities,
  };
}
