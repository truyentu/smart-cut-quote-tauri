/**
 * DXF Repair Editor - Main Component
 * Full-featured CAD editor for repairing DXF geometry errors
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 15.1
 */

import { useEffect, useCallback, useState, useRef } from 'react';
import { Box, Button, Typography, Drawer, IconButton } from '@mui/material';
import {
  Save as SaveIcon,
  Close as CloseIcon,
  ChevronRight as OpenIcon,
  ChevronLeft as CloseDrawerIcon,
} from '@mui/icons-material';
import { useEditorStore } from '../../lib/dxf-editor/store';
import { useI18n } from '../../i18n';
import { EditorCanvas } from './EditorCanvas';
import { Toolbar, SettingsPanel, StatusBar } from './ui';
import type { DxfRepairEditorProps, Point2D } from '../../lib/dxf-editor/types';
import { getLastGapDebugLog } from '@smart-cut/core/lib/dxf-editor/geometry/gapDetector';
import { invoke } from '@tauri-apps/api/core';

const SIDEBAR_WIDTH = 320;

export function DxfRepairEditor({
  initialEntities,
  partIsolation,
  onSave,
  onCancel,
  width = 1200,
  height = 800,
}: DxfRepairEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mousePosition, setMousePosition] = useState<Point2D | null>(null);
  const { t } = useI18n();

  // Store state
  const camera = useEditorStore((s) => s.camera);
  const selectedIds = useEditorStore((s) => s.selectedIds);

  // Store actions
  const setEntities = useEditorStore((s) => s.setEntities);
  const getEntitiesArray = useEditorStore((s) => s.getEntitiesArray);
  const reset = useEditorStore((s) => s.reset);
  const zoomToFit = useEditorStore((s) => s.zoomToFit);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const deleteEntities = useEditorStore((s) => s.deleteEntities);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const toggleSnap = useEditorStore((s) => s.toggleSnap);
  const toggleGrid = useEditorStore((s) => s.toggleGrid);

  // Load initial entities
  useEffect(() => {
    if (initialEntities && initialEntities.length > 0) {
      setEntities(initialEntities);
      // Zoom to fit after loading — pass actual canvas dimensions
      const cw = width - (sidebarOpen ? SIDEBAR_WIDTH : 0);
      const ch = height - 80;
      setTimeout(() => zoomToFit(cw, ch), 100);

      // DEBUG: write gap detector log after error detection runs (500ms delay)
      setTimeout(() => {
        const log = getLastGapDebugLog();
        if (log) {
          invoke('write_debug_log', {
            path: 'E:/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/debug_output/gap_detector_debug.json',
            content: JSON.stringify(log, null, 2),
          }).catch((e) => console.warn('[GAP DEBUG] Failed to write log:', e));
        }
      }, 500);
    }

    // Cleanup on unmount
    return () => reset();
  }, [initialEntities, setEntities, zoomToFit, reset, width, height, sidebarOpen]);

  // Handle save - moved before keyboard shortcuts useEffect
  const handleSave = useCallback(() => {
    const entities = getEntitiesArray();
    onSave(entities);
  }, [getEntitiesArray, onSave]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if typing in input
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      // Tool shortcuts
      switch (e.key.toLowerCase()) {
        case 'v':
          setActiveTool('select');
          break;
        case 'm':
          setActiveTool('move');
          break;
        case 'l':
          setActiveTool('drawLine');
          break;
        case 'j':
          setActiveTool('join');
          break;
        case 'delete':
        case 'backspace':
          if (selectedIds.size > 0) {
            deleteEntities(Array.from(selectedIds));
          }
          break;
        case 'z':
          if (e.ctrlKey || e.metaKey) {
            if (e.shiftKey) {
              redo();
            } else {
              undo();
            }
            e.preventDefault();
          }
          break;
        case 'y':
          if (e.ctrlKey || e.metaKey) {
            redo();
            e.preventDefault();
          }
          break;
        case 's':
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            handleSave();
          } else {
            toggleSnap();
          }
          break;
        case 'g':
          toggleGrid();
          break;
        case 'f': {
          const cw = width - (sidebarOpen ? SIDEBAR_WIDTH : 0);
          const ch = height - 80;
          zoomToFit(cw, ch);
          break;
        }
        case 'escape':
          setActiveTool('select');
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setActiveTool, selectedIds, deleteEntities, undo, redo, toggleSnap, toggleGrid, zoomToFit, handleSave, width, height, sidebarOpen]);

  // Zoom controls
  const handleZoomIn = useCallback(() => {
    const newZoom = Math.min(camera.zoom * 1.2, 50);
    useEditorStore.getState().setCamera({ zoom: newZoom });
  }, [camera.zoom]);

  const handleZoomOut = useCallback(() => {
    const newZoom = Math.max(camera.zoom / 1.2, 0.1);
    useEditorStore.getState().setCamera({ zoom: newZoom });
  }, [camera.zoom]);

  // Canvas dimensions
  const canvasWidth = width - (sidebarOpen ? SIDEBAR_WIDTH : 0);
  const canvasHeight = height - 80; // Toolbar + StatusBar height

  return (
    <Box
      ref={containerRef}
      sx={{
        width,
        height,
        display: 'flex',
        flexDirection: 'column',
        bgcolor: 'background.default',
        overflow: 'hidden',
        border: 1,
        borderColor: 'divider',
        borderRadius: 1,
      }}
    >
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          px: 2,
          py: 1,
          bgcolor: 'background.paper',
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="h6" fontWeight="medium">
            {t.healing.title}
          </Typography>
          {partIsolation && (
            <Typography
              variant="body2"
              sx={{
                px: 1,
                py: 0.25,
                bgcolor: 'primary.main',
                color: 'primary.contrastText',
                borderRadius: 1,
                fontSize: '0.75rem',
              }}
            >
              Editing Part {partIsolation.partIndex + 1}
            </Typography>
          )}
        </Box>
        <Box sx={{ display: 'flex', gap: 1.5 }}>
          <Button variant="outlined" size="small" startIcon={<CloseIcon />} onClick={onCancel}>
            {t.common.cancel}
          </Button>
          <Button
            variant="contained"
            size="small"
            startIcon={<SaveIcon />}
            onClick={handleSave}
            title={t.common.save}
          >
            {t.common.save}
          </Button>
        </Box>
      </Box>

      {/* Toolbar */}
      <Toolbar
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onZoomFit={() => zoomToFit(canvasWidth, canvasHeight)}
      />

      {/* Main Content */}
      <Box sx={{ display: 'flex', flex: 1, overflow: 'hidden', position: 'relative' }}>
        {/* Canvas Area */}
        <Box
          sx={{
            flex: 1,
            position: 'relative',
            bgcolor: '#1a1a2e',
            overflow: 'hidden',
          }}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const screenX = e.clientX - rect.left;
            const screenY = e.clientY - rect.top;
            const worldX = screenX / camera.zoom + camera.x;
            const worldY = screenY / camera.zoom + camera.y;
            setMousePosition({ x: worldX, y: worldY });
          }}
          onMouseLeave={() => setMousePosition(null)}
        >
          <EditorCanvas
              width={canvasWidth}
              height={canvasHeight}
              partIsolation={partIsolation}
            />
        </Box>

        {/* Sidebar Toggle Button */}
        <IconButton
          onClick={() => setSidebarOpen(!sidebarOpen)}
          sx={{
            position: 'absolute',
            right: sidebarOpen ? SIDEBAR_WIDTH - 16 : 0,
            top: '50%',
            transform: 'translateY(-50%)',
            zIndex: 1200,
            bgcolor: 'background.paper',
            border: 1,
            borderColor: 'divider',
            width: 24,
            height: 48,
            borderRadius: sidebarOpen ? '4px 0 0 4px' : '0 4px 4px 0',
            '&:hover': { bgcolor: 'action.hover' },
          }}
          size="small"
        >
          {sidebarOpen ? <CloseDrawerIcon fontSize="small" /> : <OpenIcon fontSize="small" />}
        </IconButton>

        {/* Right Sidebar */}
        <Drawer
          variant="persistent"
          anchor="right"
          open={sidebarOpen}
          sx={{
            width: sidebarOpen ? SIDEBAR_WIDTH : 0,
            flexShrink: 0,
            '& .MuiDrawer-paper': {
              width: SIDEBAR_WIDTH,
              position: 'relative',
              border: 'none',
              borderLeft: 1,
              borderColor: 'divider',
            },
          }}
        >
          <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {/* Settings Panel */}
            <Box sx={{ flex: 1, overflow: 'auto' }}>
              <Box sx={{ p: 1.5, bgcolor: 'background.default', borderBottom: 1, borderColor: 'divider' }}>
                <Typography variant="subtitle2">Settings</Typography>
              </Box>
              <SettingsPanel />
            </Box>
          </Box>
        </Drawer>
      </Box>

      {/* Status Bar */}
      <StatusBar mousePosition={mousePosition} />
    </Box>
  );
}

export default DxfRepairEditor;
