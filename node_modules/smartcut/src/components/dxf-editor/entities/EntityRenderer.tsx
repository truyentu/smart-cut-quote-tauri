/**
 * Entity Renderer Component
 * Renders CAD entities (LINE, CIRCLE, ARC, POLYLINE) using Konva shapes
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 10.2
 */

import React from 'react';
import { Line, Circle } from 'react-konva';
import type Konva from 'konva';
import type { CADEntity, Camera } from '../../../lib/dxf-editor/types';

export interface EntityRendererProps {
  entity: CADEntity;
  isSelected: boolean;
  /** Whether this entity is dimmed (belongs to other parts in part isolation mode) */
  isDimmed?: boolean;
  camera: Camera;
  onClick?: (e: Konva.KonvaEventObject<MouseEvent>) => void;
  onDblClick?: (e: Konva.KonvaEventObject<MouseEvent>) => void;
  onMouseDown?: (e: Konva.KonvaEventObject<MouseEvent>) => void;
}

// Default dark gray color for entities (better visibility on light canvas background #f5f5f5)
const DEFAULT_ENTITY_COLOR = '#333333';
// Dimmed color for entities in other parts (part isolation mode)
const DIMMED_ENTITY_COLOR = '#cccccc';
const DIMMED_OPACITY = 0.4;

export const EntityRenderer = React.memo(function EntityRenderer({
  entity,
  isSelected,
  isDimmed = false,
  camera,
  onClick,
  onDblClick,
  onMouseDown,
}: EntityRendererProps) {
  // Use dark gray for better visibility on light canvas background
  // Override white/light colors that would be invisible
  const getVisibleColor = (color: string | undefined): string => {
    if (!color) return DEFAULT_ENTITY_COLOR;
    // Convert to lowercase for comparison
    const lowerColor = color.toLowerCase();
    // If color is white or very light, use dark gray instead
    if (lowerColor === '#ffffff' || lowerColor === '#fff' || lowerColor === 'white') {
      return DEFAULT_ENTITY_COLOR;
    }
    return color;
  };

  // Determine stroke color based on selection and dimmed state
  const getStrokeColor = (): string => {
    if (isSelected) return '#0066FF';
    if (isDimmed) return DIMMED_ENTITY_COLOR;
    return getVisibleColor(entity.color);
  };

  const strokeColor = getStrokeColor();
  const strokeWidth = (isSelected ? 2 : 1) / camera.zoom;
  const hitStrokeWidth = 10 / camera.zoom;
  const opacity = isDimmed ? DIMMED_OPACITY : 1;

  if (!entity.visible) return null;

  switch (entity.type) {
    case 'LINE':
      return (
        <Line
          id={entity.id}
          points={[entity.start.x, entity.start.y, entity.end.x, entity.end.y]}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          hitStrokeWidth={hitStrokeWidth}
          opacity={opacity}
          perfectDrawEnabled={false}
          onClick={onClick}
          onDblClick={onDblClick}
          onMouseDown={onMouseDown}
        />
      );

    case 'CIRCLE':
      return (
        <Circle
          id={entity.id}
          x={entity.center.x}
          y={entity.center.y}
          radius={entity.radius}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          hitStrokeWidth={hitStrokeWidth}
          opacity={opacity}
          perfectDrawEnabled={false}
          onClick={onClick}
          onDblClick={onDblClick}
          onMouseDown={onMouseDown}
        />
      );

    case 'ARC': {
      // Convert arc to path points
      const points = getArcPoints(entity.center, entity.radius, entity.startAngle, entity.endAngle);
      return (
        <Line
          id={entity.id}
          points={points}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          hitStrokeWidth={hitStrokeWidth}
          opacity={opacity}
          perfectDrawEnabled={false}
          tension={0}
          onClick={onClick}
          onDblClick={onDblClick}
          onMouseDown={onMouseDown}
        />
      );
    }

    case 'POLYLINE': {
      const polyPoints = entity.vertices.flatMap((v) => [v.x, v.y]);
      return (
        <Line
          id={entity.id}
          points={polyPoints}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          hitStrokeWidth={hitStrokeWidth}
          opacity={opacity}
          closed={entity.closed}
          perfectDrawEnabled={false}
          onClick={onClick}
          onDblClick={onDblClick}
          onMouseDown={onMouseDown}
        />
      );
    }

    default:
      return null;
  }
});

/**
 * Convert arc to polyline points for rendering
 */
function getArcPoints(
  center: { x: number; y: number },
  radius: number,
  startAngle: number,
  endAngle: number,
  segments: number = 32
): number[] {
  const points: number[] = [];

  let sweep = endAngle - startAngle;
  if (sweep < 0) sweep += Math.PI * 2;

  const step = sweep / segments;

  for (let i = 0; i <= segments; i++) {
    const angle = startAngle + i * step;
    points.push(center.x + radius * Math.cos(angle), center.y + radius * Math.sin(angle));
  }

  return points;
}

export default EntityRenderer;
