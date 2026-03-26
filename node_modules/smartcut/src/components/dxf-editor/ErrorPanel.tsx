/**
 * Error Panel Component
 * Shows detected geometry errors with navigation and auto-fix options
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 12
 *
 * Phase 1: Basic structure (error display will be functional after Phase 3)
 */

import { Box, Typography, List, ListItem, ListItemText, Chip, IconButton, Tooltip } from '@mui/material';
import {
  CheckCircle as CheckCircleIcon,
  Warning as WarningIcon,
  NavigateNext as NavigateIcon,
  AutoFixHigh as AutoFixIcon,
} from '@mui/icons-material';
import { useEditorStore } from '../../lib/dxf-editor/store';
import { useI18n } from '../../i18n';
import type { GeometryError, ErrorType } from '../../lib/dxf-editor/types';

const ERROR_COLORS: Record<ErrorType, string> = {
  gap: '#FF4444',
  dangling: '#FFCC00',
  overlap: '#FF8800',
  duplicate: '#FF00FF',
  'self-intersect': '#FF0000',
};

const ERROR_LABELS: Record<ErrorType, string> = {
  gap: 'Gap',
  dangling: 'Dangling',
  overlap: 'Overlap',
  duplicate: 'Duplicate',
  'self-intersect': 'Self-intersect',
};

export function ErrorPanel() {
  const { t } = useI18n();
  const errors = useEditorStore((s) => s.errors);
  const zoomToPoint = useEditorStore((s) => s.zoomToPoint);
  const setSelection = useEditorStore((s) => s.setSelection);

  const handleNavigate = (error: GeometryError) => {
    zoomToPoint(error.location, 2); // Zoom level 2x
    setSelection(error.entityIds);
  };

  // Group errors by type
  const errorsByType = errors.reduce(
    (acc, error) => {
      acc[error.type] = (acc[error.type] || 0) + 1;
      return acc;
    },
    {} as Record<ErrorType, number>
  );

  const autoFixableCount = errors.filter((e) => e.autoFixable).length;

  if (errors.length === 0) {
    return (
      <Box
        sx={{
          width: 280,
          bgcolor: 'background.paper',
          borderLeft: 1,
          borderColor: 'divider',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <Box sx={{ p: 2, borderBottom: 1, borderColor: 'divider', bgcolor: '#f5f5f5' }}>
          <Typography
            variant="subtitle1"
            sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'success.main' }}
          >
            <CheckCircleIcon /> {t.validation.noIssues}
          </Typography>
        </Box>
        <Box sx={{ p: 2 }}>
          <Typography variant="body2" color="text.secondary">
            {t.validation.noIssues}
          </Typography>
        </Box>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        width: 280,
        bgcolor: 'background.paper',
        borderLeft: 1,
        borderColor: 'divider',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <Box
        sx={{
          p: 1.5,
          borderBottom: 1,
          borderColor: 'divider',
          bgcolor: '#f5f5f5',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <Typography
          variant="subtitle1"
          sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'warning.main' }}
        >
          <WarningIcon /> {t.editor.errors} ({errors.length})
        </Typography>
        {autoFixableCount > 0 && (
          <Tooltip title={`${t.healing.autoFix} ${autoFixableCount}`}>
            <Chip
              icon={<AutoFixIcon />}
              label={`${t.healing.autoFix} ${autoFixableCount}`}
              size="small"
              color="success"
              onClick={() => {
                // TODO: Implement auto-fix all in Phase 5
                console.log('Auto-fix all clicked');
              }}
            />
          </Tooltip>
        )}
      </Box>

      {/* Error type summary */}
      <Box sx={{ p: 1, borderBottom: 1, borderColor: 'divider', display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
        {Object.entries(errorsByType).map(([type, count]) => (
          <Chip
            key={type}
            label={`${ERROR_LABELS[type as ErrorType]}: ${count}`}
            size="small"
            sx={{
              bgcolor: `${ERROR_COLORS[type as ErrorType]}20`,
              color: ERROR_COLORS[type as ErrorType],
              fontWeight: 'medium',
            }}
          />
        ))}
      </Box>

      {/* Error list */}
      <Box sx={{ flex: 1, overflow: 'auto' }}>
        <List dense disablePadding>
          {errors.slice(0, 50).map((error, index) => (
            <ListItem
              key={error.id || index}
              divider
              secondaryAction={
                <IconButton size="small" onClick={() => handleNavigate(error)} title={t.editor.zoomToFit}>
                  <NavigateIcon />
                </IconButton>
              }
              sx={{
                '&:hover': { bgcolor: 'action.hover' },
                borderLeft: 3,
                borderColor: ERROR_COLORS[error.type],
              }}
            >
              <ListItemText
                primary={
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <Typography variant="body2" fontWeight="medium">
                      {ERROR_LABELS[error.type]}
                    </Typography>
                    {error.autoFixable && (
                      <Chip label="Auto" size="small" color="success" sx={{ height: 16, fontSize: 10 }} />
                    )}
                  </Box>
                }
                secondary={
                  <Typography variant="caption" color="text.secondary">
                    at ({error.location.x.toFixed(1)}, {error.location.y.toFixed(1)})
                  </Typography>
                }
              />
            </ListItem>
          ))}
          {errors.length > 50 && (
            <ListItem>
              <ListItemText
                primary={
                  <Typography variant="body2" color="text.secondary" fontStyle="italic">
                    ...{errors.length - 50} {t.editor.errors}
                  </Typography>
                }
              />
            </ListItem>
          )}
        </List>
      </Box>
    </Box>
  );
}

export default ErrorPanel;
