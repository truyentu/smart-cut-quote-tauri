/**
 * Parametric Quick Part Dialog (Expanded 25-Template Workshop Library)
 *
 * Allows workshop sales & operators to create 25 standard sheet-metal, mechanical,
 * flat-pattern, and transmission parts in seconds with category tabs, instant search,
 * live visual icons, industrial presets (DN/PN, NEMA/Fan, ISO/ANSI chains), and
 * true AC1021 mm DXF output straight into the quote pipeline.
 */

import { useState, useMemo, useEffect } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Box,
  Button,
  TextField,
  Typography,
  Alert,
  Chip,
  Divider,
  ToggleButton,
  ToggleButtonGroup,
  CircularProgress,
  Paper,
  Tabs,
  Tab,
  InputAdornment,
  FormControlLabel,
  Switch,
  IconButton,
} from '@mui/material';
import WidgetsOutlinedIcon from '@mui/icons-material/WidgetsOutlined';
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutline';
import CheckIcon from '@mui/icons-material/Check';
import SearchIcon from '@mui/icons-material/Search';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CloseIcon from '@mui/icons-material/Close';
import { getAppPlatform } from '../../platform';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import type { CADEntity } from '../../lib/dxf-editor/types';
import {
  FLANGE_DN_PRESETS,
  MOTOR_MOUNT_PRESETS,
  PARAMETRIC_CATEGORIES,
  PARAMETRIC_TEMPLATE_CATALOG,
  SPROCKET_CHAIN_PRESETS,
  buildSuggestedPartName,
  generateParametricPart,
  getDefaultParametricParams,
  validateParametricPart,
  type ParametricCategory,
  type ParametricPartParams,
  type ParametricPartResult,
  type ParametricShapeKind,
  type PreviewGuide,
} from '../../services/parametricPartService';
import { preparePartDocument } from '../mini-cad/partDocument';
import type { DxfFile } from '../../types/quote';
import type { DxfAnalysisResult } from '../../services/dxfPartSplitterService';
import { getAllMaterials } from '../../services/database';
import { getSettings } from '../../services/pricingServiceV2';
import { applyDefaultMaterialToFiles } from '../../utils/materialSelectionMode';
import { useQuoteStore } from '../../stores/quoteStore';

export interface QuickPartDialogProps {
  open: boolean;
  onClose: () => void;
  onPartAdded?: (fileId: string, analysisResults: Map<string, DxfAnalysisResult>) => void;
}

// Module-level cache of miniature template previews (computed once per session)
const thumbnailCache = new Map<ParametricShapeKind, ParametricPartResult | null>();

function getCachedTemplateThumbnail(kind: ParametricShapeKind): ParametricPartResult | null {
  if (!thumbnailCache.has(kind)) {
    try {
      thumbnailCache.set(kind, generateParametricPart(getDefaultParametricParams(kind)));
    } catch {
      thumbnailCache.set(kind, null);
    }
  }
  return thumbnailCache.get(kind) ?? null;
}

function normalizeSearch(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

/**
 * Render CADEntity[] (Y-up mm) as crisp SVG paths in Y-down SVG coordinates.
 */
function renderEntityToSvgElement(
  entity: CADEntity,
  height: number,
  compact: boolean = false
) {
  const ySvg = (y: number) => height - y;
  const strokeOuter = compact ? '1.3' : '1.8';
  const strokeHole = compact ? '1.0' : '1.5';

  if (entity.type === 'LINE') {
    const isInner =
      entity.id.startsWith('fr_in:') ||
      entity.id.includes(':kw_') ||
      entity.id.startsWith('slp:s') ||
      entity.id.startsWith('mm:s');
    return (
      <line
        key={entity.id}
        x1={entity.start.x}
        y1={ySvg(entity.start.y)}
        x2={entity.end.x}
        y2={ySvg(entity.end.y)}
        stroke={isInner ? '#d32f2f' : '#1565c0'}
        strokeWidth={isInner ? strokeHole : strokeOuter}
        vectorEffect="non-scaling-stroke"
      />
    );
  }

  if (entity.type === 'CIRCLE') {
    const isOuter = entity.id.endsWith(':od');
    return (
      <circle
        key={entity.id}
        cx={entity.center.x}
        cy={ySvg(entity.center.y)}
        r={entity.radius}
        fill={isOuter ? 'rgba(25, 118, 210, 0.08)' : '#ffffff'}
        stroke={isOuter ? '#1565c0' : '#d32f2f'}
        strokeWidth={isOuter ? strokeOuter : strokeHole}
        vectorEffect="non-scaling-stroke"
      />
    );
  }

  if (entity.type === 'ARC') {
    const { center, radius, startAngle, endAngle } = entity;
    const x1 = center.x + radius * Math.cos(startAngle);
    const y1 = ySvg(center.y + radius * Math.sin(startAngle));
    const x2 = center.x + radius * Math.cos(endAngle);
    const y2 = ySvg(center.y + radius * Math.sin(endAngle));

    let ccwSweep = endAngle - startAngle;
    if (ccwSweep <= 0) ccwSweep += Math.PI * 2;
    const largeArcFlag = ccwSweep > Math.PI ? 1 : 0;
    const d = `M ${x1} ${y1} A ${radius} ${radius} 0 ${largeArcFlag} 0 ${x2} ${y2}`;
    const isInner =
      entity.id.startsWith('fr_in:') ||
      entity.id.includes(':kw_') ||
      entity.id.startsWith('slp:s') ||
      entity.id.startsWith('mm:s');
    return (
      <path
        key={entity.id}
        d={d}
        fill="none"
        stroke={isInner ? '#d32f2f' : '#1565c0'}
        strokeWidth={isInner ? strokeHole : strokeOuter}
        vectorEffect="non-scaling-stroke"
      />
    );
  }

  return null;
}

function renderGuideToSvg(guide: PreviewGuide, height: number, idx: number) {
  const ySvg = (y: number) => height - y;
  const strokeColor = guide.style === 'bend' ? '#ed6c02' : '#94a3b8';
  const dash = guide.style === 'bend' ? '5 3' : '4 4';

  if (guide.kind === 'line') {
    return (
      <line
        key={`g-${idx}`}
        x1={guide.x1 ?? 0}
        y1={ySvg(guide.y1 ?? 0)}
        x2={guide.x2 ?? 0}
        y2={ySvg(guide.y2 ?? 0)}
        stroke={strokeColor}
        strokeWidth={guide.style === 'bend' ? '1.4' : '1'}
        strokeDasharray={dash}
        vectorEffect="non-scaling-stroke"
      />
    );
  }
  return (
    <circle
      key={`g-${idx}`}
      cx={guide.cx ?? 0}
      cy={ySvg(guide.cy ?? 0)}
      r={guide.r ?? 0}
      fill="none"
      stroke={strokeColor}
      strokeWidth="1"
      strokeDasharray={dash}
      vectorEffect="non-scaling-stroke"
    />
  );
}

function TemplateMiniIcon({ kind }: { kind: ParametricShapeKind }) {
  const data = useMemo(() => getCachedTemplateThumbnail(kind), [kind]);
  if (!data) return null;
  const w = data.bounds.width || 100;
  const h = data.bounds.height || 100;
  const pad = Math.max(w, h) * 0.12;
  return (
    <svg
      viewBox={`${-pad} ${-pad} ${w + pad * 2} ${h + pad * 2}`}
      style={{ width: 42, height: 34, display: 'block', margin: '0 auto 4px' }}
    >
      {data.guides.map((g, i) => renderGuideToSvg(g, h, i))}
      {data.entities.map((e) => renderEntityToSvgElement(e, h, true))}
    </svg>
  );
}

export default function QuickPartDialog({ open, onClose, onPartAdded }: QuickPartDialogProps) {
  const { isMobile } = useResponsiveLayout();
  const addFiles = useQuoteStore((state) => state.addFiles);

  const [mobileStep, setMobileStep] = useState<1 | 2>(1);
  const [activeCategory, setActiveCategory] = useState<'all' | ParametricCategory>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [params, setParams] = useState<ParametricPartParams>(() =>
    getDefaultParametricParams('base_plate')
  );
  const [quantity, setQuantity] = useState<number>(10);
  const [quantityDraft, setQuantityDraft] = useState<string>('10');
  const [customName, setCustomName] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdCount, setCreatedCount] = useState<number>(0);

  useEffect(() => {
    if (open) {
      setErrorMsg(null);
      setCreatedCount(0);
      setMobileStep(1);
      setQuantityDraft(String(quantity || 1));
    }
  }, [open]);

  const filteredTemplates = useMemo(() => {
    const q = normalizeSearch(searchQuery.trim());
    return PARAMETRIC_TEMPLATE_CATALOG.filter((tpl) => {
      if (!q && activeCategory !== 'all' && tpl.category !== activeCategory) return false;
      if (!q) return true;
      const haystack = normalizeSearch(`${tpl.label} ${tpl.shortDesc} ${tpl.keywords}`);
      return haystack.includes(q);
    });
  }, [activeCategory, searchQuery]);

  const handleShapeSelect = (kind: ParametricShapeKind) => {
    setParams(getDefaultParametricParams(kind));
    setCustomName('');
    setErrorMsg(null);
  };

  const validation = useMemo(() => validateParametricPart(params), [params]);

  const previewResult = useMemo(() => {
    if (!validation.valid) return null;
    try {
      return generateParametricPart(params);
    } catch {
      return null;
    }
  }, [params, validation.valid]);

  const suggestedName = useMemo(() => buildSuggestedPartName(params), [params]);
  const effectiveName = (customName.trim() || suggestedName).replace(/[\\/:*?"<>|]+/g, '_');

  const updateNum = (field: string, raw: string) => {
    const val = raw === '' ? 0 : Number(raw);
    setParams(
      (prev) => ({ ...prev, [field]: Number.isFinite(val) ? val : 0 }) as ParametricPartParams
    );
    setErrorMsg(null);
  };

  const handleSubmit = async (keepOpen: boolean) => {
    if (!validation.valid || !previewResult) return;
    const safeQty = Math.max(1, Math.round(quantity || 1));

    try {
      setSaving(true);
      setErrorMsg(null);

      const prepared = preparePartDocument(previewResult.entities);
      if (prepared.parts.length === 0) {
        throw new Error('Không thể tạo biên dạng kín cho chi tiết này');
      }

      const requestId = crypto.randomUUID().toLowerCase();
      const savedCopy = await getAppPlatform().files.createCadPartCopy(
        requestId,
        previewResult.dxfContent,
      );

      const cleanPath = savedCopy.path.replace(/^\\\\\?\\/, '');
      const contentBytes = new TextEncoder().encode(savedCopy.content).length;

      const namedFiles: DxfFile[] = prepared.parts.map((part, idx) => ({
        id: `${requestId}:${idx}`,
        name:
          prepared.parts.length === 1
            ? `${effectiveName}.dxf`
            : `${effectiveName}_${idx + 1}.dxf`,
        path: cleanPath,
        size: contentBytes,
        quantity: safeQty,
        operations: [],
        status: 'ok',
        selected: true,
        hasOpenContours: false,
        partPolygon: part.polygon,
        sourceContourIndices: part.sourceContourIndices,
        originalEntityIds: part.originalEntityIds,
        detectionId: idx,
        metadata: {
          area: part.area,
          cutLength: part.cutLength,
          pierceCount: part.pierceCount,
          dimensions: {
            width: part.polygon.boundingBox.width,
            height: part.polygon.boundingBox.height,
          },
          holeDetails: part.holeDetails,
        },
      }));

      let filesToAdd = namedFiles;
      try {
        const [appSettings, dbMaterials] = await Promise.all([getSettings(), getAllMaterials()]);
        filesToAdd = applyDefaultMaterialToFiles(namedFiles, dbMaterials, appSettings);
      } catch {
        // Non-fatal
      }

      addFiles(filesToAdd);
      onPartAdded?.(filesToAdd[0].id, new Map<string, DxfAnalysisResult>());

      if (keepOpen) {
        setCreatedCount((c) => c + 1);
        setCustomName('');
      } else {
        onClose();
      }
    } catch (err: any) {
      console.error('Quick part creation failed:', err);
      setErrorMsg(err?.message || String(err) || 'Không thể tạo chi tiết chuẩn');
    } finally {
      setSaving(false);
    }
  };

  const previewW = previewResult?.bounds.width || 200;
  const previewH = previewResult?.bounds.height || 200;
  const pad = Math.max(previewW, previewH) * 0.16;
  const isCircularLike =
    params.kind === 'flange' ||
    params.kind === 'washer' ||
    params.kind === 'spur_gear' ||
    params.kind === 'sprocket' ||
    params.kind === 'regular_polygon';
  const hasBendGuides = Boolean(previewResult?.guides.some((g) => g.style === 'bend'));

  const activeTemplateMeta = useMemo(
    () => PARAMETRIC_TEMPLATE_CATALOG.find((tpl) => tpl.kind === params.kind),
    [params.kind]
  );

  const numField = (label: string, field: string, value: number, extra?: { span2?: boolean; step?: number; disabled?: boolean }) => (
    <TextField
      size="small"
      label={label}
      type="number"
      value={value}
      disabled={extra?.disabled}
      onChange={(e) => updateNum(field, e.target.value)}
      slotProps={{
        htmlInput: {
          step: extra?.step ?? 'any',
          inputMode: extra?.step === 1 ? 'numeric' : 'decimal',
        },
      }}
      sx={extra?.span2 ? { gridColumn: 'span 2' } : undefined}
    />
  );

  const renderLiveSvg = (heightPx: number) =>
    previewResult ? (
      <svg
        viewBox={`${-pad} ${-pad} ${previewW + pad * 2} ${previewH + pad * 2}`}
        style={{ width: '100%', height: heightPx, maxWidth: 390, display: 'block', margin: '0 auto' }}
      >
        {isCircularLike && (
          <>
            <line
              x1={-pad * 0.2}
              y1={previewH / 2}
              x2={previewW + pad * 0.2}
              y2={previewH / 2}
              stroke="#cbd5e1"
              strokeWidth="1"
              strokeDasharray="3 3"
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1={previewW / 2}
              y1={-pad * 0.2}
              x2={previewW / 2}
              y2={previewH + pad * 0.2}
              stroke="#cbd5e1"
              strokeWidth="1"
              strokeDasharray="3 3"
              vectorEffect="non-scaling-stroke"
            />
          </>
        )}
        {previewResult.guides.map((g, i) => renderGuideToSvg(g, previewH, i))}
        {previewResult.entities.map((ent) => renderEntityToSvgElement(ent, previewH))}
        <text
          x={previewW / 2}
          y={previewH + pad * 0.65}
          textAnchor="middle"
          fill="#334155"
          fontSize={Math.max(previewW, previewH) * 0.06}
          fontWeight="600"
        >
          {params.kind === 'flange' || params.kind === 'washer'
            ? `Ø${previewW} mm`
            : `W = ${previewW} mm`}
        </text>
        {params.kind !== 'flange' && params.kind !== 'washer' && (
          <text
            x={-pad * 0.45}
            y={previewH / 2}
            textAnchor="middle"
            fill="#334155"
            fontSize={Math.max(previewW, previewH) * 0.06}
            fontWeight="600"
            transform={`rotate(-90 ${-pad * 0.45} ${previewH / 2})`}
          >
            H = {previewH} mm
          </text>
        )}
      </svg>
    ) : (
      <Typography variant="body2" color="text.secondary" textAlign="center">
        Điều chỉnh kích thước hợp lệ để xem trước bản vẽ
      </Typography>
    );

  return (
    <Dialog
      open={open}
      onClose={saving ? undefined : onClose}
      maxWidth="lg"
      fullWidth
      fullScreen={isMobile}
      PaperProps={
        isMobile
          ? {
              'data-testid': 'quickpart-mobile-wizard',
              sx: { display: 'flex', flexDirection: 'column', height: '100dvh' },
            }
          : undefined
      }
    >
      {isMobile ? (
        <DialogTitle
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1,
            px: 1.5,
            py: 1,
            borderBottom: '1px solid #E2E8F0',
            flexShrink: 0,
          }}
        >
          {mobileStep === 2 ? (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0, flex: 1 }}>
              <IconButton
                size="small"
                onClick={() => setMobileStep(1)}
                data-testid="quickpart-mobile-back-step1-btn"
                aria-label="Chọn mẫu khác"
                sx={{ minWidth: 36, minHeight: 36 }}
              >
                <ArrowBackIcon fontSize="small" />
              </IconButton>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 800, lineHeight: 1.2 }} noWrap>
                  {activeTemplateMeta?.label || 'Nhập kích thước'}
                </Typography>
                <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                  Bước 2/2 · Nhập thông số (mm)
                </Typography>
              </Box>
            </Box>
          ) : (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, flex: 1 }}>
              <WidgetsOutlinedIcon color="primary" fontSize="small" />
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 800, lineHeight: 1.2 }} noWrap>
                  Chi tiết chuẩn ({PARAMETRIC_TEMPLATE_CATALOG.length} mẫu)
                </Typography>
                <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                  Bước 1/2 · Chọn kiểu chi tiết
                </Typography>
              </Box>
            </Box>
          )}
          <IconButton
            size="small"
            disabled={saving}
            onClick={onClose}
            aria-label="Đóng"
            sx={{ minWidth: 36, minHeight: 36 }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
      ) : (
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, pb: 1, flexWrap: 'nowrap' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0, flex: 1 }}>
            <WidgetsOutlinedIcon color="primary" />
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="h6" component="span" noWrap display="block">
                Thư viện tạo nhanh chi tiết chuẩn ({PARAMETRIC_TEMPLATE_CATALOG.length} mẫu CNC)
              </Typography>
              <Typography variant="caption" color="text.secondary" noWrap display="block">
                Chọn mẫu → Nhập kích thước (mm) → Tự sinh DXF chuẩn AC1021 (LINE / ARC / CIRCLE)
              </Typography>
            </Box>
          </Box>
          <TextField
            size="small"
            placeholder="Tìm mẫu (mặt bích, tai cẩu, bánh răng...)"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            sx={{ width: 265, flexShrink: 0 }}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" color="action" />
                  </InputAdornment>
                ),
              },
            }}
          />
        </DialogTitle>
      )}

      {/* Mobile Step 2: Pinned Live SVG Preview (~160px) stays fixed while scrolling form below */}
      {isMobile && mobileStep === 2 && (
        <Box
          data-testid="quickpart-mobile-pinned-preview"
          sx={{
            px: 1.5,
            py: 1,
            bgcolor: '#F8FAFC',
            borderBottom: '1px solid #E2E8F0',
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 0.5,
          }}
        >
          <Box sx={{ width: '100%', height: 122, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {renderLiveSvg(120)}
          </Box>
          {previewResult && (
            <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Chip size="small" label={`${previewResult.bounds.width}×${previewResult.bounds.height}mm`} sx={{ height: 22, fontSize: '0.7rem' }} />
              <Chip size="small" label={`Cắt ${(previewResult.perimeterMm / 1000).toFixed(2)}m`} sx={{ height: 22, fontSize: '0.7rem' }} />
              <Chip size="small" label={`${previewResult.holeCount} lỗ`} sx={{ height: 22, fontSize: '0.7rem' }} />
            </Box>
          )}
        </Box>
      )}

      <DialogContent dividers={!isMobile} sx={{ p: isMobile ? 1.5 : 2, flex: 1, overflowY: 'auto' }}>
        {isMobile && mobileStep === 1 && (
          <Box data-testid="quickpart-mobile-step1" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            <TextField
              fullWidth
              size="small"
              placeholder="Tìm mẫu (mặt bích, tai cẩu, bánh răng...)"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              data-testid="quickpart-mobile-search"
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon fontSize="small" color="action" />
                    </InputAdornment>
                  ),
                },
              }}
            />

            {/* Scrollable Category Filter Chips */}
            <Box sx={{ display: 'flex', gap: 0.75, overflowX: 'auto', pb: 0.5 }}>
              {PARAMETRIC_CATEGORIES.map((cat) => {
                const count =
                  cat.id === 'all'
                    ? PARAMETRIC_TEMPLATE_CATALOG.length
                    : PARAMETRIC_TEMPLATE_CATALOG.filter((t) => t.category === cat.id).length;
                const active = activeCategory === cat.id;
                return (
                  <Chip
                    key={cat.id}
                    label={`${cat.label} (${count})`}
                    color={active ? 'primary' : 'default'}
                    variant={active ? 'filled' : 'outlined'}
                    onClick={() => setActiveCategory(cat.id)}
                    sx={{ flexShrink: 0, minHeight: 34, fontWeight: active ? 700 : 500 }}
                  />
                );
              })}
            </Box>

            {/* 2-Column Touch Template Grid */}
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 1,
              }}
            >
              {filteredTemplates.map((tpl) => {
                const active = params.kind === tpl.kind;
                return (
                  <Paper
                    key={tpl.kind}
                    variant="outlined"
                    data-testid={`quickpart-template-card-${tpl.kind}`}
                    onClick={() => {
                      handleShapeSelect(tpl.kind);
                      setMobileStep(2);
                    }}
                    sx={{
                      p: 1.25,
                      borderRadius: 2,
                      minHeight: 92,
                      cursor: 'pointer',
                      textAlign: 'center',
                      borderWidth: active ? 2 : 1,
                      borderColor: active ? 'primary.main' : '#E2E8F0',
                      bgcolor: active ? 'rgba(25, 118, 210, 0.06)' : '#FFFFFF',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <TemplateMiniIcon kind={tpl.kind} />
                    <Typography variant="caption" sx={{ fontWeight: 700, color: '#0F172A', lineHeight: 1.25, width: '100%' }} noWrap>
                      {tpl.label}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.68rem', width: '100%' }} noWrap>
                      {tpl.shortDesc}
                    </Typography>
                  </Paper>
                );
              })}
              {filteredTemplates.length === 0 && (
                <Typography variant="body2" color="text.secondary" sx={{ gridColumn: '1 / -1', py: 3, textAlign: 'center' }}>
                  Không tìm thấy mẫu phù hợp với "{searchQuery}"
                </Typography>
              )}
            </Box>
          </Box>
        )}

        {!isMobile && (
          <>
            {/* Category Tabs */}
            <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 1.5 }}>
              <Tabs
                value={activeCategory}
                onChange={(_, val) => setActiveCategory(val)}
                variant="scrollable"
                scrollButtons="auto"
                sx={{ minHeight: 36, '& .MuiTab-root': { minHeight: 36, py: 0.5, fontSize: '0.82rem', textTransform: 'none' } }}
              >
                {PARAMETRIC_CATEGORIES.map((cat) => {
                  const count =
                    cat.id === 'all'
                      ? PARAMETRIC_TEMPLATE_CATALOG.length
                      : PARAMETRIC_TEMPLATE_CATALOG.filter((t) => t.category === cat.id).length;
                  return <Tab key={cat.id} value={cat.id} label={`${cat.label} (${count})`} />;
                })}
              </Tabs>
            </Box>

            {/* Scrollable Visual Template Picker */}
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: {
                  xs: 'repeat(2, minmax(0, 1fr))',
                  sm: 'repeat(4, minmax(0, 1fr))',
                  md: 'repeat(6, minmax(0, 1fr))',
                },
                gap: 1,
                mb: 1.5,
                maxHeight: 196,
                overflowY: 'auto',
                overflowX: 'hidden',
                pr: 0.5,
              }}
            >
              {filteredTemplates.map((tpl) => {
                const active = params.kind === tpl.kind;
                return (
                  <Paper
                    key={tpl.kind}
                    variant="outlined"
                    onClick={() => handleShapeSelect(tpl.kind)}
                    sx={{
                      p: 0.75,
                      minWidth: 0,
                      overflow: 'hidden',
                      cursor: 'pointer',
                      textAlign: 'center',
                      borderWidth: active ? 2 : 1,
                      borderColor: active ? 'primary.main' : 'divider',
                      bgcolor: active ? 'rgba(25, 118, 210, 0.06)' : 'background.paper',
                      '&:hover': { borderColor: 'primary.light', bgcolor: 'rgba(25, 118, 210, 0.03)' },
                    }}
                  >
                    <TemplateMiniIcon kind={tpl.kind} />
                    <Typography variant="caption" fontWeight={active ? 'bold' : 'medium'} display="block" noWrap>
                      {tpl.label}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.67rem' }} display="block" noWrap>
                      {tpl.shortDesc}
                    </Typography>
                  </Paper>
                );
              })}
              {filteredTemplates.length === 0 && (
                <Typography variant="body2" color="text.secondary" sx={{ gridColumn: '1 / -1', py: 2, textAlign: 'center' }}>
                  Không tìm thấy mẫu phù hợp với "{searchQuery}"
                </Typography>
              )}
            </Box>
          </>
        )}

        {(!isMobile || mobileStep === 2) && (
          <>
            {createdCount > 0 && (
              <Alert severity="success" icon={<CheckIcon />} sx={{ mb: 1.5, py: 0.25 }}>
                Đã thêm {createdCount} chi tiết vào báo giá — bạn có thể nhập tiếp chi tiết kế tiếp.
              </Alert>
            )}

            <Box
              data-testid={isMobile ? 'quickpart-mobile-step2' : undefined}
              sx={{
                display: 'grid',
                gridTemplateColumns: isMobile ? '1fr' : { xs: '1fr', md: '1.1fr 1fr' },
                gap: 2,
              }}
            >
          {/* Left: Parameter Form */}
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            {/* ---- Category 1: Plates ---- */}
            {params.kind === 'rectangle' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Chiều dài W (mm)', 'width', params.width)}
                {numField('Chiều rộng H (mm)', 'height', params.height)}
                {numField('Bo 4 góc R (mm, 0 = không)', 'cornerRadius', params.cornerRadius)}
                {numField('Vát 4 góc 45° C (mm)', 'cornerChamfer', params.cornerChamfer ?? 0, { disabled: params.cornerRadius > 0 })}
              </Box>
            )}

            {params.kind === 'base_plate' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Chiều dài W (mm)', 'width', params.width)}
                {numField('Chiều rộng H (mm)', 'height', params.height)}
                {numField('Đường kính 4 lỗ góc Ø (mm)', 'holeDiameter', params.holeDiameter)}
                {numField('Bo 4 góc R (mm)', 'cornerRadius', params.cornerRadius)}
                {numField('Tâm lỗ cách mép X (mm)', 'edgeOffsetX', params.edgeOffsetX)}
                {numField('Tâm lỗ cách mép Y (mm)', 'edgeOffsetY', params.edgeOffsetY)}
                {numField('Lỗ giữa tâm Ø (mm, 0 = không)', 'centerHoleDiameter', params.centerHoleDiameter, { span2: true })}
              </Box>
            )}

            {params.kind === 'grid_plate' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Chiều dài W (mm)', 'width', params.width)}
                {numField('Chiều rộng H (mm)', 'height', params.height)}
                {numField('Số hàng lỗ (M)', 'rows', params.rows, { step: 1 })}
                {numField('Số cột lỗ (N)', 'cols', params.cols, { step: 1 })}
                {numField('Đường kính lỗ Ø (mm)', 'holeDiameter', params.holeDiameter)}
                {numField('Bo 4 góc R (mm)', 'cornerRadius', params.cornerRadius)}
                {numField('Lề mép X (mm)', 'marginX', params.marginX)}
                {numField('Lề mép Y (mm)', 'marginY', params.marginY)}
              </Box>
            )}

            {params.kind === 'frame_cutout' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Chiều dài ngoài W (mm)', 'width', params.width)}
                {numField('Chiều rộng ngoài H (mm)', 'height', params.height)}
                {numField('Chiều dài ô khoét (mm)', 'cutoutWidth', params.cutoutWidth)}
                {numField('Chiều rộng ô khoét (mm)', 'cutoutHeight', params.cutoutHeight)}
                {numField('Bo góc ngoài R1 (mm)', 'outerRadius', params.outerRadius)}
                {numField('Bo góc khoét R2 (mm)', 'cutoutRadius', params.cutoutRadius)}
                {numField('Lỗ bắt 4 góc Ø (0 = không)', 'mountHoleDiameter', params.mountHoleDiameter)}
                {numField('Tâm lỗ góc cách mép (mm)', 'mountHoleMargin', params.mountHoleMargin, { disabled: params.mountHoleDiameter <= 0 })}
              </Box>
            )}

            {params.kind === 'l_bracket' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Chiều dài W (mm)', 'width', params.width)}
                {numField('Chiều cao H (mm)', 'height', params.height)}
                {numField('Bản rộng cánh đứng A (mm)', 'legWidthX', params.legWidthX)}
                {numField('Bản rộng cánh ngang B (mm)', 'legHeightY', params.legHeightY)}
                {numField('Bo góc trong R (mm)', 'innerFilletRadius', params.innerFilletRadius)}
                {numField('Đường kính lỗ Ø (mm)', 'holeDiameter', params.holeDiameter, { disabled: params.holeCount === 0 })}
                <Box sx={{ gridColumn: 'span 2' }}>
                  <ToggleButtonGroup
                    exclusive
                    size="small"
                    fullWidth
                    value={params.holeCount}
                    onChange={(_, val: 0 | 2 | 3 | null) => val !== null && setParams({ ...params, holeCount: val })}
                  >
                    <ToggleButton value={0}>Không lỗ</ToggleButton>
                    <ToggleButton value={2}>2 lỗ (2 đầu cánh)</ToggleButton>
                    <ToggleButton value={3}>3 lỗ (+ góc)</ToggleButton>
                  </ToggleButtonGroup>
                </Box>
              </Box>
            )}

            {params.kind === 't_plate' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Bề rộng ngang W (mm)', 'width', params.width)}
                {numField('Tổng chiều cao H (mm)', 'height', params.height)}
                {numField('Bề rộng chân đứng (mm)', 'stemWidth', params.stemWidth)}
                {numField('Bề rộng thanh ngang (mm)', 'topBarHeight', params.topBarHeight)}
                {numField('Bo góc trong R (mm)', 'innerFilletRadius', params.innerFilletRadius)}
                {numField('Đường kính 3 lỗ Ø (mm)', 'holeDiameter', params.holeDiameter, { disabled: !params.includeHoles })}
                <FormControlLabel
                  sx={{ gridColumn: 'span 2', m: 0 }}
                  control={
                    <Switch
                      size="small"
                      checked={params.includeHoles}
                      onChange={(e) => setParams({ ...params, includeHoles: e.target.checked })}
                    />
                  }
                  label={<Typography variant="caption">Tự động khoan 3 lỗ bu-lông căn giữa cánh</Typography>}
                />
              </Box>
            )}

            {params.kind === 'u_plate' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Tổng chiều rộng W (mm)', 'width', params.width)}
                {numField('Tổng chiều cao H (mm)', 'height', params.height)}
                {numField('Bản rộng 2 cánh đứng (mm)', 'legWidth', params.legWidth)}
                {numField('Bản rộng đáy U (mm)', 'baseHeight', params.baseHeight)}
                {numField('Bo góc trong R (mm)', 'innerFilletRadius', params.innerFilletRadius)}
                {numField('Đường kính 2 lỗ Ø (mm)', 'holeDiameter', params.holeDiameter, { disabled: !params.includeHoles })}
                <FormControlLabel
                  sx={{ gridColumn: 'span 2', m: 0 }}
                  control={
                    <Switch
                      size="small"
                      checked={params.includeHoles}
                      onChange={(e) => setParams({ ...params, includeHoles: e.target.checked })}
                    />
                  }
                  label={<Typography variant="caption">Tự động khoan 2 lỗ trên 2 cánh chữ U</Typography>}
                />
              </Box>
            )}

            {params.kind === 'trapezoid_plate' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Đáy dưới W1 (mm)', 'bottomWidth', params.bottomWidth)}
                {numField('Đáy trên W2 (mm)', 'topWidth', params.topWidth)}
                {numField('Chiều cao H (mm)', 'height', params.height)}
                {numField('Đường kính lỗ Ø (mm)', 'holeDiameter', params.holeDiameter, { disabled: params.holeCount === 0 })}
                <Box sx={{ gridColumn: 'span 2' }}>
                  <ToggleButtonGroup
                    exclusive
                    size="small"
                    fullWidth
                    value={params.holeCount}
                    onChange={(_, val: 0 | 2 | null) => val !== null && setParams({ ...params, holeCount: val })}
                  >
                    <ToggleButton value={0}>Không lỗ</ToggleButton>
                    <ToggleButton value={2}>2 lỗ cân giữa</ToggleButton>
                  </ToggleButtonGroup>
                </Box>
              </Box>
            )}

            {/* ---- Category 2: Flanges & Lugs ---- */}
            {params.kind === 'flange' && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Typography variant="caption" color="text.secondary">Chuẩn nhanh:</Typography>
                  {FLANGE_DN_PRESETS.map((p) => (
                    <Chip
                      key={p.label}
                      size="small"
                      variant="outlined"
                      label={p.label}
                      onClick={() => setParams({ kind: 'flange', ...p.params })}
                      sx={{ height: 22, fontSize: '0.72rem' }}
                    />
                  ))}
                </Box>
                <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                  {numField('Đường kính ngoài OD (mm)', 'outerDiameter', params.outerDiameter)}
                  {numField('Lỗ trong ID (mm, 0 = đặc)', 'innerDiameter', params.innerDiameter)}
                  {numField('Số lỗ bu-lông (N)', 'boltCount', params.boltCount, { step: 1 })}
                  {numField('Đường kính lỗ bu-lông Ø (mm)', 'boltHoleDiameter', params.boltHoleDiameter)}
                  {numField('Vòng chia lỗ PCD (mm)', 'boltCircleDiameter', params.boltCircleDiameter)}
                  {numField('Góc bắt đầu (°)', 'startAngleDeg', params.startAngleDeg)}
                </Box>
              </Box>
            )}

            {params.kind === 'square_flange' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Cạnh vuông S (mm)', 'size', params.size)}
                {numField('Bo 4 góc R (mm)', 'cornerRadius', params.cornerRadius)}
                {numField('Lỗ tròn tâm ID (mm, 0 = đặc)', 'innerDiameter', params.innerDiameter)}
                {numField('Đường kính lỗ bu-lông Ø (mm)', 'boltHoleDiameter', params.boltHoleDiameter)}
                <Box sx={{ gridColumn: 'span 2' }}>
                  <ToggleButtonGroup
                    exclusive
                    size="small"
                    fullWidth
                    value={params.boltPattern}
                    onChange={(_, val: '4_corner' | 'pcd' | null) =>
                      val && setParams({ ...params, boltPattern: val, boltCount: val === '4_corner' ? 4 : Math.max(4, params.boltCount) })
                    }
                  >
                    <ToggleButton value="4_corner">4 lỗ góc vuông</ToggleButton>
                    <ToggleButton value="pcd">Vòng chia tròn (PCD)</ToggleButton>
                  </ToggleButtonGroup>
                </Box>
                {numField(
                  params.boltPattern === '4_corner' ? 'Khoảng cách tâm lỗ vuông (mm)' : 'Đường kính vòng chia PCD (mm)',
                  'boltSpan',
                  params.boltSpan,
                  { span2: params.boltPattern === '4_corner' }
                )}
                {params.boltPattern === 'pcd' && numField('Số lỗ bu-lông (N)', 'boltCount', params.boltCount, { step: 1 })}
              </Box>
            )}

            {params.kind === 'washer' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Đường kính ngoài OD (mm)', 'outerDiameter', params.outerDiameter)}
                {numField('Đường kính trong ID (0 = đĩa đặc)', 'innerDiameter', params.innerDiameter)}
              </Box>
            )}

            {params.kind === 'sector_ring' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Bán kính ngoài R1 (mm)', 'outerRadius', params.outerRadius)}
                {numField('Bán kính trong R2 (0 = hình quạt)', 'innerRadius', params.innerRadius)}
                {numField('Góc mở cung (°)', 'sweepAngleDeg', params.sweepAngleDeg)}
                {numField('Số lỗ bu-lông (0 = không)', 'boltCount', params.boltCount, { step: 1 })}
                {numField('Đường kính lỗ bu-lông Ø (mm)', 'boltHoleDiameter', params.boltHoleDiameter, {
                  span2: true,
                  disabled: params.boltCount === 0,
                })}
              </Box>
            )}

            {params.kind === 'lifting_lug' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Chiều rộng chân đế (mm)', 'baseWidth', params.baseWidth)}
                {numField('Tổng chiều cao H (mm)', 'totalHeight', params.totalHeight)}
                {numField('Bán kính đầu tai R (mm)', 'headRadius', params.headRadius)}
                {numField('Đường kính lỗ chốt Ø (mm)', 'holeDiameter', params.holeDiameter)}
              </Box>
            )}

            {params.kind === 'link_strap' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Khoảng cách tâm 2 lỗ L (mm)', 'centerDistance', params.centerDistance, { span2: true })}
                {numField('Bán kính đầu 1 (R1)', 'end1Radius', params.end1Radius)}
                {numField('Bán kính đầu 2 (R2)', 'end2Radius', params.end2Radius)}
                {numField('Đường kính lỗ 1 (Ø1)', 'hole1Diameter', params.hole1Diameter)}
                {numField('Đường kính lỗ 2 (Ø2)', 'hole2Diameter', params.hole2Diameter)}
              </Box>
            )}

            {params.kind === 'slotted_plate' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Chiều dài tấm W (mm)', 'width', params.width)}
                {numField('Chiều rộng tấm H (mm)', 'height', params.height)}
                {numField('Tổng chiều dài rãnh (mm)', 'slotLength', params.slotLength)}
                {numField('Bề rộng rãnh (mm)', 'slotWidth', params.slotWidth)}
                {numField('Bo góc tấm R (mm)', 'cornerRadius', params.cornerRadius)}
                {numField('Khoảng cách tâm 2 rãnh (mm)', 'slotSpacing', params.slotSpacing, { disabled: params.slotCount === 1 })}
                <Box sx={{ gridColumn: 'span 2' }}>
                  <ToggleButtonGroup
                    exclusive
                    size="small"
                    fullWidth
                    value={params.slotCount}
                    onChange={(_, val: 1 | 2 | null) => val && setParams({ ...params, slotCount: val })}
                  >
                    <ToggleButton value={1}>1 rãnh giữa</ToggleButton>
                    <ToggleButton value={2}>2 rãnh đối xứng</ToggleButton>
                  </ToggleButtonGroup>
                </Box>
              </Box>
            )}

            {/* ---- Category 3: Structural & Mounts ---- */}
            {params.kind === 'gusset_triangle' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Cạnh đáy W (mm)', 'width', params.width)}
                {numField('Chiều cao H (mm)', 'height', params.height)}
                {numField('Vát góc vuông tránh mối hàn C (mm)', 'cornerChamfer', params.cornerChamfer, { span2: true })}
              </Box>
            )}

            {params.kind === 'gusset_chamfered' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Cạnh đáy W (mm)', 'width', params.width)}
                {numField('Chiều cao H (mm)', 'height', params.height)}
                {numField('Vát góc hàn C (mm)', 'cornerChamfer', params.cornerChamfer)}
                {numField('Lỗ giảm khối lượng Ø (0 = đặc)', 'lightenHoleDiameter', params.lightenHoleDiameter)}
                {numField('Đầu tù cạnh X (mm)', 'tipFlatX', params.tipFlatX)}
                {numField('Đầu tù cạnh Y (mm)', 'tipFlatY', params.tipFlatY)}
              </Box>
            )}

            {params.kind === 'regular_polygon' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Số cạnh (3–12)', 'sides', params.sides, { step: 1 })}
                {numField('Đường kính ngoại tiếp OD (mm)', 'outerDiameter', params.outerDiameter)}
                {numField('Lỗ tâm ID (mm, 0 = đặc)', 'innerDiameter', params.innerDiameter)}
                {numField('Số lỗ vòng PCD (0 = không)', 'boltCount', params.boltCount, { step: 1 })}
                {numField('Vòng chia lỗ PCD (mm)', 'boltCircleDiameter', params.boltCircleDiameter, { disabled: params.boltCount === 0 })}
                {numField('Đường kính lỗ bu-lông Ø (mm)', 'boltHoleDiameter', params.boltHoleDiameter, { disabled: params.boltCount === 0 })}
              </Box>
            )}

            {params.kind === 'motor_mount' && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Typography variant="caption" color="text.secondary">Chuẩn nhanh:</Typography>
                  {MOTOR_MOUNT_PRESETS.map((p) => (
                    <Chip
                      key={p.label}
                      size="small"
                      variant="outlined"
                      label={p.label}
                      onClick={() => setParams({ kind: 'motor_mount', ...p.params })}
                      sx={{ height: 22, fontSize: '0.72rem' }}
                    />
                  ))}
                </Box>
                <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                  {numField('Cạnh tấm vuông (mm)', 'plateSize', params.plateSize)}
                  {numField('Bo 4 góc R (mm)', 'cornerRadius', params.cornerRadius)}
                  {numField('Lỗ định tâm Ø (mm)', 'centerBoreDiameter', params.centerBoreDiameter)}
                  {numField('Khoảng cách 4 lỗ bắt (mm)', 'mountPitch', params.mountPitch)}
                  {numField('Đường kính 4 lỗ bắt Ø (mm)', 'mountHoleDiameter', params.mountHoleDiameter)}
                  {numField('Rãnh chỉnh căng đai (mm, 0 = tròn)', 'slotTravel', params.slotTravel)}
                </Box>
              </Box>
            )}

            {/* ---- Category 4: Sheet Metal Flat Patterns ---- */}
            {params.kind === 'box_pan_flat' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Chiều dài ngoài hộp L (mm)', 'outerLength', params.outerLength)}
                {numField('Chiều rộng ngoài hộp W (mm)', 'outerWidth', params.outerWidth)}
                {numField('Chiều cao thành gập H (mm)', 'flangeHeight', params.flangeHeight)}
                {numField('Độ dày tôn T (mm)', 'thickness', params.thickness, { step: 0.5 })}
                {numField('Hệ số K (chuẩn 0.33–0.45)', 'kFactor', params.kFactor, { step: 0.05 })}
                {numField('Khe hở thoát góc chấn (mm)', 'reliefGap', params.reliefGap, { step: 0.5 })}
              </Box>
            )}

            {params.kind === 'u_channel_flat' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Chiều dài máng L (mm)', 'length', params.length)}
                {numField('Bề rộng đáy U (mm)', 'webWidth', params.webWidth)}
                {numField('Chiều cao 2 thành H (mm)', 'flangeHeight', params.flangeHeight)}
                {numField('Độ dày tôn T (mm)', 'thickness', params.thickness, { step: 0.5 })}
                {numField('Hệ số K (0.33–0.45)', 'kFactor', params.kFactor, { step: 0.05 })}
                {numField('Số lỗ dọc đáy (0 = không)', 'holeCount', params.holeCount, { step: 1 })}
                {numField('Đường kính lỗ đáy Ø (mm)', 'holeDiameter', params.holeDiameter, {
                  span2: true,
                  disabled: params.holeCount === 0,
                })}
              </Box>
            )}

            {params.kind === 'cone_flat' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Đường kính đáy lớn D (mm)', 'bottomDiameter', params.bottomDiameter)}
                {numField('Đường kính miệng nhỏ d (mm)', 'topDiameter', params.topDiameter)}
                {numField('Chiều cao thẳng đứng H (mm)', 'verticalHeight', params.verticalHeight, { span2: true })}
              </Box>
            )}

            {/* ---- Category 5: Transmission & Nameplate ---- */}
            {params.kind === 'spur_gear' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Số răng Z (8–60)', 'teeth', params.teeth, { step: 1 })}
                {numField('Mô-đun M (mm)', 'moduleMm', params.moduleMm, { step: 0.5 })}
                {numField('Góc ăn khớp α (°)', 'pressureAngleDeg', params.pressureAngleDeg)}
                {numField('Lỗ trục Ø (mm, 0 = đặc)', 'boreDiameter', params.boreDiameter)}
                {numField('Bề rộng rãnh then (0 = không)', 'keywayWidth', params.keywayWidth, { disabled: params.boreDiameter === 0 })}
                {numField('Độ sâu rãnh then (mm)', 'keywayDepth', params.keywayDepth, { disabled: params.boreDiameter === 0 || params.keywayWidth === 0 })}
              </Box>
            )}

            {params.kind === 'sprocket' && (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Typography variant="caption" color="text.secondary">Cỡ xích:</Typography>
                  {SPROCKET_CHAIN_PRESETS.map((p) => (
                    <Chip
                      key={p.label}
                      size="small"
                      variant="outlined"
                      label={p.label}
                      onClick={() =>
                        setParams({ ...params, pitchMm: p.pitchMm, rollerDiameter: p.rollerDiameter })
                      }
                      sx={{ height: 22, fontSize: '0.72rem' }}
                    />
                  ))}
                </Box>
                <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                  {numField('Số răng Z (8–60)', 'teeth', params.teeth, { step: 1 })}
                  {numField('Bước xích P (mm)', 'pitchMm', params.pitchMm)}
                  {numField('Đường kính con lăn d1 (mm)', 'rollerDiameter', params.rollerDiameter)}
                  {numField('Lỗ trục Ø (mm, 0 = đặc)', 'boreDiameter', params.boreDiameter)}
                  {numField('Bề rộng rãnh then (0 = không)', 'keywayWidth', params.keywayWidth, { disabled: params.boreDiameter === 0 })}
                  {numField('Độ sâu rãnh then (mm)', 'keywayDepth', params.keywayDepth, { disabled: params.boreDiameter === 0 || params.keywayWidth === 0 })}
                </Box>
              </Box>
            )}

            {params.kind === 'nameplate' && (
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                {numField('Chiều dài tem W (mm)', 'width', params.width)}
                {numField('Chiều rộng tem H (mm)', 'height', params.height)}
                {numField('Bo 4 góc R (mm)', 'cornerRadius', params.cornerRadius)}
                {numField('Đường kính lỗ treo Ø (mm)', 'holeDiameter', params.holeDiameter)}
                {numField('Tâm lỗ cách mép (mm)', 'holeMargin', params.holeMargin, { span2: true })}
                <Box sx={{ gridColumn: 'span 2' }}>
                  <ToggleButtonGroup
                    exclusive
                    size="small"
                    fullWidth
                    value={params.holeLayout}
                    onChange={(_, val: '2_sides' | '4_corners' | 'top_hang' | null) =>
                      val && setParams({ ...params, holeLayout: val })
                    }
                  >
                    <ToggleButton value="4_corners">4 lỗ góc</ToggleButton>
                    <ToggleButton value="2_sides">2 lỗ 2 bên</ToggleButton>
                    <ToggleButton value="top_hang">1 lỗ treo trên</ToggleButton>
                  </ToggleButtonGroup>
                </Box>
              </Box>
            )}

            <Divider />

            {/* Quantity & Part Name */}
            <Box sx={{ display: 'grid', gridTemplateColumns: '115px 1fr', gap: 1.25 }}>
              <TextField
                size="small"
                label="Số lượng (SL)"
                type="text"
                value={quantityDraft}
                onChange={(e) => {
                  const raw = e.target.value.replace(/[^0-9]/g, '');
                  setQuantityDraft(raw);
                  if (raw) {
                    const parsed = Math.max(1, Math.min(99999, parseInt(raw, 10)));
                    if (Number.isFinite(parsed)) {
                      setQuantity(parsed);
                    }
                  }
                }}
                onBlur={() => {
                  const parsed = parseInt(quantityDraft, 10);
                  const safe = Number.isFinite(parsed) && parsed >= 1 ? Math.min(99999, parsed) : 1;
                  setQuantity(safe);
                  setQuantityDraft(String(safe));
                }}
                slotProps={{ htmlInput: { inputMode: 'numeric', pattern: '[0-9]*', 'data-testid': 'quickpart-qty-input' } }}
              />
              <TextField
                size="small"
                label="Tên chi tiết"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder={suggestedName}
                helperText={`File xuất: ${effectiveName}.dxf`}
              />
            </Box>

            {!validation.valid && (
              <Alert severity="error" sx={{ py: 0.5 }}>
                {validation.errors.map((e, i) => (
                  <Typography key={i} variant="caption" display="block">
                    • {e}
                  </Typography>
                ))}
              </Alert>
            )}

            {errorMsg && (
              <Alert severity="error" sx={{ py: 0.5 }}>
                {errorMsg}
              </Alert>
            )}
          </Box>

          {/* Right: Live SVG Preview (Desktop/Tablet only; mobile pins preview at top) */}
          {!isMobile && (
            <Paper
              variant="outlined"
              sx={{
                p: 1.5,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'space-between',
                bgcolor: '#f8fafc',
                minHeight: 310,
              }}
            >
              <Box
                sx={{
                  width: '100%',
                  flexGrow: 1,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minHeight: 230,
                }}
              >
                {renderLiveSvg(245)}
              </Box>

              {previewResult?.flatInfo && (
                <Typography variant="caption" color="primary.dark" fontWeight="medium" sx={{ mb: 0.75, textAlign: 'center' }}>
                  {previewResult.flatInfo}
                </Typography>
              )}

              {hasBendGuides && (
                <Typography variant="caption" color="warning.dark" sx={{ mb: 0.5, fontSize: '0.72rem' }}>
                  — — Đường nét đứt cam: vị trí nếp gấp chấn (chỉ hiển thị tham khảo, file DXF chỉ xuất biên cắt kín)
                </Typography>
              )}

              {previewResult && (
                <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', justifyContent: 'center', mt: 0.5 }}>
                  <Chip size="small" label={`${previewResult.bounds.width} × ${previewResult.bounds.height} mm`} />
                  <Chip size="small" label={`Cắt: ${(previewResult.perimeterMm / 1000).toFixed(2)} m`} />
                  <Chip size="small" label={`Lỗ: ${previewResult.holeCount}`} />
                  <Chip size="small" label={`DT: ${(previewResult.areaMm2 / 1e6).toFixed(4)} m²`} />
                </Box>
              )}
            </Paper>
          )}
            </Box>
          </>
        )}
      </DialogContent>

      {isMobile ? (
        mobileStep === 2 && (
          <DialogActions
            sx={{
              px: 1.5,
              pt: 1.25,
              pb: 'calc(12px + env(safe-area-inset-bottom, 0px))',
              borderTop: '1px solid #E2E8F0',
              bgcolor: '#FFFFFF',
              flexShrink: 0,
              gap: 1,
            }}
          >
            <Button
              variant="outlined"
              startIcon={saving ? <CircularProgress size={16} /> : <AddCircleOutlineIcon />}
              disabled={!validation.valid || saving}
              onClick={() => handleSubmit(true)}
              sx={{ minHeight: 44, fontWeight: 700, borderRadius: 2, whiteSpace: 'nowrap' }}
            >
              Tạo tiếp
            </Button>
            <Button
              variant="contained"
              fullWidth
              startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <CheckIcon />}
              disabled={!validation.valid || saving}
              onClick={() => handleSubmit(false)}
              data-testid="quickpart-mobile-submit-btn"
              sx={{ minHeight: 44, fontWeight: 800, borderRadius: 2 }}
            >
              + Thêm vào báo giá
            </Button>
          </DialogActions>
        )
      ) : (
        <DialogActions sx={{ px: 2, py: 1.25 }}>
          <Button onClick={onClose} disabled={saving}>
            Đóng
          </Button>
          <Button
            variant="outlined"
            startIcon={saving ? <CircularProgress size={16} /> : <AddCircleOutlineIcon />}
            disabled={!validation.valid || saving}
            onClick={() => handleSubmit(true)}
          >
            Thêm & Tạo tiếp
          </Button>
          <Button
            variant="contained"
            startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <CheckIcon />}
            disabled={!validation.valid || saving}
            onClick={() => handleSubmit(false)}
          >
            Thêm vào báo giá
          </Button>
        </DialogActions>
      )}
    </Dialog>
  );
}
