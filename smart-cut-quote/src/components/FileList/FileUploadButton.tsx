/**
 * File Upload Button Component
 * Uses platform dialog API to select DXF / DWG / STEP files.
 * Applies Smart Auto-Routing: clean single-part mm files go straight into Quote;
 * multi-part, frame/BOM, or non-mm unit files route into DwgDxfInspectorModal.
 */

import { useState } from 'react';
import { Button, CircularProgress, Snackbar } from '@mui/material';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { getAppPlatform, isWebPlatform } from '../../platform';
import { useQuoteStore } from '../../stores/quoteStore';
import { useI18n } from '../../i18n';
import { processAndSplitDxfFiles, DxfAnalysisResult } from '../../services/dxfPartSplitterService';
import { convertDwgPathToDxfPath } from '../../services/dwgConverterService';
import {
  isStepModelFileName,
  preflightAndStageWebStepBrowserFile,
} from '../../services/stepUnfoldService';
import { getAllMaterials } from '../../services/database';
import { getSettings } from '../../services/pricingServiceV2';
import {
  partitionSmartTriageResults,
  type DxfTriageQueueItem,
} from '../../services/dxfSmartTriageService';

interface FileUploadButtonProps {
  /** Callback when direct files are uploaded with their analysis results and multi-part info */
  onFilesUploaded?: (analysisResults: Map<string, DxfAnalysisResult>, hasMultiPart: boolean) => void;
  /** Callback when complex 2D DWG/DXF files require review in DwgDxfInspectorModal */
  onInspectorQueueItems?: (items: DxfTriageQueueItem[]) => void;
  /** Callback when .step / .stp 3D assembly files are picked (>= 768px) */
  onStepFilesSelected?: (stepPaths: string[], displayNames?: string[]) => void;
  /** Whether .step / .stp files are allowed in the picker */
  allowStepFiles?: boolean;
}

export default function FileUploadButton({
  onFilesUploaded,
  onInspectorQueueItems,
  onStepFilesSelected,
  allowStepFiles = true,
}: FileUploadButtonProps) {
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const [loading, setLoading] = useState(false);
  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string }>({
    open: false,
    message: '',
  });
  const addFiles = useQuoteStore((state) => state.addFiles);

  const handleUpload = async () => {
    try {
      setLoading(true);

      const platform = getAppPlatform();
      const filterSpecs = [
        {
          name: 'CAD Files',
          extensions: allowStepFiles ? ['dxf', 'dwg', 'step', 'stp'] : ['dxf', 'dwg'],
        },
      ];

      let stepPaths: string[] = [];
      let stepDisplayNames: string[] | undefined;
      let cad2DPaths: string[] = [];
      const rawDisplayNameMap = new Map<string, string>();

      if (isWebPlatform() && platform.dialogs.pickBrowserFiles) {
        const pickedFiles = await platform.dialogs.pickBrowserFiles({
          multiple: true,
          filters: filterSpecs,
        });
        if (!pickedFiles || pickedFiles.length === 0) {
          setLoading(false);
          return;
        }
        stepDisplayNames = [];
        for (const f of pickedFiles) {
          if (allowStepFiles && isStepModelFileName(f.name)) {
            const stagedStepPath = await preflightAndStageWebStepBrowserFile(f);
            stepPaths.push(stagedStepPath);
            stepDisplayNames.push(f.name);
          } else if (/\.(dxf|dwg)$/i.test(f.name)) {
            const bytes = new Uint8Array(await f.arrayBuffer());
            const vfsPath = await platform.files.ingestBinaryFile(f.name, bytes);
            cad2DPaths.push(vfsPath);
            rawDisplayNameMap.set(vfsPath, f.name);
          }
        }
      } else {
        const rawPaths = await platform.dialogs.openFiles({
          multiple: true,
          filters: filterSpecs,
        });

        if (!rawPaths || rawPaths.length === 0) {
          setLoading(false);
          return;
        }

        stepPaths = allowStepFiles ? rawPaths.filter((p) => /\.(step|stp)$/i.test(p)) : [];
        cad2DPaths = rawPaths.filter((p) => /\.(dxf|dwg)$/i.test(p));
        for (const p of cad2DPaths) {
          rawDisplayNameMap.set(p, p.split(/[/\\]/).pop() || p);
        }
      }

      if (stepPaths.length > 0 && onStepFilesSelected) {
        onStepFilesSelected(stepPaths, stepDisplayNames);
      }

      if (cad2DPaths.length === 0) {
        setLoading(false);
        return;
      }

      // Convert any .dwg paths to .dxf paths while preserving UTF-8 Vietnamese display names
      const filePaths: string[] = [];
      const displayNameMap = new Map<string, string>();
      let dwgConvertedCount = 0;
      for (const p of cad2DPaths) {
        const origName = rawDisplayNameMap.get(p) || p.split(/[/\\]/).pop() || p;
        if (/\.dwg$/i.test(p)) {
          const r = await convertDwgPathToDxfPath(p);
          filePaths.push(r.dxfPath);
          displayNameMap.set(r.dxfPath, origName.replace(/\.dwg$/i, '.dxf'));
          dwgConvertedCount++;
        } else {
          filePaths.push(p);
          displayNameMap.set(p, origName);
        }
      }

      const { files: newFiles, analysisResults } = await processAndSplitDxfFiles(filePaths);

      let appSettings = null;
      let dbMaterials: Awaited<ReturnType<typeof getAllMaterials>> = [];
      try {
        [appSettings, dbMaterials] = await Promise.all([getSettings(), getAllMaterials()]);
      } catch {
        // Non-fatal fallback
      }

      if (onInspectorQueueItems) {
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
        }
        if (onFilesUploaded && directAnalysisResults.size > 0) {
          onFilesUploaded(directAnalysisResults, false);
        }
        if (inspectorQueueItems.length > 0) {
          onInspectorQueueItems(inspectorQueueItems);
        }

        if (directFiles.length > 0 && inspectorQueueItems.length === 0 && dwgConvertedCount > 0) {
          setSnackbar({
            open: true,
            message: isVi
              ? `Đã chuyển đổi ${dwgConvertedCount} tệp DWG sang DXF`
              : `Converted ${dwgConvertedCount} DWG file(s) to DXF`,
          });
        }
      } else {
        // Legacy fallback when parent doesn't supply Inspector modal handler
        const { directFiles } = await partitionSmartTriageResults({
          rawFiles: newFiles,
          analysisResults: new Map(),
          displayNameMap,
          materials: dbMaterials,
          appSettings,
        });
        addFiles(directFiles.length > 0 ? directFiles : newFiles);
        let multiPartCount = 0;
        for (const [, analysis] of analysisResults) {
          if (analysis.isMultiPart) multiPartCount++;
        }
        if (onFilesUploaded) {
          onFilesUploaded(analysisResults, multiPartCount > 0);
        }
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
