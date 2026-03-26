/**
 * Snap Indicator Overlay Component
 * Renders visual indicator for current snap point
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 12.2
 */

import { Group, Circle, Line, RegularPolygon, Rect } from 'react-konva';
import type { SnapResult, Camera, SnapType } from '../../../lib/dxf-editor/types';

interface SnapIndicatorProps {
  snap: SnapResult | null;
  camera: Camera;
}

// Snap type colors and shapes
const SNAP_STYLES: Record<
  SnapType,
  { color: string; shape: 'circle' | 'square' | 'triangle' | 'diamond' | 'cross' }
> = {
  endpoint: { color: '#00FF00', shape: 'square' },
  midpoint: { color: '#00FFFF', shape: 'triangle' },
  center: { color: '#FF00FF', shape: 'circle' },
  intersection: { color: '#FFFF00', shape: 'cross' },
  nearest: { color: '#FF8800', shape: 'circle' },
  grid: { color: '#888888', shape: 'diamond' },
};

export function SnapIndicator({ snap, camera }: SnapIndicatorProps) {
  if (!snap) return null;

  const size = 8 / camera.zoom;
  const strokeWidth = 2 / camera.zoom;
  const style = SNAP_STYLES[snap.type] || SNAP_STYLES.endpoint;

  const { x, y } = snap.point;

  return (
    <Group>
      {/* Outer ring */}
      <Circle
        x={x}
        y={y}
        radius={size * 1.5}
        stroke={style.color}
        strokeWidth={strokeWidth * 0.5}
        dash={[4 / camera.zoom, 4 / camera.zoom]}
        listening={false}
      />

      {/* Inner shape based on snap type */}
      {renderSnapShape(snap.type, x, y, size, strokeWidth, style.color)}
    </Group>
  );
}

function renderSnapShape(
  type: SnapType,
  x: number,
  y: number,
  size: number,
  strokeWidth: number,
  color: string
) {
  switch (type) {
    case 'endpoint':
      // Square
      return (
        <Rect
          x={x - size / 2}
          y={y - size / 2}
          width={size}
          height={size}
          fill={`${color}40`}
          stroke={color}
          strokeWidth={strokeWidth}
          listening={false}
        />
      );

    case 'midpoint':
      // Triangle (pointing down)
      return (
        <RegularPolygon
          x={x}
          y={y}
          sides={3}
          radius={size}
          rotation={180}
          fill={`${color}40`}
          stroke={color}
          strokeWidth={strokeWidth}
          listening={false}
        />
      );

    case 'center':
      // Circle with cross
      return (
        <Group>
          <Circle
            x={x}
            y={y}
            radius={size * 0.8}
            fill={`${color}40`}
            stroke={color}
            strokeWidth={strokeWidth}
            listening={false}
          />
          <Line
            points={[x - size, y, x + size, y]}
            stroke={color}
            strokeWidth={strokeWidth * 0.5}
            listening={false}
          />
          <Line
            points={[x, y - size, x, y + size]}
            stroke={color}
            strokeWidth={strokeWidth * 0.5}
            listening={false}
          />
        </Group>
      );

    case 'intersection':
      // Cross/X mark
      return (
        <Group>
          <Line
            points={[x - size, y - size, x + size, y + size]}
            stroke={color}
            strokeWidth={strokeWidth}
            listening={false}
          />
          <Line
            points={[x + size, y - size, x - size, y + size]}
            stroke={color}
            strokeWidth={strokeWidth}
            listening={false}
          />
        </Group>
      );

    case 'grid':
      // Diamond
      return (
        <RegularPolygon
          x={x}
          y={y}
          sides={4}
          radius={size}
          rotation={45}
          fill={`${color}40`}
          stroke={color}
          strokeWidth={strokeWidth}
          listening={false}
        />
      );

    default:
      return (
        <Circle
          x={x}
          y={y}
          radius={size}
          fill={`${color}40`}
          stroke={color}
          strokeWidth={strokeWidth}
          listening={false}
        />
      );
  }
}

export default SnapIndicator;
