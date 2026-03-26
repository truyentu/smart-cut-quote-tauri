/**
 * Error Markers Overlay Component
 * Renders visual indicators for geometry errors on the canvas
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 12
 */

import { Group, Circle, Line, RegularPolygon } from 'react-konva';
import type { GeometryError, Camera, ErrorType } from '../../../lib/dxf-editor/types';

interface ErrorMarkersProps {
  errors: GeometryError[];
  camera: Camera;
}

// Error type colors
const ERROR_COLORS: Record<ErrorType, string> = {
  gap: '#FF4444',
  dangling: '#FFCC00',
  overlap: '#FF8800',
  duplicate: '#FF00FF',
  'self-intersect': '#FF0000',
};

export function ErrorMarkers({ errors, camera }: ErrorMarkersProps) {
  const markerSize = 8 / camera.zoom;
  const strokeWidth = 2 / camera.zoom;

  return (
    <Group>
      {errors.map((error) => (
        <ErrorMarker
          key={error.id}
          error={error}
          markerSize={markerSize}
          strokeWidth={strokeWidth}
        />
      ))}
    </Group>
  );
}

interface ErrorMarkerProps {
  error: GeometryError;
  markerSize: number;
  strokeWidth: number;
}

function ErrorMarker({ error, markerSize, strokeWidth }: ErrorMarkerProps) {
  const color = ERROR_COLORS[error.type] || '#FF0000';
  const { x, y } = error.location;

  switch (error.type) {
    case 'gap':
      // Gap: X mark
      return (
        <Group>
          <Line
            points={[
              x - markerSize,
              y - markerSize,
              x + markerSize,
              y + markerSize,
            ]}
            stroke={color}
            strokeWidth={strokeWidth}
            listening={false}
          />
          <Line
            points={[
              x + markerSize,
              y - markerSize,
              x - markerSize,
              y + markerSize,
            ]}
            stroke={color}
            strokeWidth={strokeWidth}
            listening={false}
          />
          {/* Circle around the X */}
          <Circle
            x={x}
            y={y}
            radius={markerSize * 1.5}
            stroke={color}
            strokeWidth={strokeWidth * 0.5}
            listening={false}
          />
        </Group>
      );

    case 'dangling':
      // Dangling: Warning triangle
      return (
        <RegularPolygon
          x={x}
          y={y}
          sides={3}
          radius={markerSize * 1.5}
          fill={`${color}40`}
          stroke={color}
          strokeWidth={strokeWidth}
          listening={false}
        />
      );

    case 'overlap':
      // Overlap: Double circle
      return (
        <Group>
          <Circle
            x={x}
            y={y}
            radius={markerSize}
            stroke={color}
            strokeWidth={strokeWidth}
            listening={false}
          />
          <Circle
            x={x}
            y={y}
            radius={markerSize * 0.5}
            fill={color}
            listening={false}
          />
        </Group>
      );

    case 'duplicate':
      // Duplicate: Square
      return (
        <Group>
          <Line
            points={[
              x - markerSize,
              y - markerSize,
              x + markerSize,
              y - markerSize,
              x + markerSize,
              y + markerSize,
              x - markerSize,
              y + markerSize,
              x - markerSize,
              y - markerSize,
            ]}
            stroke={color}
            strokeWidth={strokeWidth}
            listening={false}
          />
          <Line
            points={[
              x - markerSize * 0.5,
              y - markerSize * 0.5,
              x + markerSize * 0.5,
              y + markerSize * 0.5,
            ]}
            stroke={color}
            strokeWidth={strokeWidth}
            listening={false}
          />
        </Group>
      );

    case 'self-intersect':
      // Self-intersect: Diamond
      return (
        <RegularPolygon
          x={x}
          y={y}
          sides={4}
          radius={markerSize * 1.2}
          rotation={45}
          fill={`${color}40`}
          stroke={color}
          strokeWidth={strokeWidth}
          listening={false}
        />
      );

    default:
      // Default: Circle
      return (
        <Circle
          x={x}
          y={y}
          radius={markerSize}
          fill={`${color}40`}
          stroke={color}
          strokeWidth={strokeWidth}
          listening={false}
        />
      );
  }
}

/**
 * Get error marker color by type
 */
export function getErrorColor(type: ErrorType): string {
  return ERROR_COLORS[type] || '#FF0000';
}

export default ErrorMarkers;
