/**
 * Island-Aware 2D Region Hatch Engine (Clean-Room TypeScript)
 *
 * Contract (`CAD-ANNOTATE-BLOCKS-PLOT-B01`):
 * - #24 F-HATCH-ISLANDS (`HATCH` / `H`)
 *
 * Capabilities:
 * - Resolves closed outer contours (`POLYLINE` including bulged slots/fillets, `CIRCLE` as exact
 *   2-semicircle `bulge = 1` loop, full `ELLIPSE`, closed `SPLINE`, or closed `LINE` loops) from
 *   either an entity ID or an interior `Point2D`.
 * - Automatically detects enclosed depth-1 interior closed contours (circular bores, oblong slots,
 *   rectangular/polygonal cutouts, elliptical holes) as `islandLoops`.
 * - Generates exact even-odd scanline-clipped hatch segments for `ANSI31` (`45°` single lines)
 *   and `ANSI32` (`45°` steel double-line pairs), and returns `[]` for `SOLID` (rendered via
 *   `evenodd` compound fill path).
 * - Always tagged `cncIntent: 'non-cut'` and ignored by default in running OSNAPs.
 *
 * Explicit tolerances:
 * - HATCH_EPS = 1e-7 mm
 * - HATCH_COORD_LIMIT = 1e6 mm (±1,000,000 mm)
 * - HATCH_MIN_SCALE = 0.05 (strictly `scale > 0.05`)
 */

import type { BoundingBox, Point2D, PolylineVertex } from '../../lib/dxf-editor/types';
import {
  BULGE_EPS,
  GEOM_EPS,
  bulgeToArc,
  bulgedPolygonSignedAreaAndPerimeter,
  pointToBulgedSegmentDistance,
  sampleBulgedPolyline,
} from './bulgeGeometry';
import type { AnyCadEntity, HatchCadEntity, HatchLoop } from './cadEntities';
import {
  isFullEllipse,
  sampleEllipsePoints,
  sampleSplinePoints,
} from './ellipseSplineGeometry';

export const HATCH_EPS = GEOM_EPS; // 1e-7 mm
export const HATCH_COORD_LIMIT = 1e6; // ±1,000,000 mm
export const HATCH_MIN_SCALE = 0.05;
export const HATCH_MAX_SCALE = 1e4;
/** Metric ANSI31 base line spacing (1/8 in = 3.175 mm). */
export const ANSI31_BASE_SPACING = 3.175;
/** Metric ANSI32 double-line steel cycle pitch (1/4 in = 6.35 mm), pair offset = 0.25 * pitch. */
export const ANSI32_BASE_PITCH = 6.35;
export const ANSI32_PAIR_OFFSET_RATIO = 0.25;

const EPS = HATCH_EPS;
const COORD_LIMIT = HATCH_COORD_LIMIT;
const CLOSED_ENDPOINT_TOL = 1e-4;
const CONTAINMENT_TOL = 1e-3;
const MAX_HATCH_SCANLINES = 4000;
const DEFAULT_ARC_SAMPLES = 48;
const SCANLINE_ARC_SAMPLES = 64;

export type HatchPatternName = 'ANSI31' | 'ANSI32' | 'SOLID' | string;

export interface ResolvedHatchLoops {
  outerLoop: HatchLoop;
  islandLoops: HatchLoop[];
  outerEntityId: string;
  islandEntityIds: string[];
}

export interface CreateHatchParams {
  id?: string;
  pattern: HatchPatternName;
  scale?: number;
  angleDeg?: number;
  loops: readonly HatchLoop[];
  layer?: string;
  color?: string;
  lineType?: string;
  lineWeight?: string;
  associative?: boolean;
  visible?: boolean;
  locked?: boolean;
}

interface ClosedContourCandidate {
  entityId: string;
  loop: HatchLoop;
  polygon: Point2D[];
  area: number;
  bounds: BoundingBox;
}

// ============================================================================
// Validation & Polygon Utilities
// ============================================================================

function isValidCoord(v: number): boolean {
  return Number.isFinite(v) && Math.abs(v) <= COORD_LIMIT;
}

function isValidPoint(p: Point2D | null | undefined): p is Point2D {
  return !!p && isValidCoord(p.x) && isValidCoord(p.y);
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function cloneLoop(loop: HatchLoop): HatchLoop {
  return {
    closed: true,
    vertices: loop.vertices.map((v) =>
      v.bulge !== undefined && Number.isFinite(v.bulge)
        ? { x: v.x, y: v.y, bulge: v.bulge }
        : { x: v.x, y: v.y, bulge: 0 }
    ),
  };
}

function dedupePolygon(pts: readonly Point2D[]): Point2D[] {
  const out: Point2D[] = [];
  for (const p of pts) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (out.length === 0 || dist(out[out.length - 1], p) > EPS) {
      out.push({ x: p.x, y: p.y });
    }
  }
  while (out.length > 1 && dist(out[0], out[out.length - 1]) <= EPS) {
    out.pop();
  }
  return out;
}

function polygonBounds(pts: readonly Point2D[]): BoundingBox {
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

function polygonArea(pts: readonly Point2D[]): number {
  const n = pts.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

/**
 * Even-odd horizontal ray-casting point-in-polygon test using the half-open edge rule
 * `[minY, maxY)` so vertex hits never double-count.
 */
function isPointInPolygon(point: Point2D, polygon: readonly Point2D[]): boolean {
  const n = polygon.length;
  if (n < 3) return false;
  let inside = false;
  const px = point.x;
  const py = point.y;

  for (let i = 0; i < n; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % n];
    if ((a.y <= py && b.y > py) || (b.y <= py && a.y > py)) {
      const xCross = a.x + ((py - a.y) / (b.y - a.y)) * (b.x - a.x);
      if (px < xCross) {
        inside = !inside;
      }
    }
  }
  return inside;
}

function pointDistanceToLoopBoundary(point: Point2D, loop: HatchLoop): number {
  const verts = loop.vertices;
  const n = verts.length;
  if (n < 2) return Infinity;
  let minD = Infinity;
  for (let i = 0; i < n; i++) {
    const p1 = verts[i];
    const p2 = verts[(i + 1) % n];
    const d = pointToBulgedSegmentDistance(point, p1, p2, p1.bulge);
    if (d < minD) minD = d;
  }
  return minD;
}

function boundsContains(outer: BoundingBox, inner: BoundingBox, tol = CONTAINMENT_TOL): boolean {
  return (
    inner.minX >= outer.minX - tol &&
    inner.maxX <= outer.maxX + tol &&
    inner.minY >= outer.minY - tol &&
    inner.maxY <= outer.maxY + tol
  );
}

/**
 * Checks whether closed candidate `inner` is geometrically enclosed inside `outer`.
 */
function isContourEnclosedBy(
  inner: ClosedContourCandidate,
  outer: ClosedContourCandidate
): boolean {
  if (inner.area >= outer.area - 1e-4) return false;
  if (!boundsContains(outer.bounds, inner.bounds, CONTAINMENT_TOL)) return false;

  // Test sampled vertices + edge midpoints of inner contour against outer contour.
  const pts = inner.polygon;
  const n = pts.length;
  if (n < 3) return false;

  const stride = Math.max(1, Math.floor(n / 32));
  let strictlyInsideCount = 0;

  for (let i = 0; i < n; i += stride) {
    const pt = pts[i];
    if (isPointInPolygon(pt, outer.polygon)) {
      strictlyInsideCount++;
      continue;
    }
    // Allow inner boundary to sit very close (tangent) to outer boundary only within CONTAINMENT_TOL;
    // any vertex clearly outside outer rejects containment.
    const boundaryDist = pointDistanceToLoopBoundary(pt, outer.loop);
    if (boundaryDist > CONTAINMENT_TOL) {
      return false;
    }
  }

  // Also test the centroid/midpoint of inner's bounding box if needed.
  if (strictlyInsideCount === 0) {
    const mid: Point2D = {
      x: (inner.bounds.minX + inner.bounds.maxX) / 2,
      y: (inner.bounds.minY + inner.bounds.maxY) / 2,
    };
    if (isPointInPolygon(mid, inner.polygon) && isPointInPolygon(mid, outer.polygon)) {
      strictlyInsideCount++;
    }
  }

  return strictlyInsideCount > 0;
}

// ============================================================================
// Entity -> Closed HatchLoop Extraction
// ============================================================================

/**
 * Converts a closed `POLYLINE`, `CIRCLE`, full `ELLIPSE`, or closed `SPLINE` into a `HatchLoop`.
 * - `CIRCLE` is represented exactly by 2 semicircular `bulge = 1` vertices.
 * - Full `ELLIPSE` and closed `SPLINE` are sampled into dense closed `PolylineVertex[]`.
 * Returns `null` if the entity is open, invisible, or not a valid closed contour.
 */
export function entityToClosedHatchLoop(entity: AnyCadEntity): HatchLoop | null {
  if (!entity.visible) return null;

  if (entity.type === 'CIRCLE') {
    if (!isValidPoint(entity.center) || !Number.isFinite(entity.radius) || entity.radius <= EPS) {
      return null;
    }
    const { x: cx, y: cy } = entity.center;
    const r = entity.radius;
    if (!isValidCoord(cx + r) || !isValidCoord(cx - r) || !isValidCoord(cy + r) || !isValidCoord(cy - r)) {
      return null;
    }
    return {
      closed: true,
      vertices: [
        { x: cx + r, y: cy, bulge: 1 },
        { x: cx - r, y: cy, bulge: 1 },
      ],
    };
  }

  if (entity.type === 'POLYLINE') {
    const rawVerts = entity.vertices;
    if (rawVerts.length < 2) return null;
    if (!rawVerts.every((v) => isValidPoint(v))) return null;

    const first = rawVerts[0];
    const last = rawVerts[rawVerts.length - 1];
    const endpointsMeet = dist(first, last) <= CLOSED_ENDPOINT_TOL;
    if (!entity.closed && !endpointsMeet) return null;

    const verts: PolylineVertex[] = rawVerts.map((v) => ({
      x: v.x,
      y: v.y,
      bulge: v.bulge !== undefined && Number.isFinite(v.bulge) ? v.bulge : 0,
    }));

    // Remove redundant duplicate closing vertex if present.
    if (verts.length >= 3 && dist(verts[0], verts[verts.length - 1]) <= CLOSED_ENDPOINT_TOL) {
      verts.pop();
    }

    const hasArc = verts.some(
      (v, i) =>
        v.bulge !== undefined &&
        Math.abs(v.bulge) > BULGE_EPS &&
        bulgeToArc(v, verts[(i + 1) % verts.length], v.bulge) !== null
    );
    if (verts.length < 3 && !hasArc) return null;

    const { area } = bulgedPolygonSignedAreaAndPerimeter(verts, true);
    if (!Number.isFinite(area) || area <= 1e-6) return null;

    return { closed: true, vertices: verts };
  }

  if (entity.type === 'ELLIPSE') {
    if (!isFullEllipse(entity)) return null;
    const sampled = sampleEllipsePoints(entity, 72);
    if (sampled.length < 4) return null;
    // Drop duplicate closing point returned by sampleEllipsePoints for full ellipses.
    const body =
      dist(sampled[0], sampled[sampled.length - 1]) <= CLOSED_ENDPOINT_TOL
        ? sampled.slice(0, -1)
        : sampled;
    if (body.length < 3 || !body.every((p) => isValidPoint(p))) return null;
    const vertices: PolylineVertex[] = body.map((p) => ({ x: p.x, y: p.y, bulge: 0 }));
    if (polygonArea(body) <= 1e-6) return null;
    return { closed: true, vertices };
  }

  if (entity.type === 'SPLINE') {
    if (!entity.closed) return null;
    const sampled = sampleSplinePoints(entity, 24);
    const body = dedupePolygon(sampled);
    if (body.length < 3 || !body.every((p) => isValidPoint(p))) return null;
    if (polygonArea(body) <= 1e-6) return null;
    return {
      closed: true,
      vertices: body.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
    };
  }

  return null;
}

/**
 * Traces simple closed chains formed by connected `LINE` entities (fallback when a user picks an
 * interior point inside a contour drawn as individual `LINE` segments).
 */
function extractClosedLineLoops(entities: readonly AnyCadEntity[]): ClosedContourCandidate[] {
  const lines = entities.filter(
    (e): e is Extract<AnyCadEntity, { type: 'LINE' }> =>
      e.type === 'LINE' &&
      e.visible &&
      isValidPoint(e.start) &&
      isValidPoint(e.end) &&
      dist(e.start, e.end) > EPS
  );
  if (lines.length < 3) return [];

  const used = new Set<number>();
  const results: ClosedContourCandidate[] = [];

  for (let startIdx = 0; startIdx < lines.length; startIdx++) {
    if (used.has(startIdx)) continue;
    const chainIndices: number[] = [startIdx];
    const verts: Point2D[] = [lines[startIdx].start, lines[startIdx].end];
    const localVisited = new Set<number>([startIdx]);
    let closed = false;

    while (chainIndices.length <= lines.length) {
      const tip = verts[verts.length - 1];
      if (verts.length >= 4 && dist(tip, verts[0]) <= CLOSED_ENDPOINT_TOL) {
        closed = true;
        verts.pop();
        break;
      }
      let nextIdx = -1;
      let nextPt: Point2D | null = null;
      for (let j = 0; j < lines.length; j++) {
        if (localVisited.has(j) || used.has(j)) continue;
        if (dist(tip, lines[j].start) <= CLOSED_ENDPOINT_TOL) {
          nextIdx = j;
          nextPt = lines[j].end;
          break;
        }
        if (dist(tip, lines[j].end) <= CLOSED_ENDPOINT_TOL) {
          nextIdx = j;
          nextPt = lines[j].start;
          break;
        }
      }
      if (nextIdx === -1 || !nextPt) break;
      localVisited.add(nextIdx);
      chainIndices.push(nextIdx);
      verts.push(nextPt);
    }

    if (closed && verts.length >= 3) {
      const cleanPoly = dedupePolygon(verts);
      const area = polygonArea(cleanPoly);
      if (cleanPoly.length >= 3 && area > 1e-6) {
        for (const idx of chainIndices) used.add(idx);
        const loop: HatchLoop = {
          closed: true,
          vertices: cleanPoly.map((p) => ({ x: p.x, y: p.y, bulge: 0 })),
        };
        results.push({
          entityId: lines[chainIndices[0]].id,
          loop,
          polygon: cleanPoly,
          area,
          bounds: polygonBounds(cleanPoly),
        });
      }
    }
  }

  return results;
}

function buildClosedCandidates(entities: readonly AnyCadEntity[]): ClosedContourCandidate[] {
  const candidates: ClosedContourCandidate[] = [];
  for (const entity of entities) {
    const loop = entityToClosedHatchLoop(entity);
    if (!loop) continue;
    const poly = sampleHatchLoopPolygon(loop, DEFAULT_ARC_SAMPLES);
    if (poly.length < 3) continue;
    const exactMetrics = bulgedPolygonSignedAreaAndPerimeter(loop.vertices, true);
    const area = exactMetrics.area > 1e-6 ? exactMetrics.area : polygonArea(poly);
    if (area <= 1e-6) continue;
    candidates.push({
      entityId: entity.id,
      loop,
      polygon: poly,
      area,
      bounds: polygonBounds(poly),
    });
  }

  const lineLoops = extractClosedLineLoops(entities);
  for (const ll of lineLoops) {
    candidates.push(ll);
  }

  return candidates;
}

// ============================================================================
// Public Hatch API (`#24 F-HATCH-ISLANDS`)
// ============================================================================

/**
 * Samples a `HatchLoop` (including bulged circular arcs) into a clean closed `Point2D[]` polygon
 * suitable for Canvas/SVG `evenodd` fill paths, containment tests, and scanline clipping.
 */
export function sampleHatchLoopPolygon(
  loop: HatchLoop,
  segsPerArc = DEFAULT_ARC_SAMPLES
): Point2D[] {
  if (!loop.vertices || loop.vertices.length < 2) return [];
  const raw = sampleBulgedPolyline(loop.vertices, true, segsPerArc);
  return dedupePolygon(raw);
}

/**
 * Resolves a closed outer boundary (`entityId` or interior `Point2D`) and automatically detects
 * all depth-1 enclosed interior closed contours (holes, oblong slots, inner polylines/circles/ellipses)
 * as `islandLoops` when `detectIslands` is true.
 */
export function resolveHatchLoopsWithIslands(
  entities: readonly AnyCadEntity[],
  targetOrInteriorPoint: string | Point2D,
  detectIslands = true
): ResolvedHatchLoops {
  const candidates = buildClosedCandidates(entities);

  let outer: ClosedContourCandidate | null = null;
  if (typeof targetOrInteriorPoint === 'string') {
    outer = candidates.find((c) => c.entityId === targetOrInteriorPoint) ?? null;
    if (!outer) {
      throw new Error(
        'Đối tượng được chọn không phải đường biên kín hợp lệ (POLYLINE kín, CIRCLE, ELLIPSE kín) để tạo HATCH.'
      );
    }
  } else {
    if (!isValidPoint(targetOrInteriorPoint)) {
      throw new Error('Điểm bên trong vùng HATCH phải có tọa độ hữu hạn trong ±1.000.000 mm.');
    }
    const containing = candidates.filter(
      (c) =>
        targetOrInteriorPoint.x >= c.bounds.minX - EPS &&
        targetOrInteriorPoint.x <= c.bounds.maxX + EPS &&
        targetOrInteriorPoint.y >= c.bounds.minY - EPS &&
        targetOrInteriorPoint.y <= c.bounds.maxY + EPS &&
        isPointInPolygon(targetOrInteriorPoint, c.polygon)
    );
    if (containing.length === 0) {
      throw new Error('Không tìm thấy vùng kín nào bao quanh điểm đã chọn để tạo HATCH.');
    }
    // Smallest enclosing closed contour is the immediate outer boundary around the pick point.
    containing.sort((a, b) => a.area - b.area);
    outer = containing[0];
  }

  if (!detectIslands) {
    return {
      outerLoop: cloneLoop(outer.loop),
      islandLoops: [],
      outerEntityId: outer.entityId,
      islandEntityIds: [],
    };
  }

  // Gather all strictly enclosed contours inside `outer`.
  const enclosed = candidates.filter(
    (c) => c.entityId !== outer!.entityId && isContourEnclosedBy(c, outer!)
  );

  // Filter to depth-1 islands: exclude contours that lie inside another enclosed island.
  const depth1Islands = enclosed.filter(
    (candidate) =>
      !enclosed.some(
        (other) =>
          other.entityId !== candidate.entityId && isContourEnclosedBy(candidate, other)
      )
  );

  return {
    outerLoop: cloneLoop(outer.loop),
    islandLoops: depth1Islands.map((c) => cloneLoop(c.loop)),
    outerEntityId: outer.entityId,
    islandEntityIds: depth1Islands.map((c) => c.entityId),
  };
}

/**
 * Creates a validated `HatchCadEntity` (`#24 F-HATCH-ISLANDS`).
 * Always tagged `cncIntent: 'non-cut'`.
 */
export function createHatchEntity(params: CreateHatchParams): HatchCadEntity {
  const rawPattern = typeof params.pattern === 'string' ? params.pattern.trim() : '';
  if (rawPattern.length === 0) {
    throw new Error('Tên mẫu HATCH (Pattern) không được để trống.');
  }
  const normalizedPattern = rawPattern.toUpperCase();

  const scale = params.scale ?? 1;
  if (!Number.isFinite(scale) || scale <= HATCH_MIN_SCALE || scale > HATCH_MAX_SCALE) {
    throw new Error(
      `Tỷ lệ HATCH (Scale) phải lớn hơn ${HATCH_MIN_SCALE} và <= ${HATCH_MAX_SCALE}.`
    );
  }

  const angleDeg = params.angleDeg ?? 0;
  if (!Number.isFinite(angleDeg)) {
    throw new Error('Góc xoay HATCH (Angle) phải là số hữu hạn.');
  }

  if (!Array.isArray(params.loops) || params.loops.length < 1) {
    throw new Error('HATCH phải có ít nhất 1 đường biên kín (outerLoop).');
  }

  const validatedLoops: HatchLoop[] = [];
  for (let i = 0; i < params.loops.length; i++) {
    const loop = params.loops[i];
    if (!loop || !loop.closed || !Array.isArray(loop.vertices) || loop.vertices.length < 2) {
      throw new Error(`Đường biên HATCH #${i + 1} không hợp lệ hoặc chưa khép kín.`);
    }
    if (!loop.vertices.every((v: PolylineVertex) => isValidPoint(v))) {
      throw new Error(`Đường biên HATCH #${i + 1} có tọa độ vượt giới hạn ±1.000.000 mm.`);
    }
    const metrics = bulgedPolygonSignedAreaAndPerimeter(loop.vertices, true);
    if (!Number.isFinite(metrics.area) || metrics.area <= 1e-6) {
      throw new Error(`Đường biên HATCH #${i + 1} có diện tích bằng 0 (suy biến).`);
    }
    validatedLoops.push(cloneLoop(loop));
  }

  const layer = params.layer && params.layer.trim().length > 0 ? params.layer : 'HATCH';
  const angleRad = Math.abs(angleDeg) < 1e-12 ? 0 : (angleDeg * Math.PI) / 180;

  const entity: HatchCadEntity = {
    id: params.id && params.id.trim().length > 0 ? params.id : crypto.randomUUID(),
    type: 'HATCH',
    pattern: normalizedPattern,
    scale,
    angle: angleRad,
    loops: validatedLoops,
    associative: params.associative ?? false,
    solid: normalizedPattern === 'SOLID',
    layer,
    color: params.color ?? 'ByLayer',
    visible: params.visible ?? true,
    locked: params.locked ?? false,
    cncIntent: 'non-cut',
  };
  if (params.lineType !== undefined) entity.lineType = params.lineType;
  if (params.lineWeight !== undefined) entity.lineWeight = params.lineWeight;
  return entity;
}

/**
 * Generates exact scanline-clipped hatch stroke segments in world coordinates for a `HatchCadEntity`.
 *
 * - `SOLID`: returns `[]` (rendered via `evenodd` compound polygon fill path).
 * - `ANSI31`: `45° + angle` single parallel strokes spaced at `3.175 * scale` mm.
 * - `ANSI32`: `45° + angle` double-line steel pairs (`pitch = 6.35 * scale`, twin offset `0.25 * pitch`).
 * - Clips every scanline across `[outerLoop, ...islandLoops]` with exact even-odd intersection parity
 *   so hatch strokes NEVER cross interior holes, oblong slots, or cutouts!
 */
export function generateHatchStrokeSegments(hatch: HatchCadEntity): Array<[Point2D, Point2D]> {
  const pattern = (hatch.pattern ?? '').trim().toUpperCase();
  if (hatch.solid || pattern === 'SOLID') {
    return [];
  }
  if (!hatch.loops || hatch.loops.length === 0) {
    return [];
  }
  if (!Number.isFinite(hatch.scale) || hatch.scale <= HATCH_MIN_SCALE) {
    return [];
  }

  const baseAngleRad = Math.PI / 4; // 45° for ANSI31 & ANSI32
  const userAngleRad = Number.isFinite(hatch.angle) ? hatch.angle : 0;
  const totalAngle = baseAngleRad + userAngleRad;

  const ux = Math.cos(totalAngle);
  const uy = Math.sin(totalAngle);
  const vx = -uy;
  const vy = ux;

  // Sample all loops accurately (including bulged circular & slot arcs) and transform into (u, v) frame.
  const rotatedLoops: Point2D[][] = [];
  let minV = Infinity;
  let maxV = -Infinity;

  for (const loop of hatch.loops) {
    const sampled = sampleHatchLoopPolygon(loop, SCANLINE_ARC_SAMPLES);
    if (sampled.length < 3) continue;
    const rotPts: Point2D[] = new Array<Point2D>(sampled.length);
    for (let i = 0; i < sampled.length; i++) {
      const p = sampled[i];
      const ru = p.x * ux + p.y * uy;
      const rv = p.x * vx + p.y * vy;
      rotPts[i] = { x: ru, y: rv };
      if (rv < minV) minV = rv;
      if (rv > maxV) maxV = rv;
    }
    rotatedLoops.push(rotPts);
  }

  if (rotatedLoops.length === 0 || !Number.isFinite(minV) || maxV - minV <= EPS) {
    return [];
  }

  const isAnsi32 = pattern === 'ANSI32';
  const rawPitch = isAnsi32 ? ANSI32_BASE_PITCH * hatch.scale : ANSI31_BASE_SPACING * hatch.scale;
  const minSafePitch = (maxV - minV) / MAX_HATCH_SCANLINES;
  const pitch = Math.max(rawPitch, minSafePitch, EPS);
  const familyOffsets: number[] = isAnsi32 ? [0, pitch * ANSI32_PAIR_OFFSET_RATIO] : [0];

  const segments: Array<[Point2D, Point2D]> = [];
  const kStart = Math.floor(minV / pitch) - 1;
  const kEnd = Math.ceil(maxV / pitch) + 1;

  for (let k = kStart; k <= kEnd; k++) {
    const baseV = k * pitch;
    for (const off of familyOffsets) {
      const y = baseV + off;
      if (y <= minV + EPS || y >= maxV - EPS) continue;

      const xs: number[] = [];
      for (const poly of rotatedLoops) {
        const n = poly.length;
        for (let i = 0; i < n; i++) {
          const a = poly[i];
          const b = poly[(i + 1) % n];
          if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
            const t = (y - a.y) / (b.y - a.y);
            xs.push(a.x + t * (b.x - a.x));
          }
        }
      }

      if (xs.length < 2) continue;
      xs.sort((a, b) => a - b);

      for (let i = 0; i + 1 < xs.length; i += 2) {
        const x1 = xs[i];
        const x2 = xs[i + 1];
        if (x2 - x1 <= 1e-5) continue;
        segments.push([
          { x: x1 * ux + y * vx, y: x1 * uy + y * vy },
          { x: x2 * ux + y * vx, y: x2 * uy + y * vy },
        ]);
      }
    }
  }

  return segments;
}

/**
 * Computes the axis-aligned world-space `BoundingBox` of a `HatchCadEntity`.
 */
export function computeHatchBoundingBox(hatch: HatchCadEntity): BoundingBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const loop of hatch.loops) {
    const poly = sampleHatchLoopPolygon(loop, DEFAULT_ARC_SAMPLES);
    for (const p of poly) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }

  return { minX, minY, maxX, maxY };
}

/**
 * Returns `true` iff `point` lies inside the hatched area (inside outer loop and outside
 * all island loops under the even-odd rule). Helpful for entity picking of `HATCH`.
 */
export function isPointInHatchRegion(point: Point2D, hatch: HatchCadEntity): boolean {
  if (!isValidPoint(point) || !hatch.loops || hatch.loops.length === 0) return false;
  let parity = false;
  for (const loop of hatch.loops) {
    const poly = sampleHatchLoopPolygon(loop, DEFAULT_ARC_SAMPLES);
    if (isPointInPolygon(point, poly)) {
      parity = !parity;
    }
  }
  return parity;
}
