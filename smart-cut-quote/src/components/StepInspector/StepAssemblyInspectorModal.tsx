import { useCallback, useEffect, useMemo, useState } from 'react';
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
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import AutorenewIcon from '@mui/icons-material/Autorenew';
import CloseIcon from '@mui/icons-material/Close';
import DownloadIcon from '@mui/icons-material/Download';
import FolderZipOutlinedIcon from '@mui/icons-material/FolderZipOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import ViewInArIcon from '@mui/icons-material/ViewInAr';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { useNavigate } from 'react-router-dom';
import {
  DEFAULT_SHOP_BEND_RULES,
  resolveShopBendRule,
} from '@smart-cut/core/services/bendCompensationService';
import type {
  BendCompensationMode,
  ShopBendDeductionRule,
  StepExtractedPartItem,
  StepUnfoldManifest,
} from '@smart-cut/core/types';
import { translateMaterialName, useI18n } from '../../i18n';
import {
  getAllMachines,
  getAllMaterials,
  getAppSettings,
  type Machine as DbMachine,
  type MaterialStock,
} from '../../services/database';
import {
  StepCommercialGuardError,
  authorizeAndUnfoldStepPath,
  buildAndMergeStepPartsIntoQuote,
  ensureStepQuotaAuthorized,
  exportStepPartDxfWithGuard,
  resolveMaterialPhysicsForStep,
} from '../../services/stepUnfoldService';
import { exportStepAssemblyZipWithGuard } from '../../services/cypcutDxfZipExportService';
import { isWebGuestRestricted, useWebGuestMode } from '../../services/webGuestMode';
import { useQuoteStore } from '../../stores/quoteStore';
import { finalizeNumericDraft, parseNumericDraft } from '../../utils/numericInputDraft';
import StepFlatPattern2DViewer from './StepFlatPattern2DViewer';
import StepThreeGlbViewer from './StepThreeGlbViewer';

export interface StepAssemblyInspectorModalProps {
  open: boolean;
  stepFilePath: string | null;
  displayFileName?: string;
  initialManifest?: StepUnfoldManifest | null;
  initialAuthorizedSha256?: string | null;
  queuePosition?: { current: number; total: number };
  onClose: () => void;
  onPushedToQuote?: (summary: {
    addedCount: number;
    mergedCount: number;
    updatedCount: number;
    primaryFileId: string | null;
  }) => void;
}

const FALLBACK_MATERIAL_GROUPS = ['Mild Steel', 'Stainless Steel', 'Aluminum'];

function isUnfoldableSheetPart(part: StepExtractedPartItem): boolean {
  return (
    (part.classification === 'flat_sheet' || part.classification === 'folded_sheet') &&
    part.unfoldSuccess
  );
}

function parseStoredShopRules(
  rawRules?: ShopBendDeductionRule[] | string | null,
): ShopBendDeductionRule[] {
  if (!rawRules) return [...DEFAULT_SHOP_BEND_RULES];
  if (Array.isArray(rawRules)) {
    return rawRules.length > 0 ? [...rawRules] : [...DEFAULT_SHOP_BEND_RULES];
  }
  try {
    const parsed = JSON.parse(rawRules);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Fallback to default empirical rules
  }
  return [...DEFAULT_SHOP_BEND_RULES];
}

export default function StepAssemblyInspectorModal({
  open,
  stepFilePath,
  displayFileName,
  initialManifest = null,
  initialAuthorizedSha256 = null,
  queuePosition,
  onClose,
  onPushedToQuote,
}: StepAssemblyInspectorModalProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const navigate = useNavigate();
  const guestRestricted = useWebGuestMode() !== 'none';
  const hasMoreQueuedSteps = Boolean(
    queuePosition && queuePosition.total > 1 && queuePosition.current < queuePosition.total,
  );

  const existingFiles = useQuoteStore((state) => state.files);
  const replaceFilesAndResetCalculations = useQuoteStore(
    (state) => state.replaceFilesAndResetCalculations,
  );

  const [manifest, setManifest] = useState<StepUnfoldManifest | null>(initialManifest);
  const [fileSha, setFileSha] = useState<string | null>(initialAuthorizedSha256);
  const [authorizedSha, setAuthorizedSha] = useState<string | null>(() =>
    isWebGuestRestricted() ? null : initialAuthorizedSha256,
  );
  const [activePartId, setActivePartId] = useState<string | null>(null);
  const [checkedPartIds, setCheckedPartIds] = useState<Set<string>>(() => new Set());
  const [partQuantities, setPartQuantities] = useState<Map<string, number>>(() => new Map());
  const [partQtyDrafts, setPartQtyDrafts] = useState<Map<string, string>>(() => new Map());

  const [materials, setMaterials] = useState<MaterialStock[]>([]);
  const [machines, setMachines] = useState<DbMachine[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<string>('Mild Steel');
  const [selectedGrade, setSelectedGrade] = useState<string>('');
  const [hasDirectionalSurface, setHasDirectionalSurface] = useState<boolean>(false);

  const [compMode, setCompMode] = useState<BendCompensationMode>('shop_bend_deduction');
  const [kFactor, setKFactor] = useState<number>(0.38);
  const [kFactorDraft, setKFactorDraft] = useState<string>('0.38');
  const [shopRules, setShopRules] = useState<ShopBendDeductionRule[]>(() => [
    ...DEFAULT_SHOP_BEND_RULES,
  ]);
  const [bdOverrideDraft, setBdOverrideDraft] = useState<string>('');

  const [viewMode, setViewMode] = useState<'split' | '3d' | '2d'>('split');
  const [dxfVariant, setDxfVariant] = useState<'cypcut_annotated' | 'clean_cut_only'>(
    'cypcut_annotated',
  );

  const [initialLoading, setInitialLoading] = useState<boolean>(false);
  const [reunfolding, setReunfolding] = useState<boolean>(false);
  const [pushing, setPushing] = useState<boolean>(false);
  const [exportingDxf, setExportingDxf] = useState<boolean>(false);
  const [exportingZip, setExportingZip] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const applyManifestWithSelection = useCallback(
    (nextManifest: StepUnfoldManifest, preserveExistingChecks: boolean) => {
      setManifest(nextManifest);

      setCheckedPartIds((prevChecked) => {
        if (preserveExistingChecks && prevChecked.size > 0) {
          const validIds = new Set(
            nextManifest.uniqueParts.filter(isUnfoldableSheetPart).map((p) => p.partId),
          );
          const intersection = new Set(
            Array.from(prevChecked).filter((id) => validIds.has(id)),
          );
          if (intersection.size > 0) return intersection;
        }
        return new Set(
          nextManifest.uniqueParts.filter(isUnfoldableSheetPart).map((p) => p.partId),
        );
      });

      setPartQuantities((prevQty) => {
        const nextQty = new Map<string, number>();
        const nextDrafts = new Map<string, string>();
        for (const p of nextManifest.uniqueParts) {
          const existing = preserveExistingChecks ? prevQty.get(p.partId) : undefined;
          const resolved = existing ?? Math.max(1, p.bomQuantity || 1);
          nextQty.set(p.partId, resolved);
          nextDrafts.set(p.partId, String(resolved));
        }
        setPartQtyDrafts(nextDrafts);
        return nextQty;
      });

      setActivePartId((prevActive) => {
        if (prevActive && nextManifest.uniqueParts.some((p) => p.partId === prevActive)) {
          return prevActive;
        }
        const firstSheet = nextManifest.uniqueParts.find(isUnfoldableSheetPart);
        return firstSheet?.partId ?? nextManifest.uniqueParts[0]?.partId ?? null;
      });
    },
    [],
  );

  // Load DB materials, machines, and bend compensation settings when modal opens,
  // then perform initial unfold (or adopt `initialManifest`) using those workshop defaults.
  useEffect(() => {
    if (!open) {
      setErrorMsg(null);
      setStatusNotice(null);
      return;
    }

    let cancelled = false;

    const bootstrapModal = async () => {
      let resolvedGroup = selectedGroup;
      let resolvedCompMode = compMode;
      let resolvedKFactor = kFactor;
      let resolvedShopRules = shopRules;

      try {
        const [mats, machs, settings] = await Promise.all([
          getAllMaterials().catch(() => [] as MaterialStock[]),
          getAllMachines().catch(() => [] as DbMachine[]),
          getAppSettings().catch(() => null),
        ]);
        if (cancelled) return;
        setMaterials(mats);
        setMachines(machs);

        const defaultMat = settings?.default_material_id
          ? mats.find((m) => m.id === settings.default_material_id)
          : undefined;
        const initGroup =
          defaultMat?.name ||
          settings?.default_material_group?.trim() ||
          mats[0]?.name ||
          'Mild Steel';
        const groupGrades = Array.from(
          new Set(mats.filter((m) => m.name === initGroup).map((m) => m.grade).filter(Boolean)),
        );
        const initGrade =
          defaultMat?.grade ||
          (settings?.default_material_grade && groupGrades.includes(settings.default_material_grade)
            ? settings.default_material_grade
            : groupGrades[0] || '');

        resolvedGroup = initGroup;
        setSelectedGroup(initGroup);
        setSelectedGrade(initGrade);

        if (settings?.bend_compensation_mode) {
          resolvedCompMode = settings.bend_compensation_mode;
          setCompMode(settings.bend_compensation_mode);
        }
        if (typeof settings?.default_k_factor === 'number' && settings.default_k_factor > 0) {
          resolvedKFactor = settings.default_k_factor;
          setKFactor(settings.default_k_factor);
          setKFactorDraft(String(settings.default_k_factor));
        }
        resolvedShopRules = parseStoredShopRules(settings?.shop_bend_deduction_rules);
        setShopRules(resolvedShopRules);
      } catch {
        // Non-fatal: built-in defaults remain active
      }

      if (cancelled) return;

      if (initialManifest) {
        setFileSha(initialAuthorizedSha256);
        setAuthorizedSha(isWebGuestRestricted() ? null : initialAuthorizedSha256);
        applyManifestWithSelection(initialManifest, false);
        setInitialLoading(false);
        return;
      }

      if (!stepFilePath) return;

      setInitialLoading(true);
      setErrorMsg(null);
      setStatusNotice(null);

      try {
        const res = await authorizeAndUnfoldStepPath(stepFilePath, {
          displayFileName,
          materialGroup: resolvedGroup,
          hasDirectionalSurface,
          compensationMode: resolvedCompMode,
          defaultKFactor: resolvedKFactor,
          shopRules: resolvedShopRules,
          dxfExportVariant: dxfVariant,
        });
        if (cancelled) return;
        setFileSha(res.fileSha256);
        setAuthorizedSha(res.quotaAuthorizedSha256);
        applyManifestWithSelection(res.manifest, false);
        setInitialLoading(false);
      } catch (err) {
        if (cancelled) return;
        setInitialLoading(false);
        if (
          err instanceof StepCommercialGuardError &&
          (err.code === 'GUEST_SIZE_LIMIT' || err.code === 'TRIAL_DAILY_LIMIT')
        ) {
          // Auth Gate or Trial Limit Dialog is already open; dismiss empty Inspector shell cleanly
          onClose();
          return;
        }
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    };

    void bootstrapModal();
    return () => {
      cancelled = true;
    };
  }, [open, stepFilePath, initialManifest, initialAuthorizedSha256, applyManifestWithSelection]);

  const materialGroups = useMemo(() => {
    const fromDb = Array.from(new Set(materials.map((m) => m.name).filter(Boolean)));
    return fromDb.length > 0 ? fromDb : FALLBACK_MATERIAL_GROUPS;
  }, [materials]);

  const availableGrades = useMemo(() => {
    return Array.from(
      new Set(
        materials
          .filter((m) => m.name === selectedGroup)
          .map((m) => m.grade)
          .filter(Boolean),
      ),
    );
  }, [materials, selectedGroup]);

  const activePart = useMemo(() => {
    if (!manifest || manifest.uniqueParts.length === 0) return null;
    return (
      manifest.uniqueParts.find((p) => p.partId === activePartId) ?? manifest.uniqueParts[0]
    );
  }, [manifest, activePartId]);

  const activeShopRule = useMemo(() => {
    const t = activePart?.meta.detectedThicknessMm || 2.0;
    return resolveShopBendRule(selectedGroup, t, shopRules);
  }, [selectedGroup, activePart?.meta.detectedThicknessMm, shopRules]);

  useEffect(() => {
    if (activeShopRule) {
      setBdOverrideDraft(String(Math.round(activeShopRule.bendDeduction90Mm * 100) / 100));
    }
  }, [activeShopRule?.materialGroup, activeShopRule?.thicknessMm, activeShopRule?.bendDeduction90Mm]);

  const sheetParts = useMemo(
    () => (manifest?.uniqueParts || []).filter(isUnfoldableSheetPart),
    [manifest],
  );
  const ignoredParts = useMemo(
    () => (manifest?.uniqueParts || []).filter((p) => !isUnfoldableSheetPart(p)),
    [manifest],
  );

  const checkedCount = checkedPartIds.size;

  const handleGroupChange = (nextGroup: string) => {
    setSelectedGroup(nextGroup);
    const nextGrades = Array.from(
      new Set(materials.filter((m) => m.name === nextGroup).map((m) => m.grade).filter(Boolean)),
    );
    setSelectedGrade(nextGrades[0] || '');
    const phys = resolveMaterialPhysicsForStep(nextGroup, null);
    setKFactor(phys.defaultKFactor);
    setKFactorDraft(String(phys.defaultKFactor));
  };

  const handleUpdateShopBdForActiveThickness = (nextBdMm: number) => {
    const t = Math.round((activePart?.meta.detectedThicknessMm || 2.0) * 100) / 100;
    const baseRule = resolveShopBendRule(selectedGroup, t, shopRules);
    const vDie = baseRule?.vDieWidthMm ?? Math.round(t * 8 * 10) / 10;

    setShopRules((prev) => {
      const idx = prev.findIndex(
        (r) =>
          r.materialGroup.toLowerCase() === selectedGroup.toLowerCase() &&
          Math.abs(r.thicknessMm - t) < 0.05,
      );
      const updatedRule: ShopBendDeductionRule = {
        materialGroup: selectedGroup,
        thicknessMm: t,
        vDieWidthMm: vDie,
        bendDeduction90Mm: nextBdMm,
      };
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = updatedRule;
        return copy;
      }
      return [...prev, updatedRule];
    });
  };

  const handleLiveReunfold = async () => {
    if (!stepFilePath || reunfolding) return;
    setReunfolding(true);
    setErrorMsg(null);
    setStatusNotice(null);

    try {
      const matchedStock = materials.find(
        (m) => m.name === selectedGroup && (!selectedGrade || m.grade === selectedGrade),
      );
      const phys = resolveMaterialPhysicsForStep(selectedGroup, matchedStock);

      const res = await authorizeAndUnfoldStepPath(stepFilePath, {
        displayFileName: displayFileName || manifest?.sourceFileName,
        alreadyAuthorizedSha256: authorizedSha,
        materialGroup: selectedGroup,
        densityKgPerDm3: phys.densityKgPerDm3,
        utsMpa: phys.utsMpa,
        hasDirectionalSurface,
        compensationMode: compMode,
        defaultKFactor: kFactor,
        shopRules,
        dxfExportVariant: dxfVariant,
      });

      setFileSha(res.fileSha256 ?? fileSha);
      setAuthorizedSha(res.quotaAuthorizedSha256 ?? authorizedSha);
      applyManifestWithSelection(res.manifest, true);
      setStatusNotice(
        isVi
          ? 'Đã tính trải phẳng lại toàn bộ phôi theo cấu hình mới!'
          : 'Re-unfolded all sheet metal parts with updated compensation!',
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setReunfolding(false);
    }
  };

  const handleExportActiveDxf = async () => {
    if (!activePart || exportingDxf || exportingZip) return;
    setErrorMsg(null);
    setStatusNotice(null);
    setExportingDxf(true);
    try {
      const sheetIdx = sheetParts.findIndex((p) => p.partId === activePart.partId);
      const qty = Math.max(1, partQuantities.get(activePart.partId) || activePart.bomQuantity || 1);
      const res = await exportStepPartDxfWithGuard(
        activePart,
        dxfVariant,
        {
          stepFilePath,
          fileSha256: fileSha,
          alreadyAuthorizedSha256: authorizedSha,
        },
        {
          partCode: sheetIdx >= 0 ? `P${sheetIdx + 1}` : undefined,
          materialGroup: selectedGroup,
          materialGrade: selectedGrade,
          quantity: qty,
        },
      );
      if (res.quotaAuthorizedSha256) {
        setAuthorizedSha(res.quotaAuthorizedSha256);
      }
      if (!res.blockedByGuest && res.exported) {
        setStatusNotice(
          isVi
            ? `Đã xuất file .DXF: ${res.savedPath}`
            : `Exported .DXF: ${res.savedPath}`,
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingDxf(false);
    }
  };

  const handleExportZipDxf = async () => {
    if (!manifest || exportingZip || exportingDxf) return;
    setErrorMsg(null);
    setStatusNotice(null);
    setExportingZip(true);
    try {
      const selectedPartQuantities = new Map<string, number>();
      for (const id of checkedPartIds) {
        selectedPartQuantities.set(id, Math.max(1, partQuantities.get(id) || 1));
      }
      const res = await exportStepAssemblyZipWithGuard({
        manifest,
        selectedPartQuantities,
        variant: dxfVariant,
        materialGroup: selectedGroup,
        materialGrade: selectedGrade,
        quotaContext: {
          stepFilePath,
          fileSha256: fileSha,
          alreadyAuthorizedSha256: authorizedSha,
        },
      });
      if (res.quotaAuthorizedSha256) {
        setAuthorizedSha(res.quotaAuthorizedSha256);
      }
      if (!res.blockedByGuest && res.exported) {
        setStatusNotice(
          isVi
            ? `Đã xuất gói ZIP (${res.fileCount} file .DXF): ${res.savedPath}`
            : `Exported ZIP (${res.fileCount} .DXF files): ${res.savedPath}`,
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingZip(false);
    }
  };

  const handlePushToQuote = async () => {
    if (!manifest || checkedPartIds.size === 0 || pushing) return;
    setPushing(true);
    setErrorMsg(null);

    try {
      // Compute fileSha256 (even in Guest mode) AND enforce Trial 3-files/day quota if authenticated!
      let resolvedSha = fileSha;
      if (stepFilePath || fileSha) {
        const authRes = await ensureStepQuotaAuthorized({
          stepFilePath,
          fileSha256: fileSha,
          alreadyAuthorizedSha256: authorizedSha,
        });
        if (authRes.fileSha256) {
          resolvedSha = authRes.fileSha256;
          setFileSha(authRes.fileSha256);
        }
        if (authRes.quotaAuthorizedSha256) {
          setAuthorizedSha(authRes.quotaAuthorizedSha256);
        }
      }

      const selectedPartQuantities = new Map<string, number>();
      for (const id of checkedPartIds) {
        selectedPartQuantities.set(id, Math.max(1, partQuantities.get(id) || 1));
      }

      const defaultMachineId = machines[0]?.id;
      const merged = await buildAndMergeStepPartsIntoQuote({
        manifest,
        selectedPartQuantities,
        selectedMaterialGroup: selectedGroup,
        selectedMaterialGrade: selectedGrade,
        hasDirectionalSurface,
        materials,
        defaultMachineId,
        existingFiles,
        fileSha256: resolvedSha,
      });

      replaceFilesAndResetCalculations(merged.nextFiles, merged.analysisResults);
      onPushedToQuote?.({
        addedCount: merged.addedCount,
        mergedCount: merged.mergedCount,
        updatedCount: merged.updatedCount,
        primaryFileId: merged.primaryFileId,
      });
      onClose();
      if (!hasMoreQueuedSteps) {
        navigate('/library');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setPushing(false);
    }
  };

  const renderClassificationChip = (part: StepExtractedPartItem) => {
    if (part.classification === 'freeform_non_developable') {
      return (
        <Chip
          size="small"
          color="warning"
          variant="outlined"
          label={
            isVi
              ? 'Cần khuôn dập / Chưa trải tự động (v2)'
              : 'Requires Stamping Die (v2)'
          }
          sx={{ height: 20, fontSize: '0.66rem', fontWeight: 700 }}
        />
      );
    }
    if (part.classification === 'closed_tube_or_profile') {
      return (
        <Chip
          size="small"
          variant="outlined"
          label={isVi ? 'Ống/Hộp [Bỏ qua]' : 'Closed Tube [Skipped]'}
          sx={{ height: 20, fontSize: '0.66rem', color: '#64748b', borderColor: '#cbd5e1' }}
        />
      );
    }
    if (part.classification === 'solid_or_hardware') {
      return (
        <Chip
          size="small"
          variant="outlined"
          label={isVi ? 'Ốc vít / Khối đặc [Bỏ qua]' : 'Hardware / Solid [Skipped]'}
          sx={{ height: 20, fontSize: '0.66rem', color: '#64748b', borderColor: '#cbd5e1' }}
        />
      );
    }
    if (!part.unfoldSuccess) {
      return (
        <Chip
          size="small"
          color="error"
          variant="outlined"
          label={isVi ? 'Lỗi trải phôi' : 'Unfold Failed'}
          sx={{ height: 20, fontSize: '0.66rem' }}
        />
      );
    }
    return (
      <Chip
        size="small"
        color="success"
        variant="outlined"
        label={
          part.meta.effectiveBendStrokes > 0
            ? isVi
              ? `Tôn chấn (${part.meta.effectiveBendStrokes} nhát)`
              : `Bent (${part.meta.effectiveBendStrokes})`
            : isVi
              ? 'Tấm phẳng'
              : 'Flat Sheet'
        }
        sx={{ height: 20, fontSize: '0.66rem', fontWeight: 700 }}
      />
    );
  };

  const renderBomRow = (part: StepExtractedPartItem) => {
    const selectable = isUnfoldableSheetPart(part);
    const checked = selectable && checkedPartIds.has(part.partId);
    const isSelectedView = activePart?.partId === part.partId;
    const qty = partQuantities.get(part.partId) ?? Math.max(1, part.bomQuantity || 1);

    return (
      <Paper
        key={part.partId}
        variant="outlined"
        data-testid={`step-bom-item-${part.partId}`}
        onClick={() => setActivePartId(part.partId)}
        sx={{
          p: 1,
          borderRadius: 2,
          cursor: 'pointer',
          minWidth: 0,
          borderColor: isSelectedView ? '#2563eb' : selectable ? '#e2e8f0' : '#f1f5f9',
          bgcolor: isSelectedView ? '#eff6ff' : selectable ? '#ffffff' : '#f8fafc',
          opacity: selectable ? 1 : 0.68,
          transition: 'border-color 120ms, background-color 120ms',
          '&:hover': {
            borderColor: isSelectedView ? '#1d4ed8' : '#94a3b8',
          },
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.75, minWidth: 0 }}>
          <Checkbox
            size="small"
            checked={checked}
            disabled={!selectable}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
              const next = new Set(checkedPartIds);
              if (e.target.checked) next.add(part.partId);
              else next.delete(part.partId);
              setCheckedPartIds(next);
            }}
            sx={{ p: 0.25, mt: 0.15 }}
          />

          {part.meta.isometricThumbDataUrl && (
            <Box
              component="img"
              src={part.meta.isometricThumbDataUrl}
              alt={part.partName}
              sx={{
                width: 40,
                height: 40,
                borderRadius: 1,
                border: '1px solid #e2e8f0',
                bgcolor: '#f8fafc',
                flexShrink: 0,
                objectFit: 'contain',
              }}
            />
          )}

          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.5 }}>
              <Typography
                variant="body2"
                noWrap
                sx={{
                  fontWeight: selectable ? 700 : 500,
                  color: selectable ? '#0f172a' : '#64748b',
                  textDecoration: selectable ? 'none' : 'line-through',
                  fontSize: '0.82rem',
                }}
              >
                {part.partName}
              </Typography>

              {selectable ? (
                <TextField
                  size="small"
                  value={partQtyDrafts.get(part.partId) ?? String(qty)}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      const rawDraft = partQtyDrafts.get(part.partId) ?? String(qty);
                      const fin = finalizeNumericDraft(rawDraft, qty, { min: 1, max: 99999 });
                      const safeInt = Math.max(1, Math.min(99999, Math.round(fin.value)));
                      setPartQtyDrafts((prev) => new Map(prev).set(part.partId, String(safeInt)));
                      setPartQuantities((prev) => new Map(prev).set(part.partId, safeInt));
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  onChange={(e) => {
                    const rawDigits = e.target.value.replace(/[^0-9]/g, '').slice(0, 5);
                    setPartQtyDrafts((prev) => new Map(prev).set(part.partId, rawDigits));
                    if (rawDigits.length > 0) {
                      const parsed = Math.max(1, Math.min(99999, parseInt(rawDigits, 10) || 1));
                      setPartQuantities((prev) => new Map(prev).set(part.partId, parsed));
                    }
                  }}
                  onBlur={() => {
                    const rawDraft = partQtyDrafts.get(part.partId) ?? '';
                    const parsed = parseInt(rawDraft, 10);
                    const safeInt =
                      Number.isFinite(parsed) && parsed >= 1 ? Math.min(99999, parsed) : 1;
                    setPartQtyDrafts((prev) => new Map(prev).set(part.partId, String(safeInt)));
                    setPartQuantities((prev) => new Map(prev).set(part.partId, safeInt));
                  }}
                  inputProps={{
                    inputMode: 'numeric',
                    pattern: '[0-9]*',
                    'aria-label': `${part.partName} quantity`,
                    style: { padding: '2px 4px', width: 42, textAlign: 'center', fontSize: '0.76rem', fontWeight: 700 },
                  }}
                />
              ) : (
                <Chip
                  size="small"
                  label={`×${part.bomQuantity}`}
                  sx={{ height: 18, fontSize: '0.66rem' }}
                />
              )}
            </Box>

            <Stack direction="row" spacing={0.5} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>
              {renderClassificationChip(part)}

              {part.meta.detectedThicknessMm > 0 && selectable && (
                <Chip
                  size="small"
                  label={`t=${Math.round(part.meta.detectedThicknessMm * 100) / 100}mm`}
                  sx={{ height: 20, fontSize: '0.66rem', bgcolor: '#f1f5f9', fontWeight: 600 }}
                />
              )}

              {part.meta.chirality === 'left' && Boolean(part.meta.mirrorPartnerFileId) && (
                <Chip
                  size="small"
                  color="error"
                  data-testid="step-chirality-badge-left"
                  icon={<SwapHorizIcon sx={{ fontSize: 13 }} />}
                  label={isVi ? 'Vế Trái (L)' : 'Left (L)'}
                  sx={{ height: 20, fontSize: '0.66rem', fontWeight: 700 }}
                />
              )}

              {part.meta.chirality === 'right' && Boolean(part.meta.mirrorPartnerFileId) && (
                <Chip
                  size="small"
                  color="secondary"
                  data-testid="step-chirality-badge-right"
                  icon={<SwapHorizIcon sx={{ fontSize: 13 }} />}
                  label={isVi ? 'Vế Phải (R)' : 'Right (R)'}
                  sx={{ height: 20, fontSize: '0.66rem', fontWeight: 700 }}
                />
              )}

              {part.meta.autoRippedSeamCount > 0 && (
                <Chip
                  size="small"
                  color="warning"
                  label={
                    isVi
                      ? `Xẻ hàn ×${part.meta.autoRippedSeamCount}`
                      : `Auto-Rip ×${part.meta.autoRippedSeamCount}`
                  }
                  sx={{ height: 20, fontSize: '0.66rem', fontWeight: 700 }}
                />
              )}
            </Stack>
          </Box>
        </Box>
      </Paper>
    );
  };

  return (
    <Dialog
      open={open}
      onClose={pushing || initialLoading ? undefined : onClose}
      maxWidth="xl"
      fullWidth
      data-testid="step-assembly-inspector-modal"
      PaperProps={{
        sx: {
          height: { xs: '92vh', lg: '90vh' },
          maxHeight: 920,
          borderRadius: 2.5,
          overflow: 'hidden',
        },
      }}
    >
      <DialogTitle
        sx={{
          py: 1.25,
          px: 2,
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1,
          minWidth: 0,
        }}
      >
        <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0, flex: 1 }}>
          <ViewInArIcon color="primary" />
          <Box sx={{ minWidth: 0 }}>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
              <Typography variant="subtitle1" noWrap sx={{ fontWeight: 800, lineHeight: 1.2 }}>
                {isVi
                  ? 'Trình Bóc Tách Cụm 3D STEP & Trải Phẳng Kim Loại Tấm'
                  : '3D STEP Assembly & Sheet Metal Unfold Inspector'}
              </Typography>
              {queuePosition && queuePosition.total > 1 && (
                <Chip
                  size="small"
                  color="info"
                  data-testid="step-inspector-queue-badge"
                  label={
                    isVi
                      ? `Tệp ${queuePosition.current}/${queuePosition.total}`
                      : `File ${queuePosition.current}/${queuePosition.total}`
                  }
                  sx={{ height: 20, fontSize: '0.7rem', fontWeight: 700, flexShrink: 0 }}
                />
              )}
            </Stack>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
              {displayFileName || manifest?.sourceFileName || stepFilePath || ''}
              {manifest
                ? isVi
                  ? ` • ${manifest.totalRawOccurrences} chi tiết trong cụm → ${manifest.uniqueParts.length} mã duy nhất (${manifest.elapsedMs} ms)`
                  : ` • ${manifest.totalRawOccurrences} occurrences → ${manifest.uniqueParts.length} unique (${manifest.elapsedMs} ms)`
                : ''}
            </Typography>
          </Box>
        </Stack>

        <IconButton
          onClick={onClose}
          disabled={pushing}
          size="small"
          aria-label={isVi ? 'Đóng' : 'Close'}
        >
          <CloseIcon />
        </IconButton>
      </DialogTitle>

      <DialogContent
        sx={{
          p: { xs: 1.25, lg: 1.75 },
          overflowY: 'auto',
          overflowX: 'hidden',
          bgcolor: '#f8fafc',
          display: 'flex',
          flexDirection: 'column',
          gap: 1.25,
        }}
      >
        {errorMsg && (
          <Alert severity="error" onClose={() => setErrorMsg(null)} sx={{ flexShrink: 0 }}>
            {errorMsg}
          </Alert>
        )}
        {statusNotice && (
          <Alert severity="success" onClose={() => setStatusNotice(null)} sx={{ flexShrink: 0 }}>
            {statusNotice}
          </Alert>
        )}

        {initialLoading ? (
          <Box
            data-testid="step-inspector-loading"
            sx={{
              flex: 1,
              minHeight: 340,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 2,
            }}
          >
            <CircularProgress size={40} />
            <Typography variant="subtitle2" color="text.secondary">
              {isVi
                ? 'Đang phân rã cụm lắp ghép 3D STEP & trải phẳng kim loại tấm (SHSP 9 bước)...'
                : 'Decomposing 3D STEP assembly & unfolding sheet metal (9-stage SHSP)...'}
            </Typography>
          </Box>
        ) : manifest ? (
          <Box
            sx={{
              flex: { xs: '0 0 auto', lg: 1 },
              minHeight: { xs: 'auto', lg: 0 },
              minWidth: 0,
              display: 'grid',
              gridTemplateColumns: {
                xs: 'minmax(0, 1fr)',
                lg: '290px minmax(0, 1fr) 316px',
              },
              gridTemplateRows: {
                xs: 'auto auto auto',
                lg: 'minmax(0, 1fr)',
              },
              gap: 1.5,
              alignItems: 'stretch',
            }}
          >
            {/* LEFT COLUMN: Categorized BOM Tree */}
            <Paper
              variant="outlined"
              data-testid="step-bom-tree-panel"
              sx={{
                p: 1.25,
                borderRadius: 2,
                bgcolor: '#ffffff',
                display: 'flex',
                flexDirection: 'column',
                minWidth: 0,
                minHeight: { xs: 210, lg: 0 },
                maxHeight: { xs: 280, lg: '100%' },
                overflow: 'hidden',
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.75, gap: 0.5 }}>
                <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>
                  {isVi ? `Cây BOM (${manifest.uniqueParts.length})` : `BOM Tree (${manifest.uniqueParts.length})`}
                </Typography>
                <Stack direction="row" spacing={0.5}>
                  <Button
                    size="small"
                    variant="text"
                    onClick={() =>
                      setCheckedPartIds(new Set(sheetParts.map((p) => p.partId)))
                    }
                    sx={{ minWidth: 'auto', px: 0.75, py: 0.15, fontSize: '0.72rem' }}
                  >
                    {isVi ? 'Chọn hết' : 'All'}
                  </Button>
                  <Button
                    size="small"
                    variant="text"
                    color="inherit"
                    onClick={() => setCheckedPartIds(new Set())}
                    sx={{ minWidth: 'auto', px: 0.75, py: 0.15, fontSize: '0.72rem' }}
                  >
                    {isVi ? 'Bỏ chọn' : 'None'}
                  </Button>
                </Stack>
              </Box>

              <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mb: 1 }}>
                <Chip
                  size="small"
                  color="primary"
                  variant="outlined"
                  label={
                    isVi
                      ? `Kim loại tấm: ${sheetParts.length}`
                      : `Sheet Metal: ${sheetParts.length}`
                  }
                  sx={{ height: 22, fontSize: '0.7rem', fontWeight: 700 }}
                />
                {ignoredParts.length > 0 && (
                  <Chip
                    size="small"
                    variant="outlined"
                    label={
                      isVi
                        ? `Loại trừ: ${ignoredParts.length}`
                        : `Excluded: ${ignoredParts.length}`
                    }
                    sx={{ height: 22, fontSize: '0.7rem', color: '#64748b' }}
                  />
                )}
              </Stack>

              <Box sx={{ flex: 1, overflowY: 'auto', pr: 0.25 }}>
                <Stack spacing={0.85}>
                  {sheetParts.length > 0 && (
                    <>
                      <Typography variant="caption" sx={{ fontWeight: 800, color: '#1e40af', px: 0.5 }}>
                        {isVi ? 'KIM LOẠI TẤM (TỰ CHỌN)' : 'SHEET METAL (AUTO-SELECTED)'}
                      </Typography>
                      {sheetParts.map(renderBomRow)}
                    </>
                  )}

                  {ignoredParts.length > 0 && (
                    <>
                      <Typography
                        variant="caption"
                        sx={{ fontWeight: 800, color: '#64748b', px: 0.5, pt: 0.5 }}
                      >
                        {isVi
                          ? 'ỐNG HỘP / ỐC VÍT / MẶT CONG V2 (BỎ CHỌN)'
                          : 'TUBES / HARDWARE / FREEFORM V2 (SKIPPED)'}
                      </Typography>
                      {ignoredParts.map(renderBomRow)}
                    </>
                  )}
                </Stack>
              </Box>
            </Paper>

            {/* CENTER FRAME: 3D Folded <-> 2D Unfolded Split-View */}
            <Paper
              variant="outlined"
              sx={{
                p: 1.25,
                borderRadius: 2,
                bgcolor: '#ffffff',
                display: 'flex',
                flexDirection: 'column',
                minWidth: 0,
                minHeight: { xs: 360, lg: 0 },
                overflow: 'hidden',
                gap: 1,
              }}
            >
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 1,
                  minWidth: 0,
                }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="subtitle2" noWrap sx={{ fontWeight: 800 }}>
                    {activePart?.partName || ''}
                  </Typography>
                  {activePart && (
                    <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                      {activePart.unfoldSuccess
                        ? isVi
                          ? `Độ dày ${Math.round(activePart.meta.detectedThicknessMm * 100) / 100} mm • Khối lượng ~${activePart.meta.partWeightKg.toFixed(2)} kg • Lực chấn ~${activePart.meta.maxRequiredTonnage.toFixed(1)} tấn`
                          : `Thickness ${Math.round(activePart.meta.detectedThicknessMm * 100) / 100} mm • Mass ~${activePart.meta.partWeightKg.toFixed(2)} kg • Tonnage ~${activePart.meta.maxRequiredTonnage.toFixed(1)} t`
                        : isVi
                          ? 'Chi tiết không thuộc nhóm cắt tôn phẳng 2D'
                          : 'Excluded from 2D sheet laser cutting'}
                    </Typography>
                  )}
                </Box>

                <ToggleButtonGroup
                  size="small"
                  exclusive
                  value={viewMode}
                  onChange={(_e, val) => {
                    if (val) setViewMode(val);
                  }}
                >
                  <ToggleButton value="split" sx={{ px: 1.25, py: 0.35, fontSize: '0.75rem', fontWeight: 700 }}>
                    {isVi ? 'Song song 3D ↔ 2D' : 'Split 3D ↔ 2D'}
                  </ToggleButton>
                  <ToggleButton value="3d" sx={{ px: 1.25, py: 0.35, fontSize: '0.75rem', fontWeight: 700 }}>
                    3D
                  </ToggleButton>
                  <ToggleButton value="2d" sx={{ px: 1.25, py: 0.35, fontSize: '0.75rem', fontWeight: 700 }}>
                    2D
                  </ToggleButton>
                </ToggleButtonGroup>
              </Box>

              {activePart && (
                <Box
                  sx={{
                    flex: 1,
                    minHeight: { xs: 300, lg: 280 },
                    minWidth: 0,
                    display: 'grid',
                    gridTemplateColumns:
                      viewMode === 'split'
                        ? { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }
                        : 'minmax(0, 1fr)',
                    gap: 1.25,
                  }}
                >
                  {(viewMode === 'split' || viewMode === '3d') && (
                    <StepThreeGlbViewer
                      glbPath={activePart.previewMeshGlbPath}
                      isometricThumbDataUrl={activePart.meta.isometricThumbDataUrl}
                      bbox3DMm={activePart.bbox3DMm}
                      partName={activePart.partName}
                      isVi={isVi}
                    />
                  )}
                  {(viewMode === 'split' || viewMode === '2d') && (
                    <StepFlatPattern2DViewer part={activePart} isVi={isVi} />
                  )}
                </Box>
              )}
            </Paper>

            {/* RIGHT COLUMN: Material, Vietnamese Shop Bend Table / K-Factor & Actions */}
            <Paper
              variant="outlined"
              data-testid="step-config-panel"
              sx={{
                p: 1.5,
                borderRadius: 2,
                bgcolor: '#ffffff',
                display: 'flex',
                flexDirection: 'column',
                gap: 1.5,
                minWidth: 0,
                overflowY: { xs: 'visible', lg: 'auto' },
              }}
            >
              <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>
                {isVi ? 'Vật liệu & Chế độ Bù giãn tôn' : 'Material & Bend Compensation'}
              </Typography>

              <FormControl fullWidth size="small">
                <InputLabel>{isVi ? 'Nhóm vật liệu' : 'Material Group'}</InputLabel>
                <Select
                  value={selectedGroup}
                  label={isVi ? 'Nhóm vật liệu' : 'Material Group'}
                  onChange={(e) => handleGroupChange(e.target.value)}
                  data-testid="step-material-group-select"
                >
                  {materialGroups.map((grp) => (
                    <MenuItem key={grp} value={grp}>
                      {translateMaterialName(grp, language)}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              {availableGrades.length > 0 && (
                <FormControl fullWidth size="small">
                  <InputLabel>{isVi ? 'Mác vật liệu' : 'Grade'}</InputLabel>
                  <Select
                    value={selectedGrade}
                    label={isVi ? 'Mác vật liệu' : 'Grade'}
                    onChange={(e) => setSelectedGrade(e.target.value)}
                  >
                    {availableGrades.map((gr) => (
                      <MenuItem key={gr} value={gr}>
                        {gr}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}

              <FormControlLabel
                control={
                  <Switch
                    size="small"
                    checked={hasDirectionalSurface}
                    onChange={(e) => setHasDirectionalSurface(e.target.checked)}
                  />
                }
                label={
                  <Typography variant="caption" sx={{ fontWeight: 600 }}>
                    {isVi
                      ? 'Bề mặt có thớ sọc / Inox xước (khóa hướng xoay)'
                      : 'Directional Hairline / Grain Surface Lock'}
                  </Typography>
                }
                sx={{ m: 0 }}
              />

              <Divider />

              <Box>
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 0.75 }}>
                  {isVi ? 'Phương pháp tính trải phẳng' : 'Unfolding Compensation Method'}
                </Typography>
                <Stack spacing={0.75}>
                  <Button
                    size="small"
                    fullWidth
                    variant={compMode === 'shop_bend_deduction' ? 'contained' : 'outlined'}
                    data-testid="step-comp-mode-shop_bend_deduction"
                    onClick={() => setCompMode('shop_bend_deduction')}
                    sx={{ justifyContent: 'flex-start', textTransform: 'none', fontWeight: 700 }}
                  >
                    {isVi ? '1. Bảng trừ tôn xưởng VN (BD 90°)' : '1. Shop Bend Deduction Table (BD 90°)'}
                  </Button>
                  <Button
                    size="small"
                    fullWidth
                    variant={compMode === 'k_factor' ? 'contained' : 'outlined'}
                    data-testid="step-comp-mode-k_factor"
                    onClick={() => setCompMode('k_factor')}
                    sx={{ justifyContent: 'flex-start', textTransform: 'none', fontWeight: 700 }}
                  >
                    {isVi ? '2. Hệ số K-Factor tùy chỉnh' : '2. Custom K-Factor'}
                  </Button>
                  <Button
                    size="small"
                    fullWidth
                    variant={compMode === 'din_6935' ? 'contained' : 'outlined'}
                    data-testid="step-comp-mode-din_6935"
                    onClick={() => setCompMode('din_6935')}
                    sx={{ justifyContent: 'flex-start', textTransform: 'none', fontWeight: 700 }}
                  >
                    {isVi ? '3. Chuẩn nội suy DIN 6935' : '3. DIN 6935 Auto Interpolation'}
                  </Button>
                </Stack>
              </Box>

              {compMode === 'shop_bend_deduction' && activeShopRule && (
                <Paper
                  variant="outlined"
                  sx={{ p: 1.25, borderRadius: 1.5, bgcolor: '#f8fafc', borderColor: '#cbd5e1' }}
                >
                  <Typography variant="caption" sx={{ fontWeight: 700, color: '#0f172a', display: 'block' }}>
                    {isVi
                      ? `Tra cứu t=${Math.round((activePart?.meta.detectedThicknessMm || activeShopRule.thicknessMm) * 100) / 100}mm • Cối V${activeShopRule.vDieWidthMm}`
                      : `Matched t=${Math.round((activePart?.meta.detectedThicknessMm || activeShopRule.thicknessMm) * 100) / 100}mm • V${activeShopRule.vDieWidthMm} Die`}
                  </Typography>
                  <TextField
                    size="small"
                    fullWidth
                    label={isVi ? 'Độ trừ tôn 90° (mm)' : '90° Bend Deduction (mm)'}
                    value={bdOverrideDraft}
                    onChange={(e) => {
                      const { draft, parsed } = parseNumericDraft(e.target.value, { min: 0.1, max: 50 });
                      setBdOverrideDraft(draft);
                      if (parsed !== null) {
                        handleUpdateShopBdForActiveThickness(parsed);
                      }
                    }}
                    onBlur={() => {
                      const fin = finalizeNumericDraft(
                        bdOverrideDraft,
                        activeShopRule.bendDeduction90Mm,
                        { min: 0.1, max: 50 },
                      );
                      setBdOverrideDraft(fin.draft);
                      handleUpdateShopBdForActiveThickness(fin.value);
                    }}
                    sx={{ mt: 1 }}
                  />
                </Paper>
              )}

              {compMode === 'k_factor' && (
                <Paper
                  variant="outlined"
                  sx={{ p: 1.25, borderRadius: 1.5, bgcolor: '#f8fafc', borderColor: '#cbd5e1' }}
                >
                  <TextField
                    size="small"
                    fullWidth
                    label="K-Factor (0.10 – 0.50)"
                    value={kFactorDraft}
                    onChange={(e) => {
                      const { draft, parsed } = parseNumericDraft(e.target.value, { min: 0.1, max: 0.5 });
                      setKFactorDraft(draft);
                      if (parsed !== null) setKFactor(parsed);
                    }}
                    onBlur={() => {
                      const fin = finalizeNumericDraft(kFactorDraft, kFactor, { min: 0.1, max: 0.5 });
                      setKFactorDraft(fin.draft);
                      setKFactor(fin.value);
                    }}
                    slotProps={{ htmlInput: { 'data-testid': 'step-kfactor-input', inputMode: 'decimal' } }}
                  />
                  <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mt: 0.75 }}>
                    {[0.33, 0.38, 0.42, 0.44].map((preset) => (
                      <Chip
                        key={preset}
                        size="small"
                        clickable
                        color={Math.abs(kFactor - preset) < 0.005 ? 'primary' : 'default'}
                        label={`K=${preset}`}
                        onClick={() => {
                          setKFactor(preset);
                          setKFactorDraft(String(preset));
                        }}
                        sx={{ height: 22, fontSize: '0.7rem' }}
                      />
                    ))}
                  </Stack>
                </Paper>
              )}

              <Button
                variant="outlined"
                color="primary"
                startIcon={reunfolding ? <CircularProgress size={16} /> : <AutorenewIcon />}
                disabled={reunfolding || !stepFilePath}
                onClick={() => void handleLiveReunfold()}
                data-testid="step-inspector-reunfold-btn"
                sx={{ fontWeight: 700, textTransform: 'none' }}
              >
                {reunfolding
                  ? isVi
                    ? 'Đang trải phẳng lại...'
                    : 'Re-unfolding...'
                  : isVi
                    ? 'Tính trải lại phôi (Mượt)'
                    : 'Re-Unfold Blank'}
              </Button>

              {/* DFM Warnings */}
              {activePart && activePart.meta.dfmWarnings.length > 0 && (
                <>
                  <Divider />
                  <Box>
                    <Typography variant="caption" sx={{ fontWeight: 800, color: '#b45309', display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
                      <WarningAmberIcon sx={{ fontSize: 15 }} />
                      {isVi
                        ? `Cảnh báo gia công DFM (${activePart.meta.dfmWarnings.length})`
                        : `DFM Warnings (${activePart.meta.dfmWarnings.length})`}
                    </Typography>
                    <Stack spacing={0.75}>
                      {activePart.meta.dfmWarnings.map((w, idx) => (
                        <Alert
                          key={`${w.code}-${idx}`}
                          severity={w.severity === 'error' ? 'error' : w.severity === 'warning' ? 'warning' : 'info'}
                          sx={{ py: 0.25, px: 1, fontSize: '0.74rem' }}
                        >
                          {isVi ? w.messageVi : w.messageEn}
                        </Alert>
                      ))}
                    </Stack>
                  </Box>
                </>
              )}

              <Divider />

              {/* Guarded Single Part & Batch ZIP DXF Export */}
              <Box>
                <FormControl fullWidth size="small" sx={{ mb: 1 }}>
                  <InputLabel>{isVi ? 'Chế độ xuất .DXF' : '.DXF Export Mode'}</InputLabel>
                  <Select
                    value={dxfVariant}
                    label={isVi ? 'Chế độ xuất .DXF' : '.DXF Export Mode'}
                    data-testid="step-inspector-dxf-variant-select"
                    onChange={(e) =>
                      setDxfVariant(e.target.value as 'cypcut_annotated' | 'clean_cut_only')
                    }
                  >
                    <MenuItem value="cypcut_annotated">
                      {isVi
                        ? 'DXF đủ đường chấn chuẩn CypCut (6 Layer)'
                        : 'CypCut Full Bend Layers (6 Layers)'}
                    </MenuItem>
                    <MenuItem value="clean_cut_only">
                      {isVi
                        ? 'DXF sạch chỉ nét cắt (Thuần Layer 0)'
                        : 'Clean Cut Only (Pure Layer 0)'}
                    </MenuItem>
                  </Select>
                </FormControl>

                <Stack spacing={0.85}>
                  <Tooltip
                    title={
                      guestRestricted
                        ? isVi
                          ? 'Đăng ký miễn phí 30 ngày qua SĐT Zalo để mở khóa tải file .DXF'
                          : 'Register free 30-day trial via Zalo phone to unlock .DXF download'
                        : ''
                    }
                  >
                    <span>
                      <Button
                        fullWidth
                        variant="outlined"
                        color={guestRestricted ? 'warning' : 'inherit'}
                        startIcon={
                          guestRestricted ? (
                            <LockOutlinedIcon fontSize="small" />
                          ) : (
                            <DownloadIcon fontSize="small" />
                          )
                        }
                        disabled={
                          !activePart || !activePart.unfoldSuccess || exportingDxf || exportingZip
                        }
                        onClick={() => void handleExportActiveDxf()}
                        data-testid="step-inspector-export-dxf-btn"
                        sx={{ textTransform: 'none', fontWeight: 700 }}
                      >
                        {guestRestricted
                          ? isVi
                            ? 'Tải file .DXF chi tiết (Mở khóa Zalo)'
                            : 'Download Part .DXF (Unlock Trial)'
                          : isVi
                            ? 'Tải file .DXF chi tiết đang chọn'
                            : 'Download Selected Part .DXF'}
                      </Button>
                    </span>
                  </Tooltip>

                  <Tooltip
                    title={
                      guestRestricted
                        ? isVi
                          ? 'Đăng ký miễn phí 30 ngày qua SĐT Zalo để tải trọn bộ gói ZIP các file .DXF chuẩn CypCut'
                          : 'Register free 30-day trial via Zalo phone to download full CypCut .DXF ZIP bundle'
                        : ''
                    }
                  >
                    <span>
                      <Button
                        fullWidth
                        variant="outlined"
                        color={guestRestricted ? 'warning' : 'secondary'}
                        startIcon={
                          exportingZip ? (
                            <CircularProgress size={16} color="inherit" />
                          ) : guestRestricted ? (
                            <LockOutlinedIcon fontSize="small" />
                          ) : (
                            <FolderZipOutlinedIcon fontSize="small" />
                          )
                        }
                        disabled={
                          !manifest ||
                          checkedCount === 0 ||
                          exportingZip ||
                          exportingDxf ||
                          reunfolding
                        }
                        onClick={() => void handleExportZipDxf()}
                        data-testid="step-inspector-export-zip-btn"
                        sx={{ textTransform: 'none', fontWeight: 700 }}
                      >
                        {guestRestricted
                          ? isVi
                            ? `Xuất ZIP các file DXF (${checkedCount} mã — Mở khóa Zalo)`
                            : `Export DXF ZIP (${checkedCount} parts — Unlock)`
                          : isVi
                            ? `Xuất ZIP các file DXF (${checkedCount} mã)`
                            : `Export DXF ZIP (${checkedCount} parts)`}
                      </Button>
                    </span>
                  </Tooltip>
                </Stack>
              </Box>
            </Paper>
          </Box>
        ) : null}
      </DialogContent>

      <DialogActions
        sx={{
          px: 2,
          py: 1.25,
          borderTop: '1px solid #e2e8f0',
          bgcolor: '#ffffff',
          display: 'flex',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 1,
        }}
      >
        <Button
          onClick={onClose}
          disabled={pushing}
          color="inherit"
          variant="outlined"
          data-testid="step-inspector-cancel-btn"
        >
          {isVi ? 'Hủy' : 'Cancel'}
        </Button>

        <Button
          variant="contained"
          color="success"
          size="large"
          endIcon={pushing ? <CircularProgress size={18} color="inherit" /> : <ArrowForwardIcon />}
          disabled={!manifest || checkedCount === 0 || pushing || reunfolding}
          onClick={() => void handlePushToQuote()}
          data-testid="step-inspector-push-quote-btn"
          sx={{ fontWeight: 800, px: 3, textTransform: 'none' }}
        >
          {pushing
            ? isVi
              ? 'Đang chuyển phôi sang Báo giá...'
              : 'Adding parts to Quote...'
            : hasMoreQueuedSteps
              ? isVi
                ? `Đưa ${checkedCount} chi tiết & Mở tệp STEP kế tiếp (${queuePosition!.current}/${queuePosition!.total})`
                : `Add ${checkedCount} Parts & Next STEP (${queuePosition!.current}/${queuePosition!.total})`
              : isVi
                ? `Đưa ${checkedCount} chi tiết vào Báo giá`
                : `Add ${checkedCount} Parts to Quote`}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
