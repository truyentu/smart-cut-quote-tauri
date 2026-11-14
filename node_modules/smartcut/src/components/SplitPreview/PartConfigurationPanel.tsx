/**
 * Part Configuration Panel Component
 *
 * Bottom panel for configuring material and quantity for a part.
 * Contains MaterialSelector + Quantity input + Apply button.
 */

import React from 'react';
import {
  Box,
  TextField,
  Button,
  Typography,
  Paper,
  Divider,
} from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import MaterialSelector from './MaterialSelector';
import type { SplitPreviewMaterial } from '../../lib/dxf-converter/types';
import { useI18n } from '../../i18n';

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

  /** Whether data is valid for applying */
  isValid?: boolean;

  /** Show loading state */
  isLoading?: boolean;
}

export default function PartConfigurationPanel({
  materials,
  selectedMaterial,
  onMaterialChange,
  quantity,
  onQuantityChange,
  onApply,
  isValid: isValidProp,
  isLoading = false,
}: PartConfigurationPanelProps) {
  const { t } = useI18n();
  // Calculate if configuration is valid
  const isValid =
    isValidProp !== undefined
      ? isValidProp
      : selectedMaterial?.group &&
        selectedMaterial?.grade &&
        selectedMaterial?.thickness > 0 &&
        quantity > 0;

  // Handle quantity change
  const handleQuantityChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = parseInt(event.target.value, 10);
    onQuantityChange(Math.max(1, isNaN(value) ? 1 : value));
  };

  // Handle key press for quick apply (Enter key)
  const handleKeyPress = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter' && isValid && !isLoading) {
      onApply();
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
        onKeyPress={handleKeyPress}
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
          />
        </Box>

        <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', md: 'block' } }} />

        {/* Quantity Input */}
        <Box sx={{ minWidth: 100 }}>
          <TextField
            label={t.splitPreview.quantity}
            type="number"
            size="small"
            value={quantity}
            onChange={handleQuantityChange}
            inputProps={{
              min: 1,
              max: 99999,
              style: { textAlign: 'center' },
            }}
            sx={{ width: 100 }}
          />
        </Box>

        {/* Apply Button */}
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
        sx={{ mt: 1, display: 'block' }}
      >
        {t.splitPreview.tipText}
      </Typography>
    </Paper>
  );
}
