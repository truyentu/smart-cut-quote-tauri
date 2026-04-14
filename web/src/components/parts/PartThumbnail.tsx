'use client';

/**
 * Part Thumbnail Component
 *
 * Lightweight canvas-based thumbnail renderer for part geometry.
 * Renders exterior polygon, holes, and internal lines at small sizes.
 * Supports retina/HiDPI displays via devicePixelRatio scaling.
 */

import { useEffect, useRef } from 'react';

interface PartThumbnailProps {
  /** Exterior polygon points */
  exterior: [number, number][];
  /** Hole polygons */
  holes?: [number, number][][];
  /** Internal lines (bend lines, centerlines, etc.) */
  internalLines?: { start: [number, number]; end: [number, number] }[];
  /** Part bounding box */
  boundingBox?: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    width: number;
    height: number;
  };
  /** Canvas size in CSS pixels (width = height), default 64 */
  size?: number;
  /** Additional Tailwind classes for the wrapper */
  className?: string;
}

export default function PartThumbnail({
  exterior,
  holes = [],
  internalLines = [],
  boundingBox,
  size = 64,
  className,
}: PartThumbnailProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || exterior.length === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Retina / HiDPI support
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    ctx.scale(dpr, dpr);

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

    // Clear canvas (logical size, not physical)
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);

    // Calculate scale to fit with 4px padding
    const padding = 4;
    const availableSize = size - padding * 2;
    const scale = Math.min(availableSize / partWidth, availableSize / partHeight);

    // Center the part
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    // Helper: map DXF point → canvas pixel (flip Y, scale, center)
    const toCanvas = (x: number, y: number): [number, number] => [
      padding + (x - minX) * scale,
      padding + (maxY - y) * scale, // flip Y: DXF Y-up → canvas Y-down
    ];

    // Clear canvas
    ctx.save();

    // Draw fill for exterior (with holes cut out)
    ctx.beginPath();
    if (exterior.length > 0) {
      const [sx, sy] = toCanvas(exterior[0][0], exterior[0][1]);
      ctx.moveTo(sx, sy);
      for (let i = 1; i < exterior.length; i++) {
        const [cx, cy] = toCanvas(exterior[i][0], exterior[i][1]);
        ctx.lineTo(cx, cy);
      }
      ctx.closePath();
    }
    for (const hole of holes) {
      if (hole.length > 0) {
        const [sx, sy] = toCanvas(hole[0][0], hole[0][1]);
        ctx.moveTo(sx, sy);
        for (let i = 1; i < hole.length; i++) {
          const [cx, cy] = toCanvas(hole[i][0], hole[i][1]);
          ctx.lineTo(cx, cy);
        }
        ctx.closePath();
      }
    }
    ctx.fillStyle = '#e3f2fd';
    ctx.fill('evenodd');

    // Draw exterior outline
    ctx.beginPath();
    if (exterior.length > 0) {
      const [sx, sy] = toCanvas(exterior[0][0], exterior[0][1]);
      ctx.moveTo(sx, sy);
      for (let i = 1; i < exterior.length; i++) {
        const [cx, cy] = toCanvas(exterior[i][0], exterior[i][1]);
        ctx.lineTo(cx, cy);
      }
      ctx.closePath();
    }
    ctx.strokeStyle = '#1976d2';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Draw hole outlines
    for (const hole of holes) {
      ctx.beginPath();
      if (hole.length > 0) {
        const [sx, sy] = toCanvas(hole[0][0], hole[0][1]);
        ctx.moveTo(sx, sy);
        for (let i = 1; i < hole.length; i++) {
          const [cx, cy] = toCanvas(hole[i][0], hole[i][1]);
          ctx.lineTo(cx, cy);
        }
        ctx.closePath();
      }
      ctx.strokeStyle = '#d32f2f';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Draw internal lines (dashed orange)
    for (const line of internalLines) {
      const [sx, sy] = toCanvas(line.start[0], line.start[1]);
      const [ex, ey] = toCanvas(line.end[0], line.end[1]);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.strokeStyle = '#FF9800';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }, [exterior, holes, internalLines, boundingBox, size]);

  const baseClass = 'inline-block';
  const cls = className ? `${baseClass} ${className}` : baseClass;

  if (exterior.length === 0) {
    return (
      <canvas
        ref={canvasRef}
        width={size}
        height={size}
        className={cls}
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
      className={cls}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        backgroundColor: '#fff',
      }}
    />
  );
}
