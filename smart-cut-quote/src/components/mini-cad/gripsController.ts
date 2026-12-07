import type {
  ArcEntity,
  CADEntity,
  CircleEntity,
  LineEntity,
  Point2D,
  PolylineEntity,
} from '../../lib/dxf-editor/types';
import { arcPoint, arcSweep, solveCurve } from './curveGeometry';
import { effectiveEntity, getLayerDocument, type LayerDocument } from './layerDocument';
import { asAnyCadEntity, asStoreCadEntity } from './cadEntities';
import {
  createCubicSpline,
  createNormalizedEllipse,
  ellipseMinorAxis,
  ellipseRadii,
  isFullEllipse,
} from './ellipseSplineGeometry';
import { computeDimensionGeometry, createMLeaderEntity } from './annotationEngine';
import { computeHatchBoundingBox } from './hatchEngine';
import { stretchPolylineSegment } from './plineFenceBoundary';

export const GRIP_EPS = 1e-7;
export const GRIP_NOOP_TOL = 1e-9;
export const GRIP_ANG_TOL = 1e-9;
export const GRIP_ARC_SWEEP_MIN = 1e-4;
export const GRIP_ARC_SWEEP_MAX = 2 * Math.PI - 1e-4;
export const GRIP_COORD_LIMIT = 1e6;
export const MAX_GRIP_SELECTION = 50;

export type GripKind =
  | 'start'
  | 'end'
  | 'midpoint'
  | 'center'
  | 'quadrant'
  | 'vertex'
  | 'seg-mid'
  | 'arc-mid'
  | 'origin'
  | 'direction'
  | 'position'
  | 'def1'
  | 'def2'
  | 'text'
  | 'arrow'
  | 'landing';

export interface GripHandle {
  id: string;
  entityId: string;
  kind: GripKind;
  index?: number;
  point: Point2D;
}

export interface HotGripState {
  grip: GripHandle;
  entitySnapshot: CADEntity;
  basePoint: Point2D;
}

export interface ColdGripsContext {
  entities: ReadonlyMap<string, CADEntity>;
  selectedIds: ReadonlySet<string>;
  activeTool: string;
  modalOpen?: boolean;
  layerDoc?: LayerDocument;
  isVisible?: (entity: CADEntity) => boolean;
}

export type GripApplyResult =
  | { ok: true; entity: CADEntity; noOp: boolean }
  | { ok: false; error: string };

type BulgedVertex = Point2D & { bulge?: number };

function isValidPoint(p: Point2D): boolean {
  return (
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    Math.abs(p.x) <= GRIP_COORD_LIMIT &&
    Math.abs(p.y) <= GRIP_COORD_LIMIT
  );
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Exact midpoint of a polyline segment from `p1` to `p2` with optional DXF bulge `b = tan(Δθ / 4)`.
 * Sagitta offset lies along the right-hand chord normal: `m + (b / 2) * (dy, -dx)`.
 */
export function bulgeSegmentMidpoint(p1: Point2D, p2: Point2D, bulge = 0): Point2D {
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  if (!Number.isFinite(bulge) || Math.abs(bulge) <= GRIP_ANG_TOL) {
    return { x: mx, y: my };
  }
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  if (Math.hypot(dx, dy) <= GRIP_EPS) {
    return { x: mx, y: my };
  }
  return {
    x: mx + (bulge * dy) / 2,
    y: my - (bulge * dx) / 2,
  };
}

function isEntityGripEligible(
  entity: CADEntity,
  layerDoc?: LayerDocument,
  isVisible?: (entity: CADEntity) => boolean,
): boolean {
  const effective = layerDoc ? effectiveEntity(entity, layerDoc) : entity;
  if (!effective.visible || effective.locked || entity.locked || !entity.visible) {
    return false;
  }
  if (isVisible && !isVisible(entity)) {
    return false;
  }
  return true;
}

/**
 * Computes cold grip handles for a single entity, enforcing locked/xref/visibility guards.
 */
export function computeEntityGrips(
  entity: CADEntity,
  layerDoc?: LayerDocument,
  isVisible?: (entity: CADEntity) => boolean,
): GripHandle[] {
  if (!isEntityGripEligible(entity, layerDoc, isVisible)) {
    return [];
  }

  switch (entity.type) {
    case 'LINE': {
      const line: LineEntity = entity;
      if (!isValidPoint(line.start) || !isValidPoint(line.end)) return [];
      return [
        { id: `${line.id}:start`, entityId: line.id, kind: 'start', point: { x: line.start.x, y: line.start.y } },
        { id: `${line.id}:end`, entityId: line.id, kind: 'end', point: { x: line.end.x, y: line.end.y } },
        {
          id: `${line.id}:midpoint`,
          entityId: line.id,
          kind: 'midpoint',
          point: { x: (line.start.x + line.end.x) / 2, y: (line.start.y + line.end.y) / 2 },
        },
      ];
    }

    case 'CIRCLE': {
      const circle: CircleEntity = entity;
      if (!isValidPoint(circle.center) || !Number.isFinite(circle.radius) || circle.radius <= GRIP_EPS) {
        return [];
      }
      const { x: cx, y: cy } = circle.center;
      const r = circle.radius;
      return [
        { id: `${circle.id}:center`, entityId: circle.id, kind: 'center', point: { x: cx, y: cy } },
        { id: `${circle.id}:quadrant:0`, entityId: circle.id, kind: 'quadrant', index: 0, point: { x: cx + r, y: cy } },
        { id: `${circle.id}:quadrant:1`, entityId: circle.id, kind: 'quadrant', index: 1, point: { x: cx, y: cy + r } },
        { id: `${circle.id}:quadrant:2`, entityId: circle.id, kind: 'quadrant', index: 2, point: { x: cx - r, y: cy } },
        { id: `${circle.id}:quadrant:3`, entityId: circle.id, kind: 'quadrant', index: 3, point: { x: cx, y: cy - r } },
      ];
    }

    case 'ARC': {
      const arc: ArcEntity = entity;
      if (
        !isValidPoint(arc.center) ||
        !Number.isFinite(arc.radius) ||
        arc.radius <= GRIP_EPS ||
        !Number.isFinite(arc.startAngle) ||
        !Number.isFinite(arc.endAngle)
      ) {
        return [];
      }
      const sweep = arcSweep(arc);
      if (!Number.isFinite(sweep) || sweep <= GRIP_ANG_TOL) return [];
      const midAngle = arc.startAngle + sweep / 2;
      return [
        { id: `${arc.id}:center`, entityId: arc.id, kind: 'center', point: { x: arc.center.x, y: arc.center.y } },
        { id: `${arc.id}:start`, entityId: arc.id, kind: 'start', point: arcPoint(arc, arc.startAngle) },
        { id: `${arc.id}:end`, entityId: arc.id, kind: 'end', point: arcPoint(arc, arc.endAngle) },
        { id: `${arc.id}:arc-mid`, entityId: arc.id, kind: 'arc-mid', point: arcPoint(arc, midAngle) },
      ];
    }

    case 'POLYLINE': {
      const poly: PolylineEntity = entity;
      const verts = poly.vertices;
      if (!verts.length || verts.some(v => !isValidPoint(v))) return [];
      const grips: GripHandle[] = [];
      for (let i = 0; i < verts.length; i += 1) {
        grips.push({
          id: `${poly.id}:vertex:${i}`,
          entityId: poly.id,
          kind: 'vertex',
          index: i,
          point: { x: verts[i].x, y: verts[i].y },
        });
      }
      const segCount = verts.length < 2 ? 0 : poly.closed ? verts.length : verts.length - 1;
      for (let i = 0; i < segCount; i += 1) {
        const p1 = verts[i] as BulgedVertex;
        const p2 = verts[(i + 1) % verts.length];
        const bulge = p1.bulge ?? 0;
        grips.push({
          id: `${poly.id}:seg-mid:${i}`,
          entityId: poly.id,
          kind: 'seg-mid',
          index: i,
          point: bulgeSegmentMidpoint(p1, p2, bulge),
        });
      }
      return grips;
    }

    default: {
      const anyEntity = asAnyCadEntity(entity);
      if (anyEntity.type === 'ELLIPSE') {
        if (!isValidPoint(anyEntity.center)) return [];
        const { a, b } = ellipseRadii(anyEntity);
        if (!Number.isFinite(a) || a <= GRIP_EPS || !Number.isFinite(b) || b <= GRIP_EPS) return [];
        const minor = ellipseMinorAxis(anyEntity);
        const { x: cx, y: cy } = anyEntity.center;
        return [
          { id: `${anyEntity.id}:center`, entityId: anyEntity.id, kind: 'center', point: { x: cx, y: cy } },
          {
            id: `${anyEntity.id}:quadrant:0`,
            entityId: anyEntity.id,
            kind: 'quadrant',
            index: 0,
            point: { x: cx + anyEntity.majorAxis.x, y: cy + anyEntity.majorAxis.y },
          },
          {
            id: `${anyEntity.id}:quadrant:1`,
            entityId: anyEntity.id,
            kind: 'quadrant',
            index: 1,
            point: { x: cx + minor.x, y: cy + minor.y },
          },
          {
            id: `${anyEntity.id}:quadrant:2`,
            entityId: anyEntity.id,
            kind: 'quadrant',
            index: 2,
            point: { x: cx - anyEntity.majorAxis.x, y: cy - anyEntity.majorAxis.y },
          },
          {
            id: `${anyEntity.id}:quadrant:3`,
            entityId: anyEntity.id,
            kind: 'quadrant',
            index: 3,
            point: { x: cx - minor.x, y: cy - minor.y },
          },
        ];
      }
      if (anyEntity.type === 'SPLINE') {
        const pts =
          Array.isArray(anyEntity.fitPoints) && anyEntity.fitPoints.length >= 3
            ? anyEntity.fitPoints
            : anyEntity.controlPoints;
        if (!pts.length || pts.some(p => !isValidPoint(p))) return [];
        return pts.map((p, i) => ({
          id: `${anyEntity.id}:vertex:${i}`,
          entityId: anyEntity.id,
          kind: 'vertex' as const,
          index: i,
          point: { x: p.x, y: p.y },
        }));
      }
      if (anyEntity.type === 'XLINE' || anyEntity.type === 'RAY') {
        const len = Math.hypot(anyEntity.direction.x, anyEntity.direction.y);
        if (!isValidPoint(anyEntity.origin) || len <= GRIP_EPS) return [];
        const ux = anyEntity.direction.x / len;
        const uy = anyEntity.direction.y / len;
        const dirPoint = { x: anyEntity.origin.x + ux * 20, y: anyEntity.origin.y + uy * 20 };
        if (!isValidPoint(dirPoint)) return [];
        return [
          {
            id: `${anyEntity.id}:origin`,
            entityId: anyEntity.id,
            kind: 'origin',
            point: { x: anyEntity.origin.x, y: anyEntity.origin.y },
          },
          {
            id: `${anyEntity.id}:direction`,
            entityId: anyEntity.id,
            kind: 'direction',
            point: dirPoint,
          },
        ];
      }
      if (anyEntity.type === 'TEXT' || anyEntity.type === 'MTEXT') {
        if (!isValidPoint(anyEntity.position)) return [];
        return [
          {
            id: `${anyEntity.id}:position`,
            entityId: anyEntity.id,
            kind: 'position',
            point: { x: anyEntity.position.x, y: anyEntity.position.y },
          },
        ];
      }
      if (anyEntity.type === 'DIMENSION') {
        const grips: GripHandle[] = [];
        if (isValidPoint(anyEntity.defPoint1)) {
          grips.push({
            id: `${anyEntity.id}:def1`,
            entityId: anyEntity.id,
            kind: 'def1',
            point: { x: anyEntity.defPoint1.x, y: anyEntity.defPoint1.y },
          });
        }
        if (anyEntity.defPoint2 && isValidPoint(anyEntity.defPoint2)) {
          grips.push({
            id: `${anyEntity.id}:def2`,
            entityId: anyEntity.id,
            kind: 'def2',
            point: { x: anyEntity.defPoint2.x, y: anyEntity.defPoint2.y },
          });
        }
        if (isValidPoint(anyEntity.textPosition)) {
          grips.push({
            id: `${anyEntity.id}:text`,
            entityId: anyEntity.id,
            kind: 'text',
            point: { x: anyEntity.textPosition.x, y: anyEntity.textPosition.y },
          });
        }
        return grips;
      }
      if (anyEntity.type === 'MLEADER') {
        const grips: GripHandle[] = [];
        if (anyEntity.vertices[0] && isValidPoint(anyEntity.vertices[0])) {
          grips.push({
            id: `${anyEntity.id}:arrow`,
            entityId: anyEntity.id,
            kind: 'arrow',
            point: { x: anyEntity.vertices[0].x, y: anyEntity.vertices[0].y },
          });
        }
        if (anyEntity.vertices[1] && isValidPoint(anyEntity.vertices[1])) {
          grips.push({
            id: `${anyEntity.id}:landing`,
            entityId: anyEntity.id,
            kind: 'landing',
            point: { x: anyEntity.vertices[1].x, y: anyEntity.vertices[1].y },
          });
        }
        return grips;
      }
      if (anyEntity.type === 'HATCH') {
        const bb = computeHatchBoundingBox(anyEntity);
        if (!Number.isFinite(bb.minX) || !Number.isFinite(bb.maxX)) return [];
        const center: Point2D = { x: (bb.minX + bb.maxX) / 2, y: (bb.minY + bb.maxY) / 2 };
        if (!isValidPoint(center)) return [];
        return [
          {
            id: `${anyEntity.id}:center`,
            entityId: anyEntity.id,
            kind: 'center',
            point: center,
          },
        ];
      }
      if (anyEntity.type === 'INSERT') {
        if (!isValidPoint(anyEntity.position)) return [];
        return [
          {
            id: `${anyEntity.id}:position`,
            entityId: anyEntity.id,
            kind: 'position',
            point: { x: anyEntity.position.x, y: anyEntity.position.y },
          },
        ];
      }
      if (anyEntity.type === 'CENTERMARK') {
        if (!isValidPoint(anyEntity.center) || !Number.isFinite(anyEntity.radius) || anyEntity.radius <= GRIP_EPS) {
          return [];
        }
        return [
          {
            id: `${anyEntity.id}:center`,
            entityId: anyEntity.id,
            kind: 'center',
            point: { x: anyEntity.center.x, y: anyEntity.center.y },
          },
        ];
      }
      if (anyEntity.type === 'CENTERLINE') {
        if (!isValidPoint(anyEntity.start) || !isValidPoint(anyEntity.end)) return [];
        return [
          { id: `${anyEntity.id}:start`, entityId: anyEntity.id, kind: 'start', point: { x: anyEntity.start.x, y: anyEntity.start.y } },
          { id: `${anyEntity.id}:end`, entityId: anyEntity.id, kind: 'end', point: { x: anyEntity.end.x, y: anyEntity.end.y } },
          {
            id: `${anyEntity.id}:midpoint`,
            entityId: anyEntity.id,
            kind: 'midpoint',
            point: {
              x: (anyEntity.start.x + anyEntity.end.x) / 2,
              y: (anyEntity.start.y + anyEntity.end.y) / 2,
            },
          },
        ];
      }
      return [];
    }
  }
}

/**
 * Computes Cold Grips for the current idle SELECT selection (1..50 entities).
 * Invisible, locked, Locked-layer, or External (xref) entities emit zero grips.
 */
export function computeColdGrips(context: ColdGripsContext): GripHandle[] {
  if (context.activeTool !== 'select' || context.modalOpen) {
    return [];
  }
  const { selectedIds, entities } = context;
  if (selectedIds.size < 1 || selectedIds.size > MAX_GRIP_SELECTION) {
    return [];
  }

  const layerDoc =
    context.layerDoc ??
    (entities instanceof Map ? getLayerDocument(entities as Map<string, CADEntity>) : undefined);

  const grips: GripHandle[] = [];
  for (const id of selectedIds) {
    const entity = entities.get(id);
    if (!entity) continue;
    grips.push(...computeEntityGrips(entity, layerDoc, context.isVisible));
  }
  return grips;
}

/**
 * Picks the closest cold grip within `aperturePx` CSS pixels of `worldPoint`.
 */
export function pickColdGrip(
  grips: readonly GripHandle[],
  worldPoint: Point2D,
  zoom: number,
  aperturePx = 8,
): GripHandle | null {
  if (
    !grips.length ||
    !Number.isFinite(worldPoint.x) ||
    !Number.isFinite(worldPoint.y) ||
    !Number.isFinite(zoom) ||
    zoom <= 0 ||
    !Number.isFinite(aperturePx) ||
    aperturePx < 0
  ) {
    return null;
  }

  let best: GripHandle | null = null;
  let bestDistPx = Infinity;

  for (const grip of grips) {
    const distPx = dist(grip.point, worldPoint) * zoom;
    if (distPx <= aperturePx && distPx < bestDistPx - 1e-9) {
      bestDistPx = distPx;
      best = grip;
    }
  }

  return best;
}

function validatePolylineSegments(vertices: readonly Point2D[], closed: boolean): boolean {
  if (vertices.length < 2) return false;
  if (vertices.some(v => !isValidPoint(v))) return false;
  const segCount = closed ? vertices.length : vertices.length - 1;
  for (let i = 0; i < segCount; i += 1) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    if (dist(a, b) <= GRIP_EPS) return false;
  }
  return true;
}

/**
 * Applies a hot grip drag target to `entity`, preserving id/layer/style/metadata.
 * Returns `{ ok: true, entity, noOp: true }` when displacement is `<= 1e-9 mm`.
 */
export function applyGripTarget(entity: CADEntity, grip: GripHandle, target: Point2D): GripApplyResult {
  if (grip.entityId !== entity.id) {
    return { ok: false, error: 'Grip không khớp với đối tượng mục tiêu.' };
  }
  if (!isValidPoint(target)) {
    return { ok: false, error: 'Tọa độ đích vượt quá giới hạn ±1.000.000 mm hoặc không hợp lệ.' };
  }
  if (dist(grip.point, target) <= GRIP_NOOP_TOL) {
    return { ok: true, entity, noOp: true };
  }

  switch (entity.type) {
    case 'LINE': {
      if (grip.kind === 'start') {
        const start: Point2D = { x: target.x, y: target.y };
        if (dist(start, entity.end) <= GRIP_EPS) {
          return { ok: false, error: 'Chiều dài đoạn thẳng sau khi kéo phải > 1e-7 mm.' };
        }
        return { ok: true, entity: { ...entity, start }, noOp: false };
      }
      if (grip.kind === 'end') {
        const end: Point2D = { x: target.x, y: target.y };
        if (dist(entity.start, end) <= GRIP_EPS) {
          return { ok: false, error: 'Chiều dài đoạn thẳng sau khi kéo phải > 1e-7 mm.' };
        }
        return { ok: true, entity: { ...entity, end }, noOp: false };
      }
      if (grip.kind === 'midpoint') {
        const dx = target.x - grip.point.x;
        const dy = target.y - grip.point.y;
        const start: Point2D = { x: entity.start.x + dx, y: entity.start.y + dy };
        const end: Point2D = { x: entity.end.x + dx, y: entity.end.y + dy };
        if (!isValidPoint(start) || !isValidPoint(end)) {
          return { ok: false, error: 'Đoạn thẳng sau khi di chuyển vượt giới hạn ±1.000.000 mm.' };
        }
        if (dist(start, end) <= GRIP_EPS) {
          return { ok: false, error: 'Chiều dài đoạn thẳng sau khi kéo phải > 1e-7 mm.' };
        }
        return { ok: true, entity: { ...entity, start, end }, noOp: false };
      }
      return { ok: false, error: 'Loại grip không hỗ trợ cho LINE.' };
    }

    case 'CIRCLE': {
      if (grip.kind === 'center') {
        const center: Point2D = { x: target.x, y: target.y };
        if (!Number.isFinite(entity.radius) || entity.radius <= GRIP_EPS || entity.radius > GRIP_COORD_LIMIT) {
          return { ok: false, error: 'Bán kính đường tròn phải > 1e-7 và ≤ 1.000.000 mm.' };
        }
        return { ok: true, entity: { ...entity, center }, noOp: false };
      }
      if (grip.kind === 'quadrant') {
        const radius = dist(entity.center, target);
        if (!Number.isFinite(radius) || radius <= GRIP_EPS || radius > GRIP_COORD_LIMIT) {
          return { ok: false, error: 'Bán kính đường tròn phải > 1e-7 và ≤ 1.000.000 mm.' };
        }
        if (Math.abs(radius - entity.radius) <= GRIP_NOOP_TOL) {
          return { ok: true, entity, noOp: true };
        }
        return { ok: true, entity: { ...entity, radius }, noOp: false };
      }
      return { ok: false, error: 'Loại grip không hỗ trợ cho CIRCLE.' };
    }

    case 'ARC': {
      if (grip.kind === 'center') {
        const center: Point2D = { x: target.x, y: target.y };
        const sweep = arcSweep(entity);
        if (
          !Number.isFinite(entity.radius) ||
          entity.radius <= GRIP_EPS ||
          entity.radius > GRIP_COORD_LIMIT ||
          !Number.isFinite(sweep) ||
          sweep <= GRIP_ARC_SWEEP_MIN ||
          sweep >= GRIP_ARC_SWEEP_MAX
        ) {
          return { ok: false, error: 'Cung tròn không hợp lệ.' };
        }
        return { ok: true, entity: { ...entity, center }, noOp: false };
      }

      if (grip.kind === 'start' || grip.kind === 'arc-mid' || grip.kind === 'end') {
        const sweep0 = arcSweep(entity);
        const origStart = arcPoint(entity, entity.startAngle);
        const origMid = arcPoint(entity, entity.startAngle + sweep0 / 2);
        const origEnd = arcPoint(entity, entity.endAngle);

        const nextPoints: Point2D[] =
          grip.kind === 'start'
            ? [target, origMid, origEnd]
            : grip.kind === 'arc-mid'
              ? [origStart, target, origEnd]
              : [origStart, origMid, target];

        const solved = solveCurve('arc3p', nextPoints);
        if (!solved || solved.geometry.type !== 'ARC') {
          return { ok: false, error: 'Cung tròn 3 điểm không hợp lệ (thẳng hàng, trùng điểm hoặc vượt giới hạn).' };
        }

        const { center, radius, startAngle, endAngle } = solved.geometry;
        const nextSweep = arcSweep({ startAngle, endAngle });
        if (
          !isValidPoint(center) ||
          !Number.isFinite(radius) ||
          radius <= GRIP_EPS ||
          radius > GRIP_COORD_LIMIT ||
          !Number.isFinite(nextSweep) ||
          nextSweep <= GRIP_ARC_SWEEP_MIN ||
          nextSweep >= GRIP_ARC_SWEEP_MAX
        ) {
          return { ok: false, error: 'Bán kính hoặc góc quét cung tròn vượt giới hạn cho phép.' };
        }

        return {
          ok: true,
          entity: { ...entity, center, radius, startAngle, endAngle },
          noOp: false,
        };
      }

      return { ok: false, error: 'Loại grip không hỗ trợ cho ARC.' };
    }

    case 'POLYLINE': {
      const verts = entity.vertices;
      const n = verts.length;
      if (n < 2) {
        return { ok: false, error: 'Polyline cần ít nhất 2 đỉnh.' };
      }

      if (grip.kind === 'vertex') {
        const idx = grip.index;
        if (idx === undefined || !Number.isInteger(idx) || idx < 0 || idx >= n) {
          return { ok: false, error: 'Chỉ số đỉnh Polyline không hợp lệ.' };
        }
        const nextVertices = verts.map((v, i) =>
          i === idx ? { ...v, x: target.x, y: target.y } : { ...v },
        );
        if (!validatePolylineSegments(nextVertices, entity.closed)) {
          return { ok: false, error: 'Các đỉnh liền kề của Polyline không được trùng nhau (≤ 1e-7 mm) hoặc vượt ±1.000.000 mm.' };
        }
        return { ok: true, entity: { ...entity, vertices: nextVertices }, noOp: false };
      }

      if (grip.kind === 'seg-mid') {
        const idx = grip.index;
        const segCount = entity.closed ? n : n - 1;
        if (idx === undefined || !Number.isInteger(idx) || idx < 0 || idx >= segCount) {
          return { ok: false, error: 'Chỉ số đoạn Polyline không hợp lệ.' };
        }
        try {
          const stretched = stretchPolylineSegment(entity, idx, target);
          return { ok: true, entity: stretched, noOp: false };
        } catch (cause) {
          return { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
        }
      }

      return { ok: false, error: 'Loại grip không hỗ trợ cho POLYLINE.' };
    }

    default: {
      const anyEntity = asAnyCadEntity(entity);
      if (anyEntity.type === 'ELLIPSE') {
        if (grip.kind === 'center') {
          return {
            ok: true,
            entity: asStoreCadEntity({ ...anyEntity, center: { x: target.x, y: target.y } }),
            noOp: false,
          };
        }
        if (grip.kind === 'quadrant') {
          const full = isFullEllipse(anyEntity);
          const { b } = ellipseRadii(anyEntity);
          try {
            const idx = grip.index ?? 0;
            const next =
              idx === 0 || idx === 2
                ? createNormalizedEllipse({
                    id: anyEntity.id,
                    center: anyEntity.center,
                    axis1EndpointOrLen:
                      idx === 0
                        ? target
                        : { x: 2 * anyEntity.center.x - target.x, y: 2 * anyEntity.center.y - target.y },
                    axis2Len: b,
                    ...(full ? {} : { startParam: anyEntity.startParam, endParam: anyEntity.endParam }),
                    layer: anyEntity.layer,
                    color: anyEntity.color,
                    lineType: anyEntity.lineType,
                    lineWeight: anyEntity.lineWeight,
                    visible: anyEntity.visible,
                    locked: anyEntity.locked,
                    cncIntent: anyEntity.cncIntent,
                  })
                : createNormalizedEllipse({
                    id: anyEntity.id,
                    center: anyEntity.center,
                    axis1EndpointOrLen: {
                      x: anyEntity.center.x + anyEntity.majorAxis.x,
                      y: anyEntity.center.y + anyEntity.majorAxis.y,
                    },
                    axis2Len: dist(anyEntity.center, target),
                    ...(full ? {} : { startParam: anyEntity.startParam, endParam: anyEntity.endParam }),
                    layer: anyEntity.layer,
                    color: anyEntity.color,
                    lineType: anyEntity.lineType,
                    lineWeight: anyEntity.lineWeight,
                    visible: anyEntity.visible,
                    locked: anyEntity.locked,
                    cncIntent: anyEntity.cncIntent,
                  });
            return { ok: true, entity: asStoreCadEntity(next), noOp: false };
          } catch (cause) {
            return { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
          }
        }
        return { ok: false, error: 'Loại grip không hỗ trợ cho ELLIPSE.' };
      }

      if (anyEntity.type === 'SPLINE') {
        if (grip.kind === 'vertex') {
          const hasFit = Array.isArray(anyEntity.fitPoints) && anyEntity.fitPoints.length >= 3;
          const pts = hasFit ? anyEntity.fitPoints! : anyEntity.controlPoints;
          const idx = grip.index;
          if (idx === undefined || !Number.isInteger(idx) || idx < 0 || idx >= pts.length) {
            return { ok: false, error: 'Chỉ số điểm SPLINE không hợp lệ.' };
          }
          const nextPts = pts.map((p, i) => (i === idx ? { x: target.x, y: target.y } : { x: p.x, y: p.y }));
          try {
            const next = createCubicSpline({
              id: anyEntity.id,
              points: nextPts,
              method: hasFit ? 'fit' : 'cv',
              closed: anyEntity.closed,
              layer: anyEntity.layer,
              color: anyEntity.color,
              lineType: anyEntity.lineType,
              lineWeight: anyEntity.lineWeight,
              visible: anyEntity.visible,
              locked: anyEntity.locked,
              cncIntent: anyEntity.cncIntent,
            });
            return { ok: true, entity: asStoreCadEntity(next), noOp: false };
          } catch (cause) {
            return { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
          }
        }
        return { ok: false, error: 'Loại grip không hỗ trợ cho SPLINE.' };
      }

      if (anyEntity.type === 'XLINE' || anyEntity.type === 'RAY') {
        if (grip.kind === 'origin') {
          return {
            ok: true,
            entity: asStoreCadEntity({ ...anyEntity, origin: { x: target.x, y: target.y } }),
            noOp: false,
          };
        }
        if (grip.kind === 'direction') {
          const dx = target.x - anyEntity.origin.x;
          const dy = target.y - anyEntity.origin.y;
          const len = Math.hypot(dx, dy);
          if (!Number.isFinite(len) || len <= GRIP_EPS) {
            return { ok: false, error: 'Điểm hướng không được trùng điểm gốc của đường dựng.' };
          }
          return {
            ok: true,
            entity: asStoreCadEntity({ ...anyEntity, direction: { x: dx / len, y: dy / len } }),
            noOp: false,
          };
        }
        return { ok: false, error: `Loại grip không hỗ trợ cho ${anyEntity.type}.` };
      }

      if (anyEntity.type === 'TEXT' || anyEntity.type === 'MTEXT') {
        if (grip.kind === 'position') {
          return {
            ok: true,
            entity: asStoreCadEntity({ ...anyEntity, position: { x: target.x, y: target.y } }),
            noOp: false,
          };
        }
        return { ok: false, error: `Loại grip không hỗ trợ cho ${anyEntity.type}.` };
      }

      if (anyEntity.type === 'DIMENSION') {
        if (grip.kind === 'def1' || grip.kind === 'def2' || grip.kind === 'text') {
          const updated = {
            ...anyEntity,
            ...(grip.kind === 'def1' ? { defPoint1: { x: target.x, y: target.y } } : {}),
            ...(grip.kind === 'def2' ? { defPoint2: { x: target.x, y: target.y } } : {}),
            ...(grip.kind === 'text' ? { textPosition: { x: target.x, y: target.y } } : {}),
          };
          if (
            (updated.kind === 'linear' || updated.kind === 'aligned') &&
            updated.defPoint2 &&
            dist(updated.defPoint1, updated.defPoint2) <= GRIP_EPS
          ) {
            return { ok: false, error: 'Hai điểm gốc DIMENSION không được trùng nhau (≤ 1e-7 mm).' };
          }
          const geom = computeDimensionGeometry(updated);
          return {
            ok: true,
            entity: asStoreCadEntity({ ...updated, measurement: geom.measurement }),
            noOp: false,
          };
        }
        return { ok: false, error: 'Loại grip không hỗ trợ cho DIMENSION.' };
      }

      if (anyEntity.type === 'MLEADER') {
        if (grip.kind === 'arrow' || grip.kind === 'landing') {
          const arrowTip = grip.kind === 'arrow' ? { x: target.x, y: target.y } : anyEntity.vertices[0];
          const landingPoint =
            grip.kind === 'landing' ? { x: target.x, y: target.y } : anyEntity.vertices[1] ?? anyEntity.textPosition;
          if (!arrowTip || !landingPoint || dist(arrowTip, landingPoint) <= GRIP_EPS) {
            return { ok: false, error: 'Đầu mũi tên và điểm bẻ ngang MLEADER phải cách nhau > 1e-7 mm.' };
          }
          try {
            const rebuilt = createMLeaderEntity({
              id: anyEntity.id,
              arrowTip,
              landingPoint,
              text: anyEntity.text,
              height: anyEntity.height,
              arrowSize: anyEntity.arrowSize,
              layer: anyEntity.layer,
              color: anyEntity.color,
              lineType: anyEntity.lineType,
              lineWeight: anyEntity.lineWeight,
              visible: anyEntity.visible,
              locked: anyEntity.locked,
            });
            return { ok: true, entity: asStoreCadEntity(rebuilt), noOp: false };
          } catch (cause) {
            return { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
          }
        }
        return { ok: false, error: 'Loại grip không hỗ trợ cho MLEADER.' };
      }

      if (anyEntity.type === 'HATCH') {
        if (grip.kind === 'center') {
          const dx = target.x - grip.point.x;
          const dy = target.y - grip.point.y;
          const nextLoops = anyEntity.loops.map(loop => ({
            ...loop,
            vertices: loop.vertices.map(v => ({ ...v, x: v.x + dx, y: v.y + dy })),
          }));
          if (nextLoops.some(loop => loop.vertices.some(v => !isValidPoint(v)))) {
            return { ok: false, error: 'Vùng HATCH sau khi di chuyển vượt giới hạn ±1.000.000 mm.' };
          }
          return {
            ok: true,
            entity: asStoreCadEntity({ ...anyEntity, loops: nextLoops }),
            noOp: false,
          };
        }
        return { ok: false, error: 'Loại grip không hỗ trợ cho HATCH.' };
      }

      if (anyEntity.type === 'INSERT') {
        if (grip.kind === 'position') {
          return {
            ok: true,
            entity: asStoreCadEntity({ ...anyEntity, position: { x: target.x, y: target.y } }),
            noOp: false,
          };
        }
        return { ok: false, error: 'Loại grip không hỗ trợ cho INSERT.' };
      }

      if (anyEntity.type === 'CENTERMARK') {
        if (grip.kind === 'center') {
          return {
            ok: true,
            entity: asStoreCadEntity({ ...anyEntity, center: { x: target.x, y: target.y } }),
            noOp: false,
          };
        }
        return { ok: false, error: 'Loại grip không hỗ trợ cho CENTERMARK.' };
      }

      if (anyEntity.type === 'CENTERLINE') {
        if (grip.kind === 'start') {
          const start: Point2D = { x: target.x, y: target.y };
          if (dist(start, anyEntity.end) <= GRIP_EPS) {
            return { ok: false, error: 'Chiều dài CENTERLINE phải > 1e-7 mm.' };
          }
          return { ok: true, entity: asStoreCadEntity({ ...anyEntity, start }), noOp: false };
        }
        if (grip.kind === 'end') {
          const end: Point2D = { x: target.x, y: target.y };
          if (dist(anyEntity.start, end) <= GRIP_EPS) {
            return { ok: false, error: 'Chiều dài CENTERLINE phải > 1e-7 mm.' };
          }
          return { ok: true, entity: asStoreCadEntity({ ...anyEntity, end }), noOp: false };
        }
        if (grip.kind === 'midpoint') {
          const dx = target.x - grip.point.x;
          const dy = target.y - grip.point.y;
          const start: Point2D = { x: anyEntity.start.x + dx, y: anyEntity.start.y + dy };
          const end: Point2D = { x: anyEntity.end.x + dx, y: anyEntity.end.y + dy };
          if (!isValidPoint(start) || !isValidPoint(end)) {
            return { ok: false, error: 'CENTERLINE sau khi di chuyển vượt giới hạn ±1.000.000 mm.' };
          }
          return { ok: true, entity: asStoreCadEntity({ ...anyEntity, start, end }), noOp: false };
        }
        return { ok: false, error: 'Loại grip không hỗ trợ cho CENTERLINE.' };
      }

      return { ok: false, error: 'Đối tượng không hỗ trợ chỉnh sửa trực tiếp bằng grip.' };
    }
  }
}
