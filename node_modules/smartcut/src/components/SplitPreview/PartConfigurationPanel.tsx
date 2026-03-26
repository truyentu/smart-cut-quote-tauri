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
        p: 2,
        backgroundColor: '#f5f5f5',
        borderTop: '1px solid #e0e0e0',
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'flex-end',
          gap: 2,
          flexWrap: 'wrap',
        }}
        onKeyPress={handleKeyPress}
      >
        {/* Material Selector */}
        <Box sx={{ flex: '1 1 auto', minWidth: 400 }}>
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ mb: 0.5, display: 'block' }}
          >
            Material Selection
          </Typography>
          <MaterialSelector
            materials={materials}
            selected={selectedMaterial}
            onChange={onMaterialChange}
            size="small"
          />
        </Box>

        <Divider orientation="vertical" flexItem />

        {/* Quantity Input */}
        <Box sx={{ minWidth: 100 }}>
          <TextField
            label="Quantity"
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
            minWidth: 140,
            height: 40,
          }}
        >
          {isLoading ? 'Applying...' : 'Apply to Part'}
        </Button>
      </Box>

      {/* Validation Message */}
      {!isValid && (
        <Typography
          variant="caption"
          color="error"
          sx={{ mt: 1, display: 'block' }}
        >
          Please select material (group, grade, and thickness) and enter quantity
        </Typography>
      )}

      {/* Help text */}
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ mt: 1, display: 'block' }}
      >
        Tip: Look at the text annotations in the original DXF to find suggested quantity
        and material information.
      </Typography>
    </Paper>
  );
}
