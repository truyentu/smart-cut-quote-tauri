/**
 * Corner Fillet & Chamfer Pure 2D Geometric Solvers (Clean-Room TypeScript)
 *
 * Contracts:
 * - F-FILLET-CORNER (FILLET / F)
 * - F-CHAMFER-BEVEL (CHAMFER / CHA)
 *
 * Explicit tolerances:
 * - EPS = 1e-7 mm
 * - ANG_TOL = 1e-9 rad
 * - BULGE_EPS = 1e-9
 * - COORD_LIMIT = 1e6 mm
 */

import type {
  ArcEntity,
  CADEntity,
  CircleEntity,
  LineEntity,
  Point2D,
  PolylineEntity,
  PolylineVertex,
} from '../../lib/dxf-editor/types';
import {
  ANG_TOL,
  BULGE_EPS,
  GEOM_EPS,
  arcToBulge,
  bulgeToArc,
  normalizeAngle,
  pointToBulgedSegment,
} from './bulgeGeometry';
import { arcPoint, arcSweep } from './curveGeometry';

export const FILLET_EPS = GEOM_EPS; // 1e-7 mm
export const FILLET_COORD_LIMIT = 1e6; // ±1,000,000 mm
const TAU = 2 * Math.PI;
const DET_TOL = 1e-10;

export type StyledArcEntity = ArcEntity & {
  lineType?: string;
  lineWeight?: string;
};

export type StyledLineEntity = LineEntity & {
  lineType?: string;
  lineWeight?: string;
};

export interface FilletCornerOptions {
  radius: number;
  trim: boolean;
  shiftZeroOverride?: boolean;
  currentLayer?: string;
}

export interface FilletCornerResult {
  updatedEntities: CADEntity[];
  createdArc: StyledArcEntity | null;
  effectiveRadius: number;
  trimmed: boolean;
  tangentPoints: [Point2D, Point2D];
  intersection?: Point2D;
}

export interface ChamferBevelOptions {
  mode: 'distance' | 'angle';
  d1: number;
  d2: number;
  angleDeg: number;
  trim: boolean;
  shiftZeroOverride?: boolean;
  currentLayer?: string;
}

export interface ChamferBevelResult {
  updatedEntities: CADEntity[];
  createdLine: StyledLineEntity | null;
  effectiveD1: number;
  effectiveD2: number;
  trimmed: boolean;
  bevelPoints: [Point2D, Point2D];
  intersection: Point2D;
}

export type ChamferPolylineOptions = Omit<ChamferBevelOptions, 'trim'> & {
  trim?: boolean;
};

export interface PolylineCornerResult {
  entity: PolylineEntity;
  cornerCount: number;
}

// ============================================
// LOW-LEVEL 2D VECTOR & VALIDATION HELPERS
// ============================================

function isValidPoint(p: Point2D | null | undefined): p is Point2D {
  return (
    !!p &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    Math.abs(p.x) <= FILLET_COORD_LIMIT &&
    Math.abs(p.y) <= FILLET_COORD_LIMIT
  );
}

function checkedPoint(p: Point2D): Point2D {
  if (!isValidPoint(p)) {
    throw new Error('Kết quả vượt giới hạn tọa độ ±1.000.000 mm.');
  }
  return { x: p.x, y: p.y };
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function sub(a: Point2D, b: Point2D): Point2D {
  return { x: a.x - b.x, y: a.y - b.y };
}

function add(a: Point2D, b: Point2D): Point2D {
  return { x: a.x + b.x, y: a.y + b.y };
}

function scale(v: Point2D, s: number): Point2D {
  return { x: v.x * s, y: v.y * s };
}

function dot(a: Point2D, b: Point2D): number {
  return a.x * b.x + a.y * b.y;
}

function cross(a: Point2D, b: Point2D): number {
  return a.x * b.y - a.y * b.x;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function cloneVertex(v: PolylineVertex): PolylineVertex {
  const out: PolylineVertex = { x: v.x, y: v.y };
  if (v.bulge !== undefined && Number.isFinite(v.bulge) && Math.abs(v.bulge) > BULGE_EPS) {
    out.bulge = v.bulge;
  }
  return out;
}

function clonePolyline(poly: PolylineEntity): PolylineEntity {
  return {
    ...poly,
    vertices: poly.vertices.map(cloneVertex),
  };
}

function cloneEntity(entity: CADEntity): CADEntity {
  if (entity.type === 'LINE') {
    return { ...entity, start: { ...entity.start }, end: { ...entity.end } };
  }
  if (entity.type === 'CIRCLE') {
    return { ...entity, center: { ...entity.center } };
  }
  if (entity.type === 'ARC') {
    return { ...entity, center: { ...entity.center } };
  }
  return clonePolyline(entity);
}

function resolveCornerStyle(
  first: CADEntity,
  second: CADEntity,
  currentLayer?: string
): {
  layer: string;
  color: string;
  lineType: string;
  lineWeight: string;
  visible: boolean;
  locked: boolean;
} {
  const layer = first.layer === second.layer ? first.layer : currentLayer ?? '0';
  return {
    layer,
    color: 'ByLayer',
    lineType: 'ByLayer',
    lineWeight: 'ByLayer',
    visible: true,
    locked: false,
  };
}

function assertEditableEntity(entity: CADEntity, label: string): void {
  if (!entity.visible || entity.locked) {
    throw new Error(`Đối tượng ${label} bị ẩn hoặc đang khóa, không thể chỉnh sửa góc.`);
  }
}

interface LineFrame {
  start: Point2D;
  end: Point2D;
  unit: Point2D;
  normal: Point2D;
  length: number;
}

function getLineFrame(line: LineEntity): LineFrame {
  if (!isValidPoint(line.start) || !isValidPoint(line.end)) {
    throw new Error('Đoạn thẳng có tọa độ vượt giới hạn ±1.000.000 mm.');
  }
  const d = sub(line.end, line.start);
  const length = Math.hypot(d.x, d.y);
  if (length <= FILLET_EPS) {
    throw new Error('Đoạn thẳng suy biến (chiều dài ≤ 1e-7 mm).');
  }
  const unit = { x: d.x / length, y: d.y / length };
  return {
    start: line.start,
    end: line.end,
    unit,
    normal: { x: -unit.y, y: unit.x },
    length,
  };
}

interface CircFrame {
  center: Point2D;
  radius: number;
  isCircle: boolean;
  startAngle: number;
  endAngle: number;
  sweep: number;
}

function getCircFrame(entity: CircleEntity | ArcEntity): CircFrame {
  if (
    !isValidPoint(entity.center) ||
    !Number.isFinite(entity.radius) ||
    entity.radius <= FILLET_EPS ||
    entity.radius > FILLET_COORD_LIMIT
  ) {
    throw new Error('Cung tròn hoặc đường tròn có tâm/bán kính không hợp lệ.');
  }
  if (entity.type === 'CIRCLE') {
    return {
      center: entity.center,
      radius: entity.radius,
      isCircle: true,
      startAngle: 0,
      endAngle: TAU,
      sweep: TAU,
    };
  }
  if (!Number.isFinite(entity.startAngle) || !Number.isFinite(entity.endAngle)) {
    throw new Error('Cung tròn (ARC) có góc không hợp lệ.');
  }
  const sweep = arcSweep(entity);
  if (sweep <= ANG_TOL || entity.radius * sweep <= FILLET_EPS) {
    throw new Error('Cung tròn (ARC) suy biến.');
  }
  return {
    center: entity.center,
    radius: entity.radius,
    isCircle: false,
    startAngle: normalizeAngle(entity.startAngle),
    endAngle: normalizeAngle(entity.endAngle),
    sweep,
  };
}

function pointToSegmentDist(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 <= FILLET_EPS * FILLET_EPS) return dist(p, a);
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function pointToArcDist(p: Point2D, center: Point2D, radius: number, startAngle: number, sweep: number): number {
  const vx = p.x - center.x;
  const vy = p.y - center.y;
  const rDist = Math.hypot(vx, vy);
  if (rDist > FILLET_EPS) {
    const ang = normalizeAngle(Math.atan2(vy, vx));
    const rel = normalizeAngle(ang - startAngle);
    if (rel <= sweep + ANG_TOL || TAU - rel <= ANG_TOL) {
      return Math.abs(rDist - radius);
    }
  }
  const pStart = {
    x: center.x + radius * Math.cos(startAngle),
    y: center.y + radius * Math.sin(startAngle),
  };
  const pEnd = {
    x: center.x + radius * Math.cos(startAngle + sweep),
    y: center.y + radius * Math.sin(startAngle + sweep),
  };
  return Math.min(dist(p, pStart), dist(p, pEnd));
}

function ccwTangentAt(center: Point2D, pt: Point2D, radius: number): Point2D {
  return { x: -(pt.y - center.y) / radius, y: (pt.x - center.x) / radius };
}

function cwTangentAt(center: Point2D, pt: Point2D, radius: number): Point2D {
  return { x: (pt.y - center.y) / radius, y: -(pt.x - center.x) / radius };
}

/**
 * Trim or extend an open ARC to angle `thetaT`.
 * - `keepSide === 'start'` keeps `[startAngle, thetaT]` (so moving away from T into kept arc goes CW).
 * - `keepSide === 'end'` keeps `[thetaT, endAngle]` (so moving away from T into kept arc goes CCW).
 */
function trimOrExtendArcBySide(
  arc: ArcEntity,
  frame: CircFrame,
  thetaT: number,
  keepSide: 'start' | 'end'
): { updated: ArcEntity; sweep: number; keptDirAtT: Point2D } | null {
  const tNorm = normalizeAngle(thetaT);
  const tRel = normalizeAngle(tNorm - frame.startAngle);
  const atStart = tRel <= ANG_TOL || TAU - tRel <= ANG_TOL;
  const atEnd = Math.abs(tRel - frame.sweep) <= ANG_TOL;

  let newStart = frame.startAngle;
  let newEnd = frame.endAngle;
  let newSweep = frame.sweep;

  if (keepSide === 'start') {
    // Arc ends at thetaT
    if (atStart) {
      return null; // Residual sweep would be 0
    }
    if (atEnd) {
      newStart = frame.startAngle;
      newEnd = frame.endAngle;
      newSweep = frame.sweep;
    } else if (tRel < frame.sweep) {
      // Trim
      newStart = frame.startAngle;
      newEnd = tNorm;
      newSweep = tRel;
    } else {
      // Extend endAngle CCW to thetaT
      const extEnd = normalizeAngle(tNorm - frame.endAngle);
      newSweep = frame.sweep + extEnd;
      if (newSweep >= TAU - ANG_TOL) return null;
      newStart = frame.startAngle;
      newEnd = tNorm;
    }
  } else {
    // keepSide === 'end': Arc starts at thetaT
    if (atEnd) {
      return null; // Residual sweep would be 0
    }
    if (atStart) {
      newStart = frame.startAngle;
      newEnd = frame.endAngle;
      newSweep = frame.sweep;
    } else if (tRel < frame.sweep) {
      // Trim
      newStart = tNorm;
      newEnd = frame.endAngle;
      newSweep = frame.sweep - tRel;
    } else {
      // Extend startAngle CW to thetaT
      const extStart = normalizeAngle(frame.startAngle - tNorm);
      newSweep = frame.sweep + extStart;
      if (newSweep >= TAU - ANG_TOL) return null;
      newStart = tNorm;
      newEnd = frame.endAngle;
    }
  }

  if (newSweep <= ANG_TOL || newSweep >= TAU - ANG_TOL || frame.radius * newSweep <= FILLET_EPS) {
    return null;
  }

  const ptT = arcPoint({ center: frame.center, radius: frame.radius }, tNorm);
  if (!isValidPoint(ptT)) return null;

  const keptDirAtT =
    keepSide === 'start'
      ? cwTangentAt(frame.center, ptT, frame.radius)
      : ccwTangentAt(frame.center, ptT, frame.radius);

  return {
    updated: {
      ...arc,
      center: { ...frame.center },
      startAngle: newStart,
      endAngle: newEnd,
    },
    sweep: newSweep,
    keptDirAtT,
  };
}

/**
 * Trim or extend an open ARC to `targetPt` choosing the kept side from `pickPt`.
 */
function trimOrExtendArcByPick(
  arc: ArcEntity,
  frame: CircFrame,
  targetPt: Point2D,
  pickPt: Point2D
): ArcEntity | null {
  const thetaT = normalizeAngle(Math.atan2(targetPt.y - frame.center.y, targetPt.x - frame.center.x));
  const tRel = normalizeAngle(thetaT - frame.startAngle);
  const atStart = tRel <= ANG_TOL || TAU - tRel <= ANG_TOL;
  const atEnd = Math.abs(tRel - frame.sweep) <= ANG_TOL;

  if (atStart || atEnd) {
    return {
      ...arc,
      center: { ...frame.center },
      startAngle: frame.startAngle,
      endAngle: frame.endAngle,
    };
  }

  if (tRel < frame.sweep) {
    // Target lies inside arc: pick side containing pickPt
    const pAngle = normalizeAngle(Math.atan2(pickPt.y - frame.center.y, pickPt.x - frame.center.x));
    const pRelRaw = normalizeAngle(pAngle - frame.startAngle);
    let pRel: number;
    if (pRelRaw <= frame.sweep) {
      pRel = pRelRaw;
    } else {
      const distToStart = TAU - pRelRaw;
      const distToEnd = pRelRaw - frame.sweep;
      pRel = distToStart <= distToEnd ? 0 : frame.sweep;
    }

    const side: 'start' | 'end' =
      Math.abs(pRel - tRel) <= ANG_TOL
        ? tRel >= frame.sweep - tRel
          ? 'start'
          : 'end'
        : pRel < tRel
          ? 'start'
          : 'end';
    return trimOrExtendArcBySide(arc, frame, thetaT, side)?.updated ?? null;
  }

  // Target lies outside arc: extend closer end
  const extEnd = normalizeAngle(thetaT - frame.endAngle);
  const extStart = normalizeAngle(frame.startAngle - thetaT);
  const primarySide: 'start' | 'end' = extEnd <= extStart ? 'start' : 'end';
  const secondarySide: 'start' | 'end' = primarySide === 'start' ? 'end' : 'start';
  return (
    trimOrExtendArcBySide(arc, frame, thetaT, primarySide)?.updated ??
    trimOrExtendArcBySide(arc, frame, thetaT, secondarySide)?.updated ??
    null
  );
}

/**
 * Compute infinite line-line intersection and picked ray directions.
 */
interface LineLineCornerGeometry {
  intersection: Point2D;
  s1: number;
  s2: number;
  dir1: Point2D;
  dir2: Point2D;
  sign1: 1 | -1;
  sign2: 1 | -1;
  avail1: number;
  avail2: number;
  interiorAngle: number;
}

function solveLineLineCorner(
  l1: LineFrame,
  pick1: Point2D,
  l2: LineFrame,
  pick2: Point2D
): LineLineCornerGeometry {
  const denom = cross(l1.unit, l2.unit);
  if (Math.abs(denom) <= DET_TOL) {
    throw new Error('Hai đoạn thẳng song song hoặc trùng nhau, không có giao điểm tạo góc.');
  }

  const delta = sub(l2.start, l1.start);
  const s1 = cross(delta, l2.unit) / denom;
  const s2 = cross(delta, l1.unit) / denom;
  const intersection = checkedPoint(add(l1.start, scale(l1.unit, s1)));

  const p1s = dot(sub(pick1, l1.start), l1.unit);
  const p2s = dot(sub(pick2, l2.start), l2.unit);

  const pickRaySign = (ps: number, si: number, len: number): 1 | -1 => {
    if (si <= FILLET_EPS) return 1;
    if (si >= len - FILLET_EPS) return -1;
    if (Math.abs(ps - si) <= FILLET_EPS) {
      return len - si >= si ? 1 : -1;
    }
    return ps > si ? 1 : -1;
  };

  const sign1 = pickRaySign(p1s, s1, l1.length);
  const sign2 = pickRaySign(p2s, s2, l2.length);
  const dir1 = scale(l1.unit, sign1);
  const dir2 = scale(l2.unit, sign2);
  const avail1 = sign1 === 1 ? l1.length - s1 : s1;
  const avail2 = sign2 === 1 ? l2.length - s2 : s2;

  const cosAlpha = clamp(dot(dir1, dir2), -1, 1);
  const interiorAngle = Math.acos(cosAlpha);

  if (interiorAngle <= ANG_TOL || interiorAngle >= Math.PI - ANG_TOL) {
    throw new Error('Hai đoạn thẳng gần thẳng hàng hoặc song song, không thể tạo góc.');
  }

  return {
    intersection,
    s1,
    s2,
    dir1,
    dir2,
    sign1,
    sign2,
    avail1,
    avail2,
    interiorAngle,
  };
}

function applyTrimmedLine(line: LineEntity, sign: 1 | -1, newCornerPoint: Point2D): LineEntity {
  const p = checkedPoint(newCornerPoint);
  // sign === +1 means kept far endpoint is `end`, so corner endpoint is `start`.
  // sign === -1 means kept far endpoint is `start`, so corner endpoint is `end`.
  const next: LineEntity =
    sign === 1
      ? { ...line, start: p, end: { ...line.end } }
      : { ...line, start: { ...line.start }, end: p };

  if (dist(next.start, next.end) <= FILLET_EPS) {
    throw new Error('Kết quả cắt góc làm đoạn thẳng suy biến (chiều dài ≤ 1e-7 mm).');
  }
  return next;
}

// ============================================
// FILLET SOLVERS PER CURVE PAIR
// ============================================

function filletLineLine(
  first: LineEntity,
  pick1: Point2D,
  second: LineEntity,
  pick2: Point2D,
  effectiveRadius: number,
  trim: boolean,
  currentLayer?: string
): FilletCornerResult {
  const f1 = getLineFrame(first);
  const f2 = getLineFrame(second);
  const corner = solveLineLineCorner(f1, pick1, f2, pick2);

  if (effectiveRadius <= FILLET_EPS) {
    const ip = corner.intersection;
    if (corner.avail1 <= FILLET_EPS || corner.avail2 <= FILLET_EPS) {
      throw new Error('Giao điểm góc làm suy biến đoạn thẳng (chiều dài ≤ 1e-7 mm).');
    }
    const u1 = trim ? applyTrimmedLine(first, corner.sign1, ip) : cloneEntity(first);
    const u2 = trim ? applyTrimmedLine(second, corner.sign2, ip) : cloneEntity(second);
    return {
      updatedEntities: [u1, u2],
      createdArc: null,
      effectiveRadius: 0,
      trimmed: trim,
      tangentPoints: [ip, ip],
      intersection: ip,
    };
  }

  const halfAlpha = corner.interiorAngle / 2;
  const tDist = effectiveRadius / Math.tan(halfAlpha);
  if (
    !Number.isFinite(tDist) ||
    corner.avail1 - tDist <= FILLET_EPS ||
    corner.avail2 - tDist <= FILLET_EPS
  ) {
    throw new Error('Bán kính Fillet quá lớn so với chiều dài đoạn thẳng hiện có.');
  }

  const t1 = checkedPoint(add(corner.intersection, scale(corner.dir1, tDist)));
  const t2 = checkedPoint(add(corner.intersection, scale(corner.dir2, tDist)));

  const bis = add(corner.dir1, corner.dir2);
  const bisLen = Math.hypot(bis.x, bis.y);
  if (bisLen <= FILLET_EPS) {
    throw new Error('Không thể tính tâm cung Fillet cho hai đoạn thẳng.');
  }
  const cDist = effectiveRadius / Math.sin(halfAlpha);
  const center = checkedPoint(add(corner.intersection, scale(bis, cDist / bisLen)));

  const ang1 = normalizeAngle(Math.atan2(t1.y - center.y, t1.x - center.x));
  const ang2 = normalizeAngle(Math.atan2(t2.y - center.y, t2.x - center.x));
  const ccw12 = normalizeAngle(ang2 - ang1);
  const startAngle = ccw12 < Math.PI ? ang1 : ang2;
  const endAngle = ccw12 < Math.PI ? ang2 : ang1;

  const arcStyle = resolveCornerStyle(first, second, currentLayer);
  const createdArc: StyledArcEntity = {
    id: crypto.randomUUID(),
    type: 'ARC',
    center,
    radius: effectiveRadius,
    startAngle,
    endAngle,
    ...arcStyle,
  };

  const u1 = trim ? applyTrimmedLine(first, corner.sign1, t1) : cloneEntity(first);
  const u2 = trim ? applyTrimmedLine(second, corner.sign2, t2) : cloneEntity(second);

  return {
    updatedEntities: [u1, u2],
    createdArc,
    effectiveRadius,
    trimmed: trim,
    tangentPoints: [t1, t2],
    intersection: corner.intersection,
  };
}

function intersectInfiniteLineCircle(line: LineFrame, circ: CircFrame): Point2D[] {
  const fx = line.start.x - circ.center.x;
  const fy = line.start.y - circ.center.y;
  const sMid = -(fx * line.unit.x + fy * line.unit.y);
  const hx = line.start.x + sMid * line.unit.x;
  const hy = line.start.y + sMid * line.unit.y;
  const dPerp = Math.hypot(hx - circ.center.x, hy - circ.center.y);

  if (dPerp > circ.radius + FILLET_EPS) return [];
  if (dPerp >= circ.radius - FILLET_EPS) {
    const pt = { x: hx, y: hy };
    return isValidPoint(pt) ? [pt] : [];
  }
  const halfChord = Math.sqrt(Math.max(0, circ.radius * circ.radius - dPerp * dPerp));
  const p1 = add(line.start, scale(line.unit, sMid - halfChord));
  const p2 = add(line.start, scale(line.unit, sMid + halfChord));
  return [p1, p2].filter(isValidPoint);
}

function intersectCircles(c1: Point2D, r1: number, c2: Point2D, r2: number): Point2D[] {
  const dx = c2.x - c1.x;
  const dy = c2.y - c1.y;
  const d = Math.hypot(dx, dy);
  if (d <= FILLET_EPS) return [];
  if (d > r1 + r2 + FILLET_EPS || d < Math.abs(r1 - r2) - FILLET_EPS) return [];

  const proj = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h2 = r1 * r1 - proj * proj;
  const ux = dx / d;
  const uy = dy / d;
  const mx = c1.x + proj * ux;
  const my = c1.y + proj * uy;

  if (h2 <= FILLET_EPS * FILLET_EPS) {
    const pt = { x: mx, y: my };
    return isValidPoint(pt) ? [pt] : [];
  }
  const h = Math.sqrt(h2);
  const p1 = { x: mx - h * uy, y: my + h * ux };
  const p2 = { x: mx + h * uy, y: my - h * ux };
  return [p1, p2].filter(isValidPoint);
}

function filletLineCirc(
  line: LineEntity,
  pickLine: Point2D,
  circ: CircleEntity | ArcEntity,
  pickCirc: Point2D,
  effectiveRadius: number,
  trim: boolean,
  currentLayer?: string
): FilletCornerResult {
  const lf = getLineFrame(line);
  const cf = getCircFrame(circ);

  // R = 0 sharp intersection
  if (effectiveRadius <= FILLET_EPS) {
    const hits = intersectInfiniteLineCircle(lf, cf);
    if (hits.length === 0) {
      throw new Error('Đoạn thẳng và cung/đường tròn không giao nhau.');
    }

    const pLineS = dot(sub(pickLine, lf.start), lf.unit);

    let best: {
      ip: Point2D;
      uLine: LineEntity;
      uCirc: CircleEntity | ArcEntity;
      score: number;
    } | null = null;

    for (const ip of hits) {
      const sIp = dot(sub(ip, lf.start), lf.unit);
      const sign: 1 | -1 =
        sIp <= FILLET_EPS
          ? 1
          : sIp >= lf.length - FILLET_EPS
            ? -1
            : Math.abs(pLineS - sIp) <= FILLET_EPS
              ? lf.length - sIp >= sIp
                ? 1
                : -1
              : pLineS > sIp
                ? 1
                : -1;
      const avail = sign === 1 ? lf.length - sIp : sIp;
      if (avail <= FILLET_EPS) continue;

      let uLine: LineEntity;
      try {
        uLine = trim ? applyTrimmedLine(line, sign, ip) : (cloneEntity(line) as LineEntity);
      } catch {
        continue;
      }

      let uCirc: CircleEntity | ArcEntity;
      if (circ.type === 'CIRCLE' || !trim) {
        uCirc = cloneEntity(circ) as CircleEntity | ArcEntity;
      } else {
        const trimmedArc = trimOrExtendArcByPick(circ, cf, ip, pickCirc);
        if (!trimmedArc) continue;
        uCirc = trimmedArc;
      }

      const score = dist(ip, pickLine) + dist(ip, pickCirc);
      if (!best || score < best.score) {
        best = { ip, uLine, uCirc, score };
      }
    }

    if (!best) {
      throw new Error('Không thể cắt giao điểm hợp lệ giữa đoạn thẳng và cung/đường tròn.');
    }

    return {
      updatedEntities: [best.uLine, best.uCirc],
      createdArc: null,
      effectiveRadius: 0,
      trimmed: trim,
      tangentPoints: [best.ip, best.ip],
      intersection: best.ip,
    };
  }

  // R > 0: Apollonius line-circle tangent solver
  const R = effectiveRadius;
  const distBranches: Array<{ D: number; sign: 1 | -1 }> = [{ D: cf.radius + R, sign: 1 }];
  if (cf.radius > R + FILLET_EPS) {
    distBranches.push({ D: cf.radius - R, sign: 1 });
  }
  if (R > cf.radius + FILLET_EPS) {
    distBranches.push({ D: R - cf.radius, sign: -1 });
  }

  // Reference intersections (if any) to guide quadrant selection when user clicks inside trimmed stub
  const lineCircHits = intersectInfiniteLineCircle(lf, cf);
  const pLineS = dot(sub(pickLine, lf.start), lf.unit);

  interface LineCircCandidate {
    center: Point2D;
    tLine: Point2D;
    tCirc: Point2D;
    startAngle: number;
    endAngle: number;
    filletSweep: number;
    uLine: LineEntity;
    uCirc: CircleEntity | ArcEntity;
    isMinor: boolean;
    score: number;
  }

  const candidates: LineCircCandidate[] = [];

  for (const sL of [1, -1] as const) {
    const p0 = add(lf.start, scale(lf.normal, sL * R));
    const q = sub(p0, cf.center);
    const dPerp = dot(q, lf.normal);
    const tMid = -dot(q, lf.unit);

    for (const branch of distBranches) {
      const { D, sign: cSign } = branch;
      if (Math.abs(dPerp) > D + FILLET_EPS) continue;

      const halfSpan =
        Math.abs(dPerp) >= D - FILLET_EPS ? 0 : Math.sqrt(Math.max(0, D * D - dPerp * dPerp));
      const tVals = halfSpan <= FILLET_EPS ? [tMid] : [tMid - halfSpan, tMid + halfSpan];

      for (const t of tVals) {
        const center = add(p0, scale(lf.unit, t));
        if (!isValidPoint(center)) continue;

        const tLine = add(lf.start, scale(lf.unit, t));
        if (!isValidPoint(tLine)) continue;

        const v = sub(center, cf.center);
        const vLen = Math.hypot(v.x, v.y);
        if (vLen <= FILLET_EPS) continue;
        const tCirc = add(cf.center, scale(v, (cSign * cf.radius) / vLen));
        if (!isValidPoint(tCirc)) continue;
        if (dist(tLine, tCirc) <= FILLET_EPS) continue;

        const angLine = normalizeAngle(Math.atan2(tLine.y - center.y, tLine.x - center.x));
        const angCirc = normalizeAngle(Math.atan2(tCirc.y - center.y, tCirc.x - center.x));
        const thetaCirc = normalizeAngle(Math.atan2(tCirc.y - cf.center.y, tCirc.x - cf.center.x));

        for (const keptLineSign of [1, -1] as const) {
          const availLine = keptLineSign === 1 ? lf.length - t : t;
          if (availLine <= FILLET_EPS) continue;

          // Entering the fillet from kept line goes opposite to keptLineSign * lf.unit
          const enterDir = scale(lf.unit, -keptLineSign);
          const ccwAtTLine = ccwTangentAt(center, tLine, R);
          const filletCcwFromLine = dot(enterDir, ccwAtTLine) > 0;

          const startAngle = filletCcwFromLine ? angLine : angCirc;
          const endAngle = filletCcwFromLine ? angCirc : angLine;
          const filletSweep = normalizeAngle(endAngle - startAngle);
          if (filletSweep <= ANG_TOL || filletSweep >= TAU - ANG_TOL || R * filletSweep <= FILLET_EPS) {
            continue;
          }

          // Direction leaving fillet at tCirc
          const exitDirAtCirc = filletCcwFromLine
            ? ccwTangentAt(center, tCirc, R)
            : cwTangentAt(center, tCirc, R);

          const keptLineStart = keptLineSign === 1 ? tLine : lf.start;
          const keptLineEnd = keptLineSign === 1 ? lf.end : tLine;
          const uLine: LineEntity = trim
            ? { ...line, start: { ...keptLineStart }, end: { ...keptLineEnd } }
            : (cloneEntity(line) as LineEntity);

          const distPickToKeptLine = pointToSegmentDist(pickLine, keptLineStart, keptLineEnd);

          // Check corner-side consistency if line intersects circle
          let stubPenalty = 0;
          if (lineCircHits.length > 0) {
            // Find hit closest to tLine & tCirc
            let nearHit = lineCircHits[0];
            let nearD = dist(nearHit, tLine) + dist(nearHit, tCirc);
            for (let hi = 1; hi < lineCircHits.length; hi++) {
              const d2 = dist(lineCircHits[hi], tLine) + dist(lineCircHits[hi], tCirc);
              if (d2 < nearD) {
                nearD = d2;
                nearHit = lineCircHits[hi];
              }
            }
            const sHit = dot(sub(nearHit, lf.start), lf.unit);
            const expectedSign = pLineS >= sHit ? 1 : -1;
            if (Math.abs(pLineS - sHit) > FILLET_EPS && keptLineSign !== expectedSign) {
              stubPenalty += 500;
            }
          }

          const midAngle = startAngle + filletSweep / 2;
          const filletMid = arcPoint({ center, radius: R }, midAngle);
          const pickMid = { x: (pickLine.x + pickCirc.x) / 2, y: (pickLine.y + pickCirc.y) / 2 };

          if (circ.type === 'CIRCLE') {
            // CIRCLE is never trimmed. Check angular travel along exitDirAtCirc toward pickCirc.
            const pAng = normalizeAngle(
              Math.atan2(pickCirc.y - cf.center.y, pickCirc.x - cf.center.x)
            );
            const ccwCircTan = ccwTangentAt(cf.center, tCirc, cf.radius);
            const circCcw = dot(exitDirAtCirc, ccwCircTan) > 0;
            const arcTravel = circCcw
              ? normalizeAngle(pAng - thetaCirc)
              : normalizeAngle(thetaCirc - pAng);
            // Penalize if moving along kept direction goes > π around the circle to reach pickCirc
            const dirPenalty = arcTravel > Math.PI + 0.05 ? cf.radius * (arcTravel - Math.PI) * 2 : 0;

            const score =
              distPickToKeptLine * 2 +
              dist(tLine, pickLine) +
              dist(tCirc, pickCirc) +
              0.25 * dist(filletMid, pickMid) +
              dirPenalty +
              stubPenalty;

            candidates.push({
              center,
              tLine,
              tCirc,
              startAngle,
              endAngle,
              filletSweep,
              uLine,
              uCirc: cloneEntity(circ) as CircleEntity,
              isMinor: filletSweep <= Math.PI + ANG_TOL,
              score,
            });
          } else {
            // ARC: test both kept sides and require G1 smooth continuation (dot(exitDir, keptDir) > 0.5)
            for (const keepSide of ['start', 'end'] as const) {
              const trimmed = trimOrExtendArcBySide(circ, cf, thetaCirc, keepSide);
              if (!trimmed) continue;
              if (dot(exitDirAtCirc, trimmed.keptDirAtT) < 0.5) continue;

              const distPickToKeptArc = pointToArcDist(
                pickCirc,
                cf.center,
                cf.radius,
                trimmed.updated.startAngle,
                trimmed.sweep
              );
              const uCirc: ArcEntity = trim ? trimmed.updated : (cloneEntity(circ) as ArcEntity);

              const score =
                distPickToKeptLine * 2 +
                distPickToKeptArc * 2 +
                dist(tLine, pickLine) +
                dist(tCirc, pickCirc) +
                0.25 * dist(filletMid, pickMid) +
                stubPenalty;

              candidates.push({
                center,
                tLine,
                tCirc,
                startAngle,
                endAngle,
                filletSweep,
                uLine,
                uCirc,
                isMinor: filletSweep <= Math.PI + ANG_TOL,
                score,
              });
            }
          }
        }
      }
    }
  }

  if (candidates.length === 0) {
    throw new Error('Không tìm thấy cung Fillet tiếp tuyến hợp lệ giữa đoạn thẳng và cung/đường tròn với bán kính đã chọn.');
  }

  // Prefer minor-arc fillets (sweep <= π) when available
  const minorCandidates = candidates.filter((c) => c.isMinor);
  const pool = minorCandidates.length > 0 ? minorCandidates : candidates;
  pool.sort((a, b) => a.score - b.score);
  const best = pool[0];

  const arcStyle = resolveCornerStyle(line, circ, currentLayer);
  const createdArc: StyledArcEntity = {
    id: crypto.randomUUID(),
    type: 'ARC',
    center: best.center,
    radius: R,
    startAngle: best.startAngle,
    endAngle: best.endAngle,
    ...arcStyle,
  };

  return {
    updatedEntities: [best.uLine, best.uCirc],
    createdArc,
    effectiveRadius: R,
    trimmed: trim,
    tangentPoints: [best.tLine, best.tCirc],
  };
}

function filletCircCirc(
  first: CircleEntity | ArcEntity,
  pick1: Point2D,
  second: CircleEntity | ArcEntity,
  pick2: Point2D,
  effectiveRadius: number,
  trim: boolean,
  currentLayer?: string
): FilletCornerResult {
  const c1 = getCircFrame(first);
  const c2 = getCircFrame(second);

  if (dist(c1.center, c2.center) <= FILLET_EPS) {
    throw new Error('Hai cung/đường tròn đồng tâm, không thể tạo góc Fillet.');
  }

  // R = 0 sharp intersection
  if (effectiveRadius <= FILLET_EPS) {
    if (first.type === 'CIRCLE' && second.type === 'CIRCLE') {
      throw new Error('Không thể Fillet bán kính 0 giữa hai đường tròn kín.');
    }
    const hits = intersectCircles(c1.center, c1.radius, c2.center, c2.radius);
    if (hits.length === 0) {
      throw new Error('Hai cung/đường tròn không giao nhau.');
    }

    let best: {
      ip: Point2D;
      u1: CircleEntity | ArcEntity;
      u2: CircleEntity | ArcEntity;
      score: number;
    } | null = null;

    for (const ip of hits) {
      const u1 =
        first.type === 'CIRCLE' || !trim
          ? (cloneEntity(first) as CircleEntity | ArcEntity)
          : trimOrExtendArcByPick(first, c1, ip, pick1);
      if (!u1) continue;

      const u2 =
        second.type === 'CIRCLE' || !trim
          ? (cloneEntity(second) as CircleEntity | ArcEntity)
          : trimOrExtendArcByPick(second, c2, ip, pick2);
      if (!u2) continue;

      const score = dist(ip, pick1) + dist(ip, pick2);
      if (!best || score < best.score) {
        best = { ip, u1, u2, score };
      }
    }

    if (!best) {
      throw new Error('Không thể cắt giao điểm hợp lệ giữa hai cung/đường tròn.');
    }

    return {
      updatedEntities: [best.u1, best.u2],
      createdArc: null,
      effectiveRadius: 0,
      trimmed: trim,
      tangentPoints: [best.ip, best.ip],
      intersection: best.ip,
    };
  }

  // R > 0: Apollonius circle-circle tangent solver
  const R = effectiveRadius;
  const makeBranches = (r: number): Array<{ D: number; sign: 1 | -1 }> => {
    const out: Array<{ D: number; sign: 1 | -1 }> = [{ D: r + R, sign: 1 }];
    if (r > R + FILLET_EPS) out.push({ D: r - R, sign: 1 });
    if (R > r + FILLET_EPS) out.push({ D: R - r, sign: -1 });
    return out;
  };

  const b1 = makeBranches(c1.radius);
  const b2 = makeBranches(c2.radius);

  interface CircCircCandidate {
    center: Point2D;
    t1: Point2D;
    t2: Point2D;
    startAngle: number;
    endAngle: number;
    filletSweep: number;
    u1: CircleEntity | ArcEntity;
    u2: CircleEntity | ArcEntity;
    isMinor: boolean;
    score: number;
  }

  const candidates: CircCircCandidate[] = [];
  const pickMid = { x: (pick1.x + pick2.x) / 2, y: (pick1.y + pick2.y) / 2 };

  const evalCurveMatch = (
    entity: CircleEntity | ArcEntity,
    frame: CircFrame,
    tPt: Point2D,
    pickPt: Point2D,
    desiredKeptDir: Point2D
  ): { updated: CircleEntity | ArcEntity; penalty: number } | null => {
    const thetaT = normalizeAngle(Math.atan2(tPt.y - frame.center.y, tPt.x - frame.center.x));

    if (entity.type === 'CIRCLE') {
      const pAng = normalizeAngle(Math.atan2(pickPt.y - frame.center.y, pickPt.x - frame.center.x));
      const ccwTan = ccwTangentAt(frame.center, tPt, frame.radius);
      const isCcw = dot(desiredKeptDir, ccwTan) > 0;
      const travel = isCcw ? normalizeAngle(pAng - thetaT) : normalizeAngle(thetaT - pAng);
      const dirPenalty = travel > Math.PI + 0.05 ? frame.radius * (travel - Math.PI) * 2 : 0;
      return {
        updated: cloneEntity(entity) as CircleEntity,
        penalty: dirPenalty,
      };
    }

    for (const keepSide of ['start', 'end'] as const) {
      const res = trimOrExtendArcBySide(entity, frame, thetaT, keepSide);
      if (!res) continue;
      if (dot(desiredKeptDir, res.keptDirAtT) < 0.5) continue;
      const pickDist = pointToArcDist(
        pickPt,
        frame.center,
        frame.radius,
        res.updated.startAngle,
        res.sweep
      );
      return {
        updated: trim ? res.updated : (cloneEntity(entity) as ArcEntity),
        penalty: pickDist * 2,
      };
    }
    return null;
  };

  for (const br1 of b1) {
    for (const br2 of b2) {
      const centers = intersectCircles(c1.center, br1.D, c2.center, br2.D);
      for (const center of centers) {
        const v1 = sub(center, c1.center);
        const v2 = sub(center, c2.center);
        const l1 = Math.hypot(v1.x, v1.y);
        const l2 = Math.hypot(v2.x, v2.y);
        if (l1 <= FILLET_EPS || l2 <= FILLET_EPS) continue;

        const t1 = add(c1.center, scale(v1, (br1.sign * c1.radius) / l1));
        const t2 = add(c2.center, scale(v2, (br2.sign * c2.radius) / l2));
        if (!isValidPoint(t1) || !isValidPoint(t2) || dist(t1, t2) <= FILLET_EPS) continue;

        const ang1 = normalizeAngle(Math.atan2(t1.y - center.y, t1.x - center.x));
        const ang2 = normalizeAngle(Math.atan2(t2.y - center.y, t2.x - center.x));

        for (const ccwFrom1To2 of [true, false]) {
          const startAngle = ccwFrom1To2 ? ang1 : ang2;
          const endAngle = ccwFrom1To2 ? ang2 : ang1;
          const filletSweep = normalizeAngle(endAngle - startAngle);
          if (filletSweep <= ANG_TOL || filletSweep >= TAU - ANG_TOL || R * filletSweep <= FILLET_EPS) {
            continue;
          }

          // Travelling from t1 -> t2 along fillet:
          // enterDir1 = fillet tangent at t1 (so kept curve 1 leaves t1 in direction -enterDir1)
          // exitDir2 = fillet tangent at t2 (so kept curve 2 leaves t2 in direction +exitDir2)
          const enterDir1 = ccwFrom1To2 ? ccwTangentAt(center, t1, R) : cwTangentAt(center, t1, R);
          const exitDir2 = ccwFrom1To2 ? ccwTangentAt(center, t2, R) : cwTangentAt(center, t2, R);

          const m1 = evalCurveMatch(first, c1, t1, pick1, scale(enterDir1, -1));
          if (!m1) continue;
          const m2 = evalCurveMatch(second, c2, t2, pick2, exitDir2);
          if (!m2) continue;

          const filletMid = arcPoint({ center, radius: R }, startAngle + filletSweep / 2);
          const score =
            m1.penalty +
            m2.penalty +
            dist(t1, pick1) +
            dist(t2, pick2) +
            0.25 * dist(filletMid, pickMid);

          candidates.push({
            center,
            t1,
            t2,
            startAngle,
            endAngle,
            filletSweep,
            u1: m1.updated,
            u2: m2.updated,
            isMinor: filletSweep <= Math.PI + ANG_TOL,
            score,
          });
        }
      }
    }
  }

  if (candidates.length === 0) {
    throw new Error('Không tìm thấy cung Fillet tiếp tuyến hợp lệ giữa hai cung/đường tròn với bán kính đã chọn.');
  }

  const minorCandidates = candidates.filter((c) => c.isMinor);
  const pool = minorCandidates.length > 0 ? minorCandidates : candidates;
  pool.sort((a, b) => a.score - b.score);
  const best = pool[0];

  const arcStyle = resolveCornerStyle(first, second, currentLayer);
  const createdArc: StyledArcEntity = {
    id: crypto.randomUUID(),
    type: 'ARC',
    center: best.center,
    radius: R,
    startAngle: best.startAngle,
    endAngle: best.endAngle,
    ...arcStyle,
  };

  return {
    updatedEntities: [best.u1, best.u2],
    createdArc,
    effectiveRadius: R,
    trimmed: trim,
    tangentPoints: [best.t1, best.t2],
  };
}

// ============================================
// POLYLINE SEGMENT HELPERS
// ============================================

function findClosestPolylineSegment(poly: PolylineEntity, pick: Point2D): number {
  const n = poly.vertices.length;
  const segCount = poly.closed ? n : n - 1;
  if (segCount < 2) {
    throw new Error('Polyline cần ít nhất 2 đoạn để thực hiện thao tác góc.');
  }
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < segCount; i++) {
    const p1 = poly.vertices[i];
    const p2 = poly.vertices[(i + 1) % n];
    const d = pointToBulgedSegment(pick, p1, p2, p1.bulge).distance;
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function segmentToPrimitive(
  poly: PolylineEntity,
  segIndex: number,
  tempId: string
): LineEntity | ArcEntity {
  const n = poly.vertices.length;
  const p1 = poly.vertices[segIndex];
  const p2 = poly.vertices[(segIndex + 1) % n];
  const arc = bulgeToArc(p1, p2, p1.bulge);
  if (arc) {
    return {
      id: tempId,
      type: 'ARC',
      center: { ...arc.center },
      radius: arc.radius,
      startAngle: arc.ccw ? arc.startAngle : arc.endAngle,
      endAngle: arc.ccw ? arc.endAngle : arc.startAngle,
      layer: poly.layer,
      color: poly.color,
      visible: true,
      locked: false,
    };
  }
  return {
    id: tempId,
    type: 'LINE',
    start: { x: p1.x, y: p1.y },
    end: { x: p2.x, y: p2.y },
    layer: poly.layer,
    color: poly.color,
    visible: true,
    locked: false,
  };
}

function recomputeSegmentBulge(
  pStart: Point2D,
  pEnd: Point2D,
  origStart: Point2D,
  origEnd: Point2D,
  origBulge?: number
): number | undefined {
  const origArc = bulgeToArc(origStart, origEnd, origBulge);
  if (!origArc) return undefined;
  if (dist(pStart, pEnd) <= FILLET_EPS) {
    throw new Error('Cắt góc làm đoạn cung Polyline suy biến (chiều dài ≤ 1e-7 mm).');
  }
  const angS = normalizeAngle(Math.atan2(pStart.y - origArc.center.y, pStart.x - origArc.center.x));
  const angE = normalizeAngle(Math.atan2(pEnd.y - origArc.center.y, pEnd.x - origArc.center.x));
  const sweepMag = origArc.ccw
    ? normalizeAngle(angE - angS)
    : normalizeAngle(angS - angE);
  if (sweepMag <= ANG_TOL || sweepMag >= TAU - ANG_TOL) {
    throw new Error('Cắt góc làm cung Polyline suy biến.');
  }
  const signedSweep = origArc.ccw ? sweepMag : -sweepMag;
  const b = arcToBulge(signedSweep);
  return Math.abs(b) > BULGE_EPS ? b : undefined;
}

function filletSamePolyline(
  poly: PolylineEntity,
  pick1: Point2D,
  pick2: Point2D,
  effectiveRadius: number,
  trim: boolean,
  currentLayer?: string
): FilletCornerResult {
  const n = poly.vertices.length;
  const segCount = poly.closed ? n : n - 1;
  if (segCount < 2) {
    throw new Error('Polyline cần ít nhất 2 đoạn để Fillet.');
  }

  const idx1 = findClosestPolylineSegment(poly, pick1);
  const idx2 = findClosestPolylineSegment(poly, pick2);
  if (idx1 === idx2) {
    throw new Error('Hãy chọn hai đoạn khác nhau của Polyline để Fillet.');
  }

  // Determine polyline traversal order: segA precedes segB (either adjacent or separated by 1 segment)
  let idxA: number;
  let idxB: number;
  let pickA: Point2D;
  let pickB: Point2D;
  let swappedOrder = false;
  let gapCount: 0 | 1;

  const nextOf = (i: number, step: number) => (poly.closed ? (i + step) % n : i + step);

  if (nextOf(idx1, 1) === idx2) {
    idxA = idx1;
    idxB = idx2;
    pickA = pick1;
    pickB = pick2;
    gapCount = 0;
  } else if (nextOf(idx2, 1) === idx1) {
    idxA = idx2;
    idxB = idx1;
    pickA = pick2;
    pickB = pick1;
    swappedOrder = true;
    gapCount = 0;
  } else if (nextOf(idx1, 2) === idx2 && (poly.closed || idx1 + 2 < segCount)) {
    idxA = idx1;
    idxB = idx2;
    pickA = pick1;
    pickB = pick2;
    gapCount = 1;
  } else if (nextOf(idx2, 2) === idx1 && (poly.closed || idx2 + 2 < segCount)) {
    idxA = idx2;
    idxB = idx1;
    pickA = pick2;
    pickB = pick1;
    swappedOrder = true;
    gapCount = 1;
  } else {
    throw new Error('Hai đoạn Polyline được chọn không liền kề nhau để tạo góc Fillet.');
  }

  const primA = segmentToPrimitive(poly, idxA, `${poly.id}__segA`);
  const primB = segmentToPrimitive(poly, idxB, `${poly.id}__segB`);

  const solved = calculateFilletCorner(primA, pickA, primB, pickB, {
    radius: effectiveRadius,
    trim: true,
    shiftZeroOverride: effectiveRadius <= FILLET_EPS,
    currentLayer: currentLayer ?? poly.layer,
  });

  const orderedTangents: [Point2D, Point2D] = swappedOrder
    ? [solved.tangentPoints[1], solved.tangentPoints[0]]
    : solved.tangentPoints;

  if (!trim) {
    const arc = solved.createdArc
      ? { ...solved.createdArc, ...resolveCornerStyle(poly, poly, currentLayer) }
      : null;
    return {
      updatedEntities: [clonePolyline(poly)],
      createdArc: arc,
      effectiveRadius,
      trimmed: false,
      tangentPoints: orderedTangents,
      intersection: solved.intersection,
    };
  }

  const [tA, tB] = solved.tangentPoints;
  const vPrevIdx = idxA;
  const vCornerAIdx = (idxA + 1) % n;
  const vCornerBIdx = idxB;
  const vNextIdx = (idxB + 1) % n;

  const vPrev = poly.vertices[vPrevIdx];
  const vCornerA = poly.vertices[vCornerAIdx];
  const vCornerB = poly.vertices[vCornerBIdx];
  const vNext = poly.vertices[vNextIdx];

  if (dist(vPrev, tA) <= FILLET_EPS || dist(tB, vNext) <= FILLET_EPS) {
    throw new Error('Bán kính Fillet làm suy biến cạnh Polyline (chiều dài ≤ 1e-7 mm).');
  }

  const bulgeA = recomputeSegmentBulge(vPrev, tA, vPrev, vCornerA, vPrev.bulge);
  const bulgeB = recomputeSegmentBulge(tB, vNext, vCornerB, vNext, vCornerB.bulge);

  let replacementVerts: PolylineVertex[];
  if (effectiveRadius <= FILLET_EPS || !solved.createdArc) {
    const cornerVert: PolylineVertex = { x: tA.x, y: tA.y };
    if (bulgeB !== undefined) cornerVert.bulge = bulgeB;
    replacementVerts = [cornerVert];
  } else {
    const arc = solved.createdArc;
    const sweepMag = arcSweep(arc);
    const startPt = arcPoint(arc, arc.startAngle);
    const endPt = arcPoint(arc, arc.endAngle);
    const ccwFromAToB = dist(startPt, tA) <= dist(endPt, tA);
    const filletBulge = arcToBulge(ccwFromAToB ? sweepMag : -sweepMag);

    const vTA: PolylineVertex = { x: tA.x, y: tA.y, bulge: filletBulge };
    const vTB: PolylineVertex = { x: tB.x, y: tB.y };
    if (bulgeB !== undefined) vTB.bulge = bulgeB;
    replacementVerts = [vTA, vTB];
  }

  const verts = poly.vertices.map(cloneVertex);
  if (bulgeA !== undefined) {
    verts[vPrevIdx].bulge = bulgeA;
  } else {
    delete verts[vPrevIdx].bulge;
  }

  let nextVerts: PolylineVertex[];
  if (gapCount === 0) {
    // Replace single vertex at vCornerAIdx (= vCornerBIdx)
    nextVerts = [
      ...verts.slice(0, vCornerAIdx),
      ...replacementVerts,
      ...verts.slice(vCornerAIdx + 1),
    ];
  } else {
    // Replace the two vertices vCornerAIdx and vCornerBIdx (which may wrap around 0 in closed poly)
    if (vCornerAIdx < vCornerBIdx) {
      nextVerts = [
        ...verts.slice(0, vCornerAIdx),
        ...replacementVerts,
        ...verts.slice(vCornerBIdx + 1),
      ];
    } else {
      // Wrap-around: vCornerAIdx === n - 1 and vCornerBIdx === 0
      nextVerts = [...replacementVerts, ...verts.slice(1, n - 1)];
    }
  }

  if (nextVerts.length < 2) {
    throw new Error('Polyline sau Fillet không còn đủ đỉnh hợp lệ.');
  }

  const updatedPoly: PolylineEntity = {
    ...poly,
    vertices: nextVerts,
  };

  return {
    updatedEntities: [updatedPoly],
    createdArc: null,
    effectiveRadius,
    trimmed: true,
    tangentPoints: orderedTangents,
    intersection: solved.intersection,
  };
}

// ============================================
// PUBLIC API: FILLET
// ============================================

export function calculateFilletCorner(
  first: CADEntity,
  pick1: Point2D,
  second: CADEntity,
  pick2: Point2D,
  options: FilletCornerOptions
): FilletCornerResult {
  assertEditableEntity(first, 'thứ nhất');
  assertEditableEntity(second, 'thứ hai');

  if (!isValidPoint(pick1) || !isValidPoint(pick2)) {
    throw new Error('Tọa độ điểm chọn không hợp lệ (ngoài ±1.000.000 mm).');
  }
  if (
    !Number.isFinite(options.radius) ||
    options.radius < 0 ||
    options.radius > FILLET_COORD_LIMIT
  ) {
    throw new Error('Bán kính Fillet phải hữu hạn trong [0, 1.000.000] mm.');
  }

  const effectiveRadius = options.shiftZeroOverride
    ? 0
    : options.radius <= FILLET_EPS
      ? 0
      : options.radius;
  const trim = options.trim;

  if (first.id === second.id) {
    if (first.type === 'POLYLINE') {
      return filletSamePolyline(first, pick1, pick2, effectiveRadius, trim, options.currentLayer);
    }
    throw new Error('Hãy chọn hai đối tượng khác nhau (hoặc hai đoạn liền kề của cùng một Polyline).');
  }

  if (first.type === 'LINE' && second.type === 'LINE') {
    return filletLineLine(first, pick1, second, pick2, effectiveRadius, trim, options.currentLayer);
  }

  if (first.type === 'LINE' && (second.type === 'ARC' || second.type === 'CIRCLE')) {
    return filletLineCirc(first, pick1, second, pick2, effectiveRadius, trim, options.currentLayer);
  }

  if ((first.type === 'ARC' || first.type === 'CIRCLE') && second.type === 'LINE') {
    const swapped = filletLineCirc(
      second,
      pick2,
      first,
      pick1,
      effectiveRadius,
      trim,
      options.currentLayer
    );
    return {
      ...swapped,
      updatedEntities: [swapped.updatedEntities[1], swapped.updatedEntities[0]],
      tangentPoints: [swapped.tangentPoints[1], swapped.tangentPoints[0]],
    };
  }

  if (
    (first.type === 'ARC' || first.type === 'CIRCLE') &&
    (second.type === 'ARC' || second.type === 'CIRCLE')
  ) {
    return filletCircCirc(first, pick1, second, pick2, effectiveRadius, trim, options.currentLayer);
  }

  throw new Error('Fillet chỉ hỗ trợ LINE–LINE, LINE–ARC/CIRCLE, ARC–ARC hoặc hai đoạn của cùng một POLYLINE.');
}

/**
 * Round all eligible consecutive straight corners of a POLYLINE (including closing corner if closed).
 */
export function calculateFilletPolyline(
  poly: PolylineEntity,
  radius: number
): PolylineCornerResult {
  assertEditableEntity(poly, 'POLYLINE');
  if (!Number.isFinite(radius) || radius < 0 || radius > FILLET_COORD_LIMIT) {
    throw new Error('Bán kính Fillet Polyline phải hữu hạn trong [0, 1.000.000] mm.');
  }

  const n = poly.vertices.length;
  if (n < (poly.closed ? 3 : 2)) {
    throw new Error('Polyline không đủ đỉnh để Fillet.');
  }
  if (!poly.vertices.every(isValidPoint)) {
    throw new Error('Polyline chứa đỉnh vượt giới hạn tọa độ ±1.000.000 mm.');
  }

  if (radius <= FILLET_EPS) {
    return { entity: clonePolyline(poly), cornerCount: 0 };
  }

  const segCount = poly.closed ? n : n - 1;
  const segLen: number[] = new Array(segCount);
  const segStraight: boolean[] = new Array(segCount);
  const segUnit: Point2D[] = new Array(segCount);

  for (let i = 0; i < segCount; i++) {
    const a = poly.vertices[i];
    const b = poly.vertices[(i + 1) % n];
    const d = dist(a, b);
    segLen[i] = d;
    segStraight[i] =
      d > FILLET_EPS &&
      (a.bulge === undefined || !Number.isFinite(a.bulge) || Math.abs(a.bulge) <= BULGE_EPS);
    segUnit[i] = d > FILLET_EPS ? { x: (b.x - a.x) / d, y: (b.y - a.y) / d } : { x: 0, y: 0 };
  }

  // Evaluate each vertex k as a potential corner
  interface CornerPlan {
    tDist: number;
    bulge: number;
    tIn: Point2D;
    tOut: Point2D;
  }

  const plans: Array<CornerPlan | null> = new Array(n).fill(null);
  const cornerStart = poly.closed ? 0 : 1;
  const cornerEnd = poly.closed ? n : n - 1;

  for (let k = cornerStart; k < cornerEnd; k++) {
    const inSeg = (k - 1 + n) % n;
    const outSeg = k;
    if (!segStraight[inSeg] || !segStraight[outSeg]) continue;

    // Rays leaving corner k along inSeg (backward) and outSeg (forward)
    const dirIn = scale(segUnit[inSeg], -1);
    const dirOut = segUnit[outSeg];
    const cr = cross(segUnit[inSeg], dirOut); // > 0 means CCW turn, < 0 means CW turn
    const cosAlpha = clamp(dot(dirIn, dirOut), -1, 1);
    const alpha = Math.acos(cosAlpha);
    if (alpha <= ANG_TOL || alpha >= Math.PI - ANG_TOL || Math.abs(cr) <= 1e-9) {
      continue; // Collinear
    }

    const tDist = radius / Math.tan(alpha / 2);
    if (!Number.isFinite(tDist) || tDist <= FILLET_EPS) continue;
    if (tDist > segLen[inSeg] + FILLET_EPS || tDist > segLen[outSeg] + FILLET_EPS) {
      continue;
    }

    // Signed sweep from tIn -> tOut: turn deflection = π - alpha, sign = sign(cr)
    const signedSweep = (cr > 0 ? 1 : -1) * (Math.PI - alpha);
    const bulge = arcToBulge(signedSweep);
    const v = poly.vertices[k];
    const tIn = checkedPoint(add(v, scale(dirIn, tDist)));
    const tOut = checkedPoint(add(v, scale(dirOut, tDist)));

    plans[k] = { tDist, bulge, tIn, tOut };
  }

  // Check per-edge budget so adjacent corners never over-consume a shared straight edge
  for (let i = 0; i < segCount; i++) {
    if (!segStraight[i]) continue;
    const startCorner = i;
    const endCorner = (i + 1) % n;
    const needStart = plans[startCorner]?.tDist ?? 0;
    const needEnd = plans[endCorner]?.tDist ?? 0;
    if (needStart + needEnd > segLen[i] + FILLET_EPS) {
      plans[startCorner] = null;
      plans[endCorner] = null;
    }
  }

  let cornerCount = 0;
  for (let k = 0; k < n; k++) {
    if (plans[k]) cornerCount++;
  }

  if (cornerCount === 0) {
    throw new Error('Không có góc thẳng hợp lệ nào trên Polyline để Fillet với bán kính đã chọn.');
  }

  const outVerts: PolylineVertex[] = [];
  const pushClean = (v: PolylineVertex) => {
    const prev = outVerts[outVerts.length - 1];
    if (
      prev &&
      dist(prev, v) <= FILLET_EPS &&
      (prev.bulge === undefined || Math.abs(prev.bulge) <= BULGE_EPS)
    ) {
      // Merge tangent-to-tangent zero-length straight span (e.g., stadium slot)
      if (v.bulge !== undefined && Math.abs(v.bulge) > BULGE_EPS) {
        prev.bulge = v.bulge;
      }
      return;
    }
    outVerts.push(v);
  };

  for (let k = 0; k < n; k++) {
    const plan = plans[k];
    const orig = poly.vertices[k];
    if (!plan) {
      pushClean(cloneVertex(orig));
    } else {
      pushClean({ x: plan.tIn.x, y: plan.tIn.y, bulge: plan.bulge });
      pushClean({ x: plan.tOut.x, y: plan.tOut.y });
    }
  }

  // For closed polylines, also check wrap-around zero-length straight span between last and first
  if (poly.closed && outVerts.length > 2) {
    const last = outVerts[outVerts.length - 1];
    const first = outVerts[0];
    if (
      dist(last, first) <= FILLET_EPS &&
      (last.bulge === undefined || Math.abs(last.bulge) <= BULGE_EPS)
    ) {
      outVerts.pop();
    }
  }

  return {
    entity: {
      ...poly,
      vertices: outVerts,
    },
    cornerCount,
  };
}

// ============================================
// PUBLIC API: CHAMFER
// ============================================

function validateChamferOptions(options: ChamferBevelOptions | ChamferPolylineOptions): {
  mode: 'distance' | 'angle';
  d1: number;
  d2: number;
  angleRad: number;
  zeroSharp: boolean;
} {
  if (options.shiftZeroOverride) {
    return { mode: 'distance', d1: 0, d2: 0, angleRad: 0, zeroSharp: true };
  }

  if (options.mode === 'distance') {
    if (
      !Number.isFinite(options.d1) ||
      !Number.isFinite(options.d2) ||
      options.d1 < 0 ||
      options.d2 < 0 ||
      options.d1 > FILLET_COORD_LIMIT ||
      options.d2 > FILLET_COORD_LIMIT
    ) {
      throw new Error('Khoảng cách Chamfer D1, D2 phải hữu hạn trong [0, 1.000.000] mm.');
    }
    const d1 = options.d1 <= FILLET_EPS ? 0 : options.d1;
    const d2 = options.d2 <= FILLET_EPS ? 0 : options.d2;
    return { mode: 'distance', d1, d2, angleRad: 0, zeroSharp: d1 === 0 && d2 === 0 };
  }

  if (options.mode === 'angle') {
    if (!Number.isFinite(options.d1) || options.d1 <= FILLET_EPS || options.d1 > FILLET_COORD_LIMIT) {
      throw new Error('Chiều dài Chamfer D1 ở chế độ Angle phải > 1e-7 và ≤ 1.000.000 mm.');
    }
    if (!Number.isFinite(options.angleDeg) || options.angleDeg <= 0 || options.angleDeg >= 90) {
      throw new Error('Góc Chamfer phải nằm trong khoảng (0°, 90°).');
    }
    return {
      mode: 'angle',
      d1: options.d1,
      d2: 0,
      angleRad: (options.angleDeg * Math.PI) / 180,
      zeroSharp: false,
    };
  }

  throw new Error('Chế độ Chamfer không hợp lệ (chỉ hỗ trợ distance hoặc angle).');
}

function resolveChamferDistances(
  validated: ReturnType<typeof validateChamferOptions>,
  interiorAngle: number
): { effD1: number; effD2: number } {
  if (validated.zeroSharp) {
    return { effD1: 0, effD2: 0 };
  }
  if (validated.mode === 'distance') {
    return { effD1: validated.d1, effD2: validated.d2 };
  }
  // Angle mode: Law of Sines in triangle (I, T1, T2)
  // Angle at I is interiorAngle (α), angle at T1 is θ, angle at T2 is π - α - θ
  const sum = interiorAngle + validated.angleRad;
  if (sum >= Math.PI - 1e-7) {
    throw new Error('Góc Chamfer không cắt đoạn thẳng thứ hai (α + θ ≥ 180°).');
  }
  const effD2 = (validated.d1 * Math.sin(validated.angleRad)) / Math.sin(sum);
  if (!Number.isFinite(effD2) || effD2 <= FILLET_EPS || effD2 > FILLET_COORD_LIMIT) {
    throw new Error('Kết quả tính khoảng cách Chamfer thứ hai không hợp lệ hoặc vượt giới hạn.');
  }
  return { effD1: validated.d1, effD2 };
}

function chamferSamePolyline(
  poly: PolylineEntity,
  pick1: Point2D,
  pick2: Point2D,
  options: ChamferBevelOptions,
  validated: ReturnType<typeof validateChamferOptions>
): ChamferBevelResult {
  const n = poly.vertices.length;
  const segCount = poly.closed ? n : n - 1;
  if (segCount < 2) {
    throw new Error('Polyline cần ít nhất 2 đoạn để Chamfer.');
  }

  const idx1 = findClosestPolylineSegment(poly, pick1);
  const idx2 = findClosestPolylineSegment(poly, pick2);
  if (idx1 === idx2) {
    throw new Error('Hãy chọn hai đoạn thẳng khác nhau của Polyline để Chamfer.');
  }

  const b1 = poly.vertices[idx1].bulge;
  const b2 = poly.vertices[idx2].bulge;
  if (
    (b1 !== undefined && Math.abs(b1) > BULGE_EPS) ||
    (b2 !== undefined && Math.abs(b2) > BULGE_EPS)
  ) {
    throw new Error('Chamfer không hỗ trợ đoạn cung bulge của Polyline.');
  }

  const nextOf = (i: number, step: number) => (poly.closed ? (i + step) % n : i + step);

  // Preserve pick order (idx1 gets D1, idx2 gets D2), while tracking polyline traversal order
  let idxA: number;
  let idxB: number;
  let swappedOrder = false;
  let gapCount: 0 | 1;

  if (nextOf(idx1, 1) === idx2) {
    idxA = idx1;
    idxB = idx2;
    gapCount = 0;
  } else if (nextOf(idx2, 1) === idx1) {
    idxA = idx2;
    idxB = idx1;
    swappedOrder = true;
    gapCount = 0;
  } else if (nextOf(idx1, 2) === idx2 && (poly.closed || idx1 + 2 < segCount)) {
    idxA = idx1;
    idxB = idx2;
    gapCount = 1;
  } else if (nextOf(idx2, 2) === idx1 && (poly.closed || idx2 + 2 < segCount)) {
    idxA = idx2;
    idxB = idx1;
    swappedOrder = true;
    gapCount = 1;
  } else {
    throw new Error('Hai đoạn Polyline được chọn không liền kề nhau để Chamfer.');
  }

  // Solve corner in PICK order so D1 applies to pick1's segment and D2/Angle applies to pick2's segment
  const seg1Line = segmentToPrimitive(poly, idx1, `${poly.id}__c1`) as LineEntity;
  const seg2Line = segmentToPrimitive(poly, idx2, `${poly.id}__c2`) as LineEntity;
  const f1 = getLineFrame(seg1Line);
  const f2 = getLineFrame(seg2Line);
  const corner = solveLineLineCorner(f1, pick1, f2, pick2);

  const { effD1, effD2 } = resolveChamferDistances(validated, corner.interiorAngle);
  if (corner.avail1 - effD1 <= FILLET_EPS || corner.avail2 - effD2 <= FILLET_EPS) {
    throw new Error('Khoảng cách Chamfer vượt quá chiều dài cạnh Polyline.');
  }

  const t1 = checkedPoint(add(corner.intersection, scale(corner.dir1, effD1)));
  const t2 = checkedPoint(add(corner.intersection, scale(corner.dir2, effD2)));

  if (!options.trim) {
    const createdLine: StyledLineEntity | null =
      effD1 === 0 && effD2 === 0
        ? null
        : {
            id: crypto.randomUUID(),
            type: 'LINE',
            start: t1,
            end: t2,
            ...resolveCornerStyle(poly, poly, options.currentLayer),
          };
    return {
      updatedEntities: [clonePolyline(poly)],
      createdLine,
      effectiveD1: effD1,
      effectiveD2: effD2,
      trimmed: false,
      bevelPoints: [t1, t2],
      intersection: corner.intersection,
    };
  }

  // Map points back into polyline traversal order (A -> B)
  const tA = swappedOrder ? t2 : t1;
  const tB = swappedOrder ? t1 : t2;
  const vPrev = poly.vertices[idxA];
  const vNext = poly.vertices[(idxB + 1) % n];

  if (dist(vPrev, tA) <= FILLET_EPS || dist(tB, vNext) <= FILLET_EPS) {
    throw new Error('Chamfer làm suy biến cạnh Polyline (chiều dài ≤ 1e-7 mm).');
  }

  const replacementVerts: PolylineVertex[] =
    effD1 === 0 && effD2 === 0
      ? [{ x: corner.intersection.x, y: corner.intersection.y }]
      : dist(tA, tB) <= FILLET_EPS
        ? [{ x: tA.x, y: tA.y }]
        : [
            { x: tA.x, y: tA.y },
            { x: tB.x, y: tB.y },
          ];

  const verts = poly.vertices.map(cloneVertex);
  const vCornerAIdx = (idxA + 1) % n;
  const vCornerBIdx = idxB;

  let nextVerts: PolylineVertex[];
  if (gapCount === 0) {
    nextVerts = [
      ...verts.slice(0, vCornerAIdx),
      ...replacementVerts,
      ...verts.slice(vCornerAIdx + 1),
    ];
  } else if (vCornerAIdx < vCornerBIdx) {
    nextVerts = [
      ...verts.slice(0, vCornerAIdx),
      ...replacementVerts,
      ...verts.slice(vCornerBIdx + 1),
    ];
  } else {
    nextVerts = [...replacementVerts, ...verts.slice(1, n - 1)];
  }

  return {
    updatedEntities: [{ ...poly, vertices: nextVerts }],
    createdLine: null,
    effectiveD1: effD1,
    effectiveD2: effD2,
    trimmed: true,
    bevelPoints: [t1, t2],
    intersection: corner.intersection,
  };
}

export function calculateChamferBevel(
  first: CADEntity,
  pick1: Point2D,
  second: CADEntity,
  pick2: Point2D,
  options: ChamferBevelOptions
): ChamferBevelResult {
  assertEditableEntity(first, 'thứ nhất');
  assertEditableEntity(second, 'thứ hai');

  if (!isValidPoint(pick1) || !isValidPoint(pick2)) {
    throw new Error('Tọa độ điểm chọn không hợp lệ (ngoài ±1.000.000 mm).');
  }

  const validated = validateChamferOptions(options);

  if (first.id === second.id) {
    if (first.type === 'POLYLINE') {
      return chamferSamePolyline(first, pick1, pick2, options, validated);
    }
    throw new Error('Hãy chọn hai đoạn thẳng khác nhau (hoặc hai cạnh thẳng liền kề của cùng một Polyline).');
  }

  if (first.type !== 'LINE' || second.type !== 'LINE') {
    throw new Error('Chamfer chỉ hỗ trợ LINE–LINE hoặc hai cạnh thẳng của cùng một POLYLINE.');
  }

  const f1 = getLineFrame(first);
  const f2 = getLineFrame(second);
  const corner = solveLineLineCorner(f1, pick1, f2, pick2);

  const { effD1, effD2 } = resolveChamferDistances(validated, corner.interiorAngle);
  if (corner.avail1 - effD1 <= FILLET_EPS || corner.avail2 - effD2 <= FILLET_EPS) {
    throw new Error('Khoảng cách Chamfer vượt quá chiều dài đoạn thẳng hiện có.');
  }

  if (effD1 === 0 && effD2 === 0) {
    const ip = corner.intersection;
    const u1 = options.trim ? applyTrimmedLine(first, corner.sign1, ip) : cloneEntity(first);
    const u2 = options.trim ? applyTrimmedLine(second, corner.sign2, ip) : cloneEntity(second);
    return {
      updatedEntities: [u1, u2],
      createdLine: null,
      effectiveD1: 0,
      effectiveD2: 0,
      trimmed: options.trim,
      bevelPoints: [ip, ip],
      intersection: ip,
    };
  }

  const t1 = checkedPoint(add(corner.intersection, scale(corner.dir1, effD1)));
  const t2 = checkedPoint(add(corner.intersection, scale(corner.dir2, effD2)));
  if (dist(t1, t2) <= FILLET_EPS) {
    throw new Error('Đoạn vát Chamfer suy biến (chiều dài ≤ 1e-7 mm).');
  }

  const createdLine: StyledLineEntity = {
    id: crypto.randomUUID(),
    type: 'LINE',
    start: t1,
    end: t2,
    ...resolveCornerStyle(first, second, options.currentLayer),
  };

  const u1 = options.trim ? applyTrimmedLine(first, corner.sign1, t1) : cloneEntity(first);
  const u2 = options.trim ? applyTrimmedLine(second, corner.sign2, t2) : cloneEntity(second);

  return {
    updatedEntities: [u1, u2],
    createdLine,
    effectiveD1: effD1,
    effectiveD2: effD2,
    trimmed: options.trim,
    bevelPoints: [t1, t2],
    intersection: corner.intersection,
  };
}

/**
 * Bevel all eligible consecutive linear corners of a POLYLINE while cleanly skipping bulged arc spans.
 */
export function calculateChamferPolyline(
  poly: PolylineEntity,
  options: ChamferPolylineOptions
): PolylineCornerResult {
  assertEditableEntity(poly, 'POLYLINE');
  const validated = validateChamferOptions(options);

  const n = poly.vertices.length;
  if (n < (poly.closed ? 3 : 2)) {
    throw new Error('Polyline không đủ đỉnh để Chamfer.');
  }
  if (!poly.vertices.every(isValidPoint)) {
    throw new Error('Polyline chứa đỉnh vượt giới hạn tọa độ ±1.000.000 mm.');
  }

  if (validated.zeroSharp) {
    return { entity: clonePolyline(poly), cornerCount: 0 };
  }

  const segCount = poly.closed ? n : n - 1;
  const segLen: number[] = new Array(segCount);
  const segStraight: boolean[] = new Array(segCount);
  const segUnit: Point2D[] = new Array(segCount);

  for (let i = 0; i < segCount; i++) {
    const a = poly.vertices[i];
    const b = poly.vertices[(i + 1) % n];
    const d = dist(a, b);
    segLen[i] = d;
    segStraight[i] =
      d > FILLET_EPS &&
      (a.bulge === undefined || !Number.isFinite(a.bulge) || Math.abs(a.bulge) <= BULGE_EPS);
    segUnit[i] = d > FILLET_EPS ? { x: (b.x - a.x) / d, y: (b.y - a.y) / d } : { x: 0, y: 0 };
  }

  interface ChamferCornerPlan {
    dIn: number;
    dOut: number;
    tIn: Point2D;
    tOut: Point2D;
  }

  const plans: Array<ChamferCornerPlan | null> = new Array(n).fill(null);
  const cornerStart = poly.closed ? 0 : 1;
  const cornerEnd = poly.closed ? n : n - 1;

  for (let k = cornerStart; k < cornerEnd; k++) {
    const inSeg = (k - 1 + n) % n;
    const outSeg = k;
    if (!segStraight[inSeg] || !segStraight[outSeg]) continue;

    const dirIn = scale(segUnit[inSeg], -1);
    const dirOut = segUnit[outSeg];
    const cr = cross(segUnit[inSeg], dirOut);
    const cosAlpha = clamp(dot(dirIn, dirOut), -1, 1);
    const alpha = Math.acos(cosAlpha);
    if (alpha <= ANG_TOL || alpha >= Math.PI - ANG_TOL || Math.abs(cr) <= 1e-9) {
      continue;
    }

    let dIn: number;
    let dOut: number;
    try {
      const resolved = resolveChamferDistances(validated, alpha);
      dIn = resolved.effD1;
      dOut = resolved.effD2;
    } catch {
      continue;
    }

    if (dIn > segLen[inSeg] + FILLET_EPS || dOut > segLen[outSeg] + FILLET_EPS) {
      continue;
    }

    const v = poly.vertices[k];
    const tIn = checkedPoint(add(v, scale(dirIn, dIn)));
    const tOut = checkedPoint(add(v, scale(dirOut, dOut)));
    if (dist(tIn, tOut) <= FILLET_EPS) continue;

    plans[k] = { dIn, dOut, tIn, tOut };
  }

  // Enforce edge budgets: edge i runs from vertex i (consumes dOut) to vertex (i+1)%n (consumes dIn)
  for (let i = 0; i < segCount; i++) {
    if (!segStraight[i]) continue;
    const startCorner = i;
    const endCorner = (i + 1) % n;
    const needStart = plans[startCorner]?.dOut ?? 0;
    const needEnd = plans[endCorner]?.dIn ?? 0;
    if (needStart + needEnd > segLen[i] + FILLET_EPS) {
      plans[startCorner] = null;
      plans[endCorner] = null;
    }
  }

  let cornerCount = 0;
  for (let k = 0; k < n; k++) {
    if (plans[k]) cornerCount++;
  }

  if (cornerCount === 0) {
    throw new Error('Không có góc thẳng hợp lệ nào trên Polyline để Chamfer với thông số đã chọn.');
  }

  const outVerts: PolylineVertex[] = [];
  const pushClean = (v: PolylineVertex) => {
    const prev = outVerts[outVerts.length - 1];
    if (
      prev &&
      dist(prev, v) <= FILLET_EPS &&
      (prev.bulge === undefined || Math.abs(prev.bulge) <= BULGE_EPS)
    ) {
      if (v.bulge !== undefined && Math.abs(v.bulge) > BULGE_EPS) {
        prev.bulge = v.bulge;
      }
      return;
    }
    outVerts.push(v);
  };

  for (let k = 0; k < n; k++) {
    const plan = plans[k];
    const orig = poly.vertices[k];
    if (!plan) {
      pushClean(cloneVertex(orig));
    } else {
      pushClean({ x: plan.tIn.x, y: plan.tIn.y });
      pushClean({ x: plan.tOut.x, y: plan.tOut.y });
    }
  }

  if (poly.closed && outVerts.length > 2) {
    const last = outVerts[outVerts.length - 1];
    const first = outVerts[0];
    if (
      dist(last, first) <= FILLET_EPS &&
      (last.bulge === undefined || Math.abs(last.bulge) <= BULGE_EPS)
    ) {
      outVerts.pop();
    }
  }

  return {
    entity: {
      ...poly,
      vertices: outVerts,
    },
    cornerCount,
  };
}
