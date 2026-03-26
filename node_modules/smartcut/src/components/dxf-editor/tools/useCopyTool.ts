/**
 * Copy Tool - Select entities, click base point, click destination
 */

import { useCallback, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { findSnapPoint } from '../../../lib/dxf-editor/snap/snapSystem';
import type { CADEntity, Point2D, SnapResult, LineEntity, CircleEntity, ArcEntity, PolylineEntity } from '../../../lib/dxf-editor/types';

interface UseCopyToolProps {
  stageRef: React.RefObject<{ getStage: () => unknown }>;
}

interface CopyToolHandlers {
  handleMouseDown: (e: { evt: MouseEvent }) => void;
  handleMouseMove: (e: { evt: MouseEvent }) => void;
  handleKeyDown: (e: KeyboardEvent) => void;
  basePoint: Point2D | null;
  currentPoint: Point2D | null;
  currentSnap: SnapResult | null;
}

/**
 * Clone an entity with offset
 */
function cloneEntity(entity: CADEntity, offset: Point2D): CADEntity {
  const newId = uuidv4();

  switch (entity.type) {
    case 'LINE':
      return {
        ...entity,
        id: newId,
        start: { x: entity.start.x + offset.x, y: entity.start.y + offset.y },
        end: { x: entity.end.x + offset.x, y: entity.end.y + offset.y },
      } as LineEntity;

    case 'CIRCLE':
      return {
        ...entity,
        id: newId,
        center: { x: entity.center.x + offset.x, y: entity.center.y + offset.y },
      } as CircleEntity;

    case 'ARC':
      return {
        ...entity,
        id: newId,
        center: { x: entity.center.x + offset.x, y: entity.center.y + offset.y },
      } as ArcEntity;

    case 'POLYLINE':
      return {
        ...entity,
        id: newId,
        vertices: entity.vertices.map(v => ({
          x: v.x + offset.x,
          y: v.y + offset.y,
        })),
      } as PolylineEntity;

    default:
      // For unknown types, just return with new id (shouldn't happen with proper typing)
      return { ...(entity as LineEntity), id: newId };
  }
}

export function useCopyTool({ stageRef }: UseCopyToolProps): CopyToolHandlers {
  const [basePoint, setBasePoint] = useState<Point2D | null>(null);
  const [currentPoint, setCurrentPoint] = useState<Point2D | null>(null);

  const activeTool = useEditorStore((s) => s.activeTool);
  const currentSnap = useEditorStore((s) => s.currentSnap);
  const setCurrentSnap = useEditorStore((s) => s.setCurrentSnap);
  const addEntity = useEditorStore((s) => s.addEntity);
  const runErrorDetection = useEditorStore((s) => s.runErrorDetection);

  const getWorldPosition = useCallback(
    (_e: { evt: MouseEvent }): Point2D => {
      const stage = stageRef.current?.getStage() as {
        getPointerPosition: () => { x: number; y: number } | null;
        height: () => number;
      } | null;
      if (!stage) return { x: 0, y: 0 };

      const pos = stage.getPointerPosition();
      if (!pos) return { x: 0, y: 0 };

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
      if (activeTool !== 'copy') return;

      let worldPos = getWorldPosition(e);

      const { currentSnap: snap, selectedIds, entities } = useEditorStore.getState();

      if (snap) {
        worldPos = snap.point;
      }

      if (selectedIds.size === 0) {
        console.log('Copy: no entities selected');
        return;
      }

      if (!basePoint) {
        // First click - set base point
        setBasePoint(worldPos);
        console.log('Copy: base point set', worldPos);
      } else {
        // Second click - copy to destination
        const offset = {
          x: worldPos.x - basePoint.x,
          y: worldPos.y - basePoint.y,
        };

        let copiedCount = 0;
        selectedIds.forEach(id => {
          const entity = entities.get(id);
          if (entity) {
            const cloned = cloneEntity(entity, offset);
            addEntity(cloned);
            copiedCount++;
          }
        });

        console.log(`Copy: ${copiedCount} entities copied`);
        setTimeout(() => runErrorDetection(), 0);

        // Keep base point for multiple copies (CAD-like behavior)
        // User can press Escape to reset
      }
    },
    [activeTool, getWorldPosition, basePoint, addEntity, runErrorDetection]
  );

  const handleMouseMove = useCallback(
    (e: { evt: MouseEvent }) => {
      if (activeTool !== 'copy') return;

      const worldPos = getWorldPosition(e);

      const { camera, settings } = useEditorStore.getState();
      const entities = useEditorStore.getState().getEntitiesArray();

      const snap = findSnapPoint(worldPos, entities, camera, {
        enabled: settings.snapEnabled,
        tolerance: settings.snapTolerance,
        gridSize: settings.gridSize,
      });

      setCurrentSnap(snap);
      setCurrentPoint(snap?.point ?? worldPos);
    },
    [activeTool, getWorldPosition, setCurrentSnap]
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (activeTool !== 'copy') return;

      if (e.key === 'Escape') {
        setBasePoint(null);
        setCurrentPoint(null);
      }
    },
    [activeTool]
  );

  return {
    handleMouseDown,
    handleMouseMove,
    handleKeyDown,
    basePoint,
    currentPoint,
    currentSnap,
  };
}

export default useCopyTool;
