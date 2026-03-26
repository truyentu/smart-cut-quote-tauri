'use client';

import { useEffect, useRef } from 'react';

// Dynamic import to avoid SSR issues
let DxfParser: any = null;
if (typeof window !== 'undefined') {
  const module = require('dxf-parser');
  DxfParser = module.default || module;
}

interface DxfPreviewDialogProps {
  isOpen: boolean;
  onClose: () => void;
  dxfContent: string;
  fileName: string;
}

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Full-size DXF Preview Dialog
 * Shows large preview when user clicks on thumbnail
 */
export function DxfPreviewDialog({
  isOpen,
  onClose,
  dxfContent,
  fileName,
}: DxfPreviewDialogProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!isOpen || !canvasRef.current || !dxfContent || !DxfParser) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    try {
      // Parse DXF
      const parser = new DxfParser();
      const dxf = parser.parseSync(dxfContent);

      if (!dxf || !dxf.entities || dxf.entities.length === 0) {
        return;
      }

      // Clear canvas
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Calculate bounds
      const bounds = calculateBounds(dxf.entities);
      const drawWidth = bounds.maxX - bounds.minX;
      const drawHeight = bounds.maxY - bounds.minY;

      if (drawWidth === 0 || drawHeight === 0) return;

      // Add padding
      const padding = Math.min(canvas.width, canvas.height) * 0.05;
      const availableWidth = canvas.width - 2 * padding;
      const availableHeight = canvas.height - 2 * padding;

      // Calculate scale
      const scaleX = availableWidth / drawWidth;
      const scaleY = availableHeight / drawHeight;
      const scale = Math.min(scaleX, scaleY);

      // Calculate centering
      const scaledWidth = drawWidth * scale;
      const scaledHeight = drawHeight * scale;
      const offsetX = padding + (availableWidth - scaledWidth) / 2 - bounds.minX * scale;
      const offsetY = canvas.height - padding - (availableHeight - scaledHeight) / 2 + bounds.minY * scale;

      // Set transform
      ctx.setTransform(scale, 0, 0, -scale, offsetX, offsetY);

      // Drawing style
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 2 / scale;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Draw entities
      dxf.entities.forEach((entity: any) => {
        drawEntity(ctx, entity);
      });
    } catch (err) {
      console.error('[DxfPreviewDialog] Error:', err);
    }
  }, [isOpen, dxfContent]);

  const calculateBounds = (entities: any[]): Bounds => {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

    entities.forEach((entity) => {
      switch (entity.type) {
        case 'LINE':
          if (entity.vertices?.length >= 2) {
            entity.vertices.forEach((v: any) => {
              minX = Math.min(minX, v.x);
              maxX = Math.max(maxX, v.x);
              minY = Math.min(minY, v.y);
              maxY = Math.max(maxY, v.y);
            });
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
      }
    });

    if (!isFinite(minX)) {
      return { minX: 0, maxX: 100, minY: 0, maxY: 100 };
    }

    return { minX, maxX, minY, maxY };
  };

  const drawEntity = (ctx: CanvasRenderingContext2D, entity: any) => {
    try {
      switch (entity.type) {
        case 'LINE':
          if (entity.vertices?.length >= 2) {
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
          if (entity.vertices?.length > 0) {
            ctx.beginPath();
            ctx.moveTo(entity.vertices[0].x, entity.vertices[0].y);
            for (let i = 1; i < entity.vertices.length; i++) {
              ctx.lineTo(entity.vertices[i].x, entity.vertices[i].y);
            }
            if (entity.shape) ctx.closePath();
            ctx.stroke();
          }
          break;
      }
    } catch (err) {
      console.warn('[DxfPreviewDialog] Error drawing entity:', entity.type);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50"
      onClick={onClose}
    >
      <div
        className="relative bg-white rounded-lg shadow-2xl max-w-5xl w-full mx-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <h2 className="text-xl font-semibold text-gray-900">{fileName}</h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 transition-colors"
          >
            <svg
              className="w-6 h-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        {/* Canvas */}
        <div className="p-6 flex items-center justify-center bg-gray-50">
          <canvas
            ref={canvasRef}
            width={800}
            height={600}
            className="border border-gray-300 rounded bg-white shadow-sm"
            style={{ maxWidth: '100%', height: 'auto' }}
          />
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-gray-200 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 transition-colors"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
}
