/**
 * Line Classification Toolbar Component
 *
 * Provides UI for filtering DXF entities by line type.
 * Part of Phase 2 Line Classification implementation.
 */

import React from 'react';
import {
  Box,
  FormControlLabel,
  Checkbox,
  Typography,
  Chip,
  Button,
  Tooltip,
} from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import type { LineType } from '../../lib/dxf-converter/types';
import { LINE_COLORS } from '../../lib/dxf-converter/lineClassifier';

interface LineClassificationStats {
  total: number;
  contour: number;
  bend: number;
  centerline: number;
  construction: number;
  unknown: number;
}

interface LineClassificationToolbarProps {
  /** Statistics for each line type */
  stats: LineClassificationStats;
  /** Set of visible line types */
  visibleTypes: Set<LineType>;
  /** Callback when a type is toggled */
  onToggleType: (type: LineType) => void;
  /** Callback to hide all internal (non-contour) lines */
  onHideAllInternal: () => void;
  /** Callback to show all lines */
  onShowAll: () => void;
  /** Compact mode for smaller displays */
  compact?: boolean;
}

const LINE_TYPE_CONFIG: Record<LineType, { label: string; description: string }> = {
  contour: { label: 'Contour', description: 'Cutting lines' },
  bend: { label: 'Bend', description: 'Bend/fold lines' },
  centerline: { label: 'Center', description: 'Centerlines' },
  construction: { label: 'Constr.', description: 'Construction marks' },
  unknown: { label: 'Unknown', description: 'Unclassified' },
};

export default function LineClassificationToolbar({
  stats,
  visibleTypes,
  onToggleType,
  onHideAllInternal,
  onShowAll,
  compact = false,
}: LineClassificationToolbarProps) {
  const allTypes: LineType[] = ['contour', 'bend', 'centerline', 'construction', 'unknown'];

  // Calculate visible count
  const visibleCount = allTypes.reduce((sum, type) => {
    return sum + (visibleTypes.has(type) ? stats[type] : 0);
  }, 0);

  // Check if any internal lines are visible
  const hasVisibleInternal = ['bend', 'centerline', 'construction', 'unknown'].some(
    (type) => visibleTypes.has(type as LineType) && stats[type as LineType] > 0
  );

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: compact ? 'column' : 'row',
        alignItems: compact ? 'flex-start' : 'center',
        gap: 1,
        p: 1,
        backgroundColor: '#f5f5f5',
        borderRadius: 1,
        border: '1px solid #e0e0e0',
      }}
    >
      {/* Filter checkboxes */}
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 0.5,
          alignItems: 'center',
        }}
      >
        <Typography variant="caption" sx={{ mr: 1, fontWeight: 500 }}>
          Show:
        </Typography>

        {allTypes.map((type) => {
          const count = stats[type];
          const isVisible = visibleTypes.has(type);
          const config = LINE_TYPE_CONFIG[type];
          const color = LINE_COLORS[type];

          // Skip types with no entities
          if (count === 0) return null;

          return (
            <Tooltip key={type} title={config.description}>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={isVisible}
                    onChange={() => onToggleType(type)}
                    size="small"
                    sx={{
                      padding: '2px',
                      '& .MuiSvgIcon-root': { fontSize: 16 },
                    }}
                  />
                }
                label={
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <Box
                      sx={{
                        width: 12,
                        height: 3,
                        backgroundColor: color,
                        borderRadius: 1,
                      }}
                    />
                    <Typography variant="caption">
                      {compact ? config.label.slice(0, 4) : config.label}
                    </Typography>
                    <Chip
                      label={count}
                      size="small"
                      variant={isVisible ? 'filled' : 'outlined'}
                      sx={{
                        height: 16,
                        '& .MuiChip-label': { px: 0.5, fontSize: '0.65rem' },
                        backgroundColor: isVisible ? `${color}20` : undefined,
                      }}
                    />
                  </Box>
                }
                sx={{ m: 0, mr: 1 }}
              />
            </Tooltip>
          );
        })}
      </Box>

      {/* Action buttons */}
      <Box
        sx={{
          display: 'flex',
          gap: 0.5,
          ml: compact ? 0 : 'auto',
        }}
      >
        <Tooltip title="Hide all internal lines (non-contour)">
          <Button
            size="small"
            variant="outlined"
            onClick={onHideAllInternal}
            disabled={!hasVisibleInternal}
            startIcon={<VisibilityOffIcon sx={{ fontSize: 14 }} />}
            sx={{ fontSize: '0.7rem', py: 0.25, px: 1, minWidth: 'auto' }}
          >
            Hide Internal
          </Button>
        </Tooltip>

        <Tooltip title="Show all lines">
          <Button
            size="small"
            variant="outlined"
            onClick={onShowAll}
            disabled={visibleCount === stats.total}
            startIcon={<VisibilityIcon sx={{ fontSize: 14 }} />}
            sx={{ fontSize: '0.7rem', py: 0.25, px: 1, minWidth: 'auto' }}
          >
            Show All
          </Button>
        </Tooltip>
      </Box>

      {/* Stats */}
      <Typography
        variant="caption"
        sx={{ color: 'text.secondary', ml: compact ? 0 : 1 }}
      >
        {visibleCount}/{stats.total} visible
      </Typography>
    </Box>
  );
}
