import React from 'react';
import {
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  Tooltip,
  Typography,
} from '@mui/material';
import AddPhotoAlternateIcon from '@mui/icons-material/AddPhotoAlternate';
import CloseIcon from '@mui/icons-material/Close';
import type {
  CadPrimitive,
  CalibrationConfig,
  DetectedArucoMarker,
  TraceParams,
  TraceReport,
} from '../core/types';

export type QueueItemStatus =
  | 'loading'
  | 'queued'
  | 'processing'
  | 'ready'
  | 'added'
  | 'error';

/**
 * Lightweight serializable queue item kept in React state.
 * Raw pixel buffers (`RgbaImage.data`, `rectifiedImage.data`, `debugMasks`) are NEVER stored
 * in React state/props to avoid React 19 DEV `performance.measure` structured-clone OOM.
 */
export interface PhotoQueueItem {
  id: string;
  filename: string;
  thumbnailUrl: string;
  hasImage: boolean;
  exifWarning?: string;
  imgWidthPx: number;
  imgHeightPx: number;
  mmPerPx: number;
  underlayRev: number;
  calibration: CalibrationConfig;
  params: TraceParams;
  quantity: number;
  holeOverrides: Record<string, number>;
  primitives: CadPrimitive[];
  report: TraceReport | null;
  detectedMarkers?: DetectedArucoMarker[];
  calibrationWarnings: string[];
  status: QueueItemStatus;
  error?: string;
}

interface PhotoQueueStripProps {
  items: PhotoQueueItem[];
  activeId: string | null;
  disabled?: boolean;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onAddPhotosClick: () => void;
}

function getStatusBadge(item: PhotoQueueItem): {
  label: string;
  bg: string;
  fg: string;
  border: string;
  spinning?: boolean;
} {
  switch (item.status) {
    case 'loading':
    case 'queued':
    case 'processing':
      return {
        label: item.status === 'queued' ? 'Đang chờ' : 'Đang xử lý',
        bg: '#e3f2fd',
        fg: '#1565c0',
        border: '#90caf9',
        spinning: true,
      };
    case 'added':
      return {
        label: '✔ Đã thêm',
        bg: '#dcfce7',
        fg: '#15803d',
        border: '#86efac',
      };
    case 'error':
      return {
        label: '❌ Lỗi',
        bg: '#fee2e2',
        fg: '#b91c1c',
        border: '#fca5a5',
      };
    case 'ready': {
      const status = item.report?.scaleStatus;
      if (status === 'calibrated-aruco') {
        return {
          label: '✅ Chuẩn ArUco',
          bg: '#dcfce7',
          fg: '#15803d',
          border: '#86efac',
        };
      }
      if (status === 'calibrated-manual') {
        return {
          label: '✅ Chuẩn thước kẹp',
          bg: '#e0f2fe',
          fg: '#0369a1',
          border: '#7dd3fc',
        };
      }
      return {
        label: '⚠️ Nhập kích thước',
        bg: '#fef3c7',
        fg: '#b45309',
        border: '#fcd34d',
      };
    }
  }
}

export const PhotoQueueStrip: React.FC<PhotoQueueStripProps> = ({
  items,
  activeId,
  disabled,
  onSelect,
  onRemove,
  onAddPhotosClick,
}) => {
  const readyCount = items.filter(
    (it) =>
      it.status === 'ready' &&
      it.report &&
      it.report.outerCount > 0 &&
      it.report.scaleStatus !== 'estimated-uncalibrated'
  ).length;
  const addedCount = items.filter((it) => it.status === 'added').length;

  return (
    <Box
      data-testid="photo-queue-strip"
      sx={{
        width: { xs: 196, lg: 220 },
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        bgcolor: '#f8f9fa',
        borderRight: '1px solid #e0e0e0',
        minHeight: 0,
      }}
    >
      <Box
        sx={{
          p: 1.25,
          borderBottom: '1px solid #e0e0e0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 0.75,
        }}
      >
        <Typography
          variant="caption"
          sx={{
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
            color: '#475569',
            whiteSpace: 'nowrap',
          }}
        >
          Hàng đợi ({items.length})
        </Typography>
        <Button
          size="small"
          variant="outlined"
          disabled={disabled}
          startIcon={<AddPhotoAlternateIcon sx={{ fontSize: 15 }} />}
          onClick={onAddPhotosClick}
          sx={{
            fontSize: '11px',
            py: 0.25,
            px: 0.9,
            minWidth: 0,
            textTransform: 'none',
            whiteSpace: 'nowrap',
            bgcolor: '#ffffff',
            borderColor: '#1976d2',
            color: '#1976d2',
            fontWeight: 600,
            '&:hover': {
              borderColor: '#1565c0',
              bgcolor: '#e3f2fd',
            },
          }}
        >
          Thêm ảnh
        </Button>
      </Box>

      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          p: 1,
          display: 'flex',
          flexDirection: 'column',
          gap: 0.75,
        }}
      >
        {items.length === 0 ? (
          <Box
            sx={{
              p: 2,
              textAlign: 'center',
              borderRadius: 1.5,
              border: '1px dashed #cbd5e1',
              bgcolor: '#ffffff',
              color: '#64748b',
              mt: 1,
            }}
          >
            <Typography variant="caption" display="block" sx={{ mb: 1, color: '#334155', fontWeight: 600 }}>
              Chưa có ảnh nào trong hàng đợi
            </Typography>
            <Typography variant="caption" display="block" sx={{ fontSize: '11px', color: '#64748b' }}>
              Chọn 1 hoặc nhiều ảnh phôi (.jpg, .png, .webp, .heic) hoặc bấm Ctrl+V dán từ Zalo PC.
            </Typography>
          </Box>
        ) : (
          items.map((item) => {
            const isActive = item.id === activeId;
            const badge = getStatusBadge(item);
            const rep = item.report;

            return (
              <Box
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelect(item.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(item.id);
                  }
                }}
                data-testid={`photo-queue-item-${item.filename}`}
                sx={{
                  display: 'flex',
                  gap: 1,
                  p: 0.75,
                  borderRadius: 1.5,
                  cursor: 'pointer',
                  bgcolor: isActive ? '#e3f2fd' : '#ffffff',
                  border: '1px solid',
                  borderColor: isActive ? '#1976d2' : '#e2e8f0',
                  boxShadow: isActive
                    ? '0 1px 4px rgba(25, 118, 210, 0.16)'
                    : '0 1px 2px rgba(15, 23, 42, 0.04)',
                  transition: 'border-color 120ms ease, background 120ms ease',
                  '&:hover': {
                    bgcolor: isActive ? '#dbeafe' : '#eef2f6',
                    borderColor: isActive ? '#1565c0' : '#cbd5e1',
                  },
                }}
              >
                <Box
                  sx={{
                    width: 44,
                    height: 44,
                    borderRadius: 1,
                    overflow: 'hidden',
                    bgcolor: '#eef2f6',
                    border: '1px solid #cbd5e1',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {item.thumbnailUrl ? (
                    <img
                      src={item.thumbnailUrl}
                      alt={item.filename}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                  ) : (
                    <CircularProgress size={16} sx={{ color: '#1976d2' }} />
                  )}
                </Box>

                <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.35 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.25 }}>
                    <Tooltip title={item.filename} placement="top">
                      <Typography
                        variant="caption"
                        noWrap
                        sx={{
                          fontWeight: 600,
                          color: isActive ? '#0d47a1' : '#1e293b',
                          fontSize: '11.5px',
                          flex: 1,
                          minWidth: 0,
                        }}
                      >
                        {item.filename}
                      </Typography>
                    </Tooltip>
                    <IconButton
                      size="small"
                      aria-label={`Xóa ${item.filename}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemove(item.id);
                      }}
                      sx={{
                        p: 0.2,
                        color: '#64748b',
                        '&:hover': { color: '#dc2626', bgcolor: 'rgba(220, 38, 38, 0.08)' },
                      }}
                    >
                      <CloseIcon sx={{ fontSize: 13 }} />
                    </IconButton>
                  </Box>

                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <Chip
                      size="small"
                      icon={
                        badge.spinning ? (
                          <CircularProgress size={10} sx={{ color: `${badge.fg} !important`, ml: '4px !important' }} />
                        ) : undefined
                      }
                      label={badge.label}
                      sx={{
                        height: 18,
                        fontSize: '10px',
                        fontWeight: 600,
                        bgcolor: badge.bg,
                        color: badge.fg,
                        border: `1px solid ${badge.border}`,
                        '& .MuiChip-label': { px: 0.75 },
                      }}
                    />
                  </Box>

                  {rep && rep.outerCount > 0 && (
                    <Typography
                      variant="caption"
                      noWrap
                      sx={{
                        fontFamily: 'Consolas, ui-monospace, monospace',
                        fontSize: '10px',
                        color: '#475569',
                      }}
                    >
                      {rep.widthMm.toFixed(1)}×{rep.heightMm.toFixed(1)} mm · SL:{item.quantity}
                    </Typography>
                  )}
                </Box>
              </Box>
            );
          })
        )}
      </Box>

      <Box
        sx={{
          px: 1.25,
          py: 0.75,
          borderTop: '1px solid #e0e0e0',
          bgcolor: '#f4f6f9',
          display: 'flex',
          justifyContent: 'space-between',
          fontFamily: 'Consolas, ui-monospace, monospace',
          fontSize: '10.5px',
          color: '#475569',
        }}
      >
        <span>Đã chuẩn: {readyCount}</span>
        <span style={{ color: addedCount > 0 ? '#15803d' : '#475569', fontWeight: addedCount > 0 ? 700 : 400 }}>
          Đã thêm: {addedCount}
        </span>
      </Box>
    </Box>
  );
};
