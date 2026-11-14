/**
 * DXF Repair Editor - Zustand Store
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 5
 */

import { create } from 'zustand';
import type {
  CADEntity,
  GeometryError,
  Camera,
  ToolType,
  DrawingState,
  SelectionBox,
  SnapResult,
  Command,
  EditorSettings,
  Point2D,
  BoundingBox,
  ErrorType,
  DimensionInputState,
} from './types';
// Phase 4: Re-enable error detection with improved algorithm
import { detectGaps } from './geometry/gapDetector';

// ============================================
// DEFAULT VALUES
// ============================================

const defaultCamera: Camera = {
  x: 0,
  y: 0,
  zoom: 1,
};

const defaultSettings: EditorSettings = {
  snapEnabled: true,
  snapTolerance: 10,
  showGrid: true,
  gridSize: 10,
  gapTolerance: 0.5,
  autoDetectErrors: true,
};

const defaultDimensionInput: DimensionInputState = {
  mode: null,
  isActive: false,
  screenPosition: { x: 0, y: 0 },
  values: {},
  activeField: null,
  startPoint: null,
  editingEntityId: null,
};

// ============================================
// STORE INTERFACE
// ============================================

interface EditorStore {
  // State
  entities: Map<string, CADEntity>;
  selectedIds: Set<string>;
  errors: GeometryError[];
  camera: Camera;
  activeTool: ToolType;
  drawingState: DrawingState | null;
  selectionBox: SelectionBox | null;
  currentSnap: SnapResult | null;
  undoStack: Command[];
  redoStack: Command[];
  settings: EditorSettings;
  isDragging: boolean;
  isLoading: boolean;
  dimensionInput: DimensionInputState;

  // Entity actions
  setEntities: (entities: CADEntity[]) => void;
  addEntity: (entity: CADEntity) => void;
  updateEntity: (id: string, updates: Partial<CADEntity>) => void;
  deleteEntities: (ids: string[]) => void;
  getEntitiesArray: () => CADEntity[];

  // Selection actions
  setSelection: (ids: string[]) => void;
  addToSelection: (ids: string[]) => void;
  removeFromSelection: (ids: string[]) => void;
  clearSelection: () => void;
  selectAll: () => void;

  // Camera actions
  setCamera: (camera: Partial<Camera>) => void;
  zoomToFit: (canvasWidth?: number, canvasHeight?: number) => void;
  zoomToPoint: (point: Point2D, zoom?: number) => void;

  // Tool actions
  setActiveTool: (tool: ToolType) => void;
  setDrawingState: (state: DrawingState | null) => void;
  setSelectionBox: (box: SelectionBox | null) => void;
  setCurrentSnap: (snap: SnapResult | null) => void;

  // Error actions
  setErrors: (errors: GeometryError[]) => void;
  clearErrors: () => void;
  runErrorDetection: () => void;

  // Command/Undo actions
  executeCommand: (command: Command) => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;

  // Settings actions
  updateSettings: (settings: Partial<EditorSettings>) => void;
  toggleSnap: () => void;
  toggleGrid: () => void;

  // UI state actions
  setIsDragging: (isDragging: boolean) => void;
  setIsLoading: (isLoading: boolean) => void;

  // Dimension input actions
  setDimensionInput: (state: Partial<DimensionInputState>) => void;
  activateDimensionInput: (mode: DimensionInputState['mode'], startPoint: Point2D, screenPos: Point2D) => void;
  activateDimensionInputForEntity: (entityId: string, screenPos: Point2D) => void;
  deactivateDimensionInput: () => void;
  confirmDimensionInput: () => { length?: number; angle?: number; radius?: number } | null;

  // Reset
  reset: () => void;

  // Auto-fix actions
  fixSingleError: (errorId: string) => boolean;
  fixErrorsByType: (errorType: ErrorType) => number;
  fixAllAutoFixable: () => number;
}

// ============================================
// HELPER FUNCTIONS
// ============================================

function getEntitiesBounds(entities: Map<string, CADEntity>): BoundingBox | null {
  if (entities.size === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  entities.forEach((entity) => {
    switch (entity.type) {
      case 'LINE':
        minX = Math.min(minX, entity.start.x, entity.end.x);
        minY = Math.min(minY, entity.start.y, entity.end.y);
        maxX = Math.max(maxX, entity.start.x, entity.end.x);
        maxY = Math.max(maxY, entity.start.y, entity.end.y);
        break;
      case 'CIRCLE':
        minX = Math.min(minX, entity.center.x - entity.radius);
        minY = Math.min(minY, entity.center.y - entity.radius);
        maxX = Math.max(maxX, entity.center.x + entity.radius);
        maxY = Math.max(maxY, entity.center.y + entity.radius);
        break;
      case 'ARC':
        // Simplified: use center +/- radius
        minX = Math.min(minX, entity.center.x - entity.radius);
        minY = Math.min(minY, entity.center.y - entity.radius);
        maxX = Math.max(maxX, entity.center.x + entity.radius);
        maxY = Math.max(maxY, entity.center.y + entity.radius);
        break;
      case 'POLYLINE':
        entity.vertices.forEach((v) => {
          minX = Math.min(minX, v.x);
          minY = Math.min(minY, v.y);
          maxX = Math.max(maxX, v.x);
          maxY = Math.max(maxY, v.y);
        });
        break;
    }
  });

  return { minX, minY, maxX, maxY };
}

// ============================================
// CREATE STORE
// ============================================

export const useEditorStore = create<EditorStore>((set, get) => ({
  // Initial state
  entities: new Map(),
  selectedIds: new Set(),
  errors: [],
  camera: defaultCamera,
  activeTool: 'select',
  drawingState: null,
  selectionBox: null,
  currentSnap: null,
  undoStack: [],
  redoStack: [],
  settings: defaultSettings,
  isDragging: false,
  isLoading: false,
  dimensionInput: defaultDimensionInput,

  // Entity actions
  setEntities: (entities) => {
    const map = new Map<string, CADEntity>();
    entities.forEach((e) => map.set(e.id, e));
    set({ entities: map, selectedIds: new Set() });

    // Auto-detect errors after loading entities
    setTimeout(() => get().runErrorDetection(), 0);
  },

  addEntity: (entity) => {
    set((state) => {
      const newEntities = new Map(state.entities);
      newEntities.set(entity.id, entity);
      return { entities: newEntities };
    });
  },

  updateEntity: (id, updates) => {
    set((state) => {
      const entity = state.entities.get(id);
      if (!entity) return state;

      const newEntities = new Map(state.entities);
      newEntities.set(id, { ...entity, ...updates } as CADEntity);
      return { entities: newEntities };
    });
  },

  deleteEntities: (ids) => {
    set((state) => {
      const newEntities = new Map(state.entities);
      const newSelectedIds = new Set(state.selectedIds);

      ids.forEach((id) => {
        newEntities.delete(id);
        newSelectedIds.delete(id);
      });

      return { entities: newEntities, selectedIds: newSelectedIds };
    });
  },

  getEntitiesArray: () => Array.from(get().entities.values()),

  // Selection actions
  setSelection: (ids) => {
    set({ selectedIds: new Set(ids) });
  },

  addToSelection: (ids) => {
    set((state) => {
      const newSelectedIds = new Set(state.selectedIds);
      ids.forEach((id) => newSelectedIds.add(id));
      return { selectedIds: newSelectedIds };
    });
  },

  removeFromSelection: (ids) => {
    set((state) => {
      const newSelectedIds = new Set(state.selectedIds);
      ids.forEach((id) => newSelectedIds.delete(id));
      return { selectedIds: newSelectedIds };
    });
  },

  clearSelection: () => {
    set({ selectedIds: new Set() });
  },

  selectAll: () => {
    set((state) => ({
      selectedIds: new Set(state.entities.keys()),
    }));
  },

  // Camera actions
  setCamera: (camera) => {
    set((state) => ({
      camera: { ...state.camera, ...camera },
    }));
  },

  zoomToFit: (canvasWidth?: number, canvasHeight?: number) => {
    const { entities } = get();
    const bounds = getEntitiesBounds(entities);

    if (!bounds) {
      set({ camera: defaultCamera });
      return;
    }

    const width = bounds.maxX - bounds.minX;
    const height = bounds.maxY - bounds.minY;
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;

    // Use provided canvas dimensions, fall back to reasonable defaults
    const cw = canvasWidth && canvasWidth > 0 ? canvasWidth : 1200;
    const ch = canvasHeight && canvasHeight > 0 ? canvasHeight : 800;
    const padding = 50;

    const scaleX = (cw - padding * 2) / width;
    const scaleY = (ch - padding * 2) / height;
    const zoom = Math.min(scaleX, scaleY, 10); // Max zoom 10x

    set({
      camera: {
        x: centerX - cw / (2 * zoom),
        y: centerY - ch / (2 * zoom),
        zoom: Math.max(0.1, zoom),
      },
    });
  },

  zoomToPoint: (point, zoom) => {
    const { camera } = get();
    const newZoom = zoom ?? camera.zoom;

    // Center on point
    set({
      camera: {
        x: point.x - 400 / newZoom, // Assume ~800px width
        y: point.y - 300 / newZoom, // Assume ~600px height
        zoom: newZoom,
      },
    });
  },

  // Tool actions
  setActiveTool: (tool) => {
    set({ activeTool: tool, drawingState: null, selectionBox: null });
  },

  setDrawingState: (state) => {
    set({ drawingState: state });
  },

  setSelectionBox: (box) => {
    set({ selectionBox: box });
  },

  setCurrentSnap: (snap) => {
    set({ currentSnap: snap });
  },

  // Error actions
  setErrors: (errors) => {
    set({ errors });
  },

  clearErrors: () => {
    set({ errors: [] });
  },

  // Error detection with improved algorithm (Phase 4)
  runErrorDetection: () => {
    const { entities, settings } = get();

    if (!settings.autoDetectErrors) {
      return;
    }

    // Convert Map to array
    const entitiesArray = Array.from(entities.values());

    if (entitiesArray.length === 0) {
      set({ errors: [] });
      return;
    }

    // Use improved gapDetector with adaptive tolerance
    const gapErrors = detectGaps(entitiesArray, settings.gapTolerance || 0.5);

    // Convert GapError to GeometryError format
    const errors: GeometryError[] = gapErrors.map((gap) => ({
      id: gap.id,
      type: 'gap' as ErrorType,
      entityIds: gap.entityIds,
      location: gap.location,
      description: `Gap: ${gap.distance.toFixed(3)}mm`,
      autoFixable: gap.autoFixable,
    }));

    console.log(`🔍 Error detection: found ${errors.length} gaps`);
    set({ errors });
  },

  // Command/Undo actions
  executeCommand: (command) => {
    set((state) => {
      // Create a temporary state object for command execution
      const tempState = {
        entities: state.entities,
        selectedIds: state.selectedIds,
        errors: state.errors,
        camera: state.camera,
        activeTool: state.activeTool,
        drawingState: state.drawingState,
        selectionBox: state.selectionBox,
        currentSnap: state.currentSnap,
        undoStack: state.undoStack,
        redoStack: state.redoStack,
        settings: state.settings,
        isDragging: state.isDragging,
        isLoading: state.isLoading,
      };

      const newState = command.execute(tempState);

      return {
        entities: newState.entities,
        selectedIds: newState.selectedIds,
        undoStack: [...state.undoStack, command],
        redoStack: [], // Clear redo stack on new command
      };
    });
  },

  undo: () => {
    set((state) => {
      if (state.undoStack.length === 0) return state;

      const command = state.undoStack[state.undoStack.length - 1];
      const tempState = {
        entities: state.entities,
        selectedIds: state.selectedIds,
        errors: state.errors,
        camera: state.camera,
        activeTool: state.activeTool,
        drawingState: state.drawingState,
        selectionBox: state.selectionBox,
        currentSnap: state.currentSnap,
        undoStack: state.undoStack,
        redoStack: state.redoStack,
        settings: state.settings,
        isDragging: state.isDragging,
        isLoading: state.isLoading,
      };

      const newState = command.undo(tempState);

      return {
        entities: newState.entities,
        selectedIds: newState.selectedIds,
        undoStack: state.undoStack.slice(0, -1),
        redoStack: [...state.redoStack, command],
      };
    });
  },

  redo: () => {
    set((state) => {
      if (state.redoStack.length === 0) return state;

      const command = state.redoStack[state.redoStack.length - 1];
      const tempState = {
        entities: state.entities,
        selectedIds: state.selectedIds,
        errors: state.errors,
        camera: state.camera,
        activeTool: state.activeTool,
        drawingState: state.drawingState,
        selectionBox: state.selectionBox,
        currentSnap: state.currentSnap,
        undoStack: state.undoStack,
        redoStack: state.redoStack,
        settings: state.settings,
        isDragging: state.isDragging,
        isLoading: state.isLoading,
      };

      const newState = command.execute(tempState);

      return {
        entities: newState.entities,
        selectedIds: newState.selectedIds,
        undoStack: [...state.undoStack, command],
        redoStack: state.redoStack.slice(0, -1),
      };
    });
  },

  canUndo: () => get().undoStack.length > 0,
  canRedo: () => get().redoStack.length > 0,

  // Settings actions
  updateSettings: (newSettings) => {
    set((state) => ({
      settings: { ...state.settings, ...newSettings },
    }));
  },

  toggleSnap: () => {
    set((state) => ({
      settings: { ...state.settings, snapEnabled: !state.settings.snapEnabled },
    }));
  },

  toggleGrid: () => {
    set((state) => ({
      settings: { ...state.settings, showGrid: !state.settings.showGrid },
    }));
  },

  // UI state actions
  setIsDragging: (isDragging) => {
    set({ isDragging });
  },

  setIsLoading: (isLoading) => {
    set({ isLoading });
  },

  // Dimension input actions
  setDimensionInput: (state) => {
    set((prev) => ({
      dimensionInput: { ...prev.dimensionInput, ...state },
    }));
  },

  activateDimensionInput: (mode, startPoint, screenPos) => {
    set({
      dimensionInput: {
        mode,
        isActive: true,
        screenPosition: screenPos,
        values: {},
        activeField: mode === 'line' ? 'length' : 'radius',
        startPoint,
        editingEntityId: null,
      },
    });
  },

  activateDimensionInputForEntity: (entityId, screenPos) => {
    const { entities } = get();
    const entity = entities.get(entityId);
    if (!entity) return;

    let mode: DimensionInputState['mode'] = null;
    let values: { length?: number; radius?: number } = {};
    let startPoint: Point2D | null = null;

    switch (entity.type) {
      case 'LINE': {
        mode = 'line';
        const dx = entity.end.x - entity.start.x;
        const dy = entity.end.y - entity.start.y;
        const length = Math.sqrt(dx * dx + dy * dy);
        values = { length: Math.round(length * 100) / 100 };
        startPoint = entity.start;
        break;
      }
      case 'CIRCLE': {
        mode = 'circle';
        values = { radius: Math.round(entity.radius * 100) / 100 };
        startPoint = entity.center;
        break;
      }
      case 'ARC': {
        mode = 'arc';
        values = { radius: Math.round(entity.radius * 100) / 100 };
        startPoint = entity.center;
        break;
      }
      default:
        return;
    }

    set({
      dimensionInput: {
        mode,
        isActive: true,
        screenPosition: screenPos,
        values,
        activeField: mode === 'line' ? 'length' : 'radius',
        startPoint,
        editingEntityId: entityId,
      },
    });
  },

  deactivateDimensionInput: () => {
    set({ dimensionInput: defaultDimensionInput });
  },

  confirmDimensionInput: () => {
    const { dimensionInput } = get();
    if (!dimensionInput.isActive) return null;

    const result = { ...dimensionInput.values };
    set({ dimensionInput: defaultDimensionInput });
    return result;
  },

  // Reset
  reset: () => {
    set({
      entities: new Map(),
      selectedIds: new Set(),
      errors: [],
      camera: defaultCamera,
      activeTool: 'select',
      drawingState: null,
      selectionBox: null,
      currentSnap: null,
      undoStack: [],
      redoStack: [],
      settings: defaultSettings,
      isDragging: false,
      isLoading: false,
      dimensionInput: defaultDimensionInput,
    });
  },

  // Auto-fix actions - DISABLED to prevent entity duplication issues
  // Users should fix errors manually using the editor tools
  fixSingleError: (_errorId) => {
    console.log('⚠️ Auto-fix disabled. Please fix errors manually.');
    return false;
  },

  fixErrorsByType: (_errorType) => {
    console.log('⚠️ Auto-fix disabled. Please fix errors manually.');
    return 0;
  },

  fixAllAutoFixable: () => {
    console.log('⚠️ Auto-fix disabled. Please fix errors manually.');
    return 0;
  },
}));
