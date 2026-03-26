/**
 * Extend Tool - Select boundary first, then click line to extend
 */

import { useCallback, useState } from 'react';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { findSnapPoint } from '../../../lib/dxf-editor/snap/snapSystem';
import { extendLineToEntity, getEntityEndpointsObj } from '../../../lib/dxf-editor/geometry/extendUtils';
import { distance } from '../../../lib/dxf-editor/geometry/geometryUtils';
import type { CADEntity, LineEntity, Point2D, SnapResult } from '../../../lib/dxf-editor/types';

interface UseExtendToolProps {
  stageRef: React.RefObject<{ getStage: () => unknown }>;
}

interface ExtendToolHandlers {
  handleMouseDown: (e: { evt: MouseEvent }) => void;
  handleMouseMove: (e: { evt: MouseEvent }) => void;
  handleKeyDown: (e: KeyboardEvent) => void;
  boundaryEntity: CADEntity | null;
  currentSnap: SnapResult | null;
}

export function useExtendTool({ stageRef }: UseExtendToolProps): ExtendToolHandlers {
  const [boundaryEntity, setBoundaryEntity] = useState<CADEntity | null>(null);

  const activeTool = useEditorStore((s) => s.activeTool);
  const currentSnap = useEditorStore((s) => s.currentSnap);
  const setCurrentSnap = useEditorStore((s) => s.setCurrentSnap);
  const updateEntity = useEditorStore((s) => s.updateEntity);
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
   * Simple hit test to find entity near point
   */
  const hitTest = useCallback((worldPos: Point2D): CADEntity | null => {
    const entities = useEditorStore.getState().getEntitiesArray();
    const { camera } = useEditorStore.getState();
    const hitTolerance = 10 / camera.zoom; // 10 pixels in screen space

    for (const entity of entities) {
      if (entity.type === 'LINE') {
        // Point-to-line distance
        const d = pointToLineDistance(worldPos, entity.start, entity.end);
        if (d <= hitTolerance) return entity;
      } else if (entity.type === 'CIRCLE') {
        // Distance from center minus radius
        const d = Math.abs(distance(worldPos, entity.center) - entity.radius);
        if (d <= hitTolerance) return entity;
      } else if (entity.type === 'ARC') {
        const d = Math.abs(distance(worldPos, entity.center) - entity.radius);
        if (d <= hitTolerance) {
          // Check if within arc angle
          const angle = Math.atan2(worldPos.y - entity.center.y, worldPos.x - entity.center.x);
          if (isAngleInArc(angle, entity.startAngle, entity.endAngle)) {
            return entity;
          }
        }
      }
    }
    return null;
  }, []);

  const handleMouseDown = useCallback(
    (e: { evt: MouseEvent }) => {
      if (activeTool !== 'extend') return;

      const worldPos = getWorldPosition(e);
      const entity = hitTest(worldPos);

      if (!boundaryEntity) {
        // First click - select boundary
        if (entity) {
          setBoundaryEntity(entity);
          console.log('Extend: boundary selected', entity.id);
        }
      } else {
        // Second click - extend line to boundary
        if (entity && entity.type === 'LINE' && entity.id !== boundaryEntity.id) {
          const line = entity as LineEntity;

          // Determine which end is closer to click
          const endpoints = getEntityEndpointsObj(line);
          if (endpoints) {
            const distToStart = distance(worldPos, endpoints.start);
            const distToEnd = distance(worldPos, endpoints.end);
            const extendFromStart = distToStart < distToEnd;

            const extended = extendLineToEntity(line, boundaryEntity, extendFromStart);

            if (extended) {
              updateEntity(line.id, extended);
              setTimeout(() => runErrorDetection(), 0);
              console.log('Extend: line extended', line.id);
            } else {
              console.log('Extend: no intersection found');
            }
          }
        }

        // Reset for next operation
        setBoundaryEntity(null);
      }
    },
    [activeTool, getWorldPosition, hitTest, boundaryEntity, updateEntity, runErrorDetection]
  );

  const handleMouseMove = useCallback(
    (e: { evt: MouseEvent }) => {
      if (activeTool !== 'extend') return;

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
    (e: KeyboardEvent) => {
      if (activeTool !== 'extend') return;

      if (e.key === 'Escape') {
        setBoundaryEntity(null);
      }
    },
    [activeTool]
  );

  return {
    handleMouseDown,
    handleMouseMove,
    handleKeyDown,
    boundaryEntity,
    currentSnap,
  };
}

// Helper functions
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

function isAngleInArc(angle: number, startAngle: number, endAngle: number): boolean {
  const normalize = (a: number) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const a = normalize(angle);
  const s = normalize(startAngle);
  const e = normalize(endAngle);

  if (s <= e) {
    return a >= s && a <= e;
  } else {
    return a >= s || a <= e;
  }
}

export default useExtendTool;
