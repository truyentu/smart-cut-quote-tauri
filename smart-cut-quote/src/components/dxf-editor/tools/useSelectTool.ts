/**
 * Select Tool Hook
 * Handles click selection, box selection, and direct entity dragging
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 11.1
 *
 * SolidWorks-style workflow:
 * - Click entity to select
 * - Drag selected entity to move directly (no need to switch to Move tool)
 * - Drag on empty space for box selection
 */

import { useCallback, useRef, useState } from 'react';
import type { Point2D, BoundingBox, CADEntity, LineEntity, CircleEntity, ArcEntity, PolylineEntity } from '../../../lib/dxf-editor/types';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { getEntityBounds, boundsIntersect, boundsContains } from '../../../lib/dxf-editor/geometry/geometryUtils';

interface ToolContext {
  worldPos: Point2D;
  shiftKey: boolean;
}

// Minimum drag distance to distinguish from click (in world units)
const MIN_DRAG_DISTANCE = 2;

export function useSelectTool() {
  // Only subscribe to stable action functions, NOT Map/Set state
  const setSelection = useEditorStore((s) => s.setSelection);
  const addToSelection = useEditorStore((s) => s.addToSelection);
  const removeFromSelection = useEditorStore((s) => s.removeFromSelection);
  const clearSelection = useEditorStore((s) => s.clearSelection);
  const setSelectionBox = useEditorStore((s) => s.setSelectionBox);
  const updateEntity = useEditorStore((s) => s.updateEntity);
  const setIsDragging = useEditorStore((s) => s.setIsDragging);
  const runErrorDetection = useEditorStore((s) => s.runErrorDetection);

  // State for entity dragging
  const [isMovingEntities, setIsMovingEntities] = useState(false);

  const boxStartRef = useRef<Point2D | null>(null);
  const isDraggingRef = useRef(false);

  // Entity drag state
  const entityDragStartRef = useRef<Point2D | null>(null);
  const draggedEntityIdRef = useRef<string | null>(null);
  const originalEntitiesRef = useRef<Map<string, CADEntity>>(new Map());
  const isEntityDraggingRef = useRef(false);
  // Track if selection was handled in onEntityMouseDown (to prevent double-handling in onClick)
  const selectionHandledRef = useRef(false);

  const onClick = useCallback(
    (ctx: ToolContext, clickedId: string | null) => {
      // If we were dragging entities, don't handle as click
      if (isEntityDraggingRef.current) {
        isEntityDraggingRef.current = false;
        return;
      }

      // If we were doing box selection, don't handle as click
      if (isDraggingRef.current) {
        isDraggingRef.current = false;
        return;
      }

      // If selection was already handled in onEntityMouseDown, skip
      if (selectionHandledRef.current) {
        selectionHandledRef.current = false;
        return;
      }

      if (clickedId) {
        // Get current state directly from store (not from hook dependency)
        const { entities, selectedIds } = useEditorStore.getState();

        if (entities.has(clickedId)) {
          if (ctx.shiftKey) {
            // Toggle selection
            if (selectedIds.has(clickedId)) {
              removeFromSelection([clickedId]);
            } else {
              addToSelection([clickedId]);
            }
          } else {
            // Single select
            setSelection([clickedId]);
          }
        }
      } else {
        // Click on empty space
        if (!ctx.shiftKey) {
          clearSelection();
        }
      }
    },
    [setSelection, addToSelection, removeFromSelection, clearSelection]
  );

  // Called when mouse down on an entity
  const onEntityMouseDown = useCallback(
    (ctx: ToolContext, entityId: string) => {
      const { selectedIds, entities } = useEditorStore.getState();

      // Check if clicking on an already selected entity
      const isAlreadySelected = selectedIds.has(entityId);

      if (isAlreadySelected) {
        // Already selected - just prepare for potential drag, don't change selection
        // Selection toggle (for Shift+Click) will be handled in onClick
        entityDragStartRef.current = ctx.worldPos;
        draggedEntityIdRef.current = entityId;
        isEntityDraggingRef.current = false;
        selectionHandledRef.current = false; // Let onClick handle Shift toggle

        // Store original positions of all selected entities
        originalEntitiesRef.current = new Map();
        for (const id of selectedIds) {
          const entity = entities.get(id);
          if (entity) {
            originalEntitiesRef.current.set(id, JSON.parse(JSON.stringify(entity)));
          }
        }
      } else {
        // Not selected yet - select it first, then prepare for potential drag
        if (!ctx.shiftKey) {
          setSelection([entityId]);
        } else {
          addToSelection([entityId]);
        }
        // Mark that selection was handled here, so onClick won't double-process
        selectionHandledRef.current = true;

        // Prepare for potential drag after selection
        entityDragStartRef.current = ctx.worldPos;
        draggedEntityIdRef.current = entityId;
        isEntityDraggingRef.current = false;

        // Get updated state after selection
        setTimeout(() => {
          const { selectedIds: newSelectedIds, entities: newEntities } = useEditorStore.getState();
          originalEntitiesRef.current = new Map();
          for (const id of newSelectedIds) {
            const entity = newEntities.get(id);
            if (entity) {
              originalEntitiesRef.current.set(id, JSON.parse(JSON.stringify(entity)));
            }
          }
        }, 0);
      }
    },
    [setSelection, addToSelection]
  );

  const onMouseDown = useCallback(
    (ctx: ToolContext, isOnStage: boolean) => {
      if (isOnStage) {
        // Start box selection (only when clicking on empty space)
        boxStartRef.current = ctx.worldPos;
        isDraggingRef.current = false;
        setSelectionBox({ start: ctx.worldPos, end: ctx.worldPos });
      }
    },
    [setSelectionBox]
  );

  const onMouseMove = useCallback(
    (ctx: ToolContext) => {
      // Check if we're dragging entities
      if (entityDragStartRef.current && originalEntitiesRef.current.size > 0) {
        const dx = ctx.worldPos.x - entityDragStartRef.current.x;
        const dy = ctx.worldPos.y - entityDragStartRef.current.y;
        const distance = Math.sqrt(dx * dx + dy * dy);

        // Start actual dragging if moved enough
        if (distance > MIN_DRAG_DISTANCE || isEntityDraggingRef.current) {
          if (!isEntityDraggingRef.current) {
            isEntityDraggingRef.current = true;
            setIsMovingEntities(true);
            setIsDragging(true);
          }

          // Move all selected entities
          const offset = { x: dx, y: dy };
          for (const [id, originalEntity] of originalEntitiesRef.current) {
            const movedEntity = moveEntity(originalEntity, offset);
            updateEntity(id, movedEntity);
          }
        }
        return;
      }

      // Box selection
      if (boxStartRef.current) {
        isDraggingRef.current = true;
        setSelectionBox({
          start: boxStartRef.current,
          end: ctx.worldPos,
        });
      }
    },
    [setSelectionBox, updateEntity, setIsDragging]
  );

  const onMouseUp = useCallback(
    (ctx: ToolContext) => {
      // Handle entity drag end
      if (entityDragStartRef.current) {
        if (isEntityDraggingRef.current) {
          // Finalize entity move
          setIsMovingEntities(false);
          setIsDragging(false);
          setTimeout(() => runErrorDetection(), 0);
        }
        // Reset entity drag state
        entityDragStartRef.current = null;
        draggedEntityIdRef.current = null;
        originalEntitiesRef.current.clear();
        isEntityDraggingRef.current = false;
        return;
      }

      // Handle box selection end
      if (boxStartRef.current) {
        // Check if this was a drag or just a click
        const dx = Math.abs(ctx.worldPos.x - boxStartRef.current.x);
        const dy = Math.abs(ctx.worldPos.y - boxStartRef.current.y);
        const wasDragging = dx > MIN_DRAG_DISTANCE || dy > MIN_DRAG_DISTANCE;

        if (wasDragging) {
          // Complete box selection
          const box = normalizeBounds(boxStartRef.current, ctx.worldPos);
          const isWindow = ctx.worldPos.x > boxStartRef.current.x;

          // Get entities from store state (not from hook dependency to avoid infinite loop)
          const { entities } = useEditorStore.getState();

          // Find entities in box
          const selected: string[] = [];

          entities.forEach((entity, id) => {
            const entityBounds = getEntityBounds(entity);

            if (isWindow) {
              // Window: entity must be fully inside
              if (boundsContains(box, entityBounds)) {
                selected.push(id);
              }
            } else {
              // Crossing: entity touches box
              if (boundsIntersect(box, entityBounds)) {
                selected.push(id);
              }
            }
          });

          if (ctx.shiftKey) {
            addToSelection(selected);
          } else {
            setSelection(selected);
          }
        }

        boxStartRef.current = null;
        setSelectionBox(null);
        isDraggingRef.current = false;
      }
    },
    [setSelection, addToSelection, setSelectionBox, setIsDragging, runErrorDetection]
  );

  // Cancel drag with Escape
  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isEntityDraggingRef.current) {
        // Cancel entity move - restore original positions
        for (const [id, originalEntity] of originalEntitiesRef.current) {
          updateEntity(id, originalEntity);
        }

        setIsMovingEntities(false);
        setIsDragging(false);
        entityDragStartRef.current = null;
        draggedEntityIdRef.current = null;
        originalEntitiesRef.current.clear();
        isEntityDraggingRef.current = false;
      }
    },
    [updateEntity, setIsDragging]
  );

  return {
    onClick,
    onEntityMouseDown,
    onMouseDown,
    onMouseMove,
    onMouseUp,
    onKeyDown,
    isMovingEntities,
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

/**
 * Normalize bounds from two points (create proper min/max)
 */
function normalizeBounds(p1: Point2D, p2: Point2D): BoundingBox {
  return {
    minX: Math.min(p1.x, p2.x),
    minY: Math.min(p1.y, p2.y),
    maxX: Math.max(p1.x, p2.x),
    maxY: Math.max(p1.y, p2.y),
  };
}

export default useSelectTool;
