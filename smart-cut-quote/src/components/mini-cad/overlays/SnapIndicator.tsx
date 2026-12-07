/**
 * Snap Indicator Overlay Component
 * Renders canonical AutoSnap geometric markers for current snap point
 */

import { Group, Circle, Line, RegularPolygon, Rect } from 'react-konva';
import type { SnapResult, Camera, SnapType } from '../../../lib/dxf-editor/types';

interface SnapIndicatorProps {
  snap: SnapResult | null;
  camera: Camera;
}

// Snap type colors and canonical AutoSnap marker shapes
const SNAP_STYLES: Record<
  SnapType,
  {
    color: string;
    shape:
      | 'circle'
      | 'square'
      | 'triangle'
      | 'diamond'
      | 'cross'
      | 'perpendicular'
      | 'tangent'
      | 'hourglass';
  }
> = {
  endpoint: { color: '#00FF00', shape: 'square' },
  midpoint: { color: '#00FFFF', shape: 'triangle' },
  center: { color: '#FF00FF', shape: 'circle' },
  intersection: { color: '#FFFF00', shape: 'cross' },
  quadrant: { color: '#00FF88', shape: 'diamond' },
  perpendicular: { color: '#66CCFF', shape: 'perpendicular' },
  tangent: { color: '#FFCC00', shape: 'tangent' },
  nearest: { color: '#FF8800', shape: 'hourglass' },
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

    case 'quadrant':
      return (
        <Line
          points={[x, y + size, x + size, y, x, y - size, x - size, y]}
          closed
          fill={`${color}40`}
          stroke={color}
          strokeWidth={strokeWidth}
          listening={false}
        />
      );

    case 'perpendicular':
      return (
        <Group>
          <Line
            points={[
              x - size * 0.65,
              y + size * 0.85,
              x - size * 0.65,
              y - size * 0.65,
              x + size * 0.85,
              y - size * 0.65,
            ]}
            stroke={color}
            strokeWidth={strokeWidth}
            listening={false}
          />
          <Line
            points={[
              x - size * 0.65,
              y - size * 0.05,
              x - size * 0.05,
              y - size * 0.05,
              x - size * 0.05,
              y - size * 0.65,
            ]}
            stroke={color}
            strokeWidth={strokeWidth * 0.8}
            listening={false}
          />
        </Group>
      );

    case 'tangent':
      return (
        <Group>
          <Circle
            x={x}
            y={y}
            radius={size * 0.68}
            fill={`${color}40`}
            stroke={color}
            strokeWidth={strokeWidth}
            listening={false}
          />
          <Line
            points={[x - size, y + size * 0.82, x + size, y + size * 0.82]}
            stroke={color}
            strokeWidth={strokeWidth}
            listening={false}
          />
        </Group>
      );

    case 'nearest':
      return (
        <Line
          points={[
            x - size * 0.75,
            y + size * 0.75,
            x + size * 0.75,
            y + size * 0.75,
            x - size * 0.75,
            y - size * 0.75,
            x + size * 0.75,
            y - size * 0.75,
          ]}
          closed
          fill={`${color}40`}
          stroke={color}
          strokeWidth={strokeWidth}
          listening={false}
        />
      );

    case 'grid':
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
