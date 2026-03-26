/**
 * Trim Tool - Click on portion of line to remove
 */

import { useCallback } from 'react';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { findSnapPoint } from '../../../lib/dxf-editor/snap/snapSystem';
import { findIntersections, trimLineAtPoint } from '../../../lib/dxf-editor/geometry/trimUtils';
import { distance } from '../../../lib/dxf-editor/geometry/geometryUtils';
import type { LineEntity, Point2D, SnapResult } from '../../../lib/dxf-editor/types';

interface UseTrimToolProps {
  stageRef: React.RefObject<{ getStage: () => unknown }>;
}

interface TrimToolHandlers {
  handleMouseDown: (e: { evt: MouseEvent }) => void;
  handleMouseMove: (e: { evt: MouseEvent }) => void;
  handleKeyDown: (e: KeyboardEvent) => void;
  currentSnap: SnapResult | null;
}

export function useTrimTool({ stageRef }: UseTrimToolProps): TrimToolHandlers {
  const activeTool = useEditorStore((s) => s.activeTool);
  const currentSnap = useEditorStore((s) => s.currentSnap);
  const setCurrentSnap = useEditorStore((s) => s.setCurrentSnap);
  const updateEntity = useEditorStore((s) => s.updateEntity);
  const deleteEntities = useEditorStore((s) => s.deleteEntities);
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

  /**
   * Hit test to find LINE entity near point (returns entity and exact click point)
   */
  const hitTestLine = useCallback((worldPos: Point2D): { entity: LineEntity; point: Point2D } | null => {
    const entities = useEditorStore.getState().getEntitiesArray();
    const { camera } = useEditorStore.getState();
    const hitTolerance = 10 / camera.zoom;

    for (const entity of entities) {
      if (entity.type === 'LINE') {
        const d = pointToLineDistance(worldPos, entity.start, entity.end);
        if (d <= hitTolerance) {
          return { entity: entity as LineEntity, point: worldPos };
        }
      }
    }
    return null;
  }, []);

  const handleMouseDown = useCallback(
    (e: { evt: MouseEvent }) => {
      if (activeTool !== 'trim') return;

      const worldPos = getWorldPosition(e);
      const hit = hitTestLine(worldPos);

      if (hit) {
        const line = hit.entity;
        const entities = useEditorStore.getState().getEntitiesArray();
        const boundaries = entities.filter(ent => ent.id !== line.id);

        const intersections = findIntersections(line, boundaries);

        if (intersections.length > 0) {
          const result = trimLineAtPoint(line, intersections, worldPos);

          if (result.kept) {
            // Check if kept portion is too small
            const keptLength = Math.hypot(
              result.kept.end.x - result.kept.start.x,
              result.kept.end.y - result.kept.start.y
            );

            if (keptLength < 0.1) {
              // Delete entire line if remaining is too small
              deleteEntities([line.id]);
            } else {
              updateEntity(line.id, result.kept);
            }

            setTimeout(() => runErrorDetection(), 0);
            console.log('Trim: line trimmed', line.id);
          }
        } else {
          console.log('Trim: no intersections found');
        }
      }
    },
    [activeTool, getWorldPosition, hitTestLine, updateEntity, deleteEntities, runErrorDetection]
  );

  const handleMouseMove = useCallback(
    (e: { evt: MouseEvent }) => {
      if (activeTool !== 'trim') return;

      const worldPos = getWorldPosition(e);

      const { camera, settings } = useEditorStore.getState();
      const entities = useEditorStore.getState().getEntitiesArray();

      const snap = findSnapPoint(worldPos, entities, camera, {
        enabled: settings.snapEnabled,
        tolerance: settings.snapTolerance,
        gridSize: settings.gridSize,
      });

      setCurrentSnap(snap);
    },
    [activeTool, getWorldPosition, setCurrentSnap]
  );

  const handleKeyDown = useCallback(
    (_e: KeyboardEvent) => {
      // No special key handling for trim tool
    },
    []
  );

  return {
    handleMouseDown,
    handleMouseMove,
    handleKeyDown,
    currentSnap,
  };
}

// Helper function
function pointToLineDistance(point: Point2D, lineStart: Point2D, lineEnd: Point2D): number {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const lengthSq = dx * dx + dy * dy;

  if (lengthSq === 0) {
    return distance(point, lineStart);
  }

  let t = ((point.x - lineStart.x) * dx + (point.y - lineStart.y) * dy) / lengthSq;
  t = Math.max(0, Math.min(1, t));

  const projX = lineStart.x + t * dx;
  const projY = lineStart.y + t * dy;

  return distance(point, { x: projX, y: projY });
}

export default useTrimTool;
