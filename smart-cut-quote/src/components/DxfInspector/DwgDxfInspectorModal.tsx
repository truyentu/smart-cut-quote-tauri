/**
 * 2D DWG / DXF Smart Triage Inspector Modal (Light Engineering Studio)
 *
 * Opens automatically when a CAD drawing contains multiple parts, excluded
 * drawing frames / BOM tables, or non-mm $INSUNITS. Lets sales engineers review
 * deduplicated SKUs, verify decoded Vietnamese CAD annotations, adjust material
 * & quantity, and push directly into the Quote in 1 screen — 100% offline.
 */

import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  IconButton,
  Paper,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import StraightenIcon from '@mui/icons-material/Straighten';
import LayersClearIcon from '@mui/icons-material/LayersClear';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import OriginalDxfViewer from '../SplitPreview/OriginalDxfViewer';
import PartViewer from '../Viewer/PartViewer';
import PartThumbnail from '../Viewer/PartThumbnail';
import MaterialSelector from '../SplitPreview/MaterialSelector';
import { useI18n } from '../../i18n';
import { getAllMaterials } from '../../services/database';
import { getSettings } from '../../services/pricingServiceV2';
import type { MaterialStock } from '../../services/database/types';
import type { SplitPreviewMaterial } from '../../lib/dxf-converter/types';
import {
  analyzeDxfForParts,
  type DxfAnalysisResult,
} from '../../services/dxfPartSplitterService';
import {
  buildQuoteFilesFromTriageSelection,
  buildTriagePartDrafts,
  evaluateSmartAutoRouting,
  type DxfTriageQueueItem,
  type TriagePartDraft,
} from '../../services/dxfSmartTriageService';
import {
  DEFAULT_MATERIAL_SELECTION_PREFS,
  extractMaterialSelectionPrefs,
  type MaterialSelectionPrefs,
} from '../../utils/materialSelectionMode';
import type { DxfFile } from '../../types/quote';
import type { AnnotationSourceTier } from '@smart-cut/core/services/cadTextAnnotationParser';
import {
  describeCadMaterialWarning,
  hasCompleteDraftMaterial,
} from './triageMaterialHelpers';

export interface DwgDxfInspectorModalProps {
  open: boolean;
  queueItem: DxfTriageQueueItem | null;
  queuePosition?: { current: number; total: number };
  /** Optional pre-loaded materials (primarily for fast deterministic unit tests) */
  initialMaterials?: MaterialStock[];
  onClose: () => void;
  onConfirm: (result: {
    files: DxfFile[];
    analysisResults: Map<string, DxfAnalysisResult>;
  }) => void;
}

function tierBadgeLabel(tier: AnnotationSourceTier | undefined, isVi: boolean): string {
  switch (tier) {
    case 'leader':
      return isVi ? 'Mũi tên chỉ thị (MLEADER)' : 'Leader Callout';
    case 'inside':
      return isVi ? 'Ghi chú trong lòng hình' : 'Inside Part Note';
    case 'nearest':
      return isVi ? 'Ghi chú cạnh gần nhất' : 'Nearest Note';
    case 'bom_table':
      return isVi ? 'Bảng kê BOM' : 'BOM Table';
    case 'group_header':
      return isVi ? 'Kế thừa tiêu đề nhóm' : 'Group Header';
    case 'title_block':
      return isVi ? 'Khung tên bản vẽ' : 'Title Block';
    case 'filename':
      return isVi ? 'Từ tên tệp' : 'From Filename';
    default:
      return isVi ? 'Chưa có ghi chú' : 'Unannotated';
  }
}

export default function DwgDxfInspectorModal({
  open,
  queueItem,
  queuePosition,
  initialMaterials,
  onClose,
  onConfirm,
}: DwgDxfInspectorModalProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';

  const [materials, setMaterials] = useState<MaterialStock[]>(initialMaterials || []);
  const [loadedSettings, setLoadedSettings] = useState<Partial<import('../../services/database/types').AppSettings> | null>(null);
  const [selectionPrefs, setSelectionPrefs] = useState<MaterialSelectionPrefs>(
    DEFAULT_MATERIAL_SELECTION_PREFS,
  );
  const [activeAnalysis, setActiveAnalysis] = useState<DxfAnalysisResult | null>(
    queueItem?.analysis ?? null,
  );
  const [applyUnitScale, setApplyUnitScale] = useState<boolean>(true);
  const [rescaling, setRescaling] = useState<boolean>(false);
  const [deduplicateMode, setDeduplicateMode] = useState<boolean>(true);
  const [drafts, setDrafts] = useState<TriagePartDraft[]>([]);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [qtyDraft, setQtyDraft] = useState<string>('1');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [showMissingMaterialGuard, setShowMissingMaterialGuard] = useState<boolean>(false);

  // Load workshop materials & material-selector prefs if not supplied via prop
  useEffect(() => {
    if (!open) return;
    if (initialMaterials && initialMaterials.length > 0) {
      setMaterials(initialMaterials);
      return;
    }
    let cancelled = false;
    Promise.all([getAllMaterials(), getSettings()])
      .then(([dbMaterials, settings]) => {
        if (cancelled) return;
        setMaterials(dbMaterials || []);
        setLoadedSettings(settings);
        setSelectionPrefs(extractMaterialSelectionPrefs(settings));
      })
      .catch(() => {
        // Non-fatal fallback
      });
    return () => {
      cancelled = true;
    };
  }, [open, initialMaterials]);

  // Reset modal state whenever a new queue item opens
  useEffect(() => {
    if (!queueItem) {
      setActiveAnalysis(null);
      setDrafts([]);
      setSelectedItemId(null);
      return;
    }
    setActiveAnalysis(queueItem.analysis);
    setApplyUnitScale(true);
    setDeduplicateMode(true);
    setShowMissingMaterialGuard(false);
  }, [queueItem]);

  // Re-evaluate routing & rebuild editable draft rows when analysis / dedupMode / materials change
  const routingSummary = useMemo(() => {
    if (!activeAnalysis || !queueItem) return null;
    return evaluateSmartAutoRouting(activeAnalysis, materials, queueItem.displayName, loadedSettings);
  }, [activeAnalysis, materials, queueItem, loadedSettings]);

  useEffect(() => {
    if (!activeAnalysis || !queueItem || !routingSummary) return;
    const nextDrafts = buildTriagePartDrafts({
      analysis: activeAnalysis,
      displayName: queueItem.displayName,
      annotations: routingSummary.annotations,
      dedupGroups: routingSummary.dedupGroups,
      deduplicateMode,
    });
    setDrafts(nextDrafts);
    const first = nextDrafts[0];
    setSelectedItemId(first?.itemId ?? null);
    setQtyDraft(String(first?.quantity ?? 1));
  }, [activeAnalysis, queueItem, routingSummary, deduplicateMode]);

  const selectedDraft = useMemo(
    () => drafts.find((d) => d.itemId === selectedItemId) || drafts[0] || null,
    [drafts, selectedItemId],
  );

  // Sync draft-safe quantity text when user switches selected item
  useEffect(() => {
    if (selectedDraft) {
      setQtyDraft(String(selectedDraft.quantity));
    }
  }, [selectedDraft?.itemId]);

  const selectorMaterials: SplitPreviewMaterial[] = useMemo(
    () =>
      materials.map((m) => ({
        id: m.id,
        group: m.name,
        grade: m.grade,
        thickness: m.thickness,
        thicknessDisplay: `${m.thickness}mm`,
      })),
    [materials],
  );

  const handleToggleUnitScale = async () => {
    if (!queueItem) return;
    const nextScale = !applyUnitScale;
    setRescaling(true);
    try {
      const reanalyzed = await analyzeDxfForParts(queueItem.dxfPath, {
        applyUnitScale: nextScale,
      });
      setApplyUnitScale(nextScale);
      setActiveAnalysis({
        ...reanalyzed,
        originalFileName: queueItem.displayName,
      });
    } catch {
      // Keep current analysis if re-read unavailable (e.g. in-memory test item)
    } finally {
      setRescaling(false);
    }
  };

  const updateDraft = (itemId: string, updater: (draft: TriagePartDraft) => TriagePartDraft) => {
    setDrafts((prev) => prev.map((d) => (d.itemId === itemId ? updater(d) : d)));
  };

  const handleApplyMaterialToAllChecked = () => {
    if (!hasCompleteDraftMaterial(selectedDraft?.selectedMaterial) || !selectedDraft?.selectedMaterial) return;
    const mat = { ...selectedDraft.selectedMaterial };
    setDrafts((prev) =>
      prev.map((d) => (d.checked ? { ...d, selectedMaterial: { ...mat } } : d)),
    );
    setShowMissingMaterialGuard(false);
  };

  const handleCommit = async () => {
    if (!queueItem || !activeAnalysis) return;
    setSubmitting(true);
    try {
      const built = await buildQuoteFilesFromTriageSelection({
        drafts,
        analysis: activeAnalysis,
        dxfPath: queueItem.dxfPath,
        displayName: queueItem.displayName,
        materials,
      });
      onConfirm({
        files: built.files,
        analysisResults: built.analysisResults,
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (!queueItem || !activeAnalysis) {
    return null;
  }

  const cutPartDrafts = drafts.filter((d) => !d.isRestoredExcluded);
  const excludedDrafts = drafts.filter((d) => d.isRestoredExcluded);
  const checkedDrafts = drafts.filter((d) => d.checked);
  const totalCheckedUnits = checkedDrafts.reduce((sum, d) => sum + Math.max(1, d.quantity), 0);
  const missingMaterialDrafts = checkedDrafts.filter(
    (d) => !hasCompleteDraftMaterial(d.selectedMaterial),
  );
  const checkedWithMaterialCount = checkedDrafts.length - missingMaterialDrafts.length;
  const selectedMaterialWarning = selectedDraft
    ? describeCadMaterialWarning({
        annotation: selectedDraft.annotation,
        selectedMaterial: selectedDraft.selectedMaterial,
        materials,
        selectionPrefs,
        language,
      })
    : null;
  const rawPartCount = activeAnalysis.partCount;
  const uniqueSkuCount = routingSummary?.dedupGroups.length ?? rawPartCount;
  const excludedCount = activeAnalysis.excludedNoiseItems?.length ?? 0;

  const handlePrimaryCommitClick = () => {
    if (missingMaterialDrafts.length > 0 && !showMissingMaterialGuard) {
      setSelectedItemId(missingMaterialDrafts[0].itemId);
      setShowMissingMaterialGuard(true);
      return;
    }
    setShowMissingMaterialGuard(false);
    void handleCommit();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="xl"
      fullWidth
      PaperProps={{
        sx: {
          height: { xs: '94vh', md: '88vh' },
          maxHeight: 920,
          bgcolor: '#ffffff',
          borderRadius: 2.5,
          overflow: 'hidden',
          border: '1px solid #e2e8f0',
        },
      }}
      data-testid="dwg-dxf-inspector-modal"
    >
      {/* Header Bar — Light Engineering Studio */}
      <DialogTitle
        sx={{
          px: 2.5,
          py: 1.5,
          bgcolor: '#f8fafc',
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1.5,
          flexWrap: 'wrap',
        }}
      >
        <Box sx={{ minWidth: 0, flex: '1 1 280px' }}>
          <Stack direction="row" alignItems="center" spacing={1} flexWrap="wrap">
            {queuePosition && queuePosition.total > 1 && (
              <Chip
                size="small"
                color="primary"
                label={
                  isVi
                    ? `Tệp ${queuePosition.current}/${queuePosition.total}`
                    : `File ${queuePosition.current}/${queuePosition.total}`
                }
                sx={{ fontWeight: 700, height: 22 }}
              />
            )}
            <Typography
              variant="h6"
              noWrap
              sx={{ fontWeight: 700, color: '#0f172a', fontSize: '1.05rem' }}
            >
              {queueItem.displayName}
            </Typography>
          </Stack>
          <Typography variant="caption" sx={{ color: '#475569', display: 'block', mt: 0.25 }}>
            {isVi
              ? `${rawPartCount} hình vẽ → ${deduplicateMode ? `${uniqueSkuCount} mã duy nhất` : `${rawPartCount} chi tiết rời`}${excludedCount > 0 ? ` • Tự loại ${excludedCount} khung tên / bảng kê` : ''}`
              : `${rawPartCount} shapes → ${deduplicateMode ? `${uniqueSkuCount} unique SKUs` : `${rawPartCount} individual parts`}${excludedCount > 0 ? ` • Auto-excluded ${excludedCount} frame/BOM item(s)` : ''}`}
          </Typography>
        </Box>

        <Stack direction="row" alignItems="center" spacing={1.5}>
          {rawPartCount > uniqueSkuCount && (
            <FormControlLabel
              control={
                <Switch
                  size="small"
                  checked={deduplicateMode}
                  onChange={(e) => setDeduplicateMode(e.target.checked)}
                  inputProps={{ 'aria-label': isVi ? 'Gộp hình giống nhau' : 'Merge identical shapes' }}
                />
              }
              label={
                <Typography variant="body2" sx={{ fontWeight: 600, color: '#0f172a', fontSize: '0.82rem' }}>
                  {isVi ? 'Gộp hình giống nhau' : 'Merge identical shapes'}
                </Typography>
              }
              sx={{
                mr: 0,
                px: 1.25,
                py: 0.25,
                bgcolor: '#ffffff',
                border: '1px solid #cbd5e1',
                borderRadius: 1.5,
              }}
            />
          )}
          <IconButton size="small" onClick={onClose} aria-label="close">
            <CloseIcon fontSize="small" />
          </IconButton>
        </Stack>
      </DialogTitle>

      {/* Non-mm Unit Banner ($INSUNITS != mm) */}
      {activeAnalysis.unitInfo?.needsConfirmation && (
        <Alert
          severity="info"
          icon={<StraightenIcon fontSize="small" />}
          sx={{
            borderRadius: 0,
            py: 0.5,
            borderBottom: '1px solid #bae6fd',
            bgcolor: '#f0f9ff',
            alignItems: 'center',
          }}
          action={
            <Button
              size="small"
              variant="outlined"
              disabled={rescaling}
              onClick={() => void handleToggleUnitScale()}
              sx={{ textTransform: 'none', fontWeight: 600 }}
            >
              {rescaling ? (
                <CircularProgress size={14} />
              ) : applyUnitScale ? (
                isVi ? 'Giữ số đo gốc (×1)' : 'Keep raw units (×1)'
              ) : isVi ? (
                `Quy đổi ×${activeAnalysis.unitInfo.scaleToMm} sang mm`
              ) : (
                `Convert ×${activeAnalysis.unitInfo.scaleToMm} to mm`
              )}
            </Button>
          }
        >
          <Typography variant="caption" sx={{ fontWeight: 600, color: '#0369a1' }}>
            {isVi
              ? `Phát hiện đơn vị bản vẽ: ${activeAnalysis.unitInfo.unitName.toUpperCase()} ($INSUNITS=${activeAnalysis.unitInfo.rawCode}). ${applyUnitScale ? `Đang quy đổi ×${activeAnalysis.unitInfo.scaleToMm} về mm.` : 'Đang giữ nguyên số đo gốc.'}`
              : `Drawing unit detected: ${activeAnalysis.unitInfo.unitName.toUpperCase()} ($INSUNITS=${activeAnalysis.unitInfo.rawCode}). ${applyUnitScale ? `Auto-scaled ×${activeAnalysis.unitInfo.scaleToMm} to mm.` : 'Keeping raw numbers.'}`}
          </Typography>
        </Alert>
      )}

      {/* 3-Column Light Engineering Studio Workspace */}
      <DialogContent
        sx={{
          p: 0,
          display: 'flex',
          flexDirection: { xs: 'column', md: 'row' },
          minHeight: 0,
          overflow: 'hidden',
          bgcolor: '#f1f5f9',
        }}
      >
        {/* LEFT COLUMN: Cut Parts & Excluded Frame/BOM List */}
        <Box
          sx={{
            width: { xs: '100%', md: 310, lg: 335 },
            flexShrink: 0,
            bgcolor: '#ffffff',
            borderRight: { md: '1px solid #e2e8f0' },
            borderBottom: { xs: '1px solid #e2e8f0', md: 'none' },
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            maxHeight: { xs: '32vh', md: '100%' },
          }}
        >
          <Box sx={{ px: 1.5, py: 1, bgcolor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
            <Typography
              variant="caption"
              sx={{ fontWeight: 700, color: '#334155', letterSpacing: '0.04em' }}
            >
              {isVi
                ? `CHI TIẾT CẮT (${cutPartDrafts.filter((d) => d.checked).length}/${cutPartDrafts.length})`
                : `CUT PARTS (${cutPartDrafts.filter((d) => d.checked).length}/${cutPartDrafts.length})`}
            </Typography>
          </Box>

          <Box sx={{ flex: 1, overflowY: 'auto', p: 1, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            {cutPartDrafts.map((draft) => {
              const isSelected = selectedDraft?.itemId === draft.itemId;
              const status = draft.annotation?.materialMatch.status;
              const w = draft.part.boundingBox.width.toFixed(0);
              const h = draft.part.boundingBox.height.toFixed(0);
              return (
                <Paper
                  key={draft.itemId}
                  variant="outlined"
                  data-testid={`triage-part-row-${draft.itemId}`}
                  onClick={() => setSelectedItemId(draft.itemId)}
                  sx={{
                    p: 0.75,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 0.75,
                    borderRadius: 1.5,
                    borderColor: isSelected ? '#0284c7' : '#e2e8f0',
                    bgcolor: isSelected ? '#f0f9ff' : '#ffffff',
                    opacity: draft.checked ? 1 : 0.55,
                    transition: 'border-color 0.15s ease',
                    '&:hover': { borderColor: '#38bdf8' },
                  }}
                >
                  <Checkbox
                    size="small"
                    checked={draft.checked}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      updateDraft(draft.itemId, (d) => ({ ...d, checked: e.target.checked }))
                    }
                    sx={{ p: 0.25 }}
                  />
                  <Box
                    sx={{
                      width: 48,
                      height: 48,
                      flexShrink: 0,
                      borderRadius: 1,
                      border: '1px solid #e2e8f0',
                      overflow: 'hidden',
                      bgcolor: '#f8fafc',
                    }}
                  >
                    <PartThumbnail
                      exterior={draft.part.exteriorPolygon}
                      holes={draft.part.holePolygons}
                      internalLines={draft.part.internalLines}
                      boundingBox={draft.part.boundingBox}
                      size={48}
                    />
                  </Box>
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography
                      variant="body2"
                      noWrap
                      sx={{ fontWeight: 600, color: '#0f172a', fontSize: '0.8rem' }}
                    >
                      {draft.name}
                    </Typography>
                    <Typography variant="caption" sx={{ color: '#64748b', display: 'block', fontSize: '0.72rem' }}>
                      {w} × {h} mm • {draft.part.holeCount} {isVi ? 'lỗ' : 'holes'}
                    </Typography>
                    <Stack direction="row" spacing={0.5} flexWrap="wrap" sx={{ mt: 0.4, rowGap: 0.4 }}>
                      {draft.instanceCount > 1 && (
                        <Chip
                          size="small"
                          label={`×${draft.instanceCount} ${isVi ? 'hình' : 'inst'}`}
                          sx={{
                            height: 18,
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            bgcolor: '#e0f2fe',
                            color: '#0369a1',
                            '& .MuiChip-label': { px: 0.6 },
                          }}
                        />
                      )}
                      <Chip
                        size="small"
                        label={`SL: ${draft.quantity}`}
                        sx={{
                          height: 18,
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          bgcolor: '#f1f5f9',
                          color: '#0f172a',
                          '& .MuiChip-label': { px: 0.6 },
                        }}
                      />
                      {hasCompleteDraftMaterial(draft.selectedMaterial) && draft.selectedMaterial ? (
                        <Chip
                          size="small"
                          icon={
                            status === 'auto_matched' ? (
                              <CheckCircleOutlineIcon sx={{ fontSize: '12px !important' }} />
                            ) : undefined
                          }
                          label={`${draft.selectedMaterial.grade} • ${draft.selectedMaterial.thickness}mm`}
                          sx={{
                            height: 18,
                            fontSize: '0.68rem',
                            fontWeight: 600,
                            bgcolor: '#dcfce7',
                            color: '#166534',
                            '& .MuiChip-label': { px: 0.5 },
                          }}
                        />
                      ) : status === 'needs_review' ? (
                        <Chip
                          size="small"
                          icon={<WarningAmberIcon sx={{ fontSize: '12px !important' }} />}
                          label={isVi ? 'Chưa khớp VL' : 'Unmatched Mat.'}
                          sx={{
                            height: 18,
                            fontSize: '0.68rem',
                            fontWeight: 600,
                            bgcolor: '#fef3c7',
                            color: '#92400e',
                            '& .MuiChip-label': { px: 0.5 },
                          }}
                        />
                      ) : draft.checked ? (
                        <Chip
                          size="small"
                          icon={<WarningAmberIcon sx={{ fontSize: '12px !important' }} />}
                          label={isVi ? 'Thiếu độ dày / VL' : 'Missing Mat./Thk'}
                          data-testid={`triage-missing-mat-chip-${draft.itemId}`}
                          sx={{
                            height: 18,
                            fontSize: '0.68rem',
                            fontWeight: 600,
                            bgcolor: '#ffedd5',
                            color: '#9a3412',
                            '& .MuiChip-label': { px: 0.5 },
                          }}
                        />
                      ) : null}
                    </Stack>
                  </Box>
                </Paper>
              );
            })}

            {/* Excluded Frames / BOM Tables (Unchecked by default, 1-click restore) */}
            {excludedDrafts.length > 0 && (
              <>
                <Divider sx={{ my: 0.75 }} />
                <Stack direction="row" alignItems="center" spacing={0.5} sx={{ px: 0.5 }}>
                  <LayersClearIcon sx={{ fontSize: 14, color: '#64748b' }} />
                  <Typography
                    variant="caption"
                    sx={{ fontWeight: 700, color: '#64748b', letterSpacing: '0.03em' }}
                  >
                    {isVi
                      ? `KHUNG TÊN / BẢNG KÊ ĐÃ LOẠI (${excludedDrafts.length})`
                      : `AUTO-EXCLUDED FRAMES / BOM (${excludedDrafts.length})`}
                  </Typography>
                </Stack>
                {excludedDrafts.map((draft) => {
                  const isSelected = selectedDraft?.itemId === draft.itemId;
                  return (
                    <Paper
                      key={draft.itemId}
                      variant="outlined"
                      onClick={() => setSelectedItemId(draft.itemId)}
                      sx={{
                        p: 0.6,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 0.75,
                        borderStyle: 'dashed',
                        borderColor: isSelected ? '#0284c7' : '#cbd5e1',
                        bgcolor: draft.checked ? '#f0fdf4' : '#f8fafc',
                      }}
                    >
                      <Checkbox
                        size="small"
                        checked={draft.checked}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          updateDraft(draft.itemId, (d) => ({ ...d, checked: e.target.checked }))
                        }
                        sx={{ p: 0.25 }}
                      />
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography variant="caption" noWrap sx={{ fontWeight: 600, color: '#475569', display: 'block' }}>
                          {draft.name}
                        </Typography>
                        <Typography variant="caption" sx={{ color: '#94a3b8', fontSize: '0.68rem' }}>
                          {draft.excludedReason === 'drawing_frame'
                            ? isVi ? 'Khung viền bản vẽ (tích để lấy lại)' : 'Drawing frame (check to restore)'
                            : isVi ? 'Ô bảng kê BOM (tích để lấy lại)' : 'BOM table cell (check to restore)'}
                        </Typography>
                      </Box>
                    </Paper>
                  );
                })}
              </>
            )}
          </Box>
        </Box>

        {/* CENTER COLUMN: Light Engineering Studio Split-View (Original + Isolated Part) */}
        <Box
          sx={{
            flex: '1 1 auto',
            minWidth: 0,
            minHeight: 0,
            p: 1.25,
            display: 'flex',
            flexDirection: 'column',
            gap: 1.25,
          }}
        >
          {/* Top / Main Viewport: Full Drawing with Highlighted Instances + Decoded Notes */}
          <Paper
            variant="outlined"
            sx={{
              flex: '1 1 58%',
              minHeight: 200,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              borderRadius: 2,
              borderColor: '#cbd5e1',
            }}
          >
            <Box
              sx={{
                px: 1.5,
                py: 0.6,
                bgcolor: '#ffffff',
                borderBottom: '1px solid #e2e8f0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Typography variant="caption" sx={{ fontWeight: 700, color: '#334155' }}>
                {isVi ? 'BẢN VẼ GỐC & GHI CHÚ CAD' : 'ORIGINAL DRAWING & CAD NOTES'}
              </Typography>
              {selectedDraft && selectedDraft.instanceCount > 1 && (
                <Chip
                  size="small"
                  color="info"
                  variant="outlined"
                  label={
                    isVi
                      ? `Đang tô sáng ${selectedDraft.instanceCount} hình giống nhau`
                      : `Highlighting ${selectedDraft.instanceCount} identical instances`
                  }
                  sx={{ height: 20, fontSize: '0.7rem', fontWeight: 600 }}
                />
              )}
            </Box>
            <Box sx={{ flex: 1, minHeight: 0 }}>
              {activeAnalysis.originalDxfData ? (
                <OriginalDxfViewer
                  originalData={activeAnalysis.originalDxfData}
                  highlightedPartId={selectedDraft?.part.detectionId ?? null}
                  highlightedEntityIds={selectedDraft?.allEntityIds}
                  showTextEntities={true}
                />
              ) : (
                <Box
                  sx={{
                    height: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    bgcolor: '#f8fafc',
                  }}
                >
                  <Typography variant="body2" color="text.secondary">
                    {isVi ? 'Không có dữ liệu bản vẽ gốc' : 'Original drawing data unavailable'}
                  </Typography>
                </Box>
              )}
            </Box>
          </Paper>

          {/* Bottom Viewport: Selected Isolated Part */}
          <Paper
            variant="outlined"
            sx={{
              flex: '1 1 42%',
              minHeight: 165,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              borderRadius: 2,
              borderColor: '#cbd5e1',
            }}
          >
            <Box
              sx={{
                px: 1.5,
                py: 0.6,
                bgcolor: '#ffffff',
                borderBottom: '1px solid #e2e8f0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Typography variant="caption" sx={{ fontWeight: 700, color: '#334155' }}>
                {isVi ? 'CHI TIẾT ĐÃ TÁCH' : 'ISOLATED PART PREVIEW'}
              </Typography>
              {selectedDraft && (
                <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 600 }}>
                  {isVi ? 'Chu vi cắt:' : 'Cut length:'}{' '}
                  {selectedDraft.part.estimatedCutLength.toFixed(1)} mm •{' '}
                  {selectedDraft.part.holeCount} {isVi ? 'lỗ' : 'holes'}
                </Typography>
              )}
            </Box>
            <Box sx={{ flex: 1, minHeight: 0, p: 0.5, bgcolor: '#f8fafc' }}>
              {selectedDraft && (
                <PartViewer
                  exterior={selectedDraft.part.exteriorPolygon}
                  holes={selectedDraft.part.holePolygons}
                  internalLines={selectedDraft.part.internalLines}
                  boundingBox={selectedDraft.part.boundingBox}
                  showDimensions={true}
                  showHideInternalToggle={false}
                />
              )}
            </Box>
          </Paper>
        </Box>

        {/* RIGHT COLUMN: Quoted CAD Notes & Quick Config */}
        <Box
          sx={{
            width: { xs: '100%', md: 315, lg: 340 },
            flexShrink: 0,
            bgcolor: '#ffffff',
            borderLeft: { md: '1px solid #e2e8f0' },
            borderTop: { xs: '1px solid #e2e8f0', md: 'none' },
            p: 2,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 1.75,
          }}
        >
          {selectedDraft ? (
            <>
              <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#0f172a' }}>
                {isVi ? 'Cấu hình chi tiết đang chọn' : 'Selected Part Configuration'}
              </Typography>

              {/* CAD Note Evidence Card */}
              <Paper
                variant="outlined"
                sx={{
                  p: 1.25,
                  borderRadius: 1.5,
                  bgcolor:
                    hasCompleteDraftMaterial(selectedDraft.selectedMaterial) &&
                    selectedDraft.annotation?.materialMatch.status === 'auto_matched'
                      ? '#f0fdf4'
                      : selectedMaterialWarning
                        ? '#fffbeb'
                        : '#f8fafc',
                  borderColor:
                    hasCompleteDraftMaterial(selectedDraft.selectedMaterial) &&
                    selectedDraft.annotation?.materialMatch.status === 'auto_matched'
                      ? '#bbf7d0'
                      : selectedMaterialWarning
                        ? '#fde68a'
                        : '#e2e8f0',
                }}
              >
                <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
                  <Stack direction="row" alignItems="center" spacing={0.5}>
                    <AutoAwesomeIcon sx={{ fontSize: 15, color: '#0284c7' }} />
                    <Typography variant="caption" sx={{ fontWeight: 700, color: '#0f172a' }}>
                      {isVi ? 'Trích dẫn ghi chú CAD' : 'Extracted CAD Notes'}
                    </Typography>
                  </Stack>
                  <Chip
                    size="small"
                    label={tierBadgeLabel(selectedDraft.annotation?.primaryTier, isVi)}
                    sx={{ height: 18, fontSize: '0.67rem', fontWeight: 600 }}
                  />
                </Stack>

                {selectedDraft.annotation && selectedDraft.annotation.rawNoteQuotes.length > 0 ? (
                  <Box sx={{ mt: 0.75, display: 'flex', flexDirection: 'column', gap: 0.4 }}>
                    {selectedDraft.annotation.rawNoteQuotes.map((q, i) => (
                      <Typography
                        key={i}
                        variant="caption"
                        sx={{
                          fontFamily: 'ui-monospace, Consolas, monospace',
                          bgcolor: 'rgba(255,255,255,0.8)',
                          px: 0.75,
                          py: 0.35,
                          borderRadius: 0.75,
                          border: '1px solid #e2e8f0',
                          color: '#0f172a',
                          wordBreak: 'break-word',
                        }}
                      >
                        “{q}”
                      </Typography>
                    ))}
                  </Box>
                ) : (
                  <Typography variant="caption" sx={{ color: '#64748b', display: 'block', mt: 0.5 }}>
                    {isVi
                      ? 'Không có chữ ghi chú gắn với chi tiết này.'
                      : 'No text annotation attached to this part.'}
                  </Typography>
                )}

                {selectedMaterialWarning && (
                  <Box
                    data-testid={
                      selectedMaterialWarning.kind === 'missing'
                        ? 'triage-missing-material-warning'
                        : 'triage-mismatch-material-warning'
                    }
                    sx={{ mt: 0.75 }}
                  >
                    <Typography
                      variant="caption"
                      sx={{
                        color: selectedMaterialWarning.kind === 'missing' ? '#9a3412' : '#b45309',
                        display: 'block',
                        fontWeight: 600,
                        lineHeight: 1.4,
                      }}
                    >
                      ⚠️ {selectedMaterialWarning.message}
                    </Typography>
                    {selectedMaterialWarning.quickApplyFallback && (
                      <Button
                        size="small"
                        variant="outlined"
                        color="warning"
                        data-testid="triage-quick-apply-thickness-btn"
                        onClick={() => {
                          const fb = selectedMaterialWarning.quickApplyFallback!;
                          updateDraft(selectedDraft.itemId, (d) => ({
                            ...d,
                            selectedMaterial: {
                              group: fb.group,
                              grade: fb.grade,
                              thickness: fb.thickness,
                            },
                          }));
                        }}
                        sx={{
                          mt: 0.75,
                          textTransform: 'none',
                          fontWeight: 700,
                          fontSize: '0.74rem',
                          py: 0.25,
                          px: 1,
                          bgcolor: '#ffffff',
                        }}
                      >
                        {isVi
                          ? `⚡ Dùng nhanh: ${selectedMaterialWarning.quickApplyFallback.label}`
                          : `⚡ Quick apply: ${selectedMaterialWarning.quickApplyFallback.label}`}
                      </Button>
                    )}
                  </Box>
                )}

                {selectedDraft.quantityWarning === 'shared_total_matches_instances' && (
                  <Typography variant="caption" sx={{ color: '#0369a1', display: 'block', mt: 0.5 }}>
                    {isVi
                      ? `ℹ️ Bản vẽ vẽ sẵn ${selectedDraft.instanceCount} hình và ghi SL: ${selectedDraft.quantity} → giữ tổng ${selectedDraft.quantity} (không nhân chồng).`
                      : `ℹ️ Drawing contains ${selectedDraft.instanceCount} copies and note SL: ${selectedDraft.quantity} → kept total ${selectedDraft.quantity}.`}
                  </Typography>
                )}
              </Paper>

              {/* Editable Part Name */}
              <TextField
                size="small"
                fullWidth
                label={isVi ? 'Tên chi tiết' : 'Part Name'}
                value={selectedDraft.name}
                onChange={(e) =>
                  updateDraft(selectedDraft.itemId, (d) => ({ ...d, name: e.target.value }))
                }
              />

              {/* Draft-Safe Quantity Input */}
              <TextField
                size="small"
                fullWidth
                type="number"
                label={isVi ? 'Số lượng (SL)' : 'Quantity'}
                value={qtyDraft}
                inputProps={{ min: 1, max: 99999, 'data-testid': 'triage-qty-input' }}
                onChange={(e) => {
                  const val = e.target.value;
                  setQtyDraft(val);
                  const parsed = parseInt(val, 10);
                  if (Number.isInteger(parsed) && parsed >= 1) {
                    updateDraft(selectedDraft.itemId, (d) => ({ ...d, quantity: parsed }));
                  }
                }}
                onBlur={() => {
                  const parsed = parseInt(qtyDraft, 10);
                  const safe = Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
                  setQtyDraft(String(safe));
                  updateDraft(selectedDraft.itemId, (d) => ({ ...d, quantity: safe }));
                }}
              />

              {/* Material Selector */}
              <Box>
                <Typography
                  variant="caption"
                  sx={{ fontWeight: 700, color: '#334155', display: 'block', mb: 0.75 }}
                >
                  {isVi ? 'Vật liệu / Mác / Độ dày' : 'Material / Grade / Thickness'}
                </Typography>
                <MaterialSelector
                  materials={selectorMaterials}
                  selected={selectedDraft.selectedMaterial}
                  selectionPrefs={selectionPrefs}
                  onChange={(nextMat) => {
                    updateDraft(selectedDraft.itemId, (d) => ({
                      ...d,
                      selectedMaterial: nextMat,
                    }));
                  }}
                />
              </Box>

              {/* Apply Material to All Checked Parts */}
              <Tooltip
                title={
                  hasCompleteDraftMaterial(selectedDraft.selectedMaterial)
                    ? ''
                    : isVi
                      ? 'Hãy chọn vật liệu trước'
                      : 'Select a material first'
                }
              >
                <span>
                  <Button
                    size="small"
                    variant="outlined"
                    fullWidth
                    startIcon={<DoneAllIcon fontSize="small" />}
                    disabled={!hasCompleteDraftMaterial(selectedDraft.selectedMaterial) || checkedDrafts.length < 2}
                    onClick={handleApplyMaterialToAllChecked}
                    data-testid="triage-apply-material-all-btn"
                    sx={{ textTransform: 'none', fontWeight: 600 }}
                  >
                    {isVi
                      ? `Áp dụng vật liệu cho tất cả (${checkedDrafts.length} chi tiết)`
                      : `Apply material to all selected (${checkedDrafts.length})`}
                  </Button>
                </span>
              </Tooltip>
            </>
          ) : (
            <Typography variant="body2" color="text.secondary">
              {isVi ? 'Chọn 1 chi tiết bên trái để cấu hình.' : 'Select a part on the left.'}
            </Typography>
          )}
        </Box>
      </DialogContent>

      {/* Missing Material Soft-Guard Banner */}
      {showMissingMaterialGuard && missingMaterialDrafts.length > 0 && (
        <Alert
          severity="warning"
          data-testid="triage-missing-material-guard"
          sx={{
            borderRadius: 0,
            borderTop: '1px solid #fde68a',
            py: 0.5,
            alignItems: 'center',
          }}
          action={
            <Button
              size="small"
              color="warning"
              variant="outlined"
              data-testid="triage-force-push-btn"
              onClick={() => {
                setShowMissingMaterialGuard(false);
                void handleCommit();
              }}
              sx={{ textTransform: 'none', fontWeight: 700, whiteSpace: 'nowrap' }}
            >
              {isVi ? 'Vẫn đưa vào (chọn sau ở Thư viện)' : 'Add anyway (set later)'}
            </Button>
          }
        >
          {isVi
            ? `Còn ${missingMaterialDrafts.length} chi tiết chưa chọn độ dày / vật liệu (${missingMaterialDrafts[0].name}). Vui lòng chọn ở cột phải trước khi tiếp tục.`
            : `${missingMaterialDrafts.length} selected part(s) still missing material / thickness (${missingMaterialDrafts[0].name}). Please select on the right first.`}
        </Alert>
      )}

      {/* Footer Action Bar */}
      <DialogActions
        sx={{
          px: 2.5,
          py: 1.5,
          bgcolor: '#f8fafc',
          borderTop: '1px solid #e2e8f0',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 1,
        }}
      >
        <Stack direction="row" alignItems="center" spacing={1} flexWrap="wrap">
          <Typography variant="body2" sx={{ color: '#334155', fontWeight: 600 }}>
            {isVi
              ? `Đã chọn ${checkedDrafts.length} mã • Tổng ${totalCheckedUnits} cái • ${checkedWithMaterialCount}/${checkedDrafts.length} đủ vật liệu`
              : `Selected ${checkedDrafts.length} SKU(s) • Total ${totalCheckedUnits} pcs • ${checkedWithMaterialCount}/${checkedDrafts.length} material assigned`}
          </Typography>
          {missingMaterialDrafts.length > 0 && (
            <Chip
              size="small"
              icon={<WarningAmberIcon sx={{ fontSize: '14px !important' }} />}
              label={
                isVi
                  ? `Còn ${missingMaterialDrafts.length} mã thiếu độ dày`
                  : `${missingMaterialDrafts.length} missing thickness`
              }
              onClick={() => setSelectedItemId(missingMaterialDrafts[0].itemId)}
              sx={{
                height: 22,
                fontSize: '0.72rem',
                fontWeight: 700,
                bgcolor: '#ffedd5',
                color: '#9a3412',
                cursor: 'pointer',
              }}
            />
          )}
        </Stack>

        <Stack direction="row" spacing={1.25}>
          <Button onClick={onClose} color="inherit" sx={{ textTransform: 'none', fontWeight: 600 }}>
            {queuePosition && queuePosition.total > 1
              ? isVi ? 'Bỏ qua tệp này' : 'Skip file'
              : isVi ? 'Hủy' : 'Cancel'}
          </Button>
          <Button
            variant="contained"
            disabled={checkedDrafts.length === 0 || submitting}
            onClick={handlePrimaryCommitClick}
            endIcon={submitting ? <CircularProgress size={16} color="inherit" /> : <ArrowForwardIcon />}
            data-testid="triage-push-to-quote-btn"
            sx={{
              bgcolor: '#059669',
              '&:hover': { bgcolor: '#047857' },
              textTransform: 'none',
              fontWeight: 700,
              px: 2.5,
            }}
          >
            {isVi
              ? `Đưa ${checkedDrafts.length} chi tiết vào Báo giá`
              : `Add ${checkedDrafts.length} Part(s) to Quote`}
          </Button>
        </Stack>
      </DialogActions>
    </Dialog>
  );
}
