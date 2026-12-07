/**
 * Stage 2 (v2): Glare-Safe Coarse ROI & Dual Hole/Slot Seed Extractor.
 *
 * Responsibilities:
 * - Fast CIELAB + multi-scale texture background/foreground modeling.
 * - Border-touching foreign object rejection (002.jpg BL, 003.jpg top, 005.jpg TR/BR).
 * - Specular weld-glare & paint-chip preservation (bridges glossy metallic highlights on 005.jpg
 *   weld joint & top corner while strictly separating 005.jpg's painted top face from its 3D inner
 *   side-wall and floor rust stains!).
 * - Moat-severing cast-shadow removal on dark steel and rusty plates (001, 002, 003, 004).
 * - Dual Pass A (bright through-holes + bore shadow recovery) & Pass B (dark-cavity bolt holes & slots)
 *   seed extraction, preserving cross-decoder robustness across Node `jpeg-js` & Chromium `libjpeg-turbo`.
 */

import type {
  CalibrationResult,
  Point2D,
  RgbaImage,
  TraceParams,
} from '../types';

export interface CoarseContourPx {
  points: Point2D[];
  isOuter: boolean;
  source: 'outer' | 'bright-hole' | 'dark-cavity';
  areaPx: number;
  bboxPx: { minX: number; minY: number; maxX: number; maxY: number };
}

export interface CoarseRoiStats {
  isTexturedBg: boolean;
  isStronglyPainted: boolean;
  bgLab: [number, number, number];
  partLab: [number, number, number];
  bgTexMed: number;
  partMedTex: number;
  shadowRatio: number;
  outerSolidity: number;
  isLikely3D: boolean;
  workScale: number;
}

export interface CoarseRoiResult {
  outerContour: CoarseContourPx | null;
  holeContours: CoarseContourPx[];
  warnings: string[];
  stats: CoarseRoiStats;
  debugMasks: {
    foreground: Uint8Array;
    holes: Uint8Array;
    width: number;
    height: number;
  };
}

// Precompute sRGB -> linear LUT once (shared by subpixelEdges.ts too)
export const SRGB_TO_LINEAR_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const v = i / 255;
  SRGB_TO_LINEAR_LUT[i] = v > 0.04045 ? Math.pow((v + 0.055) / 1.055, 2.4) : v / 12.92;
}

export function rgbToLabPixel(r: number, g: number, b: number): [number, number, number] {
  const R = SRGB_TO_LINEAR_LUT[r];
  const G = SRGB_TO_LINEAR_LUT[g];
  const Bl = SRGB_TO_LINEAR_LUT[b];

  const X = (R * 0.4124564 + G * 0.3575761 + Bl * 0.1804375) / 0.95047;
  const Y = R * 0.2126729 + G * 0.7151522 + Bl * 0.072175;
  const Z = (R * 0.0193339 + G * 0.119192 + Bl * 0.9503041) / 1.08883;

  const fx = X > 0.008856 ? Math.cbrt(X) : 7.787 * X + 16 / 116;
  const fy = Y > 0.008856 ? Math.cbrt(Y) : 7.787 * Y + 16 / 116;
  const fz = Z > 0.008856 ? Math.cbrt(Z) : 7.787 * Z + 16 / 116;

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function downsampleImage(img: RgbaImage, scale: number): { width: number; height: number; data: Uint8ClampedArray } {
  if (scale <= 1) {
    return { width: img.width, height: img.height, data: img.data };
  }
  const nw = Math.floor(img.width / scale);
  const nh = Math.floor(img.height / scale);
  const out = new Uint8ClampedArray(nw * nh * 4);
  const src = img.data;
  const sw = img.width;
  const invArea = 1 / (scale * scale);

  for (let y = 0; y < nh; y++) {
    const sy0 = y * scale;
    for (let x = 0; x < nw; x++) {
      const sx0 = x * scale;
      let r = 0;
      let g = 0;
      let b = 0;
      for (let dy = 0; dy < scale; dy++) {
        let rowIdx = ((sy0 + dy) * sw + sx0) * 4;
        for (let dx = 0; dx < scale; dx++) {
          r += src[rowIdx];
          g += src[rowIdx + 1];
          b += src[rowIdx + 2];
          rowIdx += 4;
        }
      }
      const o = (y * nw + x) * 4;
      out[o] = Math.round(r * invArea);
      out[o + 1] = Math.round(g * invArea);
      out[o + 2] = Math.round(b * invArea);
      out[o + 3] = 255;
    }
  }
  return { width: nw, height: nh, data: out };
}

function computeLabPlanes(
  data: Uint8ClampedArray,
  w: number,
  h: number
): { L: Float32Array; A: Float32Array; B: Float32Array } {
  const n = w * h;
  const L = new Float32Array(n);
  const A = new Float32Array(n);
  const B = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const R = SRGB_TO_LINEAR_LUT[data[o]];
    const G = SRGB_TO_LINEAR_LUT[data[o + 1]];
    const Bl = SRGB_TO_LINEAR_LUT[data[o + 2]];

    const X = (R * 0.4124564 + G * 0.3575761 + Bl * 0.1804375) / 0.95047;
    const Y = R * 0.2126729 + G * 0.7151522 + Bl * 0.072175;
    const Z = (R * 0.0193339 + G * 0.119192 + Bl * 0.9503041) / 1.08883;

    const fx = X > 0.008856 ? Math.cbrt(X) : 7.787 * X + 16 / 116;
    const fy = Y > 0.008856 ? Math.cbrt(Y) : 7.787 * Y + 16 / 116;
    const fz = Z > 0.008856 ? Math.cbrt(Z) : 7.787 * Z + 16 / 116;

    L[i] = 116 * fy - 16;
    A[i] = 500 * (fx - fy);
    B[i] = 200 * (fy - fz);
  }
  return { L, A, B };
}

function boxBlurFloat(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const dst = new Float32Array(w * h);
  const r = Math.max(1, radius);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    let count = 0;
    for (let x = 0; x <= Math.min(w - 1, r); x++) {
      sum += src[row + x];
      count++;
    }
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / count;
      const addX = x + r + 1;
      if (addX < w) {
        sum += src[row + addX];
        count++;
      }
      const remX = x - r;
      if (remX >= 0) {
        sum -= src[row + remX];
        count--;
      }
    }
  }

  for (let x = 0; x < w; x++) {
    let sum = 0;
    let count = 0;
    for (let y = 0; y <= Math.min(h - 1, r); y++) {
      sum += tmp[y * w + x];
      count++;
    }
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = sum / count;
      const addY = y + r + 1;
      if (addY < h) {
        sum += tmp[addY * w + x];
        count++;
      }
      const remY = y - r;
      if (remY >= 0) {
        sum -= tmp[remY * w + x];
        count--;
      }
    }
  }
  return dst;
}

function computeLocalTexture(L: Float32Array, w: number, h: number, radius: number): Float32Array {
  const n = w * h;
  const L2 = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    L2[i] = L[i] * L[i];
  }
  const meanL = boxBlurFloat(L, w, h, radius);
  const meanL2 = boxBlurFloat(L2, w, h, radius);
  const tex = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = meanL2[i] - meanL[i] * meanL[i];
    tex[i] = v > 0 ? Math.sqrt(v) : 0;
  }
  return boxBlurFloat(tex, w, h, 2);
}

function percentile(arr: number[], q: number): number {
  if (arr.length === 0) return 0;
  const sorted = arr.slice().sort((a, b) => a - b);
  const idx = clamp(Math.floor(sorted.length * q), 0, sorted.length - 1);
  return sorted[idx];
}

function medianAndMad(arr: number[], minSigma: number): { median: number; sigma: number } {
  if (arr.length === 0) return { median: 0, sigma: minSigma };
  const sorted = arr.slice().sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length / 2)];
  const devs = new Array<number>(sorted.length);
  for (let i = 0; i < sorted.length; i++) {
    devs[i] = Math.abs(sorted[i] - med);
  }
  devs.sort((a, b) => a - b);
  const mad = devs[Math.floor(devs.length / 2)];
  return { median: med, sigma: Math.max(minSigma, mad * 1.4826) };
}

function morphDilate(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  if (radius <= 0) return new Uint8Array(mask);
  const tmp = new Uint8Array(w * h);
  const dst = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let cnt = 0;
    for (let x = 0; x <= Math.min(w - 1, radius); x++) cnt += mask[row + x] ? 1 : 0;
    for (let x = 0; x < w; x++) {
      tmp[row + x] = cnt > 0 ? 1 : 0;
      const addX = x + radius + 1;
      if (addX < w) cnt += mask[row + addX] ? 1 : 0;
      const remX = x - radius;
      if (remX >= 0) cnt -= mask[row + remX] ? 1 : 0;
    }
  }
  for (let x = 0; x < w; x++) {
    let cnt = 0;
    for (let y = 0; y <= Math.min(h - 1, radius); y++) cnt += tmp[y * w + x] ? 1 : 0;
    for (let y = 0; y < h; y++) {
      dst[y * w + x] = cnt > 0 ? 1 : 0;
      const addY = y + radius + 1;
      if (addY < h) cnt += tmp[addY * w + x] ? 1 : 0;
      const remY = y - radius;
      if (remY >= 0) cnt -= tmp[remY * w + x] ? 1 : 0;
    }
  }
  return dst;
}

function morphErode(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  if (radius <= 0) return new Uint8Array(mask);
  const tmp = new Uint8Array(w * h);
  const dst = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let cnt = 0;
    let win = 0;
    for (let x = 0; x <= Math.min(w - 1, radius); x++) {
      cnt += mask[row + x] ? 1 : 0;
      win++;
    }
    for (let x = 0; x < w; x++) {
      const fullWindow = x >= radius && x + radius < w;
      tmp[row + x] = fullWindow && cnt === win ? 1 : 0;
      const addX = x + radius + 1;
      if (addX < w) {
        cnt += mask[row + addX] ? 1 : 0;
        win++;
      }
      const remX = x - radius;
      if (remX >= 0) {
        cnt -= mask[row + remX] ? 1 : 0;
        win--;
      }
    }
  }
  for (let x = 0; x < w; x++) {
    let cnt = 0;
    let win = 0;
    for (let y = 0; y <= Math.min(h - 1, radius); y++) {
      cnt += tmp[y * w + x] ? 1 : 0;
      win++;
    }
    for (let y = 0; y < h; y++) {
      const fullWindow = y >= radius && y + radius < h;
      dst[y * w + x] = fullWindow && cnt === win ? 1 : 0;
      const addY = y + radius + 1;
      if (addY < h) {
        cnt += tmp[addY * w + x] ? 1 : 0;
        win++;
      }
      const remY = y - radius;
      if (remY >= 0) {
        cnt -= tmp[remY * w + x] ? 1 : 0;
        win--;
      }
    }
  }
  return dst;
}

function morphOpen(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  return morphDilate(morphErode(mask, w, h, radius), w, h, radius);
}

function morphClose(mask: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  return morphErode(morphDilate(mask, w, h, radius), w, h, radius);
}

interface ComponentInfo {
  label: number;
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  sumX: number;
  sumY: number;
  touchesBorder: boolean;
}

function labelConnectedComponents(
  mask: Uint8Array,
  w: number,
  h: number
): { labels: Int32Array; components: ComponentInfo[] } {
  const n = w * h;
  const labels = new Int32Array(n);
  const queue = new Int32Array(n);
  const components: ComponentInfo[] = [];
  let nextLabel = 1;

  for (let i = 0; i < n; i++) {
    if (mask[i] === 0 || labels[i] !== 0) continue;
    const lbl = nextLabel++;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    labels[i] = lbl;

    let area = 0;
    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;
    let sumX = 0;
    let sumY = 0;
    let touchesBorder = false;

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % w;
      const y = (idx - x) / w;
      area++;
      sumX += x;
      sumY += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (x <= 1 || y <= 1 || x >= w - 2 || y >= h - 2) {
        touchesBorder = true;
      }

      if (x > 0 && mask[idx - 1] && labels[idx - 1] === 0) {
        labels[idx - 1] = lbl;
        queue[tail++] = idx - 1;
      }
      if (x + 1 < w && mask[idx + 1] && labels[idx + 1] === 0) {
        labels[idx + 1] = lbl;
        queue[tail++] = idx + 1;
      }
      if (y > 0 && mask[idx - w] && labels[idx - w] === 0) {
        labels[idx - w] = lbl;
        queue[tail++] = idx - w;
      }
      if (y + 1 < h && mask[idx + w] && labels[idx + w] === 0) {
        labels[idx + w] = lbl;
        queue[tail++] = idx + w;
      }
    }

    components.push({ label: lbl, area, minX, minY, maxX, maxY, sumX, sumY, touchesBorder });
  }

  return { labels, components };
}

function floodFillExterior(mask: Uint8Array, w: number, h: number): Uint8Array {
  const n = w * h;
  const exterior = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;

  const seed = (idx: number) => {
    if (mask[idx] === 0 && exterior[idx] === 0) {
      exterior[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + (w - 1));
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0 && mask[idx - 1] === 0 && exterior[idx - 1] === 0) {
      exterior[idx - 1] = 1;
      queue[tail++] = idx - 1;
    }
    if (x + 1 < w && mask[idx + 1] === 0 && exterior[idx + 1] === 0) {
      exterior[idx + 1] = 1;
      queue[tail++] = idx + 1;
    }
    if (y > 0 && mask[idx - w] === 0 && exterior[idx - w] === 0) {
      exterior[idx - w] = 1;
      queue[tail++] = idx - w;
    }
    if (y + 1 < h && mask[idx + w] === 0 && exterior[idx + w] === 0) {
      exterior[idx + w] = 1;
      queue[tail++] = idx + w;
    }
  }
  return exterior;
}

function computeMaskConvexHullArea(
  mask: Uint8Array,
  w: number,
  h: number,
  bbox: { minX: number; minY: number; maxX: number; maxY: number }
): number {
  const pts: Point2D[] = [];
  for (let y = bbox.minY; y <= bbox.maxY; y++) {
    let firstX = -1;
    let lastX = -1;
    const row = y * w;
    for (let x = bbox.minX; x <= bbox.maxX; x++) {
      if (mask[row + x]) {
        if (firstX < 0) firstX = x;
        lastX = x;
      }
    }
    if (firstX >= 0) {
      pts.push({ x: firstX, y });
      if (lastX !== firstX) pts.push({ x: lastX, y });
    }
  }
  if (pts.length < 3) return pts.length;

  pts.sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const cross = (o: Point2D, a: Point2D, b: Point2D) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Point2D[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Point2D[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  const hull = lower.concat(upper);
  let area2 = 0;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    area2 += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area2) * 0.5;
}

/**
 * Exact Marching-Squares contour extractor on binary mask (zero 1-px bias).
 */
export function extractMarchingSquaresContour(
  mask: Uint8Array,
  w: number,
  h: number,
  bbox: { minX: number; minY: number; maxX: number; maxY: number }
): Point2D[] {
  const x0 = Math.max(-1, bbox.minX - 1);
  const y0 = Math.max(-1, bbox.minY - 1);
  const x1 = Math.min(w - 1, bbox.maxX);
  const y1 = Math.min(h - 1, bbox.maxY);

  const at = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= w || y >= h) return 0;
    return mask[y * w + x] ? 1 : 0;
  };

  const stride = (w + 4) * 2;
  const edgeNext = new Map<number, number>();
  const keyOf = (gx: number, gy: number) => gy * stride + gx;
  const addSeg = (gx1: number, gy1: number, gx2: number, gy2: number) => {
    edgeNext.set(keyOf(gx1, gy1), keyOf(gx2, gy2));
  };

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const tl = at(x, y);
      const tr = at(x + 1, y);
      const br = at(x + 1, y + 1);
      const bl = at(x, y + 1);
      const code = (tl << 3) | (tr << 2) | (br << 1) | bl;
      if (code === 0 || code === 15) continue;

      const tx = 2 * x + 2;
      const ty = 2 * y + 1;
      const rx = 2 * x + 3;
      const ry = 2 * y + 2;
      const bx = 2 * x + 2;
      const by = 2 * y + 3;
      const lx = 2 * x + 1;
      const ly = 2 * y + 2;

      switch (code) {
        case 1: addSeg(bx, by, lx, ly); break;
        case 2: addSeg(rx, ry, bx, by); break;
        case 3: addSeg(rx, ry, lx, ly); break;
        case 4: addSeg(tx, ty, rx, ry); break;
        case 5: addSeg(tx, ty, rx, ry); addSeg(bx, by, lx, ly); break;
        case 6: addSeg(tx, ty, bx, by); break;
        case 7: addSeg(tx, ty, lx, ly); break;
        case 8: addSeg(lx, ly, tx, ty); break;
        case 9: addSeg(bx, by, tx, ty); break;
        case 10: addSeg(lx, ly, tx, ty); addSeg(rx, ry, bx, by); break;
        case 11: addSeg(rx, ry, tx, ty); break;
        case 12: addSeg(lx, ly, rx, ry); break;
        case 13: addSeg(bx, by, rx, ry); break;
        case 14: addSeg(lx, ly, bx, by); break;
      }
    }
  }

  const visited = new Set<number>();
  let bestLoop: Point2D[] = [];

  for (const startKey of edgeNext.keys()) {
    if (visited.has(startKey)) continue;
    const loop: Point2D[] = [];
    let cur: number | undefined = startKey;
    while (cur !== undefined && !visited.has(cur)) {
      visited.add(cur);
      const gx = cur % stride;
      const gy = (cur - gx) / stride;
      loop.push({ x: gx * 0.5, y: gy * 0.5 });
      cur = edgeNext.get(cur);
    }
    if (loop.length > bestLoop.length) bestLoop = loop;
  }

  if (bestLoop.length >= 8) {
    const smoothed: Point2D[] = new Array(bestLoop.length);
    const n = bestLoop.length;
    for (let i = 0; i < n; i++) {
      const prev = bestLoop[(i - 1 + n) % n];
      const curr = bestLoop[i];
      const next = bestLoop[(i + 1) % n];
      smoothed[i] = {
        x: 0.2 * prev.x + 0.6 * curr.x + 0.2 * next.x,
        y: 0.2 * prev.y + 0.6 * curr.y + 0.2 * next.y,
      };
    }
    return smoothed;
  }
  return bestLoop;
}

function applyH(H: number[], p: Point2D): Point2D | null {
  const denom = H[6] * p.x + H[7] * p.y + H[8];
  if (Math.abs(denom) < 1e-9) return null;
  return {
    x: (H[0] * p.x + H[1] * p.y + H[2]) / denom,
    y: (H[3] * p.x + H[4] * p.y + H[5]) / denom,
  };
}

function buildMarkerExclusionMask(
  w: number,
  h: number,
  workScale: number,
  mmPerPx: number,
  calibration?: CalibrationResult
): Uint8Array {
  const excl = new Uint8Array(w * h);
  if (!calibration || calibration.modeUsed !== 'aruco-auto') return excl;

  const padWork = Math.max(4, Math.round(5 / (mmPerPx * workScale)));
  const markQuad = (pts: Point2D[]) => {
    let minX = w, minY = h, maxX = 0, maxY = 0;
    for (const p of pts) {
      const wx = p.x / workScale;
      const wy = p.y / workScale;
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wy < minY) minY = wy;
      if (wy > maxY) maxY = wy;
    }
    const x0 = clamp(Math.floor(minX) - padWork, 0, w - 1);
    const y0 = clamp(Math.floor(minY) - padWork, 0, h - 1);
    const x1 = clamp(Math.ceil(maxX) + padWork, 0, w - 1);
    const y1 = clamp(Math.ceil(maxY) + padWork, 0, h - 1);
    for (let y = y0; y <= y1; y++) {
      const row = y * w;
      for (let x = x0; x <= x1; x++) excl[row + x] = 1;
    }
  };

  if (calibration.detectedMarkers && calibration.detectedMarkers.length > 0 && calibration.homography) {
    for (const m of calibration.detectedMarkers) {
      const proj: Point2D[] = [];
      for (const c of m.corners) {
        const p = applyH(calibration.homography, c);
        if (p) proj.push(p);
      }
      if (proj.length === 4) markQuad(proj);
    }
  } else if (calibration.detectedMarkerIds.length > 0) {
    const cornerPx = Math.round(52 / (mmPerPx * workScale));
    const fillRect = (x0: number, y0: number, x1: number, y1: number) => {
      const cx0 = clamp(x0, 0, w - 1);
      const cy0 = clamp(y0, 0, h - 1);
      const cx1 = clamp(x1, 0, w - 1);
      const cy1 = clamp(y1, 0, h - 1);
      for (let y = cy0; y <= cy1; y++) {
        const row = y * w;
        for (let x = cx0; x <= cx1; x++) excl[row + x] = 1;
      }
    };
    fillRect(0, 0, cornerPx, cornerPx);
    fillRect(w - cornerPx, 0, w - 1, cornerPx);
    fillRect(0, h - cornerPx, cornerPx, h - 1);
    fillRect(w - cornerPx, h - cornerPx, w - 1, h - 1);
  }

  return excl;
}

function computeLocalMetalLuminance(
  L: Float32Array,
  validMetal: Uint8Array,
  w: number,
  h: number,
  radius: number,
  fallbackL: number
): Float32Array {
  const n = w * h;
  const val = new Float32Array(n);
  const wt = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (validMetal[i]) {
      val[i] = L[i];
      wt[i] = 1;
    }
  }
  const sumVal = boxBlurFloat(val, w, h, radius);
  const sumWt = boxBlurFloat(wt, w, h, radius);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = sumWt[i] > 0.05 ? sumVal[i] / sumWt[i] : fallbackL;
  }
  return out;
}

function getMaskBboxAndArea(mask: Uint8Array, w: number, h: number): {
  area: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
} {
  let area = 0;
  let minX = w, minY = h, maxX = 0, maxY = 0;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (mask[row + x]) {
        area++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { area, bbox: { minX, minY, maxX, maxY } };
}

/**
 * Bridge specular weld glare & chipped metallic highlights inside a strongly painted part
 * (e.g., 005.jpg glossy weld joint & chipped corners) WITHOUT absorbing open concrete or 3D side-walls!
 * A pixel is bridged only if painted metal exists on BOTH opposing sides (vertical or horizontal)
 * within `maxGap` pixels (so open U-bracket recesses & external side-walls are NEVER absorbed!).
 */
function bridgeSpecularWeldGlare(
  paintMask: Uint8Array,
  L: Float32Array,
  w: number,
  h: number,
  bbox: { minX: number; minY: number; maxX: number; maxY: number },
  maxGapH: number,
  maxGapV: number
): Uint8Array {
  const out = new Uint8Array(paintMask);
  const x0 = Math.max(1, bbox.minX);
  const x1 = Math.min(w - 2, bbox.maxX);
  const y0 = Math.max(1, bbox.minY);
  const y1 = Math.min(h - 2, bbox.maxY);

  // Pass 1: Horizontal bridging (heals bright scratches/glare flanked left & right by paint)
  for (let y = y0; y <= y1; y++) {
    const row = y * w;
    let lastPaintX = -1;
    for (let x = x0; x <= x1; x++) {
      if (paintMask[row + x]) {
        if (lastPaintX >= 0 && x - lastPaintX > 1 && x - lastPaintX <= maxGapH) {
          for (let gx = lastPaintX + 1; gx < x; gx++) {
            out[row + gx] = 1;
          }
        }
        lastPaintX = x;
      }
    }
  }

  // Pass 2: Vertical bridging (bridges horizontal specular weld beads like 005.jpg neck flanked above & below by paint!)
  // Safe on U/Y brackets because open U-recess below crotch has NO painted metal underneath it!
  const vBridgedRows = new Uint8Array(h);
  for (let x = x0; x <= x1; x++) {
    let lastPaintY = -1;
    for (let y = y0; y <= y1; y++) {
      if (out[y * w + x]) {
        if (lastPaintY >= 0 && y - lastPaintY > 1 && y - lastPaintY <= maxGapV) {
          // Verify gap is metallic weld glare (not pure pitch-black recess shadow)
          let brightCount = 0;
          const gapLen = y - lastPaintY - 1;
          for (let gy = lastPaintY + 1; gy < y; gy++) {
            if (L[gy * w + x] > 14) {
              brightCount++;
            }
          }
          if (brightCount >= Math.max(1, Math.floor(gapLen * 0.35))) {
            for (let gy = lastPaintY + 1; gy < y; gy++) {
              out[gy * w + x] = 1;
              vBridgedRows[gy] = 1;
            }
          }
        }
        lastPaintY = y;
      }
    }
  }

  // Pass 3: Horizontal weld-seal on rows that had vertical weld bridging
  // ONLY seals bright metallic glare pockets (mean L > 22) — NEVER bridges dark inner V-crotch shadow (L < 12)!
  const weldSealGapH = Math.max(maxGapH, Math.round(maxGapV * 1.35));
  for (let y = y0; y <= y1; y++) {
    if (!vBridgedRows[y]) continue;
    const row = y * w;
    let lastPaintX = -1;
    for (let x = x0; x <= x1; x++) {
      if (out[row + x]) {
        if (lastPaintX >= 0 && x - lastPaintX > 1 && x - lastPaintX <= weldSealGapH) {
          let sumL = 0;
          const cnt = x - lastPaintX - 1;
          for (let gx = lastPaintX + 1; gx < x; gx++) sumL += L[row + gx];
          if (sumL / cnt > 22) {
            for (let gx = lastPaintX + 1; gx < x; gx++) {
              out[row + gx] = 1;
            }
          }
        }
        lastPaintX = x;
      }
    }
  }

  return out;
}

/**
 * Extract glare-safe coarse ROI, outer silhouette contour, and validated Pass A + Pass B hole/slot seeds.
 */
export function extractCoarseRoi(
  image: RgbaImage,
  params: TraceParams,
  mmPerPx: number,
  calibration?: CalibrationResult
): CoarseRoiResult {
  const warnings: string[] = [];
  const maxDim = Math.max(image.width, image.height);
  const workScale = maxDim > 1600 ? Math.max(2, Math.ceil(maxDim / 1280)) : 1;
  const work = downsampleImage(image, workScale);
  const w = work.width;
  const h = work.height;
  const n = w * h;

  const { L, A, B } = computeLabPlanes(work.data, w, h);
  const tex = computeLocalTexture(L, w, h, 4);
  const markerExcl = buildMarkerExclusionMask(w, h, workScale, mmPerPx, calibration);

  // 1. Robust background model from image perimeter ring
  const ringL: number[] = [];
  const ringA: number[] = [];
  const ringB: number[] = [];
  const ringTex: number[] = [];

  const borderX = Math.max(8, Math.round(w * 0.14));
  const borderY = Math.max(8, Math.round(h * 0.14));
  const step = Math.max(1, Math.floor(Math.min(w, h) / 220));

  for (let y = 2; y < h - 2; y += step) {
    for (let x = 2; x < w - 2; x += step) {
      if (x >= borderX && x < w - borderX && y >= borderY && y < h - borderY) continue;
      const idx = y * w + x;
      if (markerExcl[idx]) continue;
      ringL.push(L[idx]);
      ringA.push(A[idx]);
      ringB.push(B[idx]);
      ringTex.push(tex[idx]);
    }
  }

  const L70 = percentile(ringL, 0.7);
  const cleanL: number[] = [];
  const cleanA: number[] = [];
  const cleanB: number[] = [];
  const cleanTex: number[] = [];

  for (let i = 0; i < ringL.length; i++) {
    if (ringL[i] >= L70 - 25 && Math.abs(ringA[i]) < 12 && Math.abs(ringB[i]) < 18) {
      cleanL.push(ringL[i]);
      cleanA.push(ringA[i]);
      cleanB.push(ringB[i]);
      cleanTex.push(ringTex[i]);
    }
  }
  const useL = cleanL.length >= 30 ? cleanL : ringL;
  const useA = cleanA.length >= 30 ? cleanA : ringA;
  const useB = cleanB.length >= 30 ? cleanB : ringB;
  const useTex = cleanTex.length >= 30 ? cleanTex : ringTex;

  const { median: bgL } = medianAndMad(useL, 3.5);
  const { median: bgA } = medianAndMad(useA, 1.6);
  const { median: bgB } = medianAndMad(useB, 1.8);
  const bgTexMed = percentile(useTex, 0.5);
  const isTexturedBg = bgTexMed > 4.0;

  // 2. Stage 1: Texture-Aware Broad Foreground Detection
  const sens = clamp(params.sensitivity, 0, 1);
  const broadRaw = new Uint8Array(n);

  if (!isTexturedBg) {
    const dEThresh = 22 - (sens - 0.5) * 16;
    for (let i = 0; i < n; i++) {
      if (markerExcl[i]) continue;
      const dL = L[i] - bgL;
      const dA = (A[i] - bgA) * 1.5;
      const dB = (B[i] - bgB) * 1.5;
      if (Math.sqrt(dL * dL + dA * dA + dB * dB) > dEThresh) {
        broadRaw[i] = 1;
      }
    }
  } else {
    const strongDarkDrop = bgL * 0.48 - (sens - 0.5) * 8;
    const smoothDrop = 14 - (sens - 0.5) * 7;
    const smoothTexCut = bgTexMed * (0.58 + (sens - 0.5) * 0.12);
    const maxMetalTex = bgTexMed * 0.88;

    for (let i = 0; i < n; i++) {
      if (markerExcl[i]) continue;
      const li = L[i];
      const ti = tex[i];
      const dL = bgL - li;
      const dA = A[i] - bgA;
      const dB = B[i] - bgB;

      if (li < 12 || (dL > strongDarkDrop && ti < bgTexMed * 0.96)) {
        broadRaw[i] = 1;
        continue;
      }
      if (dL > smoothDrop && ti < smoothTexCut) {
        broadRaw[i] = 1;
        continue;
      }
      if (
        ((dA > 3.5 || (dA > 1.6 && dB > 6.5)) && li < bgL - 4 && ti < maxMetalTex) ||
        ((dA > 4.5 || (dA > 2.0 && dB > 8.5)) && li < bgL - 8 && ti < bgTexMed * 1.35) ||
        (dA > 3.8 && dB > 7.5 && li < bgL + 4 && ti < maxMetalTex)
      ) {
        broadRaw[i] = 1;
        continue;
      }
      if (dB < -4.0 && dL > 11 && ti < bgTexMed * 0.80) {
        broadRaw[i] = 1;
      }
    }
  }

  // Seal ONLY tiny BRIGHT interior specular glare cavities BEFORE morphOpen so morphOpen's inward
  // erosion can NEVER snap a thin metallic rim next to a shiny top-face reflection (e.g., 004.jpg TR
  // specular spot under Edge libjpeg-turbo!), while NEVER sealing dark cast-shadow moat pockets
  // (meanL ~ 4..18) or warm exterior concrete pockets (requireCoolSteel = true in Stage 1)!
  const sealBrightInteriorGlare = (
    mask: Uint8Array,
    maxHoleArea: number,
    requireCoolSteel = false
  ): Uint8Array => {
    const ext = floodFillExterior(mask, w, h);
    const holesOnly = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (mask[i] === 0 && ext[i] === 0) holesOnly[i] = 1;
    }
    const { labels: hLabels, components: hComps } = labelConnectedComponents(holesOnly, w, h);
    if (hComps.length === 0) return mask;
    const sumLByLbl = new Float64Array(hComps.length + 1);
    const sumBByLbl = new Float64Array(hComps.length + 1);
    for (let i = 0; i < n; i++) {
      const lbl = hLabels[i];
      if (lbl > 0) {
        sumLByLbl[lbl] += L[i];
        sumBByLbl[lbl] += B[i];
      }
    }
    const minGlareL = bgL - 22;
    const fillLabels = new Uint8Array(hComps.length + 1);
    let anyFill = false;
    for (const c of hComps) {
      const area = Math.max(1, c.area);
      const meanL = sumLByLbl[c.label] / area;
      const meanB = sumBByLbl[c.label] / area;
      if (
        c.area <= maxHoleArea &&
        meanL > minGlareL &&
        (!requireCoolSteel || meanB < bgB - 2.0)
      ) {
        fillLabels[c.label] = 1;
        anyFill = true;
      }
    }
    if (!anyFill) return mask;
    const out = new Uint8Array(mask);
    for (let i = 0; i < n; i++) {
      const lbl = hLabels[i];
      if (lbl > 0 && fillLabels[lbl]) out[i] = 1;
    }
    return out;
  };

  const broadClean = isTexturedBg
    ? morphOpen(morphClose(broadRaw, w, h, 2), w, h, 2)
    : broadRaw;

  const { labels: broadLabels, components: broadComps } = labelConnectedComponents(broadClean, w, h);
  const minPartArea = Math.max(120, Math.round(n * 0.004));

  // Strictly reject border-touching foreign objects (002 BL, 003 top, 005 TR/BR)
  const interiorCandidates = broadComps.filter((c) => !c.touchesBorder && c.area >= minPartArea);
  const pool =
    interiorCandidates.length > 0
      ? interiorCandidates
      : broadComps.filter((c) => c.area >= minPartArea);

  if (pool.length === 0) {
    warnings.push('No metallic part detected above segmentation threshold. Try increasing Sensitivity.');
    return {
      outerContour: null,
      holeContours: [],
      warnings,
      stats: {
        isTexturedBg,
        isStronglyPainted: false,
        bgLab: [bgL, bgA, bgB],
        partLab: [bgL, bgA, bgB],
        bgTexMed,
        partMedTex: bgTexMed,
        shadowRatio: 0,
        outerSolidity: 0,
        isLikely3D: false,
        workScale,
      },
      debugMasks: {
        foreground: new Uint8Array(n),
        holes: new Uint8Array(n),
        width: w,
        height: h,
      },
    };
  }

  const cxImg = w * 0.5;
  const cyImg = h * 0.5;
  const diagImg = Math.hypot(w, h);
  let mainComp = pool[0];
  let bestScore = -1;
  for (const c of pool) {
    const cx = c.sumX / c.area;
    const cy = c.sumY / c.area;
    const centerDist = Math.hypot(cx - cxImg, cy - cyImg) / diagImg;
    const score = c.area * (1.2 - 0.5 * centerDist);
    if (score > bestScore) {
      bestScore = score;
      mainComp = c;
    }
  }

  const broadMain: Uint8Array = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (broadLabels[i] === mainComp.label) broadMain[i] = 1;
  }

  // 3. Stage 2: Self-Supervised Top-Face Modeling, Glare Preservation & Moat-Severing Shadow Removal
  const bboxW = mainComp.maxX - mainComp.minX + 1;
  const bboxH = mainComp.maxY - mainComp.minY + 1;

  const thinCoreMask = morphErode(broadMain, w, h, 2);
  const thinAbsDA: number[] = [];
  for (let y = mainComp.minY; y <= mainComp.maxY; y += 2) {
    const row = y * w;
    for (let x = mainComp.minX; x <= mainComp.maxX; x += 2) {
      const idx = row + x;
      if (thinCoreMask[idx]) thinAbsDA.push(Math.abs(A[idx] - bgA));
    }
  }
  const partChromaA75 = percentile(thinAbsDA, 0.75);
  const isStronglyPainted = isTexturedBg && partChromaA75 > 8.0;

  const erodeR = isStronglyPainted ? 2 : clamp(Math.round(Math.min(bboxW, bboxH) * 0.05), 3, 14);
  let coreMask: Uint8Array = isStronglyPainted ? thinCoreMask : morphErode(broadMain, w, h, erodeR);
  let coreCount = 0;
  for (let i = 0; i < n; i++) coreCount += coreMask[i];
  if (coreCount < 150) {
    coreMask = thinCoreMask;
    coreCount = 0;
    for (let i = 0; i < n; i++) coreCount += coreMask[i];
  }
  if (coreCount < 50) coreMask = broadMain;

  const coreLAll: number[] = [];
  const coreAAll: number[] = [];
  const coreBAll: number[] = [];
  const coreTexAll: number[] = [];
  let pitchDarkCoreCount = 0;

  for (let y = mainComp.minY; y <= mainComp.maxY; y += 2) {
    const row = y * w;
    for (let x = mainComp.minX; x <= mainComp.maxX; x += 2) {
      const idx = row + x;
      if (!coreMask[idx]) continue;
      const li = L[idx];
      if (li < 7.0) pitchDarkCoreCount++;
      coreLAll.push(li);
      coreAAll.push(A[idx]);
      coreBAll.push(B[idx]);
      coreTexAll.push(tex[idx]);
    }
  }

  const isMostlyPitchBlack = pitchDarkCoreCount > coreLAll.length * 0.7;

  const topL: number[] = [];
  const topA: number[] = [];
  const topB: number[] = [];
  const topTex: number[] = [];
  for (let i = 0; i < coreLAll.length; i++) {
    if (!isMostlyPitchBlack && coreLAll[i] < 7.5) continue;
    if (isStronglyPainted && Math.abs(coreAAll[i] - bgA) < 8.5) continue;
    topL.push(coreLAll[i]);
    topA.push(coreAAll[i]);
    topB.push(coreBAll[i]);
    topTex.push(coreTexAll[i]);
  }
  const useTopL = topL.length >= 25 ? topL : coreLAll;
  const useTopA = topA.length >= 25 ? topA : coreAAll;
  const useTopB = topB.length >= 25 ? topB : coreBAll;
  const useTopTex = topTex.length >= 25 ? topTex : coreTexAll;

  const partMedL = percentile(useTopL, 0.5);
  const partP15L = percentile(useTopL, 0.15);
  const partMedA = percentile(useTopA, 0.5);
  const partMedB = percentile(useTopB, 0.5);
  const partMedTex = percentile(useTopTex, 0.5);

  const sr = clamp(params.shadowReject, 0, 1);
  let partMask: Uint8Array = new Uint8Array(broadMain);
  let rejectedShadowArea = 0;

  if (sr > 0.05 && isTexturedBg) {
    if (isStronglyPainted) {
      // v2 Glare-Safe + 3D Side-Wall-Rejecting Painted Top-Face Extraction (e.g., 005.jpg):
      // - Top face has high chroma (a* = +14..+29, median ~21) and darker lightness (L* = 25..54).
      // - 3D inner side-wall on left leg has low chroma (a* = +4..+7) -> cleanly rejected by aCut (~10.0)!
      // - Floor rust stain has high lightness (L* = 65..80) -> cleanly rejected by maxPaintL (~56)!
      // - Glossy white weld seam & chipped paint highlights sit BETWEEN painted faces -> bridged solid
      //   by `bridgeSpecularWeldGlare` with ZERO neck pinch!
      const absPartA = Math.abs(partMedA - bgA);
      const aCut = Math.max(10.0, absPartA * (0.46 + sr * 0.08));
      const maxPaintL = Math.min(bgL - 15, partMedL + 18);
      const paintCore = new Uint8Array(n);

      for (let i = 0; i < n; i++) {
        if (!broadMain[i]) continue;
        const absDA = Math.abs(A[i] - bgA);
        const hueClose = Math.abs(B[i] - partMedB) < 11.5;
        if (absDA >= aCut && L[i] > 14 && L[i] < maxPaintL && hueClose) {
          paintCore[i] = 1;
        } else {
          rejectedShadowArea++;
        }
      }

      // Bridge glossy specular weld seam (vertical up to ~125 full-res px across stem->shoulder)
      // & bright paint scratches (horizontal up to ~28 full-res px) WITHOUT merging external 3D side-wall or floor rust!
      const weldBridgeMaxGapH = Math.max(8, Math.round(28 / workScale));
      const weldBridgeMaxGapV = Math.max(36, Math.round(125 / workScale));
      const bridged = bridgeSpecularWeldGlare(
        paintCore,
        L,
        w,
        h,
        mainComp,
        weldBridgeMaxGapH,
        weldBridgeMaxGapV
      );
      // Light close(4) heals micro-scratches on edges, open(3) removes tiny external spurs!
      const cleaned = morphOpen(morphClose(bridged, w, h, 4), w, h, 3);
      const { labels: pLabels, components: pComps } = labelConnectedComponents(cleaned, w, h);
      if (pComps.length > 0) {
        pComps.sort((a, b) => b.area - a.area);
        const keep = pComps[0].label;
        partMask = new Uint8Array(n);
        for (let i = 0; i < n; i++) {
          if (pLabels[i] === keep) partMask[i] = 1;
        }
      }
    } else if (partMedL > 27) {
      // Medium-brightness metal / rusty plate (002.jpg washer, 004.jpg rusty plate): moat-severing cut
      const shadowMoatCut = Math.min(
        partP15L - (7 - sr * 5),
        partMedL * (0.45 + sr * 0.23)
      );
      const stripped = new Uint8Array(n);
      let keptArea = 0;

      for (let i = 0; i < n; i++) {
        if (!broadMain[i]) continue;
        const li = L[i];
        const dA = A[i] - bgA;
        const dB = B[i] - bgB;
        // Real orange/brown rust or paint sits on the lit top face (L* > 14); pitch-black cast shadow
        // pixels (L* <= 14) with JPEG chroma noise must NEVER bridge across the shadow moat!
        const isRustOrPaint = li > 14.0 && (dA > 3.2 || (dA > 1.5 && dB > 6.5));
        const isDarkMoat = li < shadowMoatCut && !isRustOrPaint && dB < 5.5;

        if (isDarkMoat) {
          rejectedShadowArea++;
        } else {
          stripped[i] = 1;
          keptArea++;
        }
      }

      if (keptArea > mainComp.area * 0.25) {
        // Seal ONLY tiny bright interior specular glare cavities (< 1.5% of part area, meanL > bgL - 22)
        // before morphOpen so thin corner rims (like 004.jpg TR under Edge libjpeg-turbo) never punch open,
        // while dark cast-shadow moat pockets remain severed!
        const strippedSealed = sealBrightInteriorGlare(
          stripped,
          Math.max(80, Math.round(mainComp.area * 0.015))
        );
        const cleaned = morphOpen(strippedSealed, w, h, 2);
        const { labels: pLabels, components: pComps } = labelConnectedComponents(cleaned, w, h);
        if (pComps.length > 0) {
          pComps.sort((a, b) => b.area - a.area);
          const keep = pComps[0].label;
          partMask = new Uint8Array(n);
          for (let i = 0; i < n; i++) {
            if (pLabels[i] === keep) partMask[i] = 1;
          }
        }
      } else {
        rejectedShadowArea = 0;
      }
    } else {
      // Dark charcoal steel plate (001.jpg, 003.jpg): geodesic cast-shadow peeling
      const troughCut = Math.max(3.5, partMedL * (0.28 + sr * 0.20));
      const penumbraB = Math.max(0.6, partMedB + (3.2 - sr * 1.1));
      const coolSteel = partMedB < -0.5;
      const roughCementCut = Math.max(partMedTex * 1.9, bgTexMed * 0.72);
      const isShadow = new Uint8Array(n);

      for (let i = 0; i < n; i++) {
        if (!broadMain[i]) continue;
        const li = L[i];
        const ai = A[i];
        const bi = B[i];
        const isTrough = li < troughCut && ai < bgA + 2.5;
        const isWarmPenumbra = coolSteel && bi > penumbraB && ai < bgA + 2.5 && li < bgL - 8;
        const isRoughEdgeCement = tex[i] > roughCementCut && li > partMedL + 8 && bi > partMedB + 2.0;
        if (isTrough || isWarmPenumbra || isRoughEdgeCement) {
          isShadow[i] = 1;
        }
      }

      const exteriorBroad = floodFillExterior(broadMain, w, h);
      const peeled = new Uint8Array(n);
      const queue = new Int32Array(n);
      let head = 0;
      let tail = 0;

      for (let y = mainComp.minY; y <= mainComp.maxY; y++) {
        const row = y * w;
        for (let x = mainComp.minX; x <= mainComp.maxX; x++) {
          const idx = row + x;
          if (!isShadow[idx]) continue;
          if (
            (x > 0 && exteriorBroad[idx - 1]) ||
            (x + 1 < w && exteriorBroad[idx + 1]) ||
            (y > 0 && exteriorBroad[idx - w]) ||
            (y + 1 < h && exteriorBroad[idx + w])
          ) {
            peeled[idx] = 1;
            queue[tail++] = idx;
          }
        }
      }

      while (head < tail) {
        const idx = queue[head++];
        const x = idx % w;
        const y = (idx - x) / w;
        if (x > 0 && isShadow[idx - 1] && !peeled[idx - 1]) { peeled[idx - 1] = 1; queue[tail++] = idx - 1; }
        if (x + 1 < w && isShadow[idx + 1] && !peeled[idx + 1]) { peeled[idx + 1] = 1; queue[tail++] = idx + 1; }
        if (y > 0 && isShadow[idx - w] && !peeled[idx - w]) { peeled[idx - w] = 1; queue[tail++] = idx - w; }
        if (y + 1 < h && isShadow[idx + w] && !peeled[idx + w]) { peeled[idx + w] = 1; queue[tail++] = idx + w; }
      }

      const stripped = new Uint8Array(n);
      let strippedArea = 0;
      for (let i = 0; i < n; i++) {
        if (broadMain[i] && !peeled[i]) {
          stripped[i] = 1;
          strippedArea++;
        } else if (peeled[i]) {
          rejectedShadowArea++;
        }
      }

      if (strippedArea > mainComp.area * 0.25) {
        const cleaned = morphOpen(stripped, w, h, 2);
        const { labels: pLabels, components: pComps } = labelConnectedComponents(cleaned, w, h);
        if (pComps.length > 0) {
          pComps.sort((a, b) => b.area - a.area);
          const keep = pComps[0].label;
          partMask = new Uint8Array(n);
          for (let i = 0; i < n; i++) {
            if (pLabels[i] === keep) partMask[i] = 1;
          }
        }
      } else {
        rejectedShadowArea = 0;
      }
    }
  }

  // Build filled outer silhouette `outerSolid`
  const exteriorPart = floodFillExterior(partMask, w, h);
  let outerSolid: Uint8Array = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    outerSolid[i] = exteriorPart[i] ? 0 : 1;
  }

  if (isTexturedBg) {
    const openR = isStronglyPainted ? 3 : partMedL <= 27 ? 8 : 5;
    const closeR = isStronglyPainted ? 4 : partMedL <= 27 ? 6 : 9;
    outerSolid = morphClose(morphOpen(outerSolid, w, h, openR), w, h, closeR);
    const { labels: sLabels, components: sComps } = labelConnectedComponents(outerSolid, w, h);
    if (sComps.length > 0) {
      sComps.sort((a, b) => b.area - a.area);
      const keep = sComps[0].label;
      outerSolid = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        if (sLabels[i] === keep) outerSolid[i] = 1;
      }
    }
  }

  const { area: outerArea, bbox: outerBbox } = getMaskBboxAndArea(outerSolid, w, h);
  const outerHullArea = computeMaskConvexHullArea(outerSolid, w, h, outerBbox);
  const outerSolidity = outerHullArea > 0 ? outerArea / outerHullArea : 1;
  const shadowRatio = outerArea > 0 ? rejectedShadowArea / outerArea : 0;

  const isLikely3D =
    isTexturedBg &&
    ((outerSolidity < 0.72 && shadowRatio > 0.15) || (outerSolidity < 0.65 && isStronglyPainted));
  if (isLikely3D) {
    warnings.push(
      '3D / tall bent part detected (deep perspective shadow & non-planar recess): extracted contour represents 2D top-view silhouette only — side-wall holes and bend heights are not captured in 2D DXF.'
    );
  }

  // 4. Dual Hole & Slot Seed Extraction (Pass A Bright Through-Holes + Pass B Dark Cavities)
  const workMmPerPx = mmPerPx * workScale;
  const minHoleDiaWorkPx = Math.max(4, params.minHoleDiaMm / workMmPerPx);
  const maxHoleDiaWorkPx = Math.max(minHoleDiaWorkPx + 4, params.maxHoleDiaMm / workMmPerPx);
  const minHoleAreaWorkPx = Math.PI * (minHoleDiaWorkPx * 0.5) * (minHoleDiaWorkPx * 0.5);
  const maxHoleAreaWorkPx = Math.PI * (maxHoleDiaWorkPx * 0.5) * (maxHoleDiaWorkPx * 0.5);

  const holeContours: CoarseContourPx[] = [];
  const holesDebugMask = new Uint8Array(n);
  const passAMask = new Uint8Array(n);

  const outerErodedSafe = morphErode(
    outerSolid,
    w,
    h,
    isTexturedBg ? Math.max(5, Math.round(12 / workScale)) : Math.max(2, Math.round(4 / workScale))
  );

  // --- Pass A: Bright Through-Holes + Full Inner-Wall Shadow Recovery ---
  const brightCoresRaw = new Uint8Array(n);
  if (!isLikely3D) {
    for (let i = 0; i < n; i++) {
      if (!outerErodedSafe[i]) continue;
      if (!isTexturedBg) {
        if (!broadMain[i]) brightCoresRaw[i] = 1;
      } else if (partMedL > 27) {
        if (!broadMain[i] && Math.abs(A[i] - bgA) < 3.5 && B[i] < bgB + 5.5) {
          brightCoresRaw[i] = 1;
        }
      } else {
        const isLitCement = !broadMain[i] && Math.abs(A[i] - bgA) < 3.2;
        const isShadedHoleCement =
          L[i] > partMedL + 12.0 &&
          B[i] > partMedB + 4.5 &&
          Math.abs(A[i] - bgA) < 3.0 &&
          B[i] < bgB + 5.0;
        if (isLitCement || isShadedHoleCement) {
          brightCoresRaw[i] = 1;
        }
      }
    }
  }

  const brightClean = isTexturedBg ? morphOpen(brightCoresRaw, w, h, 2) : brightCoresRaw;
  const { labels: bLabels, components: bComps } = labelConnectedComponents(brightClean, w, h);
  bComps.sort((a, b) => b.area - a.area);

  for (const bc of bComps) {
    const bw = bc.maxX - bc.minX + 1;
    const bh = bc.maxY - bc.minY + 1;
    const minSide = Math.min(bw, bh);
    const maxSide = Math.max(bw, bh);

    const minBrightArea = !isTexturedBg
      ? Math.max(16, minHoleAreaWorkPx * 0.5)
      : partMedL <= 27
        ? Math.max(Math.round(520 / (workScale * workScale)), minHoleAreaWorkPx * 0.9)
        : Math.max(Math.round(1600 / (workScale * workScale)), minHoleAreaWorkPx * 1.5);
    const minBrightSide = !isTexturedBg
      ? Math.max(5, minHoleDiaWorkPx * 0.5)
      : partMedL <= 27
        ? Math.max(Math.round(18 / workScale), 8)
        : Math.max(Math.round(42 / workScale), minHoleDiaWorkPx * 1.0);
    if (bc.area < minBrightArea) continue;
    if (minSide < minBrightSide) continue;
    if (maxSide / Math.max(1, minSide) > 4.2) continue;

    let alreadyCovered = 0;
    const coreA: number[] = [];
    const coreL: number[] = [];
    for (let y = bc.minY; y <= bc.maxY; y++) {
      const row = y * w;
      for (let x = bc.minX; x <= bc.maxX; x++) {
        const idx = row + x;
        if (bLabels[idx] === bc.label) {
          if (passAMask[idx]) alreadyCovered++;
          coreA.push(A[idx]);
          coreL.push(L[idx]);
        }
      }
    }
    if (alreadyCovered > bc.area * 0.15) continue;
    if (isTexturedBg) {
      if (Math.abs(percentile(coreA, 0.5) - bgA) > 2.8) continue;
      const minCoreBrightL = partMedL <= 27 ? partMedL + 11.5 : Math.min(bgL * 0.58, partMedL + 8.0);
      if (percentile(coreL, 0.7) < minCoreBrightL) continue;
    }

    const singleHole = new Uint8Array(n);
    const q = new Int32Array(n);
    let head = 0;
    let tail = 0;

    for (let y = bc.minY; y <= bc.maxY; y++) {
      const row = y * w;
      for (let x = bc.minX; x <= bc.maxX; x++) {
        const idx = row + x;
        if (bLabels[idx] === bc.label) {
          singleHole[idx] = 1;
          q[tail++] = idx;
        }
      }
    }

    if (isTexturedBg) {
      const coreCx = bc.sumX / bc.area;
      const coreCy = bc.sumY / bc.area;
      const maxGrowR = Math.max(bw, bh) * (partMedL <= 27 ? 1.85 : 0.95) + 16;
      const maxGrowR2 = maxGrowR * maxGrowR;
      const innerShadowLCut =
        partMedL > 27
          ? Math.min(partP15L - 4, partMedL * 0.56)
          : Math.max(5.5, partMedL * 0.44);

      const isBoreShadowOrCement = (idx: number, nx: number, ny: number): boolean => {
        if (!outerErodedSafe[idx] || singleHole[idx]) return false;
        const d2 = (nx - coreCx) * (nx - coreCx) + (ny - coreCy) * (ny - coreCy);
        if (d2 > maxGrowR2) return false;
        const li = L[idx];
        if (!partMask[idx]) {
          return Math.abs(A[idx] - bgA) < 4.5 && B[idx] < bgB + 5.5;
        }
        if (partMedL > 27) {
          const isDark = li < innerShadowLCut && A[idx] - bgA < 4.0 && B[idx] - bgB < 5.0;
          const isShadedCement = tex[idx] > Math.max(partMedTex * 1.65, bgTexMed * 0.68) && Math.abs(A[idx] - bgA) < 3.2;
          return isDark || isShadedCement;
        }
        const isWarmCementTransition = B[idx] > partMedB + 2.5 && Math.abs(A[idx] - bgA) < 3.2;
        const isDarkBoreWall = li < innerShadowLCut && B[idx] > partMedB + 0.5 && Math.abs(A[idx] - bgA) < 3.2;
        return isDarkBoreWall || isWarmCementTransition;
      };

      while (head < tail) {
        const idx = q[head++];
        const x = idx % w;
        const y = (idx - x) / w;
        if (x > 0 && isBoreShadowOrCement(idx - 1, x - 1, y)) { singleHole[idx - 1] = 1; q[tail++] = idx - 1; }
        if (x + 1 < w && isBoreShadowOrCement(idx + 1, x + 1, y)) { singleHole[idx + 1] = 1; q[tail++] = idx + 1; }
        if (y > 0 && isBoreShadowOrCement(idx - w, x, y - 1)) { singleHole[idx - w] = 1; q[tail++] = idx - w; }
        if (y + 1 < h && isBoreShadowOrCement(idx + w, x, y + 1)) { singleHole[idx + w] = 1; q[tail++] = idx + w; }
      }
    }

    const boreExt = floodFillExterior(singleHole, w, h);
    const boreFilled = new Uint8Array(n);
    for (let i = 0; i < n; i++) boreFilled[i] = boreExt[i] ? 0 : 1;
    const holeClosed = isTexturedBg
      ? morphOpen(morphClose(boreFilled, w, h, 3), w, h, 2)
      : morphClose(boreFilled, w, h, 1);
    const { area: hArea, bbox: hBbox } = getMaskBboxAndArea(holeClosed, w, h);

    const minFinalPassAArea =
      isTexturedBg && partMedL <= 27
        ? Math.max(minHoleAreaWorkPx * 1.2, Math.round(6500 / (workScale * workScale)))
        : minHoleAreaWorkPx * 0.7;
    if (hArea < minFinalPassAArea || hArea > maxHoleAreaWorkPx * 1.25) continue;

    const ptsWork = extractMarchingSquaresContour(holeClosed, w, h, hBbox);
    if (ptsWork.length < 8) continue;

    for (let y = hBbox.minY; y <= hBbox.maxY; y++) {
      const row = y * w;
      for (let x = hBbox.minX; x <= hBbox.maxX; x++) {
        if (holeClosed[row + x]) {
          passAMask[row + x] = 1;
          holesDebugMask[row + x] = 1;
        }
      }
    }

    holeContours.push({
      points: ptsWork.map((p) => ({ x: p.x * workScale, y: p.y * workScale })),
      isOuter: false,
      source: 'bright-hole',
      areaPx: hArea * workScale * workScale,
      bboxPx: {
        minX: hBbox.minX * workScale,
        minY: hBbox.minY * workScale,
        maxX: (hBbox.maxX + 1) * workScale,
        maxY: (hBbox.maxY + 1) * workScale,
      },
    });
  }

  // --- Pass B: Dark-Cavity Small Holes & Oblong Slots ---
  const boost = clamp(params.darkHoleBoost, 0, 1);
  if (boost > 0.05 && !isLikely3D) {
    const passADilated = morphDilate(passAMask, w, h, Math.max(4, Math.round(10 / workScale)));
    const safeInterior = morphErode(outerSolid, w, h, Math.max(7, Math.round(24 / workScale)));

    const validMetalRef = new Uint8Array(n);
    const refFloorL = Math.max(4.5, partMedL * 0.42);
    for (let i = 0; i < n; i++) {
      if (outerSolid[i] && !passADilated[i] && L[i] >= refFloorL) {
        validMetalRef[i] = 1;
      }
    }
    const localRefR = clamp(Math.round(36 / workScale), 10, 32);
    const localMetalL = computeLocalMetalLuminance(L, validMetalRef, w, h, localRefR, partMedL);

    const darkRatio = 0.30 + boost * 0.32;
    const minDropL = Math.max(4.5, 11.0 - boost * 7.0);
    const maxCavityL = partMedL > 30 ? 29.0 : 7.5;

    const darkCand = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (!safeInterior[i] || passADilated[i]) continue;
      const li = L[i];
      const refL = localMetalL[i];
      const isBrightSurfaceRust = li > 22 && A[i] - bgA > 5.5 && B[i] - bgB > 9.0;
      if (!isBrightSurfaceRust && li < maxCavityL && li < refL * darkRatio && refL - li >= minDropL) {
        darkCand[i] = 1;
      }
    }

    const darkClean = morphOpen(morphClose(darkCand, w, h, 2), w, h, 1);
    const { labels: dLabels, components: dComps } = labelConnectedComponents(darkClean, w, h);

    for (const dc of dComps) {
      const dw = dc.maxX - dc.minX + 1;
      const dh = dc.maxY - dc.minY + 1;
      const minSide = Math.min(dw, dh);
      const maxSide = Math.max(dw, dh);
      const equivDia = 2 * Math.sqrt(dc.area / Math.PI);

      if (equivDia < minHoleDiaWorkPx * 0.85 || equivDia > maxHoleDiaWorkPx) continue;
      if (minSide < Math.max(5, minHoleDiaWorkPx * 0.55)) continue;
      if (maxSide / Math.max(1, minSide) > 6.5) continue;

      const single = new Uint8Array(n);
      let inLSum = 0;
      let inCount = 0;
      for (let y = dc.minY; y <= dc.maxY; y++) {
        const row = y * w;
        for (let x = dc.minX; x <= dc.maxX; x++) {
          const idx = row + x;
          if (dLabels[idx] === dc.label) {
            single[idx] = 1;
            inLSum += L[idx];
            inCount++;
          }
        }
      }

      const dBbox = { minX: dc.minX, minY: dc.minY, maxX: dc.maxX, maxY: dc.maxY };
      const hullArea = computeMaskConvexHullArea(single, w, h, dBbox);
      const solidity = hullArea > 0 ? dc.area / hullArea : 0;
      if (solidity < 0.68) continue;

      const padOuter = 8;
      const padInner = 2;
      const haloSamples: number[] = [];
      const yStart = Math.max(0, dc.minY - padOuter);
      const yEnd = Math.min(h - 1, dc.maxY + padOuter);
      const xStart = Math.max(0, dc.minX - padOuter);
      const xEnd = Math.min(w - 1, dc.maxX + padOuter);
      for (let y = yStart; y <= yEnd; y++) {
        const row = y * w;
        for (let x = xStart; x <= xEnd; x++) {
          const idx = row + x;
          if (single[idx] || !outerSolid[idx] || passADilated[idx]) continue;
          const dx = x < dc.minX ? dc.minX - x : x > dc.maxX ? x - dc.maxX : 0;
          const dy = y < dc.minY ? dc.minY - y : y > dc.maxY ? y - dc.maxY : 0;
          const dist = Math.max(dx, dy);
          if (dist >= padInner && dist <= padOuter) haloSamples.push(L[idx]);
        }
      }
      if (haloSamples.length < 12) continue;
      const haloMedL = percentile(haloSamples, 0.55);
      const inMeanL = inLSum / Math.max(1, inCount);

      if (haloMedL - inMeanL < Math.max(5.5, partMedL * 0.24)) continue;
      if (haloMedL < inMeanL * 1.7) continue;

      let finalMask: Uint8Array = single;
      let fBbox = dBbox;
      let fArea = dc.area;

      if (partMedL > 27) {
        const maxExpandPx = Math.max(4, Math.round(18 / workScale));
        const rimCutL = Math.min(haloMedL - 10.0, haloMedL * 0.74);
        const expanded = new Uint8Array(single);
        const rx0 = Math.max(0, dc.minX - maxExpandPx);
        const rx1 = Math.min(w - 1, dc.maxX + maxExpandPx);
        const ry0 = Math.max(0, dc.minY - maxExpandPx);
        const ry1 = Math.min(h - 1, dc.maxY + maxExpandPx);
        const rw = rx1 - rx0 + 1;
        const rh = ry1 - ry0 + 1;
        const distMap = new Int16Array(rw * rh).fill(-1);
        const qExp = new Int32Array(rw * rh);
        let qh = 0;
        let qt = 0;

        for (let y = dc.minY; y <= dc.maxY; y++) {
          for (let x = dc.minX; x <= dc.maxX; x++) {
            if (single[y * w + x]) {
              distMap[(y - ry0) * rw + (x - rx0)] = 0;
              qExp[qt++] = y * w + x;
            }
          }
        }

        let added = 0;
        const maxAdded = Math.max(Math.round(dc.area * 1.15), 240);
        while (qh < qt) {
          const idx = qExp[qh++];
          const x = idx % w;
          const y = (idx - x) / w;
          const dCur = distMap[(y - ry0) * rw + (x - rx0)];
          if (dCur >= maxExpandPx) continue;

          const nbs = [idx - 1, idx + 1, idx - w, idx + w];
          for (const ni of nbs) {
            const nx = ni % w;
            const ny = (ni - nx) / w;
            if (nx < rx0 || nx > rx1 || ny < ry0 || ny > ry1) continue;
            if (expanded[ni] || !safeInterior[ni] || passADilated[ni]) continue;
            if (L[ni] < rimCutL && L[ni] < localMetalL[ni] * 0.76 && added < maxAdded) {
              expanded[ni] = 1;
              distMap[(ny - ry0) * rw + (nx - rx0)] = dCur + 1;
              added++;
              qExp[qt++] = ni;
            }
          }
        }

        if (added > 0) {
          finalMask = morphClose(expanded, w, h, 2);
          const m = getMaskBboxAndArea(finalMask, w, h);
          fArea = m.area;
          fBbox = m.bbox;
        }
      } else if (maxSide < Math.round(70 / workScale) && maxSide / Math.max(1, minSide) < 2.2) {
        const rimSearchPad = Math.max(3, Math.round(minSide * 0.75));
        const augmented = new Uint8Array(single);
        let added = 0;
        const ry0 = Math.max(0, dc.minY - 2);
        const ry1 = Math.min(h - 1, dc.maxY + rimSearchPad);
        const rx0 = Math.max(0, dc.minX - 2);
        const rx1 = Math.min(w - 1, dc.maxX + 2);
        const specCut = haloMedL + Math.max(2.0, partMedL * 0.14);

        const qRim = new Int32Array((rx1 - rx0 + 1) * (ry1 - ry0 + 1));
        let qh = 0;
        let qt = 0;
        for (let y = dc.minY; y <= dc.maxY; y++) {
          for (let x = dc.minX; x <= dc.maxX; x++) {
            if (single[y * w + x]) qRim[qt++] = y * w + x;
          }
        }
        while (qh < qt) {
          const idx = qRim[qh++];
          const x = idx % w;
          const y = (idx - x) / w;
          const nbs = [idx - 1, idx + 1, idx - w, idx + w];
          for (const ni of nbs) {
            const nx = ni % w;
            const ny = (ni - nx) / w;
            if (nx < rx0 || nx > rx1 || ny < ry0 || ny > ry1) continue;
            if (augmented[ni] || !safeInterior[ni]) continue;
            if (L[ni] > specCut && added < dc.area * 0.65) {
              augmented[ni] = 1;
              added++;
              qRim[qt++] = ni;
            }
          }
        }
        if (added > 0) {
          finalMask = morphClose(augmented, w, h, 2);
          const m = getMaskBboxAndArea(finalMask, w, h);
          fArea = m.area;
          fBbox = m.bbox;
        }
      }

      const ptsWork = extractMarchingSquaresContour(finalMask, w, h, fBbox);
      if (ptsWork.length < 8) continue;

      for (let y = fBbox.minY; y <= fBbox.maxY; y++) {
        const row = y * w;
        for (let x = fBbox.minX; x <= fBbox.maxX; x++) {
          if (finalMask[row + x]) holesDebugMask[row + x] = 1;
        }
      }

      holeContours.push({
        points: ptsWork.map((p) => ({ x: p.x * workScale, y: p.y * workScale })),
        isOuter: false,
        source: 'dark-cavity',
        areaPx: fArea * workScale * workScale,
        bboxPx: {
          minX: fBbox.minX * workScale,
          minY: fBbox.minY * workScale,
          maxX: (fBbox.maxX + 1) * workScale,
          maxY: (fBbox.maxY + 1) * workScale,
        },
      });
    }
  }

  // 5. Extract coarse outer contour
  const outerPtsWork = extractMarchingSquaresContour(outerSolid, w, h, outerBbox);
  const outerContour: CoarseContourPx | null =
    outerPtsWork.length >= 8
      ? {
          points: outerPtsWork.map((p) => ({ x: p.x * workScale, y: p.y * workScale })),
          isOuter: true,
          source: 'outer',
          areaPx: outerArea * workScale * workScale,
          bboxPx: {
            minX: outerBbox.minX * workScale,
            minY: outerBbox.minY * workScale,
            maxX: (outerBbox.maxX + 1) * workScale,
            maxY: (outerBbox.maxY + 1) * workScale,
          },
        }
      : null;

  const fgDebugMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    fgDebugMask[i] = outerSolid[i] && !holesDebugMask[i] ? 1 : 0;
  }

  return {
    outerContour,
    holeContours,
    warnings,
    stats: {
      isTexturedBg,
      isStronglyPainted,
      bgLab: [bgL, bgA, bgB],
      partLab: [partMedL, partMedA, partMedB],
      bgTexMed,
      partMedTex,
      shadowRatio,
      outerSolidity,
      isLikely3D,
      workScale,
    },
    debugMasks: {
      foreground: fgDebugMask,
      holes: holesDebugMask,
      width: w,
      height: h,
    },
  };
}
