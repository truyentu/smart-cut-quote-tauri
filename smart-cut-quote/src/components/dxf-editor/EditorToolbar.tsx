/**
 * Editor Toolbar Component
 * Tool selection and quick actions bar
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 15.2
 */

import { Box, IconButton, Tooltip, Divider, ToggleButton, ToggleButtonGroup } from '@mui/material';
import {
  NearMe as SelectIcon,
  OpenWith as MoveIcon,
  Timeline as DrawLineIcon,
  CallMerge as JoinIcon,
  Delete as DeleteIcon,
  Undo as UndoIcon,
  Redo as RedoIcon,
  FitScreen as FitScreenIcon,
  GridOn as GridIcon,
  CenterFocusStrong as SnapIcon,
} from '@mui/icons-material';
import { useEditorStore } from '../../lib/dxf-editor/store';
import { useI18n } from '../../i18n';
import type { ToolType } from '../../lib/dxf-editor/types';

export function EditorToolbar() {
  const { t } = useI18n();

  const TOOLS: Array<{ type: ToolType; label: string; icon: React.ReactNode; shortcut: string }> = [
    { type: 'select', label: t.editor.select, icon: <SelectIcon />, shortcut: 'V' },
    { type: 'move', label: t.editor.move, icon: <MoveIcon />, shortcut: 'M' },
    { type: 'drawLine', label: t.editor.drawLine, icon: <DrawLineIcon />, shortcut: 'L' },
    { type: 'join', label: t.editor.join, icon: <JoinIcon />, shortcut: 'J' },
    { type: 'delete', label: t.editor.deleteTool, icon: <DeleteIcon />, shortcut: 'Del' },
  ];
  const activeTool = useEditorStore((s) => s.activeTool);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const settings = useEditorStore((s) => s.settings);
  const toggleSnap = useEditorStore((s) => s.toggleSnap);
  const toggleGrid = useEditorStore((s) => s.toggleGrid);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const canUndo = useEditorStore((s) => s.canUndo);
  const canRedo = useEditorStore((s) => s.canRedo);
  const zoomToFit = useEditorStore((s) => s.zoomToFit);

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        p: 1,
        bgcolor: 'background.paper',
        borderBottom: 1,
        borderColor: 'divider',
      }}
    >
      {/* Tools */}
      <ToggleButtonGroup
        value={activeTool}
        exclusive
        onChange={(_, newTool) => newTool && setActiveTool(newTool)}
        size="small"
      >
        {TOOLS.map((tool) => (
          <ToggleButton key={tool.type} value={tool.type} aria-label={tool.label}>
            <Tooltip title={`${tool.label} (${tool.shortcut})`}>
              <span style={{ display: 'flex' }}>{tool.icon}</span>
            </Tooltip>
          </ToggleButton>
        ))}
      </ToggleButtonGroup>

      <Divider orientation="vertical" flexItem sx={{ mx: 1 }} />

      {/* Undo/Redo */}
      <Box sx={{ display: 'flex', gap: 0.5 }}>
        <Tooltip title={`${t.editor.undo} (Ctrl+Z)`}>
          <span>
            <IconButton onClick={() => undo()} disabled={!canUndo()} size="small">
              <UndoIcon />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={`${t.editor.redo} (Ctrl+Y)`}>
          <span>
            <IconButton onClick={() => redo()} disabled={!canRedo()} size="small">
              <RedoIcon />
            </IconButton>
          </span>
        </Tooltip>
      </Box>

      <Divider orientation="vertical" flexItem sx={{ mx: 1 }} />

      {/* View options */}
      <Box sx={{ display: 'flex', gap: 0.5 }}>
        <Tooltip title={`${t.editor.zoomToFit} (Ctrl+0)`}>
          <IconButton onClick={() => zoomToFit()} size="small">
            <FitScreenIcon />
          </IconButton>
        </Tooltip>
        <Tooltip title={`${t.editor.gridToggle} ${settings.showGrid ? t.editor.on : t.editor.off}`}>
          <IconButton
            onClick={toggleGrid}
            size="small"
            color={settings.showGrid ? 'primary' : 'default'}
          >
            <GridIcon />
          </IconButton>
        </Tooltip>
        <Tooltip title={`${t.editor.snapToggle} ${settings.snapEnabled ? t.editor.on : t.editor.off} (F3)`}>
          <IconButton
            onClick={toggleSnap}
            size="small"
            color={settings.snapEnabled ? 'primary' : 'default'}
          >
            <SnapIcon />
          </IconButton>
        </Tooltip>
      </Box>
    </Box>
  );
}

export default EditorToolbar;
