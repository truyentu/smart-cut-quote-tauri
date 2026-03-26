/**
 * DXF Repair Editor - DXF Converter Utilities
 * Converts between DXF parser entities and CADEntity format
 * Based on DXF_REPAIR_EDITOR_IMPLEMENTATION_GUIDE.md Section 15.2
 */

import { v4 as uuidv4 } from 'uuid';
import type {
  CADEntity,
  LineEntity,
  CircleEntity,
  ArcEntity,
  PolylineEntity,
  DxfParserEntity,
  Point2D,
} from '../types';

// Default entity properties
const DEFAULT_LAYER = '0';
const DEFAULT_COLOR = '#00ff00';

// DXF color index to hex color (basic AutoCAD colors)
const DXF_COLORS: Record<number, string> = {
  1: '#ff0000',   // Red
  2: '#ffff00',   // Yellow
  3: '#00ff00',   // Green
  4: '#00ffff',   // Cyan
  5: '#0000ff',   // Blue
  6: '#ff00ff',   // Magenta
  7: '#ffffff',   // White/Black
  8: '#808080',   // Gray
  9: '#c0c0c0',   // Light Gray
};

/**
 * Convert DXF color index to hex color
 */
function colorIndexToHex(colorIndex: number | undefined): string {
  if (colorIndex === undefined) return DEFAULT_COLOR;
  return DXF_COLORS[colorIndex] || DEFAULT_COLOR;
}

/**
 * Convert degrees to radians
 */
function degreesToRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Convert radians to degrees
 */
function radiansToDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

/**
 * Convert a single DXF parser entity to CADEntity
 */
export function convertDxfToCADEntity(dxfEntity: DxfParserEntity): CADEntity | null {
  const baseProps = {
    id: dxfEntity.handle || uuidv4(),
    layer: dxfEntity.layer || DEFAULT_LAYER,
    color: colorIndexToHex(dxfEntity.color),
    visible: true,
    locked: false,
  };

  switch (dxfEntity.type) {
    case 'LINE': {
      const vertices = dxfEntity.vertices;
      if (!vertices || vertices.length < 2) return null;
      return {
        ...baseProps,
        type: 'LINE',
        start: { x: vertices[0].x, y: vertices[0].y },
        end: { x: vertices[1].x, y: vertices[1].y },
      } as LineEntity;
    }

    case 'CIRCLE': {
      const center = dxfEntity.center;
      const radius = dxfEntity.radius;
      if (!center || !radius) return null;
      return {
        ...baseProps,
        type: 'CIRCLE',
        center: { x: center.x, y: center.y },
        radius,
      } as CircleEntity;
    }

    case 'ARC': {
      const center = dxfEntity.center;
      const radius = dxfEntity.radius;
      if (!center || !radius) return null;
      return {
        ...baseProps,
        type: 'ARC',
        center: { x: center.x, y: center.y },
        radius,
        startAngle: degreesToRadians(dxfEntity.startAngle || 0),
        endAngle: degreesToRadians(dxfEntity.endAngle || 360),
      } as ArcEntity;
    }

    case 'LWPOLYLINE':
    case 'POLYLINE': {
      const vertices = dxfEntity.vertices;
      if (!vertices || vertices.length < 2) return null;
      return {
        ...baseProps,
        type: 'POLYLINE',
        vertices: vertices.map((v) => ({ x: v.x, y: v.y })),
        closed: dxfEntity.shape || false,
      } as PolylineEntity;
    }

    default:
      // Unsupported entity type
      return null;
  }
}

/**
 * Convert multiple DXF parser entities to CADEntities
 */
export function convertDxfEntitiesToCAD(dxfEntities: DxfParserEntity[]): CADEntity[] {
  const cadEntities: CADEntity[] = [];

  for (const dxfEntity of dxfEntities) {
    const cadEntity = convertDxfToCADEntity(dxfEntity);
    if (cadEntity) {
      cadEntities.push(cadEntity);
    }
  }

  return cadEntities;
}

/**
 * Convert a single CADEntity to DXF format string
 * @param entity - The CAD entity to convert
 * @param handle - Unique handle for this entity (hex string)
 */
export function convertCADEntityToDxf(entity: CADEntity, handle?: string): string {
  const lines: string[] = [];
  const entityHandle = handle || Math.floor(Math.random() * 0xFFFFFF).toString(16).toUpperCase();

  switch (entity.type) {
    case 'LINE': {
      lines.push('0', 'LINE');
      lines.push('5', entityHandle); // Handle
      lines.push('100', 'AcDbEntity'); // Subclass marker
      lines.push('8', entity.layer); // Layer
      lines.push('100', 'AcDbLine'); // Subclass marker
      lines.push('10', entity.start.x.toString()); // Start X
      lines.push('20', entity.start.y.toString()); // Start Y
      lines.push('30', '0'); // Start Z
      lines.push('11', entity.end.x.toString()); // End X
      lines.push('21', entity.end.y.toString()); // End Y
      lines.push('31', '0'); // End Z
      break;
    }

    case 'CIRCLE': {
      lines.push('0', 'CIRCLE');
      lines.push('5', entityHandle); // Handle
      lines.push('100', 'AcDbEntity'); // Subclass marker
      lines.push('8', entity.layer); // Layer
      lines.push('100', 'AcDbCircle'); // Subclass marker
      lines.push('10', entity.center.x.toString()); // Center X
      lines.push('20', entity.center.y.toString()); // Center Y
      lines.push('30', '0'); // Center Z
      lines.push('40', entity.radius.toString()); // Radius
      break;
    }

    case 'ARC': {
      lines.push('0', 'ARC');
      lines.push('5', entityHandle); // Handle
      lines.push('100', 'AcDbEntity'); // Subclass marker
      lines.push('8', entity.layer); // Layer
      lines.push('100', 'AcDbCircle'); // Subclass marker (Arc inherits from Circle)
      lines.push('10', entity.center.x.toString()); // Center X
      lines.push('20', entity.center.y.toString()); // Center Y
      lines.push('30', '0'); // Center Z
      lines.push('40', entity.radius.toString()); // Radius
      lines.push('100', 'AcDbArc'); // Subclass marker
      lines.push('50', radiansToDegrees(entity.startAngle).toString()); // Start angle
      lines.push('51', radiansToDegrees(entity.endAngle).toString()); // End angle
      break;
    }

    case 'POLYLINE': {
      // Use LWPOLYLINE (lightweight polyline) format
      lines.push('0', 'LWPOLYLINE');
      lines.push('5', entityHandle); // Handle
      lines.push('100', 'AcDbEntity'); // Subclass marker
      lines.push('8', entity.layer); // Layer
      lines.push('100', 'AcDbPolyline'); // Subclass marker
      lines.push('90', entity.vertices.length.toString()); // Number of vertices
      lines.push('70', entity.closed ? '1' : '0'); // Closed flag

      for (const vertex of entity.vertices) {
        lines.push('10', vertex.x.toString()); // X
        lines.push('20', vertex.y.toString()); // Y
      }
      break;
    }
  }

  return lines.join('\n');
}

/**
 * Generate a complete DXF file content from CADEntities
 * Compatible with AutoCAD, Fusion 360, and other CAD software
 */
export function generateDxfContent(entities: CADEntity[]): string {
  const lines: string[] = [];
  let handleCounter = 100; // Start handles from 100

  const nextHandle = () => {
    return (handleCounter++).toString(16).toUpperCase();
  };

  // Header section
  lines.push('0', 'SECTION');
  lines.push('2', 'HEADER');
  lines.push('9', '$ACADVER');
  lines.push('1', 'AC1015'); // AutoCAD 2000 format
  lines.push('9', '$HANDSEED');
  lines.push('5', 'FFFF'); // Handle seed
  lines.push('0', 'ENDSEC');

  // Tables section
  lines.push('0', 'SECTION');
  lines.push('2', 'TABLES');

  // VPORT table (required)
  lines.push('0', 'TABLE');
  lines.push('2', 'VPORT');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbSymbolTable');
  lines.push('70', '0');
  lines.push('0', 'ENDTAB');

  // LTYPE table (required)
  lines.push('0', 'TABLE');
  lines.push('2', 'LTYPE');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbSymbolTable');
  lines.push('70', '1');
  // CONTINUOUS linetype
  lines.push('0', 'LTYPE');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbSymbolTableRecord');
  lines.push('100', 'AcDbLinetypeTableRecord');
  lines.push('2', 'CONTINUOUS');
  lines.push('70', '0');
  lines.push('3', 'Solid line');
  lines.push('72', '65');
  lines.push('73', '0');
  lines.push('40', '0');
  lines.push('0', 'ENDTAB');

  // Layer table
  lines.push('0', 'TABLE');
  lines.push('2', 'LAYER');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbSymbolTable');

  // Get unique layers
  const layers = new Set<string>();
  layers.add('0'); // Always include layer 0
  entities.forEach((e) => layers.add(e.layer));

  lines.push('70', layers.size.toString());

  layers.forEach((layer) => {
    lines.push('0', 'LAYER');
    lines.push('5', nextHandle());
    lines.push('100', 'AcDbSymbolTableRecord');
    lines.push('100', 'AcDbLayerTableRecord');
    lines.push('2', layer);
    lines.push('70', '0');
    lines.push('62', '7'); // White
    lines.push('6', 'CONTINUOUS');
  });

  lines.push('0', 'ENDTAB');

  // STYLE table (required)
  lines.push('0', 'TABLE');
  lines.push('2', 'STYLE');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbSymbolTable');
  lines.push('70', '0');
  lines.push('0', 'ENDTAB');

  // VIEW table (required)
  lines.push('0', 'TABLE');
  lines.push('2', 'VIEW');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbSymbolTable');
  lines.push('70', '0');
  lines.push('0', 'ENDTAB');

  // UCS table (required)
  lines.push('0', 'TABLE');
  lines.push('2', 'UCS');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbSymbolTable');
  lines.push('70', '0');
  lines.push('0', 'ENDTAB');

  // APPID table (required)
  lines.push('0', 'TABLE');
  lines.push('2', 'APPID');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbSymbolTable');
  lines.push('70', '1');
  lines.push('0', 'APPID');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbSymbolTableRecord');
  lines.push('100', 'AcDbRegAppTableRecord');
  lines.push('2', 'ACAD');
  lines.push('70', '0');
  lines.push('0', 'ENDTAB');

  // DIMSTYLE table (required)
  lines.push('0', 'TABLE');
  lines.push('2', 'DIMSTYLE');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbSymbolTable');
  lines.push('70', '0');
  lines.push('0', 'ENDTAB');

  // BLOCK_RECORD table (required)
  lines.push('0', 'TABLE');
  lines.push('2', 'BLOCK_RECORD');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbSymbolTable');
  lines.push('70', '2');
  // *Model_Space
  lines.push('0', 'BLOCK_RECORD');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbSymbolTableRecord');
  lines.push('100', 'AcDbBlockTableRecord');
  lines.push('2', '*Model_Space');
  // *Paper_Space
  lines.push('0', 'BLOCK_RECORD');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbSymbolTableRecord');
  lines.push('100', 'AcDbBlockTableRecord');
  lines.push('2', '*Paper_Space');
  lines.push('0', 'ENDTAB');

  lines.push('0', 'ENDSEC');

  // Blocks section (required)
  lines.push('0', 'SECTION');
  lines.push('2', 'BLOCKS');

  // *Model_Space block
  lines.push('0', 'BLOCK');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbEntity');
  lines.push('8', '0');
  lines.push('100', 'AcDbBlockBegin');
  lines.push('2', '*Model_Space');
  lines.push('70', '0');
  lines.push('10', '0');
  lines.push('20', '0');
  lines.push('30', '0');
  lines.push('3', '*Model_Space');
  lines.push('1', '');
  lines.push('0', 'ENDBLK');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbEntity');
  lines.push('8', '0');
  lines.push('100', 'AcDbBlockEnd');

  // *Paper_Space block
  lines.push('0', 'BLOCK');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbEntity');
  lines.push('8', '0');
  lines.push('100', 'AcDbBlockBegin');
  lines.push('2', '*Paper_Space');
  lines.push('70', '0');
  lines.push('10', '0');
  lines.push('20', '0');
  lines.push('30', '0');
  lines.push('3', '*Paper_Space');
  lines.push('1', '');
  lines.push('0', 'ENDBLK');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbEntity');
  lines.push('8', '0');
  lines.push('100', 'AcDbBlockEnd');

  lines.push('0', 'ENDSEC');

  // Entities section
  lines.push('0', 'SECTION');
  lines.push('2', 'ENTITIES');

  for (const entity of entities) {
    if (entity.visible) {
      lines.push(convertCADEntityToDxf(entity, nextHandle()));
    }
  }

  lines.push('0', 'ENDSEC');

  // Objects section (required for AutoCAD 2000+)
  lines.push('0', 'SECTION');
  lines.push('2', 'OBJECTS');
  lines.push('0', 'DICTIONARY');
  lines.push('5', nextHandle());
  lines.push('100', 'AcDbDictionary');
  lines.push('0', 'ENDSEC');

  // End of file
  lines.push('0', 'EOF');

  return lines.join('\n');
}

/**
 * Calculate bounding box for entities
 */
export function calculateBoundingBox(entities: CADEntity[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  center: Point2D;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const entity of entities) {
    switch (entity.type) {
      case 'LINE': {
        minX = Math.min(minX, entity.start.x, entity.end.x);
        minY = Math.min(minY, entity.start.y, entity.end.y);
        maxX = Math.max(maxX, entity.start.x, entity.end.x);
        maxY = Math.max(maxY, entity.start.y, entity.end.y);
        break;
      }
      case 'CIRCLE': {
        minX = Math.min(minX, entity.center.x - entity.radius);
        minY = Math.min(minY, entity.center.y - entity.radius);
        maxX = Math.max(maxX, entity.center.x + entity.radius);
        maxY = Math.max(maxY, entity.center.y + entity.radius);
        break;
      }
      case 'ARC': {
        // Simplified: use full circle bounds
        minX = Math.min(minX, entity.center.x - entity.radius);
        minY = Math.min(minY, entity.center.y - entity.radius);
        maxX = Math.max(maxX, entity.center.x + entity.radius);
        maxY = Math.max(maxY, entity.center.y + entity.radius);
        break;
      }
      case 'POLYLINE': {
        for (const v of entity.vertices) {
          minX = Math.min(minX, v.x);
          minY = Math.min(minY, v.y);
          maxX = Math.max(maxX, v.x);
          maxY = Math.max(maxY, v.y);
        }
        break;
      }
    }
  }

  // Handle empty entities
  if (!isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 100;
    maxY = 100;
  }

  const width = maxX - minX;
  const height = maxY - minY;

  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    center: {
      x: minX + width / 2,
      y: minY + height / 2,
    },
  };
}

/**
 * Validate CADEntity data
 */
export function validateEntity(entity: CADEntity): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!entity.id) {
    errors.push('Entity missing ID');
  }

  switch (entity.type) {
    case 'LINE': {
      if (!entity.start || !entity.end) {
        errors.push('Line missing start or end point');
      } else if (
        entity.start.x === entity.end.x &&
        entity.start.y === entity.end.y
      ) {
        errors.push('Line has zero length (start equals end)');
      }
      break;
    }
    case 'CIRCLE': {
      if (!entity.center) {
        errors.push('Circle missing center');
      }
      if (!entity.radius || entity.radius <= 0) {
        errors.push('Circle has invalid radius');
      }
      break;
    }
    case 'ARC': {
      if (!entity.center) {
        errors.push('Arc missing center');
      }
      if (!entity.radius || entity.radius <= 0) {
        errors.push('Arc has invalid radius');
      }
      break;
    }
    case 'POLYLINE': {
      if (!entity.vertices || entity.vertices.length < 2) {
        errors.push('Polyline needs at least 2 vertices');
      }
      break;
    }
    default:
      errors.push(`Unknown entity type: ${(entity as CADEntity).type}`);
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Clone an entity with a new ID
 */
export function cloneEntity(entity: CADEntity): CADEntity {
  const newId = uuidv4();

  switch (entity.type) {
    case 'LINE':
      return {
        ...entity,
        id: newId,
        start: { ...entity.start },
        end: { ...entity.end },
      };
    case 'CIRCLE':
      return {
        ...entity,
        id: newId,
        center: { ...entity.center },
      };
    case 'ARC':
      return {
        ...entity,
        id: newId,
        center: { ...entity.center },
      };
    case 'POLYLINE':
      return {
        ...entity,
        id: newId,
        vertices: entity.vertices.map((v) => ({ ...v })),
      };
    default: {
      // Exhaustive check - this should never happen
      const _exhaustiveCheck: never = entity;
      throw new Error(`Unknown entity type: ${(_exhaustiveCheck as CADEntity).type}`);
    }
  }
}
