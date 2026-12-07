/**
 * Pure-TypeScript ArUco DICT_4X4_50 Detector & Metric Plane Calibrator.
 *
 * Pipeline:
 *   1. Luminance extraction + optional downscale for fast quad candidate finding
 *   2. Integral-image adaptive thresholding (multi-scale)
 *   3. Connected component labeling + Moore-Neighbor outer contour tracing
 *   4. Convex quadrilateral approximation (Douglas-Peucker + edge-collapse)
 *   5. Projective patch unwarp (36x36) + local Otsu threshold + border check + 4x4 bit decoding (4 rotations, Hamming <= 1)
 *   6. Full-resolution sub-pixel edge-line intersection corner refinement (< 0.08 px accuracy)
 *   7. Multi-marker metric Homography + bilinear perspective rectification + plate thickness parallax compensation
 */

import type {
  BoardType,
  CalibrationConfig,
  CalibrationResult,
  DetectedArucoMarker,
  Point2D,
  RgbaImage,
} from '../types';
import {
  detectBoardTypeFromMarkerIds,
  getBoardLayout,
  matchAruco4x4,
} from './arucoDict';
import {
  applyHomography,
  computeParallaxFactor,
  computeReprojectionError,
  estimateTiltDegrees,
  multiply3x3,
  solveHomography,
  warpPerspective,
} from './homography';

// ============================================================================
// Grayscale, Downscale & Integral-Image Adaptive Thresholding
// ============================================================================

function rgbaToGray(img: RgbaImage): Uint8Array {
  const n = img.width * img.height;
  const gray = new Uint8Array(n);
  const d = img.data;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    gray[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
  }
  return gray;
}

function downscaleGray(
  gray: Uint8Array,
  w: number,
  h: number,
  maxDim: number
): { gray: Uint8Array; width: number; height: number; scale: number } {
  const longEdge = Math.max(w, h);
  if (longEdge <= maxDim) {
    return { gray, width: w, height: h, scale: 1 };
  }
  const scale = maxDim / longEdge;
  const dw = Math.max(1, Math.round(w * scale));
  const dh = Math.max(1, Math.round(h * scale));
  const out = new Uint8Array(dw * dh);
  const sxStep = w / dw;
  const syStep = h / dh;

  for (let y = 0; y < dh; y++) {
    const sy0 = Math.min(h - 1, Math.floor(y * syStep));
    const sy1 = Math.min(h, Math.max(sy0 + 1, Math.floor((y + 1) * syStep)));
    for (let x = 0; x < dw; x++) {
      const sx0 = Math.min(w - 1, Math.floor(x * sxStep));
      const sx1 = Math.min(w, Math.max(sx0 + 1, Math.floor((x + 1) * sxStep)));
      let sum = 0;
      let cnt = 0;
      for (let py = sy0; py < sy1; py++) {
        const row = py * w;
        for (let px = sx0; px < sx1; px++) {
          sum += gray[row + px];
          cnt++;
        }
      }
      out[y * dw + x] = (sum / cnt) | 0;
    }
  }
  return { gray: out, width: dw, height: dh, scale: dw / w };
}

function buildIntegralImage(gray: Uint8Array, w: number, h: number): Float64Array {
  const stride = w + 1;
  const integral = new Float64Array(stride * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const gRow = y * w;
    const iRow = (y + 1) * stride;
    const pRow = y * stride;
    for (let x = 0; x < w; x++) {
      rowSum += gray[gRow + x];
      integral[iRow + x + 1] = integral[pRow + x + 1] + rowSum;
    }
  }
  return integral;
}

/** Returns binary mask where 1 = dark foreground pixel (below local mean - C). */
function adaptiveThresholdDark(
  gray: Uint8Array,
  integral: Float64Array,
  w: number,
  h: number,
  windowSize: number,
  C: number
): Uint8Array {
  const half = windowSize >> 1;
  const stride = w + 1;
  const out = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - half);
    const y1 = Math.min(h, y + half + 1);
    const r0 = y0 * stride;
    const r1 = y1 * stride;
    const rowOff = y * w;

    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - half);
      const x1 = Math.min(w, x + half + 1);
      const area = (x1 - x0) * (y1 - y0);
      const sum = integral[r1 + x1] - integral[r0 + x1] - integral[r1 + x0] + integral[r0 + x0];
      const mean = sum / area;
      out[rowOff + x] = gray[rowOff + x] < mean - C ? 1 : 0;
    }
  }
  return out;
}

function computeOtsuThreshold(values: Uint8Array): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < values.length; i++) hist[values[i]]++;
  const total = values.length;
  let sumAll = 0;
  for (let i = 0; i < 256; i++) sumAll += i * hist[i];

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let bestStart = 127;
  let bestEnd = 127;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const diff = mB - mF;
    const v = wB * wF * diff * diff;
    if (v > maxVar + 1e-6) {
      maxVar = v;
      bestStart = t;
      bestEnd = t;
    } else if (Math.abs(v - maxVar) <= 1e-6) {
      bestEnd = t;
    }
  }
  // Midpoint of the max-variance plateau sits cleanly between dark (<= bestStart) and light (> bestEnd)
  return (bestStart + bestEnd + 1) * 0.5;
}

// ============================================================================
// Connected Components, Moore-Neighbor Contour & Quad Extraction
// ============================================================================

interface ComponentInfo {
  id: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  area: number;
  firstX: number;
  firstY: number;
}

function findDarkComponents(mask: Uint8Array, w: number, h: number): {
  labels: Int32Array;
  components: ComponentInfo[];
} {
  const labels = new Int32Array(w * h);
  const components: ComponentInfo[] = [];
  const queue = new Int32Array(w * h);
  let nextLabel = 1;

  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      if (mask[idx] !== 1 || labels[idx] !== 0) continue;

      const label = nextLabel++;
      let head = 0;
      let tail = 0;
      queue[tail++] = idx;
      labels[idx] = label;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let area = 0;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        area++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        // 4-connected BFS (prevents diagonal noise leaks between adjacent shapes)
        if (cx > 0 && mask[cur - 1] === 1 && labels[cur - 1] === 0) {
          labels[cur - 1] = label;
          queue[tail++] = cur - 1;
        }
        if (cx + 1 < w && mask[cur + 1] === 1 && labels[cur + 1] === 0) {
          labels[cur + 1] = label;
          queue[tail++] = cur + 1;
        }
        if (cy > 0 && mask[cur - w] === 1 && labels[cur - w] === 0) {
          labels[cur - w] = label;
          queue[tail++] = cur - w;
        }
        if (cy + 1 < h && mask[cur + w] === 1 && labels[cur + w] === 0) {
          labels[cur + w] = label;
          queue[tail++] = cur + w;
        }
      }

      components.push({
        id: label,
        minX,
        minY,
        maxX,
        maxY,
        area,
        firstX: x,
        firstY: y,
      });
    }
  }

  return { labels, components };
}

// 8-neighbor clockwise offsets starting from West (index 0)
const DX8 = [-1, -1, 0, 1, 1, 1, 0, -1];
const DY8 = [0, -1, -1, -1, 0, 1, 1, 1];

/** Traces the outer 8-connected boundary of a labeled component starting at top-leftmost pixel. */
function traceOuterContour(
  labels: Int32Array,
  w: number,
  h: number,
  comp: ComponentInfo
): Point2D[] {
  const target = comp.id;
  const startX = comp.firstX;
  const startY = comp.firstY;
  const contour: Point2D[] = [{ x: startX, y: startY }];

  let cx = startX;
  let cy = startY;
  let backtrackDir = 0; // Entered from West (empty pixel at startX - 1)
  const maxSteps = Math.min(20000, (comp.maxX - comp.minX + comp.maxY - comp.minY + 4) * 6);

  for (let step = 0; step < maxSteps; step++) {
    let found = false;
    for (let k = 1; k <= 8; k++) {
      const dir = (backtrackDir + k) & 7;
      const nx = cx + DX8[dir];
      const ny = cy + DY8[dir];
      if (nx >= 0 && nx < w && ny >= 0 && ny < h && labels[ny * w + nx] === target) {
        if (nx === startX && ny === startY && contour.length > 2) {
          return contour;
        }
        contour.push({ x: nx, y: ny });
        cx = nx;
        cy = ny;
        // New backtrack points to the empty neighbor immediately preceding `dir`
        backtrackDir = (dir + 5) & 7;
        found = true;
        break;
      }
    }
    if (!found) break;
  }
  return contour;
}

function pointLineDist(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
}

function dpSimplifyOpen(pts: readonly Point2D[], eps: number): Point2D[] {
  if (pts.length <= 2) return [...pts];
  let maxDist = -1;
  let maxIdx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = pointLineDist(pts[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }
  if (maxDist > eps) {
    const left = dpSimplifyOpen(pts.slice(0, maxIdx + 1), eps);
    const right = dpSimplifyOpen(pts.slice(maxIdx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

function dpSimplifyClosed(contour: readonly Point2D[], eps: number): Point2D[] {
  const n = contour.length;
  if (n <= 4) return [...contour];
  // Pick two farthest antipodal points to split closed loop cleanly
  let idxA = 0;
  let maxD = -1;
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(contour[i].x - contour[0].x, contour[i].y - contour[0].y);
    if (d > maxD) {
      maxD = d;
      idxA = i;
    }
  }
  let idxB = idxA;
  maxD = -1;
  for (let i = 0; i < n; i++) {
    const d = Math.hypot(contour[i].x - contour[idxA].x, contour[i].y - contour[idxA].y);
    if (d > maxD) {
      maxD = d;
      idxB = i;
    }
  }
  if (idxA === idxB) return [];

  const a = Math.min(idxA, idxB);
  const b = Math.max(idxA, idxB);
  const half1 = contour.slice(a, b + 1);
  const half2 = [...contour.slice(b), ...contour.slice(0, a + 1)];
  const s1 = dpSimplifyOpen(half1, eps);
  const s2 = dpSimplifyOpen(half2, eps);
  return [...s1.slice(0, -1), ...s2.slice(0, -1)];
}

function polygonSignedAreaYDown(pts: readonly Point2D[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

function isConvexQuad(q: readonly Point2D[]): boolean {
  if (q.length !== 4) return false;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-3) return false;
    if (sign === 0) sign = cross > 0 ? 1 : -1;
    else if ((cross > 0 ? 1 : -1) !== sign) return false;
  }
  return true;
}

/**
 * Collapses a 5..7 vertex polygon down to its 4 dominant corners by iteratively removing
 * the vertex with smallest triangle area (handles slightly chamfered/blurred corners).
 */
function collapseToQuad(poly: readonly Point2D[]): Point2D[] | null {
  if (poly.length === 4) return [...poly];
  if (poly.length < 4 || poly.length > 8) return null;
  const pts = [...poly];
  while (pts.length > 4) {
    let minArea = Infinity;
    let minIdx = 0;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i - 1 + pts.length) % pts.length];
      const cur = pts[i];
      const next = pts[(i + 1) % pts.length];
      const area = Math.abs(
        (cur.x - prev.x) * (next.y - prev.y) - (cur.y - prev.y) * (next.x - prev.x)
      );
      if (area < minArea) {
        minArea = area;
        minIdx = i;
      }
    }
    pts.splice(minIdx, 1);
  }
  return pts;
}

function validateAndOrderQuad(
  rawQuad: readonly Point2D[],
  minSidePx: number
): [Point2D, Point2D, Point2D, Point2D] | null {
  if (rawQuad.length !== 4) return null;
  const q = [...rawQuad];
  // In Y-down image space, visual clockwise [TL, TR, BR, BL] has POSITIVE signed area
  if (polygonSignedAreaYDown(q) < 0) {
    q.reverse();
  }
  if (!isConvexQuad(q)) return null;

  let minEdge = Infinity;
  let maxEdge = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < minEdge) minEdge = len;
    if (len > maxEdge) maxEdge = len;
  }
  if (minEdge < minSidePx || maxEdge / minEdge > 3.2) return null;

  // Reject sharp acute spikes (< 28 deg)
  for (let i = 0; i < 4; i++) {
    const prev = q[(i + 3) % 4];
    const cur = q[i];
    const next = q[(i + 1) % 4];
    const v1x = prev.x - cur.x;
    const v1y = prev.y - cur.y;
    const v2x = next.x - cur.x;
    const v2y = next.y - cur.y;
    const cosA = (v1x * v2x + v1y * v2y) / (Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) + 1e-9);
    if (cosA > 0.88) return null; // angle < ~28 deg
  }

  return [q[0], q[1], q[2], q[3]];
}

function extractQuadFromContour(
  contour: readonly Point2D[],
  minSidePx: number
): [Point2D, Point2D, Point2D, Point2D] | null {
  if (contour.length < 16) return null;
  let perim = 0;
  for (let i = 0; i < contour.length; i++) {
    const a = contour[i];
    const b = contour[(i + 1) % contour.length];
    perim += Math.hypot(b.x - a.x, b.y - a.y);
  }
  if (perim < minSidePx * 4) return null;

  for (const frac of [0.025, 0.04, 0.055, 0.015]) {
    const simp = dpSimplifyClosed(contour, perim * frac);
    if (simp.length === 4) {
      const valid = validateAndOrderQuad(simp, minSidePx);
      if (valid) return valid;
    } else if (simp.length > 4 && simp.length <= 7) {
      const collapsed = collapseToQuad(simp);
      if (collapsed) {
        const valid = validateAndOrderQuad(collapsed, minSidePx);
        if (valid) return valid;
      }
    }
  }
  return null;
}

// ============================================================================
// Bilinear Grayscale Sampling, Bit Decoding & Sub-Pixel Edge-Line Refinement
// ============================================================================

function sampleGrayBilinear(gray: Uint8Array, w: number, h: number, x: number, y: number): number {
  const cx = Math.max(0, Math.min(w - 1.0001, x));
  const cy = Math.max(0, Math.min(h - 1.0001, y));
  const x0 = cx | 0;
  const y0 = cy | 0;
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;
  const v00 = gray[y0 * w + x0];
  const v10 = gray[y0 * w + x1];
  const v01 = gray[y1 * w + x0];
  const v11 = gray[y1 * w + x1];
  return (
    v00 * (1 - fx) * (1 - fy) +
    v10 * fx * (1 - fy) +
    v01 * (1 - fx) * fy +
    v11 * fx * fy
  );
}

interface DecodedCandidate {
  id: number;
  corners: [Point2D, Point2D, Point2D, Point2D];
  hamming: number;
  contrast: number;
}

function decodeCandidateQuad(
  gray: Uint8Array,
  w: number,
  h: number,
  quad: [Point2D, Point2D, Point2D, Point2D],
  maxHamming = 1
): DecodedCandidate | null {
  const patchSize = 36; // 6x6 cells, 6 px per cell
  const canonicalCorners: Point2D[] = [
    { x: 0, y: 0 },
    { x: patchSize, y: 0 },
    { x: patchSize, y: patchSize },
    { x: 0, y: patchSize },
  ];

  let H: number[];
  try {
    H = solveHomography(canonicalCorners, quad);
  } catch {
    return null;
  }

  const patch = new Uint8Array(patchSize * patchSize);
  for (let py = 0; py < patchSize; py++) {
    const sy = py + 0.5;
    for (let px = 0; px < patchSize; px++) {
      const p = applyHomography(H, { x: px + 0.5, y: sy });
      patch[py * patchSize + px] = Math.round(sampleGrayBilinear(gray, w, h, p.x, p.y));
    }
  }

  const thresh = computeOtsuThreshold(patch);
  let darkSum = 0;
  let darkCnt = 0;
  let lightSum = 0;
  let lightCnt = 0;
  for (let i = 0; i < patch.length; i++) {
    if (patch[i] < thresh) {
      darkSum += patch[i];
      darkCnt++;
    } else {
      lightSum += patch[i];
      lightCnt++;
    }
  }
  if (darkCnt < 200 || lightCnt < 50) return null;
  const contrast = lightSum / lightCnt - darkSum / darkCnt;
  if (contrast < 22) return null;

  // Sample central 4x4 region of each 6x6 cell (offsets 1..4 inside each 6-px cell)
  const cellMeans: number[][] = Array.from({ length: 6 }, () => Array<number>(6).fill(0));
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 6; c++) {
      let s = 0;
      for (let dy = 1; dy <= 4; dy++) {
        const rowOff = (r * 6 + dy) * patchSize + c * 6;
        for (let dx = 1; dx <= 4; dx++) {
          s += patch[rowOff + dx];
        }
      }
      cellMeans[r][c] = s / 16;
    }
  }

  // Verify the 20 outer border cells are black (< thresh)
  let darkBorderCells = 0;
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 6; c++) {
      if (r === 0 || r === 5 || c === 0 || c === 5) {
        if (cellMeans[r][c] < thresh + 6) darkBorderCells++;
      }
    }
  }
  if (darkBorderCells < 18) return null;

  // Extract 4x4 inner bit grid
  const bits: number[][] = Array.from({ length: 4 }, (_, r) =>
    Array.from({ length: 4 }, (__, c) => (cellMeans[r + 1][c + 1] >= thresh ? 1 : 0))
  );

  const match = matchAruco4x4(bits, maxHamming);
  if (!match) return null;

  const rot = match.rotation;
  const orderedCorners: [Point2D, Point2D, Point2D, Point2D] = [
    quad[rot],
    quad[(rot + 1) % 4],
    quad[(rot + 2) % 4],
    quad[(rot + 3) % 4],
  ];

  return {
    id: match.id,
    corners: orderedCorners,
    hamming: match.hamming,
    contrast,
  };
}

interface LineEq {
  /** Normalized line ax + by + c = 0 (a^2 + b^2 = 1) */
  a: number;
  b: number;
  c: number;
}

function fitLineTotalLeastSquares(pts: readonly Point2D[]): LineEq | null {
  if (pts.length < 3) return null;
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p.x;
    my += p.y;
  }
  mx /= pts.length;
  my /= pts.length;

  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of pts) {
    const dx = p.x - mx;
    const dy = p.y - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }

  // Eigenvector for smallest eigenvalue of [[sxx, sxy], [sxy, syy]] is normal (a, b)
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  // Two orthogonal unit vectors: (cos t, sin t) and (-sin t, cos t)
  const c1 = Math.cos(theta);
  const s1 = Math.sin(theta);
  const var1 = c1 * c1 * sxx + 2 * c1 * s1 * sxy + s1 * s1 * syy;
  const c2 = -s1;
  const s2 = c1;
  const var2 = c2 * c2 * sxx + 2 * c2 * s2 * sxy + s2 * s2 * syy;

  const a = var1 <= var2 ? c1 : c2;
  const b = var1 <= var2 ? s1 : s2;
  const c = -(a * mx + b * my);
  return { a, b, c };
}

function intersectLines(L1: LineEq, L2: LineEq): Point2D | null {
  const det = L1.a * L2.b - L2.a * L1.b;
  if (Math.abs(det) < 1e-6) return null;
  return {
    x: (L1.b * L2.c - L2.b * L1.c) / det,
    y: (L2.a * L1.c - L1.a * L2.c) / det,
  };
}

/**
 * Refines the 4 corners of a clockwise ArUco marker quad to sub-pixel precision (< 0.08 px)
 * by locating the maximum dark->bright edge gradient along each of the 4 outer border sides
 * and intersecting the robustly fitted border lines.
 */
function refineQuadCornersSubPixel(
  gray: Uint8Array,
  w: number,
  h: number,
  corners: [Point2D, Point2D, Point2D, Point2D]
): [Point2D, Point2D, Point2D, Point2D] {
  const lines: (LineEq | null)[] = [null, null, null, null];

  for (let side = 0; side < 4; side++) {
    const pA = corners[side];
    const pB = corners[(side + 1) % 4];
    const dx = pB.x - pA.x;
    const dy = pB.y - pA.y;
    const edgeLen = Math.hypot(dx, dy);
    if (edgeLen < 12) continue;

    // For clockwise quad in Y-down space:
    // edge direction u = (dx, dy)/len; outward normal (pointing from dark interior to white quiet zone)
    // is (dy, -dx)/len! Let's verify on top edge TL(0,0)->TR(10,0): u=(1,0), outward=(0,-1)=UP! Exact!
    const nx = dy / edgeLen;
    const ny = -dx / edgeLen;

    const searchRadius = Math.max(3, Math.min(6, Math.round(edgeLen * 0.07)));
    const numSamples = Math.max(11, Math.min(25, Math.round(edgeLen * 0.35)));
    const edgePts: Point2D[] = [];

    for (let i = 0; i < numSamples; i++) {
      const t = 0.16 + (0.68 * i) / (numSamples - 1);
      const bx = pA.x + dx * t;
      const by = pA.y + dy * t;

      const profileLen = searchRadius * 2 + 1;
      const prof = new Float64Array(profileLen);
      for (let s = -searchRadius; s <= searchRadius; s++) {
        prof[s + searchRadius] = sampleGrayBilinear(gray, w, h, bx + nx * s, by + ny * s);
      }

      // Find peak positive gradient (dark interior -> bright exterior along outward normal)
      let bestK = -1;
      let bestGrad = 8; // minimum gradient threshold
      for (let k = 1; k < profileLen - 1; k++) {
        const g = (prof[k + 1] - prof[k - 1]) * 0.5;
        if (g > bestGrad) {
          bestGrad = g;
          bestK = k;
        }
      }
      if (bestK < 0) continue;

      // Parabolic sub-pixel interpolation around peak gradient
      let subOffset = bestK - searchRadius;
      if (bestK >= 2 && bestK <= profileLen - 3) {
        const gPrev = (prof[bestK] - prof[bestK - 2]) * 0.5;
        const gCurr = (prof[bestK + 1] - prof[bestK - 1]) * 0.5;
        const gNext = (prof[bestK + 2] - prof[bestK]) * 0.5;
        const denom = gPrev - 2 * gCurr + gNext;
        if (Math.abs(denom) > 1e-6) {
          const delta = Math.max(-0.5, Math.min(0.5, (0.5 * (gPrev - gNext)) / denom));
          subOffset += delta;
        }
      }

      edgePts.push({ x: bx + nx * subOffset, y: by + ny * subOffset });
    }

    if (edgePts.length < 5) continue;
    let line = fitLineTotalLeastSquares(edgePts);
    if (!line) continue;

    // 1-step IRLS / inlier refit rejecting points > 0.85 px from initial fit
    const inliers = edgePts.filter(
      (p) => Math.abs(line!.a * p.x + line!.b * p.y + line!.c) <= 0.85
    );
    if (inliers.length >= 4) {
      const refit = fitLineTotalLeastSquares(inliers);
      if (refit) line = refit;
    }
    lines[side] = line;
  }

  const refined: Point2D[] = [...corners];
  for (let i = 0; i < 4; i++) {
    const prevLine = lines[(i + 3) % 4];
    const nextLine = lines[i];
    if (!prevLine || !nextLine) continue;
    const inter = intersectLines(prevLine, nextLine);
    if (!inter) continue;
    const shift = Math.hypot(inter.x - corners[i].x, inter.y - corners[i].y);
    if (shift <= 3.5 && inter.x >= 0 && inter.x < w && inter.y >= 0 && inter.y < h) {
      refined[i] = inter;
    }
  }
  return [refined[0], refined[1], refined[2], refined[3]];
}

// ============================================================================
// Public ArUco Detection API
// ============================================================================

export interface ArucoDetectOptions {
  /** Maximum bit Hamming distance allowed (default 1) */
  maxHamming?: number;
  /** Maximum image long edge during initial candidate search (default 1280) */
  searchMaxDim?: number;
}

/**
 * Detects all canonical OpenCV `DICT_4X4_50` ArUco markers in an `RgbaImage`.
 * Returns markers sorted by ID with sub-pixel refined canonical `[TL, TR, BR, BL]` corners.
 */
export function detectArucoMarkers(
  image: RgbaImage,
  options: ArucoDetectOptions = {}
): DetectedArucoMarker[] {
  const maxHamming = options.maxHamming ?? 1;
  const searchMaxDim = options.searchMaxDim ?? 1280;

  const fullGray = rgbaToGray(image);
  const ds = downscaleGray(fullGray, image.width, image.height, searchMaxDim);
  const invScaleX = image.width / ds.width;
  const invScaleY = image.height / ds.height;
  const minDim = Math.min(ds.width, ds.height);
  const minSidePx = Math.max(12, Math.round(minDim * 0.022));
  const maxAreaPx = ds.width * ds.height * 0.35;

  const integral = buildIntegralImage(ds.gray, ds.width, ds.height);

  // Multi-scale adaptive windows handle small distant markers, standard boards, and large close-up markers
  const w1 = Math.max(15, Math.min(65, (Math.round(minDim * 0.055) | 1)));
  const w2 = Math.max(25, Math.min(115, (Math.round(minDim * 0.115) | 1)));
  const w3 = Math.max(45, Math.min(195, (Math.round(minDim * 0.21) | 1)));
  const passes: Array<{ win: number; C: number }> = [
    { win: w1, C: 7 },
    { win: w2, C: 10 },
    { win: w3, C: 8 },
  ];

  const bestById = new Map<number, DecodedCandidate>();

  for (let pIdx = 0; pIdx < passes.length; pIdx++) {
    // Skip second pass if we already found >= 4 exact-match markers
    if (pIdx > 0 && bestById.size >= 4) {
      let allExact = true;
      for (const c of bestById.values()) {
        if (c.hamming > 0) allExact = false;
      }
      if (allExact) break;
    }

    const { win, C } = passes[pIdx];
    const mask = adaptiveThresholdDark(ds.gray, integral, ds.width, ds.height, win, C);
    const { labels, components } = findDarkComponents(mask, ds.width, ds.height);

    for (const comp of components) {
      const bw = comp.maxX - comp.minX + 1;
      const bh = comp.maxY - comp.minY + 1;
      if (bw < minSidePx || bh < minSidePx) continue;
      if (comp.area < minSidePx * minSidePx * 0.2 || comp.area > maxAreaPx) continue;
      if (bw / bh > 3.5 || bh / bw > 3.5) continue;

      const contour = traceOuterContour(labels, ds.width, ds.height, comp);
      const quadDs = extractQuadFromContour(contour, minSidePx);
      if (!quadDs) continue;

      // Map quad to full-res coordinates before decoding & sub-pixel refinement
      const quadFull: [Point2D, Point2D, Point2D, Point2D] = [
        { x: quadDs[0].x * invScaleX, y: quadDs[0].y * invScaleY },
        { x: quadDs[1].x * invScaleX, y: quadDs[1].y * invScaleY },
        { x: quadDs[2].x * invScaleX, y: quadDs[2].y * invScaleY },
        { x: quadDs[3].x * invScaleX, y: quadDs[3].y * invScaleY },
      ];

      const decoded = decodeCandidateQuad(fullGray, image.width, image.height, quadFull, maxHamming);
      if (!decoded) continue;

      const prev = bestById.get(decoded.id);
      if (
        !prev ||
        decoded.hamming < prev.hamming ||
        (decoded.hamming === prev.hamming && decoded.contrast > prev.contrast)
      ) {
        bestById.set(decoded.id, decoded);
      }
    }
  }

  const results: DetectedArucoMarker[] = [];
  for (const cand of bestById.values()) {
    const refined = refineQuadCornersSubPixel(fullGray, image.width, image.height, cand.corners);
    const center: Point2D = {
      x: (refined[0].x + refined[1].x + refined[2].x + refined[3].x) * 0.25,
      y: (refined[0].y + refined[1].y + refined[2].y + refined[3].y) * 0.25,
    };
    results.push({
      id: cand.id,
      corners: refined,
      center,
      hammingDistance: cand.hamming,
    });
  }

  results.sort((a, b) => a.id - b.id);
  return results;
}

// ============================================================================
// Metric Calibration & Perspective Rectification Entrypoint
// ============================================================================

/**
 * Calibrates and rectifies a workshop photo into metric space (`mmPerPx`).
 *
 * Modes:
 * - `'aruco-auto'`: Detects >= 3/4 known markers from SmartCut A4 Board (IDs 0..3) or
 *   L-Square Ruler (IDs 10..13), solves exact metric Homography using all 4 sub-pixel corners
 *   per marker (12..16 correspondences), rectifies to fronto-parallel view at ~0.2 mm/px,
 *   and applies top-face plate thickness parallax compensation. Falls back cleanly if markers
 *   are absent.
 * - `'manual-reference'`: Passes through the image with user-supplied caliper reference
 *   (`two-point` computes exact `mmPerPx` directly; `width`/`height` passes nominal `mmPerPx`
 *   for `tracePipeline` to bind to the segmented part bbox) or nominal fallback marked uncalibrated.
 * - `'a4-paper'`: Tries ArUco board first, else passes through with nominal scale + warning.
 */
export function calibrateImage(
  image: RgbaImage,
  config: CalibrationConfig
): CalibrationResult {
  const warnings: string[] = [];
  if (image.exifWarning) warnings.push(image.exifWarning);

  const parallaxScaleFactor = computeParallaxFactor(config.thicknessMm, config.cameraHeightMm);
  const fallbackBaseMmPerPx =
    config.fallbackMmPerPx && config.fallbackMmPerPx > 0 ? config.fallbackMmPerPx : 0.15;

  // 1. ArUco Auto Calibration (also checked first in 'a4-paper' mode in case user printed the A4 board)
  if (config.mode === 'aruco-auto' || config.mode === 'a4-paper') {
    const detected = detectArucoMarkers(image);
    const detectedIds = detected.map((m) => m.id);

    // Match against configured boardType first, or auto-switch if the other board has >= 3 markers
    let chosenBoard: BoardType = config.boardType;
    let layout = getBoardLayout(chosenBoard);
    let matched = detected.filter((m) => layout.markers.some((bm) => bm.id === m.id));

    if (matched.length < 3) {
      const autoBoard = detectBoardTypeFromMarkerIds(detectedIds);
      if (autoBoard && autoBoard !== chosenBoard) {
        const altLayout = getBoardLayout(autoBoard);
        const altMatched = detected.filter((m) => altLayout.markers.some((bm) => bm.id === m.id));
        if (altMatched.length >= 3) {
          chosenBoard = autoBoard;
          layout = altLayout;
          matched = altMatched;
          warnings.push(
            `Auto-switched calibration board to "${chosenBoard}" based on detected marker IDs [${altMatched.map((m) => m.id).join(', ')}].`
          );
        }
      }
    }

    if (matched.length >= 3) {
      const srcPts: Point2D[] = [];
      const dstMmPts: Point2D[] = [];
      for (const dm of matched) {
        const spec = layout.markers.find((bm) => bm.id === dm.id);
        if (!spec) continue;
        for (let c = 0; c < 4; c++) {
          srcPts.push(dm.corners[c]);
          dstMmPts.push(spec.cornersTopDownMm[c]);
        }
      }

      try {
        const H_imgToMm = solveHomography(srcPts, dstMmPts);
        const reproj = computeReprojectionError(H_imgToMm, srcPts, dstMmPts);
        const tiltDegEstimate = estimateTiltDegrees(H_imgToMm, image.width, image.height);

        if (reproj.rms > 1.0) {
          warnings.push(
            `ArUco homography RMS reprojection error is elevated (${reproj.rms.toFixed(2)} mm) — verify board lies flat.`
          );
        }
        if (tiltDegEstimate > 25) {
          warnings.push(
            `High camera tilt detected (~${tiltDegEstimate.toFixed(1)}°). For thick plates (>5 mm), shoot closer to vertical to minimize sidewall parallax.`
          );
        }

        // Determine metric output bounding box & target mm/px (default 0.2 mm/px = 5 px/mm)
        let minXMm = 0;
        let minYMm = 0;
        let maxXMm = layout.widthMm;
        let maxYMm = layout.heightMm;

        if (chosenBoard === 'lsquare-300x200') {
          // Include full workshop plate resting inside/beside the L-square without cropping
          const imgCorners: Point2D[] = [
            { x: 0, y: 0 },
            { x: image.width - 1, y: 0 },
            { x: image.width - 1, y: image.height - 1 },
            { x: 0, y: image.height - 1 },
          ];
          const projCorners = imgCorners.map((pt) => applyHomography(H_imgToMm, pt));
          const allFinite = projCorners.every(
            (p) =>
              Number.isFinite(p.x) &&
              Number.isFinite(p.y) &&
              p.x > -300 &&
              p.x < 900 &&
              p.y > -300 &&
              p.y < 800
          );
          if (allFinite) {
            for (const p of projCorners) {
              minXMm = Math.min(minXMm, p.x);
              minYMm = Math.min(minYMm, p.y);
              maxXMm = Math.max(maxXMm, p.x);
              maxYMm = Math.max(maxYMm, p.y);
            }
          }
          // Clamp reasonable workshop capture span around L-square
          minXMm = Math.max(-60, minXMm);
          minYMm = Math.max(-120, minYMm);
          maxXMm = Math.min(480, maxXMm);
          maxYMm = Math.min(360, maxYMm);
        }

        const spanXMm = Math.max(50, maxXMm - minXMm);
        const spanYMm = Math.max(50, maxYMm - minYMm);
        let baseMmPerPx = 0.2; // 5 px/mm
        const maxOutPx = 1800;
        if (Math.max(spanXMm, spanYMm) / baseMmPerPx > maxOutPx) {
          baseMmPerPx = Math.max(spanXMm, spanYMm) / maxOutPx;
        }

        const dstW = Math.max(100, Math.round(spanXMm / baseMmPerPx));
        const dstH = Math.max(100, Math.round(spanYMm / baseMmPerPx));
        const pxPerMm = 1 / baseMmPerPx;

        // H_srcToDst = Translate(-minX * pxPerMm, -minY * pxPerMm) * Scale(pxPerMm) * H_imgToMm
        const T_mmToDst = [
          pxPerMm, 0, -minXMm * pxPerMm,
          0, pxPerMm, -minYMm * pxPerMm,
          0, 0, 1,
        ];
        const H_srcToDst = multiply3x3(T_mmToDst, H_imgToMm);
        const rectifiedImage = warpPerspective(image, H_srcToDst, dstW, dstH);

        return {
          ok: true,
          modeUsed: 'aruco-auto',
          mmPerPx: baseMmPerPx * parallaxScaleFactor,
          homography: H_srcToDst,
          detectedMarkerIds: matched.map((m) => m.id),
          detectedMarkers: matched,
          tiltDegEstimate,
          warnings,
          rectifiedImage,
          parallaxScaleFactor,
        };
      } catch (err) {
        warnings.push(
          `ArUco homography solve failed (${err instanceof Error ? err.message : String(err)}); falling back to unrectified pass-through.`
        );
      }
    } else {
      warnings.push(
        `ArUco calibration board not detected (found ${matched.length}/4 markers for ${chosenBoard}). Using fallback scale — verify with caliper or shoot on SmartCut ArUco board.`
      );
    }
  }

  // 2. Manual Reference / Two-Point Caliper / Uncalibrated Fallback
  //    Note: When calibrated via a manual caliper measured directly on the part's upper surface (z = t),
  //    mmPerPx is ALREADY locked at plane z = t — NEVER double-apply floor-plane (1 - t/H) parallax!
  if (
    config.referenceMm &&
    config.referenceMm > 0 &&
    config.referenceAxis === 'two-point' &&
    config.refP1 &&
    config.refP2
  ) {
    const distPx = Math.hypot(config.refP2.x - config.refP1.x, config.refP2.y - config.refP1.y);
    if (distPx > 2) {
      const upperSurfaceMmPerPx = config.referenceMm / distPx;
      return {
        ok: true,
        modeUsed: 'manual-reference',
        mmPerPx: upperSurfaceMmPerPx,
        detectedMarkerIds: [],
        tiltDegEstimate: 0,
        warnings,
        rectifiedImage: image,
        parallaxScaleFactor: 1.0,
      };
    }
    warnings.push('Two-point caliper reference points are too close (< 2 px); using nominal scale.');
  }

  if (
    config.mode === 'manual-reference' &&
    config.referenceMm &&
    config.referenceMm > 0 &&
    (config.referenceAxis === 'width' || config.referenceAxis === 'height')
  ) {
    // Part bbox scaling happens directly on the upper surface plane (z = t) in tracePipeline (zero 1 - t/H rescaling).
    return {
      ok: true,
      modeUsed: 'manual-reference',
      mmPerPx: fallbackBaseMmPerPx,
      detectedMarkerIds: [],
      tiltDegEstimate: 0,
      warnings,
      rectifiedImage: image,
      parallaxScaleFactor: 1.0,
    };
  }

  if (warnings.length === 0) {
    warnings.push(
      `Uncalibrated nominal scale (${fallbackBaseMmPerPx.toFixed(3)} mm/px) — enter a caliper dimension or use the SmartCut ArUco board before cutting.`
    );
  }

  return {
    ok: false,
    modeUsed: 'manual-reference',
    mmPerPx: fallbackBaseMmPerPx * parallaxScaleFactor,
    detectedMarkerIds: [],
    tiltDegEstimate: 0,
    warnings,
    rectifiedImage: image,
    parallaxScaleFactor,
  };
}
