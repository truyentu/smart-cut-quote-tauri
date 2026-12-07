/**
 * Part Thumbnail Component
 *
 * Unified lightweight thumbnail renderer for ALL parts with extracted `partPolygon`
 * (single-part DXF, multi-part DXF, Photo-to-CAD, MiniCAD, QuickPart, STEP Unfold).
 * Uses shared `PART_RENDER_STYLE` + `drawPartPolygon` so thumbnails match PartViewer 1:1.
 */

import { useEffect, useRef } from 'react';
import type { PointTuple, BoundingBox, InternalLine } from '../../lib/dxf-converter/types';
import {
  PART_RENDER_STYLE,
  computePartPolygonBounds,
  drawPartPolygon,
} from './partRenderStyle';

interface PartThumbnailProps {
  /** Exterior polygon points */
  exterior: PointTuple[];
  /** Hole polygons */
  holes?: PointTuple[][];
  /** Internal lines (bend lines, centerlines, etc.) */
  internalLines?: InternalLine[];
  /** Part bounding box */
  boundingBox?: BoundingBox;
  /** Canvas size (width = height) */
  size?: number;
}

export default function PartThumbnail({
  exterior,
  holes = [],
  internalLines = [],
  boundingBox,
  size = 80,
}: PartThumbnailProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || exterior.length === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bounds = computePartPolygonBounds(exterior, holes, boundingBox);
    if (!bounds) return;

    // Clear canvas with clean white background
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PART_RENDER_STYLE.thumbnailBg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Calculate scale to fit (with padding)
    const padding = size * 0.1;
    const availableSize = size - padding * 2;
    const scale = Math.min(availableSize / bounds.width, availableSize / bounds.height) * 0.9;
    if (!Number.isFinite(scale) || scale <= 0) return;

    // Center the part
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;

    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.scale(scale, -scale); // Flip Y axis
    ctx.translate(-centerX, -centerY);

    drawPartPolygon(ctx, {
      exterior,
      holes,
      internalLines,
      scale,
      variant: 'thumbnail',
    });

    ctx.restore();
  }, [exterior, holes, internalLines, boundingBox, size]);

  if (exterior.length === 0) {
    return (
      <canvas
        ref={canvasRef}
        width={size}
        height={size}
        style={{
          display: 'block',
          width: `${size}px`,
          height: `${size}px`,
          backgroundColor: '#f5f5f5',
        }}
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      data-testid="part-thumbnail"
      style={{
        display: 'block',
        width: `${size}px`,
        height: `${size}px`,
        backgroundColor: PART_RENDER_STYLE.thumbnailBg,
      }}
    />
  );
}
