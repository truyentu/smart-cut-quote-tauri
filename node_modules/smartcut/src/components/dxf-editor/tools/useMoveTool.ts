/**
 * Move Tool Hook
 * Handles moving selected entities with snap support
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 11.4
 */

import { useCallback, useRef, useState } from 'react';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { findSnapPoint } from '../../../lib/dxf-editor/snap/snapSystem';
import type {
  Point2D,
  SnapResult,
  CADEntity,
  LineEntity,
  CircleEntity,
  ArcEntity,
  PolylineEntity,
} from '../../../lib/dxf-editor/types';

interface UseMoveToolProps {
  stageRef: React.RefObject<{ getStage: () => unknown }>;
}

interface MoveToolHandlers {
  handleMouseDown: (e: { evt: MouseEvent }) => void;
  handleMouseMove: (e: { evt: MouseEvent }) => void;
  handleMouseUp: (e: { evt: MouseEvent }) => void;
  handleKeyDown: (e: KeyboardEvent) => void;
  currentSnap: SnapResult | null;
  isMoving: boolean;
  moveOffset: Point2D | null;
}

export function useMoveTool({ stageRef }: UseMoveToolProps): MoveToolHandlers {
  // Only subscribe to primitive values and stable action functions
  // DO NOT subscribe to Map/Set/Array state directly to avoid infinite loops
  const activeTool = useEditorStore((s) => s.activeTool);
  const currentSnap = useEditorStore((s) => s.currentSnap);
  const setCurrentSnap = useEditorStore((s) => s.setCurrentSnap);
  const updateEntity = useEditorStore((s) => s.updateEntity);
  const setIsDragging = useEditorStore((s) => s.setIsDragging);
  const runErrorDetection = useEditorStore((s) => s.runErrorDetection);

  const [isMoving, setIsMoving] = useState(false);
  const [moveOffset, setMoveOffset] = useState<Point2D | null>(null);
  const startPosRef = useRef<Point2D | null>(null);
  const originalEntitiesRef = useRef<Map<string, CADEntity>>(new Map());

  const getWorldPosition = useCallback(
    (_e: { evt: MouseEvent }): Point2D => {
      const stage = stageRef.current?.getStage() as {
        getPointerPosition: () => { x: number; y: number } | null;
        height: () => number;
      } | null;
      if (!stage) return { x: 0, y: 0 };

      const pos = stage.getPointerPosition();
      if (!pos) return { x: 0, y: 0 };

      // Get camera from store state (not from hook dependency)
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
      if (activeTool !== 'move') return;

      // Get state from store (not from hook dependencies)
      const { selectedIds, currentSnap: snap } = useEditorStore.getState();
      const entities = useEditorStore.getState().getEntitiesArray();

      if (selectedIds.size === 0) return;

      const worldPos = getWorldPosition(e);

      // Store start position and original entities
      startPosRef.current = snap ? snap.point : worldPos;
      originalEntitiesRef.current = new Map();

      for (const id of selectedIds) {
        const entity = entities.find((ent: CADEntity) => ent.id === id);
        if (entity) {
          originalEntitiesRef.current.set(id, JSON.parse(JSON.stringify(entity)));
        }
      }

      setIsMoving(true);
      setIsDragging(true);
      setMoveOffset({ x: 0, y: 0 });
    },
    [activeTool, getWorldPosition, setIsDragging]
  );

  const handleMouseMove = useCallback(
    (e: { evt: MouseEvent }) => {
      if (activeTool !== 'move') return;

      const worldPos = getWorldPosition(e);

      // Get state from store (not from hook dependencies)
      const { camera, settings } = useEditorStore.getState();
      const entities = useEditorStore.getState().getEntitiesArray();

      // Find snap point
      const snap = findSnapPoint(worldPos, entities, camera, {
        enabled: settings.snapEnabled,
        tolerance: settings.snapTolerance,
        gridSize: settings.gridSize,
      });

      setCurrentSnap(snap);

      // Update entity positions if moving
      if (isMoving && startPosRef.current) {
        const currentPos = snap ? snap.point : worldPos;
        const offset = {
          x: currentPos.x - startPosRef.current.x,
          y: currentPos.y - startPosRef.current.y,
        };

        setMoveOffset(offset);

        // Update each selected entity
        for (const [id, originalEntity] of originalEntitiesRef.current) {
          const movedEntity = moveEntity(originalEntity, offset);
          updateEntity(id, movedEntity);
        }
      }
    },
    [activeTool, isMoving, getWorldPosition, setCurrentSnap, updateEntity]
  );

  const handleMouseUp = useCallback(
    (_e: { evt: MouseEvent }) => {
      if (activeTool !== 'move') return;
      if (!isMoving) return;

      // Finalize move
      setIsMoving(false);
      setIsDragging(false);
      setMoveOffset(null);
      startPosRef.current = null;
      originalEntitiesRef.current.clear();

      // Re-run error detection
      setTimeout(() => runErrorDetection(), 0);
    },
    [activeTool, isMoving, setIsDragging, runErrorDetection]
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (activeTool !== 'move') return;

      if (e.key === 'Escape' && isMoving) {
        // Cancel move - restore original positions
        for (const [id, originalEntity] of originalEntitiesRef.current) {
          updateEntity(id, originalEntity);
        }

        setIsMoving(false);
        setIsDragging(false);
        setMoveOffset(null);
        startPosRef.current = null;
        originalEntitiesRef.current.clear();
        setCurrentSnap(null);
      }
    },
    [activeTool, isMoving, updateEntity, setIsDragging, setCurrentSnap]
  );

  return {
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleKeyDown,
    currentSnap,
    isMoving,
    moveOffset,
  };
}

/**
 * Move an entity by the given offset
 */
function moveEntity(entity: CADEntity, offset: Point2D): Partial<CADEntity> {
  switch (entity.type) {
    case 'LINE': {
      const line = entity as LineEntity;
      return {
        start: { x: line.start.x + offset.x, y: line.start.y + offset.y },
        end: { x: line.end.x + offset.x, y: line.end.y + offset.y },
      };
    }
    case 'CIRCLE': {
      const circle = entity as CircleEntity;
      return {
        center: { x: circle.center.x + offset.x, y: circle.center.y + offset.y },
      };
    }
    case 'ARC': {
      const arc = entity as ArcEntity;
      return {
        center: { x: arc.center.x + offset.x, y: arc.center.y + offset.y },
      };
    }
    case 'POLYLINE': {
      const polyline = entity as PolylineEntity;
      return {
        vertices: polyline.vertices.map((v) => ({
          x: v.x + offset.x,
          y: v.y + offset.y,
        })),
      };
    }
    default:
      return {};
  }
}

export default useMoveTool;
