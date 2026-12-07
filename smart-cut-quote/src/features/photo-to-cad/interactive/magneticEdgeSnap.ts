/**
 * Local 1D sub-pixel magnetic edge snapping along a grip drag normal.
 *
 * Uses a 3-px transverse-averaged bilinear CIELAB profile + Di Zenzo multi-channel
 * gradient (`hypot(dL, 1.7*dA, 1.4*dB)`) + Gaussian proximity weighting + Devernay
 * 3-tap quadratic sub-pixel peak refinement (< 0.1 ms per mousemove).
 */

import type { Point2D, RgbaImage } from '../core/types';
import { rgbToLabPixel } from '../core/vision/coarseRoi';

export interface MagneticSnapResult {
  snapped: boolean;
  worldPointMm: Point2D;
  normalOffsetMm: number;
  strength: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function sampleLabAtInt(img: RgbaImage, ix: number, iy: number): [number, number, number] {
  const x = clamp(ix, 0, img.width - 1);
  const y = clamp(iy, 0, img.height - 1);
  const idx = (y * img.width + x) * 4;
  return rgbToLabPixel(img.data[idx], img.data[idx + 1], img.data[idx + 2]);
}

/** Smooth bilinear CIELAB sampling in continuous pixel coordinates. */
function sampleBilinearLab(img: RgbaImage, x: number, y: number): [number, number, number] {
  const cx = clamp(x, 0, img.width - 1.0001);
  const cy = clamp(y, 0, img.height - 1.0001);
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(img.width - 1, x0 + 1);
  const y1 = Math.min(img.height - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;

  const c00 = sampleLabAtInt(img, x0, y0);
  const c10 = sampleLabAtInt(img, x1, y0);
  const c01 = sampleLabAtInt(img, x0, y1);
  const c11 = sampleLabAtInt(img, x1, y1);

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  return [
    c00[0] * w00 + c10[0] * w10 + c01[0] * w01 + c11[0] * w11,
    c00[1] * w00 + c10[1] * w10 + c01[1] * w01 + c11[1] * w11,
    c00[2] * w00 + c10[2] * w10 + c01[2] * w01 + c11[2] * w11,
  ];
}

/**
 * Probes a local `±captureRadiusPx` (default `8 px`) 1D scanline around `cursorWorldMm`
 * along `normalWorld` and locks to the strongest sub-pixel Lab color-gradient edge.
 */
export function probeMagneticEdgeSnap(opts: {
  image: RgbaImage | null;
  cursorWorldMm: Point2D;
  normalWorld: Point2D;
  mmPerPx: number;
  captureRadiusPx?: number;
  minStrength?: number;
}): MagneticSnapResult {
  const { image, cursorWorldMm, normalWorld, mmPerPx } = opts;
  const noSnap: MagneticSnapResult = {
    snapped: false,
    worldPointMm: { x: cursorWorldMm.x, y: cursorWorldMm.y },
    normalOffsetMm: 0,
    strength: 0,
  };

  if (!image || image.width < 4 || image.height < 4 || !Number.isFinite(mmPerPx) || mmPerPx <= 1e-6) {
    return noSnap;
  }

  const nLen = Math.hypot(normalWorld.x, normalWorld.y);
  if (nLen < 1e-7) return noSnap;
  const nx = normalWorld.x / nLen;
  const ny = normalWorld.y / nLen;
  const tx = -ny;
  const ty = nx;

  const cxPx = cursorWorldMm.x / mmPerPx;
  const cyPx = cursorWorldMm.y / mmPerPx;
  if (cxPx < 1 || cyPx < 1 || cxPx > image.width - 2 || cyPx > image.height - 2) {
    return noSnap;
  }

  const radius = Math.max(2, Math.min(24, Math.round(opts.captureRadiusPx ?? 8)));
  const minStrength = opts.minStrength ?? 6.0;

  // Sample Lab at 0.5-px steps along [-(radius+1) .. +(radius+1)] with 3-px transverse averaging
  const stepPx = 0.5;
  const halfSteps = Math.round(radius / stepPx);
  const padSteps = 2; // 1.0 px on each side for +/-1 px central difference
  const spanSteps = halfSteps + padSteps;
  const count = spanSteps * 2 + 1;
  const L = new Float64Array(count);
  const A = new Float64Array(count);
  const B = new Float64Array(count);

  for (let i = 0; i < count; i++) {
    const t = (i - spanSteps) * stepPx;
    let sumL = 0;
    let sumA = 0;
    let sumB = 0;
    for (let s = -1; s <= 1; s++) {
      const px = cxPx + nx * t + tx * s;
      const py = cyPx + ny * t + ty * s;
      const lab = sampleBilinearLab(image, px, py);
      sumL += lab[0];
      sumA += lab[1];
      sumB += lab[2];
    }
    L[i] = sumL / 3;
    A[i] = sumA / 3;
    B[i] = sumB / 3;
  }

  // Evaluate 1-px central-difference Di Zenzo gradient across [-radius .. +radius] at 0.5-px spacing
  const gradLen = halfSteps * 2 + 1;
  const rawGrad = new Float64Array(gradLen);
  for (let gi = 0; gi < gradLen; gi++) {
    const si = gi + padSteps;
    // si+2 and si-2 correspond to +/- 1.0 px around t
    const dL = (L[si + 2] - L[si - 2]) * 0.5;
    const dA = (A[si + 2] - A[si - 2]) * 0.5;
    const dB = (B[si + 2] - B[si - 2]) * 0.5;
    rawGrad[gi] = Math.hypot(dL, 1.7 * dA, 1.4 * dB);
  }

  // Select the strongest proximity-weighted TRUE local maximum so Gaussian weighting
  // never pulls the snap position off the true edge peak onto its flank!
  let bestIdx = -1;
  let bestScore = -1;
  for (let gi = 1; gi < gradLen - 1; gi++) {
    const g = rawGrad[gi];
    if (g < minStrength) continue;
    if (g < rawGrad[gi - 1] || g < rawGrad[gi + 1]) continue;
    const tPx = (gi - halfSteps) * stepPx;
    const weight = Math.exp(-0.5 * (tPx / 5.5) * (tPx / 5.5));
    const score = g * weight;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = gi;
    }
  }

  // Fallback to strongest overall sample if a strong edge sits right on the capture boundary
  if (bestIdx < 0) {
    let maxG = 0;
    for (let gi = 0; gi < gradLen; gi++) {
      if (rawGrad[gi] > maxG) maxG = rawGrad[gi];
    }
    return {
      ...noSnap,
      strength: maxG,
    };
  }

  // Devernay 3-tap parabolic sub-pixel peak refinement around the true local maximum
  let subStep = 0;
  if (bestIdx > 0 && bestIdx < gradLen - 1) {
    const gM = rawGrad[bestIdx - 1];
    const g0 = rawGrad[bestIdx];
    const gP = rawGrad[bestIdx + 1];
    const denom = gM - 2 * g0 + gP;
    if (Math.abs(denom) > 1e-7) {
      subStep = clamp((0.5 * (gM - gP)) / denom, -0.5, 0.5);
    }
  }

  const offsetPx = (bestIdx - halfSteps + subStep) * stepPx;
  const normalOffsetMm = offsetPx * mmPerPx;

  return {
    snapped: true,
    worldPointMm: {
      x: cursorWorldMm.x + nx * normalOffsetMm,
      y: cursorWorldMm.y + ny * normalOffsetMm,
    },
    normalOffsetMm,
    strength: rawGrad[bestIdx],
  };
}
