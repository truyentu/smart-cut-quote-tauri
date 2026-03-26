/**
 * DXF Repair Editor - Error Panel Component
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 10.2
 */

import { useState } from 'react';
import {
  Box,
  Typography,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  ListItemSecondaryAction,
  IconButton,
  Chip,
  Collapse,
  Tooltip,
  Button,
  Divider,
  Paper,
} from '@mui/material';
import {
  Warning as GapIcon,
  Error as DanglingIcon,
  ContentCopy as OverlapIcon,
  Layers as DuplicateIcon,
  ExpandMore as ExpandIcon,
  ChevronRight as CollapseIcon,
  AutoFixHigh as AutoFixIcon,
  Visibility as ViewIcon,
} from '@mui/icons-material';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { useI18n } from '../../../i18n';
import type { GeometryError, ErrorType } from '../../../lib/dxf-editor/types';

interface ErrorPanelProps {
  maxHeight?: number;
}

// Error type styling
const ERROR_STYLES: Record<ErrorType, { icon: React.ReactNode; color: string; label: string }> = {
  gap: {
    icon: <GapIcon fontSize="small" />,
    color: '#ff9800',
    label: 'Gap',
  },
  dangling: {
    icon: <DanglingIcon fontSize="small" />,
    color: '#f44336',
    label: 'Dangling',
  },
  overlap: {
    icon: <OverlapIcon fontSize="small" />,
    color: '#2196f3',
    label: 'Overlap',
  },
  duplicate: {
    icon: <DuplicateIcon fontSize="small" />,
    color: '#9c27b0',
    label: 'Duplicate',
  },
  'self-intersect': {
    icon: <DanglingIcon fontSize="small" />,
    color: '#e91e63',
    label: 'Self-Intersect',
  },
};

export function ErrorPanel({ maxHeight = 400 }: ErrorPanelProps) {
  const { t } = useI18n();
  const errors = useEditorStore((s) => s.errors);
  const fixSingleError = useEditorStore((s) => s.fixSingleError);
  const fixErrorsByType = useEditorStore((s) => s.fixErrorsByType);
  const fixAllAutoFixable = useEditorStore((s) => s.fixAllAutoFixable);
  const zoomToPoint = useEditorStore((s) => s.zoomToPoint);
  const setSelection = useEditorStore((s) => s.setSelection);

  const [expandedTypes, setExpandedTypes] = useState<Set<ErrorType>>(new Set(['gap', 'dangling']));

  // Group errors by type
  const errorsByType = errors.reduce((acc, error) => {
    if (!acc[error.type]) {
      acc[error.type] = [];
    }
    acc[error.type].push(error);
    return acc;
  }, {} as Record<ErrorType, GeometryError[]>);

  const toggleType = (type: ErrorType) => {
    setExpandedTypes((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(type)) {
        newSet.delete(type);
      } else {
        newSet.add(type);
      }
      return newSet;
    });
  };

  const handleErrorClick = (error: GeometryError) => {
    // Zoom to error location
    zoomToPoint(error.location, 2);
    // Select affected entities
    setSelection(error.entityIds);
  };

  const handleFixError = (error: GeometryError, event: React.MouseEvent) => {
    event.stopPropagation();
    fixSingleError(error.id);
  };

  const handleFixType = (type: ErrorType) => {
    fixErrorsByType(type);
  };

  const autoFixableCount = errors.filter((e) => e.autoFixable).length;

  if (errors.length === 0) {
    return (
      <Paper
        sx={{
          p: 2,
          textAlign: 'center',
          bgcolor: 'success.dark',
          color: 'success.contrastText',
        }}
      >
        <Typography variant="body2">{t.healing.noIssues}</Typography>
      </Paper>
    );
  }

  return (
    <Box sx={{ maxHeight, overflow: 'auto' }}>
      {/* Summary Header */}
      <Box
        sx={{
          p: 1.5,
          bgcolor: 'background.paper',
          borderBottom: 1,
          borderColor: 'divider',
          position: 'sticky',
          top: 0,
          zIndex: 1,
        }}
      >
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
          <Typography variant="subtitle2">
            {errors.length} {t.editor.errors}
          </Typography>
          <Button
            size="small"
            variant="contained"
            color="warning"
            startIcon={<AutoFixIcon />}
            onClick={() => fixAllAutoFixable()}
            disabled={autoFixableCount === 0}
          >
            {t.healing.autoFix} ({autoFixableCount})
          </Button>
        </Box>

        {/* Error Type Summary */}
        <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
          {Object.entries(errorsByType).map(([type, typeErrors]) => {
            const style = ERROR_STYLES[type as ErrorType];
            return (
              <Chip
                key={type}
                size="small"
                icon={<span style={{ color: style.color }}>{style.icon}</span>}
                label={`${typeErrors.length} ${style.label}`}
                variant="outlined"
                sx={{ borderColor: style.color }}
              />
            );
          })}
        </Box>
      </Box>

      {/* Error List by Type */}
      <List dense disablePadding>
        {Object.entries(errorsByType).map(([type, typeErrors]) => {
          const errorType = type as ErrorType;
          const style = ERROR_STYLES[errorType];
          const isExpanded = expandedTypes.has(errorType);
          const autoFixableInType = typeErrors.filter((e) => e.autoFixable).length;

          return (
            <Box key={type}>
              {/* Type Header */}
              <ListItem
                component="div"
                onClick={() => toggleType(errorType)}
                sx={{
                  bgcolor: 'action.hover',
                  cursor: 'pointer',
                  '&:hover': { bgcolor: 'action.selected' },
                }}
              >
                <ListItemIcon sx={{ minWidth: 32 }}>
                  {isExpanded ? <ExpandIcon fontSize="small" /> : <CollapseIcon fontSize="small" />}
                </ListItemIcon>
                <ListItemIcon sx={{ minWidth: 32, color: style.color }}>
                  {style.icon}
                </ListItemIcon>
                <ListItemText
                  primary={
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Typography variant="body2" fontWeight="medium">
                        {style.label}
                      </Typography>
                      <Chip size="small" label={typeErrors.length} />
                    </Box>
                  }
                />
                {autoFixableInType > 0 && (
                  <ListItemSecondaryAction>
                    <Button
                      size="small"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleFixType(errorType);
                      }}
                    >
                      {t.healing.autoFix}
                    </Button>
                  </ListItemSecondaryAction>
                )}
              </ListItem>

              {/* Error Items */}
              <Collapse in={isExpanded}>
                {typeErrors.map((error) => (
                  <ListItem
                    key={error.id}
                    component="div"
                    onClick={() => handleErrorClick(error)}
                    sx={{
                      pl: 6,
                      cursor: 'pointer',
                      '&:hover': { bgcolor: 'action.hover' },
                    }}
                  >
                    <ListItemText
                      primary={
                        <Typography variant="body2" noWrap>
                          {error.message || `${style.label} at (${error.location.x.toFixed(1)}, ${error.location.y.toFixed(1)})`}
                        </Typography>
                      }
                      secondary={
                        <Typography variant="caption" color="text.secondary">
                          {error.entityIds.length} entit{error.entityIds.length !== 1 ? 'ies' : 'y'}
                        </Typography>
                      }
                    />
                    <ListItemSecondaryAction>
                      <Tooltip title={t.editor.zoomToFit}>
                        <IconButton
                          size="small"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleErrorClick(error);
                          }}
                        >
                          <ViewIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      {error.autoFixable && (
                        <Tooltip title={t.healing.autoFix}>
                          <IconButton
                            size="small"
                            onClick={(e) => handleFixError(error, e)}
                            color="warning"
                          >
                            <AutoFixIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                    </ListItemSecondaryAction>
                  </ListItem>
                ))}
              </Collapse>

              <Divider />
            </Box>
          );
        })}
      </List>
    </Box>
  );
}

export default ErrorPanel;
