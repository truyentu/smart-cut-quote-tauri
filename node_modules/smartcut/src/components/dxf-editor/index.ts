/**
 * DXF Repair Editor - Public Component Exports
 * Main entry point for the DXF Repair Editor React components
 */

// Main editor component
export { DxfRepairEditor } from './DxfRepairEditor';
export { default as DxfRepairEditorDefault } from './DxfRepairEditor';

// Dialog wrapper for integration
export { DxfRepairDialog } from './DxfRepairDialog';

// Canvas component
export { EditorCanvas } from './EditorCanvas';

// UI Components
// ErrorPanel disabled - error detection was producing false positives
export { Toolbar, SettingsPanel, StatusBar } from './ui';

// Re-export types for convenience
export type {
  CADEntity,
  LineEntity,
  CircleEntity,
  ArcEntity,
  PolylineEntity,
  GeometryError,
  DxfRepairEditorProps,
  Point2D,
  Camera,
  ToolType,
  ErrorType,
  EditorSettings,
  SnapResult,
} from '../../lib/dxf-editor/types';

// Re-export store for external usage
export { useEditorStore } from '../../lib/dxf-editor/store';

// Re-export utility functions for external usage
export {
  convertDxfToCADEntity,
  convertDxfEntitiesToCAD,
  generateDxfContent,
  calculateBoundingBox,
  validateEntity,
} from '../../lib/dxf-editor/utils';
