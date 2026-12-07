/**
 * Bending Pricing (v2: Thickness Tiers, Per-Meter Mode, Material Multipliers, Setup Fee)
 * & Sheet Metal Bend Compensation Configuration Section
 * Mounted inside PricingTab (Settings).
 *
 * Responsive guarantee: 0px horizontal overflow on 360px Mobile, 768px Tablet, and 1440px PC.
 */

import { useEffect, useState } from 'react';
import type { SxProps, Theme } from '@mui/material/styles';
import {
  Box,
  Button,
  Chip,
  Collapse,
  FormControl,
  FormControlLabel,
  IconButton,
  MenuItem,
  Paper,
  Radio,
  RadioGroup,
  Select,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import RestoreIcon from '@mui/icons-material/Restore';
import type {
  AppSettings,
  BendCompensationMode,
  BendingPricingMode,
  BendingThicknessTier,
  ShopBendDeductionRule,
} from '../../services/database/types';
import {
  calculatePartBendingCost,
  DEFAULT_SHOP_BEND_RULES,
} from '../../services/bendingPricingService';
import {
  DEFAULT_BENDING_MATERIAL_MULTIPLIERS,
  DEFAULT_BENDING_THICKNESS_TIERS,
} from '@smart-cut/core/services/vnWorkshopPresets';

interface BendingConfigSectionProps {
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
  isMobile: boolean;
}

const BEND_MATERIAL_GROUPS = [
  { value: 'Mild Steel', label: 'Thép đen (CT3 / SS400)' },
  { value: 'Stainless Steel', label: 'Inox (SUS304)' },
  { value: 'Aluminum', label: 'Nhôm (A5052)' },
  { value: 'Galvanized Steel', label: 'Tôn mạ kẽm' },
  { value: 'Copper', label: 'Đồng (Copper)' },
];

const BEND_MULTIPLIER_FIELDS: ReadonlyArray<{ key: string; label: string; defaultVal: number }> = [
  { key: 'Mild Steel', label: 'Thép / Tôn kẽm', defaultVal: 1.0 },
  { key: 'Stainless Steel', label: 'Inox 304 / 316', defaultVal: 1.4 },
  { key: 'Aluminum', label: 'Nhôm (5052)', defaultVal: 1.15 },
  { key: 'Copper', label: 'Đồng (Copper)', defaultVal: 1.2 },
];

function getTierLabel(tiers: BendingThicknessTier[], idx: number): string {
  const cur = tiers[idx];
  if (idx === 0) return `≤ ${cur.maxThicknessMm} mm`;
  const prev = tiers[idx - 1];
  if (cur.maxThicknessMm >= 99) return `> ${prev.maxThicknessMm} mm`;
  return `${(prev.maxThicknessMm + 0.1).toFixed(1)} – ${cur.maxThicknessMm} mm`;
}

interface DraftNumberFieldProps {
  value: number;
  min: number;
  max?: number;
  fallback: number;
  onCommit: (next: number) => void;
  label?: string;
  helperText?: string;
  fullWidth?: boolean;
  sx?: SxProps<Theme>;
  inputMode?: 'decimal' | 'numeric';
  testId?: string;
}

function DraftNumberField({
  value,
  min,
  max,
  fallback,
  onCommit,
  label,
  helperText,
  fullWidth,
  sx,
  inputMode = 'decimal',
  testId,
}: DraftNumberFieldProps) {
  const [draft, setDraft] = useState<string>(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const clampFinal = (raw: string): number => {
    const norm = raw.trim().replace(',', '.');
    const parsed = Number(norm);
    let res = norm !== '' && Number.isFinite(parsed) ? Math.max(min, parsed) : fallback;
    if (max !== undefined) {
      res = Math.min(max, res);
    }
    return res;
  };

  return (
    <TextField
      size="small"
      fullWidth={fullWidth}
      label={label}
      helperText={helperText}
      value={draft}
      sx={sx}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const nextRaw = e.target.value;
        setDraft(nextRaw);
        const norm = nextRaw.trim().replace(',', '.');
        if (norm !== '' && !/\.$/.test(norm)) {
          const parsed = Number(norm);
          if (
            Number.isFinite(parsed) &&
            parsed >= min &&
            (max === undefined || parsed <= max)
          ) {
            onCommit(parsed);
          }
        }
      }}
      onBlur={() => {
        setFocused(false);
        const clamped = clampFinal(draft);
        setDraft(String(clamped));
        if (clamped !== value) {
          onCommit(clamped);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          const clamped = clampFinal(draft);
          setDraft(String(clamped));
          if (clamped !== value) {
            onCommit(clamped);
          }
          (e.target as HTMLInputElement).blur();
        }
      }}
      inputProps={{
        inputMode,
        ...(testId ? { 'data-testid': testId } : {}),
      }}
    />
  );
}

export default function BendingConfigSection({
  settings,
  onChange,
  isMobile,
}: BendingConfigSectionProps) {
  const [rulesExpanded, setRulesExpanded] = useState(false);

  const enabled = settings.bending_enabled_auto !== false;
  const pricingMode: BendingPricingMode = settings.bending_pricing_mode || 'per_stroke_tier';
  const compMode: BendCompensationMode = settings.bend_compensation_mode || 'shop_bend_deduction';
  const tiers: BendingThicknessTier[] =
    settings.bending_thickness_tiers && settings.bending_thickness_tiers.length > 0
      ? settings.bending_thickness_tiers
      : DEFAULT_BENDING_THICKNESS_TIERS.map((t) => ({ ...t }));
  const matMultipliers: Record<string, number> = {
    ...DEFAULT_BENDING_MATERIAL_MULTIPLIERS,
    ...(settings.bending_material_multipliers || {}),
  };
  const rules: ShopBendDeductionRule[] =
    settings.shop_bend_deduction_rules && settings.shop_bend_deduction_rules.length > 0
      ? settings.shop_bend_deduction_rules
      : DEFAULT_SHOP_BEND_RULES;

  const sampleSteel = calculatePartBendingCost({
    quantity: 10,
    thicknessMm: 3.0,
    partWeightKg: 5,
    effectiveBendStrokes: 2,
    maxBendSpanMm: 800,
    materialGroup: 'Mild Steel',
    settings: { ...settings, bending_pricing_mode: pricingMode },
  });
  const sampleInox = calculatePartBendingCost({
    quantity: 10,
    thicknessMm: 3.0,
    partWeightKg: 5,
    effectiveBendStrokes: 2,
    maxBendSpanMm: 800,
    materialGroup: 'Stainless Steel',
    settings: { ...settings, bending_pricing_mode: pricingMode },
  });

  const updateTier = (idx: number, field: 'ratePerStroke' | 'ratePerMeter', value: number) => {
    const nextTiers = tiers.map((t, i) => (i === idx ? { ...t, [field]: value } : t));
    const patch: Partial<AppSettings> = {
      bending_thickness_tiers: nextTiers,
    };
    if (idx === 0 && field === 'ratePerStroke') {
      patch.bending_base_rate_per_stroke = value;
    }
    onChange({ ...settings, ...patch });
  };

  const updateMatMultiplier = (key: string, value: number) => {
    const nextMults = { ...matMultipliers, [key]: value };
    if (key === 'Mild Steel') {
      nextMults['Galvanized Steel'] = value;
    }
    onChange({ ...settings, bending_material_multipliers: nextMults });
  };

  const updateRule = (idx: number, patch: Partial<ShopBendDeductionRule>) => {
    const nextRules = rules.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    onChange({ ...settings, shop_bend_deduction_rules: nextRules });
  };

  const handleAddRule = () => {
    const nextRules: ShopBendDeductionRule[] = [
      ...rules,
      {
        materialGroup: 'Mild Steel',
        thicknessMm: 2.0,
        vDieWidthMm: 16,
        bendDeduction90Mm: 3.4,
      },
    ];
    onChange({ ...settings, shop_bend_deduction_rules: nextRules });
  };

  const handleRemoveRule = (idx: number) => {
    if (rules.length <= 1) return;
    const nextRules = rules.filter((_, i) => i !== idx);
    onChange({ ...settings, shop_bend_deduction_rules: nextRules });
  };

  const handleResetDefaultRules = () => {
    onChange({
      ...settings,
      shop_bend_deduction_rules: DEFAULT_SHOP_BEND_RULES.map((r) => ({ ...r })),
    });
  };

  const currencyUnit = settings.currency_symbol?.trim() || settings.currency_code || 'VNĐ';

  return (
    <Paper
      data-testid="bending-config-section"
      sx={{ p: 2, border: '1px solid', borderColor: 'info.light', minWidth: 0 }}
    >
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1,
          flexWrap: 'wrap',
          mb: 1.5,
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="subtitle1" fontWeight="bold" color="info.dark">
            2. Công thức tính giá Công Chấn CNC
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Tự tách từng đường chấn từ DXF / STEP 3D (HEM 180° = 2 nhát), phân biệt loại vật liệu, bậc độ dày &amp; phí gá cữ
          </Typography>
        </Box>

        <FormControlLabel
          sx={{ m: 0 }}
          control={
            <Switch
              size="small"
              color="info"
              checked={enabled}
              onChange={(e) =>
                onChange({ ...settings, bending_enabled_auto: e.target.checked })
              }
              inputProps={{ 'data-testid': 'bending-enabled-switch' } as Record<string, unknown>}
            />
          }
          label={
            <Typography variant="body2" fontWeight={600}>
              Tự động tính chấn
            </Typography>
          }
        />
      </Box>

      {/* Block 1: Smart Bending Pricing v2 */}
      <Box
        sx={{
          p: 1.5,
          bgcolor: '#f0f9ff',
          borderRadius: 1.5,
          mb: 2,
          minWidth: 0,
          opacity: enabled ? 1 : 0.5,
        }}
      >
        {/* Pricing Mode Selector */}
        <FormControl fullWidth sx={{ mb: 1.5 }}>
          <RadioGroup
            value={pricingMode}
            onChange={(e) =>
              onChange({
                ...settings,
                bending_pricing_mode: e.target.value as BendingPricingMode,
              })
            }
          >
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr',
                gap: 1,
              }}
            >
              <Paper
                variant="outlined"
                sx={{
                  px: 1.25,
                  py: 0.75,
                  borderColor: pricingMode === 'per_stroke_tier' ? 'info.main' : 'divider',
                  bgcolor: pricingMode === 'per_stroke_tier' ? '#ffffff' : 'transparent',
                }}
              >
                <FormControlLabel
                  value="per_stroke_tier"
                  control={<Radio size="small" color="info" />}
                  sx={{ m: 0, alignItems: 'flex-start' }}
                  label={
                    <Box>
                      <Typography variant="body2" fontWeight={700}>
                        Cách 1: Theo nhát × Bậc độ dày (Khuyên dùng)
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        Tủ điện, bas gá, vỏ máy — tôn dày 5–10mm không bị tính lỗ
                      </Typography>
                    </Box>
                  }
                />
              </Paper>

              <Paper
                variant="outlined"
                sx={{
                  px: 1.25,
                  py: 0.75,
                  borderColor: pricingMode === 'per_meter_tier' ? 'info.main' : 'divider',
                  bgcolor: pricingMode === 'per_meter_tier' ? '#ffffff' : 'transparent',
                }}
              >
                <FormControlLabel
                  value="per_meter_tier"
                  control={<Radio size="small" color="info" />}
                  sx={{ m: 0, alignItems: 'flex-start' }}
                  label={
                    <Box>
                      <Typography variant="body2" fontWeight={700}>
                        Cách 2: Theo mét dài đường chấn (₫/m)
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        Máng cáp, ốp thang máy, nẹp dài kèm mức tối thiểu mỗi nhát
                      </Typography>
                    </Box>
                  }
                />
              </Paper>
            </Box>

            <FormControlLabel
              value="linear_legacy"
              control={<Radio size="small" color="info" />}
              sx={{ mt: 0.5 }}
              label={
                <Typography variant="caption" color="text.secondary">
                  Công thức tuyến tính cũ (Đơn giá cơ sở ≤ 2mm + hệ số % mỗi mm vượt 2mm)
                </Typography>
              }
            />
          </RadioGroup>
        </FormControl>

        {/* Thickness Tiers (Mode 1 & Mode 2) OR Legacy Linear Inputs */}
        {pricingMode === 'linear_legacy' ? (
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) minmax(0, 1fr)',
              gap: 1.25,
              mb: 1.5,
            }}
          >
            <DraftNumberField
              label={`Đơn giá cơ sở (${currencyUnit}/nhát ≤ 2mm)`}
              value={settings.bending_base_rate_per_stroke ?? 3000}
              min={0}
              fallback={0}
              onCommit={(v) => onChange({ ...settings, bending_base_rate_per_stroke: v })}
              inputMode="decimal"
              testId="bending-base-rate-input"
            />
            <DraftNumberField
              label="Hệ số cộng thêm / mm dày > 2mm"
              value={settings.bending_thickness_factor_per_mm ?? 0.25}
              min={0}
              fallback={0}
              onCommit={(v) => onChange({ ...settings, bending_thickness_factor_per_mm: v })}
              helperText="VD: 0.25 = +25% mỗi mm vượt 2mm"
              inputMode="decimal"
              testId="bending-thickness-factor-input"
            />
          </Box>
        ) : (
          <Box
            sx={{
              p: 1.25,
              bgcolor: '#ffffff',
              borderRadius: 1,
              border: '1px solid #dbeafe',
              mb: 1.5,
            }}
          >
            <Typography variant="caption" fontWeight={700} color="info.dark" display="block" sx={{ mb: 1 }}>
              {pricingMode === 'per_meter_tier'
                ? `Bảng đơn giá theo MÉT DÀI đường chấn (${currencyUnit}/mét, chuẩn Thép đen 1.0×):`
                : `Bảng đơn giá theo NHÁT CHẤN (${currencyUnit}/nhát, chuẩn Thép đen 1.0×):`}
            </Typography>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: isMobile
                  ? 'repeat(2, minmax(0, 1fr))'
                  : 'repeat(5, minmax(0, 1fr))',
                gap: 1,
              }}
            >
              {tiers.map((tier, idx) => (
                <DraftNumberField
                  key={`${tier.maxThicknessMm}-${idx}`}
                  label={getTierLabel(tiers, idx)}
                  value={
                    pricingMode === 'per_meter_tier' ? tier.ratePerMeter : tier.ratePerStroke
                  }
                  min={0}
                  fallback={0}
                  onCommit={(v) =>
                    updateTier(
                      idx,
                      pricingMode === 'per_meter_tier' ? 'ratePerMeter' : 'ratePerStroke',
                      v
                    )
                  }
                  inputMode="numeric"
                  testId={
                    idx === 0 && pricingMode === 'per_stroke_tier'
                      ? 'bending-base-rate-input'
                      : `bending-tier-${idx}-input`
                  }
                />
              ))}
            </Box>

            {pricingMode === 'per_meter_tier' && (
              <Box sx={{ mt: 1.25, maxWidth: 280 }}>
                <DraftNumberField
                  fullWidth
                  label={`Mức tối thiểu mỗi nhát ngắn (${currencyUnit}/nhát)`}
                  value={settings.bending_min_charge_per_stroke ?? 3000}
                  min={0}
                  fallback={3000}
                  onCommit={(v) =>
                    onChange({
                      ...settings,
                      bending_min_charge_per_stroke: v,
                      bending_base_rate_per_stroke: v,
                    })
                  }
                  helperText="Áp dụng khi đường chấn ngắn (< 0.5m)"
                  inputMode="numeric"
                  testId="bending-base-rate-input"
                />
              </Box>
            )}
          </Box>
        )}

        {/* Material Multipliers for Bending */}
        <Box
          sx={{
            p: 1.25,
            bgcolor: '#ffffff',
            borderRadius: 1,
            border: '1px solid #dbeafe',
            mb: 1.5,
          }}
        >
          <Typography variant="caption" fontWeight={700} color="info.dark" display="block" sx={{ mb: 1 }}>
            Hệ số theo loại vật liệu được chấn (Inox cứng hơn &amp; cần chống xước → hệ số cao hơn):
          </Typography>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: isMobile
                ? 'repeat(2, minmax(0, 1fr))'
                : 'repeat(4, minmax(0, 1fr))',
              gap: 1,
            }}
          >
            {BEND_MULTIPLIER_FIELDS.map((item) => (
              <DraftNumberField
                key={item.key}
                label={item.label}
                value={matMultipliers[item.key] ?? item.defaultVal}
                min={0.5}
                max={5}
                fallback={item.defaultVal}
                onCommit={(v) => updateMatMultiplier(item.key, v)}
                inputMode="decimal"
                testId={`bending-mat-mult-${item.key.toLowerCase().replace(/\s+/g, '-')}`}
              />
            ))}
          </Box>
        </Box>

        {/* Span, Heavy Part, Setup Fee & Min Charge */}
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) minmax(0, 1fr)',
            gap: 1.25,
          }}
        >
          <DraftNumberField
            label="Ngưỡng chấn dài (mm)"
            value={settings.bending_long_span_threshold_mm ?? 1200}
            min={100}
            fallback={1200}
            onCommit={(v) => onChange({ ...settings, bending_long_span_threshold_mm: v })}
            helperText={pricingMode === 'per_meter_tier' ? 'Chỉ dùng ở Cách 1 (theo nhát)' : undefined}
            inputMode="numeric"
            testId="bending-long-span-threshold-input"
          />

          <DraftNumberField
            label="Hệ số chấn dài (> ngưỡng)"
            value={settings.bending_long_span_multiplier ?? 1.5}
            min={1}
            fallback={1}
            onCommit={(v) => onChange({ ...settings, bending_long_span_multiplier: v })}
            inputMode="decimal"
            testId="bending-long-span-mult-input"
          />

          <DraftNumberField
            label="Ngưỡng phôi nặng 2 thợ (kg)"
            value={settings.bending_heavy_part_threshold_kg ?? 20}
            min={0}
            fallback={0}
            onCommit={(v) => onChange({ ...settings, bending_heavy_part_threshold_kg: v })}
            inputMode="decimal"
            testId="bending-heavy-threshold-input"
          />

          <DraftNumberField
            label="Hệ số phôi nặng 2 thợ"
            value={settings.bending_heavy_part_multiplier ?? 1.8}
            min={1}
            fallback={1}
            onCommit={(v) => onChange({ ...settings, bending_heavy_part_multiplier: v })}
            inputMode="decimal"
            testId="bending-heavy-mult-input"
          />

          <DraftNumberField
            label={`Phí gá cữ (Setup) / mã chi tiết (${currencyUnit})`}
            value={settings.bending_setup_fee_per_part ?? 0}
            min={0}
            fallback={0}
            onCommit={(v) => onChange({ ...settings, bending_setup_fee_per_part: v })}
            helperText="Cộng 1 lần/mã rồi chia đều theo SL (làm lẻ bù công gá, làm nhiều tự rẻ)"
            inputMode="numeric"
            testId="bending-setup-fee-input"
          />

          <DraftNumberField
            label={`Phí tối thiểu / mã chi tiết có chấn (${currencyUnit})`}
            value={settings.bending_min_charge_per_part_type ?? 0}
            min={0}
            fallback={0}
            onCommit={(v) => onChange({ ...settings, bending_min_charge_per_part_type: v })}
            helperText="Nhập 0 nếu không áp sàn tối thiểu"
            inputMode="numeric"
            testId="bending-min-charge-input"
          />
        </Box>

        <Box sx={{ mt: 1.25, display: 'flex', flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
          <Chip
            size="small"
            color="info"
            variant="outlined"
            label={`VD (3mm · 800mm · 2 nhát · SL 10): Thép đen ${Math.round(sampleSteel.unitBendingCost).toLocaleString('en-US')} ${currencyUnit}/cái · Inox 304 ${Math.round(sampleInox.unitBendingCost).toLocaleString('en-US')} ${currencyUnit}/cái`}
            sx={{ height: 'auto', '& .MuiChip-label': { whiteSpace: 'normal', py: 0.4 } }}
          />
        </Box>
      </Box>

      {/* Block 2: Technical 3D STEP Bend Compensation (Visually separated as secondary CAD/CAM section) */}
      <Box
        sx={{
          p: 1.5,
          bgcolor: '#f8fafc',
          borderRadius: 1.5,
          border: '1px dashed #cbd5e1',
          minWidth: 0,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 0.75 }}>
          <Typography
            variant="caption"
            fontWeight="bold"
            color="text.secondary"
            display="block"
          >
            Thông số kỹ thuật trải phẳng 3D STEP (Bend Compensation — Dành cho kỹ thuật CAD/CAM):
          </Typography>
          <Chip size="small" label={`${rules.length} dòng cối V`} variant="outlined" />
        </Box>

        <FormControl fullWidth sx={{ mb: 1 }}>
          <RadioGroup
            value={compMode}
            onChange={(e) =>
              onChange({
                ...settings,
                bend_compensation_mode: e.target.value as BendCompensationMode,
              })
            }
          >
            <FormControlLabel
              value="shop_bend_deduction"
              control={<Radio size="small" />}
              label={
                <Box>
                  <Typography variant="body2" fontWeight="bold">
                    Bảng trừ tôn xưởng VN theo Cối V ở 90° (Khuyên dùng)
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    Quy đổi chính xác từ độ trừ thực nghiệm 90° sang mọi góc chấn lẻ qua R_n,shop dương tuyệt đối
                  </Typography>
                </Box>
              }
            />
            <FormControlLabel
              value="k_factor"
              control={<Radio size="small" />}
              label={
                <Box>
                  <Typography variant="body2">Hệ số K-Factor cố định (0.10 – 0.50)</Typography>
                  <Typography variant="caption" color="text.secondary">
                    Dùng trực tiếp hệ số K chuẩn CAD (SolidWorks / Inventor)
                  </Typography>
                </Box>
              }
            />
            <FormControlLabel
              value="din_6935"
              control={<Radio size="small" />}
              label={
                <Box>
                  <Typography variant="body2">Tự động nội suy chuẩn DIN 6935</Typography>
                  <Typography variant="caption" color="text.secondary">
                    Tự tính hệ số K theo tỷ lệ bán kính trong R / độ dày t theo chuẩn Đức DIN 6935
                  </Typography>
                </Box>
              }
            />
          </RadioGroup>
        </FormControl>

        {compMode === 'k_factor' && (
          <Box sx={{ mb: 1.5, maxWidth: 260 }}>
            <DraftNumberField
              fullWidth
              label="Hệ số K-Factor mặc định"
              value={settings.default_k_factor ?? 0.38}
              min={0.1}
              max={0.5}
              fallback={0.38}
              onCommit={(v) => onChange({ ...settings, default_k_factor: v })}
              helperText="Thép: 0.38 · Inox: 0.42 · Nhôm: 0.35"
              inputMode="decimal"
              testId="bending-default-k-input"
            />
          </Box>
        )}

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Button
            size="small"
            variant="outlined"
            endIcon={rulesExpanded ? <ExpandLessIcon /> : <ExpandMoreIcon />}
            onClick={() => setRulesExpanded((prev) => !prev)}
            data-testid="bending-toggle-shop-rules-btn"
            sx={{ textTransform: 'none' }}
          >
            {rulesExpanded
              ? `Ẩn bảng trừ tôn (${rules.length} dòng)`
              : `Xem / Chỉnh sửa bảng trừ tôn (${rules.length} dòng)`}
          </Button>

          {rulesExpanded && (
            <>
              <Button
                size="small"
                variant="outlined"
                startIcon={<AddIcon />}
                onClick={handleAddRule}
                data-testid="bending-add-shop-rule-btn"
                sx={{ textTransform: 'none' }}
              >
                Thêm dòng
              </Button>
              <Button
                size="small"
                variant="text"
                color="warning"
                startIcon={<RestoreIcon />}
                onClick={handleResetDefaultRules}
                data-testid="bending-reset-shop-rules-btn"
                sx={{ textTransform: 'none' }}
              >
                Khôi phục mặc định xưởng VN
              </Button>
            </>
          )}
        </Box>

        <Collapse in={rulesExpanded} unmountOnExit>
          <Box sx={{ mt: 1.5 }}>
            {isMobile ? (
              <Box
                data-testid="bending-shop-rules-mobile"
                sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}
              >
                {rules.map((rule, idx) => (
                  <Paper
                    key={idx}
                    variant="outlined"
                    sx={{ p: 1, borderRadius: 1.5, display: 'flex', flexDirection: 'column', gap: 1 }}
                  >
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                      <Select
                        size="small"
                        fullWidth
                        value={rule.materialGroup}
                        onChange={(e) => updateRule(idx, { materialGroup: e.target.value })}
                        sx={{ minWidth: 0 }}
                      >
                        {BEND_MATERIAL_GROUPS.map((g) => (
                          <MenuItem key={g.value} value={g.value}>
                            {g.label}
                          </MenuItem>
                        ))}
                      </Select>
                      <IconButton
                        size="small"
                        color="error"
                        disabled={rules.length <= 1}
                        onClick={() => handleRemoveRule(idx)}
                        sx={{ minWidth: 36, minHeight: 36, flexShrink: 0 }}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Box>
                    <Box
                      sx={{
                        display: 'grid',
                        gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)',
                        gap: 0.75,
                      }}
                    >
                      <DraftNumberField
                        label="Dày t (mm)"
                        value={rule.thicknessMm}
                        min={0.1}
                        fallback={0.1}
                        onCommit={(v) => updateRule(idx, { thicknessMm: v })}
                      />
                      <DraftNumberField
                        label="Cối V (mm)"
                        value={rule.vDieWidthMm}
                        min={1}
                        fallback={1}
                        onCommit={(v) => updateRule(idx, { vDieWidthMm: v })}
                      />
                      <DraftNumberField
                        label="Trừ 90° (mm)"
                        value={rule.bendDeduction90Mm}
                        min={0}
                        fallback={0}
                        onCommit={(v) => updateRule(idx, { bendDeduction90Mm: v })}
                      />
                    </Box>
                  </Paper>
                ))}
              </Box>
            ) : (
              <TableContainer
                data-testid="bending-shop-rules-table"
                sx={{ overflowX: 'auto', maxHeight: 340, border: '1px solid #e2e8f0', borderRadius: 1 }}
              >
                <Table size="small" stickyHeader>
                  <TableHead>
                    <TableRow>
                      <TableCell>Nhóm vật liệu</TableCell>
                      <TableCell width={105}>Độ dày t (mm)</TableCell>
                      <TableCell width={105}>Khe cối V (mm)</TableCell>
                      <TableCell width={120}>Độ trừ 90° (mm)</TableCell>
                      <TableCell width={44}></TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rules.map((rule, idx) => (
                      <TableRow key={idx} hover>
                        <TableCell>
                          <Select
                            size="small"
                            fullWidth
                            value={rule.materialGroup}
                            onChange={(e) => updateRule(idx, { materialGroup: e.target.value })}
                          >
                            {BEND_MATERIAL_GROUPS.map((g) => (
                              <MenuItem key={g.value} value={g.value}>
                                {g.label}
                              </MenuItem>
                            ))}
                          </Select>
                        </TableCell>
                        <TableCell>
                          <DraftNumberField
                            value={rule.thicknessMm}
                            min={0.1}
                            fallback={0.1}
                            onCommit={(v) => updateRule(idx, { thicknessMm: v })}
                            sx={{ width: 88 }}
                          />
                        </TableCell>
                        <TableCell>
                          <DraftNumberField
                            value={rule.vDieWidthMm}
                            min={1}
                            fallback={1}
                            onCommit={(v) => updateRule(idx, { vDieWidthMm: v })}
                            sx={{ width: 88 }}
                          />
                        </TableCell>
                        <TableCell>
                          <DraftNumberField
                            value={rule.bendDeduction90Mm}
                            min={0}
                            fallback={0}
                            onCommit={(v) => updateRule(idx, { bendDeduction90Mm: v })}
                            sx={{ width: 96 }}
                          />
                        </TableCell>
                        <TableCell>
                          <IconButton
                            size="small"
                            color="error"
                            disabled={rules.length <= 1}
                            onClick={() => handleRemoveRule(idx)}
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
        </Collapse>
      </Box>
    </Paper>
  );
}
