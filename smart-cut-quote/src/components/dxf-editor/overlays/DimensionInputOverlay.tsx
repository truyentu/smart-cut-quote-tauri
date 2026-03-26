/**
 * DimensionInputOverlay - On-cursor dimension input for CAD drawing tools
 * Provides post-draw dimension adjustment (SolidWorks-style)
 * Line: adjust length (direction follows cursor)
 * Circle/Arc: adjust radius
 */

import React, { useEffect, useRef, useCallback } from 'react';
import { Box, TextField, Typography } from '@mui/material';
import { useEditorStore } from '../../../lib/dxf-editor/store';

interface DimensionInputOverlayProps {
  onConfirm: (values: { length?: number; angle?: number; radius?: number }) => void;
  onCancel: () => void;
}

export function DimensionInputOverlay({ onConfirm, onCancel }: DimensionInputOverlayProps) {
  const dimensionInput = useEditorStore((s) => s.dimensionInput);
  const setDimensionInput = useEditorStore((s) => s.setDimensionInput);

  const lengthRef = useRef<HTMLInputElement>(null);
  const radiusRef = useRef<HTMLInputElement>(null);

  // Focus the appropriate field when input becomes active
  useEffect(() => {
    if (!dimensionInput.isActive) return;

    // Small delay to ensure DOM is ready
    const timer = setTimeout(() => {
      if (dimensionInput.mode === 'line') {
        lengthRef.current?.focus();
        lengthRef.current?.select();
      } else if (dimensionInput.mode === 'circle' || dimensionInput.mode === 'arc') {
        radiusRef.current?.focus();
        radiusRef.current?.select();
      }
    }, 50);

    return () => clearTimeout(timer);
  }, [dimensionInput.isActive, dimensionInput.mode]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        // Confirm with current values
        onConfirm(dimensionInput.values);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    },
    [dimensionInput.values, onConfirm, onCancel]
  );

  const handleLengthChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = parseFloat(e.target.value);
      setDimensionInput({
        values: {
          ...dimensionInput.values,
          length: isNaN(value) ? undefined : value,
        },
      });
    },
    [dimensionInput.values, setDimensionInput]
  );

  const handleRadiusChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = parseFloat(e.target.value);
      setDimensionInput({
        values: {
          ...dimensionInput.values,
          radius: isNaN(value) ? undefined : value,
        },
      });
    },
    [dimensionInput.values, setDimensionInput]
  );

  if (!dimensionInput.isActive) {
    return null;
  }

  // Position the overlay near the cursor
  const overlayStyle: React.CSSProperties = {
    position: 'absolute',
    left: dimensionInput.screenPosition.x + 20,
    top: dimensionInput.screenPosition.y + 20,
    zIndex: 1000,
    pointerEvents: 'auto',
  };

  return (
    <Box
      sx={{
        ...overlayStyle,
        bgcolor: 'rgba(30, 30, 30, 0.95)',
        borderRadius: 1,
        p: 1,
        display: 'flex',
        flexDirection: 'column',
        gap: 0.5,
        minWidth: 140,
        boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
        border: '1px solid rgba(255,255,255,0.1)',
      }}
      onKeyDown={handleKeyDown}
    >
      {/* Header */}
      <Typography
        variant="caption"
        sx={{ color: 'rgba(255,255,255,0.6)', fontSize: '0.65rem', mb: 0.5 }}
      >
        {dimensionInput.mode === 'line' && (dimensionInput.editingEntityId ? 'LINE - Edit length' : 'LINE - Adjust length')}
        {dimensionInput.mode === 'circle' && (dimensionInput.editingEntityId ? 'CIRCLE - Edit radius' : 'CIRCLE - Adjust radius')}
        {dimensionInput.mode === 'arc' && (dimensionInput.editingEntityId ? 'ARC - Edit radius' : 'ARC - Adjust radius')}
      </Typography>

      {/* Line mode: Length only */}
      {dimensionInput.mode === 'line' && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography
            variant="caption"
            sx={{ color: 'rgba(255,255,255,0.7)', width: 50, fontSize: '0.7rem' }}
          >
            Length:
          </Typography>
          <TextField
            inputRef={lengthRef}
            size="small"
            type="number"
            value={dimensionInput.values.length ?? ''}
            onChange={handleLengthChange}
            placeholder="mm"
            sx={{
              width: 80,
              '& .MuiInputBase-input': {
                color: 'white',
                fontSize: '0.75rem',
                py: 0.5,
                px: 1,
              },
              '& .MuiOutlinedInput-root': {
                '& fieldset': { borderColor: 'rgba(255,255,255,0.3)' },
                '&:hover fieldset': { borderColor: 'rgba(255,255,255,0.5)' },
                '&.Mui-focused fieldset': { borderColor: '#4fc3f7' },
              },
            }}
            autoComplete="off"
          />
        </Box>
      )}

      {/* Circle/Arc mode: Radius */}
      {(dimensionInput.mode === 'circle' || dimensionInput.mode === 'arc') && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography
            variant="caption"
            sx={{ color: 'rgba(255,255,255,0.7)', width: 50, fontSize: '0.7rem' }}
          >
            Radius:
          </Typography>
          <TextField
            inputRef={radiusRef}
            size="small"
            type="number"
            value={dimensionInput.values.radius ?? ''}
            onChange={handleRadiusChange}
            placeholder="mm"
            sx={{
              width: 80,
              '& .MuiInputBase-input': {
                color: 'white',
                fontSize: '0.75rem',
                py: 0.5,
                px: 1,
              },
              '& .MuiOutlinedInput-root': {
                '& fieldset': { borderColor: 'rgba(255,255,255,0.3)' },
                '&:hover fieldset': { borderColor: 'rgba(255,255,255,0.5)' },
                '&.Mui-focused fieldset': { borderColor: '#4fc3f7' },
              },
            }}
            autoComplete="off"
          />
        </Box>
      )}

      {/* Hint */}
      <Typography
        variant="caption"
        sx={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.6rem', mt: 0.5 }}
      >
        Enter to confirm | Esc to keep as-is
      </Typography>
    </Box>
  );
}

export default DimensionInputOverlay;
