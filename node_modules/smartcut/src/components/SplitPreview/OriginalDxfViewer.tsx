/**
 * Original DXF Viewer Component
 *
 * Renders the original DXF with all parts and text entities.
 * Highlights the selected part with a different color.
 * Supports pan/zoom for navigation.
 */

import React, { useRef, useEffect, useState, useCallback } from 'react';
import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import ZoomInIcon from '@mui/icons-material/ZoomIn';
import ZoomOutIcon from '@mui/icons-material/ZoomOut';
import type {
  OriginalDxfData,
  DxfEntity,
  DxfTextEntity,
} from '../../lib/dxf-converter/types';

interface OriginalDxfViewerProps {
  /** Original DXF data */
  originalData: OriginalDxfData;

  /** Part ID to highlight */
  highlightedPartId: number | null;

  /** Highlight color */
  highlightColor?: string;

  /** Show text entities */
  showTextEntities?: boolean;

  /** Text color */
  textColor?: string;

  /** Background color */
  backgroundColor?: string;
}

interface ViewportTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export default function OriginalDxfViewer({
  originalData,
  highlightedPartId,
  highlightColor = '#2196F3',
  showTextEntities = true,
  textColor = '#E91E63',
  backgroundColor = '#fafafa',
}: OriginalDxfViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Pan/Zoom state
  const [transform, setTransform] = useState<ViewportTransform>({
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  });

  // Drag state
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const transformStartRef = useRef({ offsetX: 0, offsetY: 0 });

  // Get highlighted entity IDs
  const highlightedEntityIds =
    highlightedPartId !== null
      ? originalData.partEntityMapping.get(highlightedPartId) || []
      : [];
  const highlightSet = new Set(highlightedEntityIds);

  // Debug logging for mismatch issue
  console.log('🔍 OriginalDxfViewer debug:', {
    highlightedPartId,
    partEntityMappingKeys: Array.from(originalData.partEntityMapping.keys()),
    highlightedEntityIds,
    totalEntities: originalData.entities.length,
    entitiesWithHandles: originalData.entities.filter(e => e.handle).map(e => e.handle),
  });

  // Render function
  const render = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Set canvas size from container
    const rect = container.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    canvas.width = rect.width;
    canvas.height = rect.height;

    // Clear canvas
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    if (!originalData.entities || originalData.entities.length === 0) {
      return;
    }

    // Calculate transform to fit
    const bbox = originalData.boundingBox;
    const dxfWidth = bbox.maxX - bbox.minX;
    const dxfHeight = bbox.maxY - bbox.minY;

    if (dxfWidth === 0 || dxfHeight === 0) return;

    const padding = 40;
    const availableWidth = canvas.width - padding * 2;
    const availableHeight = canvas.height - padding * 2;

    const scaleX = availableWidth / dxfWidth;
    const scaleY = availableHeight / dxfHeight;
    const baseScale = Math.min(scaleX, scaleY) * 0.9;

    const finalScale = baseScale * transform.scale;
    const centerX = canvas.width / 2 + transform.offsetX;
    const centerY = canvas.height / 2 + transform.offsetY;

    // Transform function: DXF coords → Canvas coords
    const toCanvas = (x: number, y: number) => ({
      x: centerX + (x - (bbox.minX + dxfWidth / 2)) * finalScale,
      y: centerY - (y - (bbox.minY + dxfHeight / 2)) * finalScale, // Flip Y
    });

    // Draw all entities (non-highlighted first, then highlighted on top)
    const nonHighlighted: DxfEntity[] = [];
    const highlighted: DxfEntity[] = [];

    for (const entity of originalData.entities) {
      const entityId = entity.handle || '';
      if (highlightSet.has(entityId)) {
        highlighted.push(entity);
      } else {
        nonHighlighted.push(entity);
      }
    }

    // Draw non-highlighted entities
    for (const entity of nonHighlighted) {
      ctx.strokeStyle = '#666666';
      ctx.lineWidth = 1;
      ctx.fillStyle = 'transparent';
      drawEntity(ctx, entity, toCanvas, finalScale, false);
    }

    // Draw highlighted entities on top
    for (const entity of highlighted) {
      ctx.strokeStyle = highlightColor;
      ctx.lineWidth = 2;
      ctx.fillStyle = `${highlightColor}30`; // 30% opacity fill
      drawEntity(ctx, entity, toCanvas, finalScale, true);
    }

    // Draw text entities
    if (showTextEntities && originalData.textEntities) {
      for (const textEntity of originalData.textEntities) {
        drawTextEntity(ctx, textEntity, toCanvas, finalScale, textColor);
      }
    }
  }, [
    originalData,
    highlightSet,
    highlightColor,
    showTextEntities,
    textColor,
    transform,
    backgroundColor,
  ]);

  // Re-render on changes
  useEffect(() => {
    render();
  }, [render]);

  // Handle resize
  useEffect(() => {
    const handleResize = () => render();
    window.addEventListener('resize', handleResize);

    // Also observe container resize
    const resizeObserver = new ResizeObserver(handleResize);
    if (containerRef.current) {
      resizeObserver.observe(containerRef.current);
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      resizeObserver.disconnect();
    };
  }, [render]);

  // Mouse wheel zoom
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 0.9 : 1.1;
    setTransform((prev) => ({
      ...prev,
      scale: Math.max(0.1, Math.min(10, prev.scale * delta)),
    }));
  }, []);

  // Mouse drag pan - start
  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      setIsDragging(true);
      dragStartRef.current = { x: e.clientX, y: e.clientY };
      transformStartRef.current = { offsetX: transform.offsetX, offsetY: transform.offsetY };
    },
    [transform.offsetX, transform.offsetY]
  );

  // Mouse drag pan - move
  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!isDragging) return;
      const deltaX = e.clientX - dragStartRef.current.x;
      const deltaY = e.clientY - dragStartRef.current.y;
      setTransform((prev) => ({
        ...prev,
        offsetX: transformStartRef.current.offsetX + deltaX,
        offsetY: transformStartRef.current.offsetY + deltaY,
      }));
    },
    [isDragging]
  );

  // Mouse drag pan - end
  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  // Reset view
  const handleReset = useCallback(() => {
    setTransform({ scale: 1, offsetX: 0, offsetY: 0 });
  }, []);

  // Zoom in
  const handleZoomIn = useCallback(() => {
    setTransform((prev) => ({
      ...prev,
      scale: Math.min(10, prev.scale * 1.2),
    }));
  }, []);

  // Zoom out
  const handleZoomOut = useCallback(() => {
    setTransform((prev) => ({
      ...prev,
      scale: Math.max(0.1, prev.scale * 0.8),
    }));
  }, []);

  return (
    <Box
      ref={containerRef}
      sx={{
        width: '100%',
        height: '100%',
        position: 'relative',
        overflow: 'hidden',
        backgroundColor,
      }}
    >
      <canvas
        ref={canvasRef}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        style={{
          cursor: isDragging ? 'grabbing' : 'grab',
          display: 'block',
          width: '100%',
          height: '100%',
        }}
      />

      {/* Controls */}
      <Box
        sx={{
          position: 'absolute',
          top: 8,
          right: 8,
          display: 'flex',
          gap: 0.5,
          backgroundColor: 'rgba(255, 255, 255, 0.9)',
          borderRadius: 1,
          padding: 0.5,
        }}
      >
        <Tooltip title="Reset View">
          <IconButton size="small" onClick={handleReset}>
            <RestartAltIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Tooltip title="Zoom In">
          <IconButton size="small" onClick={handleZoomIn}>
            <ZoomInIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Tooltip title="Zoom Out">
          <IconButton size="small" onClick={handleZoomOut}>
            <ZoomOutIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>

      {/* Legend */}
      <Box
        sx={{
          position: 'absolute',
          bottom: 8,
          left: 8,
          display: 'flex',
          gap: 2,
          backgroundColor: 'rgba(255, 255, 255, 0.9)',
          padding: '4px 8px',
          borderRadius: 1,
          fontSize: '12px',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <Box
            sx={{
              width: 12,
              height: 12,
              backgroundColor: highlightColor,
              borderRadius: '2px',
            }}
          />
          <Typography variant="caption">Selected Part</Typography>
        </Box>
        {showTextEntities && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <Box
              sx={{
                width: 12,
                height: 12,
                backgroundColor: textColor,
                borderRadius: '2px',
              }}
            />
            <Typography variant="caption">Text/Annotations</Typography>
          </Box>
        )}
      </Box>

      {/* Zoom level indicator */}
      <Box
        sx={{
          position: 'absolute',
          bottom: 8,
          right: 8,
          backgroundColor: 'rgba(255, 255, 255, 0.9)',
          padding: '2px 6px',
          borderRadius: 1,
          fontSize: '11px',
          color: '#666',
        }}
      >
        {(transform.scale * 100).toFixed(0)}%
      </Box>
    </Box>
  );
}

/**
 * Draw a DXF entity on canvas
 */
function drawEntity(
  ctx: CanvasRenderingContext2D,
  entity: DxfEntity,
  toCanvas: (x: number, y: number) => { x: number; y: number },
  scale: number,
  isHighlighted: boolean
) {
  ctx.beginPath();

  switch (entity.type) {
    case 'LINE':
      if (entity.vertices && entity.vertices.length >= 2) {
        const start = toCanvas(entity.vertices[0].x, entity.vertices[0].y);
        const end = toCanvas(entity.vertices[1].x, entity.vertices[1].y);
        ctx.moveTo(start.x, start.y);
        ctx.lineTo(end.x, end.y);
      }
      break;

    case 'CIRCLE':
      if (entity.center && entity.radius) {
        const center = toCanvas(entity.center.x, entity.center.y);
        const scaledRadius = entity.radius * scale;
        ctx.arc(center.x, center.y, scaledRadius, 0, Math.PI * 2);
        if (isHighlighted) {
          ctx.fill();
        }
      }
      break;

    case 'ARC':
      if (entity.center && entity.radius) {
        const center = toCanvas(entity.center.x, entity.center.y);
        const scaledRadius = entity.radius * scale;

        // dxf-parser already provides angles in radians
        // Negate for canvas Y-flip
        const startAngle = -entity.startAngle;
        const endAngle = -entity.endAngle;

        ctx.arc(center.x, center.y, scaledRadius, startAngle, endAngle, true);
      }
      break;

    case 'LWPOLYLINE':
    case 'POLYLINE':
      if (entity.vertices && entity.vertices.length > 0) {
        const first = toCanvas(entity.vertices[0].x, entity.vertices[0].y);
        ctx.moveTo(first.x, first.y);

        for (let i = 1; i < entity.vertices.length; i++) {
          const vertex = entity.vertices[i];
          const prevVertex = entity.vertices[i - 1];

          // Handle bulge (arc segment)
          if (prevVertex.bulge && prevVertex.bulge !== 0) {
            drawBulgeSegment(ctx, prevVertex, vertex, prevVertex.bulge, toCanvas, scale);
          } else {
            const p = toCanvas(vertex.x, vertex.y);
            ctx.lineTo(p.x, p.y);
          }
        }

        // Close if shape flag is set
        const isClosed = entity.shape || entity.closed;
        if (isClosed) {
          const lastVertex = entity.vertices[entity.vertices.length - 1];
          const firstVertex = entity.vertices[0];

          if (lastVertex.bulge && lastVertex.bulge !== 0) {
            drawBulgeSegment(ctx, lastVertex, firstVertex, lastVertex.bulge, toCanvas, scale);
          }
          ctx.closePath();
          if (isHighlighted) {
            ctx.fill();
          }
        }
      }
      break;

    case 'ELLIPSE':
      if (entity.center && entity.majorAxisEndPoint) {
        const center = toCanvas(entity.center.x, entity.center.y);
        const majorRadius =
          Math.sqrt(
            entity.majorAxisEndPoint.x ** 2 + entity.majorAxisEndPoint.y ** 2
          ) * scale;
        // axisRatio comes from dxf-parser but isn't in our type definitions
        const axisRatio = (entity as unknown as { axisRatio?: number }).axisRatio ?? 1;
        const minorRadius = majorRadius * axisRatio;
        const rotation = Math.atan2(
          entity.majorAxisEndPoint.y,
          entity.majorAxisEndPoint.x
        );

        ctx.ellipse(center.x, center.y, majorRadius, minorRadius, -rotation, 0, Math.PI * 2);
        if (isHighlighted) {
          ctx.fill();
        }
      }
      break;

    case 'SPLINE':
      // Use fit points or control points
      const points = entity.fitPoints || entity.controlPoints;
      if (points && points.length > 1) {
        const first = toCanvas(points[0].x, points[0].y);
        ctx.moveTo(first.x, first.y);

        if (points.length === 2) {
          const p = toCanvas(points[1].x, points[1].y);
          ctx.lineTo(p.x, p.y);
        } else {
          // Approximate spline with quadratic curves
          for (let i = 0; i < points.length - 2; i++) {
            const p1 = points[i + 1];
            const p2 = points[i + 2];

            const cp = toCanvas(p1.x, p1.y);
            const end = toCanvas((p1.x + p2.x) / 2, (p1.y + p2.y) / 2);

            ctx.quadraticCurveTo(cp.x, cp.y, end.x, end.y);
          }

          // Final segment
          const last = points[points.length - 1];
          const secondLast = points[points.length - 2];
          const cp = toCanvas(secondLast.x, secondLast.y);
          const end = toCanvas(last.x, last.y);
          ctx.quadraticCurveTo(cp.x, cp.y, end.x, end.y);
        }
      }
      break;
  }

  ctx.stroke();
}

/**
 * Draw bulge (arc) segment between two polyline vertices
 */
function drawBulgeSegment(
  ctx: CanvasRenderingContext2D,
  v0: { x: number; y: number; bulge?: number },
  v1: { x: number; y: number },
  bulge: number,
  toCanvas: (x: number, y: number) => { x: number; y: number },
  scale: number
) {
  // Calculate arc parameters from bulge
  const angle = Math.atan(bulge) * 4;
  const dx = v1.x - v0.x;
  const dy = v1.y - v0.y;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const radius = Math.abs(dist / (2 * Math.sin(angle / 2)));

  // Calculate center
  const centerAngle = Math.atan2(dy, dx) + (Math.PI / 2 - angle / 2);
  const cx = v0.x + radius * Math.cos(centerAngle);
  const cy = v0.y + radius * Math.sin(centerAngle);

  // Transform to canvas coordinates
  const center = toCanvas(cx, cy);
  const scaledRadius = radius * scale;

  // Calculate angles
  const startAngle = Math.atan2(v0.y - cy, v0.x - cx);
  const endAngle = Math.atan2(v1.y - cy, v1.x - cx);

  // Draw arc (counterclockwise if bulge > 0)
  ctx.arc(center.x, center.y, scaledRadius, -startAngle, -endAngle, bulge < 0);
}

/**
 * Draw a text entity on canvas
 */
function drawTextEntity(
  ctx: CanvasRenderingContext2D,
  textEntity: DxfTextEntity,
  toCanvas: (x: number, y: number) => { x: number; y: number },
  scale: number,
  textColor: string
) {
  const pos = toCanvas(textEntity.position.x, textEntity.position.y);

  ctx.save();
  ctx.translate(pos.x, pos.y);

  // Apply rotation (negative because Y is flipped)
  if (textEntity.rotation) {
    ctx.rotate((textEntity.rotation * Math.PI) / 180);
  }

  // Calculate font size (minimum 10px for readability)
  const fontSize = Math.max(10, textEntity.height * scale * 0.8);
  ctx.font = `${fontSize}px Arial`;

  // Draw background for readability
  const metrics = ctx.measureText(textEntity.content);
  const textHeight = fontSize;
  const padding = 2;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.fillRect(
    -padding,
    -textHeight - padding,
    metrics.width + padding * 2,
    textHeight + padding * 2
  );

  // Draw text
  ctx.fillStyle = textColor;
  ctx.textBaseline = 'bottom';

  // Apply horizontal alignment
  switch (textEntity.hAlign) {
    case 'center':
      ctx.textAlign = 'center';
      break;
    case 'right':
      ctx.textAlign = 'right';
      break;
    default:
      ctx.textAlign = 'left';
  }

  ctx.fillText(textEntity.content, 0, 0);

  ctx.restore();
}
