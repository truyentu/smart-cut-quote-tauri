/**
 * AssortedSheetsPanel — Phase 5B Progressive Disclosure (Tier 1 & Tier 2)
 *
 * Tier 1 (Default OFF): Clean toggle switch + subtle saved-remnant reminder chip.
 * Tier 2 (Expanded ON): Compact inline table of odd-sized sheets & remnants with
 *   draft-buffered numeric inputs, 1-click Remnant/Odd-Stock toggle, 1-click load
 *   from SQLite saved remnants, and unlimited standard fallback switch.
 */

import {
  Box,
  Button,
  Chip,
  FormControlLabel,
  IconButton,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import type { MaterialRemnant } from '@smart-cut/core/database';
import { useI18n } from '../../i18n';
import { finalizeNumericDraft, parseNumericDraft } from '../../utils/numericInputDraft';
import SmartHintTooltip from '../Common/SmartHintTooltip';

export interface AssortedSheetRow {
  id: string;
  width: number;
  widthDraft: string;
  height: number;
  heightDraft: string;
  quantity: number;
  quantityDraft: string;
  isRemnant: boolean;
  label?: string;
  sourceRemnantId?: string;
}

interface AssortedSheetsPanelProps {
  enabled: boolean;
  onToggleEnabled: (enabled: boolean) => void;
  rows: AssortedSheetRow[];
  onChangeRows: (rows: AssortedSheetRow[]) => void;
  allowStandardFallback: boolean;
  onToggleFallback: (allow: boolean) => void;
  savedRemnants: MaterialRemnant[];
  onLoadSavedRemnants: () => void;
  standardSizeLabel: string;
  disabled?: boolean;
}

export function createDefaultOddSheetRow(
  width = 1220,
  height = 920,
  quantity = 1,
  isRemnant = true
): AssortedSheetRow {
  return {
    id: `odd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    width,
    widthDraft: String(width),
    height,
    heightDraft: String(height),
    quantity,
    quantityDraft: String(quantity),
    isRemnant,
  };
}

export default function AssortedSheetsPanel({
  enabled,
  onToggleEnabled,
  rows,
  onChangeRows,
  allowStandardFallback,
  onToggleFallback,
  savedRemnants,
  onLoadSavedRemnants,
  standardSizeLabel,
  disabled = false,
}: AssortedSheetsPanelProps) {
  const { t, language } = useI18n();
  const isVi = language === 'vi';

  const savedRemnantTotalQty = savedRemnants.reduce((acc, r) => acc + Math.max(1, r.quantity), 0);

  const handleToggle = (checked: boolean) => {
    if (checked && rows.length === 0) {
      if (savedRemnants.length > 0) {
        onLoadSavedRemnants();
        return;
      }
      onChangeRows([createDefaultOddSheetRow()]);
    }
    onToggleEnabled(checked);
  };

  const updateRow = (id: string, patch: Partial<AssortedSheetRow>) => {
    onChangeRows(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeRow = (id: string) => {
    onChangeRows(rows.filter((r) => r.id !== id));
  };

  const addRow = () => {
    onChangeRows([...rows, createDefaultOddSheetRow(1500, 1000, 1, false)]);
  };

  return (
    <Box
      sx={{
        border: enabled ? '1px solid #ed6c02' : '1px solid #e0e0e0',
        bgcolor: enabled ? '#fffaf2' : 'transparent',
        borderRadius: 1,
        p: 1.25,
      }}
    >
      {/* Tier 1: Compact Toggle */}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <SmartHintTooltip hintId="nesting.remnantToggle" wrapDisabled placement="right">
          <FormControlLabel
            sx={{ m: 0 }}
            control={
              <Switch
                size="small"
                color="warning"
                checked={enabled}
                onChange={(e) => handleToggle(e.target.checked)}
                disabled={disabled}
              />
            }
            label={
              <Typography variant="body2" fontWeight={enabled ? 600 : 400}>
                {t.nesting.assortedToggle}
              </Typography>
            }
          />
        </SmartHintTooltip>
        {enabled && rows.length > 0 && (
          <Chip
            label={`${rows.reduce((s, r) => s + r.quantity, 0)} ${t.nesting.sheets.toLowerCase()}`}
            size="small"
            color="warning"
            variant="outlined"
            sx={{ height: 20, fontSize: 11 }}
          />
        )}
      </Box>

      {/* Tier 1 Subtle Reminder when saved remnants exist and panel is collapsed */}
      {!enabled && savedRemnants.length > 0 && (
        <Box
          sx={{
            mt: 0.75,
            px: 1,
            py: 0.5,
            borderRadius: 1,
            bgcolor: '#fff3e0',
            border: '1px dashed #fb8c00',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 0.75,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
            <AutoAwesomeIcon sx={{ fontSize: 14, color: '#e65100', flexShrink: 0 }} />
            <Typography variant="caption" color="#e65100" noWrap>
              {t.nesting.savedRemnantsAvailable.replace('{count}', String(savedRemnantTotalQty))}
            </Typography>
          </Box>
          <Button
            size="small"
            color="warning"
            variant="contained"
            onClick={onLoadSavedRemnants}
            disabled={disabled}
            sx={{ minWidth: 'auto', px: 1, py: 0.2, fontSize: 11, lineHeight: 1.4, flexShrink: 0 }}
          >
            {t.nesting.quickLoadRemnants}
          </Button>
        </Box>
      )}

      {/* Tier 2: Inline Assorted Sheet & Remnant Editor */}
      {enabled && (
        <Box sx={{ mt: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
          {rows.map((row) => {
            const areaM2 = ((row.width * row.height) / 1_000_000).toFixed(2);
            return (
              <Box
                key={row.id}
                sx={{
                  px: 0.75,
                  pb: 0.75,
                  pt: 1.35,
                  borderRadius: 1,
                  bgcolor: '#ffffff',
                  border: '1px solid #e0e0e0',
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <TextField
                    label={t.nesting.sheetLengthShort}
                    size="small"
                    value={row.widthDraft}
                    onChange={(e) => {
                      const { draft, parsed } = parseNumericDraft(e.target.value, {
                        min: 100,
                        max: 20000,
                      });
                      updateRow(row.id, {
                        widthDraft: draft,
                        ...(parsed !== null ? { width: parsed } : {}),
                      });
                    }}
                    onBlur={() => {
                      const res = finalizeNumericDraft(row.widthDraft, row.width || 1220, {
                        min: 100,
                        max: 20000,
                      });
                      updateRow(row.id, { width: res.value, widthDraft: res.draft });
                    }}
                    inputProps={{ inputMode: 'numeric', style: { padding: '5px 6px', fontSize: 12 } }}
                    InputLabelProps={{ shrink: true, style: { fontSize: 11 } }}
                    disabled={disabled}
                    sx={{ flex: 1, minWidth: 66 }}
                  />
                  <Typography variant="caption" color="text.secondary">
                    ×
                  </Typography>
                  <TextField
                    label={t.nesting.sheetWidthShort}
                    size="small"
                    value={row.heightDraft}
                    onChange={(e) => {
                      const { draft, parsed } = parseNumericDraft(e.target.value, {
                        min: 100,
                        max: 20000,
                      });
                      updateRow(row.id, {
                        heightDraft: draft,
                        ...(parsed !== null ? { height: parsed } : {}),
                      });
                    }}
                    onBlur={() => {
                      const res = finalizeNumericDraft(row.heightDraft, row.height || 920, {
                        min: 100,
                        max: 20000,
                      });
                      updateRow(row.id, { height: res.value, heightDraft: res.draft });
                    }}
                    inputProps={{ inputMode: 'numeric', style: { padding: '5px 6px', fontSize: 12 } }}
                    InputLabelProps={{ shrink: true, style: { fontSize: 11 } }}
                    disabled={disabled}
                    sx={{ flex: 1, minWidth: 66 }}
                  />
                  <TextField
                    label={t.nesting.qtyShort}
                    size="small"
                    value={row.quantityDraft}
                    onChange={(e) => {
                      const { draft, parsed } = parseNumericDraft(e.target.value, {
                        min: 1,
                        max: 999,
                      });
                      updateRow(row.id, {
                        quantityDraft: draft,
                        ...(parsed !== null ? { quantity: parsed } : {}),
                      });
                    }}
                    onBlur={() => {
                      const res = finalizeNumericDraft(row.quantityDraft, row.quantity || 1, {
                        min: 1,
                        max: 999,
                      });
                      updateRow(row.id, { quantity: res.value, quantityDraft: res.draft });
                    }}
                    inputProps={{ inputMode: 'numeric', style: { padding: '5px 6px', fontSize: 12 } }}
                    InputLabelProps={{ shrink: true, style: { fontSize: 11 } }}
                    disabled={disabled}
                    sx={{ width: 48, flexShrink: 0 }}
                  />
                  <IconButton
                    size="small"
                    onClick={() => removeRow(row.id)}
                    disabled={disabled}
                    aria-label="remove-sheet"
                    sx={{ p: 0.35 }}
                  >
                    <DeleteOutlineIcon fontSize="small" />
                  </IconButton>
                </Box>

                <Box
                  sx={{
                    mt: 0.5,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <Tooltip
                    arrow
                    placement="top"
                    title={
                      row.isRemnant
                        ? isVi
                          ? 'Đề-xê (tôn dư từ đơn cũ): ưu tiên xếp cắt trước khi dùng tấm mới, có thể giảm giá tiền tôn. Bấm để đổi sang "Tồn lẻ".'
                          : 'Remnant (leftover offcut): prioritized before new sheets and eligible for remnant discount. Click to switch to "Odd stock".'
                        : isVi
                          ? 'Tồn lẻ (tấm nguyên mới khổ lẻ): cạnh tranh cùng khổ chuẩn để ít hao tôn nhất, tính 100% giá tôn mới. Bấm để đổi sang "Đề-xê (ưu tiên)".'
                          : 'Odd stock (new odd-sized sheet): competes with standard sheets at 100% new-sheet price. Click to switch to "Remnant (priority)".'
                    }
                  >
                    <Chip
                      size="small"
                      icon={<SwapHorizIcon sx={{ fontSize: 14 }} />}
                      label={row.isRemnant ? t.nesting.remnantPriority : t.nesting.oddStock}
                      color={row.isRemnant ? 'warning' : 'default'}
                      variant={row.isRemnant ? 'filled' : 'outlined'}
                      onClick={() => updateRow(row.id, { isRemnant: !row.isRemnant })}
                      disabled={disabled}
                      sx={{ height: 22, fontSize: 11, cursor: 'pointer' }}
                    />
                  </Tooltip>
                  <Typography variant="caption" color="text.secondary">
                    {areaM2} m²
                  </Typography>
                </Box>
              </Box>
            );
          })}

          <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
            <Button
              size="small"
              variant="outlined"
              startIcon={<AddIcon fontSize="small" />}
              onClick={addRow}
              disabled={disabled}
              sx={{ fontSize: 11.5, py: 0.35, flex: 1, minWidth: 110 }}
            >
              {t.nesting.addOddSheet}
            </Button>
            {savedRemnants.length > 0 && (
              <Button
                size="small"
                variant="outlined"
                color="warning"
                startIcon={<Inventory2OutlinedIcon fontSize="small" />}
                onClick={onLoadSavedRemnants}
                disabled={disabled}
                sx={{ fontSize: 11.5, py: 0.35, flex: 1, minWidth: 130 }}
              >
                {t.nesting.loadSavedRemnants.replace('{count}', String(savedRemnantTotalQty))}
              </Button>
            )}
          </Box>

          <Box>
            <SmartHintTooltip hintId="nesting.autoFillStandard" wrapDisabled placement="right">
              <FormControlLabel
                sx={{ m: 0 }}
                control={
                  <Switch
                    size="small"
                    checked={allowStandardFallback}
                    onChange={(e) => onToggleFallback(e.target.checked)}
                    disabled={disabled}
                  />
                }
                label={
                  <Typography variant="caption" color="text.primary">
                    {t.nesting.allowStandardFallback.replace('{size}', standardSizeLabel)}
                  </Typography>
                }
              />
            </SmartHintTooltip>
            {!allowStandardFallback && (
              <Typography variant="caption" color="warning.dark" sx={{ display: 'block', ml: 1 }}>
                {t.nesting.finiteStockCheckHint}
              </Typography>
            )}
          </Box>
        </Box>
      )}
    </Box>
  );
}
