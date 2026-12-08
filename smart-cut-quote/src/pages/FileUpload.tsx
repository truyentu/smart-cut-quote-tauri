/**
 * File Upload page - Stage 2
 * Upload DXF files with drag-drop and live preview
 * Combined upload and preview functionality
 * Supports multi-part DXF detection and splitting
 */

import { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  Paper,
  Alert,
  CircularProgress,
  Snackbar,
  Button,
  IconButton,
  Chip,
  Stack,
} from '@mui/material';
import CallSplitIcon from '@mui/icons-material/CallSplit';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import WidgetsOutlinedIcon from '@mui/icons-material/WidgetsOutlined';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import ViewInArIcon from '@mui/icons-material/ViewInAr';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { useLocation, useNavigate } from 'react-router-dom';
import NewPartButton from '../components/mini-cad/NewPartButton';
import PhotoToCadButton from '../features/photo-to-cad/components/PhotoToCadButton';
import { PhotoToCadModal } from '../features/photo-to-cad/components/PhotoToCadModal';
import QuickPartDialog from '../components/QuickPart/QuickPartDialog';
import { getAppPlatform, isWebPlatform } from '../platform';
import FileUploadButton from '../components/FileList/FileUploadButton';
import SmartHintTooltip from '../components/Common/SmartHintTooltip';
import FileListGrid from '../components/FileList/FileListGrid';
import PartViewer from '../components/Viewer/PartViewer';
import DxfThumbnail from '../components/Viewer/DxfThumbnail';
import PartThumbnail from '../components/Viewer/PartThumbnail';
import PreviewDialog from '../components/Dialogs/PreviewDialog';
import { MultiPartPreviewContainer, SinglePartPreviewContainer } from '../components/SplitPreview';
import { useQuoteStore } from '../stores/quoteStore';
import type { DxfFile } from '../types/quote';
import { processAndSplitDxfFiles, analyzeDxfForParts, DxfAnalysisResult } from '../services/dxfPartSplitterService';
import { convertDwgPathToDxfPath } from '../services/dwgConverterService';
import { getAllMaterials } from '../services/database';
import { getSettings } from '../services/pricingServiceV2';
import {
  evaluateSmartAutoRouting,
  partitionSmartTriageResults,
  type DxfTriageQueueItem,
} from '../services/dxfSmartTriageService';
import DwgDxfInspectorModal from '../components/DxfInspector/DwgDxfInspectorModal';
import { useI18n } from '../i18n';
import { loadThreeSamplePartsIntoQuote } from '../services/guestSamplePartsService';
import { useWebGuestMode } from '../services/webGuestMode';
import { getMobileSafeSnackbarProps, useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { MobileStickyActionBar } from '../components/Layout/MobileShellContext';
import { ClientQuickPickerBar } from '../components/Client/ClientQuickPickerSheet';
import StepAssemblyInspectorModal from '../components/StepInspector/StepAssemblyInspectorModal';
import {
  isStepModelFileName,
  preflightAndStageWebStepBrowserFile,
  preflightWebStepRawBytes,
} from '../services/stepUnfoldService';

export default function FileUpload() {
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const webMode = isWebPlatform();
  const guestMode = useWebGuestMode();
  const { isMobile, isTablet } = useResponsiveLayout();
  const navigate = useNavigate();
  const location = useLocation();
  const files = useQuoteStore((state) => state.files);
  const addFiles = useQuoteStore((state) => state.addFiles);
  const removeFile = useQuoteStore((state) => state.removeFile);
  // Use store for analysis results (persisted across page navigation)
  const dxfAnalysisResults = useQuoteStore((state) => state.dxfAnalysisResults);
  const addDxfAnalysisResults = useQuoteStore((state) => state.addDxfAnalysisResults);
  // Use store for Split Preview toggle state (persisted across page navigation)
  const showSplitPreview = useQuoteStore((state) => state.showSplitPreview);
  const setShowSplitPreview = useQuoteStore((state) => state.setShowSplitPreview);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(() => location.state?.cadDraftId === useQuoteStore.getState().draftSessionId ? location.state?.cadSelectedId ?? location.state?.cadUpdatedIds?.[0] ?? location.state?.cadAddedIds?.[0] ?? null : null);
  const [dragActive, setDragActive] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [loadingSamples, setLoadingSamples] = useState(false);
  const [quickPartOpen, setQuickPartOpen] = useState(false);
  const [photoCadOpen, setPhotoCadOpen] = useState(false);
  const [mobilePreviewFile, setMobilePreviewFile] = useState<DxfFile | null>(null);
  const [droppedImagePaths, setDroppedImagePaths] = useState<string[]>([]);
  const [stepQueue, setStepQueue] = useState<Array<{ path: string; displayName?: string }>>([]);
  const [stepQueueTotal, setStepQueueTotal] = useState<number>(0);
  const [dxfInspectorQueue, setDxfInspectorQueue] = useState<DxfTriageQueueItem[]>([]);
  const [dxfInspectorQueueTotal, setDxfInspectorQueueTotal] = useState<number>(0);
  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string }>({
    open: false,
    message: '',
  });

  const enqueueDxfInspectorItems = (items: DxfTriageQueueItem[]) => {
    if (items.length === 0) return;
    setDxfInspectorQueue((prev) => {
      const next = [...prev, ...items];
      setDxfInspectorQueueTotal((prevTotal) =>
        prev.length === 0 ? next.length : prevTotal + items.length,
      );
      return next;
    });
  };

  const handleOpenDxfInspectorForFile = async (file: DxfFile) => {
    const sourcePath = file.originalFilePath || file.path;
    const displayName = file.sourceDisplayName || file.name;
    try {
      let analysis = dxfAnalysisResults.get(sourcePath);
      if (!analysis) {
        analysis = await analyzeDxfForParts(sourcePath);
      }
      const [dbMaterials, appSettings] = await Promise.all([
        getAllMaterials().catch(() => []),
        getSettings().catch(() => null),
      ]);
      const routing = evaluateSmartAutoRouting(analysis, dbMaterials, displayName, appSettings);
      enqueueDxfInspectorItems([
        {
          id: `reopen-${file.id}-${Date.now()}`,
          dxfPath: sourcePath,
          displayName,
          analysis: { ...analysis, originalFileName: displayName },
          initialRouting: routing,
        },
      ]);
    } catch (error) {
      setSnackbar({
        open: true,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  // Auto-close 3D STEP Inspector cleanly if viewport shrinks to Mobile (< 768px)
  useEffect(() => {
    if (isMobile && stepQueue.length > 0) {
      setStepQueue([]);
      setStepQueueTotal(0);
    }
  }, [isMobile, stepQueue.length]);

  const enqueueStepInspectorPaths = (paths: string[], explicitDisplayNames?: string[]) => {
    if (isMobile || paths.length === 0) return;
    const additions = paths.map((p, idx) => ({
      path: p,
      displayName: explicitDisplayNames?.[idx] || p.split(/[/\\]/).pop(),
    }));
    setStepQueue((prev) => {
      const next = [...prev, ...additions];
      setStepQueueTotal((prevTotal) => (prev.length === 0 ? next.length : prevTotal + additions.length));
      return next;
    });
  };

  const handlePickStepFiles = async () => {
    if (processing || isMobile) return;
    try {
      const dialogs = getAppPlatform().dialogs;
      if (isWebPlatform() && dialogs.pickBrowserFiles) {
        const pickedFiles = await dialogs.pickBrowserFiles({
          multiple: true,
          filters: [{ name: '3D STEP Models', extensions: ['step', 'stp'] }],
        });
        if (!pickedFiles || pickedFiles.length === 0) return;
        const vfsPaths: string[] = [];
        const displayNames: string[] = [];
        for (const file of pickedFiles) {
          const vfsPath = await preflightAndStageWebStepBrowserFile(file);
          vfsPaths.push(vfsPath);
          displayNames.push(file.name);
        }
        enqueueStepInspectorPaths(vfsPaths, displayNames);
        return;
      }

      if (isWebPlatform() && dialogs.pickRawFile) {
        const picked = await dialogs.pickRawFile({
          filters: [{ name: '3D STEP Models', extensions: ['step', 'stp'] }],
        });
        if (!picked) return;
        await preflightWebStepRawBytes(picked.bytes, picked.name);
        const vfsPath = await getAppPlatform().files.ingestBinaryFile(picked.name, picked.bytes);
        enqueueStepInspectorPaths([vfsPath], [picked.name]);
        return;
      }

      const rawPaths = await dialogs.openFiles({
        multiple: true,
        filters: [{ name: '3D STEP Models', extensions: ['step', 'stp'] }],
      });
      if (!rawPaths || rawPaths.length === 0) return;
      enqueueStepInspectorPaths(rawPaths);
    } catch (error) {
      setSnackbar({
        open: true,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const handleMobilePickCadFiles = async () => {
    if (processing) return;
    try {
      const rawPaths = await getAppPlatform().dialogs.openFiles({
        multiple: true,
        filters: [
          {
            name: 'CAD Files',
            extensions: ['dxf', 'dwg'],
          },
        ],
      });
      if (!rawPaths || rawPaths.length === 0) return;
      await handleDroppedFiles(rawPaths);
    } catch (error) {
      console.error('Failed to pick CAD files:', error);
      setSnackbar({
        open: true,
        message: `Error: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  };

  // Process dropped files with multi-part detection + photo-to-CAD + 3D STEP routing
  const handleDroppedFiles = async (paths: string[]) => {
    // Partition dropped files into 2D CAD (.dxf/.dwg), 3D STEP (.step/.stp), and workshop photos
    const stepPaths = paths.filter((p) => isStepModelFileName(p));
    const cadPaths = paths.filter((p) => /\.(dxf|dwg)$/i.test(p));
    const imagePaths = paths.filter((p) => /\.(jpe?g|png|webp|heic|heif)$/i.test(p));

    if (stepPaths.length > 0) {
      if (isMobile) {
        setSnackbar({
          open: true,
          message: isVi
            ? 'Trải phẳng 3D .STEP tối ưu cho Máy tính / Tablet (≥ 768px).'
            : '3D .STEP unfolding requires Tablet or PC (≥ 768px).',
        });
      } else {
        enqueueStepInspectorPaths(stepPaths);
      }
    }

    if (imagePaths.length > 0) {
      setDroppedImagePaths(imagePaths);
    }

    if (cadPaths.length === 0) {
      setDragActive(false);
      return;
    }

    setProcessing(true);

    try {
      // Convert any .dwg paths to temp .dxf paths first while preserving UTF-8 display names.
      const dxfPaths: string[] = [];
      const displayNameMap = new Map<string, string>();
      for (const p of cadPaths) {
        const origName = p.split(/[/\\]/).pop() || p;
        if (/\.dwg$/i.test(p)) {
          const r = await convertDwgPathToDxfPath(p);
          dxfPaths.push(r.dxfPath);
          displayNameMap.set(r.dxfPath, r.displayName || origName.replace(/\.dwg$/i, '.dxf'));
        } else {
          dxfPaths.push(p);
          displayNameMap.set(p, origName);
        }
      }

      // Process and split multi-part DXF files
      const { files: newFiles, analysisResults } = await processAndSplitDxfFiles(dxfPaths);

      let appSettings = null;
      let dbMaterials: Awaited<ReturnType<typeof getAllMaterials>> = [];
      try {
        [appSettings, dbMaterials] = await Promise.all([getSettings(), getAllMaterials()]);
      } catch {
        // Non-fatal: continue adding files without default material
      }

      // Smart Auto-Routing: clean single-part mm files go straight to Upload;
      // multi-part / excluded frames / non-mm unit files open DwgDxfInspectorModal.
      const { directFiles, directAnalysisResults, inspectorQueueItems } =
        await partitionSmartTriageResults({
          rawFiles: newFiles,
          analysisResults,
          displayNameMap,
          materials: dbMaterials,
          appSettings,
        });

      if (directFiles.length > 0) {
        addFiles(directFiles);
        setSelectedFileId(directFiles[0].id);
        setShowSplitPreview(false);
      }

      if (directAnalysisResults.size > 0) {
        addDxfAnalysisResults(directAnalysisResults);
      }

      if (inspectorQueueItems.length > 0) {
        enqueueDxfInspectorItems(inspectorQueueItems);
      }
    } catch (error) {
      console.error('Error processing DXF files:', error);
      setSnackbar({
        open: true,
        message: `Error processing files: ${error instanceof Error ? error.message : String(error)}`,
      });
    } finally {
      setProcessing(false);
      setDragActive(false);
    }
  };

  const handleBrowserDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isWebPlatform()) return;
    e.preventDefault();
    e.stopPropagation();
    if (!dragActive) setDragActive(true);
  };

  const handleBrowserDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!isWebPlatform()) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragActive(false);
  };

  const handleBrowserDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    if (!isWebPlatform()) return;
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const dropped = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
    if (dropped.length === 0) return;
    try {
      const vfsPaths: string[] = [];
      let rejectedMobileStep = false;
      for (const f of dropped) {
        if (isStepModelFileName(f.name)) {
          if (isMobile) {
            rejectedMobileStep = true;
            continue;
          }
          const stepVfsPath = await preflightAndStageWebStepBrowserFile(f);
          vfsPaths.push(stepVfsPath);
          continue;
        }
        const bytes = new Uint8Array(await f.arrayBuffer());
        const vfsPath = await getAppPlatform().files.ingestBinaryFile(f.name, bytes);
        vfsPaths.push(vfsPath);
      }
      if (rejectedMobileStep) {
        setSnackbar({
          open: true,
          message: isVi
            ? 'Trải phẳng 3D .STEP tối ưu cho Máy tính / Tablet (≥ 768px).'
            : '3D .STEP unfolding requires Tablet or PC (≥ 768px).',
        });
      }
      if (vfsPaths.length > 0) {
        await handleDroppedFiles(vfsPaths);
      }
    } catch (error) {
      setSnackbar({
        open: true,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) {
      return;
    }

    return getAppPlatform().subscribeNativeFileDrop(
      (droppedPaths) => {
        if (typeof document !== 'undefined' && document.querySelector('[role="dialog"]')) {
          setDragActive(false);
          return;
        }
        setDragActive(false);
        void handleDroppedFiles(droppedPaths);
      },
      (hovering) => {
        if (hovering && typeof document !== 'undefined' && document.querySelector('[role="dialog"]')) {
          setDragActive(false);
          return;
        }
        setDragActive(hovering);
      },
    );
  }, [addFiles]);

  // Auto-select first file if none selected
  useEffect(() => {
    if (!selectedFileId && files.length > 0) {
      setSelectedFileId(files[0].id);
    }
  }, [files, selectedFileId]);

  // Auto-switch view mode when selecting different file types (multi-part vs single-part)
  useEffect(() => {
    if (!selectedFileId) return;

    const file = files.find(f => f.id === selectedFileId);
    if (!file) return;

    // If switching to a multi-part file, auto-enable Split Preview
    // If switching to a single-part file, auto-disable Split Preview
    const isMultiPart = file.isFromMultiPart === true;
    setShowSplitPreview(isMultiPart);
  }, [selectedFileId, files, setShowSplitPreview]);

  const handleLoadSampleParts = async () => {
    if (loadingSamples || processing) return;
    setLoadingSamples(true);
    try {
      const { files: sampleFiles } = await loadThreeSamplePartsIntoQuote();
      if (sampleFiles.length > 0) {
        setSelectedFileId(sampleFiles[0].id);
      }
      setSnackbar({
        open: true,
        message: isVi
          ? `Đã tải ${sampleFiles.length} chi tiết mẫu (Bản mã, Mặt bích, Ke góc) — sẵn sàng chạy Nesting!`
          : `Loaded ${sampleFiles.length} sample DXF parts — ready for Nesting!`,
      });
    } catch (error) {
      console.error('Error loading sample parts:', error);
      setSnackbar({
        open: true,
        message: isVi
          ? `Không thể tải chi tiết mẫu: ${error instanceof Error ? error.message : String(error)}`
          : `Failed to load sample parts: ${error instanceof Error ? error.message : String(error)}`,
      });
    } finally {
      setLoadingSamples(false);
    }
  };

  const handleNext = () => {
    if (files.length > 0) {
      navigate('/library');
    }
  };

  // Handle analysis results from FileUploadButton
  const handleFilesUploaded = (newAnalysisResults: Map<string, DxfAnalysisResult>, hasMultiPart: boolean) => {
    // Store in quoteStore (persisted across page navigation)
    addDxfAnalysisResults(newAnalysisResults);

    // Auto-enable/disable Split Preview based on multi-part detection
    setShowSplitPreview(hasMultiPart);
  };

  const selectedFile = files.find(f => f.id === selectedFileId);

  // Debug: Log when selectedFile or partPolygon changes
  useEffect(() => {
    if (selectedFile?.isFromMultiPart) {
      console.log('🔍 FileUpload selectedFile updated:', {
        id: selectedFile.id,
        name: selectedFile.name,
        partIndex: selectedFile.partIndex,
        detectionId: selectedFile.detectionId,
        hasPartPolygon: !!selectedFile.partPolygon,
        exteriorLength: selectedFile.partPolygon?.exterior?.length || 0,
        boundingBox: selectedFile.partPolygon?.boundingBox,
        // Log first 3 exterior points to verify shape
        exteriorPreview: selectedFile.partPolygon?.exterior?.slice(0, 3),
        internalLinesCount: selectedFile.partPolygon?.internalLines?.length || 0,
      });
    }
  }, [selectedFile, selectedFile?.partPolygon]);

  // Get analysis result for selected file (if it's from a multi-part DXF)
  // Use store instead of local state for persistence
  const selectedFileAnalysis = selectedFile?.originalFilePath
    ? dxfAnalysisResults.get(selectedFile.originalFilePath)
    : selectedFile?.path
    ? dxfAnalysisResults.get(selectedFile.path)
    : undefined;

  // Get all parts from the same multi-part file, sorted by partIndex
  const getPartsFromSameFile = () => {
    if (!selectedFile?.isFromMultiPart || !selectedFile.parentFileId) return [];
    return files
      .filter(f => f.parentFileId === selectedFile.parentFileId || f.id === selectedFile.parentFileId)
      .sort((a, b) => (a.partIndex ?? 0) - (b.partIndex ?? 0)); // Sort by partIndex for consistent order
  };

  const siblingParts = getPartsFromSameFile();

  // Filter to only parts with partPolygon (for consistent indexing)
  const siblingPartsWithPolygon = siblingParts.filter(f => f.partPolygon);

  // Find selected part index within FILTERED sibling parts (for sync with SplitPreview)
  const selectedPartIndexInSiblings = siblingPartsWithPolygon.findIndex(f => f.id === selectedFileId);

  // Handler for when SplitPreview changes part selection (uses FILTERED list)
  const handleSplitPreviewPartChange = (partIndex: number) => {
    const targetFile = siblingPartsWithPolygon[partIndex];
    if (targetFile) {
      setSelectedFileId(targetFile.id);
    }
  };

  // Handler for auto-advancing to next file after Apply (single-part)
  const handleAdvanceToNextFile = () => {
    const currentIndex = files.findIndex(f => f.id === selectedFileId);
    if (currentIndex >= 0 && currentIndex < files.length - 1) {
      setSelectedFileId(files[currentIndex + 1].id);
    }
  };

  // Check if we can show split preview (need originalDxfData and parts with polygon data)
  const canShowSplitPreview = selectedFile?.isFromMultiPart &&
    selectedFileAnalysis?.originalDxfData &&
    siblingPartsWithPolygon.length > 0;

  // Debug log
  console.log('Split Preview Debug:', {
    selectedFileId,
    isFromMultiPart: selectedFile?.isFromMultiPart,
    originalFilePath: selectedFile?.originalFilePath,
    filePath: selectedFile?.path,
    parentFileId: selectedFile?.parentFileId,
    hasAnalysis: !!selectedFileAnalysis,
    hasOriginalDxfData: !!selectedFileAnalysis?.originalDxfData,
    siblingPartsCount: siblingParts.length,
    siblingPartsWithPolygonCount: siblingPartsWithPolygon.length,
    siblingPartsInfo: siblingPartsWithPolygon.map(f => ({
      id: f.id,
      partIndex: f.partIndex,
      detectionId: f.detectionId,
      name: f.name,
      exteriorLength: f.partPolygon?.exterior?.length,
    })),
    canShowSplitPreview,
    dxfAnalysisResultsSize: dxfAnalysisResults.size,
    dxfAnalysisResultsKeys: Array.from(dxfAnalysisResults.keys()),
  });

  const formatMobileDimensions = (dims?: { width: number; height: number }) => {
    if (!dims) return isVi ? 'Đang đọc...' : 'Reading...';
    const fmt = (v: number) => (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1));
    return `${fmt(dims.width)} × ${fmt(dims.height)} mm`;
  };

  if (isMobile) {
    return (
      <Box data-testid="upload-mobile-view" sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, pb: 1 }}>
        {/* Integrated Client Quick Picker Bar */}
        <ClientQuickPickerBar />

        {/* 2x2 Large Touch Action Grid */}
        <Box
          data-testid="upload-mobile-action-grid"
          sx={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: 1.25,
          }}
        >
          <Paper
            component="button"
            type="button"
            variant="outlined"
            disabled={processing}
            onClick={() => void handleMobilePickCadFiles()}
            data-testid="upload-mobile-pick-dxf-btn"
            sx={{
              p: 1.5,
              minHeight: 92,
              borderRadius: 2.5,
              borderColor: '#93C5FD',
              bgcolor: '#EFF6FF',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 0.75,
              cursor: 'pointer',
              textAlign: 'center',
              '&:active': { bgcolor: '#DBEAFE' },
            }}
          >
            {processing ? (
              <CircularProgress size={22} />
            ) : (
              <UploadFileIcon sx={{ fontSize: 26, color: '#1D4ED8' }} />
            )}
            <Typography variant="body2" sx={{ fontWeight: 700, color: '#1E3A8A', lineHeight: 1.2 }}>
              {isVi ? 'Tải .DXF / .DWG' : 'Upload .DXF/.DWG'}
            </Typography>
          </Paper>

          <Paper
            component="button"
            type="button"
            variant="outlined"
            onClick={() => setPhotoCadOpen(true)}
            data-testid="upload-mobile-photo-btn"
            sx={{
              p: 1.5,
              minHeight: 92,
              borderRadius: 2.5,
              borderColor: '#7DD3FC',
              bgcolor: '#F0F9FF',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 0.75,
              cursor: 'pointer',
              textAlign: 'center',
              '&:active': { bgcolor: '#E0F2FE' },
            }}
          >
            <PhotoCameraIcon sx={{ fontSize: 26, color: '#0284C7' }} />
            <Typography variant="body2" sx={{ fontWeight: 700, color: '#0C4A6E', lineHeight: 1.2 }}>
              {isVi ? 'Chụp ảnh CAD' : 'Photo-to-CAD'}
            </Typography>
          </Paper>

          <Paper
            component="button"
            type="button"
            variant="outlined"
            onClick={() => setQuickPartOpen(true)}
            data-testid="upload-mobile-quickpart-btn"
            sx={{
              p: 1.5,
              minHeight: 92,
              borderRadius: 2.5,
              borderColor: '#DDD6FE',
              bgcolor: '#F5F3FF',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 0.75,
              cursor: 'pointer',
              textAlign: 'center',
              '&:active': { bgcolor: '#EDE9FE' },
            }}
          >
            <WidgetsOutlinedIcon sx={{ fontSize: 26, color: '#7C3AED' }} />
            <Typography variant="body2" sx={{ fontWeight: 700, color: '#4C1D95', lineHeight: 1.2 }}>
              {isVi ? 'Chi tiết chuẩn (25 mẫu)' : 'Quick Parts (25)'}
            </Typography>
          </Paper>

          <Paper
            component="button"
            type="button"
            variant="outlined"
            disabled={loadingSamples || processing}
            onClick={() => void handleLoadSampleParts()}
            data-testid="upload-load-sample-parts-btn"
            sx={{
              p: 1.5,
              minHeight: 92,
              borderRadius: 2.5,
              borderColor: '#FCD34D',
              bgcolor: '#FFFBEB',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 0.75,
              cursor: 'pointer',
              textAlign: 'center',
              '&:active': { bgcolor: '#FEF3C7' },
            }}
          >
            {loadingSamples ? (
              <CircularProgress size={22} color="warning" />
            ) : (
              <AutoFixHighIcon sx={{ fontSize: 26, color: '#D97706' }} />
            )}
            <Typography variant="body2" sx={{ fontWeight: 700, color: '#92400E', lineHeight: 1.2 }}>
              {loadingSamples
                ? isVi
                  ? 'Đang tải mẫu...'
                  : 'Loading...'
                : isVi
                  ? 'Tải 3 mẫu chạy thử'
                  : 'Load 3 Sample Parts'}
            </Typography>
          </Paper>
        </Box>

        {processing && (
          <Alert severity="info" icon={<CircularProgress size={18} />}>
            {t.upload.processing}
          </Alert>
        )}

        {/* Uploaded Files Compact Cards */}
        <Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
            <Typography variant="subtitle2" sx={{ fontWeight: 800, color: '#0F172A' }}>
              {t.upload.uploadedFiles} ({files.length})
            </Typography>
            {files.length > 0 && (
              <Typography variant="caption" color="text.secondary">
                {isVi ? 'Chạm thẻ để xem chi tiết' : 'Tap card to preview'}
              </Typography>
            )}
          </Box>

          {files.length === 0 ? (
            <Paper
              variant="outlined"
              sx={{
                p: 2.5,
                textAlign: 'center',
                borderRadius: 2.5,
                borderStyle: 'dashed',
                borderColor: '#CBD5E1',
                bgcolor: '#F8FAFC',
              }}
            >
              <Typography variant="body2" color="text.secondary">
                {isVi
                  ? 'Chưa có chi tiết nào. Chọn 1 trong 4 cách ở trên để bắt đầu báo giá.'
                  : 'No parts yet. Pick one of the 4 options above to start.'}
              </Typography>
            </Paper>
          ) : (
            <Stack spacing={1} data-testid="upload-mobile-file-cards">
              {files.map((file, idx) => (
                <Paper
                  key={file.id}
                  variant="outlined"
                  data-testid={`upload-mobile-file-card-${idx}`}
                  sx={{
                    p: 1.25,
                    borderRadius: 2.5,
                    borderColor: selectedFileId === file.id ? '#2563EB' : '#E2E8F0',
                    bgcolor: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1.25,
                  }}
                >
                  <Box
                    onClick={() => {
                      setSelectedFileId(file.id);
                      setMobilePreviewFile(file);
                    }}
                    sx={{
                      width: 60,
                      height: 60,
                      borderRadius: 1.75,
                      border: '1px solid #E2E8F0',
                      bgcolor: '#F8FAFC',
                      flexShrink: 0,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden',
                      cursor: 'pointer',
                    }}
                  >
                    {file.partPolygon?.exterior?.length ? (
                      <PartThumbnail
                        exterior={file.partPolygon.exterior}
                        holes={file.partPolygon.holes}
                        internalLines={file.partPolygon.internalLines}
                        boundingBox={file.partPolygon.boundingBox}
                        size={56}
                      />
                    ) : (
                      <DxfThumbnail filePath={file.path} size={56} version={file.editVersion} />
                    )}
                  </Box>

                  <Box
                    onClick={() => {
                      setSelectedFileId(file.id);
                      setMobilePreviewFile(file);
                    }}
                    sx={{ minWidth: 0, flex: 1, cursor: 'pointer' }}
                  >
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#0F172A' }} noWrap>
                      {file.name}
                    </Typography>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', mt: 0.35 }}>
                      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
                        {formatMobileDimensions(file.metadata?.dimensions)}
                      </Typography>
                      {file.isFromMultiPart && (
                        <Chip
                          size="small"
                          color="primary"
                          variant="outlined"
                          label={`P${(file.partIndex ?? 0) + 1}`}
                          sx={{ height: 20, fontSize: '0.68rem' }}
                        />
                      )}
                      {file.materialGroup && (
                        <Chip
                          size="small"
                          variant="outlined"
                          label={`${file.materialGroup}${file.materialThickness ? ` ${file.materialThickness}mm` : ''}`}
                          sx={{ height: 20, fontSize: '0.68rem' }}
                        />
                      )}
                    </Box>
                  </Box>

                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, flexShrink: 0 }}>
                    <IconButton
                      size="small"
                      aria-label={isVi ? 'Xem chi tiết' : 'Preview'}
                      onClick={() => {
                        setSelectedFileId(file.id);
                        setMobilePreviewFile(file);
                      }}
                      sx={{ minWidth: 38, minHeight: 38 }}
                    >
                      <VisibilityOutlinedIcon fontSize="small" />
                    </IconButton>
                    <IconButton
                      size="small"
                      color="error"
                      aria-label={isVi ? 'Xóa chi tiết' : 'Delete part'}
                      onClick={() => removeFile(file.id)}
                      sx={{ minWidth: 38, minHeight: 38 }}
                    >
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </Box>
                </Paper>
              ))}
            </Stack>
          )}
        </Box>

        {/* Sticky Bottom CTA */}
        <MobileStickyActionBar>
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
            <Button
              variant="outlined"
              color="inherit"
              onClick={() => navigate('/')}
              sx={{ minHeight: 44, minWidth: 48, px: 1.5, borderRadius: 2, flexShrink: 0 }}
              aria-label={isVi ? 'Trang chủ' : 'Dashboard'}
            >
              <ArrowBackIcon fontSize="small" />
            </Button>
            <Button
              fullWidth
              variant="contained"
              color="success"
              endIcon={<ArrowForwardIcon />}
              disabled={files.length === 0 || processing}
              onClick={handleNext}
              data-testid="upload-mobile-next-btn"
              sx={{ minHeight: 44, fontWeight: 800, borderRadius: 2, fontSize: '0.92rem' }}
            >
              {isVi
                ? `Cấu hình chi tiết (${files.length})`
                : `Configure Parts (${files.length})`}
            </Button>
          </Box>
        </MobileStickyActionBar>

        <QuickPartDialog
          open={quickPartOpen}
          onClose={() => setQuickPartOpen(false)}
          onPartAdded={(newFileId) => {
            setSelectedFileId(newFileId);
            setShowSplitPreview(false);
            setSnackbar({
              open: true,
              message: isVi ? 'Đã tạo chi tiết chuẩn và thêm vào báo giá' : 'Added standard part to quote',
            });
          }}
        />

        <PhotoToCadModal
          open={photoCadOpen}
          onClose={() => setPhotoCadOpen(false)}
          origin="/upload"
          initialPaths={droppedImagePaths}
          onClearInitialInputs={() => setDroppedImagePaths([])}
          onAddedToQuote={(ids, meta) => {
            if (ids[0]) setSelectedFileId(ids[0]);
            if (!meta?.hasRemainingPending) {
              setPhotoCadOpen(false);
            }
            setSnackbar({
              open: true,
              message: isVi ? 'Đã thêm chi tiết từ ảnh chụp vào báo giá' : 'Added part from photo to quote',
            });
          }}
        />

        <PreviewDialog
          open={Boolean(mobilePreviewFile)}
          file={mobilePreviewFile}
          onClose={() => setMobilePreviewFile(null)}
        />

        {dxfInspectorQueue.length > 0 && (
          <DwgDxfInspectorModal
            key={dxfInspectorQueue[0].id}
            open={dxfInspectorQueue.length > 0}
            queueItem={dxfInspectorQueue[0]}
            queuePosition={{
              current: Math.max(1, dxfInspectorQueueTotal - dxfInspectorQueue.length + 1),
              total: Math.max(dxfInspectorQueue.length, dxfInspectorQueueTotal),
            }}
            onClose={() =>
              setDxfInspectorQueue((prev) => {
                const next = prev.slice(1);
                if (next.length === 0) setDxfInspectorQueueTotal(0);
                return next;
              })
            }
            onConfirm={({ files: pushedFiles, analysisResults: pushedAnalysis }) => {
              if (pushedFiles.length > 0) {
                addFiles(pushedFiles);
                setSelectedFileId(pushedFiles[0].id);
              }
              if (pushedAnalysis.size > 0) {
                addDxfAnalysisResults(pushedAnalysis);
              }
              setDxfInspectorQueue((prev) => {
                const next = prev.slice(1);
                if (next.length === 0) setDxfInspectorQueueTotal(0);
                return next;
              });
              setSnackbar({
                open: true,
                message: isVi
                  ? `Đã đưa ${pushedFiles.length} chi tiết vào Báo giá`
                  : `Added ${pushedFiles.length} part(s) to Quote`,
              });
            }}
          />
        )}

        <Snackbar
          open={snackbar.open}
          autoHideDuration={4000}
          onClose={() => setSnackbar({ ...snackbar, open: false })}
          message={snackbar.message}
          data-testid="upload-mobile-snackbar"
          {...getMobileSafeSnackbarProps(true)}
        />
      </Box>
    );
  }

  return (
    <Box
      data-testid="upload-drop-container"
      onDragOver={handleBrowserDragOver}
      onDragLeave={handleBrowserDragLeave}
      onDrop={(e) => void handleBrowserDrop(e)}
      sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}
    >
      {isTablet && (
        <Box sx={{ mb: 1.5, flexShrink: 0 }}>
          <ClientQuickPickerBar />
        </Box>
      )}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: { xs: 1, xl: 2 }, flexShrink: 0, flexWrap: 'wrap', gap: 1 }}>
        <Typography variant="h4" sx={{ fontSize: { xs: '1.5rem', lg: '1.85rem', xl: '2.125rem' } }}>{t.upload.title}</Typography>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {(webMode || guestMode !== 'none') && (
            <SmartHintTooltip hintId="upload.loadSamples" wrapDisabled placement="bottom">
              <Button
                variant="contained"
                color="warning"
                startIcon={
                  loadingSamples ? (
                    <CircularProgress size={16} color="inherit" />
                  ) : (
                    <AutoFixHighIcon />
                  )
                }
                disabled={loadingSamples || processing}
                onClick={() => void handleLoadSampleParts()}
                data-testid="upload-load-sample-parts-btn"
                sx={{ fontWeight: 700 }}
              >
                {loadingSamples
                  ? isVi
                    ? 'Đang tải mẫu...'
                    : 'Loading...'
                  : isVi
                    ? 'Tải 3 chi tiết mẫu chạy thử'
                    : 'Load 3 Sample Parts'}
              </Button>
            </SmartHintTooltip>
          )}
          <SmartHintTooltip hintId="upload.quickPart" placement="bottom">
            <Button
              variant="outlined"
              color="secondary"
              startIcon={<WidgetsOutlinedIcon />}
              onClick={() => setQuickPartOpen(true)}
            >
              {t.upload.quickStandardPart}
            </Button>
          </SmartHintTooltip>
          <SmartHintTooltip hintId="library.drawNewPart" wrapDisabled placement="bottom">
            <NewPartButton origin="/upload" />
          </SmartHintTooltip>
          <SmartHintTooltip hintId="upload.fromPhoto" wrapDisabled placement="bottom">
            <PhotoToCadButton
              origin="/upload"
              externalQueuePaths={droppedImagePaths}
              onClearExternalPaths={() => setDroppedImagePaths([])}
              onAddedToQuote={(ids) => {
                if (ids[0]) setSelectedFileId(ids[0]);
              }}
            />
          </SmartHintTooltip>
          <SmartHintTooltip hintId="upload.pickFiles" wrapDisabled placement="bottom">
            <Button
              variant="outlined"
              color="info"
              startIcon={<ViewInArIcon />}
              disabled={processing}
              onClick={() => void handlePickStepFiles()}
              data-testid="upload-step-3d-btn"
              sx={{ fontWeight: 700 }}
            >
              {isVi ? 'Nạp 3D .STEP' : 'Upload 3D .STEP'}
            </Button>
          </SmartHintTooltip>
          <SmartHintTooltip hintId="upload.pickFiles" wrapDisabled placement="bottom">
            <FileUploadButton
              onFilesUploaded={handleFilesUploaded}
              onInspectorQueueItems={enqueueDxfInspectorItems}
              allowStepFiles={!isMobile}
              onStepFilesSelected={(stepPaths, stepNames) =>
                enqueueStepInspectorPaths(stepPaths, stepNames)
              }
            />
          </SmartHintTooltip>
          {files.length > 0 && (
            <SmartHintTooltip hintId="upload.nextToLibrary" placement="bottom">
              <Button
                variant="contained"
                color="success"
                endIcon={<ArrowForwardIcon />}
                onClick={handleNext}
              >
                {t.upload.goToLibrary} ({files.length})
              </Button>
            </SmartHintTooltip>
          )}
        </Box>
      </Box>

      {dragActive && (
        <Alert severity="info" sx={{ mb: 2, flexShrink: 0 }}>
          {t.upload.dropzone}
        </Alert>
      )}

      {processing && (
        <Alert
          severity="info"
          icon={<CircularProgress size={20} />}
          sx={{ mb: 2, flexShrink: 0 }}
        >
          {t.upload.processing}
        </Alert>
      )}

      <Box
        sx={{
          display: 'flex',
          flexDirection: { xs: 'column', md: 'row' },
          gap: { xs: 1.5, xl: 2.5 },
          flexGrow: 1,
          minHeight: 0,
          overflow: { xs: 'auto', md: 'hidden' },
        }}
      >
        {/* Left column: File List */}
        <Box
          sx={{
            flex: { xs: '0 0 auto', md: '0 0 43%', lg: '0 0 41%', xl: '0 0 42%' },
            maxHeight: { xs: '36vh', md: 'none' },
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
          }}
        >
          <Typography variant="h6" gutterBottom sx={{ px: 1 }}>
            {t.upload.uploadedFiles}
          </Typography>
          <Box sx={{ flexGrow: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <FileListGrid
              selectedFileId={selectedFileId}
              onSelectFile={setSelectedFileId}
              onInspectFile={(f) => void handleOpenDxfInspectorForFile(f)}
            />
          </Box>
        </Box>

        {/* Right column: DXF Preview */}
        <Box sx={{ flex: '1 1 auto', minWidth: 0, minHeight: { xs: 360, md: 0 }, display: 'flex', flexDirection: 'column' }}>
          <Paper sx={{ p: { xs: 1.5, xl: 2 }, flexGrow: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            {/* Preview Header */}
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
              <Typography variant="h6">
                {t.upload.preview}
                {selectedFile?.isFromMultiPart && (
                  <Typography
                    component="span"
                    variant="caption"
                    sx={{ ml: 1, color: 'primary.main' }}
                  >
                    ({t.upload.partFromMultiPart.replace('{partNumber}', String((selectedFile.partIndex ?? 0) + 1))})
                  </Typography>
                )}
              </Typography>
              {canShowSplitPreview && (
                <Button
                  size="small"
                  variant={showSplitPreview ? 'contained' : 'outlined'}
                  startIcon={<CallSplitIcon />}
                  onClick={() => setShowSplitPreview(!showSplitPreview)}
                >
                  {showSplitPreview ? t.upload.simpleView : t.upload.splitPreview}
                </Button>
              )}
            </Box>

            {/* Preview Content */}
            <Box
              sx={{
                flexGrow: 1,
                minHeight: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: showSplitPreview ? 'none' : '2px dashed #ccc',
                borderRadius: 1,
                overflow: 'hidden',
                position: 'relative',
                backgroundColor: '#fafafa'
              }}
            >
              {dxfInspectorQueue.length > 0 ? (
                <Typography variant="body2" color="text.secondary">
                  {isVi ? 'Đang duyệt bản vẽ trong hộp thoại Inspector...' : 'Inspecting drawing in modal...'}
                </Typography>
              ) : selectedFile ? (
                showSplitPreview && canShowSplitPreview && selectedFileAnalysis?.originalDxfData ? (
                  // Use MultiPartPreviewContainer for split preview mode
                  // Key includes editVersion and bbox dimensions to force re-render when file is edited
                  <MultiPartPreviewContainer
                    key={`split-${selectedFile.id}-${selectedFile.editVersion || 0}-${siblingPartsWithPolygon.map(f =>
                      `${f.editVersion || 0}-${f.partPolygon?.exterior?.length}-${f.detectionId}-${f.partPolygon?.boundingBox?.width?.toFixed(1)}-${f.partPolygon?.boundingBox?.height?.toFixed(1)}`
                    ).join('-')}`}
                    parts={siblingPartsWithPolygon.map((f, idx) => ({
                      id: f.partIndex ?? idx,
                      detectionId: f.detectionId, // Pass detection ID for partEntityMapping lookup
                      exterior: f.partPolygon!.exterior,
                      holes: f.partPolygon!.holes,
                      internalLines: f.partPolygon!.internalLines || [],
                      boundingBox: f.partPolygon!.boundingBox,
                      fileId: f.id, // Pass file ID for syncing configuration to quoteStore
                    }))}
                    originalDxfData={selectedFileAnalysis.originalDxfData}
                    fileName={selectedFile.name}
                    selectedPartIndex={selectedPartIndexInSiblings >= 0 ? selectedPartIndexInSiblings : 0}
                    onPartIndexChange={handleSplitPreviewPartChange}
                  />
                ) : selectedFile.isFromMultiPart && selectedFile.partPolygon ? (
                  // Use PartViewer for multi-part DXF parts (simple view)
                  // Key includes editVersion to force re-mount when file is edited in DXF Editor
                  <PartViewer
                    key={`part-${selectedFile.id}-${selectedFile.editVersion || 0}-${selectedFile.partPolygon.exterior.length}-${selectedFile.partPolygon.holes.length}-${selectedFile.partPolygon.boundingBox?.width}`}
                    exterior={selectedFile.partPolygon.exterior}
                    holes={selectedFile.partPolygon.holes}
                    internalLines={selectedFile.partPolygon.internalLines}
                    boundingBox={selectedFile.partPolygon.boundingBox}
                    label={selectedFile.name}
                    showDimensions={true}
                    enableZoomPan={true}
                  />
                ) : (
                  // Use SinglePartPreviewContainer for regular DXF files (DxfViewer + config panel)
                  // Key includes editVersion to force re-mount when file is edited in DXF Editor
                  <SinglePartPreviewContainer
                    key={`single-${selectedFile.id}-${selectedFile.editVersion || 0}`}
                    filePath={selectedFile.path}
                    fileId={selectedFile.id}
                    editVersion={selectedFile.editVersion}
                    onFileAdvance={handleAdvanceToNextFile}
                    onBulkApplied={(count) =>
                      setSnackbar({
                        open: true,
                        message: t.upload.appliedToAllParts.replace('{count}', String(count)),
                      })
                    }
                  />
                )
              ) : (
                <Box sx={{ textAlign: 'center', p: 3 }}>
                  <Typography variant="body1" color="text.secondary">
                    {files.length === 0
                      ? t.upload.noFiles
                      : t.upload.selectFileToPreview}
                  </Typography>
                  {files.length === 0 && (webMode || guestMode !== 'none') && (
                    <Button
                      variant="contained"
                      color="warning"
                      size="medium"
                      startIcon={
                        loadingSamples ? (
                          <CircularProgress size={16} color="inherit" />
                        ) : (
                          <AutoFixHighIcon />
                        )
                      }
                      disabled={loadingSamples || processing}
                      onClick={() => void handleLoadSampleParts()}
                      data-testid="upload-empty-sample-parts-btn"
                      sx={{ mt: 2, fontWeight: 700 }}
                    >
                      {isVi
                        ? 'Tải 3 chi tiết mẫu chạy thử ngay'
                        : 'Load 3 Sample Parts to Try Now'}
                    </Button>
                  )}
                </Box>
              )}
            </Box>
          </Paper>
        </Box>
      </Box>

      {/* Quick Standard Part Dialog (Package 2) */}
      <QuickPartDialog
        open={quickPartOpen}
        onClose={() => setQuickPartOpen(false)}
        onPartAdded={(newFileId) => {
          setSelectedFileId(newFileId);
          setShowSplitPreview(false);
          setSnackbar({
            open: true,
            message: 'Đã tạo chi tiết chuẩn và thêm vào báo giá',
          });
        }}
      />

      {/* 3D STEP Assembly & Sheet Metal Unfolding Inspector Modal (>= 768px only) */}
      {!isMobile && stepQueue.length > 0 && (
        <StepAssemblyInspectorModal
          key={stepQueue[0].path}
          open={stepQueue.length > 0}
          stepFilePath={stepQueue[0].path}
          displayFileName={stepQueue[0].displayName}
          queuePosition={{
            current: Math.max(1, stepQueueTotal - stepQueue.length + 1),
            total: Math.max(stepQueue.length, stepQueueTotal),
          }}
          onClose={() =>
            setStepQueue((prev) => {
              const next = prev.slice(1);
              if (next.length === 0) setStepQueueTotal(0);
              return next;
            })
          }
          onPushedToQuote={({ primaryFileId, addedCount, mergedCount, updatedCount }) => {
            if (primaryFileId) {
              setSelectedFileId(primaryFileId);
            }
            const totalChanged = addedCount + mergedCount + updatedCount;
            if (totalChanged > 0) {
              setSnackbar({
                open: true,
                message: isVi
                  ? `Đã trải phẳng & đưa ${totalChanged} chi tiết kim loại tấm vào Báo giá`
                  : `Unfolded & added ${totalChanged} sheet metal parts to Quote`,
              });
            }
          }}
        />
      )}

      {/* 2D DWG / DXF Smart Triage Inspector Modal */}
      {dxfInspectorQueue.length > 0 && (
        <DwgDxfInspectorModal
          key={dxfInspectorQueue[0].id}
          open={dxfInspectorQueue.length > 0}
          queueItem={dxfInspectorQueue[0]}
          queuePosition={{
            current: Math.max(1, dxfInspectorQueueTotal - dxfInspectorQueue.length + 1),
            total: Math.max(dxfInspectorQueue.length, dxfInspectorQueueTotal),
          }}
          onClose={() =>
            setDxfInspectorQueue((prev) => {
              const next = prev.slice(1);
              if (next.length === 0) setDxfInspectorQueueTotal(0);
              return next;
            })
          }
          onConfirm={({ files: pushedFiles, analysisResults: pushedAnalysis }) => {
            if (pushedFiles.length > 0) {
              addFiles(pushedFiles);
              setSelectedFileId(pushedFiles[0].id);
              setShowSplitPreview(pushedFiles.some((f) => f.isFromMultiPart));
            }
            if (pushedAnalysis.size > 0) {
              addDxfAnalysisResults(pushedAnalysis);
            }
            setDxfInspectorQueue((prev) => {
              const next = prev.slice(1);
              if (next.length === 0) setDxfInspectorQueueTotal(0);
              return next;
            });
            setSnackbar({
              open: true,
              message: isVi
                ? `Đã duyệt & đưa ${pushedFiles.length} chi tiết vào Báo giá`
                : `Reviewed & added ${pushedFiles.length} part(s) to Quote`,
            });
          }}
        />
      )}

      {/* Snackbar for notifications */}
      <Snackbar
        open={snackbar.open}
        autoHideDuration={5000}
        onClose={() => setSnackbar({ ...snackbar, open: false })}
        message={snackbar.message}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      />
    </Box>
  );
}
