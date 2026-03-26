/**
 * Drawing Preview Overlay Component
 * Renders preview of entity being drawn
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 12.3
 */

import { Group, Line, Circle } from 'react-konva';
import type { DrawingState, Camera, Point2D } from '../../../lib/dxf-editor/types';
import { distance } from '../../../lib/dxf-editor/geometry/geometryUtils';

interface DrawingPreviewProps {
  drawingState: DrawingState | null;
  camera: Camera;
}

export function DrawingPreview({ drawingState, camera }: DrawingPreviewProps) {
  if (!drawingState) return null;

  const strokeWidth = 1.5 / camera.zoom;
  const dashPattern = [6 / camera.zoom, 3 / camera.zoom];

  switch (drawingState.tool) {
    case 'drawLine':
      return (
        <LinePreview
          start={drawingState.startPoint}
          end={drawingState.currentPoint}
          strokeWidth={strokeWidth}
          dashPattern={dashPattern}
          camera={camera}
        />
      );

    case 'drawCircle':
      return (
        <CirclePreview
          center={drawingState.startPoint}
          currentPoint={drawingState.currentPoint}
          strokeWidth={strokeWidth}
          dashPattern={dashPattern}
          camera={camera}
        />
      );

    case 'drawArc':
      return (
        <ArcPreview
          drawingState={drawingState}
          strokeWidth={strokeWidth}
          dashPattern={dashPattern}
          camera={camera}
        />
      );

    default:
      return null;
  }
}

interface LinePreviewProps {
  start: { x: number; y: number };
  end: { x: number; y: number };
  strokeWidth: number;
  dashPattern: number[];
  camera: Camera;
}

function LinePreview({ start, end, strokeWidth, dashPattern, camera }: LinePreviewProps) {
  // Fixed size in screen pixels (3-4 pixels = ~1mm at normal screen DPI)
  const dotSize = 3 / camera.zoom;

  return (
    <Group>
      {/* Preview line */}
      <Line
        points={[start.x, start.y, end.x, end.y]}
        stroke="#00FF00"
        strokeWidth={strokeWidth}
        dash={dashPattern}
        listening={false}
      />

      {/* Start point indicator */}
      <Circle
        x={start.x}
        y={start.y}
        radius={dotSize}
        fill="#00FF00"
        listening={false}
      />

      {/* End point indicator */}
      <Circle
        x={end.x}
        y={end.y}
        radius={dotSize * 0.7}
        stroke="#00FF00"
        strokeWidth={strokeWidth * 0.5}
        listening={false}
      />
    </Group>
  );
}

interface CirclePreviewProps {
  center: Point2D;
  currentPoint: Point2D;
  strokeWidth: number;
  dashPattern: number[];
  camera: Camera;
}

function CirclePreview({ center, currentPoint, strokeWidth, dashPattern, camera }: CirclePreviewProps) {
  const radius = distance(center, currentPoint);
  // Fixed size in screen pixels (3-4 pixels = ~1mm at normal screen DPI)
  const dotSize = 3 / camera.zoom;

  return (
    <Group>
      {/* Preview circle */}
      <Circle
        x={center.x}
        y={center.y}
        radius={radius}
        stroke="#00FF00"
        strokeWidth={strokeWidth}
        dash={dashPattern}
        listening={false}
      />

      {/* Center point indicator */}
      <Circle
        x={center.x}
        y={center.y}
        radius={dotSize}
        fill="#00FF00"
        listening={false}
      />

      {/* Radius line */}
      <Line
        points={[center.x, center.y, currentPoint.x, currentPoint.y]}
        stroke="#00FF00"
        strokeWidth={strokeWidth * 0.5}
        dash={dashPattern}
        listening={false}
      />

      {/* Current point indicator */}
      <Circle
        x={currentPoint.x}
        y={currentPoint.y}
        radius={dotSize * 0.7}
        stroke="#00FF00"
        strokeWidth={strokeWidth * 0.5}
        listening={false}
      />
    </Group>
  );
}

interface ArcPreviewProps {
  drawingState: DrawingState;
  strokeWidth: number;
  dashPattern: number[];
  camera: Camera;
}

function ArcPreview({ drawingState, strokeWidth, dashPattern, camera }: ArcPreviewProps) {
  // Fixed size in screen pixels (3-4 pixels = ~1mm at normal screen DPI)
  const dotSize = 3 / camera.zoom;
  const previewPoints = drawingState.previewPoints || [];

  return (
    <Group>
      {/* Show placed points */}
      {previewPoints.map((pt, i) => (
        <Circle
          key={i}
          x={pt.x}
          y={pt.y}
          radius={dotSize}
          fill="#00FF00"
          listening={false}
        />
      ))}

      {/* Current point indicator */}
      <Circle
        x={drawingState.currentPoint.x}
        y={drawingState.currentPoint.y}
        radius={dotSize * 0.7}
        fill="#FFFF00"
        listening={false}
      />

      {/* Draw guide lines between points */}
      {previewPoints.length >= 1 && (
        <Line
          points={[
            previewPoints[0].x,
            previewPoints[0].y,
            drawingState.currentPoint.x,
            drawingState.currentPoint.y,
          ]}
          stroke="#00FF00"
          strokeWidth={strokeWidth}
          dash={dashPattern}
          listening={false}
        />
      )}

      {previewPoints.length >= 2 && (
        <Line
          points={[
            previewPoints[1].x,
            previewPoints[1].y,
            drawingState.currentPoint.x,
            drawingState.currentPoint.y,
          ]}
          stroke="#00FF00"
          strokeWidth={strokeWidth}
          dash={dashPattern}
          listening={false}
        />
      )}
    </Group>
  );
}

interface JoinPreviewProps {
  start: { x: number; y: number };
  end: { x: number; y: number };
  camera: Camera;
}

export function JoinPreview({ start, end, camera }: JoinPreviewProps) {
  const strokeWidth = 1.5 / camera.zoom;
  const dashPattern = [4 / camera.zoom, 4 / camera.zoom];
  // Fixed size in screen pixels (3-4 pixels = ~1mm at normal screen DPI)
  const dotSize = 3 / camera.zoom;

  return (
    <Group>
      {/* Preview line */}
      <Line
        points={[start.x, start.y, end.x, end.y]}
        stroke="#FFCC00"
        strokeWidth={strokeWidth}
        dash={dashPattern}
        listening={false}
      />

      {/* Start endpoint indicator */}
      <Circle
        x={start.x}
        y={start.y}
        radius={dotSize}
        fill="#FFCC00"
        stroke="#FF8800"
        strokeWidth={strokeWidth * 0.5}
        listening={false}
      />

      {/* End point indicator */}
      <Circle
        x={end.x}
        y={end.y}
        radius={dotSize * 0.7}
        stroke="#FFCC00"
        strokeWidth={strokeWidth}
        listening={false}
      />
    </Group>
  );
}

export default DrawingPreview;
