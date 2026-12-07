/**
 * GlobFit-Style Mechanical Design-Intent Discovery Engine (v2).
 *
 * Discovers global CAD engineering intent from sub-pixel edge/caliper observations & contours:
 *   1. Principal Part Datum (`datumAngleDeg`) to 0.05 deg accuracy
 *   2. Bilateral Reflection Symmetry Axis (`u = 0` in datum frame) with asymmetric-corner guard
 *   3. Archetype classification:
 *      - `'concentric-ring'`  (e.g., 002.jpg annular washer/flange)
 *      - `'symmetric-y-yoke'` (e.g., 005.jpg welded Y-yoke / U-bracket constant-width ribbon)
 *      - `'prismatic-plate'`  (e.g., 001.jpg, 003.jpg, 004.jpg laser-cut plates)
 *   4. Constant-width ribbon/limb parameter extraction (rejecting 3D inner side-wall & floor stains)
 *   5. Hole & Slot group equalization, bolt-pattern grid alignment, and standard metric Ø snapping
 */

import {
  STANDARD_METRIC_HOLES_MM,
  type CadPrimitive,
  type CirclePrimitive,
  type Point2D,
  type PolylinePrimitive,
  type PolylineVertex,
  type ScaleStatus,
  type SlotPrimitive,
  type SymmetryMasterSide,
  type TraceParams,
} from '../types';

export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;
const BULGE_EPS = 1e-6;

// ============================================================================
// Public Observation & Analysis Interfaces
// ============================================================================

export interface SubpixelLineObservation {
  /** Line endpoints in rectified-image-aligned mm (+X right, +Y down) */
  p1: Point2D;
  p2: Point2D;
  /** Sub-pixel edge gradient SNR / sharpness weight (higher = cleaner edge) */
  snr: number;
  /** Semantic edge role from subpixelEdges.ts */
  kind?: 'outer' | 'inner-crease' | 'sidewall';
}

export interface SubpixelHoleObservation {
  id: string;
  kind: 'circle' | 'slot';
  center: Point2D;
  diameterMm: number;
  lengthMm?: number;
  widthMm?: number;
  angleDeg?: number;
  snr?: number;
  source?: 'bright-hole' | 'dark-cavity';
}

export interface CadSolverInput {
  /** Initial fitted primitives in rectified-image-aligned mm (+X right, +Y down) */
  primitives: readonly CadPrimitive[];
  /** Optional raw outer contour points in mm (Y-down) for high-precision symmetry & ribbon fitting */
  outerContourMm?: readonly Point2D[];
  /** Optional full-resolution sub-pixel straight edge & internal 3D crease observations */
  subpixelLines?: readonly SubpixelLineObservation[];
  /** Optional full-resolution radial caliper hole/slot observations */
  subpixelHoles?: readonly SubpixelHoleObservation[];
  /** Optional coarse solidity ratio (area / convexHullArea); computed if omitted */
  solidity?: number;
  /** Optional 3D tall/bent bracket hint (e.g. 005.jpg) */
  is3DPart?: boolean;
  /** Active TraceParams controlling mechanical regularization */
  params: TraceParams;
  /** Scale calibration status */
  scaleStatus?: ScaleStatus;
}

export type CadArchetype = 'concentric-ring' | 'symmetric-y-yoke' | 'prismatic-plate';

export interface DatumFrame {
  /** Pivot / symmetry axis center in image-aligned mm */
  origin: Point2D;
  /** Datum tilt angle in degrees (rotating image points by -datumAngleDeg levels the part upright) */
  datumAngleDeg: number;
  cosA: number;
  sinA: number;
}

export interface YYokeParameters {
  /** Whether the stem is at top (vMin) or bottom (vMax, flips v sign internally) */
  invertedV: boolean;
  vTop: number;
  vWeld: number;
  vKneeOut: number;
  vBot: number;
  wStem: number;
  halfWidthOuter: number;
  tStrip: number;
  /** Arm angle from vertical (radians, > 0) */
  armAngleRad: number;
  /** Outer knee bend radius in mm */
  rOuterKnee: number;
  /** Concentric inner knee bend radius in mm (0 if mitered) */
  rInnerKnee: number;
  /** Inner fork apex vertical position */
  vApex: number;
  /** Which side drove measurement ('auto' | 'left' | 'right') */
  masterUsed: SymmetryMasterSide;
}

export interface RegularizedHole {
  id: string;
  kind: 'circle';
  /** Center in upright datum (u, v) mm */
  u: number;
  v: number;
  r: number;
  source: 'bright-hole' | 'dark-cavity';
  suggestedStdMm?: number;
  groupId?: string;
  /** Snapped to symmetry axis u = 0 */
  onSymmetryAxis: boolean;
  /** Index of symmetric partner in array, if paired */
  symPartnerIdx?: number;
}

export interface RegularizedSlot {
  id: string;
  kind: 'slot';
  u: number;
  v: number;
  length: number;
  width: number;
  angleDeg: number;
  source: 'bright-hole' | 'dark-cavity';
  suggestedStdMm?: number;
  groupId?: string;
  symPartnerIdx?: number;
}

export interface DesignIntentAnalysis {
  archetype: CadArchetype;
  datum: DatumFrame;
  solidity: number;
  symmetryScore: number;
  symmetryApplied: boolean;
  hasAsymmetricCornerFillet: boolean;
  parallelStripApplied: boolean;
  yYoke?: YYokeParameters;
  uprightContour: Point2D[];
  regularizedHoles: RegularizedHole[];
  regularizedSlots: RegularizedSlot[];
  equalizedHoleGroups: number;
  constraintsSummary: string[];
}

// ============================================================================
// Coordinate Frame & Basic Geometric Utilities
// ============================================================================

export function makeDatumFrame(origin: Point2D, datumAngleDeg: number): DatumFrame {
  const rad = datumAngleDeg * DEG_TO_RAD;
  return {
    origin: { x: origin.x, y: origin.y },
    datumAngleDeg,
    cosA: Math.cos(rad),
    sinA: Math.sin(rad),
  };
}

/** Transforms image-aligned mm (x, y) into upright datum (u, v) by rotating -datumAngleDeg. */
export function toDatum(p: Point2D, d: DatumFrame): Point2D {
  const dx = p.x - d.origin.x;
  const dy = p.y - d.origin.y;
  return {
    x: dx * d.cosA + dy * d.sinA,
    y: -dx * d.sinA + dy * d.cosA,
  };
}

/** Transforms upright datum (u, v) back into image-aligned mm (x, y) by rotating +datumAngleDeg. */
export function fromDatum(uv: Point2D, d: DatumFrame): Point2D {
  return {
    x: d.origin.x + uv.x * d.cosA - uv.y * d.sinA,
    y: d.origin.y + uv.x * d.sinA + uv.y * d.cosA,
  };
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);
}

export function quantile(values: readonly number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = Math.max(0, Math.min(sorted.length - 1, q * (sorted.length - 1)));
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function signedPolygonArea(pts: readonly Point2D[]): number {
  let s = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    s += a.x * b.y - b.x * a.y;
  }
  return s * 0.5;
}

/** Samples a bulged polyline into a dense uniform point cloud (~stepMm spacing). */
export function samplePolylineDense(
  verts: readonly PolylineVertex[],
  closed: boolean,
  stepMm = 1.5
): Point2D[] {
  const out: Point2D[] = [];
  const n = verts.length;
  if (n < 2) return out;
  const segCount = closed ? n : n - 1;

  for (let i = 0; i < segCount; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const chord = Math.hypot(dx, dy);
    if (chord < 1e-6) continue;

    if (a.bulge && Math.abs(a.bulge) > BULGE_EPS) {
      const bulge = a.bulge;
      const sweep = 4 * Math.atan(bulge);
      const radius = (chord * (1 + bulge * bulge)) / (4 * Math.abs(bulge));
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      const nx = -dy / chord;
      const ny = dx / chord;
      const centerDist = ((1 - bulge * bulge) / (4 * bulge)) * chord;
      const cx = mx + nx * centerDist;
      const cy = my + ny * centerDist;
      const startAngle = Math.atan2(a.y - cy, a.x - cx);
      const arcLen = Math.abs(sweep) * radius;
      const steps = Math.max(4, Math.min(64, Math.ceil(arcLen / Math.max(0.4, stepMm))));
      for (let k = 0; k < steps; k++) {
        const ang = startAngle + (sweep * k) / steps;
        out.push({ x: cx + radius * Math.cos(ang), y: cy + radius * Math.sin(ang) });
      }
    } else {
      const steps = Math.max(2, Math.min(120, Math.ceil(chord / Math.max(0.5, stepMm))));
      for (let k = 0; k < steps; k++) {
        const t = k / steps;
        out.push({ x: a.x + dx * t, y: a.y + dy * t });
      }
    }
  }
  return out;
}

/** Monotone chain 2D convex hull area for solidity computation. */
function computeConvexHullArea(pts: readonly Point2D[]): number {
  if (pts.length < 3) return 0;
  const sorted = [...pts].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const cross = (o: Point2D, a: Point2D, b: Point2D) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Point2D[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Point2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  const hull = [...lower, ...upper];
  return Math.abs(signedPolygonArea(hull));
}

function subsampleUniform(pts: readonly Point2D[], targetCount = 320): Point2D[] {
  if (pts.length <= targetCount) return pts.map((p) => ({ x: p.x, y: p.y }));
  const step = pts.length / targetCount;
  const out: Point2D[] = [];
  for (let i = 0; i < targetCount; i++) {
    const p = pts[Math.floor(i * step)];
    out.push({ x: p.x, y: p.y });
  }
  return out;
}

/**
 * Finds nearest metric standard hole/bore diameter within valid table bounds (<= 125 mm).
 * Never snaps or suggests a drill/bore size for large outer contours (> 125 mm).
 */
export function snapToStandardMetricDia(
  diaMm: number,
  allowSnap: boolean
): { valueMm: number; suggestedStdMm: number | undefined; snapped: boolean } {
  if (!Number.isFinite(diaMm) || diaMm <= 0 || diaMm > 125.0) {
    return { valueMm: diaMm, suggestedStdMm: undefined, snapped: false };
  }
  let best = STANDARD_METRIC_HOLES_MM[0];
  let bestDiff = Infinity;
  for (const std of STANDARD_METRIC_HOLES_MM) {
    const d = Math.abs(std - diaMm);
    if (d < bestDiff) {
      bestDiff = d;
      best = std;
    }
  }
  const relErr = bestDiff / Math.max(1e-6, best);
  const maxRel = diaMm < 14 ? 0.14 : 0.048;
  const maxSuggestRel = diaMm < 14 ? 0.18 : 0.08;
  const snapped = allowSnap && relErr <= maxRel;
  return {
    valueMm: snapped ? best : diaMm,
    suggestedStdMm: relErr <= maxSuggestRel ? best : undefined,
    snapped,
  };
}

// ============================================================================
// Datum Angle & Bilateral Reflection Symmetry Discovery
// ============================================================================

/** Computes dominant orientation mod 90 deg from outer straight edges + subpixel lines. */
function estimateEdgeDatumAngleDeg(
  outerPoly: PolylinePrimitive | null,
  subpixelLines: readonly SubpixelLineObservation[] | undefined
): number {
  let sumCos = 0;
  let sumSin = 0;
  let totalW = 0;

  if (subpixelLines && subpixelLines.length > 0) {
    for (const l of subpixelLines) {
      if (l.kind === 'sidewall') continue;
      const len = Math.hypot(l.p2.x - l.p1.x, l.p2.y - l.p1.y);
      if (len < 6) continue;
      const ang = Math.atan2(l.p2.y - l.p1.y, l.p2.x - l.p1.x);
      const w = len * (1 + Math.max(0, l.snr) * 0.15);
      sumCos += w * Math.cos(4 * ang);
      sumSin += w * Math.sin(4 * ang);
      totalW += w;
    }
  }

  if (outerPoly && outerPoly.vertices.length >= 3) {
    const n = outerPoly.vertices.length;
    const count = outerPoly.closed ? n : n - 1;
    for (let i = 0; i < count; i++) {
      const a = outerPoly.vertices[i];
      if (a.bulge && Math.abs(a.bulge) > 0.05) continue;
      const b = outerPoly.vertices[(i + 1) % n];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 4) continue;
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      sumCos += len * Math.cos(4 * ang);
      sumSin += len * Math.sin(4 * ang);
      totalW += len;
    }
  }

  if (totalW < 1e-6) return 0;
  let deg = (0.25 * Math.atan2(sumSin, sumCos)) * RAD_TO_DEG;
  // Normalize into (-45, +45]
  while (deg > 45) deg -= 90;
  while (deg <= -45) deg += 90;
  return deg;
}

/** Computes PCA principal axis angle (long axis vertical = 0 deg -> datumAngleDeg in [-90, 90]). */
function estimatePcaVerticalAngleDeg(pts: readonly Point2D[], cx: number, cy: number): number {
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of pts) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  // Major eigenvector angle
  const majorAng = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  // We want major axis vertical (90 deg in image space) => datumAngle = majorAng - 90 deg
  let deg = majorAng * RAD_TO_DEG - 90;
  while (deg > 90) deg -= 180;
  while (deg <= -90) deg += 180;
  return deg;
}

interface SymmetryEvalResult {
  score: number;
  uCenter: number;
  outerSymErrorMm: number;
}

/**
 * Evaluates bilateral reflection symmetry about a vertical axis `u = uCenter` in the frame
 * rotated by `-angleDeg` around `pivot`. Uses horizontal v-slice outer envelopes (robust to
 * 3D inner side-walls) combined with full-contour mirrored nearest-neighbor agreement.
 */
function evaluateVerticalSymmetry(
  pts: readonly Point2D[],
  pivot: Point2D,
  angleDeg: number
): SymmetryEvalResult {
  const rad = angleDeg * DEG_TO_RAD;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const n = pts.length;
  const us = new Float64Array(n);
  const vs = new Float64Array(n);
  let vMin = Infinity;
  let vMax = -Infinity;
  let uMinAll = Infinity;
  let uMaxAll = -Infinity;

  for (let i = 0; i < n; i++) {
    const dx = pts[i].x - pivot.x;
    const dy = pts[i].y - pivot.y;
    const u = dx * c + dy * s;
    const v = -dx * s + dy * c;
    us[i] = u;
    vs[i] = v;
    if (v < vMin) vMin = v;
    if (v > vMax) vMax = v;
    if (u < uMinAll) uMinAll = u;
    if (u > uMaxAll) uMaxAll = u;
  }

  const vSpan = Math.max(1e-3, vMax - vMin);
  const uSpan = Math.max(1e-3, uMaxAll - uMinAll);
  const numBins = 48;
  const binMinU = new Float64Array(numBins).fill(Infinity);
  const binMaxU = new Float64Array(numBins).fill(-Infinity);

  for (let i = 0; i < n; i++) {
    const b = Math.max(0, Math.min(numBins - 1, Math.floor(((vs[i] - vMin) / vSpan) * numBins)));
    if (us[i] < binMinU[b]) binMinU[b] = us[i];
    if (us[i] > binMaxU[b]) binMaxU[b] = us[i];
  }

  // Robust symmetry axis position uCenter = median of outer slice midpoints (immune to 1-side stains)
  const mids: number[] = [];
  for (let b = 0; b < numBins; b++) {
    if (binMinU[b] < Infinity && binMaxU[b] > -Infinity && binMaxU[b] - binMinU[b] > 1) {
      mids.push(0.5 * (binMinU[b] + binMaxU[b]));
    }
  }
  const uCenter = mids.length > 0 ? median(mids) : 0;

  // Outer envelope symmetry residual
  let envErrSum = 0;
  let envCnt = 0;
  for (let b = 0; b < numBins; b++) {
    if (binMinU[b] < Infinity && binMaxU[b] > -Infinity && binMaxU[b] - binMinU[b] > 1) {
      const leftDist = uCenter - binMinU[b];
      const rightDist = binMaxU[b] - uCenter;
      envErrSum += Math.abs(leftDist - rightDist);
      envCnt++;
    }
  }
  const outerSymErrorMm = envCnt > 0 ? envErrSum / envCnt : uSpan;

  // Mirrored nearest-neighbor overlap score (binned by v for fast O(N) evaluation)
  const vBins: number[][] = Array.from({ length: numBins }, () => []);
  for (let i = 0; i < n; i++) {
    const b = Math.max(0, Math.min(numBins - 1, Math.floor(((vs[i] - vMin) / vSpan) * numBins)));
    vBins[b].push(i);
  }

  const tolMm = Math.max(2.5, 0.045 * Math.max(uSpan, vSpan));
  let matchedPts = 0;
  for (let i = 0; i < n; i++) {
    const mu = 2 * uCenter - us[i];
    const mv = vs[i];
    const b0 = Math.max(0, Math.min(numBins - 1, Math.floor(((mv - vMin) / vSpan) * numBins)));
    let bestD2 = Infinity;
    for (let db = -2; db <= 2; db++) {
      const b = b0 + db;
      if (b < 0 || b >= numBins) continue;
      const bucket = vBins[b];
      for (let k = 0; k < bucket.length; k++) {
        const j = bucket[k];
        const du = us[j] - mu;
        const dv = vs[j] - mv;
        const d2 = du * du + dv * dv;
        if (d2 < bestD2) bestD2 = d2;
      }
    }
    if (bestD2 <= tolMm * tolMm) {
      matchedPts++;
    }
  }

  const overlapScore = n > 0 ? matchedPts / n : 0;
  const envScore = Math.max(0, 1 - outerSymErrorMm / Math.max(8, uSpan * 0.18));
  const combinedScore = 0.55 * overlapScore + 0.45 * envScore;

  return { score: combinedScore, uCenter, outerSymErrorMm };
}

/**
 * Checks if an outer polyline has an intentional single/asymmetric corner fillet
 * (like 001.jpg's large top-left R corner while top-right is a sharp 90-deg corner).
 */
function detectAsymmetricCornerFillet(
  outerPoly: PolylinePrimitive | null,
  datum: DatumFrame,
  partW: number,
  partH: number
): boolean {
  if (!outerPoly || outerPoly.vertices.length < 3) return false;
  const minSpan = Math.min(partW, partH);
  const bigRThresh = Math.max(5.0, minSpan * 0.14);

  const n = outerPoly.vertices.length;
  const bigArcs: Array<{ u: number; v: number; r: number }> = [];

  for (let i = 0; i < n; i++) {
    const a = outerPoly.vertices[i];
    if (!a.bulge || Math.abs(a.bulge) < 0.15) continue;
    const b = outerPoly.vertices[(i + 1) % n];
    const chord = Math.hypot(b.x - a.x, b.y - a.y);
    const r = (chord * (1 + a.bulge * a.bulge)) / (4 * Math.abs(a.bulge));
    if (r >= bigRThresh) {
      const mid = toDatum({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 }, datum);
      bigArcs.push({ u: mid.x, v: mid.y, r });
    }
  }

  if (bigArcs.length === 0) return false;
  // Check if every big arc has a symmetric partner on the opposite side (-u, v)
  for (const arc of bigArcs) {
    if (Math.abs(arc.u) < partW * 0.12) continue; // Centered arc is self-symmetric
    const hasPartner = bigArcs.some(
      (other) =>
        other !== arc &&
        Math.abs(other.u + arc.u) < partW * 0.22 &&
        Math.abs(other.v - arc.v) < partH * 0.22 &&
        Math.abs(other.r - arc.r) / Math.max(arc.r, other.r) < 0.35
    );
    if (!hasPartner) return true;
  }
  return false;
}

// ============================================================================
// Horizontal Slice Extractor & Y-Yoke / U-Bracket Ribbon Topology Analyzer
// ============================================================================

interface HorizontalSpan {
  uMin: number;
  uMax: number;
}

/**
 * Computes exact horizontal scanline intervals [uMin, uMax] where horizontal line `v = vQuery`
 * intersects a closed polygon `poly` in datum (u, v) coordinates.
 */
function scanlineIntersectionsAtV(poly: readonly Point2D[], vQuery: number): HorizontalSpan[] {
  const xs: number[] = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    if ((a.y <= vQuery && b.y > vQuery) || (b.y <= vQuery && a.y > vQuery)) {
      const t = (vQuery - a.y) / (b.y - a.y);
      xs.push(a.x + t * (b.x - a.x));
    }
  }
  xs.sort((a, b) => a - b);
  const spans: HorizontalSpan[] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) {
    if (xs[i + 1] - xs[i] > 0.5) {
      spans.push({ uMin: xs[i], uMax: xs[i + 1] });
    }
  }
  return spans;
}

/**
 * Attempts to recognize and extract clean parametric dimensions of a symmetric Y-Yoke / U-Bracket
 * ribbon (like 005.jpg: vertical stem -> angled arms -> concentric knee bends -> vertical parallel
 * legs -> co-linear flat bottom feet), rejecting 3D inner side-wall inflation & floor stains!
 */
function detectAndMeasureYYoke(
  uprightContour: readonly Point2D[],
  subpixelLines: readonly SubpixelLineObservation[] | undefined,
  datum: DatumFrame,
  masterSide: SymmetryMasterSide
): YYokeParameters | null {
  if (uprightContour.length < 16) return null;

  let vMin = Infinity;
  let vMax = -Infinity;
  let uMin = Infinity;
  let uMax = -Infinity;
  for (const p of uprightContour) {
    if (p.y < vMin) vMin = p.y;
    if (p.y > vMax) vMax = p.y;
    if (p.x < uMin) uMin = p.x;
    if (p.x > uMax) uMax = p.x;
  }
  const H = vMax - vMin;
  const W = uMax - uMin;
  if (H < 20 || W < 15) return null;

  // Check if single-stem is at top (vMin) or bottom (vMax)
  const topSpans = scanlineIntersectionsAtV(uprightContour, vMin + H * 0.1);
  const botSpans = scanlineIntersectionsAtV(uprightContour, vMax - H * 0.15);
  const topSingle = topSpans.length === 1 && (topSpans[0].uMax - topSpans[0].uMin) < W * 0.62;
  const botDual = botSpans.length >= 2 && botSpans[0].uMax < botSpans[botSpans.length - 1].uMin;
  const botSingle = botSpans.length === 1 && (botSpans[0].uMax - botSpans[0].uMin) < W * 0.62;
  const topDual = topSpans.length >= 2 && topSpans[0].uMax < topSpans[topSpans.length - 1].uMin;

  let invertedV = false;
  let workPoly: readonly Point2D[] = uprightContour;
  if (topSingle && botDual) {
    invertedV = false;
  } else if (botSingle && topDual) {
    invertedV = true;
    workPoly = uprightContour.map((p) => ({ x: p.x, y: -p.y }));
    const oldMin = vMin;
    vMin = -vMax;
    vMax = -oldMin;
  } else {
    return null;
  }

  // Sample 90 uniform horizontal scanlines from vMin to vMax
  interface SliceSample {
    v: number;
    spans: HorizontalSpan[];
  }
  const slices: SliceSample[] = [];
  const N = 90;
  for (let i = 1; i < N; i++) {
    const v = vMin + (H * i) / N;
    const spans = scanlineIntersectionsAtV(workPoly, v);
    if (spans.length > 0) slices.push({ v, spans });
  }

  // 1. Identify stem region (top single-span slices with narrow roughly constant width)
  const topSingleSlices = slices.filter(
    (s) => s.v < vMin + H * 0.35 && s.spans.length === 1
  );
  if (topSingleSlices.length < 4) return null;

  const upperStemWidths = topSingleSlices
    .filter((s) => s.v >= vMin + H * 0.03 && s.v <= vMin + H * 0.19)
    .map((s) => s.spans[0].uMax - s.spans[0].uMin);
  if (upperStemWidths.length < 2) return null;
  // Median over clean upper stem completely ignores localized glossy weld pinch!
  const wStem = median(upperStemWidths);
  if (wStem < W * 0.12 || wStem > W * 0.58) return null;

  // 2. Collect dual-span slices (left arm/leg & right arm/leg separated by central U/Y cavity)
  const dualSlices = slices.filter(
    (s) => s.spans.length >= 2 && s.spans[0].uMax < s.spans[s.spans.length - 1].uMin
  );
  if (dualSlices.length < 15) return null;

  // Compute outer half-width profile across dual slices
  const lowerLegSlices = dualSlices.filter((s) => s.v >= vMin + H * 0.58 && s.v <= vMax - H * 0.06);
  if (lowerLegSlices.length < 6) return null;

  const leftOuterLegAbs = lowerLegSlices.map((s) => Math.abs(s.spans[0].uMin));
  const rightOuterLegAbs = lowerLegSlices.map((s) => Math.abs(s.spans[s.spans.length - 1].uMax));
  const leftLegW = lowerLegSlices.map((s) => s.spans[0].uMax - s.spans[0].uMin);
  const rightLegW = lowerLegSlices.map((s) => {
    const last = s.spans[s.spans.length - 1];
    return last.uMax - last.uMin;
  });

  const medOutL = median(leftOuterLegAbs);
  const medOutR = median(rightOuterLegAbs);
  const halfWidthOuter =
    masterSide === 'left'
      ? medOutL
      : masterSide === 'right'
        ? medOutR
        : 0.5 * (medOutL + medOutR);

  if (halfWidthOuter <= wStem * 0.65) return null;

  // 3. Separate angled arm slices (where outer |u| grows from wStem/2 toward halfWidthOuter)
  //    from vertical leg slices (where outer |u| is within 92% of halfWidthOuter)
  const armOuterPtsL: Array<{ v: number; absU: number }> = [];
  const armOuterPtsR: Array<{ v: number; absU: number }> = [];
  const armPerpWidthsL: number[] = [];
  const armPerpWidthsR: number[] = [];

  const loU = wStem * 0.5 + (halfWidthOuter - wStem * 0.5) * 0.16;
  const hiU = wStem * 0.5 + (halfWidthOuter - wStem * 0.5) * 0.80;

  for (const s of slices) {
    if (s.v < vMin + H * 0.18 || s.v > vMin + H * 0.68) continue;
    const uL = Math.abs(s.spans[0].uMin);
    const uR = Math.abs(s.spans[s.spans.length - 1].uMax);
    if (uL >= loU && uL <= hiU) armOuterPtsL.push({ v: s.v, absU: uL });
    if (uR >= loU && uR <= hiU) armOuterPtsR.push({ v: s.v, absU: uR });
  }

  // Fit robust line absU = slope * v + intercept (Theil-Sen median slope) on angled arm(s)
  const fitArmLine = (pts: Array<{ v: number; absU: number }>): { slope: number; intercept: number } | null => {
    if (pts.length < 3) return null;
    const slopes: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const dv = pts[j].v - pts[i].v;
        if (Math.abs(dv) > 2) {
          slopes.push((pts[j].absU - pts[i].absU) / dv);
        }
      }
    }
    if (slopes.length === 0) return null;
    const slope = median(slopes);
    if (!Number.isFinite(slope) || slope < 0.12 || slope > 2.5) return null;
    const intercepts = pts.map((p) => p.absU - slope * p.v);
    return { slope, intercept: median(intercepts) };
  };

  const armFitL = fitArmLine(armOuterPtsL);
  const armFitR = fitArmLine(armOuterPtsR);
  let armSlope: number;
  let armIntercept: number;

  if (masterSide === 'left' && armFitL) {
    armSlope = armFitL.slope;
    armIntercept = armFitL.intercept;
  } else if (masterSide === 'right' && armFitR) {
    armSlope = armFitR.slope;
    armIntercept = armFitR.intercept;
  } else if (armFitL && armFitR) {
    armSlope = 0.5 * (armFitL.slope + armFitR.slope);
    armIntercept = 0.5 * (armFitL.intercept + armFitR.intercept);
  } else if (armFitL || armFitR) {
    const f = (armFitL ?? armFitR)!;
    armSlope = f.slope;
    armIntercept = f.intercept;
  } else {
    return null;
  }

  const armAngleRad = Math.atan(armSlope); // angle from vertical (> 0)
  const cosArm = Math.cos(armAngleRad);

  // Project angled outer arm straight line to stem side (u = wStem/2) and outer leg (u = halfWidthOuter)
  // This bridges cleanly right across the glossy weld seam (ZERO neck pinch!)
  const vWeldRaw = (wStem * 0.5 - armIntercept) / armSlope;
  const vKneeOutRaw = (halfWidthOuter - armIntercept) / armSlope;

  const vWeld = Math.max(vMin + H * 0.14, Math.min(vMin + H * 0.42, vWeldRaw));
  const vKneeOut = Math.max(vWeld + H * 0.12, Math.min(vMax - H * 0.18, vKneeOutRaw));

  // 4. Measure true top-face constant strip width `tStrip` (rejecting 3D inner side-wall inflation!)
  for (const s of dualSlices) {
    if (s.v >= vWeld + H * 0.05 && s.v <= vKneeOut - H * 0.04) {
      armPerpWidthsL.push((s.spans[0].uMax - s.spans[0].uMin) * cosArm);
      const last = s.spans[s.spans.length - 1];
      armPerpWidthsR.push((last.uMax - last.uMin) * cosArm);
    }
  }

  // Check if subpixelEdges provided explicit 'inner-crease' vertical lines (top-face inner edge of 3D leg!)
  const creaseWidthsL: number[] = [];
  const creaseWidthsR: number[] = [];
  if (subpixelLines && subpixelLines.length > 0) {
    for (const l of subpixelLines) {
      if (l.kind !== 'inner-crease') continue;
      const p1 = toDatum(l.p1, datum);
      const p2 = toDatum(l.p2, datum);
      if (invertedV) {
        p1.y = -p1.y;
        p2.y = -p2.y;
      }
      const du = Math.abs(p2.x - p1.x);
      const dv = Math.abs(p2.y - p1.y);
      if (dv < H * 0.12 || du > dv * 0.25) continue; // Near-vertical inner leg crease
      const uMid = 0.5 * (p1.x + p2.x);
      if (uMid < 0) {
        const w = halfWidthOuter - Math.abs(uMid);
        if (w > 4 && w < halfWidthOuter * 0.55) creaseWidthsL.push(w);
      } else {
        const w = halfWidthOuter - Math.abs(uMid);
        if (w > 4 && w < halfWidthOuter * 0.55) creaseWidthsR.push(w);
      }
    }
  }

  const tLegL = creaseWidthsL.length > 0 ? median(creaseWidthsL) : median(leftLegW);
  const tLegR = creaseWidthsR.length > 0 ? median(creaseWidthsR) : median(rightLegW);
  const tArmL = armPerpWidthsL.length > 0 ? median(armPerpWidthsL) : tLegL;
  const tArmR = armPerpWidthsR.length > 0 ? median(armPerpWidthsR) : tLegR;

  let tStripRaw: number;
  if (masterSide === 'left') {
    tStripRaw = Math.min(tLegL, tArmL * 1.15);
  } else if (masterSide === 'right') {
    tStripRaw = Math.min(tLegR, tArmR * 1.15);
  } else {
    // Physical 3D invariant: inner side-wall perspective can ONLY INFLATE leg thickness, never shrink it!
    // Picking the clean narrower leg cross-checked with angled arms removes 3D side-wall inflation cleanly.
    const cleanLeg = Math.min(tLegL, tLegR);
    const cleanArm = Math.min(tArmL, tArmR);
    tStripRaw = 0.65 * cleanLeg + 0.35 * cleanArm;
  }

  const tStrip = Math.max(
    Math.min(wStem * 0.72, halfWidthOuter * 0.16),
    Math.min(halfWidthOuter * 0.48, tStripRaw)
  );

  // 5. Co-linear flat bottom feet `vBot` (rejecting single-side floor stain/spur notches!)
  const footVsL: number[] = [];
  const footVsR: number[] = [];
  const minFootU = halfWidthOuter - tStrip * 1.15;
  for (const p of workPoly) {
    if (p.y < vMax - H * 0.14) continue;
    if (p.x <= -minFootU && p.x >= -halfWidthOuter - tStrip * 0.25) footVsL.push(p.y);
    if (p.x >= minFootU && p.x <= halfWidthOuter + tStrip * 0.25) footVsR.push(p.y);
  }
  const vBotL = footVsL.length > 0 ? quantile(footVsL, 0.85) : vMax;
  const vBotR = footVsR.length > 0 ? quantile(footVsR, 0.85) : vMax;
  const vBot =
    masterSide === 'left'
      ? vBotL
      : masterSide === 'right'
        ? vBotR
        : Math.abs(vBotL - vBotR) < H * 0.04
          ? 0.5 * (vBotL + vBotR)
          : Math.min(vBotL, vBotR); // Stain/shadow protrudes downward, true metal foot is cleaner

  // 6. Outer knee fillet radius `R_out` & concentric inner radius `R_in`
  // Measure how far the observed contour cuts inside the sharp outer knee corner (halfWidthOuter, vKneeOut)
  let minCornerDistL = Infinity;
  let minCornerDistR = Infinity;
  for (const p of workPoly) {
    if (Math.abs(p.y - vKneeOut) > tStrip * 1.6) continue;
    const dL = Math.hypot(p.x + halfWidthOuter, p.y - vKneeOut);
    const dR = Math.hypot(p.x - halfWidthOuter, p.y - vKneeOut);
    if (dL < minCornerDistL) minCornerDistL = dL;
    if (dR < minCornerDistR) minCornerDistR = dR;
  }
  const cornerInset =
    masterSide === 'left'
      ? minCornerDistL
      : masterSide === 'right'
        ? minCornerDistR
        : 0.5 * (minCornerDistL + minCornerDistR);

  // For circular tangent fillet of bend angle alpha: cornerDist = R * (sec(alpha/2) - 1)
  const secHalfMinus1 = 1 / Math.cos(armAngleRad * 0.5) - 1;
  const estROut = secHalfMinus1 > 0.01 && Number.isFinite(cornerInset)
    ? cornerInset / secHalfMinus1
    : tStrip * 1.15;

  const legLen = Math.max(5, vBot - vKneeOut);
  const armLen = Math.hypot(halfWidthOuter - wStem * 0.5, vKneeOut - vWeld);
  const maxTangentLen = Math.min(legLen * 0.42, armLen * 0.42);
  const maxROut = maxTangentLen / Math.max(0.05, Math.tan(armAngleRad * 0.5));
  const rOuterKnee = Math.max(
    Math.min(tStrip * 0.65, maxROut),
    Math.min(maxROut, Math.max(tStrip * 0.9, Math.min(tStrip * 1.85, estROut)))
  );
  // Concentric inner knee radius when positive and mechanically meaningful
  const rInnerKnee = rOuterKnee - tStrip >= 2.0 ? rOuterKnee - tStrip : 0;

  // Inner fork apex vApex: exact intersection of inner angled arm line (parallel to outer arm at distance tStrip) with u = 0!
  // Outer right arm line: (u - halfWidthOuter)*cos(alpha) - (v - vKneeOut)*sin(alpha) = 0
  // Inner right arm line shifted inward by tStrip: (u - halfWidthOuter)*cos(alpha) - (v - vKneeOut)*sin(alpha) = -tStrip
  // At u = 0: -halfWidthOuter*cos(alpha) - (vApex - vKneeOut)*sin(alpha) = -tStrip
  // => vApex = vKneeOut + (tStrip - halfWidthOuter*cos(alpha)) / sin(alpha)
  const vApexComputed =
    vKneeOut + (tStrip - halfWidthOuter * Math.cos(armAngleRad)) / Math.max(0.05, Math.sin(armAngleRad));
  const vApex = Math.max(vWeld + 2, Math.min(vKneeOut - 2, vApexComputed));

  return {
    invertedV,
    vTop: vMin,
    vWeld,
    vKneeOut,
    vBot,
    wStem,
    halfWidthOuter,
    tStrip,
    armAngleRad,
    rOuterKnee,
    rInnerKnee,
    vApex,
    masterUsed: masterSide,
  };
}

// ============================================================================
// Hole & Slot Group Equalization, Pattern Alignment & Standard Metric Snap
// ============================================================================

function regularizeHolesAndSlots(
  primitives: readonly CadPrimitive[],
  subpixelHoles: readonly SubpixelHoleObservation[] | undefined,
  datum: DatumFrame,
  partW: number,
  partH: number,
  enforceSymmetry: boolean,
  symmetryApplied: boolean,
  equalizeGroups: boolean,
  roundStd: boolean,
  masterSide: SymmetryMasterSide
): {
  holes: RegularizedHole[];
  slots: RegularizedSlot[];
  equalizedGroupCount: number;
  summary: string[];
} {
  const summary: string[] = [];

  // Prefer subpixel caliper hole overrides if provided, else use fitted primitives
  const rawCircles: RegularizedHole[] = [];
  const rawSlots: RegularizedSlot[] = [];

  const subMap = new Map<string, SubpixelHoleObservation>();
  if (subpixelHoles) {
    for (const sh of subpixelHoles) subMap.set(sh.id, sh);
  }

  for (const p of primitives) {
    if (p.role === 'outer') continue;
    if (p.type === 'CIRCLE') {
      const ov = subMap.get(p.id);
      const centerImg = ov ? ov.center : { x: p.cx, y: p.cy };
      const uv = toDatum(centerImg, datum);
      const r = ov ? ov.diameterMm * 0.5 : p.r;
      rawCircles.push({
        id: p.id,
        kind: 'circle',
        u: uv.x,
        v: uv.y,
        r,
        source: ov?.source ?? p.source ?? 'bright-hole',
        suggestedStdMm: p.suggestedStdMm,
        onSymmetryAxis: false,
      });
    } else if (p.type === 'SLOT') {
      const ov = subMap.get(p.id);
      const centerImg = ov ? ov.center : p.center;
      const uv = toDatum(centerImg, datum);
      let relAngle = (ov?.angleDeg ?? p.angleDeg) - datum.datumAngleDeg;
      while (relAngle < 0) relAngle += 180;
      while (relAngle >= 180) relAngle -= 180;
      rawSlots.push({
        id: p.id,
        kind: 'slot',
        u: uv.x,
        v: uv.y,
        length: ov?.lengthMm ?? p.length,
        width: ov?.widthMm ?? p.width,
        angleDeg: relAngle,
        source: ov?.source ?? p.source ?? 'dark-cavity',
      });
    }
  }

  // 1. Center bore axis snapping (u -> 0 when near vertical symmetry axis)
  if (enforceSymmetry && symmetryApplied) {
    const axisTol = Math.max(2.5, partW * 0.055);
    for (const h of rawCircles) {
      if (Math.abs(h.u) <= axisTol) {
        h.u = 0;
        h.onSymmetryAxis = true;
      }
    }
  }

  // 2. Diameter clustering for circular holes -> equalized groups (G1, G2, ...)
  let groupCounter = 0;
  let equalizedGroupCount = 0;
  const assigned = new Array<boolean>(rawCircles.length).fill(false);

  // Sort indices by diameter ascending for deterministic group IDs
  const order = rawCircles.map((_, i) => i).sort((a, b) => rawCircles[a].r - rawCircles[b].r);

  for (const idx of order) {
    if (assigned[idx]) continue;
    const baseDia = rawCircles[idx].r * 2;
    const cluster = [idx];
    assigned[idx] = true;

    if (equalizeGroups) {
      const relTol = baseDia < 15 ? 0.24 : 0.10;
      for (const other of order) {
        if (assigned[other]) continue;
        const otherDia = rawCircles[other].r * 2;
        if (Math.abs(otherDia - baseDia) / Math.max(baseDia, otherDia) <= relTol) {
          cluster.push(other);
          assigned[other] = true;
        }
      }
    }

    const groupDias = cluster.map((i) => rawCircles[i].r * 2);
    const unifiedRawDia = cluster.length > 1 ? median(groupDias) : groupDias[0];
    const snapped = snapToStandardMetricDia(unifiedRawDia, roundStd);
    const finalR = snapped.valueMm * 0.5;

    let gId: string | undefined;
    if (cluster.length >= 2) {
      groupCounter++;
      equalizedGroupCount++;
      gId = `G${groupCounter}`;
      summary.push(`Hole Group ${gId}: ${cluster.length}× Ø${(finalR * 2).toFixed(2)} mm`);
    }

    for (const i of cluster) {
      rawCircles[i].r = finalR;
      rawCircles[i].suggestedStdMm = snapped.suggestedStdMm;
      rawCircles[i].groupId = gId;
    }

    // 3. Pair symmetric holes within this group & align horizontal rows / rectangular 4-bolt grids!
    if (equalizeGroups && cluster.length >= 2) {
      const pairedFlags = new Set<number>();
      const pairs: Array<[number, number]> = [];

      for (let a = 0; a < cluster.length; a++) {
        const i = cluster[a];
        if (pairedFlags.has(i) || rawCircles[i].onSymmetryAxis) continue;
        let bestJ = -1;
        let bestScore = Infinity;

        for (let b = a + 1; b < cluster.length; b++) {
          const j = cluster[b];
          if (pairedFlags.has(j) || rawCircles[j].onSymmetryAxis) continue;
          const dv = Math.abs(rawCircles[i].v - rawCircles[j].v);
          const oppositeSides = rawCircles[i].u * rawCircles[j].u < 0;
          const symSum = Math.abs(rawCircles[i].u + rawCircles[j].u);
          if (dv <= Math.max(4.5, partH * 0.08)) {
            if (symmetryApplied && oppositeSides && symSum <= Math.max(6.0, partW * 0.14)) {
              const sc = dv + symSum * 0.5;
              if (sc < bestScore) {
                bestScore = sc;
                bestJ = j;
              }
            } else if (!symmetryApplied && Math.abs(rawCircles[i].u - rawCircles[j].u) > partW * 0.18) {
              // Even on asymmetric outer plates like 001.jpg, align horizontal bolt pairs to identical row Y!
              if (dv < bestScore) {
                bestScore = dv;
                bestJ = j;
              }
            }
          }
        }

        if (bestJ >= 0) {
          pairedFlags.add(i);
          pairedFlags.add(bestJ);
          const leftIdx = rawCircles[i].u <= rawCircles[bestJ].u ? i : bestJ;
          const rightIdx = leftIdx === i ? bestJ : i;
          pairs.push([leftIdx, rightIdx]);
          rawCircles[leftIdx].symPartnerIdx = rightIdx;
          rawCircles[rightIdx].symPartnerIdx = leftIdx;

          const vRow =
            masterSide === 'left'
              ? rawCircles[leftIdx].v
              : masterSide === 'right'
                ? rawCircles[rightIdx].v
                : 0.5 * (rawCircles[leftIdx].v + rawCircles[rightIdx].v);
          rawCircles[leftIdx].v = vRow;
          rawCircles[rightIdx].v = vRow;

          if (enforceSymmetry && symmetryApplied) {
            const uSym =
              masterSide === 'left'
                ? Math.abs(rawCircles[leftIdx].u)
                : masterSide === 'right'
                  ? Math.abs(rawCircles[rightIdx].u)
                  : 0.5 * (Math.abs(rawCircles[leftIdx].u) + Math.abs(rawCircles[rightIdx].u));
            rawCircles[leftIdx].u = -uSym;
            rawCircles[rightIdx].u = uSym;
          }
        }
      }

      // Rectangular 4-bolt pattern alignment (e.g. 004.jpg): align column |u| across stacked pairs!
      if (enforceSymmetry && symmetryApplied && pairs.length >= 2) {
        const pairAbsUs = pairs.map(([l]) => Math.abs(rawCircles[l].u));
        const uMed = median(pairAbsUs);
        const allClose = pairAbsUs.every((u) => Math.abs(u - uMed) <= Math.max(4.5, partW * 0.08));
        if (allClose) {
          for (const [l, r] of pairs) {
            rawCircles[l].u = -uMed;
            rawCircles[r].u = uMed;
          }
          summary.push(`Bolt Pattern ${gId}: Rectangular ±${uMed.toFixed(1)} mm`);
        }
      }
    }
  }

  // 4. Slot datum angle snapping (0 deg / 90 deg) & symmetric group equalization (e.g. 004.jpg 2 slots)
  for (const s of rawSlots) {
    if (s.angleDeg <= 15 || s.angleDeg >= 165) {
      s.angleDeg = 0;
    } else if (Math.abs(s.angleDeg - 90) <= 15) {
      s.angleDeg = 90;
    }
  }

  if (rawSlots.length >= 2 && equalizeGroups) {
    const usedSlots = new Set<number>();
    let slotGroupCounter = 0;
    for (let i = 0; i < rawSlots.length; i++) {
      if (usedSlots.has(i)) continue;
      const cluster = [i];
      usedSlots.add(i);
      for (let j = i + 1; j < rawSlots.length; j++) {
        if (usedSlots.has(j)) continue;
        const lenClose = Math.abs(rawSlots[i].length - rawSlots[j].length) / Math.max(rawSlots[i].length, rawSlots[j].length) <= 0.25;
        const widClose = Math.abs(rawSlots[i].width - rawSlots[j].width) / Math.max(rawSlots[i].width, rawSlots[j].width) <= 0.35;
        const angClose = Math.abs(rawSlots[i].angleDeg - rawSlots[j].angleDeg) <= 15;
        if (lenClose && widClose && angClose) {
          cluster.push(j);
          usedSlots.add(j);
        }
      }

      if (cluster.length >= 2) {
        slotGroupCounter++;
        equalizedGroupCount++;
        const sId = `S${slotGroupCounter}`;
        const eqLen = median(cluster.map((k) => rawSlots[k].length));
        // For bevel-shadowed dark slots (like 004.jpg), clean top-rim width is upper median/max-biased
        const widths = cluster.map((k) => rawSlots[k].width).sort((a, b) => a - b);
        const eqWidRaw = widths[widths.length - 1] * 0.65 + widths[0] * 0.35;
        const widSnapped = snapToStandardMetricDia(eqWidRaw, roundStd);
        const finalWidth = widSnapped.valueMm;
        const finalLength = Math.max(finalWidth + 1.0, roundStd ? Math.round(eqLen * 2) / 2 : eqLen);
        const commonAngle = rawSlots[cluster[0]].angleDeg;

        for (const k of cluster) {
          rawSlots[k].length = finalLength;
          rawSlots[k].width = finalWidth;
          rawSlots[k].angleDeg = commonAngle;
          rawSlots[k].suggestedStdMm = widSnapped.suggestedStdMm;
          rawSlots[k].groupId = sId;
        }

        // Pair symmetric slots (u_L, v_L) & (u_R, v_R) -> (±uSym, vSym)
        if (cluster.length === 2) {
          const leftIdx = rawSlots[cluster[0]].u <= rawSlots[cluster[1]].u ? cluster[0] : cluster[1];
          const rightIdx = leftIdx === cluster[0] ? cluster[1] : cluster[0];
          if (Math.abs(rawSlots[leftIdx].v - rawSlots[rightIdx].v) <= Math.max(6.0, partH * 0.1)) {
            const vSlot =
              masterSide === 'left'
                ? rawSlots[leftIdx].v
                : masterSide === 'right'
                  ? rawSlots[rightIdx].v
                  : 0.5 * (rawSlots[leftIdx].v + rawSlots[rightIdx].v);
            rawSlots[leftIdx].v = vSlot;
            rawSlots[rightIdx].v = vSlot;
            if (enforceSymmetry && symmetryApplied && rawSlots[leftIdx].u * rawSlots[rightIdx].u < 0) {
              const uSym =
                masterSide === 'left'
                  ? Math.abs(rawSlots[leftIdx].u)
                  : masterSide === 'right'
                    ? Math.abs(rawSlots[rightIdx].u)
                    : 0.5 * (Math.abs(rawSlots[leftIdx].u) + Math.abs(rawSlots[rightIdx].u));
              rawSlots[leftIdx].u = -uSym;
              rawSlots[rightIdx].u = uSym;
              rawSlots[leftIdx].symPartnerIdx = rightIdx;
              rawSlots[rightIdx].symPartnerIdx = leftIdx;
            }
          }
        }
        summary.push(
          `Slot Group ${sId}: ${cluster.length}× ${finalLength.toFixed(1)}×${finalWidth.toFixed(1)} mm @ ${commonAngle.toFixed(0)}°`
        );
      }
    }
  } else {
    for (const s of rawSlots) {
      const widSnapped = snapToStandardMetricDia(s.width, roundStd);
      s.width = widSnapped.valueMm;
      s.suggestedStdMm = widSnapped.suggestedStdMm;
    }
  }

  return {
    holes: rawCircles,
    slots: rawSlots,
    equalizedGroupCount,
    summary,
  };
}

// ============================================================================
// Main GlobFit Design-Intent Analyzer Entrypoint
// ============================================================================

export function analyzeDesignIntent(input: CadSolverInput): DesignIntentAnalysis {
  const { primitives, params } = input;
  const enforceSymmetry = params.enforceSymmetry !== false;
  const enforceParallelStrip = params.enforceParallelStrip !== false;
  const equalizeGroups = params.equalizeHoleGroups !== false;
  const roundStd = params.roundStandardHoles === true;
  const masterSide: SymmetryMasterSide = params.symmetryMasterSide ?? 'auto';
  const constraintsSummary: string[] = [];

  // Identify outer primitive
  const outerCircle = primitives.find(
    (p): p is CirclePrimitive => p.role === 'outer' && p.type === 'CIRCLE'
  ) ?? null;
  const outerPoly = primitives.find(
    (p): p is PolylinePrimitive => p.role === 'outer' && p.type === 'POLYLINE'
  ) ?? null;

  // Case A: Concentric Circular Ring / Washer (e.g., 002.jpg)
  if (outerCircle) {
    const datum = makeDatumFrame({ x: outerCircle.cx, y: outerCircle.cy }, 0);
    const { holes, slots, equalizedGroupCount, summary } = regularizeHolesAndSlots(
      primitives,
      input.subpixelHoles,
      datum,
      outerCircle.r * 2,
      outerCircle.r * 2,
      enforceSymmetry,
      enforceSymmetry,
      equalizeGroups,
      roundStd,
      masterSide
    );
    if (enforceSymmetry && holes.length > 0) {
      constraintsSummary.push('Concentric OD/ID (0.00 mm offset)');
    }
    constraintsSummary.push(...summary);
    return {
      archetype: 'concentric-ring',
      datum,
      solidity: 1.0,
      symmetryScore: 1.0,
      symmetryApplied: enforceSymmetry,
      hasAsymmetricCornerFillet: false,
      parallelStripApplied: false,
      uprightContour: [],
      regularizedHoles: holes,
      regularizedSlots: slots,
      equalizedHoleGroups: equalizedGroupCount,
      constraintsSummary,
    };
  }

  // Extract dense outer contour points in mm
  let rawContour: Point2D[] = [];
  if (input.outerContourMm && input.outerContourMm.length >= 8) {
    rawContour = subsampleUniform(input.outerContourMm, 360);
  } else if (outerPoly) {
    rawContour = subsampleUniform(samplePolylineDense(outerPoly.vertices, outerPoly.closed, 1.5), 360);
  }

  // Fallback centroid & bounding box
  let cx = 0;
  let cy = 0;
  for (const p of rawContour) {
    cx += p.x;
    cy += p.y;
  }
  if (rawContour.length > 0) {
    cx /= rawContour.length;
    cy /= rawContour.length;
  }

  const polyArea = Math.abs(signedPolygonArea(rawContour));
  const hullArea = computeConvexHullArea(rawContour);
  const solidity =
    input.solidity !== undefined && Number.isFinite(input.solidity)
      ? input.solidity
      : hullArea > 1e-6
        ? Math.min(1, polyArea / hullArea)
        : 1.0;

  // Estimate initial candidate angles: edge mod-90 orientation AND PCA vertical axis
  const edgeAngleDeg = estimateEdgeDatumAngleDeg(outerPoly, input.subpixelLines);
  const pcaAngleDeg = rawContour.length >= 8 ? estimatePcaVerticalAngleDeg(rawContour, cx, cy) : 0;

  // Optimize bilateral reflection symmetry angle to 0.05 deg precision
  const pivot: Point2D = { x: cx, y: cy };
  let bestSymAngle = edgeAngleDeg;
  let bestSymEval: SymmetryEvalResult = { score: 0, uCenter: 0, outerSymErrorMm: Infinity };

  if (rawContour.length >= 12) {
    const seedAngles = new Set<number>([
      edgeAngleDeg,
      pcaAngleDeg,
      edgeAngleDeg + 90 > 90 ? edgeAngleDeg - 90 : edgeAngleDeg + 90,
      0,
    ]);
    // Coarse scan around seed angles (±10 deg in 1 deg steps)
    for (const seed of seedAngles) {
      for (let d = -10; d <= 10; d += 1.0) {
        const ang = seed + d;
        const ev = evaluateVerticalSymmetry(rawContour, pivot, ang);
        if (ev.score > bestSymEval.score) {
          bestSymEval = ev;
          bestSymAngle = ang;
        }
      }
    }
    // Fine refinement (±1.2 deg in 0.15 deg steps, then ±0.25 deg in 0.05 deg steps)
    for (const step of [0.15, 0.05]) {
      const span = step * 8;
      let localBest = bestSymAngle;
      for (let d = -span; d <= span + 1e-9; d += step) {
        const ang = bestSymAngle + d;
        const ev = evaluateVerticalSymmetry(rawContour, pivot, ang);
        if (ev.score > bestSymEval.score) {
          bestSymEval = ev;
          localBest = ang;
        }
      }
      bestSymAngle = localBest;
    }
    // Normalize into (-90, +90]
    while (bestSymAngle > 90) bestSymAngle -= 180;
    while (bestSymAngle <= -90) bestSymAngle += 180;
  }

  // Choose datum angle:
  // - If strong symmetry (>= 0.78) and low solidity ribbon (005) or symmetric plate, prefer exact symmetry axis
  // - If prismatic plate with sharp straight edges (edgeAngleDeg close to bestSymAngle mod 90), blend/prefer crisp edge angle
  let datumAngleDeg = edgeAngleDeg;
  const edgeSymDiff = Math.abs((((bestSymAngle - edgeAngleDeg) % 90) + 135) % 90 - 45);
  if (bestSymEval.score >= 0.78 && (solidity < 0.72 || edgeSymDiff > 2.5)) {
    datumAngleDeg = bestSymAngle;
  } else if (bestSymEval.score >= 0.85 && edgeSymDiff <= 2.5) {
    // Keep exact vertical symmetry angle when it agrees closely with edges
    datumAngleDeg = bestSymAngle;
  }
  // Keep datumAngleDeg small for near-upright plates (prefer [-45, 45] unless symmetry axis is strictly vertical)
  if (solidity >= 0.72 && Math.abs(datumAngleDeg) > 45) {
    datumAngleDeg = datumAngleDeg > 0 ? datumAngleDeg - 90 : datumAngleDeg + 90;
  }

  // Refine symmetry uCenter at chosen datumAngleDeg so u = 0 is the exact symmetry axis!
  const finalSymEval =
    rawContour.length >= 12
      ? evaluateVerticalSymmetry(rawContour, pivot, datumAngleDeg)
      : { score: 0, uCenter: 0, outerSymErrorMm: Infinity };

  const rad = datumAngleDeg * DEG_TO_RAD;
  const axisOrigin: Point2D = {
    x: pivot.x + finalSymEval.uCenter * Math.cos(rad),
    y: pivot.y + finalSymEval.uCenter * Math.sin(rad),
  };
  const datum = makeDatumFrame(axisOrigin, datumAngleDeg);
  const uprightContour = rawContour.map((p) => toDatum(p, datum));

  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;
  for (const p of uprightContour) {
    if (p.x < uMin) uMin = p.x;
    if (p.x > uMax) uMax = p.x;
    if (p.y < vMin) vMin = p.y;
    if (p.y > vMax) vMax = p.y;
  }
  const partW = Math.max(1, uMax - uMin);
  const partH = Math.max(1, vMax - vMin);

  const hasAsymmetricCornerFillet = detectAsymmetricCornerFillet(outerPoly, datum, partW, partH);

  // Check for Symmetric Y-Yoke / U-Bracket Ribbon archetype (005.jpg!)
  let yYoke: YYokeParameters | undefined;
  if (
    enforceParallelStrip &&
    enforceSymmetry &&
    solidity < 0.72 &&
    finalSymEval.score >= 0.75
  ) {
    const measured = detectAndMeasureYYoke(uprightContour, input.subpixelLines, datum, masterSide);
    if (measured) {
      yYoke = measured;
    }
  }

  const archetype: CadArchetype = yYoke ? 'symmetric-y-yoke' : 'prismatic-plate';

  // Apply bilateral symmetry to outer contour?
  // - YES for Y-Yoke ribbon (`score >= 0.75`)
  // - YES for prismatic plates (`score >= 0.82`) UNLESS an intentional asymmetric single-corner fillet exists (`001.jpg`!)
  const symmetryApplied =
    enforceSymmetry &&
    (archetype === 'symmetric-y-yoke'
      ? finalSymEval.score >= 0.75
      : finalSymEval.score >= 0.82 && !hasAsymmetricCornerFillet);

  if (Math.abs(datumAngleDeg) >= 0.1) {
    constraintsSummary.push(`Datum Aligned (${datumAngleDeg >= 0 ? '+' : ''}${datumAngleDeg.toFixed(1)}°)`);
  }
  if (symmetryApplied) {
    constraintsSummary.push(`Symmetry Axis (${Math.round(finalSymEval.score * 100)}%)`);
  } else if (hasAsymmetricCornerFillet) {
    constraintsSummary.push('Asymmetric Fillet Preserved');
  }
  if (yYoke) {
    constraintsSummary.push(`Parallel Ribbon Strip (${yYoke.tStrip.toFixed(1)} mm)`);
  } else if (params.snapOrtho) {
    constraintsSummary.push('Ortho 0°/90°');
  }

  const { holes, slots, equalizedGroupCount, summary: holeSummary } = regularizeHolesAndSlots(
    primitives,
    input.subpixelHoles,
    datum,
    partW,
    partH,
    enforceSymmetry,
    symmetryApplied,
    equalizeGroups,
    roundStd,
    masterSide
  );
  constraintsSummary.push(...holeSummary);

  return {
    archetype,
    datum,
    solidity,
    symmetryScore: Number(finalSymEval.score.toFixed(3)),
    symmetryApplied,
    hasAsymmetricCornerFillet,
    parallelStripApplied: Boolean(yYoke),
    yYoke,
    uprightContour,
    regularizedHoles: holes,
    regularizedSlots: slots,
    equalizedHoleGroups: equalizedGroupCount,
    constraintsSummary,
  };
}
