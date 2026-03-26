/**
 * Editor Canvas Component
 * Main canvas for DXF Repair Editor using Konva
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 10.1
 *
 * Phase 1: Basic pan/zoom and entity rendering
 * Phase 2: Box selection, tool integration
 * Phase 3: Error markers
 * Phase 4: Drawing tools (Draw Line, Join, Move) with snap
 */

import React, { useRef, useCallback, useEffect, useState, useMemo } from 'react';
import { Stage, Layer, Line, Group, Rect, Text } from 'react-konva';
import type Konva from 'konva';
import { useEditorStore } from '../../lib/dxf-editor/store';
import { EntityRenderer } from './entities/EntityRenderer';
import { SelectionBox } from './overlays/SelectionBox';
import { ErrorMarkers } from './overlays/ErrorMarkers';
import { SnapIndicator } from './overlays/SnapIndicator';
import { DrawingPreview, JoinPreview } from './overlays/DrawingPreview';
import { screenToWorld } from '../../lib/dxf-editor/geometry/geometryUtils';
import { useSelectTool } from './tools/useSelectTool';
import { useDrawLineTool } from './tools/useDrawLineTool';
import { useDrawCircleTool } from './tools/useDrawCircleTool';
import { useDrawArcTool } from './tools/useDrawArcTool';
import { useExtendTool } from './tools/useExtendTool';
import { useTrimTool } from './tools/useTrimTool';
import { useCopyTool } from './tools/useCopyTool';
import { useJoinTool } from './tools/useJoinTool';
import { useMoveTool } from './tools/useMoveTool';
import { DimensionInputOverlay } from './overlays/DimensionInputOverlay';
import type { PartIsolationInfo, CADEntity, BoundingBox } from '../../lib/dxf-editor/types';

/**
 * Check if an entity is within the part's bounding box
 * Used to determine which entities belong to the isolated part
 */
function isEntityInBoundingBox(entity: CADEntity, bbox: BoundingBox): boolean {
  // Get entity's bounding box
  let entityMinX: number, entityMinY: number, entityMaxX: number, entityMaxY: number;

  switch (entity.type) {
    case 'LINE':
      entityMinX = Math.min(entity.start.x, entity.end.x);
      entityMinY = Math.min(entity.start.y, entity.end.y);
      entityMaxX = Math.max(entity.start.x, entity.end.x);
      entityMaxY = Math.max(entity.start.y, entity.end.y);
      break;
    case 'CIRCLE':
      entityMinX = entity.center.x - entity.radius;
      entityMinY = entity.center.y - entity.radius;
      entityMaxX = entity.center.x + entity.radius;
      entityMaxY = entity.center.y + entity.radius;
      break;
    case 'ARC':
      // Simplified: use center +/- radius (not accurate for arcs but good enough)
      entityMinX = entity.center.x - entity.radius;
      entityMinY = entity.center.y - entity.radius;
      entityMaxX = entity.center.x + entity.radius;
      entityMaxY = entity.center.y + entity.radius;
      break;
    case 'POLYLINE':
      if (entity.vertices.length === 0) return false;
      entityMinX = Math.min(...entity.vertices.map(v => v.x));
      entityMinY = Math.min(...entity.vertices.map(v => v.y));
      entityMaxX = Math.max(...entity.vertices.map(v => v.x));
      entityMaxY = Math.max(...entity.vertices.map(v => v.y));
      break;
    default:
      return false;
  }

  // Check if entity overlaps with bounding box (with small tolerance)
  const tolerance = 0.1;
  const expandedBbox = {
    minX: bbox.minX - tolerance,
    minY: bbox.minY - tolerance,
    maxX: bbox.maxX + tolerance,
    maxY: bbox.maxY + tolerance,
  };

  // Entity is considered "in" if it overlaps with the bounding box
  return !(entityMaxX < expandedBbox.minX ||
           entityMinX > expandedBbox.maxX ||
           entityMaxY < expandedBbox.minY ||
           entityMinY > expandedBbox.maxY);
}

interface EditorCanvasProps {
  width: number;
  height: number;
  /** Part isolation info for editing a specific part from multi-part DXF */
  partIsolation?: PartIsolationInfo;
}

export function EditorCanvas({ width, height, partIsolation }: EditorCanvasProps) {
  const stageRef = useRef<Konva.Stage>(null);
  const [isPanning, setIsPanning] = useState(false);
  const lastPanPos = useRef<{ x: number; y: number } | null>(null);
  const [dimmedWarning, setDimmedWarning] = useState<{ show: boolean; x: number; y: number }>({
    show: false,
    x: 0,
    y: 0,
  });

  /**
   * Check if a point is within the part's bounding box (for edit restriction)
   */
  const isPointInPartBoundingBox = useCallback(
    (point: { x: number; y: number }): boolean => {
      if (!partIsolation) return true; // No restriction when not in part isolation mode
      const bbox = partIsolation.boundingBox;
      const tolerance = 5; // Small tolerance for clicks near boundary
      return (
        point.x >= bbox.minX - tolerance &&
        point.x <= bbox.maxX + tolerance &&
        point.y >= bbox.minY - tolerance &&
        point.y <= bbox.maxY + tolerance
      );
    },
    [partIsolation]
  );

  // Store state - use stable selectors to prevent infinite loops
  const entitiesMap = useEditorStore((s) => s.entities);
  const selectedIdsSet = useEditorStore((s) => s.selectedIds);
  const camera = useEditorStore((s) => s.camera);
  const activeTool = useEditorStore((s) => s.activeTool);
  const settings = useEditorStore((s) => s.settings);
  const selectionBox = useEditorStore((s) => s.selectionBox);
  const errors = useEditorStore((s) => s.errors);
  const drawingState = useEditorStore((s) => s.drawingState);
  const currentSnap = useEditorStore((s) => s.currentSnap);

  // Convert Map to array for stable rendering
  const entitiesArray = useMemo(() => Array.from(entitiesMap.values()), [entitiesMap]);

  // Store actions
  const setCamera = useEditorStore((s) => s.setCamera);

  // Tool hooks
  const selectTool = useSelectTool();
  const drawLineTool = useDrawLineTool({ stageRef: stageRef as React.RefObject<{ getStage: () => unknown }> });
  const drawCircleTool = useDrawCircleTool({ stageRef: stageRef as React.RefObject<{ getStage: () => unknown }> });
  const drawArcTool = useDrawArcTool({ stageRef: stageRef as React.RefObject<{ getStage: () => unknown }> });
  const extendTool = useExtendTool({ stageRef: stageRef as React.RefObject<{ getStage: () => unknown }> });
  const trimTool = useTrimTool({ stageRef: stageRef as React.RefObject<{ getStage: () => unknown }> });
  const copyTool = useCopyTool({ stageRef: stageRef as React.RefObject<{ getStage: () => unknown }> });
  const joinTool = useJoinTool({ stageRef: stageRef as React.RefObject<{ getStage: () => unknown }> });
  const moveTool = useMoveTool({ stageRef: stageRef as React.RefObject<{ getStage: () => unknown }> });

  // Zoom with mouse wheel
  const handleWheel = useCallback(
    (e: Konva.KonvaEventObject<WheelEvent>) => {
      e.evt.preventDefault();

      const stage = e.target.getStage();
      if (!stage) return;

      const pointer = stage.getPointerPosition();
      if (!pointer) return;

      // Calculate zoom factor
      const zoomFactor = e.evt.deltaY > 0 ? 0.9 : 1.1;
      const newZoom = Math.max(0.1, Math.min(50, camera.zoom * zoomFactor));

      // Keep mouse point stationary during zoom
      // Use height-aware screenToWorld for Y-axis flip
      const mouseWorldBefore = screenToWorld(pointer, camera, height);
      const newCamera = { ...camera, zoom: newZoom };
      const mouseWorldAfter = screenToWorld(pointer, newCamera, height);

      setCamera({
        x: camera.x + (mouseWorldBefore.x - mouseWorldAfter.x),
        y: camera.y + (mouseWorldBefore.y - mouseWorldAfter.y),
        zoom: newZoom,
      });
    },
    [camera, setCamera, height]
  );

  // Get world position from mouse event
  // With Y-axis flip (scaleY=-zoom), we need to invert the Y coordinate
  const getWorldPos = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      const stage = e.target.getStage();
      if (!stage) return { x: 0, y: 0 };
      const pointer = stage.getPointerPosition();
      if (!pointer) return { x: 0, y: 0 };
      // With Y-axis flip: worldY = (height - screenY) / zoom + camera.y
      return {
        x: pointer.x / camera.zoom + camera.x,
        y: (height - pointer.y) / camera.zoom + camera.y,
      };
    },
    [camera, height]
  );

  // Pan with middle mouse button
  const handleMouseDown = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      // Middle mouse button for pan
      if (e.evt.button === 1) {
        setIsPanning(true);
        lastPanPos.current = { x: e.evt.clientX, y: e.evt.clientY };
        e.evt.preventDefault();
        return;
      }

      // Left click handling based on active tool
      if (e.evt.button === 0) {
        const worldPos = getWorldPos(e);
        const isOnStage = e.target === e.target.getStage();

        // Check if action is within part bounding box (for drawing/editing tools)
        const isInEditArea = isPointInPartBoundingBox(worldPos);

        switch (activeTool) {
          case 'select':
            if (isOnStage) {
              selectTool.onMouseDown({ worldPos, shiftKey: e.evt.shiftKey }, true);
            }
            break;
          case 'drawLine':
            // Restrict drawing to part bounding box in isolation mode
            if (!isInEditArea) {
              const stage = e.target.getStage();
              const pos = stage?.getPointerPosition();
              if (pos) {
                setDimmedWarning({ show: true, x: pos.x, y: pos.y });
                setTimeout(() => setDimmedWarning({ show: false, x: 0, y: 0 }), 2000);
              }
              return; // Block drawing outside edit area
            }
            drawLineTool.handleMouseDown(e);
            break;
          case 'drawCircle':
            // Restrict drawing to part bounding box in isolation mode
            if (!isInEditArea) {
              const stage = e.target.getStage();
              const pos = stage?.getPointerPosition();
              if (pos) {
                setDimmedWarning({ show: true, x: pos.x, y: pos.y });
                setTimeout(() => setDimmedWarning({ show: false, x: 0, y: 0 }), 2000);
              }
              return; // Block drawing outside edit area
            }
            drawCircleTool.handleMouseDown(e);
            break;
          case 'drawArc':
            // Restrict drawing to part bounding box in isolation mode
            if (!isInEditArea) {
              const stage = e.target.getStage();
              const pos = stage?.getPointerPosition();
              if (pos) {
                setDimmedWarning({ show: true, x: pos.x, y: pos.y });
                setTimeout(() => setDimmedWarning({ show: false, x: 0, y: 0 }), 2000);
              }
              return; // Block drawing outside edit area
            }
            drawArcTool.handleMouseDown(e);
            break;
          case 'extend':
            extendTool.handleMouseDown(e);
            break;
          case 'trim':
            trimTool.handleMouseDown(e);
            break;
          case 'copy':
            copyTool.handleMouseDown(e);
            break;
          case 'join':
            joinTool.handleMouseDown(e);
            break;
          case 'move':
            moveTool.handleMouseDown(e);
            break;
        }
      }
    },
    [activeTool, getWorldPos, selectTool, drawLineTool, joinTool, moveTool, isPointInPartBoundingBox]
  );

  const handleMouseMove = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      // Handle panning
      if (isPanning && lastPanPos.current) {
        const dx = e.evt.clientX - lastPanPos.current.x;
        const dy = e.evt.clientY - lastPanPos.current.y;

        // With Y-axis flip, pan direction for Y is reversed
        setCamera({
          x: camera.x - dx / camera.zoom,
          y: camera.y + dy / camera.zoom, // Changed from - to + for Y-axis flip
        });

        lastPanPos.current = { x: e.evt.clientX, y: e.evt.clientY };
        return;
      }

      // Handle tool-specific mouse move
      const worldPos = getWorldPos(e);

      switch (activeTool) {
        case 'select':
          selectTool.onMouseMove({ worldPos, shiftKey: e.evt.shiftKey });
          break;
        case 'drawLine':
          drawLineTool.handleMouseMove(e);
          break;
        case 'drawCircle':
          drawCircleTool.handleMouseMove(e);
          break;
        case 'drawArc':
          drawArcTool.handleMouseMove(e);
          break;
        case 'extend':
          extendTool.handleMouseMove(e);
          break;
        case 'trim':
          trimTool.handleMouseMove(e);
          break;
        case 'copy':
          copyTool.handleMouseMove(e);
          break;
        case 'join':
          joinTool.handleMouseMove(e);
          break;
        case 'move':
          moveTool.handleMouseMove(e);
          break;
      }
    },
    [isPanning, camera, setCamera, activeTool, getWorldPos, selectTool, drawLineTool, drawCircleTool, drawArcTool, extendTool, trimTool, copyTool, joinTool, moveTool]
  );

  const handleMouseUp = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      // End panning
      if (isPanning) {
        setIsPanning(false);
        lastPanPos.current = null;
        return;
      }

      // Handle tool-specific mouse up
      const worldPos = getWorldPos(e);

      switch (activeTool) {
        case 'select':
          selectTool.onMouseUp({ worldPos, shiftKey: e.evt.shiftKey });
          break;
        case 'drawLine':
          drawLineTool.handleMouseUp(e);
          break;
        case 'move':
          moveTool.handleMouseUp(e);
          break;
      }
    },
    [isPanning, activeTool, getWorldPos, selectTool, drawLineTool, moveTool]
  );

  // Handle click on entity
  const handleEntityClick = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>, entityId: string, isDimmed: boolean) => {
      const worldPos = getWorldPos(e);

      // Show warning when clicking dimmed entity in part isolation mode
      if (isDimmed && partIsolation) {
        const stage = e.target.getStage();
        const pos = stage?.getPointerPosition();
        if (pos) {
          setDimmedWarning({ show: true, x: pos.x, y: pos.y });
          // Auto-hide warning after 2 seconds
          setTimeout(() => setDimmedWarning({ show: false, x: 0, y: 0 }), 2000);
        }
        // Still allow selection but with warning
      }

      if (activeTool === 'select') {
        selectTool.onClick({ worldPos, shiftKey: e.evt.shiftKey }, entityId);
        e.cancelBubble = true; // Prevent stage click
      }
    },
    [activeTool, getWorldPos, selectTool, partIsolation]
  );

  // Handle mouse down on entity - for drag to move (SolidWorks-style)
  const handleEntityMouseDown = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>, entityId: string, isDimmed: boolean) => {
      // Don't allow dragging dimmed entities in part isolation mode
      if (isDimmed && partIsolation) {
        return;
      }

      if (activeTool === 'select') {
        const worldPos = getWorldPos(e);
        selectTool.onEntityMouseDown({ worldPos, shiftKey: e.evt.shiftKey }, entityId);
        e.cancelBubble = true; // Prevent stage mouse down
      }
    },
    [activeTool, getWorldPos, selectTool, partIsolation]
  );

  // Handle double-click on entity - open dimension input for editing
  const handleEntityDoubleClick = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>, entityId: string, isDimmed: boolean) => {
      // Don't allow editing dimmed entities in part isolation mode
      if (isDimmed && partIsolation) {
        return;
      }

      // Get screen position for dimension input overlay
      const stage = e.target.getStage();
      const pos = stage?.getPointerPosition();
      if (!pos) return;

      // Activate dimension input for this entity
      const { activateDimensionInputForEntity } = useEditorStore.getState();
      activateDimensionInputForEntity(entityId, { x: pos.x, y: pos.y });

      e.cancelBubble = true; // Prevent stage events
    },
    [partIsolation]
  );

  // Handle click on stage (empty space)
  const handleStageClick = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      // Only handle if clicking directly on stage
      if (e.target !== e.target.getStage()) return;

      if (activeTool === 'select') {
        const worldPos = getWorldPos(e);
        selectTool.onClick({ worldPos, shiftKey: e.evt.shiftKey }, null);
      }
    },
    [activeTool, getWorldPos, selectTool]
  );

  // Handle keyboard events
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if typing in an input field
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }

      // Get store actions for tool switching
      const { setActiveTool } = useEditorStore.getState();

      // Pan with arrow keys
      // Note: Y direction is reversed due to Y-axis flip
      const panAmount = 50 / camera.zoom;

      switch (e.key) {
        case 'ArrowUp':
          setCamera({ y: camera.y + panAmount }); // Changed: + for up in CAD coordinates
          break;
        case 'ArrowDown':
          setCamera({ y: camera.y - panAmount }); // Changed: - for down in CAD coordinates
          break;
        case 'ArrowLeft':
          setCamera({ x: camera.x - panAmount });
          break;
        case 'ArrowRight':
          setCamera({ x: camera.x + panAmount });
          break;

        // Tool shortcuts
        case 'v':
        case 'V':
          setActiveTool('select');
          break;
        case 'l':
        case 'L':
          setActiveTool('drawLine');
          break;
        case 'c':
        case 'C':
          if (!e.ctrlKey && !e.metaKey) {
            setActiveTool('drawCircle');
          }
          break;
        case 'a':
        case 'A':
          if (!e.ctrlKey && !e.metaKey) {
            setActiveTool('drawArc');
          }
          break;
        case 'e':
        case 'E':
          setActiveTool('extend');
          break;
        case 't':
        case 'T':
          setActiveTool('trim');
          break;
        case 'm':
        case 'M':
          setActiveTool('move');
          break;
        case 'j':
        case 'J':
          setActiveTool('join');
          break;

        case 'Escape':
          // Handle escape for active tools
          if (activeTool === 'select') {
            selectTool.onKeyDown(e);
          } else if (activeTool === 'drawLine') {
            drawLineTool.handleKeyDown(e);
          } else if (activeTool === 'drawCircle') {
            drawCircleTool.handleKeyDown(e);
          } else if (activeTool === 'drawArc') {
            drawArcTool.handleKeyDown(e);
          } else if (activeTool === 'extend') {
            extendTool.handleKeyDown(e);
          } else if (activeTool === 'copy') {
            copyTool.handleKeyDown(e);
          } else if (activeTool === 'join') {
            joinTool.handleKeyDown(e);
          } else if (activeTool === 'move') {
            moveTool.handleKeyDown(e);
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [camera, setCamera, activeTool, selectTool, drawLineTool, drawCircleTool, drawArcTool, extendTool, copyTool, joinTool, moveTool]);

  // Cursor style based on tool
  const getCursor = useCallback(() => {
    if (isPanning) return 'grabbing';
    switch (activeTool) {
      case 'select':
        return selectTool.isMovingEntities ? 'grabbing' : 'default';
      case 'move':
        return moveTool.isMoving ? 'grabbing' : 'move';
      case 'drawLine':
      case 'drawCircle':
      case 'drawArc':
        return 'crosshair';
      case 'extend':
      case 'trim':
      case 'copy':
      case 'join':
        return 'pointer';
      case 'delete':
        return 'not-allowed';
      default:
        return 'default';
    }
  }, [activeTool, isPanning, moveTool.isMoving]);

  // Dimension input handlers
  const handleDimensionConfirm = useCallback(
    (values: { length?: number; angle?: number; radius?: number }) => {
      const { dimensionInput, updateEntity, deactivateDimensionInput, runErrorDetection } = useEditorStore.getState();

      // Check if we're editing an existing entity (double-click edit mode)
      if (dimensionInput.editingEntityId) {
        const entityId = dimensionInput.editingEntityId;
        const entity = useEditorStore.getState().entities.get(entityId);

        if (entity) {
          if (entity.type === 'LINE' && values.length !== undefined && values.length > 0) {
            // Calculate new end point based on new length but same direction
            const dx = entity.end.x - entity.start.x;
            const dy = entity.end.y - entity.start.y;
            const currentLength = Math.sqrt(dx * dx + dy * dy);
            if (currentLength > 0) {
              const scale = values.length / currentLength;
              updateEntity(entityId, {
                end: {
                  x: entity.start.x + dx * scale,
                  y: entity.start.y + dy * scale,
                },
              });
            }
          } else if ((entity.type === 'CIRCLE' || entity.type === 'ARC') && values.radius !== undefined && values.radius > 0) {
            updateEntity(entityId, { radius: values.radius });
          }
          setTimeout(() => runErrorDetection(), 0);
        }

        deactivateDimensionInput();
        return;
      }

      // Route to appropriate tool based on active tool (for post-draw adjustment)
      if (activeTool === 'drawLine') {
        drawLineTool.handleDimensionConfirm(values);
      } else if (activeTool === 'drawCircle') {
        drawCircleTool.handleDimensionConfirm(values);
      } else if (activeTool === 'drawArc') {
        drawArcTool.handleDimensionConfirm(values);
      }
    },
    [activeTool, drawLineTool, drawCircleTool, drawArcTool]
  );

  const handleDimensionCancel = useCallback(() => {
    const { dimensionInput, deactivateDimensionInput } = useEditorStore.getState();

    // If editing existing entity, just close the dialog
    if (dimensionInput.editingEntityId) {
      deactivateDimensionInput();
      return;
    }

    // Route to tool for post-draw cancel
    if (activeTool === 'drawLine') {
      drawLineTool.handleDimensionCancel();
    } else if (activeTool === 'drawCircle') {
      drawCircleTool.handleDimensionCancel();
    } else if (activeTool === 'drawArc') {
      drawArcTool.handleDimensionCancel();
    }
  }, [activeTool, drawLineTool, drawCircleTool, drawArcTool]);

  return (
    <div style={{ position: 'relative', width, height }}>
      <Stage
        ref={stageRef}
        width={width}
        height={height}
        scaleX={camera.zoom}
        scaleY={-camera.zoom} // Flip Y axis to match CAD coordinate system (Y-up)
        x={-camera.x * camera.zoom}
        y={height + camera.y * camera.zoom} // Adjust Y offset for flipped axis
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          setIsPanning(false);
          lastPanPos.current = null;
        }}
        onClick={handleStageClick}
        style={{ cursor: getCursor(), backgroundColor: '#f5f5f5' }}
      >
      {/* Grid Layer (background) */}
      {settings.showGrid && (
        <Layer listening={false}>
          <GridPattern camera={camera} gridSize={settings.gridSize} width={width} height={height} />
        </Layer>
      )}

      {/* Entities Layer */}
      <Layer>
        {entitiesArray.map((entity) => {
          // Determine if entity should be dimmed (part isolation mode)
          const isDimmed = partIsolation
            ? !isEntityInBoundingBox(entity, partIsolation.boundingBox)
            : false;

          return (
            <EntityRenderer
              key={entity.id}
              entity={entity}
              isSelected={selectedIdsSet.has(entity.id)}
              isDimmed={isDimmed}
              camera={camera}
              onClick={(e) => handleEntityClick(e, entity.id, isDimmed)}
              onDblClick={(e) => handleEntityDoubleClick(e, entity.id, isDimmed)}
              onMouseDown={(e) => handleEntityMouseDown(e, entity.id, isDimmed)}
            />
          );
        })}
      </Layer>

      {/* Error Markers Layer */}
      <Layer listening={false}>
        {errors.length > 0 && <ErrorMarkers errors={errors} camera={camera} />}
      </Layer>

      {/* Drawing Preview Layer */}
      <Layer listening={false}>
        {/* Line drawing preview */}
        {drawingState && drawingState.tool === 'drawLine' && (
          <DrawingPreview drawingState={drawingState} camera={camera} />
        )}

        {/* Circle drawing preview */}
        {drawingState && drawingState.tool === 'drawCircle' && (
          <DrawingPreview drawingState={drawingState} camera={camera} />
        )}

        {/* Arc drawing preview */}
        {drawingState && drawingState.tool === 'drawArc' && (
          <DrawingPreview drawingState={drawingState} camera={camera} />
        )}

        {/* Join preview line */}
        {joinTool.previewLine && (
          <JoinPreview
            start={joinTool.previewLine.start}
            end={joinTool.previewLine.end}
            camera={camera}
          />
        )}
      </Layer>

      {/* Snap Indicator Layer */}
      <Layer listening={false}>
        {currentSnap && <SnapIndicator snap={currentSnap} camera={camera} />}
      </Layer>

      {/* Selection Box Overlay */}
      <Layer listening={false}>
        {selectionBox && <SelectionBox box={selectionBox} camera={camera} />}
      </Layer>

      {/* Part Isolation Bounding Box Indicator - HIDDEN for cleaner UI
      {partIsolation && (
        <Layer listening={false}>
          <Rect
            x={partIsolation.boundingBox.minX}
            y={partIsolation.boundingBox.minY}
            width={partIsolation.boundingBox.maxX - partIsolation.boundingBox.minX}
            height={partIsolation.boundingBox.maxY - partIsolation.boundingBox.minY}
            stroke="#0066FF"
            strokeWidth={2 / camera.zoom}
            dash={[10 / camera.zoom, 5 / camera.zoom]}
            fill="rgba(0, 102, 255, 0.05)"
          />
        </Layer>
      )}
      */}

      {/* Dimmed Entity Warning Tooltip */}
      {dimmedWarning.show && (
        <Layer listening={false}>
          <Group x={dimmedWarning.x / camera.zoom + camera.x} y={(height - dimmedWarning.y) / camera.zoom + camera.y}>
            <Rect
              x={5}
              y={-29}
              width={180 / camera.zoom}
              height={24 / camera.zoom}
              fill="rgba(255, 152, 0, 0.9)"
              cornerRadius={4 / camera.zoom}
            />
            <Text
              x={10}
              y={-24}
              text="Entity outside edit area"
              fontSize={12 / camera.zoom}
              fill="#FFFFFF"
              fontStyle="bold"
            />
          </Group>
        </Layer>
      )}
    </Stage>

      {/* Dimension Input Overlay - HTML element positioned over canvas */}
      <DimensionInputOverlay
        onConfirm={handleDimensionConfirm}
        onCancel={handleDimensionCancel}
      />
    </div>
  );
}

/**
 * Grid pattern component
 */
function GridPattern({
  camera,
  gridSize,
  width,
  height,
}: {
  camera: { x: number; y: number; zoom: number };
  gridSize: number;
  width: number;
  height: number;
}) {
  const lines: React.ReactElement[] = [];
  const zoom = camera.zoom;

  // Skip if grid would be too dense
  if (gridSize * zoom < 10) return null;

  // Calculate visible area in world coordinates
  const visibleWidth = width / zoom;
  const visibleHeight = height / zoom;
  const startX = Math.floor(camera.x / gridSize) * gridSize;
  const startY = Math.floor(camera.y / gridSize) * gridSize;
  const endX = startX + visibleWidth + gridSize;
  const endY = startY + visibleHeight + gridSize;

  // Vertical lines
  for (let x = startX; x < endX; x += gridSize) {
    lines.push(
      <Line
        key={`v-${x}`}
        points={[x, startY, x, endY]}
        stroke="#e0e0e0"
        strokeWidth={1 / zoom}
        listening={false}
      />
    );
  }

  // Horizontal lines
  for (let y = startY; y < endY; y += gridSize) {
    lines.push(
      <Line
        key={`h-${y}`}
        points={[startX, y, endX, y]}
        stroke="#e0e0e0"
        strokeWidth={1 / zoom}
        listening={false}
      />
    );
  }

  return <Group>{lines}</Group>;
}

export default EditorCanvas;
