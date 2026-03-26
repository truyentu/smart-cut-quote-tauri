/**
 * Draw Arc Tool - 3-point arc: start point, end point, point on arc
 * With dimension input support for radius
 */

import { useCallback, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { findSnapPoint } from '../../../lib/dxf-editor/snap/snapSystem';
import type { Point2D, ArcEntity, DrawingState, SnapResult } from '../../../lib/dxf-editor/types';
import { distance } from '../../../lib/dxf-editor/geometry/geometryUtils';

interface UseDrawArcToolProps {
  stageRef: React.RefObject<{ getStage: () => unknown }>;
}

interface DrawArcToolHandlers {
  handleMouseDown: (e: { evt: MouseEvent }) => void;
  handleMouseMove: (e: { evt: MouseEvent }) => void;
  handleKeyDown: (e: KeyboardEvent) => void;
  handleDimensionConfirm: (values: { length?: number; angle?: number; radius?: number }) => void;
  handleDimensionCancel: () => void;
  drawingState: DrawingState | null;
  currentSnap: SnapResult | null;
}

/**
 * Calculate arc from 3 points using circumcenter formula
 */
function calculateArcFromThreePoints(
  p1: Point2D,
  p2: Point2D,
  p3: Point2D
): { center: Point2D; radius: number; startAngle: number; endAngle: number } | null {
  const ax = p1.x, ay = p1.y;
  const bx = p2.x, by = p2.y;
  const cx = p3.x, cy = p3.y;

  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-10) return null; // Collinear points

  const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
  const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;

  const center = { x: ux, y: uy };
  const radius = distance(center, p1);

  // Calculate angles (in radians, counterclockwise from positive x-axis)
  const startAngle = Math.atan2(p1.y - center.y, p1.x - center.x);
  const endAngle = Math.atan2(p2.y - center.y, p2.x - center.x);

  // Determine arc direction based on p3 position
  // Check if p3 is on the short arc or long arc
  const midAngle = Math.atan2(p3.y - center.y, p3.x - center.x);

  // Normalize angles to [0, 2*PI]
  const normalize = (a: number) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const s = normalize(startAngle);
  const e = normalize(endAngle);
  const m = normalize(midAngle);

  // Check if midAngle is between startAngle and endAngle (counter-clockwise)
  let isCounterClockwise: boolean;
  if (s < e) {
    isCounterClockwise = m > s && m < e;
  } else {
    isCounterClockwise = m > s || m < e;
  }

  // If p3 is not on the counter-clockwise arc, swap start and end
  if (!isCounterClockwise) {
    return { center, radius, startAngle: endAngle, endAngle: startAngle };
  }

  return { center, radius, startAngle, endAngle };
}

/**
 * Calculate arc from start point, end point, and radius
 * Returns two possible arcs (major and minor), we return the minor arc by default
 */
function calculateArcFromPointsAndRadius(
  p1: Point2D,
  p2: Point2D,
  radius: number
): { center: Point2D; startAngle: number; endAngle: number } | null {
  // Distance between the two points
  const d = distance(p1, p2);

  // Check if the radius is valid (must be at least half the distance)
  if (radius < d / 2) {
    return null; // Radius too small
  }

  // Midpoint between p1 and p2
  const midX = (p1.x + p2.x) / 2;
  const midY = (p1.y + p2.y) / 2;

  // Direction from p1 to p2
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;

  // Perpendicular direction (normalized)
  const perpX = -dy / d;
  const perpY = dx / d;

  // Distance from midpoint to center
  const h = Math.sqrt(radius * radius - (d / 2) * (d / 2));

  // Calculate center (take the one that gives a counterclockwise arc)
  const center = {
    x: midX + h * perpX,
    y: midY + h * perpY,
  };

  // Calculate angles
  const startAngle = Math.atan2(p1.y - center.y, p1.x - center.x);
  const endAngle = Math.atan2(p2.y - center.y, p2.x - center.x);

  return { center, startAngle, endAngle };
}

export function useDrawArcTool({ stageRef }: UseDrawArcToolProps): DrawArcToolHandlers {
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

  const clickCount = useRef(0);
  const lastScreenPos = useRef<Point2D>({ x: 0, y: 0 });
  // Store the created entity ID for post-draw editing
  const createdEntityId = useRef<string | null>(null);
  // Store arc endpoints for radius adjustment
  const arcEndpoints = useRef<{ start: Point2D; end: Point2D } | null>(null);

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
      if (activeTool !== 'drawArc') return;

      let worldPos = getWorldPosition(e);

      const { currentSnap: snap, drawingState: currentDrawingState, dimensionInput } = useEditorStore.getState();

      // If dimension input is active, clicking outside should confirm
      if (dimensionInput.isActive) {
        deactivateDimensionInput();
        createdEntityId.current = null;
        arcEndpoints.current = null;
        return;
      }

      if (snap) {
        worldPos = snap.point;
      }

      const previewPoints = currentDrawingState?.previewPoints || [];

      if (clickCount.current === 0) {
        // First click - start point
        clickCount.current = 1;
        setDrawingState({
          tool: 'drawArc',
          startPoint: worldPos,
          currentPoint: worldPos,
          previewPoints: [worldPos],
        });
      } else if (clickCount.current === 1) {
        // Second click - end point
        clickCount.current = 2;
        setDrawingState({
          tool: 'drawArc',
          startPoint: previewPoints[0],
          currentPoint: worldPos,
          previewPoints: [previewPoints[0], worldPos],
        });
      } else if (clickCount.current === 2) {
        // Third click - point on arc, create the arc and show dimension input
        const [startPt, endPt] = previewPoints;
        const arcData = calculateArcFromThreePoints(startPt, endPt, worldPos);

        if (arcData && arcData.radius > 0.1) {
          const entityId = uuidv4();
          const newArc: ArcEntity = {
            id: entityId,
            type: 'ARC',
            center: arcData.center,
            radius: arcData.radius,
            startAngle: arcData.startAngle,
            endAngle: arcData.endAngle,
            layer: '0',
            color: '#FFFFFF',
            visible: true,
            locked: false,
          };

          addEntity(newArc);

          // Store for post-draw editing
          createdEntityId.current = entityId;
          arcEndpoints.current = { start: startPt, end: endPt };

          // Show dimension input with current radius
          activateDimensionInput('arc', worldPos, lastScreenPos.current);
          setDimensionInput({
            values: { radius: Math.round(arcData.radius * 100) / 100 },
          });

          setTimeout(() => runErrorDetection(), 0);
        }

        clickCount.current = 0;
        setDrawingState(null);
        setCurrentSnap(null);
      }
    },
    [activeTool, getWorldPosition, setDrawingState, setCurrentSnap, addEntity, runErrorDetection, activateDimensionInput, deactivateDimensionInput, setDimensionInput]
  );

  const handleMouseMove = useCallback(
    (e: { evt: MouseEvent }) => {
      if (activeTool !== 'drawArc') return;

      const worldPos = getWorldPosition(e);

      const { camera, settings, drawingState: currentDrawingState, dimensionInput } = useEditorStore.getState();
      const entities = useEditorStore.getState().getEntitiesArray();

      const snap = findSnapPoint(worldPos, entities, camera, {
        enabled: settings.snapEnabled,
        tolerance: settings.snapTolerance,
        gridSize: settings.gridSize,
      });

      setCurrentSnap(snap);

      if (currentDrawingState && !dimensionInput.isActive) {
        const endPoint = snap ? snap.point : worldPos;
        setDrawingState({
          ...currentDrawingState,
          currentPoint: endPoint,
        });
      }

      // Don't update position when dimension input is active (post-draw mode)
    },
    [activeTool, getWorldPosition, setDrawingState, setCurrentSnap]
  );

  // Handle dimension input confirmation - resize the arc
  const handleDimensionConfirm = useCallback(
    (values: { length?: number; angle?: number; radius?: number }) => {
      if (!createdEntityId.current || !arcEndpoints.current) {
        deactivateDimensionInput();
        return;
      }

      const newRadius = values.radius;

      if (newRadius !== undefined && newRadius > 0.1) {
        const { start: startPt, end: endPt } = arcEndpoints.current;
        const arcData = calculateArcFromPointsAndRadius(startPt, endPt, newRadius);

        if (arcData) {
          // Update the entity with new arc parameters
          updateEntity(createdEntityId.current, {
            center: arcData.center,
            radius: newRadius,
            startAngle: arcData.startAngle,
            endAngle: arcData.endAngle,
          });

          setTimeout(() => runErrorDetection(), 0);
        }
      }

      deactivateDimensionInput();
      createdEntityId.current = null;
      arcEndpoints.current = null;
    },
    [updateEntity, deactivateDimensionInput, runErrorDetection]
  );

  // Handle dimension input cancellation - keep the arc as-is
  const handleDimensionCancel = useCallback(() => {
    deactivateDimensionInput();
    createdEntityId.current = null;
    arcEndpoints.current = null;
  }, [deactivateDimensionInput]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (activeTool !== 'drawArc') return;

      if (e.key === 'Escape') {
        const { dimensionInput } = useEditorStore.getState();

        if (dimensionInput.isActive) {
          // If dimension input is active, just close it (keep the arc)
          deactivateDimensionInput();
          createdEntityId.current = null;
          arcEndpoints.current = null;
        } else {
          // Cancel the current drawing
          clickCount.current = 0;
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

export default useDrawArcTool;
