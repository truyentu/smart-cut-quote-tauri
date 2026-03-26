# DXF Repair Editor - Full Implementation Guide
## Smart Cut Quote - Mini CAD Editor for DXF Error Fixing

**Version**: 1.0  
**Date**: December 2024  
**Purpose**: Hướng dẫn step-by-step implement Mini CAD Editor để sửa lỗi DXF

---

## Mục Lục

1. [Tổng Quan](#1-tổng-quan)
2. [Dependencies](#2-dependencies)
3. [Project Structure](#3-project-structure)
4. [Data Types & Interfaces](#4-data-types--interfaces)
5. [State Management với Zustand](#5-state-management-với-zustand)
6. [Command Pattern (Undo/Redo)](#6-command-pattern-undoredo)
7. [Geometry Engine](#7-geometry-engine)
8. [Spatial Index](#8-spatial-index)
9. [Snap System](#9-snap-system)
10. [Canvas Rendering](#10-canvas-rendering)
11. [Tools Implementation](#11-tools-implementation)
12. [Error Panel](#12-error-panel)
13. [Auto-Fix System](#13-auto-fix-system)
14. [Keyboard Shortcuts](#14-keyboard-shortcuts)
15. [Main Editor Component](#15-main-editor-component)
16. [Integration](#16-integration)
17. [CSS Styles](#17-css-styles)
18. [Test Cases](#18-test-cases)

---

## 1. Tổng Quan

### 1.1 Feature List

| Category | Features |
|----------|----------|
| **Navigation** | Pan (drag), Zoom (wheel), Zoom to fit, Zoom to error |
| **Selection** | Click select, Box select (window/crossing), Multi-select (Shift) |
| **Editing** | Move vertices, Delete entities, Draw line, Join endpoints |
| **Error Detection** | Gaps, Dangling lines, Overlapping lines, Duplicates |
| **Auto-fix** | Close gaps, Delete danglers, Merge overlaps |
| **History** | Undo/Redo (session only) |
| **Visual** | Error markers, Snap indicators, Selection highlights |

### 1.2 UI Layout

```
┌─────────────────────────────────────────────────────────────────────────────┐
│  DXF Repair Editor                                       [Save & Continue] │
├──────────────────────────────────────────────────────────┬──────────────────┤
│  Toolbar                                                 │                  │
│  [Select][Move][Draw][Join][Delete]  |  [Undo][Redo]    │                  │
├──────────────────────────────────────────────────────────┤   Error Panel    │
│                                                          │                  │
│                                                          │  ERRORS (14)     │
│                     Canvas Area                          │  [Auto-Fix All]  │
│                                                          │                  │
│           ┌────────┐                                     │  ● Gaps (8)      │
│           │        │     ⚠️ ← Error marker               │    [Fix All]     │
│           │  Part  │                                     │    - Gap 0.03mm  │
│           │        │                                     │    - Gap 0.12mm  │
│           └───┬────┘                                     │                  │
│               └─ Gap here                                │  ● Dangling (4)  │
│                                                          │    [Delete All]  │
│                                                          │                  │
│                                                          │  ● Overlaps (2)  │
│                                                          │    [Merge All]   │
├──────────────────────────────────────────────────────────┴──────────────────┤
│  Status: Select tool | Snap: ON | Entities: 234 | Errors: 14               │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 1.3 Workflow

```
┌─────────────────┐
│ DXF có lỗi      │
│ (từ upload)     │
└────────┬────────┘
         ↓
┌─────────────────┐
│ Mở Editor       │
│ Auto-detect     │
│ errors          │
└────────┬────────┘
         ↓
┌─────────────────┐
│ User sửa lỗi:   │
│ - Auto-fix      │
│ - Manual edit   │
└────────┬────────┘
         ↓
┌─────────────────┐
│ Errors = 0?     │──No──→ Tiếp tục sửa
└────────┬────────┘
         │ Yes
         ↓
┌─────────────────┐
│ Save & Continue │
│ → Part Library  │
└─────────────────┘
```

---

## 2. Dependencies

### 2.1 Install

```bash
npm install konva react-konva rbush @flatten-js/core zustand uuid
npm install -D @types/rbush @types/uuid
```

### 2.2 Package Info

| Package | Version | Purpose | Size |
|---------|---------|---------|------|
| `konva` | ^9.x | Canvas 2D engine | ~150KB |
| `react-konva` | ^18.x | React binding cho Konva | ~15KB |
| `rbush` | ^3.x | R-tree spatial index | ~8KB |
| `@flatten-js/core` | ^1.x | Geometry operations | ~50KB |
| `zustand` | ^4.x | State management | ~3KB |
| `uuid` | ^9.x | Generate unique IDs | ~5KB |

---

## 3. Project Structure

```
src/
├── components/
│   └── dxf-editor/
│       ├── index.ts                 # Export all
│       ├── DxfRepairEditor.tsx      # Main editor component
│       ├── EditorCanvas.tsx         # Konva canvas
│       ├── EditorToolbar.tsx        # Tool buttons
│       ├── ErrorPanel.tsx           # Error list panel
│       ├── StatusBar.tsx            # Bottom status
│       ├── entities/
│       │   ├── LineRenderer.tsx     # Line entity
│       │   ├── ArcRenderer.tsx      # Arc entity
│       │   ├── CircleRenderer.tsx   # Circle entity
│       │   └── EntityRenderer.tsx   # Entity switch
│       ├── overlays/
│       │   ├── ErrorMarkers.tsx     # Error visualization
│       │   ├── SelectionHandles.tsx # Vertex handles
│       │   ├── SnapIndicator.tsx    # Snap point indicator
│       │   └── SelectionBox.tsx     # Box selection rectangle
│       └── styles/
│           └── editor.css           # Editor styles
│
├── lib/
│   └── dxf-editor/
│       ├── index.ts                 # Export all
│       ├── types.ts                 # TypeScript interfaces
│       ├── store.ts                 # Zustand store
│       ├── commands/
│       │   ├── Command.ts           # Base command interface
│       │   ├── DeleteCommand.ts     # Delete entities
│       │   ├── MoveVertexCommand.ts # Move vertex
│       │   ├── AddEntityCommand.ts  # Add new entity
│       │   ├── JoinCommand.ts       # Join endpoints
│       │   └── BatchCommand.ts      # Multiple commands
│       ├── geometry/
│       │   ├── errorDetector.ts     # Detect all errors
│       │   ├── gapDetector.ts       # Gap detection
│       │   ├── danglingDetector.ts  # Dangling detection
│       │   ├── overlapDetector.ts   # Overlap detection
│       │   ├── spatialIndex.ts      # RBush wrapper
│       │   └── geometryUtils.ts     # Math utilities
│       ├── tools/
│       │   ├── Tool.ts              # Base tool interface
│       │   ├── SelectTool.ts        # Selection tool
│       │   ├── MoveTool.ts          # Move vertices
│       │   ├── DrawLineTool.ts      # Draw line
│       │   ├── JoinTool.ts          # Join endpoints
│       │   └── ToolManager.ts       # Tool switching
│       └── snap/
│           └── snapSystem.ts        # Snap point detection
```

---

## 4. Data Types & Interfaces

### 4.1 Tạo file: `src/lib/dxf-editor/types.ts`

```typescript
// ============================================
// GEOMETRY PRIMITIVES
// ============================================

export interface Point2D {
  x: number;
  y: number;
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

// ============================================
// CAD ENTITIES
// ============================================

export type EntityType = 'LINE' | 'ARC' | 'CIRCLE' | 'POLYLINE';

export interface BaseEntity {
  /** Unique identifier */
  id: string;
  /** Entity type */
  type: EntityType;
  /** Layer name */
  layer: string;
  /** Display color (hex) */
  color: string;
  /** Is entity visible */
  visible: boolean;
  /** Is entity locked (cannot edit) */
  locked: boolean;
}

export interface LineEntity extends BaseEntity {
  type: 'LINE';
  start: Point2D;
  end: Point2D;
}

export interface ArcEntity extends BaseEntity {
  type: 'ARC';
  center: Point2D;
  radius: number;
  startAngle: number;  // radians
  endAngle: number;    // radians
}

export interface CircleEntity extends BaseEntity {
  type: 'CIRCLE';
  center: Point2D;
  radius: number;
}

export interface PolylineEntity extends BaseEntity {
  type: 'POLYLINE';
  vertices: Point2D[];
  closed: boolean;
}

export type CADEntity = LineEntity | ArcEntity | CircleEntity | PolylineEntity;

// ============================================
// ERRORS
// ============================================

export type ErrorType = 'gap' | 'dangling' | 'overlap' | 'duplicate' | 'self-intersect';

export interface BaseError {
  /** Unique error ID */
  id: string;
  /** Error type */
  type: ErrorType;
  /** Location for navigation */
  location: Point2D;
  /** Can be auto-fixed */
  autoFixable: boolean;
  /** Involved entity IDs */
  entityIds: string[];
}

export interface GapError extends BaseError {
  type: 'gap';
  /** Distance of gap in mm */
  distance: number;
  /** Endpoint 1 */
  endpoint1: { entityId: string; isStart: boolean; point: Point2D };
  /** Endpoint 2 (nearest) */
  endpoint2: { entityId: string; isStart: boolean; point: Point2D } | null;
}

export interface DanglingError extends BaseError {
  type: 'dangling';
  /** The free endpoint */
  freeEnd: Point2D;
  /** The connected endpoint */
  connectedEnd: Point2D;
}

export interface OverlapError extends BaseError {
  type: 'overlap';
  /** Merged result if fixed */
  mergeResult: LineEntity;
}

export interface DuplicateError extends BaseError {
  type: 'duplicate';
  /** Which entity to keep */
  keepEntityId: string;
  /** Which entity to remove */
  removeEntityId: string;
}

export type GeometryError = GapError | DanglingError | OverlapError | DuplicateError;

// ============================================
// EDITOR STATE
// ============================================

export type ToolType = 'select' | 'move' | 'drawLine' | 'join' | 'delete';

export interface Camera {
  /** World X offset */
  x: number;
  /** World Y offset */
  y: number;
  /** Zoom level (1 = 100%) */
  zoom: number;
}

export interface EditorSettings {
  /** Snap enabled */
  snapEnabled: boolean;
  /** Snap tolerance in pixels */
  snapTolerance: number;
  /** Gap tolerance for auto-fix (mm) */
  gapTolerance: number;
  /** Show grid */
  showGrid: boolean;
  /** Grid size (mm) */
  gridSize: number;
}

export interface EditorState {
  /** All entities */
  entities: Map<string, CADEntity>;
  /** Selected entity IDs */
  selectedIds: Set<string>;
  /** Detected errors */
  errors: GeometryError[];
  /** Camera position/zoom */
  camera: Camera;
  /** Active tool */
  activeTool: ToolType;
  /** Editor settings */
  settings: EditorSettings;
  /** Is currently dragging */
  isDragging: boolean;
  /** Current snap point (if any) */
  currentSnap: SnapResult | null;
  /** Box selection in progress */
  selectionBox: { start: Point2D; end: Point2D } | null;
  /** Drawing in progress */
  drawingState: DrawingState | null;
}

export interface DrawingState {
  /** Tool type */
  tool: 'drawLine';
  /** Start point */
  startPoint: Point2D;
  /** Current mouse position (world) */
  currentPoint: Point2D;
}

// ============================================
// HISTORY (UNDO/REDO)
// ============================================

export interface HistoryState {
  past: Command[];
  future: Command[];
}

export interface Command {
  /** Command name for display */
  name: string;
  /** Execute the command */
  execute(state: EditorState): Partial<EditorState>;
  /** Undo the command */
  undo(state: EditorState): Partial<EditorState>;
}

// ============================================
// SNAP SYSTEM
// ============================================

export type SnapType = 'endpoint' | 'midpoint' | 'center' | 'intersection' | 'nearest' | 'grid';

export interface SnapResult {
  /** Snapped point */
  point: Point2D;
  /** Snap type */
  type: SnapType;
  /** Source entity ID (if applicable) */
  entityId?: string;
  /** Distance from cursor to snap point */
  distance: number;
}

// ============================================
// TOOL EVENTS
// ============================================

export interface ToolContext {
  /** World coordinates */
  worldPos: Point2D;
  /** Screen coordinates */
  screenPos: Point2D;
  /** Current snap result */
  snap: SnapResult | null;
  /** Shift key pressed */
  shiftKey: boolean;
  /** Ctrl key pressed */
  ctrlKey: boolean;
  /** Alt key pressed */
  altKey: boolean;
}

// ============================================
// SPATIAL INDEX
// ============================================

export interface SpatialIndexItem {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  entityId: string;
  type: 'entity' | 'endpoint';
  data?: any;
}

// ============================================
// EDITOR PROPS
// ============================================

export interface DxfRepairEditorProps {
  /** Initial entities from parsed DXF */
  initialEntities: CADEntity[];
  /** Callback when user saves */
  onSave: (entities: CADEntity[]) => void;
  /** Callback when user cancels */
  onCancel: () => void;
  /** Canvas width */
  width?: number;
  /** Canvas height */
  height?: number;
}

// ============================================
// CONVERSION FROM DXF-PARSER
// ============================================

export interface DxfParserEntity {
  type: string;
  handle?: string;
  layer?: string;
  color?: number;
  vertices?: Array<{ x: number; y: number; z?: number }>;
  center?: { x: number; y: number; z?: number };
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  shape?: boolean;
}
```

---

## 5. State Management với Zustand

### 5.1 Tạo file: `src/lib/dxf-editor/store.ts`

```typescript
import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { v4 as uuidv4 } from 'uuid';
import type {
  EditorState,
  CADEntity,
  GeometryError,
  Camera,
  ToolType,
  EditorSettings,
  Command,
  HistoryState,
  SnapResult,
  Point2D,
  DrawingState
} from './types';
import { detectAllErrors } from './geometry/errorDetector';

// ============================================
// DEFAULT VALUES
// ============================================

const DEFAULT_SETTINGS: EditorSettings = {
  snapEnabled: true,
  snapTolerance: 10,      // pixels
  gapTolerance: 0.5,      // mm
  showGrid: false,
  gridSize: 10            // mm
};

const DEFAULT_CAMERA: Camera = {
  x: 0,
  y: 0,
  zoom: 1
};

// ============================================
// STORE INTERFACE
// ============================================

interface EditorStore extends EditorState {
  // History
  history: HistoryState;

  // Actions - Entities
  setEntities: (entities: CADEntity[]) => void;
  addEntity: (entity: CADEntity) => void;
  updateEntity: (id: string, updates: Partial<CADEntity>) => void;
  removeEntity: (id: string) => void;
  removeEntities: (ids: string[]) => void;

  // Actions - Selection
  setSelection: (ids: string[]) => void;
  addToSelection: (ids: string[]) => void;
  removeFromSelection: (ids: string[]) => void;
  clearSelection: () => void;
  selectAll: () => void;

  // Actions - Camera
  setCamera: (camera: Partial<Camera>) => void;
  zoomToFit: (padding?: number) => void;
  zoomToPoint: (point: Point2D, padding?: number) => void;

  // Actions - Tools
  setActiveTool: (tool: ToolType) => void;
  setCurrentSnap: (snap: SnapResult | null) => void;
  setSelectionBox: (box: { start: Point2D; end: Point2D } | null) => void;
  setDrawingState: (state: DrawingState | null) => void;
  setIsDragging: (dragging: boolean) => void;

  // Actions - Settings
  updateSettings: (settings: Partial<EditorSettings>) => void;
  toggleSnap: () => void;

  // Actions - Errors
  detectErrors: () => void;
  setErrors: (errors: GeometryError[]) => void;

  // Actions - History
  executeCommand: (command: Command) => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  clearHistory: () => void;

  // Actions - Utility
  getEntityById: (id: string) => CADEntity | undefined;
  getSelectedEntities: () => CADEntity[];
  getEntitiesArray: () => CADEntity[];
  reset: () => void;
}

// ============================================
// CREATE STORE
// ============================================

export const useEditorStore = create<EditorStore>()(
  subscribeWithSelector((set, get) => ({
    // Initial State
    entities: new Map(),
    selectedIds: new Set(),
    errors: [],
    camera: { ...DEFAULT_CAMERA },
    activeTool: 'select',
    settings: { ...DEFAULT_SETTINGS },
    isDragging: false,
    currentSnap: null,
    selectionBox: null,
    drawingState: null,
    history: { past: [], future: [] },

    // ==========================================
    // ENTITY ACTIONS
    // ==========================================

    setEntities: (entities: CADEntity[]) => {
      const map = new Map<string, CADEntity>();
      entities.forEach(e => map.set(e.id, e));
      set({ entities: map });
      // Auto-detect errors after loading
      get().detectErrors();
    },

    addEntity: (entity: CADEntity) => {
      set(state => {
        const newEntities = new Map(state.entities);
        newEntities.set(entity.id, entity);
        return { entities: newEntities };
      });
    },

    updateEntity: (id: string, updates: Partial<CADEntity>) => {
      set(state => {
        const entity = state.entities.get(id);
        if (!entity) return state;
        
        const newEntities = new Map(state.entities);
        newEntities.set(id, { ...entity, ...updates } as CADEntity);
        return { entities: newEntities };
      });
    },

    removeEntity: (id: string) => {
      set(state => {
        const newEntities = new Map(state.entities);
        newEntities.delete(id);
        
        const newSelected = new Set(state.selectedIds);
        newSelected.delete(id);
        
        return { entities: newEntities, selectedIds: newSelected };
      });
    },

    removeEntities: (ids: string[]) => {
      set(state => {
        const newEntities = new Map(state.entities);
        const newSelected = new Set(state.selectedIds);
        
        ids.forEach(id => {
          newEntities.delete(id);
          newSelected.delete(id);
        });
        
        return { entities: newEntities, selectedIds: newSelected };
      });
    },

    // ==========================================
    // SELECTION ACTIONS
    // ==========================================

    setSelection: (ids: string[]) => {
      set({ selectedIds: new Set(ids) });
    },

    addToSelection: (ids: string[]) => {
      set(state => {
        const newSelected = new Set(state.selectedIds);
        ids.forEach(id => newSelected.add(id));
        return { selectedIds: newSelected };
      });
    },

    removeFromSelection: (ids: string[]) => {
      set(state => {
        const newSelected = new Set(state.selectedIds);
        ids.forEach(id => newSelected.delete(id));
        return { selectedIds: newSelected };
      });
    },

    clearSelection: () => {
      set({ selectedIds: new Set() });
    },

    selectAll: () => {
      set(state => ({
        selectedIds: new Set(state.entities.keys())
      }));
    },

    // ==========================================
    // CAMERA ACTIONS
    // ==========================================

    setCamera: (camera: Partial<Camera>) => {
      set(state => ({
        camera: { ...state.camera, ...camera }
      }));
    },

    zoomToFit: (padding = 50) => {
      const { entities } = get();
      if (entities.size === 0) return;

      const bounds = calculateBounds(Array.from(entities.values()));
      if (!bounds) return;

      // Giả sử canvas size là 800x600 (sẽ được update từ component)
      const canvasWidth = 800;
      const canvasHeight = 600;

      const contentWidth = bounds.maxX - bounds.minX;
      const contentHeight = bounds.maxY - bounds.minY;

      const scaleX = (canvasWidth - padding * 2) / contentWidth;
      const scaleY = (canvasHeight - padding * 2) / contentHeight;
      const zoom = Math.min(scaleX, scaleY, 10); // Max zoom 10x

      const centerX = (bounds.minX + bounds.maxX) / 2;
      const centerY = (bounds.minY + bounds.maxY) / 2;

      set({
        camera: {
          x: centerX - canvasWidth / 2 / zoom,
          y: centerY - canvasHeight / 2 / zoom,
          zoom
        }
      });
    },

    zoomToPoint: (point: Point2D, padding = 100) => {
      const canvasWidth = 800;
      const canvasHeight = 600;
      const zoom = 3; // Zoom in 3x

      set({
        camera: {
          x: point.x - canvasWidth / 2 / zoom,
          y: point.y - canvasHeight / 2 / zoom,
          zoom
        }
      });
    },

    // ==========================================
    // TOOL ACTIONS
    // ==========================================

    setActiveTool: (tool: ToolType) => {
      set({ 
        activeTool: tool,
        selectionBox: null,
        drawingState: null
      });
    },

    setCurrentSnap: (snap: SnapResult | null) => {
      set({ currentSnap: snap });
    },

    setSelectionBox: (box) => {
      set({ selectionBox: box });
    },

    setDrawingState: (state) => {
      set({ drawingState: state });
    },

    setIsDragging: (dragging: boolean) => {
      set({ isDragging: dragging });
    },

    // ==========================================
    // SETTINGS ACTIONS
    // ==========================================

    updateSettings: (settings: Partial<EditorSettings>) => {
      set(state => ({
        settings: { ...state.settings, ...settings }
      }));
    },

    toggleSnap: () => {
      set(state => ({
        settings: { ...state.settings, snapEnabled: !state.settings.snapEnabled }
      }));
    },

    // ==========================================
    // ERROR ACTIONS
    // ==========================================

    detectErrors: () => {
      const { entities, settings } = get();
      const entitiesArray = Array.from(entities.values());
      const errors = detectAllErrors(entitiesArray, settings.gapTolerance);
      set({ errors });
    },

    setErrors: (errors: GeometryError[]) => {
      set({ errors });
    },

    // ==========================================
    // HISTORY ACTIONS (UNDO/REDO)
    // ==========================================

    executeCommand: (command: Command) => {
      const currentState = get();
      const updates = command.execute(currentState);
      
      set(state => ({
        ...updates,
        history: {
          past: [...state.history.past, command],
          future: [] // Clear redo stack
        }
      }));

      // Re-detect errors after command
      get().detectErrors();
    },

    undo: () => {
      const { history } = get();
      if (history.past.length === 0) return;

      const command = history.past[history.past.length - 1];
      const currentState = get();
      const updates = command.undo(currentState);

      set(state => ({
        ...updates,
        history: {
          past: state.history.past.slice(0, -1),
          future: [command, ...state.history.future]
        }
      }));

      // Re-detect errors after undo
      get().detectErrors();
    },

    redo: () => {
      const { history } = get();
      if (history.future.length === 0) return;

      const command = history.future[0];
      const currentState = get();
      const updates = command.execute(currentState);

      set(state => ({
        ...updates,
        history: {
          past: [...state.history.past, command],
          future: state.history.future.slice(1)
        }
      }));

      // Re-detect errors after redo
      get().detectErrors();
    },

    canUndo: () => get().history.past.length > 0,
    canRedo: () => get().history.future.length > 0,

    clearHistory: () => {
      set({ history: { past: [], future: [] } });
    },

    // ==========================================
    // UTILITY ACTIONS
    // ==========================================

    getEntityById: (id: string) => get().entities.get(id),

    getSelectedEntities: () => {
      const { entities, selectedIds } = get();
      return Array.from(selectedIds)
        .map(id => entities.get(id))
        .filter(Boolean) as CADEntity[];
    },

    getEntitiesArray: () => Array.from(get().entities.values()),

    reset: () => {
      set({
        entities: new Map(),
        selectedIds: new Set(),
        errors: [],
        camera: { ...DEFAULT_CAMERA },
        activeTool: 'select',
        settings: { ...DEFAULT_SETTINGS },
        isDragging: false,
        currentSnap: null,
        selectionBox: null,
        drawingState: null,
        history: { past: [], future: [] }
      });
    }
  }))
);

// ============================================
// HELPER FUNCTIONS
// ============================================

function calculateBounds(entities: CADEntity[]): BoundingBox | null {
  if (entities.length === 0) return null;

  let minX = Infinity, minY = Infinity;
  let maxX = -Infinity, maxY = -Infinity;

  for (const entity of entities) {
    const points = getEntityPoints(entity);
    for (const p of points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }

  if (minX === Infinity) return null;
  return { minX, minY, maxX, maxY };
}

function getEntityPoints(entity: CADEntity): Point2D[] {
  switch (entity.type) {
    case 'LINE':
      return [entity.start, entity.end];
    case 'ARC':
    case 'CIRCLE':
      const r = entity.radius;
      return [
        { x: entity.center.x - r, y: entity.center.y - r },
        { x: entity.center.x + r, y: entity.center.y + r }
      ];
    case 'POLYLINE':
      return entity.vertices;
    default:
      return [];
  }
}

// Export type for external use
export type { EditorStore };
```

---

## 6. Command Pattern (Undo/Redo)

### 6.1 Tạo file: `src/lib/dxf-editor/commands/Command.ts`

```typescript
import type { EditorState, Command } from '../types';

export abstract class BaseCommand implements Command {
  abstract name: string;
  abstract execute(state: EditorState): Partial<EditorState>;
  abstract undo(state: EditorState): Partial<EditorState>;
}
```

### 6.2 Tạo file: `src/lib/dxf-editor/commands/DeleteCommand.ts`

```typescript
import { BaseCommand } from './Command';
import type { EditorState, CADEntity } from '../types';

export class DeleteCommand extends BaseCommand {
  name = 'Delete';
  private deletedEntities: CADEntity[] = [];
  private entityIds: string[];

  constructor(entityIds: string[]) {
    super();
    this.entityIds = entityIds;
  }

  execute(state: EditorState): Partial<EditorState> {
    // Store deleted entities for undo
    this.deletedEntities = this.entityIds
      .map(id => state.entities.get(id))
      .filter(Boolean) as CADEntity[];

    // Remove entities
    const newEntities = new Map(state.entities);
    const newSelected = new Set(state.selectedIds);

    this.entityIds.forEach(id => {
      newEntities.delete(id);
      newSelected.delete(id);
    });

    return {
      entities: newEntities,
      selectedIds: newSelected
    };
  }

  undo(state: EditorState): Partial<EditorState> {
    // Restore deleted entities
    const newEntities = new Map(state.entities);
    
    this.deletedEntities.forEach(entity => {
      newEntities.set(entity.id, entity);
    });

    return {
      entities: newEntities
    };
  }
}
```

### 6.3 Tạo file: `src/lib/dxf-editor/commands/MoveVertexCommand.ts`

```typescript
import { BaseCommand } from './Command';
import type { EditorState, Point2D, LineEntity, PolylineEntity } from '../types';

export class MoveVertexCommand extends BaseCommand {
  name = 'Move Vertex';
  
  private entityId: string;
  private vertexIndex: number; // 0 = start, 1 = end (for LINE)
  private newPosition: Point2D;
  private oldPosition: Point2D | null = null;

  constructor(entityId: string, vertexIndex: number, newPosition: Point2D) {
    super();
    this.entityId = entityId;
    this.vertexIndex = vertexIndex;
    this.newPosition = newPosition;
  }

  execute(state: EditorState): Partial<EditorState> {
    const entity = state.entities.get(this.entityId);
    if (!entity) return {};

    const newEntities = new Map(state.entities);

    if (entity.type === 'LINE') {
      const line = entity as LineEntity;
      
      // Store old position for undo
      this.oldPosition = this.vertexIndex === 0 
        ? { ...line.start } 
        : { ...line.end };

      // Update position
      const updated: LineEntity = {
        ...line,
        start: this.vertexIndex === 0 ? this.newPosition : line.start,
        end: this.vertexIndex === 1 ? this.newPosition : line.end
      };
      
      newEntities.set(this.entityId, updated);
    } 
    else if (entity.type === 'POLYLINE') {
      const poly = entity as PolylineEntity;
      
      // Store old position
      this.oldPosition = { ...poly.vertices[this.vertexIndex] };
      
      // Update position
      const newVertices = [...poly.vertices];
      newVertices[this.vertexIndex] = this.newPosition;
      
      const updated: PolylineEntity = {
        ...poly,
        vertices: newVertices
      };
      
      newEntities.set(this.entityId, updated);
    }

    return { entities: newEntities };
  }

  undo(state: EditorState): Partial<EditorState> {
    if (!this.oldPosition) return {};

    const entity = state.entities.get(this.entityId);
    if (!entity) return {};

    const newEntities = new Map(state.entities);

    if (entity.type === 'LINE') {
      const line = entity as LineEntity;
      const updated: LineEntity = {
        ...line,
        start: this.vertexIndex === 0 ? this.oldPosition : line.start,
        end: this.vertexIndex === 1 ? this.oldPosition : line.end
      };
      newEntities.set(this.entityId, updated);
    }
    else if (entity.type === 'POLYLINE') {
      const poly = entity as PolylineEntity;
      const newVertices = [...poly.vertices];
      newVertices[this.vertexIndex] = this.oldPosition;
      
      const updated: PolylineEntity = {
        ...poly,
        vertices: newVertices
      };
      newEntities.set(this.entityId, updated);
    }

    return { entities: newEntities };
  }
}
```

### 6.4 Tạo file: `src/lib/dxf-editor/commands/AddEntityCommand.ts`

```typescript
import { BaseCommand } from './Command';
import type { EditorState, CADEntity } from '../types';

export class AddEntityCommand extends BaseCommand {
  name = 'Add Entity';
  private entity: CADEntity;

  constructor(entity: CADEntity) {
    super();
    this.entity = entity;
  }

  execute(state: EditorState): Partial<EditorState> {
    const newEntities = new Map(state.entities);
    newEntities.set(this.entity.id, this.entity);
    
    return {
      entities: newEntities,
      selectedIds: new Set([this.entity.id])
    };
  }

  undo(state: EditorState): Partial<EditorState> {
    const newEntities = new Map(state.entities);
    newEntities.delete(this.entity.id);
    
    const newSelected = new Set(state.selectedIds);
    newSelected.delete(this.entity.id);
    
    return {
      entities: newEntities,
      selectedIds: newSelected
    };
  }
}
```

### 6.5 Tạo file: `src/lib/dxf-editor/commands/JoinCommand.ts`

```typescript
import { BaseCommand } from './Command';
import type { EditorState, Point2D, LineEntity } from '../types';

export class JoinCommand extends BaseCommand {
  name = 'Join Endpoints';
  
  private entity1Id: string;
  private vertex1Index: number;
  private entity2Id: string;
  private vertex2Index: number;
  private oldPosition1: Point2D | null = null;
  private oldPosition2: Point2D | null = null;
  private joinPoint: Point2D;

  constructor(
    entity1Id: string, 
    vertex1Index: number,
    entity2Id: string,
    vertex2Index: number,
    joinPoint: Point2D
  ) {
    super();
    this.entity1Id = entity1Id;
    this.vertex1Index = vertex1Index;
    this.entity2Id = entity2Id;
    this.vertex2Index = vertex2Index;
    this.joinPoint = joinPoint;
  }

  execute(state: EditorState): Partial<EditorState> {
    const entity1 = state.entities.get(this.entity1Id) as LineEntity;
    const entity2 = state.entities.get(this.entity2Id) as LineEntity;
    
    if (!entity1 || !entity2) return {};

    const newEntities = new Map(state.entities);

    // Store old positions
    this.oldPosition1 = this.vertex1Index === 0 ? { ...entity1.start } : { ...entity1.end };
    this.oldPosition2 = this.vertex2Index === 0 ? { ...entity2.start } : { ...entity2.end };

    // Move both endpoints to join point
    const updated1: LineEntity = {
      ...entity1,
      start: this.vertex1Index === 0 ? this.joinPoint : entity1.start,
      end: this.vertex1Index === 1 ? this.joinPoint : entity1.end
    };

    const updated2: LineEntity = {
      ...entity2,
      start: this.vertex2Index === 0 ? this.joinPoint : entity2.start,
      end: this.vertex2Index === 1 ? this.joinPoint : entity2.end
    };

    newEntities.set(this.entity1Id, updated1);
    newEntities.set(this.entity2Id, updated2);

    return { entities: newEntities };
  }

  undo(state: EditorState): Partial<EditorState> {
    if (!this.oldPosition1 || !this.oldPosition2) return {};

    const entity1 = state.entities.get(this.entity1Id) as LineEntity;
    const entity2 = state.entities.get(this.entity2Id) as LineEntity;
    
    if (!entity1 || !entity2) return {};

    const newEntities = new Map(state.entities);

    const restored1: LineEntity = {
      ...entity1,
      start: this.vertex1Index === 0 ? this.oldPosition1 : entity1.start,
      end: this.vertex1Index === 1 ? this.oldPosition1 : entity1.end
    };

    const restored2: LineEntity = {
      ...entity2,
      start: this.vertex2Index === 0 ? this.oldPosition2 : entity2.start,
      end: this.vertex2Index === 1 ? this.oldPosition2 : entity2.end
    };

    newEntities.set(this.entity1Id, restored1);
    newEntities.set(this.entity2Id, restored2);

    return { entities: newEntities };
  }
}
```

### 6.6 Tạo file: `src/lib/dxf-editor/commands/BatchCommand.ts`

```typescript
import { BaseCommand } from './Command';
import type { EditorState, Command } from '../types';

/**
 * Execute multiple commands as a single undoable action
 */
export class BatchCommand extends BaseCommand {
  name: string;
  private commands: Command[];

  constructor(name: string, commands: Command[]) {
    super();
    this.name = name;
    this.commands = commands;
  }

  execute(state: EditorState): Partial<EditorState> {
    let currentState = state;
    let updates: Partial<EditorState> = {};

    for (const cmd of this.commands) {
      const cmdUpdates = cmd.execute(currentState);
      updates = { ...updates, ...cmdUpdates };
      currentState = { ...currentState, ...cmdUpdates } as EditorState;
    }

    return updates;
  }

  undo(state: EditorState): Partial<EditorState> {
    let currentState = state;
    let updates: Partial<EditorState> = {};

    // Undo in reverse order
    for (let i = this.commands.length - 1; i >= 0; i--) {
      const cmdUpdates = this.commands[i].undo(currentState);
      updates = { ...updates, ...cmdUpdates };
      currentState = { ...currentState, ...cmdUpdates } as EditorState;
    }

    return updates;
  }
}
```

### 6.7 Tạo file: `src/lib/dxf-editor/commands/index.ts`

```typescript
export { BaseCommand } from './Command';
export { DeleteCommand } from './DeleteCommand';
export { MoveVertexCommand } from './MoveVertexCommand';
export { AddEntityCommand } from './AddEntityCommand';
export { JoinCommand } from './JoinCommand';
export { BatchCommand } from './BatchCommand';
```

---

## 7. Geometry Engine

### 7.1 Tạo file: `src/lib/dxf-editor/geometry/geometryUtils.ts`

```typescript
import type { Point2D, BoundingBox, CADEntity, LineEntity, ArcEntity } from '../types';

// ============================================
// DISTANCE CALCULATIONS
// ============================================

/**
 * Distance between two points
 */
export function distance(p1: Point2D, p2: Point2D): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Distance from point to line segment
 */
export function pointToSegmentDistance(point: Point2D, segStart: Point2D, segEnd: Point2D): number {
  const dx = segEnd.x - segStart.x;
  const dy = segEnd.y - segStart.y;
  const lengthSq = dx * dx + dy * dy;

  if (lengthSq === 0) {
    return distance(point, segStart);
  }

  // Project point onto line
  let t = ((point.x - segStart.x) * dx + (point.y - segStart.y) * dy) / lengthSq;
  t = Math.max(0, Math.min(1, t));

  const projection = {
    x: segStart.x + t * dx,
    y: segStart.y + t * dy
  };

  return distance(point, projection);
}

/**
 * Midpoint of two points
 */
export function midpoint(p1: Point2D, p2: Point2D): Point2D {
  return {
    x: (p1.x + p2.x) / 2,
    y: (p1.y + p2.y) / 2
  };
}

// ============================================
// BOUNDING BOX
// ============================================

/**
 * Get bounding box of entity
 */
export function getEntityBounds(entity: CADEntity): BoundingBox {
  switch (entity.type) {
    case 'LINE':
      return {
        minX: Math.min(entity.start.x, entity.end.x),
        minY: Math.min(entity.start.y, entity.end.y),
        maxX: Math.max(entity.start.x, entity.end.x),
        maxY: Math.max(entity.start.y, entity.end.y)
      };

    case 'CIRCLE':
      return {
        minX: entity.center.x - entity.radius,
        minY: entity.center.y - entity.radius,
        maxX: entity.center.x + entity.radius,
        maxY: entity.center.y + entity.radius
      };

    case 'ARC':
      // Simplified - actual arc bounds more complex
      return {
        minX: entity.center.x - entity.radius,
        minY: entity.center.y - entity.radius,
        maxX: entity.center.x + entity.radius,
        maxY: entity.center.y + entity.radius
      };

    case 'POLYLINE':
      let minX = Infinity, minY = Infinity;
      let maxX = -Infinity, maxY = -Infinity;
      
      for (const v of entity.vertices) {
        if (v.x < minX) minX = v.x;
        if (v.y < minY) minY = v.y;
        if (v.x > maxX) maxX = v.x;
        if (v.y > maxY) maxY = v.y;
      }
      
      return { minX, minY, maxX, maxY };

    default:
      return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
}

/**
 * Expand bounding box by margin
 */
export function expandBounds(bounds: BoundingBox, margin: number): BoundingBox {
  return {
    minX: bounds.minX - margin,
    minY: bounds.minY - margin,
    maxX: bounds.maxX + margin,
    maxY: bounds.maxY + margin
  };
}

/**
 * Check if point is inside bounding box
 */
export function pointInBounds(point: Point2D, bounds: BoundingBox): boolean {
  return point.x >= bounds.minX && point.x <= bounds.maxX &&
         point.y >= bounds.minY && point.y <= bounds.maxY;
}

/**
 * Check if two bounding boxes intersect
 */
export function boundsIntersect(a: BoundingBox, b: BoundingBox): boolean {
  return a.maxX >= b.minX && a.minX <= b.maxX &&
         a.maxY >= b.minY && a.minY <= b.maxY;
}

/**
 * Check if box A fully contains box B
 */
export function boundsContains(outer: BoundingBox, inner: BoundingBox): boolean {
  return inner.minX >= outer.minX && inner.maxX <= outer.maxX &&
         inner.minY >= outer.minY && inner.maxY <= outer.maxY;
}

// ============================================
// ENTITY ENDPOINTS
// ============================================

/**
 * Get endpoints of entity
 */
export function getEntityEndpoints(entity: CADEntity): Point2D[] {
  switch (entity.type) {
    case 'LINE':
      return [entity.start, entity.end];

    case 'ARC':
      return [
        getArcEndpoint(entity, entity.startAngle),
        getArcEndpoint(entity, entity.endAngle)
      ];

    case 'POLYLINE':
      if (entity.closed) return [];
      return [
        entity.vertices[0],
        entity.vertices[entity.vertices.length - 1]
      ];

    case 'CIRCLE':
      return []; // Circles have no endpoints

    default:
      return [];
  }
}

function getArcEndpoint(arc: ArcEntity, angle: number): Point2D {
  return {
    x: arc.center.x + arc.radius * Math.cos(angle),
    y: arc.center.y + arc.radius * Math.sin(angle)
  };
}

// ============================================
// LINE UTILITIES
// ============================================

/**
 * Check if two line segments are collinear
 */
export function areCollinear(line1: LineEntity, line2: LineEntity, tolerance: number): boolean {
  // Use cross product to check collinearity
  const v1 = { x: line1.end.x - line1.start.x, y: line1.end.y - line1.start.y };
  const v2 = { x: line2.start.x - line1.start.x, y: line2.start.y - line1.start.y };
  const v3 = { x: line2.end.x - line1.start.x, y: line2.end.y - line1.start.y };

  const cross1 = v1.x * v2.y - v1.y * v2.x;
  const cross2 = v1.x * v3.y - v1.y * v3.x;

  const len = Math.sqrt(v1.x * v1.x + v1.y * v1.y);
  if (len === 0) return false;

  return Math.abs(cross1) / len < tolerance && Math.abs(cross2) / len < tolerance;
}

/**
 * Check if two collinear segments overlap
 */
export function segmentsOverlap(line1: LineEntity, line2: LineEntity): boolean {
  const dx = line1.end.x - line1.start.x;
  const dy = line1.end.y - line1.start.y;
  const len = Math.sqrt(dx * dx + dy * dy);
  
  if (len === 0) return false;

  // Project onto line direction
  const project = (p: Point2D) =>
    ((p.x - line1.start.x) * dx + (p.y - line1.start.y) * dy) / len;

  const [t1a, t1b] = [0, len].sort((a, b) => a - b);
  const [t2a, t2b] = [project(line2.start), project(line2.end)].sort((a, b) => a - b);

  return t1b > t2a && t2b > t1a;
}

/**
 * Merge two collinear overlapping segments
 */
export function mergeCollinearSegments(line1: LineEntity, line2: LineEntity): LineEntity {
  const dx = line1.end.x - line1.start.x;
  const dy = line1.end.y - line1.start.y;
  const len = Math.sqrt(dx * dx + dy * dy);

  if (len === 0) return line1;

  const project = (p: Point2D) =>
    ((p.x - line1.start.x) * dx + (p.y - line1.start.y) * dy) / len;

  const points = [
    { t: 0, p: line1.start },
    { t: len, p: line1.end },
    { t: project(line2.start), p: line2.start },
    { t: project(line2.end), p: line2.end }
  ];

  points.sort((a, b) => a.t - b.t);

  return {
    ...line1,
    start: points[0].p,
    end: points[points.length - 1].p
  };
}

// ============================================
// COORDINATE TRANSFORMS
// ============================================

/**
 * Screen to world coordinates
 */
export function screenToWorld(
  screen: Point2D, 
  camera: { x: number; y: number; zoom: number }
): Point2D {
  return {
    x: screen.x / camera.zoom + camera.x,
    y: screen.y / camera.zoom + camera.y
  };
}

/**
 * World to screen coordinates
 */
export function worldToScreen(
  world: Point2D,
  camera: { x: number; y: number; zoom: number }
): Point2D {
  return {
    x: (world.x - camera.x) * camera.zoom,
    y: (world.y - camera.y) * camera.zoom
  };
}

/**
 * Normalize bounding box (ensure min < max)
 */
export function normalizeBounds(p1: Point2D, p2: Point2D): BoundingBox {
  return {
    minX: Math.min(p1.x, p2.x),
    minY: Math.min(p1.y, p2.y),
    maxX: Math.max(p1.x, p2.x),
    maxY: Math.max(p1.y, p2.y)
  };
}
```

### 7.2 Tạo file: `src/lib/dxf-editor/geometry/errorDetector.ts`

```typescript
import type { CADEntity, GeometryError, GapError, DanglingError, OverlapError, DuplicateError } from '../types';
import { detectGaps } from './gapDetector';
import { detectDanglingLines } from './danglingDetector';
import { detectOverlaps, detectDuplicates } from './overlapDetector';

/**
 * Detect all geometry errors in entities
 */
export function detectAllErrors(entities: CADEntity[], tolerance: number): GeometryError[] {
  const errors: GeometryError[] = [];

  // Detect gaps
  const gaps = detectGaps(entities, tolerance);
  errors.push(...gaps);

  // Detect dangling lines
  const danglers = detectDanglingLines(entities, tolerance);
  errors.push(...danglers);

  // Detect overlapping lines
  const overlaps = detectOverlaps(entities, tolerance);
  errors.push(...overlaps);

  // Detect duplicates
  const duplicates = detectDuplicates(entities, tolerance);
  errors.push(...duplicates);

  return errors;
}

/**
 * Get error statistics
 */
export function getErrorStats(errors: GeometryError[]): {
  total: number;
  gaps: number;
  dangling: number;
  overlaps: number;
  duplicates: number;
  autoFixable: number;
} {
  return {
    total: errors.length,
    gaps: errors.filter(e => e.type === 'gap').length,
    dangling: errors.filter(e => e.type === 'dangling').length,
    overlaps: errors.filter(e => e.type === 'overlap').length,
    duplicates: errors.filter(e => e.type === 'duplicate').length,
    autoFixable: errors.filter(e => e.autoFixable).length
  };
}
```

### 7.3 Tạo file: `src/lib/dxf-editor/geometry/gapDetector.ts`

```typescript
import RBush from 'rbush';
import { v4 as uuidv4 } from 'uuid';
import type { CADEntity, GapError, Point2D, LineEntity } from '../types';
import { distance, getEntityEndpoints } from './geometryUtils';

interface EndpointEntry {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  entityId: string;
  isStart: boolean;
  point: Point2D;
}

/**
 * Detect gaps (open contours) in entities
 */
export function detectGaps(entities: CADEntity[], tolerance: number): GapError[] {
  const gaps: GapError[] = [];
  
  // Build spatial index of all endpoints
  const tree = new RBush<EndpointEntry>();
  const endpoints: EndpointEntry[] = [];

  for (const entity of entities) {
    if (entity.type === 'CIRCLE') continue; // Skip circles (no endpoints)

    const pts = getEntityEndpoints(entity);
    pts.forEach((pt, idx) => {
      endpoints.push({
        minX: pt.x,
        minY: pt.y,
        maxX: pt.x,
        maxY: pt.y,
        entityId: entity.id,
        isStart: idx === 0,
        point: pt
      });
    });
  }

  tree.load(endpoints);

  // Group endpoints by snapped position
  const connections = new Map<string, EndpointEntry[]>();
  const snapKey = (p: Point2D) => 
    `${Math.round(p.x / tolerance)},${Math.round(p.y / tolerance)}`;

  endpoints.forEach(ep => {
    const key = snapKey(ep.point);
    if (!connections.has(key)) {
      connections.set(key, []);
    }
    connections.get(key)!.push(ep);
  });

  // Find degree-1 vertices (only connected to one segment)
  const processedPairs = new Set<string>();

  connections.forEach((eps, key) => {
    // Degree 1 means open end (gap)
    if (eps.length === 1) {
      const ep = eps[0];
      
      // Find nearest unconnected endpoint
      const searchRadius = tolerance * 20; // Search within 20x tolerance
      const nearby = findNearestEndpoint(ep.point, tree, ep.entityId, searchRadius);

      const gapDistance = nearby ? distance(ep.point, nearby.point) : Infinity;
      
      // Create unique pair ID to avoid duplicates
      if (nearby) {
        const pairId = [ep.entityId, nearby.entityId].sort().join('-');
        if (processedPairs.has(pairId)) return;
        processedPairs.add(pairId);
      }

      gaps.push({
        id: uuidv4(),
        type: 'gap',
        location: ep.point,
        distance: gapDistance,
        autoFixable: nearby !== null && gapDistance <= tolerance * 5,
        entityIds: nearby ? [ep.entityId, nearby.entityId] : [ep.entityId],
        endpoint1: {
          entityId: ep.entityId,
          isStart: ep.isStart,
          point: ep.point
        },
        endpoint2: nearby ? {
          entityId: nearby.entityId,
          isStart: nearby.isStart,
          point: nearby.point
        } : null
      });
    }
  });

  return gaps;
}

/**
 * Find nearest endpoint to a point, excluding same entity
 */
function findNearestEndpoint(
  point: Point2D,
  tree: RBush<EndpointEntry>,
  excludeEntityId: string,
  searchRadius: number
): EndpointEntry | null {
  const candidates = tree.search({
    minX: point.x - searchRadius,
    minY: point.y - searchRadius,
    maxX: point.x + searchRadius,
    maxY: point.y + searchRadius
  }).filter(c => c.entityId !== excludeEntityId);

  let nearest: EndpointEntry | null = null;
  let minDist = Infinity;

  for (const c of candidates) {
    const d = distance(point, c.point);
    if (d < minDist && d > 0.0001) { // Avoid same point
      minDist = d;
      nearest = c;
    }
  }

  return nearest;
}
```

### 7.4 Tạo file: `src/lib/dxf-editor/geometry/danglingDetector.ts`

```typescript
import { v4 as uuidv4 } from 'uuid';
import type { CADEntity, DanglingError, Point2D, LineEntity } from '../types';
import { distance, getEntityEndpoints } from './geometryUtils';

/**
 * Detect dangling lines (connected at one end only)
 */
export function detectDanglingLines(entities: CADEntity[], tolerance: number): DanglingError[] {
  const danglers: DanglingError[] = [];
  
  // Build connection map
  const connections = buildConnectionMap(entities, tolerance);

  for (const entity of entities) {
    if (entity.type !== 'LINE') continue;

    const line = entity as LineEntity;
    const startKey = snapKey(line.start, tolerance);
    const endKey = snapKey(line.end, tolerance);

    const startDegree = connections.get(startKey)?.length ?? 0;
    const endDegree = connections.get(endKey)?.length ?? 0;

    // Dangling: one end connected (degree > 1), other end free (degree = 1)
    if ((startDegree === 1 && endDegree > 1) || (endDegree === 1 && startDegree > 1)) {
      const freeEnd = startDegree === 1 ? line.start : line.end;
      const connectedEnd = startDegree === 1 ? line.end : line.start;

      danglers.push({
        id: uuidv4(),
        type: 'dangling',
        location: freeEnd,
        autoFixable: true, // Can always delete
        entityIds: [entity.id],
        freeEnd,
        connectedEnd
      });
    }
  }

  return danglers;
}

/**
 * Build map of endpoint connections
 */
function buildConnectionMap(
  entities: CADEntity[], 
  tolerance: number
): Map<string, string[]> {
  const connections = new Map<string, string[]>();

  for (const entity of entities) {
    const endpoints = getEntityEndpoints(entity);
    
    for (const pt of endpoints) {
      const key = snapKey(pt, tolerance);
      if (!connections.has(key)) {
        connections.set(key, []);
      }
      connections.get(key)!.push(entity.id);
    }
  }

  return connections;
}

function snapKey(p: Point2D, tolerance: number): string {
  return `${Math.round(p.x / tolerance)},${Math.round(p.y / tolerance)}`;
}
```

### 7.5 Tạo file: `src/lib/dxf-editor/geometry/overlapDetector.ts`

```typescript
import RBush from 'rbush';
import { v4 as uuidv4 } from 'uuid';
import type { CADEntity, OverlapError, DuplicateError, LineEntity, BoundingBox } from '../types';
import { distance, getEntityBounds, areCollinear, segmentsOverlap, mergeCollinearSegments } from './geometryUtils';

interface BBoxEntry {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  index: number;
  entityId: string;
}

/**
 * Detect overlapping collinear line segments
 */
export function detectOverlaps(entities: CADEntity[], tolerance: number): OverlapError[] {
  const overlaps: OverlapError[] = [];
  const lines = entities.filter(e => e.type === 'LINE') as LineEntity[];

  if (lines.length < 2) return overlaps;

  // Build spatial index
  const tree = new RBush<BBoxEntry>();
  const entries: BBoxEntry[] = lines.map((line, index) => {
    const bounds = getEntityBounds(line);
    return {
      ...bounds,
      index,
      entityId: line.id
    };
  });
  tree.load(entries);

  // Check pairs
  const processedPairs = new Set<string>();

  lines.forEach((line1, i) => {
    const searchBounds = expandBBox(getEntityBounds(line1), tolerance);
    const candidates = tree.search(searchBounds);

    for (const item of candidates) {
      if (item.index <= i) continue; // Avoid duplicate pairs

      const line2 = lines[item.index];
      const pairId = [line1.id, line2.id].sort().join('-');
      
      if (processedPairs.has(pairId)) continue;
      processedPairs.add(pairId);

      // Check collinearity
      if (areCollinear(line1, line2, tolerance)) {
        // Check overlap
        if (segmentsOverlap(line1, line2)) {
          const merged = mergeCollinearSegments(line1, line2);
          
          overlaps.push({
            id: uuidv4(),
            type: 'overlap',
            location: {
              x: (line1.start.x + line1.end.x + line2.start.x + line2.end.x) / 4,
              y: (line1.start.y + line1.end.y + line2.start.y + line2.end.y) / 4
            },
            autoFixable: true,
            entityIds: [line1.id, line2.id],
            mergeResult: merged
          });
        }
      }
    }
  });

  return overlaps;
}

/**
 * Detect duplicate entities (exact or near-exact match)
 */
export function detectDuplicates(entities: CADEntity[], tolerance: number): DuplicateError[] {
  const duplicates: DuplicateError[] = [];
  const lines = entities.filter(e => e.type === 'LINE') as LineEntity[];

  if (lines.length < 2) return duplicates;

  const processedPairs = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const line1 = lines[i];
      const line2 = lines[j];

      const pairId = [line1.id, line2.id].sort().join('-');
      if (processedPairs.has(pairId)) continue;
      processedPairs.add(pairId);

      // Check if endpoints match (either direction)
      const match1 = 
        distance(line1.start, line2.start) < tolerance &&
        distance(line1.end, line2.end) < tolerance;
      
      const match2 = 
        distance(line1.start, line2.end) < tolerance &&
        distance(line1.end, line2.start) < tolerance;

      if (match1 || match2) {
        duplicates.push({
          id: uuidv4(),
          type: 'duplicate',
          location: {
            x: (line1.start.x + line1.end.x) / 2,
            y: (line1.start.y + line1.end.y) / 2
          },
          autoFixable: true,
          entityIds: [line1.id, line2.id],
          keepEntityId: line1.id,
          removeEntityId: line2.id
        });
      }
    }
  }

  return duplicates;
}

function expandBBox(bbox: BoundingBox, margin: number): BoundingBox {
  return {
    minX: bbox.minX - margin,
    minY: bbox.minY - margin,
    maxX: bbox.maxX + margin,
    maxY: bbox.maxY + margin
  };
}
```

### 7.6 Tạo file: `src/lib/dxf-editor/geometry/index.ts`

```typescript
export * from './geometryUtils';
export * from './errorDetector';
export * from './gapDetector';
export * from './danglingDetector';
export * from './overlapDetector';
```

---

*Continued in Part 2...*
# DXF Repair Editor - Full Implementation Guide (Part 2)

*Continued from Part 1...*

---

## 8. Spatial Index

### 8.1 Tạo file: `src/lib/dxf-editor/geometry/spatialIndex.ts`

```typescript
import RBush from 'rbush';
import type { CADEntity, Point2D, BoundingBox, SpatialIndexItem } from '../types';
import { getEntityBounds, getEntityEndpoints, expandBounds } from './geometryUtils';

/**
 * Spatial index for efficient entity queries
 */
export class SpatialIndex {
  private entityTree: RBush<SpatialIndexItem>;
  private endpointTree: RBush<SpatialIndexItem>;

  constructor() {
    this.entityTree = new RBush();
    this.endpointTree = new RBush();
  }

  /**
   * Build index from entities
   */
  build(entities: CADEntity[]): void {
    this.clear();

    const entityItems: SpatialIndexItem[] = [];
    const endpointItems: SpatialIndexItem[] = [];

    for (const entity of entities) {
      // Add entity bounding box
      const bounds = getEntityBounds(entity);
      entityItems.push({
        ...bounds,
        entityId: entity.id,
        type: 'entity'
      });

      // Add endpoints
      const endpoints = getEntityEndpoints(entity);
      endpoints.forEach((pt, idx) => {
        endpointItems.push({
          minX: pt.x,
          minY: pt.y,
          maxX: pt.x,
          maxY: pt.y,
          entityId: entity.id,
          type: 'endpoint',
          data: { index: idx, point: pt }
        });
      });
    }

    this.entityTree.load(entityItems);
    this.endpointTree.load(endpointItems);
  }

  /**
   * Clear index
   */
  clear(): void {
    this.entityTree.clear();
    this.endpointTree.clear();
  }

  /**
   * Query entities in bounding box
   */
  queryEntities(bounds: BoundingBox): SpatialIndexItem[] {
    return this.entityTree.search(bounds);
  }

  /**
   * Query endpoints in bounding box
   */
  queryEndpoints(bounds: BoundingBox): SpatialIndexItem[] {
    return this.endpointTree.search(bounds);
  }

  /**
   * Query entities near a point
   */
  queryEntitiesNearPoint(point: Point2D, radius: number): SpatialIndexItem[] {
    const bounds: BoundingBox = {
      minX: point.x - radius,
      minY: point.y - radius,
      maxX: point.x + radius,
      maxY: point.y + radius
    };
    return this.entityTree.search(bounds);
  }

  /**
   * Query endpoints near a point
   */
  queryEndpointsNearPoint(point: Point2D, radius: number): SpatialIndexItem[] {
    const bounds: BoundingBox = {
      minX: point.x - radius,
      minY: point.y - radius,
      maxX: point.x + radius,
      maxY: point.y + radius
    };
    return this.endpointTree.search(bounds);
  }

  /**
   * Find nearest endpoint to a point
   */
  findNearestEndpoint(
    point: Point2D, 
    radius: number,
    excludeEntityId?: string
  ): { entityId: string; point: Point2D; distance: number } | null {
    const candidates = this.queryEndpointsNearPoint(point, radius);
    
    let nearest: { entityId: string; point: Point2D; distance: number } | null = null;
    let minDist = Infinity;

    for (const item of candidates) {
      if (excludeEntityId && item.entityId === excludeEntityId) continue;
      
      const pt = item.data.point as Point2D;
      const dx = pt.x - point.x;
      const dy = pt.y - point.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      
      if (dist < minDist) {
        minDist = dist;
        nearest = { entityId: item.entityId, point: pt, distance: dist };
      }
    }

    return nearest;
  }
}

// Singleton instance
let spatialIndexInstance: SpatialIndex | null = null;

export function getSpatialIndex(): SpatialIndex {
  if (!spatialIndexInstance) {
    spatialIndexInstance = new SpatialIndex();
  }
  return spatialIndexInstance;
}

export function rebuildSpatialIndex(entities: CADEntity[]): void {
  getSpatialIndex().build(entities);
}
```

---

## 9. Snap System

### 9.1 Tạo file: `src/lib/dxf-editor/snap/snapSystem.ts`

```typescript
import type { CADEntity, Point2D, SnapResult, SnapType, EditorSettings, Camera } from '../types';
import { distance, midpoint, getEntityEndpoints, pointToSegmentDistance } from '../geometry/geometryUtils';
import { getSpatialIndex } from '../geometry/spatialIndex';

/**
 * Find best snap point near cursor
 */
export function findSnapPoint(
  worldPos: Point2D,
  entities: Map<string, CADEntity>,
  settings: EditorSettings,
  camera: Camera,
  excludeEntityId?: string
): SnapResult | null {
  if (!settings.snapEnabled) return null;

  // Convert pixel tolerance to world units
  const toleranceWorld = settings.snapTolerance / camera.zoom;
  
  const candidates: SnapResult[] = [];
  const index = getSpatialIndex();

  // 1. Query nearby endpoints
  const nearbyEndpoints = index.queryEndpointsNearPoint(worldPos, toleranceWorld * 2);
  
  for (const item of nearbyEndpoints) {
    if (excludeEntityId && item.entityId === excludeEntityId) continue;
    
    const pt = item.data.point as Point2D;
    const dist = distance(worldPos, pt);
    
    if (dist <= toleranceWorld) {
      candidates.push({
        point: pt,
        type: 'endpoint',
        entityId: item.entityId,
        distance: dist
      });
    }
  }

  // 2. Check midpoints
  const nearbyEntities = index.queryEntitiesNearPoint(worldPos, toleranceWorld * 3);
  
  for (const item of nearbyEntities) {
    if (excludeEntityId && item.entityId === excludeEntityId) continue;
    
    const entity = entities.get(item.entityId);
    if (!entity) continue;

    // Midpoint for lines
    if (entity.type === 'LINE') {
      const mid = midpoint(entity.start, entity.end);
      const dist = distance(worldPos, mid);
      
      if (dist <= toleranceWorld) {
        candidates.push({
          point: mid,
          type: 'midpoint',
          entityId: entity.id,
          distance: dist
        });
      }
    }

    // Center for circles
    if (entity.type === 'CIRCLE' || entity.type === 'ARC') {
      const dist = distance(worldPos, entity.center);
      
      if (dist <= toleranceWorld) {
        candidates.push({
          point: entity.center,
          type: 'center',
          entityId: entity.id,
          distance: dist
        });
      }
    }

    // Nearest point on entity
    if (entity.type === 'LINE') {
      const nearestDist = pointToSegmentDistance(worldPos, entity.start, entity.end);
      
      if (nearestDist <= toleranceWorld && nearestDist > 0.1) {
        const nearest = projectPointOnLine(worldPos, entity.start, entity.end);
        candidates.push({
          point: nearest,
          type: 'nearest',
          entityId: entity.id,
          distance: nearestDist
        });
      }
    }
  }

  // 3. Grid snap (if enabled)
  if (settings.showGrid && settings.gridSize > 0) {
    const gridPoint = snapToGrid(worldPos, settings.gridSize);
    const dist = distance(worldPos, gridPoint);
    
    if (dist <= toleranceWorld) {
      candidates.push({
        point: gridPoint,
        type: 'grid',
        distance: dist
      });
    }
  }

  // Sort by priority and distance
  candidates.sort((a, b) => {
    const priorityA = getSnapPriority(a.type);
    const priorityB = getSnapPriority(b.type);
    
    if (priorityA !== priorityB) {
      return priorityA - priorityB;
    }
    return a.distance - b.distance;
  });

  return candidates[0] || null;
}

/**
 * Snap priority (lower = higher priority)
 */
function getSnapPriority(type: SnapType): number {
  switch (type) {
    case 'endpoint': return 1;
    case 'midpoint': return 2;
    case 'center': return 2;
    case 'intersection': return 3;
    case 'nearest': return 4;
    case 'grid': return 5;
    default: return 10;
  }
}

/**
 * Project point onto line
 */
function projectPointOnLine(point: Point2D, lineStart: Point2D, lineEnd: Point2D): Point2D {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const lengthSq = dx * dx + dy * dy;

  if (lengthSq === 0) return lineStart;

  let t = ((point.x - lineStart.x) * dx + (point.y - lineStart.y) * dy) / lengthSq;
  t = Math.max(0, Math.min(1, t));

  return {
    x: lineStart.x + t * dx,
    y: lineStart.y + t * dy
  };
}

/**
 * Snap to grid
 */
function snapToGrid(point: Point2D, gridSize: number): Point2D {
  return {
    x: Math.round(point.x / gridSize) * gridSize,
    y: Math.round(point.y / gridSize) * gridSize
  };
}

/**
 * Get snap indicator color
 */
export function getSnapColor(type: SnapType): string {
  switch (type) {
    case 'endpoint': return '#00FF00';   // Green
    case 'midpoint': return '#00FFFF';   // Cyan
    case 'center': return '#FF00FF';     // Magenta
    case 'intersection': return '#FFFF00'; // Yellow
    case 'nearest': return '#FFA500';    // Orange
    case 'grid': return '#808080';       // Gray
    default: return '#FFFFFF';
  }
}

/**
 * Get snap indicator label
 */
export function getSnapLabel(type: SnapType): string {
  switch (type) {
    case 'endpoint': return 'Endpoint';
    case 'midpoint': return 'Midpoint';
    case 'center': return 'Center';
    case 'intersection': return 'Intersection';
    case 'nearest': return 'Nearest';
    case 'grid': return 'Grid';
    default: return '';
  }
}
```

---

## 10. Canvas Rendering

### 10.1 Tạo file: `src/components/dxf-editor/EditorCanvas.tsx`

```typescript
import React, { useRef, useEffect, useCallback, useState } from 'react';
import { Stage, Layer, Line, Circle, Arc, Rect, Group, Text } from 'react-konva';
import type Konva from 'konva';
import { useEditorStore } from '@/lib/dxf-editor/store';
import { EntityRenderer } from './entities/EntityRenderer';
import { ErrorMarkers } from './overlays/ErrorMarkers';
import { SelectionHandles } from './overlays/SelectionHandles';
import { SnapIndicator } from './overlays/SnapIndicator';
import { SelectionBox } from './overlays/SelectionBox';
import { DrawingPreview } from './overlays/DrawingPreview';
import { screenToWorld, worldToScreen } from '@/lib/dxf-editor/geometry/geometryUtils';
import { findSnapPoint } from '@/lib/dxf-editor/snap/snapSystem';
import { rebuildSpatialIndex } from '@/lib/dxf-editor/geometry/spatialIndex';
import type { Point2D, ToolContext } from '@/lib/dxf-editor/types';

// Tool handlers (imported from tools)
import { useSelectTool } from './tools/useSelectTool';
import { useMoveTool } from './tools/useMoveTool';
import { useDrawLineTool } from './tools/useDrawLineTool';
import { useJoinTool } from './tools/useJoinTool';

interface EditorCanvasProps {
  width: number;
  height: number;
}

export function EditorCanvas({ width, height }: EditorCanvasProps) {
  const stageRef = useRef<Konva.Stage>(null);
  
  // Store state
  const entities = useEditorStore(s => s.entities);
  const selectedIds = useEditorStore(s => s.selectedIds);
  const errors = useEditorStore(s => s.errors);
  const camera = useEditorStore(s => s.camera);
  const activeTool = useEditorStore(s => s.activeTool);
  const settings = useEditorStore(s => s.settings);
  const currentSnap = useEditorStore(s => s.currentSnap);
  const selectionBox = useEditorStore(s => s.selectionBox);
  const drawingState = useEditorStore(s => s.drawingState);
  
  // Store actions
  const setCamera = useEditorStore(s => s.setCamera);
  const setCurrentSnap = useEditorStore(s => s.setCurrentSnap);
  
  // Tool hooks
  const selectTool = useSelectTool();
  const moveTool = useMoveTool();
  const drawLineTool = useDrawLineTool();
  const joinTool = useJoinTool();

  // Current tool handlers
  const getCurrentToolHandlers = useCallback(() => {
    switch (activeTool) {
      case 'select': return selectTool;
      case 'move': return moveTool;
      case 'drawLine': return drawLineTool;
      case 'join': return joinTool;
      default: return selectTool;
    }
  }, [activeTool, selectTool, moveTool, drawLineTool, joinTool]);

  // Rebuild spatial index when entities change
  useEffect(() => {
    rebuildSpatialIndex(Array.from(entities.values()));
  }, [entities]);

  // Convert mouse event to tool context
  const getToolContext = useCallback((e: Konva.KonvaEventObject<MouseEvent>): ToolContext => {
    const stage = e.target.getStage();
    if (!stage) {
      return {
        worldPos: { x: 0, y: 0 },
        screenPos: { x: 0, y: 0 },
        snap: null,
        shiftKey: false,
        ctrlKey: false,
        altKey: false
      };
    }

    const pointer = stage.getPointerPosition() || { x: 0, y: 0 };
    const worldPos = screenToWorld(pointer, camera);
    
    // Find snap point
    const snap = findSnapPoint(worldPos, entities, settings, camera);
    
    return {
      worldPos: snap?.point || worldPos,
      screenPos: pointer,
      snap,
      shiftKey: e.evt.shiftKey,
      ctrlKey: e.evt.ctrlKey,
      altKey: e.evt.altKey
    };
  }, [camera, entities, settings]);

  // Mouse handlers
  const handleMouseDown = useCallback((e: Konva.KonvaEventObject<MouseEvent>) => {
    // Ignore if clicking on stage background for pan
    if (e.target === e.target.getStage()) {
      return; // Let Konva handle pan
    }
    
    const ctx = getToolContext(e);
    getCurrentToolHandlers().onMouseDown?.(ctx, e);
  }, [getToolContext, getCurrentToolHandlers]);

  const handleMouseMove = useCallback((e: Konva.KonvaEventObject<MouseEvent>) => {
    const ctx = getToolContext(e);
    
    // Update snap indicator
    setCurrentSnap(ctx.snap);
    
    getCurrentToolHandlers().onMouseMove?.(ctx, e);
  }, [getToolContext, getCurrentToolHandlers, setCurrentSnap]);

  const handleMouseUp = useCallback((e: Konva.KonvaEventObject<MouseEvent>) => {
    const ctx = getToolContext(e);
    getCurrentToolHandlers().onMouseUp?.(ctx, e);
  }, [getToolContext, getCurrentToolHandlers]);

  const handleClick = useCallback((e: Konva.KonvaEventObject<MouseEvent>) => {
    const ctx = getToolContext(e);
    getCurrentToolHandlers().onClick?.(ctx, e);
  }, [getToolContext, getCurrentToolHandlers]);

  const handleDblClick = useCallback((e: Konva.KonvaEventObject<MouseEvent>) => {
    const ctx = getToolContext(e);
    getCurrentToolHandlers().onDoubleClick?.(ctx, e);
  }, [getToolContext, getCurrentToolHandlers]);

  // Zoom with mouse wheel
  const handleWheel = useCallback((e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    
    const stage = e.target.getStage();
    if (!stage) return;

    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    const zoomFactor = e.evt.deltaY > 0 ? 0.9 : 1.1;
    const newZoom = Math.max(0.1, Math.min(50, camera.zoom * zoomFactor));

    // Keep mouse point stationary during zoom
    const mouseWorldBefore = screenToWorld(pointer, camera);
    const newCamera = { ...camera, zoom: newZoom };
    const mouseWorldAfter = screenToWorld(pointer, newCamera);

    setCamera({
      x: camera.x + (mouseWorldBefore.x - mouseWorldAfter.x),
      y: camera.y + (mouseWorldBefore.y - mouseWorldAfter.y),
      zoom: newZoom
    });
  }, [camera, setCamera]);

  // Pan with drag
  const handleDragEnd = useCallback((e: Konva.KonvaEventObject<DragEvent>) => {
    if (e.target !== e.target.getStage()) return;
    
    const stage = e.target.getStage();
    if (!stage) return;

    setCamera({
      x: -stage.x() / camera.zoom,
      y: -stage.y() / camera.zoom
    });
  }, [camera.zoom, setCamera]);

  // Cursor style based on tool
  const getCursor = useCallback(() => {
    switch (activeTool) {
      case 'select': return 'default';
      case 'move': return 'move';
      case 'drawLine': return 'crosshair';
      case 'join': return 'pointer';
      case 'delete': return 'not-allowed';
      default: return 'default';
    }
  }, [activeTool]);

  return (
    <Stage
      ref={stageRef}
      width={width}
      height={height}
      draggable
      scaleX={camera.zoom}
      scaleY={camera.zoom}
      x={-camera.x * camera.zoom}
      y={-camera.y * camera.zoom}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onClick={handleClick}
      onDblClick={handleDblClick}
      onDragEnd={handleDragEnd}
      style={{ cursor: getCursor() }}
    >
      {/* Grid Layer (background) */}
      {settings.showGrid && (
        <Layer listening={false}>
          <GridPattern camera={camera} gridSize={settings.gridSize} />
        </Layer>
      )}

      {/* Entities Layer */}
      <Layer>
        {Array.from(entities.values()).map(entity => (
          <EntityRenderer
            key={entity.id}
            entity={entity}
            isSelected={selectedIds.has(entity.id)}
            camera={camera}
          />
        ))}
      </Layer>

      {/* Overlay Layer (interactive) */}
      <Layer>
        {/* Error markers */}
        <ErrorMarkers errors={errors} camera={camera} />

        {/* Selection handles (vertex editing) */}
        <SelectionHandles 
          selectedIds={selectedIds}
          entities={entities}
          camera={camera}
        />

        {/* Snap indicator */}
        {currentSnap && settings.snapEnabled && (
          <SnapIndicator snap={currentSnap} camera={camera} />
        )}

        {/* Selection box */}
        {selectionBox && (
          <SelectionBox box={selectionBox} camera={camera} />
        )}

        {/* Drawing preview */}
        {drawingState && (
          <DrawingPreview state={drawingState} camera={camera} />
        )}
      </Layer>
    </Stage>
  );
}

// Grid pattern component
function GridPattern({ camera, gridSize }: { camera: any; gridSize: number }) {
  // Simplified grid - render lines in visible area
  const lines: JSX.Element[] = [];
  const zoom = camera.zoom;
  
  // Skip if grid would be too dense
  if (gridSize * zoom < 10) return null;

  // Calculate visible area
  const visibleWidth = 2000 / zoom;
  const visibleHeight = 1500 / zoom;
  const startX = Math.floor(camera.x / gridSize) * gridSize;
  const startY = Math.floor(camera.y / gridSize) * gridSize;

  for (let x = startX; x < startX + visibleWidth; x += gridSize) {
    lines.push(
      <Line
        key={`v-${x}`}
        points={[x, startY, x, startY + visibleHeight]}
        stroke="#e0e0e0"
        strokeWidth={1 / zoom}
      />
    );
  }

  for (let y = startY; y < startY + visibleHeight; y += gridSize) {
    lines.push(
      <Line
        key={`h-${y}`}
        points={[startX, y, startX + visibleWidth, y]}
        stroke="#e0e0e0"
        strokeWidth={1 / zoom}
      />
    );
  }

  return <Group>{lines}</Group>;
}
```

### 10.2 Tạo file: `src/components/dxf-editor/entities/EntityRenderer.tsx`

```typescript
import React from 'react';
import { Line, Circle, Arc, Group } from 'react-konva';
import type { CADEntity, Camera } from '@/lib/dxf-editor/types';

interface EntityRendererProps {
  entity: CADEntity;
  isSelected: boolean;
  camera: Camera;
}

export const EntityRenderer = React.memo(function EntityRenderer({
  entity,
  isSelected,
  camera
}: EntityRendererProps) {
  const strokeColor = isSelected ? '#0066FF' : (entity.color || '#000000');
  const strokeWidth = (isSelected ? 2 : 1) / camera.zoom;
  const hitStrokeWidth = 10 / camera.zoom;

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
          perfectDrawEnabled={false}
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
          perfectDrawEnabled={false}
        />
      );

    case 'ARC':
      // Convert arc to path points
      const points = getArcPoints(entity.center, entity.radius, entity.startAngle, entity.endAngle);
      return (
        <Line
          id={entity.id}
          points={points}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          hitStrokeWidth={hitStrokeWidth}
          perfectDrawEnabled={false}
          tension={0}
        />
      );

    case 'POLYLINE':
      const polyPoints = entity.vertices.flatMap(v => [v.x, v.y]);
      return (
        <Line
          id={entity.id}
          points={polyPoints}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          hitStrokeWidth={hitStrokeWidth}
          closed={entity.closed}
          perfectDrawEnabled={false}
        />
      );

    default:
      return null;
  }
});

// Convert arc to polyline points for rendering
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
    points.push(
      center.x + radius * Math.cos(angle),
      center.y + radius * Math.sin(angle)
    );
  }
  
  return points;
}
```

### 10.3 Tạo file: `src/components/dxf-editor/overlays/ErrorMarkers.tsx`

```typescript
import React from 'react';
import { Circle, Group, Line, Text } from 'react-konva';
import type { GeometryError, Camera } from '@/lib/dxf-editor/types';
import { useEditorStore } from '@/lib/dxf-editor/store';

interface ErrorMarkersProps {
  errors: GeometryError[];
  camera: Camera;
}

const ERROR_COLORS = {
  gap: '#FF4444',
  dangling: '#FFCC00',
  overlap: '#FF8800',
  duplicate: '#FF00FF',
  'self-intersect': '#FF0000'
};

export function ErrorMarkers({ errors, camera }: ErrorMarkersProps) {
  const zoomToPoint = useEditorStore(s => s.zoomToPoint);
  const setSelection = useEditorStore(s => s.setSelection);

  const handleErrorClick = (error: GeometryError) => {
    // Navigate to error
    zoomToPoint(error.location);
    // Select involved entities
    setSelection(error.entityIds);
  };

  return (
    <Group>
      {errors.map((error, index) => {
        const color = ERROR_COLORS[error.type] || '#FF0000';
        const radius = 8 / camera.zoom;
        const strokeWidth = 2 / camera.zoom;

        return (
          <Group 
            key={error.id || index}
            onClick={() => handleErrorClick(error)}
            onTap={() => handleErrorClick(error)}
          >
            {/* Outer ring */}
            <Circle
              x={error.location.x}
              y={error.location.y}
              radius={radius}
              stroke={color}
              strokeWidth={strokeWidth}
              fill={`${color}40`}
            />

            {/* Inner dot */}
            <Circle
              x={error.location.x}
              y={error.location.y}
              radius={radius / 3}
              fill={color}
            />

            {/* Gap line indicator */}
            {error.type === 'gap' && error.endpoint2 && (
              <Line
                points={[
                  error.endpoint1.point.x,
                  error.endpoint1.point.y,
                  error.endpoint2.point.x,
                  error.endpoint2.point.y
                ]}
                stroke={color}
                strokeWidth={strokeWidth}
                dash={[4 / camera.zoom, 4 / camera.zoom]}
              />
            )}

            {/* Distance label for gaps */}
            {error.type === 'gap' && error.distance < Infinity && (
              <Text
                x={error.location.x + radius * 1.5}
                y={error.location.y - radius}
                text={`${error.distance.toFixed(2)}mm`}
                fontSize={10 / camera.zoom}
                fill={color}
              />
            )}
          </Group>
        );
      })}
    </Group>
  );
}
```

### 10.4 Tạo file: `src/components/dxf-editor/overlays/SelectionHandles.tsx`

```typescript
import React, { useCallback } from 'react';
import { Rect, Group, Circle } from 'react-konva';
import type { CADEntity, Camera, Point2D, LineEntity } from '@/lib/dxf-editor/types';
import { useEditorStore } from '@/lib/dxf-editor/store';
import { MoveVertexCommand } from '@/lib/dxf-editor/commands';
import { findSnapPoint } from '@/lib/dxf-editor/snap/snapSystem';

interface SelectionHandlesProps {
  selectedIds: Set<string>;
  entities: Map<string, CADEntity>;
  camera: Camera;
}

interface HandleInfo {
  x: number;
  y: number;
  entityId: string;
  vertexIndex: number;
}

export function SelectionHandles({ selectedIds, entities, camera }: SelectionHandlesProps) {
  const executeCommand = useEditorStore(s => s.executeCommand);
  const settings = useEditorStore(s => s.settings);
  const setCurrentSnap = useEditorStore(s => s.setCurrentSnap);

  // Collect all vertex handles
  const handles: HandleInfo[] = [];

  selectedIds.forEach(id => {
    const entity = entities.get(id);
    if (!entity) return;

    if (entity.type === 'LINE') {
      handles.push({
        ...entity.start,
        entityId: id,
        vertexIndex: 0
      });
      handles.push({
        ...entity.end,
        entityId: id,
        vertexIndex: 1
      });
    }

    if (entity.type === 'POLYLINE') {
      entity.vertices.forEach((v, idx) => {
        handles.push({
          ...v,
          entityId: id,
          vertexIndex: idx
        });
      });
    }

    if (entity.type === 'CIRCLE' || entity.type === 'ARC') {
      // Center handle
      handles.push({
        ...entity.center,
        entityId: id,
        vertexIndex: -1 // Special index for center
      });
    }
  });

  const handleSize = 6 / camera.zoom;

  const handleDragMove = useCallback((handle: HandleInfo, e: any) => {
    const newPos: Point2D = { x: e.target.x(), y: e.target.y() };
    
    // Find snap
    const snap = findSnapPoint(newPos, entities, settings, camera, handle.entityId);
    setCurrentSnap(snap);
    
    // Update position (preview only)
    if (snap) {
      e.target.x(snap.point.x);
      e.target.y(snap.point.y);
    }
  }, [entities, settings, camera, setCurrentSnap]);

  const handleDragEnd = useCallback((handle: HandleInfo, e: any) => {
    const newPos: Point2D = { x: e.target.x(), y: e.target.y() };
    
    // Find snap
    const snap = findSnapPoint(newPos, entities, settings, camera, handle.entityId);
    const finalPos = snap?.point || newPos;

    // Execute move command
    executeCommand(new MoveVertexCommand(
      handle.entityId,
      handle.vertexIndex,
      finalPos
    ));

    setCurrentSnap(null);
  }, [entities, settings, camera, executeCommand, setCurrentSnap]);

  return (
    <Group>
      {handles.map((handle, i) => (
        <Rect
          key={`${handle.entityId}-${handle.vertexIndex}-${i}`}
          x={handle.x - handleSize / 2}
          y={handle.y - handleSize / 2}
          width={handleSize}
          height={handleSize}
          fill="#0066FF"
          stroke="#FFFFFF"
          strokeWidth={1 / camera.zoom}
          draggable
          onDragMove={(e) => handleDragMove(handle, e)}
          onDragEnd={(e) => handleDragEnd(handle, e)}
        />
      ))}
    </Group>
  );
}
```

### 10.5 Tạo file: `src/components/dxf-editor/overlays/SnapIndicator.tsx`

```typescript
import React from 'react';
import { Circle, Line, Group, Text } from 'react-konva';
import type { SnapResult, Camera } from '@/lib/dxf-editor/types';
import { getSnapColor, getSnapLabel } from '@/lib/dxf-editor/snap/snapSystem';

interface SnapIndicatorProps {
  snap: SnapResult;
  camera: Camera;
}

export function SnapIndicator({ snap, camera }: SnapIndicatorProps) {
  const color = getSnapColor(snap.type);
  const label = getSnapLabel(snap.type);
  const size = 8 / camera.zoom;
  const strokeWidth = 1.5 / camera.zoom;

  return (
    <Group>
      {/* Crosshair */}
      <Line
        points={[
          snap.point.x - size, snap.point.y,
          snap.point.x + size, snap.point.y
        ]}
        stroke={color}
        strokeWidth={strokeWidth}
      />
      <Line
        points={[
          snap.point.x, snap.point.y - size,
          snap.point.x, snap.point.y + size
        ]}
        stroke={color}
        strokeWidth={strokeWidth}
      />

      {/* Diamond marker */}
      <Line
        points={[
          snap.point.x, snap.point.y - size / 2,
          snap.point.x + size / 2, snap.point.y,
          snap.point.x, snap.point.y + size / 2,
          snap.point.x - size / 2, snap.point.y,
          snap.point.x, snap.point.y - size / 2
        ]}
        stroke={color}
        strokeWidth={strokeWidth}
        closed
      />

      {/* Label */}
      <Text
        x={snap.point.x + size}
        y={snap.point.y - size * 1.5}
        text={label}
        fontSize={10 / camera.zoom}
        fill={color}
      />
    </Group>
  );
}
```

### 10.6 Tạo file: `src/components/dxf-editor/overlays/SelectionBox.tsx`

```typescript
import React from 'react';
import { Rect } from 'react-konva';
import type { Point2D, Camera } from '@/lib/dxf-editor/types';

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
    />
  );
}
```

### 10.7 Tạo file: `src/components/dxf-editor/overlays/DrawingPreview.tsx`

```typescript
import React from 'react';
import { Line, Circle, Group } from 'react-konva';
import type { DrawingState, Camera } from '@/lib/dxf-editor/types';

interface DrawingPreviewProps {
  state: DrawingState;
  camera: Camera;
}

export function DrawingPreview({ state, camera }: DrawingPreviewProps) {
  const strokeWidth = 1 / camera.zoom;

  if (state.tool === 'drawLine') {
    return (
      <Group>
        {/* Preview line */}
        <Line
          points={[
            state.startPoint.x,
            state.startPoint.y,
            state.currentPoint.x,
            state.currentPoint.y
          ]}
          stroke="#0066FF"
          strokeWidth={strokeWidth}
          dash={[5 / camera.zoom, 5 / camera.zoom]}
        />

        {/* Start point marker */}
        <Circle
          x={state.startPoint.x}
          y={state.startPoint.y}
          radius={4 / camera.zoom}
          fill="#0066FF"
        />

        {/* Current point marker */}
        <Circle
          x={state.currentPoint.x}
          y={state.currentPoint.y}
          radius={4 / camera.zoom}
          stroke="#0066FF"
          strokeWidth={strokeWidth}
        />
      </Group>
    );
  }

  return null;
}
```

---

## 11. Tools Implementation

### 11.1 Tạo file: `src/components/dxf-editor/tools/useSelectTool.ts`

```typescript
import { useCallback, useRef } from 'react';
import type { ToolContext, Point2D, BoundingBox } from '@/lib/dxf-editor/types';
import { useEditorStore } from '@/lib/dxf-editor/store';
import { DeleteCommand } from '@/lib/dxf-editor/commands';
import { getEntityBounds, boundsIntersect, boundsContains, normalizeBounds } from '@/lib/dxf-editor/geometry/geometryUtils';

export function useSelectTool() {
  const entities = useEditorStore(s => s.entities);
  const selectedIds = useEditorStore(s => s.selectedIds);
  const setSelection = useEditorStore(s => s.setSelection);
  const addToSelection = useEditorStore(s => s.addToSelection);
  const clearSelection = useEditorStore(s => s.clearSelection);
  const setSelectionBox = useEditorStore(s => s.setSelectionBox);
  const executeCommand = useEditorStore(s => s.executeCommand);

  const boxStartRef = useRef<Point2D | null>(null);

  const onClick = useCallback((ctx: ToolContext, e: any) => {
    const clickedId = e.target.id?.();
    
    if (clickedId && entities.has(clickedId)) {
      if (ctx.shiftKey) {
        // Add to selection
        if (selectedIds.has(clickedId)) {
          // Remove if already selected
          const newSelection = Array.from(selectedIds).filter(id => id !== clickedId);
          setSelection(newSelection);
        } else {
          addToSelection([clickedId]);
        }
      } else {
        // Single select
        setSelection([clickedId]);
      }
    } else {
      // Click on empty space
      if (!ctx.shiftKey) {
        clearSelection();
      }
    }
  }, [entities, selectedIds, setSelection, addToSelection, clearSelection]);

  const onMouseDown = useCallback((ctx: ToolContext, e: any) => {
    // Start box selection if clicking on stage
    if (e.target === e.target.getStage()) {
      boxStartRef.current = ctx.worldPos;
      setSelectionBox({ start: ctx.worldPos, end: ctx.worldPos });
    }
  }, [setSelectionBox]);

  const onMouseMove = useCallback((ctx: ToolContext, e: any) => {
    // Update box selection
    if (boxStartRef.current) {
      setSelectionBox({
        start: boxStartRef.current,
        end: ctx.worldPos
      });
    }
  }, [setSelectionBox]);

  const onMouseUp = useCallback((ctx: ToolContext, e: any) => {
    // Complete box selection
    if (boxStartRef.current) {
      const box = normalizeBounds(boxStartRef.current, ctx.worldPos);
      const isWindow = ctx.worldPos.x > boxStartRef.current.x;
      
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

      boxStartRef.current = null;
      setSelectionBox(null);
    }
  }, [entities, setSelection, addToSelection, setSelectionBox]);

  return {
    onClick,
    onMouseDown,
    onMouseMove,
    onMouseUp
  };
}
```

### 11.2 Tạo file: `src/components/dxf-editor/tools/useMoveTool.ts`

```typescript
import { useCallback, useRef } from 'react';
import type { ToolContext, Point2D } from '@/lib/dxf-editor/types';
import { useEditorStore } from '@/lib/dxf-editor/store';
import { MoveVertexCommand, BatchCommand } from '@/lib/dxf-editor/commands';

export function useMoveTool() {
  const entities = useEditorStore(s => s.entities);
  const selectedIds = useEditorStore(s => s.selectedIds);
  const executeCommand = useEditorStore(s => s.executeCommand);
  const setIsDragging = useEditorStore(s => s.setIsDragging);

  const dragStartRef = useRef<Point2D | null>(null);
  const originalPositionsRef = useRef<Map<string, any>>(new Map());

  const onMouseDown = useCallback((ctx: ToolContext, e: any) => {
    if (selectedIds.size === 0) return;

    dragStartRef.current = ctx.worldPos;
    setIsDragging(true);

    // Store original positions
    originalPositionsRef.current.clear();
    selectedIds.forEach(id => {
      const entity = entities.get(id);
      if (entity?.type === 'LINE') {
        originalPositionsRef.current.set(id, {
          start: { ...entity.start },
          end: { ...entity.end }
        });
      }
    });
  }, [entities, selectedIds, setIsDragging]);

  const onMouseMove = useCallback((ctx: ToolContext, e: any) => {
    // Preview move (optional - can implement real-time preview)
  }, []);

  const onMouseUp = useCallback((ctx: ToolContext, e: any) => {
    if (!dragStartRef.current || selectedIds.size === 0) {
      setIsDragging(false);
      return;
    }

    const dx = ctx.worldPos.x - dragStartRef.current.x;
    const dy = ctx.worldPos.y - dragStartRef.current.y;

    // Skip if no movement
    if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
      dragStartRef.current = null;
      setIsDragging(false);
      return;
    }

    // Create batch command for all selected entities
    const commands: MoveVertexCommand[] = [];

    selectedIds.forEach(id => {
      const entity = entities.get(id);
      const original = originalPositionsRef.current.get(id);
      
      if (entity?.type === 'LINE' && original) {
        // Move start
        commands.push(new MoveVertexCommand(id, 0, {
          x: original.start.x + dx,
          y: original.start.y + dy
        }));
        // Move end
        commands.push(new MoveVertexCommand(id, 1, {
          x: original.end.x + dx,
          y: original.end.y + dy
        }));
      }
    });

    if (commands.length > 0) {
      executeCommand(new BatchCommand('Move', commands));
    }

    dragStartRef.current = null;
    setIsDragging(false);
  }, [entities, selectedIds, executeCommand, setIsDragging]);

  return {
    onMouseDown,
    onMouseMove,
    onMouseUp
  };
}
```

### 11.3 Tạo file: `src/components/dxf-editor/tools/useDrawLineTool.ts`

```typescript
import { useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import type { ToolContext, LineEntity } from '@/lib/dxf-editor/types';
import { useEditorStore } from '@/lib/dxf-editor/store';
import { AddEntityCommand } from '@/lib/dxf-editor/commands';

export function useDrawLineTool() {
  const drawingState = useEditorStore(s => s.drawingState);
  const setDrawingState = useEditorStore(s => s.setDrawingState);
  const executeCommand = useEditorStore(s => s.executeCommand);

  const onClick = useCallback((ctx: ToolContext, e: any) => {
    if (!drawingState) {
      // Start drawing
      setDrawingState({
        tool: 'drawLine',
        startPoint: ctx.worldPos,
        currentPoint: ctx.worldPos
      });
    } else {
      // Complete line
      const newLine: LineEntity = {
        id: uuidv4(),
        type: 'LINE',
        start: drawingState.startPoint,
        end: ctx.worldPos,
        layer: '0',
        color: '#000000',
        visible: true,
        locked: false
      };

      // Check minimum length
      const dx = newLine.end.x - newLine.start.x;
      const dy = newLine.end.y - newLine.start.y;
      const length = Math.sqrt(dx * dx + dy * dy);

      if (length > 0.1) {
        executeCommand(new AddEntityCommand(newLine));
      }

      // Reset or continue drawing
      if (ctx.shiftKey) {
        // Continue from endpoint
        setDrawingState({
          tool: 'drawLine',
          startPoint: ctx.worldPos,
          currentPoint: ctx.worldPos
        });
      } else {
        setDrawingState(null);
      }
    }
  }, [drawingState, setDrawingState, executeCommand]);

  const onMouseMove = useCallback((ctx: ToolContext, e: any) => {
    if (drawingState) {
      setDrawingState({
        ...drawingState,
        currentPoint: ctx.worldPos
      });
    }
  }, [drawingState, setDrawingState]);

  const onDoubleClick = useCallback((ctx: ToolContext, e: any) => {
    // Complete drawing on double-click
    setDrawingState(null);
  }, [setDrawingState]);

  return {
    onClick,
    onMouseMove,
    onDoubleClick
  };
}
```

### 11.4 Tạo file: `src/components/dxf-editor/tools/useJoinTool.ts`

```typescript
import { useCallback, useRef } from 'react';
import type { ToolContext, Point2D, LineEntity } from '@/lib/dxf-editor/types';
import { useEditorStore } from '@/lib/dxf-editor/store';
import { JoinCommand } from '@/lib/dxf-editor/commands';
import { distance, getEntityEndpoints } from '@/lib/dxf-editor/geometry/geometryUtils';

interface SelectedEndpoint {
  entityId: string;
  vertexIndex: number;
  point: Point2D;
}

export function useJoinTool() {
  const entities = useEditorStore(s => s.entities);
  const settings = useEditorStore(s => s.settings);
  const camera = useEditorStore(s => s.camera);
  const executeCommand = useEditorStore(s => s.executeCommand);
  const setSelection = useEditorStore(s => s.setSelection);

  const firstEndpointRef = useRef<SelectedEndpoint | null>(null);

  const findNearestEndpoint = useCallback((pos: Point2D): SelectedEndpoint | null => {
    const toleranceWorld = settings.snapTolerance / camera.zoom;
    let nearest: SelectedEndpoint | null = null;
    let minDist = toleranceWorld;

    entities.forEach((entity, id) => {
      if (entity.type !== 'LINE') return;

      const line = entity as LineEntity;
      
      const dStart = distance(pos, line.start);
      if (dStart < minDist) {
        minDist = dStart;
        nearest = { entityId: id, vertexIndex: 0, point: line.start };
      }

      const dEnd = distance(pos, line.end);
      if (dEnd < minDist) {
        minDist = dEnd;
        nearest = { entityId: id, vertexIndex: 1, point: line.end };
      }
    });

    return nearest;
  }, [entities, settings, camera]);

  const onClick = useCallback((ctx: ToolContext, e: any) => {
    const endpoint = findNearestEndpoint(ctx.worldPos);
    
    if (!endpoint) {
      // No endpoint found, reset
      firstEndpointRef.current = null;
      setSelection([]);
      return;
    }

    if (!firstEndpointRef.current) {
      // Select first endpoint
      firstEndpointRef.current = endpoint;
      setSelection([endpoint.entityId]);
    } else {
      // Join with second endpoint
      if (firstEndpointRef.current.entityId === endpoint.entityId) {
        // Same entity, ignore
        return;
      }

      // Calculate join point (midpoint)
      const joinPoint: Point2D = {
        x: (firstEndpointRef.current.point.x + endpoint.point.x) / 2,
        y: (firstEndpointRef.current.point.y + endpoint.point.y) / 2
      };

      executeCommand(new JoinCommand(
        firstEndpointRef.current.entityId,
        firstEndpointRef.current.vertexIndex,
        endpoint.entityId,
        endpoint.vertexIndex,
        joinPoint
      ));

      // Reset
      firstEndpointRef.current = null;
      setSelection([]);
    }
  }, [findNearestEndpoint, executeCommand, setSelection]);

  return {
    onClick
  };
}
```

---

## 12. Error Panel

### 12.1 Tạo file: `src/components/dxf-editor/ErrorPanel.tsx`

```typescript
import React, { useMemo } from 'react';
import { useEditorStore } from '@/lib/dxf-editor/store';
import { getErrorStats } from '@/lib/dxf-editor/geometry/errorDetector';
import type { GeometryError, ErrorType } from '@/lib/dxf-editor/types';
import { autoFixAllGaps, autoFixAllDanglers, autoFixAllOverlaps, autoFixAll } from './autoFix';

const ERROR_ICONS: Record<ErrorType, string> = {
  gap: '⚡',
  dangling: '📍',
  overlap: '📐',
  duplicate: '📋',
  'self-intersect': '✖️'
};

const ERROR_LABELS: Record<ErrorType, string> = {
  gap: 'Gaps',
  dangling: 'Dangling Lines',
  overlap: 'Overlapping Lines',
  duplicate: 'Duplicates',
  'self-intersect': 'Self-intersections'
};

export function ErrorPanel() {
  const errors = useEditorStore(s => s.errors);
  const zoomToPoint = useEditorStore(s => s.zoomToPoint);
  const setSelection = useEditorStore(s => s.setSelection);
  const executeCommand = useEditorStore(s => s.executeCommand);
  const entities = useEditorStore(s => s.entities);
  const settings = useEditorStore(s => s.settings);

  const stats = useMemo(() => getErrorStats(errors), [errors]);

  // Group errors by type
  const groupedErrors = useMemo(() => {
    const groups: Record<ErrorType, GeometryError[]> = {
      gap: [],
      dangling: [],
      overlap: [],
      duplicate: [],
      'self-intersect': []
    };

    errors.forEach(error => {
      groups[error.type].push(error);
    });

    return groups;
  }, [errors]);

  const handleNavigate = (error: GeometryError) => {
    zoomToPoint(error.location);
    setSelection(error.entityIds);
  };

  const handleFixAll = () => {
    autoFixAll(errors, entities, settings, executeCommand);
  };

  const handleFixAllGaps = () => {
    autoFixAllGaps(groupedErrors.gap, executeCommand);
  };

  const handleFixAllDanglers = () => {
    autoFixAllDanglers(groupedErrors.dangling, executeCommand);
  };

  const handleFixAllOverlaps = () => {
    autoFixAllOverlaps(groupedErrors.overlap, entities, executeCommand);
  };

  if (stats.total === 0) {
    return (
      <div className="error-panel">
        <div className="error-panel-header">
          <h3>✅ No Errors</h3>
        </div>
        <div className="error-panel-content">
          <p className="no-errors-message">
            All geometry is valid. You can proceed to save.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="error-panel">
      <div className="error-panel-header">
        <h3>⚠️ Errors ({stats.total})</h3>
        <button 
          className="btn-auto-fix-all"
          onClick={handleFixAll}
          disabled={stats.autoFixable === 0}
        >
          Auto-Fix All ({stats.autoFixable})
        </button>
      </div>

      <div className="error-panel-content">
        {/* Gaps Section */}
        {groupedErrors.gap.length > 0 && (
          <ErrorSection
            type="gap"
            errors={groupedErrors.gap}
            onNavigate={handleNavigate}
            onFixAll={handleFixAllGaps}
          />
        )}

        {/* Dangling Section */}
        {groupedErrors.dangling.length > 0 && (
          <ErrorSection
            type="dangling"
            errors={groupedErrors.dangling}
            onNavigate={handleNavigate}
            onFixAll={handleFixAllDanglers}
          />
        )}

        {/* Overlaps Section */}
        {groupedErrors.overlap.length > 0 && (
          <ErrorSection
            type="overlap"
            errors={groupedErrors.overlap}
            onNavigate={handleNavigate}
            onFixAll={handleFixAllOverlaps}
          />
        )}

        {/* Duplicates Section */}
        {groupedErrors.duplicate.length > 0 && (
          <ErrorSection
            type="duplicate"
            errors={groupedErrors.duplicate}
            onNavigate={handleNavigate}
            onFixAll={() => {/* TODO */}}
          />
        )}
      </div>
    </div>
  );
}

interface ErrorSectionProps {
  type: ErrorType;
  errors: GeometryError[];
  onNavigate: (error: GeometryError) => void;
  onFixAll: () => void;
}

function ErrorSection({ type, errors, onNavigate, onFixAll }: ErrorSectionProps) {
  const autoFixable = errors.filter(e => e.autoFixable).length;

  return (
    <div className="error-section">
      <div className="error-section-header">
        <span className="error-section-title">
          {ERROR_ICONS[type]} {ERROR_LABELS[type]} ({errors.length})
        </span>
        <button 
          className="btn-fix-section"
          onClick={onFixAll}
          disabled={autoFixable === 0}
        >
          Fix All
        </button>
      </div>

      <ul className="error-list">
        {errors.slice(0, 10).map((error, index) => (
          <ErrorItem 
            key={error.id || index}
            error={error}
            onNavigate={() => onNavigate(error)}
          />
        ))}
        {errors.length > 10 && (
          <li className="error-item-more">
            ... and {errors.length - 10} more
          </li>
        )}
      </ul>
    </div>
  );
}

interface ErrorItemProps {
  error: GeometryError;
  onNavigate: () => void;
}

function ErrorItem({ error, onNavigate }: ErrorItemProps) {
  const getDescription = () => {
    switch (error.type) {
      case 'gap':
        return `Gap ${error.distance.toFixed(2)}mm at (${error.location.x.toFixed(1)}, ${error.location.y.toFixed(1)})`;
      case 'dangling':
        return `Dangling line at (${error.location.x.toFixed(1)}, ${error.location.y.toFixed(1)})`;
      case 'overlap':
        return `Overlapping lines`;
      case 'duplicate':
        return `Duplicate entities`;
      default:
        return `Error at (${error.location.x.toFixed(1)}, ${error.location.y.toFixed(1)})`;
    }
  };

  return (
    <li className="error-item">
      <span className="error-description">{getDescription()}</span>
      <div className="error-actions">
        <button 
          className="btn-navigate"
          onClick={onNavigate}
          title="Navigate to error"
        >
          →
        </button>
        {error.autoFixable && (
          <span className="auto-fixable-badge" title="Can be auto-fixed">
            ✓
          </span>
        )}
      </div>
    </li>
  );
}
```

---

## 13. Auto-Fix System

### 13.1 Tạo file: `src/components/dxf-editor/autoFix.ts`

```typescript
import type { 
  GeometryError, 
  GapError, 
  DanglingError, 
  OverlapError,
  DuplicateError,
  CADEntity,
  LineEntity,
  EditorSettings,
  Command
} from '@/lib/dxf-editor/types';
import { 
  JoinCommand, 
  DeleteCommand, 
  BatchCommand,
  AddEntityCommand 
} from '@/lib/dxf-editor/commands';
import { midpoint } from '@/lib/dxf-editor/geometry/geometryUtils';

/**
 * Auto-fix all fixable errors
 */
export function autoFixAll(
  errors: GeometryError[],
  entities: Map<string, CADEntity>,
  settings: EditorSettings,
  executeCommand: (cmd: Command) => void
): void {
  const commands: Command[] = [];

  // Fix gaps
  const gaps = errors.filter(e => e.type === 'gap' && e.autoFixable) as GapError[];
  for (const gap of gaps) {
    const cmd = createGapFixCommand(gap);
    if (cmd) commands.push(cmd);
  }

  // Fix danglers
  const danglers = errors.filter(e => e.type === 'dangling' && e.autoFixable) as DanglingError[];
  if (danglers.length > 0) {
    commands.push(new DeleteCommand(danglers.map(d => d.entityIds[0])));
  }

  // Fix overlaps
  const overlaps = errors.filter(e => e.type === 'overlap' && e.autoFixable) as OverlapError[];
  for (const overlap of overlaps) {
    const cmd = createOverlapFixCommand(overlap, entities);
    if (cmd) commands.push(cmd);
  }

  // Fix duplicates
  const duplicates = errors.filter(e => e.type === 'duplicate' && e.autoFixable) as DuplicateError[];
  if (duplicates.length > 0) {
    commands.push(new DeleteCommand(duplicates.map(d => d.removeEntityId)));
  }

  if (commands.length > 0) {
    executeCommand(new BatchCommand('Auto-Fix All', commands));
  }
}

/**
 * Auto-fix all gaps
 */
export function autoFixAllGaps(
  gaps: GapError[],
  executeCommand: (cmd: Command) => void
): void {
  const commands: Command[] = [];

  for (const gap of gaps) {
    if (!gap.autoFixable || !gap.endpoint2) continue;
    const cmd = createGapFixCommand(gap);
    if (cmd) commands.push(cmd);
  }

  if (commands.length > 0) {
    executeCommand(new BatchCommand('Fix All Gaps', commands));
  }
}

/**
 * Auto-fix all dangling lines
 */
export function autoFixAllDanglers(
  danglers: DanglingError[],
  executeCommand: (cmd: Command) => void
): void {
  if (danglers.length === 0) return;

  const idsToDelete = danglers
    .filter(d => d.autoFixable)
    .map(d => d.entityIds[0]);

  if (idsToDelete.length > 0) {
    executeCommand(new DeleteCommand(idsToDelete));
  }
}

/**
 * Auto-fix all overlapping lines
 */
export function autoFixAllOverlaps(
  overlaps: OverlapError[],
  entities: Map<string, CADEntity>,
  executeCommand: (cmd: Command) => void
): void {
  const commands: Command[] = [];

  for (const overlap of overlaps) {
    if (!overlap.autoFixable) continue;
    const cmd = createOverlapFixCommand(overlap, entities);
    if (cmd) commands.push(cmd);
  }

  if (commands.length > 0) {
    executeCommand(new BatchCommand('Fix All Overlaps', commands));
  }
}

/**
 * Create command to fix a gap
 */
function createGapFixCommand(gap: GapError): JoinCommand | null {
  if (!gap.endpoint2) return null;

  const joinPoint = midpoint(gap.endpoint1.point, gap.endpoint2.point);

  return new JoinCommand(
    gap.endpoint1.entityId,
    gap.endpoint1.isStart ? 0 : 1,
    gap.endpoint2.entityId,
    gap.endpoint2.isStart ? 0 : 1,
    joinPoint
  );
}

/**
 * Create command to fix overlap (merge lines)
 */
function createOverlapFixCommand(
  overlap: OverlapError,
  entities: Map<string, CADEntity>
): BatchCommand | null {
  const [id1, id2] = overlap.entityIds;
  
  // Delete both original lines and add merged
  const deleteCmd = new DeleteCommand([id1, id2]);
  const addCmd = new AddEntityCommand({
    ...overlap.mergeResult,
    id: overlap.mergeResult.id // Use the pre-generated ID
  });

  return new BatchCommand('Merge Overlap', [deleteCmd, addCmd]);
}
```

---

## 14. Keyboard Shortcuts

### 14.1 Tạo file: `src/components/dxf-editor/useKeyboardShortcuts.ts`

```typescript
import { useEffect, useCallback } from 'react';
import { useEditorStore } from '@/lib/dxf-editor/store';
import { DeleteCommand } from '@/lib/dxf-editor/commands';

export function useKeyboardShortcuts() {
  const selectedIds = useEditorStore(s => s.selectedIds);
  const errors = useEditorStore(s => s.errors);
  const setActiveTool = useEditorStore(s => s.setActiveTool);
  const setSelection = useEditorStore(s => s.setSelection);
  const clearSelection = useEditorStore(s => s.clearSelection);
  const selectAll = useEditorStore(s => s.selectAll);
  const executeCommand = useEditorStore(s => s.executeCommand);
  const undo = useEditorStore(s => s.undo);
  const redo = useEditorStore(s => s.redo);
  const canUndo = useEditorStore(s => s.canUndo);
  const canRedo = useEditorStore(s => s.canRedo);
  const toggleSnap = useEditorStore(s => s.toggleSnap);
  const zoomToFit = useEditorStore(s => s.zoomToFit);
  const zoomToPoint = useEditorStore(s => s.zoomToPoint);
  const setDrawingState = useEditorStore(s => s.setDrawingState);

  // Track current error index for navigation
  let currentErrorIndex = -1;

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    // Ignore if typing in input
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
      return;
    }

    const key = e.key.toLowerCase();

    // Tool shortcuts
    if (key === 'v' || key === 'escape') {
      e.preventDefault();
      setActiveTool('select');
      setDrawingState(null);
      return;
    }

    if (key === 'm') {
      e.preventDefault();
      setActiveTool('move');
      return;
    }

    if (key === 'l') {
      e.preventDefault();
      setActiveTool('drawLine');
      return;
    }

    if (key === 'j') {
      e.preventDefault();
      setActiveTool('join');
      return;
    }

    // Delete
    if (key === 'delete' || key === 'backspace') {
      e.preventDefault();
      if (selectedIds.size > 0) {
        executeCommand(new DeleteCommand(Array.from(selectedIds)));
      }
      return;
    }

    // Undo/Redo
    if (e.ctrlKey || e.metaKey) {
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (canUndo()) undo();
        return;
      }
      if (key === 'z' && e.shiftKey) {
        e.preventDefault();
        if (canRedo()) redo();
        return;
      }
      if (key === 'y') {
        e.preventDefault();
        if (canRedo()) redo();
        return;
      }
      if (key === 'a') {
        e.preventDefault();
        selectAll();
        return;
      }
      if (key === '0') {
        e.preventDefault();
        zoomToFit();
        return;
      }
    }

    // Navigate errors
    if (key === 'n') {
      e.preventDefault();
      if (errors.length > 0) {
        currentErrorIndex = (currentErrorIndex + 1) % errors.length;
        const error = errors[currentErrorIndex];
        zoomToPoint(error.location);
        setSelection(error.entityIds);
      }
      return;
    }

    // Previous error
    if (key === 'p') {
      e.preventDefault();
      if (errors.length > 0) {
        currentErrorIndex = currentErrorIndex <= 0 ? errors.length - 1 : currentErrorIndex - 1;
        const error = errors[currentErrorIndex];
        zoomToPoint(error.location);
        setSelection(error.entityIds);
      }
      return;
    }

    // Toggle snap
    if (key === 'f3') {
      e.preventDefault();
      toggleSnap();
      return;
    }

    // Deselect all
    if (key === 'd' && e.ctrlKey) {
      e.preventDefault();
      clearSelection();
      return;
    }
  }, [
    selectedIds, errors, setActiveTool, setSelection, clearSelection, selectAll,
    executeCommand, undo, redo, canUndo, canRedo, toggleSnap, zoomToFit, 
    zoomToPoint, setDrawingState
  ]);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);
}
```

---

## 15. Main Editor Component

### 15.1 Tạo file: `src/components/dxf-editor/DxfRepairEditor.tsx`

```typescript
import React, { useEffect, useCallback, useState } from 'react';
import { useEditorStore } from '@/lib/dxf-editor/store';
import { EditorCanvas } from './EditorCanvas';
import { EditorToolbar } from './EditorToolbar';
import { ErrorPanel } from './ErrorPanel';
import { StatusBar } from './StatusBar';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';
import { convertFromDxfParser } from './utils/convertEntities';
import type { DxfRepairEditorProps, CADEntity } from '@/lib/dxf-editor/types';
import './styles/editor.css';

export function DxfRepairEditor({
  initialEntities,
  onSave,
  onCancel,
  width = 800,
  height = 600
}: DxfRepairEditorProps) {
  const [canvasSize, setCanvasSize] = useState({ width, height });
  
  // Store actions
  const setEntities = useEditorStore(s => s.setEntities);
  const getEntitiesArray = useEditorStore(s => s.getEntitiesArray);
  const errors = useEditorStore(s => s.errors);
  const reset = useEditorStore(s => s.reset);
  const zoomToFit = useEditorStore(s => s.zoomToFit);

  // Initialize keyboard shortcuts
  useKeyboardShortcuts();

  // Load initial entities
  useEffect(() => {
    setEntities(initialEntities);
    // Zoom to fit after loading
    setTimeout(() => zoomToFit(), 100);
    
    // Cleanup on unmount
    return () => reset();
  }, [initialEntities, setEntities, zoomToFit, reset]);

  // Handle window resize
  useEffect(() => {
    const handleResize = () => {
      const container = document.querySelector('.editor-canvas-container');
      if (container) {
        const rect = container.getBoundingClientRect();
        setCanvasSize({
          width: rect.width,
          height: rect.height
        });
      }
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Handle save
  const handleSave = useCallback(() => {
    const entities = getEntitiesArray();
    onSave(entities);
  }, [getEntitiesArray, onSave]);

  // Check if can save (no errors)
  const canSave = errors.length === 0;

  return (
    <div className="dxf-repair-editor">
      {/* Header */}
      <div className="editor-header">
        <h2>DXF Repair Editor</h2>
        <div className="header-actions">
          <button 
            className="btn-cancel"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button 
            className="btn-save"
            onClick={handleSave}
            disabled={!canSave}
            title={canSave ? 'Save and continue' : 'Fix all errors before saving'}
          >
            Save & Continue
          </button>
        </div>
      </div>

      {/* Toolbar */}
      <EditorToolbar />

      {/* Main content */}
      <div className="editor-content">
        {/* Canvas container */}
        <div className="editor-canvas-container">
          <EditorCanvas 
            width={canvasSize.width} 
            height={canvasSize.height} 
          />
        </div>

        {/* Error panel (right side) */}
        <ErrorPanel />
      </div>

      {/* Status bar */}
      <StatusBar />
    </div>
  );
}

export default DxfRepairEditor;
```

### 15.2 Tạo file: `src/components/dxf-editor/EditorToolbar.tsx`

```typescript
import React from 'react';
import { useEditorStore } from '@/lib/dxf-editor/store';
import type { ToolType } from '@/lib/dxf-editor/types';

const TOOLS: Array<{ type: ToolType; label: string; icon: string; shortcut: string }> = [
  { type: 'select', label: 'Select', icon: '⬚', shortcut: 'V' },
  { type: 'move', label: 'Move', icon: '✥', shortcut: 'M' },
  { type: 'drawLine', label: 'Draw Line', icon: '╱', shortcut: 'L' },
  { type: 'join', label: 'Join', icon: '⊕', shortcut: 'J' },
  { type: 'delete', label: 'Delete', icon: '✕', shortcut: 'Del' }
];

export function EditorToolbar() {
  const activeTool = useEditorStore(s => s.activeTool);
  const setActiveTool = useEditorStore(s => s.setActiveTool);
  const settings = useEditorStore(s => s.settings);
  const toggleSnap = useEditorStore(s => s.toggleSnap);
  const undo = useEditorStore(s => s.undo);
  const redo = useEditorStore(s => s.redo);
  const canUndo = useEditorStore(s => s.canUndo);
  const canRedo = useEditorStore(s => s.canRedo);
  const zoomToFit = useEditorStore(s => s.zoomToFit);

  return (
    <div className="editor-toolbar">
      {/* Tools */}
      <div className="toolbar-group">
        {TOOLS.map(tool => (
          <button
            key={tool.type}
            className={`toolbar-btn ${activeTool === tool.type ? 'active' : ''}`}
            onClick={() => setActiveTool(tool.type)}
            title={`${tool.label} (${tool.shortcut})`}
          >
            <span className="tool-icon">{tool.icon}</span>
            <span className="tool-label">{tool.label}</span>
          </button>
        ))}
      </div>

      <div className="toolbar-separator" />

      {/* Undo/Redo */}
      <div className="toolbar-group">
        <button
          className="toolbar-btn"
          onClick={() => undo()}
          disabled={!canUndo()}
          title="Undo (Ctrl+Z)"
        >
          ↶ Undo
        </button>
        <button
          className="toolbar-btn"
          onClick={() => redo()}
          disabled={!canRedo()}
          title="Redo (Ctrl+Y)"
        >
          ↷ Redo
        </button>
      </div>

      <div className="toolbar-separator" />

      {/* View */}
      <div className="toolbar-group">
        <button
          className="toolbar-btn"
          onClick={() => zoomToFit()}
          title="Zoom to Fit (Ctrl+0)"
        >
          ⊡ Fit
        </button>
        <button
          className={`toolbar-btn ${settings.snapEnabled ? 'active' : ''}`}
          onClick={toggleSnap}
          title="Toggle Snap (F3)"
        >
          ⊙ Snap
        </button>
      </div>
    </div>
  );
}
```

### 15.3 Tạo file: `src/components/dxf-editor/StatusBar.tsx`

```typescript
import React from 'react';
import { useEditorStore } from '@/lib/dxf-editor/store';

export function StatusBar() {
  const entities = useEditorStore(s => s.entities);
  const selectedIds = useEditorStore(s => s.selectedIds);
  const errors = useEditorStore(s => s.errors);
  const activeTool = useEditorStore(s => s.activeTool);
  const settings = useEditorStore(s => s.settings);
  const camera = useEditorStore(s => s.camera);
  const currentSnap = useEditorStore(s => s.currentSnap);

  const toolLabels: Record<string, string> = {
    select: 'Select',
    move: 'Move',
    drawLine: 'Draw Line',
    join: 'Join',
    delete: 'Delete'
  };

  return (
    <div className="editor-status-bar">
      <span className="status-item">
        Tool: <strong>{toolLabels[activeTool]}</strong>
      </span>
      
      <span className="status-item">
        Snap: <strong>{settings.snapEnabled ? 'ON' : 'OFF'}</strong>
        {currentSnap && ` (${currentSnap.type})`}
      </span>
      
      <span className="status-item">
        Entities: <strong>{entities.size}</strong>
      </span>
      
      <span className="status-item">
        Selected: <strong>{selectedIds.size}</strong>
      </span>
      
      <span className={`status-item ${errors.length > 0 ? 'status-error' : 'status-ok'}`}>
        Errors: <strong>{errors.length}</strong>
      </span>
      
      <span className="status-item">
        Zoom: <strong>{(camera.zoom * 100).toFixed(0)}%</strong>
      </span>
    </div>
  );
}
```

---

## 16. Integration

### 16.1 Tạo file: `src/components/dxf-editor/utils/convertEntities.ts`

```typescript
import { v4 as uuidv4 } from 'uuid';
import type { CADEntity, LineEntity, ArcEntity, CircleEntity, PolylineEntity, DxfParserEntity } from '@/lib/dxf-editor/types';

/**
 * Convert entities from dxf-parser format to editor format
 */
export function convertFromDxfParser(dxfEntities: DxfParserEntity[]): CADEntity[] {
  const entities: CADEntity[] = [];

  for (const dxf of dxfEntities) {
    const converted = convertEntity(dxf);
    if (converted) {
      entities.push(converted);
    }
  }

  return entities;
}

function convertEntity(dxf: DxfParserEntity): CADEntity | null {
  const base = {
    id: dxf.handle || uuidv4(),
    layer: dxf.layer || '0',
    color: getColor(dxf.color),
    visible: true,
    locked: false
  };

  switch (dxf.type) {
    case 'LINE':
      if (!dxf.vertices || dxf.vertices.length < 2) return null;
      return {
        ...base,
        type: 'LINE',
        start: { x: dxf.vertices[0].x, y: dxf.vertices[0].y },
        end: { x: dxf.vertices[1].x, y: dxf.vertices[1].y }
      } as LineEntity;

    case 'CIRCLE':
      if (!dxf.center || !dxf.radius) return null;
      return {
        ...base,
        type: 'CIRCLE',
        center: { x: dxf.center.x, y: dxf.center.y },
        radius: dxf.radius
      } as CircleEntity;

    case 'ARC':
      if (!dxf.center || !dxf.radius) return null;
      return {
        ...base,
        type: 'ARC',
        center: { x: dxf.center.x, y: dxf.center.y },
        radius: dxf.radius,
        startAngle: (dxf.startAngle || 0) * Math.PI / 180,
        endAngle: (dxf.endAngle || 360) * Math.PI / 180
      } as ArcEntity;

    case 'LWPOLYLINE':
    case 'POLYLINE':
      if (!dxf.vertices || dxf.vertices.length < 2) return null;
      return {
        ...base,
        type: 'POLYLINE',
        vertices: dxf.vertices.map(v => ({ x: v.x, y: v.y })),
        closed: dxf.shape || false
      } as PolylineEntity;

    default:
      return null;
  }
}

function getColor(colorIndex?: number): string {
  // AutoCAD color index to hex
  const colors: Record<number, string> = {
    1: '#FF0000',   // Red
    2: '#FFFF00',   // Yellow
    3: '#00FF00',   // Green
    4: '#00FFFF',   // Cyan
    5: '#0000FF',   // Blue
    6: '#FF00FF',   // Magenta
    7: '#000000',   // White/Black
    8: '#808080',   // Gray
    9: '#C0C0C0'    // Light Gray
  };

  return colors[colorIndex || 7] || '#000000';
}

/**
 * Convert editor entities back to format suitable for downstream processing
 */
export function convertToProcessingFormat(entities: CADEntity[]): any[] {
  return entities.map(entity => {
    switch (entity.type) {
      case 'LINE':
        return {
          type: 'LINE',
          vertices: [
            { x: entity.start.x, y: entity.start.y },
            { x: entity.end.x, y: entity.end.y }
          ],
          layer: entity.layer
        };
      case 'CIRCLE':
        return {
          type: 'CIRCLE',
          center: entity.center,
          radius: entity.radius,
          layer: entity.layer
        };
      case 'ARC':
        return {
          type: 'ARC',
          center: entity.center,
          radius: entity.radius,
          startAngle: entity.startAngle * 180 / Math.PI,
          endAngle: entity.endAngle * 180 / Math.PI,
          layer: entity.layer
        };
      case 'POLYLINE':
        return {
          type: 'POLYLINE',
          vertices: entity.vertices,
          closed: entity.closed,
          layer: entity.layer
        };
      default:
        return entity;
    }
  });
}
```

### 16.2 Integration với Upload Flow

```typescript
// Trong component xử lý upload

import { DxfRepairEditor } from '@/components/dxf-editor';
import { convertFromDxfParser } from '@/components/dxf-editor/utils/convertEntities';
import { detectAllErrors } from '@/lib/dxf-editor/geometry/errorDetector';

// State
const [showEditor, setShowEditor] = useState(false);
const [editorEntities, setEditorEntities] = useState<CADEntity[]>([]);

// After parsing DXF
const handleDxfParsed = (dxfEntities: DxfParserEntity[]) => {
  // Convert to editor format
  const entities = convertFromDxfParser(dxfEntities);
  
  // Check for errors
  const errors = detectAllErrors(entities, 0.5);
  
  if (errors.length > 0) {
    // Has errors - show editor
    setEditorEntities(entities);
    setShowEditor(true);
  } else {
    // No errors - continue normal flow
    continueProcessing(entities);
  }
};

// Render
{showEditor && (
  <DxfRepairEditor
    initialEntities={editorEntities}
    onSave={(fixedEntities) => {
      setShowEditor(false);
      continueProcessing(fixedEntities);
    }}
    onCancel={() => {
      setShowEditor(false);
    }}
  />
)}
```

---

## 17. CSS Styles

### 17.1 Tạo file: `src/components/dxf-editor/styles/editor.css`

```css
/* ============================================
   DXF REPAIR EDITOR STYLES
   ============================================ */

.dxf-repair-editor {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: #f5f5f5;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}

/* Header */
.editor-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 20px;
  background: #fff;
  border-bottom: 1px solid #e0e0e0;
}

.editor-header h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}

.header-actions {
  display: flex;
  gap: 12px;
}

.btn-cancel {
  padding: 8px 16px;
  background: #fff;
  border: 1px solid #ddd;
  border-radius: 4px;
  cursor: pointer;
}

.btn-cancel:hover {
  background: #f5f5f5;
}

.btn-save {
  padding: 8px 20px;
  background: #2196F3;
  color: #fff;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-weight: 500;
}

.btn-save:hover:not(:disabled) {
  background: #1976D2;
}

.btn-save:disabled {
  background: #ccc;
  cursor: not-allowed;
}

/* Toolbar */
.editor-toolbar {
  display: flex;
  align-items: center;
  padding: 8px 16px;
  background: #fff;
  border-bottom: 1px solid #e0e0e0;
  gap: 8px;
}

.toolbar-group {
  display: flex;
  gap: 4px;
}

.toolbar-separator {
  width: 1px;
  height: 24px;
  background: #e0e0e0;
  margin: 0 8px;
}

.toolbar-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  background: #fff;
  border: 1px solid #ddd;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
  transition: all 0.15s;
}

.toolbar-btn:hover:not(:disabled) {
  background: #f0f0f0;
}

.toolbar-btn.active {
  background: #e3f2fd;
  border-color: #2196F3;
  color: #1976D2;
}

.toolbar-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.tool-icon {
  font-size: 16px;
}

/* Main Content */
.editor-content {
  display: flex;
  flex: 1;
  overflow: hidden;
}

.editor-canvas-container {
  flex: 1;
  background: #fafafa;
  overflow: hidden;
}

/* Error Panel */
.error-panel {
  width: 300px;
  background: #fff;
  border-left: 1px solid #e0e0e0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.error-panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  border-bottom: 1px solid #e0e0e0;
  background: #fafafa;
}

.error-panel-header h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.btn-auto-fix-all {
  padding: 4px 10px;
  background: #4CAF50;
  color: #fff;
  border: none;
  border-radius: 4px;
  font-size: 12px;
  cursor: pointer;
}

.btn-auto-fix-all:hover:not(:disabled) {
  background: #43A047;
}

.btn-auto-fix-all:disabled {
  background: #ccc;
  cursor: not-allowed;
}

.error-panel-content {
  flex: 1;
  overflow-y: auto;
  padding: 8px 0;
}

.no-errors-message {
  padding: 20px;
  text-align: center;
  color: #4CAF50;
}

/* Error Section */
.error-section {
  margin-bottom: 8px;
}

.error-section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 16px;
  background: #f5f5f5;
  border-top: 1px solid #e0e0e0;
  border-bottom: 1px solid #e0e0e0;
}

.error-section-title {
  font-size: 13px;
  font-weight: 500;
}

.btn-fix-section {
  padding: 2px 8px;
  background: #fff;
  border: 1px solid #ddd;
  border-radius: 3px;
  font-size: 11px;
  cursor: pointer;
}

.btn-fix-section:hover:not(:disabled) {
  background: #f0f0f0;
}

.btn-fix-section:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* Error List */
.error-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.error-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 16px;
  border-bottom: 1px solid #f0f0f0;
  font-size: 12px;
}

.error-item:hover {
  background: #f5f5f5;
}

.error-description {
  flex: 1;
  color: #666;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.error-actions {
  display: flex;
  gap: 4px;
  align-items: center;
}

.btn-navigate {
  width: 20px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #e0e0e0;
  border: none;
  border-radius: 3px;
  cursor: pointer;
  font-size: 12px;
}

.btn-navigate:hover {
  background: #d0d0d0;
}

.auto-fixable-badge {
  color: #4CAF50;
  font-size: 14px;
}

.error-item-more {
  padding: 8px 16px;
  font-size: 12px;
  color: #999;
  font-style: italic;
}

/* Status Bar */
.editor-status-bar {
  display: flex;
  gap: 20px;
  padding: 6px 16px;
  background: #333;
  color: #fff;
  font-size: 12px;
}

.status-item {
  display: flex;
  gap: 4px;
}

.status-item strong {
  color: #4fc3f7;
}

.status-error strong {
  color: #ff5252;
}

.status-ok strong {
  color: #69f0ae;
}
```

---

## 18. Test Cases

### 18.1 Unit Tests

```typescript
// __tests__/geometry/gapDetector.test.ts

import { detectGaps } from '@/lib/dxf-editor/geometry/gapDetector';
import type { LineEntity } from '@/lib/dxf-editor/types';

describe('Gap Detection', () => {
  it('should detect gap between two lines', () => {
    const line1: LineEntity = {
      id: '1', type: 'LINE',
      start: { x: 0, y: 0 }, end: { x: 10, y: 0 },
      layer: '0', color: '#000', visible: true, locked: false
    };
    const line2: LineEntity = {
      id: '2', type: 'LINE',
      start: { x: 10.5, y: 0 }, end: { x: 20, y: 0 }, // 0.5mm gap
      layer: '0', color: '#000', visible: true, locked: false
    };

    const gaps = detectGaps([line1, line2], 0.1);
    
    expect(gaps.length).toBe(1);
    expect(gaps[0].distance).toBeCloseTo(0.5, 2);
    expect(gaps[0].autoFixable).toBe(true);
  });

  it('should not detect gap for connected lines', () => {
    const line1: LineEntity = {
      id: '1', type: 'LINE',
      start: { x: 0, y: 0 }, end: { x: 10, y: 0 },
      layer: '0', color: '#000', visible: true, locked: false
    };
    const line2: LineEntity = {
      id: '2', type: 'LINE',
      start: { x: 10, y: 0 }, end: { x: 20, y: 0 }, // Connected
      layer: '0', color: '#000', visible: true, locked: false
    };

    const gaps = detectGaps([line1, line2], 0.1);
    
    expect(gaps.length).toBe(0);
  });
});
```

### 18.2 Integration Tests

```typescript
// __tests__/editor/DxfRepairEditor.test.tsx

import { render, screen, fireEvent } from '@testing-library/react';
import { DxfRepairEditor } from '@/components/dxf-editor';

describe('DxfRepairEditor', () => {
  const mockEntities = [
    {
      id: '1', type: 'LINE' as const,
      start: { x: 0, y: 0 }, end: { x: 10, y: 0 },
      layer: '0', color: '#000', visible: true, locked: false
    }
  ];

  it('should render without crashing', () => {
    render(
      <DxfRepairEditor
        initialEntities={mockEntities}
        onSave={jest.fn()}
        onCancel={jest.fn()}
      />
    );

    expect(screen.getByText('DXF Repair Editor')).toBeInTheDocument();
  });

  it('should enable save when no errors', () => {
    render(
      <DxfRepairEditor
        initialEntities={mockEntities}
        onSave={jest.fn()}
        onCancel={jest.fn()}
      />
    );

    const saveButton = screen.getByText('Save & Continue');
    expect(saveButton).not.toBeDisabled();
  });
});
```

---

## Appendix A: Keyboard Shortcuts Reference

| Shortcut | Action |
|----------|--------|
| `V` / `Esc` | Select tool |
| `M` | Move tool |
| `L` | Draw Line tool |
| `J` | Join tool |
| `Delete` | Delete selected |
| `Ctrl+Z` | Undo |
| `Ctrl+Y` / `Ctrl+Shift+Z` | Redo |
| `Ctrl+A` | Select all |
| `Ctrl+0` | Zoom to fit |
| `N` | Navigate to next error |
| `P` | Navigate to previous error |
| `F3` | Toggle snap |
| `Ctrl+D` | Deselect all |

---

## Appendix B: Implementation Checklist

### Phase 1: Core (Week 1)
- [ ] Types & interfaces
- [ ] Zustand store
- [ ] Basic canvas rendering
- [ ] Pan/Zoom

### Phase 2: Selection & Edit (Week 2)
- [ ] Click selection
- [ ] Box selection
- [ ] Delete command
- [ ] Undo/Redo

### Phase 3: Error Detection (Week 3)
- [ ] Gap detection
- [ ] Dangling detection
- [ ] Overlap detection
- [ ] Error visualization

### Phase 4: Tools (Week 4)
- [ ] Move vertices
- [ ] Draw line
- [ ] Join endpoints
- [ ] Snap system

### Phase 5: Auto-fix & Polish (Week 5)
- [ ] Auto-fix gaps
- [ ] Auto-fix danglers
- [ ] Auto-fix overlaps
- [ ] Keyboard shortcuts
- [ ] Status bar
- [ ] CSS polish

---

*Document Version: 1.0*  
*Created: December 2024*  
*For: AI Coder Implementation*
