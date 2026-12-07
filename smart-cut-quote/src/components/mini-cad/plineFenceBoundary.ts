/**
 * Polyline Multi-Functional Grips, TRIM/EXTEND Fence & Planar BOUNDARY Engine (Clean-Room TypeScript)
 *
 * Contracts (`CAD-WORKFLOW-COMPLETION-B01`):
 * - #31 F-PLINE-VERTEX-FENCE:
 *   - Multi-functional `POLYLINE` vertex & segment-midpoint editing:
 *     `extractPolylineGrips`, `stretchPolylineVertex`, `addPolylineVertexAfter`,
 *     `removePolylineVertex`, `stretchPolylineSegment`,
 *     `convertPolylineSegmentToArc`, `convertPolylineSegmentToLine`.
 *   - `TRIM` / `EXTEND` `Fence (F)` (`applyFenceModify`): multi-segment polyline fence
 *     batch cutting/extending across all intersected curves (preserving `XLINE -> RAY -> LINE`
 *     trim promotion) in a single pure batch.
 * - #32 F-BOUNDARY-CONTOUR (`BOUNDARY` / `BO` / `BPOLY`):
 *   - `extractBoundaryContours`: planarizes intersecting `LINE`, `ARC`, `CIRCLE`, `ELLIPSE`,
 *     and `POLYLINE` curves, traces the minimal enclosing closed planar face containing
 *     `seedPoint` plus optional enclosed depth-1 island hole loops, emitting clean closed
 *     `[CUT]` `POLYLINE` entities preserving exact arc `bulge` without mutating source guides.
 *   - Reports open/unbounded regions cleanly with `gapPoints` highlighting open endpoints.
 *
 * Explicit tolerances:
 * - PLINE_FENCE_EPS = 1e-7 mm
 * - PLINE_FENCE_COORD_LIMIT = 1e6 mm (±1,000,000 mm)
 * - PLINE_FENCE_ANG_TOL = 1e-9 rad
 */

import type {
  BoundingBox,
  CADEntity,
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
  bulgeMidpoint,
  bulgeToArc,
  bulgedPolygonSignedAreaAndPerimeter,
  normalizeAngle,
  pointToBulgedSegment,
  sampleBulgedPolyline,
  type BulgeArc,
} from './bulgeGeometry';
import { arcSweep } from './curveGeometry';
import { calculateExtendedCurveModify } from './breakLengthenCurves';
import { asAnyCadEntity, asStoreCadEntity, type AnyCadEntity } from './cadEntities';
import { intersectInfiniteGuideWithEntity } from './xlineRayGeometry';
import { isFullEllipse, sampleEllipsePoints, sampleSplinePoints } from './ellipseSplineGeometry';

export const PLINE_FENCE_EPS = GEOM_EPS; // 1e-7 mm
export const PLINE_FENCE_COORD_LIMIT = 1e6; // ±1,000,000 mm
export const PLINE_FENCE_ANG_TOL = ANG_TOL; // 1e-9 rad

const EPS = PLINE_FENCE_EPS;
const COORD_LIMIT = PLINE_FENCE_COORD_LIMIT;
const TAU = 2 * Math.PI;
const DET_TOL = 1e-11;
const WELD_TOL = 1e-4; // mm vertex weld tolerance for planar arrangement
const SPLIT_TOL = 1e-5; // mm geometric split tolerance

// ============================================================================
// Common Point & Validation Helpers
// ============================================================================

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
  return Math.abs(v) < 1e-14 ? 0 : v;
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

function sub(a: Point2D, b: Point2D): Point2D {
  return { x: a.x - b.x, y: a.y - b.y };
}

function cloneVertex(v: PolylineVertex): PolylineVertex {
  if (v.bulge !== undefined && Number.isFinite(v.bulge)) {
    return { x: v.x, y: v.y, bulge: v.bulge };
  }
  return { x: v.x, y: v.y };
}

function validatePolylineEntity(poly: PolylineEntity): void {
  if (!poly || poly.type !== 'POLYLINE' || !Array.isArray(poly.vertices)) {
    throw new Error('Đối tượng không phải POLYLINE hợp lệ.');
  }
  if (poly.vertices.length < 2) {
    throw new Error('POLYLINE cần tối thiểu 2 đỉnh hợp lệ.');
  }
  for (const v of poly.vertices) {
    if (!isValidPoint(v)) {
      throw new Error('POLYLINE chứa tọa độ đỉnh không hợp lệ hoặc vượt ±1.000.000 mm.');
    }
  }
}

function validatePolylineNonDegenerate(vertices: readonly PolylineVertex[], closed: boolean): void {
  const n = vertices.length;
  if (n < 2) {
    throw new Error('POLYLINE cần tối thiểu 2 đỉnh.');
  }
  const segCount = closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % n];
    if (!isValidPoint(a) || !isValidPoint(b)) {
      throw new Error('Tọa độ đỉnh POLYLINE vượt giới hạn ±1.000.000 mm.');
    }
    if (dist(a, b) <= EPS) {
      throw new Error('Các đỉnh liền kề của POLYLINE không được trùng nhau (≤ 1e-7 mm).');
    }
  }
}

/**
 * Exact DXF bulge `b = tan(Δθ / 4)` for a circular arc from `p1` to `p2` passing through `throughPt`.
 * By the inscribed angle theorem, `Δθ / 2 = atan2(cross(throughPt - p1, p2 - throughPt), dot(throughPt - p1, p2 - throughPt))`,
 * so `b = tan(φ / 2)` holds identically for minor arcs, semicircles, and major arcs (CCW & CW).
 */
function solveBulgeThroughPoint(p1: Point2D, p2: Point2D, throughPt: Point2D): number {
  if (dist(p1, p2) <= EPS) {
    throw new Error('Đoạn POLYLINE suy biến (chiều dài ≤ 1e-7 mm).');
  }
  if (dist(p1, throughPt) <= EPS || dist(throughPt, p2) <= EPS) {
    throw new Error('Điểm tạo cung không được trùng đầu mút đoạn POLYLINE.');
  }
  const u = sub(throughPt, p1);
  const w = sub(p2, throughPt);
  const phi = Math.atan2(cross(u, w), dot(u, w));
  if (Math.abs(Math.abs(phi) - Math.PI) <= 1e-6) {
    throw new Error('Điểm tạo cung nằm thẳng hàng bên ngoài dây cung; không tạo được cung tròn hữu hạn.');
  }
  if (Math.abs(phi) <= 1e-8) {
    return 0;
  }
  const bulge = Math.tan(phi / 2);
  if (!Number.isFinite(bulge) || Math.abs(bulge) > 1e5) {
    throw new Error('Độ cong cung tròn vượt quá giới hạn số học cho phép.');
  }
  const arc = bulgeToArc(p1, p2, bulge);
  if (!arc || !isValidPoint(arc.center) || arc.radius > COORD_LIMIT) {
    throw new Error('Cung tròn tạo thành vượt quá giới hạn tọa độ/bán kính ±1.000.000 mm.');
  }
  return cleanZero(bulge);
}

// ============================================================================
// #31A — Multi-Functional POLYLINE Vertex & Segment-Midpoint Editing
// ============================================================================

export type PolylineGripAction =
  | 'stretch-vertex'
  | 'add-vertex'
  | 'remove-vertex'
  | 'stretch-segment'
  | 'convert-to-arc'
  | 'convert-to-line';

export interface PolylineGripInfo {
  id: string;
  entityId: string;
  kind: 'vertex' | 'seg-mid';
  index: number;
  point: Point2D;
  isArc?: boolean;
  bulge?: number;
  actions: readonly PolylineGripAction[];
}

/**
 * Extracts all vertex grips and segment-midpoint grips (at exact arc midpoint when `|bulge| > 1e-9`,
 * else chord midpoint) with their available multi-functional grip actions.
 */
export function extractPolylineGrips(poly: PolylineEntity): PolylineGripInfo[] {
  validatePolylineEntity(poly);
  const verts = poly.vertices;
  const n = verts.length;
  const grips: PolylineGripInfo[] = [];

  for (let i = 0; i < n; i++) {
    grips.push({
      id: `${poly.id}:vertex:${i}`,
      entityId: poly.id,
      kind: 'vertex',
      index: i,
      point: { x: verts[i].x, y: verts[i].y },
      actions: ['stretch-vertex', 'add-vertex', 'remove-vertex'],
    });
  }

  const segCount = poly.closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const p1 = verts[i];
    const p2 = verts[(i + 1) % n];
    const bulge = p1.bulge !== undefined && Number.isFinite(p1.bulge) ? p1.bulge : 0;
    const isArc = Math.abs(bulge) > BULGE_EPS && bulgeToArc(p1, p2, bulge) !== null;
    grips.push({
      id: `${poly.id}:seg-mid:${i}`,
      entityId: poly.id,
      kind: 'seg-mid',
      index: i,
      point: bulgeMidpoint(p1, p2, bulge),
      isArc,
      bulge: isArc ? bulge : 0,
      actions: isArc
        ? ['stretch-segment', 'convert-to-line', 'convert-to-arc']
        : ['stretch-segment', 'convert-to-arc'],
    });
  }

  return grips;
}

/**
 * Moves vertex `vertexIndex` of a `POLYLINE` to `newPoint` immutably.
 */
export function stretchPolylineVertex(
  poly: PolylineEntity,
  vertexIndex: number,
  newPoint: Point2D
): PolylineEntity {
  validatePolylineEntity(poly);
  const pt = assertPoint(newPoint, 'Tọa độ đỉnh mới');
  const n = poly.vertices.length;
  if (!Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex >= n) {
    throw new Error(`Chỉ số đỉnh POLYLINE không hợp lệ: ${vertexIndex}.`);
  }

  const nextVertices = poly.vertices.map((v, i) =>
    i === vertexIndex ? { ...cloneVertex(v), x: cleanZero(pt.x), y: cleanZero(pt.y) } : cloneVertex(v)
  );
  validatePolylineNonDegenerate(nextVertices, poly.closed);
  return { ...poly, vertices: nextVertices };
}

/**
 * Inserts a new vertex after `segmentIndex` (splitting segment `segmentIndex -> next` or appending
 * after the last vertex when `segmentIndex === n - 1` on an open polyline).
 * If the split segment was bulged:
 * - When `newPoint` lies on the original arc, splits the arc cleanly into two exact sub-arcs.
 * - Otherwise resets the two new sub-segments to straight lines while preserving all neighbor bulges.
 */
export function addPolylineVertexAfter(
  poly: PolylineEntity,
  segmentIndex: number,
  newPoint: Point2D
): PolylineEntity {
  validatePolylineEntity(poly);
  const pt = assertPoint(newPoint, 'Tọa độ đỉnh thêm mới');
  const verts = poly.vertices;
  const n = verts.length;

  if (!Number.isInteger(segmentIndex) || segmentIndex < 0 || segmentIndex >= n) {
    throw new Error(`Chỉ số đoạn/đỉnh để thêm đỉnh không hợp lệ: ${segmentIndex}.`);
  }

  // Open polyline append after last vertex
  if (!poly.closed && segmentIndex === n - 1) {
    if (dist(verts[n - 1], pt) <= EPS) {
      throw new Error('Đỉnh thêm mới trùng với đỉnh cuối của POLYLINE.');
    }
    const nextVertices = verts.map(cloneVertex);
    nextVertices.push({ x: cleanZero(pt.x), y: cleanZero(pt.y), bulge: 0 });
    validatePolylineNonDegenerate(nextVertices, false);
    return { ...poly, vertices: nextVertices };
  }

  const p1 = verts[segmentIndex];
  const p2 = verts[(segmentIndex + 1) % n];
  if (dist(p1, pt) <= EPS || dist(pt, p2) <= EPS) {
    throw new Error('Đỉnh thêm mới không được trùng với hai đầu mút đoạn hiện tại (≤ 1e-7 mm).');
  }

  const origBulge = p1.bulge !== undefined && Number.isFinite(p1.bulge) ? p1.bulge : 0;
  const origArc = bulgeToArc(p1, p2, origBulge);

  let firstBulge = 0;
  let secondBulge = 0;

  if (origArc) {
    const rDist = dist(pt, origArc.center);
    const ptAngle = normalizeAngle(Math.atan2(pt.y - origArc.center.y, pt.x - origArc.center.x));
    const onArc =
      Math.abs(rDist - origArc.radius) <= 1e-3 && angleOnBulgeArc(ptAngle, origArc, 1e-5);
    if (onArc) {
      const d1 = origArc.ccw
        ? normalizeAngle(ptAngle - origArc.startAngle)
        : normalizeAngle(origArc.startAngle - ptAngle);
      const absSweep = Math.abs(origArc.sweep);
      const d2 = absSweep - d1;
      if (d1 > ANG_TOL && d2 > ANG_TOL) {
        firstBulge = cleanZero(arcToBulge(origArc.ccw ? d1 : -d1));
        secondBulge = cleanZero(arcToBulge(origArc.ccw ? d2 : -d2));
      }
    }
  }

  const nextVertices = verts.map(cloneVertex);
  nextVertices[segmentIndex] = {
    x: p1.x,
    y: p1.y,
    bulge: firstBulge,
  };
  nextVertices.splice(segmentIndex + 1, 0, {
    x: cleanZero(pt.x),
    y: cleanZero(pt.y),
    bulge: secondBulge,
  });

  validatePolylineNonDegenerate(nextVertices, poly.closed);
  return { ...poly, vertices: nextVertices };
}

/**
 * Removes vertex `vertexIndex` from a `POLYLINE`.
 * Enforces `>= 2` remaining vertices for open polylines and `>= 3` for closed polylines.
 */
export function removePolylineVertex(poly: PolylineEntity, vertexIndex: number): PolylineEntity {
  validatePolylineEntity(poly);
  const verts = poly.vertices;
  const n = verts.length;

  if (!Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex >= n) {
    throw new Error(`Chỉ số đỉnh cần xóa không hợp lệ: ${vertexIndex}.`);
  }

  const minRequired = poly.closed ? 3 : 2;
  if (n - 1 < minRequired) {
    throw new Error(
      poly.closed
        ? 'Không thể xóa đỉnh: POLYLINE kín phải giữ lại tối thiểu 3 đỉnh.'
        : 'Không thể xóa đỉnh: POLYLINE mở phải giữ lại tối thiểu 2 đỉnh.'
    );
  }

  const nextVertices = verts
    .filter((_, i) => i !== vertexIndex)
    .map(cloneVertex);

  // Clean bulge on the preceding segment whose endpoint changed so no distorted arc bridges the removed corner.
  if (poly.closed) {
    const prevIdx = (vertexIndex - 1 + nextVertices.length) % nextVertices.length;
    if (nextVertices[prevIdx].bulge !== undefined && Math.abs(nextVertices[prevIdx].bulge!) > BULGE_EPS) {
      nextVertices[prevIdx] = { x: nextVertices[prevIdx].x, y: nextVertices[prevIdx].y, bulge: 0 };
    }
  } else if (vertexIndex > 0) {
    const prevIdx = vertexIndex - 1;
    if (nextVertices[prevIdx].bulge !== undefined && Math.abs(nextVertices[prevIdx].bulge!) > BULGE_EPS) {
      nextVertices[prevIdx] = { x: nextVertices[prevIdx].x, y: nextVertices[prevIdx].y, bulge: 0 };
    }
  }

  validatePolylineNonDegenerate(nextVertices, poly.closed);
  return { ...poly, vertices: nextVertices };
}

/**
 * Stretches a polyline segment via its midpoint grip:
 * - Straight segment (`|bulge| <= 1e-9`): translates both endpoints parallel by `targetMidpoint - oldMidpoint`.
 * - Bulged arc segment (`|bulge| > 1e-9`): recalculates `bulge` so the arc passes through `targetMidpoint`.
 */
export function stretchPolylineSegment(
  poly: PolylineEntity,
  segmentIndex: number,
  targetMidpoint: Point2D
): PolylineEntity {
  validatePolylineEntity(poly);
  const target = assertPoint(targetMidpoint, 'Tọa độ trung điểm đoạn đích');
  const verts = poly.vertices;
  const n = verts.length;
  const segCount = poly.closed ? n : n - 1;

  if (!Number.isInteger(segmentIndex) || segmentIndex < 0 || segmentIndex >= segCount) {
    throw new Error(`Chỉ số đoạn POLYLINE không hợp lệ: ${segmentIndex}.`);
  }

  const nextIdx = (segmentIndex + 1) % n;
  const p1 = verts[segmentIndex];
  const p2 = verts[nextIdx];
  const origBulge = p1.bulge !== undefined && Number.isFinite(p1.bulge) ? p1.bulge : 0;
  const isArc = Math.abs(origBulge) > BULGE_EPS && bulgeToArc(p1, p2, origBulge) !== null;

  if (isArc) {
    const newBulge = solveBulgeThroughPoint(p1, p2, target);
    const nextVertices = verts.map(cloneVertex);
    nextVertices[segmentIndex] = { x: p1.x, y: p1.y, bulge: newBulge };
    validatePolylineNonDegenerate(nextVertices, poly.closed);
    return { ...poly, vertices: nextVertices };
  }

  const oldMid = bulgeMidpoint(p1, p2, 0);
  const dx = target.x - oldMid.x;
  const dy = target.y - oldMid.y;

  const nextVertices = verts.map((v, i) => {
    if (i === segmentIndex || i === nextIdx) {
      return {
        ...cloneVertex(v),
        x: cleanZero(v.x + dx),
        y: cleanZero(v.y + dy),
      };
    }
    return cloneVertex(v);
  });

  validatePolylineNonDegenerate(nextVertices, poly.closed);
  return { ...poly, vertices: nextVertices };
}

/**
 * Converts segment `segmentIndex` of a `POLYLINE` into a bulged circular arc passing through
 * a picked apex/sagitta point (or using an explicit non-zero DXF `bulge = tan(Δθ / 4)`).
 */
export function convertPolylineSegmentToArc(
  poly: PolylineEntity,
  segmentIndex: number,
  throughPointOrBulge: Point2D | number
): PolylineEntity {
  validatePolylineEntity(poly);
  const verts = poly.vertices;
  const n = verts.length;
  const segCount = poly.closed ? n : n - 1;

  if (!Number.isInteger(segmentIndex) || segmentIndex < 0 || segmentIndex >= segCount) {
    throw new Error(`Chỉ số đoạn POLYLINE không hợp lệ: ${segmentIndex}.`);
  }

  const p1 = verts[segmentIndex];
  const p2 = verts[(segmentIndex + 1) % n];
  let bulge: number;

  if (typeof throughPointOrBulge === 'number') {
    if (!Number.isFinite(throughPointOrBulge) || Math.abs(throughPointOrBulge) <= BULGE_EPS) {
      throw new Error('Hệ số bulge để chuyển đoạn thành cung phải hữu hạn và khác 0.');
    }
    const arc = bulgeToArc(p1, p2, throughPointOrBulge);
    if (!arc || !isValidPoint(arc.center) || arc.radius > COORD_LIMIT) {
      throw new Error('Hệ số bulge tạo cung tròn suy biến hoặc vượt ±1.000.000 mm.');
    }
    bulge = cleanZero(throughPointOrBulge);
  } else {
    const pt = assertPoint(throughPointOrBulge, 'Điểm đỉnh cung (Convert to Arc)');
    bulge = solveBulgeThroughPoint(p1, p2, pt);
    if (Math.abs(bulge) <= BULGE_EPS) {
      throw new Error('Điểm chọn thẳng hàng với hai đầu đoạn; chọn điểm lệch dây cung để tạo cung tròn.');
    }
  }

  const nextVertices = verts.map(cloneVertex);
  nextVertices[segmentIndex] = { x: p1.x, y: p1.y, bulge };
  validatePolylineNonDegenerate(nextVertices, poly.closed);
  return { ...poly, vertices: nextVertices };
}

/**
 * Converts a bulged arc segment of a `POLYLINE` back into a straight line segment (`bulge = 0`).
 */
export function convertPolylineSegmentToLine(
  poly: PolylineEntity,
  segmentIndex: number
): PolylineEntity {
  validatePolylineEntity(poly);
  const verts = poly.vertices;
  const n = verts.length;
  const segCount = poly.closed ? n : n - 1;

  if (!Number.isInteger(segmentIndex) || segmentIndex < 0 || segmentIndex >= segCount) {
    throw new Error(`Chỉ số đoạn POLYLINE không hợp lệ: ${segmentIndex}.`);
  }

  const nextVertices = verts.map(cloneVertex);
  nextVertices[segmentIndex] = {
    x: verts[segmentIndex].x,
    y: verts[segmentIndex].y,
    bulge: 0,
  };
  validatePolylineNonDegenerate(nextVertices, poly.closed);
  return { ...poly, vertices: nextVertices };
}

// ============================================================================
// #31B — TRIM / EXTEND Fence (F) Batch Engine
// ============================================================================

export type FenceModifyMode = 'trim' | 'extend';

export interface FenceModifyOptions {
  /** Optional explicit boundary entity IDs (when omitted/empty, Quick Mode uses all visible curves). */
  boundaryIds?: readonly string[];
  /** Custom editable predicate (defaults to `e.visible && !e.locked`). */
  isEditable?: (entity: AnyCadEntity) => boolean;
  /** Custom visible boundary predicate (defaults to `e.visible`). */
  isVisibleBoundary?: (entity: AnyCadEntity) => boolean;
}

export interface FenceModifyResult {
  nextEntities: AnyCadEntity[];
  modifiedIds: string[];
  count: number;
}

const FENCE_TRIMMABLE_TYPES = new Set<string>(['LINE', 'CIRCLE', 'ARC', 'POLYLINE', 'XLINE', 'RAY']);

function intersectSegmentWithSegment(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D
): { point: Point2D; tA: number; tB: number } | null {
  const da = sub(a2, a1);
  const db = sub(b2, b1);
  const denom = cross(da, db);
  if (Math.abs(denom) <= DET_TOL) return null;
  const diff = sub(b1, a1);
  const tA = cross(diff, db) / denom;
  const tB = cross(diff, da) / denom;
  const lenA = Math.hypot(da.x, da.y);
  const lenB = Math.hypot(db.x, db.y);
  if (lenA <= EPS || lenB <= EPS) return null;
  const tolA = EPS / lenA;
  const tolB = EPS / lenB;
  if (tA >= -tolA && tA <= 1 + tolA && tB >= -tolB && tB <= 1 + tolB) {
    const ctA = Math.max(0, Math.min(1, tA));
    return {
      point: { x: a1.x + ctA * da.x, y: a1.y + ctA * da.y },
      tA: ctA,
      tB: Math.max(0, Math.min(1, tB)),
    };
  }
  return null;
}

function intersectSegmentWithCircle(
  a1: Point2D,
  a2: Point2D,
  center: Point2D,
  radius: number
): Array<{ point: Point2D; tA: number; angle: number }> {
  const d = sub(a2, a1);
  const len = Math.hypot(d.x, d.y);
  if (len <= EPS || radius <= EPS) return [];
  const ux = d.x / len;
  const uy = d.y / len;
  const fx = a1.x - center.x;
  const fy = a1.y - center.y;
  const sMid = -(fx * ux + fy * uy);
  const hx = a1.x + sMid * ux;
  const hy = a1.y + sMid * uy;
  const dPerp = Math.hypot(hx - center.x, hy - center.y);
  if (dPerp > radius + EPS) return [];

  const sVals =
    dPerp >= radius - EPS
      ? [sMid]
      : (() => {
          const half = Math.sqrt(Math.max(0, radius * radius - dPerp * dPerp));
          return [sMid - half, sMid + half];
        })();

  const hits: Array<{ point: Point2D; tA: number; angle: number }> = [];
  for (const s of sVals) {
    if (s < -EPS || s > len + EPS) continue;
    const cs = Math.max(0, Math.min(len, s));
    const pt = { x: a1.x + cs * ux, y: a1.y + cs * uy };
    const angle = normalizeAngle(Math.atan2(pt.y - center.y, pt.x - center.x));
    hits.push({ point: pt, tA: cs / len, angle });
  }
  return hits;
}

function intersectFenceSegmentWithEntity(
  fStart: Point2D,
  fEnd: Point2D,
  entity: AnyCadEntity
): Array<{ point: Point2D; tFence: number }> {
  const hits: Array<{ point: Point2D; tFence: number }> = [];
  const addHit = (point: Point2D, tFence: number) => {
    if (!isValidPoint(point)) return;
    if (hits.every((h) => dist(h.point, point) > 1e-5)) {
      hits.push({ point, tFence });
    }
  };

  if (entity.type === 'LINE') {
    const hit = intersectSegmentWithSegment(fStart, fEnd, entity.start, entity.end);
    if (hit) addHit(hit.point, hit.tA);
  } else if (entity.type === 'CIRCLE') {
    for (const h of intersectSegmentWithCircle(fStart, fEnd, entity.center, entity.radius)) {
      addHit(h.point, h.tA);
    }
  } else if (entity.type === 'ARC') {
    const angTol = Math.max(ANG_TOL, EPS / Math.max(entity.radius, 1));
    const sweep = arcSweep(entity);
    for (const h of intersectSegmentWithCircle(fStart, fEnd, entity.center, entity.radius)) {
      const delta = normalizeAngle(h.angle - entity.startAngle);
      if (delta <= sweep + angTol || TAU - delta <= angTol) {
        addHit(h.point, h.tA);
      }
    }
  } else if (entity.type === 'POLYLINE') {
    const verts = entity.vertices;
    const n = verts.length;
    if (n >= 2) {
      const segCount = entity.closed ? n : n - 1;
      for (let i = 0; i < segCount; i++) {
        const p1 = verts[i];
        const p2 = verts[(i + 1) % n];
        const arc = bulgeToArc(p1, p2, p1.bulge);
        if (!arc) {
          const hit = intersectSegmentWithSegment(fStart, fEnd, p1, p2);
          if (hit) addHit(hit.point, hit.tA);
        } else {
          const angTol = Math.max(ANG_TOL, EPS / Math.max(arc.radius, 1));
          for (const h of intersectSegmentWithCircle(fStart, fEnd, arc.center, arc.radius)) {
            if (angleOnBulgeArc(h.angle, arc, angTol)) {
              addHit(h.point, h.tA);
            }
          }
        }
      }
    }
  } else if (entity.type === 'XLINE' || entity.type === 'RAY') {
    const fenceLine: LineEntity = {
      id: '__fence_probe__',
      type: 'LINE',
      start: fStart,
      end: fEnd,
      layer: '0',
      color: '#ffffff',
      visible: true,
      locked: false,
    };
    const fLen = dist(fStart, fEnd);
    if (fLen > EPS) {
      const ux = (fEnd.x - fStart.x) / fLen;
      const uy = (fEnd.y - fStart.y) / fLen;
      for (const pt of intersectInfiniteGuideWithEntity(entity, fenceLine)) {
        const t = dot(sub(pt, fStart), { x: ux, y: uy }) / fLen;
        addHit(pt, Math.max(0, Math.min(1, t)));
      }
    }
  }

  hits.sort((a, b) => a.tFence - b.tFence);
  return hits;
}

/**
 * Applies `TRIM` or `EXTEND` across every unlocked visible trimmable curve intersected by a
 * multi-point polyline fence `fencePoints` (`>= 2` points) in one pure atomic batch.
 * Preserves full `XLINE -> RAY -> LINE` (`cncIntent: 'cut'`) trim promotion lifecycle.
 */
export function applyFenceModify(
  fencePoints: readonly Point2D[],
  mode: FenceModifyMode,
  entities: readonly AnyCadEntity[],
  options?: FenceModifyOptions
): FenceModifyResult {
  if (mode !== 'trim' && mode !== 'extend') {
    throw new Error(`Chế độ Fence không hợp lệ: ${String(mode)}.`);
  }
  if (!Array.isArray(fencePoints) || fencePoints.length < 2) {
    throw new Error('Đường Fence phải có tối thiểu 2 điểm.');
  }
  for (let i = 0; i < fencePoints.length; i++) {
    assertPoint(fencePoints[i], `Điểm Fence #${i + 1}`);
  }

  const fenceSegments: Array<[Point2D, Point2D]> = [];
  for (let i = 0; i < fencePoints.length - 1; i++) {
    const a = fencePoints[i];
    const b = fencePoints[i + 1];
    if (dist(a, b) > EPS) {
      fenceSegments.push([a, b]);
    }
  }
  if (fenceSegments.length === 0) {
    throw new Error('Đường Fence suy biến (các điểm trùng nhau ≤ 1e-7 mm).');
  }

  const isVisibleBoundary = options?.isVisibleBoundary ?? ((e: AnyCadEntity) => e.visible);
  const isEditable = options?.isEditable ?? ((e: AnyCadEntity) => e.visible && !e.locked);
  const explicitBoundarySet =
    options?.boundaryIds && options.boundaryIds.length > 0
      ? new Set(options.boundaryIds)
      : null;

  // Use initial scene snapshot as cutting boundary reference so crossing ribs are processed cleanly.
  const baseBoundaries: CADEntity[] = entities
    .filter((e) => isVisibleBoundary(e) && (!explicitBoundarySet || explicitBoundarySet.has(e.id)))
    .map(asStoreCadEntity);

  // Clone array container; individual entity objects are never mutated in place.
  const working: AnyCadEntity[] = [...entities];
  const modifiedIdSet = new Set<string>();
  let count = 0;

  for (const [fStart, fEnd] of fenceSegments) {
    // Collect all fence crossings against currently active editable trimmable entities.
    interface PendingHit {
      entityId: string;
      point: Point2D;
      tFence: number;
    }
    const pending: PendingHit[] = [];

    for (const entity of working) {
      if (!FENCE_TRIMMABLE_TYPES.has(entity.type)) continue;
      if (!isEditable(entity)) continue;
      const hits = intersectFenceSegmentWithEntity(fStart, fEnd, entity);
      for (const h of hits) {
        pending.push({ entityId: entity.id, point: h.point, tFence: h.tFence });
      }
    }

    pending.sort((a, b) => a.tFence - b.tFence);

    for (const hit of pending) {
      // Locate the current entity (or split piece if this entity was already split by an earlier crossing).
      let targetIdx = working.findIndex((e) => e.id === hit.entityId);
      if (targetIdx === -1) continue;

      let target = working[targetIdx];
      // Verify the hit point still lies on `target` (e.g., if an earlier crossing trimmed this span away).
      const stillHits = intersectFenceSegmentWithEntity(fStart, fEnd, target).some(
        (h) => dist(h.point, hit.point) <= 1e-3
      );
      if (!stillHits) {
        // Check if a newly split piece contains this hit point
        const altIdx = working.findIndex(
          (e) =>
            FENCE_TRIMMABLE_TYPES.has(e.type) &&
            isEditable(e) &&
            intersectFenceSegmentWithEntity(fStart, fEnd, e).some(
              (h) => dist(h.point, hit.point) <= 1e-3
            )
        );
        if (altIdx === -1) continue;
        targetIdx = altIdx;
        target = working[altIdx];
      }

      // Build boundary list excluding target itself
      const boundariesForTarget = baseBoundaries.filter((b) => b.id !== target.id);

      try {
        const mod = calculateExtendedCurveModify(
          mode,
          asStoreCadEntity(target),
          boundariesForTarget,
          hit.point
        );
        if (!mod.result || mod.result.length === 0) continue;

        const replacements: AnyCadEntity[] = mod.result.map((piece, i) => {
          const anyPiece = asAnyCadEntity(piece);
          const id = i === 0 ? target.id : crypto.randomUUID();
          return { ...anyPiece, id } as AnyCadEntity;
        });

        working.splice(targetIdx, 1, ...replacements);
        modifiedIdSet.add(target.id);
        for (let i = 1; i < replacements.length; i++) {
          modifiedIdSet.add(replacements[i].id);
        }
        count++;
      } catch {
        // Entity has no valid trim/extend boundary at this fence hit; leave it untouched and continue batch.
      }
    }
  }

  return {
    nextEntities: working,
    modifiedIds: [...modifiedIdSet],
    count,
  };
}

// ============================================================================
// #32 — Internal-Point BOUNDARY (BO / BPOLY) Planar Arrangement & Face Walker
// ============================================================================

export interface BoundaryContourOptions {
  detectIslands?: boolean;
  layer?: string;
  color?: string;
  lineType?: string;
  lineWeight?: string;
}

export type CutPolylineEntity = PolylineEntity & {
  lineType?: string;
  lineWeight?: string;
  cncIntent: 'cut';
};

export type BoundaryContourResult =
  | {
      ok: true;
      outer: CutPolylineEntity;
      islands: CutPolylineEntity[];
      contours: CutPolylineEntity[];
    }
  | {
      ok: false;
      error: string;
      gapPoints: Point2D[];
    };

type PrimCurve =
  | {
      kind: 'seg';
      p1: Point2D;
      p2: Point2D;
      length: number;
      bounds: BoundingBox;
    }
  | {
      kind: 'arc';
      center: Point2D;
      radius: number;
      /** Always CCW: startAngle in [0, 2π), sweep in (0, π + 1e-6]. */
      startAngle: number;
      sweep: number;
      p1: Point2D;
      p2: Point2D;
      bounds: BoundingBox;
    };

function segBounds(p1: Point2D, p2: Point2D): BoundingBox {
  return {
    minX: Math.min(p1.x, p2.x),
    minY: Math.min(p1.y, p2.y),
    maxX: Math.max(p1.x, p2.x),
    maxY: Math.max(p1.y, p2.y),
  };
}

function arcBounds(center: Point2D, radius: number, startAngle: number, sweep: number): BoundingBox {
  const pts: Point2D[] = [
    { x: center.x + radius * Math.cos(startAngle), y: center.y + radius * Math.sin(startAngle) },
    {
      x: center.x + radius * Math.cos(startAngle + sweep),
      y: center.y + radius * Math.sin(startAngle + sweep),
    },
  ];
  for (const q of [0, Math.PI / 2, Math.PI, 1.5 * Math.PI]) {
    const delta = normalizeAngle(q - startAngle);
    if (delta <= sweep + ANG_TOL || TAU - delta <= ANG_TOL) {
      pts.push({ x: center.x + radius * Math.cos(q), y: center.y + radius * Math.sin(q) });
    }
  }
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
  return { minX, minY, maxX, maxY };
}

function boundsOverlap(a: BoundingBox, b: BoundingBox, pad: number): boolean {
  return (
    a.maxX >= b.minX - pad &&
    b.maxX >= a.minX - pad &&
    a.maxY >= b.minY - pad &&
    b.maxY >= a.minY - pad
  );
}

function pushCcwArcSplit(
  out: PrimCurve[],
  center: Point2D,
  radius: number,
  startAngle: number,
  sweep: number
): void {
  if (!isValidPoint(center) || !Number.isFinite(radius) || radius <= EPS || sweep <= ANG_TOL) return;
  const s0 = normalizeAngle(startAngle);
  // Split arcs with sweep > π into two halves so every arc has distinct endpoints and bulge <= 1.
  if (sweep > Math.PI + 1e-6) {
    const half = sweep / 2;
    pushCcwArcSplit(out, center, radius, s0, half);
    pushCcwArcSplit(out, center, radius, normalizeAngle(s0 + half), sweep - half);
    return;
  }
  const p1 = { x: center.x + radius * Math.cos(s0), y: center.y + radius * Math.sin(s0) };
  const p2 = {
    x: center.x + radius * Math.cos(s0 + sweep),
    y: center.y + radius * Math.sin(s0 + sweep),
  };
  if (radius * sweep <= EPS) return;
  out.push({
    kind: 'arc',
    center,
    radius,
    startAngle: s0,
    sweep,
    p1,
    p2,
    bounds: arcBounds(center, radius, s0, sweep),
  });
}

function decomposeEntitiesToPrims(entities: readonly AnyCadEntity[]): PrimCurve[] {
  const prims: PrimCurve[] = [];

  const pushSeg = (p1: Point2D, p2: Point2D) => {
    if (!isValidPoint(p1) || !isValidPoint(p2)) return;
    const length = dist(p1, p2);
    if (length <= EPS) return;
    prims.push({
      kind: 'seg',
      p1: { x: p1.x, y: p1.y },
      p2: { x: p2.x, y: p2.y },
      length,
      bounds: segBounds(p1, p2),
    });
  };

  for (const entity of entities) {
    if (!entity || !entity.visible) continue;
    // Skip non-boundary annotation/hatch entities
    if (entity.type === 'LINE') {
      pushSeg(entity.start, entity.end);
    } else if (entity.type === 'CIRCLE') {
      if (!isValidPoint(entity.center) || !Number.isFinite(entity.radius) || entity.radius <= EPS) {
        continue;
      }
      pushCcwArcSplit(prims, entity.center, entity.radius, 0, Math.PI);
      pushCcwArcSplit(prims, entity.center, entity.radius, Math.PI, Math.PI);
    } else if (entity.type === 'ARC') {
      if (!isValidPoint(entity.center) || !Number.isFinite(entity.radius) || entity.radius <= EPS) {
        continue;
      }
      const sweep = arcSweep(entity);
      if (sweep > ANG_TOL) {
        pushCcwArcSplit(prims, entity.center, entity.radius, entity.startAngle, sweep);
      }
    } else if (entity.type === 'POLYLINE') {
      const verts = entity.vertices;
      const n = verts.length;
      if (n < 2) continue;
      const segCount = entity.closed ? n : n - 1;
      for (let i = 0; i < segCount; i++) {
        const p1 = verts[i];
        const p2 = verts[(i + 1) % n];
        if (!isValidPoint(p1) || !isValidPoint(p2)) continue;
        const arc = bulgeToArc(p1, p2, p1.bulge);
        if (!arc) {
          pushSeg(p1, p2);
        } else {
          // Normalize to CCW startAngle + positive sweep
          const ccwStart = arc.ccw ? arc.startAngle : arc.endAngle;
          const ccwSweep = Math.abs(arc.sweep);
          pushCcwArcSplit(prims, arc.center, arc.radius, ccwStart, ccwSweep);
        }
      }
    } else if (entity.type === 'ELLIPSE') {
      const steps = isFullEllipse(entity) ? 72 : 48;
      const pts = sampleEllipsePoints(entity, steps);
      for (let i = 0; i < pts.length - 1; i++) {
        pushSeg(pts[i], pts[i + 1]);
      }
    } else if (entity.type === 'SPLINE') {
      const pts = sampleSplinePoints(entity, 24);
      for (let i = 0; i < pts.length - 1; i++) {
        pushSeg(pts[i], pts[i + 1]);
      }
    }
  }

  return prims;
}

function addSplitParam(params: number[], t: number, tol: number): void {
  if (!Number.isFinite(t)) return;
  if (t <= tol || t >= 1 - tol) return;
  params.push(t);
}

function collectPairwiseSplits(prims: readonly PrimCurve[]): number[][] {
  const n = prims.length;
  const splits: number[][] = Array.from({ length: n }, () => [0, 1]);

  for (let i = 0; i < n; i++) {
    const a = prims[i];
    for (let j = i + 1; j < n; j++) {
      const b = prims[j];
      if (!boundsOverlap(a.bounds, b.bounds, WELD_TOL * 2)) continue;

      if (a.kind === 'seg' && b.kind === 'seg') {
        const da = sub(a.p2, a.p1);
        const db = sub(b.p2, b.p1);
        const denom = cross(da, db);
        const tolA = SPLIT_TOL / Math.max(a.length, EPS);
        const tolB = SPLIT_TOL / Math.max(b.length, EPS);

        if (Math.abs(denom) > DET_TOL * a.length * b.length) {
          const diff = sub(b.p1, a.p1);
          const tA = cross(diff, db) / denom;
          const tB = cross(diff, da) / denom;
          if (tA >= -tolA && tA <= 1 + tolA && tB >= -tolB && tB <= 1 + tolB) {
            addSplitParam(splits[i], Math.max(0, Math.min(1, tA)), tolA);
            addSplitParam(splits[j], Math.max(0, Math.min(1, tB)), tolB);
          }
        } else {
          // Collinear overlapping check: project endpoints onto each other
          const ux = da.x / a.length;
          const uy = da.y / a.length;
          const perp = Math.abs(cross({ x: ux, y: uy }, sub(b.p1, a.p1)));
          if (perp <= WELD_TOL) {
            for (const pt of [b.p1, b.p2]) {
              const tA = dot(sub(pt, a.p1), { x: ux, y: uy }) / a.length;
              addSplitParam(splits[i], tA, tolA);
            }
            const bx = db.x / b.length;
            const by = db.y / b.length;
            for (const pt of [a.p1, a.p2]) {
              const tB = dot(sub(pt, b.p1), { x: bx, y: by }) / b.length;
              addSplitParam(splits[j], tB, tolB);
            }
          }
        }
      } else if (a.kind === 'seg' && b.kind === 'arc') {
        intersectSegArcSplits(a, b, splits[i], splits[j]);
      } else if (a.kind === 'arc' && b.kind === 'seg') {
        intersectSegArcSplits(b, a, splits[j], splits[i]);
      } else if (a.kind === 'arc' && b.kind === 'arc') {
        intersectArcArcSplits(a, b, splits[i], splits[j]);
      }
    }
  }

  return splits;
}

function intersectSegArcSplits(
  seg: Extract<PrimCurve, { kind: 'seg' }>,
  arc: Extract<PrimCurve, { kind: 'arc' }>,
  segSplits: number[],
  arcSplits: number[]
): void {
  const ux = (seg.p2.x - seg.p1.x) / seg.length;
  const uy = (seg.p2.y - seg.p1.y) / seg.length;
  const fx = seg.p1.x - arc.center.x;
  const fy = seg.p1.y - arc.center.y;
  const sMid = -(fx * ux + fy * uy);
  const hx = seg.p1.x + sMid * ux;
  const hy = seg.p1.y + sMid * uy;
  const dPerp = Math.hypot(hx - arc.center.x, hy - arc.center.y);
  if (dPerp > arc.radius + SPLIT_TOL) return;

  const sVals =
    dPerp >= arc.radius - SPLIT_TOL
      ? [sMid]
      : (() => {
          const half = Math.sqrt(Math.max(0, arc.radius * arc.radius - dPerp * dPerp));
          return [sMid - half, sMid + half];
        })();

  const segTol = SPLIT_TOL / Math.max(seg.length, EPS);
  const arcLen = arc.radius * arc.sweep;
  const arcTol = SPLIT_TOL / Math.max(arcLen, EPS);
  const angTol = Math.max(ANG_TOL, SPLIT_TOL / Math.max(arc.radius, 1));

  for (const s of sVals) {
    const tSeg = s / seg.length;
    if (tSeg < -segTol || tSeg > 1 + segTol) continue;
    const pt = { x: seg.p1.x + s * ux, y: seg.p1.y + s * uy };
    const ang = normalizeAngle(Math.atan2(pt.y - arc.center.y, pt.x - arc.center.x));
    let delta = normalizeAngle(ang - arc.startAngle);
    if (TAU - delta <= angTol) delta = 0;
    if (delta <= arc.sweep + angTol) {
      const tArc = Math.max(0, Math.min(1, delta / arc.sweep));
      addSplitParam(segSplits, Math.max(0, Math.min(1, tSeg)), segTol);
      addSplitParam(arcSplits, tArc, arcTol);
    }
  }
}

function intersectArcArcSplits(
  a: Extract<PrimCurve, { kind: 'arc' }>,
  b: Extract<PrimCurve, { kind: 'arc' }>,
  splitsA: number[],
  splitsB: number[]
): void {
  const dx = b.center.x - a.center.x;
  const dy = b.center.y - a.center.y;
  const d = Math.hypot(dx, dy);

  const tolA = SPLIT_TOL / Math.max(a.radius * a.sweep, EPS);
  const tolB = SPLIT_TOL / Math.max(b.radius * b.sweep, EPS);
  const angTolA = Math.max(ANG_TOL, SPLIT_TOL / Math.max(a.radius, 1));
  const angTolB = Math.max(ANG_TOL, SPLIT_TOL / Math.max(b.radius, 1));

  // Coincident circles: split overlapping arcs at each other's endpoints
  if (d <= WELD_TOL) {
    if (Math.abs(a.radius - b.radius) <= WELD_TOL) {
      for (const ang of [b.startAngle, normalizeAngle(b.startAngle + b.sweep)]) {
        let delta = normalizeAngle(ang - a.startAngle);
        if (TAU - delta <= angTolA) delta = 0;
        if (delta <= a.sweep + angTolA) {
          addSplitParam(splitsA, Math.max(0, Math.min(1, delta / a.sweep)), tolA);
        }
      }
      for (const ang of [a.startAngle, normalizeAngle(a.startAngle + a.sweep)]) {
        let delta = normalizeAngle(ang - b.startAngle);
        if (TAU - delta <= angTolB) delta = 0;
        if (delta <= b.sweep + angTolB) {
          addSplitParam(splitsB, Math.max(0, Math.min(1, delta / b.sweep)), tolB);
        }
      }
    }
    return;
  }

  if (d > a.radius + b.radius + SPLIT_TOL || d < Math.abs(a.radius - b.radius) - SPLIT_TOL) {
    return;
  }

  const proj = (a.radius * a.radius - b.radius * b.radius + d * d) / (2 * d);
  const h2 = a.radius * a.radius - proj * proj;
  const ux = dx / d;
  const uy = dy / d;
  const mx = a.center.x + proj * ux;
  const my = a.center.y + proj * uy;

  const pts: Point2D[] =
    h2 <= SPLIT_TOL * SPLIT_TOL
      ? [{ x: mx, y: my }]
      : (() => {
          const h = Math.sqrt(Math.max(0, h2));
          return [
            { x: mx - h * uy, y: my + h * ux },
            { x: mx + h * uy, y: my - h * ux },
          ];
        })();

  for (const pt of pts) {
    const angA = normalizeAngle(Math.atan2(pt.y - a.center.y, pt.x - a.center.x));
    const angB = normalizeAngle(Math.atan2(pt.y - b.center.y, pt.x - b.center.x));
    let deltaA = normalizeAngle(angA - a.startAngle);
    if (TAU - deltaA <= angTolA) deltaA = 0;
    let deltaB = normalizeAngle(angB - b.startAngle);
    if (TAU - deltaB <= angTolB) deltaB = 0;
    if (deltaA <= a.sweep + angTolA && deltaB <= b.sweep + angTolB) {
      addSplitParam(splitsA, Math.max(0, Math.min(1, deltaA / a.sweep)), tolA);
      addSplitParam(splitsB, Math.max(0, Math.min(1, deltaB / b.sweep)), tolB);
    }
  }
}

interface UndirectedEdge {
  id: number;
  u: number;
  v: number;
  /** Bulge oriented from vertex u -> vertex v (0 for straight). */
  bulge: number;
  midpoint: Point2D;
  alive: boolean;
}

interface HalfEdge {
  id: number;
  from: number;
  to: number;
  bulge: number;
  twin: number;
  outAngle: number;
  curvature: number;
  visited: boolean;
}

interface ExtractedCycle {
  vertices: PolylineVertex[];
  signedArea: number;
  area: number;
  bounds: BoundingBox;
  sampledPolygon: Point2D[];
}

function canonicalTangentAngle(rad: number): number {
  const a = normalizeAngle(rad);
  return Math.abs(a - TAU) <= 1e-8 || Math.abs(a) <= 1e-8 ? 0 : a;
}

function computeHalfEdgeTangentAndCurvature(
  pFrom: Point2D,
  pTo: Point2D,
  bulge: number
): { outAngle: number; curvature: number } {
  const arc = bulgeToArc(pFrom, pTo, bulge);
  if (!arc) {
    return {
      outAngle: canonicalTangentAngle(Math.atan2(pTo.y - pFrom.y, pTo.x - pFrom.x)),
      curvature: 0,
    };
  }
  const tangentAng = arc.ccw ? arc.startAngle + Math.PI / 2 : arc.startAngle - Math.PI / 2;
  return {
    outAngle: canonicalTangentAngle(tangentAng),
    curvature: (arc.ccw ? 1 : -1) / arc.radius,
  };
}

/**
 * Exact point-in-closed-bulged-loop test using chord winding + minor-arc lens decomposition.
 */
function pointStrictlyInsideBulgedLoop(p: Point2D, vertices: readonly PolylineVertex[]): boolean {
  const n = vertices.length;
  if (n < 2) return false;

  // Reject points lying directly on the boundary.
  for (let i = 0; i < n; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % n];
    if (pointToBulgedSegment(p, a, b, a.bulge).distance <= 1e-5) {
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

  for (let i = 0; i < n; i++) {
    const p1 = vertices[i];
    const p2 = vertices[(i + 1) % n];
    if (dist(p1, p2) <= EPS) continue;
    const arc = bulgeToArc(p1, p2, p1.bulge);
    if (!arc) {
      addMinorSubArc(p1, p2, null);
    } else {
      const steps = Math.max(1, Math.ceil(Math.abs(arc.sweep) / (Math.PI / 2)));
      let prev: Point2D = p1;
      for (let k = 1; k <= steps; k++) {
        const next: Point2D =
          k === steps
            ? p2
            : {
                x: arc.center.x + arc.radius * Math.cos(arc.startAngle + (arc.sweep * k) / steps),
                y: arc.center.y + arc.radius * Math.sin(arc.startAngle + (arc.sweep * k) / steps),
              };
        addMinorSubArc(prev, next, arc);
        prev = next;
      }
    }
  }

  return Math.round(winding / TAU) !== 0;
}

function pointDistanceToBulgedLoop(p: Point2D, vertices: readonly PolylineVertex[]): number {
  const n = vertices.length;
  let minD = Infinity;
  for (let i = 0; i < n; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % n];
    const d = pointToBulgedSegment(p, a, b, a.bulge).distance;
    if (d < minD) minD = d;
  }
  return minD;
}

function reverseBulgedLoop(vertices: readonly PolylineVertex[]): PolylineVertex[] {
  const n = vertices.length;
  if (n < 2) return vertices.map(cloneVertex);
  // Original edges: v[i] -> v[(i+1)%n] with bulge v[i].bulge.
  // Reversed loop traverses: v[n-1] -> v[n-2] -> ... -> v[0] -> v[n-1].
  // Edge from v[k] to v[(k-1+n)%n] is the reverse of original edge ((k-1+n)%n -> k),
  // so its bulge is -v[(k-1+n)%n].bulge!
  const out: PolylineVertex[] = [];
  for (let idx = 0; idx < n; idx++) {
    const cur = (n - 1 - idx) % n;
    const next = (cur - 1 + n) % n;
    const origBulge = vertices[next].bulge ?? 0;
    const negBulge = Math.abs(origBulge) > BULGE_EPS ? cleanZero(-origBulge) : 0;
    out.push({
      x: vertices[cur].x,
      y: vertices[cur].y,
      ...(negBulge !== 0 ? { bulge: negBulge } : {}),
    });
  }
  return out;
}

/**
 * Simplifies a closed bulged vertex loop by merging consecutive collinear straight segments
 * and consecutive concentric same-orientation arc segments (while preserving 2-vertex circles).
 */
function simplifyClosedBulgedLoop(vertices: readonly PolylineVertex[]): PolylineVertex[] {
  let verts = vertices.map((v) => ({
    x: cleanZero(v.x),
    y: cleanZero(v.y),
    ...(v.bulge !== undefined && Math.abs(v.bulge) > BULGE_EPS ? { bulge: cleanZero(v.bulge) } : {}),
  }));

  let changed = true;
  while (changed && verts.length > 2) {
    changed = false;
    const n = verts.length;

    for (let i = 0; i < n; i++) {
      const prevIdx = (i - 1 + n) % n;
      const nextIdx = (i + 1) % n;
      const a = verts[prevIdx];
      const b = verts[i];
      const c = verts[nextIdx];

      const b1 = a.bulge ?? 0;
      const b2 = b.bulge ?? 0;

      // Merge consecutive collinear straight segments
      if (Math.abs(b1) <= BULGE_EPS && Math.abs(b2) <= BULGE_EPS) {
        const d1 = sub(b, a);
        const d2 = sub(c, b);
        const l1 = Math.hypot(d1.x, d1.y);
        const l2 = Math.hypot(d2.x, d2.y);
        if (l1 > EPS && l2 > EPS) {
          const sinAng = Math.abs(cross(d1, d2)) / (l1 * l2);
          const cosAng = dot(d1, d2) / (l1 * l2);
          if (sinAng <= 1e-6 && cosAng > 0.999999 && verts.length > 3) {
            verts.splice(i, 1);
            changed = true;
            break;
          }
        }
      } else if (Math.abs(b1) > BULGE_EPS && Math.abs(b2) > BULGE_EPS && Math.sign(b1) === Math.sign(b2)) {
        // Merge consecutive concentric same-radius same-orientation arcs (keeping combined sweep <= π + 1e-6)
        const arc1 = bulgeToArc(a, b, b1);
        const arc2 = bulgeToArc(b, c, b2);
        if (
          arc1 &&
          arc2 &&
          dist(arc1.center, arc2.center) <= 1e-4 &&
          Math.abs(arc1.radius - arc2.radius) <= 1e-4 &&
          arc1.ccw === arc2.ccw
        ) {
          const combinedSweep = arc1.sweep + arc2.sweep;
          if (Math.abs(combinedSweep) <= Math.PI + 1e-6) {
            verts[prevIdx] = {
              x: a.x,
              y: a.y,
              bulge: cleanZero(arcToBulge(combinedSweep)),
            };
            verts.splice(i, 1);
            changed = true;
            break;
          }
        }
      }
    }
  }

  return verts;
}

function buildCycleMetrics(vertices: readonly PolylineVertex[]): ExtractedCycle | null {
  if (vertices.length < 2) return null;
  const metrics = bulgedPolygonSignedAreaAndPerimeter(vertices, true);
  if (!Number.isFinite(metrics.area) || metrics.area <= 1e-5) return null;
  const sampled = sampleBulgedPolyline(vertices, true, 32);
  if (sampled.length < 3) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of sampled) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  return {
    vertices: vertices.map(cloneVertex),
    signedArea: metrics.signedArea,
    area: metrics.area,
    bounds: { minX, minY, maxX, maxY },
    sampledPolygon: sampled,
  };
}

function isCycleEnclosedBy(inner: ExtractedCycle, outer: ExtractedCycle): boolean {
  const tol = 1e-3;
  if (inner.area >= outer.area - 1e-4) return false;
  if (
    inner.bounds.minX < outer.bounds.minX - tol ||
    inner.bounds.maxX > outer.bounds.maxX + tol ||
    inner.bounds.minY < outer.bounds.minY - tol ||
    inner.bounds.maxY > outer.bounds.maxY + tol
  ) {
    return false;
  }

  const pts = inner.sampledPolygon;
  const stride = Math.max(1, Math.floor(pts.length / 24));
  let insideCount = 0;

  for (let i = 0; i < pts.length; i += stride) {
    const pt = pts[i];
    if (pointStrictlyInsideBulgedLoop(pt, outer.vertices)) {
      insideCount++;
      continue;
    }
    if (pointDistanceToBulgedLoop(pt, outer.vertices) > tol) {
      return false;
    }
  }

  if (insideCount === 0) {
    const mid: Point2D = {
      x: (inner.bounds.minX + inner.bounds.maxX) / 2,
      y: (inner.bounds.minY + inner.bounds.maxY) / 2,
    };
    if (
      pointStrictlyInsideBulgedLoop(mid, inner.vertices) &&
      pointStrictlyInsideBulgedLoop(mid, outer.vertices)
    ) {
      insideCount++;
    }
  }

  return insideCount > 0;
}

/**
 * Extracts clean closed `[CUT]` `POLYLINE` boundary contour(s) from intersecting visible
 * `LINE`, `ARC`, `CIRCLE`, `ELLIPSE`, `POLYLINE` (and `SPLINE`) geometry surrounding `seedPoint`.
 *
 * - Planarizes mutual intersections and peels overhanging tails cleanly (e.g., 4 overlapping `#`
 *   lines yield an exact closed rectangular `POLYLINE` without mutating source guides).
 * - Preserves exact circular arc `bulge` factors.
 * - When `options?.detectIslands !== false`, also detects depth-1 interior hole islands.
 * - When the picked region is open or unbounded, returns `{ ok: false, error, gapPoints }`
 *   highlighting the open degree-1 gap endpoints nearest the picked region.
 */
export function extractBoundaryContours(
  seedPoint: Point2D,
  entities: readonly AnyCadEntity[],
  options?: BoundaryContourOptions
): BoundaryContourResult {
  if (!isValidPoint(seedPoint)) {
    return {
      ok: false,
      error: 'Điểm chọn bên trong BOUNDARY phải có tọa độ hữu hạn trong ±1.000.000 mm.',
      gapPoints: [],
    };
  }

  const prims = decomposeEntitiesToPrims(entities);
  if (prims.length === 0) {
    return {
      ok: false,
      error: 'Không có đối tượng biên dạng hợp lệ đang hiển thị để tạo BOUNDARY.',
      gapPoints: [],
    };
  }

  // Step 1: Collect all mutual intersection split parameters
  const splitLists = collectPairwiseSplits(prims);

  // Step 2: Weld vertices within WELD_TOL into canonical planar vertex table
  const vertices: Point2D[] = [];
  const cellSize = WELD_TOL * 10;
  const grid = new Map<string, number[]>();

  const weldVertex = (pt: Point2D): number => {
    const gx = Math.floor(pt.x / cellSize);
    const gy = Math.floor(pt.y / cellSize);
    let bestIdx = -1;
    let bestDist = WELD_TOL;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = grid.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const idx of bucket) {
          const d = dist(vertices[idx], pt);
          if (d <= bestDist) {
            bestDist = d;
            bestIdx = idx;
          }
        }
      }
    }
    if (bestIdx !== -1) return bestIdx;
    const idx = vertices.length;
    vertices.push({ x: cleanZero(pt.x), y: cleanZero(pt.y) });
    const key = `${gx},${gy}`;
    const bucket = grid.get(key);
    if (bucket) bucket.push(idx);
    else grid.set(key, [idx]);
    return idx;
  };

  // Step 3: Split curves into elementary undirected edges & deduplicate coincident edges
  const edges: UndirectedEdge[] = [];
  const edgePairBuckets = new Map<string, number[]>();

  const addUndirectedEdge = (pA: Point2D, pB: Point2D, bulge: number) => {
    const u = weldVertex(pA);
    const v = weldVertex(pB);
    const effBulge = Math.abs(bulge) > BULGE_EPS ? bulge : 0;
    if (u === v && effBulge === 0) return;
    if (dist(vertices[u], vertices[v]) <= WELD_TOL && effBulge === 0) return;

    const mid = bulgeMidpoint(vertices[u], vertices[v], effBulge);
    const lo = Math.min(u, v);
    const hi = Math.max(u, v);
    const pairKey = `${lo}:${hi}`;
    const existing = edgePairBuckets.get(pairKey);
    if (existing) {
      for (const eIdx of existing) {
        if (dist(edges[eIdx].midpoint, mid) <= WELD_TOL * 5) {
          return; // duplicate coincident edge
        }
      }
    }

    const id = edges.length;
    edges.push({ id, u, v, bulge: effBulge, midpoint: mid, alive: true });
    if (existing) existing.push(id);
    else edgePairBuckets.set(pairKey, [id]);
  };

  for (let i = 0; i < prims.length; i++) {
    const prim = prims[i];
    const sorted = [...splitLists[i]].sort((x, y) => x - y);
    const deduped: number[] = [];
    const paramTol =
      prim.kind === 'seg'
        ? WELD_TOL / Math.max(prim.length, EPS)
        : WELD_TOL / Math.max(prim.radius * prim.sweep, EPS);

    for (const t of sorted) {
      if (deduped.length === 0 || t - deduped[deduped.length - 1] > paramTol) {
        deduped.push(t);
      } else if (t === 1) {
        deduped[deduped.length - 1] = 1;
      }
    }
    if (deduped[0] !== 0) deduped.unshift(0);
    if (deduped[deduped.length - 1] !== 1) deduped.push(1);

    for (let k = 0; k < deduped.length - 1; k++) {
      const t0 = deduped[k];
      const t1 = deduped[k + 1];
      if (t1 - t0 <= paramTol) continue;

      if (prim.kind === 'seg') {
        const pA: Point2D = {
          x: prim.p1.x + t0 * (prim.p2.x - prim.p1.x),
          y: prim.p1.y + t0 * (prim.p2.y - prim.p1.y),
        };
        const pB: Point2D = {
          x: prim.p1.x + t1 * (prim.p2.x - prim.p1.x),
          y: prim.p1.y + t1 * (prim.p2.y - prim.p1.y),
        };
        addUndirectedEdge(pA, pB, 0);
      } else {
        const a0 = prim.startAngle + t0 * prim.sweep;
        const a1 = prim.startAngle + t1 * prim.sweep;
        const subSweep = a1 - a0;
        if (prim.radius * subSweep <= WELD_TOL) continue;
        const pA: Point2D = {
          x: prim.center.x + prim.radius * Math.cos(a0),
          y: prim.center.y + prim.radius * Math.sin(a0),
        };
        const pB: Point2D = {
          x: prim.center.x + prim.radius * Math.cos(a1),
          y: prim.center.y + prim.radius * Math.sin(a1),
        };
        addUndirectedEdge(pA, pB, arcToBulge(subSweep));
      }
    }
  }

  // Step 4: Record unpruned degree-1 open endpoints (for gap reporting), then peel dangling tails
  const incident: number[][] = Array.from({ length: vertices.length }, () => []);
  const degree = new Array<number>(vertices.length).fill(0);
  for (const e of edges) {
    incident[e.u].push(e.id);
    incident[e.v].push(e.id);
    degree[e.u]++;
    degree[e.v]++;
  }

  const rawGapPoints: Point2D[] = [];
  for (let vIdx = 0; vIdx < vertices.length; vIdx++) {
    if (degree[vIdx] === 1) {
      rawGapPoints.push({ x: vertices[vIdx].x, y: vertices[vIdx].y });
    }
  }
  rawGapPoints.sort((a, b) => dist(a, seedPoint) - dist(b, seedPoint));

  // Iteratively prune degree-1 vertices (strips overhanging `#` tails & interior dangling spurs)
  const queue: number[] = [];
  for (let vIdx = 0; vIdx < vertices.length; vIdx++) {
    if (degree[vIdx] === 1) queue.push(vIdx);
  }
  while (queue.length > 0) {
    const vIdx = queue.pop()!;
    if (degree[vIdx] !== 1) continue;
    for (const eId of incident[vIdx]) {
      const e = edges[eId];
      if (!e.alive) continue;
      e.alive = false;
      degree[e.u]--;
      degree[e.v]--;
      const other = e.u === vIdx ? e.v : e.u;
      if (degree[other] === 1) {
        queue.push(other);
      }
    }
  }

  const aliveEdges = edges.filter((e) => e.alive);
  if (aliveEdges.length === 0) {
    return {
      ok: false,
      error: 'Không tìm thấy vùng kín: các đường biên bị hở (chưa khép kín hoàn toàn).',
      gapPoints: rawGapPoints,
    };
  }

  // Check if seedPoint lies directly on any surviving boundary edge
  for (const e of aliveEdges) {
    if (pointToBulgedSegment(seedPoint, vertices[e.u], vertices[e.v], e.bulge).distance <= 1e-5) {
      return {
        ok: false,
        error: 'Điểm chọn nằm trùng trên đường biên; hãy chọn điểm rõ ràng bên trong vùng kín.',
        gapPoints: [],
      };
    }
  }

  // Step 5: Build directed Half-Edges and sort outgoing lists CCW by (outAngle, curvature)
  const halfEdges: HalfEdge[] = [];
  const outgoing: number[][] = Array.from({ length: vertices.length }, () => []);

  for (const e of aliveEdges) {
    const fwdId = halfEdges.length;
    const revId = fwdId + 1;
    const fwdMeta = computeHalfEdgeTangentAndCurvature(vertices[e.u], vertices[e.v], e.bulge);
    const revMeta = computeHalfEdgeTangentAndCurvature(vertices[e.v], vertices[e.u], -e.bulge);

    halfEdges.push({
      id: fwdId,
      from: e.u,
      to: e.v,
      bulge: e.bulge,
      twin: revId,
      outAngle: fwdMeta.outAngle,
      curvature: fwdMeta.curvature,
      visited: false,
    });
    halfEdges.push({
      id: revId,
      from: e.v,
      to: e.u,
      bulge: cleanZero(-e.bulge),
      twin: fwdId,
      outAngle: revMeta.outAngle,
      curvature: revMeta.curvature,
      visited: false,
    });
    outgoing[e.u].push(fwdId);
    outgoing[e.v].push(revId);
  }

  const outIndexOf = new Array<number>(halfEdges.length).fill(0);
  for (let vIdx = 0; vIdx < vertices.length; vIdx++) {
    const list = outgoing[vIdx];
    if (list.length === 0) continue;
    list.sort((idA, idB) => {
      const a = halfEdges[idA];
      const b = halfEdges[idB];
      const diff = a.outAngle - b.outAngle;
      if (Math.abs(diff) > 1e-6) return diff;
      return a.curvature - b.curvature;
    });
    for (let pos = 0; pos < list.length; pos++) {
      outIndexOf[list[pos]] = pos;
    }
  }

  // Step 6: Walk all half-edge face cycles (CCW bounded faces have signedArea > 0; CW outer hulls < 0)
  const positiveFaces: ExtractedCycle[] = [];
  const negativeHullsAsCcw: ExtractedCycle[] = [];

  for (let startHeId = 0; startHeId < halfEdges.length; startHeId++) {
    if (halfEdges[startHeId].visited) continue;

    const cycleHeIds: number[] = [];
    let currId = startHeId;
    const maxSteps = halfEdges.length + 2;

    while (!halfEdges[currId].visited && cycleHeIds.length < maxSteps) {
      halfEdges[currId].visited = true;
      cycleHeIds.push(currId);
      const curr = halfEdges[currId];
      const outs = outgoing[curr.to];
      const deg = outs.length;
      if (deg === 0) break;
      const twinPos = outIndexOf[curr.twin];
      const nextPos = (twinPos - 1 + deg) % deg;
      currId = outs[nextPos];
    }

    if (currId !== startHeId || cycleHeIds.length < 2) continue;

    const loopVerts: PolylineVertex[] = cycleHeIds.map((id) => {
      const he = halfEdges[id];
      const p = vertices[he.from];
      return Math.abs(he.bulge) > BULGE_EPS
        ? { x: p.x, y: p.y, bulge: he.bulge }
        : { x: p.x, y: p.y };
    });

    const cycle = buildCycleMetrics(loopVerts);
    if (!cycle) continue;

    if (cycle.signedArea > 1e-5) {
      positiveFaces.push(cycle);
    } else if (cycle.signedArea < -1e-5) {
      // Reverse CW component outer perimeter to CCW so it represents a clean island loop
      const ccwVerts = reverseBulgedLoop(loopVerts);
      const reversed = buildCycleMetrics(ccwVerts);
      if (reversed) {
        negativeHullsAsCcw.push(reversed);
      }
    }
  }

  // Step 7: Find the minimal enclosing positive face containing `seedPoint`
  const containing = positiveFaces.filter(
    (face) =>
      seedPoint.x >= face.bounds.minX - 1e-4 &&
      seedPoint.x <= face.bounds.maxX + 1e-4 &&
      seedPoint.y >= face.bounds.minY - 1e-4 &&
      seedPoint.y <= face.bounds.maxY + 1e-4 &&
      pointStrictlyInsideBulgedLoop(seedPoint, face.vertices)
  );

  if (containing.length === 0) {
    return {
      ok: false,
      error:
        rawGapPoints.length > 0
          ? 'Không tìm thấy vùng kín bao quanh điểm chọn (phát hiện đầu hở gần vùng chọn).'
          : 'Điểm chọn nằm ngoài tất cả các vùng kín hợp lệ.',
      gapPoints: rawGapPoints,
    };
  }

  containing.sort((a, b) => a.area - b.area);
  const outerFace = containing[0];

  // Step 8: Optional depth-1 island detection inside `outerFace`
  const detectIslands = options?.detectIslands !== false;
  let islandCycles: ExtractedCycle[] = [];

  if (detectIslands) {
    // Candidate islands are CW outer perimeters of disconnected inner components (reversed to CCW)
    // that lie strictly inside `outerFace` and do NOT contain `seedPoint`.
    const enclosed = negativeHullsAsCcw.filter(
      (cand) =>
        isCycleEnclosedBy(cand, outerFace) && !pointStrictlyInsideBulgedLoop(seedPoint, cand.vertices)
    );

    // Keep depth-1 islands (exclude islands nested inside another enclosed island)
    islandCycles = enclosed.filter(
      (cand, idx) =>
        !enclosed.some((other, otherIdx) => otherIdx !== idx && isCycleEnclosedBy(cand, other))
    );
  }

  const makeCutPolyline = (cycle: ExtractedCycle): CutPolylineEntity => {
    const simplified = simplifyClosedBulgedLoop(cycle.vertices);
    const poly: CutPolylineEntity = {
      id: crypto.randomUUID(),
      type: 'POLYLINE',
      vertices: simplified,
      closed: true,
      layer: options?.layer ?? '0',
      color: options?.color ?? '#ffffff',
      visible: true,
      locked: false,
      cncIntent: 'cut',
    };
    if (options?.lineType !== undefined) poly.lineType = options.lineType;
    if (options?.lineWeight !== undefined) poly.lineWeight = options.lineWeight;
    return poly;
  };

  const outer = makeCutPolyline(outerFace);
  const islands = islandCycles.map(makeCutPolyline);

  return {
    ok: true,
    outer,
    islands,
    contours: [outer, ...islands],
  };
}
