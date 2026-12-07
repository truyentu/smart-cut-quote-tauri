/**
 * Break, Lengthen & Full-Curve Trim/Extend/Offset Geometry Engine
 * Contract #11: F-BREAK-LENGTHEN-CURVES (CAD-MODIFY-CLEANUP-B01)
 *
 * Clean-room TypeScript implementation with explicit geometric tolerances:
 * - EPS = 1e-7 mm
 * - COORD_LIMIT = 1e6 mm
 * - ANG_TOL = 1e-9 rad
 * - PICK_TOL = 2 mm, AMBIGUITY_TOL = 0.5 mm (legacy modifyRuntime compatible)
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
  angleOnBulgeArc,
  arcToBulge,
  bulgeToArc,
  bulgedPolygonSignedAreaAndPerimeter,
  normalizeAngle,
  pointToBulgedSegment,
  type BulgeArc,
} from './bulgeGeometry';
import { arcPoint, arcSweep } from './curveGeometry';
import type { ModifyGeometry, ModifyTool } from './modifyGeometry';
import { asAnyCadEntity, asStoreCadEntity } from './cadEntities';
import { createOffsetXLine, pointToInfiniteGuide, trimInfiniteGuide } from './xlineRayGeometry';

export const EPS = GEOM_EPS; // 1e-7 mm
export const COORD_LIMIT = 1e6; // ±1,000,000 mm
const TAU = 2 * Math.PI;
const PICK_TOL = 2; // mm
const AMBIGUITY_TOL = 0.5; // mm
const DET_TOL = 1e-11;

export interface BreakAtPointResult {
  result: [CADEntity, CADEntity];
  splitPoint: Point2D;
}

export interface BreakTwoPointsResult {
  result: CADEntity[];
  p1: Point2D;
  p2: Point2D;
}

export type LengthenMode = 'delta' | 'percent' | 'total' | 'dynamic';

export interface LengthenSpec {
  mode: LengthenMode;
  value?: number;
  targetPoint?: Point2D;
}

export interface LengthenResult {
  entity: CADEntity;
  oldLength: number;
  newLength: number;
  modifiedEnd: 'start' | 'end';
}

export interface ExtendedModifyOptions {
  distance?: number;
  shiftInvert?: boolean;
}

// ---------------------------------------------------------------------------
// Core vector & validation helpers
// ---------------------------------------------------------------------------

function sub(a: Point2D, b: Point2D): Point2D {
  return { x: a.x - b.x, y: a.y - b.y };
}

function dot(a: Point2D, b: Point2D): number {
  return a.x * b.x + a.y * b.y;
}

function cross(a: Point2D, b: Point2D): number {
  return a.x * b.y - a.y * b.x;
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function validPoint(p: Point2D | null | undefined): p is Point2D {
  return (
    !!p &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    Math.abs(p.x) <= COORD_LIMIT &&
    Math.abs(p.y) <= COORD_LIMIT
  );
}

function checkedPoint(p: Point2D): Point2D {
  if (!validPoint(p)) {
    throw new Error('Kết quả vượt giới hạn tọa độ ±1.000.000 mm.');
  }
  return { x: p.x, y: p.y };
}

function assertEditable(entity: CADEntity): void {
  if (!entity.visible || entity.locked) {
    throw new Error('Target phải đang hiển thị và không khóa.');
  }
}

function lineFrame(line: LineEntity): { length: number; unit: Point2D } {
  if (!validPoint(line.start) || !validPoint(line.end)) {
    throw new Error('LINE suy biến hoặc tọa độ không hợp lệ.');
  }
  const dx = line.end.x - line.start.x;
  const dy = line.end.y - line.start.y;
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length <= EPS) {
    throw new Error('LINE suy biến hoặc tọa độ không hợp lệ.');
  }
  return { length, unit: { x: dx / length, y: dy / length } };
}

function validateCircleOrArc(entity: CircleEntity | ArcEntity): void {
  if (
    !validPoint(entity.center) ||
    !Number.isFinite(entity.radius) ||
    entity.radius <= EPS ||
    entity.radius > COORD_LIMIT
  ) {
    throw new Error(`${entity.type} nguồn không hợp lệ.`);
  }
  if (entity.type === 'ARC') {
    if (!Number.isFinite(entity.startAngle) || !Number.isFinite(entity.endAngle)) {
      throw new Error('ARC có góc đầu/cuối không hợp lệ.');
    }
    const sweep = arcSweep(entity);
    if (sweep <= ANG_TOL || entity.radius * sweep <= EPS) {
      throw new Error('ARC suy biến (góc quét bằng 0).');
    }
  }
}

function withOptionalBulge(p: Point2D, bulge?: number): PolylineVertex {
  const checked = checkedPoint(p);
  if (bulge !== undefined && Number.isFinite(bulge) && Math.abs(bulge) > BULGE_EPS) {
    return { x: checked.x, y: checked.y, bulge };
  }
  return { x: checked.x, y: checked.y };
}

// ---------------------------------------------------------------------------
// Polyline segmentation, projection, slicing & exact point-in-contour
// ---------------------------------------------------------------------------

interface PolySegmentInfo {
  index: number;
  p1: Point2D;
  p2: Point2D;
  bulge: number;
  arc: BulgeArc | null;
  length: number;
  cumStart: number;
  cumEnd: number;
}

function buildPolylineSegments(poly: PolylineEntity): {
  segments: PolySegmentInfo[];
  totalLength: number;
} {
  const verts = poly.vertices;
  const n = verts.length;
  if (n < 2) {
    throw new Error('POLYLINE cần ít nhất 2 đỉnh hợp lệ.');
  }
  for (const v of verts) {
    if (!validPoint(v)) {
      throw new Error('POLYLINE chứa tọa độ đỉnh không hợp lệ.');
    }
  }
  const segCount = poly.closed ? n : n - 1;
  const segments: PolySegmentInfo[] = [];
  let cum = 0;

  for (let i = 0; i < segCount; i++) {
    const p1 = verts[i];
    const p2 = verts[(i + 1) % n];
    const bulge = p1.bulge !== undefined && Number.isFinite(p1.bulge) ? p1.bulge : 0;
    const arc = bulgeToArc(p1, p2, bulge);
    const length = arc ? arc.radius * Math.abs(arc.sweep) : dist(p1, p2);
    segments.push({
      index: i,
      p1: { x: p1.x, y: p1.y },
      p2: { x: p2.x, y: p2.y },
      bulge: arc ? bulge : 0,
      arc,
      length,
      cumStart: cum,
      cumEnd: cum + length,
    });
    cum += length;
  }

  if (cum <= EPS) {
    throw new Error('POLYLINE suy biến (tổng chiều dài ≤ 1e-7 mm).');
  }
  return { segments, totalLength: cum };
}

function evalPolySegment(seg: PolySegmentInfo, t: number): Point2D {
  const tc = Math.max(0, Math.min(1, t));
  if (tc <= 0) return { x: seg.p1.x, y: seg.p1.y };
  if (tc >= 1) return { x: seg.p2.x, y: seg.p2.y };
  if (!seg.arc) {
    return {
      x: seg.p1.x + tc * (seg.p2.x - seg.p1.x),
      y: seg.p1.y + tc * (seg.p2.y - seg.p1.y),
    };
  }
  const angle = seg.arc.startAngle + tc * seg.arc.sweep;
  return {
    x: seg.arc.center.x + seg.arc.radius * Math.cos(angle),
    y: seg.arc.center.y + seg.arc.radius * Math.sin(angle),
  };
}

function projectPointOnPolyline(
  p: Point2D,
  segments: readonly PolySegmentInfo[]
): {
  point: Point2D;
  distance: number;
  segmentIndex: number;
  t: number;
  s: number;
} {
  let best = {
    point: segments[0].p1,
    distance: Infinity,
    segmentIndex: 0,
    t: 0,
    s: 0,
  };

  for (const seg of segments) {
    if (seg.length <= EPS) continue;
    const proj = pointToBulgedSegment(p, seg.p1, seg.p2, seg.bulge);
    if (proj.distance < best.distance) {
      best = {
        point: proj.point,
        distance: proj.distance,
        segmentIndex: seg.index,
        t: proj.t,
        s: seg.cumStart + proj.t * seg.length,
      };
    }
  }
  return best;
}

function locateArcLengthOnSegments(
  segments: readonly PolySegmentInfo[],
  s: number
): { segIdx: number; t: number } {
  const clamped = Math.max(0, s);
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.length <= EPS) continue;
    if (clamped <= seg.cumEnd + EPS || i === segments.length - 1) {
      const t = Math.max(0, Math.min(1, (clamped - seg.cumStart) / seg.length));
      return { segIdx: i, t };
    }
  }
  const last = segments.length - 1;
  return { segIdx: last, t: 1 };
}

/**
 * Extract contiguous open polyline slice over [sStart, sEnd] along non-wrapping segments.
 */
function slicePolylineLinear(
  poly: PolylineEntity,
  segments: readonly PolySegmentInfo[],
  sStart: number,
  sEnd: number
): PolylineEntity {
  if (sEnd - sStart <= EPS) {
    throw new Error('Đoạn POLYLINE sau khi cắt có chiều dài suy biến.');
  }

  const startLoc = locateArcLengthOnSegments(segments, sStart);
  const endLoc = locateArcLengthOnSegments(segments, sEnd);
  const vertices: PolylineVertex[] = [];

  if (startLoc.segIdx === endLoc.segIdx) {
    const seg = segments[startLoc.segIdx];
    const pA = evalPolySegment(seg, startLoc.t);
    const pB = evalPolySegment(seg, endLoc.t);
    const subBulge = seg.arc ? arcToBulge((endLoc.t - startLoc.t) * seg.arc.sweep) : 0;
    vertices.push(withOptionalBulge(pA, subBulge));
    vertices.push(withOptionalBulge(pB));
    return { ...poly, closed: false, vertices };
  }

  for (let i = startLoc.segIdx; i <= endLoc.segIdx; i++) {
    const seg = segments[i];
    if (seg.length <= EPS) continue;
    const t0 = i === startLoc.segIdx ? startLoc.t : 0;
    const t1 = i === endLoc.segIdx ? endLoc.t : 1;
    if ((t1 - t0) * seg.length <= EPS) continue;

    const pA = evalPolySegment(seg, t0);
    const pB = evalPolySegment(seg, t1);
    const subBulge = seg.arc ? arcToBulge((t1 - t0) * seg.arc.sweep) : 0;

    if (vertices.length === 0) {
      vertices.push(withOptionalBulge(pA, subBulge));
    } else {
      const last = vertices[vertices.length - 1];
      if (dist(last, pA) <= EPS) {
        vertices[vertices.length - 1] = withOptionalBulge(last, subBulge);
      } else {
        vertices.push(withOptionalBulge(pA, subBulge));
      }
    }
    vertices.push(withOptionalBulge(pB));
  }

  if (vertices.length < 2) {
    throw new Error('Đoạn POLYLINE sau khi cắt có chiều dài suy biến.');
  }

  return { ...poly, closed: false, vertices };
}

/**
 * Extract contiguous open polyline slice along a closed polyline going forward from sStart to sEnd
 * (wrapping across 0 when sStart > sEnd).
 */
function sliceClosedPolylineForward(
  poly: PolylineEntity,
  segments: readonly PolySegmentInfo[],
  totalLength: number,
  sStart: number,
  sEnd: number
): PolylineEntity {
  const a = ((sStart % totalLength) + totalLength) % totalLength;
  const b = ((sEnd % totalLength) + totalLength) % totalLength;

  if (b > a + EPS) {
    return slicePolylineLinear(poly, segments, a, b);
  }

  const parts: PolylineEntity[] = [];
  if (totalLength - a > EPS) {
    parts.push(slicePolylineLinear(poly, segments, a, totalLength));
  }
  if (b > EPS) {
    parts.push(slicePolylineLinear(poly, segments, 0, b));
  }
  if (parts.length === 0) {
    throw new Error('Đoạn POLYLINE sau khi cắt có chiều dài suy biến.');
  }
  if (parts.length === 1) {
    return parts[0];
  }

  const merged: PolylineVertex[] = [...parts[0].vertices];
  const second = parts[1].vertices;
  if (merged.length > 0 && second.length > 0 && dist(merged[merged.length - 1], second[0]) <= 1e-5) {
    merged[merged.length - 1] = withOptionalBulge(merged[merged.length - 1], second[0].bulge);
    for (let i = 1; i < second.length; i++) {
      merged.push(second[i]);
    }
  } else {
    merged.push(...second);
  }
  return { ...poly, closed: false, vertices: merged };
}

/**
 * Exact point-in-closed-bulged-polyline test using chord winding + minor-arc lens decomposition.
 */
function pointStrictlyInsideClosedPolyline(
  p: Point2D,
  segments: readonly PolySegmentInfo[]
): boolean {
  // Reject points lying directly on the boundary.
  for (const seg of segments) {
    if (seg.length <= EPS) continue;
    if (pointToBulgedSegment(p, seg.p1, seg.p2, seg.bulge).distance <= EPS) {
      return false;
    }
  }

  let winding = 0;

  const addMinorSubArc = (a: Point2D, b: Point2D, arc: BulgeArc | null) => {
    const v1x = a.x - p.x;
    const v1y = a.y - p.y;
    const v2x = b.x - p.x;
    const v2y = b.y - p.y;
    winding += Math.atan2(v1x * v2y - v1y * v2x, v1x * v2x + v1y * v2y);

    if (arc && dist(p, arc.center) < arc.radius) {
      const chordCross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
      if (arc.ccw && chordCross < 0) {
        winding += TAU;
      } else if (!arc.ccw && chordCross > 0) {
        winding -= TAU;
      }
    }
  };

  for (const seg of segments) {
    if (seg.length <= EPS) continue;
    if (!seg.arc) {
      addMinorSubArc(seg.p1, seg.p2, null);
    } else {
      const steps = Math.max(1, Math.ceil(Math.abs(seg.arc.sweep) / (Math.PI / 2)));
      let prev = seg.p1;
      for (let k = 1; k <= steps; k++) {
        const next = k === steps ? seg.p2 : evalPolySegment(seg, k / steps);
        addMinorSubArc(prev, next, seg.arc);
        prev = next;
      }
    }
  }

  return Math.round(winding / TAU) !== 0;
}

// ---------------------------------------------------------------------------
// Arc projection helper
// ---------------------------------------------------------------------------

function projectPointOnArc(
  p: Point2D,
  arc: ArcEntity
): { point: Point2D; distance: number; angle: number; delta: number; s: number } {
  const sweep = arcSweep(arc);
  const startAngle = normalizeAngle(arc.startAngle);
  const vx = p.x - arc.center.x;
  const vy = p.y - arc.center.y;
  const rDist = Math.hypot(vx, vy);

  if (rDist > EPS) {
    const angle = normalizeAngle(Math.atan2(vy, vx));
    const rawDelta = normalizeAngle(angle - startAngle);
    if (rawDelta <= sweep + ANG_TOL || TAU - rawDelta <= ANG_TOL) {
      const delta = TAU - rawDelta <= ANG_TOL ? 0 : Math.min(sweep, rawDelta);
      const pt = checkedPoint({
        x: arc.center.x + arc.radius * Math.cos(startAngle + delta),
        y: arc.center.y + arc.radius * Math.sin(startAngle + delta),
      });
      return {
        point: pt,
        distance: Math.abs(rDist - arc.radius),
        angle: normalizeAngle(startAngle + delta),
        delta,
        s: arc.radius * delta,
      };
    }
  }

  const sp = arcPoint(arc, startAngle);
  const ep = arcPoint(arc, arc.endAngle);
  const d1 = dist(p, sp);
  const d2 = dist(p, ep);
  return d1 <= d2
    ? { point: sp, distance: d1, angle: startAngle, delta: 0, s: 0 }
    : {
        point: ep,
        distance: d2,
        angle: normalizeAngle(arc.endAngle),
        delta: sweep,
        s: arc.radius * sweep,
      };
}

// ---------------------------------------------------------------------------
// 1. BREAKATPOINT — single-point 0 mm gap split
// ---------------------------------------------------------------------------

export function breakAtPoint(
  entity: CADEntity,
  pick: Point2D,
  maxPickDist = PICK_TOL
): BreakAtPointResult {
  if (!validPoint(pick)) {
    throw new Error('Tọa độ chọn phải hữu hạn trong ±1.000.000 mm.');
  }
  if (!Number.isFinite(maxPickDist) || maxPickDist < 0) {
    throw new Error('Dung sai chọn phải là số không âm hữu hạn.');
  }
  assertEditable(entity);

  if (entity.type === 'CIRCLE') {
    throw new Error(
      'BREAKATPOINT không hỗ trợ CIRCLE (đường tròn kín cần chọn 2 điểm bằng lệnh BREAK).'
    );
  }

  if (entity.type === 'LINE') {
    const { length, unit } = lineFrame(entity);
    const delta = sub(pick, entity.start);
    const s = dot(delta, unit);
    const clampedS = Math.max(0, Math.min(length, s));
    const proj = checkedPoint({
      x: entity.start.x + unit.x * clampedS,
      y: entity.start.y + unit.y * clampedS,
    });
    if (dist(pick, proj) > maxPickDist) {
      throw new Error(`Điểm chọn quá xa đối tượng LINE (vượt dung sai ${maxPickDist} mm).`);
    }
    if (clampedS <= EPS || length - clampedS <= EPS) {
      throw new Error('Điểm cắt quá gần đầu mút của LINE.');
    }
    const part1: LineEntity = {
      ...entity,
      start: { x: entity.start.x, y: entity.start.y },
      end: { x: proj.x, y: proj.y },
    };
    const part2: LineEntity = {
      ...entity,
      start: { x: proj.x, y: proj.y },
      end: { x: entity.end.x, y: entity.end.y },
    };
    return { result: [part1, part2], splitPoint: proj };
  }

  if (entity.type === 'ARC') {
    validateCircleOrArc(entity);
    const sweep = arcSweep(entity);
    const totalLen = entity.radius * sweep;
    const proj = projectPointOnArc(pick, entity);
    if (proj.distance > maxPickDist) {
      throw new Error(`Điểm chọn quá xa đối tượng ARC (vượt dung sai ${maxPickDist} mm).`);
    }
    if (proj.s <= EPS || totalLen - proj.s <= EPS) {
      throw new Error('Điểm cắt quá gần đầu mút của ARC.');
    }
    const part1: ArcEntity = {
      ...entity,
      center: { x: entity.center.x, y: entity.center.y },
      startAngle: normalizeAngle(entity.startAngle),
      endAngle: proj.angle,
    };
    const part2: ArcEntity = {
      ...entity,
      center: { x: entity.center.x, y: entity.center.y },
      startAngle: proj.angle,
      endAngle: normalizeAngle(entity.endAngle),
    };
    return { result: [part1, part2], splitPoint: proj.point };
  }

  // POLYLINE
  if (entity.closed) {
    throw new Error(
      'BREAKATPOINT không hỗ trợ POLYLINE kín (dùng lệnh BREAK 2 điểm để mở biên dạng kín).'
    );
  }
  const { segments, totalLength } = buildPolylineSegments(entity);
  const proj = projectPointOnPolyline(pick, segments);
  if (proj.distance > maxPickDist) {
    throw new Error(`Điểm chọn quá xa đối tượng POLYLINE (vượt dung sai ${maxPickDist} mm).`);
  }
  if (proj.s <= EPS || totalLength - proj.s <= EPS) {
    throw new Error('Điểm cắt quá gần đầu mút của POLYLINE.');
  }
  const part1 = slicePolylineLinear(entity, segments, 0, proj.s);
  const part2 = slicePolylineLinear(entity, segments, proj.s, totalLength);
  return { result: [part1, part2], splitPoint: checkedPoint(proj.point) };
}

// ---------------------------------------------------------------------------
// 2. BREAK — two-point span removal (including CIRCLE -> CCW ARC)
// ---------------------------------------------------------------------------

export function breakCurveTwoPoints(
  entity: CADEntity,
  p1: Point2D,
  p2: Point2D,
  maxPickDist = PICK_TOL
): BreakTwoPointsResult {
  if (!validPoint(p1) || !validPoint(p2)) {
    throw new Error('Tọa độ chọn phải hữu hạn trong ±1.000.000 mm.');
  }
  if (!Number.isFinite(maxPickDist) || maxPickDist < 0) {
    throw new Error('Dung sai chọn phải là số không âm hữu hạn.');
  }
  assertEditable(entity);

  if (entity.type === 'CIRCLE') {
    validateCircleOrArc(entity);
    const d1 = dist(p1, entity.center);
    const d2 = dist(p2, entity.center);
    if (d1 <= EPS || d2 <= EPS) {
      throw new Error('Điểm cắt trên CIRCLE không được trùng tâm đường tròn.');
    }
    if (
      Math.abs(d1 - entity.radius) > maxPickDist ||
      Math.abs(d2 - entity.radius) > maxPickDist
    ) {
      throw new Error(`Điểm chọn quá xa đường tròn CIRCLE (vượt dung sai ${maxPickDist} mm).`);
    }

    const a1 = normalizeAngle(Math.atan2(p1.y - entity.center.y, p1.x - entity.center.x));
    const a2 = normalizeAngle(Math.atan2(p2.y - entity.center.y, p2.x - entity.center.x));
    const removedSweep = normalizeAngle(a2 - a1);
    const remainSweep = normalizeAngle(a1 - a2);

    if (entity.radius * removedSweep <= EPS || entity.radius * remainSweep <= EPS) {
      throw new Error('Hai điểm cắt trên CIRCLE trùng nhau hoặc làm mất toàn bộ đường tròn.');
    }

    const proj1 = checkedPoint(arcPoint(entity, a1));
    const proj2 = checkedPoint(arcPoint(entity, a2));
    const { type: _circleType, ...rest } = entity;
    const arc: ArcEntity = {
      ...rest,
      type: 'ARC',
      center: { x: entity.center.x, y: entity.center.y },
      radius: entity.radius,
      startAngle: a2,
      endAngle: a1,
    };
    return { result: [arc], p1: proj1, p2: proj2 };
  }

  if (entity.type === 'LINE') {
    const { length, unit } = lineFrame(entity);
    const project = (pt: Point2D) => {
      const s = Math.max(0, Math.min(length, dot(sub(pt, entity.start), unit)));
      const cp = checkedPoint({
        x: entity.start.x + unit.x * s,
        y: entity.start.y + unit.y * s,
      });
      if (dist(pt, cp) > maxPickDist) {
        throw new Error(`Điểm chọn quá xa đối tượng LINE (vượt dung sai ${maxPickDist} mm).`);
      }
      return { s, point: cp };
    };

    const r1 = project(p1);
    const r2 = project(p2);
    const sLo = Math.min(r1.s, r2.s);
    const sHi = Math.max(r1.s, r2.s);
    if (sHi - sLo <= EPS) {
      throw new Error('Hai điểm cắt trùng nhau; dùng BREAKATPOINT để tách tại một điểm.');
    }

    const result: LineEntity[] = [];
    if (sLo > EPS) {
      result.push({
        ...entity,
        start: { x: entity.start.x, y: entity.start.y },
        end: checkedPoint({
          x: entity.start.x + unit.x * sLo,
          y: entity.start.y + unit.y * sLo,
        }),
      });
    }
    if (length - sHi > EPS) {
      result.push({
        ...entity,
        start: checkedPoint({
          x: entity.start.x + unit.x * sHi,
          y: entity.start.y + unit.y * sHi,
        }),
        end: { x: entity.end.x, y: entity.end.y },
      });
    }
    if (result.length === 0) {
      throw new Error(
        'Khoảng cắt bao phủ toàn bộ đối tượng LINE; không thể xóa toàn bộ bằng lệnh BREAK.'
      );
    }
    return { result, p1: r1.point, p2: r2.point };
  }

  if (entity.type === 'ARC') {
    validateCircleOrArc(entity);
    const sweep = arcSweep(entity);
    const totalLen = entity.radius * sweep;
    const startAngle = normalizeAngle(entity.startAngle);
    const r1 = projectPointOnArc(p1, entity);
    const r2 = projectPointOnArc(p2, entity);

    if (r1.distance > maxPickDist || r2.distance > maxPickDist) {
      throw new Error(`Điểm chọn quá xa đối tượng ARC (vượt dung sai ${maxPickDist} mm).`);
    }

    const sLo = Math.min(r1.s, r2.s);
    const sHi = Math.max(r1.s, r2.s);
    if (sHi - sLo <= EPS) {
      throw new Error('Hai điểm cắt trùng nhau; dùng BREAKATPOINT để tách tại một điểm.');
    }

    const result: ArcEntity[] = [];
    if (sLo > EPS) {
      result.push({
        ...entity,
        center: { x: entity.center.x, y: entity.center.y },
        startAngle,
        endAngle: normalizeAngle(startAngle + sLo / entity.radius),
      });
    }
    if (totalLen - sHi > EPS) {
      result.push({
        ...entity,
        center: { x: entity.center.x, y: entity.center.y },
        startAngle: normalizeAngle(startAngle + sHi / entity.radius),
        endAngle: normalizeAngle(entity.endAngle),
      });
    }
    if (result.length === 0) {
      throw new Error(
        'Khoảng cắt bao phủ toàn bộ đối tượng ARC; không thể xóa toàn bộ bằng lệnh BREAK.'
      );
    }
    return { result, p1: r1.point, p2: r2.point };
  }

  // POLYLINE (open or closed)
  const { segments, totalLength } = buildPolylineSegments(entity);
  const r1 = projectPointOnPolyline(p1, segments);
  const r2 = projectPointOnPolyline(p2, segments);
  if (r1.distance > maxPickDist || r2.distance > maxPickDist) {
    throw new Error(`Điểm chọn quá xa đối tượng POLYLINE (vượt dung sai ${maxPickDist} mm).`);
  }

  if (entity.closed) {
    const removedLen =
      r2.s >= r1.s ? r2.s - r1.s : totalLength - r1.s + r2.s;
    const remainLen = totalLength - removedLen;
    if (removedLen <= EPS || remainLen <= EPS) {
      throw new Error('Hai điểm cắt trên POLYLINE kín trùng nhau hoặc xóa toàn bộ biên dạng.');
    }
    const opened = sliceClosedPolylineForward(entity, segments, totalLength, r2.s, r1.s);
    return { result: [opened], p1: checkedPoint(r1.point), p2: checkedPoint(r2.point) };
  }

  const sLo = Math.min(r1.s, r2.s);
  const sHi = Math.max(r1.s, r2.s);
  if (sHi - sLo <= EPS) {
    throw new Error('Hai điểm cắt trùng nhau; dùng BREAKATPOINT để tách tại một điểm.');
  }

  const result: PolylineEntity[] = [];
  if (sLo > EPS) {
    result.push(slicePolylineLinear(entity, segments, 0, sLo));
  }
  if (totalLength - sHi > EPS) {
    result.push(slicePolylineLinear(entity, segments, sHi, totalLength));
  }
  if (result.length === 0) {
    throw new Error(
      'Khoảng cắt bao phủ toàn bộ đối tượng POLYLINE; không thể xóa toàn bộ bằng lệnh BREAK.'
    );
  }
  return { result, p1: checkedPoint(r1.point), p2: checkedPoint(r2.point) };
}

// ---------------------------------------------------------------------------
// 3. LENGTHEN — Delta / Percent / Total / Dynamic on open LINE or ARC
// ---------------------------------------------------------------------------

export function lengthenCurve(
  entity: CADEntity,
  pickNearEnd: Point2D,
  spec: LengthenSpec
): LengthenResult {
  if (!validPoint(pickNearEnd)) {
    throw new Error('Tọa độ chọn đầu mút phải hữu hạn trong ±1.000.000 mm.');
  }
  assertEditable(entity);

  if (entity.type !== 'LINE' && entity.type !== 'ARC') {
    throw new Error('LENGTHEN chỉ hỗ trợ đường mở LINE hoặc ARC.');
  }

  if (entity.type === 'LINE') {
    const { length: oldLength, unit } = lineFrame(entity);
    const dStart = dist(pickNearEnd, entity.start);
    const dEnd = dist(pickNearEnd, entity.end);
    if (Math.abs(dStart - dEnd) <= EPS) {
      throw new Error('Điểm chọn cách đều hai đầu mút; chọn rõ gần đầu cần thay đổi.');
    }
    const modifiedEnd: 'start' | 'end' = dStart < dEnd ? 'start' : 'end';

    let newLength: number;
    if (spec.mode === 'delta') {
      if (spec.value === undefined || !Number.isFinite(spec.value)) {
        throw new Error('Giá trị Delta phải là số hữu hạn.');
      }
      newLength = oldLength + spec.value;
    } else if (spec.mode === 'percent') {
      if (spec.value === undefined || !Number.isFinite(spec.value) || spec.value <= 0) {
        throw new Error('Giá trị Percent phải hữu hạn và lớn hơn 0%.');
      }
      newLength = oldLength * (spec.value / 100);
    } else if (spec.mode === 'total') {
      if (spec.value === undefined || !Number.isFinite(spec.value) || spec.value <= EPS) {
        throw new Error('Giá trị Total phải hữu hạn và lớn hơn 1e-7 mm.');
      }
      newLength = spec.value;
    } else {
      if (!validPoint(spec.targetPoint)) {
        throw new Error('Chế độ Dynamic yêu cầu tọa độ điểm đích hợp lệ.');
      }
      const anchor = modifiedEnd === 'end' ? entity.start : entity.end;
      const dir = modifiedEnd === 'end' ? unit : { x: -unit.x, y: -unit.y };
      newLength = dot(sub(spec.targetPoint, anchor), dir);
    }

    if (!Number.isFinite(newLength) || newLength <= EPS) {
      throw new Error('Chiều dài mới phải lớn hơn 1e-7 mm.');
    }

    const nextLine: LineEntity =
      modifiedEnd === 'end'
        ? {
            ...entity,
            start: { x: entity.start.x, y: entity.start.y },
            end: checkedPoint({
              x: entity.start.x + unit.x * newLength,
              y: entity.start.y + unit.y * newLength,
            }),
          }
        : {
            ...entity,
            start: checkedPoint({
              x: entity.end.x - unit.x * newLength,
              y: entity.end.y - unit.y * newLength,
            }),
            end: { x: entity.end.x, y: entity.end.y },
          };

    return { entity: nextLine, oldLength, newLength, modifiedEnd };
  }

  // ARC
  validateCircleOrArc(entity);
  const oldSweep = arcSweep(entity);
  const oldLength = entity.radius * oldSweep;
  const startAngle = normalizeAngle(entity.startAngle);
  const endAngle = normalizeAngle(entity.endAngle);
  const startPt = arcPoint(entity, startAngle);
  const endPt = arcPoint(entity, endAngle);

  const dStart = dist(pickNearEnd, startPt);
  const dEnd = dist(pickNearEnd, endPt);
  if (Math.abs(dStart - dEnd) <= EPS) {
    throw new Error('Điểm chọn cách đều hai đầu mút cung ARC; chọn rõ đầu cần thay đổi.');
  }
  const modifiedEnd: 'start' | 'end' = dStart < dEnd ? 'start' : 'end';

  let newLength: number;
  if (spec.mode === 'delta') {
    if (spec.value === undefined || !Number.isFinite(spec.value)) {
      throw new Error('Giá trị Delta phải là số hữu hạn.');
    }
    newLength = oldLength + spec.value;
  } else if (spec.mode === 'percent') {
    if (spec.value === undefined || !Number.isFinite(spec.value) || spec.value <= 0) {
      throw new Error('Giá trị Percent phải hữu hạn và lớn hơn 0%.');
    }
    newLength = oldLength * (spec.value / 100);
  } else if (spec.mode === 'total') {
    if (spec.value === undefined || !Number.isFinite(spec.value) || spec.value <= EPS) {
      throw new Error('Giá trị Total phải hữu hạn và lớn hơn 1e-7 mm.');
    }
    newLength = spec.value;
  } else {
    if (!validPoint(spec.targetPoint)) {
      throw new Error('Chế độ Dynamic yêu cầu tọa độ điểm đích hợp lệ.');
    }
    if (dist(spec.targetPoint, entity.center) <= EPS) {
      throw new Error('Điểm đích Dynamic không được trùng tâm ARC.');
    }
    const targetAngle = normalizeAngle(
      Math.atan2(spec.targetPoint.y - entity.center.y, spec.targetPoint.x - entity.center.x)
    );
    const newSweep =
      modifiedEnd === 'end'
        ? normalizeAngle(targetAngle - startAngle)
        : normalizeAngle(endAngle - targetAngle);
    newLength = entity.radius * newSweep;
  }

  if (!Number.isFinite(newLength) || newLength <= EPS) {
    throw new Error('Chiều dài mới của ARC phải lớn hơn 1e-7 mm.');
  }
  if (newLength >= TAU * entity.radius - EPS) {
    throw new Error('Chiều dài mới của ARC không được đạt hoặc vượt quá đường tròn kín (2πr).');
  }

  const newSweep = newLength / entity.radius;
  const nextStart =
    modifiedEnd === 'start' ? normalizeAngle(endAngle - newSweep) : startAngle;
  const nextEnd =
    modifiedEnd === 'end' ? normalizeAngle(startAngle + newSweep) : endAngle;

  const nextArc: ArcEntity = {
    ...entity,
    center: { x: entity.center.x, y: entity.center.y },
    startAngle: nextStart,
    endAngle: nextEnd,
  };
  return { entity: nextArc, oldLength, newLength, modifiedEnd };
}

// ---------------------------------------------------------------------------
// 4. Full-curve 2D intersections & TRIM / EXTEND / OFFSET
// ---------------------------------------------------------------------------

type BoundarySegPrim = {
  kind: 'seg' | 'ray' | 'xline';
  p1: Point2D;
  p2: Point2D;
  unit: Point2D;
  length: number;
};

type BoundaryCircPrim = {
  kind: 'circ';
  center: Point2D;
  radius: number;
  full: boolean;
  startAngle: number;
  sweep: number; // signed (+CCW, -CW); TAU for full circle
  ccw: boolean;
};

type BoundaryPrim = BoundarySegPrim | BoundaryCircPrim;

function angleOnBoundaryCirc(angle: number, c: BoundaryCircPrim, tol = ANG_TOL): boolean {
  if (c.full) return true;
  const absSweep = Math.abs(c.sweep);
  const delta = c.ccw
    ? normalizeAngle(angle - c.startAngle)
    : normalizeAngle(c.startAngle - angle);
  return delta <= absSweep + tol || TAU - delta <= tol;
}

function extractBoundaryPrims(boundaries: readonly CADEntity[], targetId: string): BoundaryPrim[] {
  const prims: BoundaryPrim[] = [];

  for (const e of boundaries) {
    if (e.id === targetId || !e.visible) continue;

    if (e.type === 'LINE') {
      if (!validPoint(e.start) || !validPoint(e.end)) continue;
      const dx = e.end.x - e.start.x;
      const dy = e.end.y - e.start.y;
      const len = Math.hypot(dx, dy);
      if (len > EPS) {
        prims.push({
          kind: 'seg',
          p1: e.start,
          p2: e.end,
          unit: { x: dx / len, y: dy / len },
          length: len,
        });
      }
    } else if (e.type === 'CIRCLE') {
      if (validPoint(e.center) && Number.isFinite(e.radius) && e.radius > EPS) {
        prims.push({
          kind: 'circ',
          center: e.center,
          radius: e.radius,
          full: true,
          startAngle: 0,
          sweep: TAU,
          ccw: true,
        });
      }
    } else if (e.type === 'ARC') {
      if (validPoint(e.center) && Number.isFinite(e.radius) && e.radius > EPS) {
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
        if (!validPoint(p1) || !validPoint(p2)) continue;
        const bulgeArc = bulgeToArc(p1, p2, p1.bulge);
        if (bulgeArc) {
          prims.push({
            kind: 'circ',
            center: bulgeArc.center,
            radius: bulgeArc.radius,
            full: false,
            startAngle: bulgeArc.startAngle,
            sweep: bulgeArc.sweep,
            ccw: bulgeArc.ccw,
          });
        } else {
          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          const len = Math.hypot(dx, dy);
          if (len > EPS) {
            prims.push({
              kind: 'seg',
              p1,
              p2,
              unit: { x: dx / len, y: dy / len },
              length: len,
            });
          }
        }
      }
    } else {
      const anyE = asAnyCadEntity(e);
      if (anyE.type === 'XLINE' || anyE.type === 'RAY') {
        if (!validPoint(anyE.origin)) continue;
        const len = Math.hypot(anyE.direction.x, anyE.direction.y);
        if (len > EPS) {
          const ux = anyE.direction.x / len;
          const uy = anyE.direction.y / len;
          prims.push({
            kind: anyE.type === 'XLINE' ? 'xline' : 'ray',
            p1: anyE.origin,
            p2: { x: anyE.origin.x + ux, y: anyE.origin.y + uy },
            unit: { x: ux, y: uy },
            length: Infinity,
          });
        }
      }
    }
  }

  return prims;
}

/** Intersect infinite line (origin + s*unit) with a BoundaryPrim (finite seg, RAY, XLINE, or arc/circle); returns s values in mm. */
function intersectInfiniteLineWithPrim(
  origin: Point2D,
  unit: Point2D,
  prim: BoundaryPrim
): number[] {
  if (prim.kind !== 'circ') {
    const delta = sub(prim.p1, origin);
    const denom = cross(unit, prim.unit);
    if (Math.abs(denom) <= DET_TOL) return [];
    const s = cross(delta, prim.unit) / denom;
    const onPrim = cross(delta, unit) / denom;
    const inDomain =
      prim.kind === 'xline'
        ? Number.isFinite(onPrim)
        : prim.kind === 'ray'
          ? onPrim >= -EPS
          : onPrim >= -EPS && onPrim <= prim.length + EPS;
    if (Number.isFinite(s) && inDomain) {
      return [s];
    }
    return [];
  }

  // Infinite line vs circular arc/circle
  const fx = origin.x - prim.center.x;
  const fy = origin.y - prim.center.y;
  const sMid = -(fx * unit.x + fy * unit.y);
  const hx = origin.x + sMid * unit.x;
  const hy = origin.y + sMid * unit.y;
  const dPerp = Math.hypot(hx - prim.center.x, hy - prim.center.y);
  if (dPerp > prim.radius + EPS) return [];

  const roots =
    dPerp >= prim.radius - EPS
      ? [sMid]
      : (() => {
          const half = Math.sqrt(Math.max(0, prim.radius * prim.radius - dPerp * dPerp));
          return [sMid - half, sMid + half];
        })();

  const out: number[] = [];
  for (const s of roots) {
    if (!Number.isFinite(s)) continue;
    const px = origin.x + s * unit.x;
    const py = origin.y + s * unit.y;
    const ang = normalizeAngle(Math.atan2(py - prim.center.y, px - prim.center.x));
    if (angleOnBoundaryCirc(ang, prim, ANG_TOL)) {
      out.push(s);
    }
  }
  return out;
}

/** Intersect full circle (center, radius) with a finite BoundaryPrim; returns angles in [0, 2π). */
function intersectFullCircleWithPrim(
  center: Point2D,
  radius: number,
  prim: BoundaryPrim
): number[] {
  if (prim.kind !== 'circ') {
    const fx = prim.p1.x - center.x;
    const fy = prim.p1.y - center.y;
    const sMid = -(fx * prim.unit.x + fy * prim.unit.y);
    const hx = prim.p1.x + sMid * prim.unit.x;
    const hy = prim.p1.y + sMid * prim.unit.y;
    const dPerp = Math.hypot(hx - center.x, hy - center.y);
    if (dPerp > radius + EPS) return [];

    const roots =
      dPerp >= radius - EPS
        ? [sMid]
        : (() => {
            const half = Math.sqrt(Math.max(0, radius * radius - dPerp * dPerp));
            return [sMid - half, sMid + half];
          })();

    const angles: number[] = [];
    for (const s of roots) {
      if (prim.kind === 'seg' && (s < -EPS || s > prim.length + EPS)) continue;
      if (prim.kind === 'ray' && s < -EPS) continue;
      const px = prim.p1.x + s * prim.unit.x;
      const py = prim.p1.y + s * prim.unit.y;
      angles.push(normalizeAngle(Math.atan2(py - center.y, px - center.x)));
    }
    return angles;
  }

  // Circle vs circle/arc
  const dx = prim.center.x - center.x;
  const dy = prim.center.y - center.y;
  const d = Math.hypot(dx, dy);
  if (d <= EPS) return [];
  if (d > radius + prim.radius + EPS || d < Math.abs(radius - prim.radius) - EPS) return [];

  const proj = (radius * radius - prim.radius * prim.radius + d * d) / (2 * d);
  const h2 = radius * radius - proj * proj;
  const ux = dx / d;
  const uy = dy / d;
  const mx = center.x + proj * ux;
  const my = center.y + proj * uy;

  const pts: Point2D[] =
    h2 <= EPS * EPS
      ? [{ x: mx, y: my }]
      : (() => {
          const h = Math.sqrt(h2);
          return [
            { x: mx - h * uy, y: my + h * ux },
            { x: mx + h * uy, y: my - h * ux },
          ];
        })();

  const angles: number[] = [];
  for (const pt of pts) {
    const angPrim = normalizeAngle(Math.atan2(pt.y - prim.center.y, pt.x - prim.center.x));
    if (angleOnBoundaryCirc(angPrim, prim, ANG_TOL)) {
      angles.push(normalizeAngle(Math.atan2(pt.y - center.y, pt.x - center.x)));
    }
  }
  return angles;
}

function dedupeSorted(values: number[], tol = EPS): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    if (out.length === 0 || v - out[out.length - 1] > tol) {
      out.push(v);
    }
  }
  return out;
}

function dedupeCyclic(values: number[], period: number, tol = EPS): number[] {
  const normalized = values.map(v => ((v % period) + period) % period);
  const out = dedupeSorted(normalized, tol);
  if (out.length >= 2 && period - out[out.length - 1] + out[0] <= tol) {
    out.pop();
  }
  return out;
}

function cyclicDistance(a: number, b: number, period: number): number {
  const d = Math.abs(a - b) % period;
  return Math.min(d, period - d);
}

function findCyclicBrackets(
  sortedCuts: readonly number[],
  pickPos: number
): { lo: number; hi: number } {
  const n = sortedCuts.length;
  let hiIdx = sortedCuts.findIndex(c => c > pickPos);
  if (hiIdx === -1) hiIdx = 0;
  const loIdx = (hiIdx - 1 + n) % n;
  return { lo: sortedCuts[loIdx], hi: sortedCuts[hiIdx] };
}

// ---------------------------------------------------------------------------
// Polyline OFFSET solver (straight mitering + concentric bulged arc spans)
// ---------------------------------------------------------------------------

interface OffsetSeg {
  origIndex: number;
  origP1: Point2D;
  origP2: Point2D;
  origDir?: Point2D;
  q1: Point2D;
  q2: Point2D;
  arc: BulgeArc | null; // offset arc (same center/angles/ccw, new radius)
  newRadius: number;
}

function intersectOffsetLines(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D
): Point2D | null {
  const da = sub(a2, a1);
  const db = sub(b2, b1);
  const denom = cross(da, db);
  if (Math.abs(denom) <= DET_TOL) return null;
  const t = cross(sub(b1, a1), db) / denom;
  if (!Number.isFinite(t)) return null;
  return { x: a1.x + t * da.x, y: a1.y + t * da.y };
}

function intersectInfiniteLineCircle(
  p1: Point2D,
  p2: Point2D,
  center: Point2D,
  radius: number
): Point2D[] {
  const d = sub(p2, p1);
  const len = Math.hypot(d.x, d.y);
  if (len <= EPS) return [];
  const u = { x: d.x / len, y: d.y / len };
  const fx = p1.x - center.x;
  const fy = p1.y - center.y;
  const sMid = -(fx * u.x + fy * u.y);
  const hx = p1.x + sMid * u.x;
  const hy = p1.y + sMid * u.y;
  const dPerp = Math.hypot(hx - center.x, hy - center.y);
  if (dPerp > radius + EPS) return [];
  if (dPerp >= radius - EPS) {
    return [{ x: hx, y: hy }];
  }
  const half = Math.sqrt(Math.max(0, radius * radius - dPerp * dPerp));
  return [
    { x: p1.x + (sMid - half) * u.x, y: p1.y + (sMid - half) * u.y },
    { x: p1.x + (sMid + half) * u.x, y: p1.y + (sMid + half) * u.y },
  ];
}

function intersectTwoCircles(
  c1: Point2D,
  r1: number,
  c2: Point2D,
  r2: number
): Point2D[] {
  const dx = c2.x - c1.x;
  const dy = c2.y - c1.y;
  const d = Math.hypot(dx, dy);
  if (d <= EPS || d > r1 + r2 + EPS || d < Math.abs(r1 - r2) - EPS) return [];
  const proj = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h2 = r1 * r1 - proj * proj;
  const ux = dx / d;
  const uy = dy / d;
  const mx = c1.x + proj * ux;
  const my = c1.y + proj * uy;
  if (h2 <= EPS * EPS) return [{ x: mx, y: my }];
  const h = Math.sqrt(h2);
  return [
    { x: mx - h * uy, y: my + h * ux },
    { x: mx + h * uy, y: my - h * ux },
  ];
}

function recomputeOffsetArcBulge(
  center: Point2D,
  ccw: boolean,
  pStart: Point2D,
  pEnd: Point2D
): number {
  const a1 = normalizeAngle(Math.atan2(pStart.y - center.y, pStart.x - center.x));
  const a2 = normalizeAngle(Math.atan2(pEnd.y - center.y, pEnd.x - center.x));
  const absSweep = ccw ? normalizeAngle(a2 - a1) : normalizeAngle(a1 - a2);
  if (absSweep <= ANG_TOL || absSweep >= TAU - ANG_TOL) {
    throw new Error('Offset làm cung trong POLYLINE bị suy biến.');
  }
  return arcToBulge(ccw ? absSweep : -absSweep);
}

function offsetPolyline(
  poly: PolylineEntity,
  pick: Point2D,
  distance: number
): PolylineEntity {
  const { segments } = buildPolylineSegments(poly);
  const activeSegs = segments.filter(s => s.length > EPS);
  if (activeSegs.length === 0) {
    throw new Error('POLYLINE suy biến không thể thực hiện OFFSET.');
  }

  const proj = projectPointOnPolyline(pick, activeSegs);
  if (proj.distance <= AMBIGUITY_TOL) {
    throw new Error('Chưa rõ phía: chọn cách đường nguồn hơn 0.5 mm.');
  }

  // Determine left-normal offset sign (+1 = shift along left normal, -1 = right normal).
  let sign: 1 | -1;
  if (poly.closed) {
    const metrics = bulgedPolygonSignedAreaAndPerimeter(poly.vertices, true);
    if (metrics.area <= EPS) {
      throw new Error('POLYLINE kín có diện tích bằng 0, không thể OFFSET.');
    }
    const inside = pointStrictlyInsideClosedPolyline(pick, activeSegs);
    const isCcw = metrics.signedArea > 0;
    // For CCW contour, left normal points inward; for CW contour, left normal points outward.
    sign = (inside ? 1 : -1) * (isCcw ? 1 : -1) > 0 ? 1 : -1;
  } else {
    const seg = activeSegs.find(s => s.index === proj.segmentIndex) ?? activeSegs[0];
    let tangent: Point2D;
    if (seg.arc) {
      const ang = seg.arc.startAngle + proj.t * seg.arc.sweep;
      tangent = seg.arc.ccw
        ? { x: -Math.sin(ang), y: Math.cos(ang) }
        : { x: Math.sin(ang), y: -Math.cos(ang) };
    } else {
      tangent = {
        x: (seg.p2.x - seg.p1.x) / seg.length,
        y: (seg.p2.y - seg.p1.y) / seg.length,
      };
    }
    const leftNormal = { x: -tangent.y, y: tangent.x };
    const side = dot(sub(pick, proj.point), leftNormal);
    if (Math.abs(side) <= EPS) {
      throw new Error('Chưa rõ phía: chọn cách đường nguồn hơn 0.5 mm.');
    }
    sign = side > 0 ? 1 : -1;
  }

  const offsetLeft = sign * distance;

  // Offset every segment individually.
  const offSegs: OffsetSeg[] = activeSegs.map(seg => {
    if (!seg.arc) {
      const ux = (seg.p2.x - seg.p1.x) / seg.length;
      const uy = (seg.p2.y - seg.p1.y) / seg.length;
      const nx = -uy;
      const ny = ux;
      return {
        origIndex: seg.index,
        origP1: seg.p1,
        origP2: seg.p2,
        origDir: { x: ux, y: uy },
        q1: checkedPoint({ x: seg.p1.x + nx * offsetLeft, y: seg.p1.y + ny * offsetLeft }),
        q2: checkedPoint({ x: seg.p2.x + nx * offsetLeft, y: seg.p2.y + ny * offsetLeft }),
        arc: null,
        newRadius: 0,
      };
    }

    const newRadius = seg.arc.radius + (seg.arc.ccw ? -offsetLeft : offsetLeft);
    if (!Number.isFinite(newRadius) || newRadius <= EPS || newRadius > COORD_LIMIT) {
      throw new Error('Offset làm bán kính cung trong POLYLINE ≤1e-7 hoặc >1.000.000 mm.');
    }
    const q1 = checkedPoint({
      x: seg.arc.center.x + newRadius * Math.cos(seg.arc.startAngle),
      y: seg.arc.center.y + newRadius * Math.sin(seg.arc.startAngle),
    });
    const q2 = checkedPoint({
      x: seg.arc.center.x + newRadius * Math.cos(seg.arc.endAngle),
      y: seg.arc.center.y + newRadius * Math.sin(seg.arc.endAngle),
    });
    return {
      origIndex: seg.index,
      origP1: seg.p1,
      origP2: seg.p2,
      q1,
      q2,
      arc: { ...seg.arc, radius: newRadius },
      newRadius,
    };
  });

  // Join consecutive offset segments with exact mitering (straight-straight) or intersection/corner arc.
  const m = offSegs.length;
  const cornerCount = poly.closed ? m : m - 1;
  const cornerJoins: Array<{
    point: Point2D;
    bridgeEnd?: Point2D;
    bridgeBulge?: number;
  }> = [];

  for (let i = 0; i < cornerCount; i++) {
    const a = offSegs[i];
    const b = offSegs[(i + 1) % m];
    const origCorner = a.origP2;

    if (dist(a.q2, b.q1) <= 1e-5) {
      cornerJoins.push({
        point: checkedPoint({ x: (a.q2.x + b.q1.x) / 2, y: (a.q2.y + b.q1.y) / 2 }),
      });
      continue;
    }

    if (!a.arc && !b.arc) {
      const miter = intersectOffsetLines(a.q1, a.q2, b.q1, b.q2);
      if (miter && validPoint(miter) && dist(miter, origCorner) <= distance * 20 + 1) {
        cornerJoins.push({ point: checkedPoint(miter) });
      } else {
        // Nearly antiparallel hairpin: bridge cleanly with radius-distance corner arc
        const v1 = sub(a.q2, origCorner);
        const v2 = sub(b.q1, origCorner);
        const dTheta = Math.atan2(cross(v1, v2), dot(v1, v2));
        cornerJoins.push({
          point: checkedPoint(a.q2),
          bridgeEnd: checkedPoint(b.q1),
          bridgeBulge: arcToBulge(dTheta),
        });
      }
      continue;
    }

    // At least one adjacent segment is a bulged arc: try exact intersection near corner.
    let candidates: Point2D[] = [];
    if (!a.arc && b.arc) {
      candidates = intersectInfiniteLineCircle(a.q1, a.q2, b.arc.center, b.newRadius);
    } else if (a.arc && !b.arc) {
      candidates = intersectInfiniteLineCircle(b.q1, b.q2, a.arc.center, a.newRadius);
    } else if (a.arc && b.arc) {
      candidates = intersectTwoCircles(a.arc.center, a.newRadius, b.arc.center, b.newRadius);
    }

    const refMid = { x: (a.q2.x + b.q1.x) / 2, y: (a.q2.y + b.q1.y) / 2 };
    const best = candidates
      .filter(pt => validPoint(pt) && dist(pt, origCorner) <= distance * 6 + 1)
      .sort((p, q) => dist(p, refMid) - dist(q, refMid))[0];

    if (best) {
      cornerJoins.push({ point: checkedPoint(best) });
    } else {
      // Non-intersecting outer corner: connect via concentric arc around original corner vertex
      const v1 = sub(a.q2, origCorner);
      const v2 = sub(b.q1, origCorner);
      const dTheta = Math.atan2(cross(v1, v2), dot(v1, v2));
      cornerJoins.push({
        point: checkedPoint(a.q2),
        bridgeEnd: checkedPoint(b.q1),
        bridgeBulge: arcToBulge(dTheta),
      });
    }
  }

  // Assemble resulting vertices and validate no straight segment flipped backwards.
  const resultVerts: PolylineVertex[] = [];

  for (let i = 0; i < m; i++) {
    const seg = offSegs[i];
    const prevCorner = i > 0 ? cornerJoins[i - 1] : poly.closed ? cornerJoins[m - 1] : null;
    const nextCorner = i < cornerCount ? cornerJoins[i] : null;

    const startPt = prevCorner ? (prevCorner.bridgeEnd ?? prevCorner.point) : seg.q1;
    const endPt = nextCorner ? nextCorner.point : seg.q2;

    if (!seg.arc && seg.origDir) {
      const projLen = dot(sub(endPt, startPt), seg.origDir);
      if (projLen <= EPS) {
        throw new Error('Khoảng cách offset quá lớn làm sụp cạnh của POLYLINE.');
      }
    }

    let bulge = 0;
    if (seg.arc) {
      if (dist(startPt, seg.q1) <= 1e-5 && dist(endPt, seg.q2) <= 1e-5) {
        bulge = arcToBulge(seg.arc.sweep);
      } else {
        bulge = recomputeOffsetArcBulge(seg.arc.center, seg.arc.ccw, startPt, endPt);
      }
    }

    resultVerts.push(withOptionalBulge(startPt, bulge));

    if (nextCorner?.bridgeEnd) {
      resultVerts.push(withOptionalBulge(nextCorner.point, nextCorner.bridgeBulge));
    }

    if (!poly.closed && i === m - 1) {
      resultVerts.push(withOptionalBulge(endPt));
    }
  }

  const resultPoly: PolylineEntity = {
    ...poly,
    vertices: resultVerts,
    closed: poly.closed,
  };

  if (poly.closed) {
    const origArea = bulgedPolygonSignedAreaAndPerimeter(poly.vertices, true);
    const nextArea = bulgedPolygonSignedAreaAndPerimeter(resultPoly.vertices, true);
    if (
      nextArea.area <= EPS ||
      Math.sign(nextArea.signedArea) !== Math.sign(origArea.signedArea)
    ) {
      throw new Error('Khoảng cách offset vào trong quá lớn làm sụp biên dạng POLYLINE.');
    }
  }

  return resultPoly;
}

// ---------------------------------------------------------------------------
// 5. calculateExtendedCurveModify — full-curve TRIM / EXTEND / OFFSET
// ---------------------------------------------------------------------------

export function calculateExtendedCurveModify(
  tool: ModifyTool,
  target: CADEntity,
  boundaries: CADEntity[],
  pick: Point2D,
  options?: ExtendedModifyOptions
): ModifyGeometry {
  if (!validPoint(pick)) {
    throw new Error('Tọa độ chọn phải hữu hạn trong ±1.000.000 mm.');
  }
  assertEditable(target);

  const effectiveTool: ModifyTool =
    options?.shiftInvert && (tool === 'trim' || tool === 'extend')
      ? tool === 'trim'
        ? 'extend'
        : 'trim'
      : tool;

  const anyTarget = asAnyCadEntity(target);
  if (anyTarget.type === 'XLINE' || anyTarget.type === 'RAY') {
    if (effectiveTool === 'offset') {
      const distance = options?.distance;
      if (
        distance === undefined ||
        !Number.isFinite(distance) ||
        distance <= EPS ||
        distance > COORD_LIMIT
      ) {
        throw new Error('Khoảng cách phải hữu hạn, >1e-7 và ≤1.000.000 mm.');
      }
      if (pointToInfiniteGuide(pick, anyTarget).distance <= AMBIGUITY_TOL) {
        throw new Error('Chưa rõ phía: chọn cách đường nguồn hơn 0.5 mm.');
      }
      const offsetGuide = createOffsetXLine(anyTarget, distance, pick);
      return { result: [asStoreCadEntity(offsetGuide)] };
    }
    if (effectiveTool !== 'trim') {
      throw new Error(
        `EXTEND không hỗ trợ đường dựng vô hạn ${anyTarget.type}; dùng TRIM để nâng cấp XLINE → RAY → LINE.`
      );
    }
    const anyBoundaries = boundaries
      .filter(b => b.id !== target.id && b.visible)
      .map(asAnyCadEntity);
    const trimmed = trimInfiniteGuide(anyTarget, anyBoundaries, pick, PICK_TOL);
    return {
      result: trimmed.result.map(asStoreCadEntity),
    };
  }

  // ---------------- OFFSET ----------------
  if (effectiveTool === 'offset') {
    const distance = options?.distance;
    if (
      distance === undefined ||
      !Number.isFinite(distance) ||
      distance <= EPS ||
      distance > COORD_LIMIT
    ) {
      throw new Error('Khoảng cách phải hữu hạn, >1e-7 và ≤1.000.000 mm.');
    }

    if (target.type === 'LINE') {
      const { unit } = lineFrame(target);
      const side = cross(unit, sub(pick, target.start));
      if (Math.abs(side) <= AMBIGUITY_TOL) {
        throw new Error('Chưa rõ phía: chọn cách đường nguồn hơn 0.5 mm.');
      }
      const d = side > 0 ? distance : -distance;
      const shift = (p: Point2D) => checkedPoint({ x: p.x - unit.y * d, y: p.y + unit.x * d });
      return {
        result: [{ ...target, start: shift(target.start), end: shift(target.end) }],
      };
    }

    if (target.type === 'CIRCLE') {
      validateCircleOrArc(target);
      const side = dist(pick, target.center) - target.radius;
      if (Math.abs(side) <= AMBIGUITY_TOL) {
        throw new Error('Chưa rõ phía: chọn cách đường tròn hơn 0.5 mm.');
      }
      const radius = target.radius + (side > 0 ? distance : -distance);
      if (radius <= EPS || radius > COORD_LIMIT) {
        throw new Error('Offset làm bán kính ≤1e-7 hoặc >1.000.000 mm.');
      }
      return {
        result: [{ ...target, center: { x: target.center.x, y: target.center.y }, radius }],
      };
    }

    if (target.type === 'ARC') {
      validateCircleOrArc(target);
      const side = dist(pick, target.center) - target.radius;
      if (Math.abs(side) <= AMBIGUITY_TOL) {
        throw new Error('Chưa rõ phía: chọn cách cung tròn hơn 0.5 mm.');
      }
      const radius = target.radius + (side > 0 ? distance : -distance);
      if (radius <= EPS || radius > COORD_LIMIT) {
        throw new Error('Offset làm bán kính ≤1e-7 hoặc >1.000.000 mm.');
      }
      checkedPoint(arcPoint({ center: target.center, radius }, target.startAngle));
      checkedPoint(arcPoint({ center: target.center, radius }, target.endAngle));
      return {
        result: [{ ...target, center: { x: target.center.x, y: target.center.y }, radius }],
      };
    }

    // POLYLINE
    return { result: [offsetPolyline(target, pick, distance)] };
  }

  // ---------------- TRIM & EXTEND ----------------
  const prims = extractBoundaryPrims(boundaries, target.id);

  // Target = LINE
  if (target.type === 'LINE') {
    const { length, unit } = lineFrame(target);
    const delta = sub(pick, target.start);
    const projected = dot(delta, unit);
    if (
      projected < -EPS ||
      projected > length + EPS ||
      Math.abs(cross(unit, delta)) > PICK_TOL
    ) {
      throw new Error('Điểm chọn phải nằm trên đoạn target, dung sai 2 mm.');
    }

    const at = (s: number) =>
      checkedPoint({ x: target.start.x + unit.x * s, y: target.start.y + unit.y * s });
    const rawCuts: number[] = [];
    for (const prim of prims) {
      rawCuts.push(...intersectInfiniteLineWithPrim(target.start, unit, prim));
    }

    if (effectiveTool === 'trim') {
      const inner = dedupeSorted(rawCuts.filter(s => s > EPS && s < length - EPS));
      if (!inner.length) {
        throw new Error('Không có giao điểm bên trong hợp lệ; target được giữ nguyên.');
      }
      if (inner.some(s => Math.abs(s - projected) <= AMBIGUITY_TOL)) {
        throw new Error('Điểm gần giao điểm (≤0.5 mm): chọn lại phần cần bỏ.');
      }
      const lo = Math.max(0, ...inner.filter(s => s < projected));
      const hi = Math.min(length, ...inner.filter(s => s > projected));
      const result: LineEntity[] = [];
      if (lo > EPS) {
        result.push({ ...target, start: { ...target.start }, end: at(lo) });
      }
      if (length - hi > EPS) {
        result.push({ ...target, start: at(hi), end: { ...target.end } });
      }
      return { result, removed: { ...target, start: at(lo), end: at(hi) } };
    }

    // EXTEND on LINE
    if (Math.abs(projected - length / 2) <= AMBIGUITY_TOL) {
      throw new Error('Điểm gần giữa đoạn (≤0.5 mm): chọn rõ đầu cần kéo.');
    }
    const extendEnd = projected > length / 2;
    const forward = rawCuts.filter(s => (extendEnd ? s > length + EPS : s < -EPS));
    if (!forward.length) {
      throw new Error('Không gặp biên hữu hạn theo phía đầu đã chọn.');
    }
    const endpoint = at(extendEnd ? Math.min(...forward) : Math.max(...forward));
    return {
      result: [
        extendEnd
          ? { ...target, start: { ...target.start }, end: endpoint }
          : { ...target, start: endpoint, end: { ...target.end } },
      ],
    };
  }

  // Target = CIRCLE
  if (target.type === 'CIRCLE') {
    validateCircleOrArc(target);
    if (effectiveTool === 'extend') {
      throw new Error('EXTEND không hỗ trợ đường kín CIRCLE.');
    }
    const rDist = dist(pick, target.center);
    if (rDist <= EPS || Math.abs(rDist - target.radius) > PICK_TOL) {
      throw new Error('Điểm chọn phải nằm trên đường tròn target, dung sai 2 mm.');
    }
    const pickAngle = normalizeAngle(
      Math.atan2(pick.y - target.center.y, pick.x - target.center.x)
    );
    const rawAngles: number[] = [];
    for (const prim of prims) {
      rawAngles.push(...intersectFullCircleWithPrim(target.center, target.radius, prim));
    }
    const cuts = dedupeCyclic(rawAngles, TAU, EPS / target.radius);
    if (cuts.length < 2) {
      throw new Error('CIRCLE cần ít nhất 2 giao điểm với biên để cắt TRIM.');
    }
    if (
      cuts.some(a => target.radius * cyclicDistance(a, pickAngle, TAU) <= AMBIGUITY_TOL)
    ) {
      throw new Error('Điểm gần giao điểm (≤0.5 mm): chọn lại phần cần bỏ.');
    }
    const { lo, hi } = findCyclicBrackets(cuts, pickAngle);
    const { type: _circleType, ...rest } = target;
    const kept: ArcEntity = {
      ...rest,
      type: 'ARC',
      center: { x: target.center.x, y: target.center.y },
      radius: target.radius,
      startAngle: hi,
      endAngle: lo,
    };
    const removed: ArcEntity = {
      ...rest,
      type: 'ARC',
      center: { x: target.center.x, y: target.center.y },
      radius: target.radius,
      startAngle: lo,
      endAngle: hi,
    };
    return { result: [kept], removed };
  }

  // Target = ARC
  if (target.type === 'ARC') {
    validateCircleOrArc(target);
    const sweep = arcSweep(target);
    const startAngle = normalizeAngle(target.startAngle);
    const endAngle = normalizeAngle(target.endAngle);
    const totalLen = target.radius * sweep;
    const proj = projectPointOnArc(pick, target);
    if (proj.distance > PICK_TOL) {
      throw new Error('Điểm chọn phải nằm trên cung ARC target, dung sai 2 mm.');
    }

    const rawAngles: number[] = [];
    for (const prim of prims) {
      rawAngles.push(...intersectFullCircleWithPrim(target.center, target.radius, prim));
    }

    if (effectiveTool === 'trim') {
      const innerS = dedupeSorted(
        rawAngles
          .map(a => target.radius * normalizeAngle(a - startAngle))
          .filter(s => s > EPS && s < totalLen - EPS)
      );
      if (!innerS.length) {
        throw new Error('Không có giao điểm bên trong hợp lệ; target được giữ nguyên.');
      }
      if (innerS.some(s => Math.abs(s - proj.s) <= AMBIGUITY_TOL)) {
        throw new Error('Điểm gần giao điểm (≤0.5 mm): chọn lại phần cần bỏ.');
      }
      const lo = Math.max(0, ...innerS.filter(s => s < proj.s));
      const hi = Math.min(totalLen, ...innerS.filter(s => s > proj.s));
      const loAngle = normalizeAngle(startAngle + lo / target.radius);
      const hiAngle = normalizeAngle(startAngle + hi / target.radius);
      const result: ArcEntity[] = [];
      if (lo > EPS) {
        result.push({
          ...target,
          center: { ...target.center },
          startAngle,
          endAngle: loAngle,
        });
      }
      if (totalLen - hi > EPS) {
        result.push({
          ...target,
          center: { ...target.center },
          startAngle: hiAngle,
          endAngle,
        });
      }
      const removed: ArcEntity = {
        ...target,
        center: { ...target.center },
        startAngle: loAngle,
        endAngle: hiAngle,
      };
      return { result, removed };
    }

    // EXTEND on ARC
    if (Math.abs(proj.s - totalLen / 2) <= AMBIGUITY_TOL) {
      throw new Error('Điểm gần giữa cung (≤0.5 mm): chọn rõ đầu cần kéo.');
    }
    const extendEnd = proj.s > totalLen / 2;
    const gapSweep = TAU - sweep;
    const candidates = rawAngles
      .map(a =>
        extendEnd ? normalizeAngle(a - endAngle) : normalizeAngle(startAngle - a)
      )
      .filter(
        dAng =>
          target.radius * dAng > EPS && target.radius * (gapSweep - dAng) > EPS
      );

    if (!candidates.length) {
      throw new Error('Không gặp biên hữu hạn theo phía đầu cung đã chọn.');
    }
    const minDAng = Math.min(...candidates);
    const nextArc: ArcEntity = extendEnd
      ? {
          ...target,
          center: { ...target.center },
          startAngle,
          endAngle: normalizeAngle(endAngle + minDAng),
        }
      : {
          ...target,
          center: { ...target.center },
          startAngle: normalizeAngle(startAngle - minDAng),
          endAngle,
        };
    return { result: [nextArc] };
  }

  // Target = POLYLINE
  const { segments, totalLength } = buildPolylineSegments(target);
  const proj = projectPointOnPolyline(pick, segments);
  if (proj.distance > PICK_TOL) {
    throw new Error('Điểm chọn phải nằm trên POLYLINE target, dung sai 2 mm.');
  }

  if (effectiveTool === 'trim') {
    const rawS: number[] = [];
    for (const seg of segments) {
      if (seg.length <= EPS) continue;
      if (!seg.arc) {
        const unit = {
          x: (seg.p2.x - seg.p1.x) / seg.length,
          y: (seg.p2.y - seg.p1.y) / seg.length,
        };
        for (const prim of prims) {
          for (const localS of intersectInfiniteLineWithPrim(seg.p1, unit, prim)) {
            if (localS >= -EPS && localS <= seg.length + EPS) {
              rawS.push(seg.cumStart + Math.max(0, Math.min(seg.length, localS)));
            }
          }
        }
      } else {
        const absSweep = Math.abs(seg.arc.sweep);
        for (const prim of prims) {
          for (const ang of intersectFullCircleWithPrim(
            seg.arc.center,
            seg.arc.radius,
            prim
          )) {
            if (angleOnBulgeArc(ang, seg.arc, ANG_TOL)) {
              const rawDelta = seg.arc.ccw
                ? normalizeAngle(ang - seg.arc.startAngle)
                : normalizeAngle(seg.arc.startAngle - ang);
              const delta = TAU - rawDelta <= ANG_TOL ? 0 : Math.min(absSweep, rawDelta);
              rawS.push(seg.cumStart + seg.arc.radius * delta);
            }
          }
        }
      }
    }

    if (target.closed) {
      const cuts = dedupeCyclic(rawS, totalLength, EPS);
      if (cuts.length < 2) {
        throw new Error('POLYLINE kín cần ít nhất 2 giao điểm với biên để cắt TRIM.');
      }
      if (cuts.some(s => cyclicDistance(s, proj.s, totalLength) <= AMBIGUITY_TOL)) {
        throw new Error('Điểm gần giao điểm (≤0.5 mm): chọn lại phần cần bỏ.');
      }
      const { lo, hi } = findCyclicBrackets(cuts, proj.s);
      const kept = sliceClosedPolylineForward(target, segments, totalLength, hi, lo);
      const removed = sliceClosedPolylineForward(target, segments, totalLength, lo, hi);
      return { result: [kept], removed };
    }

    const inner = dedupeSorted(rawS.filter(s => s > EPS && s < totalLength - EPS));
    if (!inner.length) {
      throw new Error('Không có giao điểm bên trong hợp lệ; target được giữ nguyên.');
    }
    if (inner.some(s => Math.abs(s - proj.s) <= AMBIGUITY_TOL)) {
      throw new Error('Điểm gần giao điểm (≤0.5 mm): chọn lại phần cần bỏ.');
    }
    const lo = Math.max(0, ...inner.filter(s => s < proj.s));
    const hi = Math.min(totalLength, ...inner.filter(s => s > proj.s));
    const result: PolylineEntity[] = [];
    if (lo > EPS) result.push(slicePolylineLinear(target, segments, 0, lo));
    if (totalLength - hi > EPS) result.push(slicePolylineLinear(target, segments, hi, totalLength));
    const removed = slicePolylineLinear(target, segments, lo, hi);
    return { result, removed };
  }

  // EXTEND on open POLYLINE
  if (target.closed) {
    throw new Error('EXTEND không hỗ trợ POLYLINE kín.');
  }
  if (Math.abs(proj.s - totalLength / 2) <= AMBIGUITY_TOL) {
    throw new Error('Điểm gần giữa đoạn (≤0.5 mm): chọn rõ đầu cần kéo.');
  }
  const extendEnd = proj.s > totalLength / 2;
  const activeSegs = segments.filter(s => s.length > EPS);
  const termSeg = extendEnd ? activeSegs[activeSegs.length - 1] : activeSegs[0];
  const nextVerts = target.vertices.map(v => ({
    x: v.x,
    y: v.y,
    ...(v.bulge !== undefined ? { bulge: v.bulge } : {}),
  }));

  if (!termSeg.arc) {
    const unit = {
      x: (termSeg.p2.x - termSeg.p1.x) / termSeg.length,
      y: (termSeg.p2.y - termSeg.p1.y) / termSeg.length,
    };
    const hits: number[] = [];
    for (const prim of prims) {
      hits.push(...intersectInfiniteLineWithPrim(termSeg.p1, unit, prim));
    }
    const forward = hits.filter(s => (extendEnd ? s > termSeg.length + EPS : s < -EPS));
    if (!forward.length) {
      throw new Error('Không gặp biên hữu hạn theo phía đầu đã chọn.');
    }
    const bestS = extendEnd ? Math.min(...forward) : Math.max(...forward);
    const newPt = checkedPoint({
      x: termSeg.p1.x + unit.x * bestS,
      y: termSeg.p1.y + unit.y * bestS,
    });
    if (extendEnd) {
      nextVerts[nextVerts.length - 1] = withOptionalBulge(newPt);
    } else {
      nextVerts[0] = withOptionalBulge(newPt, nextVerts[0].bulge);
    }
    return { result: [{ ...target, vertices: nextVerts }] };
  }

  // Extend bulged terminal segment along its underlying circle
  const arc = termSeg.arc;
  const absSweep = Math.abs(arc.sweep);
  const gapSweep = TAU - absSweep;
  const rawAngles: number[] = [];
  for (const prim of prims) {
    rawAngles.push(...intersectFullCircleWithPrim(arc.center, arc.radius, prim));
  }
  const candidates = rawAngles
    .map(a => {
      if (extendEnd) {
        return arc.ccw
          ? normalizeAngle(a - arc.endAngle)
          : normalizeAngle(arc.endAngle - a);
      }
      return arc.ccw
        ? normalizeAngle(arc.startAngle - a)
        : normalizeAngle(a - arc.startAngle);
    })
    .filter(dAng => arc.radius * dAng > EPS && arc.radius * (gapSweep - dAng) > EPS);

  if (!candidates.length) {
    throw new Error('Không gặp biên hữu hạn theo phía đầu cung đã chọn.');
  }
  const minDAng = Math.min(...candidates);
  const newSignedSweep = arc.ccw ? absSweep + minDAng : -(absSweep + minDAng);
  const newBulge = arcToBulge(newSignedSweep);

  if (extendEnd) {
    const newEndAngle = arc.ccw
      ? normalizeAngle(arc.endAngle + minDAng)
      : normalizeAngle(arc.endAngle - minDAng);
    const newPt = checkedPoint({
      x: arc.center.x + arc.radius * Math.cos(newEndAngle),
      y: arc.center.y + arc.radius * Math.sin(newEndAngle),
    });
    nextVerts[termSeg.index] = withOptionalBulge(nextVerts[termSeg.index], newBulge);
    nextVerts[nextVerts.length - 1] = withOptionalBulge(newPt);
  } else {
    const newStartAngle = arc.ccw
      ? normalizeAngle(arc.startAngle - minDAng)
      : normalizeAngle(arc.startAngle + minDAng);
    const newPt = checkedPoint({
      x: arc.center.x + arc.radius * Math.cos(newStartAngle),
      y: arc.center.y + arc.radius * Math.sin(newStartAngle),
    });
    nextVerts[0] = withOptionalBulge(newPt, newBulge);
  }

  return { result: [{ ...target, vertices: nextVerts }] };
}
