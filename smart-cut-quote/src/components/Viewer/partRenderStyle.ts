/**
 * Unified Part Rendering Style & Canvas Helpers ("Light Engineering Studio")
 *
 * Single source of truth for rendering extracted CNC cut parts across:
 * - PartViewer (Upload single-part, Upload multi-part SplitPreview, DWG/DXF Inspector, PreviewDialog)
 * - PartThumbnail (Upload mobile list, Part Library desktop/mobile/tablet, Summary, DWG/DXF Inspector)
 * - DxfViewer / DxfThumbnail (fallback for open-contour or raw unparsed DXF files)
 *
 * Visual Convention:
 * - Sheet body fill (`evenodd`, holes punched out cleanly): `#e8eef5`
 * - Outer cutting contour: `#0f172a` (crisp dark slate)
 * - Inner hole cutting contours: `#dc2626` (vivid engineering red)
 * - Non-cut internal / bend lines: `#d97706` (dashed amber)
 */

import type { BoundingBox, InternalLine, PointTuple } from '../../lib/dxf-converter/types';

export const PART_RENDER_STYLE = {
  /** Studio canvas background for large interactive viewers */
  viewerBg: '#f8fafc',
  /** Clean white background for compact thumbnails & PDF exports */
  thumbnailBg: '#ffffff',
  /** Subtle engineering dot grid color */
  gridDot: '#cbd5e1',
  /** Sheet metal fill (evenodd punches out inner holes) */
  sheetFill: '#e8eef5',
  /** Outer cut perimeter stroke */
  exteriorStroke: '#0f172a',
  /** Inner hole cut contour stroke (always red across the entire app) */
  holeStroke: '#dc2626',
  /** Bend / internal non-cut line stroke */
  internalLineStroke: '#d97706',
  /** Dimension pill background */
  dimensionBg: 'rgba(255, 255, 255, 0.92)',
  /** Dimension pill text */
  dimensionText: '#334155',
} as const;

export interface PartPolygonBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

export function computePartPolygonBounds(
  exterior: readonly PointTuple[],
  holes: readonly PointTuple[][] = [],
  boundingBox?: BoundingBox,
): PartPolygonBounds | null {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  if (
    boundingBox &&
    Number.isFinite(boundingBox.minX) &&
    Number.isFinite(boundingBox.maxX) &&
    Number.isFinite(boundingBox.minY) &&
    Number.isFinite(boundingBox.maxY)
  ) {
    minX = boundingBox.minX;
    maxX = boundingBox.maxX;
    minY = boundingBox.minY;
    maxY = boundingBox.maxY;
  } else {
    for (const [x, y] of exterior) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    for (const hole of holes) {
      for (const [x, y] of hole) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minY) || !Number.isFinite(maxY)) {
    return null;
  }
  const width = maxX - minX;
  const height = maxY - minY;
  if (width <= 0 || height <= 0) {
    return null;
  }
  return { minX, maxX, minY, maxY, width, height };
}

export function drawStudioBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dotStep = 20,
): void {
  ctx.fillStyle = PART_RENDER_STYLE.viewerBg;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = PART_RENDER_STYLE.gridDot;
  for (let gx = dotStep; gx < width; gx += dotStep) {
    for (let gy = dotStep; gy < height; gy += dotStep) {
      ctx.fillRect(gx, gy, 1.2, 1.2);
    }
  }
}

export interface DrawPartPolygonOptions {
  exterior: readonly PointTuple[];
  holes?: readonly PointTuple[][];
  internalLines?: readonly InternalLine[];
  scale: number;
  variant?: 'viewer' | 'thumbnail';
}

/**
 * Draws a CNC part polygon in world coordinates (caller sets canvas transform).
 * Guarantees identical outer/hole/bend colors across PartViewer and PartThumbnail.
 */
export function drawPartPolygon(
  ctx: CanvasRenderingContext2D,
  {
    exterior,
    holes = [],
    internalLines = [],
    scale,
    variant = 'viewer',
  }: DrawPartPolygonOptions,
): void {
  if (exterior.length === 0 || !Number.isFinite(scale) || scale <= 0) return;

  const isThumb = variant === 'thumbnail';

  // 1. Sheet body fill with holes punched out via even-odd rule
  ctx.beginPath();
  ctx.moveTo(exterior[0][0], exterior[0][1]);
  for (let i = 1; i < exterior.length; i++) {
    ctx.lineTo(exterior[i][0], exterior[i][1]);
  }
  ctx.closePath();

  for (const hole of holes) {
    if (hole.length === 0) continue;
    ctx.moveTo(hole[0][0], hole[0][1]);
    for (let i = 1; i < hole.length; i++) {
      ctx.lineTo(hole[i][0], hole[i][1]);
    }
    ctx.closePath();
  }

  ctx.fillStyle = PART_RENDER_STYLE.sheetFill;
  ctx.fill('evenodd');

  // 2. Outer cut contour
  ctx.beginPath();
  ctx.moveTo(exterior[0][0], exterior[0][1]);
  for (let i = 1; i < exterior.length; i++) {
    ctx.lineTo(exterior[i][0], exterior[i][1]);
  }
  ctx.closePath();
  ctx.strokeStyle = PART_RENDER_STYLE.exteriorStroke;
  ctx.lineWidth = (isThumb ? 1.8 : 2) / scale;
  ctx.stroke();

  // 3. Inner hole cut contours (always red)
  ctx.strokeStyle = PART_RENDER_STYLE.holeStroke;
  ctx.lineWidth = (isThumb ? 1.4 : 1.6) / scale;
  for (const hole of holes) {
    if (hole.length === 0) continue;
    ctx.beginPath();
    ctx.moveTo(hole[0][0], hole[0][1]);
    for (let i = 1; i < hole.length; i++) {
      ctx.lineTo(hole[i][0], hole[i][1]);
    }
    ctx.closePath();
    ctx.stroke();
  }

  // 4. Internal / bend non-cut lines (dashed amber)
  if (internalLines.length > 0) {
    ctx.strokeStyle = PART_RENDER_STYLE.internalLineStroke;
    ctx.lineWidth = (isThumb ? 1.1 : 1.6) / scale;
    ctx.setLineDash(isThumb ? [3 / scale, 2.5 / scale] : [4 / scale, 3 / scale]);
    for (const line of internalLines) {
      ctx.beginPath();
      ctx.moveTo(line.start[0], line.start[1]);
      ctx.lineTo(line.end[0], line.end[1]);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }
}
