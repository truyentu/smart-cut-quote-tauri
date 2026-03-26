/**
 * Join Tool Hook
 * Handles joining disconnected endpoints
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 11.3
 */

import { useCallback, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { findSnapPoint } from '../../../lib/dxf-editor/snap/snapSystem';
import { distance } from '../../../lib/dxf-editor/geometry/geometryUtils';
import type { Point2D, LineEntity, SnapResult, CADEntity } from '../../../lib/dxf-editor/types';

interface UseJoinToolProps {
  stageRef: React.RefObject<{ getStage: () => unknown }>;
}

interface EndpointInfo {
  entityId: string;
  point: Point2D;
  isStart: boolean;
}

interface JoinToolHandlers {
  handleMouseDown: (e: { evt: MouseEvent }) => void;
  handleMouseMove: (e: { evt: MouseEvent }) => void;
  handleKeyDown: (e: KeyboardEvent) => void;
  currentSnap: SnapResult | null;
  selectedEndpoint: EndpointInfo | null;
  previewLine: { start: Point2D; end: Point2D } | null;
}

export function useJoinTool({ stageRef }: UseJoinToolProps): JoinToolHandlers {
  // Only subscribe to primitive values and stable action functions
  // DO NOT subscribe to Map/Set/Array state directly to avoid infinite loops
  const activeTool = useEditorStore((s) => s.activeTool);
  const currentSnap = useEditorStore((s) => s.currentSnap);
  const setCurrentSnap = useEditorStore((s) => s.setCurrentSnap);
  const addEntity = useEditorStore((s) => s.addEntity);
  const updateEntity = useEditorStore((s) => s.updateEntity);
  const runErrorDetection = useEditorStore((s) => s.runErrorDetection);

  const [selectedEndpoint, setSelectedEndpoint] = useState<EndpointInfo | null>(null);
  const [previewLine, setPreviewLine] = useState<{ start: Point2D; end: Point2D } | null>(null);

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

  /**
   * Find the nearest endpoint to the cursor
   */
  const findNearestEndpoint = useCallback(
    (worldPos: Point2D, excludeEntityId?: string): EndpointInfo | null => {
      // Get state from store (not from hook dependencies)
      const { camera, settings } = useEditorStore.getState();
      const entities = useEditorStore.getState().getEntitiesArray();

      const tolerance = settings.snapTolerance / camera.zoom;
      let nearest: EndpointInfo | null = null;
      let nearestDist = Infinity;

      for (const entity of entities) {
        if (entity.id === excludeEntityId) continue;

        const endpoints = getEntityEndpoints(entity);
        for (let i = 0; i < endpoints.length; i++) {
          const pt = endpoints[i];
          const dist = distance(worldPos, pt);
          if (dist <= tolerance && dist < nearestDist) {
            nearestDist = dist;
            nearest = {
              entityId: entity.id,
              point: pt,
              isStart: i === 0,
            };
          }
        }
      }

      return nearest;
    },
    []
  );

  const handleMouseDown = useCallback(
    (e: { evt: MouseEvent }) => {
      if (activeTool !== 'join') return;

      const worldPos = getWorldPosition(e);
      const endpointInfo = findNearestEndpoint(worldPos, selectedEndpoint?.entityId);

      if (!selectedEndpoint) {
        // First click: Select first endpoint
        if (endpointInfo) {
          setSelectedEndpoint(endpointInfo);
        }
      } else {
        // Second click: Join endpoints
        if (endpointInfo) {
          joinEndpoints(selectedEndpoint, endpointInfo, e.evt.shiftKey);
        }
        // Reset
        setSelectedEndpoint(null);
        setPreviewLine(null);
      }
    },
    [activeTool, selectedEndpoint, getWorldPosition, findNearestEndpoint]
  );

  /**
   * Join two endpoints
   * @param first - First endpoint info
   * @param second - Second endpoint info
   * @param addLine - If true, add a new line; if false, extend existing line
   */
  const joinEndpoints = useCallback(
    (first: EndpointInfo, second: EndpointInfo, addLine: boolean) => {
      if (addLine) {
        // Add a new line connecting the endpoints
        const newLine: LineEntity = {
          id: uuidv4(),
          type: 'LINE',
          start: first.point,
          end: second.point,
          layer: '0',
          color: '#FFFFFF',
          visible: true,
          locked: false,
        };
        addEntity(newLine);
      } else {
        // Get entities from store state
        const entities = useEditorStore.getState().getEntitiesArray();

        // Extend the first line to meet the second endpoint
        const entity = entities.find((e: CADEntity) => e.id === first.entityId);
        if (entity && entity.type === 'LINE') {
          const updates: Partial<LineEntity> = first.isStart
            ? { start: second.point }
            : { end: second.point };
          updateEntity(first.entityId, updates);
        }
      }

      // Re-run error detection
      setTimeout(() => runErrorDetection(), 0);
    },
    [addEntity, updateEntity, runErrorDetection]
  );

  const handleMouseMove = useCallback(
    (e: { evt: MouseEvent }) => {
      if (activeTool !== 'join') return;

      const worldPos = getWorldPosition(e);

      // Get state from store (not from hook dependencies)
      const { camera, settings } = useEditorStore.getState();
      const entities = useEditorStore.getState().getEntitiesArray();

      // Find snap point (only endpoints for join tool)
      const snap = findSnapPoint(worldPos, entities, camera, {
        enabled: settings.snapEnabled,
        tolerance: settings.snapTolerance,
        gridSize: settings.gridSize,
        snapTypes: ['endpoint'],
      });

      setCurrentSnap(snap);

      // Update preview line if we have a selected endpoint
      if (selectedEndpoint) {
        const endPoint = snap ? snap.point : worldPos;
        setPreviewLine({
          start: selectedEndpoint.point,
          end: endPoint,
        });
      } else {
        setPreviewLine(null);
      }
    },
    [activeTool, selectedEndpoint, getWorldPosition, setCurrentSnap]
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (activeTool !== 'join') return;

      if (e.key === 'Escape') {
        // Cancel current join operation
        setSelectedEndpoint(null);
        setPreviewLine(null);
        setCurrentSnap(null);
      }
    },
    [activeTool, setCurrentSnap]
  );

  return {
    handleMouseDown,
    handleMouseMove,
    handleKeyDown,
    currentSnap,
    selectedEndpoint,
    previewLine,
  };
}

/**
 * Get entity endpoints
 */
function getEntityEndpoints(entity: CADEntity): Point2D[] {
  switch (entity.type) {
    case 'LINE':
      return [entity.start, entity.end];
    case 'ARC': {
      // ArcEntity angles are already in radians
      return [
        {
          x: entity.center.x + entity.radius * Math.cos(entity.startAngle),
          y: entity.center.y + entity.radius * Math.sin(entity.startAngle),
        },
        {
          x: entity.center.x + entity.radius * Math.cos(entity.endAngle),
          y: entity.center.y + entity.radius * Math.sin(entity.endAngle),
        },
      ];
    }
    case 'POLYLINE':
      if (entity.vertices.length === 0) return [];
      if (entity.closed) return [];
      return [entity.vertices[0], entity.vertices[entity.vertices.length - 1]];
    default:
      return [];
  }
}

export default useJoinTool;
