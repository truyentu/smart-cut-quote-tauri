/**
 * Read-Only Geometric Inquiry & Hole-Aware CNC Net Area Engine
 * Contract #12: F-INQUIRY-MEASURE (CAD-MODIFY-CLEANUP-B01)
 *
 * Strictly pure functions: zero entity, store, dirty, or Undo/Redo mutations.
 */

import type {
  ArcEntity,
  CADEntity,
  CircleEntity,
  Point2D,
  PolylineEntity,
} from '../../lib/dxf-editor/types';
import {
  ANG_TOL,
  BULGE_EPS,
  GEOM_EPS,
  angleOnBulgeArc,
  bulgeMidpoint,
  bulgeToArc,
  bulgedPolygonSignedAreaAndPerimeter,
  normalizeAngle,
  pointToBulgedSegment,
  type BulgeArc,
} from './bulgeGeometry';
import { arcPoint, arcSweep } from './curveGeometry';
import { rawStyle, type StyledEntity } from './layerDocument';

const EPS = GEOM_EPS; // 1e-7 mm
const COORD_LIMIT = 1e6;
const TAU = 2 * Math.PI;
const VERTEX_MATCH_TOL = 1e-4; // mm

export interface DistanceMeasurement {
  p1: Point2D;
  p2: Point2D;
  distance: number;
  dx: number;
  dy: number;
  /** Counter-clockwise WCS angle in degrees in [0, 360). */
  angleDeg: number;
}

export interface QuickClearanceSpan {
  distance: number;
  from: Point2D;
  to: Point2D;
  fromEntityId: string;
  toEntityId: string;
}

export interface QuickCornerAngle {
  vertex: Point2D;
  angleDeg: number;
  isRightAngle: boolean;
  distanceToCursor: number;
}

export interface QuickRayHit {
  distance: number;
  point: Point2D;
  entityId: string;
}

export interface QuickMeasureResult {
  cursor: Point2D;
  horizontal: QuickClearanceSpan | null;
  vertical: QuickClearanceSpan | null;
  rays: {
    left: QuickRayHit | null;
    right: QuickRayHit | null;
    down: QuickRayHit | null;
    up: QuickRayHit | null;
  };
  nearbyCorner: QuickCornerAngle | null;
}

export interface RadiusMeasurement {
  entityId: string;
  radius: number;
  diameter: number;
  center: Point2D;
  arcLength?: number;
  sweepDeg?: number;
  segmentIndex?: number;
}

export interface NetAreaMeasurement {
  outerId: string;
  grossArea: number;
  netArea: number;
  holesArea: number;
  holesCount: number;
  holeIds: string[];
  outerPerimeter: number;
  holesPerimeter: number;
  totalCutPerimeter: number;
}

export interface EntityListReport {
  id: string;
  type: CADEntity['type'];
  layer: string;
  color: string;
  lineType: string;
  lineWeight: string;
  visible: boolean;
  locked: boolean;
  length: number;
  area: number;
  details: Record<string, unknown>;
  lines: string[];
}

export interface IdPointReport {
  x: number;
  y: number;
  z: 0;
  text: string;
}

// ---------------------------------------------------------------------------
// Validation & math helpers
// ---------------------------------------------------------------------------

function isValidPoint(p: Point2D | null | undefined): p is Point2D {
  return (
    !!p &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    Math.abs(p.x) <= COORD_LIMIT &&
    Math.abs(p.y) <= COORD_LIMIT
  );
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

function fmt(n: number, decimals = 3): string {
  return Number.isFinite(n) ? n.toFixed(decimals) : '0.000';
}

// ---------------------------------------------------------------------------
// 1. DIST — 2-point distance, ΔX, ΔY & WCS angle
// ---------------------------------------------------------------------------

export function measureDistance(p1: Point2D, p2: Point2D): DistanceMeasurement {
  if (!isValidPoint(p1) || !isValidPoint(p2)) {
    throw new Error('Tọa độ đo khoảng cách phải hữu hạn trong ±1.000.000 mm.');
  }
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const distance = Math.hypot(dx, dy);
  const rawDeg = distance <= EPS ? 0 : (radToDeg(Math.atan2(dy, dx)) + 360) % 360;
  const angleDeg = Math.abs(rawDeg - 360) <= 1e-9 ? 0 : rawDeg;

  return {
    p1: { x: p1.x, y: p1.y },
    p2: { x: p2.x, y: p2.y },
    distance,
    dx,
    dy,
    angleDeg,
  };
}

// ---------------------------------------------------------------------------
// 2. MEASUREGEOM Quick — horizontal/vertical clearances + nearby corner angle
// ---------------------------------------------------------------------------

type RayPrim =
  | { kind: 'seg'; p1: Point2D; p2: Point2D; entityId: string }
  | {
      kind: 'circ';
      center: Point2D;
      radius: number;
      full: boolean;
      startAngle: number;
      sweep: number;
      ccw: boolean;
      entityId: string;
    };

function angleOnRayCirc(
  angle: number,
  c: Extract<RayPrim, { kind: 'circ' }>,
  tol = ANG_TOL
): boolean {
  if (c.full) return true;
  const absSweep = Math.abs(c.sweep);
  const delta = c.ccw
    ? normalizeAngle(angle - c.startAngle)
    : normalizeAngle(c.startAngle - angle);
  return delta <= absSweep + tol || TAU - delta <= tol;
}

function extractVisiblePrims(entities: readonly CADEntity[]): RayPrim[] {
  const out: RayPrim[] = [];
  for (const e of entities) {
    if (!e.visible) continue;
    if (e.type === 'LINE') {
      if (isValidPoint(e.start) && isValidPoint(e.end) && dist(e.start, e.end) > EPS) {
        out.push({ kind: 'seg', p1: e.start, p2: e.end, entityId: e.id });
      }
    } else if (e.type === 'CIRCLE') {
      if (isValidPoint(e.center) && Number.isFinite(e.radius) && e.radius > EPS) {
        out.push({
          kind: 'circ',
          center: e.center,
          radius: e.radius,
          full: true,
          startAngle: 0,
          sweep: TAU,
          ccw: true,
          entityId: e.id,
        });
      }
    } else if (e.type === 'ARC') {
      if (isValidPoint(e.center) && Number.isFinite(e.radius) && e.radius > EPS) {
        const sweep = arcSweep(e);
        if (sweep > ANG_TOL) {
          out.push({
            kind: 'circ',
            center: e.center,
            radius: e.radius,
            full: false,
            startAngle: normalizeAngle(e.startAngle),
            sweep,
            ccw: true,
            entityId: e.id,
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
        if (!isValidPoint(p1) || !isValidPoint(p2)) continue;
        const arc = bulgeToArc(p1, p2, p1.bulge);
        if (arc) {
          out.push({
            kind: 'circ',
            center: arc.center,
            radius: arc.radius,
            full: false,
            startAngle: arc.startAngle,
            sweep: arc.sweep,
            ccw: arc.ccw,
            entityId: e.id,
          });
        } else if (dist(p1, p2) > EPS) {
          out.push({ kind: 'seg', p1, p2, entityId: e.id });
        }
      }
    }
  }
  return out;
}

function castAxisRay(
  origin: Point2D,
  dir: Point2D,
  prims: readonly RayPrim[],
  maxRange: number
): QuickRayHit | null {
  let best: QuickRayHit | null = null;

  const consider = (t: number, entityId: string) => {
    if (!Number.isFinite(t) || t <= EPS || t > maxRange) return;
    if (!best || t < best.distance) {
      best = {
        distance: t,
        point: { x: origin.x + dir.x * t, y: origin.y + dir.y * t },
        entityId,
      };
    }
  };

  for (const prim of prims) {
    if (prim.kind === 'seg') {
      const sx = prim.p2.x - prim.p1.x;
      const sy = prim.p2.y - prim.p1.y;
      const denom = dir.x * sy - dir.y * sx;
      if (Math.abs(denom) <= 1e-12) continue;
      const rx = prim.p1.x - origin.x;
      const ry = prim.p1.y - origin.y;
      const t = (rx * sy - ry * sx) / denom;
      const u = (rx * dir.y - ry * dir.x) / denom;
      const segLen = Math.hypot(sx, sy);
      const uTol = EPS / Math.max(segLen, EPS);
      if (u >= -uTol && u <= 1 + uTol) {
        consider(t, prim.entityId);
      }
    } else {
      const fx = origin.x - prim.center.x;
      const fy = origin.y - prim.center.y;
      const tMid = -(fx * dir.x + fy * dir.y);
      const hx = origin.x + tMid * dir.x;
      const hy = origin.y + tMid * dir.y;
      const dPerp = Math.hypot(hx - prim.center.x, hy - prim.center.y);
      if (dPerp > prim.radius + EPS) continue;

      const roots =
        dPerp >= prim.radius - EPS
          ? [tMid]
          : (() => {
              const half = Math.sqrt(Math.max(0, prim.radius * prim.radius - dPerp * dPerp));
              return [tMid - half, tMid + half];
            })();

      for (const t of roots) {
        if (t <= EPS || t > maxRange) continue;
        const px = origin.x + dir.x * t;
        const py = origin.y + dir.y * t;
        const ang = normalizeAngle(Math.atan2(py - prim.center.y, px - prim.center.x));
        if (angleOnRayCirc(ang, prim, ANG_TOL)) {
          consider(t, prim.entityId);
        }
      }
    }
  }

  return best;
}

interface IncidentEdge {
  vertex: Point2D;
  tangent: Point2D; // unit outgoing tangent from vertex
}

function collectCornerAngles(entities: readonly CADEntity[]): Array<{
  vertex: Point2D;
  angleDeg: number;
}> {
  const incident: IncidentEdge[] = [];

  for (const e of entities) {
    if (!e.visible) continue;
    if (e.type === 'LINE') {
      const len = dist(e.start, e.end);
      if (len > EPS) {
        const ux = (e.end.x - e.start.x) / len;
        const uy = (e.end.y - e.start.y) / len;
        incident.push({ vertex: e.start, tangent: { x: ux, y: uy } });
        incident.push({ vertex: e.end, tangent: { x: -ux, y: -uy } });
      }
    } else if (e.type === 'ARC') {
      if (e.radius > EPS && arcSweep(e) > ANG_TOL) {
        const sp = arcPoint(e, e.startAngle);
        const ep = arcPoint(e, e.endAngle);
        incident.push({
          vertex: sp,
          tangent: { x: -Math.sin(e.startAngle), y: Math.cos(e.startAngle) },
        });
        incident.push({
          vertex: ep,
          tangent: { x: Math.sin(e.endAngle), y: -Math.cos(e.endAngle) },
        });
      }
    } else if (e.type === 'POLYLINE') {
      const verts = e.vertices;
      const n = verts.length;
      if (n < 2) continue;
      const segCount = e.closed ? n : n - 1;
      for (let i = 0; i < segCount; i++) {
        const p1 = verts[i];
        const p2 = verts[(i + 1) % n];
        const arc = bulgeToArc(p1, p2, p1.bulge);
        if (arc) {
          const tStart = arc.ccw
            ? { x: -Math.sin(arc.startAngle), y: Math.cos(arc.startAngle) }
            : { x: Math.sin(arc.startAngle), y: -Math.cos(arc.startAngle) };
          const tEnd = arc.ccw
            ? { x: Math.sin(arc.endAngle), y: -Math.cos(arc.endAngle) }
            : { x: -Math.sin(arc.endAngle), y: Math.cos(arc.endAngle) };
          incident.push({ vertex: p1, tangent: tStart });
          incident.push({ vertex: p2, tangent: tEnd });
        } else {
          const len = dist(p1, p2);
          if (len > EPS) {
            const ux = (p2.x - p1.x) / len;
            const uy = (p2.y - p1.y) / len;
            incident.push({ vertex: p1, tangent: { x: ux, y: uy } });
            incident.push({ vertex: p2, tangent: { x: -ux, y: -uy } });
          }
        }
      }
    }
  }

  // Cluster coincident endpoints within VERTEX_MATCH_TOL
  const clusters: Array<{ vertex: Point2D; tangents: Point2D[] }> = [];
  for (const item of incident) {
    let cluster = clusters.find(c => dist(c.vertex, item.vertex) <= VERTEX_MATCH_TOL);
    if (!cluster) {
      cluster = { vertex: { x: item.vertex.x, y: item.vertex.y }, tangents: [] };
      clusters.push(cluster);
    }
    // Avoid adding duplicate identical tangents
    if (
      !cluster.tangents.some(
        t => t.x * item.tangent.x + t.y * item.tangent.y > 1 - 1e-8
      )
    ) {
      cluster.tangents.push(item.tangent);
    }
  }

  const corners: Array<{ vertex: Point2D; angleDeg: number }> = [];
  for (const c of clusters) {
    if (c.tangents.length < 2) continue;
    // Compute smallest non-zero angle between incident outgoing edges (prefer 2-edge vertices)
    let bestAngle = Infinity;
    for (let i = 0; i < c.tangents.length; i++) {
      for (let j = i + 1; j < c.tangents.length; j++) {
        const d = Math.max(
          -1,
          Math.min(1, c.tangents[i].x * c.tangents[j].x + c.tangents[i].y * c.tangents[j].y)
        );
        const deg = radToDeg(Math.acos(d));
        if (deg > 1e-4 && deg < 180 - 1e-4 && deg < bestAngle) {
          bestAngle = deg;
        }
      }
    }
    if (Number.isFinite(bestAngle)) {
      corners.push({ vertex: c.vertex, angleDeg: bestAngle });
    }
  }

  return corners;
}

export function measureQuickAtCursor(
  entities: CADEntity[],
  cursor: Point2D,
  maxRange = COORD_LIMIT
): QuickMeasureResult {
  if (!isValidPoint(cursor)) {
    throw new Error('Tọa độ con trỏ đo nhanh không hợp lệ.');
  }
  const range =
    Number.isFinite(maxRange) && maxRange > EPS ? Math.min(maxRange, COORD_LIMIT * 2) : COORD_LIMIT;

  const prims = extractVisiblePrims(entities);
  const left = castAxisRay(cursor, { x: -1, y: 0 }, prims, range);
  const right = castAxisRay(cursor, { x: 1, y: 0 }, prims, range);
  const down = castAxisRay(cursor, { x: 0, y: -1 }, prims, range);
  const up = castAxisRay(cursor, { x: 0, y: 1 }, prims, range);

  const horizontal: QuickClearanceSpan | null =
    left && right
      ? {
          distance: right.point.x - left.point.x,
          from: left.point,
          to: right.point,
          fromEntityId: left.entityId,
          toEntityId: right.entityId,
        }
      : null;

  const vertical: QuickClearanceSpan | null =
    down && up
      ? {
          distance: up.point.y - down.point.y,
          from: down.point,
          to: up.point,
          fromEntityId: down.entityId,
          toEntityId: up.entityId,
        }
      : null;

  // Find nearest corner vertex within maxRange
  const corners = collectCornerAngles(entities);
  let nearbyCorner: QuickCornerAngle | null = null;
  for (const corner of corners) {
    const d = dist(cursor, corner.vertex);
    if (d <= range && (!nearbyCorner || d < nearbyCorner.distanceToCursor)) {
      nearbyCorner = {
        vertex: corner.vertex,
        angleDeg: corner.angleDeg,
        isRightAngle: Math.abs(corner.angleDeg - 90) <= 1e-3,
        distanceToCursor: d,
      };
    }
  }

  return {
    cursor: { x: cursor.x, y: cursor.y },
    horizontal,
    vertical,
    rays: { left, right, down, up },
    nearbyCorner,
  };
}

// ---------------------------------------------------------------------------
// 3. RADIUS — CIRCLE, ARC, or bulged POLYLINE segment
// ---------------------------------------------------------------------------

export function measureCurveRadius(entity: CADEntity, pick?: Point2D): RadiusMeasurement {
  if (entity.type === 'CIRCLE') {
    if (!isValidPoint(entity.center) || !Number.isFinite(entity.radius) || entity.radius <= EPS) {
      throw new Error('CIRCLE không hợp lệ để đo bán kính.');
    }
    return {
      entityId: entity.id,
      radius: entity.radius,
      diameter: entity.radius * 2,
      center: { x: entity.center.x, y: entity.center.y },
    };
  }

  if (entity.type === 'ARC') {
    if (!isValidPoint(entity.center) || !Number.isFinite(entity.radius) || entity.radius <= EPS) {
      throw new Error('ARC không hợp lệ để đo bán kính.');
    }
    const sweep = arcSweep(entity);
    return {
      entityId: entity.id,
      radius: entity.radius,
      diameter: entity.radius * 2,
      center: { x: entity.center.x, y: entity.center.y },
      arcLength: entity.radius * sweep,
      sweepDeg: radToDeg(sweep),
    };
  }

  if (entity.type === 'POLYLINE') {
    const verts = entity.vertices;
    const n = verts.length;
    if (n < 2) {
      throw new Error('POLYLINE không có đoạn cung để đo bán kính.');
    }
    const segCount = entity.closed ? n : n - 1;
    let best: { arc: BulgeArc; index: number; dist: number } | null = null;

    for (let i = 0; i < segCount; i++) {
      const p1 = verts[i];
      const p2 = verts[(i + 1) % n];
      const arc = bulgeToArc(p1, p2, p1.bulge);
      if (!arc) continue;
      const d = pick && isValidPoint(pick) ? pointToBulgedSegment(pick, p1, p2, p1.bulge).distance : 0;
      if (!best || d < best.dist) {
        best = { arc, index: i, dist: d };
        if (!pick) break;
      }
    }

    if (!best) {
      throw new Error('POLYLINE không có đoạn cung (bulge) nào để đo bán kính.');
    }

    return {
      entityId: entity.id,
      radius: best.arc.radius,
      diameter: best.arc.radius * 2,
      center: { x: best.arc.center.x, y: best.arc.center.y },
      arcLength: best.arc.radius * Math.abs(best.arc.sweep),
      sweepDeg: radToDeg(Math.abs(best.arc.sweep)),
      segmentIndex: best.index,
    };
  }

  throw new Error('Đo bán kính chỉ hỗ trợ CIRCLE, ARC hoặc đoạn cung của POLYLINE.');
}

// ---------------------------------------------------------------------------
// 4. AREA (AA) — Hole-Aware Net Enclosed Area & Total Cut Perimeter
// ---------------------------------------------------------------------------

interface ClosedContourInfo {
  id: string;
  entity: CircleEntity | PolylineEntity;
  area: number;
  perimeter: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  samplePoints: Point2D[];
  prims: RayPrim[];
}

function computeClosedPolylineBBox(poly: PolylineEntity): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const include = (p: Point2D) => {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  };

  const verts = poly.vertices;
  const n = verts.length;
  for (let i = 0; i < n; i++) {
    const p1 = verts[i];
    const p2 = verts[(i + 1) % n];
    include(p1);
    const arc = bulgeToArc(p1, p2, p1.bulge);
    if (arc) {
      for (const ang of [0, Math.PI / 2, Math.PI, 1.5 * Math.PI]) {
        if (angleOnBulgeArc(ang, arc, ANG_TOL)) {
          include({
            x: arc.center.x + arc.radius * Math.cos(ang),
            y: arc.center.y + arc.radius * Math.sin(ang),
          });
        }
      }
    }
  }
  return { minX, minY, maxX, maxY };
}

function extractClosedContours(entities: readonly CADEntity[]): ClosedContourInfo[] {
  const contours: ClosedContourInfo[] = [];

  for (const e of entities) {
    if (!e.visible) continue;

    if (e.type === 'CIRCLE') {
      if (!isValidPoint(e.center) || !Number.isFinite(e.radius) || e.radius <= EPS) continue;
      const r = e.radius;
      contours.push({
        id: e.id,
        entity: e,
        area: Math.PI * r * r,
        perimeter: TAU * r,
        bbox: {
          minX: e.center.x - r,
          minY: e.center.y - r,
          maxX: e.center.x + r,
          maxY: e.center.y + r,
        },
        samplePoints: [
          { x: e.center.x + r, y: e.center.y },
          { x: e.center.x - r, y: e.center.y },
          { x: e.center.x, y: e.center.y + r },
          { x: e.center.x, y: e.center.y - r },
        ],
        prims: extractVisiblePrims([e]),
      });
    } else if (e.type === 'POLYLINE' && e.closed && e.vertices.length >= 2) {
      const metrics = bulgedPolygonSignedAreaAndPerimeter(e.vertices, true);
      if (!Number.isFinite(metrics.area) || metrics.area <= EPS) continue;
      const samples: Point2D[] = [];
      const n = e.vertices.length;
      for (let i = 0; i < n; i++) {
        const p1 = e.vertices[i];
        const p2 = e.vertices[(i + 1) % n];
        samples.push({ x: p1.x, y: p1.y });
        samples.push(bulgeMidpoint(p1, p2, p1.bulge));
      }
      contours.push({
        id: e.id,
        entity: e,
        area: metrics.area,
        perimeter: metrics.perimeter,
        bbox: computeClosedPolylineBBox(e),
        samplePoints: samples,
        prims: extractVisiblePrims([e]),
      });
    }
  }

  return contours;
}

function pointStrictlyInsideContour(p: Point2D, contour: ClosedContourInfo): boolean {
  const { bbox } = contour;
  if (
    p.x <= bbox.minX - EPS ||
    p.x >= bbox.maxX + EPS ||
    p.y <= bbox.minY - EPS ||
    p.y >= bbox.maxY + EPS
  ) {
    return false;
  }

  if (contour.entity.type === 'CIRCLE') {
    return dist(p, contour.entity.center) < contour.entity.radius - EPS;
  }

  const verts = contour.entity.vertices;
  const n = verts.length;

  // Reject points on boundary
  for (let i = 0; i < n; i++) {
    const p1 = verts[i];
    const p2 = verts[(i + 1) % n];
    if (pointToBulgedSegment(p, p1, p2, p1.bulge).distance <= EPS) {
      return false;
    }
  }

  // Exact winding number with minor-arc lens adjustment (zero approximation error)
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
    const p1 = verts[i];
    const p2 = verts[(i + 1) % n];
    const arc = bulgeToArc(p1, p2, p1.bulge);
    if (!arc) {
      addMinorSubArc(p1, p2, null);
    } else {
      const steps = Math.max(1, Math.ceil(Math.abs(arc.sweep) / (Math.PI / 2)));
      let prev: Point2D = p1;
      for (let k = 1; k <= steps; k++) {
        const ang = arc.startAngle + (arc.sweep * k) / steps;
        const next: Point2D =
          k === steps
            ? p2
            : {
                x: arc.center.x + arc.radius * Math.cos(ang),
                y: arc.center.y + arc.radius * Math.sin(ang),
              };
        addMinorSubArc(prev, next, arc);
        prev = next;
      }
    }
  }

  return Math.round(winding / TAU) !== 0;
}

function primsIntersect(a: RayPrim, b: RayPrim): boolean {
  if (a.kind === 'seg' && b.kind === 'seg') {
    const ax = a.p2.x - a.p1.x;
    const ay = a.p2.y - a.p1.y;
    const bx = b.p2.x - b.p1.x;
    const by = b.p2.y - b.p1.y;
    const denom = ax * by - ay * bx;
    if (Math.abs(denom) <= 1e-12) return false;
    const rx = b.p1.x - a.p1.x;
    const ry = b.p1.y - a.p1.y;
    const t = (rx * by - ry * bx) / denom;
    const u = (rx * ay - ry * ax) / denom;
    return t >= -1e-7 && t <= 1 + 1e-7 && u >= -1e-7 && u <= 1 + 1e-7;
  }

  if (a.kind === 'circ' && b.kind === 'circ') {
    const dx = b.center.x - a.center.x;
    const dy = b.center.y - a.center.y;
    const d = Math.hypot(dx, dy);
    if (d <= EPS) return Math.abs(a.radius - b.radius) <= EPS;
    if (d > a.radius + b.radius + EPS || d < Math.abs(a.radius - b.radius) - EPS) return false;
    const proj = (a.radius * a.radius - b.radius * b.radius + d * d) / (2 * d);
    const h2 = a.radius * a.radius - proj * proj;
    const ux = dx / d;
    const uy = dy / d;
    const mx = a.center.x + proj * ux;
    const my = a.center.y + proj * uy;
    const pts =
      h2 <= EPS * EPS
        ? [{ x: mx, y: my }]
        : (() => {
            const h = Math.sqrt(h2);
            return [
              { x: mx - h * uy, y: my + h * ux },
              { x: mx + h * uy, y: my - h * ux },
            ];
          })();
    return pts.some(pt => {
      const angA = normalizeAngle(Math.atan2(pt.y - a.center.y, pt.x - a.center.x));
      const angB = normalizeAngle(Math.atan2(pt.y - b.center.y, pt.x - b.center.x));
      return angleOnRayCirc(angA, a, ANG_TOL) && angleOnRayCirc(angB, b, ANG_TOL);
    });
  }

  const seg = a.kind === 'seg' ? a : (b as Extract<RayPrim, { kind: 'seg' }>);
  const circ = a.kind === 'circ' ? a : (b as Extract<RayPrim, { kind: 'circ' }>);
  const dx = seg.p2.x - seg.p1.x;
  const dy = seg.p2.y - seg.p1.y;
  const len = Math.hypot(dx, dy);
  if (len <= EPS) return false;
  const ux = dx / len;
  const uy = dy / len;
  const fx = seg.p1.x - circ.center.x;
  const fy = seg.p1.y - circ.center.y;
  const sMid = -(fx * ux + fy * uy);
  const hx = seg.p1.x + sMid * ux;
  const hy = seg.p1.y + sMid * uy;
  const dPerp = Math.hypot(hx - circ.center.x, hy - circ.center.y);
  if (dPerp > circ.radius + EPS) return false;

  const roots =
    dPerp >= circ.radius - EPS
      ? [sMid]
      : (() => {
          const half = Math.sqrt(Math.max(0, circ.radius * circ.radius - dPerp * dPerp));
          return [sMid - half, sMid + half];
        })();

  return roots.some(s => {
    if (s < -EPS || s > len + EPS) return false;
    const px = seg.p1.x + s * ux;
    const py = seg.p1.y + s * uy;
    const ang = normalizeAngle(Math.atan2(py - circ.center.y, px - circ.center.x));
    return angleOnRayCirc(ang, circ, ANG_TOL);
  });
}

function isContourStrictlyInside(
  inner: ClosedContourInfo,
  outer: ClosedContourInfo
): boolean {
  if (inner.id === outer.id) return false;
  if (inner.area >= outer.area - EPS) return false;

  // Quick bounding-box check
  if (
    inner.bbox.minX < outer.bbox.minX - EPS ||
    inner.bbox.maxX > outer.bbox.maxX + EPS ||
    inner.bbox.minY < outer.bbox.minY - EPS ||
    inner.bbox.maxY > outer.bbox.maxY + EPS
  ) {
    return false;
  }

  // Circle inside Circle exact fast path
  if (inner.entity.type === 'CIRCLE' && outer.entity.type === 'CIRCLE') {
    return (
      dist(inner.entity.center, outer.entity.center) + inner.entity.radius <
      outer.entity.radius - EPS
    );
  }

  // Every sample point of inner contour must lie strictly inside outer contour
  if (!inner.samplePoints.every(pt => pointStrictlyInsideContour(pt, outer))) {
    return false;
  }

  // And boundaries must not cross each other
  for (const pa of inner.prims) {
    for (const pb of outer.prims) {
      if (primsIntersect(pa, pb)) return false;
    }
  }

  return true;
}

export function measureNetArea(
  entities: CADEntity[],
  outerTargetOrPoint: string | Point2D
): NetAreaMeasurement {
  const contours = extractClosedContours(entities);
  let outer: ClosedContourInfo | undefined;

  if (typeof outerTargetOrPoint === 'string') {
    const raw = entities.find(e => e.id === outerTargetOrPoint);
    if (!raw) {
      throw new Error(`Không tìm thấy đối tượng '${outerTargetOrPoint}'.`);
    }
    if (!raw.visible) {
      throw new Error('Đối tượng đang bị ẩn, không thể tính diện tích.');
    }
    outer = contours.find(c => c.id === outerTargetOrPoint);
    if (!outer) {
      throw new Error(
        'Đối tượng được chọn chưa phải biên dạng kín hợp lệ (CIRCLE hoặc POLYLINE kín).'
      );
    }
  } else {
    if (!isValidPoint(outerTargetOrPoint)) {
      throw new Error('Tọa độ điểm chọn vùng diện tích không hợp lệ.');
    }
    const enclosing = contours.filter(c => pointStrictlyInsideContour(outerTargetOrPoint, c));
    if (enclosing.length === 0) {
      throw new Error('Không tìm thấy biên dạng kín nào bao quanh điểm đã chọn.');
    }
    enclosing.sort((a, b) => a.area - b.area);
    outer = enclosing[0];
  }

  const allEnclosed = contours.filter(c => isContourStrictlyInside(c, outer!));

  // Keep only depth-1 holes (not enclosed by another hole inside outer)
  const depth1Holes = allEnclosed.filter(
    candidate => !allEnclosed.some(other => isContourStrictlyInside(candidate, other))
  );

  const grossArea = outer.area;
  const holesArea = depth1Holes.reduce((sum, h) => sum + h.area, 0);
  const netArea = Math.max(0, grossArea - holesArea);
  const outerPerimeter = outer.perimeter;
  const holesPerimeter = depth1Holes.reduce((sum, h) => sum + h.perimeter, 0);
  const totalCutPerimeter = outerPerimeter + holesPerimeter;

  return {
    outerId: outer.id,
    grossArea,
    netArea,
    holesArea,
    holesCount: depth1Holes.length,
    holeIds: depth1Holes.map(h => h.id),
    outerPerimeter,
    holesPerimeter,
    totalCutPerimeter,
  };
}

// ---------------------------------------------------------------------------
// 5. LIST — structured entity inspection dump
// ---------------------------------------------------------------------------

export function formatEntityListReport(entity: CADEntity): EntityListReport {
  const style = rawStyle(entity as StyledEntity);
  const lines: string[] = [
    `Handle / ID: ${entity.id}`,
    `Type: ${entity.type}`,
    `Layer: ${entity.layer}`,
    `Color: ${style.color} | Linetype: ${style.lineType} | Lineweight: ${style.lineWeight}`,
    `State: ${entity.visible ? 'Visible' : 'Hidden'} · ${entity.locked ? 'Locked' : 'Unlocked'}`,
  ];

  let length = 0;
  let area = 0;
  let details: Record<string, unknown> = {};

  if (entity.type === 'LINE') {
    const m = measureDistance(entity.start, entity.end);
    length = m.distance;
    area = 0;
    details = {
      start: { ...entity.start },
      end: { ...entity.end },
      dx: m.dx,
      dy: m.dy,
      angleDeg: m.angleDeg,
    };
    lines.push(
      `Start: (${fmt(entity.start.x)}, ${fmt(entity.start.y)}) mm`,
      `End: (${fmt(entity.end.x)}, ${fmt(entity.end.y)}) mm`,
      `Length: ${fmt(length)} mm | ΔX: ${fmt(m.dx)} mm | ΔY: ${fmt(m.dy)} mm | Angle: ${fmt(m.angleDeg, 2)}°`
    );
  } else if (entity.type === 'CIRCLE') {
    length = TAU * entity.radius;
    area = Math.PI * entity.radius * entity.radius;
    details = {
      center: { ...entity.center },
      radius: entity.radius,
      diameter: entity.radius * 2,
      circumference: length,
    };
    lines.push(
      `Center: (${fmt(entity.center.x)}, ${fmt(entity.center.y)}) mm`,
      `Radius: ${fmt(entity.radius)} mm | Diameter: ${fmt(entity.radius * 2)} mm`,
      `Circumference: ${fmt(length)} mm | Area: ${fmt(area)} mm²`
    );
  } else if (entity.type === 'ARC') {
    const sweep = arcSweep(entity);
    const sweepDeg = radToDeg(sweep);
    const startAngleDeg = radToDeg(normalizeAngle(entity.startAngle));
    const endAngleDeg = radToDeg(normalizeAngle(entity.endAngle));
    const sp = arcPoint(entity, entity.startAngle);
    const ep = arcPoint(entity, entity.endAngle);
    length = entity.radius * sweep;
    area = 0;
    details = {
      center: { ...entity.center },
      radius: entity.radius,
      diameter: entity.radius * 2,
      startAngleDeg,
      endAngleDeg,
      sweepDeg,
      startPoint: sp,
      endPoint: ep,
    };
    lines.push(
      `Center: (${fmt(entity.center.x)}, ${fmt(entity.center.y)}) mm`,
      `Radius: ${fmt(entity.radius)} mm | Diameter: ${fmt(entity.radius * 2)} mm`,
      `Start Angle: ${fmt(startAngleDeg, 2)}° | End Angle: ${fmt(endAngleDeg, 2)}° | Sweep: ${fmt(sweepDeg, 2)}°`,
      `Start Point: (${fmt(sp.x)}, ${fmt(sp.y)}) mm | End Point: (${fmt(ep.x)}, ${fmt(ep.y)}) mm`,
      `Arc Length: ${fmt(length)} mm`
    );
  } else {
    const metrics = bulgedPolygonSignedAreaAndPerimeter(entity.vertices, entity.closed);
    length = metrics.perimeter;
    area = metrics.area;
    const bulges = entity.vertices
      .map((v, idx) => ({ index: idx, bulge: v.bulge ?? 0 }))
      .filter(b => Math.abs(b.bulge) > BULGE_EPS);
    details = {
      closed: entity.closed,
      vertexCount: entity.vertices.length,
      bulgeCount: bulges.length,
      bulges,
      vertices: entity.vertices.map(v => ({
        x: v.x,
        y: v.y,
        ...(v.bulge !== undefined ? { bulge: v.bulge } : {}),
      })),
    };
    lines.push(
      `Topology: ${entity.closed ? 'Closed' : 'Open'} · ${entity.vertices.length} vertices · ${bulges.length} bulged arcs`,
      `${entity.closed ? 'Perimeter' : 'Length'}: ${fmt(length)} mm${entity.closed ? ` | Area: ${fmt(area)} mm²` : ''}`
    );
    for (let i = 0; i < entity.vertices.length; i++) {
      const v = entity.vertices[i];
      const bulgeNote =
        v.bulge !== undefined && Math.abs(v.bulge) > BULGE_EPS
          ? ` | bulge = ${v.bulge.toFixed(6)}`
          : '';
      lines.push(`  V${i}: (${fmt(v.x)}, ${fmt(v.y)}) mm${bulgeNote}`);
    }
  }

  return {
    id: entity.id,
    type: entity.type,
    layer: entity.layer,
    color: style.color,
    lineType: style.lineType,
    lineWeight: style.lineWeight,
    visible: entity.visible,
    locked: entity.locked,
    length,
    area,
    details,
    lines,
  };
}

// ---------------------------------------------------------------------------
// 6. ID — WCS coordinate readout
// ---------------------------------------------------------------------------

export function formatIdPoint(p: Point2D): IdPointReport {
  if (!isValidPoint(p)) {
    throw new Error('Tọa độ điểm ID không hợp lệ.');
  }
  return {
    x: p.x,
    y: p.y,
    z: 0,
    text: `X = ${fmt(p.x)} mm, Y = ${fmt(p.y)} mm, Z = 0.000 mm`,
  };
}
