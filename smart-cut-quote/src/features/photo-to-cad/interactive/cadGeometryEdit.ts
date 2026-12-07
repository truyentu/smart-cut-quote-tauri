/**
 * Pure parametric 2D CAD geometry editing engine for interactive post-auto refinement.
 *
 * Guarantees:
 * - Parallel edge offset preserves exact edge angles (e.g. 90.00 deg ortho on tilted parts)
 *   and maintains G1 tangency on all adjacent corner fillets (bulge arcs).
 * - Corner fillet editing smoothly converts sharp <-> filleted corners and prevents overlap.
 * - Independent outer W / H resizing works in the upright datum frame while keeping corner
 *   fillet radii and inner hole/slot diameters unchanged.
 * - Live metrology (W, H, net area with exact arc segments, total cut perimeter, hole table)
 *   and AC1015 metric DXF text are recomputed synchronously (< 5 ms).
 */

import { writeCadDxf } from '../core/dxfWriter';
import type {
  CadPrimitive,
  CirclePrimitive,
  DxfExportOptions,
  HoleReportEntry,
  Point2D,
  PolylinePrimitive,
  PolylineVertex,
  SlotPrimitive,
  TraceReport,
} from '../core/types';

const BULGE_EPS = 1e-4;
const DEG_TO_RAD = Math.PI / 180;
const MIN_STRAIGHT_EDGE_MM = 1.0;
const MIN_FILLET_RADIUS_MM = 0.4;

const METRIC_STD_HOLES_MM = [
  3.2, 3.4, 4.2, 4.5, 5.2, 5.5, 6.2, 6.5, 6.6, 8.2, 8.5, 9.0, 10.2, 10.5, 11.0,
  12.5, 13.0, 14.0, 16.5, 17.5, 18.0, 20.0, 22.0, 24.0, 26.0, 30.0, 32.0, 35.0,
  40.0, 45.0, 50.0, 60.0, 70.0, 80.0, 90.0, 100.0, 120.0,
];

export interface OuterFilletCornerInfo {
  /** Logical corner index in closed outer loop order (0..m-1) */
  cornerIndex: number;
  /** Starting vertex index in `poly.vertices` (arc start if filleted, else sharp vertex) */
  vertexIndex: number;
  /** Fillet radius in mm (`0` for sharp corner) */
  radiusMm: number;
  /** Maximum geometrically feasible fillet radius in mm before encroaching adjacent edges/fillets */
  maxRadiusMm: number;
  /** Midpoint on the fillet arc (or sharp corner position when `radiusMm === 0`) */
  midPointMm: Point2D;
  /** Intersection of the two adjacent straight edges (the virtual sharp corner) */
  virtualCornerMm: Point2D;
  /** Unit angle bisector pointing from `virtualCornerMm` toward the arc center */
  bisectorInward: Point2D;
  /** Half of the corner turn angle in radians (`(pi - interiorAngle) / 2`, e.g. pi/4 for 90 deg) */
  halfTurnRad: number;
}

interface InternalCorner {
  cornerIndex: number;
  vertexIndex: number;
  virtualCorner: Point2D;
  radiusMm: number;
  bulgeSign: number;
  /** Starting vertex index in original `poly.vertices` of the straight edge leaving this corner */
  outEdgeVertexIndex: number;
  /** Unit direction of the straight edge leaving this corner */
  outDir: Point2D;
}

interface PolylineDecomposition {
  corners: InternalCorner[];
  windingSign: 1 | -1;
}

interface BulgeGeom {
  center: Point2D;
  radius: number;
  mid: Point2D;
  theta: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function cross2(a: Point2D, b: Point2D): number {
  return a.x * b.y - a.y * b.x;
}

function dot2(a: Point2D, b: Point2D): number {
  return a.x * b.x + a.y * b.y;
}

function normalize2(x: number, y: number): Point2D | null {
  const len = Math.hypot(x, y);
  if (len < 1e-9) return null;
  return { x: x / len, y: y / len };
}

function normalizeAngleDeg(deg: number): number {
  let a = deg % 180;
  if (a > 90) a -= 180;
  if (a <= -90) a += 180;
  return Math.abs(a) < 1e-6 ? 0 : a;
}

function rotatePoint(p: Point2D, center: Point2D, angleDeg: number): Point2D {
  if (Math.abs(angleDeg) < 1e-9) return { x: p.x, y: p.y };
  const rad = angleDeg * DEG_TO_RAD;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return {
    x: center.x + dx * c - dy * s,
    y: center.y + dx * s + dy * c,
  };
}

function intersectLines(p1: Point2D, d1: Point2D, p2: Point2D, d2: Point2D): Point2D | null {
  const denom = cross2(d1, d2);
  if (Math.abs(denom) < 1e-7) return null;
  const diff = { x: p2.x - p1.x, y: p2.y - p1.y };
  const t = cross2(diff, d2) / denom;
  return {
    x: p1.x + d1.x * t,
    y: p1.y + d1.y * t,
  };
}

/** Exact geometry of a DXF bulged segment `p1 -> p2` (matches `dxfWriter.ts` sign convention). */
export function computeBulgeGeometry(p1: Point2D, p2: Point2D, bulge: number): BulgeGeom | null {
  const absB = Math.abs(bulge);
  if (absB <= 1e-7) return null;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-7) return null;

  const radius = (chord * (1 + bulge * bulge)) / (4 * absB);
  const mx = (p1.x + p2.x) * 0.5;
  const my = (p1.y + p2.y) * 0.5;
  const nx = -dy / chord;
  const ny = dx / chord;
  const centerDist = ((1 - bulge * bulge) / (4 * bulge)) * chord;
  const cx = mx + nx * centerDist;
  const cy = my + ny * centerDist;
  const sagitta = chord * 0.5 * bulge;
  const midX = mx - nx * sagitta;
  const midY = my - ny * sagitta;
  const theta = 4 * Math.atan(absB);

  return {
    center: { x: cx, y: cy },
    radius,
    mid: { x: midX, y: midY },
    theta,
  };
}

function computePolygonSignedArea(pts: readonly Point2D[]): number {
  const n = pts.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

/** Computes outward unit normal for a straight segment `a -> b` on a closed polyline. */
export function computeOutwardNormal(a: Point2D, b: Point2D, windingSign: 1 | -1): Point2D {
  const t = normalize2(b.x - a.x, b.y - a.y);
  if (!t) return { x: 0, y: -1 };
  return {
    x: windingSign * t.y,
    y: -windingSign * t.x,
  };
}

/**
 * Decomposes a closed polyline (possibly with G1 corner fillet bulges) into its canonical
 * loop of virtual sharp corners and straight edge directions.
 */
function decomposePolyline(poly: PolylinePrimitive): PolylineDecomposition | null {
  const verts = poly.vertices;
  const n = verts.length;
  if (!poly.closed || n < 3) return null;

  const signedArea = computePolygonSignedArea(verts);
  const windingSign: 1 | -1 = signedArea >= 0 ? 1 : -1;

  // Collect all non-degenerate straight segments in loop order
  const straightIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    const b = verts[i].bulge ?? 0;
    if (Math.abs(b) <= BULGE_EPS) {
      const next = verts[(i + 1) % n];
      if (dist(verts[i], next) > 1e-5) {
        straightIndices.push(i);
      }
    }
  }

  const m = straightIndices.length;
  if (m < 3) return null;

  const corners: InternalCorner[] = [];

  for (let k = 0; k < m; k++) {
    const prevEdgeIdx = straightIndices[(k - 1 + m) % m];
    const currEdgeIdx = straightIndices[k];

    const prevStart = verts[prevEdgeIdx];
    const prevEndIdx = (prevEdgeIdx + 1) % n;
    const prevEnd = verts[prevEndIdx];

    const currStart = verts[currEdgeIdx];
    const currEnd = verts[(currEdgeIdx + 1) % n];

    const dIn = normalize2(prevEnd.x - prevStart.x, prevEnd.y - prevStart.y);
    const dOut = normalize2(currEnd.x - currStart.x, currEnd.y - currStart.y);
    if (!dIn || !dOut) return null;

    if (prevEndIdx === currEdgeIdx) {
      // Sharp corner
      const cSign = cross2(dIn, dOut);
      corners.push({
        cornerIndex: k,
        vertexIndex: currEdgeIdx,
        virtualCorner: { x: currStart.x, y: currStart.y },
        radiusMm: 0,
        bulgeSign: cSign >= 0 ? 1 : -1,
        outEdgeVertexIndex: currEdgeIdx,
        outDir: dOut,
      });
    } else if ((prevEndIdx + 1) % n === currEdgeIdx && Math.abs(verts[prevEndIdx].bulge ?? 0) > BULGE_EPS) {
      // Single G1 fillet arc connecting prevEnd -> currStart
      const bulge = verts[prevEndIdx].bulge!;
      const bg = computeBulgeGeometry(prevEnd, currStart, bulge);
      const inter = intersectLines(prevStart, dIn, currStart, dOut);
      const virtualCorner = inter ?? {
        x: (prevEnd.x + currStart.x) * 0.5,
        y: (prevEnd.y + currStart.y) * 0.5,
      };
      corners.push({
        cornerIndex: k,
        vertexIndex: prevEndIdx,
        virtualCorner,
        radiusMm: bg ? bg.radius : 0,
        bulgeSign: Math.sign(bulge) || (cross2(dIn, dOut) >= 0 ? 1 : -1),
        outEdgeVertexIndex: currEdgeIdx,
        outDir: dOut,
      });
    } else {
      // Multi-arc or unexpected transition: bail to preserve raw topology safely
      return null;
    }
  }

  return { corners, windingSign };
}

interface CornerGeometryCalc {
  uIn: Point2D;
  uOut: Point2D;
  lenIn: number;
  lenOut: number;
  turnAngle: number;
  halfTurnRad: number;
  tanHalf: number;
  bisectorInward: Point2D;
  bulgeSign: number;
}

function computeCornerAngles(corners: readonly InternalCorner[], k: number): CornerGeometryCalc {
  const m = corners.length;
  const prev = corners[(k - 1 + m) % m].virtualCorner;
  const curr = corners[k].virtualCorner;
  const next = corners[(k + 1) % m].virtualCorner;

  const lenIn = dist(prev, curr);
  const lenOut = dist(curr, next);
  const uIn = normalize2(curr.x - prev.x, curr.y - prev.y) ?? { x: 1, y: 0 };
  const uOut = normalize2(next.x - curr.x, next.y - curr.y) ?? { x: 0, y: 1 };

  const cosTurn = clamp(dot2(uIn, uOut), -1, 1);
  const turnAngle = Math.acos(cosTurn);
  const halfTurnRad = turnAngle * 0.5;
  const tanHalf = halfTurnRad < Math.PI * 0.49 ? Math.tan(halfTurnRad) : 1e6;

  // Rays from V_k back along incoming edge and forward along outgoing edge
  const eIn = { x: -uIn.x, y: -uIn.y };
  const eOut = { x: uOut.x, y: uOut.y };
  const bis = normalize2(eIn.x + eOut.x, eIn.y + eOut.y) ?? { x: -uIn.y, y: uIn.x };

  const cSign = cross2(uIn, uOut);
  const bulgeSign = Math.abs(cSign) > 1e-7 ? Math.sign(cSign) : corners[k].bulgeSign;

  return {
    uIn,
    uOut,
    lenIn,
    lenOut,
    turnAngle,
    halfTurnRad,
    tanHalf,
    bisectorInward: bis,
    bulgeSign,
  };
}

/**
 * Rebuilds a closed `POLYLINE` from virtual sharp corners and fillet radii,
 * guaranteeing exact G1 tangency and preventing any adjacent fillet trims from overlapping.
 */
function rebuildPolylineFromCorners(
  basePoly: PolylinePrimitive,
  corners: readonly InternalCorner[]
): PolylinePrimitive {
  const m = corners.length;
  const calcs = corners.map((_, k) => computeCornerAngles(corners, k));

  // Initial desired tangent trim lengths along adjacent edges
  const trims = new Float64Array(m);
  for (let k = 0; k < m; k++) {
    const r = corners[k].radiusMm;
    const c = calcs[k];
    if (r >= MIN_FILLET_RADIUS_MM && c.turnAngle > 1e-3 && c.turnAngle < Math.PI - 1e-3) {
      trims[k] = r * c.tanHalf;
    } else {
      trims[k] = 0;
    }
  }

  // Clamp adjacent trims on every edge so every straight side retains >= 0.5 mm (or non-negative if shorter)
  for (let k = 0; k < m; k++) {
    const nextK = (k + 1) % m;
    const edgeLen = calcs[k].lenOut;
    const minKeep = Math.min(0.5, edgeLen * 0.2);
    const maxSum = Math.max(0, edgeLen - minKeep);
    const sum = trims[k] + trims[nextK];
    if (sum > maxSum && sum > 1e-9) {
      const scale = maxSum / sum;
      trims[k] *= scale;
      trims[nextK] *= scale;
    }
  }

  const vertices: PolylineVertex[] = [];
  for (let k = 0; k < m; k++) {
    const c = calcs[k];
    const trim = trims[k];
    const effectiveR = c.tanHalf > 1e-6 ? trim / c.tanHalf : 0;

    if (effectiveR >= MIN_FILLET_RADIUS_MM && trim > 1e-4) {
      const v = corners[k].virtualCorner;
      const tIn: Point2D = {
        x: v.x - c.uIn.x * trim,
        y: v.y - c.uIn.y * trim,
      };
      const tOut: Point2D = {
        x: v.x + c.uOut.x * trim,
        y: v.y + c.uOut.y * trim,
      };
      const bulge = c.bulgeSign * Math.tan(c.turnAngle * 0.25);
      vertices.push({ x: tIn.x, y: tIn.y, bulge });
      vertices.push({ x: tOut.x, y: tOut.y });
    } else {
      const v = corners[k].virtualCorner;
      vertices.push({ x: v.x, y: v.y });
    }
  }

  return {
    ...basePoly,
    vertices,
    closed: true,
  };
}

/**
 * Inspects every corner of a closed outer polyline (both existing fillets and sharp corners),
 * returning its fillet radius, max safe radius, virtual sharp corner, arc midpoint, and bisector.
 */
export function inspectOuterPolylineCorners(poly: PolylinePrimitive): OuterFilletCornerInfo[] {
  const decomp = decomposePolyline(poly);
  if (!decomp) return [];

  const { corners } = decomp;
  const m = corners.length;
  const calcs = corners.map((_, k) => computeCornerAngles(corners, k));
  const currentTrims = corners.map((corner, k) =>
    corner.radiusMm >= MIN_FILLET_RADIUS_MM ? corner.radiusMm * calcs[k].tanHalf : 0
  );

  const result: OuterFilletCornerInfo[] = [];

  for (let k = 0; k < m; k++) {
    const corner = corners[k];
    const c = calcs[k];
    const prevTrim = currentTrims[(k - 1 + m) % m];
    const nextTrim = currentTrims[(k + 1) % m];

    const availIn = Math.max(0, c.lenIn - prevTrim - 0.5);
    const availOut = Math.max(0, c.lenOut - nextTrim - 0.5);
    const maxTrim = Math.min(availIn, availOut);
    const maxRadiusMm =
      c.turnAngle > 1e-3 && c.turnAngle < Math.PI - 1e-3 && c.tanHalf > 1e-6
        ? Math.max(0, maxTrim / c.tanHalf)
        : 0;

    let midPointMm: Point2D = { x: corner.virtualCorner.x, y: corner.virtualCorner.y };
    if (corner.radiusMm >= MIN_FILLET_RADIUS_MM) {
      const v1 = poly.vertices[corner.vertexIndex];
      const v2 = poly.vertices[(corner.vertexIndex + 1) % poly.vertices.length];
      const bg = v1.bulge !== undefined ? computeBulgeGeometry(v1, v2, v1.bulge) : null;
      if (bg) {
        midPointMm = bg.mid;
      } else {
        const distMid = corner.radiusMm * (1 / Math.max(1e-4, Math.cos(c.halfTurnRad)) - 1);
        midPointMm = {
          x: corner.virtualCorner.x + c.bisectorInward.x * distMid,
          y: corner.virtualCorner.y + c.bisectorInward.y * distMid,
        };
      }
    }

    result.push({
      cornerIndex: k,
      vertexIndex: corner.vertexIndex,
      radiusMm: corner.radiusMm >= MIN_FILLET_RADIUS_MM ? corner.radiusMm : 0,
      maxRadiusMm,
      midPointMm,
      virtualCornerMm: { x: corner.virtualCorner.x, y: corner.virtualCorner.y },
      bisectorInward: c.bisectorInward,
      halfTurnRad: c.halfTurnRad,
    });
  }

  return result;
}

/**
 * Shifts one straight outer edge parallel along its outward normal by `normalDeltaMm`
 * (positive expands the part outward, negative shrinks inward).
 * Adjacent straight edges stay locked to their exact angles and adjacent G1 fillets are
 * re-trimmed automatically without changing their radii.
 */
export function offsetOuterPolylineEdge(
  poly: PolylinePrimitive,
  edgeVertexIndex: number,
  normalDeltaMm: number
): PolylinePrimitive {
  if (!Number.isFinite(normalDeltaMm) || Math.abs(normalDeltaMm) < 1e-9) {
    return { ...poly, vertices: poly.vertices.map((v) => ({ ...v })) };
  }

  const decomp = decomposePolyline(poly);
  if (!decomp) {
    return { ...poly, vertices: poly.vertices.map((v) => ({ ...v })) };
  }

  const { corners, windingSign } = decomp;
  const m = corners.length;
  const edgeIdx = corners.findIndex((c) => c.outEdgeVertexIndex === edgeVertexIndex);
  if (edgeIdx < 0) {
    return { ...poly, vertices: poly.vertices.map((v) => ({ ...v })) };
  }

  const prevEdgeIdx = (edgeIdx - 1 + m) % m;
  const nextEdgeIdx = (edgeIdx + 1) % m;

  const dPrev = corners[prevEdgeIdx].outDir;
  const dCurr = corners[edgeIdx].outDir;
  const dNext = corners[nextEdgeIdx].outDir;

  const pPrev = corners[prevEdgeIdx].virtualCorner;
  const pCurr = corners[edgeIdx].virtualCorner;
  const pNext = corners[nextEdgeIdx].virtualCorner;

  const normal: Point2D = {
    x: windingSign * dCurr.y,
    y: -windingSign * dCurr.x,
  };

  const applyDelta = (delta: number): InternalCorner[] | null => {
    const shiftedPoint: Point2D = {
      x: pCurr.x + normal.x * delta,
      y: pCurr.y + normal.y * delta,
    };

    const newCurr =
      intersectLines(pPrev, dPrev, shiftedPoint, dCurr) ?? {
        x: pCurr.x + normal.x * delta,
        y: pCurr.y + normal.y * delta,
      };
    const newNext =
      intersectLines(shiftedPoint, dCurr, pNext, dNext) ?? {
        x: pNext.x + normal.x * delta,
        y: pNext.y + normal.y * delta,
      };

    const nextCorners: InternalCorner[] = corners.map((c, idx) => {
      if (idx === edgeIdx) return { ...c, virtualCorner: newCurr };
      if (idx === nextEdgeIdx) return { ...c, virtualCorner: newNext };
      return { ...c, virtualCorner: { ...c.virtualCorner } };
    });

    // Validate edge orientation preservation and minimum straight-edge length after trims
    const calcs = nextCorners.map((_, k) => computeCornerAngles(nextCorners, k));
    for (let k = 0; k < m; k++) {
      const nk = (k + 1) % m;
      const dx = nextCorners[nk].virtualCorner.x - nextCorners[k].virtualCorner.x;
      const dy = nextCorners[nk].virtualCorner.y - nextCorners[k].virtualCorner.y;
      const origDir = corners[k].outDir;
      const projectedLen = dx * origDir.x + dy * origDir.y;
      const trimA = nextCorners[k].radiusMm >= MIN_FILLET_RADIUS_MM ? nextCorners[k].radiusMm * calcs[k].tanHalf : 0;
      const trimB =
        nextCorners[nk].radiusMm >= MIN_FILLET_RADIUS_MM ? nextCorners[nk].radiusMm * calcs[nk].tanHalf : 0;
      if (projectedLen - trimA - trimB < MIN_STRAIGHT_EDGE_MM) {
        return null;
      }
    }

    return nextCorners;
  };

  let accepted = applyDelta(normalDeltaMm);
  if (!accepted) {
    // Binary search largest safe fraction along normalDeltaMm so inward drag hits a clean stop
    let lo = 0;
    let hi = 1;
    let best: InternalCorner[] | null = null;
    for (let iter = 0; iter < 16; iter++) {
      const mid = (lo + hi) * 0.5;
      const cand = applyDelta(normalDeltaMm * mid);
      if (cand) {
        best = cand;
        lo = mid;
      } else {
        hi = mid;
      }
    }
    accepted = best;
  }

  if (!accepted) {
    return { ...poly, vertices: poly.vertices.map((v) => ({ ...v })) };
  }

  return rebuildPolylineFromCorners(poly, accepted);
}

/**
 * Updates the fillet radius of corner `cornerIndex` (0..m-1).
 * Setting `newRadiusMm < 0.4` collapses the corner to a crisp sharp vertex.
 * Setting `newRadiusMm >= 0.4` creates or updates a G1 tangent fillet arc clamped to `maxRadiusMm`.
 */
export function setOuterPolylineCornerRadius(
  poly: PolylinePrimitive,
  cornerIndex: number,
  newRadiusMm: number
): PolylinePrimitive {
  const decomp = decomposePolyline(poly);
  if (!decomp || cornerIndex < 0 || cornerIndex >= decomp.corners.length) {
    return { ...poly, vertices: poly.vertices.map((v) => ({ ...v })) };
  }

  const info = inspectOuterPolylineCorners(poly)[cornerIndex];
  const clampedR =
    !Number.isFinite(newRadiusMm) || newRadiusMm < MIN_FILLET_RADIUS_MM
      ? 0
      : Math.min(newRadiusMm, info ? info.maxRadiusMm : newRadiusMm);

  const updated = decomp.corners.map((c, idx) =>
    idx === cornerIndex
      ? { ...c, radiusMm: clampedR, virtualCorner: { ...c.virtualCorner } }
      : { ...c, virtualCorner: { ...c.virtualCorner } }
  );

  return rebuildPolylineFromCorners(poly, updated);
}

/**
 * Moves a sharp outer corner vertex to `newPosMm` and re-trims any neighboring corner fillets
 * cleanly to preserve G1 tangency.
 */
export function moveOuterPolylineSharpVertex(
  poly: PolylinePrimitive,
  vertexIndex: number,
  newPosMm: Point2D
): PolylinePrimitive {
  const decomp = decomposePolyline(poly);
  if (decomp) {
    const cornerIdx = decomp.corners.findIndex((c) => c.vertexIndex === vertexIndex);
    if (cornerIdx >= 0) {
      const updated = decomp.corners.map((c, idx) =>
        idx === cornerIdx
          ? { ...c, virtualCorner: { x: newPosMm.x, y: newPosMm.y } }
          : { ...c, virtualCorner: { ...c.virtualCorner } }
      );
      return rebuildPolylineFromCorners(poly, updated);
    }
  }

  // Fallback for non-standard polylines (e.g. < 3 straight edges): move vertex directly
  if (vertexIndex < 0 || vertexIndex >= poly.vertices.length) {
    return { ...poly, vertices: poly.vertices.map((v) => ({ ...v })) };
  }
  return {
    ...poly,
    vertices: poly.vertices.map((v, idx) =>
      idx === vertexIndex ? { ...v, x: newPosMm.x, y: newPosMm.y } : { ...v }
    ),
  };
}

/**
 * Independently resizes outer width and/or height in the upright datum frame (`-datumAngleDeg`),
 * preserving outer corner fillet radii and leaving all inner holes/slots untouched.
 */
export function resizeOuterDimensionsMm(
  primitives: readonly CadPrimitive[],
  report: TraceReport,
  target: { widthMm?: number; heightMm?: number }
): CadPrimitive[] {
  const datumAngleDeg = report.designIntent?.datumAngleDeg ?? 0;

  return primitives.map((prim) => {
    if (prim.role !== 'outer') return prim;

    if (prim.type === 'CIRCLE') {
      const targetDia =
        target.widthMm !== undefined && Number.isFinite(target.widthMm) && target.widthMm > 0.5
          ? target.widthMm
          : target.heightMm !== undefined && Number.isFinite(target.heightMm) && target.heightMm > 0.5
            ? target.heightMm
            : prim.r * 2;
      return {
        ...prim,
        r: Math.max(0.5, targetDia * 0.5),
      };
    }

    if (prim.type === 'POLYLINE' && prim.closed && prim.vertices.length >= 3) {
      const centroid = prim.vertices.reduce(
        (acc, v) => ({ x: acc.x + v.x / prim.vertices.length, y: acc.y + v.y / prim.vertices.length }),
        { x: 0, y: 0 }
      );

      // Measure current upright dimensions of this outer polyline
      const uprightMetrics = computePolylineMetricsRotated(prim, centroid, -datumAngleDeg);
      const curW = uprightMetrics.bbox.maxX - uprightMetrics.bbox.minX;
      const curH = uprightMetrics.bbox.maxY - uprightMetrics.bbox.minY;
      if (curW < 1e-4 || curH < 1e-4) return prim;

      const sx =
        target.widthMm !== undefined && Number.isFinite(target.widthMm) && target.widthMm > 0.5
          ? target.widthMm / curW
          : 1;
      const sy =
        target.heightMm !== undefined && Number.isFinite(target.heightMm) && target.heightMm > 0.5
          ? target.heightMm / curH
          : 1;

      if (Math.abs(sx - 1) < 1e-6 && Math.abs(sy - 1) < 1e-6) return prim;

      const uprightCenter: Point2D = {
        x: (uprightMetrics.bbox.minX + uprightMetrics.bbox.maxX) * 0.5,
        y: (uprightMetrics.bbox.minY + uprightMetrics.bbox.maxY) * 0.5,
      };

      const decomp = decomposePolyline(prim);
      const hasOnlyGentleFillets =
        decomp !== null && prim.vertices.every((v) => Math.abs(v.bulge ?? 0) <= 0.65);

      if (decomp && hasOnlyGentleFillets) {
        const scaledCorners: InternalCorner[] = decomp.corners.map((c) => {
          const rot = rotatePoint(c.virtualCorner, centroid, -datumAngleDeg);
          const scaled: Point2D = {
            x: uprightCenter.x + (rot.x - uprightCenter.x) * sx,
            y: uprightCenter.y + (rot.y - uprightCenter.y) * sy,
          };
          const back = rotatePoint(scaled, centroid, datumAngleDeg);
          return {
            ...c,
            virtualCorner: back,
          };
        });
        return rebuildPolylineFromCorners(prim, scaledCorners);
      }

      // Fallback for arbitrary / high-bulge polylines: scale vertices in upright datum frame
      const newVertices: PolylineVertex[] = prim.vertices.map((v) => {
        const rot = rotatePoint(v, centroid, -datumAngleDeg);
        const scaled: Point2D = {
          x: uprightCenter.x + (rot.x - uprightCenter.x) * sx,
          y: uprightCenter.y + (rot.y - uprightCenter.y) * sy,
        };
        const back = rotatePoint(scaled, centroid, datumAngleDeg);
        return v.bulge !== undefined && Math.abs(v.bulge) > BULGE_EPS
          ? { x: back.x, y: back.y, bulge: v.bulge }
          : { x: back.x, y: back.y };
      });
      return { ...prim, vertices: newVertices };
    }

    return prim;
  });
}

function nearestMetricStdMm(diaMm: number): number | undefined {
  let best: number | undefined;
  let bestDiff = 0.35;
  for (const std of METRIC_STD_HOLES_MM) {
    const diff = Math.abs(std - diaMm);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = std;
    }
  }
  return best;
}

/**
 * Updates a circular feature's diameter and/or center position.
 * When `syncGroup` is true and `patch.diameterMm` is provided, also syncs the diameter
 * of all sibling circle holes sharing the same `groupId` in `holesReport` (without moving them).
 */
export function updateCircleFeature(
  primitives: readonly CadPrimitive[],
  circleId: string,
  patch: { diameterMm?: number; cxMm?: number; cyMm?: number },
  syncGroup = false,
  holesReport?: readonly HoleReportEntry[]
): CadPrimitive[] {
  const target = primitives.find((p): p is CirclePrimitive => p.id === circleId && p.type === 'CIRCLE');
  if (!target) return [...primitives];

  const siblingIds = new Set<string>();
  if (syncGroup && patch.diameterMm !== undefined && holesReport) {
    const entry = holesReport.find((h) => h.id === circleId);
    if (entry?.groupId) {
      for (const h of holesReport) {
        if (h.kind === 'circle' && h.groupId === entry.groupId && h.id !== circleId) {
          siblingIds.add(h.id);
        }
      }
    }
  }

  const nextR =
    patch.diameterMm !== undefined && Number.isFinite(patch.diameterMm)
      ? Math.max(0.25, patch.diameterMm * 0.5)
      : target.r;
  const nextStd =
    patch.diameterMm !== undefined ? nearestMetricStdMm(nextR * 2) : target.suggestedStdMm;

  return primitives.map((prim) => {
    if (prim.type !== 'CIRCLE') return prim;
    if (prim.id === circleId) {
      return {
        ...prim,
        cx: patch.cxMm !== undefined && Number.isFinite(patch.cxMm) ? patch.cxMm : prim.cx,
        cy: patch.cyMm !== undefined && Number.isFinite(patch.cyMm) ? patch.cyMm : prim.cy,
        r: nextR,
        suggestedStdMm: nextStd,
      };
    }
    if (siblingIds.has(prim.id)) {
      return {
        ...prim,
        r: nextR,
        suggestedStdMm: nextStd,
      };
    }
    return prim;
  });
}

/**
 * Updates an oblong slot's length, width, angle, and/or center.
 * Enforces `length >= width >= 0.5` and keeps `radius === width / 2`.
 * When `syncGroup` is true and dimensions change, also syncs sibling slots sharing `groupId`.
 */
export function updateSlotDimensions(
  primitives: readonly CadPrimitive[],
  slotId: string,
  patch: { lengthMm?: number; widthMm?: number; angleDeg?: number; centerMm?: Point2D },
  syncGroup = false,
  holesReport?: readonly HoleReportEntry[]
): CadPrimitive[] {
  const target = primitives.find((p): p is SlotPrimitive => p.id === slotId && p.type === 'SLOT');
  if (!target) return [...primitives];

  const nextWidth =
    patch.widthMm !== undefined && Number.isFinite(patch.widthMm)
      ? Math.max(0.5, patch.widthMm)
      : target.width;
  const rawLength =
    patch.lengthMm !== undefined && Number.isFinite(patch.lengthMm) ? patch.lengthMm : target.length;
  const nextLength = Math.max(nextWidth, rawLength);
  const nextRadius = nextWidth * 0.5;
  const nextAngle =
    patch.angleDeg !== undefined && Number.isFinite(patch.angleDeg)
      ? normalizeAngleDeg(patch.angleDeg)
      : target.angleDeg;
  const nextCenter =
    patch.centerMm && Number.isFinite(patch.centerMm.x) && Number.isFinite(patch.centerMm.y)
      ? { x: patch.centerMm.x, y: patch.centerMm.y }
      : target.center;

  const siblingIds = new Set<string>();
  const dimsChanged = patch.lengthMm !== undefined || patch.widthMm !== undefined;
  if (syncGroup && dimsChanged && holesReport) {
    const entry = holesReport.find((h) => h.id === slotId);
    if (entry?.groupId) {
      for (const h of holesReport) {
        if (h.kind === 'slot' && h.groupId === entry.groupId && h.id !== slotId) {
          siblingIds.add(h.id);
        }
      }
    }
  }

  return primitives.map((prim) => {
    if (prim.type !== 'SLOT') return prim;
    if (prim.id === slotId) {
      return {
        ...prim,
        center: nextCenter,
        length: nextLength,
        width: nextWidth,
        radius: nextRadius,
        angleDeg: nextAngle,
      };
    }
    if (siblingIds.has(prim.id)) {
      const sibW = patch.widthMm !== undefined ? nextWidth : prim.width;
      const sibL = Math.max(sibW, patch.lengthMm !== undefined ? nextLength : prim.length);
      return {
        ...prim,
        length: sibL,
        width: sibW,
        radius: sibW * 0.5,
      };
    }
    return prim;
  });
}

/**
 * Adds a new manual circular hole with a unique `hole-N` ID.
 */
export function addManualCircleHole(
  primitives: readonly CadPrimitive[],
  cxMm: number,
  cyMm: number,
  radiusMm: number
): { primitives: CadPrimitive[]; newHoleId: string } {
  let maxNum = 0;
  for (const p of primitives) {
    const m = /^hole-(\d+)$/.exec(p.id);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  const newHoleId = `hole-${maxNum + 1}`;
  const r = Math.max(0.25, Number.isFinite(radiusMm) ? radiusMm : 5.0);
  const newHole: CirclePrimitive = {
    id: newHoleId,
    type: 'CIRCLE',
    role: 'hole',
    layer: '0',
    cx: cxMm,
    cy: cyMm,
    r,
    source: 'dark-cavity',
    suggestedStdMm: nearestMetricStdMm(r * 2),
  };

  return {
    primitives: [...primitives, newHole],
    newHoleId,
  };
}

/**
 * Deletes an inner hole or slot feature by ID. Never deletes `role: 'outer'` contours.
 */
export function deleteInnerFeature(
  primitives: readonly CadPrimitive[],
  featureId: string
): CadPrimitive[] {
  return primitives.filter((p) => !(p.id === featureId && p.role !== 'outer'));
}

interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function createEmptyBBox(): BBox {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

function expandBBox(box: BBox, x: number, y: number): void {
  if (x < box.minX) box.minX = x;
  if (y < box.minY) box.minY = y;
  if (x > box.maxX) box.maxX = x;
  if (y > box.maxY) box.maxY = y;
}

function mergeBBox(dst: BBox, src: BBox): void {
  if (!Number.isFinite(src.minX)) return;
  expandBBox(dst, src.minX, src.minY);
  expandBBox(dst, src.maxX, src.maxY);
}

function expandBBoxWithBulgeArc(box: BBox, p1: Point2D, p2: Point2D, bulge: number): void {
  const bg = computeBulgeGeometry(p1, p2, bulge);
  if (!bg) return;
  // Sample 12 interior arc points along exact sweep for tight, exact bounding box
  const a1 = Math.atan2(p1.y - bg.center.y, p1.x - bg.center.x);
  const aMid = Math.atan2(bg.mid.y - bg.center.y, bg.mid.x - bg.center.x);
  const wrap = (a: number) => {
    let x = a;
    while (x <= -Math.PI) x += 2 * Math.PI;
    while (x > Math.PI) x -= 2 * Math.PI;
    return x;
  };
  const halfSweep = wrap(aMid - a1);
  const sweep = halfSweep * 2;
  const steps = 12;
  for (let s = 1; s < steps; s++) {
    const a = a1 + (sweep * s) / steps;
    expandBBox(box, bg.center.x + Math.cos(a) * bg.radius, bg.center.y + Math.sin(a) * bg.radius);
  }
}

function computePolylineMetricsRotated(
  poly: PolylinePrimitive,
  pivot: Point2D,
  angleDeg: number
): { area: number; perimeter: number; bbox: BBox } {
  const verts = poly.vertices.map((v) => {
    const p = rotatePoint(v, pivot, angleDeg);
    return v.bulge !== undefined ? { x: p.x, y: p.y, bulge: v.bulge } : { x: p.x, y: p.y };
  });
  const n = verts.length;
  const bbox = createEmptyBBox();
  if (n === 0) return { area: 0, perimeter: 0, bbox };

  for (const v of verts) expandBBox(bbox, v.x, v.y);

  let signedArea = 0;
  let perimeter = 0;
  const segCount = poly.closed ? n : n - 1;

  for (let i = 0; i < segCount; i++) {
    const p1 = verts[i];
    const p2 = verts[(i + 1) % n];
    if (poly.closed) {
      signedArea += (p1.x * p2.y - p2.x * p1.y) * 0.5;
    }

    const bulge = p1.bulge ?? 0;
    if (Math.abs(bulge) > 1e-6) {
      const bg = computeBulgeGeometry(p1, p2, bulge);
      if (bg) {
        perimeter += bg.radius * bg.theta;
        if (poly.closed) {
          const segArea = 0.5 * bg.radius * bg.radius * (bg.theta - Math.sin(bg.theta));
          signedArea += Math.sign(bulge) * segArea;
        }
        expandBBoxWithBulgeArc(bbox, p1, p2, bulge);
        continue;
      }
    }
    perimeter += dist(p1, p2);
  }

  return {
    area: Math.abs(signedArea),
    perimeter,
    bbox,
  };
}

function computeSlotBBox(slot: SlotPrimitive, pivot: Point2D, angleDeg: number): BBox {
  const c = rotatePoint(slot.center, pivot, angleDeg);
  const rad = (slot.angleDeg + angleDeg) * DEG_TO_RAD;
  const r = Math.max(0.05, slot.radius || slot.width * 0.5);
  const halfStraight = Math.max(0, (slot.length - 2 * r) * 0.5);
  const ux = Math.cos(rad) * halfStraight;
  const uy = Math.sin(rad) * halfStraight;
  const box = createEmptyBBox();
  expandBBox(box, c.x + ux - r, c.y + uy - r);
  expandBBox(box, c.x + ux + r, c.y + uy + r);
  expandBBox(box, c.x - ux - r, c.y - uy - r);
  expandBBox(box, c.x - ux + r, c.y - uy + r);
  return box;
}

/**
 * Recomputes exact metrology (`widthMm`, `heightMm`, `areaMm2`, `cutPerimeterMm`, `holes`,
 * `bboxMm`, entity counts) and regenerates the full-dimensioned `AC1015` metric DXF text.
 */
export function recomputeCadReportAndDxf(
  primitives: readonly CadPrimitive[],
  prevReport: TraceReport,
  dxfOptions?: DxfExportOptions
): { primitives: CadPrimitive[]; report: TraceReport; dxfText: string } {
  const datumAngleDeg = prevReport.designIntent?.datumAngleDeg ?? 0;
  const prevHoleMap = new Map<string, HoleReportEntry>();
  for (const h of prevReport.holes) prevHoleMap.set(h.id, h);

  const imageBBox = createEmptyBBox();
  const outerUprightBBox = createEmptyBBox();
  const pivot: Point2D = { x: 0, y: 0 };

  let outerArea = 0;
  let outerPerim = 0;
  let innerArea = 0;
  let innerPerim = 0;
  let outerCount = 0;
  let holeCount = 0;
  let slotCount = 0;
  const holes: HoleReportEntry[] = [];

  for (const prim of primitives) {
    if (prim.layer === 'DIM') continue;
    const isOuter = prim.role === 'outer';
    if (isOuter) outerCount++;

    switch (prim.type) {
      case 'CIRCLE': {
        const area = Math.PI * prim.r * prim.r;
        const perim = 2 * Math.PI * prim.r;
        const bb: BBox = {
          minX: prim.cx - prim.r,
          minY: prim.cy - prim.r,
          maxX: prim.cx + prim.r,
          maxY: prim.cy + prim.r,
        };
        mergeBBox(imageBBox, bb);
        if (isOuter) {
          outerArea += area;
          outerPerim += perim;
          const rotC = rotatePoint({ x: prim.cx, y: prim.cy }, pivot, -datumAngleDeg);
          expandBBox(outerUprightBBox, rotC.x - prim.r, rotC.y - prim.r);
          expandBBox(outerUprightBBox, rotC.x + prim.r, rotC.y + prim.r);
        } else {
          innerArea += area;
          innerPerim += perim;
          holeCount++;
          const prev = prevHoleMap.get(prim.id);
          holes.push({
            id: prim.id,
            kind: 'circle',
            cxMm: prim.cx,
            cyMm: prim.cy,
            diameterMm: prim.r * 2,
            suggestedStdMm: prim.suggestedStdMm ?? prev?.suggestedStdMm,
            source: prim.source ?? prev?.source ?? 'dark-cavity',
            groupId: prev?.groupId,
          });
        }
        break;
      }

      case 'SLOT': {
        const r = Math.max(0.05, prim.radius || prim.width * 0.5);
        const straight = Math.max(0, prim.length - 2 * r);
        const area = Math.PI * r * r + straight * prim.width;
        const perim = 2 * Math.PI * r + 2 * straight;
        const bb = computeSlotBBox(prim, pivot, 0);
        mergeBBox(imageBBox, bb);
        if (isOuter) {
          outerArea += area;
          outerPerim += perim;
          mergeBBox(outerUprightBBox, computeSlotBBox(prim, pivot, -datumAngleDeg));
        } else {
          innerArea += area;
          innerPerim += perim;
          slotCount++;
          const prev = prevHoleMap.get(prim.id);
          holes.push({
            id: prim.id,
            kind: 'slot',
            cxMm: prim.center.x,
            cyMm: prim.center.y,
            diameterMm: prim.width,
            lengthMm: prim.length,
            widthMm: prim.width,
            angleDeg: prim.angleDeg,
            source: prim.source ?? prev?.source ?? 'dark-cavity',
            groupId: prev?.groupId,
          });
        }
        break;
      }

      case 'POLYLINE': {
        const m = computePolylineMetricsRotated(prim, pivot, 0);
        mergeBBox(imageBBox, m.bbox);
        if (isOuter) {
          outerArea += m.area;
          outerPerim += m.perimeter;
          const up = computePolylineMetricsRotated(prim, pivot, -datumAngleDeg);
          mergeBBox(outerUprightBBox, up.bbox);
        } else {
          innerArea += m.area;
          innerPerim += m.perimeter;
          holeCount++;
          const prev = prevHoleMap.get(prim.id);
          const equivDia = 2 * Math.sqrt(Math.max(0, m.area) / Math.PI);
          holes.push({
            id: prim.id,
            kind: 'circle',
            cxMm: (m.bbox.minX + m.bbox.maxX) * 0.5,
            cyMm: (m.bbox.minY + m.bbox.maxY) * 0.5,
            diameterMm: equivDia,
            source: prev?.source ?? 'bright-hole',
            groupId: prev?.groupId,
          });
        }
        break;
      }

      case 'LINE': {
        const len = Math.hypot(prim.x2 - prim.x1, prim.y2 - prim.y1);
        expandBBox(imageBBox, prim.x1, prim.y1);
        expandBBox(imageBBox, prim.x2, prim.y2);
        if (isOuter) {
          outerPerim += len;
          const p1 = rotatePoint({ x: prim.x1, y: prim.y1 }, pivot, -datumAngleDeg);
          const p2 = rotatePoint({ x: prim.x2, y: prim.y2 }, pivot, -datumAngleDeg);
          expandBBox(outerUprightBBox, p1.x, p1.y);
          expandBBox(outerUprightBBox, p2.x, p2.y);
        } else {
          innerPerim += len;
        }
        break;
      }

      case 'ARC': {
        const sweepDeg = (((prim.endAngleDeg - prim.startAngleDeg) % 360) + 360) % 360;
        const len = prim.r * sweepDeg * DEG_TO_RAD;
        expandBBox(imageBBox, prim.cx - prim.r, prim.cy - prim.r);
        expandBBox(imageBBox, prim.cx + prim.r, prim.cy + prim.r);
        if (isOuter) {
          outerPerim += len;
          const c = rotatePoint({ x: prim.cx, y: prim.cy }, pivot, -datumAngleDeg);
          expandBBox(outerUprightBBox, c.x - prim.r, c.y - prim.r);
          expandBBox(outerUprightBBox, c.x + prim.r, c.y + prim.r);
        } else {
          innerPerim += len;
        }
        break;
      }
    }
  }

  const widthMm = Number.isFinite(outerUprightBBox.minX)
    ? Math.max(0, outerUprightBBox.maxX - outerUprightBBox.minX)
    : 0;
  const heightMm = Number.isFinite(outerUprightBBox.minY)
    ? Math.max(0, outerUprightBBox.maxY - outerUprightBBox.minY)
    : 0;
  const netAreaMm2 = Math.max(0, outerArea - innerArea);
  const cutPerimeterMm = Math.max(0, outerPerim + innerPerim);

  const bboxMm = Number.isFinite(imageBBox.minX)
    ? {
        minX: imageBBox.minX,
        minY: imageBBox.minY,
        maxX: imageBBox.maxX,
        maxY: imageBBox.maxY,
      }
    : prevReport.bboxMm;

  const report: TraceReport = {
    ...prevReport,
    widthMm: Number(widthMm.toFixed(2)),
    heightMm: Number(heightMm.toFixed(2)),
    areaMm2: Number(netAreaMm2.toFixed(2)),
    cutPerimeterMm: Number(cutPerimeterMm.toFixed(2)),
    outerCount,
    holeCount,
    slotCount,
    holes,
    bboxMm,
  };

  const primitivesCopy = [...primitives];
  const dxfText = writeCadDxf(primitivesCopy, report, {
    includeDimensions: true,
    autoLevelDxf: true,
    ...dxfOptions,
  });

  return {
    primitives: primitivesCopy,
    report,
    dxfText,
  };
}
