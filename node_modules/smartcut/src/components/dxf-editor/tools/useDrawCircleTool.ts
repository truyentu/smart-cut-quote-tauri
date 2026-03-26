/**
 * Draw Circle Tool - Click center, then enter radius or drag to set radius
 * With dimension input support
 */

import { useCallback, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { findSnapPoint } from '../../../lib/dxf-editor/snap/snapSystem';
import type { Point2D, CircleEntity, DrawingState, SnapResult } from '../../../lib/dxf-editor/types';
import { distance } from '../../../lib/dxf-editor/geometry/geometryUtils';

interface UseDrawCircleToolProps {
  stageRef: React.RefObject<{ getStage: () => unknown }>;
}

interface DrawCircleToolHandlers {
  handleMouseDown: (e: { evt: MouseEvent }) => void;
  handleMouseMove: (e: { evt: MouseEvent }) => void;
  handleKeyDown: (e: KeyboardEvent) => void;
  handleDimensionConfirm: (values: { length?: number; angle?: number; radius?: number }) => void;
  handleDimensionCancel: () => void;
  drawingState: DrawingState | null;
  currentSnap: SnapResult | null;
}

export function useDrawCircleTool({ stageRef }: UseDrawCircleToolProps): DrawCircleToolHandlers {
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
  const lastScreenPos = useRef<Point2D>({ x: 0, y: 0 });
  // Store the created entity ID for post-draw editing
  const createdEntityId = useRef<string | null>(null);

  const getWorldPosition = useCallback(
    (_e: { evt: MouseEvent }): Point2D => {
      const stage = stageRef.current?.getStage() as {
        getPointerPosition: () => { x: number; y: number } | null;
        height: () => number;
      } | null;
      if (!stage) return { x: 0, y: 0 };

      const pos = stage.getPointerPosition();
      if (!pos) return { x: 0, y: 0 };

      // Store screen position for dimension input overlay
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
      if (activeTool !== 'drawCircle') return;

      let worldPos = getWorldPosition(e);

      const { currentSnap: snap, drawingState: currentDrawingState, dimensionInput } = useEditorStore.getState();

      // If dimension input is active, clicking outside should confirm
      if (dimensionInput.isActive) {
        // Confirm with current displayed value
        const currentRadius = dimensionInput.values.radius;
        if (currentRadius !== undefined && createdEntityId.current) {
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
        // First click - set center
        isDrawing.current = true;
        setDrawingState({
          tool: 'drawCircle',
          startPoint: worldPos,
          currentPoint: worldPos,
        });
      } else {
        // Second click - create circle and show dimension input for post-draw adjustment
        if (currentDrawingState?.startPoint) {
          const center = currentDrawingState.startPoint;
          const radius = distance(center, worldPos);

          if (radius > 0.1) {
            const entityId = uuidv4();
            const newCircle: CircleEntity = {
              id: entityId,
              type: 'CIRCLE',
              center,
              radius,
              layer: '0',
              color: '#FFFFFF',
              visible: true,
              locked: false,
            };

            addEntity(newCircle);

            // Store for post-draw editing
            createdEntityId.current = entityId;

            // Show dimension input with current radius
            activateDimensionInput('circle', worldPos, lastScreenPos.current);
            setDimensionInput({
              values: { radius: Math.round(radius * 100) / 100 },
            });

            // Re-run error detection
            setTimeout(() => runErrorDetection(), 0);
          }

          // End drawing mode
          isDrawing.current = false;
          setDrawingState(null);
        }
      }
    },
    [activeTool, getWorldPosition, setDrawingState, addEntity, runErrorDetection, activateDimensionInput, deactivateDimensionInput, setDimensionInput]
  );

  const handleMouseMove = useCallback(
    (e: { evt: MouseEvent }) => {
      if (activeTool !== 'drawCircle') return;

      const worldPos = getWorldPosition(e);

      const { camera, settings, drawingState: currentDrawingState, dimensionInput } = useEditorStore.getState();
      const entities = useEditorStore.getState().getEntitiesArray();

      const snap = findSnapPoint(worldPos, entities, camera, {
        enabled: settings.snapEnabled,
        tolerance: settings.snapTolerance,
        gridSize: settings.gridSize,
      });

      setCurrentSnap(snap);

      if (isDrawing.current && currentDrawingState) {
        const endPoint = snap ? snap.point : worldPos;
        setDrawingState({
          ...currentDrawingState,
          currentPoint: endPoint,
        });
      }

      // Don't update position when dimension input is active (post-draw mode)
      // The input stays near where the circle was completed
    },
    [activeTool, getWorldPosition, setDrawingState, setCurrentSnap]
  );

  // Handle dimension input confirmation - resize the circle
  const handleDimensionConfirm = useCallback(
    (values: { length?: number; angle?: number; radius?: number }) => {
      if (!createdEntityId.current) {
        deactivateDimensionInput();
        return;
      }

      const newRadius = values.radius;

      if (newRadius !== undefined && newRadius > 0) {
        // Update the entity with new radius
        updateEntity(createdEntityId.current, { radius: newRadius });

        // Re-run error detection
        setTimeout(() => runErrorDetection(), 0);
      }

      deactivateDimensionInput();
      createdEntityId.current = null;
    },
    [updateEntity, deactivateDimensionInput, runErrorDetection]
  );

  // Handle dimension input cancellation - keep the circle as-is
  const handleDimensionCancel = useCallback(() => {
    deactivateDimensionInput();
    createdEntityId.current = null;
  }, [deactivateDimensionInput]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (activeTool !== 'drawCircle') return;

      if (e.key === 'Escape') {
        const { dimensionInput } = useEditorStore.getState();

        if (dimensionInput.isActive) {
          // If dimension input is active, just close it (keep the circle)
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
    handleKeyDown,
    handleDimensionConfirm,
    handleDimensionCancel,
    drawingState,
    currentSnap,
  };
}

export default useDrawCircleTool;
