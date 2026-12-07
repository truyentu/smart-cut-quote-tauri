import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Chip,
  CircularProgress,
  IconButton,
  Stack,
  Switch,
  Tooltip,
  Typography,
} from '@mui/material';
import CropFreeIcon from '@mui/icons-material/CropFree';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import DxfParser from 'dxf-parser';
import type { StepExtractedPartItem } from '@smart-cut/core/types';
import { getArcExtremaPoints } from '../../lib/dxf-converter/contourBuilder';
import { getAppPlatform } from '../../platform';

interface StepFlatPattern2DViewerProps {
  part: StepExtractedPartItem;
  isVi: boolean;
}

interface SvgPrimitive {
  key: string;
  layer: string;
  kind: 'path' | 'circle' | 'text';
  d?: string;
  cx?: number;
  cy?: number;
  r?: number;
  text?: string;
  tx?: number;
  ty?: number;
  fontSize?: number;
  rotDeg?: number;
}

export function resolveLayerVisuals(layerRaw: string): {
  stroke: string;
  dashArray?: string;
  strokeWidthFactor: number;
  isAnnotation: boolean;
} {
  const upper = (layerRaw || '0').trim().toUpperCase();
  if (upper === 'BEND_UP' || upper === 'IV_BEND') {
    return { stroke: '#d97706', dashArray: '5,3', strokeWidthFactor: 1.2, isAnnotation: true };
  }
  if (upper === 'BEND_DOWN' || upper === 'IV_BEND_DOWN') {
    return { stroke: '#15803d', dashArray: '6,2,1.5,2', strokeWidthFactor: 1.2, isAnnotation: true };
  }
  if (upper === 'BEND_NOTE') {
    return { stroke: '#0284c7', strokeWidthFactor: 0.95, isAnnotation: true };
  }
  if (upper === 'COUNTERSINK_MARK') {
    return { stroke: '#db2777', dashArray: '3.5,2.5', strokeWidthFactor: 1.05, isAnnotation: true };
  }
  if (upper === 'FORMING_MARK') {
    return { stroke: '#2563eb', dashArray: '4,2.5', strokeWidthFactor: 1.05, isAnnotation: true };
  }
  return { stroke: '#0f172a', strokeWidthFactor: 1.4, isAnnotation: false };
}

export default function StepFlatPattern2DViewer({ part, isVi }: StepFlatPattern2DViewerProps) {
  const [dxfContent, setDxfContent] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [showAnnotations, setShowAnnotations] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });

  const dxfPath = showAnnotations
    ? part.annotatedDxfPath || part.cleanCutDxfPath
    : part.cleanCutDxfPath || part.annotatedDxfPath;

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [part.partId]);

  useEffect(() => {
    let cancelled = false;
    if (!part.unfoldSuccess || !dxfPath) {
      setDxfContent(null);
      setLoading(false);
      return () => {};
    }

    setLoading(true);
    getAppPlatform()
      .files.readTextFile(dxfPath)
      .then((txt) => {
        if (!cancelled) {
          setDxfContent(txt);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDxfContent(null);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [dxfPath, part.unfoldSuccess]);

  const parsedGeometry = useMemo(() => {
    if (!dxfContent) return null;
    try {
      const parser = new DxfParser();
      const dxf = parser.parseSync(dxfContent);
      const entities: any[] = dxf?.entities || [];
      if (entities.length === 0) return null;

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      const includePt = (x: number, y: number) => {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      };

      const primitives: SvgPrimitive[] = [];
      const closedCutSubpaths: string[] = [];

      entities.forEach((ent, idx) => {
        const layer = String(ent.layer || '0');
        const vis = resolveLayerVisuals(layer);
        if (!showAnnotations && vis.isAnnotation) return;

        switch (ent.type) {
          case 'LINE': {
            const v0 = ent.vertices?.[0];
            const v1 = ent.vertices?.[1];
            if (v0 && v1) {
              includePt(v0.x, v0.y);
              includePt(v1.x, v1.y);
              primitives.push({
                key: `ln-${idx}`,
                layer,
                kind: 'path',
                d: `M ${v0.x} ${-v0.y} L ${v1.x} ${-v1.y}`,
              });
            }
            break;
          }
          case 'LWPOLYLINE':
          case 'POLYLINE': {
            const verts: Array<{ x: number; y: number }> = ent.vertices || [];
            if (verts.length >= 2) {
              verts.forEach((v) => includePt(v.x, v.y));
              const segs = verts.map((v, i) => `${i === 0 ? 'M' : 'L'} ${v.x} ${-v.y}`);
              const isClosed = Boolean(ent.shape || ent.closed);
              if (isClosed) segs.push('Z');
              const dPath = segs.join(' ');
              if (!vis.isAnnotation && isClosed && verts.length >= 3) {
                closedCutSubpaths.push(dPath);
              }
              primitives.push({
                key: `pl-${idx}`,
                layer,
                kind: 'path',
                d: dPath,
              });
            }
            break;
          }
          case 'CIRCLE': {
            if (ent.center && ent.radius > 0) {
              const cx = ent.center.x;
              const cy = -ent.center.y;
              const r = ent.radius;
              includePt(ent.center.x - r, ent.center.y - r);
              includePt(ent.center.x + r, ent.center.y + r);
              if (!vis.isAnnotation) {
                closedCutSubpaths.push(
                  `M ${cx - r} ${cy} A ${r} ${r} 0 1 0 ${cx + r} ${cy} A ${r} ${r} 0 1 0 ${cx - r} ${cy} Z`,
                );
              }
              primitives.push({
                key: `ci-${idx}`,
                layer,
                kind: 'circle',
                cx,
                cy,
                r,
              });
            }
            break;
          }
          case 'ARC': {
            if (
              ent.center &&
              ent.radius > 0 &&
              ent.startAngle !== undefined &&
              ent.endAngle !== undefined
            ) {
              for (const p of getArcExtremaPoints(ent)) {
                includePt(p.x, p.y);
              }
              let sweep = ent.endAngle - ent.startAngle;
              if (sweep <= 0) sweep += Math.PI * 2;
              const steps = Math.max(16, Math.ceil((sweep * 180) / Math.PI / 5));
              const pts: string[] = [];
              for (let s = 0; s <= steps; s++) {
                const a = ent.startAngle + (s / steps) * sweep;
                const px = ent.center.x + ent.radius * Math.cos(a);
                const py = ent.center.y + ent.radius * Math.sin(a);
                pts.push(`${s === 0 ? 'M' : 'L'} ${px} ${-py}`);
              }
              primitives.push({
                key: `arc-${idx}`,
                layer,
                kind: 'path',
                d: pts.join(' '),
              });
            }
            break;
          }
          case 'TEXT': {
            if (showAnnotations && ent.startPoint && ent.text) {
              primitives.push({
                key: `txt-${idx}`,
                layer,
                kind: 'text',
                text: String(ent.text),
                tx: ent.startPoint.x,
                ty: -ent.startPoint.y,
                fontSize: Math.max(1.8, Number(ent.textHeight || 3.2)),
                rotDeg: -(Number(ent.rotation || 0)),
              });
            }
            break;
          }
          default:
            break;
        }
      });

      if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
      const w = Math.max(1, maxX - minX);
      const h = Math.max(1, maxY - minY);
      const pad = Math.max(w, h) * 0.1;
      const vbMinX = minX - pad;
      const vbMinY = -maxY - pad;
      const vbW = w + pad * 2;
      const vbH = h + pad * 2;
      const strokeBase = Math.max(w, h) / 260;
      const sheetBodyFillPath = closedCutSubpaths.join(' ');

      return { primitives, sheetBodyFillPath, vbMinX, vbMinY, vbW, vbH, strokeBase };
    } catch {
      return null;
    }
  }, [dxfContent, showAnnotations]);

  const fmtDim = (v?: number) => {
    if (!v || !Number.isFinite(v)) return '—';
    return Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(2);
  };

  if (!part.unfoldSuccess) {
    const reasonText =
      part.classification === 'freeform_non_developable'
        ? isVi
          ? 'Chi tiết mặt cong dập vuốt 2 chiều (K ≠ 0) — Cần khuôn dập / Chưa trải tự động (v2).'
          : 'Doubly curved deep-drawn surface — Requires stamping die / Auto-unfold planned for v2.'
        : part.classification === 'closed_tube_or_profile'
          ? isVi
            ? 'Ống hộp / biên dạng kín — cắt trên máy cắt ống chuyên dụng, tự động loại khỏi báo giá tôn tấm 2D.'
            : 'Closed tube / hollow profile — excluded from 2D flat sheet laser quoting.'
          : part.classification === 'solid_or_hardware'
            ? isVi
              ? 'Ốc vít / phụ kiện đặc / chi tiết phay CNC — tự động loại khỏi báo giá cắt tấm 2D.'
              : 'Hardware fastener / solid CNC block — excluded from 2D sheet metal quoting.'
            : part.unfoldErrorMessage ||
              (isVi ? 'Không thể trải phẳng chi tiết này.' : 'Unable to unfold this body.');

    return (
      <Box
        data-testid="step-2d-non-sheet-placeholder"
        sx={{
          width: '100%',
          height: '100%',
          minHeight: 240,
          minWidth: 0,
          bgcolor: '#f8fafc',
          backgroundImage: 'radial-gradient(#cbd5e1 0.85px, transparent 0.85px)',
          backgroundSize: '16px 16px',
          borderRadius: 2,
          border: '1px solid #cbd5e1',
          p: 2.5,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          gap: 1,
        }}
      >
        <LayersOutlinedIcon sx={{ fontSize: 36, color: '#64748b' }} />
        <Typography variant="subtitle2" sx={{ color: '#0f172a', fontWeight: 700 }}>
          {isVi ? 'Không tạo phôi phẳng 2D' : 'No 2D Flat Blank Generated'}
        </Typography>
        <Typography variant="body2" sx={{ color: '#475569', maxWidth: 360 }}>
          {reasonText}
        </Typography>
      </Box>
    );
  }

  return (
    <Box
      data-testid="step-2d-flat-viewer"
      onWheel={(e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.14 : 0.88;
        setZoom((z) => Math.min(8, Math.max(0.4, z * factor)));
      }}
      onMouseDown={(e) => {
        dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
      }}
      onMouseMove={(e) => {
        if (!dragRef.current.active) return;
        const dx = e.clientX - dragRef.current.lastX;
        const dy = e.clientY - dragRef.current.lastY;
        dragRef.current.lastX = e.clientX;
        dragRef.current.lastY = e.clientY;
        setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
      }}
      onMouseUp={() => {
        dragRef.current.active = false;
      }}
      onMouseLeave={() => {
        dragRef.current.active = false;
      }}
      sx={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: 240,
        minWidth: 0,
        bgcolor: '#f8fafc',
        backgroundImage: 'radial-gradient(#cbd5e1 0.85px, transparent 0.85px)',
        backgroundSize: '16px 16px',
        borderRadius: 2,
        overflow: 'hidden',
        border: '1px solid #cbd5e1',
        display: 'flex',
        flexDirection: 'column',
        userSelect: 'none',
        cursor: 'grab',
        '&:active': { cursor: 'grabbing' },
      }}
    >
      {/* Top Overlay Toolbar */}
      <Box
        sx={{
          position: 'absolute',
          top: 8,
          left: 8,
          right: 8,
          zIndex: 3,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 0.75,
          flexWrap: 'wrap',
          pointerEvents: 'none',
        }}
      >
        <Stack direction="row" spacing={0.75} alignItems="center" sx={{ pointerEvents: 'auto', minWidth: 0 }}>
          <Chip
            size="small"
            icon={<CropFreeIcon sx={{ fontSize: 15, color: '#15803d !important' }} />}
            label={isVi ? '2D Bản trải phẳng' : '2D Flat Pattern'}
            sx={{
              bgcolor: 'rgba(255, 255, 255, 0.92)',
              backdropFilter: 'blur(6px)',
              color: '#0f172a',
              border: '1px solid #cbd5e1',
              boxShadow: '0 1px 2px rgba(15, 23, 42, 0.06)',
              fontWeight: 700,
              fontSize: '0.72rem',
            }}
          />
          <Chip
            size="small"
            data-testid="step-2d-flat-dimensions-chip"
            label={`${fmtDim(part.flatWidthMm)} × ${fmtDim(part.flatHeightMm)} mm`}
            sx={{
              bgcolor: '#ecfdf5',
              color: '#047857',
              border: '1px solid #6ee7b7',
              boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
              fontWeight: 700,
              fontSize: '0.72rem',
            }}
          />
        </Stack>

        <Stack direction="row" spacing={0.5} alignItems="center" sx={{ pointerEvents: 'auto' }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              bgcolor: 'rgba(255, 255, 255, 0.92)',
              backdropFilter: 'blur(6px)',
              border: '1px solid #cbd5e1',
              boxShadow: '0 1px 2px rgba(15, 23, 42, 0.05)',
              borderRadius: 1.5,
              px: 0.75,
              py: 0.1,
            }}
          >
            <Typography variant="caption" sx={{ color: '#334155', fontWeight: 600, fontSize: '0.68rem', mr: 0.25 }}>
              {isVi ? 'Đường chấn CypCut' : 'Bend Layers'}
            </Typography>
            <Switch
              size="small"
              checked={showAnnotations}
              onChange={(e) => setShowAnnotations(e.target.checked)}
              inputProps={{ 'aria-label': isVi ? 'Hiện đường chấn CypCut' : 'Show CypCut bend layers' }}
            />
          </Box>
          <Tooltip title={isVi ? 'Đặt lại khung nhìn 2D' : 'Reset 2D Zoom'}>
            <IconButton
              size="small"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              sx={{
                bgcolor: 'rgba(255, 255, 255, 0.92)',
                backdropFilter: 'blur(6px)',
                color: '#334155',
                border: '1px solid #cbd5e1',
                boxShadow: '0 1px 2px rgba(15, 23, 42, 0.05)',
                '&:hover': { bgcolor: '#f1f5f9', color: '#0f172a' },
              }}
            >
              <RestartAltIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>
      </Box>

      {/* Main SVG Flat Pattern */}
      <Box
        sx={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          p: 2,
        }}
      >
        {loading ? (
          <CircularProgress size={28} sx={{ color: '#15803d' }} />
        ) : parsedGeometry ? (
          <svg
            viewBox={`${parsedGeometry.vbMinX} ${parsedGeometry.vbMinY} ${parsedGeometry.vbW} ${parsedGeometry.vbH}`}
            style={{
              width: '100%',
              height: '100%',
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: 'center center',
            }}
          >
            {parsedGeometry.sheetBodyFillPath && (
              <path
                d={parsedGeometry.sheetBodyFillPath}
                fill="#e8eef5"
                fillRule="evenodd"
                stroke="none"
                data-testid="step-2d-sheet-fill"
              />
            )}
            {parsedGeometry.primitives.map((prim) => {
              const vis = resolveLayerVisuals(prim.layer);
              const sw = (parsedGeometry.strokeBase * vis.strokeWidthFactor) / Math.sqrt(zoom);
              if (prim.kind === 'circle') {
                return (
                  <circle
                    key={prim.key}
                    cx={prim.cx}
                    cy={prim.cy}
                    r={prim.r}
                    fill="none"
                    stroke={vis.stroke}
                    strokeWidth={sw}
                    strokeDasharray={
                      vis.dashArray
                        ? vis.dashArray
                            .split(',')
                            .map((n) => Number(n) * parsedGeometry.strokeBase)
                            .join(',')
                        : undefined
                    }
                  />
                );
              }
              if (prim.kind === 'text') {
                return (
                  <text
                    key={prim.key}
                    x={prim.tx}
                    y={prim.ty}
                    fill={vis.stroke}
                    fontSize={prim.fontSize}
                    fontWeight={600}
                    fontFamily="monospace"
                    paintOrder="stroke"
                    stroke="#f8fafc"
                    strokeWidth={sw * 2.2}
                    strokeLinejoin="round"
                    transform={
                      prim.rotDeg
                        ? `rotate(${prim.rotDeg} ${prim.tx} ${prim.ty})`
                        : undefined
                    }
                  >
                    {prim.text}
                  </text>
                );
              }
              return (
                <path
                  key={prim.key}
                  d={prim.d}
                  fill="none"
                  stroke={vis.stroke}
                  strokeWidth={sw}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={
                    vis.dashArray
                      ? vis.dashArray
                          .split(',')
                          .map((n) => Number(n) * parsedGeometry.strokeBase)
                          .join(',')
                      : undefined
                  }
                />
              );
            })}
          </svg>
        ) : (
          <Typography variant="body2" sx={{ color: '#64748b' }}>
            {isVi ? 'Đang tạo bản vẽ trải phẳng...' : 'Rendering flat pattern...'}
          </Typography>
        )}
      </Box>

      {/* Bottom CypCut Layer Legend */}
      <Box
        sx={{
          position: 'absolute',
          bottom: 8,
          left: 8,
          right: 8,
          zIndex: 3,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 0.75,
          bgcolor: 'rgba(255, 255, 255, 0.9)',
          backdropFilter: 'blur(6px)',
          border: '1px solid #e2e8f0',
          borderRadius: 1.5,
          px: 1,
          py: 0.35,
          pointerEvents: 'none',
        }}
      >
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <Stack direction="row" spacing={0.5} alignItems="center">
            <Box sx={{ width: 12, height: 2.5, bgcolor: '#0f172a', borderRadius: 0.5 }} />
            <Typography variant="caption" sx={{ color: '#334155', fontWeight: 600, fontSize: '0.68rem' }}>
              Layer 0 (Cut)
            </Typography>
          </Stack>
          <Stack direction="row" spacing={0.5} alignItems="center">
            <Box sx={{ width: 12, height: 2.5, bgcolor: '#d97706', borderRadius: 0.5 }} />
            <Typography variant="caption" sx={{ color: '#b45309', fontWeight: 600, fontSize: '0.68rem' }}>
              BEND_UP
            </Typography>
          </Stack>
          <Stack direction="row" spacing={0.5} alignItems="center">
            <Box sx={{ width: 12, height: 2.5, bgcolor: '#15803d', borderRadius: 0.5 }} />
            <Typography variant="caption" sx={{ color: '#15803d', fontWeight: 600, fontSize: '0.68rem' }}>
              BEND_DOWN
            </Typography>
          </Stack>
          {part.meta.countersinkCount > 0 && (
            <Stack direction="row" spacing={0.5} alignItems="center">
              <Box sx={{ width: 10, height: 2.5, bgcolor: '#db2777', borderRadius: 0.5 }} />
              <Typography variant="caption" sx={{ color: '#be185d', fontWeight: 600, fontSize: '0.68rem' }}>
                CSK (min D)
              </Typography>
            </Stack>
          )}
        </Stack>
        <Typography variant="caption" sx={{ color: '#475569', fontSize: '0.68rem', fontWeight: 700 }}>
          {part.meta.effectiveBendStrokes > 0
            ? isVi
              ? `${part.meta.effectiveBendStrokes} nhát chấn`
              : `${part.meta.effectiveBendStrokes} strokes`
            : isVi
              ? 'Tấm phẳng (0 chấn)'
              : 'Flat plate (0 bends)'}
        </Typography>
      </Box>
    </Box>
  );
}
