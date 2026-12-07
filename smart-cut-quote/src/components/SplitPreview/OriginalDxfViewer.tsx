/**
 * Original DXF Viewer Component (Light Engineering Studio)
 *
 * Renders the original DXF with all parts, decoded text entities, leader callouts,
 * and excluded drawing frames/BOM grids. Highlights single or deduplicated multi-instance
 * parts reliably across both raw handles and `handle-` prefixed IDs.
 */

import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import ZoomInIcon from '@mui/icons-material/ZoomIn';
import ZoomOutIcon from '@mui/icons-material/ZoomOut';
import type {
  OriginalDxfData,
  DxfEntity,
  DxfTextEntity,
  CadLeaderCallout,
} from '../../lib/dxf-converter/types';

export interface OriginalDxfViewerProps {
  /** Original DXF data */
  originalData: OriginalDxfData;

  /** Part detection ID to highlight (single-part mode) */
  highlightedPartId: number | null;

  /** Optional explicit entity IDs to highlight (supports multi-instance deduplicated groups!) */
  highlightedEntityIds?: string[];

  /** Highlight color */
  highlightColor?: string;

  /** Show text entities */
  showTextEntities?: boolean;

  /** Text color */
  textColor?: string;

  /** Background color (Light Engineering Studio default) */
  backgroundColor?: string;
}

interface ViewportTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

/**
 * Match entity handle/id against highlight set robustly (handles both `"A1"` and `"handle-A1"`).
 */
export function isEntityHighlighted(
  entity: DxfEntity,
  entityIndex: number,
  highlightSet: Set<string>,
): boolean {
  if (highlightSet.size === 0) return false;
  const rawHandle = entity.handle ? String(entity.handle) : '';
  if (rawHandle) {
    if (highlightSet.has(rawHandle)) return true;
    if (highlightSet.has(`handle-${rawHandle}`)) return true;
    if (rawHandle.startsWith('handle-') && highlightSet.has(rawHandle.slice(7))) return true;
  }
  const typePrefix = `${entity.type}-${entityIndex}`;
  if (highlightSet.has(typePrefix)) return true;
  if (highlightSet.has(String(entityIndex))) return true;
  return false;
}

function drawDotGrid(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const step = 22;
  ctx.fillStyle = '#cbd5e1';
  for (let x = step; x < width; x += step) {
    for (let y = step; y < height; y += step) {
      ctx.fillRect(x, y, 1.2, 1.2);
    }
  }
}

export default function OriginalDxfViewer({
  originalData,
  highlightedPartId,
  highlightedEntityIds: explicitHighlightedIds,
  highlightColor = '#0284c7',
  showTextEntities = true,
  textColor = '#be123c',
  backgroundColor = '#f8fafc',
}: OriginalDxfViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [transform, setTransform] = useState<ViewportTransform>({
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  });

  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const transformStartRef = useRef({ offsetX: 0, offsetY: 0 });

  // Build normalized highlight lookup set supporting both raw handles and `handle-` prefixes
  const highlightSet = useMemo(() => {
    const ids =
      explicitHighlightedIds && explicitHighlightedIds.length > 0
        ? explicitHighlightedIds
        : highlightedPartId !== null
          ? originalData.partEntityMapping.get(highlightedPartId) || []
          : [];
    const set = new Set<string>();
    for (const rawId of ids) {
      if (!rawId) continue;
      set.add(rawId);
      if (rawId.startsWith('handle-')) {
        set.add(rawId.slice(7));
      } else {
        set.add(`handle-${rawId}`);
      }
    }
    return set;
  }, [explicitHighlightedIds, highlightedPartId, originalData.partEntityMapping]);

  const render = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = container.getBoundingClientRect();
    const targetW = Math.min(2048, Math.floor(rect.width));
    const targetH = Math.min(2048, Math.floor(rect.height));
    if (targetW <= 0 || targetH <= 0) return;

    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;

    // Light Engineering Studio canvas + subtle dot grid
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawDotGrid(ctx, canvas.width, canvas.height);

    if (!originalData.entities || originalData.entities.length === 0) {
      return;
    }

    // Compute combined bounding box including excluded frames & text annotations
    let minX = originalData.boundingBox.minX;
    let maxX = originalData.boundingBox.maxX;
    let minY = originalData.boundingBox.minY;
    let maxY = originalData.boundingBox.maxY;

    if (originalData.excludedPolygons) {
      for (const ex of originalData.excludedPolygons) {
        minX = Math.min(minX, ex.boundingBox.minX);
        maxX = Math.max(maxX, ex.boundingBox.maxX);
        minY = Math.min(minY, ex.boundingBox.minY);
        maxY = Math.max(maxY, ex.boundingBox.maxY);
      }
    }

    const dxfWidth = maxX - minX;
    const dxfHeight = maxY - minY;
    if (dxfWidth <= 0 || dxfHeight <= 0) return;

    const padding = 36;
    const availableWidth = Math.max(40, canvas.width - padding * 2);
    const availableHeight = Math.max(40, canvas.height - padding * 2);

    const scaleX = availableWidth / dxfWidth;
    const scaleY = availableHeight / dxfHeight;
    const baseScale = Math.min(scaleX, scaleY) * 0.9;

    const finalScale = baseScale * transform.scale;
    const centerX = canvas.width / 2 + transform.offsetX;
    const centerY = canvas.height / 2 + transform.offsetY;

    const toCanvas = (x: number, y: number) => ({
      x: centerX + (x - (minX + dxfWidth / 2)) * finalScale,
      y: centerY - (y - (minY + dxfHeight / 2)) * finalScale,
    });

    // 1. Draw excluded drawing frames / BOM grids first as subtle dashed slate outlines
    if (originalData.excludedPolygons && originalData.excludedPolygons.length > 0) {
      ctx.save();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 4]);
      for (const ex of originalData.excludedPolygons) {
        if (!ex.exterior || ex.exterior.length < 2) continue;
        ctx.beginPath();
        const first = toCanvas(ex.exterior[0][0], ex.exterior[0][1]);
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < ex.exterior.length; i++) {
          const p = toCanvas(ex.exterior[i][0], ex.exterior[i][1]);
          ctx.lineTo(p.x, p.y);
        }
        ctx.closePath();
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 2. Partition entities into non-highlighted and highlighted
    const nonHighlighted: DxfEntity[] = [];
    const highlighted: DxfEntity[] = [];

    originalData.entities.forEach((entity, idx) => {
      if (isEntityHighlighted(entity, idx, highlightSet)) {
        highlighted.push(entity);
      } else {
        nonHighlighted.push(entity);
      }
    });

    // 3. Draw non-highlighted entities (crisp dark slate on light studio canvas)
    for (const entity of nonHighlighted) {
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.1;
      ctx.fillStyle = 'transparent';
      drawEntity(ctx, entity, toCanvas, finalScale, false);
    }

    // 4. Draw highlighted entities on top
    for (const entity of highlighted) {
      ctx.strokeStyle = highlightColor;
      ctx.lineWidth = 2.4;
      ctx.fillStyle = 'rgba(2, 132, 199, 0.16)';
      drawEntity(ctx, entity, toCanvas, finalScale, true);
    }

    // 5. Draw MLEADER / LEADER arrows
    if (showTextEntities && originalData.leaderCallouts) {
      for (const leader of originalData.leaderCallouts) {
        drawLeaderCallout(ctx, leader, toCanvas);
      }
    }

    // 6. Draw decoded text entities on top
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

  useEffect(() => {
    render();
  }, [render]);

  useEffect(() => {
    let rafId: number | null = null;
    const scheduleRender = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        render();
      });
    };
    window.addEventListener('resize', scheduleRender);
    let resizeObserver: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      resizeObserver = new ResizeObserver(scheduleRender);
      resizeObserver.observe(containerRef.current);
    }
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleRender);
      resizeObserver?.disconnect();
    };
  }, [render]);

  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 0.9 : 1.1;
    setTransform((prev) => ({
      ...prev,
      scale: Math.max(0.15, Math.min(12, prev.scale * delta)),
    }));
  }, []);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      setIsDragging(true);
      dragStartRef.current = { x: e.clientX, y: e.clientY };
      transformStartRef.current = { offsetX: transform.offsetX, offsetY: transform.offsetY };
    },
    [transform.offsetX, transform.offsetY],
  );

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
    [isDragging],
  );

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
  }, []);

  const handleReset = useCallback(() => {
    setTransform({ scale: 1, offsetX: 0, offsetY: 0 });
  }, []);

  const handleZoomIn = useCallback(() => {
    setTransform((prev) => ({
      ...prev,
      scale: Math.min(12, prev.scale * 1.2),
    }));
  }, []);

  const handleZoomOut = useCallback(() => {
    setTransform((prev) => ({
      ...prev,
      scale: Math.max(0.15, prev.scale * 0.8),
    }));
  }, []);

  const excludedCount = originalData.excludedPolygons?.length || 0;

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
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
        }}
      />

      {/* Frosted Light Studio HUD Controls */}
      <Box
        sx={{
          position: 'absolute',
          top: 8,
          right: 8,
          display: 'flex',
          gap: 0.5,
          backgroundColor: 'rgba(255, 255, 255, 0.9)',
          backdropFilter: 'blur(6px)',
          border: '1px solid #e2e8f0',
          borderRadius: 1.5,
          padding: 0.5,
          boxShadow: '0 2px 6px rgba(15, 23, 42, 0.06)',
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
          maxWidth: 'calc(100% - 72px)',
          display: 'flex',
          flexWrap: 'wrap',
          columnGap: 1.25,
          rowGap: 0.25,
          backgroundColor: 'rgba(255, 255, 255, 0.92)',
          backdropFilter: 'blur(6px)',
          border: '1px solid #e2e8f0',
          padding: '3px 8px',
          borderRadius: 1.5,
          fontSize: '11px',
          boxShadow: '0 2px 6px rgba(15, 23, 42, 0.05)',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <Box
            sx={{
              width: 11,
              height: 11,
              backgroundColor: highlightColor,
              borderRadius: '2px',
            }}
          />
          <Typography variant="caption" sx={{ color: '#0f172a', fontWeight: 500 }}>
            Selected Part
          </Typography>
        </Box>
        {showTextEntities && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <Box
              sx={{
                width: 11,
                height: 11,
                backgroundColor: textColor,
                borderRadius: '2px',
              }}
            />
            <Typography variant="caption" sx={{ color: '#0f172a', fontWeight: 500 }}>
              CAD Notes ({originalData.textEntities?.length || 0})
            </Typography>
          </Box>
        )}
        {excludedCount > 0 && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <Box
              sx={{
                width: 12,
                height: 0,
                borderTop: '2px dashed #94a3b8',
              }}
            />
            <Typography variant="caption" sx={{ color: '#64748b' }}>
              Frame/BOM ({excludedCount})
            </Typography>
          </Box>
        )}
      </Box>

      {/* Zoom indicator */}
      <Box
        sx={{
          position: 'absolute',
          bottom: 8,
          right: 8,
          backgroundColor: 'rgba(255, 255, 255, 0.92)',
          border: '1px solid #e2e8f0',
          padding: '2px 8px',
          borderRadius: 1.5,
          fontSize: '11px',
          fontWeight: 600,
          color: '#475569',
        }}
      >
        {(transform.scale * 100).toFixed(0)}%
      </Box>
    </Box>
  );
}

function drawLeaderCallout(
  ctx: CanvasRenderingContext2D,
  leader: CadLeaderCallout,
  toCanvas: (x: number, y: number) => { x: number; y: number },
) {
  const tip = toCanvas(leader.arrowTip.x, leader.arrowTip.y);
  const tail = toCanvas(leader.tailPoint.x, leader.tailPoint.y);

  ctx.save();
  ctx.strokeStyle = '#0369a1';
  ctx.lineWidth = 1.25;
  ctx.setLineDash([3, 2]);
  ctx.beginPath();
  ctx.moveTo(tail.x, tail.y);
  if (leader.vertices && leader.vertices.length >= 2) {
    for (let i = leader.vertices.length - 1; i >= 0; i--) {
      const p = toCanvas(leader.vertices[i].x, leader.vertices[i].y);
      ctx.lineTo(p.x, p.y);
    }
  } else {
    ctx.lineTo(tip.x, tip.y);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Crisp arrowhead dot at target tip
  ctx.fillStyle = '#0369a1';
  ctx.beginPath();
  ctx.arc(tip.x, tip.y, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawEntity(
  ctx: CanvasRenderingContext2D,
  entity: DxfEntity,
  toCanvas: (x: number, y: number) => { x: number; y: number },
  scale: number,
  isHighlighted: boolean,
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
          if (prevVertex.bulge && prevVertex.bulge !== 0) {
            drawBulgeSegment(ctx, prevVertex, vertex, prevVertex.bulge, toCanvas, scale);
          } else {
            const p = toCanvas(vertex.x, vertex.y);
            ctx.lineTo(p.x, p.y);
          }
        }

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
          Math.hypot(entity.majorAxisEndPoint.x, entity.majorAxisEndPoint.y) * scale;
        const axisRatio = entity.axisRatio ?? 1;
        const minorRadius = majorRadius * axisRatio;
        const rotation = Math.atan2(entity.majorAxisEndPoint.y, entity.majorAxisEndPoint.x);
        ctx.ellipse(center.x, center.y, majorRadius, minorRadius, -rotation, 0, Math.PI * 2);
        if (isHighlighted) {
          ctx.fill();
        }
      }
      break;

    case 'SPLINE': {
      const points = entity.fitPoints || entity.controlPoints;
      if (points && points.length > 1) {
        const first = toCanvas(points[0].x, points[0].y);
        ctx.moveTo(first.x, first.y);
        if (points.length === 2) {
          const p = toCanvas(points[1].x, points[1].y);
          ctx.lineTo(p.x, p.y);
        } else {
          for (let i = 0; i < points.length - 2; i++) {
            const p1 = points[i + 1];
            const p2 = points[i + 2];
            const cp = toCanvas(p1.x, p1.y);
            const end = toCanvas((p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
            ctx.quadraticCurveTo(cp.x, cp.y, end.x, end.y);
          }
          const last = points[points.length - 1];
          const secondLast = points[points.length - 2];
          const cp = toCanvas(secondLast.x, secondLast.y);
          const end = toCanvas(last.x, last.y);
          ctx.quadraticCurveTo(cp.x, cp.y, end.x, end.y);
        }
      }
      break;
    }
  }

  ctx.stroke();
}

function drawBulgeSegment(
  ctx: CanvasRenderingContext2D,
  v0: { x: number; y: number; bulge?: number },
  v1: { x: number; y: number },
  bulge: number,
  toCanvas: (x: number, y: number) => { x: number; y: number },
  scale: number,
) {
  const angle = Math.atan(bulge) * 4;
  const dx = v1.x - v0.x;
  const dy = v1.y - v0.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6 || Math.abs(Math.sin(angle / 2)) < 1e-6) {
    const p = toCanvas(v1.x, v1.y);
    ctx.lineTo(p.x, p.y);
    return;
  }
  const radius = Math.abs(dist / (2 * Math.sin(angle / 2)));
  const centerAngle = Math.atan2(dy, dx) + (Math.PI / 2 - angle / 2);
  const cx = v0.x + radius * Math.cos(centerAngle);
  const cy = v0.y + radius * Math.sin(centerAngle);
  const center = toCanvas(cx, cy);
  const scaledRadius = radius * scale;
  const startAngle = Math.atan2(v0.y - cy, v0.x - cx);
  const endAngle = Math.atan2(v1.y - cy, v1.x - cx);
  ctx.arc(center.x, center.y, scaledRadius, -startAngle, -endAngle, bulge > 0);
}

function drawTextEntity(
  ctx: CanvasRenderingContext2D,
  textEntity: DxfTextEntity,
  toCanvas: (x: number, y: number) => { x: number; y: number },
  scale: number,
  textColor: string,
) {
  const pos = toCanvas(textEntity.position.x, textEntity.position.y);
  const lines = (textEntity.content || '').split('\n').filter((l) => l.trim().length > 0);
  if (lines.length === 0) return;

  ctx.save();
  ctx.translate(pos.x, pos.y);

  if (textEntity.rotation) {
    ctx.rotate((-textEntity.rotation * Math.PI) / 180);
  }

  const fontSize = Math.max(10, Math.min(18, textEntity.height * scale * 0.85));
  ctx.font = `600 ${fontSize}px system-ui, -apple-system, Arial, sans-serif`;

  const lineHeight = fontSize * 1.25;
  const maxWidth = Math.max(...lines.map((l) => ctx.measureText(l).width));
  const totalHeight = lines.length * lineHeight;
  const padX = 4;
  const padY = 2;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.strokeStyle = 'rgba(190, 18, 60, 0.25)';
  ctx.lineWidth = 1;
  ctx.fillRect(-padX, -totalHeight - padY, maxWidth + padX * 2, totalHeight + padY * 2);
  ctx.strokeRect(-padX, -totalHeight - padY, maxWidth + padX * 2, totalHeight + padY * 2);

  ctx.fillStyle = textColor;
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left';

  lines.forEach((line, idx) => {
    const y = -totalHeight + (idx + 1) * lineHeight;
    ctx.fillText(line, 0, y);
  });

  ctx.restore();
}
