/**
 * Nesting page - Stage 6
 * Run nesting optimization and view results (including Phase 5 Assorted Sheets & Remnant Loop)
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Box,
  Typography,
  Paper,
  Button,
  CircularProgress,
  Alert,
  TextField,
  List,
  ListItem,
  ListItemText,
  Divider,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  FormControlLabel,
  Switch,
  Checkbox,
  Chip,
  Tabs,
  Tab,
  Menu,
  Snackbar,
  Collapse,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
} from '@mui/material';
import { useNavigate } from 'react-router-dom';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import SaveIcon from '@mui/icons-material/Save';
import BookmarkAddOutlinedIcon from '@mui/icons-material/BookmarkAddOutlined';
import CheckIcon from '@mui/icons-material/Check';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import DownloadIcon from '@mui/icons-material/Download';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import ArchitectureIcon from '@mui/icons-material/Architecture';
import AssignmentOutlinedIcon from '@mui/icons-material/AssignmentOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import TuneIcon from '@mui/icons-material/Tune';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import GuestLockedPriceBadge from '../components/SaaS/GuestLockedPriceBadge';
import SmartHintTooltip from '../components/Common/SmartHintTooltip';
import {
  isWebGuestRestricted,
  openWebAuthModal,
  useWebGuestMode,
} from '../services/webGuestMode';
import {
  exportActiveNestingSheetToDxf,
  exportAllNestingSheetsToFolder,
  exportCompositeNestingToDxf,
  prepareNestingSheetForMiniCad,
  type CommonLineExportMode,
} from '../services/nestingDxfExportService';
import { generateAndSaveJobSheetPdf } from '../services/jobSheetPdfService';
import { useQuoteStore } from '../stores/quoteStore';
import {
  runNestingWorkflowWithBatching,
  createSvgBlobUrl,
  revokeSvgBlobUrl,
} from '../services/nestingService';
import {
  getNestingSettings,
  saveNestingSettings,
  getAllMaterials,
  getRemnantsForMaterial,
  saveMaterialRemnant,
  type MaterialStock,
  type MaterialRemnant,
  type AppSettings,
} from '../services/database';
import SvgViewer from '../components/Viewer/SvgViewer';
import BatchThumbnailCard from '../components/Nesting/BatchThumbnailCard';
import AssortedSheetsPanel, {
  type AssortedSheetRow,
} from '../components/Nesting/AssortedSheetsPanel';
import { useI18n } from '../i18n';
import { getSettings, resolveCutPricePerMeter } from '../services/pricingServiceV2';
import type { RotationMode, SheetSpec } from '../types/quote';
import { finalizeNumericDraft, parseNumericDraft } from '../utils/numericInputDraft';
import {
  computeAssortedMaterialBilling,
  resolveRemnantChargePercent,
} from '../utils/assortedSheetPricing';
import { getMobileSafeSnackbarProps, useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { MobileStickyActionBar } from '../components/Layout/MobileShellContext';

const SHEET_PRESETS = [
  { label: '1220×2440', height: 1220, width: 2440, multiBin: true },
  { label: '1500×3000', height: 1500, width: 3000, multiBin: true },
  { label: '1500×6000', height: 1500, width: 6000, multiBin: true },
] as const;

export default function Nesting() {
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const guestRestricted = useWebGuestMode() !== 'none';
  const { isMobile } = useResponsiveLayout();
  const navigate = useNavigate();
  const files = useQuoteStore((state) => state.files);
  const nestingSvgUrl = useQuoteStore((state) => state.nestingSvgUrl);
  const nestingResult = useQuoteStore((state) => state.nestingResult);
  const setNestingResult = useQuoteStore((state) => state.setNestingResult);
  const materialCostsByType = useQuoteStore((state) => state.materialCostsByType);
  const setMaterialCostsByType = useQuoteStore((state) => state.setMaterialCostsByType);
  const batchedNestingResults = useQuoteStore((state) => state.batchedNestingResults);
  const setBatchedNestingResults = useQuoteStore((state) => state.setBatchedNestingResults);
  const currentQuoteNumber = useQuoteStore((state) => state.currentQuoteNumber);
  const client = useQuoteStore((state) => state.client);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>('');
  const [stripHeight, setStripHeight] = useState<number>(6000);
  const [stripHeightDraft, setStripHeightDraft] = useState<string>('6000');
  const [partSpacing, setPartSpacing] = useState<number>(5);
  const [partSpacingDraft, setPartSpacingDraft] = useState<string>('5');
  const [timeLimit, setTimeLimit] = useState<number>(60);
  const [timeLimitDraft, setTimeLimitDraft] = useState<string>('60');
  const [nestingMode, setNestingMode] = useState<'quick' | 'production'>('quick');
  const [rotationMode, setRotationMode] = useState<RotationMode>('auto');
  const [autoTechSpacing, setAutoTechSpacing] = useState<boolean>(true);
  // Phase 3: Opt-in Selective Common-Line Cutting (default OFF for workshop safety)
  const [enableCommonLine, setEnableCommonLine] = useState<boolean>(false);
  const [commonLineKerfMm, setCommonLineKerfMm] = useState<number>(0);
  const [commonLineKerfDraft, setCommonLineKerfDraft] = useState<string>('0');
  const [commonLineExportMode, setCommonLineExportMode] = useState<CommonLineExportMode>('deduplicated');
  const [enableMultiBin, setEnableMultiBin] = useState(false);
  const [sheetWidth, setSheetWidth] = useState<number>(2440);
  const [sheetWidthDraft, setSheetWidthDraft] = useState<string>('2440');
  const [selectedBin, setSelectedBin] = useState<number>(0);
  const [binSvgUrl, setBinSvgUrl] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [applySuccess, setApplySuccess] = useState(false);
  const [hasUnappliedNesting, setHasUnappliedNesting] = useState(false);
  const [showAdvancedParams, setShowAdvancedParams] = useState(false);
  const [showPartList, setShowPartList] = useState(false);
  const [materials, setMaterials] = useState<MaterialStock[]>([]);
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [selectedBatchIndex, setSelectedBatchIndex] = useState<number>(0);

  // Phase 5: Assorted Sheets & 1-Click Remnant Loop state
  const [useAssortedSheets, setUseAssortedSheets] = useState<boolean>(false);
  const [assortedRows, setAssortedRows] = useState<AssortedSheetRow[]>([]);
  const [allowStandardFallback, setAllowStandardFallback] = useState<boolean>(true);
  const [savedRemnants, setSavedRemnants] = useState<MaterialRemnant[]>([]);
  const [savingRemnant, setSavingRemnant] = useState<boolean>(false);
  const [remnantSavedKey, setRemnantSavedKey] = useState<string | null>(null);
  const [discountRemnantForCustomer, setDiscountRemnantForCustomer] = useState<boolean>(false);

  // Package B & 3: True-Geometry DXF Export, MiniCAD Bridge & Workshop Job Sheet PDF state
  const [exportMenuAnchor, setExportMenuAnchor] = useState<HTMLElement | null>(null);
  const [exportingDxf, setExportingDxf] = useState<boolean>(false);
  const [openingMiniCad, setOpeningMiniCad] = useState<boolean>(false);
  const [exportingJobSheet, setExportingJobSheet] = useState<boolean>(false);
  const [exportFeedback, setExportFeedback] = useState<{
    severity: 'success' | 'error';
    message: string;
  } | null>(null);

  // Load nesting settings from database on mount
  useEffect(() => {
    const loadSettings = async () => {
      try {
        const settings = await getNestingSettings();
        setStripHeight(settings.stripHeight);
        setStripHeightDraft(String(settings.stripHeight));
        setPartSpacing(settings.partSpacing);
        setPartSpacingDraft(String(settings.partSpacing));
        // On mobile (< 768px), default to fast ~8s nesting limit to prevent phone overheating/jank
        const initialTimeLimit = isMobile ? Math.min(settings.timeLimit || 8, 8) : settings.timeLimit;
        setTimeLimit(initialTimeLimit);
        setTimeLimitDraft(String(initialTimeLimit));
      } catch (err) {
        console.error('Failed to load nesting settings:', err);
      }
    };
    loadSettings();
  }, [isMobile]);

  // Load materials & pricing settings from database
  useEffect(() => {
    getAllMaterials().then(setMaterials).catch(console.error);
    getSettings().then(setAppSettings).catch(console.error);
  }, []);

  // Save settings to database when they change (with debounce) — skip overwriting PC defaults on mobile
  useEffect(() => {
    if (isMobile) return;
    const timer = setTimeout(() => {
      saveNestingSettings({ stripHeight, partSpacing, timeLimit }).catch((err) =>
        console.error('Failed to save nesting settings:', err)
      );
    }, 1000);
    return () => clearTimeout(timer);
  }, [stripHeight, partSpacing, timeLimit, isMobile]);

  // Manage per-sheet SVG blob URL when switching Multi-Bin tabs
  useEffect(() => {
    if (selectedBin > 0 && nestingResult?.multiBinResult?.bins[selectedBin - 1]?.svgString) {
      const url = createSvgBlobUrl(nestingResult.multiBinResult.bins[selectedBin - 1].svgString!);
      setBinSvgUrl(url);
      return () => revokeSvgBlobUrl(url);
    }
    setBinSvgUrl(null);
    return undefined;
  }, [selectedBin, nestingResult]);

  const nestedInHolesCount = useMemo(
    () => (nestingResult?.placements || []).filter((p) => p.nestedInHoleOf !== undefined).length,
    [nestingResult]
  );

  // Filter only selected files for nesting
  const selectedFiles = files.filter((f) => f.selected !== false);

  // Active material tuple for querying & saving SQLite remnants
  const activeMaterialMeta = useMemo(() => {
    const batch = batchedNestingResults?.[selectedBatchIndex];
    if (batch) {
      return {
        group: batch.materialGroup,
        grade: batch.materialGrade,
        thickness: batch.materialThickness,
      };
    }
    const first = selectedFiles[0];
    if (first) {
      return {
        group: first.materialGroup || first.material?.name || '',
        grade: first.materialGrade || first.material?.grade || '',
        thickness: first.materialThickness || first.material?.thickness || 0,
      };
    }
    return { group: '', grade: '', thickness: 0 };
  }, [batchedNestingResults, selectedBatchIndex, selectedFiles]);

  const refreshSavedRemnants = useCallback(async () => {
    if (!activeMaterialMeta.group || !activeMaterialMeta.grade || activeMaterialMeta.thickness <= 0) {
      setSavedRemnants([]);
      return;
    }
    try {
      const list = await getRemnantsForMaterial(
        activeMaterialMeta.group,
        activeMaterialMeta.grade,
        activeMaterialMeta.thickness
      );
      setSavedRemnants(list);
    } catch (err) {
      console.warn('Could not load saved remnants:', err);
    }
  }, [activeMaterialMeta.group, activeMaterialMeta.grade, activeMaterialMeta.thickness]);

  useEffect(() => {
    refreshSavedRemnants();
  }, [refreshSavedRemnants]);

  const handleLoadSavedRemnants = () => {
    if (savedRemnants.length === 0) return;
    const existingSourceIds = new Set(
      assortedRows.map((r) => r.sourceRemnantId).filter(Boolean)
    );
    const additions: AssortedSheetRow[] = savedRemnants
      .filter((rem) => !existingSourceIds.has(rem.id))
      .map((rem) => ({
        id: `loaded_${rem.id}`,
        sourceRemnantId: rem.id,
        width: rem.width,
        widthDraft: String(rem.width),
        height: rem.height,
        heightDraft: String(rem.height),
        quantity: Math.max(1, rem.quantity),
        quantityDraft: String(Math.max(1, rem.quantity)),
        isRemnant: rem.is_remnant !== 0,
        label: rem.label,
      }));
    if (additions.length > 0) {
      setAssortedRows([...additions, ...assortedRows]);
    }
    setUseAssortedSheets(true);
    setEnableMultiBin(true);
  };

  // Live billing estimate for the active batch when remnant sheets were used
  const activeBatchRemnantBilling = useMemo(() => {
    const mb = nestingResult?.multiBinResult;
    if (!nestingResult || !mb || !(mb.remnantSheetsUsed && mb.remnantSheetsUsed > 0)) {
      return null;
    }
    const mat = materials.find(
      (m) =>
        m.name === activeMaterialMeta.group &&
        m.grade === activeMaterialMeta.grade &&
        m.thickness === activeMaterialMeta.thickness
    );
    if (!mat) return null;
    return computeAssortedMaterialBilling(
      nestingResult,
      mat,
      appSettings?.default_material_markup || 0,
      {
        discountRemnantForCustomer,
        scrapValuePercent: appSettings?.scrap_value_percent,
      }
    );
  }, [
    nestingResult,
    materials,
    activeMaterialMeta,
    appSettings,
    discountRemnantForCustomer,
  ]);

  // Estimated laser cutting-cost savings from verified Common-Line Cutting (`commonLineEnabled === true`)
  const activeCommonLineCutSavings = useMemo(() => {
    if (!nestingResult?.commonLineEnabled || !(nestingResult.sharedCutLengthMm && nestingResult.sharedCutLengthMm >= 100)) {
      return null;
    }
    const savedMeters = nestingResult.sharedCutLengthMm / 1000;
    const mat = materials.find(
      (m) =>
        m.name === activeMaterialMeta.group &&
        m.grade === activeMaterialMeta.grade &&
        m.thickness === activeMaterialMeta.thickness
    );
    const pricePerMeter = mat ? resolveCutPricePerMeter(mat, appSettings ?? undefined) : 0;
    const estimatedSavings = pricePerMeter > 0 ? Math.round(savedMeters * pricePerMeter) : 0;
    return {
      savedMeters,
      estimatedSavings,
    };
  }, [nestingResult, materials, activeMaterialMeta, appSettings]);

  const applySheetPreset = (height: number, width: number, multiBin: boolean) => {
    setStripHeight(height);
    setStripHeightDraft(String(height));
    setSheetWidth(width);
    setSheetWidthDraft(String(width));
    setEnableMultiBin(multiBin);
    if (!multiBin) {
      setUseAssortedSheets(false);
    }
  };

  const handleStartNesting = async () => {
    if (selectedFiles.length === 0) {
      setError(t.nesting.noFilesToNest);
      return;
    }

    const finalHeight = finalizeNumericDraft(stripHeightDraft, stripHeight || 1220, {
      min: 100,
      max: 20000,
    });
    const finalSpacing = finalizeNumericDraft(partSpacingDraft, partSpacing || 5, {
      min: 0,
      max: 100,
      integer: false,
    });
    const finalTime = finalizeNumericDraft(timeLimitDraft, timeLimit || 10, {
      min: 1,
      max: 600,
    });
    const finalWidth = finalizeNumericDraft(sheetWidthDraft, sheetWidth || 2440, {
      min: 200,
      max: 20000,
    });
    const finalCommonKerf = finalizeNumericDraft(commonLineKerfDraft, commonLineKerfMm || 0, {
      min: 0,
      max: 2,
      integer: false,
    });

    setStripHeight(finalHeight.value);
    setStripHeightDraft(finalHeight.draft);
    setPartSpacing(finalSpacing.value);
    setPartSpacingDraft(finalSpacing.draft);
    setTimeLimit(finalTime.value);
    setTimeLimitDraft(finalTime.draft);
    setSheetWidth(finalWidth.value);
    setSheetWidthDraft(finalWidth.draft);
    setCommonLineKerfMm(finalCommonKerf.value);
    setCommonLineKerfDraft(finalCommonKerf.draft);

    // Finalize assorted sheet row drafts if enabled
    let assortedPayload: { sheets: SheetSpec[]; allowStandardFallback: boolean } | undefined;
    if (useAssortedSheets && assortedRows.length > 0) {
      const normalizedRows = assortedRows.map((row) => {
        const w = finalizeNumericDraft(row.widthDraft, row.width || 1220, {
          min: 100,
          max: 20000,
        });
        const h = finalizeNumericDraft(row.heightDraft, row.height || 920, {
          min: 100,
          max: 20000,
        });
        const q = finalizeNumericDraft(row.quantityDraft, row.quantity || 1, {
          min: 1,
          max: 999,
        });
        return {
          ...row,
          width: w.value,
          widthDraft: w.draft,
          height: h.value,
          heightDraft: h.draft,
          quantity: q.value,
          quantityDraft: q.draft,
        };
      });
      setAssortedRows(normalizedRows);
      assortedPayload = {
        sheets: normalizedRows.map((r) => ({
          id: r.id,
          label: r.label,
          width: r.width,
          height: r.height,
          quantity: r.quantity,
          isRemnant: r.isRemnant,
        })),
        allowStandardFallback,
      };
    }

    setLoading(true);
    setError('');
    setSelectedBin(0);
    setRemnantSavedKey(null);
    setNestingResult(null, null);

    try {
      const batchedResult = await runNestingWorkflowWithBatching(
        selectedFiles,
        finalHeight.value,
        finalSpacing.value,
        finalTime.value,
        nestingMode,
        enableMultiBin || Boolean(assortedPayload) ? finalWidth.value : undefined,
        rotationMode,
        autoTechSpacing,
        assortedPayload,
        {
          enabled: enableCommonLine,
          kerfMm: finalCommonKerf.value,
        }
      );

      // Save all batches to store
      setBatchedNestingResults(batchedResult.batches);

      // Find first successful batch and display it
      const firstSuccess = batchedResult.batches.find(
        (b) => b.nestingResult.success && b.nestingResult.data
      );

      if (firstSuccess && firstSuccess.nestingResult.data) {
        setNestingResult(firstSuccess.nestingResult.data, firstSuccess.nestingResult.svgUrl || null);
        setSelectedBatchIndex(batchedResult.batches.indexOf(firstSuccess));
        setError('');
        if (isMobile) {
          // On Mobile, auto-sync updated sheet material costs immediately so users can switch
          // sheet presets and re-nest freely without navigating to Summary with stale pricing.
          await applyBatchesToQuote(batchedResult.batches);
        } else {
          setHasUnappliedNesting(true);
          setApplySuccess(false);
        }
      } else {
        setError(t.nesting.allBatchesFailed);
      }

      // Report partial failures
      const failed = batchedResult.batches.filter((b) => !b.nestingResult.success);
      if (failed.length > 0 && firstSuccess) {
        console.warn(`${failed.length} batch(es) failed:`, failed.map((b) => b.batchKey));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.nesting.nestingFailed);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveUsableRemnant = async (remWidth: number, remHeight: number) => {
    if (
      !activeMaterialMeta.group ||
      !activeMaterialMeta.grade ||
      activeMaterialMeta.thickness <= 0 ||
      remWidth < 300 ||
      remHeight < 100
    ) {
      return;
    }
    const key = `${Math.round(remWidth)}x${Math.round(remHeight)}`;
    setSavingRemnant(true);
    try {
      await saveMaterialRemnant({
        material_group: activeMaterialMeta.group,
        material_grade: activeMaterialMeta.grade,
        material_thickness: activeMaterialMeta.thickness,
        width: remWidth,
        height: remHeight,
        quantity: 1,
        is_remnant: true,
      });
      await refreshSavedRemnants();
      setRemnantSavedKey(key);
      setTimeout(() => {
        setRemnantSavedKey((prev) => (prev === key ? null : prev));
      }, 4000);
    } catch (err) {
      console.error('Failed to save remnant:', err);
      setError(err instanceof Error ? err.message : 'Failed to save remnant');
    } finally {
      setSavingRemnant(false);
    }
  };

  async function applyBatchesToQuote(
    batchesToApply: NonNullable<typeof batchedNestingResults>,
  ) {
    setApplying(true);
    try {
      const [settings, activeMaterials] = await Promise.all([
        getSettings(),
        materials.length > 0 ? Promise.resolve(materials) : getAllMaterials(),
      ]);
      setAppSettings(settings);
      if (materials.length === 0 && activeMaterials.length > 0) {
        setMaterials(activeMaterials);
      }
      const updatedMaterialCosts: typeof materialCostsByType = [];

      for (const batch of batchesToApply) {
        if (!batch.nestingResult.success || !batch.nestingResult.data) continue;

        const data = batch.nestingResult.data;

        // Find material from DB using batch's material info
        const batchMaterial = activeMaterials.find(
          (m) =>
            m.name === batch.materialGroup &&
            m.grade === batch.materialGrade &&
            m.thickness === batch.materialThickness
        );
        if (!batchMaterial) {
          console.warn(`Material not found for batch: ${batch.batchKey}`);
          continue;
        }

        const billing = computeAssortedMaterialBilling(
          data,
          batchMaterial,
          settings.default_material_markup || 0,
          {
            discountRemnantForCustomer,
            scrapValuePercent: settings.scrap_value_percent,
          }
        );

        updatedMaterialCosts.push({
          materialGroup: batch.materialGroup,
          grade: batch.materialGrade,
          thickness: batch.materialThickness,
          area: billing.billableAreaM2,
          costPerM2:
            billing.billableAreaM2 > 0
              ? Math.round((billing.totalMaterialCost / billing.billableAreaM2) * 100) / 100
              : 0,
          totalCost: billing.totalMaterialCost,
          stripWidth: data.stripWidth,
          stripHeight: data.stripHeight,
        });
      }

      if (updatedMaterialCosts.length > 0) {
        setMaterialCostsByType(updatedMaterialCosts);
      }
      setHasUnappliedNesting(false);
      setApplySuccess(true);
      setTimeout(() => setApplySuccess(false), 4000);
    } catch (err: any) {
      console.error('Failed to apply nesting to quote:', err);
      setError(err.message || t.nesting.failedApplyNesting);
    } finally {
      setApplying(false);
    }
  };

  const handleApplyToQuote = async () => {
    if (!batchedNestingResults || batchedNestingResults.length === 0) {
      if (!nestingResult) return;
      return;
    }
    await applyBatchesToQuote(batchedNestingResults);
  };

  const handleNext = async () => {
    if (isMobile && hasUnappliedNesting && batchedNestingResults && batchedNestingResults.length > 0) {
      await applyBatchesToQuote(batchedNestingResults);
    }
    navigate('/summary');
  };

  const handleBack = () => {
    navigate('/library');
  };

  const handleBatchSelect = (index: number) => {
    setSelectedBatchIndex(index);
    setSelectedBin(0);
    setRemnantSavedKey(null);
    const batch = batchedNestingResults?.[index];
    if (batch?.nestingResult.success && batch.nestingResult.data) {
      setNestingResult(batch.nestingResult.data, batch.nestingResult.svgUrl || null);
    }
  };

  // Package B: Active batch files & filename prefix for DXF export / MiniCAD open
  const activeBatch = batchedNestingResults?.[selectedBatchIndex];
  const activeBatchFiles = activeBatch?.files || selectedFiles;
  const activeMaterialPrefix = activeMaterialMeta.group
    ? `${activeMaterialMeta.group}_${activeMaterialMeta.grade || 'Std'}_${activeMaterialMeta.thickness || 0}mm`
    : 'Nesting';

  const activeDxfCommonLineMode: CommonLineExportMode = nestingResult?.commonLineEnabled
    ? commonLineExportMode
    : 'off';
  const activeDxfCommonLineKerf = nestingResult?.commonLineKerfMm ?? commonLineKerfMm;

  const handleExportCurrentSheetDxf = async () => {
    setExportMenuAnchor(null);
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'export_dxf' });
      return;
    }
    if (!nestingResult) return;
    try {
      setExportingDxf(true);
      const res = await exportActiveNestingSheetToDxf({
        nestingResult,
        selectedBin,
        batchFiles: activeBatchFiles,
        materialPrefix: activeMaterialPrefix,
        commonLineMode: activeDxfCommonLineMode,
        commonLineKerfMm: activeDxfCommonLineKerf,
      });
      if (!res.cancelled && res.path) {
        setExportFeedback({
          severity: 'success',
          message: t.nesting.exportDxfSuccess.replace('{path}', res.path),
        });
      }
    } catch (err) {
      setExportFeedback({
        severity: 'error',
        message: t.nesting.exportDxfFailed.replace(
          '{reason}',
          err instanceof Error ? err.message : String(err)
        ),
      });
    } finally {
      setExportingDxf(false);
    }
  };

  const handleExportAllSheetsFolder = async () => {
    setExportMenuAnchor(null);
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'export_dxf' });
      return;
    }
    if (!nestingResult) return;
    try {
      setExportingDxf(true);
      const res = await exportAllNestingSheetsToFolder({
        nestingResult,
        batchFiles: activeBatchFiles,
        materialPrefix: activeMaterialPrefix,
        commonLineMode: activeDxfCommonLineMode,
        commonLineKerfMm: activeDxfCommonLineKerf,
      });
      if (!res.cancelled && res.folder) {
        setExportFeedback({
          severity: 'success',
          message: t.nesting.exportDxfBatchSuccess
            .replace('{count}', String(res.count))
            .replace('{path}', res.folder),
        });
      }
    } catch (err) {
      setExportFeedback({
        severity: 'error',
        message: t.nesting.exportDxfFailed.replace(
          '{reason}',
          err instanceof Error ? err.message : String(err)
        ),
      });
    } finally {
      setExportingDxf(false);
    }
  };

  const handleExportCompositeDxf = async () => {
    setExportMenuAnchor(null);
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'export_dxf' });
      return;
    }
    if (!nestingResult) return;
    try {
      setExportingDxf(true);
      const res = await exportCompositeNestingToDxf({
        nestingResult,
        batchFiles: activeBatchFiles,
        materialPrefix: activeMaterialPrefix,
        commonLineMode: activeDxfCommonLineMode,
        commonLineKerfMm: activeDxfCommonLineKerf,
      });
      if (!res.cancelled && res.path) {
        setExportFeedback({
          severity: 'success',
          message: t.nesting.exportDxfSuccess.replace('{path}', res.path),
        });
      }
    } catch (err) {
      setExportFeedback({
        severity: 'error',
        message: t.nesting.exportDxfFailed.replace(
          '{reason}',
          err instanceof Error ? err.message : String(err)
        ),
      });
    } finally {
      setExportingDxf(false);
    }
  };

  const handleOpenInMiniCad = async () => {
    if (!nestingResult) return;
    try {
      setOpeningMiniCad(true);
      const { handoffId } = await prepareNestingSheetForMiniCad({
        nestingResult,
        selectedBin,
        batchFiles: activeBatchFiles,
        materialPrefix: activeMaterialPrefix,
        commonLineMode: activeDxfCommonLineMode,
        commonLineKerfMm: activeDxfCommonLineKerf,
      });
      navigate('/cad', { state: { cadOpenId: handoffId } });
    } catch (err) {
      setExportFeedback({
        severity: 'error',
        message: t.nesting.exportDxfFailed.replace(
          '{reason}',
          err instanceof Error ? err.message : String(err)
        ),
      });
    } finally {
      setOpeningMiniCad(false);
    }
  };

  const handleExportJobSheetPdf = async () => {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'export_jobsheet' });
      return;
    }
    if (!nestingResult) return;
    try {
      setExportingJobSheet(true);
      const saved = await generateAndSaveJobSheetPdf({
        files: selectedFiles,
        nestingResult,
        batchedNestingResults,
        quoteNumber: currentQuoteNumber || undefined,
        clientName: client?.name,
        materials,
      });
      if (saved) {
        setExportFeedback({
          severity: 'success',
          message: t.nesting.jobSheetExported,
        });
      }
    } catch (err) {
      setExportFeedback({
        severity: 'error',
        message: `Không thể xuất phiếu lệnh cắt: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setExportingJobSheet(false);
    }
  };

  if (selectedFiles.length === 0) {
    return (
      <Box>
        <Typography variant="h4" gutterBottom>
          {t.nesting.title}
        </Typography>
        <Alert severity="info" sx={{ mt: 2 }}>
          {t.nesting.noFilesToNest}
        </Alert>
        <Box sx={{ mt: 2 }}>
          <Button variant="outlined" startIcon={<ArrowBackIcon />} onClick={() => navigate('/upload')}>
            {t.common.back}
          </Button>
        </Box>
      </Box>
    );
  }

  // Active usable remnant dimensions (either the viewed sheet tab or overall best offcut)
  const mb = nestingResult?.multiBinResult;
  const activeViewedBin = selectedBin > 0 && mb ? mb.bins[selectedBin - 1] : null;
  const displayRemnantW = activeViewedBin
    ? activeViewedBin.usableRemnantWidth || 0
    : mb?.usableRemnantWidth || 0;
  const displayRemnantH = activeViewedBin
    ? activeViewedBin.height
    : mb?.usableRemnantHeight || nestingResult?.stripHeight || 0;
  const displayRemnantKey = `${Math.round(displayRemnantW)}x${Math.round(displayRemnantH)}`;

  const showMultiBinTabs = Boolean(
    mb && (mb.bins.length > 1 || mb.bins.some((b) => b.isRemnant))
  );
  const remnantDiscountPct = resolveRemnantChargePercent(appSettings?.scrap_value_percent);
  const currencySymbol = appSettings?.currency_symbol || '₫';
  const standardSizeLabel = `${Math.min(stripHeight, sheetWidth)}×${Math.max(stripHeight, sheetWidth)}`;

  if (isMobile) {
    const totalSheetsDisplay = mb ? mb.totalSheets : nestingResult ? 1 : 0;
    const utilDisplay = nestingResult ? `${(nestingResult.utilization * 100).toFixed(1)}%` : '—';
    const placedOrRemnantDisplay =
      displayRemnantW >= 300
        ? `${Math.round(displayRemnantW)}×${Math.round(displayRemnantH)}`
        : nestingResult
          ? `${nestingResult.itemsPlaced} ${isVi ? 'CT' : 'pcs'}`
          : `${timeLimit}s`;

    return (
      <Box data-testid="nesting-mobile-view" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, pb: 1 }}>
        {/* 1-Tap Standard Sheet Size Presets */}
        <Paper variant="outlined" sx={{ p: 1.25, borderRadius: 2.5, borderColor: '#E2E8F0' }}>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 0.75 }}>
            {t.nesting.sheetPresets}
          </Typography>
          <Box
            data-testid="nesting-mobile-sheet-presets"
            sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 0.75 }}
          >
            {SHEET_PRESETS.map((preset) => {
              const isActive =
                enableMultiBin === preset.multiBin &&
                stripHeight === preset.height &&
                sheetWidth === preset.width;
              return (
                <Button
                  key={preset.label}
                  size="small"
                  variant={isActive ? 'contained' : 'outlined'}
                  color={isActive ? 'primary' : 'inherit'}
                  disabled={loading}
                  onClick={() => applySheetPreset(preset.height, preset.width, preset.multiBin)}
                  sx={{
                    minHeight: 40,
                    px: 0.5,
                    borderRadius: 2,
                    fontWeight: 700,
                    fontSize: '0.74rem',
                    whiteSpace: 'nowrap',
                    borderColor: isActive ? 'primary.main' : '#CBD5E1',
                  }}
                >
                  {preset.label}
                </Button>
              );
            })}
          </Box>
        </Paper>

        {/* Compact 3-KPI Strip */}
        <Box
          data-testid="nesting-mobile-kpi-strip"
          sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 0.75 }}
        >
          <Paper variant="outlined" sx={{ p: 1, borderRadius: 2, textAlign: 'center', bgcolor: '#F8FAFC' }}>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontSize: '0.68rem' }}>
              {isVi ? 'Số tấm' : 'Sheets'}
            </Typography>
            <Typography variant="subtitle1" sx={{ fontWeight: 800, color: '#0F172A', lineHeight: 1.2 }}>
              {totalSheetsDisplay}
            </Typography>
          </Paper>
          <Paper variant="outlined" sx={{ p: 1, borderRadius: 2, textAlign: 'center', bgcolor: '#EFF6FF', borderColor: '#BFDBFE' }}>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontSize: '0.68rem' }}>
              {t.nesting.utilization}
            </Typography>
            <Typography variant="subtitle1" sx={{ fontWeight: 800, color: '#1D4ED8', lineHeight: 1.2 }}>
              {utilDisplay}
            </Typography>
          </Paper>
          <Paper variant="outlined" sx={{ p: 1, borderRadius: 2, textAlign: 'center', bgcolor: '#F8FAFC' }}>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontSize: '0.68rem' }} noWrap>
              {displayRemnantW >= 300 ? (isVi ? 'Đề-xê (mm)' : 'Remnant') : (isVi ? 'Đã xếp' : 'Placed')}
            </Typography>
            <Typography variant="subtitle2" sx={{ fontWeight: 800, color: '#0F172A', lineHeight: 1.3 }} noWrap>
              {placedOrRemnantDisplay}
            </Typography>
          </Paper>
        </Box>

        {error && (
          <Alert severity="error" onClose={() => setError('')} sx={{ py: 0.5 }}>
            {error}
          </Alert>
        )}

        {/* Batch Switcher (when > 1 material batch) */}
        {batchedNestingResults && batchedNestingResults.length > 1 && (
          <Box sx={{ display: 'flex', gap: 0.75, overflowX: 'auto', pb: 0.5 }}>
            {batchedNestingResults.map((batch, index) => (
              <Chip
                key={batch.batchKey}
                label={`${batch.materialGroup} ${batch.materialThickness}mm (${batch.files.length})`}
                color={selectedBatchIndex === index ? 'primary' : 'default'}
                variant={selectedBatchIndex === index ? 'filled' : 'outlined'}
                onClick={() => handleBatchSelect(index)}
                sx={{ flexShrink: 0, minHeight: 34, fontWeight: 600 }}
              />
            ))}
          </Box>
        )}

        {/* Multi-Bin Sheet Tabs */}
        {showMultiBinTabs && mb && (
          <Tabs
            value={selectedBin}
            onChange={(_, v) => setSelectedBin(v)}
            variant="scrollable"
            scrollButtons="auto"
            sx={{ borderBottom: 1, borderColor: 'divider', minHeight: 38 }}
          >
            <Tab label={t.nesting.fullStrip} value={0} sx={{ minHeight: 38, py: 0.5, fontSize: '0.78rem' }} />
            {mb.bins.map((bin, idx) => (
              <Tab
                key={idx}
                label={`${t.nesting.sheet} ${idx + 1} (${(bin.utilization * 100).toFixed(0)}%)`}
                value={idx + 1}
                sx={{ minHeight: 38, py: 0.5, fontSize: '0.78rem' }}
              />
            ))}
          </Tabs>
        )}

        {/* Zoomable SVG Nesting Viewport */}
        <Paper
          variant="outlined"
          sx={{
            borderRadius: 2.5,
            overflow: 'hidden',
            height: 300,
            display: 'flex',
            flexDirection: 'column',
            borderColor: '#CBD5E1',
          }}
        >
          <SvgViewer
            svgPath={selectedBin > 0 && binSvgUrl ? binSvgUrl : nestingSvgUrl || ''}
            showGrainIndicator={rotationMode === 'grain_locked'}
          />
        </Paper>

        {/* Material Cost Strip (STRICT Anti-DOM-Leak in Guest Mode) */}
        {materialCostsByType.length > 0 && (
          <Paper
            variant="outlined"
            sx={{ p: 1.25, borderRadius: 2, bgcolor: '#F8FAFC' }}
            data-testid="nesting-material-cost-strip"
          >
            {materialCostsByType.map((mc, idx) => (
              <Box
                key={idx}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 0.5,
                  py: 0.25,
                }}
              >
                <Typography variant="caption" sx={{ fontWeight: 700, color: '#334155' }}>
                  {mc.materialGroup} {mc.thickness}mm ({mc.area} m²)
                </Typography>
                {guestRestricted ? (
                  <GuestLockedPriceBadge compact testId="nesting-masked-material-cost" />
                ) : (
                  <Typography variant="body2" sx={{ fontWeight: 800, color: '#0F172A' }}>
                    {mc.totalCost.toLocaleString()} {currencySymbol}
                  </Typography>
                )}
              </Box>
            ))}
          </Paper>
        )}

        {/* Locked/Active Export Actions (2-column) */}
        {nestingResult && (
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1 }}>
            <Button
              size="small"
              variant="outlined"
              color={guestRestricted ? 'warning' : 'primary'}
              startIcon={
                guestRestricted ? (
                  <LockOutlinedIcon fontSize="small" />
                ) : exportingDxf ? (
                  <CircularProgress size={14} />
                ) : (
                  <DownloadIcon fontSize="small" />
                )
              }
              disabled={loading || exportingDxf}
              onClick={(e) => {
                if (isWebGuestRestricted()) {
                  openWebAuthModal({ initialTab: 'register', reason: 'export_dxf' });
                  return;
                }
                setExportMenuAnchor(e.currentTarget);
              }}
              data-testid="nesting-export-dxf-btn"
              sx={{ minHeight: 42, borderRadius: 2, fontWeight: 700, fontSize: '0.78rem' }}
            >
              {t.nesting.exportDxf}
            </Button>
            <Menu
              anchorEl={exportMenuAnchor}
              open={Boolean(exportMenuAnchor) && !guestRestricted}
              onClose={() => setExportMenuAnchor(null)}
            >
              <MenuItem onClick={handleExportCurrentSheetDxf}>{t.nesting.exportCurrentSheet}</MenuItem>
              {mb && mb.bins.length > 1 && (
                <MenuItem onClick={handleExportAllSheetsFolder}>{t.nesting.exportAllSheets}</MenuItem>
              )}
              {mb && mb.bins.length > 1 && (
                <MenuItem onClick={handleExportCompositeDxf}>{t.nesting.exportFullComposite}</MenuItem>
              )}
            </Menu>

            <Button
              size="small"
              variant="outlined"
              color={guestRestricted ? 'warning' : 'success'}
              startIcon={
                guestRestricted ? (
                  <LockOutlinedIcon fontSize="small" />
                ) : exportingJobSheet ? (
                  <CircularProgress size={14} />
                ) : (
                  <AssignmentOutlinedIcon fontSize="small" />
                )
              }
              disabled={loading || exportingJobSheet}
              onClick={handleExportJobSheetPdf}
              data-testid="nesting-export-jobsheet-btn"
              sx={{ minHeight: 42, borderRadius: 2, fontWeight: 700, fontSize: '0.78rem' }}
            >
              {t.nesting.exportJobSheet}
            </Button>
          </Box>
        )}

        {/* Collapsed-by-default Advanced Parameters Accordion (AssortedSheetsPanel hidden on < 768px) */}
        <Paper
          variant="outlined"
          data-testid="nesting-mobile-advanced-accordion"
          sx={{ borderRadius: 2, borderColor: '#E2E8F0', overflow: 'hidden' }}
        >
          <Button
            fullWidth
            color="inherit"
            onClick={() => setShowAdvancedParams((v) => !v)}
            startIcon={<TuneIcon fontSize="small" color="action" />}
            endIcon={showAdvancedParams ? <ExpandLessIcon /> : <ExpandMoreIcon />}
            sx={{
              minHeight: 44,
              justifyContent: 'space-between',
              px: 1.5,
              textTransform: 'none',
              fontWeight: 700,
              fontSize: '0.84rem',
              color: '#334155',
            }}
          >
            {isVi ? `Thông số nâng cao (${timeLimit}s)` : `Advanced Settings (${timeLimit}s)`}
          </Button>
          <Collapse in={showAdvancedParams}>
            <Box
              sx={{
                p: 1.5,
                pt: 1,
                borderTop: '1px solid #E2E8F0',
                display: 'flex',
                flexDirection: 'column',
                gap: 1.25,
              }}
            >
              <Box sx={{ display: 'grid', gridTemplateColumns: enableMultiBin ? '1fr 1fr' : '1fr', gap: 1 }}>
                <TextField
                  label={t.nesting.sheetHeight}
                  size="small"
                  value={stripHeightDraft}
                  onChange={(e) => {
                    const { draft, parsed } = parseNumericDraft(e.target.value, { min: 100, max: 20000 });
                    setStripHeightDraft(draft);
                    if (parsed !== null) setStripHeight(parsed);
                  }}
                  onBlur={() => {
                    const res = finalizeNumericDraft(stripHeightDraft, stripHeight || 1220, {
                      min: 100,
                      max: 20000,
                    });
                    setStripHeightDraft(res.draft);
                    setStripHeight(res.value);
                  }}
                  inputProps={{ inputMode: 'numeric' }}
                  fullWidth
                  disabled={loading}
                />
                {enableMultiBin && (
                  <TextField
                    label={t.nesting.sheetWidth}
                    size="small"
                    value={sheetWidthDraft}
                    onChange={(e) => {
                      const { draft, parsed } = parseNumericDraft(e.target.value, { min: 200, max: 20000 });
                      setSheetWidthDraft(draft);
                      if (parsed !== null) setSheetWidth(parsed);
                    }}
                    onBlur={() => {
                      const res = finalizeNumericDraft(sheetWidthDraft, sheetWidth || 2440, {
                        min: 200,
                        max: 20000,
                      });
                      setSheetWidthDraft(res.draft);
                      setSheetWidth(res.value);
                    }}
                    inputProps={{ inputMode: 'numeric' }}
                    fullWidth
                    disabled={loading}
                  />
                )}
              </Box>

              <FormControlLabel
                sx={{ m: 0 }}
                control={
                  <Switch
                    size="small"
                    checked={enableMultiBin}
                    onChange={(e) => setEnableMultiBin(e.target.checked)}
                    disabled={loading}
                  />
                }
                label={<Typography variant="caption">{t.nesting.enableMultiBin}</Typography>}
              />

              <FormControlLabel
                sx={{ m: 0 }}
                control={
                  <Switch
                    size="small"
                    color="error"
                    checked={enableCommonLine}
                    onChange={(e) => setEnableCommonLine(e.target.checked)}
                    disabled={loading}
                  />
                }
                label={<Typography variant="caption">{t.nesting.enableCommonLine}</Typography>}
              />

              {enableCommonLine && (
                <Alert
                  severity={activeMaterialMeta.thickness >= 8 ? 'warning' : 'info'}
                  sx={{ py: 0.4, px: 1, '& .MuiAlert-message': { fontSize: '0.72rem' } }}
                >
                  {activeMaterialMeta.thickness >= 8
                    ? t.nesting.commonLineThickWarning.replace(
                        '{thickness}',
                        String(activeMaterialMeta.thickness)
                      )
                    : t.nesting.commonLineSafetyInfo}
                </Alert>
              )}

              <FormControl fullWidth size="small">
                <InputLabel>{t.nesting.rotationMode}</InputLabel>
                <Select
                  value={rotationMode}
                  label={t.nesting.rotationMode}
                  onChange={(e) => setRotationMode(e.target.value as RotationMode)}
                  disabled={loading}
                >
                  <MenuItem value="auto">{t.nesting.rotAuto}</MenuItem>
                  <MenuItem value="grain_locked">{t.nesting.rotGrainLocked}</MenuItem>
                  <MenuItem value="orthogonal">{t.nesting.rotOrthogonal}</MenuItem>
                  <MenuItem value="fine_15deg">{t.nesting.rotFine15}</MenuItem>
                  <MenuItem value="continuous">{t.nesting.rotContinuous}</MenuItem>
                  <MenuItem value="none">{t.nesting.rotNone}</MenuItem>
                </Select>
              </FormControl>

              <TextField
                label={t.nesting.timeLimitSecs}
                size="small"
                value={timeLimitDraft}
                onChange={(e) => {
                  const { draft, parsed } = parseNumericDraft(e.target.value, { min: 1, max: 600 });
                  setTimeLimitDraft(draft);
                  if (parsed !== null) setTimeLimit(parsed);
                }}
                onBlur={() => {
                  const res = finalizeNumericDraft(timeLimitDraft, timeLimit || 8, {
                    min: 1,
                    max: 600,
                  });
                  setTimeLimitDraft(res.draft);
                  setTimeLimit(res.value);
                }}
                inputProps={{ inputMode: 'numeric' }}
                fullWidth
                disabled={loading}
                helperText={
                  isVi
                    ? 'Mặc định 8s trên điện thoại để chạy nhanh & mát máy'
                    : 'Defaults to 8s on mobile for fast execution'
                }
              />
            </Box>
          </Collapse>
        </Paper>

        {/* Sticky Bottom Action Bar */}
        <MobileStickyActionBar>
          <Box sx={{ display: 'flex', gap: 0.75, alignItems: 'center' }}>
            <Button
              variant="outlined"
              color="inherit"
              onClick={handleBack}
              sx={{ minHeight: 44, minWidth: 44, px: 1.25, borderRadius: 2, flexShrink: 0 }}
              aria-label={t.common.back}
            >
              <ArrowBackIcon fontSize="small" />
            </Button>

            <Button
              variant={nestingSvgUrl ? 'outlined' : 'contained'}
              color="primary"
              onClick={handleStartNesting}
              disabled={loading || applying}
              startIcon={loading || applying ? <CircularProgress size={16} color="inherit" /> : <PlayArrowIcon />}
              data-testid="nesting-mobile-run-btn"
              sx={{ flex: 1, minHeight: 44, fontWeight: 800, borderRadius: 2, fontSize: '0.84rem', whiteSpace: 'nowrap' }}
            >
              {loading
                ? isVi
                  ? 'Đang xếp...'
                  : 'Nesting...'
                : nestingResult
                  ? isVi
                    ? 'Xếp lại'
                    : 'Re-nest'
                  : isVi
                    ? 'Chạy xếp phôi'
                    : 'Run Nesting'}
            </Button>

            {nestingSvgUrl && (
              <Button
                variant="contained"
                color="success"
                endIcon={<ArrowForwardIcon />}
                disabled={loading || applying}
                onClick={() => void handleNext()}
                data-testid="nesting-mobile-next-btn"
                sx={{ flex: 1.15, minHeight: 44, fontWeight: 800, borderRadius: 2, fontSize: '0.86rem', whiteSpace: 'nowrap' }}
              >
                {isVi ? 'Tổng kết' : 'Summary'}
              </Button>
            )}
          </Box>
        </MobileStickyActionBar>

        <Snackbar
          open={Boolean(exportFeedback)}
          autoHideDuration={4000}
          onClose={() => setExportFeedback(null)}
          data-testid="nesting-mobile-snackbar"
          {...getMobileSafeSnackbarProps(true)}
        >
          {exportFeedback ? (
            <Alert severity={exportFeedback.severity} onClose={() => setExportFeedback(null)} variant="filled">
              {exportFeedback.message}
            </Alert>
          ) : undefined}
        </Snackbar>
      </Box>
    );
  }

  return (
    <Box sx={{ height: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1, flexShrink: 0 }}>
        <Typography variant="h4">{t.nesting.title}</Typography>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <SmartHintTooltip hintId="nesting.back" placement="bottom">
            <Button variant="outlined" startIcon={<ArrowBackIcon />} onClick={handleBack}>
              {t.common.back}
            </Button>
          </SmartHintTooltip>
          {nestingSvgUrl && (
            <SmartHintTooltip hintId="nesting.continueSummary" placement="bottom">
              <Button variant="contained" endIcon={<ArrowForwardIcon />} onClick={handleNext}>
                {t.common.next}
              </Button>
            </SmartHintTooltip>
          )}
        </Box>
      </Box>

      <Box
        sx={{
          display: 'flex',
          flexDirection: { xs: 'column', md: 'row' },
          gap: { xs: 1.5, xl: 2 },
          flex: 1,
          minHeight: 0,
          overflow: { xs: 'auto', md: 'hidden' },
        }}
      >
        {/* Left: Streamlined HMI Controls (Progressive Disclosure + Sticky Action Footer) */}
        <Paper
          sx={{
            width: { xs: '100%', md: 295, lg: 315, xl: 345 },
            maxHeight: { xs: '42vh', md: 'none' },
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            overflow: 'hidden',
          }}
        >
          {/* Scrollable Parameter Body */}
          <Box
            sx={{
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              p: { xs: 1.25, xl: 1.75 },
              display: 'flex',
              flexDirection: 'column',
              gap: 1.25,
            }}
          >
            <Typography variant="subtitle1" fontWeight="bold" sx={{ lineHeight: 1.2 }}>
              {t.nesting.nestingParameters}
            </Typography>

            {/* Tier 1A: 1-Click Standard Sheet Size Presets */}
            <SmartHintTooltip hintId="nesting.sheetPresets" placement="right">
              <Box>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
                  {t.nesting.sheetPresets}
                </Typography>
                <Box sx={{ display: 'flex', gap: 0.6, flexWrap: 'wrap' }}>
                  {SHEET_PRESETS.map((preset) => {
                    const isActive =
                      !useAssortedSheets &&
                      enableMultiBin === preset.multiBin &&
                      stripHeight === preset.height &&
                      sheetWidth === preset.width;
                    return (
                      <Chip
                        key={preset.label}
                        label={preset.label}
                        size="small"
                        color={isActive ? 'primary' : 'default'}
                        variant={isActive ? 'filled' : 'outlined'}
                        onClick={() => applySheetPreset(preset.height, preset.width, preset.multiBin)}
                        disabled={loading}
                      />
                    );
                  })}
                  <Chip
                    label={t.nesting.customCoil}
                    size="small"
                    color={!enableMultiBin && !useAssortedSheets && stripHeight === 6000 ? 'primary' : 'default'}
                    variant={!enableMultiBin && !useAssortedSheets && stripHeight === 6000 ? 'filled' : 'outlined'}
                    onClick={() => applySheetPreset(6000, sheetWidth, false)}
                    disabled={loading}
                  />
                </Box>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                  {useAssortedSheets
                    ? `Đa khổ / Đề-xê (${assortedRows.length} loại phôi)`
                    : enableMultiBin
                    ? `Khổ tấm: ${stripHeight} × ${sheetWidth} mm (Cắt nhiều tấm)`
                    : `Dải cuộn: cao ${stripHeight} mm`}
                </Typography>
              </Box>
            </SmartHintTooltip>

            {/* Tier 1B: Odd Sheets / Remnants Toggle */}
            <AssortedSheetsPanel
              enabled={useAssortedSheets}
              onToggleEnabled={(checked) => {
                setUseAssortedSheets(checked);
                if (checked) setEnableMultiBin(true);
              }}
              rows={assortedRows}
              onChangeRows={setAssortedRows}
              allowStandardFallback={allowStandardFallback}
              onToggleFallback={setAllowStandardFallback}
              savedRemnants={savedRemnants}
              onLoadSavedRemnants={handleLoadSavedRemnants}
              standardSizeLabel={standardSizeLabel}
              disabled={loading}
            />

            {/* Tier 1C: Unified Optimization Speed / Quality Preset */}
            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
                {t.nesting.optimizationMode}
              </Typography>
              <SmartHintTooltip hintId="nesting.optimizationMode" wrapDisabled fullWidth placement="right">
                <ToggleButtonGroup
                  exclusive
                  fullWidth
                  size="small"
                  value={nestingMode}
                  disabled={loading}
                  onChange={(_, val: 'quick' | 'production' | null) => {
                    if (!val) return;
                    setNestingMode(val);
                    const presetSecs = val === 'production' ? 60 : 10;
                    setTimeLimit(presetSecs);
                    setTimeLimitDraft(String(presetSecs));
                  }}
                >
                  <ToggleButton value="quick" sx={{ py: 0.45, fontSize: '0.76rem', textTransform: 'none' }}>
                    Nhanh (~10s)
                  </ToggleButton>
                  <ToggleButton value="production" sx={{ py: 0.45, fontSize: '0.76rem', textTransform: 'none' }}>
                    Tối ưu kỹ (~60s)
                  </ToggleButton>
                </ToggleButtonGroup>
              </SmartHintTooltip>
            </Box>

            {/* Tier 1D: Shop-Floor Sheet Grain / Rotation Presets */}
            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
                Hướng tôn / Góc xoay
              </Typography>
              <SmartHintTooltip hintId="nesting.rotationMode" wrapDisabled fullWidth placement="right">
                <ToggleButtonGroup
                  exclusive
                  fullWidth
                  size="small"
                  value={
                    rotationMode === 'auto' ||
                    rotationMode === 'grain_locked' ||
                    rotationMode === 'orthogonal'
                      ? rotationMode
                      : null
                  }
                  disabled={loading}
                  onChange={(_, val: RotationMode | null) => {
                    if (val) setRotationMode(val);
                  }}
                >
                  <ToggleButton value="auto" sx={{ py: 0.45, fontSize: '0.75rem', textTransform: 'none' }}>
                    Tự động
                  </ToggleButton>
                  <ToggleButton value="grain_locked" sx={{ py: 0.45, fontSize: '0.75rem', textTransform: 'none' }}>
                    Theo thớ
                  </ToggleButton>
                  <ToggleButton value="orthogonal" sx={{ py: 0.45, fontSize: '0.75rem', textTransform: 'none' }}>
                    Vuông 90°
                  </ToggleButton>
                </ToggleButtonGroup>
              </SmartHintTooltip>
              {rotationMode !== 'auto' &&
                rotationMode !== 'grain_locked' &&
                rotationMode !== 'orthogonal' && (
                  <Typography variant="caption" color="primary" sx={{ display: 'block', mt: 0.4 }}>
                    Đang dùng góc nâng cao:{' '}
                    {rotationMode === 'fine_15deg'
                      ? t.nesting.rotFine15
                      : rotationMode === 'continuous'
                      ? t.nesting.rotContinuous
                      : t.nesting.rotNone}
                  </Typography>
                )}
            </Box>

            {/* Tier 1E: Phase 3 Opt-In Selective Common-Line Cutting (Co-Edge) */}
            <Box
              sx={{
                border: '1px solid',
                borderColor: enableCommonLine ? 'error.light' : 'divider',
                borderRadius: 1,
                p: 1,
                bgcolor: enableCommonLine ? 'rgba(220, 38, 38, 0.04)' : 'transparent',
              }}
            >
              <SmartHintTooltip hintId="nesting.coEdge" wrapDisabled fullWidth placement="right">
                <FormControlLabel
                  sx={{ m: 0, width: '100%', justifyContent: 'space-between' }}
                  labelPlacement="start"
                  control={
                    <Switch
                      size="small"
                      color="error"
                      checked={enableCommonLine}
                      onChange={(e) => setEnableCommonLine(e.target.checked)}
                      disabled={loading}
                      inputProps={{ 'aria-label': t.nesting.enableCommonLine }}
                    />
                  }
                  label={
                    <Box>
                      <Typography variant="caption" fontWeight={700} sx={{ display: 'block', lineHeight: 1.25 }}>
                        {t.nesting.enableCommonLine}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.68rem', display: 'block' }}>
                        {t.nesting.commonLineSubtitle}
                      </Typography>
                    </Box>
                  }
                />
              </SmartHintTooltip>

              <Collapse in={enableCommonLine}>
                <Box sx={{ mt: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
                  <Alert
                    severity={activeMaterialMeta.thickness >= 8 ? 'warning' : 'info'}
                    sx={{ py: 0.35, px: 1, '& .MuiAlert-message': { fontSize: '0.72rem', lineHeight: 1.35 } }}
                  >
                    {activeMaterialMeta.thickness >= 8
                      ? t.nesting.commonLineThickWarning.replace(
                          '{thickness}',
                          String(activeMaterialMeta.thickness)
                        )
                      : t.nesting.commonLineSafetyInfo}
                  </Alert>

                  <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1.6fr', gap: 0.75 }}>
                    <TextField
                      label={t.nesting.commonLineKerfMm}
                      size="small"
                      value={commonLineKerfDraft}
                      onChange={(e) => {
                        const { draft, parsed } = parseNumericDraft(e.target.value, {
                          min: 0,
                          max: 2,
                          integer: false,
                        });
                        setCommonLineKerfDraft(draft);
                        if (parsed !== null) setCommonLineKerfMm(parsed);
                      }}
                      onBlur={() => {
                        const res = finalizeNumericDraft(commonLineKerfDraft, commonLineKerfMm || 0, {
                          min: 0,
                          max: 2,
                          integer: false,
                        });
                        setCommonLineKerfDraft(res.draft);
                        setCommonLineKerfMm(res.value);
                      }}
                      inputProps={{ inputMode: 'decimal' }}
                      disabled={loading}
                    />
                    <FormControl size="small" fullWidth>
                      <InputLabel>{t.nesting.commonLineDxfMode}</InputLabel>
                      <Select
                        value={commonLineExportMode}
                        label={t.nesting.commonLineDxfMode}
                        onChange={(e) =>
                          setCommonLineExportMode(e.target.value as CommonLineExportMode)
                        }
                        disabled={loading}
                      >
                        <MenuItem value="deduplicated">{t.nesting.commonLineDxfDeduplicated}</MenuItem>
                        <MenuItem value="cypcut_raw">{t.nesting.commonLineDxfCypCutRaw}</MenuItem>
                      </Select>
                    </FormControl>
                  </Box>
                </Box>
              </Collapse>
            </Box>

            {/* Tier 2: Progressive Disclosure — Advanced Technical Parameters */}
            <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
              <SmartHintTooltip hintId="nesting.advancedSettings" fullWidth placement="right">
                <Button
                  fullWidth
                  size="small"
                  color="inherit"
                  onClick={() => setShowAdvancedParams((v) => !v)}
                  startIcon={<TuneIcon fontSize="small" color="action" />}
                  endIcon={showAdvancedParams ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                  sx={{
                    justifyContent: 'space-between',
                    px: 1.25,
                    py: 0.6,
                    textTransform: 'none',
                    fontSize: '0.8rem',
                    color: 'text.secondary',
                  }}
                >
                  Thông số kỹ thuật nâng cao
                </Button>
              </SmartHintTooltip>
              <Collapse in={showAdvancedParams}>
                <Box
                  sx={{
                    p: 1.25,
                    pt: 0.5,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1.25,
                    borderTop: '1px solid',
                    borderColor: 'divider',
                  }}
                >
                  <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.7rem', lineHeight: 1.3 }}>
                    {useAssortedSheets
                      ? allowStandardFallback
                        ? 'Khổ chuẩn dùng để tự bù khi hết phôi lẻ / đề-xê:'
                        : 'Khổ chuẩn tham chiếu (đang tắt tự bù — chỉ xếp trên phôi lẻ):'
                      : enableMultiBin
                        ? 'Khổ tấm chuẩn tùy chỉnh (ngoài 3 nút nhanh phía trên):'
                        : 'Khổ rộng dải cuộn (mm):'}
                  </Typography>
                  <Box
                    sx={{
                      display: 'grid',
                      gridTemplateColumns: enableMultiBin ? '1fr 1fr' : '1fr',
                      gap: 1,
                      opacity: useAssortedSheets && !allowStandardFallback ? 0.65 : 1,
                    }}
                  >
                    <TextField
                      label={t.nesting.sheetHeight}
                      size="small"
                      value={stripHeightDraft}
                      onChange={(e) => {
                        const { draft, parsed } = parseNumericDraft(e.target.value, { min: 100, max: 20000 });
                        setStripHeightDraft(draft);
                        if (parsed !== null) setStripHeight(parsed);
                      }}
                      onBlur={() => {
                        const res = finalizeNumericDraft(stripHeightDraft, stripHeight || 1220, {
                          min: 100,
                          max: 20000,
                        });
                        setStripHeightDraft(res.draft);
                        setStripHeight(res.value);
                      }}
                      inputProps={{ inputMode: 'numeric' }}
                      fullWidth
                      disabled={loading}
                    />
                    {enableMultiBin && (
                      <TextField
                        label={t.nesting.sheetWidth}
                        size="small"
                        value={sheetWidthDraft}
                        onChange={(e) => {
                          const { draft, parsed } = parseNumericDraft(e.target.value, {
                            min: 200,
                            max: 20000,
                          });
                          setSheetWidthDraft(draft);
                          if (parsed !== null) setSheetWidth(parsed);
                        }}
                        onBlur={() => {
                          const res = finalizeNumericDraft(sheetWidthDraft, sheetWidth || 2440, {
                            min: 200,
                            max: 20000,
                          });
                          setSheetWidthDraft(res.draft);
                          setSheetWidth(res.value);
                        }}
                        inputProps={{ inputMode: 'numeric' }}
                        fullWidth
                        disabled={loading}
                      />
                    )}
                  </Box>

                  <Box>
                    <FormControlLabel
                      sx={{ m: 0 }}
                      control={
                        <Switch
                          size="small"
                          checked={enableMultiBin}
                          onChange={(e) => {
                            setEnableMultiBin(e.target.checked);
                            if (!e.target.checked) setUseAssortedSheets(false);
                          }}
                          disabled={loading}
                        />
                      }
                      label={<Typography variant="caption">{t.nesting.enableMultiBin}</Typography>}
                    />
                    {useAssortedSheets && (
                      <Typography variant="caption" color="warning.dark" sx={{ display: 'block', fontSize: '0.68rem', pl: 0.5 }}>
                        Đang dùng Phôi lẻ / Đề-xê — tắt mục này sẽ tắt chế độ phôi lẻ.
                      </Typography>
                    )}
                  </Box>

                  <FormControlLabel
                    sx={{ m: 0 }}
                    control={
                      <Switch
                        size="small"
                        checked={autoTechSpacing}
                        onChange={(e) => setAutoTechSpacing(e.target.checked)}
                        disabled={loading}
                      />
                    }
                    label={<Typography variant="caption">{t.nesting.autoTechSpacing}</Typography>}
                  />

                  {!autoTechSpacing && (
                    <TextField
                      label={t.nesting.partSpacingMm}
                      size="small"
                      value={partSpacingDraft}
                      onChange={(e) => {
                        const { draft, parsed } = parseNumericDraft(e.target.value, {
                          min: 0,
                          max: 100,
                          integer: false,
                        });
                        setPartSpacingDraft(draft);
                        if (parsed !== null) setPartSpacing(parsed);
                      }}
                      onBlur={() => {
                        const res = finalizeNumericDraft(partSpacingDraft, partSpacing || 5, {
                          min: 0,
                          max: 100,
                          integer: false,
                        });
                        setPartSpacingDraft(res.draft);
                        setPartSpacing(res.value);
                      }}
                      fullWidth
                      disabled={loading}
                    />
                  )}

                  <FormControl fullWidth size="small">
                    <InputLabel>{t.nesting.rotationMode}</InputLabel>
                    <Select
                      value={rotationMode}
                      label={t.nesting.rotationMode}
                      onChange={(e) => setRotationMode(e.target.value as RotationMode)}
                      disabled={loading}
                    >
                      <MenuItem value="auto">{t.nesting.rotAuto}</MenuItem>
                      <MenuItem value="grain_locked">{t.nesting.rotGrainLocked}</MenuItem>
                      <MenuItem value="orthogonal">{t.nesting.rotOrthogonal}</MenuItem>
                      <MenuItem value="fine_15deg">{t.nesting.rotFine15}</MenuItem>
                      <MenuItem value="continuous">{t.nesting.rotContinuous}</MenuItem>
                      <MenuItem value="none">{t.nesting.rotNone}</MenuItem>
                    </Select>
                  </FormControl>

                  <TextField
                    label={t.nesting.timeLimitSecs}
                    size="small"
                    value={timeLimitDraft}
                    onChange={(e) => {
                      const { draft, parsed } = parseNumericDraft(e.target.value, { min: 1, max: 600 });
                      setTimeLimitDraft(draft);
                      if (parsed !== null) setTimeLimit(parsed);
                    }}
                    onBlur={() => {
                      const res = finalizeNumericDraft(timeLimitDraft, timeLimit || 10, {
                        min: 1,
                        max: 600,
                      });
                      setTimeLimitDraft(res.draft);
                      setTimeLimit(res.value);
                    }}
                    inputProps={{ inputMode: 'numeric' }}
                    fullWidth
                    disabled={loading}
                    helperText={t.nesting.timeLimitHelper}
                  />
                </Box>
              </Collapse>
            </Box>

            {/* Collapsible Files in Job List */}
            <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
              <Button
                fullWidth
                size="small"
                color="inherit"
                onClick={() => setShowPartList((v) => !v)}
                endIcon={showPartList ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                sx={{
                  justifyContent: 'space-between',
                  px: 1.25,
                  py: 0.6,
                  textTransform: 'none',
                  fontSize: '0.8rem',
                  color: 'text.secondary',
                }}
              >
                {t.nesting.filesToNest} ({selectedFiles.length})
              </Button>
              <Collapse in={showPartList}>
                <Box sx={{ px: 1.25, pb: 0.75, borderTop: '1px solid', borderColor: 'divider' }}>
                  <List dense disablePadding>
                    {selectedFiles.map((file) => (
                      <ListItem key={file.id} disableGutters sx={{ py: 0.25 }}>
                        <ListItemText
                          primary={
                            <Typography variant="caption" fontWeight={500} noWrap display="block">
                              {file.name}
                            </Typography>
                          }
                          secondary={
                            <Typography variant="caption" color="text.secondary">
                              {t.nesting.quantity}: {file.quantity}
                            </Typography>
                          }
                        />
                      </ListItem>
                    ))}
                  </List>
                </Box>
              </Collapse>
            </Box>

            {error && (
              <Alert severity="error" onClose={() => setError('')} sx={{ py: 0.5 }}>
                {error}
              </Alert>
            )}
          </Box>

          {/* Sticky Bottom Action Footer — Always Visible Without Scrolling */}
          <Box
            sx={{
              flexShrink: 0,
              p: { xs: 1.25, xl: 1.5 },
              borderTop: '1px solid',
              borderColor: 'divider',
              bgcolor: 'background.paper',
              display: 'flex',
              flexDirection: 'column',
              gap: 1,
            }}
          >
            {/* Remnant customer discount box (only when remnants used) */}
            {nestingResult && mb && (mb.remnantSheetsUsed || 0) > 0 && (
              <Box
                sx={{
                  p: 0.75,
                  bgcolor: '#fff8e1',
                  border: '1px solid #ffe082',
                  borderRadius: 1,
                }}
              >
                <Typography variant="caption" color="#e65100" fontWeight={600} sx={{ display: 'block' }}>
                  {t.nesting.remnantSheetsUsedSummary
                    .replace('{remnants}', String(mb.remnantSheetsUsed || 0))
                    .replace('{remnantArea}', ((mb.remnantAreaMm2 || 0) / 1_000_000).toFixed(2))
                    .replace(
                      '{standard}',
                      String(Math.max(0, mb.totalSheets - (mb.remnantSheetsUsed || 0)))
                    )
                    .replace('{standardArea}', ((mb.standardAreaMm2 || 0) / 1_000_000).toFixed(2))}
                </Typography>

                <FormControlLabel
                  sx={{ mt: 0.25, mb: 0, ml: -0.5 }}
                  control={
                    <Checkbox
                      size="small"
                      color="warning"
                      checked={discountRemnantForCustomer}
                      onChange={(e) => {
                        setDiscountRemnantForCustomer(e.target.checked);
                        setHasUnappliedNesting(true);
                      }}
                    />
                  }
                  label={
                    <Typography variant="caption">
                      {t.nesting.discountRemnantForCustomer.replace(
                        '{percent}',
                        String(remnantDiscountPct)
                      )}
                    </Typography>
                  }
                />

                {!guestRestricted &&
                  !discountRemnantForCustomer &&
                  activeBatchRemnantBilling &&
                  activeBatchRemnantBilling.workshopRemnantSavings > 0 && (
                    <Typography variant="caption" color="success.dark" sx={{ display: 'block' }}>
                      {t.nesting.workshopRemnantSavingsNote.replace(
                        '{amount}',
                        `${activeBatchRemnantBilling.workshopRemnantSavings.toLocaleString()} ${currencySymbol}`
                      )}
                    </Typography>
                  )}
              </Box>
            )}

            {/* Compact Material Cost Impact Strip */}
            {materialCostsByType.length > 0 && (
              <Box
                sx={{ px: 1, py: 0.6, bgcolor: 'grey.50', borderRadius: 1 }}
                data-testid="nesting-material-cost-strip"
              >
                {materialCostsByType.map((mc, idx) => (
                  <Typography
                    key={idx}
                    variant="caption"
                    component="div"
                    sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0.5, my: 0.25 }}
                  >
                    <strong>{mc.materialGroup} {mc.thickness}mm:</strong>{' '}
                    {guestRestricted ? (
                      <GuestLockedPriceBadge compact testId="nesting-masked-material-cost" />
                    ) : (
                      <>
                        {mc.totalCost.toLocaleString()} {currencySymbol}
                      </>
                    )}{' '}
                    <Box component="span" sx={{ color: 'text.secondary' }}>
                      ({mc.area} m²)
                    </Box>
                  </Typography>
                ))}
              </Box>
            )}

            <SmartHintTooltip hintId="nesting.recalculate" wrapDisabled fullWidth placement="right">
              <Button
                variant="contained"
                color="primary"
                fullWidth
                onClick={handleStartNesting}
                disabled={loading}
                startIcon={loading ? <CircularProgress size={18} color="inherit" /> : <PlayArrowIcon />}
              >
                {loading
                  ? t.nesting.processing
                  : nestingResult
                  ? t.nesting.recalculate
                  : t.nesting.runNesting}
              </Button>
            </SmartHintTooltip>

            {/* Smart Apply Sync State */}
            {nestingResult && nestingSvgUrl && (
              hasUnappliedNesting ? (
                <SmartHintTooltip hintId="nesting.updateQuotePrices" wrapDisabled fullWidth placement="right">
                  <Button
                    variant="contained"
                    color="success"
                    fullWidth
                    onClick={handleApplyToQuote}
                    disabled={applying}
                    startIcon={applying ? <CircularProgress size={18} color="inherit" /> : <SaveIcon />}
                  >
                    {applying ? t.nesting.applying : 'Cập nhật giá vào báo giá'}
                  </Button>
                </SmartHintTooltip>
              ) : (
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 0.5,
                    py: 0.5,
                    px: 1,
                    borderRadius: 1,
                    bgcolor: 'rgba(46, 125, 50, 0.08)',
                    color: 'success.dark',
                  }}
                >
                  <CheckCircleOutlineIcon sx={{ fontSize: 16 }} />
                  <Typography variant="caption" fontWeight={600}>
                    {applySuccess ? t.nesting.appliedSuccess : 'Đã đồng bộ giá vào báo giá'}
                  </Typography>
                </Box>
              )
            )}
          </Box>
        </Paper>

        {/* Right: Clean HMI Nesting Viewport + Actions */}
        <Paper
          sx={{
            flex: 1,
            minWidth: 0,
            minHeight: { xs: 360, md: 0 },
            p: { xs: 1.25, xl: 1.75 },
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {/* Unified Header Row: KPI Summary Left + Export Actions Right (no duplicate page title) */}
          {nestingResult && (
            <Box
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                mb: 1,
                gap: 1,
                flexWrap: 'wrap',
                flexShrink: 0,
              }}
            >
              {/* KPI Chips */}
              <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', alignItems: 'center' }}>
                <Chip
                  label={`${t.nesting.utilization}: ${(nestingResult.utilization * 100).toFixed(1)}%`}
                  color="primary"
                  size="small"
                  sx={{ fontWeight: 600 }}
                />
                <Chip
                  label={`${nestingResult.itemsPlaced} chi tiết`}
                  size="small"
                  variant="outlined"
                />
                <Chip
                  label={`${nestingResult.stripWidth.toFixed(0)} × ${nestingResult.stripHeight.toFixed(0)} mm`}
                  size="small"
                  variant="outlined"
                />
                {batchedNestingResults && batchedNestingResults[selectedBatchIndex] && (
                  <Chip
                    label={`${batchedNestingResults[selectedBatchIndex].materialGroup} ${batchedNestingResults[selectedBatchIndex].materialGrade} ${batchedNestingResults[selectedBatchIndex].materialThickness}mm`}
                    size="small"
                    color="secondary"
                  />
                )}
                {batchedNestingResults && batchedNestingResults.length > 1 && (
                  <Chip
                    label={`${batchedNestingResults.length} ${t.nesting.batches}`}
                    size="small"
                    color="primary"
                    variant="outlined"
                  />
                )}
                {rotationMode === 'grain_locked' && (
                  <Chip
                    icon={<SwapHorizIcon />}
                    label="Theo thớ (0°/180°)"
                    size="small"
                    color="warning"
                    variant="outlined"
                  />
                )}
                {nestedInHolesCount > 0 && (
                  <Chip
                    label={`${nestedInHolesCount} ${t.nesting.nestedInHoles}`}
                    color="success"
                    size="small"
                    variant="outlined"
                  />
                )}
                {(nestingResult.pairedItemsCount || 0) > 0 && (
                  <Chip
                    label={`${nestingResult.pairedItemsCount} ${t.nesting.pairedItems}`}
                    color="info"
                    size="small"
                    variant="outlined"
                  />
                )}
                {(nestingResult.sharedCutLengthMm || 0) >= 100 && (
                  <Tooltip
                    title={
                      activeCommonLineCutSavings && activeCommonLineCutSavings.estimatedSavings > 0
                        ? t.nesting.commonLineSavedCostLabel.replace(
                            '{amount}',
                            `${activeCommonLineCutSavings.estimatedSavings.toLocaleString()} ${currencySymbol}`
                          )
                        : ''
                    }
                  >
                    <Chip
                      label={
                        nestingResult.commonLineEnabled
                          ? t.nesting.commonLineSavedCutLabel.replace(
                              '{meters}',
                              ((nestingResult.sharedCutLengthMm || 0) / 1000).toFixed(2)
                            )
                          : `${t.nesting.coEdge}: ${((nestingResult.sharedCutLengthMm || 0) / 1000).toFixed(1)}m`
                      }
                      color={nestingResult.commonLineEnabled ? 'error' : 'success'}
                      size="small"
                      variant={nestingResult.commonLineEnabled ? 'filled' : 'outlined'}
                      sx={nestingResult.commonLineEnabled ? { fontWeight: 600 } : undefined}
                    />
                  </Tooltip>
                )}
                {!guestRestricted &&
                  activeCommonLineCutSavings &&
                  activeCommonLineCutSavings.estimatedSavings > 0 && (
                    <Chip
                      label={t.nesting.commonLineSavedCostLabel.replace(
                        '{amount}',
                        `${activeCommonLineCutSavings.estimatedSavings.toLocaleString()} ${currencySymbol}`
                      )}
                      color="success"
                      size="small"
                      variant="outlined"
                    />
                  )}
                {(nestingResult.solverUsed === 'hybrid_rectilinear' ||
                  nestingResult.solverUsed === 'hybrid_rectilinear_wasm') && (
                  <Chip
                    label={t.nesting.fastRectSolver}
                    color="secondary"
                    size="small"
                    variant="outlined"
                  />
                )}
                {(nestingResult.solverUsed === 'concave_lattice' ||
                  nestingResult.solverUsed === 'concave_lattice_wasm') && (
                  <Chip
                    label={t.nesting.latticeSolver}
                    color="info"
                    size="small"
                    variant="outlined"
                  />
                )}
                {(nestingResult.solverUsed === 'assorted_rectilinear' ||
                  nestingResult.solverUsed === 'assorted_sparrow') && (
                  <Chip
                    label={t.nesting.assortedSolver}
                    color="warning"
                    size="small"
                    variant="outlined"
                  />
                )}
              </Box>

              {/* Export Actions */}
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                <SmartHintTooltip hintId="nesting.exportDxf" wrapDisabled placement="bottom">
                  <Button
                    size="small"
                    variant="outlined"
                    color={guestRestricted ? 'warning' : 'primary'}
                    startIcon={
                      guestRestricted ? (
                        <LockOutlinedIcon fontSize="small" />
                      ) : exportingDxf ? (
                        <CircularProgress size={14} />
                      ) : (
                        <DownloadIcon fontSize="small" />
                      )
                    }
                    endIcon={guestRestricted ? undefined : <ArrowDropDownIcon fontSize="small" />}
                    disabled={loading || exportingDxf || openingMiniCad}
                    onClick={(e) => {
                      if (isWebGuestRestricted()) {
                        openWebAuthModal({ initialTab: 'register', reason: 'export_dxf' });
                        return;
                      }
                      setExportMenuAnchor(e.currentTarget);
                    }}
                    data-testid="nesting-export-dxf-btn"
                  >
                    {exportingDxf ? t.nesting.exportingDxf : t.nesting.exportDxf}
                  </Button>
                </SmartHintTooltip>
                <Menu
                  anchorEl={exportMenuAnchor}
                  open={Boolean(exportMenuAnchor) && !guestRestricted}
                  onClose={() => setExportMenuAnchor(null)}
                >
                  <MenuItem onClick={handleExportCurrentSheetDxf}>
                    {t.nesting.exportCurrentSheet}
                  </MenuItem>
                  {mb && mb.bins.length > 1 && (
                    <MenuItem onClick={handleExportAllSheetsFolder}>
                      {t.nesting.exportAllSheets}
                    </MenuItem>
                  )}
                  {mb && mb.bins.length > 1 && (
                    <MenuItem onClick={handleExportCompositeDxf}>
                      {t.nesting.exportFullComposite}
                    </MenuItem>
                  )}
                </Menu>

                <SmartHintTooltip hintId="nesting.openInMiniCad" wrapDisabled placement="bottom">
                  <Button
                    size="small"
                    variant="outlined"
                    color="secondary"
                    startIcon={
                      openingMiniCad ? <CircularProgress size={14} /> : <ArchitectureIcon fontSize="small" />
                    }
                    disabled={loading || exportingDxf || openingMiniCad || exportingJobSheet}
                    onClick={handleOpenInMiniCad}
                  >
                    {openingMiniCad ? t.nesting.openingInMiniCad : t.nesting.openInMiniCad}
                  </Button>
                </SmartHintTooltip>

                <SmartHintTooltip hintId="nesting.exportJobSheet" wrapDisabled placement="bottom">
                  <Button
                    size="small"
                    variant="outlined"
                    color={guestRestricted ? 'warning' : 'success'}
                    startIcon={
                      guestRestricted ? (
                        <LockOutlinedIcon fontSize="small" />
                      ) : exportingJobSheet ? (
                        <CircularProgress size={14} />
                      ) : (
                        <AssignmentOutlinedIcon fontSize="small" />
                      )
                    }
                    disabled={loading || exportingDxf || openingMiniCad || exportingJobSheet}
                    onClick={handleExportJobSheetPdf}
                    data-testid="nesting-export-jobsheet-btn"
                  >
                    {exportingJobSheet ? t.nesting.exportingJobSheet : t.nesting.exportJobSheet}
                  </Button>
                </SmartHintTooltip>
              </Box>
            </Box>
          )}

          {/* Batch Thumbnail Cards — Horizontal Scroll (only shown when > 1 material batch; saves +145px on single-batch quotes!) */}
          {batchedNestingResults && batchedNestingResults.length > 1 && (
            <Box
              sx={{
                display: 'flex',
                gap: 1.5,
                overflowX: 'auto',
                pb: 1,
                mb: 1,
                borderBottom: '1px solid #e0e0e0',
                minHeight: { xs: 145, xl: 190 },
                flexShrink: 0,
                alignItems: 'flex-start',
                '&::-webkit-scrollbar': { height: 6 },
                '&::-webkit-scrollbar-thumb': { bgcolor: '#ccc', borderRadius: 3 },
              }}
            >
              {batchedNestingResults.map((batch, index) => (
                <BatchThumbnailCard
                  key={batch.batchKey}
                  batchKey={batch.batchKey}
                  materialGroup={batch.materialGroup}
                  materialGrade={batch.materialGrade}
                  materialThickness={batch.materialThickness}
                  filesCount={batch.files.length}
                  utilization={batch.nestingResult.data?.utilization ?? null}
                  itemsPlaced={batch.nestingResult.data?.itemsPlaced ?? null}
                  svgUrl={batch.nestingResult.svgUrl || null}
                  isSelected={selectedBatchIndex === index}
                  isSuccess={batch.nestingResult.success}
                  onClick={() => handleBatchSelect(index)}
                />
              ))}
            </Box>
          )}

          {/* Warning when finite stock ran out */}
          {mb && mb.unplacedItemIds.length > 0 && (
            <Alert severity="warning" sx={{ mb: 1, py: 0.25, flexShrink: 0 }}>
              {t.nesting.finiteStockShortageWarning.replace(
                '{count}',
                String(mb.unplacedItemIds.length)
              )}
            </Alert>
          )}

          {/* Rich Multi-Bin Tabs (Phase 5: show Remnant badge & per-sheet dimensions) */}
          {showMultiBinTabs && mb && (
            <Tabs
              value={selectedBin}
              onChange={(_, v) => setSelectedBin(v)}
              variant="scrollable"
              scrollButtons="auto"
              sx={{ mb: 1, borderBottom: 1, borderColor: 'divider', flexShrink: 0 }}
            >
              <Tab label={t.nesting.fullStrip} value={0} />
              {mb.bins.map((bin, idx) => {
                const dimLabel = `${Math.round(bin.maxWidth)}×${Math.round(bin.height)}`;
                const pct = `${(bin.utilization * 100).toFixed(0)}%`;
                const tabText = bin.isRemnant
                  ? `${t.nesting.sheet} ${idx + 1} · ${t.nesting.remnantTag} ${dimLabel} (${pct})`
                  : `${t.nesting.sheet} ${idx + 1} · ${dimLabel} (${pct})`;
                return (
                  <Tab
                    key={idx}
                    label={tabText}
                    value={idx + 1}
                    sx={bin.isRemnant ? { color: '#e65100', fontWeight: 600 } : undefined}
                  />
                );
              })}
            </Tabs>
          )}

          <Box
            sx={{
              flexGrow: 1,
              minHeight: 0,
              position: 'relative',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <SvgViewer
              svgPath={selectedBin > 0 && binSvgUrl ? binSvgUrl : nestingSvgUrl || ''}
              showGrainIndicator={rotationMode === 'grain_locked'}
            />
          </Box>

          {/* Multi-Bin Summary + Tier 3 1-Click Save Usable Remnant */}
          {mb && (
            <Box
              sx={{
                mt: 1,
                px: 1,
                py: 0.75,
                bgcolor: 'grey.50',
                borderRadius: 1,
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 0.75,
              }}
            >
              <Typography variant="body2" color="text.secondary" sx={{ mr: 0.5 }}>
                <strong>{t.nesting.multiBin}:</strong> {mb.totalSheets} {t.nesting.sheets}
                {(mb.remnantSheetsUsed || 0) > 0 && (
                  <> ({mb.remnantSheetsUsed} {t.nesting.remnantTag.toLowerCase()})</>
                )}
                {mb.effectiveSheets !== undefined && (
                  <>
                    {' '}
                    ({t.nesting.effectiveSheets}: {mb.effectiveSheets.toFixed(2)})
                  </>
                )}
                , {t.nesting.overallUtilization}: {(mb.overallUtilization * 100).toFixed(1)}%
              </Typography>

              {displayRemnantW >= 300 && (
                <Chip
                  label={`${t.nesting.usableRemnant}: ${Math.round(displayRemnantW)}×${Math.round(
                    displayRemnantH
                  )}mm`}
                  color="success"
                  size="small"
                  variant="outlined"
                />
              )}

              {/* Tier 3: 1-Click Save Remnant to SQLite right next to the usable remnant chip */}
              {displayRemnantW >= 300 && activeMaterialMeta.group && (
                <SmartHintTooltip hintId="nesting.saveRemnant" wrapDisabled placement="top">
                  <Button
                    size="small"
                    variant={remnantSavedKey === displayRemnantKey ? 'contained' : 'outlined'}
                    color="success"
                    disabled={savingRemnant}
                    startIcon={
                      remnantSavedKey === displayRemnantKey ? (
                        <CheckIcon fontSize="small" />
                      ) : (
                        <BookmarkAddOutlinedIcon fontSize="small" />
                      )
                    }
                    onClick={() => handleSaveUsableRemnant(displayRemnantW, displayRemnantH)}
                    sx={{ py: 0.15, px: 1, fontSize: 11.5, minHeight: 24 }}
                  >
                    {remnantSavedKey === displayRemnantKey
                      ? t.nesting.remnantSaved
                      : t.nesting.saveAsRemnant}
                  </Button>
                </SmartHintTooltip>
              )}

              {mb.unplacedItemIds.length > 0 && (
                <Chip
                  label={`${mb.unplacedItemIds.length} ${t.nesting.unplaced}`}
                  color="warning"
                  size="small"
                />
              )}
            </Box>
          )}
        </Paper>
      </Box>

      {/* Package B: DXF Export / MiniCAD feedback */}
      <Snackbar
        open={Boolean(exportFeedback)}
        autoHideDuration={5000}
        onClose={() => setExportFeedback(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        {exportFeedback ? (
          <Alert
            severity={exportFeedback.severity}
            onClose={() => setExportFeedback(null)}
            variant="filled"
          >
            {exportFeedback.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </Box>
  );
}
