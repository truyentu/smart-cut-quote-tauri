import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Chip, Slider, Tooltip, Typography } from '@mui/material';
import StraightenIcon from '@mui/icons-material/Straighten';
import AddPhotoAlternateIcon from '@mui/icons-material/AddPhotoAlternate';
import EditIcon from '@mui/icons-material/Edit';
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutline';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import UndoIcon from '@mui/icons-material/Undo';
import RedoIcon from '@mui/icons-material/Redo';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import type {
  CadPrimitive,
  DetectedArucoMarker,
  HoleReportEntry,
  Point2D,
  PolylinePrimitive,
  RgbaImage,
  SlotPrimitive,
  TraceReport,
} from '../core/types';
import { rotatePrimitivesAround } from '../core/dxfWriter';
import { addManualCircleHole } from '../interactive/cadGeometryEdit';
import { probeMagneticEdgeSnap } from '../interactive/magneticEdgeSnap';
import {
  applyGripDrag,
  buildInteractiveGrips,
  hitTestInteractiveGrip,
  type InteractiveGrip,
} from '../interactive/interactiveGrips';

export type PreviewViewMode = 'overlay' | 'cad-only';
export type PhotoCanvasTheme = 'light' | 'dark';

const CANVAS_THEME_STORAGE_KEY = 'smartcut.photocad.canvasTheme';

function readInitialCanvasTheme(): PhotoCanvasTheme {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.getItem === 'function') {
      const saved = window.localStorage.getItem(CANVAS_THEME_STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    }
  } catch {
    // Ignore storage access restrictions
  }
  return 'light';
}

export interface PhotoOverlayCanvasProps {
  /** Ref-backed getter returning the pre-rendered rectified underlay canvas (zero typed-array props!) */
  getUnderlayCanvas: () => HTMLCanvasElement | null;
  /** Ref-backed getter returning the source/rectified RGBA image for <0.2 ms magnetic edge snap */
  getSourceImage?: () => RgbaImage | null;
  underlayRev: number;
  imgWidthPx: number;
  imgHeightPx: number;
  mmPerPx: number;
  detectedMarkers?: DetectedArucoMarker[];
  report: TraceReport | null;
  primitives: CadPrimitive[];
  holes: HoleReportEntry[];
  filename?: string;
  processing: boolean;
  errorMessage?: string;
  selectedHoleId: string | null;
  rulerActive: boolean;
  refP1?: Point2D;
  refP2?: Point2D;
  autoLevelDxf: boolean;
  /** Interactive refinement props (optional for backward compatibility) */
  editMode?: boolean;
  magneticSnap?: boolean;
  addHoleMode?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  hasManualEdits?: boolean;
  syncGroupHoles?: boolean;
  onSelectHole: (id: string | null) => void;
  onToggleRuler: () => void;
  onPickRulerPoints: (p1: Point2D, p2?: Point2D) => void;
  onDropFiles: (files: File[]) => void;
  onAddPhotosClick: () => void;
  onToggleEditMode?: () => void;
  onToggleMagneticSnap?: () => void;
  onToggleAddHoleMode?: () => void;
  onPreviewPrimitives?: (primitives: CadPrimitive[]) => void;
  onCommitPrimitives?: (
    beforePrims: CadPrimitive[],
    beforeReport: TraceReport,
    afterPrims: CadPrimitive[],
    selectFeatureId?: string | null
  ) => void;
  onDeleteSelectedHole?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onResetToAuto?: () => void;
}

interface ViewTransform {
  tx: number;
  ty: number;
  scale: number; // screen px per mm
}

interface GripDragSession {
  grip: InteractiveGrip;
  baselinePrimitives: CadPrimitive[];
  baselineReport: TraceReport;
  startWorldMm: Point2D;
  latestPrimitives: CadPrimitive[];
  changed: boolean;
}

interface LiveDragOverlay {
  primId: string;
  gripId: string;
  snapped: boolean;
  badgeText?: string;
  badgePosMm: Point2D;
}

interface AddHoleSession {
  centerMm: Point2D;
  radiusMm: number;
  snapped: boolean;
  snapPointMm?: Point2D;
}

function computeCutBboxMm(
  primitives: readonly CadPrimitive[]
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const expand = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  for (const p of primitives) {
    if (p.layer !== '0') continue;
    switch (p.type) {
      case 'LINE':
        expand(p.x1, p.y1);
        expand(p.x2, p.y2);
        break;
      case 'CIRCLE':
      case 'ARC':
        expand(p.cx - p.r, p.cy - p.r);
        expand(p.cx + p.r, p.cy + p.r);
        break;
      case 'SLOT': {
        const r = p.radius || p.width * 0.5;
        const halfS = Math.max(0, p.length * 0.5 - r);
        const rad = (p.angleDeg * Math.PI) / 180;
        const dx = Math.abs(Math.cos(rad)) * halfS + r;
        const dy = Math.abs(Math.sin(rad)) * halfS + r;
        expand(p.center.x - dx, p.center.y - dy);
        expand(p.center.x + dx, p.center.y + dy);
        break;
      }
      case 'POLYLINE':
        for (const v of p.vertices) expand(v.x, v.y);
        break;
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

function drawPolylinePath(ctx: CanvasRenderingContext2D, poly: PolylinePrimitive) {
  const pts = poly.vertices;
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  const segCount = poly.closed ? pts.length : pts.length - 1;
  for (let i = 0; i < segCount; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    const bulge = p1.bulge ?? 0;
    if (Math.abs(bulge) < 1e-5) {
      ctx.lineTo(p2.x, p2.y);
      continue;
    }
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const chord = Math.hypot(dx, dy);
    if (chord < 1e-6) continue;
    const absB = Math.abs(bulge);
    const r = (chord * (1 + bulge * bulge)) / (4 * absB);
    const mx = (p1.x + p2.x) * 0.5;
    const my = (p1.y + p2.y) * 0.5;
    const nx = -dy / chord;
    const ny = dx / chord;
    const centerDist = ((1 - bulge * bulge) / (4 * bulge)) * chord;
    const cx = mx + nx * centerDist;
    const cy = my + ny * centerDist;
    const a1 = Math.atan2(p1.y - cy, p1.x - cx);
    const a2 = Math.atan2(p2.y - cy, p2.x - cx);
    ctx.arc(cx, cy, r, a1, a2, bulge < 0);
  }
  if (poly.closed) ctx.closePath();
}

function drawSlotPath(ctx: CanvasRenderingContext2D, slot: SlotPrimitive) {
  const r = Math.max(0.05, slot.radius || slot.width * 0.5);
  const halfS = Math.max(0, slot.length * 0.5 - r);
  const rad = (slot.angleDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const nx = -uy;
  const ny = ux;
  const c1x = slot.center.x - ux * halfS;
  const c1y = slot.center.y - uy * halfS;
  const c2x = slot.center.x + ux * halfS;
  const c2y = slot.center.y + uy * halfS;
  const aTop = Math.atan2(ny, nx);
  const aBot = Math.atan2(-ny, -nx);

  ctx.beginPath();
  ctx.moveTo(c1x + nx * r, c1y + ny * r);
  ctx.lineTo(c2x + nx * r, c2y + ny * r);
  ctx.arc(c2x, c2y, r, aTop, aBot, true);
  ctx.lineTo(c1x - nx * r, c1y - ny * r);
  ctx.arc(c1x, c1y, r, aBot, aTop, true);
  ctx.closePath();
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rad: number
) {
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, rad);
  } else {
    ctx.rect(x, y, w, h);
  }
}

function drawPillText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  invScale: number,
  bg: string,
  border: string,
  fg: string,
  fontPx = 11
) {
  ctx.save();
  ctx.font = `600 ${fontPx * invScale}px Consolas, ui-monospace, monospace`;
  const metrics = ctx.measureText(text);
  const padX = 5 * invScale;
  const h = (fontPx + 5) * invScale;
  const w = metrics.width + padX * 2;
  const x = cx - w * 0.5;
  const y = cy - h * 0.5;
  const rad = 3 * invScale;

  drawRoundedRectPath(ctx, x, y, w, h, rad);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 0.85 * invScale;
  ctx.stroke();

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5 * invScale);
  ctx.restore();
}

function drawInteractiveGrip(
  ctx: CanvasRenderingContext2D,
  grip: InteractiveGrip,
  invScale: number,
  isHovered: boolean,
  isActive: boolean,
  isSnapped: boolean
) {
  const { x, y } = grip.positionMm;
  const accent = isSnapped ? '#fbbf24' : isActive ? '#fde047' : isHovered ? '#f8fafc' : null;

  ctx.save();
  ctx.translate(x, y);

  if (isHovered || isActive || isSnapped) {
    ctx.beginPath();
    ctx.arc(0, 0, 9.5 * invScale, 0, Math.PI * 2);
    ctx.fillStyle = isSnapped
      ? 'rgba(251, 191, 36, 0.28)'
      : 'rgba(34, 211, 238, 0.22)';
    ctx.fill();
  }

  switch (grip.kind) {
    case 'edge-offset': {
      const nx = grip.normalWorld?.x ?? 0;
      const ny = grip.normalWorld?.y ?? 1;
      const tangentAngle = Math.atan2(nx, -ny);
      ctx.rotate(tangentAngle);
      const pw = 11 * invScale;
      const ph = 5.5 * invScale;
      drawRoundedRectPath(ctx, -pw * 0.5, -ph * 0.5, pw, ph, 2.5 * invScale);
      ctx.fillStyle = isSnapped ? '#fbbf24' : isActive ? '#22d3ee' : '#0b111c';
      ctx.fill();
      ctx.strokeStyle = accent ?? '#22d3ee';
      ctx.lineWidth = 1.6 * invScale;
      ctx.stroke();
      break;
    }
    case 'fillet-radius': {
      const r = 6.0 * invScale;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r, 0);
      ctx.closePath();
      ctx.fillStyle = accent ?? '#f59e0b';
      ctx.fill();
      ctx.strokeStyle = '#0b0f16';
      ctx.lineWidth = 1.4 * invScale;
      ctx.stroke();
      break;
    }
    case 'corner-vertex': {
      const s = 7.2 * invScale;
      ctx.beginPath();
      ctx.rect(-s * 0.5, -s * 0.5, s, s);
      ctx.fillStyle = isSnapped ? '#fbbf24' : '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = accent ?? '#10b981';
      ctx.lineWidth = 1.5 * invScale;
      ctx.stroke();
      break;
    }
    case 'circle-center':
    case 'slot-center': {
      const r = 4.6 * invScale;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = '#0b111c';
      ctx.fill();
      ctx.strokeStyle = accent ?? '#38bdf8';
      ctx.lineWidth = 1.5 * invScale;
      ctx.stroke();
      const ch = 2.6 * invScale;
      ctx.beginPath();
      ctx.moveTo(-ch, 0);
      ctx.lineTo(ch, 0);
      ctx.moveTo(0, -ch);
      ctx.lineTo(0, ch);
      ctx.stroke();
      break;
    }
    case 'circle-rim':
    case 'slot-end':
    case 'slot-side': {
      const r = 4.2 * invScale;
      const baseColor = grip.kind === 'circle-rim' ? '#67e8f9' : '#e879f9';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = isSnapped ? '#fbbf24' : isActive ? baseColor : '#0b111c';
      ctx.fill();
      ctx.strokeStyle = accent ?? baseColor;
      ctx.lineWidth = 1.6 * invScale;
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}

export const PhotoOverlayCanvas: React.FC<PhotoOverlayCanvasProps> = ({
  getUnderlayCanvas,
  getSourceImage,
  underlayRev,
  imgWidthPx,
  imgHeightPx,
  mmPerPx,
  detectedMarkers,
  report,
  primitives,
  holes,
  filename,
  processing,
  errorMessage,
  selectedHoleId,
  rulerActive,
  refP1,
  refP2,
  autoLevelDxf,
  editMode = false,
  magneticSnap = true,
  addHoleMode = false,
  canUndo = false,
  canRedo = false,
  hasManualEdits = false,
  syncGroupHoles = true,
  onSelectHole,
  onToggleRuler,
  onPickRulerPoints,
  onDropFiles,
  onAddPhotosClick,
  onToggleEditMode,
  onToggleMagneticSnap,
  onToggleAddHoleMode,
  onPreviewPrimitives,
  onCommitPrimitives,
  onDeleteSelectedHole,
  onUndo,
  onRedo,
  onResetToAuto,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 640, height: 480 });
  const [viewMode, setViewMode] = useState<PreviewViewMode>('overlay');
  const [canvasTheme, setCanvasTheme] = useState<PhotoCanvasTheme>(readInitialCanvasTheme);
  const [underlayOpacity, setUnderlayOpacity] = useState(0.78);

  const handleToggleCanvasTheme = useCallback(() => {
    setCanvasTheme((prev) => {
      const next: PhotoCanvasTheme = prev === 'light' ? 'dark' : 'light';
      try {
        if (typeof window !== 'undefined' && typeof window.localStorage?.setItem === 'function') {
          window.localStorage.setItem(CANVAS_THEME_STORAGE_KEY, next);
        }
      } catch {
        // Ignore storage write restrictions
      }
      return next;
    });
  }, []);
  const [showDim, setShowDim] = useState(true);
  const [showSymmetry, setShowSymmetry] = useState(true);
  const [view, setView] = useState<ViewTransform>({ tx: 40, ty: 40, scale: 2.5 });
  const [fitScale, setFitScale] = useState(2.5);
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const gripDragRef = useRef<GripDragSession | null>(null);
  const addHoleDragRef = useRef<AddHoleSession | null>(null);
  const [hoveredGripId, setHoveredGripId] = useState<string | null>(null);
  const [liveDragOverlay, setLiveDragOverlay] = useState<LiveDragOverlay | null>(null);
  const [addHolePreview, setAddHolePreview] = useState<AddHoleSession | null>(null);
  const [cursorMm, setCursorMm] = useState<Point2D | null>(null);
  const [dropHover, setDropHover] = useState(false);

  const designIntent = report?.designIntent;
  const safeMmPerPx = mmPerPx > 0 ? mmPerPx : 0.15;
  const imgWmm = imgWidthPx * safeMmPerPx;
  const imgHmm = imgHeightPx * safeMmPerPx;
  const hasImage = imgWidthPx > 0 && imgHeightPx > 0;
  const showInteractiveTools = Boolean(
    onToggleEditMode || onToggleAddHoleMode || onUndo || onCommitPrimitives
  );

  // Clear in-progress drags if active file changes
  useEffect(() => {
    gripDragRef.current = null;
    addHoleDragRef.current = null;
    setLiveDragOverlay(null);
    setAddHolePreview(null);
    setHoveredGripId(null);
  }, [filename]);

  // Auto-switch to overlay mode when user activates addHoleMode or rulerActive
  useEffect(() => {
    if ((addHoleMode || rulerActive) && viewMode !== 'overlay') {
      setViewMode('overlay');
    }
  }, [addHoleMode, rulerActive, viewMode]);

  const interactiveGrips = useMemo(() => {
    if (!editMode || viewMode !== 'overlay' || addHoleMode || rulerActive) return [];
    return buildInteractiveGrips(primitives, designIntent?.datumAngleDeg ?? 0);
  }, [editMode, viewMode, addHoleMode, rulerActive, primitives, designIntent?.datumAngleDeg]);

  const displayData = useMemo(() => {
    if (viewMode === 'overlay') {
      return {
        prims: primitives,
        holesList: holes,
        bbox: report?.bboxMm ?? computeCutBboxMm(primitives),
      };
    }
    const datumDeg = autoLevelDxf ? (designIntent?.datumAngleDeg ?? 0) : 0;
    const rawBox = report?.bboxMm ?? computeCutBboxMm(primitives);
    if (!rawBox || Math.abs(datumDeg) <= 0.01) {
      return { prims: primitives, holesList: holes, bbox: rawBox };
    }
    const pivot: Point2D = {
      x: (rawBox.minX + rawBox.maxX) * 0.5,
      y: (rawBox.minY + rawBox.maxY) * 0.5,
    };
    const rotated = rotatePrimitivesAround(primitives, pivot, -datumDeg);
    const rad = (-datumDeg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const rotHoles = holes.map((h) => {
      const dx = h.cxMm - pivot.x;
      const dy = h.cyMm - pivot.y;
      return {
        ...h,
        cxMm: pivot.x + dx * c - dy * s,
        cyMm: pivot.y + dx * s + dy * c,
      };
    });
    return {
      prims: rotated,
      holesList: rotHoles,
      bbox: computeCutBboxMm(rotated),
    };
  }, [viewMode, primitives, holes, report?.bboxMm, autoLevelDxf, designIntent?.datumAngleDeg]);

  // Observe container resize (preserving jsdom/ResizeObserver fallback)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        setCanvasSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };
    updateSize();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateSize);
      return () => window.removeEventListener('resize', updateSize);
    }
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitView = useCallback(() => {
    const pad = 42;
    const availW = Math.max(80, canvasSize.width - pad * 2);
    const availH = Math.max(80, canvasSize.height - pad * 2);

    if (viewMode === 'cad-only' && displayData.bbox) {
      const bb = displayData.bbox;
      const bw = Math.max(5, bb.maxX - bb.minX);
      const bh = Math.max(5, bb.maxY - bb.minY);
      const nextScale = Math.min(availW / bw, availH / bh) * 0.88;
      const cx = (bb.minX + bb.maxX) * 0.5;
      const cy = (bb.minY + bb.maxY) * 0.5;
      setFitScale(nextScale);
      setView({
        scale: nextScale,
        tx: canvasSize.width * 0.5 - cx * nextScale,
        ty: canvasSize.height * 0.5 - cy * nextScale,
      });
      return;
    }

    if (imgWmm > 0 && imgHmm > 0) {
      const nextScale = Math.min(availW / imgWmm, availH / imgHmm);
      setFitScale(nextScale);
      setView({
        scale: nextScale,
        tx: (canvasSize.width - imgWmm * nextScale) * 0.5,
        ty: (canvasSize.height - imgHmm * nextScale) * 0.5,
      });
    }
  }, [canvasSize.width, canvasSize.height, viewMode, displayData.bbox, imgWmm, imgHmm]);

  const lastFitKeyRef = useRef('');
  useEffect(() => {
    const key = `${filename ?? ''}:${viewMode}:${imgWidthPx}x${imgHeightPx}:${safeMmPerPx.toFixed(4)}:${canvasSize.width}x${canvasSize.height}`;
    if ((imgWmm > 0 || displayData.bbox) && key !== lastFitKeyRef.current) {
      lastFitKeyRef.current = key;
      fitView();
    }
  }, [filename, viewMode, imgWidthPx, imgHeightPx, imgWmm, safeMmPerPx, displayData.bbox, canvasSize, fitView]);

  // Render canvas frame (60 FPS)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.floor(canvasSize.width * dpr));
    canvas.height = Math.max(1, Math.floor(canvasSize.height * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    const isDarkCanvas = canvasTheme === 'dark';
    const isBlueprint = viewMode === 'cad-only';
    const isLightSheet = !isDarkCanvas && isBlueprint;

    // Background
    ctx.fillStyle = isDarkCanvas ? '#0b0f16' : isBlueprint ? '#ffffff' : '#eef2f6';
    ctx.fillRect(0, 0, canvasSize.width, canvasSize.height);

    // Subtle CAD grid
    ctx.strokeStyle = isDarkCanvas
      ? '#161e2b'
      : isBlueprint
        ? '#e2e8f0'
        : 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    const gridStep = 28;
    for (let x = ((view.tx % gridStep) + gridStep) % gridStep; x < canvasSize.width; x += gridStep) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvasSize.height);
      ctx.stroke();
    }
    for (let y = ((view.ty % gridStep) + gridStep) % gridStep; y < canvasSize.height; y += gridStep) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvasSize.width, y);
      ctx.stroke();
    }

    const underlayCanvas = getUnderlayCanvas();
    if (!hasImage && displayData.prims.length === 0) {
      ctx.restore();
      return;
    }

    const invScale = 1 / Math.max(0.05, view.scale);
    ctx.translate(view.tx, view.ty);
    ctx.scale(view.scale, view.scale);

    // 1. Underlay image (overlay mode only)
    if (viewMode === 'overlay' && underlayCanvas && imgWmm > 0 && imgHmm > 0) {
      ctx.save();
      ctx.globalAlpha = underlayOpacity;
      ctx.drawImage(underlayCanvas, 0, 0, imgWmm, imgHmm);
      ctx.restore();
      if (!isDarkCanvas) {
        ctx.save();
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.0 * invScale;
        ctx.strokeRect(0, 0, imgWmm, imgHmm);
        ctx.restore();
      }
    }

    // 2. Detected ArUco marker quads (overlay mode)
    if (viewMode === 'overlay' && detectedMarkers && detectedMarkers.length > 0) {
      for (const m of detectedMarkers) {
        ctx.save();
        ctx.beginPath();
        m.corners.forEach((c, idx) => {
          const x = c.x * safeMmPerPx;
          const y = c.y * safeMmPerPx;
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.closePath();
        ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
        ctx.fill();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.6 * invScale;
        ctx.setLineDash([4 * invScale, 2 * invScale]);
        ctx.stroke();
        ctx.setLineDash([]);
        drawPillText(
          ctx,
          `ID ${m.id}`,
          m.center.x * safeMmPerPx,
          m.center.y * safeMmPerPx,
          invScale,
          'rgba(11,15,22,0.88)',
          '#f59e0b',
          '#fde68a',
          10
        );
        ctx.restore();
      }
    }

    // 3. [CUT] Layer 0 Primitives
    for (const prim of displayData.prims) {
      if (prim.layer !== '0') continue;
      const isOuter = prim.role === 'outer';
      const isSelected = prim.id === selectedHoleId;
      const isSnapHighlighted =
        liveDragOverlay !== null &&
        liveDragOverlay.snapped &&
        liveDragOverlay.primId === prim.id;

      const strokeColor = isSnapHighlighted
        ? isLightSheet
          ? '#d97706'
          : '#fbbf24'
        : isSelected
          ? isLightSheet
            ? '#d97706'
            : '#f59e0b'
          : isLightSheet
            ? isOuter
              ? '#1565c0'
              : prim.role === 'slot'
                ? '#c026d3'
                : '#0284c7'
            : isBlueprint
              ? isOuter
                ? '#f8fafc'
                : prim.role === 'slot'
                  ? '#e879f9'
                  : '#67e8f9'
              : isOuter
                ? '#10b981'
                : prim.role === 'slot'
                  ? '#e879f9'
                  : '#06b6d4';
      const fillColor = isSnapHighlighted
        ? 'rgba(251, 191, 36, 0.16)'
        : isSelected
          ? isLightSheet
            ? 'rgba(217, 119, 6, 0.14)'
            : 'rgba(245, 158, 11, 0.24)'
          : isBlueprint
            ? 'transparent'
            : isOuter
              ? 'rgba(16, 185, 129, 0.06)'
              : 'rgba(6, 182, 212, 0.10)';

      ctx.save();
      ctx.strokeStyle = strokeColor;
      ctx.fillStyle = fillColor;
      ctx.lineWidth = (isSnapHighlighted || isSelected ? 2.8 : isOuter ? 2.1 : 1.8) * invScale;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      if (prim.type === 'POLYLINE') {
        drawPolylinePath(ctx, prim);
        if (prim.closed && fillColor !== 'transparent') ctx.fill();
        ctx.stroke();
      } else if (prim.type === 'CIRCLE') {
        ctx.beginPath();
        ctx.arc(prim.cx, prim.cy, prim.r, 0, Math.PI * 2);
        if (fillColor !== 'transparent') ctx.fill();
        ctx.stroke();
        const ch = 2.6 * invScale;
        ctx.lineWidth = 0.9 * invScale;
        ctx.beginPath();
        ctx.moveTo(prim.cx - ch, prim.cy);
        ctx.lineTo(prim.cx + ch, prim.cy);
        ctx.moveTo(prim.cx, prim.cy - ch);
        ctx.lineTo(prim.cx, prim.cy + ch);
        ctx.stroke();
      } else if (prim.type === 'SLOT') {
        drawSlotPath(ctx, prim);
        if (fillColor !== 'transparent') ctx.fill();
        ctx.stroke();
      } else if (prim.type === 'LINE') {
        ctx.beginPath();
        ctx.moveTo(prim.x1, prim.y1);
        ctx.lineTo(prim.x2, prim.y2);
        ctx.stroke();
      } else if (prim.type === 'ARC') {
        ctx.beginPath();
        ctx.arc(
          prim.cx,
          prim.cy,
          prim.r,
          (prim.startAngleDeg * Math.PI) / 180,
          (prim.endAngleDeg * Math.PI) / 180,
          false
        );
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Symmetry centerline axis
    if (showSymmetry && designIntent?.symmetryApplied && displayData.bbox) {
      const bb = displayData.bbox;
      const center =
        viewMode === 'overlay' && designIntent.symmetryAxisCenterMm
          ? designIntent.symmetryAxisCenterMm
          : { x: (bb.minX + bb.maxX) * 0.5, y: (bb.minY + bb.maxY) * 0.5 };
      const datumDeg =
        viewMode === 'overlay'
          ? (designIntent.symmetryAxisAngleDeg ?? designIntent.datumAngleDeg)
          : autoLevelDxf
            ? 0
            : (designIntent.symmetryAxisAngleDeg ?? designIntent.datumAngleDeg);
      const rad = (datumDeg * Math.PI) / 180;
      const dirX = -Math.sin(rad);
      const dirY = Math.cos(rad);
      const halfSpan = Math.hypot(bb.maxX - bb.minX, bb.maxY - bb.minY) * 0.56;
      const x1 = center.x - dirX * halfSpan;
      const y1 = center.y - dirY * halfSpan;
      const x2 = center.x + dirX * halfSpan;
      const y2 = center.y + dirY * halfSpan;

      ctx.save();
      ctx.strokeStyle = isLightSheet ? '#dc2626' : '#f472b6';
      ctx.lineWidth = 1.25 * invScale;
      ctx.setLineDash([8 * invScale, 4 * invScale, 2 * invScale, 4 * invScale]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);
      drawPillText(
        ctx,
        'SYM',
        y1 <= y2 ? x1 : x2,
        Math.min(y1, y2) - 9 * invScale,
        invScale,
        isLightSheet ? 'rgba(255,255,255,0.95)' : 'rgba(11,15,22,0.88)',
        isLightSheet ? '#dc2626' : '#f472b6',
        isLightSheet ? '#b91c1c' : '#fbcfe8',
        9.5
      );
      ctx.restore();
    }

    // 5. [DIM] Overall W & H + Hole Callouts
    if (showDim && displayData.bbox) {
      const { minX, minY, maxX, maxY } = displayData.bbox;
      const wMm = report?.widthMm ?? maxX - minX;
      const hMm = report?.heightMm ?? maxY - minY;
      const offset = 18 * invScale;
      const tick = 4 * invScale;
      const dimTopY = minY - offset;
      const dimRightX = maxX + offset;

      const dimLineColor = isLightSheet ? '#64748b' : '#38bdf8';
      const dimPillBg = isLightSheet ? 'rgba(255,255,255,0.94)' : 'rgba(11,15,22,0.9)';
      const dimPillBorder = isLightSheet ? '#94a3b8' : '#38bdf8';
      const dimPillFg = isLightSheet ? '#0f172a' : '#e0f2fe';

      ctx.save();
      ctx.strokeStyle = dimLineColor;
      ctx.lineWidth = 1.0 * invScale;

      ctx.beginPath();
      ctx.moveTo(minX, minY - 3 * invScale);
      ctx.lineTo(minX, dimTopY - tick);
      ctx.moveTo(maxX, minY - 3 * invScale);
      ctx.lineTo(maxX, dimTopY - tick);
      ctx.moveTo(minX, dimTopY);
      ctx.lineTo(maxX, dimTopY);
      ctx.stroke();
      drawPillText(
        ctx,
        `W ${wMm.toFixed(1)} mm`,
        (minX + maxX) * 0.5,
        dimTopY,
        invScale,
        dimPillBg,
        dimPillBorder,
        dimPillFg,
        10.5
      );

      ctx.beginPath();
      ctx.moveTo(maxX + 3 * invScale, minY);
      ctx.lineTo(dimRightX + tick, minY);
      ctx.moveTo(maxX + 3 * invScale, maxY);
      ctx.lineTo(dimRightX + tick, maxY);
      ctx.moveTo(dimRightX, minY);
      ctx.lineTo(dimRightX, maxY);
      ctx.stroke();
      drawPillText(
        ctx,
        `H ${hMm.toFixed(1)} mm`,
        dimRightX + 42 * invScale,
        (minY + maxY) * 0.5,
        invScale,
        dimPillBg,
        dimPillBorder,
        dimPillFg,
        10.5
      );
      ctx.restore();

      for (const h of displayData.holesList) {
        const isSel = h.id === selectedHoleId;
        const label =
          h.kind === 'slot'
            ? `${(h.lengthMm ?? h.diameterMm).toFixed(1)}×${(h.widthMm ?? h.diameterMm).toFixed(1)}`
            : `Ø${h.diameterMm.toFixed(1)}`;
        const labelY = h.cyMm - Math.max(9 * invScale, h.diameterMm * 0.5 + 8 * invScale);
        drawPillText(
          ctx,
          label,
          h.cxMm,
          labelY,
          invScale,
          isSel
            ? isLightSheet
              ? '#fef3c7'
              : 'rgba(245, 158, 11, 0.94)'
            : isLightSheet
              ? 'rgba(255, 255, 255, 0.94)'
              : 'rgba(11, 15, 22, 0.86)',
          isSel
            ? isLightSheet
              ? '#d97706'
              : '#fef08a'
            : isLightSheet
              ? h.kind === 'slot'
                ? '#c026d3'
                : '#0284c7'
              : '#22d3ee',
          isSel
            ? isLightSheet
              ? '#92400e'
              : '#0b0f16'
            : isLightSheet
              ? '#0f172a'
              : '#cffafe',
          9.5
        );
      }
    }

    // 6. Interactive Grips (Overlay + Edit Mode)
    if (interactiveGrips.length > 0) {
      for (const g of interactiveGrips) {
        const isActive = liveDragOverlay?.gripId === g.id;
        const isHovered = hoveredGripId === g.id;
        const isSnapped = isActive && Boolean(liveDragOverlay?.snapped);
        drawInteractiveGrip(ctx, g, invScale, isHovered, isActive, isSnapped);
      }
    }

    // 7. Live Drag Magnetic Snap Target & Floating Dimension Pill
    if (liveDragOverlay) {
      const { badgePosMm, snapped, badgeText } = liveDragOverlay;
      if (snapped) {
        ctx.save();
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.6 * invScale;
        ctx.beginPath();
        ctx.arc(badgePosMm.x, badgePosMm.y, 7.5 * invScale, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (badgeText) {
        const displayBadge =
          snapped && !badgeText.includes('🧲') && !badgeText.includes('⊕')
            ? `${badgeText} 🧲`
            : badgeText;
        drawPillText(
          ctx,
          displayBadge,
          badgePosMm.x,
          badgePosMm.y - 20 * invScale,
          invScale,
          snapped ? 'rgba(43, 30, 6, 0.95)' : 'rgba(11, 15, 22, 0.94)',
          snapped ? '#fbbf24' : '#22d3ee',
          snapped ? '#fef08a' : '#ecfeff',
          11
        );
      }
    }

    // 8. Live `+ Thêm lỗ` Drag Preview
    if (viewMode === 'overlay' && addHolePreview) {
      const r = Math.max(0.5, addHolePreview.radiusMm || 5.0);
      const { x, y } = addHolePreview.centerMm;
      ctx.save();
      ctx.strokeStyle = addHolePreview.snapped ? '#fbbf24' : '#34d399';
      ctx.fillStyle = addHolePreview.snapped
        ? 'rgba(251, 191, 36, 0.16)'
        : 'rgba(16, 185, 129, 0.14)';
      ctx.lineWidth = 2.0 * invScale;
      ctx.setLineDash([5 * invScale, 3 * invScale]);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.arc(x, y, 3 * invScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      drawPillText(
        ctx,
        `Ø${(r * 2).toFixed(1)} mm${addHolePreview.snapped ? ' 🧲' : ''}`,
        x,
        y - r - 12 * invScale,
        invScale,
        'rgba(11,15,22,0.95)',
        addHolePreview.snapped ? '#fbbf24' : '#34d399',
        addHolePreview.snapped ? '#fef08a' : '#d1fae5',
        10.5
      );
    }

    // 9. 2-Point Caliper Ruler Overlay
    if (viewMode === 'overlay' && refP1) {
      const p1x = refP1.x * safeMmPerPx;
      const p1y = refP1.y * safeMmPerPx;
      ctx.save();
      if (refP2) {
        const p2x = refP2.x * safeMmPerPx;
        const p2y = refP2.y * safeMmPerPx;
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2.0 * invScale;
        ctx.setLineDash([6 * invScale, 3 * invScale]);
        ctx.beginPath();
        ctx.moveTo(p1x, p1y);
        ctx.lineTo(p2x, p2y);
        ctx.stroke();
        ctx.setLineDash([]);
        const distMm = Math.hypot(p2x - p1x, p2y - p1y);
        drawPillText(
          ctx,
          `${distMm.toFixed(1)} mm`,
          (p1x + p2x) * 0.5,
          (p1y + p2y) * 0.5 - 10 * invScale,
          invScale,
          'rgba(11,15,22,0.94)',
          '#f59e0b',
          '#fde68a',
          10
        );
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(p2x, p2y, 4 * invScale, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(p1x, p1y, 4 * invScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }, [
    canvasSize,
    view,
    viewMode,
    canvasTheme,
    getUnderlayCanvas,
    underlayRev,
    underlayOpacity,
    hasImage,
    detectedMarkers,
    displayData,
    imgWmm,
    imgHmm,
    safeMmPerPx,
    selectedHoleId,
    showDim,
    showSymmetry,
    designIntent,
    autoLevelDxf,
    report?.widthMm,
    report?.heightMm,
    interactiveGrips,
    hoveredGripId,
    liveDragOverlay,
    addHolePreview,
    refP1,
    refP2,
  ]);

  const screenToWorldMm = useCallback(
    (clientX: number, clientY: number): Point2D | null => {
      const el = containerRef.current;
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      return {
        x: (sx - view.tx) / view.scale,
        y: (sy - view.ty) / view.scale,
      };
    },
    [view]
  );

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!hasImage && displayData.prims.length === 0) return;
    e.preventDefault();
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    setView((prev) => {
      const nextScale = Math.max(0.2, Math.min(80, prev.scale * factor));
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        tx: sx - (sx - prev.tx) * ratio,
        ty: sy - (sy - prev.ty) * ratio,
      };
    });
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!hasImage && displayData.prims.length === 0) return;
    const worldMm = screenToWorldMm(e.clientX, e.clientY);

    // 1. 2-Point Caliper Ruler
    if (rulerActive && e.button === 0 && worldMm && hasImage) {
      if (viewMode !== 'overlay') setViewMode('overlay');
      const ptPx: Point2D = {
        x: Math.max(0, Math.min(imgWidthPx, worldMm.x / safeMmPerPx)),
        y: Math.max(0, Math.min(imgHeightPx, worldMm.y / safeMmPerPx)),
      };
      if (!refP1 || (refP1 && refP2)) {
        onPickRulerPoints(ptPx, undefined);
      } else {
        onPickRulerPoints(refP1, ptPx);
      }
      return;
    }

    // 2. `+ Thêm lỗ` Drag-Create Circle Hole
    if (addHoleMode && e.button === 0 && worldMm && report) {
      if (viewMode !== 'overlay') setViewMode('overlay');
      const session: AddHoleSession = {
        centerMm: { x: worldMm.x, y: worldMm.y },
        radiusMm: 0,
        snapped: false,
      };
      addHoleDragRef.current = session;
      setAddHolePreview(session);
      return;
    }

    // 3. Interactive Grip Hit-Test (Overlay + Edit Mode)
    if (
      editMode &&
      viewMode === 'overlay' &&
      e.button === 0 &&
      worldMm &&
      report &&
      interactiveGrips.length > 0
    ) {
      const hit = hitTestInteractiveGrip(interactiveGrips, worldMm, view.scale, 10);
      if (hit) {
        gripDragRef.current = {
          grip: hit,
          baselinePrimitives: primitives,
          baselineReport: report,
          startWorldMm: { x: worldMm.x, y: worldMm.y },
          latestPrimitives: primitives,
          changed: false,
        };
        const hitPrim = primitives.find((p) => p.id === hit.primId);
        if (hitPrim && hitPrim.role !== 'outer') {
          onSelectHole(hit.primId);
        }
        setLiveDragOverlay({
          primId: hit.primId,
          gripId: hit.id,
          snapped: false,
          badgeText: hit.label,
          badgePosMm: { x: hit.positionMm.x, y: hit.positionMm.y },
        });
        return;
      }
    }

    // 4. Select Inner Hole / Slot on click
    if (e.button === 0 && worldMm && displayData.holesList.length > 0) {
      let bestId: string | null = null;
      let bestDist = Infinity;
      for (const h of displayData.holesList) {
        const hitR = Math.max(h.diameterMm * 0.65, 8 / Math.max(0.2, view.scale));
        const d = Math.hypot(worldMm.x - h.cxMm, worldMm.y - h.cyMm);
        if (d <= hitR && d < bestDist) {
          bestDist = d;
          bestId = h.id;
        }
      }
      if (bestId) {
        onSelectHole(bestId === selectedHoleId ? null : bestId);
        return;
      }
    }

    // 5. Pan Viewport
    if (e.button === 0 || e.button === 1) {
      setDragging(true);
      dragStartRef.current = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty };
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const worldMm = screenToWorldMm(e.clientX, e.clientY);
    if (worldMm) setCursorMm(worldMm);

    // 1. Active `+ Thêm lỗ` drag
    const addSession = addHoleDragRef.current;
    if (addSession && worldMm) {
      const dx = worldMm.x - addSession.centerMm.x;
      const dy = worldMm.y - addSession.centerMm.y;
      let radiusMm = Math.hypot(dx, dy);
      let snapped = false;
      let snapPointMm: Point2D | undefined;

      if (magneticSnap && !e.altKey && radiusMm > 0.6) {
        const srcImg = getSourceImage?.() ?? null;
        if (srcImg) {
          const snap = probeMagneticEdgeSnap({
            image: srcImg,
            cursorWorldMm: worldMm,
            normalWorld: { x: dx / radiusMm, y: dy / radiusMm },
            mmPerPx: safeMmPerPx,
          });
          if (snap.snapped) {
            snapped = true;
            snapPointMm = snap.worldPointMm;
            radiusMm = Math.max(
              0.5,
              Math.hypot(
                snap.worldPointMm.x - addSession.centerMm.x,
                snap.worldPointMm.y - addSession.centerMm.y
              )
            );
          }
        }
      }

      const nextSession: AddHoleSession = {
        centerMm: addSession.centerMm,
        radiusMm,
        snapped,
        snapPointMm,
      };
      addHoleDragRef.current = nextSession;
      setAddHolePreview(nextSession);
      return;
    }

    // 2. Active Interactive Grip drag (stateless from mouseDown baselinePrimitives)
    const activeDrag = gripDragRef.current;
    if (activeDrag && worldMm) {
      const result = applyGripDrag({
        baselinePrimitives: activeDrag.baselinePrimitives,
        baselineReport: activeDrag.baselineReport,
        grip: activeDrag.grip,
        startWorldMm: activeDrag.startWorldMm,
        currentWorldMm: worldMm,
        shiftKey: e.shiftKey,
        altKey: e.altKey,
        magneticSnapEnabled: magneticSnap,
        sourceImage: getSourceImage?.() ?? null,
        mmPerPx: safeMmPerPx,
        syncGroupHoles,
      });

      activeDrag.latestPrimitives = result.primitives;
      activeDrag.changed = true;
      onPreviewPrimitives?.(result.primitives);
      setLiveDragOverlay({
        primId: activeDrag.grip.primId,
        gripId: activeDrag.grip.id,
        snapped: result.snapped,
        badgeText: result.liveBadgeText,
        badgePosMm: result.snapPointMm ?? { x: worldMm.x, y: worldMm.y },
      });
      return;
    }

    // 3. Pan Viewport (compute nextTx/nextTy synchronously BEFORE setView!)
    const start = dragStartRef.current;
    if (dragging && start) {
      const nextTx = start.tx + (e.clientX - start.x);
      const nextTy = start.ty + (e.clientY - start.y);
      setView((prev) => ({
        ...prev,
        tx: nextTx,
        ty: nextTy,
      }));
      return;
    }

    // 4. Hover Grip Highlight
    if (editMode && viewMode === 'overlay' && worldMm && interactiveGrips.length > 0) {
      const hit = hitTestInteractiveGrip(interactiveGrips, worldMm, view.scale, 10);
      const nextHover = hit?.id ?? null;
      if (nextHover !== hoveredGripId) {
        setHoveredGripId(nextHover);
      }
    } else if (hoveredGripId !== null) {
      setHoveredGripId(null);
    }
  };

  const finishInteraction = (commitAddHoleOnZeroRadius: boolean) => {
    const addSession = addHoleDragRef.current;
    if (addSession) {
      addHoleDragRef.current = null;
      setAddHolePreview(null);
      if (report && (commitAddHoleOnZeroRadius || addSession.radiusMm >= 0.8)) {
        const finalRadius = addSession.radiusMm >= 0.8 ? addSession.radiusMm : 5.0;
        const { primitives: nextPrims, newHoleId } = addManualCircleHole(
          primitives,
          addSession.centerMm.x,
          addSession.centerMm.y,
          finalRadius
        );
        onCommitPrimitives?.(primitives, report, nextPrims, newHoleId);
      }
    }

    const activeDrag = gripDragRef.current;
    if (activeDrag) {
      gripDragRef.current = null;
      setLiveDragOverlay(null);
      if (activeDrag.changed) {
        onCommitPrimitives?.(
          activeDrag.baselinePrimitives,
          activeDrag.baselineReport,
          activeDrag.latestPrimitives
        );
      }
    }

    setDragging(false);
    dragStartRef.current = null;
  };

  const handleMouseUp = () => finishInteraction(true);
  const handleMouseLeave = () => finishInteraction(false);

  const zoomBy = (factor: number) => {
    const cx = canvasSize.width * 0.5;
    const cy = canvasSize.height * 0.5;
    setView((prev) => {
      const nextScale = Math.max(0.2, Math.min(80, prev.scale * factor));
      const ratio = nextScale / prev.scale;
      return {
        scale: nextScale,
        tx: cx - (cx - prev.tx) * ratio,
        ty: cy - (cy - prev.ty) * ratio,
      };
    });
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDropHover(false);
    const dropped = Array.from(e.dataTransfer.files || []).filter(
      (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name)
    );
    if (dropped.length > 0) {
      onDropFiles(dropped);
    }
  };

  const rulerDistPx = refP1 && refP2 ? Math.hypot(refP2.x - refP1.x, refP2.y - refP1.y) : null;
  const canDeleteSelected = Boolean(
    selectedHoleId && primitives.some((p) => p.id === selectedHoleId && p.role !== 'outer')
  );

  const viewportCursor =
    rulerActive || addHoleMode
      ? 'crosshair'
      : liveDragOverlay
        ? 'grabbing'
        : hoveredGripId
          ? 'move'
          : dragging
            ? 'grabbing'
            : 'grab';

  return (
    <Box
      data-testid="photo-overlay-canvas-pane"
      data-canvas-theme={canvasTheme}
      onDragOver={(e) => {
        e.preventDefault();
        setDropHover(true);
      }}
      onDragLeave={() => setDropHover(false)}
      onDrop={handleDrop}
      sx={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        bgcolor: canvasTheme === 'dark' ? '#0b0f16' : '#f8fafc',
        position: 'relative',
      }}
    >
      {/* Canvas Toolbar (flexWrap: wrap so zero buttons clip on <=1080px portrait viewports) */}
      <Box
        sx={{
          minHeight: 38,
          py: 0.5,
          px: 1.25,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 0.75,
          bgcolor: '#f8f9fa',
          borderBottom: '1px solid #e0e0e0',
          flexShrink: 0,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.65, minWidth: 0 }}>
          <Box
            sx={{
              display: 'inline-flex',
              flexShrink: 0,
              borderRadius: 1,
              border: '1px solid #cbd5e1',
              bgcolor: '#ffffff',
              overflow: 'hidden',
            }}
          >
            <Button
              size="small"
              onClick={() => setViewMode('overlay')}
              sx={{
                fontSize: '11px',
                py: 0.2,
                px: 0.9,
                minWidth: 0,
                borderRadius: 0,
                textTransform: 'none',
                whiteSpace: 'nowrap',
                fontWeight: viewMode === 'overlay' ? 700 : 500,
                bgcolor: viewMode === 'overlay' ? '#e3f2fd' : '#ffffff',
                color: viewMode === 'overlay' ? '#0d47a1' : '#475569',
                '&:hover': { bgcolor: viewMode === 'overlay' ? '#dbeafe' : '#eef2f6' },
              }}
            >
              Ảnh gốc + Viền CAD
            </Button>
            <Button
              size="small"
              onClick={() => setViewMode('cad-only')}
              sx={{
                fontSize: '11px',
                py: 0.2,
                px: 0.9,
                minWidth: 0,
                borderRadius: 0,
                borderLeft: '1px solid #cbd5e1',
                textTransform: 'none',
                whiteSpace: 'nowrap',
                fontWeight: viewMode === 'cad-only' ? 700 : 500,
                bgcolor: viewMode === 'cad-only' ? '#e3f2fd' : '#ffffff',
                color: viewMode === 'cad-only' ? '#0d47a1' : '#475569',
                '&:hover': { bgcolor: viewMode === 'cad-only' ? '#dbeafe' : '#eef2f6' },
              }}
            >
              Bản vẽ 2D sạch
            </Button>
          </Box>

          <Chip
            size="small"
            label="[DIM]"
            onClick={() => setShowDim((v) => !v)}
            sx={{
              height: 22,
              fontSize: '10.5px',
              fontWeight: 600,
              fontFamily: 'Consolas, ui-monospace, monospace',
              bgcolor: showDim ? '#e3f2fd' : '#ffffff',
              color: showDim ? '#1565c0' : '#64748b',
              border: `1px solid ${showDim ? '#90caf9' : '#cbd5e1'}`,
            }}
          />

          <Chip
            size="small"
            label="SYM"
            onClick={() => setShowSymmetry((v) => !v)}
            sx={{
              height: 22,
              fontSize: '10.5px',
              fontWeight: 600,
              fontFamily: 'Consolas, ui-monospace, monospace',
              bgcolor: showSymmetry ? '#fce7f3' : '#ffffff',
              color: showSymmetry ? '#be185d' : '#64748b',
              border: `1px solid ${showSymmetry ? '#f9a8d4' : '#cbd5e1'}`,
            }}
          />

          {viewMode === 'overlay' && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6, ml: 0.25, width: 92 }}>
              <Typography variant="caption" sx={{ fontSize: '10.5px', color: '#475569', whiteSpace: 'nowrap', fontWeight: 500 }}>
                Ảnh
              </Typography>
              <Slider
                size="small"
                min={0}
                max={1}
                step={0.05}
                value={underlayOpacity}
                onChange={(_, v) => setUnderlayOpacity(Number(v))}
                aria-label="Độ mờ ảnh nền"
                sx={{ color: '#1976d2', py: 0 }}
              />
            </Box>
          )}
        </Box>

        {/* Interactive Editing, Canvas Sáng/Tối & Zoom Controls */}
        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.5 }}>
          {showInteractiveTools && (
            <>
              {onToggleEditMode && (
                <Tooltip title="Bật/tắt kéo điểm neo tinh chỉnh viền, góc bo R, lỗ & rãnh (giữ 90° & G1)">
                  <span>
                    <Button
                      size="small"
                      variant="outlined"
                      disabled={!report}
                      data-testid="photo-edit-mode-btn"
                      startIcon={<EditIcon sx={{ fontSize: 13 }} />}
                      onClick={() => {
                        if (!editMode && viewMode !== 'overlay') setViewMode('overlay');
                        onToggleEditMode();
                      }}
                      sx={{
                        fontSize: '11px',
                        py: 0.15,
                        px: 0.85,
                        minWidth: 0,
                        textTransform: 'none',
                        whiteSpace: 'nowrap',
                        fontWeight: editMode ? 600 : 500,
                        borderColor: editMode ? '#1976d2' : '#cbd5e1',
                        bgcolor: editMode ? '#e3f2fd' : '#ffffff',
                        color: editMode ? '#0d47a1' : '#334155',
                        '&:hover': { bgcolor: editMode ? '#dbeafe' : '#eef2f6', borderColor: '#1976d2' },
                      }}
                    >
                      Sửa viền
                    </Button>
                  </span>
                </Tooltip>
              )}

              {onToggleMagneticSnap && (
                <Tooltip title="Hút mép từ tính theo tương phản ảnh gốc (±8 px). Giữ phím Alt để tắt tạm lúc kéo.">
                  <span>
                    <Button
                      size="small"
                      variant="outlined"
                      disabled={!hasImage}
                      data-testid="photo-magnetic-snap-btn"
                      onClick={onToggleMagneticSnap}
                      sx={{
                        fontSize: '11px',
                        py: 0.15,
                        px: 0.8,
                        minWidth: 0,
                        textTransform: 'none',
                        whiteSpace: 'nowrap',
                        fontWeight: magneticSnap ? 600 : 500,
                        borderColor: magneticSnap ? '#d97706' : '#cbd5e1',
                        bgcolor: magneticSnap ? '#fef3c7' : '#ffffff',
                        color: magneticSnap ? '#b45309' : '#475569',
                        '&:hover': { bgcolor: magneticSnap ? '#fde68a' : '#eef2f6' },
                      }}
                    >
                      🧲 Hút mép
                    </Button>
                  </span>
                </Tooltip>
              )}

              {onToggleAddHoleMode && (
                <Tooltip title="Nhấp tâm và kéo ra mép lỗ tròn mới (hoặc nhấp đơn tạo Ø10 mm)">
                  <span>
                    <Button
                      size="small"
                      variant="outlined"
                      disabled={!report}
                      data-testid="photo-add-hole-btn"
                      startIcon={<AddCircleOutlineIcon sx={{ fontSize: 13 }} />}
                      onClick={() => {
                        if (!addHoleMode && viewMode !== 'overlay') setViewMode('overlay');
                        onToggleAddHoleMode();
                      }}
                      sx={{
                        fontSize: '11px',
                        py: 0.15,
                        px: 0.8,
                        minWidth: 0,
                        textTransform: 'none',
                        whiteSpace: 'nowrap',
                        fontWeight: addHoleMode ? 600 : 500,
                        borderColor: addHoleMode ? '#16a34a' : '#cbd5e1',
                        bgcolor: addHoleMode ? '#dcfce7' : '#ffffff',
                        color: addHoleMode ? '#15803d' : '#334155',
                        '&:hover': { bgcolor: addHoleMode ? '#bbf7d0' : '#eef2f6' },
                      }}
                    >
                      + Thêm lỗ
                    </Button>
                  </span>
                </Tooltip>
              )}

              {onDeleteSelectedHole && (
                <Tooltip title="Xóa lỗ/rãnh đang chọn (Delete)">
                  <span>
                    <Button
                      size="small"
                      variant="outlined"
                      disabled={!canDeleteSelected}
                      data-testid="photo-delete-hole-btn"
                      onClick={onDeleteSelectedHole}
                      sx={{
                        minWidth: 26,
                        px: 0.55,
                        py: 0.15,
                        bgcolor: canDeleteSelected ? '#fef2f2' : '#ffffff',
                        borderColor: canDeleteSelected ? '#f87171' : '#e2e8f0',
                        color: canDeleteSelected ? '#dc2626' : '#94a3b8',
                      }}
                    >
                      <DeleteOutlineIcon sx={{ fontSize: 15 }} />
                    </Button>
                  </span>
                </Tooltip>
              )}

              {onUndo && (
                <Tooltip title="Hoàn tác (Ctrl+Z)">
                  <span>
                    <Button
                      size="small"
                      variant="outlined"
                      disabled={!canUndo}
                      data-testid="photo-undo-btn"
                      onClick={onUndo}
                      sx={{
                        minWidth: 26,
                        px: 0.5,
                        py: 0.15,
                        bgcolor: '#ffffff',
                        borderColor: '#cbd5e1',
                        color: '#334155',
                        '&:hover': { bgcolor: '#eef2f6' },
                      }}
                    >
                      <UndoIcon sx={{ fontSize: 15 }} />
                    </Button>
                  </span>
                </Tooltip>
              )}

              {onRedo && (
                <Tooltip title="Làm lại (Ctrl+Y)">
                  <span>
                    <Button
                      size="small"
                      variant="outlined"
                      disabled={!canRedo}
                      data-testid="photo-redo-btn"
                      onClick={onRedo}
                      sx={{
                        minWidth: 26,
                        px: 0.5,
                        py: 0.15,
                        bgcolor: '#ffffff',
                        borderColor: '#cbd5e1',
                        color: '#334155',
                        '&:hover': { bgcolor: '#eef2f6' },
                      }}
                    >
                      <RedoIcon sx={{ fontSize: 15 }} />
                    </Button>
                  </span>
                </Tooltip>
              )}

              {onResetToAuto && hasManualEdits && (
                <Tooltip title="Khôi phục biên dạng dò tự động ban đầu">
                  <Button
                    size="small"
                    variant="outlined"
                    data-testid="photo-reset-auto-btn"
                    startIcon={<RestartAltIcon sx={{ fontSize: 14 }} />}
                    onClick={onResetToAuto}
                    sx={{
                      fontSize: '10.5px',
                      py: 0.15,
                      px: 0.75,
                      minWidth: 0,
                      textTransform: 'none',
                      whiteSpace: 'nowrap',
                      fontWeight: 600,
                      bgcolor: '#fffbeb',
                      borderColor: '#f59e0b',
                      color: '#b45309',
                      '&:hover': { bgcolor: '#fef3c7' },
                    }}
                  >
                    Khôi phục Auto
                  </Button>
                </Tooltip>
              )}
            </>
          )}

          <Button
            size="small"
            variant="outlined"
            disabled={!hasImage}
            startIcon={<StraightenIcon sx={{ fontSize: 14 }} />}
            onClick={() => {
              if (viewMode !== 'overlay') setViewMode('overlay');
              onToggleRuler();
            }}
            sx={{
              fontSize: '11px',
              py: 0.15,
              px: 0.85,
              minWidth: 0,
              textTransform: 'none',
              whiteSpace: 'nowrap',
              fontWeight: rulerActive ? 600 : 500,
              borderColor: rulerActive ? '#d97706' : '#cbd5e1',
              bgcolor: rulerActive ? '#fef3c7' : '#ffffff',
              color: rulerActive ? '#b45309' : '#334155',
              '&:hover': { bgcolor: rulerActive ? '#fde68a' : '#eef2f6' },
            }}
          >
            {rulerActive ? 'Đang đo 2 điểm' : 'Đo 2 điểm'}
          </Button>

          <Tooltip title="Chuyển nền bản vẽ giữa Sáng và Tối">
            <Button
              size="small"
              variant="outlined"
              data-testid="photo-canvas-theme-toggle"
              aria-label="Đổi nền bản vẽ Sáng / Tối"
              onClick={handleToggleCanvasTheme}
              sx={{
                fontSize: '11px',
                py: 0.15,
                px: 0.8,
                minWidth: 0,
                textTransform: 'none',
                whiteSpace: 'nowrap',
                fontWeight: 600,
                borderColor: canvasTheme === 'dark' ? '#334155' : '#cbd5e1',
                bgcolor: canvasTheme === 'dark' ? '#1e293b' : '#ffffff',
                color: canvasTheme === 'dark' ? '#f8fafc' : '#334155',
                '&:hover': {
                  bgcolor: canvasTheme === 'dark' ? '#334155' : '#eef2f6',
                  borderColor: canvasTheme === 'dark' ? '#475569' : '#94a3b8',
                },
              }}
            >
              {canvasTheme === 'light' ? '☀ Sáng' : '🌙 Tối'}
            </Button>
          </Tooltip>

          <Button
            size="small"
            variant="outlined"
            onClick={() => zoomBy(1 / 1.25)}
            sx={{
              minWidth: 24,
              px: 0.5,
              py: 0.15,
              bgcolor: '#ffffff',
              borderColor: '#cbd5e1',
              color: '#334155',
              fontSize: '12px',
              '&:hover': { bgcolor: '#eef2f6' },
            }}
          >
            −
          </Button>
          <Button
            size="small"
            variant="outlined"
            onClick={fitView}
            sx={{
              minWidth: 32,
              px: 0.65,
              py: 0.15,
              bgcolor: '#ffffff',
              borderColor: '#cbd5e1',
              color: '#334155',
              fontSize: '11px',
              textTransform: 'none',
              '&:hover': { bgcolor: '#eef2f6' },
            }}
          >
            Fit
          </Button>
          <Button
            size="small"
            variant="outlined"
            onClick={() => zoomBy(1.25)}
            sx={{
              minWidth: 24,
              px: 0.5,
              py: 0.15,
              bgcolor: '#ffffff',
              borderColor: '#cbd5e1',
              color: '#334155',
              fontSize: '12px',
              '&:hover': { bgcolor: '#eef2f6' },
            }}
          >
            +
          </Button>
        </Box>
      </Box>

      {/* Main Viewport */}
      <Box
        ref={containerRef}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseLeave}
        sx={{
          flex: 1,
          minHeight: 0,
          position: 'relative',
          overflow: 'hidden',
          userSelect: 'none',
          cursor: viewportCursor,
          outline: dropHover ? '2px dashed #1976d2' : 'none',
          outlineOffset: -4,
        }}
      >
        <canvas
          ref={canvasRef}
          style={{ width: '100%', height: '100%', display: 'block' }}
        />

        {addHoleMode && !rulerActive && (
          <Box
            sx={{
              position: 'absolute',
              top: 10,
              left: '50%',
              transform: 'translateX(-50%)',
              px: 1.5,
              py: 0.55,
              borderRadius: 1.5,
              bgcolor: 'rgba(255,255,255,0.96)',
              border: '1px solid #16a34a',
              color: '#14532d',
              boxShadow: '0 4px 12px rgba(15,23,42,0.12)',
              fontSize: '11.5px',
              fontWeight: 500,
              display: 'flex',
              alignItems: 'center',
              gap: 1.25,
              zIndex: 10,
              whiteSpace: 'nowrap',
            }}
          >
            <span>
              Chế độ + Thêm lỗ: Nhấp tâm lỗ và kéo ra tới mép (nhấp đơn tạo Ø10 mm · giữ Alt tắt Hút mép)
            </span>
            {onToggleAddHoleMode && (
              <Button
                size="small"
                variant="outlined"
                onClick={onToggleAddHoleMode}
                sx={{ minWidth: 0, py: 0, px: 0.9, fontSize: '11px', color: '#15803d', borderColor: '#16a34a', textTransform: 'none', fontWeight: 600 }}
              >
                Xong
              </Button>
            )}
          </Box>
        )}

        {rulerActive && (
          <Box
            sx={{
              position: 'absolute',
              top: 10,
              left: '50%',
              transform: 'translateX(-50%)',
              px: 1.5,
              py: 0.6,
              borderRadius: 1.5,
              bgcolor: 'rgba(255,255,255,0.96)',
              border: '1px solid #d97706',
              color: '#78350f',
              boxShadow: '0 4px 12px rgba(15,23,42,0.12)',
              fontSize: '12px',
              fontWeight: 500,
              display: 'flex',
              alignItems: 'center',
              gap: 1.25,
              zIndex: 10,
            }}
          >
            <span>
              {!refP1
                ? 'Nhấp Điểm 1 trên cạnh đã biết chiều dài…'
                : !refP2
                  ? 'Nhấp Điểm 2 để hoàn tất đoạn đo thước kẹp…'
                  : `Khoảng đo: ${rulerDistPx?.toFixed(1)} px (${((rulerDistPx ?? 0) * safeMmPerPx).toFixed(1)} mm) — nhập số mm thực bên phải`}
            </span>
            <Button
              size="small"
              variant="outlined"
              onClick={onToggleRuler}
              sx={{ minWidth: 0, py: 0, px: 0.9, fontSize: '11px', color: '#b45309', borderColor: '#d97706', textTransform: 'none', fontWeight: 600 }}
            >
              Xong
            </Button>
          </Box>
        )}

        {processing && (
          <Box
            sx={{
              position: 'absolute',
              bottom: 12,
              left: 12,
              px: 1.25,
              py: 0.5,
              borderRadius: 1,
              bgcolor: 'rgba(255,255,255,0.96)',
              border: '1px solid #1976d2',
              color: '#1565c0',
              boxShadow: '0 4px 12px rgba(15,23,42,0.12)',
              fontFamily: 'Consolas, ui-monospace, monospace',
              fontSize: '11px',
              fontWeight: 600,
            }}
          >
            Đang dò biên HALCON v3 &amp; giải PlaneGCS…
          </Box>
        )}

        {errorMessage && !processing && (
          <Box
            sx={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              p: 3,
              bgcolor: canvasTheme === 'dark' ? 'rgba(9, 13, 19, 0.78)' : 'rgba(248, 250, 252, 0.86)',
            }}
          >
            <Box
              sx={{
                maxWidth: 440,
                p: 2.5,
                borderRadius: 2,
                bgcolor: '#ffffff',
                border: '1px solid #fca5a5',
                boxShadow: '0 10px 30px rgba(15, 23, 42, 0.12)',
                color: '#334155',
                textAlign: 'center',
              }}
            >
              <Typography variant="subtitle2" sx={{ mb: 0.75, fontWeight: 700, color: '#b91c1c' }}>
                Không thể xử lý ảnh này
              </Typography>
              <Typography variant="body2" sx={{ fontSize: '12.5px', lineHeight: 1.5, color: '#475569' }}>
                {errorMessage}
              </Typography>
            </Box>
          </Box>
        )}

        {!hasImage && !processing && !errorMessage && (
          <Box
            sx={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              p: 3,
            }}
          >
            <Box
              sx={{
                maxWidth: 440,
                p: 3,
                borderRadius: 2,
                bgcolor: 'rgba(255, 255, 255, 0.96)',
                border: '1px dashed #94a3b8',
                boxShadow: '0 8px 24px rgba(15, 23, 42, 0.08)',
                textAlign: 'center',
              }}
            >
              <Typography variant="subtitle1" sx={{ fontWeight: 700, color: '#0f172a', mb: 0.75 }}>
                Nhập ảnh chụp phôi để chuyển sang CAD 2D
              </Typography>
              <Typography variant="body2" sx={{ color: '#475569', mb: 2, fontSize: '12.5px' }}>
                Kéo-thả 1 hoặc nhiều ảnh vào đây, bấm nút chọn file bên dưới, hoặc bấm{' '}
                <code>Ctrl+V</code> để dán trực tiếp ảnh khách gửi qua Zalo PC.
              </Typography>
              <Button
                variant="contained"
                startIcon={<AddPhotoAlternateIcon />}
                onClick={onAddPhotosClick}
                sx={{
                  bgcolor: '#1976d2',
                  color: '#ffffff',
                  textTransform: 'none',
                  fontWeight: 600,
                  boxShadow: 'none',
                  '&:hover': { bgcolor: '#1565c0', boxShadow: 'none' },
                }}
              >
                Chọn ảnh phôi (.jpg, .png, .webp, .heic)
              </Button>
            </Box>
          </Box>
        )}
      </Box>

      {/* Bottom Status Strip */}
      <Box
        sx={{
          minHeight: 24,
          py: 0.25,
          px: 1.25,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 1,
          bgcolor: '#f8f9fa',
          borderTop: '1px solid #e0e0e0',
          fontFamily: 'Consolas, ui-monospace, monospace',
          fontSize: '10.5px',
          color: '#475569',
          flexShrink: 0,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.25, minWidth: 0 }}>
          <span style={{ color: '#1e293b', fontWeight: 600 }}>{filename ?? 'Chưa chọn ảnh'}</span>
          {hasImage && (
            <span>
              {imgWidthPx}×{imgHeightPx} px
            </span>
          )}
          {hasImage && <span>{safeMmPerPx.toFixed(4)} mm/px</span>}
          {designIntent && (
            <span style={{ color: designIntent.solverUsed === 'planegcs' ? '#15803d' : '#b45309', fontWeight: 600 }}>
              {designIntent.solverUsed === 'planegcs' ? 'PlaneGCS WASM' : 'Analytic'}
            </span>
          )}
          {editMode && viewMode === 'overlay' && interactiveGrips.length > 0 && (
            <span style={{ color: '#0369a1' }}>
              Kéo điểm neo để tinh chỉnh · Alt tắt Hút mép
            </span>
          )}
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
          {cursorMm && (
            <span>
              X:{cursorMm.x.toFixed(1)} Y:{cursorMm.y.toFixed(1)} mm
            </span>
          )}
          <span>Zoom: {Math.round((view.scale / Math.max(0.01, fitScale)) * 100)}%</span>
        </Box>
      </Box>
    </Box>
  );
};
