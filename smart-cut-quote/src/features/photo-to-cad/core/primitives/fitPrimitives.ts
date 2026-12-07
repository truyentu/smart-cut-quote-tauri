import {
  STANDARD_METRIC_HOLES_MM,
  type CadPrimitive,
  type CalibrationResult,
  type CirclePrimitive,
  type HoleReportEntry,
  type Point2D,
  type PolylinePrimitive,
  type PolylineVertex,
  type ScaleStatus,
  type SlotPrimitive,
  type TraceParams,
  type TraceReport,
} from '../types';
import type { SubpixelLineObservation } from '../cad-solver/designIntent';
import { solveMechanicalCad } from '../cad-solver/planeGcsSolver';
import type { DetectedContourPx, SegmentationResult } from '../vision/segmentPart';

export interface CircleFitResult {
  cx: number;
  cy: number;
  r: number;
  rms: number;
  maxErr: number;
  rmsRatio: number;
}

export interface SlotFitResult {
  center: Point2D;
  length: number;
  width: number;
  radius: number;
  angleDeg: number;
  aspect: number;
  rms: number;
  rmsRatio: number;
}

export interface FitPrimitivesResult {
  primitives: CadPrimitive[];
  report: TraceReport;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Signed polygon shoelace area.
 * In screen/image Y-down space (+X right, +Y down), CW visual winding has POSITIVE signed area.
 */
export function computeSignedPolygonArea(pts: Point2D[]): number {
  let sum = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

export function computePolygonPerimeter(pts: Point2D[]): number {
  let p = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    p += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return p;
}

/**
 * Taubin algebraic circle fit + Gauss-Newton geometric radial refinement.
 * Unbiased even on partial arcs (e.g., rounded corner fillets) and numerically stable.
 */
export function fitCircleTaubin(pts: Point2D[]): CircleFitResult | null {
  const n = pts.length;
  if (n < 3) return null;

  let meanX = 0;
  let meanY = 0;
  for (let i = 0; i < n; i++) {
    meanX += pts[i].x;
    meanY += pts[i].y;
  }
  meanX /= n;
  meanY /= n;

  let Mxx = 0;
  let Myy = 0;
  let Mxy = 0;
  let Mxz = 0;
  let Myz = 0;
  let Mzz = 0;

  for (let i = 0; i < n; i++) {
    const xi = pts[i].x - meanX;
    const yi = pts[i].y - meanY;
    const zi = xi * xi + yi * yi;
    Mxy += xi * yi;
    Mxx += xi * xi;
    Myy += yi * yi;
    Mxz += xi * zi;
    Myz += yi * zi;
    Mzz += zi * zi;
  }
  Mxx /= n;
  Myy /= n;
  Mxy /= n;
  Mxz /= n;
  Myz /= n;
  Mzz /= n;

  const Mz = Mxx + Myy;
  const CovXY = Mxx * Myy - Mxy * Mxy;
  const VarZ = Mzz - Mz * Mz;
  const A3 = 4 * Mz;
  const A2 = -3 * Mz * Mz - Mzz;
  const A1 = VarZ * Mz + 4 * CovXY * Mz - Mxz * Mxz - Myz * Myz;
  const A0 = Mxz * (Mxz * Myy - Myz * Mxy) + Myz * (Myz * Mxx - Mxz * Mxy) - VarZ * CovXY;
  const A22 = A2 + A2;
  const A33 = A3 + A3 + A3;

  // Newton's method for smallest positive root of Taubin characteristic polynomial
  let x = 0;
  let y = A0;
  for (let iter = 0; iter < 25; iter++) {
    const dy = A1 + x * (A22 + A33 * x);
    if (Math.abs(dy) < 1e-12) break;
    const xNew = x - y / dy;
    if (!Number.isFinite(xNew) || Math.abs(xNew - x) < 1e-12) break;
    const yNew = A0 + xNew * (A1 + xNew * (A2 + xNew * A3));
    if (Math.abs(yNew) >= Math.abs(y)) break;
    x = xNew;
    y = yNew;
  }

  const det = x * x - x * Mz + CovXY;
  if (Math.abs(det) < 1e-12) return null;

  const xCenter = (Mxz * (Myy - x) - Myz * Mxy) / (2 * det);
  const yCenter = (Myz * (Mxx - x) - Mxz * Mxy) / (2 * det);
  let cx = xCenter + meanX;
  let cy = yCenter + meanY;
  let r = Math.sqrt(Math.max(1e-9, xCenter * xCenter + yCenter * yCenter + Mz));

  // 5 Gauss-Newton geometric refinement steps minimizing sum((dist - r)^2)
  for (let iter = 0; iter < 5; iter++) {
    let j00 = 0, j01 = 0, j02 = 0, j11 = 0, j12 = 0, j22 = n;
    let g0 = 0, g1 = 0, g2 = 0;
    for (let i = 0; i < n; i++) {
      const dx = cx - pts[i].x;
      const dy = cy - pts[i].y;
      const d = Math.hypot(dx, dy);
      if (d < 1e-9) continue;
      const ux = dx / d;
      const uy = dy / d;
      const err = d - r;
      j00 += ux * ux;
      j01 += ux * uy;
      j02 -= ux;
      j11 += uy * uy;
      j12 -= uy;
      g0 += ux * err;
      g1 += uy * err;
      g2 -= err;
    }
    // Solve 3x3 symmetric normal equations via Cramer's rule
    const det3 =
      j00 * (j11 * j22 - j12 * j12) -
      j01 * (j01 * j22 - j12 * j02) +
      j02 * (j01 * j12 - j11 * j02);
    if (Math.abs(det3) < 1e-12) break;
    const dx =
      (g0 * (j11 * j22 - j12 * j12) -
        j01 * (g1 * j22 - j12 * g2) +
        j02 * (g1 * j12 - j11 * g2)) /
      det3;
    const dy =
      (j00 * (g1 * j22 - j12 * g2) -
        g0 * (j01 * j22 - j12 * j02) +
        j02 * (j01 * g2 - g1 * j02)) /
      det3;
    const dr =
      (j00 * (j11 * g2 - g1 * j12) -
        j01 * (j01 * g2 - g1 * j02) +
        g0 * (j01 * j12 - j11 * j02)) /
      det3;

    if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dr)) break;
    cx -= dx;
    cy -= dy;
    r = Math.max(1e-6, r - dr);
    if (Math.hypot(dx, dy, dr) < 1e-6) break;
  }

  let sumSq = 0;
  let maxErr = 0;
  for (let i = 0; i < n; i++) {
    const err = Math.abs(Math.hypot(pts[i].x - cx, pts[i].y - cy) - r);
    sumSq += err * err;
    if (err > maxErr) maxErr = err;
  }
  const rms = Math.sqrt(sumSq / n);
  return { cx, cy, r, rms, maxErr, rmsRatio: rms / Math.max(1e-6, r) };
}

/**
 * Compute capsule / stadium (obround slot) fit using PCA + coordinate-descent geometric refinement.
 */
export function fitSlotCapsule(pts: Point2D[]): SlotFitResult | null {
  const n = pts.length;
  if (n < 8) return null;

  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p.x;
    my += p.y;
  }
  mx /= n;
  my /= n;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pts) {
    const dx = p.x - mx;
    const dy = p.y - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  let theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);

  const evalCapsule = (
    cx: number,
    cy: number,
    ang: number,
    length: number,
    width: number
  ): number => {
    const ux = Math.cos(ang);
    const uy = Math.sin(ang);
    const r = Math.max(1e-5, width * 0.5);
    const halfSpine = Math.max(0, length * 0.5 - r);
    let sumSq = 0;
    for (let i = 0; i < n; i++) {
      const dx = pts[i].x - cx;
      const dy = pts[i].y - cy;
      const pu = dx * ux + dy * uy;
      const pv = -dx * uy + dy * ux;
      const cu = clamp(pu, -halfSpine, halfSpine);
      const dist = Math.hypot(pu - cu, pv);
      const err = dist - r;
      sumSq += err * err;
    }
    return Math.sqrt(sumSq / n);
  };

  // Initial extent along PCA axes
  const projectBounds = (ang: number) => {
    const ux = Math.cos(ang);
    const uy = Math.sin(ang);
    let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
    for (const p of pts) {
      const dx = p.x - mx;
      const dy = p.y - my;
      const u = dx * ux + dy * uy;
      const v = -dx * uy + dy * ux;
      if (u < uMin) uMin = u;
      if (u > uMax) uMax = u;
      if (v < vMin) vMin = v;
      if (v > vMax) vMax = v;
    }
    const len = uMax - uMin;
    const wid = vMax - vMin;
    const uMid = (uMin + uMax) * 0.5;
    const vMid = (vMin + vMax) * 0.5;
    return {
      cx: mx + uMid * ux - vMid * uy,
      cy: my + uMid * uy + vMid * ux,
      length: len,
      width: wid,
    };
  };

  let init = projectBounds(theta);
  if (init.length < init.width) {
    theta += Math.PI * 0.5;
    init = projectBounds(theta);
  }

  let cx = init.cx;
  let cy = init.cy;
  let length = init.length;
  let width = init.width;
  let bestRms = evalCapsule(cx, cy, theta, length, width);

  // Coordinate-descent refinement over (cx, cy, theta, length, width)
  const steps = [
    [width * 0.08, width * 0.08, 0.08, width * 0.08, width * 0.08],
    [width * 0.025, width * 0.025, 0.025, width * 0.025, width * 0.025],
    [width * 0.008, width * 0.008, 0.008, width * 0.008, width * 0.008],
  ];

  for (const st of steps) {
    for (let pass = 0; pass < 3; pass++) {
      // cx
      for (const dir of [-1, 1]) {
        const v = evalCapsule(cx + dir * st[0], cy, theta, length, width);
        if (v < bestRms) {
          cx += dir * st[0];
          bestRms = v;
        }
      }
      // cy
      for (const dir of [-1, 1]) {
        const v = evalCapsule(cx, cy + dir * st[1], theta, length, width);
        if (v < bestRms) {
          cy += dir * st[1];
          bestRms = v;
        }
      }
      // theta
      for (const dir of [-1, 1]) {
        const v = evalCapsule(cx, cy, theta + dir * st[2], length, width);
        if (v < bestRms) {
          theta += dir * st[2];
          bestRms = v;
        }
      }
      // length
      for (const dir of [-1, 1]) {
        const nl = length + dir * st[3];
        if (nl <= width * 1.05) continue;
        const v = evalCapsule(cx, cy, theta, nl, width);
        if (v < bestRms) {
          length = nl;
          bestRms = v;
        }
      }
      // width
      for (const dir of [-1, 1]) {
        const nw = width + dir * st[4];
        if (nw <= 0.2 || nw >= length * 0.98) continue;
        const v = evalCapsule(cx, cy, theta, length, nw);
        if (v < bestRms) {
          width = nw;
          bestRms = v;
        }
      }
    }
  }

  // Normalize angle to [-90, 90) degrees
  let angleDeg = ((theta * 180) / Math.PI) % 180;
  if (angleDeg >= 90) angleDeg -= 180;
  if (angleDeg < -90) angleDeg += 180;

  const radius = width * 0.5;
  return {
    center: { x: cx, y: cy },
    length,
    width,
    radius,
    angleDeg,
    aspect: length / Math.max(1e-6, width),
    rms: bestRms,
    rmsRatio: bestRms / Math.max(1e-6, radius),
  };
}

/**
 * Find nearest standard metric clearance/drill hole size within tolerance.
 */
function findNearestStandardHoleMm(diaMm: number): number | undefined {
  let best: number | undefined;
  let bestDiff = Infinity;
  for (const std of STANDARD_METRIC_HOLES_MM) {
    const diff = Math.abs(std - diaMm);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = std;
    }
  }
  if (best !== undefined && bestDiff <= Math.max(0.65, diaMm * 0.08)) {
    return best;
  }
  return undefined;
}

/**
 * Open-curve Douglas-Peucker simplification returning sorted indices into `slice`.
 */
function douglasPeuckerOpenIndices(slice: Point2D[], epsilon: number): number[] {
  const n = slice.length;
  if (n <= 2) return n === 2 ? [0, 1] : [0];
  const dp = (i0: number, i1: number): number[] => {
    const a = slice[i0];
    const b = slice[i1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    let best = -1;
    let maxD = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const p = slice[i];
      const d =
        len > 1e-9
          ? Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len
          : Math.hypot(p.x - a.x, p.y - a.y);
      if (d > maxD) {
        maxD = d;
        best = i;
      }
    }
    if (maxD > epsilon && best > i0 && best < i1) {
      return dp(i0, best).slice(0, -1).concat(dp(best, i1));
    }
    return [i0, i1];
  };
  return dp(0, n - 1);
}

/**
 * Closed-loop Douglas-Peucker simplification returning indices into the original dense point array.
 */
function douglasPeuckerClosedIndices(pts: Point2D[], epsilon: number): number[] {
  const n = pts.length;
  if (n <= 4) return pts.map((_, i) => i);

  // Pick seam as the point farthest from centroid (typically a sharp corner)
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= n;
  cy /= n;

  let startIdx = 0;
  let maxD2 = -1;
  for (let i = 0; i < n; i++) {
    const d2 = (pts[i].x - cx) ** 2 + (pts[i].y - cy) ** 2;
    if (d2 > maxD2) {
      maxD2 = d2;
      startIdx = i;
    }
  }

  // Rotate indices so startIdx is 0
  const ordered: number[] = new Array(n);
  for (let i = 0; i < n; i++) ordered[i] = (startIdx + i) % n;

  // Pick opposite point farthest from startIdx
  let oppPos = Math.floor(n / 2);
  let maxOppD2 = -1;
  const pStart = pts[ordered[0]];
  for (let i = 1; i < n; i++) {
    const p = pts[ordered[i]];
    const d2 = (p.x - pStart.x) ** 2 + (p.y - pStart.y) ** 2;
    if (d2 > maxOppD2) {
      maxOppD2 = d2;
      oppPos = i;
    }
  }

  const dpRange = (i0: number, i1: number): number[] => {
    const a = pts[ordered[i0]];
    const b = pts[ordered[i1]];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);

    let bestPos = -1;
    let maxDist = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const p = pts[ordered[i]];
      const dist =
        len > 1e-9
          ? Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len
          : Math.hypot(p.x - a.x, p.y - a.y);
      if (dist > maxDist) {
        maxDist = dist;
        bestPos = i;
      }
    }

    if (maxDist > epsilon && bestPos > i0 && bestPos < i1) {
      const left = dpRange(i0, bestPos);
      const right = dpRange(bestPos, i1);
      return left.slice(0, -1).concat(right);
    }
    return [i0, i1];
  };

  // Run DP on both halves of the closed ring
  const orderedWithClose = ordered.concat(ordered[0]);
  const dpRangeWrapped = (i0: number, i1: number): number[] => {
    const a = pts[orderedWithClose[i0]];
    const b = pts[orderedWithClose[i1]];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    let bestPos = -1;
    let maxDist = -1;
    for (let i = i0 + 1; i < i1; i++) {
      const p = pts[orderedWithClose[i]];
      const dist =
        len > 1e-9
          ? Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len
          : Math.hypot(p.x - a.x, p.y - a.y);
      if (dist > maxDist) {
        maxDist = dist;
        bestPos = i;
      }
    }
    if (maxDist > epsilon && bestPos > i0 && bestPos < i1) {
      const left = dpRangeWrapped(i0, bestPos);
      const right = dpRangeWrapped(bestPos, i1);
      return left.slice(0, -1).concat(right);
    }
    return [i0, i1];
  };

  const firstHalf = dpRange(0, oppPos);
  const secondHalf = dpRangeWrapped(oppPos, n);
  const combinedPos = firstHalf.slice(0, -1).concat(secondHalf.slice(0, -1));
  return combinedPos.map((pos) => ordered[pos % n]);
}

interface FittedLine {
  px: number;
  py: number;
  dx: number; // unit direction along contour
  dy: number;
  length: number;
}

/**
 * Robust Total Least Squares (PCA + deterministic RANSAC/MAD outlier trimming) line fit
 * through a slice of dense contour points.
 * - On clean straight edges: 100% of points are inliers -> identical to exact PCA TLS.
 * - If a localized rust pit, weld lump, or cross-decoder glare notch dents <= 30% of a straight side,
 *   deterministic consensus + MAD trimming rejects the dent so the CAD edge stays locked to the true rim!
 */
function fitLineTLS(slice: Point2D[], dirHint: Point2D): FittedLine {
  const fitPca = (pts: readonly Point2D[]): FittedLine => {
    const m = pts.length;
    let mx = 0;
    let my = 0;
    for (const p of pts) {
      mx += p.x;
      my += p.y;
    }
    mx /= m;
    my /= m;

    let sxx = 0;
    let syy = 0;
    let sxy = 0;
    for (const p of pts) {
      const x = p.x - mx;
      const y = p.y - my;
      sxx += x * x;
      syy += y * y;
      sxy += x * y;
    }

    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    let dx = Math.cos(ang);
    let dy = Math.sin(ang);
    if (dx * dirHint.x + dy * dirHint.y < 0) {
      dx = -dx;
      dy = -dy;
    }

    let tMin = Infinity;
    let tMax = -Infinity;
    for (const p of pts) {
      const t = (p.x - mx) * dx + (p.y - my) * dy;
      if (t < tMin) tMin = t;
      if (t > tMax) tMax = t;
    }

    return { px: mx, py: my, dx, dy, length: Math.max(0, tMax - tMin) };
  };

  const n = slice.length;
  const baseLine = fitPca(slice);
  if (n < 12) return baseLine;

  // Quick check: only invoke RANSAC outlier trimming when a straight edge has a large localized
  // dent/notch (> 3.2 mm, e.g. > 20 px glare bay), preserving exact TLS on clean machined edges!
  const baseRes = new Float64Array(n);
  let maxBaseRes = 0;
  for (let i = 0; i < n; i++) {
    const r = Math.abs((slice[i].x - baseLine.px) * baseLine.dy - (slice[i].y - baseLine.py) * baseLine.dx);
    baseRes[i] = r;
    if (r > maxBaseRes) maxBaseRes = r;
  }
  if (maxBaseRes <= 3.2) return baseLine;

  // Deterministic consensus line selection (immune to up to ~35% localized corner notch / bump outliers!)
  const inlierTol = Math.max(0.75, Math.min(1.6, baseLine.length * 0.012));
  const step = Math.max(1, Math.floor(n / 18));
  let bestCount = -1;
  let bestA = -baseLine.dy;
  let bestB = baseLine.dx;
  let bestC = -(bestA * baseLine.px + bestB * baseLine.py);

  for (let i = 0; i < n; i += step) {
    for (let j = i + Math.max(2, Math.floor(n * 0.2)); j < n; j += step) {
      const vx = slice[j].x - slice[i].x;
      const vy = slice[j].y - slice[i].y;
      const len = Math.hypot(vx, vy);
      if (len < Math.max(2.0, baseLine.length * 0.15)) continue;
      const a = -vy / len;
      const b = vx / len;
      const c = -(a * slice[i].x + b * slice[i].y);
      let cnt = 0;
      for (let k = 0; k < n; k++) {
        if (Math.abs(a * slice[k].x + b * slice[k].y + c) <= inlierTol) cnt++;
      }
      if (cnt > bestCount) {
        bestCount = cnt;
        bestA = a;
        bestB = b;
        bestC = c;
      }
    }
  }

  // Only trim outliers when a clear straight majority (>= 62% of points) agrees cleanly on the edge
  if (bestCount >= Math.max(8, Math.ceil(n * 0.62))) {
    const dists = slice.map((p) => Math.abs(bestA * p.x + bestB * p.y + bestC));
    const sorted = dists.slice().sort((a, b) => a - b);
    const mad = Math.max(0.25, sorted[Math.floor(sorted.length * 0.5)] * 1.4826);
    const cut = Math.max(inlierTol, mad * 2.8);
    const inliers = slice.filter((_, i) => dists[i] <= cut);
    if (inliers.length >= Math.max(8, Math.ceil(n * 0.60)) && inliers.length < n) {
      const refit = fitPca(inliers);
      // Keep span length over the full original slice so corner intersections remain consistent
      let tMin = Infinity;
      let tMax = -Infinity;
      for (const p of slice) {
        const t = (p.x - refit.px) * refit.dx + (p.y - refit.py) * refit.dy;
        if (t < tMin) tMin = t;
        if (t > tMax) tMax = t;
      }
      return { ...refit, length: Math.max(0, tMax - tMin) };
    }
  }

  return baseLine;
}

function intersectLines(a: FittedLine, b: FittedLine): Point2D | null {
  const det = a.dx * b.dy - a.dy * b.dx;
  if (Math.abs(det) < 1e-4) return null;
  const rx = b.px - a.px;
  const ry = b.py - a.py;
  const t = (rx * b.dy - ry * b.dx) / det;
  return { x: a.px + t * a.dx, y: a.py + t * a.dy };
}

function collectDenseSlice(pts: Point2D[], idxStart: number, idxEnd: number): Point2D[] {
  const n = pts.length;
  const out: Point2D[] = [];
  let i = idxStart;
  let guard = 0;
  while (guard <= n) {
    out.push(pts[i]);
    if (i === idxEnd) break;
    i = (i + 1) % n;
    guard++;
  }
  return out;
}

/**
 * Normalize an angle to (-PI, PI].
 */
function wrapPi(a: number): number {
  let r = a;
  while (r <= -Math.PI) r += 2 * Math.PI;
  while (r > Math.PI) r -= 2 * Math.PI;
  return r;
}

/**
 * Simplify a CW screen-space closed outer contour into a clean CAD PolylinePrimitive:
 * - Detects curved fillet runs (e.g., 001.jpg rounded corner) and encodes them as exact DXF bulges
 * - Refits straight sides using total least squares + exact corner intersections
 * - Optionally snaps nearly orthogonal sides to mutually exact 90-degree axes (preserving underlay alignment!)
 */
export function simplifyPolygonWithArcs(
  densePts: Point2D[],
  params: TraceParams
): PolylineVertex[] {
  const n = densePts.length;
  if (n < 4) return densePts.map((p) => ({ x: p.x, y: p.y }));

  // Ensure CW visual winding in Y-down screen space (positive signed area)
  const pts = computeSignedPolygonArea(densePts) >= 0 ? densePts : densePts.slice().reverse();

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const diag = Math.hypot(maxX - minX, maxY - minY);
  const minDim = Math.min(maxX - minX, maxY - minY);

  // Fine DP pass first to detect rounded corner arcs cleanly before coarse polygon simplification.
  // For strongly non-convex 3D/bent silhouettes (e.g., 005.jpg U-bracket), use slightly higher epsilon
  // to avoid jagged micro-step vertices along angled painted edges.
  const hullAreaEst = Math.max(1e-6, (maxX - minX) * (maxY - minY));
  const fillRatio = Math.abs(computeSignedPolygonArea(pts)) / hullAreaEst;
  const epsScale = fillRatio < 0.55 ? 0.0105 : 0.0065;
  const fineEps = Math.max(params.fitToleranceMm * 1.25, diag * epsScale);
  const dpIdx = douglasPeuckerClosedIndices(pts, fineEps);
  const m = dpIdx.length;
  if (m < 3) return pts.map((p) => ({ x: p.x, y: p.y }));

  // Classify each DP segment as "long straight" or "curved/short candidate".
  // CRITICAL: Even a HUGE rounded corner (like 001.jpg's R~200px quarter-circle!) splits into
  // consecutive chords with gentle monotonic turns (8..55 deg at BOTH ends). Mark such curved
  // chord segments as NOT long-straight so the arc detector merges the entire rounded corner into 1 clean bulge!
  const segLen: number[] = new Array(m);
  const segAng: number[] = new Array(m);
  for (let i = 0; i < m; i++) {
    const a = pts[dpIdx[i]];
    const b = pts[dpIdx[(i + 1) % m]];
    segLen[i] = Math.hypot(b.x - a.x, b.y - a.y);
    segAng[i] = Math.atan2(b.y - a.y, b.x - a.x);
  }

  const vertTurn: number[] = new Array(m);
  for (let i = 0; i < m; i++) {
    const prevAng = segAng[(i - 1 + m) % m];
    vertTurn[i] = wrapPi(segAng[i] - prevAng);
  }

  const longEdgeThresh = Math.max(minDim * 0.14, fineEps * 4.5);
  const isLong = segLen.map((len, i) => {
    if (len < longEdgeThresh) return false;
    // Mark a segment >= longEdgeThresh as part of a curved fillet run ONLY if:
    //   1. Both start & end turns are genuine same-sign curves (>= 14 deg, <= 58 deg) —
    //      NEVER swallows a straight side with a tiny < 14 deg continuation noise kink (e.g., 001.jpg top edge in Edge!).
    //   2. Implied circular arc radius `len / (2 * sin(minTurn))` is mechanically consistent with a
    //      corner fillet (`<= 0.75 * minDim`), rejecting long flat sides masquerading as curves.
    const tStart = vertTurn[i];
    const tEnd = vertTurn[(i + 1) % m];
    const absS = (Math.abs(tStart) * 180) / Math.PI;
    const absE = (Math.abs(tEnd) * 180) / Math.PI;
    const minTurnDeg = Math.min(absS, absE);
    const maxTurnDeg = Math.max(absS, absE);
    if (
      len < minDim * 0.65 &&
      Math.sign(tStart) === Math.sign(tEnd) &&
      minTurnDeg >= 14 &&
      maxTurnDeg <= 58
    ) {
      const impliedR = len / (2 * Math.sin((minTurnDeg * Math.PI) / 180));
      if (impliedR <= minDim * 0.75) {
        return false;
      }
    }
    return true;
  });

  // Build ordered list of macro features: either 'line' (one or more collinear straight segments) or 'arc' (curved run between straight edges)
  interface MacroFeature {
    kind: 'line' | 'arc';
    startIdx: number; // index into pts
    endIdx: number;   // index into pts
    line?: FittedLine;
    arc?: {
      cx: number;
      cy: number;
      r: number;
      pStart: Point2D;
      pEnd: Point2D;
      bulge: number;
    };
  }

  const features: MacroFeature[] = [];
  const firstLong = isLong.findIndex((v) => v);

  if (firstLong < 0) {
    // Fallback: coarse DP polygon
    const coarseIdx = douglasPeuckerClosedIndices(pts, Math.max(params.fitToleranceMm * 1.6, diag * 0.008));
    return coarseIdx.map((idx) => ({ x: pts[idx].x, y: pts[idx].y }));
  }

  // Walk around the m DP segments starting from firstLong
  let k = 0;
  while (k < m) {
    const segI = (firstLong + k) % m;
    if (isLong[segI]) {
      // Merge consecutive nearly-collinear long segments
      let endK = k;
      const baseAng = segAng[segI];
      while (endK + 1 < m) {
        const nextI = (firstLong + endK + 1) % m;
        if (!isLong[nextI]) break;
        const turn = Math.abs(wrapPi(segAng[nextI] - baseAng));
        if (turn > (8 * Math.PI) / 180) break;
        endK++;
      }
      const sIdx = dpIdx[segI];
      const eIdx = dpIdx[(firstLong + endK + 1) % m];
      const slice = collectDenseSlice(pts, sIdx, eIdx);
      // Trim 4% at each end to avoid corner rounding contaminating the straight line fit
      const trim = Math.min(Math.floor(slice.length * 0.06), 10);
      const fitSlice = slice.length > 2 * trim + 4 ? slice.slice(trim, slice.length - trim) : slice;
      const pA = pts[sIdx];
      const pB = pts[eIdx];
      const line = fitLineTLS(fitSlice, { x: pB.x - pA.x, y: pB.y - pA.y });
      features.push({ kind: 'line', startIdx: sIdx, endIdx: eIdx, line });
      k = endK + 1;
    } else {
      // Collect contiguous run of short segments between two long straight edges
      const runStartK = k;
      while (k < m && !isLong[(firstLong + k) % m]) {
        k++;
      }
      const runLenSegs = k - runStartK;
      const sIdx = dpIdx[(firstLong + runStartK) % m];
      const eIdx = dpIdx[(firstLong + k) % m];
      const slice = collectDenseSlice(pts, sIdx, eIdx);

      // Test whether this short run is a true circular fillet arc (e.g., 001.jpg R-corner!)
      // Check neighboring long-edge turn first: if prev & next long edges are nearly collinear (< 14 deg),
      // this short run is just a surface bump along a single straight edge — drop it so the straight side merges cleanly!
      const prevLongI = (firstLong + runStartK - 1 + m) % m;
      const nextLongI = (firstLong + k) % m;
      const neighborTurnRad = Math.abs(wrapPi(segAng[nextLongI] - segAng[prevLongI]));
      const maxBumpDev = (() => {
        const a = pts[sIdx];
        const b = pts[eIdx];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < 1e-6) return 0;
        let md = 0;
        for (const p of slice) {
          const d = Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / len;
          if (d > md) md = d;
        }
        return md;
      })();

      if (neighborTurnRad < (16 * Math.PI) / 180 && maxBumpDev < Math.max(params.fitToleranceMm * 8, minDim * 0.065)) {
        continue;
      }

      let fittedArc = false;
      if (runLenSegs >= 1 && slice.length >= 10 && neighborTurnRad >= (38 * Math.PI) / 180) {
        const chord = Math.hypot(pts[eIdx].x - pts[sIdx].x, pts[eIdx].y - pts[sIdx].y);
        if (chord >= Math.max(params.fitToleranceMm * 5, minDim * 0.09)) {
          const cf = fitCircleTaubin(slice);
          if (
            cf &&
            cf.r >= Math.max(params.fitToleranceMm * 4, minDim * 0.08) &&
            cf.r <= minDim * 0.60 &&
            cf.rmsRatio < 0.095 &&
            cf.maxErr / cf.r < 0.22
          ) {
            // Check monotonic angular progression along the arc
            const a0 = Math.atan2(pts[sIdx].y - cf.cy, pts[sIdx].x - cf.cx);
            let totalSweep = 0;
            let prevA = a0;
            let monotonicOk = true;
            let sign = 0;
            const stride = Math.max(1, Math.floor(slice.length / 20));
            for (let si = stride; si < slice.length; si += stride) {
              const ai = Math.atan2(slice[si].y - cf.cy, slice[si].x - cf.cx);
              const da = wrapPi(ai - prevA);
              if (Math.abs(da) > 0.02) {
                if (sign === 0) sign = Math.sign(da);
                else if (Math.sign(da) !== sign && Math.abs(da) > 0.08) monotonicOk = false;
              }
              totalSweep += da;
              prevA = ai;
            }
            const lastA = Math.atan2(pts[eIdx].y - cf.cy, pts[eIdx].x - cf.cx);
            totalSweep += wrapPi(lastA - prevA);

            const absSweepDeg = (Math.abs(totalSweep) * 180) / Math.PI;
            if (monotonicOk && absSweepDeg >= 42 && absSweepDeg <= 170) {
              const pStart = {
                x: cf.cx + cf.r * Math.cos(a0),
                y: cf.cy + cf.r * Math.sin(a0),
              };
              const pEnd = {
                x: cf.cx + cf.r * Math.cos(a0 + totalSweep),
                y: cf.cy + cf.r * Math.sin(a0 + totalSweep),
              };
              // In Y-down screen space, positive angular sweep (+dTheta) = CW = positive bulge!
              const bulge = Math.tan(totalSweep * 0.25);
              features.push({
                kind: 'arc',
                startIdx: sIdx,
                endIdx: eIdx,
                arc: { cx: cf.cx, cy: cf.cy, r: cf.r, pStart, pEnd, bulge },
              });
              fittedArc = true;
            }
          }
        }
      }

      if (!fittedArc) {
        // Keep significant intermediate segments (for non-rectangular parts like 005.jpg U-bracket)
        // only when they represent a genuine geometric feature (> 8% minDim chord),
        // skipping tiny chamfer/noise corners so straight sides intersect crisply!
        const chord = Math.hypot(pts[eIdx].x - pts[sIdx].x, pts[eIdx].y - pts[sIdx].y);
        if (chord >= Math.max(params.fitToleranceMm * 5, minDim * 0.085)) {
          const stops = douglasPeuckerOpenIndices(slice, fineEps * 1.4);
          for (let j = 0; j < stops.length - 1; j++) {
            const sub = slice.slice(stops[j], stops[j + 1] + 1);
            if (sub.length >= 2) {
              const pA = sub[0];
              const pB = sub[sub.length - 1];
              if (Math.hypot(pB.x - pA.x, pB.y - pA.y) >= fineEps * 2.5) {
                features.push({
                  kind: 'line',
                  startIdx: (sIdx + stops[j]) % pts.length,
                  endIdx: (sIdx + stops[j + 1]) % pts.length,
                  line: fitLineTLS(sub, { x: pB.x - pA.x, y: pB.y - pA.y }),
                });
              }
            }
          }
        }
      }
    }
  }

  // Iterative CAD cleanup on features:
  // (a) Drop tiny edge V-notches (1-2 short segments sitting along a collinear straight edge, e.g., 004 top-left pit)
  // (b) Drop tiny corner micro-chamfers/kinks between two long straight sides (e.g., 003 BL, 004 BR, 001 BR)
  // (c) Merge adjacent nearly-collinear straight edges (up to 11 deg when deviation from TLS line is tiny, e.g., 001 bottom V-kink!)
  // while preserving real corner fillet arcs (kind === 'arc') and real geometric sides (> 11% minDim) like 005.jpg!
  const lineChordLen = (f: MacroFeature): number =>
    Math.hypot(pts[f.endIdx].x - pts[f.startIdx].x, pts[f.endIdx].y - pts[f.startIdx].y);

  const lineMaxDev = (slice: Point2D[], line: FittedLine): number => {
    let md = 0;
    for (const p of slice) {
      const d = Math.abs((p.x - line.px) * line.dy - (p.y - line.py) * line.dx);
      if (d > md) md = d;
    }
    return md;
  };

  let changed = true;
  let guardIter = 0;
  while (changed && features.length > 3 && guardIter++ < 32) {
    changed = false;

    // (a) Merge adjacent nearly-collinear lines:
    //     - up to 11.5 deg with standard deviation guard (`< 3.6% minDim`)
    //     - up to 15.0 deg ONLY for very flat shallow edge bevels (`< 1.8% minDim`, e.g. 001.jpg bottom bevel under libjpeg-turbo!)
    //       so deeper rust V-notches (like 004.jpg top-left pit) stay intact for Case (c) V-notch removal!
    for (let i = 0; i < features.length; i++) {
      const a = features[i];
      const nextI = (i + 1) % features.length;
      const b = features[nextI];
      if (a.kind === 'line' && b.kind === 'line' && a.line && b.line) {
        const dot = a.line.dx * b.line.dx + a.line.dy * b.line.dy;
        if (dot > Math.cos((15.0 * Math.PI) / 180)) {
          const slice = collectDenseSlice(pts, a.startIdx, b.endIdx);
          const pA = pts[a.startIdx];
          const pB = pts[b.endIdx];
          const newLine = fitLineTLS(slice, { x: pB.x - pA.x, y: pB.y - pA.y });
          const dev = lineMaxDev(slice, newLine);
          const within11 = dot > Math.cos((11.5 * Math.PI) / 180);
          const maxDevAllowed = within11
            ? Math.max(params.fitToleranceMm * 5, minDim * 0.036)
            : Math.max(params.fitToleranceMm * 3.5, minDim * 0.028);
          if (dot > Math.cos((6.5 * Math.PI) / 180) || dev < maxDevAllowed) {
            features[i] = { kind: 'line', startIdx: a.startIdx, endIdx: b.endIdx, line: newLine };
            features.splice(nextI, 1);
            changed = true;
            break;
          }
        }
      }
    }
    if (changed) continue;

    // (b) Drop 1-segment tiny corner micro-chamfer or 1-segment tiny spur between two long straight lines
    for (let i = 0; i < features.length; i++) {
      const curr = features[i];
      if (curr.kind !== 'line' || !curr.line) continue;
      const cLen = lineChordLen(curr);
      if (cLen >= minDim * 0.11) continue;

      const prev = features[(i - 1 + features.length) % features.length];
      const next = features[(i + 1) % features.length];
      if (prev.kind !== 'line' || next.kind !== 'line' || !prev.line || !next.line) continue;

      const prevLen = lineChordLen(prev);
      const nextLen = lineChordLen(next);
      const dotPN = prev.line.dx * next.line.dx + prev.line.dy * next.line.dy;

      // Case b1: prev & next are nearly collinear -> curr is a tiny side step/jog along a straight edge!
      if (dotPN > Math.cos((12 * Math.PI) / 180) && Math.min(prevLen, nextLen) >= minDim * 0.12) {
        const midX = (pts[curr.startIdx].x + pts[curr.endIdx].x) * 0.5;
        const midY = (pts[curr.startIdx].y + pts[curr.endIdx].y) * 0.5;
        const off = Math.abs((midX - prev.line.px) * prev.line.dy - (midY - prev.line.py) * prev.line.dx);
        if (off < minDim * 0.055) {
          features.splice(i, 1);
          changed = true;
          break;
        }
      }

      // Case b2: prev & next are long straight sides meeting at a crisp corner (35..145 deg) -> curr is a micro-chamfer!
      const absTurnDeg = (Math.acos(clamp(dotPN, -1, 1)) * 180) / Math.PI;
      if (
        absTurnDeg >= 35 &&
        absTurnDeg <= 145 &&
        prevLen >= minDim * 0.18 &&
        nextLen >= minDim * 0.18
      ) {
        const inter = intersectLines(prev.line, next.line);
        const midX = (pts[curr.startIdx].x + pts[curr.endIdx].x) * 0.5;
        const midY = (pts[curr.startIdx].y + pts[curr.endIdx].y) * 0.5;
        if (inter && Math.hypot(inter.x - midX, inter.y - midY) < minDim * 0.085) {
          features.splice(i, 1);
          changed = true;
          break;
        }
      }
    }
    if (changed) continue;

    // (c) Drop 2-segment tiny V-notch / micro-dent sitting right along a straight edge or near a corner (e.g., 004 top-left edge pit!)
    if (features.length > 4) {
      for (let i = 0; i < features.length; i++) {
        const f1 = features[i];
        const i2 = (i + 1) % features.length;
        const f2 = features[i2];
        if (f1.kind !== 'line' || f2.kind !== 'line' || !f1.line || !f2.line) continue;
        if (lineChordLen(f1) >= minDim * 0.12 || lineChordLen(f2) >= minDim * 0.12) continue;

        const prev = features[(i - 1 + features.length) % features.length];
        const next = features[(i + 2) % features.length];
        if (prev.kind !== 'line' || next.kind !== 'line' || !prev.line || !next.line) continue;

        const prevLen = lineChordLen(prev);
        const nextLen = lineChordLen(next);
        const dotPN = prev.line.dx * next.line.dx + prev.line.dy * next.line.dy;

        // V-notch along one straight side (prev & next collinear)
        if (dotPN > Math.cos((12 * Math.PI) / 180) && Math.max(prevLen, nextLen) >= minDim * 0.22) {
          const apex = pts[f1.endIdx];
          const refLine = prevLen >= nextLen ? prev.line : next.line;
          const depth = Math.abs((apex.x - refLine.px) * refLine.dy - (apex.y - refLine.py) * refLine.dx);
          if (depth < minDim * 0.065) {
            if (i2 > i) {
              features.splice(i, 2);
            } else {
              features.splice(i, 1);
              features.splice(0, 1);
            }
            changed = true;
            break;
          }
        }

        // V-notch tucked immediately next to a crisp 90 deg corner (e.g., 004 top-left pit right next to TL corner!)
        const absTurnDeg = (Math.acos(clamp(dotPN, -1, 1)) * 180) / Math.PI;
        if (
          absTurnDeg >= 55 &&
          absTurnDeg <= 125 &&
          prevLen >= minDim * 0.25 &&
          nextLen >= minDim * 0.25
        ) {
          const inter = intersectLines(prev.line, next.line);
          const apex = pts[f1.endIdx];
          const pStart = pts[f1.startIdx];
          const pEnd = pts[f2.endIdx];
          // Both ends of the V-notch lie near prev/next corner region, and apex deviation from the corner edges is small
          if (
            inter &&
            Math.hypot(pStart.x - inter.x, pStart.y - inter.y) < minDim * 0.20 &&
            Math.hypot(pEnd.x - inter.x, pEnd.y - inter.y) < minDim * 0.22 &&
            Math.min(
              Math.abs((apex.x - prev.line.px) * prev.line.dy - (apex.y - prev.line.py) * prev.line.dx),
              Math.abs((apex.x - next.line.px) * next.line.dy - (apex.y - next.line.py) * next.line.dx)
            ) < minDim * 0.06
          ) {
            if (i2 > i) {
              features.splice(i, 2);
            } else {
              features.splice(i, 1);
              features.splice(0, 1);
            }
            changed = true;
            break;
          }
        }
      }
    }
    if (changed) continue;

    // (d) Drop 3-segment shallow trapezoid/rectangular rust dent along a single straight edge (e.g., 004.jpg top-left pit!)
    if (features.length > 5) {
      for (let i = 0; i < features.length; i++) {
        const nF = features.length;
        const f1 = features[i];
        const f2 = features[(i + 1) % nF];
        const f3 = features[(i + 2) % nF];
        if (f1.kind !== 'line' || f2.kind !== 'line' || f3.kind !== 'line') continue;
        if (
          lineChordLen(f1) >= minDim * 0.12 ||
          lineChordLen(f2) >= minDim * 0.12 ||
          lineChordLen(f3) >= minDim * 0.12
        ) {
          continue;
        }
        const prev = features[(i - 1 + nF) % nF];
        const next = features[(i + 3) % nF];
        if (prev.kind !== 'line' || next.kind !== 'line' || !prev.line || !next.line) continue;
        const dotPN = prev.line.dx * next.line.dx + prev.line.dy * next.line.dy;
        if (dotPN > Math.cos((12 * Math.PI) / 180) && Math.max(lineChordLen(prev), lineChordLen(next)) >= minDim * 0.22) {
          const refLine = lineChordLen(prev) >= lineChordLen(next) ? prev.line : next.line;
          const pA = pts[f1.endIdx];
          const pB = pts[f2.endIdx];
          const dA = Math.abs((pA.x - refLine.px) * refLine.dy - (pA.y - refLine.py) * refLine.dx);
          const dB = Math.abs((pB.x - refLine.px) * refLine.dy - (pB.y - refLine.py) * refLine.dx);
          if (Math.max(dA, dB) < minDim * 0.065) {
            const rem = new Set<number>([i, (i + 1) % nF, (i + 2) % nF]);
            const kept = features.filter((_, idx) => !rem.has(idx));
            features.splice(0, features.length, ...kept);
            changed = true;
            break;
          }
        }
      }
    }
  }

  // Optional orthogonal axis snap (snaps edges within +-6 deg of dominant part axes to exact 90 deg)
  if (params.snapOrtho) {
    // Weighted circular mean modulo 90 degrees across long straight edges
    let sumCos4 = 0;
    let sumSin4 = 0;
    for (const f of features) {
      if (f.kind === 'line' && f.line && f.line.length >= longEdgeThresh) {
        const ang = Math.atan2(f.line.dy, f.line.dx);
        sumCos4 += f.line.length * Math.cos(4 * ang);
        sumSin4 += f.line.length * Math.sin(4 * ang);
      }
    }
    if (Math.hypot(sumCos4, sumSin4) > 1e-6) {
      let baseAxis = Math.atan2(sumSin4, sumCos4) / 4; // in [-PI/4, PI/4]
      // Snap global axis to exact 0 deg if already within 1.2 deg (keeps tilted real photos flush on underlay!)
      if (Math.abs(baseAxis) <= (1.2 * Math.PI) / 180) {
        baseAxis = 0;
      }
      const snapTolRad = (6.0 * Math.PI) / 180;
      for (const f of features) {
        if (f.kind !== 'line' || !f.line) continue;
        const ang = Math.atan2(f.line.dy, f.line.dx);
        const kQuad = Math.round((ang - baseAxis) / (Math.PI * 0.5));
        const target = baseAxis + kQuad * (Math.PI * 0.5);
        if (Math.abs(wrapPi(ang - target)) <= snapTolRad) {
          f.line.dx = Math.cos(target);
          f.line.dy = Math.sin(target);
        }
      }
    }
  }

  // Reconstruct final crisp PolylineVertex[] from features
  const vertices: PolylineVertex[] = [];
  const fCount = features.length;
  if (fCount < 3) {
    const fallbackIdx = douglasPeuckerClosedIndices(pts, Math.max(params.fitToleranceMm * 1.5, diag * 0.008));
    return fallbackIdx.map((idx) => ({ x: pts[idx].x, y: pts[idx].y }));
  }

  for (let i = 0; i < fCount; i++) {
    const prev = features[(i - 1 + fCount) % fCount];
    const curr = features[i];

    if (curr.kind === 'line' && curr.line) {
      if (prev.kind === 'line' && prev.line) {
        // Exact line-line intersection (guard against nearly-parallel lines or narrow-leg acute overshoots)
        const crossMag = Math.abs(prev.line.dx * curr.line.dy - prev.line.dy * curr.line.dx);
        const corner = crossMag >= 0.25 ? intersectLines(prev.line, curr.line) : null;
        const fallbackPt = pts[curr.startIdx];
        const shiftCap = crossMag < 0.6 ? 0.25 : 0.45;
        const maxShift = Math.min(minDim * (crossMag < 0.6 ? 0.07 : 0.14), Math.min(lineChordLen(prev), lineChordLen(curr)) * shiftCap);
        if (corner && Math.hypot(corner.x - fallbackPt.x, corner.y - fallbackPt.y) < maxShift) {
          vertices.push({ x: corner.x, y: corner.y });
        } else {
          vertices.push({ x: fallbackPt.x, y: fallbackPt.y });
        }
      }
      // If prev was an arc, prev already emitted the arc end point (tangent join to curr)!
    } else if (curr.kind === 'arc' && curr.arc) {
      const next = features[(i + 1) % fCount];
      let pStart = curr.arc.pStart;
      let pEnd = curr.arc.pEnd;
      let bulge = curr.arc.bulge;

      // Exact G1-tangent fillet arc solver between adjacent straight edges (prev.line & next.line):
      // Guarantees the fitted corner fillet is strictly tangent at BOTH endpoints (|bulge| = tan(|turn|/4) ≈ 0.4142
      // for a 90 deg corner), eliminating over-bulging (> 90 deg sweep) and endpoint kinks!
      if (prev.kind === 'line' && prev.line && next.kind === 'line' && next.line) {
        const corner = intersectLines(prev.line, next.line);
        if (corner) {
          const dot = clamp(prev.line.dx * next.line.dx + prev.line.dy * next.line.dy, -1, 1);
          const cross = prev.line.dx * next.line.dy - prev.line.dy * next.line.dx;
          const turnAngle = Math.atan2(cross, dot); // signed exterior turn angle in Y-down space (+90 deg for CW corner)
          const absTurn = Math.abs(turnAngle);
          if (absTurn > (25 * Math.PI) / 180 && absTurn < (155 * Math.PI) / 180) {
            // Rays pointing away from the virtual sharp corner along prev (backwards) and next (forwards)
            const u1x = -prev.line.dx;
            const u1y = -prev.line.dy;
            const u2x = next.line.dx;
            const u2y = next.line.dy;
            const bisX = u1x + u2x;
            const bisY = u1y + u2y;
            const bisLen = Math.hypot(bisX, bisY);

            if (bisLen > 1e-6) {
              const bx = bisX / bisLen;
              const by = bisY / bisLen;
              const interiorHalf = (Math.PI - absTurn) * 0.5;
              const sinHalfInt = Math.sin(interiorHalf);
              const tanHalfTurn = Math.tan(absTurn * 0.5);

              // Bound tangent radius so tangent points stay cleanly within adjacent edge extents
              const prevStartPt = pts[prev.startIdx];
              const nextEndPt = pts[next.endIdx];
              const prevSpan = Math.max(
                1e-3,
                (prevStartPt.x - corner.x) * u1x + (prevStartPt.y - corner.y) * u1y
              );
              const nextSpan = Math.max(
                1e-3,
                (nextEndPt.x - corner.x) * u2x + (nextEndPt.y - corner.y) * u2y
              );
              const maxAllowedR = (Math.min(prevSpan, nextSpan) * 0.92) / Math.max(1e-3, tanHalfTurn);
              const rMin = Math.max(params.fitToleranceMm * 3, Math.min(curr.arc.r * 0.45, maxAllowedR * 0.5));
              const rMax = Math.max(rMin, Math.min(curr.arc.r * 1.65, maxAllowedR));

              // Optimize tangent radius R along the exact angle bisector directly against the dense arc points!
              const arcSlice = collectDenseSlice(pts, curr.startIdx, curr.endIdx);
              const evalTangentR = (R: number): number => {
                const distC = R / sinHalfInt;
                const cx = corner.x + bx * distC;
                const cy = corner.y + by * distC;
                let s2 = 0;
                for (let si = 0; si < arcSlice.length; si++) {
                  const err = Math.hypot(arcSlice[si].x - cx, arcSlice[si].y - cy) - R;
                  s2 += err * err;
                }
                return s2 / Math.max(1, arcSlice.length);
              };

              // Coarse grid + golden-section refinement for global minimum
              let bestR = clamp(curr.arc.r, rMin, rMax);
              let bestErr = evalTangentR(bestR);
              const steps = 24;
              for (let s = 0; s <= steps; s++) {
                const candR = rMin + ((rMax - rMin) * s) / steps;
                const e = evalTangentR(candR);
                if (e < bestErr) {
                  bestErr = e;
                  bestR = candR;
                }
              }
              let lo = Math.max(rMin, bestR - (rMax - rMin) / steps);
              let hi = Math.min(rMax, bestR + (rMax - rMin) / steps);
              for (let it = 0; it < 16; it++) {
                const m1 = lo + (hi - lo) * 0.382;
                const m2 = lo + (hi - lo) * 0.618;
                if (evalTangentR(m1) < evalTangentR(m2)) hi = m2;
                else lo = m1;
              }
              bestR = (lo + hi) * 0.5;
              const bestArcRms = Math.sqrt(evalTangentR(bestR));

              // Exact 3-Model Selection on the TLS-fitted adjacent straight lines:
              //   Model A: Sharp 2-Line Corner (`rmsCornerExact`)
              //   Model B: Straight Diagonal Chamfer (`rmsChordExact`)
              //   Model C: G1-Tangent Circular Fillet Arc (`bestArcRms`)
              // A true circular fillet (e.g., 001.jpg top-left R33mm under ANY JPEG decoder) beats BOTH
              // a sharp 90° corner AND a straight 45° chamfer chord decisively and truly recesses from `corner`;
              // a rusted square corner (004.jpg TR) fits Model A; a machined flat chamfer fits Model B!
              let sumCornerErr2 = 0;
              let sumChordErr2 = 0;
              let minDistCorner = Infinity;
              const cA = arcSlice[0];
              const cB = arcSlice[arcSlice.length - 1];
              const cDx = cB.x - cA.x;
              const cDy = cB.y - cA.y;
              const cLen = Math.hypot(cDx, cDy);

              for (let si = 0; si < arcSlice.length; si++) {
                const p = arcSlice[si];
                const d1 = Math.abs((p.x - prev.line.px) * prev.line.dy - (p.y - prev.line.py) * prev.line.dx);
                const d2 = Math.abs((p.x - next.line.px) * next.line.dy - (p.y - next.line.py) * next.line.dx);
                const dm = d1 < d2 ? d1 : d2;
                sumCornerErr2 += dm * dm;
                const dChord = cLen > 1e-6 ? Math.abs((p.x - cA.x) * cDy - (p.y - cA.y) * cDx) / cLen : 0;
                sumChordErr2 += dChord * dChord;
                const dc = Math.hypot(p.x - corner.x, p.y - corner.y);
                if (dc < minDistCorner) minDistCorner = dc;
              }
              const rmsCornerExact = Math.sqrt(sumCornerErr2 / Math.max(1, arcSlice.length));
              const rmsChordExact = Math.sqrt(sumChordErr2 / Math.max(1, arcSlice.length));
              const expectedInsetExact = bestR * (1 / Math.max(0.2, Math.cos(absTurn * 0.5)) - 1);

              const arcBeatsCorner =
                bestArcRms < rmsCornerExact * 0.72 && minDistCorner >= expectedInsetExact * 0.35;
              const arcBeatsChord = bestArcRms < rmsChordExact * 0.78;
              const arcTightEnough = bestArcRms / Math.max(1e-3, bestR) < 0.075;

              if (!arcBeatsCorner || !arcTightEnough) {
                // Sharp corner wins over circular fillet -> emit exact sharp corner intersection!
                vertices.push({ x: corner.x, y: corner.y });
                continue;
              }
              if (!arcBeatsChord) {
                // Genuine flat straight chamfer wins over circular fillet -> emit crisp chamfer endpoints!
                vertices.push({ x: cA.x, y: cA.y });
                vertices.push({ x: cB.x, y: cB.y });
                continue;
              }

              const tDist = bestR * tanHalfTurn;
              pStart = {
                x: corner.x + u1x * tDist,
                y: corner.y + u1y * tDist,
              };
              pEnd = {
                x: corner.x + u2x * tDist,
                y: corner.y + u2y * tDist,
              };
              bulge = Math.tan(turnAngle * 0.25);
            }
          }
        }
      }

      vertices.push({ x: pStart.x, y: pStart.y, bulge });
      vertices.push({ x: pEnd.x, y: pEnd.y });
    }
  }

  // Deduplicate accidental near-zero-length consecutive vertices
  const cleaned: PolylineVertex[] = [];
  for (let i = 0; i < vertices.length; i++) {
    const v = vertices[i];
    const prev = cleaned[cleaned.length - 1];
    if (prev && Math.hypot(v.x - prev.x, v.y - prev.y) < 1e-3 && !prev.bulge) {
      if (v.bulge) prev.bulge = v.bulge;
      continue;
    }
    cleaned.push(v);
  }
  if (
    cleaned.length > 2 &&
    Math.hypot(cleaned[0].x - cleaned[cleaned.length - 1].x, cleaned[0].y - cleaned[cleaned.length - 1].y) < 1e-3
  ) {
    cleaned.pop();
  }

  return cleaned.length >= 3 ? cleaned : pts.map((p) => ({ x: p.x, y: p.y }));
}

/**
 * Exact area, perimeter, and bbox of a closed PolylinePrimitive (accounting for bulged arc segments!).
 */
export function computePolylineMetrics(poly: PolylinePrimitive): {
  area: number;
  perimeter: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
} {
  const vs = poly.vertices;
  const n = vs.length;
  let shoelace2 = 0;
  let arcAreaDelta = 0;
  let perimeter = 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

  const expand = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };

  for (let i = 0; i < n; i++) {
    const p1 = vs[i];
    const p2 = vs[(i + 1) % n];
    expand(p1.x, p1.y);
    shoelace2 += p1.x * p2.y - p2.x * p1.y;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const chord = Math.hypot(dx, dy);
    const bulge = p1.bulge ?? 0;

    if (Math.abs(bulge) < 1e-5 || chord < 1e-6) {
      perimeter += chord;
      continue;
    }

    const theta = 4 * Math.atan(Math.abs(bulge));
    const sinHalf = Math.sin(theta * 0.5);
    if (Math.abs(sinHalf) < 1e-6) {
      perimeter += chord;
      continue;
    }
    const r = chord / (2 * sinHalf);
    perimeter += r * theta;
    const segArea = 0.5 * r * r * (theta - Math.sin(theta));
    arcAreaDelta += Math.sign(bulge) * segArea;

    // Sample arc points to get exact arc bounding box
    const midX = (p1.x + p2.x) * 0.5;
    const midY = (p1.y + p2.y) * 0.5;
    const dCenter = r * Math.cos(theta * 0.5);
    const ux = dx / chord;
    const uy = dy / chord;
    // Left normal in screen Y-down space for CW (+bulge) arc: center lies to the RIGHT of p1->p2 = (-uy, ux)
    const sign = bulge > 0 ? 1 : -1;
    const cx = midX - sign * uy * dCenter;
    const cy = midY + sign * ux * dCenter;
    const a1 = Math.atan2(p1.y - cy, p1.x - cx);
    const sweep = sign * theta;
    for (let s = 1; s < 16; s++) {
      const a = a1 + (sweep * s) / 16;
      expand(cx + r * Math.cos(a), cy + r * Math.sin(a));
    }
  }

  const baseArea = shoelace2 * 0.5;
  const windingSign = baseArea >= 0 ? 1 : -1;
  const area = Math.max(0, Math.abs(baseArea) + windingSign * arcAreaDelta);

  return { area, perimeter, bbox: { minX, minY, maxX, maxY } };
}

function fitInteriorFeature(
  contour: DetectedContourPx,
  mmPerPx: number,
  params: TraceParams,
  holeIdx: number,
  slotIdx: number
): { primitive: CadPrimitive; entry: HoleReportEntry; area: number; perimeter: number } | null {
  const ptsMm = contour.points.map((p) => ({ x: p.x * mmPerPx, y: p.y * mmPerPx }));
  const areaMm2 = Math.abs(computeSignedPolygonArea(ptsMm));
  const perimMm = computePolygonPerimeter(ptsMm);
  const circularity = perimMm > 1e-6 ? (4 * Math.PI * areaMm2) / (perimMm * perimMm) : 0;

  const circleFit = fitCircleTaubin(ptsMm);
  const slotFit = fitSlotCapsule(ptsMm);

  const isDarkCavity = contour.source === 'dark-cavity';

  // 1. Check Oblong Slot first when genuinely elongated (machined capsule with parallel straight sides!)
  const isLongDarkSlot = isDarkCavity && (slotFit?.length ?? 0) >= params.minHoleDiaMm * 4.5;
  const minSlotAspect = isDarkCavity && !isLongDarkSlot ? 2.05 : 1.42;
  const maxSlotRmsRatio = isLongDarkSlot ? 0.36 : isDarkCavity ? 0.25 : 0.14;
  if (
    slotFit &&
    slotFit.aspect >= minSlotAspect &&
    slotFit.aspect <= 7.5 &&
    slotFit.width >= params.minHoleDiaMm * 0.65 &&
    slotFit.length <= params.maxHoleDiaMm * 1.5 &&
    slotFit.rmsRatio < maxSlotRmsRatio &&
    (!circleFit || slotFit.rms < circleFit.rms * 0.85)
  ) {
    // Snap slot angle cleanly if within 3.5 deg of 0 or 90 deg and snapOrtho is on
    let angleDeg = slotFit.angleDeg;
    if (params.snapOrtho) {
      if (Math.abs(angleDeg) < 3.5) angleDeg = 0;
      else if (Math.abs(Math.abs(angleDeg) - 90) < 3.5) angleDeg = 90;
    }

    const r = slotFit.width * 0.5;
    const straight = Math.max(0, slotFit.length - slotFit.width);
    const slotArea = Math.PI * r * r + straight * slotFit.width;
    const slotPerim = 2 * Math.PI * r + 2 * straight;
    const id = `slot-${slotIdx}`;

    const primitive: SlotPrimitive = {
      id,
      type: 'SLOT',
      role: 'slot',
      layer: '0',
      center: slotFit.center,
      length: slotFit.length,
      width: slotFit.width,
      angleDeg,
      radius: r,
      source: contour.source === 'dark-cavity' ? 'dark-cavity' : 'bright-hole',
    };

    const entry: HoleReportEntry = {
      id,
      kind: 'slot',
      cxMm: slotFit.center.x,
      cyMm: slotFit.center.y,
      diameterMm: slotFit.width,
      lengthMm: slotFit.length,
      widthMm: slotFit.width,
      angleDeg,
      source: primitive.source!,
    };

    return { primitive, entry, area: slotArea, perimeter: slotPerim };
  }

  // 2. Check Circle Fit (with 1-step trimmed IRLS refit so a single minor edge nick on a bore never spoils circle fit!)
  let bestCircle = circleFit;
  if (bestCircle && ptsMm.length >= 24) {
    const errs = ptsMm.map((p) => Math.abs(Math.hypot(p.x - bestCircle!.cx, p.y - bestCircle!.cy) - bestCircle!.r));
    const sortedErrs = errs.slice().sort((a, b) => a - b);
    const p85 = sortedErrs[Math.floor(sortedErrs.length * 0.85)];
    const inliers = ptsMm.filter((_, idx) => errs[idx] <= Math.max(p85, bestCircle!.r * 0.05));
    if (inliers.length >= 16) {
      const refit = fitCircleTaubin(inliers);
      if (refit && refit.rmsRatio < bestCircle.rmsRatio && (!isDarkCavity || refit.r <= bestCircle.r * 1.08)) {
        bestCircle = refit;
      }
    }
  }
  const aspectOk = !slotFit || slotFit.aspect < (isDarkCavity ? 2.05 : 1.42);
  const circleRmsLimit = isDarkCavity ? 0.16 : 0.105;
  const circMin = isDarkCavity ? 0.58 : 0.68;

  if (
    bestCircle &&
    aspectOk &&
    bestCircle.rmsRatio < circleRmsLimit &&
    circularity >= circMin
  ) {
    // For small dark cavities whose lower rim may still be partially clipped into a mild D-shape,
    // use the better-preserved major extent only when clearly elongated (aspect > 1.38)
    let fittedR = bestCircle.r;
    if (isDarkCavity && slotFit && slotFit.aspect > 1.38 && slotFit.length < params.minHoleDiaMm * 4.5) {
      fittedR = Math.max(bestCircle.r, slotFit.length * 0.48);
    }
    const diaMm = fittedR * 2;
    if (diaMm < params.minHoleDiaMm * 0.90 || diaMm > params.maxHoleDiaMm * 1.1) {
      return null;
    }
    const suggestedStdMm = findNearestStandardHoleMm(diaMm);
    // Keep exact unrounded sub-pixel radius here; `solveMechanicalCad` performs hole-group
    // equalization FIRST (on raw measurements) and then applies standard metric Ø snapping once!
    const r = diaMm * 0.5;
    const id = `hole-${holeIdx}`;

    const primitive: CirclePrimitive = {
      id,
      type: 'CIRCLE',
      role: 'hole',
      layer: '0',
      cx: bestCircle.cx,
      cy: bestCircle.cy,
      r,
      source: contour.source === 'dark-cavity' ? 'dark-cavity' : 'bright-hole',
      suggestedStdMm,
    };

    const entry: HoleReportEntry = {
      id,
      kind: 'circle',
      cxMm: bestCircle.cx,
      cyMm: bestCircle.cy,
      diameterMm: diaMm,
      suggestedStdMm,
      source: primitive.source!,
    };

    return {
      primitive,
      entry,
      area: Math.PI * r * r,
      perimeter: 2 * Math.PI * r,
    };
  }

  // 3. Reject non-geometric dark stains from Pass B; for Pass A, only keep clean regular polygonal cutouts
  if (isDarkCavity || circularity < 0.60) return null;

  const verts = simplifyPolygonWithArcs(ptsMm, params);
  if (verts.length < 3 || verts.length > 6) return null;
  const poly: PolylinePrimitive = {
    id: `hole-${holeIdx}`,
    type: 'POLYLINE',
    role: 'hole',
    layer: '0',
    vertices: verts,
    closed: true,
  };
  const m = computePolylineMetrics(poly);
  const equivDia = 2 * Math.sqrt(m.area / Math.PI);
  const bboxArea = Math.max(1e-6, (m.bbox.maxX - m.bbox.minX) * (m.bbox.maxY - m.bbox.minY));
  if (equivDia < params.minHoleDiaMm || m.area / bboxArea < 0.62) return null;

  const cx = (m.bbox.minX + m.bbox.maxX) * 0.5;
  const cy = (m.bbox.minY + m.bbox.maxY) * 0.5;
  const entry: HoleReportEntry = {
    id: poly.id,
    kind: 'circle',
    cxMm: cx,
    cyMm: cy,
    diameterMm: equivDia,
    source: 'bright-hole',
  };
  return { primitive: poly, entry, area: m.area, perimeter: m.perimeter };
}

function determineScaleStatus(calibration: CalibrationResult): ScaleStatus {
  if (calibration.modeUsed === 'aruco-auto' && calibration.ok && calibration.detectedMarkerIds.length >= 3) {
    return 'calibrated-aruco';
  }
  if (calibration.modeUsed === 'manual-reference' && calibration.ok) {
    return 'calibrated-manual';
  }
  return 'estimated-uncalibrated';
}

/**
 * Fit mechanical CAD primitives (CIRCLE, SLOT, bulged POLYLINE) to segmented contours
 * and compute full laser-cutting metrology report.
 */
export function fitPrimitives(
  segmentation: SegmentationResult,
  mmPerPx: number,
  params: TraceParams,
  calibration: CalibrationResult,
  extraWarnings: string[] = []
): FitPrimitivesResult {
  const warnings = [...calibration.warnings, ...segmentation.warnings, ...extraWarnings];
  const scaleStatus = determineScaleStatus(calibration);
  const primitives: CadPrimitive[] = [];
  const holes: HoleReportEntry[] = [];

  if (!segmentation.outerContour) {
    return {
      primitives,
      report: {
        widthMm: 0,
        heightMm: 0,
        areaMm2: 0,
        cutPerimeterMm: 0,
        outerCount: 0,
        holeCount: 0,
        slotCount: 0,
        holes: [],
        warnings,
        scaleStatus,
      },
    };
  }

  // 1. Fit outer contour (CIRCLE vs bulged POLYLINE)
  const outerPtsMm = segmentation.outerContour.points.map((p) => ({
    x: p.x * mmPerPx,
    y: p.y * mmPerPx,
  }));
  const outerRawArea = Math.abs(computeSignedPolygonArea(outerPtsMm));
  const outerRawPerim = computePolygonPerimeter(outerPtsMm);
  const outerCircularity =
    outerRawPerim > 1e-6 ? (4 * Math.PI * outerRawArea) / (outerRawPerim * outerRawPerim) : 0;

  let outerCircle = fitCircleTaubin(outerPtsMm);
  let outerP90Ratio = 1;
  if (outerCircle && outerPtsMm.length >= 32) {
    const errs = outerPtsMm.map((p) =>
      Math.abs(Math.hypot(p.x - outerCircle!.cx, p.y - outerCircle!.cy) - outerCircle!.r)
    );
    const sorted = errs.slice().sort((a, b) => a - b);
    outerP90Ratio = sorted[Math.floor(sorted.length * 0.9)] / Math.max(1e-6, outerCircle.r);
    // 1-step trimmed IRLS refit so 1-2 minor rust chips on a circular washer outer rim don't distort OD!
    const inliers = outerPtsMm.filter((_, idx) => errs[idx] <= Math.max(sorted[Math.floor(sorted.length * 0.85)], outerCircle!.r * 0.03));
    if (inliers.length >= 24) {
      const refit = fitCircleTaubin(inliers);
      if (refit && refit.rmsRatio < outerCircle.rmsRatio) {
        outerCircle = refit;
      }
    }
  }
  let outerAreaMm2 = 0;
  let outerPerimMm = 0;
  let bboxMm: { minX: number; minY: number; maxX: number; maxY: number };

  if (
    outerCircle &&
    outerCircle.rmsRatio < 0.036 &&
    outerP90Ratio < 0.06 &&
    outerCircularity > 0.76
  ) {
    const prim: CirclePrimitive = {
      id: 'outer-1',
      type: 'CIRCLE',
      role: 'outer',
      layer: '0',
      cx: outerCircle.cx,
      cy: outerCircle.cy,
      r: outerCircle.r,
    };
    primitives.push(prim);
    outerAreaMm2 = Math.PI * prim.r * prim.r;
    outerPerimMm = 2 * Math.PI * prim.r;
    bboxMm = {
      minX: prim.cx - prim.r,
      minY: prim.cy - prim.r,
      maxX: prim.cx + prim.r,
      maxY: prim.cy + prim.r,
    };
  } else {
    const verts = simplifyPolygonWithArcs(outerPtsMm, params);
    const prim: PolylinePrimitive = {
      id: 'outer-1',
      type: 'POLYLINE',
      role: 'outer',
      layer: '0',
      vertices: verts,
      closed: true,
    };
    primitives.push(prim);
    const m = computePolylineMetrics(prim);
    outerAreaMm2 = m.area;
    outerPerimMm = m.perimeter;
    bboxMm = m.bbox;
  }

  // 2. Fit all interior holes & slots
  let totalHoleArea = 0;
  let totalHolePerim = 0;
  let holeCount = 0;
  let slotCount = 0;

  // Sort interior contours top-to-bottom, left-to-right for deterministic CAD numbering
  const sortedHoles = segmentation.holeContours.slice().sort((a, b) => {
    const ay = (a.bboxPx.minY + a.bboxPx.maxY) * 0.5;
    const by = (b.bboxPx.minY + b.bboxPx.maxY) * 0.5;
    if (Math.abs(ay - by) > 25) return ay - by;
    return a.bboxPx.minX - b.bboxPx.minX;
  });

  for (const hc of sortedHoles) {
    const fitted = fitInteriorFeature(hc, mmPerPx, params, holeCount + 1, slotCount + 1);
    if (!fitted) continue;
    primitives.push(fitted.primitive);
    holes.push(fitted.entry);
    totalHoleArea += fitted.area;
    totalHolePerim += fitted.perimeter;
    if (fitted.entry.kind === 'slot') slotCount++;
    else holeCount++;
  }

  // 3. Stage 5 (v2): GlobFit Mechanical Design-Intent Discovery + FreeCAD PlaneGCS Constraint Solver
  const subpixelLines: SubpixelLineObservation[] = (segmentation.ransacLines ?? []).map((rl) => ({
    p1: { x: rl.p1.x * mmPerPx, y: rl.p1.y * mmPerPx },
    p2: { x: rl.p2.x * mmPerPx, y: rl.p2.y * mmPerPx },
    snr: rl.meanSnr,
    kind: 'outer',
  }));

  const solved = solveMechanicalCad({
    primitives,
    outerContourMm: outerPtsMm,
    subpixelLines,
    solidity: segmentation.stats.outerSolidity,
    is3DPart: segmentation.stats.isLikely3D,
    params,
    scaleStatus,
  });

  const finalHoleCount = solved.holes.filter((h) => h.kind === 'circle').length;
  const finalSlotCount = solved.holes.filter((h) => h.kind === 'slot').length;

  void outerAreaMm2;
  void outerPerimMm;
  void totalHoleArea;
  void totalHolePerim;
  void bboxMm;
  void holes;

  return {
    primitives: solved.primitives,
    report: {
      widthMm: Number(solved.uprightWidthMm.toFixed(2)),
      heightMm: Number(solved.uprightHeightMm.toFixed(2)),
      areaMm2: Number(solved.areaMm2.toFixed(2)),
      cutPerimeterMm: Number(solved.cutPerimeterMm.toFixed(2)),
      outerCount: 1,
      holeCount: finalHoleCount,
      slotCount: finalSlotCount,
      holes: solved.holes,
      warnings,
      scaleStatus,
      bboxMm: solved.bboxMm,
      designIntent: solved.designIntent,
    },
  };
}
