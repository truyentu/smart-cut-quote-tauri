import type { BoundingBox, CADEntity, Point2D, PolylineEntity } from '../../lib/dxf-editor/types';
import { useEditorStore } from '../../lib/dxf-editor/store';
import { angleOnArc, arcPoint } from './curveGeometry';
import { BULGE_EPS, angleOnBulgeArc, bulgeToArc, pointToBulgedSegment } from './bulgeGeometry';
import {
  asAnyCadEntity,
  asStoreCadEntity,
  getCadAuxDocument,
  type AnyCadEntity,
  type BlockDefinition,
} from './cadEntities';
import {
  ellipseBoundingBox,
  pointToEllipseDistance,
  pointToSplineDistance,
  sampleEllipsePoints,
  sampleSplinePoints,
  splineBoundingBox,
} from './ellipseSplineGeometry';
import { clipInfiniteGuideToViewport, pointToInfiniteGuide } from './xlineRayGeometry';
import {
  computeDimensionGeometry,
  computeMLeaderGeometry,
  computeTextBoundingBox,
  getTextBoundingCorners,
  pointToTextDistance,
} from './annotationEngine';
import {
  computeHatchBoundingBox,
  isPointInHatchRegion,
  sampleHatchLoopPolygon,
} from './hatchEngine';
import { computeInsertBoundingBox, expandInsertPrimitives } from './blockEngine';
import { computeCenterMarkSegments } from './selectSimilarDimChain';

const finite = (p: Point2D) => Number.isFinite(p.x) && Number.isFinite(p.y);

export function segments(entity: CADEntity): [Point2D, Point2D][] {
  if (entity.type === 'LINE') return [[entity.start, entity.end]];
  if (entity.type !== 'POLYLINE') return [];
  const points = entity.vertices;
  return points.flatMap((p, i) =>
    i + 1 < points.length
      ? [[p, points[i + 1]] as [Point2D, Point2D]]
      : entity.closed && points.length > 1
        ? [[p, points[0]] as [Point2D, Point2D]]
        : [],
  );
}

function segmentDistance(p: Point2D, a: Point2D, b: Point2D) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const t =
    length2 > 0
      ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2))
      : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

function polylineHasBulge(entity: PolylineEntity): boolean {
  return entity.vertices.some(
    v => v.bulge !== undefined && Number.isFinite(v.bulge) && Math.abs(v.bulge) > BULGE_EPS,
  );
}

function polylineDistance(point: Point2D, entity: PolylineEntity): number {
  const verts = entity.vertices;
  const n = verts.length;
  if (n < 2) return Infinity;
  const segCount = entity.closed ? n : n - 1;
  let minD = Infinity;
  for (let i = 0; i < segCount; i++) {
    const p1 = verts[i];
    const p2 = verts[(i + 1) % n];
    const d =
      p1.bulge !== undefined && Number.isFinite(p1.bulge) && Math.abs(p1.bulge) > BULGE_EPS
        ? pointToBulgedSegment(point, p1, p2, p1.bulge).distance
        : segmentDistance(point, p1, p2);
    if (d < minD) minD = d;
  }
  return minD;
}

function pointToBoxDistance(point: Point2D, box: BoundingBox): number {
  const dx = point.x < box.minX ? box.minX - point.x : point.x > box.maxX ? point.x - box.maxX : 0;
  const dy = point.y < box.minY ? box.minY - point.y : point.y > box.maxY ? point.y - box.maxY : 0;
  return Math.hypot(dx, dy);
}

function entityPickDistance(
  anyEntity: AnyCadEntity,
  point: Point2D,
  zoom: number,
  blocks: ReadonlyMap<string, BlockDefinition>,
  precision: number,
): number {
  const radial =
    anyEntity.type === 'ARC' || anyEntity.type === 'CIRCLE'
      ? Math.abs(Math.hypot(point.x - anyEntity.center.x, point.y - anyEntity.center.y) - anyEntity.radius)
      : Infinity;

  if (anyEntity.type === 'CIRCLE') return radial;
  if (anyEntity.type === 'ARC') {
    return Math.min(
      ...[anyEntity.startAngle, anyEntity.endAngle].map(a => {
        const p = arcPoint(anyEntity, a);
        return Math.hypot(point.x - p.x, point.y - p.y);
      }),
      angleOnArc(Math.atan2(point.y - anyEntity.center.y, point.x - anyEntity.center.x), anyEntity)
        ? radial
        : Infinity,
    );
  }
  if (anyEntity.type === 'POLYLINE') return polylineDistance(point, anyEntity);
  if (anyEntity.type === 'ELLIPSE') return pointToEllipseDistance(point, anyEntity).distance;
  if (anyEntity.type === 'SPLINE') return pointToSplineDistance(point, anyEntity).distance;
  if (anyEntity.type === 'XLINE' || anyEntity.type === 'RAY') {
    return pointToInfiniteGuide(point, anyEntity).distance;
  }
  if (anyEntity.type === 'TEXT' || anyEntity.type === 'MTEXT') {
    return pointToTextDistance(point, anyEntity);
  }
  if (anyEntity.type === 'DIMENSION') {
    const geom = computeDimensionGeometry(anyEntity, precision);
    let minD = Infinity;
    for (const [a, b] of geom.segments) {
      const d = segmentDistance(point, a, b);
      if (d < minD) minD = d;
    }
    for (const [a, b, c] of geom.arrows) {
      minD = Math.min(minD, segmentDistance(point, a, b), segmentDistance(point, b, c), segmentDistance(point, c, a));
    }
    const labelW = Math.max(geom.textHeight, Array.from(geom.labelText).length * geom.textHeight * 0.62);
    const labelBox: BoundingBox = {
      minX: geom.labelPosition.x - labelW / 2,
      maxX: geom.labelPosition.x + labelW / 2,
      minY: geom.labelPosition.y - geom.textHeight / 2,
      maxY: geom.labelPosition.y + geom.textHeight / 2,
    };
    return Math.min(minD, pointToBoxDistance(point, labelBox));
  }
  if (anyEntity.type === 'MLEADER') {
    const geom = computeMLeaderGeometry(anyEntity);
    let minD = Infinity;
    for (const [a, b] of geom.segments) {
      const d = segmentDistance(point, a, b);
      if (d < minD) minD = d;
    }
    const [a0, a1, a2] = geom.arrow;
    minD = Math.min(minD, segmentDistance(point, a0, a1), segmentDistance(point, a1, a2), segmentDistance(point, a2, a0));
    const maxChars = Math.max(1, ...geom.lines.map(l => Array.from(l).length));
    const textW = maxChars * geom.textHeight * 0.62;
    const textH = geom.textHeight + Math.max(0, geom.lines.length - 1) * geom.textHeight * 1.35;
    const textBox: BoundingBox = {
      minX: geom.textAlign === 'left' ? geom.textAnchor.x : geom.textAnchor.x - textW,
      maxX: geom.textAlign === 'left' ? geom.textAnchor.x + textW : geom.textAnchor.x,
      minY: geom.textAnchor.y - textH / 2,
      maxY: geom.textAnchor.y + textH / 2,
    };
    return Math.min(minD, pointToBoxDistance(point, textBox));
  }
  if (anyEntity.type === 'HATCH') {
    // Slightly above 0 so exact stroke hits on boundary curves win ties, while interior clicks pick HATCH cleanly.
    return isPointInHatchRegion(point, anyEntity) ? 1e-4 / zoom : Infinity;
  }
  if (anyEntity.type === 'CENTERMARK') {
    const segs = computeCenterMarkSegments(anyEntity);
    return segs.length ? Math.min(...segs.map(([a, b]) => segmentDistance(point, a, b))) : Infinity;
  }
  if (anyEntity.type === 'CENTERLINE') {
    return segmentDistance(point, anyEntity.start, anyEntity.end);
  }
  if (anyEntity.type === 'INSERT') {
    const expanded = expandInsertPrimitives(anyEntity, blocks);
    let minD = Infinity;
    for (const prim of expanded) {
      if (!prim.visible) continue;
      const d = entityPickDistance(prim, point, zoom, blocks, precision);
      if (d < minD) minD = d;
    }
    return minD;
  }
  const segs = segments(asStoreCadEntity(anyEntity));
  return segs.length ? Math.min(...segs.map(([a, b]) => segmentDistance(point, a, b))) : Infinity;
}

/** Analytical stroke picking; reverse draw order wins ties. Radius is CSS pixels. */
export function pickEntity(
  entities: CADEntity[],
  point: Point2D,
  zoom: number,
  blocks?: ReadonlyMap<string, BlockDefinition>,
): string | null {
  if (!finite(point) || !Number.isFinite(zoom) || zoom <= 0) return null;
  const aux = getCadAuxDocument(useEditorStore.getState().entities);
  const resolvedBlocks = blocks ?? aux.blocks;
  const precision = aux.units.precision;
  let best = 6 / zoom;
  let id: string | null = null;
  for (const entity of entities) {
    if (!entity.visible) continue;
    const distance = entityPickDistance(asAnyCadEntity(entity), point, zoom, resolvedBlocks, precision);
    if (Number.isFinite(distance) && distance <= best) {
      best = distance;
      id = entity.id;
    }
  }
  return id;
}

/** Window contains whole geometry; crossing intersects strokes, including a closing edge and bulged arcs. */
export function regionEntities(
  entities: CADEntity[],
  start: Point2D,
  end: Point2D,
  blocks?: ReadonlyMap<string, BlockDefinition>,
): string[] {
  if (!finite(start) || !finite(end)) return [];
  const aux = getCadAuxDocument(useEditorStore.getState().entities);
  const resolvedBlocks = blocks ?? aux.blocks;
  const precision = aux.units.precision;
  const min = { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) };
  const max = { x: Math.max(start.x, end.x), y: Math.max(start.y, end.y) };
  const inside = (p: Point2D) =>
    finite(p) && p.x >= min.x && p.x <= max.x && p.y >= min.y && p.y <= max.y;
  const boxInside = (bb: BoundingBox) =>
    inside({ x: bb.minX, y: bb.minY }) && inside({ x: bb.maxX, y: bb.maxY });
  const boxOverlaps = (bb: BoundingBox) =>
    bb.maxX >= min.x && bb.minX <= max.x && bb.maxY >= min.y && bb.minY <= max.y;
  const isWindow = end.x >= start.x;

  function intersects(a: Point2D, b: Point2D) {
    if (!finite(a) || !finite(b)) return false;
    let lo = 0;
    let hi = 1;
    for (const axis of ['x', 'y'] as const) {
      const delta = b[axis] - a[axis];
      if (Math.abs(delta) <= Number.EPSILON) {
        if (a[axis] < min[axis] || a[axis] > max[axis]) return false;
      } else {
        const t1 = (min[axis] - a[axis]) / delta;
        const t2 = (max[axis] - a[axis]) / delta;
        lo = Math.max(lo, Math.min(t1, t2));
        hi = Math.min(hi, Math.max(t1, t2));
      }
    }
    return lo <= hi;
  }

  function arcCrossesRect(
    center: Point2D,
    radius: number,
    onArc: (angle: number) => boolean,
    endpoints: Point2D[],
  ): boolean {
    if (endpoints.some(inside)) return true;
    for (const [fixed, range] of [
      ['x', 'y'],
      ['y', 'x'],
    ] as const) {
      for (const value of [min[fixed], max[fixed]]) {
        const delta = value - center[fixed];
        const square = radius * radius - delta * delta;
        if (square < 0) continue;
        const root = Math.sqrt(square);
        for (const other of [center[range] - root, center[range] + root]) {
          const point = { ...center, [fixed]: value, [range]: other };
          if (
            other >= min[range] &&
            other <= max[range] &&
            onArc(Math.atan2(point.y - center.y, point.x - center.x))
          ) {
            return true;
          }
        }
      }
    }
    return false;
  }

  return entities
    .filter(e => {
      if (!e.visible) return false;
      const anyEntity = asAnyCadEntity(e);
      if (anyEntity.type === 'XLINE' || anyEntity.type === 'RAY') {
        if (isWindow) return false;
        return (
          clipInfiniteGuideToViewport(anyEntity, {
            minX: min.x,
            minY: min.y,
            maxX: max.x,
            maxY: max.y,
          }) !== null
        );
      }
      if (anyEntity.type === 'ELLIPSE') {
        if (isWindow) {
          const bb = ellipseBoundingBox(anyEntity);
          return inside({ x: bb.minX, y: bb.minY }) && inside({ x: bb.maxX, y: bb.maxY });
        }
        const pts = sampleEllipsePoints(anyEntity, 72);
        for (let i = 0; i < pts.length; i++) {
          if (inside(pts[i])) return true;
          if (i + 1 < pts.length && intersects(pts[i], pts[i + 1])) return true;
        }
        return false;
      }
      if (anyEntity.type === 'SPLINE') {
        if (isWindow) {
          const bb = splineBoundingBox(anyEntity);
          return boxInside(bb);
        }
        const pts = sampleSplinePoints(anyEntity, 24);
        for (let i = 0; i < pts.length; i++) {
          if (inside(pts[i])) return true;
          if (i + 1 < pts.length && intersects(pts[i], pts[i + 1])) return true;
        }
        return false;
      }
      if (anyEntity.type === 'TEXT' || anyEntity.type === 'MTEXT') {
        const bb = computeTextBoundingBox(anyEntity);
        if (isWindow) return boxInside(bb);
        const corners = getTextBoundingCorners(anyEntity);
        if (corners.some(inside)) return true;
        for (let i = 0; i < 4; i++) {
          if (intersects(corners[i], corners[(i + 1) % 4])) return true;
        }
        const rectCorners = [min, { x: max.x, y: min.y }, max, { x: min.x, y: max.y }];
        return rectCorners.some(rc => pointToTextDistance(rc, anyEntity) === 0);
      }
      if (anyEntity.type === 'DIMENSION') {
        const geom = computeDimensionGeometry(anyEntity, precision);
        if (isWindow) return boxInside(geom.bounds);
        if (geom.segments.some(([a, b]) => intersects(a, b))) return true;
        return boxOverlaps(geom.bounds);
      }
      if (anyEntity.type === 'MLEADER') {
        const geom = computeMLeaderGeometry(anyEntity);
        if (isWindow) return boxInside(geom.bounds);
        if (geom.segments.some(([a, b]) => intersects(a, b))) return true;
        return boxOverlaps(geom.bounds);
      }
      if (anyEntity.type === 'HATCH') {
        const bb = computeHatchBoundingBox(anyEntity);
        if (isWindow) return boxInside(bb);
        for (const loop of anyEntity.loops) {
          const pts = sampleHatchLoopPolygon(loop, 24);
          for (let i = 0; i < pts.length; i++) {
            if (inside(pts[i])) return true;
            if (intersects(pts[i], pts[(i + 1) % pts.length])) return true;
          }
        }
        const rectCorners = [min, { x: max.x, y: min.y }, max, { x: min.x, y: max.y }];
        return rectCorners.some(rc => isPointInHatchRegion(rc, anyEntity));
      }
      if (anyEntity.type === 'CENTERMARK') {
        const segs = computeCenterMarkSegments(anyEntity);
        return (
          segs.length > 0 &&
          (isWindow
            ? segs.every(([a, b]) => inside(a) && inside(b))
            : segs.some(([a, b]) => intersects(a, b)))
        );
      }
      if (anyEntity.type === 'CENTERLINE') {
        return isWindow
          ? inside(anyEntity.start) && inside(anyEntity.end)
          : intersects(anyEntity.start, anyEntity.end);
      }
      if (anyEntity.type === 'INSERT') {
        if (isWindow) {
          const bb = computeInsertBoundingBox(anyEntity, resolvedBlocks);
          return !!bb && boxInside(bb);
        }
        const expanded = expandInsertPrimitives(anyEntity, resolvedBlocks);
        return expanded.some(
          prim => prim.visible && regionEntities([asStoreCadEntity(prim)], start, end, resolvedBlocks).length > 0,
        );
      }
      if (e.type === 'ARC') {
        const endpoints = [arcPoint(e, e.startAngle), arcPoint(e, e.endAngle)];
        if (isWindow) {
          return [
            ...endpoints,
            ...[0, Math.PI / 2, Math.PI, 1.5 * Math.PI]
              .filter(a => angleOnArc(a, e))
              .map(a => arcPoint(e, a)),
          ].every(inside);
        }
        return arcCrossesRect(e.center, e.radius, ang => angleOnArc(ang, e), endpoints);
      }
      if (e.type === 'CIRCLE') {
        const c = e.center;
        const r = e.radius;
        if (!finite(c) || !Number.isFinite(r) || r <= 0) return false;
        if (isWindow) {
          return inside({ x: c.x - r, y: c.y - r }) && inside({ x: c.x + r, y: c.y + r });
        }
        const near = Math.hypot(
          c.x - Math.max(min.x, Math.min(max.x, c.x)),
          c.y - Math.max(min.y, Math.min(max.y, c.y)),
        );
        const far = Math.hypot(
          Math.max(Math.abs(c.x - min.x), Math.abs(c.x - max.x)),
          Math.max(Math.abs(c.y - min.y), Math.abs(c.y - max.y)),
        );
        return near <= r && far >= r;
      }
      if (e.type === 'POLYLINE' && polylineHasBulge(e)) {
        const verts = e.vertices;
        const n = verts.length;
        if (n < 2) return false;
        const segCount = e.closed ? n : n - 1;
        if (isWindow) {
          for (let i = 0; i < segCount; i++) {
            const p1 = verts[i];
            const p2 = verts[(i + 1) % n];
            if (!inside(p1) || !inside(p2)) return false;
            const arc = bulgeToArc(p1, p2, p1.bulge);
            if (arc) {
              for (const a of [0, Math.PI / 2, Math.PI, 1.5 * Math.PI]) {
                if (angleOnBulgeArc(a, arc)) {
                  const ext = {
                    x: arc.center.x + arc.radius * Math.cos(a),
                    y: arc.center.y + arc.radius * Math.sin(a),
                  };
                  if (!inside(ext)) return false;
                }
              }
            }
          }
          return true;
        }
        for (let i = 0; i < segCount; i++) {
          const p1 = verts[i];
          const p2 = verts[(i + 1) % n];
          const arc = bulgeToArc(p1, p2, p1.bulge);
          if (arc) {
            if (arcCrossesRect(arc.center, arc.radius, ang => angleOnBulgeArc(ang, arc), [p1, p2])) {
              return true;
            }
          } else if (intersects(p1, p2)) {
            return true;
          }
        }
        return false;
      }
      const edges = segments(e);
      return (
        edges.length > 0 &&
        (isWindow
          ? edges.every(([a, b]) => inside(a) && inside(b))
          : edges.some(([a, b]) => intersects(a, b)))
      );
    })
    .map(e => e.id);
}
