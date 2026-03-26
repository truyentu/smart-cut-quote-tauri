/**
 * Part Thumbnail Component
 *
 * Lightweight thumbnail renderer for multi-part DXF files.
 * Uses polygon data (exterior + holes) to render at small sizes (80x80).
 * Optimized version of PartViewer for DataGrid cells.
 */

import { useEffect, useRef } from 'react';
import type { PointTuple, BoundingBox, InternalLine } from '../../lib/dxf-converter/types';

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

    // Calculate bounds if not provided
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;

    if (boundingBox) {
      minX = boundingBox.minX;
      maxX = boundingBox.maxX;
      minY = boundingBox.minY;
      maxY = boundingBox.maxY;
    } else {
      for (const [x, y] of exterior) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
      for (const hole of holes) {
        for (const [x, y] of hole) {
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        }
      }
    }

    const partWidth = maxX - minX;
    const partHeight = maxY - minY;

    if (partWidth === 0 || partHeight === 0) return;

    // Clear canvas
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Calculate scale to fit (with padding)
    const padding = size * 0.1;
    const availableSize = size - padding * 2;
    const scale = Math.min(availableSize / partWidth, availableSize / partHeight) * 0.9;

    // Center the part
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    // Transform context
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.scale(scale, -scale); // Flip Y axis
    ctx.translate(-centerX, -centerY);

    // Draw fill for exterior (with holes cut out)
    ctx.beginPath();

    // Draw exterior (CCW for fill)
    if (exterior.length > 0) {
      ctx.moveTo(exterior[0][0], exterior[0][1]);
      for (let i = 1; i < exterior.length; i++) {
        ctx.lineTo(exterior[i][0], exterior[i][1]);
      }
      ctx.closePath();
    }

    // Draw holes (CW to cut out)
    for (const hole of holes) {
      if (hole.length > 0) {
        ctx.moveTo(hole[0][0], hole[0][1]);
        for (let i = 1; i < hole.length; i++) {
          ctx.lineTo(hole[i][0], hole[i][1]);
        }
        ctx.closePath();
      }
    }

    // Fill with light blue
    ctx.fillStyle = '#e3f2fd';
    ctx.fill('evenodd');

    // Draw exterior outline
    ctx.beginPath();
    if (exterior.length > 0) {
      ctx.moveTo(exterior[0][0], exterior[0][1]);
      for (let i = 1; i < exterior.length; i++) {
        ctx.lineTo(exterior[i][0], exterior[i][1]);
      }
      ctx.closePath();
    }
    ctx.strokeStyle = '#1976d2';
    ctx.lineWidth = 2 / scale;
    ctx.stroke();

    // Draw hole outlines
    for (const hole of holes) {
      ctx.beginPath();
      if (hole.length > 0) {
        ctx.moveTo(hole[0][0], hole[0][1]);
        for (let i = 1; i < hole.length; i++) {
          ctx.lineTo(hole[i][0], hole[i][1]);
        }
        ctx.closePath();
      }
      ctx.strokeStyle = '#d32f2f';
      ctx.lineWidth = 1.5 / scale;
      ctx.stroke();
    }

    // Draw internal lines (simplified for thumbnail)
    for (const line of internalLines) {
      ctx.beginPath();
      ctx.moveTo(line.start[0], line.start[1]);
      ctx.lineTo(line.end[0], line.end[1]);
      ctx.strokeStyle = '#FF9800';
      ctx.lineWidth = 1 / scale;
      ctx.setLineDash([3 / scale, 3 / scale]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }, [exterior, holes, internalLines, boundingBox, size]);

  if (exterior.length === 0) {
    return (
      <canvas
        ref={canvasRef}
        width={size}
        height={size}
        style={{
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
      style={{
        width: `${size}px`,
        height: `${size}px`,
        backgroundColor: '#fff',
      }}
    />
  );
}
