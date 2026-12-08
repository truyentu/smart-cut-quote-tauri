/**
 * Part Configuration Panel Component
 *
 * Bottom panel for configuring material and quantity for a part.
 * Contains MaterialSelector + draft-safe Quantity input + Apply / Apply-to-All buttons.
 */

import React, { useEffect, useState } from 'react';
import {
  Box,
  TextField,
  Button,
  Chip,
  Typography,
  Paper,
  Divider,
} from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import MaterialSelector from './MaterialSelector';
import type { SplitPreviewMaterial } from '../../lib/dxf-converter/types';
import { useI18n } from '../../i18n';
import { finalizeNumericDraft, parseNumericDraft } from '../../utils/numericInputDraft';
import type { MaterialSelectionPrefs } from '../../utils/materialSelectionMode';

interface SelectedMaterial {
  group: string;
  grade: string;
  thickness: number;
}

interface PartConfigurationPanelProps {
  /** List of materials from database */
  materials: SplitPreviewMaterial[];

  /** Selected material */
  selectedMaterial?: SelectedMaterial;

  /** Callback when material changes */
  onMaterialChange: (material: SelectedMaterial | undefined) => void;

  /** Current quantity */
  quantity: number;

  /** Callback when quantity changes */
  onQuantityChange: (qty: number) => void;

  /** Callback when Apply is clicked */
  onApply: () => void;

  /** Optional callback to apply selected material to all uploaded parts */
  onApplyToAll?: () => void;

  /** Total parts count for Apply-to-All button badge */
  totalPartsCount?: number;

  /** Whether data is valid for applying */
  isValid?: boolean;

  /** Show loading state */
  isLoading?: boolean;

  /** Workshop quick material selection preferences */
  selectionPrefs?: MaterialSelectionPrefs;

  /** Auto-save material & quantity edits immediately without requiring an Apply click */
  autoSave?: boolean;

  /** Whether another part follows the current one (shows compact Next Part button when autoSave is on) */
  hasNextPart?: boolean;
}

export default function PartConfigurationPanel({
  materials,
  selectedMaterial,
  onMaterialChange,
  quantity,
  onQuantityChange,
  onApply,
  onApplyToAll,
  totalPartsCount = 0,
  isValid: isValidProp,
  isLoading = false,
  selectionPrefs,
  autoSave = true,
  hasNextPart = false,
}: PartConfigurationPanelProps) {
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const [quantityDraft, setQuantityDraft] = useState<string>(String(quantity));

  useEffect(() => {
    setQuantityDraft(String(quantity));
  }, [quantity]);

  const hasValidMaterial = Boolean(
    selectedMaterial?.group &&
      selectedMaterial?.grade &&
      selectedMaterial?.thickness > 0
  );

  // Calculate if configuration is valid
  const isValid =
    isValidProp !== undefined
      ? isValidProp
      : hasValidMaterial && quantity > 0;

  // Handle quantity change without snapping empty string back to "1" mid-typing
  const handleQuantityChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const { draft, parsed } = parseNumericDraft(event.target.value, {
      min: 1,
      max: 99999,
      integer: true,
    });
    setQuantityDraft(draft);
    if (parsed !== null) {
      onQuantityChange(parsed);
    }
  };

  const handleQuantityBlur = () => {
    const { draft, value } = finalizeNumericDraft(quantityDraft, quantity || 1, {
      min: 1,
      max: 99999,
      integer: true,
    });
    setQuantityDraft(draft);
    if (value !== quantity) {
      onQuantityChange(value);
    }
  };

  // Handle Enter key press for quick apply
  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter') {
      const { draft, value } = finalizeNumericDraft(quantityDraft, quantity || 1, {
        min: 1,
        max: 99999,
        integer: true,
      });
      setQuantityDraft(draft);
      if (value !== quantity) {
        onQuantityChange(value);
      }
      if (hasValidMaterial && value > 0 && !isLoading) {
        event.preventDefault();
        onApply();
      }
    }
  };

  return (
    <Paper
      elevation={0}
      sx={{
        p: { xs: 1.25, xl: 2 },
        backgroundColor: '#f5f5f5',
        borderTop: '1px solid #e0e0e0',
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'flex-end',
          gap: { xs: 1.25, xl: 2 },
          flexWrap: 'wrap',
        }}
        onKeyDown={handleKeyDown}
      >
        {/* Material Selector */}
        <Box sx={{ flex: { xs: '1 1 100%', md: '1 1 320px', xl: '1 1 400px' }, minWidth: 0 }}>
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ mb: 0.5, display: 'block' }}
          >
            {t.splitPreview.materialSelection}
          </Typography>
          <MaterialSelector
            materials={materials}
            selected={selectedMaterial}
            onChange={onMaterialChange}
            size="small"
            selectionPrefs={selectionPrefs}
          />
        </Box>

        <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', md: 'block' } }} />

        {/* Quantity Input */}
        <Box sx={{ minWidth: 100 }}>
          <TextField
            label={t.splitPreview.quantity}
            size="small"
            value={quantityDraft}
            onChange={handleQuantityChange}
            onBlur={handleQuantityBlur}
            inputProps={{
              inputMode: 'numeric',
              pattern: '[0-9]*',
              style: { textAlign: 'center' },
            }}
            sx={{ width: 100 }}
          />
        </Box>

        {/* Apply / Auto-Save Status */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          {autoSave ? (
            <>
              {isValid && (
                <Chip
                  size="small"
                  icon={<CheckCircleOutlineIcon sx={{ fontSize: '16px !important' }} />}
                  label={isVi ? 'Đã tự lưu' : 'Auto-saved'}
                  color="success"
                  variant="outlined"
                  data-testid="part-config-autosaved-chip"
                  sx={{ fontWeight: 600, height: 32, bgcolor: '#f0fdf4' }}
                />
              )}
              {hasNextPart && (
                <Button
                  variant="outlined"
                  color="primary"
                  size="small"
                  onClick={onApply}
                  disabled={!isValid || isLoading}
                  endIcon={<ArrowForwardIcon />}
                  sx={{ height: 36, textTransform: 'none', fontWeight: 600 }}
                >
                  {isVi ? 'Part tiếp theo' : 'Next Part'}
                </Button>
              )}
            </>
          ) : (
            <Button
              variant="contained"
              color="primary"
              onClick={onApply}
              disabled={!isValid || isLoading}
              startIcon={<CheckIcon />}
              sx={{
                minWidth: { xs: 120, xl: 140 },
                height: 40,
              }}
            >
              {isLoading ? t.splitPreview.applying : t.splitPreview.applyToPart}
            </Button>
          )}

          {onApplyToAll && totalPartsCount > 1 && (
            <Button
              variant="outlined"
              color="primary"
              onClick={onApplyToAll}
              disabled={!hasValidMaterial || isLoading}
              startIcon={<DoneAllIcon />}
              sx={{
                height: autoSave ? 36 : 40,
              }}
            >
              {t.splitPreview.applyToAll} ({totalPartsCount})
            </Button>
          )}
        </Box>
      </Box>

      {/* Validation Message */}
      {!isValid && (
        <Typography
          variant="caption"
          color="error"
          sx={{ mt: 1, display: 'block' }}
        >
          {t.splitPreview.validationMessage}
        </Typography>
      )}

      {/* Help text */}
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ mt: 0.75, display: 'block' }}
      >
        {t.splitPreview.tipText}
      </Typography>
    </Paper>
  );
}
