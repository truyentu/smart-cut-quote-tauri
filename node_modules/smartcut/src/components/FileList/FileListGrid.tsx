/**
 * File List Grid Component
 * Displays uploaded DXF files in a table with file information, validation status, and edit actions
 */

import { useState, useEffect } from 'react';
import { useI18n } from '../../i18n';
import {
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  IconButton,
  Box,
  Typography,
  Chip,
  Button,
  Tooltip,
  CircularProgress,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import BuildIcon from '@mui/icons-material/Build';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import WarningIcon from '@mui/icons-material/Warning';
import CallSplitIcon from '@mui/icons-material/CallSplit';
import { useQuoteStore } from '../../stores/quoteStore';
import { DxfRepairDialog, type PartIsolationInfo } from '../dxf-editor/DxfRepairDialog';
import { parseDxfFile } from '../../services/dxfParserService';
import { validateEntities } from '../../services/dxfValidationService';
import type { ValidationIssue } from '../../types/dxfHealing';
import type { DxfFile } from '../../types/quote';

interface FileListGridProps {
  selectedFileId?: string | null;
  onSelectFile?: (fileId: string) => void;
}

interface FileValidationStatus {
  validating: boolean;
  validated: boolean;
  issues: ValidationIssue[];
  hasErrors: boolean;
  hasDisconnectedContour: boolean;
  disconnectedMessage?: string;
}

export default function FileListGrid({ selectedFileId, onSelectFile }: FileListGridProps) {
  const { t } = useI18n();
  const files = useQuoteStore((state) => state.files);
  const removeFile = useQuoteStore((state) => state.removeFile);
  const updateFile = useQuoteStore((state) => state.updateFile);
  const reparseMultiPartDxf = useQuoteStore((state) => state.reparseMultiPartDxf);

  const [validationStatuses, setValidationStatuses] = useState<Map<string, FileValidationStatus>>(new Map());
  const [healingDialogOpen, setHealingDialogOpen] = useState(false);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [selectedPartIsolation, setSelectedPartIsolation] = useState<PartIsolationInfo | undefined>(undefined);

  // Validate file when it's added
  useEffect(() => {
    files.forEach(async (file) => {
      // Skip if already validated or validating
      if (validationStatuses.has(file.id)) {
        return;
      }

      // Mark as validating
      setValidationStatuses(prev => new Map(prev).set(file.id, {
        validating: true,
        validated: false,
        issues: [],
        hasErrors: false,
        hasDisconnectedContour: false,
      }));

      // Validate
      try {
        // For multi-part files, read original file and filter to only this part's entities
        const filePath = file.isFromMultiPart && file.originalFilePath ? file.originalFilePath : file.path;
        const parsedDxf = await parseDxfFile(filePath);

        let entitiesToValidate = parsedDxf.entities;
        if (file.isFromMultiPart && file.originalEntityIds && file.originalEntityIds.length > 0) {
          const partEntityIdSet = new Set(file.originalEntityIds);
          entitiesToValidate = parsedDxf.entities.filter(e => partEntityIdSet.has(e.id));
        }

        const issues = validateEntities(entitiesToValidate);
        const hasErrors = issues.some(issue => issue.severity === 'ERROR');
        const disconnectedIssue = issues.find(issue => issue.type === 'DISCONNECTED_CONTOUR');
        const hasDisconnectedContour = !!disconnectedIssue;

        setValidationStatuses(prev => new Map(prev).set(file.id, {
          validating: false,
          validated: true,
          issues,
          hasErrors,
          hasDisconnectedContour,
          disconnectedMessage: disconnectedIssue?.message,
        }));
      } catch (error) {
        console.error(`Failed to validate ${file.name}:`, error);
        setValidationStatuses(prev => new Map(prev).set(file.id, {
          validating: false,
          validated: true,
          issues: [],
          hasErrors: false,
          hasDisconnectedContour: false,
        }));
      }
    });
  }, [files]);

  const handleRowClick = (fileId: string) => {
    if (onSelectFile) {
      onSelectFile(fileId);
    }
  };

  const handleOpenHealing = (file: DxfFile, event: React.MouseEvent) => {
    event.stopPropagation();

    // Use original file path for multi-part files
    const filePath = file.originalFilePath || file.path;
    setSelectedFilePath(filePath);

    // Set part isolation info if this is a multi-part file
    if (file.isFromMultiPart && file.partPolygon?.boundingBox && file.sourceContourIndices) {
      setSelectedPartIsolation({
        partIndex: file.partIndex ?? 0,
        sourceContourIndices: file.sourceContourIndices,
        boundingBox: {
          minX: file.partPolygon.boundingBox.minX,
          minY: file.partPolygon.boundingBox.minY,
          maxX: file.partPolygon.boundingBox.maxX,
          maxY: file.partPolygon.boundingBox.maxY,
        },
        // Phase 3: Include original entity IDs for accurate save
        originalEntityIds: file.originalEntityIds,
      });
    } else {
      setSelectedPartIsolation(undefined);
    }

    setHealingDialogOpen(true);
  };

  const handleCloseHealing = () => {
    setHealingDialogOpen(false);
    setSelectedFilePath(null);
    setSelectedPartIsolation(undefined);
  };

  // Handle save from DXF Repair Dialog
  // NOTE: This is called BEFORE onClose, but due to async nature,
  // selectedPartIsolation might be reset before this completes.
  // So we use onSaveComplete which receives partIndex directly.
  const handleSaveHealing = async (savedFilePath: string) => {
    console.log('🔧 handleSaveHealing called (legacy, no partIndex):', {
      savedFilePath,
    });
    // Legacy callback - does not trigger reparse for multi-part
    // Use onSaveComplete instead
  };

  // Handle save complete with part info - this is the proper callback for multi-part DXF
  const handleSaveComplete = async (savedFilePath: string, partIndex?: number) => {
    console.log('🔧 handleSaveComplete called:', {
      savedFilePath,
      partIndex,
      isMultiPart: partIndex !== undefined,
    });

    // Check if this was a multi-part file edit
    if (partIndex !== undefined) {
      // Re-parse the multi-part DXF to update all parts
      try {
        console.log('🔄 Calling reparseMultiPartDxf...');
        await reparseMultiPartDxf(savedFilePath);
        console.log('✅ Multi-part DXF re-parsed after edit');
      } catch (error) {
        console.error('Failed to re-parse multi-part DXF:', error);
      }

      // Clear validation statuses for all parts from this file
      setValidationStatuses((prev) => {
        const newMap = new Map(prev);
        files.forEach((f) => {
          if (f.originalFilePath === savedFilePath || f.path === savedFilePath) {
            newMap.delete(f.id);
          }
        });
        return newMap;
      });
    } else {
      // Single file - increment editVersion to force thumbnail re-render
      const file = files.find((f) => f.path === savedFilePath);
      if (file) {
        // Increment editVersion to trigger thumbnail reload
        updateFile(file.id, { editVersion: (file.editVersion || 0) + 1 });

        // Remove validation status to trigger re-validation
        setValidationStatuses((prev) => {
          const newMap = new Map(prev);
          newMap.delete(file.id);
          return newMap;
        });
      }
    }
  };

  const formatSize = (dimensions?: { width: number; height: number }) => {
    if (!dimensions) {
      return t.common.loading;
    }
    return `${dimensions.width.toFixed(2)} × ${dimensions.height.toFixed(2)}`;
  };

  if (files.length === 0) {
    return (
      <Paper sx={{ p: 3, textAlign: 'center' }}>
        <Typography variant="body1" color="text.secondary">
          {t.upload.noFiles}
        </Typography>
      </Paper>
    );
  }

  return (
    <>
      <TableContainer component={Paper} sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', overflow: 'auto' }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell width="60px"><strong>No.</strong></TableCell>
              <TableCell><strong>File Name</strong></TableCell>
              <TableCell align="center"><strong>Size</strong></TableCell>
              <TableCell align="center" width="140px"><strong>Status</strong></TableCell>
              <TableCell align="center" width="200px"><strong>Actions</strong></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {files.map((file, index) => {
              const status = validationStatuses.get(file.id);
              const issueCount = status?.issues.length || 0;
              const hasErrors = status?.hasErrors || false;
              const hasDisconnectedContour = status?.hasDisconnectedContour || false;

              return (
                <TableRow
                  key={file.id}
                  hover
                  onClick={() => handleRowClick(file.id)}
                  selected={selectedFileId === file.id}
                  sx={{
                    cursor: 'pointer',
                    '&.Mui-selected': {
                      backgroundColor: 'action.selected',
                    },
                    '&.Mui-selected:hover': {
                      backgroundColor: 'action.selected',
                    },
                  }}
                >
                  <TableCell align="center">
                    <Typography variant="body2">{index + 1}</Typography>
                  </TableCell>
                  <TableCell>
                    <Box>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <Typography variant="body2">{file.name}</Typography>
                        {file.isFromMultiPart && (
                          <Tooltip title={`Part ${(file.partIndex ?? 0) + 1} from multi-part DXF`}>
                            <Chip
                              icon={<CallSplitIcon />}
                              label={`Part ${(file.partIndex ?? 0) + 1}`}
                              size="small"
                              color="primary"
                              variant="outlined"
                              sx={{ height: 20, '& .MuiChip-label': { px: 0.5 } }}
                            />
                          </Tooltip>
                        )}
                      </Box>
                      <Typography variant="caption" color="text.secondary">
                        {file.path.length > 50 ? `...${file.path.slice(-50)}` : file.path}
                      </Typography>
                    </Box>
                  </TableCell>
                  <TableCell align="center">
                    <Typography variant="body2">
                      {formatSize(file.metadata?.dimensions)}
                    </Typography>
                  </TableCell>
                  <TableCell align="center">
                    {status?.validating && (
                      <Chip
                        icon={<CircularProgress size={16} />}
                        label="Validating..."
                        size="small"
                        color="default"
                      />
                    )}

                    {status?.validated && !hasErrors && !hasDisconnectedContour && (
                      <Chip
                        icon={<CheckCircleIcon />}
                        label="No Issues"
                        size="small"
                        color="success"
                        variant="outlined"
                      />
                    )}

                    {status?.validated && hasDisconnectedContour && (
                      <Tooltip title={status.disconnectedMessage || 'File has open contours that cannot form a closed shape. Please fix before processing.'}>
                        <Chip
                          icon={<WarningIcon />}
                          label="Open Contour"
                          size="small"
                          color="warning"
                        />
                      </Tooltip>
                    )}

                    {status?.validated && hasErrors && !hasDisconnectedContour && (
                      <Chip
                        icon={<ErrorIcon />}
                        label={`${issueCount} Issue${issueCount > 1 ? 's' : ''}`}
                        size="small"
                        color="error"
                      />
                    )}
                  </TableCell>
                  <TableCell align="center">
                    <Box sx={{ display: 'flex', gap: 0.5, justifyContent: 'center', alignItems: 'center' }}>
                      {/* Fix Issues Button - Only if has errors */}
                      {hasErrors && status?.validated && (
                        <Tooltip title={`Fix ${issueCount} issue${issueCount > 1 ? 's' : ''}`}>
                          <Button
                            variant="contained"
                            color="error"
                            size="small"
                            startIcon={<BuildIcon />}
                            onClick={(e) => handleOpenHealing(file, e)}
                            sx={{ minWidth: 'auto', px: 1 }}
                          >
                            Fix
                          </Button>
                        </Tooltip>
                      )}

                      {/* Edit Button - Always shown */}
                      <Tooltip title="Edit DXF file">
                        <IconButton
                          color="primary"
                          onClick={(e) => handleOpenHealing(file, e)}
                          size="small"
                        >
                          <EditIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>

                      {/* Delete Button */}
                      <Tooltip title="Delete file">
                        <IconButton
                          color="error"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeFile(file.id);
                          }}
                          size="small"
                        >
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </Box>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>

      {/* DXF Repair Editor Dialog */}
      <DxfRepairDialog
        open={healingDialogOpen}
        filePath={selectedFilePath}
        partIsolation={selectedPartIsolation}
        onClose={handleCloseHealing}
        onSave={handleSaveHealing}
        onSaveComplete={handleSaveComplete}
      />
    </>
  );
}
