/**
 * Part Viewer Component (Light Engineering Studio)
 *
 * Unified CNC part preview renderer used across:
 * - Single-part Upload preview (Photo-to-CAD, MiniCAD, QuickPart, STEP unfold, single DXF)
 * - Multi-part Upload Split Preview & Simple View
 * - DWG/DXF Inspector Modal
 * - Part Library PreviewDialog
 *
 * Uses shared `PART_RENDER_STYLE` + `drawPartPolygon`:
 * - Sheet body fill (`evenodd`, holes cut out): `#e8eef5`
 * - Outer contour: `#0f172a`
 * - Inner hole contours: `#dc2626` (red)
 * - Internal / bend lines: `#d97706` (dashed amber)
 */

import { useEffect, useRef, useState } from 'react';
import {
  Box,
  Typography,
  FormControlLabel,
  Checkbox,
  Tooltip,
  IconButton,
} from '@mui/material';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import type { PointTuple, BoundingBox, InternalLine } from '../../lib/dxf-converter/types';
import {
  PART_RENDER_STYLE,
  computePartPolygonBounds,
  drawPartPolygon,
  drawStudioBackground,
} from './partRenderStyle';

interface PartViewerProps {
  /** Exterior polygon points */
  exterior: PointTuple[];
  /** Hole polygons */
  holes?: PointTuple[][];
  /** Internal lines (bend lines, centerlines, etc.) */
  internalLines?: InternalLine[];
  /** Part bounding box */
  boundingBox?: BoundingBox;
  /** Part label/name */
  label?: string;
  /** Canvas width */
  width?: number;
  /** Canvas height */
  height?: number;
  /** Show dimensions badge */
  showDimensions?: boolean;
  /** Show hide internal lines toggle */
  showHideInternalToggle?: boolean;
  /** Enable interactive mouse-wheel zoom, drag pan, and reset view button */
  enableZoomPan?: boolean;
}

export default function PartViewer({
  exterior,
  holes = [],
  internalLines = [],
  boundingBox,
  label,
  width,
  height,
  showDimensions = true,
  showHideInternalToggle = true,
  enableZoomPan = false,
}: PartViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hideInternal, setHideInternal] = useState(false);
  const [viewport, setViewport] = useState({ offsetX: 0, offsetY: 0, scale: 1 });
  const isPanning = useRef(false);
  const lastMousePos = useRef({ x: 0, y: 0 });
  const isFluid = width === undefined || height === undefined;
  const [measuredSize, setMeasuredSize] = useState<{ w: number; h: number }>({
    w: width ?? 360,
    h: height ?? 300,
  });

  // Reset zoom/pan when geometry changes (avoid redundant state object when already reset)
  useEffect(() => {
    setViewport((prev) =>
      prev.offsetX === 0 && prev.offsetY === 0 && prev.scale === 1
        ? prev
        : { offsetX: 0, offsetY: 0, scale: 1 }
    );
  }, [exterior, holes, boundingBox]);

  // Measure container dynamically when explicit width/height are omitted
  useEffect(() => {
    if (!isFluid) return;
    const node = containerRef.current;
    if (!node) return;

    let rafId: number | null = null;
    const update = () => {
      const rect = node.getBoundingClientRect();
      const hasFooterBar =
        enableZoomPan ||
        (showHideInternalToggle && (holes.length > 0 || internalLines.length > 0));
      const reservedH = (label ? 24 : 0) + (hasFooterBar ? 32 : 0) + 12;
      const nextW = Math.min(1600, Math.max(180, Math.floor((width ?? rect.width) - 8)));
      const nextH = Math.min(1600, Math.max(160, Math.floor((height ?? rect.height) - reservedH)));
      setMeasuredSize((prev) =>
        Math.abs(prev.w - nextW) > 2 || Math.abs(prev.h - nextH) > 2
          ? { w: nextW, h: nextH }
          : prev
      );
    };
    const scheduleUpdate = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        update();
      });
    };

    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(scheduleUpdate);
      ro.observe(node);
      return () => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        ro.disconnect();
      };
    }
    window.addEventListener('resize', scheduleUpdate);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', scheduleUpdate);
    };
  }, [
    isFluid,
    width,
    height,
    label,
    showHideInternalToggle,
    enableZoomPan,
    holes.length,
    internalLines.length,
  ]);

  const effectiveWidth = width ?? measuredSize.w;
  const effectiveHeight = height ?? measuredSize.h;

  // Effective holes and internal lines based on toggle
  const effectiveHoles = hideInternal ? [] : holes;
  const effectiveInternalLines = hideInternal ? [] : internalLines;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || exterior.length === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bounds = computePartPolygonBounds(exterior, effectiveHoles, boundingBox);
    if (!bounds) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawStudioBackground(ctx, canvas.width, canvas.height);

    // Calculate scale to fit
    const padding = 22;
    const availableWidth = Math.max(20, canvas.width - padding * 2);
    const availableHeight = Math.max(20, canvas.height - padding * 2);
    const baseScale = Math.min(availableWidth / bounds.width, availableHeight / bounds.height) * 0.88;
    if (!Number.isFinite(baseScale) || baseScale <= 0) return;

    const finalScale = baseScale * (enableZoomPan ? viewport.scale : 1);
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;

    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    if (enableZoomPan) {
      ctx.translate(viewport.offsetX, viewport.offsetY);
    }
    ctx.scale(finalScale, -finalScale); // Flip Y axis
    ctx.translate(-centerX, -centerY);

    drawPartPolygon(ctx, {
      exterior,
      holes: effectiveHoles,
      internalLines: effectiveInternalLines,
      scale: finalScale,
      variant: 'viewer',
    });

    ctx.restore();

    // Draw dimensions pill if requested
    if (showDimensions) {
      const holeSuffix = holes.length > 0 ? ` • ${holes.length} lỗ` : '';
      const dimText = `${bounds.width.toFixed(1)} × ${bounds.height.toFixed(1)} mm${holeSuffix}`;
      ctx.font = '600 11px system-ui, -apple-system, Arial, sans-serif';
      const w = ctx.measureText(dimText).width + 14;
      ctx.fillStyle = PART_RENDER_STYLE.dimensionBg;
      ctx.fillRect((canvas.width - w) / 2, canvas.height - 22, w, 17);
      ctx.fillStyle = PART_RENDER_STYLE.dimensionText;
      ctx.textAlign = 'center';
      ctx.fillText(dimText, canvas.width / 2, canvas.height - 9);
    }
  }, [
    exterior,
    effectiveHoles,
    effectiveInternalLines,
    holes.length,
    boundingBox,
    showDimensions,
    effectiveWidth,
    effectiveHeight,
    enableZoomPan,
    viewport,
  ]);

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (!enableZoomPan) return;
    e.preventDefault();
    const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1;
    setViewport((prev) => {
      const nextScale = prev.scale * zoomFactor;
      if (nextScale < 0.2 || nextScale > 12) return prev;
      return { ...prev, scale: nextScale };
    });
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!enableZoomPan) return;
    isPanning.current = true;
    lastMousePos.current = { x: e.clientX, y: e.clientY };
    if (canvasRef.current) canvasRef.current.style.cursor = 'grabbing';
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!enableZoomPan || !isPanning.current) return;
    const dx = e.clientX - lastMousePos.current.x;
    const dy = e.clientY - lastMousePos.current.y;
    lastMousePos.current = { x: e.clientX, y: e.clientY };
    setViewport((prev) => ({
      ...prev,
      offsetX: prev.offsetX + dx,
      offsetY: prev.offsetY + dy,
    }));
  };

  const stopPanning = () => {
    if (!enableZoomPan) return;
    isPanning.current = false;
    if (canvasRef.current) canvasRef.current.style.cursor = 'grab';
  };

  const handleResetView = () => {
    setViewport({ offsetX: 0, offsetY: 0, scale: 1 });
  };

  if (exterior.length === 0) {
    return (
      <Box
        ref={containerRef}
        sx={{
          width: isFluid ? '100%' : effectiveWidth,
          height: isFluid ? '100%' : effectiveHeight,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#f5f5f5',
          borderRadius: 1,
        }}
      >
        <Typography color="text.secondary">No part data</Typography>
      </Box>
    );
  }

  const showToggle = showHideInternalToggle && (holes.length > 0 || internalLines.length > 0);
  const showFooterBar = enableZoomPan || showToggle;

  return (
    <Box
      ref={containerRef}
      data-testid="part-viewer"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        width: isFluid ? '100%' : 'auto',
        height: isFluid ? '100%' : 'auto',
        minWidth: 0,
        minHeight: 0,
      }}
    >
      {label && (
        <Typography variant="caption" color="text.secondary" sx={{ mb: 0.5 }}>
          {label}
        </Typography>
      )}
      <canvas
        ref={canvasRef}
        width={effectiveWidth}
        height={effectiveHeight}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={stopPanning}
        onMouseLeave={stopPanning}
        style={{
          border: '1px solid #e2e8f0',
          borderRadius: 4,
          backgroundColor: PART_RENDER_STYLE.viewerBg,
          maxWidth: '100%',
          cursor: enableZoomPan ? 'grab' : 'default',
        }}
      />
      {showFooterBar && (
        <Box
          sx={{
            mt: 0.5,
            width: isFluid ? '100%' : effectiveWidth,
            px: 0.5,
            display: 'flex',
            alignItems: 'center',
            justifyContent: enableZoomPan ? 'space-between' : 'center',
            gap: 1,
            flexWrap: 'wrap',
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
            {enableZoomPan && (
              <>
                <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                  <Box
                    sx={{
                      width: 10,
                      height: 10,
                      borderRadius: '2px',
                      bgcolor: PART_RENDER_STYLE.sheetFill,
                      border: `1.5px solid ${PART_RENDER_STYLE.exteriorStroke}`,
                    }}
                  />
                  <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.7rem' }}>
                    Biên ngoài
                  </Typography>
                </Box>
                {holes.length > 0 && (
                  <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                    <Box
                      sx={{
                        width: 10,
                        height: 10,
                        borderRadius: '50%',
                        bgcolor: '#ffffff',
                        border: `1.5px solid ${PART_RENDER_STYLE.holeStroke}`,
                      }}
                    />
                    <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.7rem' }}>
                      Lỗ cắt ({holes.length})
                    </Typography>
                  </Box>
                )}
                {internalLines.length > 0 && (
                  <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                    <Box
                      sx={{
                        width: 12,
                        height: 0,
                        borderTop: `1.5px dashed ${PART_RENDER_STYLE.internalLineStroke}`,
                      }}
                    />
                    <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.7rem' }}>
                      Nội bộ ({internalLines.length})
                    </Typography>
                  </Box>
                )}
              </>
            )}
            {showToggle && (
              <Tooltip title="Hide internal lines and holes">
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={hideInternal}
                      onChange={(e) => setHideInternal(e.target.checked)}
                      size="small"
                      sx={{ padding: '2px' }}
                    />
                  }
                  label={
                    <Typography variant="caption" sx={{ fontSize: '0.7rem' }}>
                      Hide internal ({holes.length + internalLines.length})
                    </Typography>
                  }
                  sx={{ m: 0 }}
                />
              </Tooltip>
            )}
          </Box>
          {enableZoomPan && (
            <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
              <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.7rem' }}>
                {(viewport.scale * 100).toFixed(0)}%
              </Typography>
              <Tooltip title="Reset view">
                <IconButton size="small" onClick={handleResetView} sx={{ p: 0.25 }}>
                  <RestartAltIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
}
