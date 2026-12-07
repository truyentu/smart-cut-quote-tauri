/**
 * File List Grid Component
 * Displays uploaded DXF files in a table with file information, validation status, and edit actions
 */

import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import EditInCadButton, { queueAndNavigateToMiniCad } from '../mini-cad/EditInCadButton';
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
import BuildIcon from '@mui/icons-material/Build';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import WarningIcon from '@mui/icons-material/Warning';
import CallSplitIcon from '@mui/icons-material/CallSplit';
import PageviewOutlinedIcon from '@mui/icons-material/PageviewOutlined';
import { useQuoteStore } from '../../stores/quoteStore';
import { parseDxfFile } from '../../services/dxfParserService';
import { validateEntities } from '../../services/dxfValidationService';
import type { ValidationIssue } from '../../types/dxfHealing';
import type { DxfFile } from '../../types/quote';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';

const MAX_PARSE_CACHE_ENTRIES = 40;
const parsedDxfPromiseCache = new Map<string, Promise<Awaited<ReturnType<typeof parseDxfFile>>>>();

/** Clear cached parsed DXF promises (useful on file edit or in tests). */
export function clearFileListParseCache(filePathPrefix?: string) {
  if (!filePathPrefix) {
    parsedDxfPromiseCache.clear();
    return;
  }
  for (const key of Array.from(parsedDxfPromiseCache.keys())) {
    if (key.startsWith(`${filePathPrefix}::`)) {
      parsedDxfPromiseCache.delete(key);
    }
  }
}

function parseDxfFileCached(filePath: string, editVersion: number) {
  const key = `${filePath}::v${editVersion}`;
  const existing = parsedDxfPromiseCache.get(key);
  if (existing) {
    parsedDxfPromiseCache.delete(key);
    parsedDxfPromiseCache.set(key, existing);
    return existing;
  }
  const promise = parseDxfFile(filePath).catch((err) => {
    parsedDxfPromiseCache.delete(key);
    throw err;
  });
  parsedDxfPromiseCache.set(key, promise);
  if (parsedDxfPromiseCache.size > MAX_PARSE_CACHE_ENTRIES) {
    const oldestKey = parsedDxfPromiseCache.keys().next().value;
    if (oldestKey) parsedDxfPromiseCache.delete(oldestKey);
  }
  return promise;
}

interface FileListGridProps {
  selectedFileId?: string | null;
  onSelectFile?: (fileId: string) => void;
  onInspectFile?: (file: DxfFile) => void;
}

interface FileValidationStatus {
  validating: boolean;
  validated: boolean;
  issues: ValidationIssue[];
  hasErrors: boolean;
  hasDisconnectedContour: boolean;
  disconnectedMessage?: string;
}

export default function FileListGrid({ selectedFileId, onSelectFile, onInspectFile }: FileListGridProps) {
  const navigate = useNavigate();
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const { isMobile } = useResponsiveLayout();
  const files = useQuoteStore((state) => state.files);
  const removeFile = useQuoteStore((state) => state.removeFile);

  const [validationStatuses, setValidationStatuses] = useState<Map<string, FileValidationStatus>>(new Map());
  const validationVersions = useRef(new Map<string, string>());

  // Validate file when it's added
  useEffect(() => {
    files.forEach(async (file) => {
      // Skip if already validated or validating
      const version = `${file.path}:${file.editVersion ?? 0}`;
      if (validationVersions.current.get(file.id) === version) {
        return;
      }
      validationVersions.current.set(file.id, version);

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
        // Uses in-flight LRU cache so 50 parts from the same DWG only parse the source file ONCE!
        const filePath = file.isFromMultiPart && file.originalFilePath ? file.originalFilePath : file.path;
        const parsedDxf = await parseDxfFileCached(filePath, file.editVersion ?? 0);

        let entitiesToValidate = parsedDxf.entities;
        if (file.isFromMultiPart && file.originalEntityIds && file.originalEntityIds.length > 0) {
          const partEntityIdSet = new Set(file.originalEntityIds);
          entitiesToValidate = parsedDxf.entities.filter(e => partEntityIdSet.has(e.id));
        }

        const issues = validateEntities(entitiesToValidate);
        const hasErrors = issues.some(issue => issue.severity === 'ERROR');
        const disconnectedIssue = issues.find(issue => issue.type === 'DISCONNECTED_CONTOUR');
        const hasDisconnectedContour = !!disconnectedIssue;

        if (validationVersions.current.get(file.id) !== version) return;
        setValidationStatuses(prev => new Map(prev).set(file.id, {
          validating: false,
          validated: true,
          issues,
          hasErrors,
          hasDisconnectedContour,
          disconnectedMessage: disconnectedIssue?.message,
        }));
      } catch (error) {
        if (validationVersions.current.get(file.id) !== version) return;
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

  const handleFixInMiniCad = (file: DxfFile, event: React.MouseEvent) => {
    event.stopPropagation();
    try {
      queueAndNavigateToMiniCad(navigate, file.id, '/upload', { autoOpenContourRepair: true });
    } catch (error) {
      console.error('Failed to open file in MiniCAD repair:', error);
    }
  };

  const formatSize = (dimensions?: { width: number; height: number }) => {
    if (!dimensions) {
      return t.common.loading;
    }
    const fmt = (v: number) => (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1));
    return `${fmt(dimensions.width)} × ${fmt(dimensions.height)}`;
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
        <Table size="small" stickyHeader sx={{ tableLayout: 'fixed', width: '100%' }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: 32, px: 0.5 }} align="center"><strong>#</strong></TableCell>
              <TableCell sx={{ minWidth: 120, px: 0.75 }}><strong>File Name</strong></TableCell>
              <TableCell align="center" sx={{ width: { xs: 84, xl: 112 }, px: 0.5 }}><strong>Size</strong></TableCell>
              <TableCell align="center" sx={{ width: { xs: 44, xl: 112 }, px: 0.5 }}><strong>Status</strong></TableCell>
              <TableCell align="center" sx={{ width: { xs: 126, xl: 152 }, px: 0.5 }}><strong>Actions</strong></TableCell>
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
                  <TableCell align="center" sx={{ px: 0.5 }}>
                    <Typography variant="body2">{index + 1}</Typography>
                  </TableCell>
                  <TableCell sx={{ px: 0.75, overflow: 'hidden' }}>
                    <Tooltip title={`${file.name}\n${file.path}`} placement="top-start">
                      <Box sx={{ minWidth: 0 }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
                          <Typography variant="body2" noWrap sx={{ minWidth: 0, flex: 1 }}>
                            {file.name}
                          </Typography>
                          {file.isFromMultiPart && (
                            <Chip
                              icon={<CallSplitIcon />}
                              label={`P${(file.partIndex ?? 0) + 1}`}
                              size="small"
                              color="primary"
                              variant="outlined"
                              sx={{ height: 20, flexShrink: 0, '& .MuiChip-label': { px: 0.5 } }}
                            />
                          )}
                          {file.sheetMetalMeta?.sourceFormat === 'step_3d' && (
                            <Chip
                              label="3D"
                              size="small"
                              color="info"
                              variant="outlined"
                              sx={{ height: 20, flexShrink: 0, '& .MuiChip-label': { px: 0.6 }, fontWeight: 700 }}
                            />
                          )}
                          {file.sheetMetalMeta?.chirality === 'left' && (
                            <Chip
                              label="L"
                              size="small"
                              color="error"
                              sx={{ height: 20, flexShrink: 0, '& .MuiChip-label': { px: 0.6 }, fontWeight: 700 }}
                            />
                          )}
                          {file.sheetMetalMeta?.chirality === 'right' && (
                            <Chip
                              label="R"
                              size="small"
                              color="secondary"
                              sx={{ height: 20, flexShrink: 0, '& .MuiChip-label': { px: 0.6 }, fontWeight: 700 }}
                            />
                          )}
                        </Box>
                        {(() => {
                          const hasAssignedMaterial = Boolean(
                            file.material || (file.materialGroup && (file.materialThickness ?? 0) > 0),
                          );
                          const showAutoMatched =
                            file.cadAnnotationMeta?.materialStatus === 'auto_matched';
                          const showUnmatchedMaterial =
                            file.cadAnnotationMeta?.materialStatus === 'needs_review' &&
                            !hasAssignedMaterial;
                          if (!showAutoMatched && !showUnmatchedMaterial) return null;
                          const quoteText = file.cadAnnotationMeta?.rawNoteQuotes?.join(' • ') || '';
                          return (
                            <Box sx={{ mt: 0.35, display: 'flex', alignItems: 'center', gap: 0.5 }}>
                              {showAutoMatched && (
                                <Tooltip
                                  title={
                                    quoteText
                                      ? isVi
                                        ? `Tự đọc từ CAD: ${quoteText}`
                                        : `Auto-read from CAD: ${quoteText}`
                                      : isVi
                                        ? 'Tự đọc từ ghi chú CAD'
                                        : 'Auto-read from CAD'
                                  }
                                >
                                  <Chip
                                    label={isVi ? 'Tự đọc CAD' : 'CAD Auto'}
                                    size="small"
                                    sx={{
                                      height: 18,
                                      bgcolor: '#dcfce7',
                                      color: '#166534',
                                      fontWeight: 600,
                                      fontSize: '0.66rem',
                                      '& .MuiChip-label': { px: 0.6 },
                                    }}
                                  />
                                </Tooltip>
                              )}
                              {showUnmatchedMaterial && (
                                <Tooltip
                                  title={
                                    quoteText
                                      ? isVi
                                        ? `CAD ghi: "${quoteText}" — Chưa có vật liệu/độ dày này trong kho, vui lòng chọn thủ công`
                                        : `CAD note: "${quoteText}" — Not matched in stock, please select material`
                                      : isVi
                                        ? 'Chưa khớp vật liệu trong kho, vui lòng chọn thủ công'
                                        : 'Material not matched in stock, please select manually'
                                  }
                                >
                                  <Chip
                                    label={isVi ? 'Chưa khớp VL' : 'Unmatched Mat.'}
                                    size="small"
                                    sx={{
                                      height: 18,
                                      bgcolor: '#fef3c7',
                                      color: '#92400e',
                                      fontWeight: 600,
                                      fontSize: '0.66rem',
                                      '& .MuiChip-label': { px: 0.6 },
                                    }}
                                  />
                                </Tooltip>
                              )}
                            </Box>
                          );
                        })()}
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          noWrap
                          sx={{ display: { xs: 'none', xl: 'block' } }}
                        >
                          {file.path.length > 48 ? `...${file.path.slice(-48)}` : file.path}
                        </Typography>
                      </Box>
                    </Tooltip>
                  </TableCell>
                  <TableCell align="center" sx={{ px: 0.25, whiteSpace: 'nowrap' }}>
                    <Typography variant="caption" sx={{ fontWeight: 500, fontSize: '0.76rem' }}>
                      {formatSize(file.metadata?.dimensions)}
                    </Typography>
                  </TableCell>
                  <TableCell align="center" sx={{ px: 0.25 }}>
                    {status?.validating && (
                      <Tooltip title="Validating...">
                        <Box sx={{ display: 'inline-flex', alignItems: 'center' }}>
                          <CircularProgress size={16} />
                        </Box>
                      </Tooltip>
                    )}

                    {status?.validated && !hasErrors && !hasDisconnectedContour && (
                      <Tooltip title="No Issues">
                        <Box sx={{ display: 'inline-flex', alignItems: 'center' }}>
                          <CheckCircleIcon
                            fontSize="small"
                            color="success"
                            sx={{ display: { xs: 'inline-flex', xl: 'none' } }}
                          />
                          <Chip
                            icon={<CheckCircleIcon />}
                            label="No Issues"
                            size="small"
                            color="success"
                            variant="outlined"
                            sx={{ display: { xs: 'none', xl: 'inline-flex' } }}
                          />
                        </Box>
                      </Tooltip>
                    )}

                    {status?.validated && hasDisconnectedContour && (
                      <Tooltip title={status.disconnectedMessage || 'File has open contours that cannot form a closed shape. Please fix before processing.'}>
                        <Box sx={{ display: 'inline-flex', alignItems: 'center' }}>
                          <WarningIcon
                            fontSize="small"
                            color="warning"
                            sx={{ display: { xs: 'inline-flex', xl: 'none' } }}
                          />
                          <Chip
                            icon={<WarningIcon />}
                            label="Open Contour"
                            size="small"
                            color="warning"
                            sx={{ display: { xs: 'none', xl: 'inline-flex' } }}
                          />
                        </Box>
                      </Tooltip>
                    )}

                    {status?.validated && hasErrors && !hasDisconnectedContour && (
                      <Tooltip title={`${issueCount} Issue${issueCount > 1 ? 's' : ''}`}>
                        <Box sx={{ display: 'inline-flex', alignItems: 'center' }}>
                          <ErrorIcon
                            fontSize="small"
                            color="error"
                            sx={{ display: { xs: 'inline-flex', xl: 'none' } }}
                          />
                          <Chip
                            icon={<ErrorIcon />}
                            label={`${issueCount} Issue${issueCount > 1 ? 's' : ''}`}
                            size="small"
                            color="error"
                            sx={{ display: { xs: 'none', xl: 'inline-flex' } }}
                          />
                        </Box>
                      </Tooltip>
                    )}
                  </TableCell>
                  <TableCell align="center" sx={{ px: 0.25 }}>
                    <Box sx={{ display: 'flex', gap: 0.25, justifyContent: 'center', alignItems: 'center', flexWrap: 'nowrap', '& button': { whiteSpace: 'nowrap', minWidth: 'auto', px: 0.5 } }}>
                      {/* Fix Issues Button - Only if has errors (hidden on < 768px mobile) */}
                      {!isMobile && hasErrors && status?.validated && (
                        <Tooltip title={`Fix ${issueCount} issue${issueCount > 1 ? 's' : ''} in Mini CAD`}>
                          <Button
                            variant="contained"
                            color="error"
                            size="small"
                            startIcon={<BuildIcon />}
                            onClick={(e) => handleFixInMiniCad(file, e)}
                            sx={{ minWidth: 'auto', px: 1 }}
                          >
                            Fix
                          </Button>
                        </Tooltip>
                      )}

                      {/* Edit Button - Always shown */}
                      <EditInCadButton fileId={file.id} origin="/upload" />
                      {!isMobile && onInspectFile && file.sheetMetalMeta?.sourceFormat !== 'step_3d' && (
                        <Tooltip title={isVi ? 'Mở hộp thoại duyệt DWG/DXF' : 'Open DWG/DXF Inspector'}>
                          <IconButton
                            aria-label={isVi ? 'Mở hộp thoại duyệt DWG/DXF' : 'Open DWG/DXF Inspector'}
                            color="info"
                            onClick={(e) => {
                              e.stopPropagation();
                              onInspectFile(file);
                            }}
                            size="small"
                          >
                            <PageviewOutlinedIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}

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
    </>
  );
}
