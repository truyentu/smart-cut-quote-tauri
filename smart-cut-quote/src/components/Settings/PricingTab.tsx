/**
 * Pricing Configuration Tab (VN 2026 Redesign)
 * - 2-column responsive layout (4 logical pricing cards + sticky Live Quote Simulator)
 * - Sticky top Save Bar with unsaved-changes badge + 1-click VN 2026 Workshop Preset
 * - Fixed single-material sync for cutting rates
 * - Unified Piercing + Small Hole Surcharge with anti-double-charge rule
 * - Upgraded CNC Bending v2 (thickness tiers, per-meter mode, material multipliers, setup fee)
 * - Clarified Markup with 0% direct-selling-price toggle
 * - Synchronized Currency Presets (VND / USD / AUD) + Quote Rounding
 */

import { useState, useEffect, useMemo } from 'react';
import {
  Box,
  Button,
  Chip,
  Divider,
  TextField,
  Typography,
  Alert,
  Snackbar,
  Paper,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  RadioGroup,
  FormControlLabel,
  Radio,
  IconButton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
} from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import CalculateIcon from '@mui/icons-material/Calculate';

import { getAppSettings, updateAppSettings, AppSettings } from '../../services/database';
import type { CuttingPricingMode, HoleFeeCombinationMode } from '../../services/database/types';
import { getVolumeDiscountTiers, saveVolumeDiscountTiers } from '../../services/database/settingsRepository';
import {
  calculatePiercingCostWithThreshold,
  calculateSmallHoleSurcharge,
  clearPricingCache,
  combinePiercingAndSmallHoleFees,
  resolveCutRatePerMMm,
} from '../../services/pricingServiceV2';
import { calculatePartBendingCost } from '../../services/bendingPricingService';
import { applyVolumeDiscount, type DiscountTier } from '../../services/calculationHelpers';
import {
  buildVn2026PricingPreset,
  CURRENCY_PRESETS,
  VN_2026_CUT_RATES_BY_GROUP,
} from '@smart-cut/core/services/vnWorkshopPresets';
import { useI18n, translateMaterialName } from '../../i18n';
import { getMobileSafeSnackbarProps, useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import BendingConfigSection from './BendingConfigSection';

const MATERIAL_GROUP_LABELS: { key: string; label: string; defaultRate: number }[] = [
  { key: 'Mild Steel', label: 'Thép đen (Mild Steel)', defaultRate: VN_2026_CUT_RATES_BY_GROUP['Mild Steel'] },
  { key: 'Galvanized Steel', label: 'Tôn mạ kẽm (Galvanized)', defaultRate: VN_2026_CUT_RATES_BY_GROUP['Galvanized Steel'] },
  { key: 'Stainless Steel', label: 'Inox (Stainless Steel)', defaultRate: VN_2026_CUT_RATES_BY_GROUP['Stainless Steel'] },
  { key: 'Aluminum', label: 'Nhôm (Aluminum)', defaultRate: VN_2026_CUT_RATES_BY_GROUP['Aluminum'] },
  { key: 'Copper', label: 'Đồng (Copper)', defaultRate: VN_2026_CUT_RATES_BY_GROUP['Copper'] },
];

export default function PricingTab() {
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const { isMobile } = useResponsiveLayout();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [discountTiers, setDiscountTiers] = useState<DiscountTier[]>([]);
  const [showAllCutRates, setShowAllCutRates] = useState(false);

  // Live Simulator sample part inputs
  const [simMat, setSimMat] = useState<string>('Mild Steel');
  const [simThk, setSimThk] = useState<number>(3);
  const [simCutM, setSimCutM] = useState<number>(1.5);
  const [simHoles, setSimHoles] = useState<number>(12);
  const [simQty, setSimQty] = useState<number>(10);

  useEffect(() => {
    const loadSettings = async () => {
      try {
        setLoading(true);
        const [data, tiers] = await Promise.all([
          getAppSettings(),
          getVolumeDiscountTiers(),
        ]);
        setSettings(data);
        setDiscountTiers(tiers);
        setIsDirty(false);
        if (data.material_selection_mode === 'fixed_default' && data.default_material_group) {
          setSimMat(data.default_material_group);
        }
      } catch (err: any) {
        setError(err.message || t.settings.failedToLoad);
      } finally {
        setLoading(false);
      }
    };

    loadSettings();
  }, []);

  const updateSettingsDraft = (next: AppSettings) => {
    setSettings(next);
    setIsDirty(true);
  };

  const handleSave = async () => {
    if (!settings) return;

    try {
      setSaving(true);
      await updateAppSettings(settings);
      await saveVolumeDiscountTiers(discountTiers);
      clearPricingCache();
      setIsDirty(false);
      setSuccess(isVi ? 'Đã lưu cấu hình tính giá thành công' : 'Pricing settings saved');
    } catch (err: any) {
      setError(err.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleApplyVnPricingPreset = () => {
    if (!settings) return;
    const ok = confirm(
      isVi
        ? 'Áp dụng bộ thông số giá chuẩn xưởng cơ khí VN (2026): Tiền tệ VNĐ, Hệ số cắt (Thép 3k / Inox 6.5k / Nhôm 7.5k), Bảng bậc chấn CNC + hệ số vật liệu + phí gá 20k, chống cộng đúp phí lỗ, Markup công = 0% (giá bán trực tiếp), VAT 8%, làm tròn 1,000đ? Bạn vẫn có thể chỉnh lại trước khi bấm Lưu.'
        : 'Apply Vietnam 2026 workshop pricing preset (VND, direct selling rates, tiered bending, anti-double-charge holes, 1,000 VND rounding)? You can review and edit before saving.'
    );
    if (!ok) return;
    const preset = buildVn2026PricingPreset();
    updateSettingsDraft({ ...settings, ...preset });
    setSuccess(
      isVi
        ? 'Đã nạp bộ thông số chuẩn xưởng VN (2026) — hãy kiểm tra ở Máy tính thử rồi bấm Lưu cài đặt.'
        : 'Loaded VN 2026 preset — check Live Preview then click Save.'
    );
  };

  const handleChange = (field: keyof AppSettings) => (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    if (!settings) return;
    const value = e.target.type === 'number' ? parseFloat(e.target.value) || 0 : e.target.value;
    updateSettingsDraft({ ...settings, [field]: value });
  };

  const currencyUnit = settings?.currency_symbol?.trim() || settings?.currency_code || 'VNĐ';
  const isFixedMaterialActive =
    settings?.material_selection_mode === 'fixed_default' && Boolean(settings?.default_material_group);

  const visibleCutGroups = useMemo(() => {
    if (!settings) return MATERIAL_GROUP_LABELS;
    if (isFixedMaterialActive && !showAllCutRates) {
      const matched = MATERIAL_GROUP_LABELS.filter(
        (g) => g.key.toLowerCase() === (settings.default_material_group || '').toLowerCase()
      );
      if (matched.length > 0) return matched;
    }
    return MATERIAL_GROUP_LABELS;
  }, [settings, isFixedMaterialActive, showAllCutRates]);

  // Live Quote Simulator (uses exact core pricing helpers!)
  const simResult = useMemo(() => {
    if (!settings) return null;
    const cutMode = settings.cutting_pricing_mode || 'length_x_thickness';
    let cutUnit = 0;
    if (cutMode === 'length_x_thickness') {
      const rate = resolveCutRatePerMMm(simMat, settings);
      cutUnit = simCutM * simThk * rate;
    } else if (cutMode === 'price_per_meter') {
      const rate = resolveCutRatePerMMm(simMat, settings);
      cutUnit = simCutM * simThk * rate;
    } else {
      const hr = settings.default_hourly_rate || 500000;
      const speedMPerHr = Math.max(30, ((3000 / Math.max(1, simThk / 2)) * 60) / 1000);
      cutUnit = (simCutM / speedMPerHr) * hr;
    }

    const pierceCostPerHole = settings.default_pierce_cost ?? 1000;
    const pierceRes = calculatePiercingCostWithThreshold(
      simHoles + 1,
      pierceCostPerHole,
      1,
      settings.free_pierces ?? 5
    );
    const mockSmallHoles = Array.from({ length: simHoles }, () => ({ perimeter: 25.1 })); // Ø8mm (~25.1mm < 30mm)
    const smallRes = calculateSmallHoleSurcharge(
      mockSmallHoles,
      settings.small_hole_threshold ?? 30,
      settings.free_small_holes ?? 5,
      settings.small_hole_surcharge ?? 2000,
      1
    );
    const holeCombined = combinePiercingAndSmallHoleFees(
      pierceRes.cost,
      smallRes.surcharge,
      settings.hole_fee_combination_mode || 'max_only'
    );

    // 3 sample bends: 1 long 1500mm + 2 short 120mm
    const bendRes = calculatePartBendingCost({
      quantity: simQty,
      thicknessMm: simThk,
      partWeightKg: 6,
      effectiveBendStrokes: 3,
      bendGroups: [
        {
          groupId: 'B1',
          direction: 'UP',
          angleDeg: 90,
          cadInnerRadiusMm: 2,
          effectiveInnerRadiusMm: 2,
          activeLengthMm: 1500,
          spanLengthMm: 1500,
          strokesCount: 1,
          estimatedTonnage: 18,
          segments2D: [],
        },
        {
          groupId: 'B2',
          direction: 'UP',
          angleDeg: 90,
          cadInnerRadiusMm: 2,
          effectiveInnerRadiusMm: 2,
          activeLengthMm: 120,
          spanLengthMm: 120,
          strokesCount: 2,
          estimatedTonnage: 4,
          segments2D: [],
        },
      ],
      maxBendSpanMm: 1500,
      materialGroup: simMat,
      settings,
    });

    const rawUnitFab = cutUnit + holeCombined.totalHoleCost + bendRes.unitBendingCost;
    const markupPct = Math.max(0, settings.default_price_markup || 0);
    const markupUnit = rawUnitFab * (markupPct / 100);
    const markedUnit = rawUnitFab + markupUnit;
    const volRes = applyVolumeDiscount(markedUnit, simQty, discountTiers);
    const netUnit = volRes.unitPrice;
    const taxRate = Math.max(0, settings.default_tax_rate || 0);
    const minOrder = Math.max(0, settings.minimum_order_amount || 0);
    const rawBatchWithTax = Math.max(minOrder, netUnit * simQty * (1 + taxRate / 100));
    const roundStep = Math.max(0, settings.quote_rounding_step || 0);
    const finalBatch =
      roundStep > 1 ? Math.ceil(rawBatchWithTax / roundStep) * roundStep : rawBatchWithTax;

    return {
      cutUnit,
      holeUnit: holeCombined.totalHoleCost,
      pierceRaw: pierceRes.cost,
      smallRaw: smallRes.surcharge,
      bendUnit: bendRes.unitBendingCost,
      markupPct,
      markupUnit,
      discPct: volRes.discountPercent,
      netUnit,
      finalBatch,
      taxRate,
    };
  }, [settings, simMat, simThk, simCutM, simHoles, simQty, discountTiers]);

  if (loading || !settings) {
    return <Typography>{t.common.loading}</Typography>;
  }

  const matchedCurrencyPreset = CURRENCY_PRESETS.find((p) => p.code === settings.currency_code);
  const holeComboMode: HoleFeeCombinationMode = settings.hole_fee_combination_mode || 'max_only';

  return (
    <Box sx={{ maxWidth: 1240, mx: 'auto', pb: 3 }}>
      {/* Sticky Top Action Bar */}
      <Paper
        elevation={1}
        data-testid="pricing-sticky-bar"
        sx={{
          position: 'sticky',
          top: 0,
          zIndex: 10,
          px: 2,
          py: 1.25,
          mb: 2,
          borderRadius: 2,
          border: '1px solid',
          borderColor: isDirty ? 'warning.main' : 'divider',
          bgcolor: 'rgba(255, 255, 255, 0.96)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 1.25,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Typography variant="h6" fontWeight={700} sx={{ lineHeight: 1.2 }}>
            {t.settings.pricingConfiguration}
          </Typography>
          {isDirty ? (
            <Chip
              size="small"
              color="warning"
              label={isVi ? '● Có thay đổi chưa lưu' : '● Unsaved changes'}
              data-testid="pricing-dirty-badge"
              sx={{ fontWeight: 700 }}
            />
          ) : (
            <Chip
              size="small"
              variant="outlined"
              color="success"
              label={isVi ? '✓ Đã đồng bộ' : '✓ Synced'}
            />
          )}
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Button
            size="small"
            variant="outlined"
            startIcon={<AutoFixHighIcon fontSize="small" />}
            onClick={handleApplyVnPricingPreset}
            data-testid="pricing-apply-vn-preset-btn"
            sx={{ textTransform: 'none', fontWeight: 600 }}
          >
            {isVi ? 'Nạp bộ giá mẫu VN (2026)' : 'Load VN 2026 Preset'}
          </Button>
          <Button
            size="small"
            variant="contained"
            startIcon={<SaveIcon fontSize="small" />}
            onClick={handleSave}
            disabled={saving}
            data-testid="pricing-sticky-save-btn"
            sx={{ fontWeight: 700 }}
          >
            {saving ? t.settings.saving : t.settings.saveSettings}
          </Button>
        </Box>
      </Paper>

      {/* Main 2-Column Layout */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'minmax(0, 1.85fr) minmax(300px, 1fr)',
          gap: 2.5,
          alignItems: 'start',
        }}
      >
        {/* LEFT COLUMN: 4 Logical Cards */}
        <Box sx={{ display: 'grid', gap: 2.5, minWidth: 0 }}>
          {/* CARD 1: Cutting Formula + Hourly Rate + Unified Piercing & Small Holes */}
          <Paper sx={{ p: 2, border: '1px solid', borderColor: 'primary.light', minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 1 }}>
              <Typography variant="subtitle1" fontWeight="bold" color="primary.main">
                1. Công thức tính giá cắt Laser/Plasma &amp; Phí lỗ
              </Typography>
              {isFixedMaterialActive && !showAllCutRates && (
                <Chip
                  size="small"
                  color="primary"
                  variant="outlined"
                  label={`${isVi ? 'Đồng bộ cố định' : 'Fixed'}: ${translateMaterialName(settings.default_material_group || '', language)}`}
                />
              )}
            </Box>

            <FormControl fullWidth sx={{ mb: 1.5 }}>
              <RadioGroup
                value={settings.cutting_pricing_mode || 'length_x_thickness'}
                onChange={(e) =>
                  updateSettingsDraft({
                    ...settings,
                    cutting_pricing_mode: e.target.value as CuttingPricingMode,
                  })
                }
              >
                <FormControlLabel
                  value="length_x_thickness"
                  control={<Radio size="small" />}
                  label={
                    <Box>
                      <Typography variant="body2" fontWeight="bold">
                        Chiều dài cắt (m) × Độ dày (mm) × Hệ số vật liệu (Khuyên dùng)
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        Chuẩn xưởng gia công VN — nhập 1 hệ số cho từng nhóm vật liệu, tự nhân theo độ dày
                      </Typography>
                    </Box>
                  }
                />
                <FormControlLabel
                  value="price_per_meter"
                  control={<Radio size="small" />}
                  label={
                    <Box>
                      <Typography variant="body2">Đơn giá cố định theo từng độ dày (₫/m trong Kho vật liệu)</Typography>
                      <Typography variant="caption" color="text.secondary">
                        Dùng trực tiếp cột Giá cắt / mét đã cài riêng cho từng tấm trong Kho vật liệu
                      </Typography>
                    </Box>
                  }
                />
                <FormControlLabel
                  value="hourly_rate"
                  control={<Radio size="small" />}
                  label={
                    <Box>
                      <Typography variant="body2">Tính theo giờ máy &amp; tốc độ cắt (mm/phút → m/giờ)</Typography>
                      <Typography variant="caption" color="text.secondary">
                        Quy đổi từ giá giờ máy chia tốc độ cắt thực tế của vật liệu
                      </Typography>
                    </Box>
                  }
                />
              </RadioGroup>
            </FormControl>

            {(settings.cutting_pricing_mode || 'length_x_thickness') === 'length_x_thickness' && (
              <Box sx={{ p: 1.5, bgcolor: '#f8fafc', borderRadius: 1, mb: 2 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 1 }}>
                  <Typography variant="caption" fontWeight="bold" color="text.secondary">
                    Hệ số đơn giá cắt ({currencyUnit} / mét cắt / mm độ dày):
                  </Typography>
                  {isFixedMaterialActive && (
                    <Button
                      size="small"
                      variant="text"
                      onClick={() => setShowAllCutRates((prev) => !prev)}
                      data-testid="pricing-toggle-all-cut-rates-btn"
                      sx={{ textTransform: 'none', py: 0, fontWeight: 700 }}
                    >
                      {showAllCutRates
                        ? `Chỉ hiện ${translateMaterialName(settings.default_material_group || '', language)}`
                        : 'Hiện đủ 5 nhóm vật liệu'}
                    </Button>
                  )}
                </Box>

                <Box sx={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 1.25 }}>
                  {(!isFixedMaterialActive || showAllCutRates) && (
                    <TextField
                      size="small"
                      label={`Hệ số mặc định (${currencyUnit}/m/mm)`}
                      type="number"
                      value={settings.default_cut_rate_per_m_mm ?? 3000}
                      onChange={(e) =>
                        updateSettingsDraft({
                          ...settings,
                          default_cut_rate_per_m_mm: Math.max(0, parseFloat(e.target.value) || 0),
                        })
                      }
                      inputProps={{ min: 0, step: 100, inputMode: 'decimal' }}
                    />
                  )}
                  {visibleCutGroups.map((grp) => {
                    const val = settings.cut_rates_by_material_group?.[grp.key] ?? grp.defaultRate;
                    return (
                      <TextField
                        key={grp.key}
                        size="small"
                        label={grp.label}
                        type="number"
                        value={val}
                        onChange={(e) =>
                          updateSettingsDraft({
                            ...settings,
                            cut_rates_by_material_group: {
                              ...(settings.cut_rates_by_material_group || {}),
                              [grp.key]: Math.max(0, parseFloat(e.target.value) || 0),
                            },
                          })
                        }
                        inputProps={{ min: 0, step: 100, inputMode: 'decimal' }}
                      />
                    );
                  })}
                </Box>

                <Typography variant="caption" color="primary.dark" display="block" sx={{ mt: 1 }}>
                  Ví dụ: Cắt 1m Thép đen dày 3mm = 1 × 3 ×{' '}
                  {(settings.cut_rates_by_material_group?.['Mild Steel'] ?? settings.default_cut_rate_per_m_mm ?? 3000).toLocaleString('en-US')}{' '}
                  = {((settings.cut_rates_by_material_group?.['Mild Steel'] ?? settings.default_cut_rate_per_m_mm ?? 3000) * 3).toLocaleString('en-US')} {currencyUnit}/m
                </Typography>
              </Box>
            )}

            {settings.cutting_pricing_mode === 'hourly_rate' && (
              <Box sx={{ p: 1.5, bgcolor: '#f8fafc', borderRadius: 1, mb: 2 }}>
                <TextField
                  size="small"
                  label={`${t.settings.defaultHourlyRate} (${currencyUnit}/giờ)`}
                  helperText={t.settings.defaultHourlyRateHelper}
                  type="number"
                  value={settings.default_hourly_rate}
                  onChange={handleChange('default_hourly_rate')}
                  inputProps={{ min: 0, step: 50000, inputMode: 'decimal' }}
                  sx={{ maxWidth: 320 }}
                  fullWidth
                />
              </Box>
            )}

            {/* Unified Piercing + Small Hole Surcharge with Anti-Double-Charge Selector */}
            <Box sx={{ p: 1.5, bgcolor: '#fff8e1', borderRadius: 1, border: '1px solid #fde68a' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 1.25 }}>
                <Typography variant="caption" fontWeight="bold" color="warning.dark">
                  Phí mồi lỗ &amp; Phụ phí lỗ nhỏ (Gộp chung để kiểm soát cộng đúp):
                </Typography>
                <FormControl size="small" sx={{ minWidth: 260, bgcolor: '#fff' }}>
                  <Select
                    value={holeComboMode}
                    data-testid="pricing-hole-combo-mode-select"
                    onChange={(e) =>
                      updateSettingsDraft({
                        ...settings,
                        hole_fee_combination_mode: e.target.value as HoleFeeCombinationMode,
                      })
                    }
                  >
                    <MenuItem value="max_only">
                      Lấy mức cao hơn — Không cộng đúp (Khuyên dùng)
                    </MenuItem>
                    <MenuItem value="additive">
                      Cộng dồn cả phí mồi + phụ phí lỗ nhỏ (như cũ)
                    </MenuItem>
                  </Select>
                </FormControl>
              </Box>

              <Box sx={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'minmax(0, 1fr) minmax(0, 1.35fr)', gap: 1.25 }}>
                <Paper variant="outlined" sx={{ p: 1.25, bgcolor: '#ffffff' }}>
                  <Typography variant="caption" fontWeight={700} display="block" sx={{ mb: 1 }}>
                    A. Phí mồi lỗ (mọi biên dạng)
                  </Typography>
                  <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 0.85fr) minmax(0, 1.15fr)', gap: 0.75 }}>
                    <TextField
                      size="small"
                      label="Miễn phí"
                      type="number"
                      value={settings.free_pierces ?? 5}
                      onChange={(e) =>
                        updateSettingsDraft({
                          ...settings,
                          free_pierces: Math.max(0, parseInt(e.target.value, 10) || 0),
                        })
                      }
                      inputProps={{ min: 0, step: 1, inputMode: 'numeric', style: { paddingLeft: 10, paddingRight: 8 } }}
                    />
                    <TextField
                      size="small"
                      label={`Đơn giá (${currencyUnit})`}
                      type="number"
                      value={settings.default_pierce_cost ?? 1000}
                      onChange={(e) =>
                        updateSettingsDraft({
                          ...settings,
                          default_pierce_cost: Math.max(0, parseFloat(e.target.value) || 0),
                        })
                      }
                      inputProps={{ min: 0, step: 100, inputMode: 'decimal', style: { paddingLeft: 10, paddingRight: 8 } }}
                    />
                  </Box>
                </Paper>

                <Paper variant="outlined" sx={{ p: 1.25, bgcolor: '#ffffff' }}>
                  <Typography variant="caption" fontWeight={700} display="block" sx={{ mb: 1 }}>
                    B. Phụ phí lỗ nhỏ (hao bép cắt)
                  </Typography>
                  <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 0.9fr) minmax(0, 0.85fr) minmax(0, 1.25fr)', gap: 0.75 }}>
                    <TextField
                      size="small"
                      label="Chu vi <"
                      type="number"
                      value={settings.small_hole_threshold}
                      onChange={handleChange('small_hole_threshold')}
                      inputProps={{ min: 0, step: 1, inputMode: 'decimal', style: { paddingLeft: 8, paddingRight: 6 } }}
                    />
                    <TextField
                      size="small"
                      label="Miễn phí"
                      type="number"
                      value={settings.free_small_holes}
                      onChange={handleChange('free_small_holes')}
                      inputProps={{ min: 0, step: 1, inputMode: 'numeric', style: { paddingLeft: 8, paddingRight: 6 } }}
                    />
                    <TextField
                      size="small"
                      label={`Phụ phí (${currencyUnit})`}
                      type="number"
                      value={settings.small_hole_surcharge}
                      onChange={handleChange('small_hole_surcharge')}
                      inputProps={{ min: 0, step: 100, inputMode: 'decimal', style: { paddingLeft: 8, paddingRight: 6 } }}
                    />
                  </Box>
                </Paper>
              </Box>
            </Box>
          </Paper>

          {/* CARD 2: Smart CNC Bending Pricing v2 & Technical 3D STEP Bend Compensation */}
          <BendingConfigSection
            settings={settings}
            onChange={updateSettingsDraft}
            isMobile={isMobile}
          />

          {/* CARD 3: Sheet Strategy, Markup (Clarified) & Volume Discount Tiers */}
          <Paper sx={{ p: 2, minWidth: 0 }}>
            <Typography variant="subtitle1" fontWeight="bold" color="primary.main" gutterBottom>
              3. Chiến lược tính Tấm tôn, Biên lợi nhuận &amp; Chiết khấu SL
            </Typography>

            {/* Clarified Markup Box */}
            <Box sx={{ p: 1.5, bgcolor: '#f8fafc', borderRadius: 1.5, border: '1px solid #e2e8f0', mb: 2 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 1 }}>
                <Typography variant="subtitle2" fontWeight={700}>
                  Biên lợi nhuận cộng thêm (Markup)
                </Typography>
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => updateSettingsDraft({ ...settings, default_price_markup: 0 })}
                  data-testid="pricing-zero-markup-btn"
                  sx={{ textTransform: 'none', fontWeight: 700 }}
                >
                  Đặt 0% (Đã nhập giá bán trực tiếp)
                </Button>
              </Box>

              <Box sx={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 1.5 }}>
                <TextField
                  size="small"
                  label={isVi ? 'Cộng thêm vào công gia công (%)' : t.settings.priceMarkupPercent}
                  type="number"
                  value={settings.default_price_markup}
                  onChange={handleChange('default_price_markup')}
                  helperText={
                    isVi
                      ? 'Đặt 0% nếu đơn giá cắt/chấn bên trên đã là giá bán ra thị trường'
                      : t.settings.appliedToSubtotal
                  }
                  inputProps={{ min: 0, inputMode: 'decimal' }}
                />
                <TextField
                  size="small"
                  label={isVi ? 'Cộng thêm vào giá vật liệu tấm (%)' : t.settings.materialMarkupPercent}
                  type="number"
                  value={settings.default_material_markup}
                  onChange={handleChange('default_material_markup')}
                  helperText={
                    isVi
                      ? 'Bù hao hụt đề-xê & vận chuyển phôi tôn về xưởng'
                      : t.settings.appliedToMaterial
                  }
                  inputProps={{ min: 0, inputMode: 'decimal' }}
                />
              </Box>

              {settings.default_price_markup > 0 && (
                <Alert severity="warning" sx={{ mt: 1.25, py: 0.25 }} data-testid="pricing-markup-warning">
                  {isVi
                    ? `Lưu ý: Hệ thống đang cộng thêm +${settings.default_price_markup}% lên toàn bộ tiền cắt, phí lỗ và công chấn ở trên.`
                    : `Note: +${settings.default_price_markup}% markup is currently applied on top of cutting, hole & bending rates.`}
                </Alert>
              )}
            </Box>

            {/* Sheet Strategy */}
            <Box sx={{ mb: 2 }}>
              <Typography variant="subtitle2" fontWeight={700} gutterBottom>
                {t.settings.pricingStrategy}
              </Typography>
              <FormControl fullWidth>
                <RadioGroup
                  value={settings.pricing_strategy}
                  onChange={(e) =>
                    updateSettingsDraft({
                      ...settings,
                      pricing_strategy: e.target.value as AppSettings['pricing_strategy'],
                    })
                  }
                >
                  <FormControlLabel
                    value="hybrid"
                    control={<Radio size="small" />}
                    label={
                      <Box>
                        <Typography variant="body2" fontWeight={600}>{t.settings.hybridRecommended}</Typography>
                        <Typography variant="caption" color="text.secondary">{t.settings.hybridDescription}</Typography>
                      </Box>
                    }
                  />
                  <FormControlLabel
                    value="sheet_based"
                    control={<Radio size="small" />}
                    label={
                      <Box>
                        <Typography variant="body2">{t.settings.sheetBased}</Typography>
                        <Typography variant="caption" color="text.secondary">{t.settings.sheetBasedDescription}</Typography>
                      </Box>
                    }
                  />
                  <FormControlLabel
                    value="utilization_based"
                    control={<Radio size="small" />}
                    label={
                      <Box>
                        <Typography variant="body2">{t.settings.utilizationBased}</Typography>
                        <Typography variant="caption" color="text.secondary">{t.settings.utilizationBasedDescription}</Typography>
                      </Box>
                    }
                  />
                </RadioGroup>
              </FormControl>

              {settings.pricing_strategy === 'hybrid' && (
                <Box sx={{ mt: 1.25, display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 1.5 }}>
                  <TextField
                    size="small"
                    label={t.settings.minUtilizationThreshold}
                    type="number"
                    value={settings.min_utilization_threshold}
                    onChange={handleChange('min_utilization_threshold')}
                    inputProps={{ inputMode: 'decimal' }}
                  />
                  <TextField
                    size="small"
                    label={t.settings.scrapValuePercent}
                    type="number"
                    value={settings.scrap_value_percent}
                    onChange={handleChange('scrap_value_percent')}
                    inputProps={{ inputMode: 'decimal' }}
                  />
                </Box>
              )}
            </Box>

            <Divider sx={{ my: 1.5 }} />

            {/* Volume Discount Tiers */}
            <Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                <Typography variant="subtitle2" fontWeight={700}>
                  {t.supplementary?.volumeDiscountTiers || 'Chiết khấu số lượng'}
                </Typography>
                <IconButton
                  size="small"
                  color="primary"
                  data-testid="pricing-add-discount-tier-btn"
                  onClick={() => {
                    setDiscountTiers([...discountTiers, { minQty: 10, discountPercent: 5 }]);
                    setIsDirty(true);
                  }}
                >
                  <AddIcon />
                </IconButton>
              </Box>
              {discountTiers.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  Chưa có bậc chiết khấu. Bấm + để thêm.
                </Typography>
              ) : isMobile ? (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }} data-testid="pricing-discount-tiers-mobile">
                  {discountTiers.map((tier, idx) => (
                    <Box
                      key={idx}
                      sx={{
                        display: 'grid',
                        gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) auto',
                        gap: 1,
                        alignItems: 'center',
                      }}
                    >
                      <TextField
                        type="number"
                        size="small"
                        label={t.supplementary?.minQty || 'Min Qty'}
                        value={tier.minQty}
                        onChange={(e) => {
                          const updated = [...discountTiers];
                          updated[idx] = { ...tier, minQty: parseInt(e.target.value, 10) || 0 };
                          setDiscountTiers(updated);
                          setIsDirty(true);
                        }}
                        inputProps={{ min: 1, inputMode: 'numeric' }}
                      />
                      <TextField
                        type="number"
                        size="small"
                        label={t.supplementary?.discountPercent || 'Discount %'}
                        value={tier.discountPercent}
                        onChange={(e) => {
                          const updated = [...discountTiers];
                          updated[idx] = { ...tier, discountPercent: parseFloat(e.target.value) || 0 };
                          setDiscountTiers(updated);
                          setIsDirty(true);
                        }}
                        inputProps={{ min: 0, max: 100, step: 0.5, inputMode: 'decimal' }}
                      />
                      <IconButton
                        size="small"
                        color="error"
                        onClick={() => {
                          setDiscountTiers(discountTiers.filter((_, i) => i !== idx));
                          setIsDirty(true);
                        }}
                        sx={{ minWidth: 38, minHeight: 38 }}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Box>
                  ))}
                </Box>
              ) : (
                <TableContainer sx={{ overflowX: 'auto' }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>{t.supplementary?.minQty || 'SL tối thiểu'}</TableCell>
                        <TableCell>{t.supplementary?.discountPercent || 'Giảm %'}</TableCell>
                        <TableCell width={48}></TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {discountTiers.map((tier, idx) => (
                        <TableRow key={idx}>
                          <TableCell>
                            <TextField
                              type="number"
                              size="small"
                              value={tier.minQty}
                              onChange={(e) => {
                                const updated = [...discountTiers];
                                updated[idx] = { ...tier, minQty: parseInt(e.target.value, 10) || 0 };
                                setDiscountTiers(updated);
                                setIsDirty(true);
                              }}
                              inputProps={{ min: 1, inputMode: 'numeric' }}
                              sx={{ width: 100 }}
                            />
                          </TableCell>
                          <TableCell>
                            <TextField
                              type="number"
                              size="small"
                              value={tier.discountPercent}
                              onChange={(e) => {
                                const updated = [...discountTiers];
                                updated[idx] = { ...tier, discountPercent: parseFloat(e.target.value) || 0 };
                                setDiscountTiers(updated);
                                setIsDirty(true);
                              }}
                              inputProps={{ min: 0, max: 100, step: 0.5, inputMode: 'decimal' }}
                              sx={{ width: 100 }}
                            />
                          </TableCell>
                          <TableCell>
                            <IconButton
                              size="small"
                              color="error"
                              onClick={() => {
                                setDiscountTiers(discountTiers.filter((_, i) => i !== idx));
                                setIsDirty(true);
                              }}
                            >
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </Box>
          </Paper>

          {/* CARD 4: Tax, Synchronized Currency Preset, Order Rules & Quote Rounding (Merged) */}
          <Paper sx={{ p: 2, minWidth: 0 }}>
            <Typography variant="subtitle1" fontWeight="bold" color="primary.main" gutterBottom>
              4. Thuế VAT, Tiền tệ &amp; Quy định Đơn hàng
            </Typography>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: isMobile ? '1fr' : 'repeat(3, minmax(0, 1fr))',
                gap: 1.5,
                mt: 1,
              }}
            >
              <FormControl size="small" fullWidth>
                <InputLabel>{isVi ? 'Tiền tệ (Preset đồng bộ)' : 'Currency Preset'}</InputLabel>
                <Select
                  value={matchedCurrencyPreset ? matchedCurrencyPreset.code : 'CUSTOM'}
                  label={isVi ? 'Tiền tệ (Preset đồng bộ)' : 'Currency Preset'}
                  data-testid="pricing-currency-preset-select"
                  onChange={(e) => {
                    const code = e.target.value;
                    const preset = CURRENCY_PRESETS.find((p) => p.code === code);
                    if (preset) {
                      updateSettingsDraft({
                        ...settings,
                        currency_code: preset.code,
                        currency_symbol: preset.symbol,
                      });
                    }
                  }}
                >
                  {CURRENCY_PRESETS.map((p) => (
                    <MenuItem key={p.code} value={p.code}>
                      {isVi ? p.labelVi : p.labelEn}
                    </MenuItem>
                  ))}
                  {!matchedCurrencyPreset && (
                    <MenuItem value="CUSTOM">
                      {settings.currency_code} ({settings.currency_symbol})
                    </MenuItem>
                  )}
                </Select>
              </FormControl>

              <TextField
                size="small"
                label={t.settings.taxRatePercent}
                type="number"
                value={settings.default_tax_rate}
                onChange={handleChange('default_tax_rate')}
                inputProps={{ min: 0, max: 50, inputMode: 'decimal' }}
              />

              <FormControl size="small" fullWidth>
                <InputLabel>{isVi ? 'Làm tròn báo giá' : 'Quote Rounding'}</InputLabel>
                <Select
                  value={settings.quote_rounding_step ?? 0}
                  label={isVi ? 'Làm tròn báo giá' : 'Quote Rounding'}
                  data-testid="pricing-rounding-step-select"
                  onChange={(e) =>
                    updateSettingsDraft({
                      ...settings,
                      quote_rounding_step: Number(e.target.value) || 0,
                    })
                  }
                >
                  <MenuItem value={0}>{isVi ? 'Không làm tròn (giữ nguyên)' : 'No rounding'}</MenuItem>
                  <MenuItem value={1000}>{isVi ? 'Làm tròn lên 1,000đ' : 'Round up to 1,000'}</MenuItem>
                  <MenuItem value={5000}>{isVi ? 'Làm tròn lên 5,000đ' : 'Round up to 5,000'}</MenuItem>
                  <MenuItem value={10000}>{isVi ? 'Làm tròn lên 10,000đ' : 'Round up to 10,000'}</MenuItem>
                </Select>
              </FormControl>

              <TextField
                size="small"
                label={`${t.settings.minimumOrderAmount} (${currencyUnit})`}
                type="number"
                value={settings.minimum_order_amount}
                onChange={handleChange('minimum_order_amount')}
                inputProps={{ min: 0, step: 50000, inputMode: 'decimal' }}
              />

              <TextField
                size="small"
                label={t.settings.defaultValidityDays}
                type="number"
                value={settings.default_validity_days}
                onChange={handleChange('default_validity_days')}
                inputProps={{ min: 1, inputMode: 'numeric' }}
              />

              <TextField
                size="small"
                label={isVi ? 'Đặt cọc mặc định (%)' : 'Default Deposit (%)'}
                type="number"
                value={settings.default_deposit_percent ?? 50}
                onChange={(e) =>
                  updateSettingsDraft({
                    ...settings,
                    default_deposit_percent: Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)),
                  })
                }
                inputProps={{ min: 0, max: 100, inputMode: 'numeric' }}
              />
            </Box>
          </Paper>

          {/* Bottom Save Button (preserved for test & bottom-scroll compatibility) */}
          <Button
            variant="contained"
            size="large"
            startIcon={<SaveIcon />}
            onClick={handleSave}
            disabled={saving}
            data-testid="pricing-save-settings-btn"
          >
            {saving ? t.settings.saving : t.settings.saveSettings}
          </Button>
        </Box>

        {/* RIGHT COLUMN (STICKY): Live Quote Simulator */}
        {simResult && (
          <Paper
            data-testid="pricing-live-simulator"
            sx={{
              p: 2,
              border: '2px solid',
              borderColor: 'primary.light',
              borderRadius: 2,
              position: isMobile ? 'static' : 'sticky',
              top: 76,
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                <CalculateIcon fontSize="small" color="primary" />
                <Typography variant="subtitle2" fontWeight={800}>
                  {isVi ? 'Tính thử nhanh 1 chi tiết' : 'Live Quote Preview'}
                </Typography>
              </Box>
              <Chip size="small" color="primary" label="Live" sx={{ fontWeight: 700, height: 20 }} />
            </Box>
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.5 }}>
              {isVi
                ? 'Kiểm chứng ngay đơn giá cắt, lỗ, chấn & markup trước khi bấm Lưu.'
                : 'Preview live cutting, hole, bending & markup results before saving.'}
            </Typography>

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 1,
                p: 1.25,
                bgcolor: '#f8fafc',
                borderRadius: 1.5,
                border: '1px solid #e2e8f0',
                mb: 1.5,
              }}
            >
              <FormControl size="small" fullWidth>
                <InputLabel>{isVi ? 'Vật liệu' : 'Material'}</InputLabel>
                <Select
                  value={simMat}
                  label={isVi ? 'Vật liệu' : 'Material'}
                  onChange={(e) => setSimMat(e.target.value)}
                >
                  <MenuItem value="Mild Steel">Thép đen</MenuItem>
                  <MenuItem value="Stainless Steel">Inox 304</MenuItem>
                  <MenuItem value="Aluminum">Nhôm 5052</MenuItem>
                  <MenuItem value="Galvanized Steel">Tôn kẽm</MenuItem>
                </Select>
              </FormControl>

              <FormControl size="small" fullWidth>
                <InputLabel>{isVi ? 'Độ dày' : 'Thickness'}</InputLabel>
                <Select
                  value={simThk}
                  label={isVi ? 'Độ dày' : 'Thickness'}
                  onChange={(e) => setSimThk(Number(e.target.value))}
                >
                  {[1.5, 2, 3, 5, 8].map((tVal) => (
                    <MenuItem key={tVal} value={tVal}>
                      {tVal} mm
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              <TextField
                size="small"
                label={isVi ? 'Cắt (m)' : 'Cut (m)'}
                type="number"
                value={simCutM}
                onChange={(e) => setSimCutM(Math.max(0, parseFloat(e.target.value) || 0))}
                inputProps={{ min: 0, step: 0.2 }}
              />

              <TextField
                size="small"
                label={isVi ? 'Lỗ Ø8' : 'Ø8 Holes'}
                type="number"
                value={simHoles}
                onChange={(e) => setSimHoles(Math.max(0, parseInt(e.target.value, 10) || 0))}
                inputProps={{ min: 0, step: 1 }}
              />

              <FormControl size="small" fullWidth sx={{ gridColumn: 'span 2' }}>
                <InputLabel>{isVi ? 'Số lượng (cái)' : 'Quantity'}</InputLabel>
                <Select
                  value={simQty}
                  label={isVi ? 'Số lượng (cái)' : 'Quantity'}
                  onChange={(e) => setSimQty(Number(e.target.value))}
                >
                  <MenuItem value={1}>1 cái (đơn lẻ)</MenuItem>
                  <MenuItem value={10}>10 cái</MenuItem>
                  <MenuItem value={50}>50 cái</MenuItem>
                  <MenuItem value={100}>100 cái</MenuItem>
                </Select>
              </FormControl>

              <Typography variant="caption" color="text.secondary" sx={{ gridColumn: 'span 2' }}>
                Mẫu chấn: <strong>3 nhát</strong> (1 đường 1.5m + 2 tai 0.12m)
              </Typography>
            </Box>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                <Typography variant="caption" color="text.secondary">Cắt Laser (1 cái):</Typography>
                <Typography variant="caption" fontWeight={700}>
                  {Math.round(simResult.cutUnit).toLocaleString('en-US')} {currencyUnit}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                <Typography variant="caption" color="text.secondary">
                  {holeComboMode === 'max_only' ? 'Phí lỗ (không cộng đúp):' : 'Phí lỗ (cộng đúp):'}
                </Typography>
                <Typography variant="caption" fontWeight={700}>
                  {Math.round(simResult.holeUnit).toLocaleString('en-US')} {currencyUnit}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                <Typography variant="caption" color="text.secondary">Công chấn CNC (gồm gá chia lô):</Typography>
                <Typography variant="caption" fontWeight={700}>
                  {Math.round(simResult.bendUnit).toLocaleString('en-US')} {currencyUnit}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                <Typography variant="caption" color="text.secondary">
                  Markup công ({simResult.markupPct}%):
                </Typography>
                <Typography
                  variant="caption"
                  fontWeight={700}
                  color={simResult.markupPct > 0 ? 'warning.dark' : 'text.secondary'}
                >
                  +{Math.round(simResult.markupUnit).toLocaleString('en-US')} {currencyUnit}
                </Typography>
              </Box>
              {simResult.discPct > 0 && (
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="caption" color="text.secondary">Chiết khấu SL:</Typography>
                  <Typography variant="caption" fontWeight={700} color="success.main">
                    -{simResult.discPct}%
                  </Typography>
                </Box>
              )}

              <Divider sx={{ my: 0.5 }} />

              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <Typography variant="body2" fontWeight={800}>Đơn giá gia công / cái:</Typography>
                <Typography variant="subtitle1" fontWeight={800} color="primary.main">
                  {Math.round(simResult.netUnit).toLocaleString('en-US')} {currencyUnit}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                <Typography variant="caption" color="text.secondary">
                  Tổng lô {simQty} cái (+ VAT {simResult.taxRate}%):
                </Typography>
                <Typography variant="caption" fontWeight={800}>
                  {Math.round(simResult.finalBatch).toLocaleString('en-US')} {currencyUnit}
                </Typography>
              </Box>
            </Box>
          </Paper>
        )}
      </Box>

      <Snackbar open={!!error} autoHideDuration={6000} onClose={() => setError(null)} {...getMobileSafeSnackbarProps(isMobile)}>
        <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>
      </Snackbar>
      <Snackbar open={!!success} autoHideDuration={4000} onClose={() => setSuccess(null)} {...getMobileSafeSnackbarProps(isMobile)}>
        <Alert severity="success" onClose={() => setSuccess(null)}>{success}</Alert>
      </Snackbar>
    </Box>
  );
}
