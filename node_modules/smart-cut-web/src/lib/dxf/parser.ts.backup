/**
 * DXF Parser for Web
 *
 * Parses DXF file content and extracts geometric data needed for nesting.
 * This is a simplified parser - for production, we should use dxf-converter.
 */

export interface DxfEntity {
  type: string; // LINE, CIRCLE, ARC, POLYLINE, LWPOLYLINE
  points: Point[];
  radius?: number; // for CIRCLE/ARC
  startAngle?: number; // for ARC
  endAngle?: number; // for ARC
}

export interface Point {
  x: number;
  y: number;
}

export interface DxfParseResult {
  entities: DxfEntity[];
  bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  };
  cutLength: number; // Total cutting path length
  pierceCount: number; // Number of pierce points
  area: number; // Bounding box area
}

/**
 * Parse DXF file content
 *
 * NOTE: This is a SIMPLIFIED parser for demonstration.
 * For production, we should:
 * 1. Use dxf-converter via WASM, OR
 * 2. Use a proper DXF parsing library like dxf-parser
 */
export function parseDxf(content: string): DxfParseResult {
  const lines = content.split('\n').map(line => line.trim());
  const entities: DxfEntity[] = [];

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Look for ENTITIES section
    if (line === 'ENTITIES') {
      i++;
      // Parse entities until ENDSEC
      while (i < lines.length && lines[i] !== 'ENDSEC') {
        if (lines[i] === 'LINE') {
          const lineEntity = parseLine(lines, i);
          if (lineEntity) {
            entities.push(lineEntity.entity);
            i = lineEntity.nextIndex;

            // Update bounds
            lineEntity.entity.points.forEach(p => {
              minX = Math.min(minX, p.x);
              maxX = Math.max(maxX, p.x);
              minY = Math.min(minY, p.y);
              maxY = Math.max(maxY, p.y);
            });
          }
        } else if (lines[i] === 'LWPOLYLINE' || lines[i] === 'POLYLINE') {
          const polyEntity = parsePolyline(lines, i);
          if (polyEntity) {
            entities.push(polyEntity.entity);
            i = polyEntity.nextIndex;

            // Update bounds
            polyEntity.entity.points.forEach(p => {
              minX = Math.min(minX, p.x);
              maxX = Math.max(maxX, p.x);
              minY = Math.min(minY, p.y);
              maxY = Math.max(maxY, p.y);
            });
          }
        } else if (lines[i] === 'CIRCLE') {
          const circleEntity = parseCircle(lines, i);
          if (circleEntity) {
            entities.push(circleEntity.entity);
            i = circleEntity.nextIndex;

            // Update bounds for circle
            const cx = circleEntity.entity.points[0].x;
            const cy = circleEntity.entity.points[0].y;
            const r = circleEntity.entity.radius || 0;
            minX = Math.min(minX, cx - r);
            maxX = Math.max(maxX, cx + r);
            minY = Math.min(minY, cy - r);
            maxY = Math.max(maxY, cy + r);
          }
        }
        i++;
      }
    }
    i++;
  }

  // Calculate metrics
  const cutLength = calculateCutLength(entities);
  const pierceCount = entities.length; // Simplified: one pierce per entity
  const area = (maxX - minX) * (maxY - minY);

  return {
    entities,
    bounds: { minX, maxX, minY, maxY },
    cutLength,
    pierceCount,
    area,
  };
}

/**
 * Parse a LINE entity
 */
function parseLine(lines: string[], startIndex: number): { entity: DxfEntity; nextIndex: number } | null {
  let x1 = 0, y1 = 0, x2 = 0, y2 = 0;
  let i = startIndex + 1;

  while (i < lines.length) {
    const code = lines[i];
    const value = lines[i + 1];

    if (code === '10') x1 = parseFloat(value);
    else if (code === '20') y1 = parseFloat(value);
    else if (code === '11') x2 = parseFloat(value);
    else if (code === '21') y2 = parseFloat(value);
    else if (code === '0') break; // Next entity

    i += 2;
  }

  return {
    entity: {
      type: 'LINE',
      points: [{ x: x1, y: y1 }, { x: x2, y: y2 }],
    },
    nextIndex: i - 1,
  };
}

/**
 * Parse a POLYLINE/LWPOLYLINE entity
 */
function parsePolyline(lines: string[], startIndex: number): { entity: DxfEntity; nextIndex: number } | null {
  const points: Point[] = [];
  let i = startIndex + 1;
  let x = 0, y = 0;

  while (i < lines.length) {
    const code = lines[i];
    const value = lines[i + 1];

    if (code === '10') {
      x = parseFloat(value);
    } else if (code === '20') {
      y = parseFloat(value);
      points.push({ x, y });
    } else if (code === '0') {
      break; // Next entity
    }

    i += 2;
  }

  return {
    entity: {
      type: 'POLYLINE',
      points,
    },
    nextIndex: i - 1,
  };
}

/**
 * Parse a CIRCLE entity
 */
function parseCircle(lines: string[], startIndex: number): { entity: DxfEntity; nextIndex: number } | null {
  let cx = 0, cy = 0, radius = 0;
  let i = startIndex + 1;

  while (i < lines.length) {
    const code = lines[i];
    const value = lines[i + 1];

    if (code === '10') cx = parseFloat(value);
    else if (code === '20') cy = parseFloat(value);
    else if (code === '40') radius = parseFloat(value);
    else if (code === '0') break; // Next entity

    i += 2;
  }

  return {
    entity: {
      type: 'CIRCLE',
      points: [{ x: cx, y: cy }],
      radius,
    },
    nextIndex: i - 1,
  };
}

/**
 * Calculate total cut length from entities
 */
function calculateCutLength(entities: DxfEntity[]): number {
  let total = 0;

  for (const entity of entities) {
    if (entity.type === 'LINE') {
      const [p1, p2] = entity.points;
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      total += Math.sqrt(dx * dx + dy * dy);
    } else if (entity.type === 'POLYLINE') {
      for (let i = 0; i < entity.points.length - 1; i++) {
        const p1 = entity.points[i];
        const p2 = entity.points[i + 1];
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        total += Math.sqrt(dx * dx + dy * dy);
      }
    } else if (entity.type === 'CIRCLE' && entity.radius) {
      total += 2 * Math.PI * entity.radius;
    }
  }

  return total;
}

/**
 * Convert parsed DXF to sparrow ExtSPInstance format
 *
 * This creates the JSON input needed by the WASM nesting engine
 */
export interface SparrowPolygon {
  x: number;
  y: number;
}

export interface SparrowItem {
  base: {
    id: string;
    external_polygon: SparrowPolygon[];
    holes: any[];
    quality_zones: any[];
    allowed_rotation: {
      discrete_angles: number[];
    };
  };
  demand: number;
  value: number;
}

export interface SparrowInput {
  name: string;
  strip_height: number;
  items: SparrowItem[];
}

/**
 * Convert DXF parse result to Sparrow format
 */
export function dxfToSparrow(
  parseResult: DxfParseResult,
  itemId: string,
  quantity: number,
  stripHeight: number
): SparrowInput {
  // Create polygon from bounding box (simplified)
  // TODO: Create proper polygon from DXF entities
  const { minX, maxX, minY, maxY } = parseResult.bounds;

  const polygon: SparrowPolygon[] = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];

  const item: SparrowItem = {
    base: {
      id: itemId,
      external_polygon: polygon,
      holes: [],
      quality_zones: [],
      allowed_rotation: {
        discrete_angles: [0.0, 90.0, 180.0, 270.0],
      },
    },
    demand: quantity,
    value: 1,
  };

  return {
    name: 'web_quote',
    strip_height: stripHeight,
    items: [item],
  };
}

/**
 * Merge multiple DXF files into single Sparrow input
 */
export function mergeDxfToSparrow(
  dxfFiles: Array<{ id: string; content: string; quantity: number }>,
  stripHeight: number
): SparrowInput {
  const items: SparrowItem[] = [];

  for (const file of dxfFiles) {
    const parseResult = parseDxf(file.content);
    const sparrowInput = dxfToSparrow(parseResult, file.id, file.quantity, stripHeight);
    items.push(...sparrowInput.items);
  }

  return {
    name: 'web_quote_multi',
    strip_height: stripHeight,
    items,
  };
}
