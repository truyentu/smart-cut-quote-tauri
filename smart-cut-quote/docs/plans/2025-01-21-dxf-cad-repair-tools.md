# DXF Editor CAD Repair Tools Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add basic 2D CAD capabilities to DXF Editor for repairing customer DXF files with unclosed contours, missing arcs/circles, etc.

**Architecture:** Extend existing tool hook pattern (useDrawLineTool) to add 5 new tools: Draw Circle, Draw Arc, Extend, Trim, Copy. Each tool follows the same pattern: custom hook with mouse/keyboard handlers, preview overlay, command for undo/redo.

**Tech Stack:** React + TypeScript, Konva.js for canvas, Zustand for state, Command pattern for undo/redo

---

## Task 1: Draw Circle Tool (P0)

**Files:**
- Modify: `src/lib/dxf-editor/types.ts:113` - Add 'drawCircle' to ToolType
- Create: `src/components/dxf-editor/tools/useDrawCircleTool.ts`
- Modify: `src/components/dxf-editor/tools/index.ts` - Export new hook
- Modify: `src/components/dxf-editor/ui/Toolbar.tsx` - Add Circle button
- Modify: `src/components/dxf-editor/overlays/DrawingPreview.tsx` - Add circle preview
- Modify: `src/lib/dxf-editor/store.ts:316-317` - Handle drawCircle in setActiveTool

### Step 1: Add ToolType 'drawCircle'

**File:** `src/lib/dxf-editor/types.ts`

Find line 113:
```typescript
export type ToolType = 'select' | 'move' | 'drawLine' | 'join' | 'delete';
```

Replace with:
```typescript
export type ToolType = 'select' | 'move' | 'drawLine' | 'drawCircle' | 'drawArc' | 'extend' | 'trim' | 'copy' | 'join' | 'delete';
```

### Step 2: Create useDrawCircleTool hook

**File:** `src/components/dxf-editor/tools/useDrawCircleTool.ts`

```typescript
/**
 * Draw Circle Tool - Click center, drag to set radius
 */

import { useCallback, RefObject } from 'react';
import Konva from 'konva';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { CircleEntity, Point2D, SnapResult } from '../../../lib/dxf-editor/types';
import { AddEntityCommand } from '../../../lib/dxf-editor/commands/AddEntityCommand';
import { distance } from '../../../lib/dxf-editor/geometry/geometryUtils';

interface UseDrawCircleToolProps {
  stageRef: RefObject<Konva.Stage>;
  getWorldPosition: (screenPos: Point2D) => Point2D;
  findSnap: (worldPos: Point2D) => SnapResult | null;
}

export function useDrawCircleTool({
  stageRef,
  getWorldPosition,
  findSnap,
}: UseDrawCircleToolProps) {
  const drawingState = useEditorStore((state) => state.drawingState);
  const setDrawingState = useEditorStore((state) => state.setDrawingState);
  const setCurrentSnap = useEditorStore((state) => state.setCurrentSnap);
  const executeCommand = useEditorStore((state) => state.executeCommand);
  const runErrorDetection = useEditorStore((state) => state.runErrorDetection);

  const handleMouseDown = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      const stage = stageRef.current;
      if (!stage) return;

      const screenPos = stage.getPointerPosition();
      if (!screenPos) return;

      const worldPos = getWorldPosition(screenPos);
      const snap = findSnap(worldPos);
      const point = snap?.point ?? worldPos;

      if (!drawingState) {
        // First click - set center
        setDrawingState({
          tool: 'drawCircle',
          startPoint: point,
          currentPoint: point,
        });
      } else {
        // Second click - create circle
        const radius = distance(drawingState.startPoint, point);

        if (radius > 0.1) {
          const circle: CircleEntity = {
            id: `circle-${Date.now()}`,
            type: 'CIRCLE',
            center: drawingState.startPoint,
            radius,
            layer: '0',
            color: '#FFFFFF',
            visible: true,
            locked: false,
          };

          executeCommand(new AddEntityCommand(circle));
          setTimeout(() => runErrorDetection(), 0);
        }

        setDrawingState(null);
        setCurrentSnap(null);
      }
    },
    [stageRef, getWorldPosition, findSnap, drawingState, setDrawingState, setCurrentSnap, executeCommand, runErrorDetection]
  );

  const handleMouseMove = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      const stage = stageRef.current;
      if (!stage) return;

      const screenPos = stage.getPointerPosition();
      if (!screenPos) return;

      const worldPos = getWorldPosition(screenPos);
      const snap = findSnap(worldPos);
      setCurrentSnap(snap);

      if (drawingState) {
        setDrawingState({
          ...drawingState,
          currentPoint: snap?.point ?? worldPos,
        });
      }
    },
    [stageRef, getWorldPosition, findSnap, drawingState, setDrawingState, setCurrentSnap]
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape' && drawingState) {
        setDrawingState(null);
        setCurrentSnap(null);
      }
    },
    [drawingState, setDrawingState, setCurrentSnap]
  );

  return {
    handleMouseDown,
    handleMouseMove,
    handleKeyDown,
  };
}
```

### Step 3: Export hook in tools/index.ts

**File:** `src/components/dxf-editor/tools/index.ts`

Add export:
```typescript
export { useDrawCircleTool } from './useDrawCircleTool';
```

### Step 4: Add Circle button to Toolbar

**File:** `src/components/dxf-editor/ui/Toolbar.tsx`

Add import:
```typescript
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
```

Add button after drawLine button (around line 85):
```typescript
<ToggleButton value="drawCircle" title="Draw Circle (C)">
  <RadioButtonUncheckedIcon />
</ToggleButton>
```

### Step 5: Add circle preview to DrawingPreview.tsx

**File:** `src/components/dxf-editor/overlays/DrawingPreview.tsx`

Add import for Circle from react-konva (if not already):
```typescript
import { Line, Circle } from 'react-konva';
```

Add circle preview after line preview (around line 45):
```typescript
{drawingState?.tool === 'drawCircle' && (
  <Circle
    x={drawingState.startPoint.x}
    y={drawingState.startPoint.y}
    radius={distance(drawingState.startPoint, drawingState.currentPoint)}
    stroke="#00FF00"
    strokeWidth={1 / camera.zoom}
    dash={[5 / camera.zoom, 5 / camera.zoom]}
  />
)}
```

Add distance import:
```typescript
import { distance } from '../../../lib/dxf-editor/geometry/geometryUtils';
```

### Step 6: Wire up tool in EditorCanvas

**File:** `src/components/dxf-editor/EditorCanvas.tsx`

Import the new hook and integrate with existing tool switching logic.

### Step 7: Test Draw Circle

Run: `npm run dev`
Expected: Can click center, drag to radius, click again to create circle

### Step 8: Commit

```bash
git add -A
git commit -m "feat(dxf-editor): add Draw Circle tool

- Add drawCircle to ToolType
- Create useDrawCircleTool hook with center+radius workflow
- Add circle button to toolbar
- Add circle preview while drawing

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

## Task 2: Draw Arc Tool (P0)

**Files:**
- Create: `src/components/dxf-editor/tools/useDrawArcTool.ts`
- Modify: `src/components/dxf-editor/tools/index.ts` - Export new hook
- Modify: `src/components/dxf-editor/ui/Toolbar.tsx` - Add Arc button
- Modify: `src/components/dxf-editor/overlays/DrawingPreview.tsx` - Add arc preview

### Step 1: Create useDrawArcTool hook (3-point arc method)

**File:** `src/components/dxf-editor/tools/useDrawArcTool.ts`

```typescript
/**
 * Draw Arc Tool - 3-point arc: start point, end point, point on arc
 */

import { useCallback, RefObject } from 'react';
import Konva from 'konva';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { ArcEntity, Point2D, SnapResult } from '../../../lib/dxf-editor/types';
import { AddEntityCommand } from '../../../lib/dxf-editor/commands/AddEntityCommand';
import { distance } from '../../../lib/dxf-editor/geometry/geometryUtils';

interface UseDrawArcToolProps {
  stageRef: RefObject<Konva.Stage>;
  getWorldPosition: (screenPos: Point2D) => Point2D;
  findSnap: (worldPos: Point2D) => SnapResult | null;
}

// Calculate circle center from 3 points
function calculateArcFromThreePoints(
  p1: Point2D,
  p2: Point2D,
  p3: Point2D
): { center: Point2D; radius: number; startAngle: number; endAngle: number } | null {
  // Use circumcenter formula
  const ax = p1.x, ay = p1.y;
  const bx = p2.x, by = p2.y;
  const cx = p3.x, cy = p3.y;

  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-10) return null; // Collinear points

  const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
  const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;

  const center = { x: ux, y: uy };
  const radius = distance(center, p1);

  // Calculate angles (in radians, counterclockwise from positive x-axis)
  const startAngle = Math.atan2(p1.y - center.y, p1.x - center.x);
  const endAngle = Math.atan2(p2.y - center.y, p2.x - center.x);

  return { center, radius, startAngle, endAngle };
}

export function useDrawArcTool({
  stageRef,
  getWorldPosition,
  findSnap,
}: UseDrawArcToolProps) {
  const drawingState = useEditorStore((state) => state.drawingState);
  const setDrawingState = useEditorStore((state) => state.setDrawingState);
  const setCurrentSnap = useEditorStore((state) => state.setCurrentSnap);
  const executeCommand = useEditorStore((state) => state.executeCommand);
  const runErrorDetection = useEditorStore((state) => state.runErrorDetection);

  const handleMouseDown = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      const stage = stageRef.current;
      if (!stage) return;

      const screenPos = stage.getPointerPosition();
      if (!screenPos) return;

      const worldPos = getWorldPosition(screenPos);
      const snap = findSnap(worldPos);
      const point = snap?.point ?? worldPos;

      if (!drawingState) {
        // First click - start point
        setDrawingState({
          tool: 'drawArc',
          startPoint: point,
          currentPoint: point,
          previewPoints: [point],
        });
      } else if (drawingState.previewPoints?.length === 1) {
        // Second click - end point
        setDrawingState({
          ...drawingState,
          currentPoint: point,
          previewPoints: [drawingState.previewPoints[0], point],
        });
      } else if (drawingState.previewPoints?.length === 2) {
        // Third click - point on arc, create the arc
        const [startPt, endPt] = drawingState.previewPoints;
        const arcData = calculateArcFromThreePoints(startPt, endPt, point);

        if (arcData && arcData.radius > 0.1) {
          const arc: ArcEntity = {
            id: `arc-${Date.now()}`,
            type: 'ARC',
            center: arcData.center,
            radius: arcData.radius,
            startAngle: arcData.startAngle,
            endAngle: arcData.endAngle,
            layer: '0',
            color: '#FFFFFF',
            visible: true,
            locked: false,
          };

          executeCommand(new AddEntityCommand(arc));
          setTimeout(() => runErrorDetection(), 0);
        }

        setDrawingState(null);
        setCurrentSnap(null);
      }
    },
    [stageRef, getWorldPosition, findSnap, drawingState, setDrawingState, setCurrentSnap, executeCommand, runErrorDetection]
  );

  const handleMouseMove = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      const stage = stageRef.current;
      if (!stage) return;

      const screenPos = stage.getPointerPosition();
      if (!screenPos) return;

      const worldPos = getWorldPosition(screenPos);
      const snap = findSnap(worldPos);
      setCurrentSnap(snap);

      if (drawingState) {
        setDrawingState({
          ...drawingState,
          currentPoint: snap?.point ?? worldPos,
        });
      }
    },
    [stageRef, getWorldPosition, findSnap, drawingState, setDrawingState, setCurrentSnap]
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape' && drawingState) {
        setDrawingState(null);
        setCurrentSnap(null);
      }
    },
    [drawingState, setDrawingState, setCurrentSnap]
  );

  return {
    handleMouseDown,
    handleMouseMove,
    handleKeyDown,
  };
}
```

### Step 2: Export hook

**File:** `src/components/dxf-editor/tools/index.ts`

```typescript
export { useDrawArcTool } from './useDrawArcTool';
```

### Step 3: Add Arc button to Toolbar

**File:** `src/components/dxf-editor/ui/Toolbar.tsx`

Add import:
```typescript
import TimelineIcon from '@mui/icons-material/Timeline';
```

Add button:
```typescript
<ToggleButton value="drawArc" title="Draw Arc (A)">
  <TimelineIcon />
</ToggleButton>
```

### Step 4: Add arc preview to DrawingPreview.tsx

**File:** `src/components/dxf-editor/overlays/DrawingPreview.tsx`

Add Arc from react-konva:
```typescript
import { Line, Circle, Arc } from 'react-konva';
```

Add arc preview (showing guide points and arc):
```typescript
{drawingState?.tool === 'drawArc' && drawingState.previewPoints && (
  <>
    {/* Show placed points */}
    {drawingState.previewPoints.map((pt, i) => (
      <Circle
        key={i}
        x={pt.x}
        y={pt.y}
        radius={3 / camera.zoom}
        fill="#00FF00"
      />
    ))}
    {/* Show current point */}
    <Circle
      x={drawingState.currentPoint.x}
      y={drawingState.currentPoint.y}
      radius={3 / camera.zoom}
      fill="#FFFF00"
    />
    {/* Draw guide lines */}
    {drawingState.previewPoints.length >= 1 && (
      <Line
        points={[
          drawingState.previewPoints[0].x,
          drawingState.previewPoints[0].y,
          drawingState.currentPoint.x,
          drawingState.currentPoint.y,
        ]}
        stroke="#00FF00"
        strokeWidth={1 / camera.zoom}
        dash={[5 / camera.zoom, 5 / camera.zoom]}
      />
    )}
  </>
)}
```

### Step 5: Test Draw Arc

Run: `npm run dev`
Expected: Click 3 points to create arc (start, end, point on arc)

### Step 6: Commit

```bash
git add -A
git commit -m "feat(dxf-editor): add Draw Arc tool (3-point method)

- Create useDrawArcTool hook with 3-point arc creation
- Add circumcenter calculation for arc geometry
- Add arc button to toolbar
- Add preview showing guide points

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

## Task 3: Extend Tool (P1)

**Files:**
- Create: `src/components/dxf-editor/tools/useExtendTool.ts`
- Create: `src/lib/dxf-editor/geometry/extendUtils.ts` - Extend geometry functions
- Modify: `src/components/dxf-editor/tools/index.ts`
- Modify: `src/components/dxf-editor/ui/Toolbar.tsx`

### Step 1: Create extendUtils.ts

**File:** `src/lib/dxf-editor/geometry/extendUtils.ts`

```typescript
/**
 * Extend geometry utilities
 * Extends lines/arcs to meet boundary entities
 */

import { CADEntity, LineEntity, ArcEntity, Point2D } from '../types';
import { distance } from './geometryUtils';

// Line-line intersection
export function lineLineIntersection(
  l1Start: Point2D,
  l1End: Point2D,
  l2Start: Point2D,
  l2End: Point2D
): Point2D | null {
  const x1 = l1Start.x, y1 = l1Start.y;
  const x2 = l1End.x, y2 = l1End.y;
  const x3 = l2Start.x, y3 = l2Start.y;
  const x4 = l2End.x, y4 = l2End.y;

  const denom = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(denom) < 1e-10) return null; // Parallel

  const t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / denom;
  const u = -((x1 - x2) * (y1 - y3) - (y1 - y2) * (x1 - x3)) / denom;

  // Check if intersection is on boundary line (u between 0 and 1)
  if (u < 0 || u > 1) return null;

  return {
    x: x1 + t * (x2 - x1),
    y: y1 + t * (y2 - y1),
  };
}

// Line-circle intersection (for arcs)
export function lineCircleIntersection(
  lineStart: Point2D,
  lineEnd: Point2D,
  center: Point2D,
  radius: number
): Point2D[] {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const fx = lineStart.x - center.x;
  const fy = lineStart.y - center.y;

  const a = dx * dx + dy * dy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;

  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return [];

  const points: Point2D[] = [];
  const sqrtDisc = Math.sqrt(discriminant);

  const t1 = (-b - sqrtDisc) / (2 * a);
  const t2 = (-b + sqrtDisc) / (2 * a);

  // Only return points that extend the line (t > 1 or t < 0)
  if (t1 > 1 || t1 < 0) {
    points.push({
      x: lineStart.x + t1 * dx,
      y: lineStart.y + t1 * dy,
    });
  }
  if (Math.abs(t1 - t2) > 1e-10 && (t2 > 1 || t2 < 0)) {
    points.push({
      x: lineStart.x + t2 * dx,
      y: lineStart.y + t2 * dy,
    });
  }

  return points;
}

// Extend a line to meet a boundary
export function extendLineToEntity(
  line: LineEntity,
  boundary: CADEntity,
  extendFromStart: boolean
): LineEntity | null {
  const extendPoint = extendFromStart ? line.start : line.end;
  const fixedPoint = extendFromStart ? line.end : line.start;

  let intersection: Point2D | null = null;

  if (boundary.type === 'LINE') {
    intersection = lineLineIntersection(
      extendPoint,
      fixedPoint,
      boundary.start,
      boundary.end
    );
  } else if (boundary.type === 'CIRCLE') {
    const points = lineCircleIntersection(
      fixedPoint,
      extendPoint,
      boundary.center,
      boundary.radius
    );
    // Pick closest to extend point
    if (points.length > 0) {
      intersection = points.reduce((closest, pt) =>
        distance(pt, extendPoint) < distance(closest, extendPoint) ? pt : closest
      );
    }
  } else if (boundary.type === 'ARC') {
    const points = lineCircleIntersection(
      fixedPoint,
      extendPoint,
      boundary.center,
      boundary.radius
    );
    // Filter to points on arc and pick closest
    const arcPoints = points.filter(pt => {
      const angle = Math.atan2(pt.y - boundary.center.y, pt.x - boundary.center.x);
      return isAngleInArc(angle, boundary.startAngle, boundary.endAngle);
    });
    if (arcPoints.length > 0) {
      intersection = arcPoints.reduce((closest, pt) =>
        distance(pt, extendPoint) < distance(closest, extendPoint) ? pt : closest
      );
    }
  }

  if (!intersection) return null;

  return {
    ...line,
    start: extendFromStart ? intersection : line.start,
    end: extendFromStart ? line.end : intersection,
  };
}

function isAngleInArc(angle: number, startAngle: number, endAngle: number): boolean {
  // Normalize angles to [0, 2*PI)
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
```

### Step 2: Create useExtendTool hook

**File:** `src/components/dxf-editor/tools/useExtendTool.ts`

```typescript
/**
 * Extend Tool - Select boundary first, then click line to extend
 */

import { useCallback, useState, RefObject } from 'react';
import Konva from 'konva';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { CADEntity, LineEntity, Point2D, SnapResult } from '../../../lib/dxf-editor/types';
import { extendLineToEntity } from '../../../lib/dxf-editor/geometry/extendUtils';
import { distance, getEntityEndpoints } from '../../../lib/dxf-editor/geometry/geometryUtils';

interface UseExtendToolProps {
  stageRef: RefObject<Konva.Stage>;
  getWorldPosition: (screenPos: Point2D) => Point2D;
  findSnap: (worldPos: Point2D) => SnapResult | null;
  hitTest: (worldPos: Point2D) => CADEntity | null;
}

export function useExtendTool({
  stageRef,
  getWorldPosition,
  findSnap,
  hitTest,
}: UseExtendToolProps) {
  const [boundaryEntity, setBoundaryEntity] = useState<CADEntity | null>(null);
  const entities = useEditorStore((state) => state.entities);
  const updateEntity = useEditorStore((state) => state.updateEntity);
  const runErrorDetection = useEditorStore((state) => state.runErrorDetection);
  const setCurrentSnap = useEditorStore((state) => state.setCurrentSnap);

  const handleMouseDown = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      const stage = stageRef.current;
      if (!stage) return;

      const screenPos = stage.getPointerPosition();
      if (!screenPos) return;

      const worldPos = getWorldPosition(screenPos);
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
          const endpoints = getEntityEndpoints(line);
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

        // Reset for next operation
        setBoundaryEntity(null);
      }
    },
    [stageRef, getWorldPosition, hitTest, boundaryEntity, updateEntity, runErrorDetection]
  );

  const handleMouseMove = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      const stage = stageRef.current;
      if (!stage) return;

      const screenPos = stage.getPointerPosition();
      if (!screenPos) return;

      const worldPos = getWorldPosition(screenPos);
      const snap = findSnap(worldPos);
      setCurrentSnap(snap);
    },
    [stageRef, getWorldPosition, findSnap, setCurrentSnap]
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setBoundaryEntity(null);
      }
    },
    []
  );

  return {
    handleMouseDown,
    handleMouseMove,
    handleKeyDown,
    boundaryEntity, // For UI feedback
  };
}
```

### Step 3: Export and add UI

Export in `tools/index.ts`:
```typescript
export { useExtendTool } from './useExtendTool';
```

Add button in Toolbar.tsx:
```typescript
import OpenInFullIcon from '@mui/icons-material/OpenInFull';

<ToggleButton value="extend" title="Extend (E)">
  <OpenInFullIcon />
</ToggleButton>
```

### Step 4: Test Extend Tool

Run: `npm run dev`
Expected: Click boundary entity, then click line near endpoint to extend

### Step 5: Commit

```bash
git add -A
git commit -m "feat(dxf-editor): add Extend tool

- Create extendUtils with line-line, line-circle intersection
- Create useExtendTool hook (boundary + target workflow)
- Add extend button to toolbar

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

## Task 4: Trim Tool (P1)

**Files:**
- Create: `src/lib/dxf-editor/geometry/trimUtils.ts`
- Create: `src/components/dxf-editor/tools/useTrimTool.ts`
- Modify: `src/components/dxf-editor/tools/index.ts`
- Modify: `src/components/dxf-editor/ui/Toolbar.tsx`

### Step 1: Create trimUtils.ts

**File:** `src/lib/dxf-editor/geometry/trimUtils.ts`

```typescript
/**
 * Trim geometry utilities
 * Trims lines/arcs at cutting boundary
 */

import { CADEntity, LineEntity, Point2D } from '../types';
import { lineLineIntersection, lineCircleIntersection } from './extendUtils';
import { distance } from './geometryUtils';

export interface TrimResult {
  kept: LineEntity | null;
  removed: LineEntity | null;
}

// Find all intersections between a line and boundary entities
export function findIntersections(
  line: LineEntity,
  boundaries: CADEntity[]
): { point: Point2D; boundaryId: string }[] {
  const results: { point: Point2D; boundaryId: string }[] = [];

  for (const boundary of boundaries) {
    if (boundary.id === line.id) continue;

    if (boundary.type === 'LINE') {
      const pt = lineLineIntersection(
        line.start,
        line.end,
        boundary.start,
        boundary.end
      );
      // Check if intersection is on BOTH lines
      if (pt) {
        const onLine = isPointOnSegment(pt, line.start, line.end);
        const onBoundary = isPointOnSegment(pt, boundary.start, boundary.end);
        if (onLine && onBoundary) {
          results.push({ point: pt, boundaryId: boundary.id });
        }
      }
    } else if (boundary.type === 'CIRCLE' || boundary.type === 'ARC') {
      const center = boundary.center;
      const radius = boundary.radius;
      const points = lineCircleIntersectionOnSegment(line.start, line.end, center, radius);
      points.forEach(pt => {
        results.push({ point: pt, boundaryId: boundary.id });
      });
    }
  }

  return results;
}

function isPointOnSegment(pt: Point2D, start: Point2D, end: Point2D): boolean {
  const d1 = distance(start, pt);
  const d2 = distance(pt, end);
  const lineLen = distance(start, end);
  return Math.abs(d1 + d2 - lineLen) < 0.001;
}

function lineCircleIntersectionOnSegment(
  lineStart: Point2D,
  lineEnd: Point2D,
  center: Point2D,
  radius: number
): Point2D[] {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const fx = lineStart.x - center.x;
  const fy = lineStart.y - center.y;

  const a = dx * dx + dy * dy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;

  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return [];

  const points: Point2D[] = [];
  const sqrtDisc = Math.sqrt(discriminant);

  const t1 = (-b - sqrtDisc) / (2 * a);
  const t2 = (-b + sqrtDisc) / (2 * a);

  if (t1 >= 0 && t1 <= 1) {
    points.push({
      x: lineStart.x + t1 * dx,
      y: lineStart.y + t1 * dy,
    });
  }
  if (t2 >= 0 && t2 <= 1 && Math.abs(t1 - t2) > 1e-10) {
    points.push({
      x: lineStart.x + t2 * dx,
      y: lineStart.y + t2 * dy,
    });
  }

  return points;
}

// Trim a line at the nearest intersection, keeping portion away from click
export function trimLineAtPoint(
  line: LineEntity,
  intersections: { point: Point2D; boundaryId: string }[],
  clickPoint: Point2D
): TrimResult {
  if (intersections.length === 0) {
    return { kept: line, removed: null };
  }

  // Sort intersections by distance from start
  const sorted = [...intersections].sort(
    (a, b) => distance(line.start, a.point) - distance(line.start, b.point)
  );

  // Find which side of each intersection the click is on
  const clickDistFromStart = distance(line.start, clickPoint);

  // Find the intersection closest to click point
  let closestIntersection = sorted[0];
  let minDist = distance(clickPoint, sorted[0].point);

  for (const inter of sorted) {
    const d = distance(clickPoint, inter.point);
    if (d < minDist) {
      minDist = d;
      closestIntersection = inter;
    }
  }

  const interDistFromStart = distance(line.start, closestIntersection.point);

  if (clickDistFromStart < interDistFromStart) {
    // Click is between start and intersection - keep end portion
    return {
      kept: { ...line, start: closestIntersection.point },
      removed: { ...line, id: `${line.id}-trimmed`, end: closestIntersection.point },
    };
  } else {
    // Click is between intersection and end - keep start portion
    return {
      kept: { ...line, end: closestIntersection.point },
      removed: { ...line, id: `${line.id}-trimmed`, start: closestIntersection.point },
    };
  }
}
```

### Step 2: Create useTrimTool hook

**File:** `src/components/dxf-editor/tools/useTrimTool.ts`

```typescript
/**
 * Trim Tool - Click on portion of line to remove
 */

import { useCallback, RefObject } from 'react';
import Konva from 'konva';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { LineEntity, Point2D, SnapResult } from '../../../lib/dxf-editor/types';
import { findIntersections, trimLineAtPoint } from '../../../lib/dxf-editor/geometry/trimUtils';

interface UseTrimToolProps {
  stageRef: RefObject<Konva.Stage>;
  getWorldPosition: (screenPos: Point2D) => Point2D;
  findSnap: (worldPos: Point2D) => SnapResult | null;
  hitTest: (worldPos: Point2D) => { entity: LineEntity; point: Point2D } | null;
}

export function useTrimTool({
  stageRef,
  getWorldPosition,
  findSnap,
  hitTest,
}: UseTrimToolProps) {
  const entities = useEditorStore((state) => state.entities);
  const updateEntity = useEditorStore((state) => state.updateEntity);
  const deleteEntities = useEditorStore((state) => state.deleteEntities);
  const runErrorDetection = useEditorStore((state) => state.runErrorDetection);
  const setCurrentSnap = useEditorStore((state) => state.setCurrentSnap);

  const handleMouseDown = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      const stage = stageRef.current;
      if (!stage) return;

      const screenPos = stage.getPointerPosition();
      if (!screenPos) return;

      const worldPos = getWorldPosition(screenPos);
      const hit = hitTest(worldPos);

      if (hit && hit.entity.type === 'LINE') {
        const line = hit.entity;
        const boundaries = Array.from(entities.values()).filter(e => e.id !== line.id);

        const intersections = findIntersections(line, boundaries);

        if (intersections.length > 0) {
          const result = trimLineAtPoint(line, intersections, worldPos);

          if (result.kept) {
            // Check if kept portion is too small
            const keptLength = Math.hypot(
              result.kept.end.x - result.kept.start.x,
              result.kept.end.y - result.kept.start.y
            );

            if (keptLength < 0.1) {
              // Delete entire line if remaining is too small
              deleteEntities([line.id]);
            } else {
              updateEntity(line.id, result.kept);
            }

            setTimeout(() => runErrorDetection(), 0);
            console.log('Trim: line trimmed', line.id);
          }
        } else {
          console.log('Trim: no intersections found');
        }
      }
    },
    [stageRef, getWorldPosition, hitTest, entities, updateEntity, deleteEntities, runErrorDetection]
  );

  const handleMouseMove = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      const stage = stageRef.current;
      if (!stage) return;

      const screenPos = stage.getPointerPosition();
      if (!screenPos) return;

      const worldPos = getWorldPosition(screenPos);
      const snap = findSnap(worldPos);
      setCurrentSnap(snap);
    },
    [stageRef, getWorldPosition, findSnap, setCurrentSnap]
  );

  const handleKeyDown = useCallback((_e: KeyboardEvent) => {}, []);

  return {
    handleMouseDown,
    handleMouseMove,
    handleKeyDown,
  };
}
```

### Step 3: Export and add UI

Export in `tools/index.ts`:
```typescript
export { useTrimTool } from './useTrimTool';
```

Add button in Toolbar.tsx:
```typescript
import ContentCutIcon from '@mui/icons-material/ContentCut';

<ToggleButton value="trim" title="Trim (T)">
  <ContentCutIcon />
</ToggleButton>
```

### Step 4: Test Trim Tool

Run: `npm run dev`
Expected: Click on portion of line to remove (line must intersect other entity)

### Step 5: Commit

```bash
git add -A
git commit -m "feat(dxf-editor): add Trim tool

- Create trimUtils with intersection finding and line splitting
- Create useTrimTool hook (click to trim workflow)
- Add trim button to toolbar

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

## Task 5: Copy Tool (P2)

**Files:**
- Create: `src/components/dxf-editor/tools/useCopyTool.ts`
- Modify: `src/components/dxf-editor/tools/index.ts`
- Modify: `src/components/dxf-editor/ui/Toolbar.tsx`
- Modify: `src/components/dxf-editor/overlays/DrawingPreview.tsx` - Preview copied entities

### Step 1: Create useCopyTool hook

**File:** `src/components/dxf-editor/tools/useCopyTool.ts`

```typescript
/**
 * Copy Tool - Select entities, click base point, click destination
 */

import { useCallback, useState, RefObject } from 'react';
import Konva from 'konva';
import { useEditorStore } from '../../../lib/dxf-editor/store';
import { CADEntity, Point2D, SnapResult, LineEntity, CircleEntity, ArcEntity, PolylineEntity } from '../../../lib/dxf-editor/types';
import { AddEntityCommand } from '../../../lib/dxf-editor/commands/AddEntityCommand';

interface UseCopyToolProps {
  stageRef: RefObject<Konva.Stage>;
  getWorldPosition: (screenPos: Point2D) => Point2D;
  findSnap: (worldPos: Point2D) => SnapResult | null;
}

function cloneEntity(entity: CADEntity, offset: Point2D): CADEntity {
  const newId = `${entity.type.toLowerCase()}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  switch (entity.type) {
    case 'LINE':
      return {
        ...entity,
        id: newId,
        start: { x: entity.start.x + offset.x, y: entity.start.y + offset.y },
        end: { x: entity.end.x + offset.x, y: entity.end.y + offset.y },
      } as LineEntity;

    case 'CIRCLE':
      return {
        ...entity,
        id: newId,
        center: { x: entity.center.x + offset.x, y: entity.center.y + offset.y },
      } as CircleEntity;

    case 'ARC':
      return {
        ...entity,
        id: newId,
        center: { x: entity.center.x + offset.x, y: entity.center.y + offset.y },
      } as ArcEntity;

    case 'POLYLINE':
      return {
        ...entity,
        id: newId,
        vertices: entity.vertices.map(v => ({
          x: v.x + offset.x,
          y: v.y + offset.y,
        })),
      } as PolylineEntity;

    default:
      return { ...entity, id: newId };
  }
}

export function useCopyTool({
  stageRef,
  getWorldPosition,
  findSnap,
}: UseCopyToolProps) {
  const [basePoint, setBasePoint] = useState<Point2D | null>(null);
  const [currentPoint, setCurrentPoint] = useState<Point2D | null>(null);

  const selectedIds = useEditorStore((state) => state.selectedIds);
  const entities = useEditorStore((state) => state.entities);
  const executeCommand = useEditorStore((state) => state.executeCommand);
  const setCurrentSnap = useEditorStore((state) => state.setCurrentSnap);
  const runErrorDetection = useEditorStore((state) => state.runErrorDetection);

  const handleMouseDown = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      const stage = stageRef.current;
      if (!stage) return;

      const screenPos = stage.getPointerPosition();
      if (!screenPos) return;

      const worldPos = getWorldPosition(screenPos);
      const snap = findSnap(worldPos);
      const point = snap?.point ?? worldPos;

      if (selectedIds.size === 0) {
        console.log('Copy: no entities selected');
        return;
      }

      if (!basePoint) {
        // First click - set base point
        setBasePoint(point);
        console.log('Copy: base point set', point);
      } else {
        // Second click - copy to destination
        const offset = {
          x: point.x - basePoint.x,
          y: point.y - basePoint.y,
        };

        let copiedCount = 0;
        selectedIds.forEach(id => {
          const entity = entities.get(id);
          if (entity) {
            const cloned = cloneEntity(entity, offset);
            executeCommand(new AddEntityCommand(cloned));
            copiedCount++;
          }
        });

        console.log(`Copy: ${copiedCount} entities copied`);
        setTimeout(() => runErrorDetection(), 0);

        // Reset for next copy operation (keep base point for multiple copies)
        // setBasePoint(null);
      }
    },
    [stageRef, getWorldPosition, findSnap, selectedIds, entities, basePoint, executeCommand, runErrorDetection]
  );

  const handleMouseMove = useCallback(
    (e: Konva.KonvaEventObject<MouseEvent>) => {
      const stage = stageRef.current;
      if (!stage) return;

      const screenPos = stage.getPointerPosition();
      if (!screenPos) return;

      const worldPos = getWorldPosition(screenPos);
      const snap = findSnap(worldPos);
      setCurrentSnap(snap);
      setCurrentPoint(snap?.point ?? worldPos);
    },
    [stageRef, getWorldPosition, findSnap, setCurrentSnap]
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setBasePoint(null);
        setCurrentPoint(null);
      }
    },
    []
  );

  // Return state for preview
  return {
    handleMouseDown,
    handleMouseMove,
    handleKeyDown,
    basePoint,
    currentPoint,
  };
}
```

### Step 2: Export and add UI

Export in `tools/index.ts`:
```typescript
export { useCopyTool } from './useCopyTool';
```

Add button in Toolbar.tsx:
```typescript
import ContentCopyIcon from '@mui/icons-material/ContentCopy';

<ToggleButton value="copy" title="Copy (Ctrl+C)">
  <ContentCopyIcon />
</ToggleButton>
```

### Step 3: Add copy preview to DrawingPreview

Show ghost of selected entities at offset position while moving mouse.

### Step 4: Test Copy Tool

Run: `npm run dev`
Expected: Select entities, click base point, click destination to copy

### Step 5: Commit

```bash
git add -A
git commit -m "feat(dxf-editor): add Copy tool

- Create useCopyTool hook with base+destination workflow
- Support copying LINE, CIRCLE, ARC, POLYLINE entities
- Allow multiple copies from same base point

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

## Task 6: Integration & Testing

### Step 1: Wire all tools in EditorCanvas.tsx

Update EditorCanvas to import and use all new tools:
- useDrawCircleTool
- useDrawArcTool
- useExtendTool
- useTrimTool
- useCopyTool

### Step 2: Add keyboard shortcuts

In EditorCanvas, add keyboard shortcuts:
- `C` - Draw Circle
- `A` - Draw Arc
- `E` - Extend
- `T` - Trim
- `Ctrl+C` - Copy (when entities selected)

### Step 3: Test all tools together

Test workflow:
1. Open DXF file with gaps
2. Use Draw Line to close gaps
3. Use Draw Arc/Circle to add missing geometry
4. Use Extend to extend lines to boundaries
5. Use Trim to clean up overlaps
6. Use Copy to duplicate patterns
7. Verify error detection updates correctly

### Step 4: Final commit

```bash
git add -A
git commit -m "feat(dxf-editor): complete CAD repair tools integration

- Wire all tools in EditorCanvas
- Add keyboard shortcuts (C, A, E, T)
- Test all tools work together

Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

## Summary

| Task | Feature | Priority | Key Files |
|------|---------|----------|-----------|
| 1 | Draw Circle | P0 | useDrawCircleTool.ts |
| 2 | Draw Arc | P0 | useDrawArcTool.ts |
| 3 | Extend Tool | P1 | useExtendTool.ts, extendUtils.ts |
| 4 | Trim Tool | P1 | useTrimTool.ts, trimUtils.ts |
| 5 | Copy Tool | P2 | useCopyTool.ts |
| 6 | Integration | - | EditorCanvas.tsx |

**Note:** Auto error detection (gap detection) is already implemented and will continue to work - no auto-fix feature needed per user requirement.
