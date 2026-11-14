/**
 * File Upload page - Stage 2
 * Upload DXF files with drag-drop and live preview
 * Combined upload and preview functionality
 * Supports multi-part DXF detection and splitting
 */

import { useState, useEffect } from 'react';
import { Box, Typography, Paper, Alert, CircularProgress, Snackbar, Button } from '@mui/material';
import CallSplitIcon from '@mui/icons-material/CallSplit';
import { useNavigate } from 'react-router-dom';
import { listen } from '@tauri-apps/api/event';
import FileUploadButton from '../components/FileList/FileUploadButton';
import FileListGrid from '../components/FileList/FileListGrid';
import PartViewer from '../components/Viewer/PartViewer';
import { MultiPartPreviewContainer, SinglePartPreviewContainer } from '../components/SplitPreview';
import { useQuoteStore } from '../stores/quoteStore';
import { processAndSplitDxfFiles, DxfAnalysisResult } from '../services/dxfPartSplitterService';
import { convertDwgPathToDxfPath } from '../services/dwgConverterService';
import { useI18n } from '../i18n';

export default function FileUpload() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const files = useQuoteStore((state) => state.files);
  const addFiles = useQuoteStore((state) => state.addFiles);
  // Use store for analysis results (persisted across page navigation)
  const dxfAnalysisResults = useQuoteStore((state) => state.dxfAnalysisResults);
  const addDxfAnalysisResults = useQuoteStore((state) => state.addDxfAnalysisResults);
  // Use store for Split Preview toggle state (persisted across page navigation)
  const showSplitPreview = useQuoteStore((state) => state.showSplitPreview);
  const setShowSplitPreview = useQuoteStore((state) => state.setShowSplitPreview);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string }>({
    open: false,
    message: '',
  });

  // Process dropped files with multi-part detection
  const handleDroppedFiles = async (paths: string[]) => {
    // Accept .dxf and .dwg
    const cadPaths = paths.filter((p) => /\.(dxf|dwg)$/i.test(p));

    if (cadPaths.length === 0) {
      setDragActive(false);
      return;
    }

    setProcessing(true);

    try {
      // Convert any .dwg paths to temp .dxf paths first.
      const dxfPaths: string[] = [];
      for (const p of cadPaths) {
        if (/\.dwg$/i.test(p)) {
          const r = await convertDwgPathToDxfPath(p);
          dxfPaths.push(r.dxfPath);
        } else {
          dxfPaths.push(p);
        }
      }

      // Process and split multi-part DXF files
      const { files: newFiles, analysisResults } = await processAndSplitDxfFiles(dxfPaths);

      // Check for multi-part files and show notification
      let multiPartCount = 0;
      let totalPartsCreated = 0;
      for (const [, analysis] of analysisResults) {
        if (analysis.isMultiPart) {
          multiPartCount++;
          totalPartsCreated += analysis.partCount;
        }
      }

      addFiles(newFiles);

      // Store analysis results in quoteStore (persisted across page navigation)
      addDxfAnalysisResults(analysisResults);

      // Auto-select first file
      if (newFiles.length > 0) {
        setSelectedFileId(newFiles[0].id);
      }

      // Show notification if multi-part files were detected
      if (multiPartCount > 0) {
        setSnackbar({
          open: true,
          message: t.upload.multiPartDetected,
        });
        // Auto-enable Split Preview for multi-part files
        setShowSplitPreview(true);
      } else {
        // Auto-disable Split Preview for single-part files
        setShowSplitPreview(false);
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

  useEffect(() => {
    // Listen for file-drop event from Tauri
    const unlisten = listen<string[]>('tauri://file-drop', (event) => {
      handleDroppedFiles(event.payload);
    });

    // Listen for drag hover
    const unlistenDragOver = listen('tauri://file-drop-hover', () => {
      setDragActive(true);
    });

    const unlistenDragCancelled = listen('tauri://file-drop-cancelled', () => {
      setDragActive(false);
    });

    return () => {
      unlisten.then((fn) => fn());
      unlistenDragOver.then((fn) => fn());
      unlistenDragCancelled.then((fn) => fn());
    };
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

  const _handleNext = () => {
    if (files.length > 0) {
      navigate('/healing');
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

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: { xs: 1.5, xl: 3 }, flexShrink: 0 }}>
        <Typography variant="h4">{t.upload.title}</Typography>
        <FileUploadButton onFilesUploaded={handleFilesUploaded} />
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

      <Box sx={{ display: 'flex', gap: { xs: 1.5, xl: 3 }, flexGrow: 1, minHeight: 0, overflow: 'hidden' }}>
        {/* Left column: File List */}
        <Box sx={{ flex: { xs: '0 0 38%', xl: '0 0 42%' }, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <Typography variant="h6" gutterBottom sx={{ px: 2 }}>
            {t.upload.uploadedFiles}
          </Typography>
          <Box sx={{ flexGrow: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <FileListGrid
              selectedFileId={selectedFileId}
              onSelectFile={setSelectedFileId}
            />
          </Box>
        </Box>

        {/* Right column: DXF Preview */}
        <Box sx={{ flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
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
              {selectedFile ? (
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
                    key={`part-${selectedFile.id}-${selectedFile.editVersion || 0}-${selectedFile.partPolygon.exterior.length}-${selectedFile.partPolygon.boundingBox?.width}`}
                    exterior={selectedFile.partPolygon.exterior}
                    holes={selectedFile.partPolygon.holes}
                    internalLines={selectedFile.partPolygon.internalLines}
                    boundingBox={selectedFile.partPolygon.boundingBox}
                    label={selectedFile.name}
                    width={500}
                    height={400}
                    showDimensions={true}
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
                  />
                )
              ) : (
                <Typography variant="body1" color="text.secondary">
                  {files.length === 0
                    ? t.upload.noFiles
                    : t.upload.selectFileToPreview}
                </Typography>
              )}
            </Box>
          </Paper>
        </Box>
      </Box>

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
