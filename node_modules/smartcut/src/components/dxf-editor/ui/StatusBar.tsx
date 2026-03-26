/**
 * DXF Repair Editor - Status Bar Component
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 10.4
 */

import { Box, Typography, Chip, Divider } from '@mui/material';
import {
  NearMe as SelectIcon,
  OpenWith as MoveIcon,
  Edit as DrawIcon,
  Link as JoinIcon,
  ZoomIn as ZoomIcon,
  Layers as LayersIcon,
  RadioButtonUnchecked as CircleIcon,
  Timeline as ArcIcon,
  OpenInFull as ExtendIcon,
  ContentCut as TrimIcon,
  ContentCopy as CopyIcon,
} from '@mui/icons-material';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { useI18n } from '../../../i18n';
import type { ToolType } from '../../../lib/dxf-editor/types';

interface StatusBarProps {
  mousePosition?: { x: number; y: number } | null;
}

export function StatusBar({ mousePosition }: StatusBarProps) {
  const { t } = useI18n();
  const activeTool = useEditorStore((s) => s.activeTool);
  const camera = useEditorStore((s) => s.camera);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const entities = useEditorStore((s) => s.entities);
  const currentSnap = useEditorStore((s) => s.currentSnap);
  const settings = useEditorStore((s) => s.settings);

  const TOOL_LABELS: Record<ToolType, { icon: React.ReactNode; label: string; hint: string }> = {
    select: {
      icon: <SelectIcon sx={{ fontSize: 14 }} />,
      label: t.editor.select,
      hint: 'Click to select, drag for box selection',
    },
    move: {
      icon: <MoveIcon sx={{ fontSize: 14 }} />,
      label: t.editor.move,
      hint: 'Drag selected entities to move them',
    },
    drawLine: {
      icon: <DrawIcon sx={{ fontSize: 14 }} />,
      label: t.editor.drawLine,
      hint: 'Click to start, click again to finish. Shift+click for chain mode',
    },
    drawCircle: {
      icon: <CircleIcon sx={{ fontSize: 14 }} />,
      label: 'Draw Circle',
      hint: 'Click center, then click to set radius',
    },
    drawArc: {
      icon: <ArcIcon sx={{ fontSize: 14 }} />,
      label: 'Draw Arc',
      hint: 'Click 3 points: start, end, point on arc',
    },
    extend: {
      icon: <ExtendIcon sx={{ fontSize: 14 }} />,
      label: 'Extend',
      hint: 'Click boundary, then click line near endpoint to extend',
    },
    trim: {
      icon: <TrimIcon sx={{ fontSize: 14 }} />,
      label: 'Trim',
      hint: 'Click on portion of line to remove (must intersect another entity)',
    },
    copy: {
      icon: <CopyIcon sx={{ fontSize: 14 }} />,
      label: 'Copy',
      hint: 'Select entities, click base point, click destination',
    },
    join: {
      icon: <JoinIcon sx={{ fontSize: 14 }} />,
      label: t.editor.join,
      hint: 'Click two endpoints to join. Shift+click adds a connecting line',
    },
    delete: {
      icon: <SelectIcon sx={{ fontSize: 14 }} />,
      label: t.editor.deleteTool,
      hint: 'Click to delete entity',
    },
  };

  const toolInfo = TOOL_LABELS[activeTool];
  const zoomPercent = Math.round(camera.zoom * 100);

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 2,
        px: 2,
        py: 0.5,
        bgcolor: 'background.paper',
        borderTop: 1,
        borderColor: 'divider',
        fontSize: '0.75rem',
        minHeight: 28,
      }}
    >
      {/* Active Tool */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        {toolInfo.icon}
        <Typography variant="caption" fontWeight="medium">
          {toolInfo.label}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ ml: 1 }}>
          {toolInfo.hint}
        </Typography>
      </Box>

      <Divider orientation="vertical" flexItem />

      {/* Mouse Position */}
      {mousePosition && (
        <>
          <Typography variant="caption" sx={{ fontFamily: 'monospace' }}>
            X: {mousePosition.x.toFixed(2)} Y: {mousePosition.y.toFixed(2)}
          </Typography>
          <Divider orientation="vertical" flexItem />
        </>
      )}

      {/* Snap Status */}
      {currentSnap && (
        <>
          <Chip
            size="small"
            label={`${t.editor.snap}: ${currentSnap.type}`}
            color="primary"
            variant="outlined"
            sx={{ height: 20, '& .MuiChip-label': { px: 1, fontSize: '0.7rem' } }}
          />
          <Divider orientation="vertical" flexItem />
        </>
      )}

      {/* Spacer */}
      <Box sx={{ flex: 1 }} />

      {/* Entity Count */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <LayersIcon sx={{ fontSize: 14 }} />
        <Typography variant="caption">
          {entities.size} {t.editor.entities.toLowerCase()}
        </Typography>
      </Box>

      <Divider orientation="vertical" flexItem />

      {/* Selection Count */}
      {selectedIds.size > 0 && (
        <>
          <Typography variant="caption" color="primary">
            {selectedIds.size} {t.editor.selected.toLowerCase()}
          </Typography>
          <Divider orientation="vertical" flexItem />
        </>
      )}

      {/* Snap/Grid Status */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Chip
          size="small"
          label={settings.snapEnabled ? `${t.editor.snap} ${t.editor.on}` : `${t.editor.snap} ${t.editor.off}`}
          color={settings.snapEnabled ? 'primary' : 'default'}
          variant="outlined"
          sx={{ height: 18, '& .MuiChip-label': { px: 0.5, fontSize: '0.65rem' } }}
        />
        <Chip
          size="small"
          label={settings.showGrid ? `${t.editor.gridToggle} ${t.editor.on}` : `${t.editor.gridToggle} ${t.editor.off}`}
          color={settings.showGrid ? 'primary' : 'default'}
          variant="outlined"
          sx={{ height: 18, '& .MuiChip-label': { px: 0.5, fontSize: '0.65rem' } }}
        />
      </Box>

      <Divider orientation="vertical" flexItem />

      {/* Zoom Level */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <ZoomIcon sx={{ fontSize: 14 }} />
        <Typography variant="caption" sx={{ fontFamily: 'monospace' }}>
          {zoomPercent}%
        </Typography>
      </Box>
    </Box>
  );
}

export default StatusBar;
