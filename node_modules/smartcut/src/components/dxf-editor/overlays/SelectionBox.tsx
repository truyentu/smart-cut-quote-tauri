/**
 * Selection Box Overlay Component
 * Renders the selection rectangle during box selection
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 10.6
 *
 * - Window selection (left-to-right): Blue, selects entities fully inside
 * - Crossing selection (right-to-left): Green dashed, selects entities touching
 */

import { Rect } from 'react-konva';
import type { Point2D, Camera } from '../../../lib/dxf-editor/types';

interface SelectionBoxProps {
  box: { start: Point2D; end: Point2D };
  camera: Camera;
}

export function SelectionBox({ box, camera }: SelectionBoxProps) {
  const x = Math.min(box.start.x, box.end.x);
  const y = Math.min(box.start.y, box.end.y);
  const width = Math.abs(box.end.x - box.start.x);
  const height = Math.abs(box.end.y - box.start.y);

  // Window selection (left-to-right) = blue
  // Crossing selection (right-to-left) = green
  const isWindow = box.end.x > box.start.x;
  const color = isWindow ? '#0066FF' : '#00FF00';

  return (
    <Rect
      x={x}
      y={y}
      width={width}
      height={height}
      stroke={color}
      strokeWidth={1 / camera.zoom}
      fill={`${color}20`}
      dash={isWindow ? undefined : [5 / camera.zoom, 5 / camera.zoom]}
      listening={false}
    />
  );
}

export default SelectionBox;
