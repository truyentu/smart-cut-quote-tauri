/**
 * DXF Repair Editor - Toolbar Component
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 10.1
 */

import {
  Box,
  IconButton,
  Tooltip,
  Divider,
  ToggleButton,
  ToggleButtonGroup,
} from '@mui/material';
import {
  NearMe as SelectIcon,
  OpenWith as MoveIcon,
  Edit as DrawIcon,
  Link as JoinIcon,
  Delete as DeleteIcon,
  Undo as UndoIcon,
  Redo as RedoIcon,
  ZoomIn as ZoomInIcon,
  ZoomOut as ZoomOutIcon,
  FitScreen as FitIcon,
  GridOn as GridIcon,
  AdsClick as SnapIcon,
  RadioButtonUnchecked as CircleIcon,
  Timeline as ArcIcon,
  OpenInFull as ExtendIcon,
  ContentCut as TrimIcon,
  ContentCopy as CopyIcon,
} from '@mui/icons-material';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { useI18n } from '../../../i18n';
import type { ToolType } from '../../../lib/dxf-editor/types';

interface ToolbarProps {
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomFit?: () => void;
}

export function Toolbar({ onZoomIn, onZoomOut, onZoomFit }: ToolbarProps) {
  const { t } = useI18n();
  const activeTool = useEditorStore((s) => s.activeTool);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const settings = useEditorStore((s) => s.settings);
  const toggleSnap = useEditorStore((s) => s.toggleSnap);
  const toggleGrid = useEditorStore((s) => s.toggleGrid);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const deleteEntities = useEditorStore((s) => s.deleteEntities);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const canUndo = useEditorStore((s) => s.canUndo);
  const canRedo = useEditorStore((s) => s.canRedo);

  const handleToolChange = (_event: React.MouseEvent<HTMLElement>, newTool: ToolType | null) => {
    if (newTool) {
      setActiveTool(newTool);
    }
  };

  const handleDelete = () => {
    if (selectedIds.size > 0) {
      deleteEntities(Array.from(selectedIds));
    }
  };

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
      {/* Tool Selection */}
      <ToggleButtonGroup
        value={activeTool}
        exclusive
        onChange={handleToolChange}
        size="small"
        aria-label="drawing tools"
      >
        <ToggleButton value="select" aria-label="select tool">
          <Tooltip title={`${t.editor.select} (V)`}>
            <SelectIcon fontSize="small" />
          </Tooltip>
        </ToggleButton>
        <ToggleButton value="move" aria-label="move tool">
          <Tooltip title={`${t.editor.move} (M)`}>
            <MoveIcon fontSize="small" />
          </Tooltip>
        </ToggleButton>
        <ToggleButton value="drawLine" aria-label="draw line tool">
          <Tooltip title={`${t.editor.drawLine} (L)`}>
            <DrawIcon fontSize="small" />
          </Tooltip>
        </ToggleButton>
        <ToggleButton value="drawCircle" aria-label="draw circle tool">
          <Tooltip title="Draw Circle (C)">
            <CircleIcon fontSize="small" />
          </Tooltip>
        </ToggleButton>
        <ToggleButton value="drawArc" aria-label="draw arc tool">
          <Tooltip title="Draw Arc (A)">
            <ArcIcon fontSize="small" />
          </Tooltip>
        </ToggleButton>
        <ToggleButton value="extend" aria-label="extend tool">
          <Tooltip title="Extend (E)">
            <ExtendIcon fontSize="small" />
          </Tooltip>
        </ToggleButton>
        <ToggleButton value="trim" aria-label="trim tool">
          <Tooltip title="Trim (T)">
            <TrimIcon fontSize="small" />
          </Tooltip>
        </ToggleButton>
        <ToggleButton value="copy" aria-label="copy tool">
          <Tooltip title="Copy">
            <CopyIcon fontSize="small" />
          </Tooltip>
        </ToggleButton>
        <ToggleButton value="join" aria-label="join tool">
          <Tooltip title={`${t.editor.join} (J)`}>
            <JoinIcon fontSize="small" />
          </Tooltip>
        </ToggleButton>
      </ToggleButtonGroup>

      <Divider orientation="vertical" flexItem />

      {/* Delete */}
      <Tooltip title={`${t.editor.deleteTool} (Del)`}>
        <span>
          <IconButton
            size="small"
            onClick={handleDelete}
            disabled={selectedIds.size === 0}
          >
            <DeleteIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>

      <Divider orientation="vertical" flexItem />

      {/* Undo/Redo */}
      <Tooltip title={`${t.editor.undo} (Ctrl+Z)`}>
        <span>
          <IconButton size="small" onClick={undo} disabled={!canUndo()}>
            <UndoIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title={`${t.editor.redo} (Ctrl+Y)`}>
        <span>
          <IconButton size="small" onClick={redo} disabled={!canRedo()}>
            <RedoIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>

      <Divider orientation="vertical" flexItem />

      {/* Zoom Controls */}
      <Tooltip title="Zoom In (+)">
        <IconButton size="small" onClick={onZoomIn}>
          <ZoomInIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title="Zoom Out (-)">
        <IconButton size="small" onClick={onZoomOut}>
          <ZoomOutIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title={`${t.editor.zoomToFit} (F)`}>
        <IconButton size="small" onClick={onZoomFit}>
          <FitIcon fontSize="small" />
        </IconButton>
      </Tooltip>

      <Divider orientation="vertical" flexItem />

      {/* Grid & Snap */}
      <Tooltip title={settings.showGrid ? `${t.editor.gridToggle} (G)` : `${t.editor.gridToggle} (G)`}>
        <IconButton
          size="small"
          onClick={toggleGrid}
          color={settings.showGrid ? 'primary' : 'default'}
        >
          <GridIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title={`${t.editor.snapToggle} (S)`}>
        <IconButton
          size="small"
          onClick={toggleSnap}
          color={settings.snapEnabled ? 'primary' : 'default'}
        >
          <SnapIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    </Box>
  );
}

export default Toolbar;
