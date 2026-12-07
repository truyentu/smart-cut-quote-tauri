import type { CADEntity } from '../../lib/dxf-editor/types';
import type { DxfFile } from '../../types/quote';
import { parseDxf, extractEntities } from '@smart-cut/core/lib/dxf-converter/dxfParser';
import { buildContours } from '@smart-cut/core/lib/dxf-converter/contourBuilder';
import { extractPartsFromHierarchy } from '@smart-cut/core/lib/dxf-converter/containmentAnalyzer';
import { calculateSignedArea, circleToPoints, pointInPolygon } from '@smart-cut/core/lib/dxf-converter/geometryUtils';
import type { BoundingBox, Contour, ContourNode, DxfArcEntity, DxfEntity, PointTuple } from '@smart-cut/core/lib/dxf-converter/types';
import type { ArcEntity, CircleEntity, LineEntity, PolylineEntity, Point2D } from '../../lib/dxf-editor/types';
import { writeDxfCopy, verifyDxfCopy, type DxfDocument } from './dxfDocument';
import { validateStraightPath } from './pathGeometry';

const EPS = 1e-7, ARC_JOIN_EPS = 1e-4, ARC_INTERSECT_EPS = 1e-5, ARC_MAX_SAGITTA = 0.02, COLOR = 0xa4e7c2, TAU = Math.PI * 2;
type Primitive = LineEntity | CircleEntity | ArcEntity;
type PartEntity = Primitive | PolylineEntity;
function edges(entities: PartEntity[]): Primitive[] {
  return entities.flatMap((e): Primitive[] => e.type !== 'POLYLINE' ? [e] : e.vertices.slice(0, e.closed ? undefined : -1).map((start, i) => ({ ...e, type: 'LINE', start, end: e.vertices[(i + 1) % e.vertices.length] })));
}
const distance = (a: Point2D, b: Point2D) => Math.hypot(a.x - b.x, a.y - b.y);
const same = (a: Point2D, b: Point2D) => distance(a, b) <= EPS;
const sameArcPt = (a: Point2D, b: Point2D) => distance(a, b) <= ARC_JOIN_EPS;
const cross = (a: Point2D, b: Point2D, c: Point2D) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const finite = (p: Point2D) => Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) <= 1e6 && Math.abs(p.y) <= 1e6;
const normAngle = (a: number) => { const m = a % TAU; return m < 0 ? m + TAU : m; };
const angleDiff = (a: number, b: number) => { const d = Math.abs(normAngle(a) - normAngle(b)); return Math.min(d, TAU - d); };
const arcSweepRad = (arc: Pick<ArcEntity, 'startAngle' | 'endAngle'>) => { const s = normAngle(arc.endAngle - arc.startAngle); return s <= 1e-12 ? TAU : s; };
const arcStartPoint = (arc: Pick<ArcEntity, 'center' | 'radius' | 'startAngle'>): Point2D => ({ x: arc.center.x + arc.radius * Math.cos(arc.startAngle), y: arc.center.y + arc.radius * Math.sin(arc.startAngle) });
const arcEndPoint = (arc: Pick<ArcEntity, 'center' | 'radius' | 'endAngle'>): Point2D => ({ x: arc.center.x + arc.radius * Math.cos(arc.endAngle), y: arc.center.y + arc.radius * Math.sin(arc.endAngle) });
const arcPointAt = (arc: Pick<ArcEntity, 'center' | 'radius' | 'startAngle' | 'endAngle'>, t: number): Point2D => {
  const a = arc.startAngle + arcSweepRad(arc) * t;
  return { x: arc.center.x + arc.radius * Math.cos(a), y: arc.center.y + arc.radius * Math.sin(a) };
};
const angleOnArc = (angle: number, arc: Pick<ArcEntity, 'startAngle' | 'endAngle'>, tol: number) => {
  const sweep = arcSweepRad(arc), d = normAngle(angle - arc.startAngle);
  return d <= sweep + tol || TAU - d <= tol;
};
function contourArcSignedSweep(arc: DxfArcEntity): number {
  let total = arc.endAngle - arc.startAngle;
  if (arc.reversed) { if (total > 0) total -= TAU; }
  else { if (total < 0) total += TAU; }
  return total;
}
function sampleArcPoints(arc: DxfArcEntity): PointTuple[] {
  const signedSweep = contourArcSignedSweep(arc), absSweep = Math.abs(signedSweep);
  const cosHalf = Math.max(-1, Math.min(1, 1 - ARC_MAX_SAGITTA / Math.max(arc.radius, ARC_MAX_SAGITTA)));
  const maxStep = cosHalf >= 1 - 1e-12 ? absSweep : 2 * Math.acos(cosHalf);
  const segments = Math.max(8, Math.min(128, Math.ceil(absSweep / Math.max(maxStep, 1e-6))));
  const pts: PointTuple[] = [];
  for (let i = 0; i < segments; i++) {
    const a = arc.startAngle + (signedSweep * i) / segments;
    pts.push([arc.center.x + arc.radius * Math.cos(a), arc.center.y + arc.radius * Math.sin(a)]);
  }
  return pts;
}
function contourBoundingBox(contour: Contour, polygon: PointTuple[]): BoundingBox {
  const first = contour.entities[0];
  if (first.type === 'CIRCLE') {
    const { x, y } = first.center, r = first.radius;
    return { minX: x - r, minY: y - r, maxX: x + r, maxY: y + r, width: r * 2, height: r * 2 };
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const include = (x: number, y: number) => {
    if (x < minX) minX = x; if (y < minY) minY = y;
    if (x > maxX) maxX = x; if (y > maxY) maxY = y;
  };
  for (const [x, y] of polygon) include(x, y);
  for (const e of contour.entities) {
    if (e.type !== 'ARC') continue;
    const sweep = contourArcSignedSweep(e), ccwArc = sweep >= 0 ? { startAngle: e.startAngle, endAngle: e.endAngle } : { startAngle: e.endAngle, endAngle: e.startAngle };
    for (const card of [0, Math.PI / 2, Math.PI, 1.5 * Math.PI]) {
      if (angleOnArc(card, ccwArc, 1e-9)) include(e.center.x + e.radius * Math.cos(card), e.center.y + e.radius * Math.sin(card));
    }
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}
function contourExactArea(contour: Contour, polygon: PointTuple[]): number {
  const first = contour.entities[0];
  if (first.type === 'CIRCLE') return Math.PI * first.radius ** 2;
  if (!contour.entities.some(e => e.type === 'ARC')) return Math.abs(signedArea(polygon));
  const origin = first.type === 'LINE' ? first.vertices[0] : arcStartPoint(first as DxfArcEntity);
  let signed = 0;
  for (const e of contour.entities) {
    if (e.type === 'LINE') {
      const p1 = e.vertices[0], p2 = e.vertices[1];
      signed += 0.5 * ((p1.x - origin.x) * (p2.y - origin.y) - (p2.x - origin.x) * (p1.y - origin.y));
    } else if (e.type === 'ARC') {
      const p1 = arcStartPoint(e), p2 = arcEndPoint(e);
      signed += 0.5 * ((p1.x - origin.x) * (p2.y - origin.y) - (p2.x - origin.x) * (p1.y - origin.y));
      const sweep = contourArcSignedSweep(e);
      signed += 0.5 * e.radius * e.radius * (sweep - Math.sin(sweep));
    } else throw new Error('Unsupported contour');
  }
  return Math.abs(signed);
}
// Translate before shoelace products to avoid cancellation for small parts far from WCS0.
const signedArea = (points: PointTuple[]) => calculateSignedArea(points.map(([x, y]) => [x - points[0][0], y - points[0][1]]));
const ccw = (points: PointTuple[]) => signedArea(points) < 0 ? [...points].reverse() : points;
function pointSegment(p: Point2D, a: Point2D, b: Point2D) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy });
}
function intersectLineArc(line: LineEntity, arc: ArcEntity): boolean {
  const s = line.start, e = line.end, dx = e.x - s.x, dy = e.y - s.y, len2 = dx * dx + dy * dy, len = Math.sqrt(len2);
  const arcPts = [arcStartPoint(arc), arcEndPoint(arc)];
  const linePts = [s, e];
  const shared = linePts.filter(p => arcPts.some(q => sameArcPt(p, q)));
  const t0 = ((arc.center.x - s.x) * dx + (arc.center.y - s.y) * dy) / len2;
  const closest = { x: s.x + t0 * dx, y: s.y + t0 * dy };
  const h = distance(closest, arc.center);
  if (h > arc.radius + ARC_INTERSECT_EPS) return false;
  const delta = Math.sqrt(Math.max(0, arc.radius * arc.radius - h * h)) / len;
  const tTol = ARC_INTERSECT_EPS / len;
  const angTol = Math.max(1e-7, ARC_INTERSECT_EPS / Math.max(arc.radius, 1));
  const tangentSmear = Math.sqrt(2 * arc.radius * ARC_JOIN_EPS) + ARC_JOIN_EPS;
  const isTangent = h >= arc.radius - ARC_JOIN_EPS;
  const candidates = delta * len <= ARC_INTERSECT_EPS ? [t0] : [t0 - delta, t0 + delta];
  for (const t of candidates) {
    if (t < -tTol || t > 1 + tTol) continue;
    const tc = Math.max(0, Math.min(1, t));
    const q = { x: s.x + tc * dx, y: s.y + tc * dy };
    if (Math.abs(distance(q, arc.center) - arc.radius) > ARC_JOIN_EPS) continue;
    if (!angleOnArc(Math.atan2(q.y - arc.center.y, q.x - arc.center.x), arc, angTol)) continue;
    const isSharedEndpoint = shared.some(sp => sameArcPt(q, sp) || (isTangent && distance(q, sp) <= tangentSmear));
    if (!isSharedEndpoint) return true;
  }
  return false;
}
function intersectCircleArc(circle: CircleEntity, arc: ArcEntity): boolean {
  const d = distance(circle.center, arc.center);
  if (d > circle.radius + arc.radius + ARC_INTERSECT_EPS || d < Math.abs(circle.radius - arc.radius) - ARC_INTERSECT_EPS) return false;
  if (d <= ARC_INTERSECT_EPS) return Math.abs(circle.radius - arc.radius) <= ARC_INTERSECT_EPS;
  const angTol = Math.max(1e-7, ARC_INTERSECT_EPS / Math.max(arc.radius, 1));
  for (const ep of [arcStartPoint(arc), arcEndPoint(arc)]) {
    if (Math.abs(distance(ep, circle.center) - circle.radius) <= ARC_INTERSECT_EPS) return true;
  }
  const xm = (d * d + arc.radius * arc.radius - circle.radius * circle.radius) / (2 * d);
  const h = Math.sqrt(Math.max(0, arc.radius * arc.radius - xm * xm));
  const ux = (circle.center.x - arc.center.x) / d, uy = (circle.center.y - arc.center.y) / d;
  for (const sign of [-1, 1]) {
    const px = arc.center.x + xm * ux - sign * h * uy;
    const py = arc.center.y + xm * uy + sign * h * ux;
    if (angleOnArc(Math.atan2(py - arc.center.y, px - arc.center.x), arc, angTol)) return true;
  }
  return false;
}
function intersectArcArc(a: ArcEntity, b: ArcEntity): boolean {
  const d = distance(a.center, b.center);
  if (d > a.radius + b.radius + ARC_INTERSECT_EPS || d < Math.abs(a.radius - b.radius) - ARC_INTERSECT_EPS) return false;
  if (d <= ARC_JOIN_EPS && Math.abs(a.radius - b.radius) <= ARC_JOIN_EPS) {
    const angTol = Math.max(1e-6, ARC_JOIN_EPS / Math.max(a.radius, 1));
    const eA = arcSweepRad(a), sB = normAngle(b.startAngle - a.startAngle), eB = sB + arcSweepRad(b);
    const overlap1 = Math.min(eA, eB) - Math.max(0, sB);
    const overlap2 = Math.min(eA, eB - TAU) - Math.max(0, sB - TAU);
    return overlap1 > angTol || overlap2 > angTol;
  }
  if (d <= ARC_JOIN_EPS) return false;
  const aPts = [arcStartPoint(a), arcEndPoint(a)], bPts = [arcStartPoint(b), arcEndPoint(b)];
  const shared = aPts.filter(p => bPts.some(q => sameArcPt(p, q)));
  const angTolA = Math.max(1e-7, ARC_INTERSECT_EPS / Math.max(a.radius, 1));
  const angTolB = Math.max(1e-7, ARC_INTERSECT_EPS / Math.max(b.radius, 1));
  const isTangent = Math.abs(d - (a.radius + b.radius)) <= ARC_JOIN_EPS || Math.abs(d - Math.abs(a.radius - b.radius)) <= ARC_JOIN_EPS;
  const tangentSmear = Math.sqrt(2 * Math.min(a.radius, b.radius) * ARC_JOIN_EPS) + ARC_JOIN_EPS;
  const xm = (d * d + a.radius * a.radius - b.radius * b.radius) / (2 * d);
  const h = Math.sqrt(Math.max(0, a.radius * a.radius - xm * xm));
  const ux = (b.center.x - a.center.x) / d, uy = (b.center.y - a.center.y) / d;
  const signs = h <= ARC_INTERSECT_EPS ? [0] : [-1, 1];
  for (const sign of signs) {
    const q = { x: a.center.x + xm * ux - sign * h * uy, y: a.center.y + xm * uy + sign * h * ux };
    const onA = angleOnArc(Math.atan2(q.y - a.center.y, q.x - a.center.x), a, angTolA);
    const onB = angleOnArc(Math.atan2(q.y - b.center.y, q.x - b.center.x), b, angTolB);
    if (!onA || !onB) continue;
    const isSharedEndpoint = shared.some(sp => sameArcPt(q, sp) || (isTangent && distance(q, sp) <= tangentSmear));
    if (!isSharedEndpoint) return true;
  }
  return false;
}
function intersect(a: Primitive, b: Primitive): boolean {
  if (a.type === 'CIRCLE' && b.type === 'CIRCLE') {
    const d = distance(a.center, b.center);
    return d <= a.radius + b.radius + EPS && d >= Math.abs(a.radius - b.radius) - EPS;
  }
  if (a.type === 'CIRCLE') return intersect(b, a);
  if (b.type === 'CIRCLE') {
    if (a.type === 'ARC') return intersectCircleArc(b, a);
    return pointSegment(b.center, a.start, a.end) <= b.radius + EPS && Math.max(distance(b.center, a.start), distance(b.center, a.end)) >= b.radius - EPS;
  }
  if (a.type === 'ARC' && b.type === 'ARC') return intersectArcArc(a, b);
  if (a.type === 'ARC' && b.type === 'LINE') return intersectLineArc(b, a);
  if (a.type === 'LINE' && b.type === 'ARC') return intersectLineArc(a, b);
  if (a.type !== 'LINE' || b.type !== 'LINE') return false;
  const shared = [a.start, a.end].filter(p => same(p, b.start) || same(p, b.end));
  if (shared.length === 2) return true;
  if (shared.length === 1) {
    const p = shared[0], u = same(p, a.start) ? a.end : a.start, v = same(p, b.start) ? b.end : b.start;
    // Adjacent edges may meet, including a straight continuation, but may not overlap.
    return Math.abs(cross(p, u, v)) / distance(p, u) <= EPS && (u.x - p.x) * (v.x - p.x) + (u.y - p.y) * (v.y - p.y) > 0;
  }
  if ([a.start, a.end].some(p => pointSegment(p, b.start, b.end) <= EPS) || [b.start, b.end].some(p => pointSegment(p, a.start, a.end) <= EPS)) return true;
  return cross(a.start, a.end, b.start) * cross(a.start, a.end, b.end) < 0 && cross(b.start, b.end, a.start) * cross(b.start, b.end, a.end) < 0;
}
function validate(entities: CADEntity[], color = '#a4e7c2'): asserts entities is PartEntity[] {
  if (!entities.length || entities.length > 1000) throw new Error('Cần 1–1000 Line/Circle/Arc/Polyline để tạo part.');
  if (new Set(entities.map(e => e.id)).size !== entities.length) throw new Error('Entity ID bị trùng.');
  for (const e of entities) {
    if (!e.visible || e.locked || e.layer !== '0' || e.color.toLowerCase() !== color.toLowerCase() || !['LINE', 'CIRCLE', 'ARC', 'POLYLINE'].includes(e.type)) throw new Error('Chỉ hỗ trợ Line/Circle/Arc/Polyline hiển thị, không khóa, đúng layer0/color của document.');
    if (e.type === 'LINE' && (!finite(e.start) || !finite(e.end) || distance(e.start, e.end) <= EPS)) throw new Error('LINE có tọa độ/chiều dài không hợp lệ.');
    if (e.type === 'CIRCLE' && (!finite(e.center) || !Number.isFinite(e.radius) || e.radius <= EPS || e.radius > 1e6)) throw new Error('CIRCLE có tâm/bán kính không hợp lệ.');
    if (e.type === 'ARC') {
      if (!finite(e.center) || !Number.isFinite(e.radius) || e.radius <= EPS || e.radius > 1e6) throw new Error('ARC có tâm/bán kính không hợp lệ.');
      if (![e.startAngle, e.endAngle].every(a => Number.isFinite(a) && a >= 0 && a < TAU) || Math.abs(e.startAngle - e.endAngle) <= 1e-12 || e.radius * arcSweepRad(e) <= EPS) throw new Error('ARC có góc CCW không hợp lệ.');
      if (!finite(arcStartPoint(e)) || !finite(arcEndPoint(e)) || !finite(arcPointAt(e, 0.5))) throw new Error('ARC có tọa độ vượt giới hạn.');
    }
    if (e.type === 'POLYLINE') { validateStraightPath(e); if (!e.closed) throw new Error('Polyline hở; cần Close để tạo part.'); }
  }
  const primitives = edges(entities as PartEntity[]); // Expand only for contour analysis; preserve serialized object identity.
  if (primitives.length > 1000) throw new Error('Part vượt giới hạn 1000 cạnh/đường tròn.');
  for (let i = 0; i < primitives.length; i++) for (let j = i + 1; j < primitives.length; j++) if (intersect(primitives[i], primitives[j])) throw new Error('Có đường trùng, giao nhau hoặc tiếp xúc. Cần tách các biên trước khi thêm.');
  const openEndpoints: { point: Point2D; isArc: boolean }[] = [];
  for (const e of primitives) {
    if (e.type === 'LINE') openEndpoints.push({ point: e.start, isArc: false }, { point: e.end, isArc: false });
    else if (e.type === 'ARC') openEndpoints.push({ point: arcStartPoint(e), isArc: true }, { point: arcEndPoint(e), isArc: true });
  }
  const endpointMatches = (a: { point: Point2D; isArc: boolean }, b: { point: Point2D; isArc: boolean }) =>
    distance(a.point, b.point) <= (a.isArc || b.isArc ? ARC_JOIN_EPS : EPS);
  if (openEndpoints.some(p => openEndpoints.filter(q => endpointMatches(p, q)).length !== 2)) throw new Error('Có đường hở hoặc nút rẽ nhánh; cần contour kín.');
}
export interface ScratchPart {
  area: number; cutLength: number; pierceCount: number; holeDetails: { perimeter: number }[];
  polygon: NonNullable<DxfFile['partPolygon']>;
  sourceContourIndices: number[]; originalEntityIds: string[];
}
export function preparePartDocument(entities: CADEntity[]): { content: string; parts: ScratchPart[] } {
  validate(entities);
  const content = writeDxfCopy(null, entities); verifyPartReadback(entities, content);
  const readback = parseDxf(content);
  if (!readback.data) throw new Error('Missing verified DXF');
  const actual = extractEntities(readback.data);
  const handles = new Map(entities.map((e, i) => [e.id, actual[i].handle]));
  return { content, parts: deriveParts(entities, handles) };
}

/** Closed manufacturing contours from an already admitted raw DXF, without rewriting it. */
export function analyzeLoadedParts(document: DxfDocument): ScratchPart[] {
  const entities = document.entities;
  validate(entities, document.layerColor);
  if (entities.some(e => !/^dxf:[0-9a-f]+$/i.test(e.id))) throw new Error('Thiếu raw handle identity.');
  return deriveParts(entities, new Map(entities.map(e => [e.id, e.id.slice(4)])));
}

function deriveParts(entities: PartEntity[], handles: Map<string, string | undefined>): ScratchPart[] {
  const primitives = edges(entities);
  const native: DxfEntity[] = primitives.map(e =>
    e.type === 'LINE'
      ? { type: 'LINE', vertices: [e.start, e.end], handle: e.id }
      : e.type === 'CIRCLE'
        ? { type: 'CIRCLE', center: e.center, radius: e.radius, handle: e.id }
        : { type: 'ARC', center: e.center, radius: e.radius, startAngle: e.startAngle, endAngle: e.endAngle, handle: e.id }
  );
  const contourTol = primitives.some(e => e.type === 'ARC') ? 1e-3 : EPS;
  const contours = buildContours(native, { tolerance: contourTol, autoClose: false, minContourLength: 0, separateClosedEntities: true });
  if (contours.some(c => !c.closed) || contours.reduce((s, c) => s + c.entities.length, 0) !== primitives.length) throw new Error('Không xác minh được toàn bộ contour kín.');
  const polygons: PointTuple[][] = contours.map(c => {
    const first = c.entities[0];
    if (first.type === 'CIRCLE') return circleToPoints(first, 256);
    const pts: PointTuple[] = [];
    for (const e of c.entities) {
      if (e.type === 'LINE') pts.push([e.vertices[0].x, e.vertices[0].y]);
      else if (e.type === 'ARC') pts.push(...sampleArcPoints(e));
      else throw new Error('Unsupported contour');
    }
    return pts;
  });
  const boxes = contours.map((c, i) => contourBoundingBox(c, polygons[i]));
  const areas = contours.map((c, i) => contourExactArea(c, polygons[i]));
  const lengths = contours.map(c => c.entities.reduce((s, e) => s + (
    e.type === 'CIRCLE'
      ? Math.PI * 2 * e.radius
      : e.type === 'LINE'
        ? distance(e.vertices[0], e.vertices[1])
        : e.type === 'ARC'
          ? e.radius * Math.abs(contourArcSignedSweep(e))
          : 0
  ), 0));
  if (areas.some(a => a <= EPS * EPS)) throw new Error('Contour không có diện tích hợp lệ.');
  // Exact circle containment; polygonal approximation is used only for rendering/nesting.
  const nodes: ContourNode[] = contours.map((contour, i) => ({ contourData: { contour, polygon: polygons[i], boundingBox: boxes[i], area: areas[i], originalIndex: i }, parent: null, children: [], depth: 0, type: 'exterior' }));
  for (let i = 0; i < nodes.length; i++) {
    const p = { x: polygons[i][0][0], y: polygons[i][0][1] };
    const containers = nodes.filter((n, j) => {
      if (areas[j] <= areas[i]) return false;
      const first = n.contourData.contour.entities[0];
      return first.type === 'CIRCLE' ? distance(p, first.center) < first.radius : pointInPolygon([p.x, p.y], polygons[j]);
    }).sort((a, b) => a.contourData.area - b.contourData.area);
    if (containers[0]) { nodes[i].parent = containers[0]; containers[0].children.push(nodes[i]); }
  }
  for (const node of nodes) { let p = node.parent; while (p) { node.depth++; p = p.parent; } node.type = node.depth % 2 ? 'hole' : 'exterior'; }
  const parts = extractPartsFromHierarchy(nodes).map(p => {
    const [exterior, ...holes] = p.sourceContourIndices;
    const originalEntityIds = [...new Set(p.sourceContourIndices.flatMap(i => contours[i].entities.map(e => {
      const handle = handles.get(e.handle ?? ''); if (!handle) throw new Error('Thiếu handle provenance của part.'); return `handle-${handle}`;
    })))];
    return { sourceContourIndices: p.sourceContourIndices, originalEntityIds, area: areas[exterior] - holes.reduce((s, i) => s + areas[i], 0), cutLength: p.sourceContourIndices.reduce((s, i) => s + lengths[i], 0), pierceCount: p.sourceContourIndices.length, holeDetails: holes.map(i => ({ perimeter: lengths[i] })), polygon: { exterior: ccw(p.exterior), holes: p.holes.map(ccw), boundingBox: p.boundingBox } };
  });
  if (!parts.length || parts.some(p => p.area <= EPS * EPS)) throw new Error('Không tạo được part hợp lệ.');
  return parts;
}

/** Checks the actual file readback. Not an admission/serializer for arbitrary loaded DXF. */
export function verifyPartReadback(entities: CADEntity[], content: string): void {
  validate(entities);
  verifyDxfCopy(entities, content);
  const result = parseDxf(content);
  if (!result.success || !result.data) throw new Error('Không đọc lại được DXF đã ghi.');
  const header = result.data.header;
  if (header?.$ACADVER !== 'AC1021' || header?.$INSUNITS !== 4) throw new Error('DXF readback sai version/đơn vị mm.');
  // dxf-parser currently ignores layer truecolor. Check its actual raw LAYER record too.
  const records = content.trim().split(/\r?\n/); const layerRecords: [string, string][][] = []; let current: [string, string][] = [];
  for (let i = 0; i < records.length; i += 2) { const code = records[i].trim(), value = records[i + 1]?.trim(); if (code === '0') { if (current[0]?.[1] === 'LAYER') layerRecords.push(current); current = []; } current.push([code, value]); }
  if (layerRecords.length !== 1 || !layerRecords[0].some(([c, v]) => c === '2' && v === '0') || !layerRecords[0].some(([c, v]) => c === '420' && Number(v) === COLOR)) throw new Error('DXF readback sai layer/màu.');
  const actual = extractEntities(result.data);
  if (actual.length !== entities.length) throw new Error('DXF readback thiếu/thừa entities.');
  for (let i = 0; i < entities.length; i++) {
    const a = actual[i], e = entities[i];
    if (a.type !== (e.type === 'POLYLINE' ? 'LWPOLYLINE' : e.type) || a.layer !== e.layer) throw new Error('DXF readback sai entity/layer.');
    if (e.type === 'LINE' && a.type === 'LINE' && (!same(a.vertices[0], e.start) || !same(a.vertices[1], e.end) || a.vertices.some(p => Math.abs(p.z ?? 0) > EPS))) throw new Error('DXF readback sai LINE.');
    if (e.type === 'CIRCLE' && a.type === 'CIRCLE' && (!same(a.center, e.center) || Math.abs(a.radius - e.radius) > EPS || Math.abs(a.center.z ?? 0) > EPS)) throw new Error('DXF readback sai CIRCLE.');
    if (e.type === 'ARC' && a.type === 'ARC' && (!same(a.center, e.center) || Math.abs(a.radius - e.radius) > EPS || Math.abs(a.center.z ?? 0) > EPS || angleDiff(a.startAngle, e.startAngle) > 1e-6 || angleDiff(a.endAngle, e.endAngle) > 1e-6)) throw new Error('DXF readback sai ARC.');
    if (e.type === 'POLYLINE' && a.type === 'LWPOLYLINE' && (Boolean(a.shape) !== e.closed || a.vertices.length !== e.vertices.length || a.vertices.some((p, j) => !same(p, e.vertices[j]) || Math.abs(p.bulge ?? 0) > EPS))) throw new Error('DXF readback sai LWPOLYLINE.');
  }
}
