import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  Snackbar,
  Tooltip,
  Typography,
  Paper,
  Stack,
  TextField,
  CircularProgress,
  ToggleButton,
  ToggleButtonGroup,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import PhotoLibraryOutlinedIcon from '@mui/icons-material/PhotoLibraryOutlined';
import StraightenIcon from '@mui/icons-material/Straighten';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import AddShoppingCartIcon from '@mui/icons-material/AddShoppingCart';
import PlaylistAddCheckIcon from '@mui/icons-material/PlaylistAddCheck';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import { useNavigate } from 'react-router-dom';
import { useResponsiveLayout } from '../../../hooks/useResponsiveLayout';
import { isWebPlatform } from '../../../platform';
import {
  DEFAULT_CALIBRATION_CONFIG,
  DEFAULT_TRACE_PARAMS,
  type BoardType,
  type CadPrimitive,
  type CalibrationConfig,
  type CalibrationMode,
  type Point2D,
  type PolylinePrimitive,
  type RgbaImage,
  type SymmetryMasterSide,
  type TraceParams,
  type TracePipelineOutput,
  type TraceReport,
} from '../core/types';
import { loadImageFromBytes, loadImageFromFile } from '../core/calibration/browserImageLoader';
import { disposePhotoCadWorker, runPhotoTraceAsync } from '../worker/photoCadWorkerClient';
import { addPhotoItemToQuote, canAddPhotoToQuote } from '../bridge/photoCadQuoteBridge';
import { openPhotoItemInMiniCad } from '../bridge/photoCadMiniCadBridge';
import {
  deleteInnerFeature,
  inspectOuterPolylineCorners,
  recomputeCadReportAndDxf,
  resizeOuterDimensionsMm,
  setOuterPolylineCornerRadius,
  updateCircleFeature,
  updateSlotDimensions,
} from '../interactive/cadGeometryEdit';
import { PhotoQueueStrip, type PhotoQueueItem } from './PhotoQueueStrip';
import { PhotoOverlayCanvas } from './PhotoOverlayCanvas';

export type PhotoModalOrigin = '/upload' | '/library' | 'minicad';

export interface PhotoToCadModalProps {
  open: boolean;
  onClose: () => void;
  origin: PhotoModalOrigin;
  /** Optional dropped filesystem image paths (from Tauri file-drop in FileUpload.tsx) */
  initialPaths?: string[];
  /** Optional initial browser File objects */
  initialFiles?: File[];
  onClearInitialInputs?: () => void;
  onAddedToQuote?: (addedIds: string[], meta?: { hasRemainingPending: boolean }) => void;
  onOpenedInMiniCad?: (tabId: string) => void;
}

interface CadHistorySnapshot {
  primitives: CadPrimitive[];
  report: TraceReport;
}

interface ItemEditHistory {
  autoPrimitives: CadPrimitive[];
  autoReport: TraceReport;
  undoStack: CadHistorySnapshot[];
  redoStack: CadHistorySnapshot[];
}

const MAX_UNDO_STEPS = 40;

function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function renderRgbaToCanvas(img: RgbaImage): HTMLCanvasElement | null {
  if (img.width <= 0 || img.height <= 0) return null;
  const off = document.createElement('canvas');
  off.width = img.width;
  off.height = img.height;
  const ctx = off.getContext('2d');
  if (!ctx) return null;
  const id = ctx.createImageData(img.width, img.height);
  id.data.set(img.data);
  ctx.putImageData(id, 0, 0);
  return off;
}

function makeThumbnailDataUrl(sourceCanvas: HTMLCanvasElement | null, maxSide = 96): string {
  if (!sourceCanvas || sourceCanvas.width <= 0 || sourceCanvas.height <= 0) return '';
  const scale = Math.min(1, maxSide / Math.max(1, sourceCanvas.width, sourceCanvas.height));
  const tw = Math.max(1, Math.round(sourceCanvas.width * scale));
  const th = Math.max(1, Math.round(sourceCanvas.height * scale));
  const dst = document.createElement('canvas');
  dst.width = tw;
  dst.height = th;
  const dctx = dst.getContext('2d');
  if (!dctx) return '';
  dctx.drawImage(sourceCanvas, 0, 0, tw, th);
  return dst.toDataURL('image/jpeg', 0.8);
}

interface EditableMetricInputProps {
  ariaLabel: string;
  testId?: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  width?: number | string;
  height?: number;
  fontSize?: number;
  highlight?: boolean;
  disabled?: boolean;
  onCommit: (nextVal: number) => void;
}

const EditableMetricInput: React.FC<EditableMetricInputProps> = ({
  ariaLabel,
  testId,
  value,
  min = 0.1,
  max = 5000,
  step = 0.1,
  decimals = 2,
  width = 64,
  height = 22,
  fontSize = 11.5,
  highlight = false,
  disabled = false,
  onCommit,
}) => {
  const [draft, setDraft] = useState(value.toFixed(decimals));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(value.toFixed(decimals));
    }
  }, [value, decimals, focused]);

  const commitDraft = (raw: string) => {
    const parsed = parseFloat(raw);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
      setDraft(value.toFixed(decimals));
      return;
    }
    if (Math.abs(parsed - value) > 1e-4) {
      onCommit(parsed);
    }
    setDraft(parsed.toFixed(decimals));
  };

  return (
    <input
      type="number"
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      aria-label={ariaLabel}
      data-testid={testId}
      value={draft}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        commitDraft(draft);
      }}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitDraft(draft);
          (e.target as HTMLInputElement).blur();
        } else if (e.key === 'Escape') {
          setDraft(value.toFixed(decimals));
          (e.target as HTMLInputElement).blur();
        }
      }}
      style={{
        width,
        height,
        padding: '0 4px',
        borderRadius: 4,
        border: `1px solid ${highlight ? '#16a34a' : '#cbd5e1'}`,
        background: '#ffffff',
        color: highlight ? '#15803d' : '#0f172a',
        fontFamily: 'Consolas, ui-monospace, monospace',
        fontSize,
        fontWeight: 700,
        fontVariantNumeric: 'tabular-nums',
        MozAppearance: 'textfield',
      }}
    />
  );
};

class PhotoCadModalErrorBoundary extends React.Component<
  { onReset: () => void; children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <Box
          sx={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 1.5,
            p: 3,
            bgcolor: '#f8f9fa',
            color: '#b91c1c',
            textAlign: 'center',
          }}
        >
          <Typography variant="subtitle1" sx={{ fontWeight: 700, color: '#991b1b' }}>
            Đã xảy ra lỗi hiển thị trong khung xem ảnh
          </Typography>
          <Typography variant="body2" sx={{ color: '#475569', maxWidth: 480 }}>
            {this.state.error.message}
          </Typography>
          <Button
            size="small"
            variant="contained"
            onClick={() => {
              this.setState({ error: null });
              this.props.onReset();
            }}
            sx={{ bgcolor: '#1976d2', '&:hover': { bgcolor: '#1565c0' }, textTransform: 'none' }}
          >
            Khôi phục khung làm việc
          </Button>
        </Box>
      );
    }
    return this.props.children;
  }
}

let queueSeq = 1;

export const PhotoToCadModal: React.FC<PhotoToCadModalProps> = ({
  open,
  onClose,
  origin,
  initialPaths,
  initialFiles,
  onClearInitialInputs,
  onAddedToQuote,
  onOpenedInMiniCad,
}) => {
  const navigate = useNavigate();
  const { isMobile } = useResponsiveLayout();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const caliperInputRef = useRef<HTMLInputElement | null>(null);
  const [mobileStep, setMobileStep] = useState<1 | 2 | 3>(1);
  const abortMapRef = useRef<Map<string, AbortController>>(new Map());
  const processingIdsRef = useRef<Set<string>>(new Set());

  // Ref-backed heavy binary storage & per-item undo history (ZERO typed arrays in React state/props!)
  const sourceImageMapRef = useRef<Map<string, RgbaImage>>(new Map());
  const rectifiedImageMapRef = useRef<Map<string, RgbaImage>>(new Map());
  const underlayCanvasMapRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const fullOutputMapRef = useRef<Map<string, TracePipelineOutput>>(new Map());
  const editHistoryMapRef = useRef<Map<string, ItemEditHistory>>(new Map());

  const [items, setItems] = useState<PhotoQueueItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [selectedHoleId, setSelectedHoleId] = useState<string | null>(null);
  const [rulerActive, setRulerActive] = useState(false);
  const [editMode, setEditMode] = useState(true);
  const [magneticSnap, setMagneticSnap] = useState(true);
  const [addHoleMode, setAddHoleMode] = useState(false);
  const [syncGroupHoles, setSyncGroupHoles] = useState(true);
  const [historyRev, setHistoryRev] = useState(0);
  const [refInputText, setRefInputText] = useState('');
  const [mobileQtyDraft, setMobileQtyDraft] = useState('1');
  const [committing, setCommitting] = useState(false);
  const [snackbar, setSnackbar] = useState<{
    open: boolean;
    message: string;
    severity: 'success' | 'warning' | 'error';
  }>({
    open: false,
    message: '',
    severity: 'success',
  });

  const showToast = useCallback(
    (message: string, severity: 'success' | 'warning' | 'error' = 'success') => {
      setSnackbar({ open: true, message, severity });
    },
    []
  );

  const activeItem = useMemo(
    () => items.find((it) => it.id === activeId) ?? items[0] ?? null,
    [items, activeId]
  );

  const getActiveUnderlayCanvas = useCallback((): HTMLCanvasElement | null => {
    if (!activeItem) return null;
    return underlayCanvasMapRef.current.get(activeItem.id) ?? null;
  }, [activeItem?.id]);

  const getActiveSourceImage = useCallback((): RgbaImage | null => {
    if (!activeItem) return null;
    return (
      rectifiedImageMapRef.current.get(activeItem.id) ??
      sourceImageMapRef.current.get(activeItem.id) ??
      null
    );
  }, [activeItem?.id]);

  // Helper to commit a geometry edit atomically into item state, ref-backed DXF output, and Undo stack
  const commitItemGeometry = useCallback(
    (
      item: PhotoQueueItem,
      beforePrims: CadPrimitive[],
      beforeReport: TraceReport,
      nextPrims: CadPrimitive[],
      opts?: {
        promoteManualScale?: boolean;
        selectFeatureId?: string | null;
      }
    ) => {
      const partName = item.filename.replace(/\.[^.]+$/, '');
      const reportForRecompute: TraceReport =
        opts?.promoteManualScale && beforeReport.scaleStatus === 'estimated-uncalibrated'
          ? { ...beforeReport, scaleStatus: 'calibrated-manual' }
          : beforeReport;

      const recomputed = recomputeCadReportAndDxf(nextPrims, reportForRecompute, {
        includeDimensions: true,
        partName,
        autoLevelDxf: item.params.autoLevelDxf !== false,
      });

      const finalReport: TraceReport =
        opts?.promoteManualScale && recomputed.report.scaleStatus === 'estimated-uncalibrated'
          ? { ...recomputed.report, scaleStatus: 'calibrated-manual' }
          : recomputed.report;

      // Update per-item undo stack
      let hist = editHistoryMapRef.current.get(item.id);
      if (!hist) {
        hist = {
          autoPrimitives: beforePrims,
          autoReport: beforeReport,
          undoStack: [],
          redoStack: [],
        };
        editHistoryMapRef.current.set(item.id, hist);
      }
      hist.undoStack.push({ primitives: beforePrims, report: beforeReport });
      if (hist.undoStack.length > MAX_UNDO_STEPS) {
        hist.undoStack.shift();
      }
      hist.redoStack = [];

      // Keep ref-backed TracePipelineOutput 100% synced for Quote / MiniCAD bridges
      const prevFull = fullOutputMapRef.current.get(item.id);
      if (prevFull) {
        fullOutputMapRef.current.set(item.id, {
          ...prevFull,
          primitives: recomputed.primitives,
          report: finalReport,
          dxfText: recomputed.dxfText,
        });
      }

      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? {
                ...it,
                primitives: recomputed.primitives,
                report: finalReport,
                holeOverrides: {},
              }
            : it
        )
      );
      setHistoryRev((r) => r + 1);

      if (opts?.selectFeatureId !== undefined) {
        setSelectedHoleId(opts.selectFeatureId);
      }
    },
    []
  );

  // Live 60 FPS preview during grip drag (updates primitives + lightweight report without pushing Undo)
  const handlePreviewPrimitives = useCallback(
    (nextPrims: CadPrimitive[]) => {
      if (!activeItem || !activeItem.report) return;
      const targetId = activeItem.id;
      const baseReport = activeItem.report;
      const partName = activeItem.filename.replace(/\.[^.]+$/, '');
      const recomputed = recomputeCadReportAndDxf(nextPrims, baseReport, {
        includeDimensions: false,
        partName,
        autoLevelDxf: activeItem.params.autoLevelDxf !== false,
      });
      setItems((prev) =>
        prev.map((it) =>
          it.id === targetId
            ? {
                ...it,
                primitives: recomputed.primitives,
                report: recomputed.report,
              }
            : it
        )
      );
    },
    [activeItem]
  );

  const handleCommitCanvasPrimitives = useCallback(
    (
      beforePrims: CadPrimitive[],
      beforeReport: TraceReport,
      afterPrims: CadPrimitive[],
      selectFeatureId?: string | null
    ) => {
      if (!activeItem) return;
      commitItemGeometry(activeItem, beforePrims, beforeReport, afterPrims, {
        selectFeatureId,
      });
      if (selectFeatureId) {
        setAddHoleMode(false);
      }
    },
    [activeItem, commitItemGeometry]
  );

  const applyRestoredSnapshot = useCallback(
    (item: PhotoQueueItem, snapshot: CadHistorySnapshot) => {
      const partName = item.filename.replace(/\.[^.]+$/, '');
      const recomputed = recomputeCadReportAndDxf(snapshot.primitives, snapshot.report, {
        includeDimensions: true,
        partName,
        autoLevelDxf: item.params.autoLevelDxf !== false,
      });
      const prevFull = fullOutputMapRef.current.get(item.id);
      if (prevFull) {
        fullOutputMapRef.current.set(item.id, {
          ...prevFull,
          primitives: recomputed.primitives,
          report: {
            ...recomputed.report,
            scaleStatus: snapshot.report.scaleStatus,
          },
          dxfText: recomputed.dxfText,
        });
      }
      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? {
                ...it,
                primitives: recomputed.primitives,
                report: {
                  ...recomputed.report,
                  scaleStatus: snapshot.report.scaleStatus,
                },
                holeOverrides: {},
              }
            : it
        )
      );
      setHistoryRev((r) => r + 1);
    },
    []
  );

  const handleUndo = useCallback(() => {
    if (!activeItem || !activeItem.report) return;
    const hist = editHistoryMapRef.current.get(activeItem.id);
    if (!hist || hist.undoStack.length === 0) return;
    const prevSnap = hist.undoStack.pop()!;
    hist.redoStack.push({ primitives: activeItem.primitives, report: activeItem.report });
    applyRestoredSnapshot(activeItem, prevSnap);
  }, [activeItem, applyRestoredSnapshot]);

  const handleRedo = useCallback(() => {
    if (!activeItem || !activeItem.report) return;
    const hist = editHistoryMapRef.current.get(activeItem.id);
    if (!hist || hist.redoStack.length === 0) return;
    const nextSnap = hist.redoStack.pop()!;
    hist.undoStack.push({ primitives: activeItem.primitives, report: activeItem.report });
    applyRestoredSnapshot(activeItem, nextSnap);
  }, [activeItem, applyRestoredSnapshot]);

  const handleResetToAuto = useCallback(() => {
    if (!activeItem || !activeItem.report) return;
    const hist = editHistoryMapRef.current.get(activeItem.id);
    if (!hist) return;
    hist.undoStack.push({ primitives: activeItem.primitives, report: activeItem.report });
    if (hist.undoStack.length > MAX_UNDO_STEPS) hist.undoStack.shift();
    hist.redoStack = [];
    applyRestoredSnapshot(activeItem, {
      primitives: hist.autoPrimitives,
      report: hist.autoReport,
    });
    setSelectedHoleId(null);
    showToast('Đã khôi phục đường viền dò tự động ban đầu.', 'success');
  }, [activeItem, applyRestoredSnapshot, showToast]);

  const handleDeleteFeature = useCallback(
    (featureId: string) => {
      if (!activeItem || !activeItem.report) return;
      const target = activeItem.primitives.find((p) => p.id === featureId);
      if (!target || target.role === 'outer') return;
      const nextPrims = deleteInnerFeature(activeItem.primitives, featureId);
      commitItemGeometry(activeItem, activeItem.primitives, activeItem.report, nextPrims, {
        selectFeatureId: null,
      });
    },
    [activeItem, commitItemGeometry]
  );

  const handleDeleteSelectedHole = useCallback(() => {
    if (selectedHoleId) {
      handleDeleteFeature(selectedHoleId);
    }
  }, [selectedHoleId, handleDeleteFeature]);

  // Parametric W / H resize in Card 3
  const handleResizeOuterDim = useCallback(
    (target: { widthMm?: number; heightMm?: number }) => {
      if (!activeItem || !activeItem.report) return;
      const nextPrims = resizeOuterDimensionsMm(activeItem.primitives, activeItem.report, target);
      commitItemGeometry(activeItem, activeItem.primitives, activeItem.report, nextPrims, {
        promoteManualScale: true,
      });
    },
    [activeItem, commitItemGeometry]
  );

  // Confirm manual scale unlock after user manually refined edges on an uncalibrated photo
  const handleConfirmManualScale = useCallback(() => {
    if (!activeItem || !activeItem.report) return;
    commitItemGeometry(activeItem, activeItem.primitives, activeItem.report, activeItem.primitives, {
      promoteManualScale: true,
    });
    showToast('Đã xác nhận kích thước hiện tại là tỷ lệ chuẩn (mm).', 'success');
  }, [activeItem, commitItemGeometry, showToast]);

  // Edit outer fillet corner radius R (mm)
  const handleEditCornerRadius = useCallback(
    (cornerIndex: number, newRadiusMm: number) => {
      if (!activeItem || !activeItem.report) return;
      const outerIdx = activeItem.primitives.findIndex(
        (p) => p.role === 'outer' && p.type === 'POLYLINE' && p.closed
      );
      if (outerIdx < 0) return;
      const outerPoly = activeItem.primitives[outerIdx] as PolylinePrimitive;
      const nextOuter = setOuterPolylineCornerRadius(outerPoly, cornerIndex, newRadiusMm);
      const nextPrims = activeItem.primitives.map((p, idx) => (idx === outerIdx ? nextOuter : p));
      commitItemGeometry(activeItem, activeItem.primitives, activeItem.report, nextPrims);
    },
    [activeItem, commitItemGeometry]
  );

  // Edit circle diameter (with optional group sync)
  const handleEditCircleDiameter = useCallback(
    (holeId: string, diameterMm: number) => {
      if (!activeItem || !activeItem.report) return;
      const nextPrims = updateCircleFeature(
        activeItem.primitives,
        holeId,
        { diameterMm },
        syncGroupHoles,
        activeItem.report.holes
      );
      commitItemGeometry(activeItem, activeItem.primitives, activeItem.report, nextPrims);
    },
    [activeItem, syncGroupHoles, commitItemGeometry]
  );

  // Edit slot length or width independently (with optional group sync)
  const handleEditSlotDim = useCallback(
    (slotId: string, patch: { lengthMm?: number; widthMm?: number }) => {
      if (!activeItem || !activeItem.report) return;
      const nextPrims = updateSlotDimensions(
        activeItem.primitives,
        slotId,
        patch,
        syncGroupHoles,
        activeItem.report.holes
      );
      commitItemGeometry(activeItem, activeItem.primitives, activeItem.report, nextPrims);
    },
    [activeItem, syncGroupHoles, commitItemGeometry]
  );

  const buildEffectiveOutputForItem = useCallback((item: PhotoQueueItem): TracePipelineOutput | null => {
    const rawOut = fullOutputMapRef.current.get(item.id);
    if (!rawOut || !item.report) return null;
    return {
      ...rawOut,
      primitives: item.primitives,
      report: item.report,
    };
  }, []);

  // Keep caliper input synced to the active queue item
  useEffect(() => {
    if (!activeItem) {
      setRefInputText('');
      return;
    }
    setRefInputText(
      activeItem.calibration.referenceMm !== undefined
        ? String(activeItem.calibration.referenceMm)
        : ''
    );
    setSelectedHoleId(null);
    setRulerActive(false);
    setAddHoleMode(false);
  }, [activeItem?.id, activeItem?.calibration.referenceMm]);

  // Auto-focus caliper input when active item finishes tracing in uncalibrated mode
  const lastAutoFocusIdRef = useRef<string>('');
  useEffect(() => {
    if (
      open &&
      activeItem &&
      activeItem.status === 'ready' &&
      activeItem.report?.scaleStatus === 'estimated-uncalibrated' &&
      lastAutoFocusIdRef.current !== activeItem.id
    ) {
      lastAutoFocusIdRef.current = activeItem.id;
      window.setTimeout(() => caliperInputRef.current?.focus(), 60);
    }
  }, [open, activeItem]);

  // Keyboard shortcuts (Ctrl+Z Undo, Ctrl+Y / Ctrl+Shift+Z Redo, Delete hole, Escape cancel mode)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditingText) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedHoleId) {
        e.preventDefault();
        handleDeleteSelectedHole();
        return;
      }
      if (e.key === 'Escape') {
        if (addHoleMode) {
          e.preventDefault();
          setAddHoleMode(false);
        } else if (rulerActive) {
          e.preventDefault();
          setRulerActive(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, selectedHoleId, addHoleMode, rulerActive, handleUndo, handleRedo, handleDeleteSelectedHole]);

  // Clean up worker & abort pending traces whenever the modal closes
  useEffect(() => {
    if (!open) {
      for (const ctrl of abortMapRef.current.values()) ctrl.abort();
      abortMapRef.current.clear();
      processingIdsRef.current.clear();
      disposePhotoCadWorker();
    }
  }, [open]);

  // Release ref-backed buffers on unmount
  useEffect(() => {
    return () => {
      sourceImageMapRef.current.clear();
      rectifiedImageMapRef.current.clear();
      underlayCanvasMapRef.current.clear();
      fullOutputMapRef.current.clear();
      editHistoryMapRef.current.clear();
      disposePhotoCadWorker();
    };
  }, []);

  const createPlaceholderItem = (filename: string): PhotoQueueItem => ({
    id: `photo-${Date.now()}-${queueSeq++}`,
    filename,
    thumbnailUrl: '',
    hasImage: false,
    imgWidthPx: 0,
    imgHeightPx: 0,
    mmPerPx: DEFAULT_CALIBRATION_CONFIG.fallbackMmPerPx ?? 0.15,
    underlayRev: 0,
    calibration: { ...DEFAULT_CALIBRATION_CONFIG },
    params: { ...DEFAULT_TRACE_PARAMS },
    quantity: 1,
    holeOverrides: {},
    primitives: [],
    report: null,
    calibrationWarnings: [],
    status: 'loading',
  });

  // Enqueue browser File objects
  const enqueueFiles = useCallback(async (files: File[]) => {
    if (files.length === 0) return;

    const placeholders = files.map((file) =>
      createPlaceholderItem(file.name || `photo-${queueSeq}.jpg`)
    );

    setItems((prev) => [...prev, ...placeholders]);
    setActiveId((prev) => prev ?? placeholders[0].id);

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const itemId = placeholders[i].id;
      try {
        const rgba = await loadImageFromFile(file);
        sourceImageMapRef.current.set(itemId, rgba);
        const canvas = renderRgbaToCanvas(rgba);
        if (canvas) underlayCanvasMapRef.current.set(itemId, canvas);
        const thumb = makeThumbnailDataUrl(canvas);
        setItems((prev) =>
          prev.map((it) =>
            it.id === itemId
              ? {
                  ...it,
                  hasImage: true,
                  exifWarning: rgba.exifWarning,
                  imgWidthPx: rgba.width,
                  imgHeightPx: rgba.height,
                  thumbnailUrl: thumb,
                  underlayRev: it.underlayRev + 1,
                  status: 'queued',
                  error: undefined,
                }
              : it
          )
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setItems((prev) =>
          prev.map((it) => (it.id === itemId ? { ...it, status: 'error', error: msg } : it))
        );
      }
    }
  }, []);

  // Enqueue filesystem paths (Tauri file-drop with convertFileSrc fallback)
  const enqueuePaths = useCallback(async (paths: string[]) => {
    if (paths.length === 0) return;

    const placeholders = paths.map((p) => {
      const name = p.split(/[\\/]/).pop() || `photo-${queueSeq}.jpg`;
      return createPlaceholderItem(name);
    });

    setItems((prev) => [...prev, ...placeholders]);
    setActiveId((prev) => prev ?? placeholders[0].id);

    try {
      const { getAppPlatform } = await import('../../../platform');
      for (let i = 0; i < paths.length; i++) {
        const filePath = paths[i];
        const itemId = placeholders[i].id;
        const filename = placeholders[i].filename;
        try {
          const bytes = await getAppPlatform().files.readBinaryFile(filePath);
          if (!bytes || bytes.byteLength === 0) {
            throw new Error('Không đọc được dữ liệu ảnh');
          }
          const rgba = await loadImageFromBytes(bytes, filename);
          sourceImageMapRef.current.set(itemId, rgba);
          const canvas = renderRgbaToCanvas(rgba);
          if (canvas) underlayCanvasMapRef.current.set(itemId, canvas);
          const thumb = makeThumbnailDataUrl(canvas);
          setItems((prev) =>
            prev.map((it) =>
              it.id === itemId
                ? {
                    ...it,
                    hasImage: true,
                    exifWarning: rgba.exifWarning,
                    imgWidthPx: rgba.width,
                    imgHeightPx: rgba.height,
                    thumbnailUrl: thumb,
                    underlayRev: it.underlayRev + 1,
                    status: 'queued',
                    error: undefined,
                  }
                : it
            )
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          setItems((prev) =>
            prev.map((it) => (it.id === itemId ? { ...it, status: 'error', error: msg } : it))
          );
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setItems((prev) =>
        prev.map((it) =>
          placeholders.some((p) => p.id === it.id)
            ? { ...it, status: 'error', error: `Không đọc được file ảnh: ${msg}` }
            : it
        )
      );
    }
  }, []);

  // Consume external dropped paths / initial files when modal opens
  useEffect(() => {
    if (!open) return;
    if (initialPaths && initialPaths.length > 0) {
      void enqueuePaths(initialPaths);
      onClearInitialInputs?.();
    } else if (initialFiles && initialFiles.length > 0) {
      void enqueueFiles(initialFiles);
      onClearInitialInputs?.();
    }
  }, [open, initialPaths, initialFiles, enqueuePaths, enqueueFiles, onClearInitialInputs]);

  // Native drag-drop listener while PhotoToCadModal is open (Desktop Tauri mode; Web uses HTML5 dropzone)
  useEffect(() => {
    if (!open || typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) {
      return;
    }

    let cancelled = false;
    let unlistenFn: (() => void) | undefined;

    void import('../../../platform')
      .then(({ getAppPlatform }) => {
        if (cancelled) return;
        unlistenFn = getAppPlatform().subscribeNativeFileDrop((droppedPaths) => {
          if (cancelled) return;
          const imgPaths = droppedPaths.filter((p) =>
            /\.(jpe?g|png|webp|heic|heif)$/i.test(p),
          );
          if (imgPaths.length > 0) {
            void enqueuePaths(imgPaths);
          }
        });
      })
      .catch(() => {
        // Ignore in non-Tauri environments
      });

    return () => {
      cancelled = true;
      if (unlistenFn) {
        unlistenFn();
      }
    };
  }, [open, enqueuePaths]);

  // Global Ctrl+V paste while modal is open
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const clipboardItems = e.clipboardData?.items;
      if (!clipboardItems) return;
      const pastedFiles: File[] = [];
      for (let i = 0; i < clipboardItems.length; i++) {
        const ci = clipboardItems[i];
        if (ci.type.startsWith('image/')) {
          const blob = ci.getAsFile();
          if (blob) {
            const ext = ci.type.split('/')[1] || 'png';
            pastedFiles.push(new File([blob], `zalo-paste-${Date.now()}.${ext}`, { type: ci.type }));
          }
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        void enqueueFiles(pastedFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open, enqueueFiles]);

  // Sequential background worker execution for any queued items
  useEffect(() => {
    if (!open) return;
    const nextQueued = items.find(
      (it) => it.status === 'queued' && it.hasImage && !processingIdsRef.current.has(it.id)
    );
    if (!nextQueued) return;
    const image = sourceImageMapRef.current.get(nextQueued.id);
    if (!image) return;

    const itemId = nextQueued.id;
    const calibration = nextQueued.calibration;
    const params = nextQueued.params;
    const filename = nextQueued.filename;

    abortMapRef.current.get(itemId)?.abort();
    const controller = new AbortController();
    abortMapRef.current.set(itemId, controller);
    processingIdsRef.current.add(itemId);

    setItems((prev) =>
      prev.map((it) => (it.id === itemId ? { ...it, status: 'processing', error: undefined } : it))
    );

    runPhotoTraceAsync(
      {
        image,
        calibration,
        params,
        dxfOptions: {
          includeDimensions: true,
          partName: filename.replace(/\.[^.]+$/, ''),
          autoLevelDxf: params.autoLevelDxf !== false,
        },
      },
      controller.signal
    )
      .then((output) => {
        if (controller.signal.aborted) return;
        processingIdsRef.current.delete(itemId);

        // Keep rectified image buffer in ref ONLY when homography warped the photo
        if (output.calibration.homography) {
          rectifiedImageMapRef.current.set(itemId, output.calibration.rectifiedImage);
        } else {
          rectifiedImageMapRef.current.delete(itemId);
        }

        // Keep lightweight TracePipelineOutput in ref (stripped of duplicate pixel arrays)
        fullOutputMapRef.current.set(itemId, {
          calibration: {
            ...output.calibration,
            rectifiedImage: {
              width: output.calibration.rectifiedImage.width,
              height: output.calibration.rectifiedImage.height,
              data: new Uint8ClampedArray(0),
              filename: output.calibration.rectifiedImage.filename,
              exifWarning: output.calibration.rectifiedImage.exifWarning,
            },
          },
          primitives: output.primitives,
          report: output.report,
          dxfText: output.dxfText,
        });

        // Reset item's edit history snapshot to this fresh auto result
        editHistoryMapRef.current.set(itemId, {
          autoPrimitives: output.primitives,
          autoReport: output.report,
          undoStack: [],
          redoStack: [],
        });
        setHistoryRev((r) => r + 1);

        const needsUnderlayUpdate =
          Boolean(output.calibration.homography) || !underlayCanvasMapRef.current.has(itemId);
        if (needsUnderlayUpdate) {
          const rectCanvas = renderRgbaToCanvas(output.calibration.rectifiedImage);
          if (rectCanvas) {
            underlayCanvasMapRef.current.set(itemId, rectCanvas);
          }
        }

        const hasOuter = output.report.outerCount > 0 && output.primitives.length > 0;
        setItems((prev) =>
          prev.map((it) => {
            if (it.id !== itemId) return it;
            const nextCommon = {
              imgWidthPx: output.calibration.rectifiedImage.width,
              imgHeightPx: output.calibration.rectifiedImage.height,
              mmPerPx: output.calibration.mmPerPx,
              underlayRev: needsUnderlayUpdate ? it.underlayRev + 1 : it.underlayRev,
              primitives: output.primitives,
              report: output.report,
              detectedMarkers: output.calibration.detectedMarkers,
              calibrationWarnings: output.calibration.warnings,
            };
            if (!hasOuter) {
              return {
                ...it,
                ...nextCommon,
                status: 'error',
                error:
                  'Không tách được biên phôi rõ ràng khỏi nền. Hãy thử tăng độ tương phản nền hoặc mở trong MiniCAD để vẽ tay.',
              };
            }
            return {
              ...it,
              ...nextCommon,
              status: 'ready',
              error: undefined,
            };
          })
        );
      })
      .catch((err) => {
        processingIdsRef.current.delete(itemId);
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          return;
        }
        const msg = err instanceof Error ? err.message : String(err);
        setItems((prev) =>
          prev.map((it) => (it.id === itemId ? { ...it, status: 'error', error: msg } : it))
        );
      });
  }, [open, items]);

  const handleAddPhotosClick = useCallback(() => {
    // Use native WebView2/Browser <input type="file" multiple> picker directly:
    // opens the exact Windows Explorer dialog and delivers File blobs in-memory
    // without requiring fs:allow-read-file scope permissions.
    fileInputRef.current?.click();
  }, []);

  const handleRemoveItem = useCallback((id: string) => {
    abortMapRef.current.get(id)?.abort();
    abortMapRef.current.delete(id);
    processingIdsRef.current.delete(id);
    sourceImageMapRef.current.delete(id);
    rectifiedImageMapRef.current.delete(id);
    underlayCanvasMapRef.current.delete(id);
    fullOutputMapRef.current.delete(id);
    editHistoryMapRef.current.delete(id);
    setItems((prev) => {
      const next = prev.filter((it) => it.id !== id);
      setActiveId((curr) => (curr === id ? next[0]?.id ?? null : curr));
      return next;
    });
  }, []);

  const updateActiveItemAndRetrace = useCallback(
    (updater: (item: PhotoQueueItem) => PhotoQueueItem) => {
      if (!activeItem) return;
      const targetId = activeItem.id;
      abortMapRef.current.get(targetId)?.abort();
      processingIdsRef.current.delete(targetId);
      setItems((prev) =>
        prev.map((it) => {
          if (it.id !== targetId) return it;
          const updated = updater(it);
          return {
            ...updated,
            holeOverrides: {},
            status: updated.hasImage ? 'queued' : updated.status,
          };
        })
      );
    },
    [activeItem]
  );

  const updateActiveCalibration = useCallback(
    (patch: Partial<CalibrationConfig>) => {
      updateActiveItemAndRetrace((it) => ({
        ...it,
        calibration: { ...it.calibration, ...patch },
      }));
    },
    [updateActiveItemAndRetrace]
  );

  const updateActiveParams = useCallback(
    (patch: Partial<TraceParams>) => {
      updateActiveItemAndRetrace((it) => ({
        ...it,
        params: { ...it.params, ...patch },
      }));
    },
    [updateActiveItemAndRetrace]
  );

  const handleApplyManualCaliper = useCallback(() => {
    if (!activeItem) return;
    const val = parseFloat(refInputText);
    if (!Number.isFinite(val) || val <= 0) {
      updateActiveCalibration({ mode: 'aruco-auto', referenceMm: undefined });
      return;
    }
    updateActiveCalibration({
      mode: 'manual-reference',
      referenceMm: val,
      referenceAxis: activeItem.calibration.referenceAxis ?? 'width',
    });
  }, [activeItem, refInputText, updateActiveCalibration]);

  const handleClearManualCaliper = useCallback(() => {
    setRefInputText('');
    updateActiveCalibration({
      mode: 'aruco-auto',
      referenceMm: undefined,
      refP1: undefined,
      refP2: undefined,
    });
  }, [updateActiveCalibration]);

  const handlePickRulerPoints = useCallback(
    (p1: Point2D, p2?: Point2D) => {
      if (!activeItem) return;
      const val = parseFloat(refInputText);
      const hasRefVal = Number.isFinite(val) && val > 0;
      if (p2) {
        updateActiveCalibration({
          referenceAxis: 'two-point',
          refP1: p1,
          refP2: p2,
          mode: hasRefVal ? 'manual-reference' : activeItem.calibration.mode,
          referenceMm: hasRefVal ? val : activeItem.calibration.referenceMm,
        });
        window.setTimeout(() => caliperInputRef.current?.focus(), 40);
      } else {
        setItems((prev) =>
          prev.map((it) =>
            it.id === activeItem.id
              ? {
                  ...it,
                  calibration: {
                    ...it.calibration,
                    referenceAxis: 'two-point',
                    refP1: p1,
                    refP2: undefined,
                  },
                }
              : it
          )
        );
      }
    },
    [activeItem, refInputText, updateActiveCalibration]
  );

  const handleQuantityChange = useCallback(
    (qty: number) => {
      if (!activeItem) return;
      const safe = Math.max(1, Math.min(99999, Math.round(qty) || 1));
      setItems((prev) =>
        prev.map((it) => (it.id === activeItem.id ? { ...it, quantity: safe } : it))
      );
    },
    [activeItem]
  );

  // Add current calibrated photo to QuoteStore & auto-advance to next pending photo
  const handleAddActiveToQuote = useCallback(async () => {
    if (!activeItem) return;
    const effOut = buildEffectiveOutputForItem(activeItem);
    if (!effOut) return;
    if (!canAddPhotoToQuote(effOut.report.scaleStatus)) {
      showToast(
        'Chưa có tỷ lệ thực tế — hãy nhập 1 kích thước thước kẹp hoặc chụp cùng bảng ArUco.',
        'warning'
      );
      return;
    }

    setCommitting(true);
    try {
      const partName = activeItem.filename.replace(/\.[^.]+$/, '');
      // Desktop Tauri uses TauriFileService and Web SaaS uses WebFileService (vfs:// persisted to IndexedDB & Cloud Sync).
      // Only fall back to memory:// in standalone desktop Vite browser dev without Tauri or Web platform.
      const browserFallbackPersist =
        !isTauriRuntime() && !isWebPlatform()
          ? async (requestId: string, content: string) => ({
              path: `memory://photo-cad/${requestId}.dxf`,
              content,
            })
          : undefined;
      const res = await addPhotoItemToQuote({
        output: effOut,
        partName,
        quantity: activeItem.quantity,
        ...(browserFallbackPersist ? { persistCopy: browserFallbackPersist } : {}),
      });

      const currentId = activeItem.id;
      const curIdx = items.findIndex((it) => it.id === currentId);
      const afterItem = items
        .slice(curIdx + 1)
        .find((it) => it.id !== currentId && it.status !== 'added' && it.status !== 'error');
      const beforeItem = items
        .slice(0, Math.max(0, curIdx))
        .find((it) => it.id !== currentId && it.status !== 'added' && it.status !== 'error');
      const nextPendingId = (afterItem ?? beforeItem)?.id ?? null;
      const hasRemainingPending = nextPendingId !== null;
      setItems((prev) =>
        prev.map((it) => (it.id === currentId ? { ...it, status: 'added' as const } : it))
      );
      if (nextPendingId) {
        setActiveId(nextPendingId);
      }

      onAddedToQuote?.(res.addedIds, { hasRemainingPending });
      showToast(`Đã thêm "${partName}.dxf" (SL: ${activeItem.quantity}) vào báo giá.`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(msg, 'error');
    } finally {
      setCommitting(false);
    }
  }, [activeItem, items, buildEffectiveOutputForItem, onAddedToQuote, showToast]);

  // Batch-add all calibrated items that haven't been added yet
  const calibratedPendingItems = useMemo(
    () =>
      items.filter(
        (it) =>
          it.status === 'ready' &&
          it.report &&
          it.report.outerCount > 0 &&
          canAddPhotoToQuote(it.report.scaleStatus)
      ),
    [items]
  );

  const handleBatchAddAllCalibrated = useCallback(async () => {
    if (calibratedPendingItems.length === 0) return;
    setCommitting(true);
    const addedAllIds: string[] = [];
    const addedItemIds = new Set<string>();
    const failures: string[] = [];

    try {
      const browserFallbackPersist =
        !isTauriRuntime() && !isWebPlatform()
          ? async (requestId: string, content: string) => ({
              path: `memory://photo-cad/${requestId}.dxf`,
              content,
            })
          : undefined;
      for (const item of calibratedPendingItems) {
        const eff = buildEffectiveOutputForItem(item);
        if (!eff) continue;
        try {
          const partName = item.filename.replace(/\.[^.]+$/, '');
          const res = await addPhotoItemToQuote({
            output: eff,
            partName,
            quantity: item.quantity,
            ...(browserFallbackPersist ? { persistCopy: browserFallbackPersist } : {}),
          });
          addedAllIds.push(...res.addedIds);
          addedItemIds.add(item.id);
        } catch (err) {
          failures.push(`${item.filename}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

      if (addedItemIds.size > 0) {
        const hasRemainingPending = items.some(
          (it) => !addedItemIds.has(it.id) && it.status !== 'added' && it.status !== 'error'
        );
        setItems((prev) =>
          prev.map((it) => (addedItemIds.has(it.id) ? { ...it, status: 'added' as const } : it))
        );
        onAddedToQuote?.(addedAllIds, { hasRemainingPending });
      }

      if (failures.length > 0) {
        showToast(
          `Đã thêm ${addedItemIds.size} ảnh, ${failures.length} ảnh lỗi (${failures[0]})`,
          'warning'
        );
      } else {
        showToast(
          `Đã thêm toàn bộ ${addedItemIds.size} chi tiết đã chuẩn tỷ lệ vào báo giá.`,
          'success'
        );
      }
    } finally {
      setCommitting(false);
    }
  }, [calibratedPendingItems, items, buildEffectiveOutputForItem, onAddedToQuote, showToast]);

  // Open current traced part in MiniCAD (/cad)
  const handleOpenInMiniCad = useCallback(() => {
    if (!activeItem) return;
    const effOut = buildEffectiveOutputForItem(activeItem);
    if (!effOut) return;
    try {
      const partName = activeItem.filename.replace(/\.[^.]+$/, '');
      const originRoute: '/upload' | '/library' | '/cad' =
        origin === 'minicad' ? '/cad' : origin;
      const res = openPhotoItemInMiniCad({
        output: effOut,
        partName,
        originRoute,
      });
      onOpenedInMiniCad?.(res.tabId);
      onClose();
      if (origin !== 'minicad') {
        navigate('/cad');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(`Không mở được MiniCAD: ${msg}`, 'error');
    }
  }, [activeItem, buildEffectiveOutputForItem, origin, onOpenedInMiniCad, onClose, navigate, showToast]);

  const activeReport = activeItem?.report ?? null;
  const activePrimitives = activeItem?.primitives ?? [];
  const activeScaleStatus = activeReport?.scaleStatus ?? 'estimated-uncalibrated';
  const isCalibrated = Boolean(
    activeReport && activeReport.outerCount > 0 && canAddPhotoToQuote(activeScaleStatus)
  );
  const canOpenMiniCad = Boolean(
    activeReport && activeReport.outerCount > 0 && activeItem?.status !== 'processing'
  );

  // Per-item Undo/Redo availability
  const historyMeta = useMemo(() => {
    if (!activeItem) return { canUndo: false, canRedo: false, hasManualEdits: false };
    const hist = editHistoryMapRef.current.get(activeItem.id);
    if (!hist) return { canUndo: false, canRedo: false, hasManualEdits: false };
    return {
      canUndo: hist.undoStack.length > 0,
      canRedo: hist.redoStack.length > 0,
      hasManualEdits: hist.undoStack.length > 0 || activeItem.primitives !== hist.autoPrimitives,
    };
  }, [activeItem, historyRev]);

  // Inspect outer polyline fillet corners for parametric R editing
  const outerFilletCorners = useMemo(() => {
    const outerPoly = activePrimitives.find(
      (p): p is PolylinePrimitive => p.role === 'outer' && p.type === 'POLYLINE' && p.closed
    );
    if (!outerPoly) return [];
    return inspectOuterPolylineCorners(outerPoly).filter((c) => c.radiusMm >= 0.4);
  }, [activePrimitives]);

  const allWarnings = useMemo(() => {
    if (!activeItem) return [];
    const list = [
      ...(activeItem.exifWarning ? [activeItem.exifWarning] : []),
      ...activeItem.calibrationWarnings,
      ...(activeReport?.warnings ?? []),
    ];
    return Array.from(new Set(list));
  }, [activeItem, activeReport?.warnings]);

  const designIntent = activeReport?.designIntent;
  const extraConstraintTags = useMemo(() => {
    if (!designIntent) return [];
    return designIntent.constraintsSummary
      .filter((tag) => {
        const low = tag.trim().toLowerCase();
        if (low.startsWith('datum')) return false;
        if (designIntent.symmetryApplied && low.startsWith('symmetry')) return false;
        if (designIntent.parallelStripApplied && low.includes('strip')) return false;
        if (low.includes('planegcs')) return false;
        return true;
      })
      .slice(0, 2);
  }, [designIntent]);

  useEffect(() => {
    if (!open) return;
    if (items.length === 0 || items.every((it) => it.status === 'added')) {
      setMobileStep(1);
    } else if (mobileStep === 1) {
      setMobileStep(2);
    }
  }, [open, items.length]);

  useEffect(() => {
    if (activeItem) {
      setMobileQtyDraft(String(activeItem.quantity));
    }
  }, [activeItem?.id, activeItem?.quantity]);

  const handleMobileGoToStep3 = useCallback(() => {
    if (activeItem) {
      const parsed = parseFloat(refInputText);
      const needsApply =
        Number.isFinite(parsed) &&
        parsed > 0 &&
        (activeItem.calibration.mode !== 'manual-reference' ||
          Math.abs((activeItem.calibration.referenceMm ?? 0) - parsed) > 1e-6);
      if (needsApply) {
        handleApplyManualCaliper();
      }
    }
    setMobileStep(3);
  }, [activeItem, refInputText, handleApplyManualCaliper]);

  if (isMobile) {
    const mobileRefAxis =
      activeItem?.calibration.referenceAxis === 'height' ? 'height' : 'width';
    const mobileOverlayCanvas = getActiveUnderlayCanvas();
    const isProcessingPhoto = activeItem?.status === 'processing' || activeItem?.status === 'queued';

    return (
      <>
        <Dialog
          open={open}
          onClose={committing ? undefined : onClose}
          fullScreen
          data-testid="photo-to-cad-modal"
          PaperProps={{
            'data-testid': 'photo-cad-mobile-wizard',
            sx: {
              display: 'flex',
              flexDirection: 'column',
              height: '100dvh',
              bgcolor: '#FFFFFF',
            },
          }}
        >
          {/* Hidden Rear Camera Input */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            data-testid="photo-cad-camera-input"
            style={{ display: 'none' }}
            onChange={(e) => {
              const list = Array.from(e.target.files ?? []);
              if (list.length > 0) {
                void enqueueFiles(list);
                setMobileStep(2);
              }
              e.target.value = '';
            }}
          />

          {/* Hidden Gallery Input */}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,.heic,.heif"
            data-testid="photo-cad-file-input"
            style={{ display: 'none' }}
            onChange={(e) => {
              const list = Array.from(e.target.files ?? []);
              if (list.length > 0) {
                void enqueueFiles(list);
                setMobileStep(2);
              }
              e.target.value = '';
            }}
          />

          {/* Mobile Header + 3-Step Pills */}
          <DialogTitle
            sx={{
              px: 1.5,
              py: 1,
              borderBottom: '1px solid #E2E8F0',
              bgcolor: '#F8FAFC',
              flexShrink: 0,
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                <PhotoCameraIcon color="primary" fontSize="small" />
                <Typography variant="subtitle1" sx={{ fontWeight: 800, fontSize: '0.96rem' }} noWrap>
                  Chụp ảnh ra CAD
                </Typography>
              </Box>
              <IconButton
                size="small"
                disabled={committing}
                onClick={onClose}
                aria-label="Đóng"
                sx={{ minWidth: 36, minHeight: 36 }}
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 0.75 }}>
              {[
                { step: 1 as const, label: '1. Chụp ảnh' },
                { step: 2 as const, label: '2. Hiệu chỉnh' },
                { step: 3 as const, label: '3. Xác nhận' },
              ].map((s) => {
                const active = mobileStep === s.step;
                const enabled = s.step === 1 || Boolean(activeItem);
                return (
                  <Button
                    key={s.step}
                    size="small"
                    variant={active ? 'contained' : 'outlined'}
                    color={active ? 'primary' : 'inherit'}
                    disabled={!enabled}
                    onClick={() => (s.step === 3 ? handleMobileGoToStep3() : setMobileStep(s.step))}
                    sx={{
                      minHeight: 32,
                      px: 0.5,
                      borderRadius: 1.5,
                      fontSize: '0.72rem',
                      fontWeight: active ? 800 : 600,
                      textTransform: 'none',
                      borderColor: '#CBD5E1',
                    }}
                  >
                    {s.label}
                  </Button>
                );
              })}
            </Box>
          </DialogTitle>

          {/* Step Body */}
          <DialogContent sx={{ p: 1.5, flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            {/* STEP 1: Camera-First Capture or Gallery */}
            {mobileStep === 1 && (
              <Stack spacing={1.5} data-testid="photo-cad-mobile-step1" sx={{ my: 'auto', py: 1 }}>
                <Paper
                  variant="outlined"
                  sx={{ p: 2, borderRadius: 3, textAlign: 'center', bgcolor: '#F8FAFC', borderColor: '#CBD5E1' }}
                >
                  <PhotoCameraIcon sx={{ fontSize: 44, color: '#0284C7', mb: 1 }} />
                  <Typography variant="subtitle1" sx={{ fontWeight: 800, mb: 0.5 }}>
                    Chụp mẫu chi tiết đặt phẳng
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 2, lineHeight: 1.5 }}>
                    Đặt chi tiết lên nền sáng/tối tương phản, chụp thẳng góc từ trên xuống. Bạn sẽ nhập 1 kích thước chuẩn ở Bước 2 để tự động tính đúng tỷ lệ mm.
                  </Typography>
                  <Stack spacing={1.25}>
                    <Button
                      fullWidth
                      variant="contained"
                      size="large"
                      startIcon={<PhotoCameraIcon />}
                      onClick={() => cameraInputRef.current?.click()}
                      data-testid="photo-cad-camera-btn"
                      sx={{ minHeight: 48, borderRadius: 2.5, fontWeight: 800 }}
                    >
                      Chụp ảnh từ Camera sau
                    </Button>
                    <Button
                      fullWidth
                      variant="outlined"
                      size="large"
                      startIcon={<PhotoLibraryOutlinedIcon />}
                      onClick={handleAddPhotosClick}
                      data-testid="photo-cad-gallery-btn"
                      sx={{ minHeight: 46, borderRadius: 2.5, fontWeight: 700 }}
                    >
                      Chọn ảnh từ thư viện
                    </Button>
                  </Stack>
                </Paper>

                {activeItem && (
                  <Button
                    fullWidth
                    variant="text"
                    endIcon={<ArrowForwardIcon />}
                    onClick={() => setMobileStep(2)}
                    sx={{ minHeight: 42, fontWeight: 700 }}
                  >
                    Tiếp tục ảnh đang mở ({activeItem.filename})
                  </Button>
                )}
              </Stack>
            )}

            {/* STEP 2: Single-Dimension Caliper Calibration */}
            {mobileStep === 2 && (
              <Stack spacing={1.5} data-testid="photo-cad-mobile-step2">
                {/* Preview area */}
                <Paper
                  variant="outlined"
                  sx={{
                    height: 220,
                    borderRadius: 2.5,
                    overflow: 'hidden',
                    bgcolor: '#0F172A',
                    position: 'relative',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {isProcessingPhoto ? (
                    <Stack alignItems="center" spacing={1}>
                      <CircularProgress size={32} />
                      <Typography variant="caption" sx={{ color: '#E2E8F0' }}>
                        Đang nhận diện biên dạng...
                      </Typography>
                    </Stack>
                  ) : activeItem && mobileOverlayCanvas ? (
                    <PhotoOverlayCanvas
                      getUnderlayCanvas={getActiveUnderlayCanvas}
                      getSourceImage={getActiveSourceImage}
                      underlayRev={activeItem.underlayRev}
                      imgWidthPx={activeItem.imgWidthPx}
                      imgHeightPx={activeItem.imgHeightPx}
                      mmPerPx={activeItem.mmPerPx}
                      detectedMarkers={activeItem.detectedMarkers}
                      primitives={activePrimitives}
                      report={activeReport}
                      holes={activeReport?.holes ?? []}
                      filename={activeItem.filename}
                      processing={isProcessingPhoto}
                      errorMessage={activeItem.status === 'error' ? activeItem.error : undefined}
                      selectedHoleId={selectedHoleId}
                      onSelectHole={setSelectedHoleId}
                      rulerActive={false}
                      autoLevelDxf={activeItem.params.autoLevelDxf !== false}
                      editMode={false}
                      magneticSnap={false}
                      addHoleMode={false}
                      onToggleRuler={() => {}}
                      onPickRulerPoints={handlePickRulerPoints}
                      onDropFiles={(dropped) => void enqueueFiles(dropped)}
                      onAddPhotosClick={handleAddPhotosClick}
                    />
                  ) : (
                    <Typography variant="caption" sx={{ color: '#CBD5E1', px: 2, textAlign: 'center' }}>
                      {activeItem?.error || 'Đang tải ảnh...'}
                    </Typography>
                  )}
                </Paper>

                {/* Calibration Status Chip */}
                <Alert
                  severity={isCalibrated ? 'success' : 'warning'}
                  icon={isCalibrated ? <CheckCircleOutlineIcon fontSize="small" /> : <StraightenIcon fontSize="small" />}
                  sx={{ py: 0.5 }}
                >
                  {isCalibrated
                    ? `Đã xác thực tỷ lệ (${activeReport?.widthMm.toFixed(1)} × ${activeReport?.heightMm.toFixed(1)} mm)`
                    : 'Đo 1 chiều dài hoặc chiều rộng thực tế bằng thước kẹp / thước dây rồi nhập vào ô bên dưới:'}
                </Alert>

                <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2.5, borderColor: '#CBD5E1' }}>
                  <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 0.75 }}>
                    1. Chọn cạnh bạn vừa đo:
                  </Typography>
                  <ToggleButtonGroup
                    exclusive
                    fullWidth
                    size="small"
                    value={mobileRefAxis}
                    onChange={(_, val: 'width' | 'height' | null) => {
                      if (!val) return;
                      updateActiveCalibration({ referenceAxis: val });
                    }}
                    sx={{ mb: 1.5 }}
                  >
                    <ToggleButton value="width" sx={{ minHeight: 40, fontWeight: 700 }}>
                      Chiều rộng (W)
                    </ToggleButton>
                    <ToggleButton value="height" sx={{ minHeight: 40, fontWeight: 700 }}>
                      Chiều cao (H)
                    </ToggleButton>
                  </ToggleButtonGroup>

                  <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 0.75 }}>
                    2. Nhập kích thước thực tế (mm):
                  </Typography>
                  <Box sx={{ display: 'flex', gap: 1 }}>
                    <TextField
                      fullWidth
                      size="small"
                      type="number"
                      placeholder="VD: 150"
                      value={refInputText}
                      onChange={(e) => setRefInputText(e.target.value)}
                      inputRef={caliperInputRef}
                      slotProps={{
                        htmlInput: {
                          inputMode: 'decimal',
                          'data-testid': 'photo-caliper-mm-input',
                        },
                      }}
                    />
                    <Button
                      variant="contained"
                      onClick={handleApplyManualCaliper}
                      disabled={!refInputText.trim() || isProcessingPhoto}
                      data-testid="photo-caliper-apply-btn"
                      sx={{ minHeight: 42, px: 2, fontWeight: 800, whiteSpace: 'nowrap', borderRadius: 2 }}
                    >
                      Áp dụng
                    </Button>
                  </Box>
                </Paper>
              </Stack>
            )}

            {/* STEP 3: Contour Overlay Review & Add to Quote */}
            {mobileStep === 3 && (
              <Stack spacing={1.5} data-testid="photo-cad-mobile-step3">
                <Paper
                  variant="outlined"
                  sx={{
                    height: 250,
                    borderRadius: 2.5,
                    overflow: 'hidden',
                    bgcolor: '#0F172A',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {isProcessingPhoto ? (
                    <CircularProgress size={32} />
                  ) : activeItem && mobileOverlayCanvas ? (
                    <PhotoOverlayCanvas
                      getUnderlayCanvas={getActiveUnderlayCanvas}
                      getSourceImage={getActiveSourceImage}
                      underlayRev={activeItem.underlayRev}
                      imgWidthPx={activeItem.imgWidthPx}
                      imgHeightPx={activeItem.imgHeightPx}
                      mmPerPx={activeItem.mmPerPx}
                      detectedMarkers={activeItem.detectedMarkers}
                      primitives={activePrimitives}
                      report={activeReport}
                      holes={activeReport?.holes ?? []}
                      filename={activeItem.filename}
                      processing={isProcessingPhoto}
                      errorMessage={activeItem.status === 'error' ? activeItem.error : undefined}
                      selectedHoleId={selectedHoleId}
                      onSelectHole={setSelectedHoleId}
                      rulerActive={false}
                      autoLevelDxf={activeItem.params.autoLevelDxf !== false}
                      editMode={false}
                      magneticSnap={false}
                      addHoleMode={false}
                      onToggleRuler={() => {}}
                      onPickRulerPoints={handlePickRulerPoints}
                      onDropFiles={(dropped) => void enqueueFiles(dropped)}
                      onAddPhotosClick={handleAddPhotosClick}
                    />
                  ) : (
                    <Typography variant="caption" sx={{ color: '#CBD5E1' }}>
                      Chưa có bản xem trước biên dạng
                    </Typography>
                  )}
                </Paper>

                {activeReport && (
                  <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 0.75 }}>
                    <Paper variant="outlined" sx={{ p: 1, borderRadius: 2, textAlign: 'center', bgcolor: '#F8FAFC' }}>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                        Kích thước bao
                      </Typography>
                      <Typography variant="body2" sx={{ fontWeight: 800 }}>
                        {activeReport.widthMm.toFixed(1)}×{activeReport.heightMm.toFixed(1)}
                      </Typography>
                    </Paper>
                    <Paper variant="outlined" sx={{ p: 1, borderRadius: 2, textAlign: 'center', bgcolor: '#F8FAFC' }}>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                        Số lỗ / rãnh
                      </Typography>
                      <Typography variant="body2" sx={{ fontWeight: 800 }}>
                        {activeReport.holes.length}
                      </Typography>
                    </Paper>
                    <Paper variant="outlined" sx={{ p: 1, borderRadius: 2, textAlign: 'center', bgcolor: '#F8FAFC' }}>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                        Độ tin cậy
                      </Typography>
                      <Typography variant="body2" sx={{ fontWeight: 800, color: isCalibrated ? '#15803D' : '#B45309' }}>
                        {isCalibrated ? 'Chuẩn mm' : 'Chưa hiệu chỉnh'}
                      </Typography>
                    </Paper>
                  </Box>
                )}

                {activeItem && (
                  <TextField
                    size="small"
                    type="text"
                    label="Số lượng chi tiết (SL)"
                    value={mobileQtyDraft}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/[^0-9]/g, '');
                      setMobileQtyDraft(raw);
                      if (raw) {
                        const parsed = parseInt(raw, 10);
                        if (Number.isFinite(parsed) && parsed >= 1) {
                          handleQuantityChange(parsed);
                        }
                      }
                    }}
                    onBlur={() => {
                      const parsed = parseInt(mobileQtyDraft, 10);
                      const safe = Number.isFinite(parsed) && parsed >= 1 ? Math.min(99999, parsed) : 1;
                      setMobileQtyDraft(String(safe));
                      handleQuantityChange(safe);
                    }}
                    slotProps={{ htmlInput: { inputMode: 'numeric', pattern: '[0-9]*' } }}
                  />
                )}

                {!isCalibrated && (
                  <Alert
                    severity="warning"
                    data-testid="scale-safety-gate-warning"
                    action={
                      <Button color="inherit" size="small" onClick={() => setMobileStep(2)}>
                        Nhập mm
                      </Button>
                    }
                  >
                    Chưa có tỷ lệ mm thực tế — vui lòng quay lại Bước 2 nhập 1 kích thước đo thước kẹp.
                  </Alert>
                )}

                <Alert severity="info" sx={{ py: 0.5 }}>
                  Mẹo: Nếu cần chỉnh sửa đỉnh/bo góc chi tiết hơn, bạn có thể mở lại báo giá trên PC (tự đồng bộ Cloud Sync).
                </Alert>
              </Stack>
            )}
          </DialogContent>

          {/* Mobile Sticky Footer */}
          {mobileStep !== 1 && (
            <Box
              sx={{
                px: 1.5,
                pt: 1.25,
                pb: 'calc(12px + env(safe-area-inset-bottom, 0px))',
                borderTop: '1px solid #E2E8F0',
                bgcolor: '#FFFFFF',
                display: 'flex',
                gap: 1,
                flexShrink: 0,
              }}
            >
              <Button
                variant="outlined"
                color="inherit"
                startIcon={<ArrowBackIcon fontSize="small" />}
                onClick={() => setMobileStep(mobileStep === 3 ? 2 : 1)}
                sx={{ minHeight: 44, borderRadius: 2, fontWeight: 700, whiteSpace: 'nowrap' }}
              >
                {mobileStep === 3 ? 'Sửa tỷ lệ' : 'Chụp lại'}
              </Button>

              {mobileStep === 2 ? (
                <Button
                  fullWidth
                  variant="contained"
                  endIcon={<ArrowForwardIcon />}
                  disabled={!activeItem || isProcessingPhoto}
                  onClick={handleMobileGoToStep3}
                  data-testid="photo-cad-mobile-to-step3-btn"
                  sx={{ minHeight: 44, borderRadius: 2, fontWeight: 800 }}
                >
                  Xem biên dạng & Xác nhận
                </Button>
              ) : (
                <Button
                  fullWidth
                  variant="contained"
                  color="success"
                  disabled={!isCalibrated || committing || isProcessingPhoto || activeItem?.status === 'added'}
                  startIcon={activeItem?.status === 'added' ? <CheckCircleOutlineIcon /> : <AddShoppingCartIcon />}
                  data-testid="photo-add-to-quote-btn"
                  onClick={() => void handleAddActiveToQuote()}
                  sx={{ minHeight: 44, borderRadius: 2, fontWeight: 800 }}
                >
                  {committing
                    ? 'Đang thêm...'
                    : activeItem?.status === 'added'
                      ? 'Đã thêm vào báo giá'
                      : '+ Thêm vào báo giá'}
                </Button>
              )}
            </Box>
          )}
        </Dialog>

        <Snackbar
          open={snackbar.open}
          autoHideDuration={4000}
          onClose={() => setSnackbar((s) => ({ ...s, open: false }))}
          anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
        >
          <Alert
            severity={snackbar.severity}
            variant="filled"
            onClose={() => setSnackbar((s) => ({ ...s, open: false }))}
          >
            {snackbar.message}
          </Alert>
        </Snackbar>
      </>
    );
  }

  return (
    <>
      <Dialog
        open={open}
        onClose={committing ? undefined : onClose}
        maxWidth="xl"
        fullWidth
        data-testid="photo-to-cad-modal"
        PaperProps={{
          sx: {
            height: 'min(90vh, 840px)',
            maxWidth: '1380px',
            bgcolor: '#ffffff',
            color: '#1e293b',
            colorScheme: 'light',
            border: '1px solid #cbd5e1',
            borderRadius: 2,
            boxShadow: '0 20px 50px rgba(15, 23, 42, 0.18)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          },
        }}
      >
        {/* Hidden File Input (always mounted for browser & WebView2 picker) */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,.heic,.heif"
          data-testid="photo-cad-file-input"
          style={{ display: 'none' }}
          onChange={(e) => {
            const list = Array.from(e.target.files ?? []);
            if (list.length > 0) void enqueueFiles(list);
            e.target.value = '';
          }}
        />

        {/* Dialog Header */}
        <DialogTitle
          sx={{
            py: 1,
            px: 2,
            bgcolor: '#f8f9fa',
            borderBottom: '1px solid #e0e0e0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexShrink: 0,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
            <Box
              sx={{
                width: 28,
                height: 28,
                borderRadius: 1.25,
                background: 'linear-gradient(135deg, #1976d2 0%, #0284c7 100%)',
                border: '1px solid #1565c0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff',
                flexShrink: 0,
              }}
            >
              <PhotoCameraIcon sx={{ fontSize: 16 }} />
            </Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 700, color: '#0f172a', fontSize: '14.5px' }}>
              Chuyển Ảnh Phôi → Bản vẽ CAD 2D
            </Typography>
            <Chip
              size="small"
              label="HALCON v3 · PlaneGCS"
              sx={{
                height: 20,
                fontSize: '10px',
                fontWeight: 600,
                fontFamily: 'Consolas, ui-monospace, monospace',
                bgcolor: '#e3f2fd',
                color: '#1565c0',
                border: '1px solid #90caf9',
              }}
            />
          </Box>
          <IconButton
            size="small"
            aria-label="Đóng hộp thoại Photo-to-CAD"
            disabled={committing}
            onClick={onClose}
            sx={{ color: '#475569', '&:hover': { color: '#0f172a', bgcolor: '#e2e8f0' } }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>

        <PhotoCadModalErrorBoundary onReset={() => setSelectedHoleId(null)}>
          {/* Main 3-Pane Studio Body */}
          <DialogContent
            sx={{
              p: 0,
              flex: 1,
              minHeight: 0,
              display: 'flex',
              overflow: 'hidden',
            }}
          >
            {/* Left Queue Sidebar */}
            <PhotoQueueStrip
              items={items}
              activeId={activeItem?.id ?? null}
              disabled={committing}
              onSelect={setActiveId}
              onRemove={handleRemoveItem}
              onAddPhotosClick={handleAddPhotosClick}
            />

            {/* Center Interactive Overlay / CAD Canvas */}
            <PhotoOverlayCanvas
              getUnderlayCanvas={getActiveUnderlayCanvas}
              getSourceImage={getActiveSourceImage}
              underlayRev={activeItem?.underlayRev ?? 0}
              imgWidthPx={activeItem?.imgWidthPx ?? 0}
              imgHeightPx={activeItem?.imgHeightPx ?? 0}
              mmPerPx={activeItem?.mmPerPx ?? 0.15}
              detectedMarkers={activeItem?.detectedMarkers}
              report={activeReport}
              primitives={activePrimitives}
              holes={activeReport?.holes ?? []}
              filename={activeItem?.filename}
              processing={activeItem?.status === 'loading' || activeItem?.status === 'processing'}
              errorMessage={activeItem?.status === 'error' ? activeItem.error : undefined}
              selectedHoleId={selectedHoleId}
              rulerActive={rulerActive}
              refP1={activeItem?.calibration.refP1}
              refP2={activeItem?.calibration.refP2}
              autoLevelDxf={activeItem?.params.autoLevelDxf !== false}
              editMode={editMode}
              magneticSnap={magneticSnap}
              addHoleMode={addHoleMode}
              canUndo={historyMeta.canUndo}
              canRedo={historyMeta.canRedo}
              hasManualEdits={historyMeta.hasManualEdits}
              syncGroupHoles={syncGroupHoles}
              onSelectHole={setSelectedHoleId}
              onToggleRuler={() => {
                setAddHoleMode(false);
                setRulerActive((v) => !v);
              }}
              onPickRulerPoints={handlePickRulerPoints}
              onDropFiles={(dropped) => void enqueueFiles(dropped)}
              onAddPhotosClick={handleAddPhotosClick}
              onToggleEditMode={() => {
                setAddHoleMode(false);
                setRulerActive(false);
                setEditMode((v) => !v);
              }}
              onToggleMagneticSnap={() => setMagneticSnap((v) => !v)}
              onToggleAddHoleMode={() => {
                setRulerActive(false);
                setAddHoleMode((v) => !v);
              }}
              onPreviewPrimitives={handlePreviewPrimitives}
              onCommitPrimitives={handleCommitCanvasPrimitives}
              onDeleteSelectedHole={handleDeleteSelectedHole}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onResetToAuto={handleResetToAuto}
            />

            {/* Right Inspector Panel */}
            <Box
              data-testid="photo-cad-inspector"
              sx={{
                width: { xs: 318, lg: 352 },
                flexShrink: 0,
                bgcolor: '#f8f9fa',
                borderLeft: '1px solid #e0e0e0',
                overflowY: 'auto',
                overflowX: 'hidden',
                p: 1,
                display: 'flex',
                flexDirection: 'column',
                gap: 1,
              }}
            >
              {/* Card 1: Calibration & Scale */}
              <Box
                sx={{
                  bgcolor: '#ffffff',
                  border: '1px solid #e0e0e0',
                  borderRadius: 1.5,
                  boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
                  p: 1.15,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 0.85,
                  minWidth: 0,
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                  <Typography
                    variant="caption"
                    sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#334155' }}
                  >
                    1. Tỷ lệ &amp; Hiệu chuẩn
                  </Typography>
                  <Chip
                    size="small"
                    data-testid="photo-scale-status"
                    label={
                      activeScaleStatus === 'calibrated-aruco'
                        ? '✅ ArUco'
                        : activeScaleStatus === 'calibrated-manual'
                          ? '✅ Thước kẹp'
                          : '⚠️ Chưa chuẩn'
                    }
                    sx={{
                      height: 20,
                      fontSize: '10px',
                      fontWeight: 600,
                      fontFamily: 'Consolas, ui-monospace, monospace',
                      bgcolor:
                        activeScaleStatus === 'calibrated-aruco'
                          ? '#dcfce7'
                          : activeScaleStatus === 'calibrated-manual'
                            ? '#e0f2fe'
                            : '#fef3c7',
                      color:
                        activeScaleStatus === 'calibrated-aruco'
                          ? '#15803d'
                          : activeScaleStatus === 'calibrated-manual'
                            ? '#0369a1'
                            : '#b45309',
                      border: `1px solid ${
                        activeScaleStatus === 'calibrated-aruco'
                          ? '#86efac'
                          : activeScaleStatus === 'calibrated-manual'
                            ? '#7dd3fc'
                            : '#fcd34d'
                      }`,
                    }}
                  />
                </Box>

                {/* Mode + ArUco Board */}
                <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 0.75 }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    <span style={{ fontSize: 11, color: '#475569', fontWeight: 500 }}>Chế độ chuẩn</span>
                    <select
                      disabled={!activeItem}
                      value={activeItem?.calibration.mode ?? 'aruco-auto'}
                      onChange={(e) =>
                        updateActiveCalibration({ mode: e.target.value as CalibrationMode })
                      }
                      style={{
                        height: 27,
                        width: '100%',
                        minWidth: 0,
                        padding: '0 6px',
                        borderRadius: 5,
                        border: '1px solid #cbd5e1',
                        background: '#ffffff',
                        color: '#1e293b',
                        fontSize: 11.5,
                      }}
                    >
                      <option value="aruco-auto">Tự động ArUco</option>
                      <option value="manual-reference">Thước kẹp tay</option>
                    </select>
                  </label>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    <span style={{ fontSize: 11, color: '#475569', fontWeight: 500 }}>Bảng ArUco</span>
                    <select
                      disabled={!activeItem}
                      value={activeItem?.calibration.boardType ?? 'a4-board'}
                      onChange={(e) =>
                        updateActiveCalibration({ boardType: e.target.value as BoardType })
                      }
                      style={{
                        height: 27,
                        width: '100%',
                        minWidth: 0,
                        padding: '0 6px',
                        borderRadius: 5,
                        border: '1px solid #cbd5e1',
                        background: '#ffffff',
                        color: '#1e293b',
                        fontSize: 11.5,
                      }}
                    >
                      <option value="a4-board">Bảng A4 (ID 0–3)</option>
                      <option value="lsquare-300x200">Thước L (ID 10–13)</option>
                    </select>
                  </label>
                </Box>

                {/* Manual Caliper 1-Dim Override Row */}
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.4 }}>
                  <span style={{ fontSize: 11, color: '#475569', fontWeight: 500 }}>
                    Nhập 1 kích thước thước kẹp (Enter để áp dụng)
                  </span>
                  <Box
                    sx={{
                      display: 'grid',
                      gridTemplateColumns: '102px minmax(0, 1fr) auto',
                      gap: 0.75,
                      alignItems: 'center',
                      width: '100%',
                    }}
                  >
                    <select
                      aria-label="Trục kích thước chuẩn"
                      disabled={!activeItem}
                      value={activeItem?.calibration.referenceAxis ?? 'width'}
                      onChange={(e) =>
                        updateActiveCalibration({
                          referenceAxis: e.target.value as 'width' | 'height' | 'two-point',
                        })
                      }
                      style={{
                        height: 28,
                        width: '100%',
                        minWidth: 0,
                        padding: '0 5px',
                        borderRadius: 5,
                        border: '1px solid #cbd5e1',
                        background: '#ffffff',
                        color: '#1e293b',
                        fontSize: 11.5,
                      }}
                    >
                      <option value="width">Rộng (mm)</option>
                      <option value="height">Cao (mm)</option>
                      <option value="two-point">Đo 2 điểm</option>
                    </select>

                    <input
                      ref={caliperInputRef}
                      type="number"
                      min={1}
                      step={0.5}
                      disabled={!activeItem}
                      placeholder="VD: 183"
                      aria-label="Kích thước thực tế (mm)"
                      data-testid="photo-caliper-mm-input"
                      value={refInputText}
                      onChange={(e) => setRefInputText(e.target.value)}
                      onBlur={() => {
                        const val = parseFloat(refInputText);
                        if (
                          Number.isFinite(val) &&
                          val > 0 &&
                          (val !== activeItem?.calibration.referenceMm ||
                            activeScaleStatus === 'estimated-uncalibrated')
                        ) {
                          handleApplyManualCaliper();
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleApplyManualCaliper();
                        }
                      }}
                      style={{
                        height: 28,
                        width: '100%',
                        minWidth: 0,
                        padding: '0 7px',
                        borderRadius: 5,
                        border: `1px solid ${
                          activeScaleStatus === 'estimated-uncalibrated' ? '#d97706' : '#cbd5e1'
                        }`,
                        background: activeScaleStatus === 'estimated-uncalibrated' ? '#fffbeb' : '#ffffff',
                        color: '#0f172a',
                        fontFamily: 'Consolas, ui-monospace, monospace',
                        fontSize: 12,
                        fontWeight: 600,
                      }}
                    />

                    <Button
                      size="small"
                      variant="contained"
                      disabled={!activeItem}
                      data-testid="photo-caliper-apply-btn"
                      onClick={handleApplyManualCaliper}
                      sx={{
                        height: 28,
                        minWidth: 0,
                        px: 1.25,
                        fontSize: '11.5px',
                        fontWeight: 600,
                        textTransform: 'none',
                        whiteSpace: 'nowrap',
                        bgcolor: '#1976d2',
                        color: '#ffffff',
                        boxShadow: 'none',
                        '&:hover': { bgcolor: '#1565c0', boxShadow: 'none' },
                      }}
                    >
                      Áp dụng
                    </Button>
                  </Box>

                  {activeItem?.calibration.referenceMm !== undefined && (
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 10.5, color: '#0369a1', fontWeight: 600, fontFamily: 'Consolas, ui-monospace, monospace' }}>
                        Đang khóa: {activeItem.calibration.referenceAxis === 'height' ? 'Cao' : activeItem.calibration.referenceAxis === 'two-point' ? '2 điểm' : 'Rộng'} = {activeItem.calibration.referenceMm} mm
                      </span>
                      <Button
                        size="small"
                        onClick={handleClearManualCaliper}
                        sx={{ minWidth: 0, p: 0, fontSize: '10.5px', color: '#64748b', textTransform: 'none', '&:hover': { color: '#1e293b' } }}
                      >
                        Bỏ khóa
                      </Button>
                    </Box>
                  )}
                </Box>

                {/* Plate Thickness */}
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                  <span style={{ fontSize: 11.5, color: '#475569' }}>Độ dày phôi (bù thị sai)</span>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      step={0.5}
                      disabled={!activeItem}
                      aria-label="Độ dày phôi (mm)"
                      value={activeItem?.calibration.thicknessMm ?? 2}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v) && v >= 0 && v <= 50) {
                          updateActiveCalibration({ thicknessMm: v });
                        }
                      }}
                      style={{
                        width: 64,
                        height: 25,
                        padding: '0 6px',
                        borderRadius: 5,
                        border: '1px solid #cbd5e1',
                        background: '#ffffff',
                        color: '#0f172a',
                        fontFamily: 'Consolas, ui-monospace, monospace',
                        fontSize: 11.5,
                        fontWeight: 600,
                      }}
                    />
                    <span style={{ fontSize: 11, color: '#64748b' }}>mm</span>
                  </Box>
                </Box>
              </Box>

              {/* Card 2: PlaneGCS Mechanical Regularization */}
              <Box
                sx={{
                  bgcolor: '#ffffff',
                  border: '1px solid #e0e0e0',
                  borderRadius: 1.5,
                  boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
                  p: 1.15,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 0.65,
                }}
              >
                <Typography
                  variant="caption"
                  sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#334155' }}
                >
                  2. Chuẩn hóa Cơ khí (PlaneGCS)
                </Typography>

                <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 0.25 }}>
                  {(
                    [
                      ['Đối xứng tự động', 'enforceSymmetry', activeItem?.params.enforceSymmetry !== false],
                      ['Vuông góc 0°/90°', 'snapOrtho', activeItem?.params.snapOrtho !== false],
                      ['Song song đều', 'enforceParallelStrip', activeItem?.params.enforceParallelStrip !== false],
                      ['Đồng bộ nhóm lỗ', 'equalizeHoleGroups', activeItem?.params.equalizeHoleGroups !== false],
                      ['Làm tròn lỗ mét', 'roundStandardHoles', activeItem?.params.roundStandardHoles !== false],
                      ['Xoay thẳng DXF', 'autoLevelDxf', activeItem?.params.autoLevelDxf !== false],
                    ] as const
                  ).map(([label, key, checked]) => (
                    <label
                      key={key}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        fontSize: 11,
                        color: '#1e293b',
                        cursor: activeItem ? 'pointer' : 'default',
                      }}
                    >
                      <Checkbox
                        size="small"
                        disabled={!activeItem}
                        checked={checked}
                        onChange={(e) => updateActiveParams({ [key]: e.target.checked })}
                        sx={{ p: 0.25, color: '#94a3b8', '&.Mui-checked': { color: '#1976d2' } }}
                      />
                      <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {label}
                      </span>
                    </label>
                  ))}
                </Box>

                {activeItem && activeItem.params.enforceSymmetry !== false && (
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.75, pt: 0.25 }}>
                    <span style={{ fontSize: 11, color: '#475569', whiteSpace: 'nowrap' }}>
                      Bên chuẩn đối xứng
                    </span>
                    <Box
                      sx={{
                        display: 'inline-flex',
                        borderRadius: 1,
                        border: '1px solid #cbd5e1',
                        overflow: 'hidden',
                        flexShrink: 0,
                      }}
                    >
                      {(['auto', 'left', 'right'] as SymmetryMasterSide[]).map((side) => {
                        const active = (activeItem.params.symmetryMasterSide ?? 'auto') === side;
                        return (
                          <button
                            key={side}
                            type="button"
                            onClick={() => updateActiveParams({ symmetryMasterSide: side })}
                            style={{
                              minHeight: 24,
                              padding: '0 8px',
                              border: 'none',
                              borderRight: side !== 'right' ? '1px solid #cbd5e1' : 'none',
                              background: active ? '#e3f2fd' : '#ffffff',
                              color: active ? '#0d47a1' : '#475569',
                              fontSize: 10.5,
                              fontWeight: active ? 700 : 500,
                              whiteSpace: 'nowrap',
                              cursor: 'pointer',
                            }}
                          >
                            {side === 'auto' ? 'Tự động' : side === 'left' ? 'Trái' : 'Phải'}
                          </button>
                        );
                      })}
                    </Box>
                  </Box>
                )}
              </Box>

              {/* Card 3: Parametric Metrology, Quantity, Outer Fillets & Editable Holes/Slots */}
              <Box
                sx={{
                  bgcolor: '#ffffff',
                  border: '1px solid #e0e0e0',
                  borderRadius: 1.5,
                  boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
                  p: 1.15,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 0.75,
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Typography
                    variant="caption"
                    sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#334155' }}
                  >
                    3. Kết quả đo &amp; Báo giá
                  </Typography>
                  {activeReport && (
                    <span style={{ fontSize: 10, color: '#64748b', fontFamily: 'Consolas, ui-monospace, monospace' }}>
                      {activeReport.holeCount} Ø · {activeReport.slotCount} rãnh
                    </span>
                  )}
                </Box>

                {/* Deduplicated Design-Intent Badges */}
                {designIntent && (
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }} data-testid="photo-design-intent-badges">
                    <Chip
                      size="small"
                      label={designIntent.solverUsed === 'planegcs' ? 'PlaneGCS' : 'Analytic'}
                      sx={{
                        height: 19,
                        fontSize: '10px',
                        fontWeight: 600,
                        fontFamily: 'Consolas, ui-monospace, monospace',
                        bgcolor: designIntent.solverUsed === 'planegcs' ? '#dcfce7' : '#fef3c7',
                        color: designIntent.solverUsed === 'planegcs' ? '#15803d' : '#b45309',
                        border: `1px solid ${designIntent.solverUsed === 'planegcs' ? '#bbf7d0' : '#fde68a'}`,
                      }}
                    />
                    {historyMeta.hasManualEdits && (
                      <Chip
                        size="small"
                        label="Đã tinh chỉnh"
                        sx={{
                          height: 19,
                          fontSize: '10px',
                          fontWeight: 600,
                          fontFamily: 'Consolas, ui-monospace, monospace',
                          bgcolor: '#fef3c7',
                          color: '#b45309',
                          border: '1px solid #fcd34d',
                        }}
                      />
                    )}
                    {designIntent.symmetryApplied && (
                      <Chip
                        size="small"
                        label={`Đối xứng ${Math.round(designIntent.symmetryScore * 100)}%`}
                        sx={{
                          height: 19,
                          fontSize: '10px',
                          fontWeight: 600,
                          fontFamily: 'Consolas, ui-monospace, monospace',
                          bgcolor: '#dcfce7',
                          color: '#15803d',
                          border: '1px solid #bbf7d0',
                        }}
                      />
                    )}
                    {Math.abs(designIntent.datumAngleDeg) > 0.05 && (
                      <Chip
                        size="small"
                        label={`Góc ${designIntent.datumAngleDeg >= 0 ? '+' : ''}${designIntent.datumAngleDeg.toFixed(1)}°`}
                        sx={{
                          height: 19,
                          fontSize: '10px',
                          fontWeight: 600,
                          fontFamily: 'Consolas, ui-monospace, monospace',
                          bgcolor: '#e3f2fd',
                          color: '#1565c0',
                          border: '1px solid #bfdbfe',
                        }}
                      />
                    )}
                    {extraConstraintTags.map((tag, i) => (
                      <Chip
                        key={i}
                        size="small"
                        label={tag}
                        sx={{
                          height: 19,
                          fontSize: '10px',
                          fontWeight: 600,
                          fontFamily: 'Consolas, ui-monospace, monospace',
                          bgcolor: '#e3f2fd',
                          color: '#1565c0',
                          border: '1px solid #bfdbfe',
                        }}
                      />
                    ))}
                  </Box>
                )}

                {/* Warnings Banner */}
                {allWarnings.length > 0 && (
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    {allWarnings.slice(0, 2).map((w, i) => {
                      const is3d = /3d|tall|chiều cao|uốn/i.test(w);
                      return (
                        <Box
                          key={i}
                          sx={{
                            px: 1,
                            py: 0.6,
                            borderRadius: 1,
                            fontSize: '11px',
                            lineHeight: 1.35,
                            bgcolor: is3d ? '#fef2f2' : '#fffbeb',
                            border: `1px solid ${is3d ? '#fecaca' : '#fde68a'}`,
                            color: is3d ? '#b91c1c' : '#b45309',
                            fontWeight: 500,
                          }}
                        >
                          ⚠ {w}
                        </Box>
                      );
                    })}
                  </Box>
                )}

                {/* 2x2 KPI Readout — Rộng (W) & Cao (H) directly editable! */}
                <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 0.75 }}>
                  <Box
                    sx={{
                      px: 1,
                      py: 0.55,
                      borderRadius: 1,
                      bgcolor: '#f8fafc',
                      border: '1px solid #e2e8f0',
                    }}
                  >
                    <div style={{ fontSize: 10, color: '#64748b', textTransform: 'uppercase', marginBottom: 2, fontWeight: 600 }}>
                      Rộng (W) · gõ sửa
                    </div>
                    {activeReport ? (
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <EditableMetricInput
                          ariaLabel="Chiều rộng tổng thể W (mm)"
                          testId="photo-edit-width-input"
                          value={activeReport.widthMm}
                          min={2}
                          max={5000}
                          step={0.5}
                          width="100%"
                          height={24}
                          fontSize={12.5}
                          highlight={historyMeta.hasManualEdits}
                          onCommit={(w) => handleResizeOuterDim({ widthMm: w })}
                        />
                        <span style={{ fontSize: 10, color: '#64748b' }}>mm</span>
                      </Box>
                    ) : (
                      <div style={{ fontFamily: 'Consolas, ui-monospace, monospace', fontSize: 13, fontWeight: 700, color: '#0f172a' }}>
                        —
                      </div>
                    )}
                  </Box>

                  <Box
                    sx={{
                      px: 1,
                      py: 0.55,
                      borderRadius: 1,
                      bgcolor: '#f8fafc',
                      border: '1px solid #e2e8f0',
                    }}
                  >
                    <div style={{ fontSize: 10, color: '#64748b', textTransform: 'uppercase', marginBottom: 2, fontWeight: 600 }}>
                      Cao (H) · gõ sửa
                    </div>
                    {activeReport ? (
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <EditableMetricInput
                          ariaLabel="Chiều cao tổng thể H (mm)"
                          testId="photo-edit-height-input"
                          value={activeReport.heightMm}
                          min={2}
                          max={5000}
                          step={0.5}
                          width="100%"
                          height={24}
                          fontSize={12.5}
                          highlight={historyMeta.hasManualEdits}
                          onCommit={(h) => handleResizeOuterDim({ heightMm: h })}
                        />
                        <span style={{ fontSize: 10, color: '#64748b' }}>mm</span>
                      </Box>
                    ) : (
                      <div style={{ fontFamily: 'Consolas, ui-monospace, monospace', fontSize: 13, fontWeight: 700, color: '#0f172a' }}>
                        —
                      </div>
                    )}
                  </Box>

                  {[
                    ['Diện tích', activeReport ? activeReport.areaMm2.toFixed(0) : '—', 'mm²'],
                    ['Chu vi cắt', activeReport ? activeReport.cutPerimeterMm.toFixed(1) : '—', 'mm'],
                  ].map(([label, val, unit]) => (
                    <Box
                      key={label}
                      sx={{
                        px: 1,
                        py: 0.6,
                        borderRadius: 1,
                        bgcolor: '#f8fafc',
                        border: '1px solid #e2e8f0',
                      }}
                    >
                      <div style={{ fontSize: 10, color: '#64748b', textTransform: 'uppercase', fontWeight: 600 }}>{label}</div>
                      <div
                        style={{
                          fontFamily: 'Consolas, ui-monospace, monospace',
                          fontSize: 13,
                          fontWeight: 700,
                          color: '#0f172a',
                        }}
                      >
                        {val}
                        <span style={{ fontSize: 10, fontWeight: 400, color: '#64748b', marginLeft: 3 }}>
                          {unit}
                        </span>
                      </div>
                    </Box>
                  ))}
                </Box>

                {/* Manual scale unlock shortcut when user refined edges on uncalibrated photo */}
                {activeReport &&
                  activeScaleStatus === 'estimated-uncalibrated' &&
                  historyMeta.hasManualEdits && (
                    <Button
                      size="small"
                      variant="outlined"
                      data-testid="photo-confirm-manual-scale-btn"
                      startIcon={<CheckCircleOutlineIcon sx={{ fontSize: 15 }} />}
                      onClick={handleConfirmManualScale}
                      sx={{
                        py: 0.35,
                        fontSize: '11px',
                        fontWeight: 600,
                        textTransform: 'none',
                        borderColor: '#16a34a',
                        bgcolor: '#dcfce7',
                        color: '#15803d',
                        '&:hover': { borderColor: '#15803d', bgcolor: '#bbf7d0' },
                      }}
                    >
                      Xác nhận kích thước hiện tại là chuẩn mm
                    </Button>
                  )}

                {/* Quantity (SL) for Quote */}
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    px: 1,
                    py: 0.6,
                    borderRadius: 1,
                    bgcolor: '#f8fafc',
                    border: '1px solid #e2e8f0',
                  }}
                >
                  <span style={{ fontSize: 12, fontWeight: 600, color: '#1e293b' }}>
                    Số lượng báo giá (SL)
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={99999}
                    step={1}
                    disabled={!activeItem}
                    aria-label="Số lượng chi tiết"
                    data-testid="photo-quantity-input"
                    value={activeItem?.quantity ?? 1}
                    onChange={(e) => handleQuantityChange(Number(e.target.value))}
                    style={{
                      width: 72,
                      height: 26,
                      padding: '0 7px',
                      borderRadius: 5,
                      border: '1px solid #cbd5e1',
                      background: '#ffffff',
                      color: '#15803d',
                      fontFamily: 'Consolas, ui-monospace, monospace',
                      fontWeight: 700,
                      fontSize: 12.5,
                      textAlign: 'right',
                    }}
                  />
                </Box>

                {/* Outer Corner Fillets (Góc bo R) */}
                {outerFilletCorners.length > 0 && (
                  <Box
                    data-testid="photo-outer-fillets-box"
                    sx={{
                      px: 1,
                      py: 0.65,
                      borderRadius: 1,
                      bgcolor: '#fffbeb',
                      border: '1px solid #fde68a',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 0.5,
                    }}
                  >
                    <div style={{ fontSize: 10.5, fontWeight: 700, color: '#b45309' }}>
                      Góc bo biên ngoài (nhập 0 để chuyển góc nhọn)
                    </div>
                    {outerFilletCorners.map((c, idx) => (
                      <Box
                        key={c.cornerIndex}
                        sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}
                      >
                        <span
                          style={{
                            fontSize: 11,
                            color: '#334155',
                            fontFamily: 'Consolas, ui-monospace, monospace',
                          }}
                        >
                          Góc bo R{idx + 1} (tối đa {c.maxRadiusMm.toFixed(1)})
                        </span>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                          <EditableMetricInput
                            ariaLabel={`Bán kính góc bo R${idx + 1} (mm)`}
                            testId={`photo-fillet-r-${idx}`}
                            value={c.radiusMm}
                            min={0}
                            max={Math.max(1, c.maxRadiusMm)}
                            step={0.5}
                            width={68}
                            height={22}
                            onCommit={(nextR) => handleEditCornerRadius(c.cornerIndex, nextR)}
                          />
                          <span style={{ fontSize: 10, color: '#64748b' }}>mm</span>
                        </Box>
                      </Box>
                    ))}
                  </Box>
                )}

                {/* Editable Holes & Slots Table + Group Sync Toggle */}
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pt: 0.25 }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: '#475569' }}>
                    Lỗ &amp; Rãnh bên trong
                  </span>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 3,
                      fontSize: 10.5,
                      color: '#334155',
                      cursor: 'pointer',
                    }}
                  >
                    <Checkbox
                      size="small"
                      checked={syncGroupHoles}
                      onChange={(e) => setSyncGroupHoles(e.target.checked)}
                      sx={{ p: 0.2, color: '#94a3b8', '&.Mui-checked': { color: '#1976d2' } }}
                    />
                    <span>Đồng bộ nhóm</span>
                  </label>
                </Box>

                <Box
                  sx={{
                    border: '1px solid #e2e8f0',
                    borderRadius: 1,
                    bgcolor: '#ffffff',
                    overflow: 'hidden',
                  }}
                >
                  {!activeReport || activeReport.holes.length === 0 ? (
                    <Box sx={{ p: 1.25, textAlign: 'center', fontSize: '11px', color: '#64748b' }}>
                      {activeReport
                        ? 'Không có lỗ/rãnh. Bấm "+ Thêm lỗ" trên thanh công cụ để thêm thủ công.'
                        : 'Chọn ảnh để xem danh sách lỗ.'}
                    </Box>
                  ) : (
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11, color: '#1e293b' }}>
                      <thead>
                        <tr style={{ background: '#f1f5f9', color: '#475569', textAlign: 'left' }}>
                          <th style={{ padding: '4px 5px', fontSize: 9.5, fontWeight: 700 }}>#</th>
                          <th style={{ padding: '4px 5px', fontSize: 9.5, fontWeight: 700 }}>Loại</th>
                          <th style={{ padding: '4px 5px', fontSize: 9.5, fontWeight: 700 }}>Kích thước (mm)</th>
                          <th style={{ padding: '4px 3px', width: 22 }} />
                        </tr>
                      </thead>
                      <tbody>
                        {activeReport.holes.map((hole, idx) => {
                          const isSel = hole.id === selectedHoleId;
                          return (
                            <tr
                              key={hole.id}
                              onClick={() => setSelectedHoleId(isSel ? null : hole.id)}
                              style={{
                                cursor: 'pointer',
                                background: isSel ? '#e3f2fd' : '#ffffff',
                                borderTop: '1px solid #e2e8f0',
                              }}
                            >
                              <td style={{ padding: '4px 5px', fontFamily: 'Consolas, ui-monospace, monospace', fontWeight: 600 }}>
                                {hole.kind === 'slot' ? `S${idx + 1}` : `H${idx + 1}`}
                              </td>
                              <td style={{ padding: '4px 5px' }}>
                                <span
                                  style={{
                                    padding: '1px 4px',
                                    borderRadius: 3,
                                    fontSize: 9.5,
                                    fontWeight: 700,
                                    fontFamily: 'Consolas, ui-monospace, monospace',
                                    background: hole.kind === 'slot' ? '#fae8ff' : '#e0f2fe',
                                    color: hole.kind === 'slot' ? '#a21caf' : '#0369a1',
                                  }}
                                >
                                  {hole.kind === 'slot' ? 'SLOT' : 'Ø'}
                                </span>
                                {hole.groupId && (
                                  <span
                                    style={{
                                      marginLeft: 3,
                                      padding: '0 4px',
                                      borderRadius: 3,
                                      fontSize: 9,
                                      fontWeight: 600,
                                      background: '#fef3c7',
                                      color: '#b45309',
                                      fontFamily: 'Consolas, ui-monospace, monospace',
                                    }}
                                  >
                                    {hole.groupId}
                                  </span>
                                )}
                              </td>
                              <td style={{ padding: '4px 5px' }} onClick={(e) => e.stopPropagation()}>
                                {hole.kind === 'slot' ? (
                                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.4 }}>
                                    <EditableMetricInput
                                      ariaLabel={`Chiều dài slot ${hole.id}`}
                                      testId={`photo-slot-len-${hole.id}`}
                                      value={hole.lengthMm ?? hole.diameterMm}
                                      min={1}
                                      max={2000}
                                      step={0.5}
                                      width={58}
                                      height={22}
                                      fontSize={11}
                                      onCommit={(len) => handleEditSlotDim(hole.id, { lengthMm: len })}
                                    />
                                    <span style={{ fontSize: 10, color: '#64748b' }}>×</span>
                                    <EditableMetricInput
                                      ariaLabel={`Chiều rộng slot ${hole.id}`}
                                      testId={`photo-slot-wid-${hole.id}`}
                                      value={hole.widthMm ?? hole.diameterMm}
                                      min={0.5}
                                      max={1000}
                                      step={0.5}
                                      width={52}
                                      height={22}
                                      fontSize={11}
                                      onCommit={(wid) => handleEditSlotDim(hole.id, { widthMm: wid })}
                                    />
                                  </Box>
                                ) : (
                                  <EditableMetricInput
                                    ariaLabel={`Đường kính ${hole.id}`}
                                    testId={`photo-hole-dia-${hole.id}`}
                                    value={hole.diameterMm}
                                    min={0.5}
                                    max={1000}
                                    step={0.1}
                                    width={72}
                                    height={22}
                                    fontSize={11}
                                    onCommit={(dia) => handleEditCircleDiameter(hole.id, dia)}
                                  />
                                )}
                              </td>
                              <td style={{ padding: '4px 3px' }} onClick={(e) => e.stopPropagation()}>
                                <IconButton
                                  size="small"
                                  aria-label={`Xóa ${hole.id}`}
                                  onClick={() => handleDeleteFeature(hole.id)}
                                  sx={{
                                    p: 0.25,
                                    color: '#64748b',
                                    '&:hover': { color: '#dc2626', bgcolor: 'rgba(220,38,38,0.08)' },
                                  }}
                                >
                                  <DeleteOutlineIcon sx={{ fontSize: 14 }} />
                                </IconButton>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </Box>
              </Box>
            </Box>
          </DialogContent>
        </PhotoCadModalErrorBoundary>

        {/* Bottom Action Bar with Scale Safety Gate */}
        <Box
          sx={{
            px: 2,
            py: 1.1,
            bgcolor: '#f8f9fa',
            borderTop: '1px solid #e0e0e0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1.5,
            flexShrink: 0,
            flexWrap: 'wrap',
          }}
        >
          {/* Scale Safety Gate Inline Notice */}
          <Box sx={{ flex: 1, minWidth: 220 }}>
            {activeReport && !isCalibrated ? (
              <Typography
                variant="caption"
                data-testid="scale-safety-gate-warning"
                sx={{ color: '#b45309', fontWeight: 600, fontSize: '12px', display: 'block' }}
              >
                ⚠️ Chưa có tỷ lệ thực tế — hãy nhập 1 kích thước thước kẹp (Rộng/Cao), gõ chốt W/H,
                hoặc chụp cùng bảng ArUco để thêm thẳng vào Báo giá (hoặc mở chỉnh sửa trong MiniCAD).
              </Typography>
            ) : (
              <Typography
                variant="caption"
                sx={{
                  color: isCalibrated ? '#15803d' : '#475569',
                  fontWeight: isCalibrated ? 600 : 400,
                  fontSize: '11.5px',
                }}
              >
                {isCalibrated
                  ? '✅ Tỷ lệ mm đã xác thực — sẵn sàng thêm thẳng vào Báo giá hoặc mở chỉnh sửa trong MiniCAD.'
                  : 'Chọn ảnh phôi từ hàng đợi bên trái hoặc kéo-thả ảnh để bắt đầu.'}
              </Typography>
            )}
          </Box>

          {/* Action Buttons */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0, flexWrap: 'wrap' }}>
            <Button
              size="small"
              variant="outlined"
              disabled={committing}
              onClick={onClose}
              sx={{
                bgcolor: '#ffffff',
                borderColor: '#cbd5e1',
                color: '#334155',
                textTransform: 'none',
                fontWeight: 500,
                '&:hover': { borderColor: '#94a3b8', bgcolor: '#f1f5f9' },
              }}
            >
              Đóng
            </Button>

            <Button
              size="small"
              variant="outlined"
              disabled={!canOpenMiniCad || committing}
              startIcon={<OpenInNewIcon sx={{ fontSize: 15 }} />}
              data-testid={origin === 'minicad' ? 'photo-open-minicad-primary-btn' : 'photo-open-minicad-btn'}
              onClick={handleOpenInMiniCad}
              sx={{
                bgcolor: '#ffffff',
                borderColor: '#1976d2',
                color: '#1976d2',
                textTransform: 'none',
                fontWeight: 600,
                '&:hover': { borderColor: '#1565c0', bgcolor: '#e3f2fd' },
              }}
            >
              {origin === 'minicad' ? 'Đưa vào Tab MiniCAD mới' : 'Mở trong MiniCAD'}
            </Button>

            {calibratedPendingItems.length >= 2 && (
              <Button
                size="small"
                variant="outlined"
                disabled={committing}
                startIcon={<PlaylistAddCheckIcon sx={{ fontSize: 16 }} />}
                data-testid="photo-batch-add-btn"
                onClick={() => void handleBatchAddAllCalibrated()}
                sx={{
                  bgcolor: '#f0fdf4',
                  borderColor: '#16a34a',
                  color: '#15803d',
                  textTransform: 'none',
                  fontWeight: 600,
                  '&:hover': { borderColor: '#15803d', bgcolor: '#dcfce7' },
                }}
              >
                Thêm tất cả ảnh đã chuẩn ({calibratedPendingItems.length})
              </Button>
            )}

            <Tooltip
              title={
                !isCalibrated
                  ? 'Vui lòng nhập kích thước thước kẹp (mm) hoặc dùng bảng ArUco trước khi thêm vào báo giá'
                  : 'Xuất DXF đường cắt Layer 0 và thêm thẳng vào danh sách báo giá'
              }
            >
              <span>
                <Button
                  size="small"
                  variant="contained"
                  disabled={
                    !isCalibrated ||
                    committing ||
                    activeItem?.status === 'processing' ||
                    activeItem?.status === 'added'
                  }
                  startIcon={<AddShoppingCartIcon sx={{ fontSize: 16 }} />}
                  data-testid="photo-add-to-quote-btn"
                  onClick={() => void handleAddActiveToQuote()}
                  sx={{
                    bgcolor: '#16a34a',
                    color: '#ffffff',
                    textTransform: 'none',
                    fontWeight: 600,
                    boxShadow: 'none',
                    '&:hover': { bgcolor: '#15803d', boxShadow: 'none' },
                    '&.Mui-disabled': {
                      bgcolor: '#e2e8f0',
                      color: '#94a3b8',
                    },
                  }}
                >
                  {committing
                    ? 'Đang thêm…'
                    : activeItem?.status === 'added'
                      ? 'Đã thêm vào Báo giá'
                      : 'Thêm vào Báo giá'}
                </Button>
              </span>
            </Tooltip>
          </Box>
        </Box>
      </Dialog>

      <Snackbar
        open={snackbar.open}
        autoHideDuration={4200}
        onClose={() => setSnackbar((s) => ({ ...s, open: false }))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          severity={snackbar.severity}
          variant="filled"
          onClose={() => setSnackbar((s) => ({ ...s, open: false }))}
          sx={{ fontSize: '12.5px' }}
        >
          {snackbar.message}
        </Alert>
      </Snackbar>
    </>
  );
};
