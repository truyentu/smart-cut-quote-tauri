/**
 * MobilePartLibraryView
 *
 * Touch-friendly card list + Material/Thickness Bottom Sheet for PartLibrary
 * on Web Mobile (< 768px) and Tablet (768-1023px, 2-column grid).
 *
 * Strictly preserves Guest Anti-DOM-Leak: real unit/total prices are NEVER
 * rendered into DOM text or attributes when `guestRestricted` is true.
 */

import { useState, useMemo, useEffect } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Divider,
  Drawer,
  FormControl,
  IconButton,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CalculateIcon from '@mui/icons-material/Calculate';
import CloseIcon from '@mui/icons-material/Close';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import DownloadIcon from '@mui/icons-material/Download';
import EditIcon from '@mui/icons-material/Edit';
import FolderZipOutlinedIcon from '@mui/icons-material/FolderZipOutlined';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import MonetizationOnIcon from '@mui/icons-material/MonetizationOn';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useNavigate } from 'react-router-dom';
import type { DxfExportVariant, DxfFile } from '../../types/quote';
import type { MaterialStock } from '../../services/database';
import type { DuplicateMatch } from '../../services/duplicateDetectionService';
import DxfThumbnail from '../Viewer/DxfThumbnail';
import PartThumbnail from '../Viewer/PartThumbnail';
import PartWeightChip from './PartWeightChip';
import CuttingTimeChip from './CuttingTimeChip';
import DuplicatePartAlert from './DuplicatePartAlert';
import GuestLockedPriceBadge from '../SaaS/GuestLockedPriceBadge';
import { MobileStickyActionBar } from '../Layout/MobileShellContext';
import { formatCurrency } from '../../lib/formatCurrency';
import { translateMaterialName, useI18n } from '../../i18n';
import {
  buildDxfMaterialFieldsFromStock,
  resolveSelectionAfterGradeChange,
  resolveSelectionAfterGroupChange,
  stockToMaterialOptions,
} from '../../utils/materialSelectionMode';

interface MobilePartLibraryViewProps {
  isMobile: boolean;
  isTablet: boolean;
  guestRestricted: boolean;
  validFiles: DxfFile[];
  selectedRows: DxfFile[];
  materials: MaterialStock[];
  duplicateMap: Map<string, DuplicateMatch[]>;
  isCalculating: boolean;
  hasCalculatedCosts: boolean;
  calculationSuccess: boolean;
  calculationError: string | null;
  bulkAppliedMsg: string | null;
  onClearBulkMsg: () => void;
  onClearError: () => void;
  onFileUpdate: (fileId: string, updates: Partial<DxfFile>) => void;
  onBendStrokesCommit?: (file: DxfFile, nextStrokes: number) => void;
  onPreviewFile: (file: DxfFile) => void;
  onRunNestingAndCalculateCost: () => void;
  onBulkApplyExplicit: (group: string, grade: string, thickness: number) => void;
  onOpenEditCost?: () => void;
  onOpenMiniCad?: (file: DxfFile) => void;
  dxfZipVariant?: DxfExportVariant;
  onDxfZipVariantChange?: (variant: DxfExportVariant) => void;
  isExportingZip?: boolean;
  onExportDxfZip?: () => void;
  exportingSingleFileId?: string | null;
  onExportSingleDxf?: (file: DxfFile, partIndex: number) => void;
}

function MobileQuantityInput({
  value,
  ariaLabel,
  testId,
  onCommit,
}: {
  value: number;
  ariaLabel: string;
  testId: string;
  onCommit: (next: number) => void;
}) {
  const [draft, setDraft] = useState(String(value || 1));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value || 1));
    }
  }, [value, focused]);

  const commitFinal = () => {
    const parsed = parseInt(draft, 10);
    const safe = Number.isFinite(parsed) && parsed >= 1 ? Math.min(99999, parsed) : 1;
    setDraft(String(safe));
    if (safe !== value) {
      onCommit(safe);
    }
  };

  return (
    <TextField
      size="small"
      variant="standard"
      value={draft}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        commitFinal();
      }}
      onChange={(e) => {
        const raw = e.target.value.replace(/[^0-9]/g, '');
        setDraft(raw);
        if (raw) {
          const parsed = Math.max(1, Math.min(99999, parseInt(raw, 10)));
          if (Number.isFinite(parsed)) {
            onCommit(parsed);
          }
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitFinal();
          (e.target as HTMLInputElement).blur();
        }
      }}
      InputProps={{ disableUnderline: true }}
      inputProps={{
        inputMode: 'numeric',
        pattern: '[0-9]*',
        'aria-label': ariaLabel,
        'data-testid': testId,
        style: {
          textAlign: 'center',
          width: 44,
          fontWeight: 700,
          padding: '6px 2px',
        },
      }}
    />
  );
}

export default function MobilePartLibraryView({
  isMobile,
  isTablet,
  guestRestricted,
  validFiles,
  selectedRows,
  materials,
  duplicateMap,
  isCalculating,
  hasCalculatedCosts,
  calculationSuccess,
  calculationError,
  bulkAppliedMsg,
  onClearBulkMsg,
  onClearError,
  onFileUpdate,
  onBendStrokesCommit,
  onPreviewFile,
  onRunNestingAndCalculateCost,
  onBulkApplyExplicit,
  onOpenEditCost,
  onOpenMiniCad,
  dxfZipVariant = 'cypcut_annotated',
  onDxfZipVariantChange,
  isExportingZip = false,
  onExportDxfZip,
  exportingSingleFileId = null,
  onExportSingleDxf,
}: MobilePartLibraryViewProps) {
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const navigate = useNavigate();

  const materialOptions = useMemo(() => stockToMaterialOptions(materials), [materials]);
  const allGroups = useMemo(
    () => Array.from(new Set(materialOptions.map((m) => m.group))),
    [materialOptions],
  );

  // Material/Thickness Bottom Sheet state
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetMode, setSheetMode] = useState<'single' | 'bulk'>('single');
  const [sheetTargetFileId, setSheetTargetFileId] = useState<string | null>(null);
  const [draftGroup, setDraftGroup] = useState<string>('');
  const [draftGrade, setDraftGrade] = useState<string>('');
  const [draftThickness, setDraftThickness] = useState<number | null>(null);
  const [draftBendStrokes, setDraftBendStrokes] = useState<number>(0);

  const availableGrades = useMemo(() => {
    if (!draftGroup) return [];
    return Array.from(
      new Set(materialOptions.filter((m) => m.group === draftGroup).map((m) => m.grade)),
    );
  }, [materialOptions, draftGroup]);

  const availableThicknesses = useMemo(() => {
    if (!draftGroup || !draftGrade) return [];
    return Array.from(
      new Set(
        materialOptions
          .filter((m) => m.group === draftGroup && m.grade === draftGrade)
          .map((m) => m.thickness),
      ),
    ).sort((a, b) => a - b);
  }, [materialOptions, draftGroup, draftGrade]);

  const openMaterialSheetForFile = (file: DxfFile) => {
    const fallback = materialOptions[0];
    const curStrokes =
      file.sheetMetalMeta?.manualBendStrokesOverride !== undefined
        ? file.sheetMetalMeta.manualBendStrokesOverride
        : file.sheetMetalMeta?.effectiveBendStrokes || 0;
    setSheetMode('single');
    setSheetTargetFileId(file.id);
    setDraftGroup(file.materialGroup || fallback?.group || '');
    setDraftGrade(file.materialGrade || fallback?.grade || '');
    setDraftThickness(file.materialThickness || fallback?.thickness || null);
    setDraftBendStrokes(curStrokes);
    setSheetOpen(true);
  };

  const openMaterialSheetForBulk = () => {
    const first = selectedRows[0] || validFiles[0];
    const fallback = materialOptions[0];
    setSheetMode('bulk');
    setSheetTargetFileId(null);
    setDraftGroup(first?.materialGroup || fallback?.group || '');
    setDraftGrade(first?.materialGrade || fallback?.grade || '');
    setDraftThickness(first?.materialThickness || fallback?.thickness || null);
    setSheetOpen(true);
  };

  const handleSelectGroup = (group: string) => {
    const next = resolveSelectionAfterGroupChange(materialOptions, group);
    setDraftGroup(next?.group || group);
    setDraftGrade(next?.grade || '');
    setDraftThickness(next?.thickness ?? null);
  };

  const handleSelectGrade = (grade: string) => {
    if (!draftGroup) return;
    const next = resolveSelectionAfterGradeChange(materialOptions, draftGroup, grade);
    setDraftGroup(next.group);
    setDraftGrade(next.grade);
    setDraftThickness(next.thickness ?? null);
  };

  const handleApplyMaterialSheet = (applyToAllSelected: boolean) => {
    if (!draftGroup || !draftGrade || !draftThickness) return;
    if (sheetMode === 'bulk' || applyToAllSelected) {
      onBulkApplyExplicit(draftGroup, draftGrade, draftThickness);
      setSheetOpen(false);
      return;
    }

    if (sheetTargetFileId) {
      const spec =
        materials.find(
          (m) =>
            m.name === draftGroup &&
            m.grade === draftGrade &&
            m.thickness === draftThickness,
        ) || null;
      if (spec) {
        onFileUpdate(sheetTargetFileId, buildDxfMaterialFieldsFromStock(spec));
      } else {
        onFileUpdate(sheetTargetFileId, {
          materialGroup: draftGroup,
          materialGrade: draftGrade,
          materialThickness: draftThickness,
        });
      }
      const latestTarget = validFiles.find((f) => f.id === sheetTargetFileId);
      if (latestTarget && onBendStrokesCommit) {
        const prevStrokes =
          latestTarget.sheetMetalMeta?.manualBendStrokesOverride !== undefined
            ? latestTarget.sheetMetalMeta.manualBendStrokesOverride
            : latestTarget.sheetMetalMeta?.effectiveBendStrokes || 0;
        if (draftBendStrokes !== prevStrokes) {
          onBendStrokesCommit(latestTarget, draftBendStrokes);
        }
      }
    }
    setSheetOpen(false);
  };

  const allSelected = validFiles.length > 0 && selectedRows.length === validFiles.length;
  const someSelected = selectedRows.length > 0 && selectedRows.length < validFiles.length;
  const totalQuantity = validFiles.reduce((sum, f) => sum + (f.quantity || 0), 0);
  const grandTotalFab = validFiles.reduce((sum, f) => sum + (f.totalFabricationCost || 0), 0);

  const handleToggleAll = (checked: boolean) => {
    validFiles.forEach((f) => {
      if ((f.selected !== false) !== checked) {
        onFileUpdate(f.id, { selected: checked });
      }
    });
  };

  const targetFile = sheetTargetFileId
    ? validFiles.find((f) => f.id === sheetTargetFileId) || null
    : null;

  return (
    <Box
      data-testid={isMobile ? 'partlibrary-mobile-view' : 'partlibrary-tablet-view'}
      sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, pb: isMobile ? 1 : 2 }}
    >
      {/* Top Selection + Bulk Material Bar */}
      <Paper
        variant="outlined"
        sx={{
          p: 1.25,
          borderRadius: 2.5,
          bgcolor: '#F8FAFC',
          borderColor: '#E2E8F0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 1,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <Checkbox
            size="small"
            checked={allSelected}
            indeterminate={someSelected}
            onChange={(e) => handleToggleAll(e.target.checked)}
            inputProps={{ 'aria-label': isVi ? 'Chọn tất cả chi tiết' : 'Select all parts' }}
          />
          <Typography variant="body2" sx={{ fontWeight: 700, color: '#0F172A' }}>
            {selectedRows.length}/{validFiles.length} {isVi ? 'chi tiết' : 'parts'}
          </Typography>
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
          <Button
            size="small"
            variant="outlined"
            color="primary"
            startIcon={<LayersOutlinedIcon fontSize="small" />}
            disabled={selectedRows.length === 0}
            onClick={openMaterialSheetForBulk}
            data-testid="partlibrary-mobile-bulk-material-btn"
            sx={{ minHeight: 38, borderRadius: 2, fontWeight: 700, textTransform: 'none' }}
          >
            {isVi
              ? `Áp vật liệu (${selectedRows.length})`
              : `Bulk Material (${selectedRows.length})`}
          </Button>

          {isTablet && (
            <>
              {onExportDxfZip && (
                <>
                  {onDxfZipVariantChange && (
                    <FormControl size="small" sx={{ minWidth: 162 }}>
                      <Select
                        value={dxfZipVariant}
                        data-testid="partlibrary-dxf-variant-select"
                        onChange={(e) =>
                          onDxfZipVariantChange(e.target.value as DxfExportVariant)
                        }
                        sx={{ height: 38, borderRadius: 2, fontSize: '0.78rem', fontWeight: 600 }}
                      >
                        <MenuItem value="cypcut_annotated">
                          {isVi ? 'DXF chuẩn CypCut' : 'CypCut 6-Layer'}
                        </MenuItem>
                        <MenuItem value="clean_cut_only">
                          {isVi ? 'DXF sạch (Layer 0)' : 'Clean Cut (Layer 0)'}
                        </MenuItem>
                      </Select>
                    </FormControl>
                  )}
                  <Button
                    size="small"
                    variant="outlined"
                    color={guestRestricted ? 'warning' : 'secondary'}
                    startIcon={
                      isExportingZip ? (
                        <CircularProgress size={16} color="inherit" />
                      ) : guestRestricted ? (
                        <LockOutlinedIcon fontSize="small" />
                      ) : (
                        <FolderZipOutlinedIcon fontSize="small" />
                      )
                    }
                    disabled={selectedRows.length === 0 || isExportingZip}
                    onClick={onExportDxfZip}
                    data-testid="partlibrary-export-zip-btn"
                    sx={{ minHeight: 38, borderRadius: 2, fontWeight: 700, textTransform: 'none' }}
                  >
                    {isVi
                      ? `Xuất ZIP DXF (${selectedRows.length})`
                      : `Export DXF ZIP (${selectedRows.length})`}
                  </Button>
                </>
              )}
              {onOpenEditCost && (
                <Button
                  size="small"
                  variant="outlined"
                  color={guestRestricted ? 'warning' : 'info'}
                  startIcon={guestRestricted ? <LockOutlinedIcon fontSize="small" /> : <MonetizationOnIcon fontSize="small" />}
                  disabled={!hasCalculatedCosts}
                  onClick={onOpenEditCost}
                  data-testid="partlibrary-edit-cost-btn"
                  sx={{ minHeight: 38, borderRadius: 2, fontWeight: 700 }}
                >
                  {t.partLibrary.editCost}
                </Button>
              )}
              <Button
                size="small"
                variant="contained"
                color="primary"
                startIcon={
                  isCalculating ? <CircularProgress size={16} color="inherit" /> : <CalculateIcon />
                }
                disabled={isCalculating || validFiles.length === 0}
                onClick={onRunNestingAndCalculateCost}
                data-testid="partlibrary-tablet-calc-btn"
                sx={{ minHeight: 38, borderRadius: 2, fontWeight: 700 }}
              >
                {isCalculating ? t.upload.processingStatus : t.partLibrary.runNesting}
              </Button>
              {hasCalculatedCosts && (
                <Button
                  size="small"
                  variant="contained"
                  color="success"
                  endIcon={<ArrowForwardIcon />}
                  onClick={() => navigate('/nesting')}
                  sx={{ minHeight: 38, borderRadius: 2, fontWeight: 700 }}
                >
                  {t.partLibrary.viewNesting}
                </Button>
              )}
            </>
          )}
        </Box>
      </Paper>

      {bulkAppliedMsg && (
        <Alert severity="success" onClose={onClearBulkMsg} sx={{ py: 0.5 }}>
          {bulkAppliedMsg}
        </Alert>
      )}

      {calculationSuccess && (
        <Alert
          severity="success"
          sx={{ py: 0.5 }}
          action={
            <Button
              color="inherit"
              size="small"
              endIcon={<ArrowForwardIcon />}
              onClick={() => navigate('/nesting')}
            >
              {isVi ? 'Xem sơ đồ' : 'Nesting'}
            </Button>
          }
        >
          {t.partLibrary.nestingSuccess}
        </Alert>
      )}

      {calculationError && (
        <Alert severity="error" onClose={onClearError} sx={{ py: 0.5 }}>
          {t.common.error}: {calculationError}
        </Alert>
      )}

      {/* Part Cards */}
      {validFiles.length === 0 ? (
        <Paper
          variant="outlined"
          sx={{ p: 3, textAlign: 'center', borderRadius: 2.5, borderStyle: 'dashed' }}
        >
          <Typography variant="body1" color="text.secondary" sx={{ mb: 1.5 }}>
            {t.partLibrary.noFiles}
          </Typography>
          <Button
            variant="contained"
            onClick={() => navigate('/upload')}
            sx={{ minHeight: 42, borderRadius: 2 }}
          >
            {isVi ? 'Quay lại tải file DXF' : 'Back to Upload'}
          </Button>
        </Paper>
      ) : (
        <Box
          data-testid="partlibrary-mobile-cards"
          sx={{
            display: 'grid',
            gridTemplateColumns: isTablet ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)',
            gap: 1.25,
          }}
        >
          {validFiles.map((file, idx) => {
            const isSelected = file.selected !== false;
            const dims = file.metadata?.dimensions;
            const hasPartPolygon = Boolean(file.partPolygon?.exterior?.length);
            const matchedMaterial = materials.find(
              (m) =>
                m.id === file.material?.id ||
                (m.name === file.materialGroup &&
                  m.grade === file.materialGrade &&
                  m.thickness === file.materialThickness),
            );
            const matLabel = file.materialGroup
              ? `${translateMaterialName(file.materialGroup, language)}${file.materialGrade ? ` ${file.materialGrade}` : ''}${file.materialThickness ? ` · ${file.materialThickness}mm` : ''}`
              : isVi
                ? 'Chọn vật liệu & độ dày'
                : 'Select Material';
            const dupMatches = duplicateMap.get(file.id) || duplicateMap.get(file.name) || [];
            const effectiveBendStrokes =
              file.sheetMetalMeta?.manualBendStrokesOverride !== undefined
                ? file.sheetMetalMeta.manualBendStrokesOverride
                : file.sheetMetalMeta?.effectiveBendStrokes || 0;

            return (
              <Paper
                key={file.id}
                variant="outlined"
                data-testid={`partlibrary-mobile-card-${idx}`}
                sx={{
                  p: 1.25,
                  borderRadius: 2.5,
                  borderColor: isSelected ? '#93C5FD' : '#E2E8F0',
                  bgcolor: isSelected ? '#FFFFFF' : '#F8FAFC',
                  opacity: isSelected ? 1 : 0.72,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 1,
                }}
              >
                {/* Row 1: Checkbox + Thumbnail + Name + Dimensions + Weight/Time Chips */}
                <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
                  <Checkbox
                    size="small"
                    checked={isSelected}
                    onChange={(e) => onFileUpdate(file.id, { selected: e.target.checked })}
                    sx={{ p: 0.5, mt: -0.25 }}
                  />
                  <Box
                    onClick={() => onPreviewFile(file)}
                    data-testid={`partlibrary-mobile-thumb-${idx}`}
                    sx={{
                      width: 60,
                      height: 60,
                      borderRadius: 1.5,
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
                    {hasPartPolygon && file.partPolygon ? (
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

                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography
                      variant="subtitle2"
                      sx={{ fontWeight: 700, color: '#0F172A', lineHeight: 1.25 }}
                      noWrap
                    >
                      {file.name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                      {dims
                        ? `${Math.round(dims.width * 10) / 10} × ${Math.round(dims.height * 10) / 10} mm`
                        : isVi
                          ? 'Đang đo...'
                          : 'Measuring...'}
                    </Typography>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.5 }}>
                      {matchedMaterial && file.metadata?.area ? (
                        <PartWeightChip
                          areaMm2={file.metadata.area}
                          thicknessMm={matchedMaterial.thickness}
                          densityKgM3={matchedMaterial.density}
                          quantity={file.quantity || 1}
                        />
                      ) : !matchedMaterial ? (
                        <Typography
                          variant="caption"
                          sx={{ color: '#94a3b8', fontStyle: 'italic', fontSize: '0.72rem' }}
                        >
                          {isVi ? 'Chưa có VL' : 'No mat.'}
                        </Typography>
                      ) : null}
                      {matchedMaterial && file.metadata?.cutLength ? (
                        <CuttingTimeChip
                          cuttingLengthMm={file.metadata.cutLength}
                          cuttingSpeedMMin={matchedMaterial.cutting_speed}
                          pierceCount={file.metadata.pierceCount || 1}
                          pierceTimeSec={matchedMaterial.pierce_time}
                          quantity={file.quantity || 1}
                        />
                      ) : null}
                      {effectiveBendStrokes > 0 && (
                        <Chip
                          size="small"
                          color="secondary"
                          variant="outlined"
                          data-testid={`partlibrary-mobile-bend-badge-${idx}`}
                          label={
                            isVi
                              ? `Chấn: ${effectiveBendStrokes}`
                              : `Bends: ${effectiveBendStrokes}`
                          }
                          onClick={() => openMaterialSheetForFile(file)}
                          sx={{ height: 22, fontSize: '0.72rem', fontWeight: 700 }}
                        />
                      )}
                      {file.sheetMetalMeta?.chirality === 'left' && (
                        <Chip
                          size="small"
                          color="error"
                          label={isVi ? 'Vế Trái (L)' : 'Left (L)'}
                          sx={{ height: 22, fontSize: '0.7rem', fontWeight: 700 }}
                        />
                      )}
                      {file.sheetMetalMeta?.chirality === 'right' && (
                        <Chip
                          size="small"
                          color="secondary"
                          label={isVi ? 'Vế Phải (R)' : 'Right (R)'}
                          sx={{ height: 22, fontSize: '0.7rem', fontWeight: 700 }}
                        />
                      )}
                    </Box>
                  </Box>

                  {isTablet && (onExportSingleDxf || onOpenMiniCad) && (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25, flexShrink: 0 }}>
                      {onExportSingleDxf && (
                        <Tooltip
                          title={
                            guestRestricted
                              ? isVi
                                ? 'Đăng ký 30 ngày qua SĐT Zalo để tải file .DXF lẻ'
                                : 'Register free 30-day trial to download single .DXF'
                              : isVi
                                ? `Tải file .DXF lẻ (${dxfZipVariant === 'clean_cut_only' ? 'Layer 0' : 'CypCut'})`
                                : 'Download single .DXF'
                          }
                        >
                          <span>
                            <IconButton
                              size="small"
                              color={guestRestricted ? 'warning' : 'secondary'}
                              aria-label={isVi ? 'Tải file .DXF chi tiết' : 'Download part .DXF'}
                              data-testid={`partlibrary-tablet-export-dxf-btn-${idx}`}
                              data-part-export-dxf="true"
                              disabled={
                                exportingSingleFileId === file.id ||
                                isExportingZip ||
                                file.status === 'error' ||
                                Boolean(file.hasOpenContours)
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                onExportSingleDxf(file, idx);
                              }}
                              sx={{ minWidth: 34, minHeight: 34 }}
                            >
                              {exportingSingleFileId === file.id ? (
                                <CircularProgress size={15} color="inherit" />
                              ) : guestRestricted ? (
                                <LockOutlinedIcon fontSize="small" />
                              ) : (
                                <DownloadIcon fontSize="small" />
                              )}
                            </IconButton>
                          </span>
                        </Tooltip>
                      )}
                      {onOpenMiniCad && (
                        <Tooltip title={isVi ? 'Chỉnh sửa trong Mini CAD' : 'Edit in Mini CAD'}>
                          <IconButton
                            size="small"
                            color="primary"
                            aria-label={isVi ? 'Chỉnh sửa trong Mini CAD' : 'Edit in Mini CAD'}
                            data-testid={`partlibrary-tablet-minicad-btn-${idx}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenMiniCad(file);
                            }}
                            sx={{ minWidth: 34, minHeight: 34 }}
                          >
                            <EditIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                    </Box>
                  )}
                </Box>

                {dupMatches.length > 0 && !guestRestricted && (
                  <DuplicatePartAlert matches={dupMatches} />
                )}

                {/* Row 2: 1-tap Material Picker + Touch Quantity Stepper */}
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 1,
                    flexWrap: 'wrap',
                  }}
                >
                  <Button
                    variant="outlined"
                    size="small"
                    endIcon={<KeyboardArrowDownIcon />}
                    onClick={() => openMaterialSheetForFile(file)}
                    data-testid={`partlibrary-mobile-mat-btn-${idx}`}
                    sx={{
                      flex: '1 1 150px',
                      minWidth: 0,
                      minHeight: 40,
                      justifyContent: 'space-between',
                      borderRadius: 2,
                      textTransform: 'none',
                      fontWeight: 600,
                      color: '#0F172A',
                      borderColor: file.materialGroup ? '#CBD5E1' : '#F59E0B',
                      bgcolor: '#F8FAFC',
                      px: 1.25,
                    }}
                  >
                    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {matLabel}
                    </Box>
                  </Button>

                  <Box
                    sx={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      border: '1px solid #CBD5E1',
                      borderRadius: 2,
                      bgcolor: '#FFFFFF',
                      overflow: 'hidden',
                      flexShrink: 0,
                    }}
                  >
                    <IconButton
                      size="small"
                      aria-label={isVi ? 'Giảm số lượng' : 'Decrease quantity'}
                      data-testid={`partlibrary-mobile-qty-dec-${idx}`}
                      disabled={(file.quantity || 1) <= 1}
                      onClick={() =>
                        onFileUpdate(file.id, { quantity: Math.max(1, (file.quantity || 1) - 1) })
                      }
                      sx={{ minWidth: 38, minHeight: 38, borderRadius: 0 }}
                    >
                      <RemoveIcon fontSize="small" />
                    </IconButton>
                    <MobileQuantityInput
                      value={file.quantity || 1}
                      ariaLabel={isVi ? 'Số lượng' : 'Quantity'}
                      testId={`partlibrary-mobile-qty-input-${idx}`}
                      onCommit={(next) => onFileUpdate(file.id, { quantity: next })}
                    />
                    <IconButton
                      size="small"
                      aria-label={isVi ? 'Tăng số lượng' : 'Increase quantity'}
                      data-testid={`partlibrary-mobile-qty-inc-${idx}`}
                      onClick={() =>
                        onFileUpdate(file.id, {
                          quantity: Math.min(99999, (file.quantity || 1) + 1),
                        })
                      }
                      sx={{ minWidth: 38, minHeight: 38, borderRadius: 0 }}
                    >
                      <AddIcon fontSize="small" />
                    </IconButton>
                  </Box>
                </Box>

                {/* Row 3: Cost Row (STRICT Anti-DOM-Leak in Guest Mode) */}
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    pt: 0.75,
                    borderTop: '1px dashed #E2E8F0',
                    gap: 1,
                  }}
                >
                  <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
                    {isVi ? 'Phí gia công:' : 'Fabrication:'}
                  </Typography>
                  {guestRestricted ? (
                    <GuestLockedPriceBadge compact testId="partlibrary-masked-total-cost" />
                  ) : (
                    <Box sx={{ textAlign: 'right' }}>
                      <Typography variant="body2" sx={{ fontWeight: 800, color: '#1D4ED8' }}>
                        {file.totalFabricationCost
                          ? formatCurrency(file.totalFabricationCost)
                          : isVi
                            ? 'Chưa tính'
                            : 'Not calculated'}
                      </Typography>
                      {file.unitFabricationCost ? (
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          {formatCurrency(file.unitFabricationCost)} / {isVi ? 'cái' : 'pc'}
                        </Typography>
                      ) : null}
                    </Box>
                  )}
                </Box>
              </Paper>
            );
          })}
        </Box>
      )}

      {/* Tablet Summary Strip */}
      {isTablet && (
        <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
            <Typography variant="body2">
              <strong>{t.partLibrary.totalParts}:</strong> {validFiles.length} •{' '}
              <strong>{t.partLibrary.totalQuantity}:</strong> {totalQuantity}
            </Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                {t.partLibrary.totalFabrication}:
              </Typography>
              {guestRestricted ? (
                <GuestLockedPriceBadge compact testId="partlibrary-masked-grand-fab" />
              ) : (
                <Typography variant="subtitle1" color="primary" sx={{ fontWeight: 800 }}>
                  {formatCurrency(grandTotalFab)}
                </Typography>
              )}
            </Box>
          </Box>
        </Paper>
      )}

      {/* Mobile Sticky Thumb Action Bar */}
      {isMobile && (
        <MobileStickyActionBar>
          <Stack spacing={0.75}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
                {validFiles.length} {isVi ? 'loại' : 'parts'} · {totalQuantity} {isVi ? 'cái' : 'pcs'}
              </Typography>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                <Typography variant="caption" color="text.secondary">
                  {isVi ? 'Tổng GC:' : 'Fab:'}
                </Typography>
                {guestRestricted ? (
                  <GuestLockedPriceBadge compact testId="partlibrary-masked-grand-fab" />
                ) : (
                  <Typography variant="body2" sx={{ fontWeight: 800, color: '#1D4ED8' }}>
                    {formatCurrency(grandTotalFab)}
                  </Typography>
                )}
              </Box>
            </Box>

            <Box sx={{ display: 'flex', gap: 0.75, alignItems: 'center' }}>
              <Button
                variant="outlined"
                color="inherit"
                onClick={() => navigate('/upload')}
                sx={{ minHeight: 44, minWidth: 44, px: 1.25, borderRadius: 2, flexShrink: 0 }}
                aria-label={t.common.back}
              >
                <ArrowBackIcon fontSize="small" />
              </Button>

              <Button
                variant={hasCalculatedCosts ? 'outlined' : 'contained'}
                color="primary"
                startIcon={
                  isCalculating ? <CircularProgress size={16} color="inherit" /> : <CalculateIcon />
                }
                disabled={isCalculating || validFiles.length === 0}
                onClick={onRunNestingAndCalculateCost}
                data-testid="partlibrary-mobile-calc-btn"
                sx={{
                  flex: 1,
                  minHeight: 44,
                  fontWeight: 800,
                  borderRadius: 2,
                  fontSize: '0.84rem',
                  whiteSpace: 'nowrap',
                }}
              >
                {isCalculating
                  ? isVi
                    ? 'Đang xếp phôi...'
                    : 'Nesting...'
                  : hasCalculatedCosts
                    ? isVi
                      ? 'Tính lại'
                      : 'Recalc'
                    : isVi
                      ? 'Tính & Xếp phôi'
                      : 'Calculate & Nest'}
              </Button>

              {hasCalculatedCosts && (
                <Button
                  variant="contained"
                  color="success"
                  endIcon={<ArrowForwardIcon />}
                  onClick={() => navigate('/nesting')}
                  data-testid="partlibrary-mobile-next-nesting-btn"
                  sx={{
                    flex: 1.15,
                    minHeight: 44,
                    fontWeight: 800,
                    borderRadius: 2,
                    fontSize: '0.86rem',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {isVi ? 'Sơ đồ cắt' : 'Nesting'}
                </Button>
              )}
            </Box>
          </Stack>
        </MobileStickyActionBar>
      )}

      {/* Material & Thickness Bottom Sheet */}
      <Drawer
        anchor="bottom"
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        PaperProps={{
          'data-testid': 'partlibrary-material-sheet',
          sx: {
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
            maxHeight: '85dvh',
            display: 'flex',
            flexDirection: 'column',
            pb: 'env(safe-area-inset-bottom, 0px)',
          },
        }}
      >
        <Box
          sx={{
            px: 2,
            py: 1.5,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '1px solid #E2E8F0',
          }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
              {sheetMode === 'bulk'
                ? isVi
                  ? `Áp vật liệu cho ${selectedRows.length} chi tiết`
                  : `Apply material to ${selectedRows.length} parts`
                : isVi
                  ? 'Chọn vật liệu & độ dày'
                  : 'Select Material & Thickness'}
            </Typography>
            {sheetMode === 'single' && targetFile && (
              <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                {targetFile.name}
              </Typography>
            )}
          </Box>
          <IconButton size="small" onClick={() => setSheetOpen(false)} aria-label="Close">
            <CloseIcon />
          </IconButton>
        </Box>

        <Box sx={{ p: 2, overflowY: 'auto', flex: 1 }}>
          {/* Group chips */}
          <Typography variant="caption" sx={{ fontWeight: 700, color: '#475569', display: 'block', mb: 1 }}>
            1. {t.partLibrary.group}
          </Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 2 }}>
            {allGroups.map((group) => (
              <Chip
                key={group}
                label={translateMaterialName(group, language)}
                color={draftGroup === group ? 'primary' : 'default'}
                variant={draftGroup === group ? 'filled' : 'outlined'}
                onClick={() => handleSelectGroup(group)}
                sx={{ minHeight: 38, fontWeight: 600 }}
              />
            ))}
          </Box>

          {/* Grade chips */}
          <Typography variant="caption" sx={{ fontWeight: 700, color: '#475569', display: 'block', mb: 1 }}>
            2. {t.partLibrary.grade}
          </Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 2 }}>
            {availableGrades.map((grade) => (
              <Chip
                key={grade}
                label={grade}
                color={draftGrade === grade ? 'primary' : 'default'}
                variant={draftGrade === grade ? 'filled' : 'outlined'}
                onClick={() => handleSelectGrade(grade)}
                sx={{ minHeight: 38, fontWeight: 600 }}
              />
            ))}
          </Box>

          {/* Thickness chips */}
          <Typography variant="caption" sx={{ fontWeight: 700, color: '#475569', display: 'block', mb: 1 }}>
            3. {t.partLibrary.thickness}
          </Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {availableThicknesses.map((th) => (
              <Chip
                key={th}
                label={`${th} mm`}
                color={draftThickness === th ? 'primary' : 'default'}
                variant={draftThickness === th ? 'filled' : 'outlined'}
                onClick={() => setDraftThickness(th)}
                sx={{ minHeight: 40, minWidth: 66, fontWeight: 700 }}
              />
            ))}
          </Box>

          {/* Bend strokes quick stepper for single-part sheet */}
          {sheetMode === 'single' && onBendStrokesCommit && (
            <Box sx={{ mt: 2 }}>
              <Typography
                variant="caption"
                sx={{ fontWeight: 700, color: '#475569', display: 'block', mb: 1 }}
              >
                4. {isVi ? 'Số nhát chấn (Bends)' : 'Bend Strokes'}
              </Typography>
              <Box sx={{ display: 'inline-flex', alignItems: 'center', border: '1px solid #CBD5E1', borderRadius: 2 }}>
                <IconButton
                  size="small"
                  disabled={draftBendStrokes <= 0}
                  onClick={() => setDraftBendStrokes((v) => Math.max(0, v - 1))}
                  sx={{ minWidth: 40, minHeight: 40 }}
                >
                  <RemoveIcon fontSize="small" />
                </IconButton>
                <Typography sx={{ minWidth: 44, textAlign: 'center', fontWeight: 800 }}>
                  {draftBendStrokes}
                </Typography>
                <IconButton
                  size="small"
                  onClick={() => setDraftBendStrokes((v) => Math.min(999, v + 1))}
                  sx={{ minWidth: 40, minHeight: 40 }}
                >
                  <AddIcon fontSize="small" />
                </IconButton>
              </Box>
            </Box>
          )}
        </Box>

        <Divider />
        <Box sx={{ p: 1.5, display: 'flex', flexDirection: 'column', gap: 1, bgcolor: '#FFFFFF' }}>
          <Button
            fullWidth
            variant="contained"
            startIcon={<DoneAllIcon />}
            disabled={!draftGroup || !draftGrade || !draftThickness}
            onClick={() => handleApplyMaterialSheet(sheetMode === 'bulk')}
            data-testid="partlibrary-material-sheet-apply-btn"
            sx={{ minHeight: 44, fontWeight: 800, borderRadius: 2 }}
          >
            {sheetMode === 'bulk'
              ? isVi
                ? `Áp dụng cho ${selectedRows.length} chi tiết`
                : `Apply to ${selectedRows.length} parts`
              : isVi
                ? 'Áp dụng cho chi tiết này'
                : 'Apply to this part'}
          </Button>
          {sheetMode === 'single' && selectedRows.length > 1 && (
            <Button
              fullWidth
              variant="outlined"
              disabled={!draftGroup || !draftGrade || !draftThickness}
              onClick={() => handleApplyMaterialSheet(true)}
              data-testid="partlibrary-material-sheet-apply-all-btn"
              sx={{ minHeight: 40, fontWeight: 700, borderRadius: 2 }}
            >
              {isVi
                ? `Áp dụng cho tất cả ${selectedRows.length} chi tiết đang chọn`
                : `Apply to all ${selectedRows.length} selected parts`}
            </Button>
          )}
        </Box>
      </Drawer>
    </Box>
  );
}
