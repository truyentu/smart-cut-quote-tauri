'use client';

import { useEffect, useRef, useState } from 'react';

// Dynamic import to avoid SSR issues
let DxfParser: any = null;
if (typeof window !== 'undefined') {
  const module = require('dxf-parser');
  DxfParser = module.default || module;
}

interface DxfPreviewProps {
  dxfContent: string;
  width?: number;
  height?: number;
  className?: string;
  onClick?: () => void;
  clickable?: boolean;
}

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * DXF Preview Component
 * Renders DXF content using Canvas 2D (lighter than Three.js)
 * Based on desktop app's DxfThumbnail component
 */
export function DxfPreview({
  dxfContent,
  width = 200,
  height = 200,
  className = '',
  onClick,
  clickable = false,
}: DxfPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!canvasRef.current || !dxfContent || !DxfParser) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    try {
      // Parse DXF using dxf-parser library
      const parser = new DxfParser();
      const dxf = parser.parseSync(dxfContent);

      if (!dxf || !dxf.entities || dxf.entities.length === 0) {
        console.warn('[DxfPreview] No entities found in parsed DXF');
        setError('No entities found');
        return;
      }

      console.log('[DxfPreview] Parsed', dxf.entities.length, 'entities');

      // Clear canvas
      ctx.clearRect(0, 0, width, height);

      // Calculate bounds
      const bounds = calculateBounds(dxf.entities);

      // Calculate scale to fit in canvas while maintaining aspect ratio
      const drawWidth = bounds.maxX - bounds.minX;
      const drawHeight = bounds.maxY - bounds.minY;

      if (drawWidth === 0 || drawHeight === 0) {
        console.warn('[DxfPreview] Zero size drawing');
        return;
      }

      // Add padding (10% on each side)
      const padding = Math.min(width, height) * 0.1;
      const availableWidth = width - 2 * padding;
      const availableHeight = height - 2 * padding;

      // Calculate scale to fit
      const scaleX = availableWidth / drawWidth;
      const scaleY = availableHeight / drawHeight;
      const scale = Math.min(scaleX, scaleY);

      // Calculate centering offsets
      const scaledWidth = drawWidth * scale;
      const scaledHeight = drawHeight * scale;
      const offsetX = padding + (availableWidth - scaledWidth) / 2 - bounds.minX * scale;
      const offsetY = height - padding - (availableHeight - scaledHeight) / 2 + bounds.minY * scale;

      // Set transform for proper coordinate system (Y-axis flip)
      ctx.setTransform(scale, 0, 0, -scale, offsetX, offsetY);

      // Set drawing style
      ctx.strokeStyle = '#2563eb'; // Blue color
      ctx.lineWidth = 1.5 / scale; // Scale line width to maintain visibility
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Draw entities
      dxf.entities.forEach((entity: any) => {
        drawEntity(ctx, entity);
      });

      setError(null);
    } catch (err) {
      console.error('[DxfPreview] Parse error:', err);
      setError('Failed to parse DXF');
    }
  }, [dxfContent, width, height]);

  const calculateBounds = (entities: any[]): Bounds => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    entities.forEach((entity) => {
      switch (entity.type) {
        case 'LINE':
          if (entity.vertices && entity.vertices.length >= 2) {
            const v1 = entity.vertices[0];
            const v2 = entity.vertices[1];
            minX = Math.min(minX, v1.x, v2.x);
            maxX = Math.max(maxX, v1.x, v2.x);
            minY = Math.min(minY, v1.y, v2.y);
            maxY = Math.max(maxY, v1.y, v2.y);
          }
          break;

        case 'CIRCLE':
          if (entity.center && entity.radius) {
            minX = Math.min(minX, entity.center.x - entity.radius);
            maxX = Math.max(maxX, entity.center.x + entity.radius);
            minY = Math.min(minY, entity.center.y - entity.radius);
            maxY = Math.max(maxY, entity.center.y + entity.radius);
          }
          break;

        case 'ARC':
          if (entity.center && entity.radius) {
            // Simplified: use full circle bounds
            minX = Math.min(minX, entity.center.x - entity.radius);
            maxX = Math.max(maxX, entity.center.x + entity.radius);
            minY = Math.min(minY, entity.center.y - entity.radius);
            maxY = Math.max(maxY, entity.center.y + entity.radius);
          }
          break;

        case 'LWPOLYLINE':
        case 'POLYLINE':
          if (entity.vertices) {
            entity.vertices.forEach((v: any) => {
              minX = Math.min(minX, v.x);
              maxX = Math.max(maxX, v.x);
              minY = Math.min(minY, v.y);
              maxY = Math.max(maxY, v.y);
            });
          }
          break;

        case 'SPLINE':
          if (entity.controlPoints) {
            entity.controlPoints.forEach((p: any) => {
              minX = Math.min(minX, p.x);
              maxX = Math.max(maxX, p.x);
              minY = Math.min(minY, p.y);
              maxY = Math.max(maxY, p.y);
            });
          }
          break;
      }
    });

    // Fallback if no valid bounds
    if (!isFinite(minX)) {
      return { minX: 0, maxX: 100, minY: 0, maxY: 100 };
    }

    return { minX, maxX, minY, maxY };
  };

  const drawEntity = (ctx: CanvasRenderingContext2D, entity: any) => {
    try {
      switch (entity.type) {
        case 'LINE':
          if (entity.vertices && entity.vertices.length >= 2) {
            ctx.beginPath();
            ctx.moveTo(entity.vertices[0].x, entity.vertices[0].y);
            ctx.lineTo(entity.vertices[1].x, entity.vertices[1].y);
            ctx.stroke();
          }
          break;

        case 'CIRCLE':
          if (entity.center && entity.radius) {
            ctx.beginPath();
            ctx.arc(entity.center.x, entity.center.y, entity.radius, 0, Math.PI * 2);
            ctx.stroke();
          }
          break;

        case 'ARC':
          if (entity.center && entity.radius) {
            const startAngle = (entity.startAngle * Math.PI) / 180;
            const endAngle = (entity.endAngle * Math.PI) / 180;
            ctx.beginPath();
            ctx.arc(entity.center.x, entity.center.y, entity.radius, startAngle, endAngle);
            ctx.stroke();
          }
          break;

        case 'LWPOLYLINE':
        case 'POLYLINE':
          if (entity.vertices && entity.vertices.length > 0) {
            ctx.beginPath();
            ctx.moveTo(entity.vertices[0].x, entity.vertices[0].y);
            for (let i = 1; i < entity.vertices.length; i++) {
              ctx.lineTo(entity.vertices[i].x, entity.vertices[i].y);
            }
            // Close path if shape is closed
            if (entity.shape) {
              ctx.closePath();
            }
            ctx.stroke();
          }
          break;

        case 'SPLINE':
          // Simplified spline rendering using control points
          if (entity.controlPoints && entity.controlPoints.length > 0) {
            ctx.beginPath();
            ctx.moveTo(entity.controlPoints[0].x, entity.controlPoints[0].y);
            for (let i = 1; i < entity.controlPoints.length; i++) {
              ctx.lineTo(entity.controlPoints[i].x, entity.controlPoints[i].y);
            }
            ctx.stroke();
          }
          break;
      }
    } catch (err) {
      // Silently ignore entity drawing errors
      console.warn('[DxfPreview] Error drawing entity:', entity.type, err);
    }
  };

  if (error) {
    return (
      <div
        className={`flex items-center justify-center bg-gray-100 border border-gray-300 rounded ${className}`}
        style={{ width, height }}
      >
        <p className="text-xs text-gray-500">{error}</p>
      </div>
    );
  }

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className={`${className} ${clickable ? 'cursor-pointer hover:opacity-80 transition-opacity' : ''}`}
      style={{ width: `${width}px`, height: `${height}px`, backgroundColor: '#fff' }}
      onClick={onClick}
      title={clickable ? 'Click để xem chi tiết' : undefined}
    />
  );
}
