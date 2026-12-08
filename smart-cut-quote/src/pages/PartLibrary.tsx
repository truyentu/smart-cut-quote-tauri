/**
 * Part Library Page
 * Source of truth for all part configurations
 * Replaces old PartConfig and Summary pages with a unified DataGrid interface
 */

import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  Box,
  Paper,
  Typography,
  Select,
  MenuItem,
  TextField,
  FormControl,
  InputLabel,
  SelectChangeEvent,
  Button,
  CircularProgress,
  Alert,
  Chip,
  Autocomplete,
  Checkbox,
  IconButton,
  Tooltip,
} from '@mui/material';
import { DataGrid, GridColDef, GridRenderCellParams, useGridApiRef } from '@mui/x-data-grid';
import { useLocation, useNavigate } from 'react-router-dom';
import NewPartButton from '../components/mini-cad/NewPartButton';
import PhotoToCadButton from '../features/photo-to-cad/components/PhotoToCadButton';
import EditInCadButton, { queueAndNavigateToMiniCad } from '../components/mini-cad/EditInCadButton';
import CalculateIcon from '@mui/icons-material/Calculate';
import CheckBoxOutlineBlankIcon from '@mui/icons-material/CheckBoxOutlineBlank';
import CheckBoxIcon from '@mui/icons-material/CheckBox';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import DownloadIcon from '@mui/icons-material/Download';
import FolderZipOutlinedIcon from '@mui/icons-material/FolderZipOutlined';
import MonetizationOnIcon from '@mui/icons-material/MonetizationOn';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import GuestLockedPriceBadge from '../components/SaaS/GuestLockedPriceBadge';
import SmartHintTooltip from '../components/Common/SmartHintTooltip';
import {
  isWebGuestRestricted,
  openWebAuthModal,
  useWebGuestMode,
} from '../services/webGuestMode';
import {
  exportPartLibraryDxfZipWithGuard,
  exportPartLibrarySingleDxfWithGuard,
} from '../services/cypcutDxfZipExportService';
import { useQuoteStore } from '../stores/quoteStore';
import { DxfExportVariant, DxfFile, EditCostState, SheetMetalPartMeta } from '../types/quote';
import DxfThumbnail from '../components/Viewer/DxfThumbnail';
import PartThumbnail from '../components/Viewer/PartThumbnail';
import PreviewDialog from '../components/Dialogs/PreviewDialog';
import { runNestingWorkflowWithBatching } from '../services/nestingService';
import {
  getAllMaterials,
  getAllMachines,
  getAllOperations,
  getAppSettings,
  getNestingSettings,
  AppSettings,
  MaterialStock,
  Machine as DbMachine,
  Operation,
} from '../services/database';
import {
  calculateMaterialCost,
  calculateCuttingCost,
  calculatePiercingCostWithThreshold,
  calculateSmallHoleSurcharge,
  combinePiercingAndSmallHoleFees,
  filterDuplicateBendingOperations,
  calculateOperationsCost,
  resolveCutPricePerMeter,
  getSettings,
} from '../services/pricingServiceV2';
import {
  calculatePartBendingCost,
  estimatePartWeightKg,
} from '../services/bendingPricingService';
import { getVolumeDiscountTiers } from '../services/database/settingsRepository';
import { applyVolumeDiscount, type DiscountTier } from '../services/calculationHelpers';
import { generateDxfThumbnail } from '../services/thumbnailService';
import { formatCurrency } from '../lib/formatCurrency';
import EditCostPanel from '../components/EditCost/EditCostPanel';
import { translateMaterialName, useI18n } from '../i18n';
import PartWeightChip from '../components/PartLibrary/PartWeightChip';
import CuttingTimeChip from '../components/PartLibrary/CuttingTimeChip';
import DuplicatePartAlert from '../components/PartLibrary/DuplicatePartAlert';
import MobilePartLibraryView from '../components/PartLibrary/MobilePartLibraryView';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import {
  findDuplicatePartsBatch,
  type DuplicateMatch,
} from '../services/duplicateDetectionService';
import { finalizeNumericDraft, parseNumericDraft } from '../utils/numericInputDraft';
import {
  DEFAULT_MATERIAL_SELECTION_PREFS,
  buildDxfMaterialFieldsFromStock,
  computePartLibraryRowHeight,
  extractMaterialSelectionPrefs,
  resolveMaterialSelectionView,
  resolveSelectionAfterGradeChange,
  resolveSelectionAfterGroupChange,
  stockToMaterialOptions,
  type MaterialSelectionPrefs,
} from '../utils/materialSelectionMode';

const icon = <CheckBoxOutlineBlankIcon fontSize="small" />;
const checkedIcon = <CheckBoxIcon fontSize="small" />;

function QuantityCellInput({
  value,
  onCommit,
}: {
  value: number;
  onCommit: (nextQty: number) => void;
}) {
  const [draft, setDraft] = useState<string>(String(value || 1));

  useEffect(() => {
    setDraft(String(value || 1));
  }, [value]);

  return (
    <TextField
      size="small"
      value={draft}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          const res = finalizeNumericDraft(draft, value || 1, { min: 1, max: 99999 });
          setDraft(res.draft);
          if (res.value !== value) onCommit(res.value);
          (e.target as HTMLInputElement).blur();
        }
      }}
      onChange={(e) => {
        const { draft: nextDraft, parsed } = parseNumericDraft(e.target.value, {
          min: 1,
          max: 99999,
        });
        setDraft(nextDraft);
        if (parsed !== null && parsed !== value) {
          onCommit(parsed);
        }
      }}
      onBlur={() => {
        const res = finalizeNumericDraft(draft, value || 1, { min: 1, max: 99999 });
        setDraft(res.draft);
        if (res.value !== value) {
          onCommit(res.value);
        }
      }}
      inputProps={{
        inputMode: 'numeric',
        pattern: '[0-9]*',
        style: { textAlign: 'center', padding: '6px 4px' },
      }}
      sx={{ width: 64 }}
    />
  );
}

function BendStrokesCellInput({
  fileId,
  value,
  isOverridden,
  onCommit,
}: {
  fileId: string;
  value: number;
  isOverridden: boolean;
  onCommit: (nextStrokes: number) => void;
}) {
  const safeVal = Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
  const [draft, setDraft] = useState<string>(String(safeVal));

  useEffect(() => {
    setDraft(String(safeVal));
  }, [safeVal]);

  return (
    <TextField
      size="small"
      value={draft}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          const res = finalizeNumericDraft(draft, safeVal, { min: 0, max: 999 });
          setDraft(res.draft);
          if (res.value !== safeVal) onCommit(res.value);
          (e.target as HTMLInputElement).blur();
        }
      }}
      onChange={(e) => {
        const { draft: nextDraft, parsed } = parseNumericDraft(e.target.value, {
          min: 0,
          max: 999,
        });
        setDraft(nextDraft);
        if (parsed !== null && parsed !== safeVal) {
          onCommit(parsed);
        }
      }}
      onBlur={() => {
        const res = finalizeNumericDraft(draft, safeVal, { min: 0, max: 999 });
        setDraft(res.draft);
        if (res.value !== safeVal) {
          onCommit(res.value);
        }
      }}
      inputProps={{
        inputMode: 'numeric',
        pattern: '[0-9]*',
        'data-testid': `partlibrary-bend-input-${fileId}`,
        style: {
          textAlign: 'center',
          padding: '6px 4px',
          fontWeight: safeVal > 0 ? 700 : 400,
          color: safeVal > 0 ? (isOverridden ? '#7c3aed' : '#0284c7') : undefined,
        },
      }}
      sx={{ width: 58 }}
    />
  );
}

function buildUpdatedSheetMetalMeta(
  file: DxfFile,
  manualStrokes: number
): SheetMetalPartMeta {
  const existing = file.sheetMetalMeta;
  if (existing) {
    return {
      ...existing,
      manualBendStrokesOverride: manualStrokes,
    };
  }
  return {
    sourceFormat: 'dxf_2d',
    classification: manualStrokes > 0 ? 'folded_sheet' : 'flat_sheet',
    detectedThicknessMm: file.materialThickness || 0,
    netAreaMm2: file.metadata?.area || 0,
    partWeightKg: 0,
    chirality: 'symmetric',
    autoRippedSeamCount: 0,
    autoRippedLengthMm: 0,
    countersinkCount: 0,
    formingFeatureCount: 0,
    bendGroups: [],
    effectiveBendStrokes: 0,
    manualBendStrokesOverride: manualStrokes,
    maxBendSpanMm: 0,
    maxRequiredTonnage: 0,
    lockMirrorInNesting: false,
    dfmWarnings: [],
  };
}

function computeFileFabricationPatch(params: {
  file: DxfFile;
  material: MaterialStock;
  machine: DbMachine | undefined;
  operations: Operation[];
  settings: AppSettings;
  volumeDiscountTiers: DiscountTier[];
}): Partial<DxfFile> {
  const { file, material, machine, operations, settings, volumeDiscountTiers } = params;

  // 1. Cutting cost
  const cutLength = file.metadata?.cutLength || 0;
  const cutPricePerMeter = resolveCutPricePerMeter(material, settings, machine);
  const cuttingCost = calculateCuttingCost(cutLength, cutPricePerMeter, file.quantity);

  // 2. Piercing cost with configurable free-pierce threshold
  const pierceCount = file.metadata?.pierceCount || 1;
  const effectivePierceCost =
    settings.default_pierce_cost !== undefined && settings.default_pierce_cost > 0
      ? settings.default_pierce_cost
      : material.pierce_cost;
  const piercingResult = calculatePiercingCostWithThreshold(
    pierceCount,
    effectivePierceCost,
    file.quantity,
    settings.free_pierces ?? 5
  );
  const piercingCost = piercingResult.cost;

  // 3. Small hole surcharge + anti-double-charge combination with piercing fee
  const smallHoleResult = calculateSmallHoleSurcharge(
    file.metadata?.holeDetails,
    settings.small_hole_threshold,
    settings.free_small_holes,
    settings.small_hole_surcharge,
    file.quantity
  );
  const holeFees = combinePiercingAndSmallHoleFees(
    piercingCost,
    smallHoleResult.surcharge,
    settings.hole_fee_combination_mode || 'max_only'
  );

  // 4. Smart Bending Cost (Milestone 1 + v2 material/tier/setup — strictly isolated from pierceCount/cutLength)
  const netAreaMm2 = file.sheetMetalMeta?.netAreaMm2 || file.metadata?.area || 0;
  const partWeightKg =
    file.sheetMetalMeta?.partWeightKg && file.sheetMetalMeta.partWeightKg > 0
      ? file.sheetMetalMeta.partWeightKg
      : estimatePartWeightKg(netAreaMm2, material.thickness, material.density);
  const bendRes = calculatePartBendingCost({
    quantity: file.quantity,
    thicknessMm: material.thickness,
    partWeightKg,
    effectiveBendStrokes: file.sheetMetalMeta?.effectiveBendStrokes || 0,
    manualBendStrokesOverride: file.sheetMetalMeta?.manualBendStrokesOverride,
    bendGroups: file.sheetMetalMeta?.bendGroups,
    maxBendSpanMm: file.sheetMetalMeta?.maxBendSpanMm,
    materialGroup: material.name,
    settings,
  });
  const rawBendingCost = bendRes.totalBendingCost;

  // 5. Secondary operations cost (deduplicate legacy 'Bending' when auto-bending is active)
  const fileOperations = filterDuplicateBendingOperations(
    file.operations || [],
    rawBendingCost > 0 && settings.bending_enabled_auto !== false
  );
  const hourlyRate = machine?.hourly_rate || settings.default_hourly_rate;
  const operationsCost = calculateOperationsCost(fileOperations, operations, {
    quantity: file.quantity,
    area: (file.metadata?.area || 0) / 1_000_000,
    length: cutLength / 1000,
    count: pierceCount,
    hourlyRate,
  });

  // Fabrication subtotal (NO material cost)
  const fabricationSubtotal =
    cuttingCost + holeFees.totalHoleCost + operationsCost + rawBendingCost;

  // Apply price markup + optional volume discount tier
  const priceMarkupMultiplier =
    1 + (file.priceMarkup ?? settings.default_price_markup) / 100;
  const rawTotalFab = fabricationSubtotal * priceMarkupMultiplier;
  const rawUnitFab = file.quantity > 0 ? rawTotalFab / file.quantity : rawTotalFab;
  const volDiscount = applyVolumeDiscount(rawUnitFab, file.quantity, volumeDiscountTiers);
  const unitFabricationCost = volDiscount.unitPrice;
  const totalFabricationCost = unitFabricationCost * file.quantity;
  const effectiveFabMultiplier =
    fabricationSubtotal > 0 ? totalFabricationCost / fabricationSubtotal : priceMarkupMultiplier;
  const effectiveBendingCost = rawBendingCost * effectiveFabMultiplier;

  return {
    bendingCost: Math.round(effectiveBendingCost * 100) / 100,
    unitFabricationCost: Math.round(unitFabricationCost * 100) / 100,
    totalFabricationCost: Math.round(totalFabricationCost * 100) / 100,
    smallHoleCount: smallHoleResult.smallHoleCount,
    smallHoleChargedCount: smallHoleResult.chargedCount,
    smallHoleSurcharge: holeFees.appliedSmallHoleSurcharge,
    chargedPierces: piercingResult.chargedPierces,
    piercingCost: holeFees.appliedPiercingCost,
    volumeDiscountPercent: volDiscount.discountPercent,
  };
}

export default function PartLibrary() {
  const location = useLocation();
  const navigate = useNavigate();
  const gridApi = useGridApiRef();
  const returnedIds: string[] = location.state?.cadDraftId === useQuoteStore.getState().draftSessionId ? location.state?.cadSelectedId ? [location.state.cadSelectedId] : location.state?.cadUpdatedIds ?? location.state?.cadAddedIds ?? [] : [];
  const { t, language } = useI18n();
  const guestRestricted = useWebGuestMode() !== 'none';
  const { isMobile, isTablet } = useResponsiveLayout();
  const files = useQuoteStore((state) => state.files);
  const materialCostsByType = useQuoteStore((state) => state.materialCostsByType);
  const currentQuoteNumber = useQuoteStore((state) => state.currentQuoteNumber);
  const updateFile = useQuoteStore((state) => state.updateFile);
  const setNestingResult = useQuoteStore((state) => state.setNestingResult);
  const setBatchedNestingResults = useQuoteStore((state) => state.setBatchedNestingResults);
  const setMaterialCostsByType = useQuoteStore((state) => state.setMaterialCostsByType);
  const [previewFile, setPreviewFile] = useState<DxfFile | null>(null);
  const [isCalculating, setIsCalculating] = useState(false);
  const [calculationError, setCalculationError] = useState<string | null>(null);
  const [calculationSuccess, setCalculationSuccess] = useState(false);
  const [showEditCost, setShowEditCost] = useState(false);
  const [bulkGroup, setBulkGroup] = useState<string>('');
  const [bulkGrade, setBulkGrade] = useState<string>('');
  const [bulkThickness, setBulkThickness] = useState<string>('');
  const [bulkOverrideExpanded, setBulkOverrideExpanded] = useState<boolean>(false);
  const [bulkBarExpanded, setBulkBarExpanded] = useState<boolean>(false);
  const [bulkAppliedMsg, setBulkAppliedMsg] = useState<string | null>(null);
  const [dxfZipVariant, setDxfZipVariant] = useState<DxfExportVariant>('cypcut_annotated');
  const [isExportingZip, setIsExportingZip] = useState<boolean>(false);
  const [exportingSingleFileId, setExportingSingleFileId] = useState<string | null>(null);
  const [selectionPrefs, setSelectionPrefs] = useState<MaterialSelectionPrefs>(
    DEFAULT_MATERIAL_SELECTION_PREFS
  );
  const [expandedMaterialRows, setExpandedMaterialRows] = useState<Set<string>>(() => new Set());

  // Database data
  const [materials, setMaterials] = useState<MaterialStock[]>([]);
  const [machines, setMachines] = useState<DbMachine[]>([]);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [pricingSettings, setPricingSettings] = useState<AppSettings | null>(null);
  const [volumeDiscountTiers, setVolumeDiscountTiers] = useState<DiscountTier[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [duplicateMap, setDuplicateMap] = useState<Map<string, DuplicateMatch[]>>(new Map());
  const dirtyFabIdsRef = useRef<Set<string>>(new Set());
  const manualPriceOverrideIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const id = returnedIds[0], index = files.findIndex(f => f.id === id);
    if (dataLoading || index < 0) return;
    const timer = window.setTimeout(() => {
      gridApi.current?.setPage(Math.floor(index / 25));
      gridApi.current?.scrollToIndexes({ rowIndex: index });
      gridApi.current?.setCellFocus(id, 'name');
    }, 0);
    return () => window.clearTimeout(timer);
  }, [location.key, dataLoading]);

  // Load database data on mount
  useEffect(() => {
    const loadData = async () => {
      try {
        setDataLoading(true);
        const [mats, machs, ops, appSettings, tiers] = await Promise.all([
          getAllMaterials(),
          getAllMachines(),
          getAllOperations(),
          getAppSettings().catch(() => getSettings().catch(() => null)),
          getVolumeDiscountTiers().catch(() => []),
        ]);
        setMaterials(mats);
        setMachines(machs);
        setOperations(ops);
        setPricingSettings(appSettings);
        setVolumeDiscountTiers(tiers || []);
        setSelectionPrefs(extractMaterialSelectionPrefs(appSettings));
      } catch (err) {
        console.error('Failed to load database data:', err);
        setCalculationError('Failed to load materials/machines from database');
      } finally {
        setDataLoading(false);
      }
    };

    loadData();
  }, []);

  // Ensure complex editor dialogs are closed if viewport narrows to mobile (< 768px)
  useEffect(() => {
    if (isMobile && showEditCost) {
      setShowEditCost(false);
    }
  }, [isMobile, showEditCost]);

  const handleOpenMiniCadFromTablet = useCallback(
    (file: DxfFile) => {
      try {
        queueAndNavigateToMiniCad(navigate, file.id, '/library');
      } catch (err) {
        console.error('Failed to open file in MiniCAD from Tablet PartLibrary:', err);
      }
    },
    [navigate]
  );

  // Duplicate detection on file list change (by 3D canonicalGeometryHash + chirality first, then filename; skipped in Guest mode)
  useEffect(() => {
    if (files.length === 0 || guestRestricted) {
      setDuplicateMap(new Map());
      return;
    }
    findDuplicatePartsBatch(files)
      .then(setDuplicateMap)
      .catch(() => {/* ignore */});
  }, [files, guestRestricted]);

  const materialOptions = useMemo(() => stockToMaterialOptions(materials), [materials]);

  const getMaterialSpec = useCallback(
    (group: string, grade: string, thickness: number): MaterialStock | null => {
      return (
        materials.find(
          (m) => m.name === group && m.grade === grade && m.thickness === thickness
        ) || null
      );
    },
    [materials]
  );

  /**
   * Update file with new values (live fabrication cost recomputes automatically when inputs change)
   */
  const handleFileUpdate = useCallback(
    (fileId: string, updates: Partial<DxfFile>) => {
      if (
        'quantity' in updates ||
        'materialGroup' in updates ||
        'materialGrade' in updates ||
        'materialThickness' in updates ||
        'material' in updates ||
        'machine' in updates ||
        'operations' in updates ||
        'sheetMetalMeta' in updates
      ) {
        manualPriceOverrideIdsRef.current.delete(fileId);
        dirtyFabIdsRef.current.add(fileId);
      }
      updateFile(fileId, updates);
    },
    [updateFile]
  );

  // Live instant Fabrication Cost calculation (cutting + piercing + bending + operations — NO material cost yet)
  // Computes automatically for parts with no saved fabrication cost yet, or whenever the user edits a row's inputs.
  // Never silently overwrites pre-loaded/saved quote prices on mount unless the user edits that row.
  useEffect(() => {
    if (dataLoading || guestRestricted || !pricingSettings || materials.length === 0) {
      return;
    }

    for (const file of files) {
      if (file.status === 'error' || file.hasOpenContours) continue;
      if (manualPriceOverrideIdsRef.current.has(file.id)) continue;

      const isUnpriced =
        file.totalFabricationCost === undefined || file.totalFabricationCost === null;
      const isDirty = dirtyFabIdsRef.current.has(file.id);
      if (!isUnpriced && !isDirty) continue;

      const material = materials.find(
        (m) =>
          m.id === file.material?.id ||
          (m.name === file.materialGroup &&
            m.grade === file.materialGrade &&
            Math.abs(Number(m.thickness) - Number(file.materialThickness || 0)) <= 0.05)
      );

      if (!material) continue;

      const machine = machines.find((m) => m.id === file.machine || m.name === file.machine);
      const patch = computeFileFabricationPatch({
        file,
        material,
        machine,
        operations,
        settings: pricingSettings,
        volumeDiscountTiers,
      });

      dirtyFabIdsRef.current.delete(file.id);

      const changed =
        Math.abs((file.totalFabricationCost ?? -1) - (patch.totalFabricationCost ?? 0)) > 0.01 ||
        Math.abs((file.unitFabricationCost ?? -1) - (patch.unitFabricationCost ?? 0)) > 0.01 ||
        Math.abs((file.bendingCost ?? -1) - (patch.bendingCost ?? 0)) > 0.01;

      if (changed) {
        updateFile(file.id, patch);
      }
    }
  }, [dataLoading, guestRestricted, pricingSettings, materials, machines, operations, volumeDiscountTiers, files, updateFile]);

  const handleBendStrokesCommit = useCallback(
    async (file: DxfFile, nextStrokes: number) => {
      const currentFile =
        useQuoteStore.getState().files.find((f) => f.id === file.id) || file;
      manualPriceOverrideIdsRef.current.delete(file.id);
      const nextMeta = buildUpdatedSheetMetalMeta(currentFile, nextStrokes);

      // Update metadata immediately so UI reflects new strokes without waiting on async DB read
      updateFile(file.id, { sheetMetalMeta: nextMeta });

      // If fabrication costs were already calculated, recalculate this row's fabrication + bending cost live!
      if (currentFile.unitFabricationCost !== undefined) {
        try {
          const [settings, volumeDiscountTiers] = await Promise.all([
            getAppSettings(),
            getVolumeDiscountTiers().catch(() => []),
          ]);
          const freshestFile =
            useQuoteStore.getState().files.find((f) => f.id === file.id) || {
              ...currentFile,
              sheetMetalMeta: nextMeta,
            };
          const syncedMeta = buildUpdatedSheetMetalMeta(freshestFile, nextStrokes);
          const nextFileSnapshot: DxfFile = { ...freshestFile, sheetMetalMeta: syncedMeta };
          const material = materials.find(
            (m) =>
              m.id === nextFileSnapshot.material?.id ||
              (m.name === nextFileSnapshot.materialGroup &&
                m.grade === nextFileSnapshot.materialGrade &&
                m.thickness === nextFileSnapshot.materialThickness)
          );
          if (material) {
            const machine = machines.find(
              (m) => m.id === nextFileSnapshot.machine || m.name === nextFileSnapshot.machine
            );
            const costPatch = computeFileFabricationPatch({
              file: nextFileSnapshot,
              material,
              machine,
              operations,
              settings,
              volumeDiscountTiers,
            });
            updateFile(file.id, {
              sheetMetalMeta: syncedMeta,
              ...costPatch,
            });
          }
        } catch {
          // Keep metadata update if DB settings read fails
        }
      }
    },
    [materials, machines, operations, updateFile]
  );

  const handleApplyEditCost = useCallback(
    (state: EditCostState) => {
      const currentFiles = useQuoteStore.getState().files;
      for (const file of currentFiles) {
        let fabItemAdjusted: number | null = null;
        let bendItemAdjusted: number | null = null;
        for (const group of state.groups) {
          for (const item of group.items) {
            if (item.id === `fab-${file.id}`) {
              fabItemAdjusted = item.adjustedCost;
            } else if (item.id === `bend-${file.id}`) {
              bendItemAdjusted = item.adjustedCost;
            }
          }
        }
        if (fabItemAdjusted !== null || bendItemAdjusted !== null) {
          manualPriceOverrideIdsRef.current.add(file.id);
          dirtyFabIdsRef.current.delete(file.id);
          const totalFab = Math.round(((fabItemAdjusted || 0) + (bendItemAdjusted || 0)) * 100) / 100;
          const unitFab =
            file.quantity > 0 ? Math.round((totalFab / file.quantity) * 100) / 100 : totalFab;
          updateFile(file.id, {
            totalFabricationCost: totalFab,
            unitFabricationCost: unitFab,
            ...(bendItemAdjusted !== null
              ? { bendingCost: Math.round(bendItemAdjusted * 100) / 100 }
              : {}),
          });
        }
      }
    },
    [updateFile]
  );

  /**
   * Run Nesting Workflow with Batching and Calculate Real Costs
   */
  const handleRunNestingAndCalculateCost = useCallback(async () => {
    setIsCalculating(true);
    setCalculationError(null);
    setCalculationSuccess(false);

    try {
      // Filter only selected files
      const selectedFiles = files.filter((f) => f.selected !== false);

      if (selectedFiles.length === 0) {
        setCalculationError(t.partLibrary.noFilesSelected);
        setIsCalculating(false);
        return;
      }

      const missingMaterialFiles = selectedFiles.filter(
        (f) => !f.materialGroup || !f.materialGrade || !f.materialThickness || f.materialThickness <= 0
      );
      if (missingMaterialFiles.length > 0) {
        setCalculationError(
          language === 'vi'
            ? `Còn ${missingMaterialFiles.length} chi tiết chưa chọn đủ vật liệu / độ dày (${missingMaterialFiles[0].name}). Vui lòng gán vật liệu trước khi xếp phôi.`
            : `${missingMaterialFiles.length} selected part(s) still missing material / thickness (${missingMaterialFiles[0].name}). Please assign materials before nesting.`
        );
        setIsCalculating(false);
        return;
      }

      console.log(`Starting nesting workflow with ${selectedFiles.length} selected files...`);

      // Step 1: Load nesting settings from database
      const nestingSettings = await getNestingSettings();
      console.log('Using nesting settings:', nestingSettings);

      // Step 2: Run nesting workflow with automatic batching using saved settings
      // On mobile devices (< 768px), cap timeLimit to 8s to keep UI responsive & avoid overheating
      const effectiveTimeLimit = isMobile
        ? Math.min(nestingSettings.timeLimit || 8, 8)
        : nestingSettings.timeLimit;
      const batchedResult = await runNestingWorkflowWithBatching(
        selectedFiles,
        nestingSettings.stripHeight,
        nestingSettings.partSpacing,
        effectiveTimeLimit
      );

      if (!batchedResult.success) {
        throw new Error(batchedResult.error || 'Nesting workflow failed');
      }

      console.log(
        `Nesting completed: ${batchedResult.successfulBatches}/${batchedResult.totalBatches} batches successful`
      );

      // Step 3: Get fresh settings & volume discount tiers
      const [settings, volumeDiscountTiers] = await Promise.all([
        getAppSettings(),
        getVolumeDiscountTiers().catch(() => []),
      ]);

      // Step 3: Calculate costs for each file using Pricing Engine V3
      for (const batch of batchedResult.batches) {
        if (batch.nestingResult.success && batch.nestingResult.data) {
          for (const file of batch.files) {
            // Find material from database
            const material = materials.find(
              (m) =>
                m.id === file.material?.id ||
                (m.name === file.materialGroup &&
                  m.grade === file.materialGrade &&
                  m.thickness === file.materialThickness)
            );

            // Find machine from database
            const machine = machines.find((m) => m.id === file.machine || m.name === file.machine);

            if (material && batch.nestingResult.data) {
              const latestFile =
                useQuoteStore.getState().files.find((f) => f.id === file.id) || file;
              const costPatch = computeFileFabricationPatch({
                file: latestFile,
                material,
                machine,
                operations,
                settings,
                volumeDiscountTiers,
              });

              // Generate thumbnail for PDF export (preserve 3D STEP isometric preview fallback if 2D thumbnail fails)
              const preview = await generateDxfThumbnail(file.path, 80);

              updateFile(file.id, {
                ...costPatch,
                preview: preview || latestFile.preview || undefined,
              });
            }
          }
        }
      }

      // ✅ CALCULATE MATERIAL COSTS GROUPED BY MATERIAL TYPE
      console.log('💰 Calculating material costs grouped by material type...');
      const materialCostsByType: any[] = [];

      for (const batch of batchedResult.batches) {
        if (!batch.nestingResult.success || !batch.nestingResult.data) continue;

        console.log(`Looking for material: name="${batch.materialGroup}", thickness=${batch.materialThickness}`);

        // Find material from database
        const batchMaterial = materials.find(
          (m) => m.name === batch.materialGroup && m.grade === batch.materialGrade && m.thickness === batch.materialThickness
        );

        if (!batchMaterial) {
          console.warn(`⚠️ Material not found for batch: ${batch.materialGroup} ${batch.materialGrade} ${batch.materialThickness}mm`);
          console.log('Available materials:', materials.map(m => ({ name: m.name, grade: m.grade, thickness: m.thickness })));
          continue;
        }

        if (batchMaterial) {
          // Calculate total area for this batch
          const stripArea = (batch.nestingResult.data.stripWidth * batch.nestingResult.data.stripHeight) / 1_000_000; // m²

          // Calculate material cost using existing function
          const materialCost = calculateMaterialCost(
            batch.nestingResult.data.stripWidth,
            batch.nestingResult.data.stripHeight,
            batchMaterial,
            1 // quantity = 1 (tính cho 1 strip)
          );

          // Apply material markup
          const materialMarkupMultiplier = 1 + (settings.default_material_markup || 0) / 100;
          const totalCost = materialCost * materialMarkupMultiplier;

          materialCostsByType.push({
            materialGroup: batch.materialGroup,
            grade: batchMaterial.grade,
            thickness: batch.materialThickness,
            area: Math.round(stripArea * 100) / 100, // Round to 2 decimals
            costPerM2: Math.round((totalCost / stripArea) * 100) / 100,
            totalCost: Math.round(totalCost * 100) / 100,
            stripWidth: batch.nestingResult.data.stripWidth,
            stripHeight: batch.nestingResult.data.stripHeight,
          });
        }
      }

      if (!isWebGuestRestricted()) {
        console.log('Material costs by type:', materialCostsByType);
      }
      setMaterialCostsByType(materialCostsByType);

      // ✅ SAVE BATCHED NESTING RESULTS TO STORE
      console.log('💾 Saving batched nesting results to store...');
      setBatchedNestingResults(batchedResult.batches);

      // ✅ SELECT BEST BATCH TO DISPLAY IN NESTING PAGE
      // Find batch with highest utilization
      const bestBatch = batchedResult.batches.reduce((best, current) => {
        if (!current.nestingResult.data) return best;
        if (!best || !best.nestingResult.data) return current;
        return current.nestingResult.data.utilization > best.nestingResult.data.utilization
          ? current
          : best;
      }, batchedResult.batches[0]);

      // Save best batch result to main nesting store
      if (bestBatch && bestBatch.nestingResult.success && bestBatch.nestingResult.data) {
        console.log(
          `✅ Selected best batch: ${bestBatch.batchKey} (${(bestBatch.nestingResult.data.utilization * 100).toFixed(1)}% utilization)`
        );
        setNestingResult(bestBatch.nestingResult.data, bestBatch.nestingResult.svgUrl || null);
      }

      setCalculationSuccess(true);
      setTimeout(() => setCalculationSuccess(false), 5000);
      navigate('/nesting');
    } catch (error: any) {
      console.error('Failed to run nesting and calculate cost:', error);
      setCalculationError(error.message || 'Failed to calculate costs');
    } finally {
      setIsCalculating(false);
    }
  }, [files, updateFile, materials, machines, operations, setNestingResult, setBatchedNestingResults, setMaterialCostsByType, isMobile, language, navigate, t.partLibrary.noFilesSelected]);

  /**
   * Render Preview Cell (thumbnail + dimensions)
   * Supports both single-part DXF (DxfThumbnail) and multi-part DXF (PartThumbnail)
   */
  const renderPreviewCell = (params: GridRenderCellParams<DxfFile>) => {
    const file = params.row;
    const dimensions = file.metadata?.dimensions;

    // Use unified PartThumbnail whenever extracted partPolygon is available (single-part, multi-part, Photo, MiniCAD, STEP)
    const hasPartPolygon = Boolean(file.partPolygon?.exterior?.length);

    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, alignItems: 'center', py: 1 }}>
        {/* Thumbnail - unified PartThumbnail whenever partPolygon exists, fallback to DxfThumbnail */}
        <Box
          onClick={(e) => {
            e.stopPropagation();
            setPreviewFile(file);
          }}
          sx={{
            width: 64,
            height: 64,
            border: '1px solid #eee',
            borderRadius: 1,
            overflow: 'hidden',
            flexShrink: 0,
            cursor: 'pointer',
            '&:hover': {
              borderColor: '#1976d2',
              boxShadow: 1,
            },
          }}
        >
          {hasPartPolygon && file.partPolygon ? (
            <PartThumbnail
              exterior={file.partPolygon.exterior}
              holes={file.partPolygon.holes}
              internalLines={file.partPolygon.internalLines}
              boundingBox={file.partPolygon.boundingBox}
              size={64}
            />
          ) : (
            <DxfThumbnail filePath={file.path} size={64} version={file.editVersion} />
          )}
        </Box>

        {/* Dimensions text only (below thumbnail) */}
        <Typography variant="caption" color="text.secondary">
          {dimensions
            ? `${dimensions.width.toFixed(2)} × ${dimensions.height.toFixed(2)}`
            : 'Calculating...'}
        </Typography>
      </Box>
    );
  };

  /**
   * Render Machine Select Cell
   */
  const renderMachineCell = (params: GridRenderCellParams<DxfFile>) => {
    const file = params.row;

    return (
      <FormControl fullWidth size="small">
        <Select
          value={file.machine || ''}
          onChange={(e: SelectChangeEvent) => {
            handleFileUpdate(file.id, { machine: e.target.value });
          }}
          displayEmpty
        >
          <MenuItem value="">
            <em>{t.partLibrary.selectMachine}</em>
          </MenuItem>
          {machines.map((machine) => (
            <MenuItem key={machine.id} value={machine.id}>
              {machine.name}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
    );
  };

  /**
   * Render Material 3-Level Select Cell
   */
  const renderMaterialCell = (params: GridRenderCellParams<DxfFile>) => {
    const file = params.row;
    const isRowExpanded = expandedMaterialRows.has(file.id);
    const view = resolveMaterialSelectionView(
      materialOptions,
      {
        group: file.materialGroup,
        grade: file.materialGrade,
        thickness: file.materialThickness,
      },
      selectionPrefs,
      isRowExpanded
    );

    const collapsedParts: string[] = [];
    if (view.collapsedPrefix.group) {
      collapsedParts.push(translateMaterialName(view.collapsedPrefix.group, language));
    }
    if (view.collapsedPrefix.grade) {
      collapsedParts.push(view.collapsedPrefix.grade);
    }

    const applyResolvedTuple = (group: string, grade: string, thickness: number) => {
      if (!group) {
        handleFileUpdate(file.id, {
          materialGroup: undefined,
          materialGrade: undefined,
          materialThickness: undefined,
          material: undefined,
        });
        return;
      }
      if (group && grade && thickness > 0) {
        const spec = getMaterialSpec(group, grade, thickness);
        if (spec) {
          handleFileUpdate(file.id, buildDxfMaterialFieldsFromStock(spec));
          return;
        }
      }
      handleFileUpdate(file.id, {
        materialGroup: group,
        materialGrade: grade || undefined,
        materialThickness: thickness > 0 ? thickness : undefined,
        material: undefined,
      });
    };

    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.6, width: '100%', py: 0.5, px: 0.5 }}>
        {/* Compact summary badge when Group/Grade are collapsed */}
        {collapsedParts.length > 0 && (
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.5 }}>
            <Chip
              label={collapsedParts.join(' · ')}
              size="small"
              color="primary"
              variant="outlined"
              sx={{ height: 22, fontSize: 11, maxWidth: '100%' }}
            />
            {view.canOverrideFixed && !isRowExpanded && (
              <Button
                size="small"
                variant="text"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpandedMaterialRows((prev) => {
                    const next = new Set(prev);
                    next.add(file.id);
                    return next;
                  });
                }}
                sx={{ minWidth: 'auto', px: 0.5, py: 0, fontSize: 10.5, lineHeight: 1.4 }}
              >
                {t.partLibrary.changeMaterialType}
              </Button>
            )}
          </Box>
        )}

        {/* Group Select */}
        {view.showGroup && (
          <FormControl fullWidth size="small">
            <InputLabel>{t.partLibrary.group}</InputLabel>
            <Select
              value={view.effectiveGroup}
              renderValue={(value) => value ? translateMaterialName(value, language) : <em>{t.partLibrary.selectGroup}</em>}
              onChange={(e: SelectChangeEvent) => {
                const next = resolveSelectionAfterGroupChange(materialOptions, e.target.value);
                if (!next) {
                  applyResolvedTuple('', '', 0);
                } else {
                  applyResolvedTuple(next.group, next.grade, next.thickness);
                }
              }}
              label={t.partLibrary.group}
            >
              <MenuItem value="">
                <em>{t.partLibrary.selectGroup}</em>
              </MenuItem>
              {view.groups.map((group) => (
                <MenuItem key={group} value={group}>
                  {translateMaterialName(group, language)}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}

        {/* Grade Select */}
        {view.showGrade && (
          <FormControl fullWidth size="small" disabled={!view.effectiveGroup}>
            <InputLabel>{t.partLibrary.grade}</InputLabel>
            <Select
              value={view.effectiveGrade}
              onChange={(e: SelectChangeEvent) => {
                if (!view.effectiveGroup) return;
                const next = resolveSelectionAfterGradeChange(
                  materialOptions,
                  view.effectiveGroup,
                  e.target.value
                );
                applyResolvedTuple(next.group, next.grade, next.thickness);
              }}
              label={t.partLibrary.grade}
            >
              <MenuItem value="">
                <em>{t.partLibrary.selectGrade}</em>
              </MenuItem>
              {view.grades.map((grade) => (
                <MenuItem key={grade} value={grade}>
                  {grade}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}

        {/* Thickness Select */}
        <FormControl fullWidth size="small" disabled={!view.effectiveGroup || !view.effectiveGrade}>
          <InputLabel>{t.partLibrary.thickness}</InputLabel>
          <Select
            value={view.effectiveThickness ? view.effectiveThickness.toString() : ''}
            onChange={(e: SelectChangeEvent) => {
              const thickness = Number(e.target.value);
              if (!view.effectiveGroup || !view.effectiveGrade) return;
              applyResolvedTuple(
                view.effectiveGroup,
                view.effectiveGrade,
                Number.isFinite(thickness) ? thickness : 0
              );
            }}
            label={t.partLibrary.thickness}
          >
            <MenuItem value="">
              <em>{t.partLibrary.selectThickness}</em>
            </MenuItem>
            {view.thicknesses.map((thickness) => (
              <MenuItem key={thickness} value={thickness.toString()}>
                {thickness} mm
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </Box>
    );
  };

  /**
   * Render Operations Cell with multi-select
   */
  const renderOperationsCell = (params: GridRenderCellParams<DxfFile>) => {
    const file = params.row;
    const selectedOps = file.operations || [];

    return (
      <Box sx={{ width: '100%', py: 0.5 }}>
        <Autocomplete
          multiple
          size="small"
          options={operations}
          getOptionLabel={(option) => option.name}
          value={operations.filter((op) => selectedOps.includes(op.name))}
          onChange={(_, newValue) => {
            handleFileUpdate(file.id, {
              operations: newValue.map((op) => op.name),
            });
          }}
          renderOption={(props, option, { selected }) => {
            const { key, ...restProps } = props;
            return (
              <li key={key} {...restProps}>
                <Checkbox
                  icon={icon}
                  checkedIcon={checkedIcon}
                  style={{ marginRight: 8 }}
                  checked={selected}
                />
                {option.name}
              </li>
            );
          }}
          renderTags={(value, getTagProps) =>
            value.map((option, index) => {
              const { key, ...restProps } = getTagProps({ index });
              return (
                <Chip
                  key={key}
                  label={option.name}
                  size="small"
                  {...restProps}
                />
              );
            })
          }
          renderInput={(params) => (
            <TextField
              {...params}
              placeholder={t.partLibrary.operations}
              variant="outlined"
              sx={{
                '& .MuiInputBase-root': {
                  minHeight: 38,
                  pr: '44px',
                },
                '& .MuiChip-root': {
                  maxWidth: 88,
                },
              }}
            />
          )}
          disableCloseOnSelect
        />
      </Box>
    );
  };

  // Precompute validFiles and adaptive column sizing so DataGrid columns fit cleanly across 1280px–2K screens
  const validFiles = Array.isArray(files) ? files.filter((f) => f && typeof f === 'object' && f.id) : [];
  const hasAnySmallHoles = validFiles.some((f) => (f.smallHoleCount || 0) > 0);
  const maxVisibleMaterialLevels = validFiles.reduce<1 | 2 | 3>((maxLvl, f) => {
    const rowView = resolveMaterialSelectionView(
      materialOptions,
      { group: f.materialGroup, grade: f.materialGrade, thickness: f.materialThickness },
      selectionPrefs,
      expandedMaterialRows.has(f.id)
    );
    return rowView.visibleLevels > maxLvl ? rowView.visibleLevels : maxLvl;
  }, resolveMaterialSelectionView(materialOptions, undefined, selectionPrefs).visibleLevels);
  const dynamicRowHeight = computePartLibraryRowHeight(
    maxVisibleMaterialLevels,
    expandedMaterialRows.size > 0
  );

  const handleExportSingleDxf = async (file: DxfFile, explicitPartIndex?: number) => {
    if (exportingSingleFileId || isExportingZip) return;
    setCalculationError(null);
    setExportingSingleFileId(file.id);
    try {
      const resolvedIdx =
        typeof explicitPartIndex === 'number' && explicitPartIndex >= 0
          ? explicitPartIndex
          : validFiles.findIndex((f) => f.id === file.id);
      const partCode = resolvedIdx >= 0 ? `P${resolvedIdx + 1}` : undefined;
      const res = await exportPartLibrarySingleDxfWithGuard({
        file,
        variant: dxfZipVariant,
        partCode,
      });
      if (!res.blockedByGuest && res.exported) {
        setBulkAppliedMsg(
          language === 'vi'
            ? `Đã xuất file .DXF: ${res.savedPath}`
            : `Exported .DXF: ${res.savedPath}`,
        );
      }
    } catch (err) {
      setCalculationError(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingSingleFileId(null);
    }
  };

  /**
   * Column definitions for DataGrid
   */
  const columns: GridColDef<DxfFile>[] = [
    {
      field: 'name',
      headerName: t.partLibrary.name,
      flex: 1,
      minWidth: 130,
      editable: false,
      renderCell: (params: GridRenderCellParams<DxfFile>) => {
        const file = params.row;
        const meta = file.sheetMetalMeta;
        const isStep = meta?.sourceFormat === 'step_3d';
        return (
          <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', py: 0.5, minWidth: 0, width: '100%' }}>
            <Typography variant="body2" noWrap sx={{ fontWeight: isStep ? 700 : 400 }}>
              {file.name}
            </Typography>
            {isStep && (
              <Box sx={{ display: 'flex', gap: 0.4, flexWrap: 'wrap', mt: 0.25 }}>
                <Chip
                  size="small"
                  color="info"
                  variant="outlined"
                  label="3D STEP"
                  sx={{ height: 18, fontSize: '0.64rem', fontWeight: 700 }}
                />
                {meta.chirality === 'left' && Boolean(meta.mirrorPartnerFileId) && (
                  <Chip
                    size="small"
                    color="error"
                    label={language === 'vi' ? 'Vế Trái (L)' : 'Left (L)'}
                    sx={{ height: 18, fontSize: '0.64rem', fontWeight: 700 }}
                  />
                )}
                {meta.chirality === 'right' && Boolean(meta.mirrorPartnerFileId) && (
                  <Chip
                    size="small"
                    color="secondary"
                    label={language === 'vi' ? 'Vế Phải (R)' : 'Right (R)'}
                    sx={{ height: 18, fontSize: '0.64rem', fontWeight: 700 }}
                  />
                )}
                {meta.autoRippedSeamCount > 0 && (
                  <Chip
                    size="small"
                    color="warning"
                    label={language === 'vi' ? 'Xẻ hàn' : 'Auto-Rip'}
                    sx={{ height: 18, fontSize: '0.64rem', fontWeight: 700 }}
                  />
                )}
              </Box>
            )}
          </Box>
        );
      },
    },
    {
      field: 'preview',
      headerName: t.partLibrary.previewCol,
      width: 92,
      sortable: false,
      filterable: false,
      renderCell: renderPreviewCell,
    },
    {
      field: 'cutLength',
      headerName: t.partLibrary.cutLength + ' (mm)',
      width: 82,
      editable: false,
      renderCell: (params: GridRenderCellParams<DxfFile>) => {
        const cutLength = params.row.metadata?.cutLength;
        return (
          <Typography variant="body2">
            {cutLength != null ? Math.round(cutLength) : 'N/A'}
          </Typography>
        );
      },
    },
    {
      field: 'estimations',
      headerName: t.supplementary?.estimations || 'Est.',
      width: 92,
      sortable: false,
      filterable: false,
      renderCell: (params: GridRenderCellParams<DxfFile>) => {
        const file = params.row;
        const area = file.metadata?.area || 0;
        const thickness = file.materialThickness || 0;
        const material = file.material;
        const materialDb = materials.find(
          (m) => m.name === file.materialGroup && m.grade === file.materialGrade && m.thickness === thickness
        );
        const cutLength = file.metadata?.cutLength || 0;
        const pierceCount = file.metadata?.pierceCount || 0;
        const cuttingSpeed = materialDb?.cutting_speed || 0;
        const pierceTime = materialDb?.pierce_time || 0;
        const density = materialDb?.density || (material as any)?.density || 0;
        const dupes = duplicateMap.get(file.id) || duplicateMap.get(file.name);

        const showWeight = density > 0 && thickness > 0 && area > 0;
        const showTime = cuttingSpeed > 0 && cutLength > 0;

        return (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, py: 0.5 }}>
            <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', alignItems: 'center' }}>
              {showWeight && (
                <PartWeightChip
                  areaMm2={area}
                  thicknessMm={thickness}
                  densityKgM3={density}
                  quantity={file.quantity}
                />
              )}
              {showTime && (
                <CuttingTimeChip
                  cuttingLengthMm={cutLength}
                  cuttingSpeedMMin={cuttingSpeed}
                  pierceCount={pierceCount}
                  pierceTimeSec={pierceTime}
                  quantity={file.quantity}
                />
              )}
              {!showWeight && !showTime && (
                <Tooltip
                  title={
                    language === 'vi'
                      ? 'Chọn vật liệu & độ dày để tự tính khối lượng và thời gian cắt'
                      : 'Select material & thickness to calculate weight and cutting time'
                  }
                >
                  <Typography
                    variant="caption"
                    sx={{
                      color: '#94a3b8',
                      fontStyle: 'italic',
                      fontSize: '0.72rem',
                      lineHeight: 1.2,
                    }}
                  >
                    {language === 'vi' ? 'Chưa có VL' : 'No mat.'}
                  </Typography>
                </Tooltip>
              )}
            </Box>
            {dupes && dupes.length > 0 && (
              <DuplicatePartAlert matches={dupes} />
            )}
          </Box>
        );
      },
    },
    {
      field: 'quantity',
      headerName: t.partLibrary.quantity,
      width: 74,
      sortable: false,
      renderCell: (params: GridRenderCellParams<DxfFile>) => (
        <QuantityCellInput
          value={params.row.quantity || 1}
          onCommit={(nextQty) => handleFileUpdate(params.row.id, { quantity: nextQty })}
        />
      ),
    },
    {
      field: 'bendStrokes',
      headerName: language === 'vi' ? 'Chấn' : 'Bends',
      width: 72,
      sortable: false,
      filterable: false,
      renderCell: (params: GridRenderCellParams<DxfFile>) => {
        const meta = params.row.sheetMetalMeta;
        const isOverridden = meta?.manualBendStrokesOverride !== undefined;
        const effectiveStrokes = isOverridden
          ? meta!.manualBendStrokesOverride!
          : meta?.effectiveBendStrokes || 0;
        return (
          <BendStrokesCellInput
            fileId={params.row.id}
            value={effectiveStrokes}
            isOverridden={isOverridden}
            onCommit={(nextStrokes) => void handleBendStrokesCommit(params.row, nextStrokes)}
          />
        );
      },
    },
    {
      field: 'machine',
      headerName: t.partLibrary.machine,
      width: 210,
      sortable: false,
      renderCell: renderMachineCell,
    },
    {
      field: 'material',
      headerName: t.partLibrary.material,
      width: maxVisibleMaterialLevels === 1 && expandedMaterialRows.size === 0 ? 186 : 210,
      sortable: false,
      renderCell: renderMaterialCell,
    },
    {
      field: 'operations',
      headerName: t.partLibrary.operations,
      width: 125,
      sortable: false,
      renderCell: renderOperationsCell,
    },
    {
      field: 'smallHoleInfo',
      headerName: t.partLibrary.smallHoles,
      width: 72,
      sortable: false,
      renderCell: (params: GridRenderCellParams<DxfFile>) => {
        const file = params.row;
        const count = file.smallHoleCount || 0;
        const charged = file.smallHoleChargedCount || 0;
        if (count === 0) return <Typography variant="body2" color="text.secondary">—</Typography>;
        return (
          <Box>
            <Typography variant="body2">
              {count} {t.partLibrary.smallHoles.toLowerCase()}
            </Typography>
            {charged > 0 && (
              <Typography variant="caption" color="warning.main">
                +{charged} {t.partLibrary.chargedHoles}
              </Typography>
            )}
          </Box>
        );
      },
    },
    {
      field: 'unitFabricationCost',
      headerName: t.partLibrary.unitFabCost,
      width: guestRestricted ? 156 : 138,
      editable: false,
      sortable: !guestRestricted,
      filterable: !guestRestricted,
      valueGetter: guestRestricted ? () => null : undefined,
      renderCell: (params: GridRenderCellParams<DxfFile>) => {
        if (guestRestricted) {
          return <GuestLockedPriceBadge compact testId="partlibrary-masked-unit-cost" />;
        }
        const file = params.row;
        const hasMat = Boolean(file.materialGroup && file.materialGrade && (file.materialThickness ?? 0) > 0);
        const value = file.unitFabricationCost;
        if (!hasMat && value == null) {
          return (
            <Typography variant="caption" color="text.secondary" sx={{ fontStyle: 'italic' }}>
              {language === 'vi' ? 'Chưa có VL' : 'No mat.'}
            </Typography>
          );
        }
        return (
          <Typography variant="body2" fontWeight={500}>
            {value != null ? formatCurrency(value) : '—'}
          </Typography>
        );
      },
    },
    {
      field: 'totalFabricationCost',
      headerName: t.partLibrary.totalFabCost,
      width: guestRestricted ? 156 : 148,
      editable: false,
      sortable: !guestRestricted,
      filterable: !guestRestricted,
      valueGetter: guestRestricted ? () => null : undefined,
      renderCell: (params: GridRenderCellParams<DxfFile>) => {
        if (guestRestricted) {
          return <GuestLockedPriceBadge compact testId="partlibrary-masked-total-cost" />;
        }
        const file = params.row;
        const hasMat = Boolean(file.materialGroup && file.materialGrade && (file.materialThickness ?? 0) > 0);
        const value = file.totalFabricationCost;
        if (!hasMat && value == null) {
          return (
            <Typography variant="caption" color="text.secondary" sx={{ fontStyle: 'italic' }}>
              {language === 'vi' ? 'Chưa có VL' : 'No mat.'}
            </Typography>
          );
        }
        return (
          <Typography variant="body2" fontWeight={600} color="primary.main">
            {value != null ? formatCurrency(value) : '—'}
          </Typography>
        );
      },
    },
    {
      field: 'actions',
      headerName: t.common.actions,
      width: 162,
      sortable: false,
      filterable: false,
      renderCell: (params: GridRenderCellParams<DxfFile>) => {
        const file = params.row;
        const isExportingRow = exportingSingleFileId === file.id;
        return (
          <Box sx={{ display: 'flex', gap: 0.4, alignItems: 'center' }}>
            <EditInCadButton fileId={file.id} origin="/library" />
            <Tooltip
              title={
                guestRestricted
                  ? language === 'vi'
                    ? 'Đăng ký qua SĐT Zalo (Miễn phí trải nghiệm sớm) để tải file .DXF chi tiết'
                    : 'Register via Zalo for Free Early Access to download part .DXF'
                  : language === 'vi'
                    ? `Tải file .DXF lẻ (${dxfZipVariant === 'clean_cut_only' ? 'Thuần Layer 0' : 'Chuẩn CypCut'})`
                    : `Download single .DXF (${dxfZipVariant === 'clean_cut_only' ? 'Layer 0' : 'CypCut'})`
              }
            >
              <span>
                <IconButton
                  aria-label={language === 'vi' ? 'Tải file .DXF chi tiết' : 'Download part .DXF'}
                  color={guestRestricted ? 'warning' : 'secondary'}
                  size="small"
                  disabled={isExportingRow || isExportingZip || file.status === 'error' || Boolean(file.hasOpenContours)}
                  data-testid={`partlibrary-export-dxf-btn-${file.id}`}
                  data-part-export-dxf="true"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleExportSingleDxf(file);
                  }}
                >
                  {isExportingRow ? (
                    <CircularProgress size={16} color="inherit" />
                  ) : guestRestricted ? (
                    <LockOutlinedIcon fontSize="small" />
                  ) : (
                    <DownloadIcon fontSize="small" />
                  )}
                </IconButton>
              </span>
            </Tooltip>
          </Box>
        );
      },
    },
  ];

  // Show loading state while fetching database data
  if (dataLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
        <CircularProgress />
        <Typography sx={{ ml: 2 }}>{t.common.loading}</Typography>
      </Box>
    );
  }

  const selectedRows = validFiles.filter((f) => f.selected !== false);
  const missingMaterialSelectedRows = selectedRows.filter(
    (f) => !f.materialGroup || !f.materialGrade || !f.materialThickness || f.materialThickness <= 0
  );
  const showBulkBar = missingMaterialSelectedRows.length > 0 || bulkBarExpanded;
  const hasCalculatedCosts = validFiles.some((f) => (f.totalFabricationCost ?? 0) > 0);
  const nestedMaterialTotal = materialCostsByType.reduce((sum, m) => sum + (m.totalCost || 0), 0);
  const nestedAreaTotal = materialCostsByType.reduce((sum, m) => sum + (m.area || 0), 0);
  const bulkView = resolveMaterialSelectionView(
    materialOptions,
    {
      group: bulkGroup || undefined,
      grade: bulkGrade || undefined,
      thickness: bulkThickness ? Number(bulkThickness) : undefined,
    },
    selectionPrefs,
    bulkOverrideExpanded
  );
  const bulkCollapsedParts: string[] = [];
  if (bulkView.collapsedPrefix.group) {
    bulkCollapsedParts.push(translateMaterialName(bulkView.collapsedPrefix.group, language));
  }
  if (bulkView.collapsedPrefix.grade) {
    bulkCollapsedParts.push(bulkView.collapsedPrefix.grade);
  }

  const handleBulkApplyMaterial = (onlyMissing: boolean = false) => {
    const targetGroup = bulkView.effectiveGroup;
    const targetGrade = bulkView.effectiveGrade;
    const targetThickness = bulkView.effectiveThickness;
    const targets = onlyMissing ? missingMaterialSelectedRows : selectedRows;
    if (!targetGroup || !targetGrade || !targetThickness || targets.length === 0) return;
    const spec = getMaterialSpec(targetGroup, targetGrade, targetThickness);
    for (const row of targets) {
      if (spec) {
        handleFileUpdate(row.id, buildDxfMaterialFieldsFromStock(spec));
      } else {
        handleFileUpdate(row.id, {
          materialGroup: targetGroup,
          materialGrade: targetGrade,
          materialThickness: targetThickness,
        });
      }
    }
    setBulkBarExpanded(false);
    setBulkAppliedMsg(
      t.partLibrary.bulkAppliedSuccess.replace('{count}', String(targets.length))
    );
    window.setTimeout(() => setBulkAppliedMsg(null), 4000);
  };

  const columnVisibilityModel = {
    machine: false,
    smallHoleInfo: hasAnySmallHoles,
  };

  const handleBulkApplyExplicit = (
    targetGroup: string,
    targetGrade: string,
    targetThickness: number,
  ) => {
    if (!targetGroup || !targetGrade || !targetThickness || selectedRows.length === 0) return;
    const spec = getMaterialSpec(targetGroup, targetGrade, targetThickness);
    for (const row of selectedRows) {
      if (spec) {
        handleFileUpdate(row.id, buildDxfMaterialFieldsFromStock(spec));
      } else {
        handleFileUpdate(row.id, {
          materialGroup: targetGroup,
          materialGrade: targetGrade,
          materialThickness: targetThickness,
        });
      }
    }
    setBulkAppliedMsg(
      t.partLibrary.bulkAppliedSuccess.replace('{count}', String(selectedRows.length))
    );
    window.setTimeout(() => setBulkAppliedMsg(null), 4000);
  };

  const handleExportDxfZip = async () => {
    if (isExportingZip || selectedRows.length === 0) return;
    setCalculationError(null);
    setIsExportingZip(true);
    try {
      const res = await exportPartLibraryDxfZipWithGuard({
        files: selectedRows,
        variant: dxfZipVariant,
        quoteNumber: currentQuoteNumber,
      });
      if (!res.blockedByGuest && res.exported) {
        setBulkAppliedMsg(
          language === 'vi'
            ? `Đã xuất gói ZIP (${res.fileCount} file .DXF): ${res.savedPath}`
            : `Exported DXF ZIP (${res.fileCount} files): ${res.savedPath}`,
        );
      }
    } catch (err) {
      setCalculationError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsExportingZip(false);
    }
  };

  if (isMobile || isTablet) {
    return (
      <>
        <MobilePartLibraryView
          isMobile={isMobile}
          isTablet={isTablet}
          guestRestricted={guestRestricted}
          validFiles={validFiles}
          selectedRows={selectedRows}
          materials={materials}
          duplicateMap={duplicateMap}
          isCalculating={isCalculating}
          hasCalculatedCosts={hasCalculatedCosts}
          calculationSuccess={calculationSuccess}
          calculationError={calculationError}
          bulkAppliedMsg={bulkAppliedMsg}
          onClearBulkMsg={() => setBulkAppliedMsg(null)}
          onClearError={() => setCalculationError(null)}
          onFileUpdate={handleFileUpdate}
          onBendStrokesCommit={(file, nextStrokes) => void handleBendStrokesCommit(file, nextStrokes)}
          onPreviewFile={setPreviewFile}
          onRunNestingAndCalculateCost={() => void handleRunNestingAndCalculateCost()}
          onBulkApplyExplicit={handleBulkApplyExplicit}
          dxfZipVariant={dxfZipVariant}
          onDxfZipVariantChange={setDxfZipVariant}
          isExportingZip={isExportingZip}
          onExportDxfZip={() => void handleExportDxfZip()}
          exportingSingleFileId={exportingSingleFileId}
          onExportSingleDxf={
            isTablet ? (file, idx) => void handleExportSingleDxf(file, idx) : undefined
          }
          onOpenEditCost={
            isTablet
              ? () => {
                  if (isWebGuestRestricted()) {
                    openWebAuthModal({ initialTab: 'register', reason: 'edit_cost' });
                    return;
                  }
                  setShowEditCost(true);
                }
              : undefined
          }
          onOpenMiniCad={isTablet ? handleOpenMiniCadFromTablet : undefined}
        />
        <PreviewDialog
          file={previewFile}
          open={!!previewFile}
          onClose={() => setPreviewFile(null)}
        />
        {isTablet && (
          <EditCostPanel
            open={!guestRestricted && showEditCost}
            onClose={() => setShowEditCost(false)}
            onApply={handleApplyEditCost}
          />
        )}
      </>
    );
  }

  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', gap: { xs: 1, xl: 2 } }}>
      {/* Header */}
      <Paper sx={{ p: { xs: 1.5, xl: 2 }, flexShrink: 0 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1, flexWrap: 'wrap', gap: 1 }}>
          <Typography variant="h5">
            {t.partLibrary.title}
          </Typography>
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <SmartHintTooltip hintId="library.back" placement="bottom">
              <Button
                variant="outlined"
                startIcon={<ArrowBackIcon />}
                onClick={() => navigate('/upload')}
              >
                {t.common.back}
              </Button>
            </SmartHintTooltip>
            <SmartHintTooltip hintId="library.drawNewPart" wrapDisabled placement="bottom">
              <NewPartButton origin="/library" />
            </SmartHintTooltip>
            <SmartHintTooltip hintId="library.fromPhoto" wrapDisabled placement="bottom">
              <PhotoToCadButton origin="/library" />
            </SmartHintTooltip>
            <SmartHintTooltip hintId="library.dxfExportMode" wrapDisabled placement="bottom">
              <FormControl size="small" sx={{ minWidth: 215 }}>
                <Select
                  value={dxfZipVariant}
                  data-testid="partlibrary-dxf-variant-select"
                  onChange={(e) => setDxfZipVariant(e.target.value as DxfExportVariant)}
                  sx={{ fontSize: '0.82rem', fontWeight: 600 }}
                >
                  <MenuItem value="cypcut_annotated">
                    {language === 'vi'
                      ? 'DXF đủ đường chấn chuẩn CypCut'
                      : 'CypCut Annotated (6 Layers)'}
                  </MenuItem>
                  <MenuItem value="clean_cut_only">
                    {language === 'vi'
                      ? 'DXF sạch chỉ nét cắt (Layer 0)'
                      : 'Clean Cut Only (Layer 0)'}
                  </MenuItem>
                </Select>
              </FormControl>
            </SmartHintTooltip>
            <SmartHintTooltip hintId="library.exportDxfZip" wrapDisabled placement="bottom">
              <Button
                variant="outlined"
                color={guestRestricted ? 'warning' : 'secondary'}
                startIcon={
                  isExportingZip ? (
                    <CircularProgress size={16} color="inherit" />
                  ) : guestRestricted ? (
                    <LockOutlinedIcon />
                  ) : (
                    <FolderZipOutlinedIcon />
                  )
                }
                disabled={selectedRows.length === 0 || isExportingZip}
                onClick={() => void handleExportDxfZip()}
                data-testid="partlibrary-export-zip-btn"
                sx={{ textTransform: 'none', fontWeight: 700 }}
              >
                {language === 'vi'
                  ? `Xuất ZIP các file DXF (${selectedRows.length})`
                  : `Export DXF ZIP (${selectedRows.length})`}
              </Button>
            </SmartHintTooltip>
            <SmartHintTooltip hintId="library.editPrice" wrapDisabled placement="bottom">
              <Button
                variant="outlined"
                color={guestRestricted ? 'warning' : 'info'}
                startIcon={guestRestricted ? <LockOutlinedIcon /> : <MonetizationOnIcon />}
                onClick={() => {
                  if (isWebGuestRestricted()) {
                    openWebAuthModal({ initialTab: 'register', reason: 'edit_cost' });
                    return;
                  }
                  setShowEditCost(true);
                }}
                disabled={!hasCalculatedCosts}
                data-testid="partlibrary-edit-cost-btn"
              >
                {t.partLibrary.editCost}
              </Button>
            </SmartHintTooltip>
            <SmartHintTooltip hintId="library.calculateQuote" wrapDisabled placement="bottom">
              <Button
                variant="contained"
                color="success"
                size="large"
                startIcon={isCalculating ? <CircularProgress size={20} color="inherit" /> : <CalculateIcon />}
                endIcon={isCalculating ? undefined : <ArrowForwardIcon />}
                onClick={handleRunNestingAndCalculateCost}
                disabled={isCalculating || validFiles.length === 0}
                data-testid="partlibrary-pc-calc-btn"
                sx={{ fontWeight: 700 }}
              >
                {isCalculating ? t.upload.processingStatus : t.partLibrary.runNesting}
              </Button>
            </SmartHintTooltip>
          </Box>
        </Box>
        <Typography variant="body2" color="text.secondary" gutterBottom>
          {t.partLibrary.configureHint}
        </Typography>

        {/* Smart Conditional Bulk Material Bar */}
        {selectedRows.length > 0 && !showBulkBar && (
          <Box
            data-testid="partlibrary-all-materials-ready-bar"
            sx={{
              mt: 0.75,
              px: 1.25,
              py: 0.6,
              bgcolor: '#f0fdf4',
              border: '1px solid #bbf7d0',
              borderRadius: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 1,
              flexWrap: 'wrap',
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <CheckCircleOutlineIcon sx={{ fontSize: 18, color: '#15803d' }} />
              <Typography variant="body2" sx={{ color: '#166534', fontWeight: 600 }}>
                {language === 'vi'
                  ? `Đã đủ vật liệu & độ dày cho ${selectedRows.length}/${selectedRows.length} chi tiết đang chọn`
                  : `All ${selectedRows.length}/${selectedRows.length} selected parts have material & thickness assigned`}
              </Typography>
            </Box>
            <Button
              size="small"
              variant="text"
              startIcon={<SwapHorizIcon fontSize="small" />}
              data-testid="partlibrary-bulk-toggle-btn"
              onClick={() => setBulkBarExpanded(true)}
              sx={{ textTransform: 'none', fontWeight: 600, py: 0.2 }}
            >
              {language === 'vi' ? 'Đổi vật liệu hàng loạt' : 'Change material in bulk'}
            </Button>
          </Box>
        )}

        {selectedRows.length > 0 && showBulkBar && (
          <Box
            data-testid="partlibrary-bulk-material-bar"
            sx={{
              mt: 1,
              p: 1,
              bgcolor: missingMaterialSelectedRows.length > 0 ? '#fffbeb' : '#f5f8fc',
              border: `1px solid ${missingMaterialSelectedRows.length > 0 ? '#fde68a' : '#d8e6f8'}`,
              borderRadius: 1,
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              flexWrap: 'wrap',
            }}
          >
            {missingMaterialSelectedRows.length > 0 ? (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mr: 0.5 }}>
                <WarningAmberIcon sx={{ fontSize: 18, color: '#d97706' }} />
                <Typography variant="body2" fontWeight={700} sx={{ color: '#92400e' }}>
                  {language === 'vi'
                    ? `Còn ${missingMaterialSelectedRows.length} chi tiết thiếu vật liệu / độ dày — Gán nhanh:`
                    : `${missingMaterialSelectedRows.length} part(s) missing material / thickness — Quick assign:`}
                </Typography>
              </Box>
            ) : (
              <Typography variant="body2" fontWeight="medium" sx={{ mr: 0.5 }}>
                {t.partLibrary.bulkApplyTitle.replace('{count}', String(selectedRows.length))}
              </Typography>
            )}
            {bulkCollapsedParts.length > 0 && (
              <Chip
                label={bulkCollapsedParts.join(' · ')}
                size="small"
                color="primary"
                variant="outlined"
                sx={{ fontWeight: 500, height: 32 }}
              />
            )}
            {bulkView.showGroup && (
              <FormControl size="small" sx={{ minWidth: 145 }}>
                <InputLabel>{t.partLibrary.group}</InputLabel>
                <Select
                  value={bulkView.effectiveGroup}
                  label={t.partLibrary.group}
                  onChange={(e) => {
                    const next = resolveSelectionAfterGroupChange(materialOptions, e.target.value);
                    setBulkGroup(next?.group || '');
                    setBulkGrade(next?.grade || '');
                    setBulkThickness(next?.thickness ? String(next.thickness) : '');
                  }}
                >
                  {bulkView.groups.map((g) => (
                    <MenuItem key={g} value={g}>
                      {translateMaterialName(g, language)}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            )}
            {bulkView.showGrade && (
              <FormControl size="small" sx={{ minWidth: 115 }} disabled={!bulkView.effectiveGroup}>
                <InputLabel>{t.partLibrary.grade}</InputLabel>
                <Select
                  value={bulkView.effectiveGrade}
                  label={t.partLibrary.grade}
                  onChange={(e) => {
                    if (!bulkView.effectiveGroup) return;
                    const next = resolveSelectionAfterGradeChange(
                      materialOptions,
                      bulkView.effectiveGroup,
                      e.target.value
                    );
                    setBulkGroup(next.group);
                    setBulkGrade(next.grade);
                    setBulkThickness(next.thickness ? String(next.thickness) : '');
                  }}
                >
                  {bulkView.grades.map((gr) => (
                    <MenuItem key={gr} value={gr}>
                      {gr}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            )}
            <FormControl
              size="small"
              sx={{ minWidth: 105 }}
              disabled={!bulkView.effectiveGroup || !bulkView.effectiveGrade}
            >
              <InputLabel>{t.partLibrary.thickness}</InputLabel>
              <Select
                value={bulkView.effectiveThickness ? String(bulkView.effectiveThickness) : ''}
                label={t.partLibrary.thickness}
                onChange={(e) => setBulkThickness(e.target.value)}
              >
                {bulkView.thicknesses.map((th) => (
                  <MenuItem key={th} value={String(th)}>
                    {th} mm
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            {bulkView.canOverrideFixed && !bulkOverrideExpanded && (
              <Button
                size="small"
                variant="text"
                startIcon={<SwapHorizIcon fontSize="small" />}
                onClick={() => setBulkOverrideExpanded(true)}
                sx={{ minWidth: 'auto', px: 0.75, fontSize: 12 }}
              >
                {t.partLibrary.changeMaterialType}
              </Button>
            )}
            {missingMaterialSelectedRows.length > 0 ? (
              <>
                <SmartHintTooltip hintId="library.bulkAssignMaterial" wrapDisabled placement="bottom">
                  <Button
                    variant="contained"
                    color="warning"
                    size="small"
                    startIcon={<DoneAllIcon />}
                    disabled={!bulkView.effectiveGroup || !bulkView.effectiveGrade || !bulkView.effectiveThickness}
                    onClick={() => handleBulkApplyMaterial(true)}
                    data-testid="partlibrary-bulk-apply-missing-btn"
                  >
                    {language === 'vi'
                      ? `Gán cho ${missingMaterialSelectedRows.length} part thiếu`
                      : `Assign to ${missingMaterialSelectedRows.length} missing`}
                  </Button>
                </SmartHintTooltip>
                {missingMaterialSelectedRows.length < selectedRows.length && (
                  <Button
                    variant="outlined"
                    size="small"
                    disabled={!bulkView.effectiveGroup || !bulkView.effectiveGrade || !bulkView.effectiveThickness}
                    onClick={() => handleBulkApplyMaterial(false)}
                    data-testid="partlibrary-bulk-apply-all-btn"
                  >
                    {language === 'vi'
                      ? `Gán cả ${selectedRows.length} part`
                      : `Apply to all ${selectedRows.length}`}
                  </Button>
                )}
              </>
            ) : (
              <>
                <SmartHintTooltip hintId="library.bulkAssignMaterial" wrapDisabled placement="bottom">
                  <Button
                    variant="contained"
                    size="small"
                    startIcon={<DoneAllIcon />}
                    disabled={!bulkView.effectiveGroup || !bulkView.effectiveGrade || !bulkView.effectiveThickness}
                    onClick={() => handleBulkApplyMaterial(false)}
                    data-testid="partlibrary-bulk-apply-all-btn"
                  >
                    {t.partLibrary.applyMaterialBulk}
                  </Button>
                </SmartHintTooltip>
                <Button
                  size="small"
                  color="inherit"
                  onClick={() => setBulkBarExpanded(false)}
                  sx={{ textTransform: 'none' }}
                >
                  {language === 'vi' ? 'Thu gọn' : 'Collapse'}
                </Button>
              </>
            )}
          </Box>
        )}

        {bulkAppliedMsg && (
          <Alert severity="success" sx={{ mt: 1 }} onClose={() => setBulkAppliedMsg(null)}>
            ✓ {bulkAppliedMsg}
          </Alert>
        )}

        {/* Success Message */}
        {calculationSuccess && (
          <Alert
            severity="success"
            sx={{ mt: 1 }}
            action={
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button color="inherit" size="small" endIcon={<ArrowForwardIcon />} onClick={() => navigate('/nesting')}>
                  {t.partLibrary.viewNesting}
                </Button>
                <Button color="inherit" size="small" endIcon={<ArrowForwardIcon />} onClick={() => navigate('/summary')}>
                  {t.partLibrary.goToSummary}
                </Button>
              </Box>
            }
          >
            ✓ {t.partLibrary.nestingSuccess}
          </Alert>
        )}

        {/* Error Message */}
        {calculationError && (
          <Alert severity="error" sx={{ mt: 1 }} onClose={() => setCalculationError(null)}>
            {t.common.error}: {calculationError}
          </Alert>
        )}
      </Paper>

      {/* DataGrid */}
      <Paper sx={{ flexGrow: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {validFiles.length === 0 ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flexGrow: 1, gap: 2 }}>
            <Typography color="text.secondary" variant="h6">
              {t.partLibrary.noFiles}
            </Typography>
          </Box>
        ) : (
          <DataGrid
            apiRef={gridApi}
            getRowClassName={params => returnedIds.includes(String(params.id)) ? 'cad-added-row' : ''}
            rows={validFiles}
            columns={columns}
            columnVisibilityModel={columnVisibilityModel}
            checkboxSelection
            disableRowSelectionOnClick
            rowSelectionModel={{
              type: 'include',
              ids: new Set(validFiles.filter(f => f.selected !== false).map(f => f.id)),
            }}
            onRowSelectionModelChange={(newSelection) => {
              const selectedIds = newSelection.ids;
              validFiles.forEach(f => {
                const shouldBeSelected = selectedIds.has(f.id);
                if ((f.selected !== false) !== shouldBeSelected) {
                  updateFile(f.id, { selected: shouldBeSelected });
                }
              });
            }}
            rowHeight={dynamicRowHeight}
            processRowUpdate={(newRow) => {
              handleFileUpdate(newRow.id, newRow);
              return newRow;
            }}
            onProcessRowUpdateError={(error) => {
              console.error('Row update error:', error);
            }}
            initialState={{
              pagination: {
                paginationModel: { pageSize: 25 },
              },
            }}
            pageSizeOptions={[10, 25, 50, 100]}
            sx={{
              '& .cad-added-row': { backgroundColor: '#e4f6ec' },
              '& .MuiDataGrid-cell': {
                padding: 0.75,
              },
            }}
          />
        )}
      </Paper>

      {/* Summary */}
      <Paper sx={{ p: { xs: 1.25, xl: 1.75 }, flexShrink: 0 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2.5, flexWrap: 'wrap' }}>
            <Typography variant="body1">
              <strong>{t.partLibrary.totalParts}:</strong> {validFiles.length}
            </Typography>
            <Typography variant="body1">
              <strong>{t.partLibrary.totalQuantity}:</strong> {validFiles.reduce((sum, f) => sum + (f.quantity || 0), 0)}
            </Typography>
            {materialCostsByType.length > 0 && nestedMaterialTotal > 0 && (
              <Chip
                size="small"
                color="success"
                variant="outlined"
                label={
                  guestRestricted
                    ? language === 'vi'
                      ? `Vật tư đã xếp phôi (${nestedAreaTotal.toFixed(2)} m²)`
                      : `Nested material (${nestedAreaTotal.toFixed(2)} m²)`
                    : language === 'vi'
                      ? `Vật tư sau xếp phôi: ${formatCurrency(nestedMaterialTotal)} (${nestedAreaTotal.toFixed(2)} m²)`
                      : `Nested Material: ${formatCurrency(nestedMaterialTotal)} (${nestedAreaTotal.toFixed(2)} m²)`
                }
                sx={{ fontWeight: 700 }}
              />
            )}
          </Box>
          <Typography
            variant="h6"
            color="primary"
            component="div"
            sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}
          >
            <strong>{t.partLibrary.totalFabrication}:</strong>{' '}
            {guestRestricted ? (
              <GuestLockedPriceBadge testId="partlibrary-masked-grand-fab" />
            ) : (
              formatCurrency(validFiles.reduce((sum, f) => sum + (f.totalFabricationCost || 0), 0))
            )}
          </Typography>
        </Box>
        <Box
          data-testid="partlibrary-material-pricing-note"
          sx={{
            mt: 0.75,
            display: 'flex',
            alignItems: 'center',
            gap: 0.6,
            color: 'text.secondary',
          }}
        >
          <InfoOutlinedIcon sx={{ fontSize: 15, color: 'info.main', flexShrink: 0 }} />
          <Typography variant="caption" color="text.secondary">
            {language === 'vi'
              ? 'Giá hiển thị ở bảng này chỉ gồm phí gia công (cắt laser, đục lỗ, chấn & công đoạn phụ). Tiền vật tư tấm tôn (đã tính đủ phần phôi xương bỏ đi sau khi xếp chung tấm) được chốt chính xác ở Bước 3: Bố trí cắt (Nesting).'
              : 'Prices shown here cover fabrication only (laser cutting, piercing, bending & operations). Actual sheet material cost (including shared-sheet nesting scrap/skeleton) is finalized in Step 3: Nesting.'}
          </Typography>
        </Box>
      </Paper>

      {/* Preview Dialog */}
      <PreviewDialog
        file={previewFile}
        open={!!previewFile}
        onClose={() => setPreviewFile(null)}
      />

      {/* Edit Cost Panel */}
      <EditCostPanel
        open={!guestRestricted && showEditCost}
        onClose={() => setShowEditCost(false)}
        onApply={handleApplyEditCost}
      />
    </Box>
  );
}
