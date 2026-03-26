/**
 * Draw Line Tool Hook
 * Handles line drawing with snap support and post-draw dimension input
 * Flow: Click start → Drag → Click end → Dimension input appears → Adjust if needed
 */

import { useCallback, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { findSnapPoint } from '../../../lib/dxf-editor/snap/snapSystem';
import type { Point2D, LineEntity, DrawingState, SnapResult } from '../../../lib/dxf-editor/types';

interface UseDrawLineToolProps {
  stageRef: React.RefObject<{ getStage: () => unknown }>;
}

interface DrawLineToolHandlers {
  handleMouseDown: (e: { evt: MouseEvent }) => void;
  handleMouseMove: (e: { evt: MouseEvent }) => void;
  handleMouseUp: (e: { evt: MouseEvent }) => void;
  handleKeyDown: (e: KeyboardEvent) => void;
  handleDimensionConfirm: (values: { length?: number; angle?: number; radius?: number }) => void;
  handleDimensionCancel: () => void;
  drawingState: DrawingState | null;
  currentSnap: SnapResult | null;
}

/**
 * Calculate distance between two points
 */
function distance(p1: Point2D, p2: Point2D): number {
  return Math.sqrt((p2.x - p1.x) ** 2 + (p2.y - p1.y) ** 2);
}

/**
 * Calculate angle from p1 to p2 in radians
 */
function angle(p1: Point2D, p2: Point2D): number {
  return Math.atan2(p2.y - p1.y, p2.x - p1.x);
}

export function useDrawLineTool({ stageRef }: UseDrawLineToolProps): DrawLineToolHandlers {
  const activeTool = useEditorStore((s) => s.activeTool);
  const drawingState = useEditorStore((s) => s.drawingState);
  const currentSnap = useEditorStore((s) => s.currentSnap);
  const setDrawingState = useEditorStore((s) => s.setDrawingState);
  const setCurrentSnap = useEditorStore((s) => s.setCurrentSnap);
  const addEntity = useEditorStore((s) => s.addEntity);
  const updateEntity = useEditorStore((s) => s.updateEntity);
  const runErrorDetection = useEditorStore((s) => s.runErrorDetection);
  const activateDimensionInput = useEditorStore((s) => s.activateDimensionInput);
  const deactivateDimensionInput = useEditorStore((s) => s.deactivateDimensionInput);
  const setDimensionInput = useEditorStore((s) => s.setDimensionInput);

  const isDrawing = useRef(false);
  const isDragging = useRef(false); // Track if user is dragging (mouse down + moving)
  const dragStartPoint = useRef<Point2D | null>(null); // Store start point for drag detection
  const lastScreenPos = useRef<Point2D>({ x: 0, y: 0 });
  // Store the created entity ID for post-draw editing
  const createdEntityId = useRef<string | null>(null);
  // Store line direction for length adjustment
  const lineDirection = useRef<number>(0);

  const getWorldPosition = useCallback(
    (_e: { evt: MouseEvent }): Point2D => {
      const stage = stageRef.current?.getStage() as {
        getPointerPosition: () => { x: number; y: number } | null;
        height: () => number;
      } | null;
      if (!stage) return { x: 0, y: 0 };

      const pos = stage.getPointerPosition();
      if (!pos) return { x: 0, y: 0 };

      lastScreenPos.current = pos;

      const { camera } = useEditorStore.getState();
      const stageHeight = stage.height();

      // With Y-axis flip: worldY = (height - screenY) / zoom + camera.y
      return {
        x: pos.x / camera.zoom + camera.x,
        y: (stageHeight - pos.y) / camera.zoom + camera.y,
      };
    },
    [stageRef]
  );

  const handleMouseDown = useCallback(
    (e: { evt: MouseEvent }) => {
      if (activeTool !== 'drawLine') return;
      if (e.evt.button !== 0) return; // Only left click

      let worldPos = getWorldPosition(e);

      const { currentSnap: snap, drawingState: currentDrawingState, dimensionInput } = useEditorStore.getState();

      // If dimension input is active, clicking outside should confirm
      if (dimensionInput.isActive) {
        // Confirm with current displayed value
        const currentLength = dimensionInput.values.length;
        if (currentLength !== undefined && createdEntityId.current) {
          // Already updated via handleDimensionConfirm logic
        }
        deactivateDimensionInput();
        createdEntityId.current = null;
        return;
      }

      if (snap) {
        worldPos = snap.point;
      }

      if (!isDrawing.current) {
        // First click/drag start - begin drawing
        isDrawing.current = true;
        isDragging.current = true; // Start potential drag
        dragStartPoint.current = worldPos;
        setDrawingState({
          tool: 'drawLine',
          startPoint: worldPos,
          currentPoint: worldPos,
        });
      } else {
        // Second click (click-click mode) - complete line and show dimension input
        if (currentDrawingState?.startPoint) {
          createLineFromPoints(currentDrawingState.startPoint, worldPos);
        }
      }
    },
    [activeTool, getWorldPosition, setDrawingState, deactivateDimensionInput]
  );

  // Helper function to create line and show dimension input
  const createLineFromPoints = useCallback(
    (startPoint: Point2D, endPoint: Point2D) => {
      const lineLength = distance(startPoint, endPoint);

      // Only create if line has meaningful length
      if (lineLength > 0.5) {
        const entityId = uuidv4();
        const newLine: LineEntity = {
          id: entityId,
          type: 'LINE',
          start: startPoint,
          end: endPoint,
          layer: '0',
          color: '#FFFFFF',
          visible: true,
          locked: false,
        };

        addEntity(newLine);

        // Store for post-draw editing
        createdEntityId.current = entityId;
        lineDirection.current = angle(startPoint, endPoint);

        // Show dimension input with current length
        activateDimensionInput('line', endPoint, lastScreenPos.current);
        setDimensionInput({
          values: { length: Math.round(lineLength * 100) / 100 },
        });

        // Re-run error detection
        setTimeout(() => runErrorDetection(), 0);
      }

      // End drawing mode
      isDrawing.current = false;
      isDragging.current = false;
      dragStartPoint.current = null;
      setDrawingState(null);
    },
    [addEntity, activateDimensionInput, setDimensionInput, runErrorDetection, setDrawingState]
  );

  // Handle mouse up - complete line if dragged far enough (click-drag mode)
  const handleMouseUp = useCallback(
    (e: { evt: MouseEvent }) => {
      if (activeTool !== 'drawLine') return;
      if (e.evt.button !== 0) return; // Only left click

      // Only handle if we were dragging
      if (!isDragging.current || !dragStartPoint.current) {
        isDragging.current = false;
        return;
      }

      let worldPos = getWorldPosition(e);
      const { currentSnap: snap } = useEditorStore.getState();

      if (snap) {
        worldPos = snap.point;
      }

      const dragDistance = distance(dragStartPoint.current, worldPos);

      // If dragged far enough (> 0.5mm), create line immediately (click-drag mode)
      // If not, keep in drawing mode for click-click completion
      if (dragDistance > 0.5) {
        createLineFromPoints(dragStartPoint.current, worldPos);
      } else {
        // Short drag = just a click, stay in drawing mode for second click
        isDragging.current = false;
      }
    },
    [activeTool, getWorldPosition, createLineFromPoints]
  );

  const handleMouseMove = useCallback(
    (e: { evt: MouseEvent }) => {
      if (activeTool !== 'drawLine') return;

      const worldPos = getWorldPosition(e);

      const { camera, settings, drawingState: currentDrawingState } = useEditorStore.getState();
      const entities = useEditorStore.getState().getEntitiesArray();

      // Find snap point
      const snap = findSnapPoint(worldPos, entities, camera, {
        enabled: settings.snapEnabled,
        tolerance: settings.snapTolerance,
        gridSize: settings.gridSize,
      });

      setCurrentSnap(snap);

      // Update drawing preview while dragging
      if (isDrawing.current && currentDrawingState) {
        const endPoint = snap ? snap.point : worldPos;
        setDrawingState({
          ...currentDrawingState,
          currentPoint: endPoint,
        });
      }

      // Don't update position when dimension input is active (post-draw mode)
      // The input stays near where the line was completed
    },
    [activeTool, getWorldPosition, setDrawingState, setCurrentSnap]
  );

  // Handle dimension input confirmation - resize the line
  const handleDimensionConfirm = useCallback(
    (values: { length?: number; angle?: number; radius?: number }) => {
      if (!createdEntityId.current) {
        deactivateDimensionInput();
        return;
      }

      const newLength = values.length;

      if (newLength !== undefined && newLength > 0) {
        // Get the current entity
        const entities = useEditorStore.getState().entities;
        const entity = entities.get(createdEntityId.current);

        if (entity && entity.type === 'LINE') {
          // Calculate new end point based on new length but same direction
          const startPoint = entity.start;
          const newEnd: Point2D = {
            x: startPoint.x + newLength * Math.cos(lineDirection.current),
            y: startPoint.y + newLength * Math.sin(lineDirection.current),
          };

          // Update entity
          updateEntity(createdEntityId.current, { end: newEnd });

          // Re-run error detection
          setTimeout(() => runErrorDetection(), 0);
        }
      }

      deactivateDimensionInput();
      createdEntityId.current = null;
    },
    [updateEntity, deactivateDimensionInput, runErrorDetection]
  );

  // Handle dimension input cancellation - keep the line as-is
  const handleDimensionCancel = useCallback(() => {
    deactivateDimensionInput();
    createdEntityId.current = null;
  }, [deactivateDimensionInput]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (activeTool !== 'drawLine') return;

      if (e.key === 'Escape') {
        const { dimensionInput } = useEditorStore.getState();

        if (dimensionInput.isActive) {
          // If dimension input is active, just close it (keep the line)
          deactivateDimensionInput();
          createdEntityId.current = null;
        } else if (isDrawing.current) {
          // If drawing, cancel the current drawing
          isDrawing.current = false;
          setDrawingState(null);
          setCurrentSnap(null);
        }
      }
    },
    [activeTool, setDrawingState, setCurrentSnap, deactivateDimensionInput]
  );

  return {
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleKeyDown,
    handleDimensionConfirm,
    handleDimensionCancel,
    drawingState,
    currentSnap,
  };
}

export default useDrawLineTool;
