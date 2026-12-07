/**
 * DXF Thumbnail Component
 * Simple, lightweight component for rendering DXF thumbnails in DataGrid cells
 * Optimized for small size (80x80) with proper aspect ratio
 */

import { useEffect, useRef, useState } from 'react';
import { getAppPlatform } from '../../platform';
import DxfParser from 'dxf-parser';
import { getArcExtremaPoints } from '../../lib/dxf-converter/contourBuilder';

interface DxfThumbnailProps {
  filePath: string;
  size?: number;
  /** Optional version key to force re-render when file content changes */
  version?: number | string;
}

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export default function DxfThumbnail({ filePath, size = 80, version }: DxfThumbnailProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!filePath) return;

    let isMounted = true;
    // Reset error state on reload
    setError(false);

    const loadAndRender = async () => {
      try {
        // Read DXF file
        const content = await getAppPlatform().files.readTextFile(filePath);

        // Parse DXF
        const parser = new DxfParser();
        const dxf = parser.parseSync(content);

        if (!isMounted) return;

        // Render to canvas
        renderThumbnail(dxf);
      } catch (err) {
        console.error('DxfThumbnail error:', err);
        if (isMounted) {
          setError(true);
        }
      }
    };

    loadAndRender();

    return () => {
      isMounted = false;
    };
  }, [filePath, version]); // Re-run when filePath OR version changes

  const renderThumbnail = (dxf: any) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clear canvas
    ctx.clearRect(0, 0, size, size);

    if (!dxf || !dxf.entities || dxf.entities.length === 0) {
      // Draw "No data" placeholder
      ctx.fillStyle = '#ccc';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('No data', size / 2, size / 2);
      return;
    }

    // Calculate bounds
    const bounds = calculateBounds(dxf.entities);

    // Calculate scale to fit in canvas while maintaining aspect ratio
    const drawWidth = bounds.maxX - bounds.minX;
    const drawHeight = bounds.maxY - bounds.minY;

    if (drawWidth === 0 || drawHeight === 0) {
      return;
    }

    // Add padding (10% on each side)
    const padding = size * 0.1;
    const availableSize = size - 2 * padding;

    // Calculate scale to fit
    const scaleX = availableSize / drawWidth;
    const scaleY = availableSize / drawHeight;
    const scale = Math.min(scaleX, scaleY);

    // Calculate centering offsets
    const scaledWidth = drawWidth * scale;
    const scaledHeight = drawHeight * scale;
    const offsetX = padding + (availableSize - scaledWidth) / 2 - bounds.minX * scale;
    const offsetY = size - padding - (availableSize - scaledHeight) / 2 + bounds.minY * scale;

    // Set transform for proper coordinate system (Y-axis flip)
    ctx.setTransform(scale, 0, 0, -scale, offsetX, offsetY);

    // Set drawing style (unified crisp dark outline matching Light Engineering Studio)
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5 / scale; // Scale line width to maintain visibility

    // Draw entities
    dxf.entities.forEach((entity: any) => {
      drawEntity(ctx, entity);
    });
  };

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
          if (entity.center && entity.radius && entity.startAngle !== undefined && entity.endAngle !== undefined) {
            for (const pt of getArcExtremaPoints(entity)) {
              minX = Math.min(minX, pt.x);
              maxX = Math.max(maxX, pt.x);
              minY = Math.min(minY, pt.y);
              maxY = Math.max(maxY, pt.y);
            }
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
            // dxf-parser already provides angles in radians
            ctx.beginPath();
            ctx.arc(entity.center.x, entity.center.y, entity.radius, entity.startAngle, entity.endAngle);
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
            if (entity.shape) {
              ctx.closePath();
            }
            ctx.stroke();
          }
          break;
      }
    } catch (err) {
      // Silently ignore entity drawing errors
      console.warn('Error drawing entity:', entity.type, err);
    }
  };

  if (error) {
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
      style={{
        display: 'block',
        width: `${size}px`,
        height: `${size}px`,
        backgroundColor: '#fff',
      }}
    />
  );
}
