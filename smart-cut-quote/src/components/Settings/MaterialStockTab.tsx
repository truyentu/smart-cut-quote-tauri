/**
 * Material Stock Management Tab
 * CRUD interface for managing materials
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Button,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Typography,
  Alert,
  Snackbar,
  Tooltip,
  Tabs,
  Tab,
  Autocomplete,
  Paper,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Drawer,
  Stack,
  Chip,
  InputAdornment,
  Divider,
  Checkbox,
  FormControlLabel,
} from '@mui/material';
import { DataGrid, GridColDef, GridActionsCellItem } from '@mui/x-data-grid';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import RefreshIcon from '@mui/icons-material/Refresh';
import SaveIcon from '@mui/icons-material/Save';
import TuneIcon from '@mui/icons-material/Tune';
import SearchIcon from '@mui/icons-material/Search';
import CloseIcon from '@mui/icons-material/Close';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import { VN_2026_MATERIAL_STOCK_PRESET } from '@smart-cut/core/services/vnWorkshopPresets';
import { getMobileSafeSnackbarProps, useResponsiveLayout } from '../../hooks/useResponsiveLayout';

import {
  getAllMaterials,
  createMaterial,
  updateMaterial,
  deleteMaterial,
  getAppSettings,
  updateAppSettings,
  MaterialStock,
  MaterialStockInput,
  type MaterialSelectionMode,
} from '../../services/database';
import { clearPricingCache } from '../../services/pricingServiceV2';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n, translateMaterialName } from '../../i18n';

interface MaterialFormData {
  name: string;
  grade: string;
  thickness: string;
  sheet_width: string;
  sheet_max_length: string;
  price_per_kg: string;
  density: string;
  quantity_in_stock: string;
  min_quantity: string;
  cutting_speed: string;
  pierce_time: string;
  pierce_cost: string;
  cut_price_per_meter: string;
}

const initialFormData: MaterialFormData = {
  name: '',
  grade: '',
  thickness: '',
  sheet_width: '1500',
  sheet_max_length: '6000',
  price_per_kg: '',
  density: '7850',
  quantity_in_stock: '0',
  min_quantity: '0',
  cutting_speed: '3000',
  pierce_time: '0.5',
  pierce_cost: '0.15',
  cut_price_per_meter: '1.50',
};

export default function MaterialStockTab() {
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const { isMobile } = useResponsiveLayout();
  const [materials, setMaterials] = useState<MaterialStock[]>([]);
  const [loading, setLoading] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<MaterialFormData>(initialFormData);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [selectedTab, setSelectedTab] = useState<string>('all');
  const [mobileSearch, setMobileSearch] = useState<string>('');
  const [quickEditMat, setQuickEditMat] = useState<MaterialStock | null>(null);
  const [quickPriceKg, setQuickPriceKg] = useState<string>('');
  const [quickCutPriceM, setQuickCutPriceM] = useState<string>('');
  const [quickPierceCost, setQuickPierceCost] = useState<string>('');
  const [savingQuick, setSavingQuick] = useState<boolean>(false);

  // Package A + VN 2026: Quick Material Selection preferences
  const [selectionMode, setSelectionMode] = useState<MaterialSelectionMode>('auto_collapse');
  const [defaultGroup, setDefaultGroup] = useState<string>('');
  const [defaultGrade, setDefaultGrade] = useState<string>('');
  const [defaultMaterialId, setDefaultMaterialId] = useState<string>('');
  const [strictFixedCadMatch, setStrictFixedCadMatch] = useState<boolean>(true);
  const [showAllStockOverride, setShowAllStockOverride] = useState<boolean>(false);
  const [savingPrefs, setSavingPrefs] = useState<boolean>(false);
  const [applyingVnPreset, setApplyingVnPreset] = useState<boolean>(false);

  const loadMaterials = useCallback(async () => {
    try {
      setLoading(true);
      const [data, appSettings] = await Promise.all([
        getAllMaterials(),
        getAppSettings().catch(() => null),
      ]);
      setMaterials(data);
      if (appSettings) {
        setSelectionMode(appSettings.material_selection_mode || 'auto_collapse');
        setDefaultGroup(appSettings.default_material_group || '');
        setDefaultGrade(appSettings.default_material_grade || '');
        setDefaultMaterialId(appSettings.default_material_id || '');
        setStrictFixedCadMatch(appSettings.strict_fixed_material_cad_match !== false);
      }
    } catch (err: any) {
      setError(err.message || t.settings.failedToLoad);
    } finally {
      setLoading(false);
    }
  }, []);

  const defaultGroupGrades = useMemo(() => {
    if (!defaultGroup) return [];
    return Array.from(
      new Set(materials.filter((m) => m.name === defaultGroup).map((m) => m.grade))
    ).sort();
  }, [materials, defaultGroup]);

  const isFixedSingleActive = selectionMode === 'fixed_default' && Boolean(defaultGroup);
  const showCompactFixedView = isFixedSingleActive && !showAllStockOverride;

  const fixedMaterials = useMemo(() => {
    if (!defaultGroup) return [];
    return materials.filter(
      (m) => m.name === defaultGroup && (!defaultGrade || m.grade === defaultGrade)
    );
  }, [materials, defaultGroup, defaultGrade]);

  const autoAssignMaterialOptions = useMemo(() => {
    return isFixedSingleActive ? fixedMaterials : materials;
  }, [isFixedSingleActive, fixedMaterials, materials]);

  const handleSaveSelectionPrefs = async () => {
    try {
      setSavingPrefs(true);
      const validAutoId = autoAssignMaterialOptions.some((m) => m.id === defaultMaterialId)
        ? defaultMaterialId
        : '';
      if (validAutoId !== defaultMaterialId) {
        setDefaultMaterialId(validAutoId);
      }
      await updateAppSettings({
        material_selection_mode: selectionMode,
        default_material_group: selectionMode === 'fixed_default' ? defaultGroup : '',
        default_material_grade: selectionMode === 'fixed_default' ? defaultGrade : '',
        default_material_id: validAutoId,
        strict_fixed_material_cad_match: strictFixedCadMatch,
      });
      clearPricingCache();
      setSuccess(t.settings.quickModeSaved);
    } catch (err: any) {
      setError(err.message || 'Failed to save material selection settings');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleApplyVnMaterialPreset = async () => {
    const ok = confirm(
      isVi
        ? 'Nạp bộ bảng giá vật tư & cắt Laser chuẩn xưởng VN (2026) cho Thép đen (16k/kg), Tôn kẽm (22.5k/kg), Inox 304 (62–72k/kg), Nhôm 5052 (88k/kg)? Các dòng trùng nhóm/mác/độ dày sẽ được cập nhật đơn giá, dòng riêng của xưởng không bị xóa.'
        : 'Load Vietnam 2026 sheet metal & laser cutting preset prices (VND)? Matching rows will be updated and custom workshop rows will be kept.'
    );
    if (!ok) return;
    try {
      setApplyingVnPreset(true);
      const existingByKey = new Map<string, MaterialStock>();
      for (const m of materials) {
        const key = `${m.name.toLowerCase()}|${m.grade.toLowerCase()}|${Number(m.thickness).toFixed(2)}`;
        existingByKey.set(key, m);
      }
      for (const preset of VN_2026_MATERIAL_STOCK_PRESET) {
        const key = `${preset.name.toLowerCase()}|${preset.grade.toLowerCase()}|${Number(preset.thickness).toFixed(2)}`;
        const existing = existingByKey.get(key) || materials.find((m) => m.id === preset.id);
        if (existing) {
          await updateMaterial(existing.id, {
            name: preset.name,
            grade: preset.grade,
            thickness: preset.thickness,
            sheet_width: preset.sheet_width,
            sheet_max_length: preset.sheet_max_length,
            price_per_kg: preset.price_per_kg,
            density: preset.density,
            quantity_in_stock: existing.quantity_in_stock ?? preset.quantity_in_stock,
            min_quantity: existing.min_quantity ?? preset.min_quantity,
            cutting_speed: preset.cutting_speed,
            pierce_time: preset.pierce_time,
            pierce_cost: preset.pierce_cost,
            cut_price_per_meter: preset.cut_price_per_meter,
          });
        } else {
          await createMaterial(preset);
        }
      }
      clearPricingCache();
      await loadMaterials();
      setSuccess(
        isVi
          ? `Đã nạp ${VN_2026_MATERIAL_STOCK_PRESET.length} quy cách vật liệu chuẩn xưởng VN (2026)`
          : `Applied ${VN_2026_MATERIAL_STOCK_PRESET.length} VN 2026 workshop material specs`
      );
    } catch (err: any) {
      setError(err.message || 'Failed to apply VN material preset');
    } finally {
      setApplyingVnPreset(false);
    }
  };

  useEffect(() => {
    loadMaterials();
  }, [loadMaterials]);

  // Get unique material groups and filter materials based on selected tab
  const materialGroups = useMemo(() => {
    const groups = Array.from(new Set(materials.map(m => m.name))).sort();
    return ['all', ...groups];
  }, [materials]);

  const filteredMaterials = useMemo(() => {
    if (showCompactFixedView) {
      return fixedMaterials;
    }
    if (selectedTab === 'all') {
      return materials;
    }
    return materials.filter(m => m.name === selectedTab);
  }, [showCompactFixedView, fixedMaterials, materials, selectedTab]);

  // Get unique grades for the selected material name
  const availableGrades = useMemo(() => {
    if (!formData.name) return [];
    const gradesForMaterial = materials
      .filter(m => m.name === formData.name)
      .map(m => m.grade);
    return Array.from(new Set(gradesForMaterial)).sort();
  }, [materials, formData.name]);

  const handleOpenDialog = (material?: MaterialStock) => {
    if (material) {
      setEditingId(material.id);
      setFormData({
        name: material.name,
        grade: material.grade,
        thickness: material.thickness.toString(),
        sheet_width: material.sheet_width.toString(),
        sheet_max_length: material.sheet_max_length.toString(),
        price_per_kg: material.price_per_kg.toString(),
        density: material.density.toString(),
        quantity_in_stock: material.quantity_in_stock.toString(),
        min_quantity: material.min_quantity.toString(),
        cutting_speed: material.cutting_speed.toString(),
        pierce_time: material.pierce_time.toString(),
        pierce_cost: material.pierce_cost.toString(),
        cut_price_per_meter: material.cut_price_per_meter.toString(),
      });
    } else {
      setEditingId(null);
      if (isFixedSingleActive) {
        const refRow = fixedMaterials[0] || materials.find((m) => m.name === defaultGroup);
        setFormData({
          ...initialFormData,
          name: defaultGroup,
          grade: defaultGrade || refRow?.grade || '',
          density: refRow ? String(refRow.density) : initialFormData.density,
          sheet_width: refRow ? String(refRow.sheet_width) : initialFormData.sheet_width,
          sheet_max_length: refRow ? String(refRow.sheet_max_length) : initialFormData.sheet_max_length,
          price_per_kg: refRow ? String(refRow.price_per_kg) : '',
        });
      } else {
        // Auto-fill material name if adding from a specific tab (not "all")
        const prefilledName = selectedTab !== 'all' ? selectedTab : '';
        setFormData({
          ...initialFormData,
          name: prefilledName,
        });
      }
    }
    setDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setDialogOpen(false);
    setEditingId(null);
    setFormData(initialFormData);
  };

  const handleInputChange = (field: keyof MaterialFormData) => (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    setFormData((prev) => ({
      ...prev,
      [field]: e.target.value,
    }));
  };

  const handleSave = async () => {
    try {
      const input: MaterialStockInput = {
        name: formData.name,
        grade: formData.grade,
        thickness: parseFloat(formData.thickness),
        sheet_width: parseFloat(formData.sheet_width),
        sheet_max_length: parseFloat(formData.sheet_max_length),
        price_per_kg: parseFloat(formData.price_per_kg),
        density: parseFloat(formData.density),
        quantity_in_stock: parseInt(formData.quantity_in_stock),
        min_quantity: parseInt(formData.min_quantity),
        cutting_speed: parseFloat(formData.cutting_speed),
        pierce_time: parseFloat(formData.pierce_time),
        pierce_cost: parseFloat(formData.pierce_cost),
        cut_price_per_meter: parseFloat(formData.cut_price_per_meter),
      };

      if (editingId) {
        await updateMaterial(editingId, input);
        setSuccess('Material updated successfully');
      } else {
        await createMaterial(input);
        setSuccess('Material created successfully');
      }

      handleCloseDialog();
      loadMaterials();
    } catch (err: any) {
      setError(err.message || 'Failed to save material');
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm(t.settings.confirmDeleteMaterial)) return;

    try {
      await deleteMaterial(id);
      setSuccess('Material deleted successfully');
      loadMaterials();
    } catch (err: any) {
      setError(err.message || 'Failed to delete material');
    }
  };

  const columns: GridColDef[] = [
    {
      field: 'name',
      headerName: t.settings.material,
      width: 150,
      valueGetter: (value: string) => translateMaterialName(value, language),
    },
    {
      field: 'grade',
      headerName: t.settings.materialGrade,
      width: 100,
    },
    {
      field: 'thickness',
      headerName: t.settings.thicknessMm,
      width: 120,
      type: 'number',
    },
    {
      field: 'sheet_width',
      headerName: t.settings.widthMm,
      width: 100,
      type: 'number',
    },
    {
      field: 'sheet_max_length',
      headerName: t.settings.lengthMm,
      width: 100,
      type: 'number',
    },
    {
      field: 'price_per_kg',
      headerName: t.settings.pricePerKgCol,
      width: 100,
      type: 'number',
      valueFormatter: (value: number) => formatCurrency(value),
    },
    {
      field: 'density',
      headerName: t.settings.densityKgM3,
      width: 120,
      type: 'number',
    },
    {
      field: 'cutting_speed',
      headerName: t.settings.cutSpeedMmMin,
      width: 140,
      type: 'number',
    },
    {
      field: 'pierce_cost',
      headerName: t.settings.pierceCost,
      width: 110,
      type: 'number',
      valueFormatter: (value: number) => formatCurrency(value),
    },
    {
      field: 'cut_price_per_meter',
      headerName: t.settings.cutPriceM,
      width: 130,
      type: 'number',
      valueFormatter: (value: number) => value != null ? `${formatCurrency(value)}/m` : '0/m',
    },
    {
      field: 'quantity_in_stock',
      headerName: t.settings.stock,
      width: 80,
      type: 'number',
    },
    {
      field: 'actions',
      type: 'actions',
      headerName: t.common.actions,
      width: 100,
      getActions: (params) => [
        <GridActionsCellItem
          icon={<EditIcon />}
          label={t.common.edit}
          onClick={() => handleOpenDialog(params.row)}
        />,
        <GridActionsCellItem
          icon={<DeleteIcon />}
          label={t.common.delete}
          onClick={() => handleDelete(params.row.id)}
        />,
      ],
    },
  ];

  const openQuickPriceSheet = (mat: MaterialStock) => {
    setQuickEditMat(mat);
    setQuickPriceKg(String(mat.price_per_kg ?? 0));
    setQuickCutPriceM(String(mat.cut_price_per_meter ?? 0));
    setQuickPierceCost(String(mat.pierce_cost ?? 0));
  };

  const handleSaveQuickPrice = async () => {
    if (!quickEditMat) return;
    try {
      setSavingQuick(true);
      await updateMaterial(quickEditMat.id, {
        name: quickEditMat.name,
        grade: quickEditMat.grade,
        thickness: quickEditMat.thickness,
        sheet_width: quickEditMat.sheet_width,
        sheet_max_length: quickEditMat.sheet_max_length,
        price_per_kg: parseFloat(quickPriceKg) || 0,
        density: quickEditMat.density,
        quantity_in_stock: quickEditMat.quantity_in_stock,
        min_quantity: quickEditMat.min_quantity,
        cutting_speed: quickEditMat.cutting_speed,
        pierce_time: quickEditMat.pierce_time,
        pierce_cost: parseFloat(quickPierceCost) || 0,
        cut_price_per_meter: parseFloat(quickCutPriceM) || 0,
      });
      clearPricingCache();
      setQuickEditMat(null);
      setSuccess(isVi ? 'Đã cập nhật giá vật liệu thành công' : 'Material price updated');
      loadMaterials();
    } catch (err: any) {
      setError(err.message || 'Failed to update material price');
    } finally {
      setSavingQuick(false);
    }
  };

  const mobileFilteredMaterials = useMemo(() => {
    const q = mobileSearch.trim().toLowerCase();
    if (!q) return filteredMaterials;
    return filteredMaterials.filter((m) => {
      const text = `${m.name} ${translateMaterialName(m.name, language)} ${m.grade} ${m.thickness}mm`.toLowerCase();
      return text.includes(q);
    });
  }, [filteredMaterials, mobileSearch, language]);

  return (
    <Box sx={{ height: isMobile ? 'auto' : '100%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5, flexShrink: 0, gap: 1 }}>
        <Typography variant={isMobile ? 'subtitle1' : 'h6'} fontWeight={isMobile ? 700 : undefined}>
          {t.settings.materialStock}
        </Typography>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Tooltip title={t.common.refresh}>
            <IconButton onClick={loadMaterials} size={isMobile ? 'small' : 'medium'}>
              <RefreshIcon />
            </IconButton>
          </Tooltip>
          {!isMobile && (
            <Button
              variant="outlined"
              size="medium"
              startIcon={<AutoFixHighIcon fontSize="small" />}
              onClick={() => void handleApplyVnMaterialPreset()}
              disabled={applyingVnPreset}
              data-testid="material-apply-vn-preset-btn"
              sx={{ textTransform: 'none', fontWeight: 600 }}
            >
              {applyingVnPreset
                ? isVi
                  ? 'Đang nạp...'
                  : 'Applying...'
                : isVi
                  ? 'Nạp giá mẫu VN (2026)'
                  : 'Load VN 2026 Preset'}
            </Button>
          )}
          <Button
            variant="contained"
            size={isMobile ? 'small' : 'medium'}
            startIcon={<AddIcon />}
            onClick={() => handleOpenDialog()}
            sx={isMobile ? { minHeight: 38, borderRadius: 2 } : undefined}
          >
            {t.settings.addMaterial}
          </Button>
        </Box>
      </Box>

      {isMobile ? (
        <Stack spacing={1.25} sx={{ pb: 2 }}>
          <Alert severity="info" sx={{ py: 0.5 }}>
            {isVi
              ? 'Chạm "Sửa giá" để cập nhật nhanh đơn giá tôn, giá cắt & phí mồi. Khi cần nhập bảng giá hàng loạt, hãy mở trên máy tính.'
              : 'Tap "Quick Price" to edit sheet/cut/pierce rates fast. Use PC for bulk table editing.'}
          </Alert>

          <TextField
            size="small"
            fullWidth
            placeholder={isVi ? 'Tìm vật liệu, mác, độ dày (VD: inox 3mm)...' : 'Search material, grade, thickness...'}
            value={mobileSearch}
            onChange={(e) => setMobileSearch(e.target.value)}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
            }}
          />

          {showCompactFixedView ? (
            <Paper
              variant="outlined"
              data-testid="material-fixed-scope-strip-mobile"
              sx={{
                px: 1.25,
                py: 1,
                borderRadius: 2,
                bgcolor: '#eff6ff',
                borderColor: '#bfdbfe',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 1,
                flexWrap: 'wrap',
              }}
            >
              <Chip
                size="small"
                color="primary"
                label={`${isVi ? 'Cố định' : 'Fixed'}: ${translateMaterialName(defaultGroup, language)}${defaultGrade ? ` · ${defaultGrade}` : ''} (${fixedMaterials.length})`}
                sx={{ fontWeight: 700 }}
              />
              <Button
                size="small"
                variant="outlined"
                onClick={() => setShowAllStockOverride(true)}
                sx={{ textTransform: 'none', fontWeight: 600, minHeight: 30 }}
              >
                {isVi ? `Hiện tất cả (${materials.length})` : `Show all (${materials.length})`}
              </Button>
            </Paper>
          ) : (
            <Box sx={{ display: 'flex', gap: 0.75, overflowX: 'auto', pb: 0.5, alignItems: 'center' }}>
              {isFixedSingleActive && showAllStockOverride && (
                <Chip
                  label={isVi ? '← Về nhóm cố định' : '← Fixed only'}
                  color="info"
                  variant="outlined"
                  onClick={() => setShowAllStockOverride(false)}
                  sx={{ flexShrink: 0, minHeight: 34, fontWeight: 700 }}
                />
              )}
              {materialGroups.map((group) => (
                <Chip
                  key={group}
                  label={group === 'all' ? t.settings.allMaterials : translateMaterialName(group, language)}
                  color={selectedTab === group ? 'primary' : 'default'}
                  variant={selectedTab === group ? 'filled' : 'outlined'}
                  onClick={() => setSelectedTab(group)}
                  sx={{ flexShrink: 0, minHeight: 34, fontWeight: selectedTab === group ? 700 : 500 }}
                />
              ))}
            </Box>
          )}

          <Stack spacing={1} data-testid="settings-materials-mobile-cards">
            {mobileFilteredMaterials.map((mat) => (
              <Paper
                key={mat.id}
                variant="outlined"
                sx={{ p: 1.25, borderRadius: 2, borderColor: '#E2E8F0', bgcolor: '#FFFFFF' }}
              >
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="subtitle2" fontWeight={800} noWrap>
                      {translateMaterialName(mat.name, language)} {mat.grade} · {mat.thickness}mm
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      Khổ {mat.sheet_width}×{mat.sheet_max_length}mm • Tồn: {mat.quantity_in_stock}
                    </Typography>
                  </Box>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<EditIcon fontSize="small" />}
                    onClick={() => openQuickPriceSheet(mat)}
                    data-testid={`settings-material-quick-edit-${mat.id}`}
                    sx={{ minHeight: 36, borderRadius: 1.75, fontWeight: 700, flexShrink: 0 }}
                  >
                    {isVi ? 'Sửa giá' : 'Edit Price'}
                  </Button>
                </Box>

                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                    gap: 0.75,
                    mt: 1,
                    pt: 0.75,
                    borderTop: '1px dashed #E2E8F0',
                  }}
                >
                  <Box>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontSize: '0.68rem' }}>
                      {t.settings.pricePerKgCol}
                    </Typography>
                    <Typography variant="caption" fontWeight={700}>
                      {formatCurrency(mat.price_per_kg)}
                    </Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontSize: '0.68rem' }}>
                      {t.settings.cutPriceM}
                    </Typography>
                    <Typography variant="caption" fontWeight={700}>
                      {formatCurrency(mat.cut_price_per_meter)}/m
                    </Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontSize: '0.68rem' }}>
                      {t.settings.pierceCost}
                    </Typography>
                    <Typography variant="caption" fontWeight={700}>
                      {formatCurrency(mat.pierce_cost)}
                    </Typography>
                  </Box>
                </Box>
              </Paper>
            ))}
          </Stack>
        </Stack>
      ) : (
        <>

      {/* Quick Material Selection Mode (Package A + VN 2026 Single-Material Sync) */}
      <Paper
        variant="outlined"
        sx={{
          p: 1.5,
          mb: 1.5,
          bgcolor: '#f8fafc',
          flexShrink: 0,
        }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 1,
            mb: 1.25,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 200 }}>
            <TuneIcon fontSize="small" color="primary" />
            <Box>
              <Typography variant="subtitle2" sx={{ lineHeight: 1.2, fontWeight: 700 }}>
                {t.settings.quickMaterialMode}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {t.settings.quickMaterialModeDesc}
              </Typography>
            </Box>
          </Box>

          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
            {selectionMode === 'fixed_default' && (
              <FormControlLabel
                sx={{ m: 0 }}
                control={
                  <Checkbox
                    size="small"
                    checked={strictFixedCadMatch}
                    onChange={(e) => setStrictFixedCadMatch(e.target.checked)}
                    inputProps={{ 'data-testid': 'material-strict-cad-checkbox' } as Record<string, unknown>}
                  />
                }
                label={
                  <Typography variant="caption" sx={{ fontWeight: 600 }}>
                    {isVi
                      ? 'Chỉ tự khớp ghi chú CAD trong loại đang cố định'
                      : 'Restrict CAD auto-match to fixed material'}
                  </Typography>
                }
              />
            )}
            <Button
              variant="contained"
              size="small"
              startIcon={<SaveIcon fontSize="small" />}
              onClick={handleSaveSelectionPrefs}
              disabled={savingPrefs}
              data-testid="material-save-quick-prefs-btn"
              sx={{ height: 36 }}
            >
              {savingPrefs ? t.settings.saving : t.common.save}
            </Button>
          </Box>
        </Box>

        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns:
              selectionMode === 'fixed_default'
                ? 'repeat(auto-fit, minmax(180px, 1fr))'
                : 'repeat(auto-fit, minmax(240px, 1fr))',
            gap: 1.25,
            alignItems: 'center',
          }}
        >
          <FormControl size="small" fullWidth>
            <InputLabel>{t.settings.quickMaterialMode}</InputLabel>
            <Select
              value={selectionMode}
              label={t.settings.quickMaterialMode}
              data-testid="material-selection-mode-select"
              onChange={(e) => {
                const next = e.target.value as MaterialSelectionMode;
                setSelectionMode(next);
                setShowAllStockOverride(false);
                if (next === 'fixed_default' && !defaultGroup && materialGroups.length > 1) {
                  const preferred = materialGroups.includes('Mild Steel')
                    ? 'Mild Steel'
                    : materialGroups[1];
                  setDefaultGroup(preferred);
                  const gradesForFirst = Array.from(
                    new Set(materials.filter((m) => m.name === preferred).map((m) => m.grade))
                  ).sort();
                  const nextGrade = gradesForFirst[0] || '';
                  setDefaultGrade(nextGrade);
                  const stillValid = materials.some(
                    (m) =>
                      m.id === defaultMaterialId &&
                      m.name === preferred &&
                      (!nextGrade || m.grade === nextGrade)
                  );
                  if (!stillValid) setDefaultMaterialId('');
                }
              }}
            >
              <MenuItem value="auto_collapse">{t.settings.modeAutoCollapse}</MenuItem>
              <MenuItem value="fixed_default">{t.settings.modeFixedDefault}</MenuItem>
              <MenuItem value="full">{t.settings.modeFull}</MenuItem>
            </Select>
          </FormControl>

          {selectionMode === 'fixed_default' && (
            <>
              <FormControl size="small" fullWidth>
                <InputLabel>{t.settings.defaultGroupLabel}</InputLabel>
                <Select
                  value={defaultGroup}
                  label={t.settings.defaultGroupLabel}
                  data-testid="material-default-group-select"
                  onChange={(e) => {
                    const nextG = e.target.value;
                    setDefaultGroup(nextG);
                    setShowAllStockOverride(false);
                    const nextGrades = Array.from(
                      new Set(materials.filter((m) => m.name === nextG).map((m) => m.grade))
                    ).sort();
                    const nextGrade = nextGrades[0] || '';
                    setDefaultGrade(nextGrade);
                    const stillValid = materials.some(
                      (m) =>
                        m.id === defaultMaterialId &&
                        m.name === nextG &&
                        (!nextGrade || m.grade === nextGrade)
                    );
                    if (!stillValid) setDefaultMaterialId('');
                  }}
                >
                  {materialGroups
                    .filter((g) => g !== 'all')
                    .map((g) => (
                      <MenuItem key={g} value={g}>
                        {translateMaterialName(g, language)}
                      </MenuItem>
                    ))}
                </Select>
              </FormControl>

              <FormControl size="small" fullWidth disabled={!defaultGroup}>
                <InputLabel>{t.settings.defaultGradeLabel}</InputLabel>
                <Select
                  value={defaultGrade}
                  label={t.settings.defaultGradeLabel}
                  data-testid="material-default-grade-select"
                  onChange={(e) => {
                    const nextGr = e.target.value;
                    setDefaultGrade(nextGr);
                    setShowAllStockOverride(false);
                    const stillValid = materials.some(
                      (m) =>
                        m.id === defaultMaterialId &&
                        m.name === defaultGroup &&
                        (!nextGr || m.grade === nextGr)
                    );
                    if (!stillValid) setDefaultMaterialId('');
                  }}
                >
                  <MenuItem value="">
                    <em>{isVi ? 'Tất cả mác trong nhóm' : 'All grades in group'}</em>
                  </MenuItem>
                  {defaultGroupGrades.map((gr) => (
                    <MenuItem key={gr} value={gr}>
                      {gr}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </>
          )}

          <FormControl size="small" fullWidth>
            <InputLabel>{t.settings.autoAssignOnUpload}</InputLabel>
            <Select
              value={autoAssignMaterialOptions.some((m) => m.id === defaultMaterialId) ? defaultMaterialId : ''}
              label={t.settings.autoAssignOnUpload}
              data-testid="material-auto-assign-select"
              onChange={(e) => setDefaultMaterialId(e.target.value)}
            >
              <MenuItem value="">
                <em>{t.settings.autoAssignNone}</em>
              </MenuItem>
              {autoAssignMaterialOptions.map((m) => (
                <MenuItem key={m.id} value={m.id}>
                  {translateMaterialName(m.name, language)} · {m.grade} · {m.thickness}mm
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </Box>
      </Paper>

      {/* Adaptive Material Scope Bar: Compact Fixed Pill OR Full Group Tabs */}
      {showCompactFixedView ? (
        <Paper
          variant="outlined"
          data-testid="material-fixed-scope-strip"
          sx={{
            px: 1.5,
            py: 1,
            mb: 1.5,
            flexShrink: 0,
            bgcolor: '#eff6ff',
            borderColor: '#bfdbfe',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 1,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Chip
              size="small"
              color="primary"
              label={`${isVi ? 'Đang cố định' : 'Fixed'}: ${translateMaterialName(defaultGroup, language)}${defaultGrade ? ` · ${defaultGrade}` : ''} (${fixedMaterials.length} ${isVi ? 'độ dày' : 'specs'})`}
              sx={{ fontWeight: 700 }}
            />
            {materials.length > fixedMaterials.length && (
              <Typography variant="caption" color="text.secondary">
                {isVi
                  ? `Đã ẩn tạm ${materials.length - fixedMaterials.length} dòng vật liệu nhóm khác (không xóa dữ liệu)`
                  : `${materials.length - fixedMaterials.length} rows from other groups hidden (not deleted)`}
              </Typography>
            )}
          </Box>
          <Button
            size="small"
            variant="outlined"
            onClick={() => {
              setShowAllStockOverride(true);
              setSelectedTab('all');
            }}
            data-testid="material-toggle-show-all-btn"
            sx={{ textTransform: 'none', fontWeight: 600 }}
          >
            {isVi ? `Hiện tất cả kho (${materials.length})` : `Show all stock (${materials.length})`}
          </Button>
        </Paper>
      ) : (
        <Box
          sx={{
            borderBottom: 1,
            borderColor: 'divider',
            mb: 1.5,
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1,
          }}
        >
          <Tabs
            value={selectedTab}
            onChange={(_, newValue) => setSelectedTab(newValue)}
            variant="scrollable"
            scrollButtons="auto"
            data-testid="material-group-tabs"
          >
            {materialGroups.map((group) => (
              <Tab
                key={group}
                label={group === 'all' ? t.settings.allMaterials : translateMaterialName(group, language)}
                value={group}
              />
            ))}
          </Tabs>
          {isFixedSingleActive && showAllStockOverride && (
            <Button
              size="small"
              variant="text"
              onClick={() => setShowAllStockOverride(false)}
              data-testid="material-collapse-fixed-btn"
              sx={{ textTransform: 'none', fontWeight: 700, flexShrink: 0 }}
            >
              {isVi ? '← Thu gọn về nhóm cố định' : '← Fixed group only'}
            </Button>
          )}
        </Box>
      )}

      {/* Data Grid */}
      <Box sx={{ flex: 1, minHeight: 320, width: '100%' }}>
        <DataGrid
          rows={filteredMaterials}
          columns={columns}
          loading={loading}
          pageSizeOptions={[10, 25, 50]}
          initialState={{
            pagination: { paginationModel: { pageSize: 10 } },
          }}
          disableRowSelectionOnClick
        />
      </Box>
        </>
      )}

      {/* Mobile Quick Price Edit Bottom Sheet */}
      <Drawer
        anchor="bottom"
        open={Boolean(quickEditMat)}
        onClose={() => !savingQuick && setQuickEditMat(null)}
        PaperProps={{
          'data-testid': 'settings-material-quick-sheet',
          sx: {
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
            pb: 'env(safe-area-inset-bottom, 0px)',
          },
        }}
      >
        {quickEditMat && (
          <Box sx={{ p: 2 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
              <Box>
                <Typography variant="subtitle1" fontWeight={800}>
                  {isVi ? 'Sửa nhanh đơn giá vật liệu' : 'Quick Edit Material Price'}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {translateMaterialName(quickEditMat.name, language)} {quickEditMat.grade} · {quickEditMat.thickness}mm
                </Typography>
              </Box>
              <IconButton size="small" onClick={() => setQuickEditMat(null)} aria-label="Close">
                <CloseIcon />
              </IconButton>
            </Box>
            <Divider sx={{ mb: 2 }} />
            <Stack spacing={1.5}>
              <TextField
                fullWidth
                size="small"
                type="number"
                label={t.settings.pricePerKg}
                value={quickPriceKg}
                onChange={(e) => setQuickPriceKg(e.target.value)}
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              />
              <TextField
                fullWidth
                size="small"
                type="number"
                label={t.settings.cutPricePerM}
                value={quickCutPriceM}
                onChange={(e) => setQuickCutPriceM(e.target.value)}
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              />
              <TextField
                fullWidth
                size="small"
                type="number"
                label={t.settings.pierceCost}
                value={quickPierceCost}
                onChange={(e) => setQuickPierceCost(e.target.value)}
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              />
              <Box sx={{ display: 'flex', gap: 1, pt: 0.5 }}>
                <Button
                  variant="outlined"
                  onClick={() => {
                    const m = quickEditMat;
                    setQuickEditMat(null);
                    handleOpenDialog(m);
                  }}
                  sx={{ minHeight: 44, borderRadius: 2, whiteSpace: 'nowrap' }}
                >
                  {isVi ? 'Sửa đầy đủ' : 'Full Edit'}
                </Button>
                <Button
                  fullWidth
                  variant="contained"
                  startIcon={<SaveIcon />}
                  disabled={savingQuick}
                  onClick={() => void handleSaveQuickPrice()}
                  data-testid="settings-material-quick-save-btn"
                  sx={{ minHeight: 44, fontWeight: 800, borderRadius: 2 }}
                >
                  {savingQuick ? t.settings.saving : isVi ? 'Lưu giá mới' : 'Save Price'}
                </Button>
              </Box>
            </Stack>
          </Box>
        )}
      </Drawer>

      {/* Add/Edit Dialog */}
      <Dialog open={dialogOpen} onClose={handleCloseDialog} maxWidth="md" fullWidth fullScreen={isMobile}>
        <DialogTitle>
          {editingId ? t.settings.editMaterial : t.settings.addNewMaterial}
        </DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 2, mt: 1 }}>
            <Autocomplete
              freeSolo
              options={materialGroups.filter(g => g !== 'all')}
              value={formData.name}
              onInputChange={(_, newValue) => {
                setFormData(prev => ({ ...prev, name: newValue }));
              }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={t.settings.materialNameLabel}
                  required
                  placeholder={t.settings.materialNamePlaceholder}
                  helperText={t.settings.materialNameHelper}
                />
              )}
            />
            <Autocomplete
              freeSolo
              options={availableGrades}
              value={formData.grade}
              onInputChange={(_, newValue) => {
                setFormData(prev => ({ ...prev, grade: newValue }));
              }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={t.settings.gradeLabel}
                  required
                  placeholder={t.settings.gradePlaceholder}
                  helperText={t.settings.gradeHelper}
                />
              )}
            />
            <TextField
              label={t.settings.thicknessMm}
              value={formData.thickness}
              onChange={handleInputChange('thickness')}
              type="number"
              required
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
            <TextField
              label={t.settings.densityKgM3}
              value={formData.density}
              onChange={handleInputChange('density')}
              type="number"
              required
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
            <TextField
              label={t.settings.sheetWidthMm}
              value={formData.sheet_width}
              onChange={handleInputChange('sheet_width')}
              type="number"
              required
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
            <TextField
              label={t.settings.sheetMaxLengthMm}
              value={formData.sheet_max_length}
              onChange={handleInputChange('sheet_max_length')}
              type="number"
              required
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
            <TextField
              label={t.settings.pricePerKg}
              value={formData.price_per_kg}
              onChange={handleInputChange('price_per_kg')}
              type="number"
              required
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
            <TextField
              label={t.settings.cutPricePerM}
              value={formData.cut_price_per_meter}
              onChange={handleInputChange('cut_price_per_meter')}
              type="number"
              required
              helperText={t.settings.cutPriceHelper}
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
            <TextField
              label={t.settings.cuttingSpeedMmMin}
              value={formData.cutting_speed}
              onChange={handleInputChange('cutting_speed')}
              type="number"
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
            <TextField
              label={t.settings.pierceTimeS}
              value={formData.pierce_time}
              onChange={handleInputChange('pierce_time')}
              type="number"
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
            <TextField
              label={t.settings.pierceCost}
              value={formData.pierce_cost}
              onChange={handleInputChange('pierce_cost')}
              type="number"
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
            <TextField
              label={t.settings.quantityInStock}
              value={formData.quantity_in_stock}
              onChange={handleInputChange('quantity_in_stock')}
              type="number"
              slotProps={{ htmlInput: { inputMode: 'numeric' } }}
            />
            <TextField
              label={t.settings.minimumQuantity}
              value={formData.min_quantity}
              onChange={handleInputChange('min_quantity')}
              type="number"
              slotProps={{ htmlInput: { inputMode: 'numeric' } }}
            />
          </Box>
        </DialogContent>
        <DialogActions sx={isMobile ? { px: 2, pb: 'calc(16px + env(safe-area-inset-bottom, 0px))' } : undefined}>
          <Button onClick={handleCloseDialog}>{t.common.cancel}</Button>
          <Button onClick={handleSave} variant="contained">
            {editingId ? t.settings.update : t.settings.create}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Error Snackbar */}
      <Snackbar
        open={!!error}
        autoHideDuration={6000}
        onClose={() => setError(null)}
        {...getMobileSafeSnackbarProps(isMobile)}
      >
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      </Snackbar>

      {/* Success Snackbar */}
      <Snackbar
        open={!!success}
        autoHideDuration={3000}
        onClose={() => setSuccess(null)}
        data-testid="settings-material-success-snackbar"
        {...getMobileSafeSnackbarProps(isMobile)}
      >
        <Alert severity="success" onClose={() => setSuccess(null)}>
          {success}
        </Alert>
      </Snackbar>
    </Box>
  );
}
