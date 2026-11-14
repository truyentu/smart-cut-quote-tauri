/**
 * File Upload Button Component
 * Uses Tauri dialog API to select DXF files
 * Supports multi-part DXF detection and splitting
 */

import { useState } from 'react';
import { Button, CircularProgress, Snackbar } from '@mui/material';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { open } from '@tauri-apps/plugin-dialog';
import { useQuoteStore } from '../../stores/quoteStore';
import { useI18n } from '../../i18n';
import { processAndSplitDxfFiles, DxfAnalysisResult } from '../../services/dxfPartSplitterService';
import { convertDwgPathToDxfPath } from '../../services/dwgConverterService';

interface FileUploadButtonProps {
  /** Callback when files are uploaded with their analysis results and multi-part info */
  onFilesUploaded?: (analysisResults: Map<string, DxfAnalysisResult>, hasMultiPart: boolean) => void;
}

export default function FileUploadButton({ onFilesUploaded }: FileUploadButtonProps) {
  const { t } = useI18n();
  const [loading, setLoading] = useState(false);
  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string }>({
    open: false,
    message: '',
  });
  const addFiles = useQuoteStore((state) => state.addFiles);

  const handleUpload = async () => {
    try {
      setLoading(true);

      // Open file dialog - DXF and DWG files
      const selected = await open({
        multiple: true,
        filters: [
          {
            name: 'CAD Files',
            extensions: ['dxf', 'dwg'],
          },
        ],
      });

      if (!selected) {
        setLoading(false);
        return;
      }

      // Convert to array if single file
      const rawPaths = Array.isArray(selected) ? selected : [selected];

      // Convert any .dwg paths to temp .dxf paths first; pass through .dxf as-is.
      const filePaths: string[] = [];
      let dwgConvertedCount = 0;
      for (const p of rawPaths) {
        if (/\.dwg$/i.test(p)) {
          const r = await convertDwgPathToDxfPath(p);
          filePaths.push(r.dxfPath);
          dwgConvertedCount++;
        } else {
          filePaths.push(p);
        }
      }

      // Process and split multi-part DXF files
      const { files: newFiles, analysisResults } = await processAndSplitDxfFiles(filePaths);

      // Check for multi-part files and show notification
      let multiPartCount = 0;
      let totalPartsCreated = 0;
      for (const [, analysis] of analysisResults) {
        if (analysis.isMultiPart) {
          multiPartCount++;
          totalPartsCreated += analysis.partCount;
        }
      }

      // Add to store
      addFiles(newFiles);

      // Pass analysis results to parent with multi-part info
      if (onFilesUploaded) {
        onFilesUploaded(analysisResults, multiPartCount > 0);
      }

      // Show notification if multi-part files were detected
      if (multiPartCount > 0) {
        setSnackbar({
          open: true,
          message: `Detected ${multiPartCount} multi-part file(s), split into ${totalPartsCreated} separate parts`,
        });
      } else if (dwgConvertedCount > 0) {
        setSnackbar({
          open: true,
          message: `Converted ${dwgConvertedCount} DWG file(s) to DXF`,
        });
      }

      setLoading(false);
    } catch (error) {
      console.error('Failed to upload files:', error);
      setSnackbar({
        open: true,
        message: `Error: ${error instanceof Error ? error.message : String(error)}`,
      });
      setLoading(false);
    }
  };

  return (
    <>
      <Button
        variant="contained"
        color="primary"
        startIcon={loading ? <CircularProgress size={20} color="inherit" /> : <UploadFileIcon />}
        onClick={handleUpload}
        disabled={loading}
      >
        {loading ? t.upload.processing : t.upload.uploadButton}
      </Button>
      <Snackbar
        open={snackbar.open}
        autoHideDuration={5000}
        onClose={() => setSnackbar({ ...snackbar, open: false })}
        message={snackbar.message}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      />
    </>
  );
}
