/**
 * Keyboard Shortcuts Hook
 * Handles all keyboard shortcuts for the DXF Repair Editor
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 14
 */

import { useEffect, useCallback, useRef } from 'react';
import { useEditorStore } from '../../lib/dxf-editor/store';
import { DeleteCommand } from '../../lib/dxf-editor/commands';

export function useKeyboardShortcuts() {
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const errors = useEditorStore((s) => s.errors);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const setSelection = useEditorStore((s) => s.setSelection);
  const clearSelection = useEditorStore((s) => s.clearSelection);
  const selectAll = useEditorStore((s) => s.selectAll);
  const executeCommand = useEditorStore((s) => s.executeCommand);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const canUndo = useEditorStore((s) => s.canUndo);
  const canRedo = useEditorStore((s) => s.canRedo);
  const toggleSnap = useEditorStore((s) => s.toggleSnap);
  const toggleGrid = useEditorStore((s) => s.toggleGrid);
  const zoomToFit = useEditorStore((s) => s.zoomToFit);
  const zoomToPoint = useEditorStore((s) => s.zoomToPoint);
  const setDrawingState = useEditorStore((s) => s.setDrawingState);

  // Track current error index for navigation
  const currentErrorIndex = useRef(-1);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      // Ignore if typing in input
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      const key = e.key.toLowerCase();

      // Tool shortcuts
      if (key === 'v' || key === 'escape') {
        e.preventDefault();
        setActiveTool('select');
        setDrawingState(null);
        return;
      }

      if (key === 'm') {
        e.preventDefault();
        setActiveTool('move');
        return;
      }

      if (key === 'l') {
        e.preventDefault();
        setActiveTool('drawLine');
        return;
      }

      if (key === 'j') {
        e.preventDefault();
        setActiveTool('join');
        return;
      }

      // Delete
      if (key === 'delete' || key === 'backspace') {
        e.preventDefault();
        if (selectedIds.size > 0) {
          executeCommand(new DeleteCommand(Array.from(selectedIds)));
        }
        return;
      }

      // Undo/Redo
      if (e.ctrlKey || e.metaKey) {
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          if (canUndo()) undo();
          return;
        }
        if (key === 'z' && e.shiftKey) {
          e.preventDefault();
          if (canRedo()) redo();
          return;
        }
        if (key === 'y') {
          e.preventDefault();
          if (canRedo()) redo();
          return;
        }
        if (key === 'a') {
          e.preventDefault();
          selectAll();
          return;
        }
        if (key === '0') {
          e.preventDefault();
          zoomToFit();
          return;
        }
        if (key === 'd') {
          e.preventDefault();
          clearSelection();
          return;
        }
      }

      // Navigate errors
      if (key === 'n' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (errors.length > 0) {
          currentErrorIndex.current = (currentErrorIndex.current + 1) % errors.length;
          const error = errors[currentErrorIndex.current];
          zoomToPoint(error.location, 2);
          setSelection(error.entityIds);
        }
        return;
      }

      // Previous error
      if (key === 'p' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (errors.length > 0) {
          currentErrorIndex.current =
            currentErrorIndex.current <= 0 ? errors.length - 1 : currentErrorIndex.current - 1;
          const error = errors[currentErrorIndex.current];
          zoomToPoint(error.location, 2);
          setSelection(error.entityIds);
        }
        return;
      }

      // Toggle snap (F3)
      if (e.key === 'F3') {
        e.preventDefault();
        toggleSnap();
        return;
      }

      // Toggle grid (G)
      if (key === 'g' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        toggleGrid();
        return;
      }
    },
    [
      selectedIds,
      errors,
      setActiveTool,
      setSelection,
      clearSelection,
      selectAll,
      executeCommand,
      undo,
      redo,
      canUndo,
      canRedo,
      toggleSnap,
      toggleGrid,
      zoomToFit,
      zoomToPoint,
      setDrawingState,
    ]
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);
}

export default useKeyboardShortcuts;
