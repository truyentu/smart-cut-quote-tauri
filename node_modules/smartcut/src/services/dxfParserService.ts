/**
 * DXF Parser Service
 * Parse DXF files to internal entity format using dxf-parser library
 */

import DxfParser, {
  type IEntity,
  type ICircleEntity,
  type IEllipseEntity,
  type ILineEntity,
  type IPolylineEntity,
  type ISplineEntity,
} from 'dxf-parser';
import { invoke } from '@tauri-apps/api/core';
import type { DxfEntity, DxfVertex, ParsedDxf } from '../types/dxfHealing';

// dxf-parser returns IEntity for every entity type. Geometry fields are optional
// here because diagnostic logging also inspects unsupported entity types.
type DiagnosticDxfEntity = IEntity & Partial<
  ICircleEntity & IEllipseEntity & ILineEntity & IPolylineEntity & ISplineEntity
>;

/**
 * Module-level spline debug collector — populated during extractSplineVertices
 * Reset at start of each parseDxfFile call
 */
const _splineDebugInfo: {
  handle: string;
  usedFitPoints: boolean;
  fitPointsCount: number;
  controlPointsCount: number;
  degree: number;
  hasKnots: boolean;
  outputVertexCount: number;
  bbox: { minX: number; maxX: number; minY: number; maxY: number; w: number; h: number } | null;
  isDegenerate: boolean;
  usedFallback: boolean;
}[] = [];

/**
 * Write debug log to file via Tauri
 */
async function writeParserDebugLog(content: string): Promise<void> {
  try {
    await invoke('write_debug_log', {
      path: 'E:/DEV_CONTEXT_PROJECTs/smart-cut-quote-tauri/debug_output/parser_spline_debug.json',
      content,
    });
  } catch (e) {
    console.warn('Could not write parser debug log:', e);
  }
}

/**
 * Parse DXF file from disk
 * @param filePath - Absolute path to DXF file
 * @returns Parsed entities, layers, and bounds
 */
export async function parseDxfFile(filePath: string): Promise<ParsedDxf> {
  // 1. Read file via Tauri
  const content = await invoke<string>('read_dxf_file', { path: filePath });

  // 2. Parse with dxf-parser
  const parser = new DxfParser();
  let dxf;

  try {
    dxf = parser.parseSync(content);
  } catch (error) {
    throw new Error(`Failed to parse DXF file: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }

  if (!dxf || !dxf.entities) {
    throw new Error('Invalid DXF file: No entities found');
  }

  // Reset spline debug collector for this parse run
  _splineDebugInfo.length = 0;

  // 3. Extract entities + collect debug info
  const entities: DxfEntity[] = [];
  const skippedTypes: Record<string, number> = {};
  const skippedEntitiesDetail: any[] = [];
  const emptyVerticesDetail: any[] = [];

  for (let i = 0; i < dxf.entities.length; i++) {
    const entity = dxf.entities[i] as DiagnosticDxfEntity;
    try {
      const parsed = parseEntity(entity, i);
      if (parsed) {
        entities.push(parsed);
      } else {
        const t = entity.type?.toUpperCase() || 'UNKNOWN';
        skippedTypes[t] = (skippedTypes[t] || 0) + 1;
        // Log detail for ALL skipped entities
        const detail: any = {
          index: i,
          type: t,
          handle: entity.handle,
          layer: entity.layer,
          allKeys: Object.keys(entity),
        };
        // Capture raw coordinate data by type
        if (t === 'ELLIPSE') {
          detail.center = entity.center;
          detail.majorAxisEndPoint = entity.majorAxisEndPoint;
          detail.axisRatio = entity.axisRatio;
          detail.startAngle = entity.startAngle;
          detail.endAngle = entity.endAngle;
        } else if (t === 'LINE') {
          detail.vertices = entity.vertices;
        } else if (t === 'SPLINE') {
          detail.controlPointsCount = entity.controlPoints?.length;
          detail.fitPointsCount = entity.fitPoints?.length;
          detail.firstControlPoint = entity.controlPoints?.[0];
        } else if (t === 'POLYLINE' || t === 'LWPOLYLINE') {
          detail.verticesCount = entity.vertices?.length;
          detail.firstVertex = entity.vertices?.[0];
        } else if (t === 'ARC' || t === 'CIRCLE') {
          detail.center = entity.center;
          detail.radius = entity.radius;
        }
        skippedEntitiesDetail.push(detail);

        // Also check: entity type IS supported but vertices came back empty
        const verts = extractVertices(entity);
        if (verts.length === 0) {
          emptyVerticesDetail.push({
            index: i,
            type: t,
            handle: entity.handle,
            reason: 'extractVertices returned empty',
            rawData: detail,
          });
        }
      }
    } catch (error) {
      console.warn(`Failed to parse entity ${entity.type}:`, error);
    }
  }

  // Log ALL LINE entities to check if boundary rectangle is complete
  const allLines = entities
    .filter(e => e.type === 'LINE')
    .map(e => ({
      id: e.id,
      layer: e.layer,
      start: e.vertices[0],
      end: e.vertices[1],
    }));

  // Find entities near the missing edge area (X: 3985, Y: 2608)
  const TARGET_X = 3985;
  const TARGET_Y = 2608;
  const SEARCH_RADIUS = 200;
  const nearbyEntities = entities.filter(e => {
    return e.vertices.some(v =>
      Math.abs(v.x - TARGET_X) < SEARCH_RADIUS &&
      Math.abs(v.y - TARGET_Y) < SEARCH_RADIUS
    );
  }).map(e => ({
    id: e.id,
    type: e.type,
    layer: e.layer,
    closed: e.metadata.closed,
    vertexCount: e.vertices.length,
    firstVertex: e.vertices[0],
    lastVertex: e.vertices[e.vertices.length - 1],
    allVertices: e.vertices.length <= 5 ? e.vertices : undefined,
    bbox: e.vertices.length > 5 ? {
      minX: Math.min(...e.vertices.map(v => v.x)),
      maxX: Math.max(...e.vertices.map(v => v.x)),
      minY: Math.min(...e.vertices.map(v => v.y)),
      maxY: Math.max(...e.vertices.map(v => v.y)),
    } : undefined,
  }));

  // === DIAGNOSTIC: Trace gap handles + check BLOCK/INSERT ===
  const gapHandles = ['F55', '13FD', '1402', '20C9', '21B7', '21B9', '22A7', '22B4', '22C1', '22D2', '22D5', '22D7', '22DA', '22DD', '22E0', '22F4', '22F6', '232F', '2332', '2333', '2336', '2385', '2388', '2389', '238C', '23CB', '23CE'];
  const gapHandleTrace: any[] = [];
  for (const h of gapHandles) {
    const rawEntity = dxf.entities.find((e: any) => e.handle === h) as DiagnosticDxfEntity | undefined;
    const parsedEntity = entities.find(e => e.id === `handle-${h}`);
    gapHandleTrace.push({
      handle: h,
      rawFound: !!rawEntity,
      rawType: rawEntity?.type,
      rawClosed: rawEntity?.closed,
      rawShape: rawEntity?.shape,
      rawControlPointsCount: rawEntity?.controlPoints?.length,
      parsedFound: !!parsedEntity,
      parsedType: parsedEntity?.type,
      parsedClosed: parsedEntity?.metadata?.closed,
      parsedVertexCount: parsedEntity?.vertices?.length,
      firstLastDistance: parsedEntity && parsedEntity.vertices.length >= 2
        ? Math.sqrt(
            Math.pow(parsedEntity.vertices[0].x - parsedEntity.vertices[parsedEntity.vertices.length - 1].x, 2) +
            Math.pow(parsedEntity.vertices[0].y - parsedEntity.vertices[parsedEntity.vertices.length - 1].y, 2)
          )
        : null,
    });
  }

  // === DIAGNOSTIC: Check for BLOCK/INSERT entities that may contain geometry ===
  const blockInfo: any = {
    hasBlocks: !!(dxf as any).blocks,
    blockNames: Object.keys((dxf as any).blocks || {}),
    blockEntityCounts: {} as Record<string, number>,
  };
  if ((dxf as any).blocks) {
    for (const [name, block] of Object.entries((dxf as any).blocks as Record<string, any>)) {
      const blockEntities = block.entities || [];
      blockInfo.blockEntityCounts[name] = blockEntities.length;
    }
  }
  // Check for INSERT entities in main entity list
  const insertEntities = dxf.entities.filter((e: any) => e.type?.toUpperCase() === 'INSERT');
  blockInfo.insertCount = insertEntities.length;
  blockInfo.insertDetails = insertEntities.slice(0, 10).map((e: any) => ({
    handle: e.handle,
    name: e.name,
    position: e.position,
    layer: e.layer,
  }));

  // === DIAGNOSTIC: Check ALL entity types in raw DXF ===
  const rawTypeCounts: Record<string, number> = {};
  for (const e of dxf.entities) {
    const t = (e.type || 'UNKNOWN').toUpperCase();
    rawTypeCounts[t] = (rawTypeCounts[t] || 0) + 1;
  }
  blockInfo.rawEntityTypeCounts = rawTypeCounts;

  // === DIAGNOSTIC: Dump block "6" content (154 entities) ===
  if ((dxf as any).blocks?.['6']) {
    const block6 = (dxf as any).blocks['6'];
    const block6Entities = block6.entities || [];
    const block6TypeCounts: Record<string, number> = {};
    for (const e of block6Entities) {
      const t = (e.type || 'UNKNOWN').toUpperCase();
      block6TypeCounts[t] = (block6TypeCounts[t] || 0) + 1;
    }
    // Get bounding box of block 6 entities to compare with gap locations
    let b6MinX = Infinity, b6MinY = Infinity, b6MaxX = -Infinity, b6MaxY = -Infinity;
    for (const e of block6Entities) {
      const pts = e.controlPoints || e.vertices || [];
      for (const p of pts) {
        if (p.x < b6MinX) b6MinX = p.x;
        if (p.y < b6MinY) b6MinY = p.y;
        if (p.x > b6MaxX) b6MaxX = p.x;
        if (p.y > b6MaxY) b6MaxY = p.y;
      }
      if (e.center) {
        const r = e.radius || 0;
        if (e.center.x - r < b6MinX) b6MinX = e.center.x - r;
        if (e.center.y - r < b6MinY) b6MinY = e.center.y - r;
        if (e.center.x + r > b6MaxX) b6MaxX = e.center.x + r;
        if (e.center.y + r > b6MaxY) b6MaxY = e.center.y + r;
      }
    }
    blockInfo.block6Detail = {
      entityCount: block6Entities.length,
      typeCounts: block6TypeCounts,
      position: block6.position,
      name: block6.name,
      bbox: { minX: b6MinX, minY: b6MinY, maxX: b6MaxX, maxY: b6MaxY },
      // ALL entities with first/last control points for coordinate matching
      allEntities: block6Entities.map((e: any) => {
        const pts = e.controlPoints || e.vertices || [];
        return {
          type: e.type,
          handle: e.handle,
          closed: e.closed,
          shape: e.shape,
          pointCount: pts.length,
          firstPoint: pts[0] ? { x: pts[0].x, y: pts[0].y } : null,
          lastPoint: pts.length > 0 ? { x: pts[pts.length - 1].x, y: pts[pts.length - 1].y } : null,
        };
      }),
    };
  }

  // === DIAGNOSTIC: Check if any entity type is being silently dropped ===
  // Compare raw count vs parsed count per type
  const parsedTypeCounts: Record<string, number> = {};
  for (const e of entities) {
    parsedTypeCounts[e.type] = (parsedTypeCounts[e.type] || 0) + 1;
  }
  blockInfo.parsedEntityTypeCounts = parsedTypeCounts;
  blockInfo.typeComparison = {
    raw: rawTypeCounts,
    parsed: parsedTypeCounts,
    note: 'SPLINE→SPLINE type in parsed, ELLIPSE→POLYLINE, LWPOLYLINE→POLYLINE',
  };

  // Write debug log
  await writeParserDebugLog(JSON.stringify({
    filePath,
    totalEntities: dxf.entities.length,
    parsedEntities: entities.length,
    skippedEntities: dxf.entities.length - entities.length,
    skippedByType: skippedTypes,
    skippedEntitiesDetail,
    blockInfo,
    gapHandleTrace,
    allLinesCount: allLines.length,
    allLines,
    nearbyEntitiesCount: nearbyEntities.length,
    // Spline debug: degenerate splines (bbox near zero)
    splineSummary: {
      total: _splineDebugInfo.length,
      usedFitPoints: _splineDebugInfo.filter(s => s.usedFitPoints).length,
      usedDeBoor: _splineDebugInfo.filter(s => !s.usedFitPoints && !s.usedFallback).length,
      usedFallback: _splineDebugInfo.filter(s => s.usedFallback).length,
      degenerate: _splineDebugInfo.filter(s => s.isDegenerate).length,
    },
    degenerateSplines: _splineDebugInfo.filter(s => s.isDegenerate),
    fallbackSplines: _splineDebugInfo.filter(s => s.usedFallback),
    // Bbox histogram: how many splines are too small to see at zoom-to-fit
    bboxHistogram: (() => {
      const withBbox = _splineDebugInfo.filter(s => s.bbox !== null);
      const maxDim = (s: typeof _splineDebugInfo[0]) => Math.max(s.bbox!.w, s.bbox!.h);
      return {
        total: withBbox.length,
        lessThan1:   withBbox.filter(s => maxDim(s) < 1).length,
        from1to10:   withBbox.filter(s => maxDim(s) >= 1   && maxDim(s) < 10).length,
        from10to50:  withBbox.filter(s => maxDim(s) >= 10  && maxDim(s) < 50).length,
        from50to100: withBbox.filter(s => maxDim(s) >= 50  && maxDim(s) < 100).length,
        over100:     withBbox.filter(s => maxDim(s) >= 100).length,
        minMaxDim: withBbox.length > 0 ? {
          min: Math.min(...withBbox.map(maxDim)),
          max: Math.max(...withBbox.map(maxDim)),
          avg: withBbox.reduce((sum, s) => sum + maxDim(s), 0) / withBbox.length,
        } : null,
        // Sample of 5 smallest splines for inspection
        smallest5: withBbox
          .sort((a, b) => maxDim(a) - maxDim(b))
          .slice(0, 5)
          .map(s => ({ handle: s.handle, w: s.bbox!.w, h: s.bbox!.h, controlPoints: s.controlPointsCount })),
      };
    })(),
  }, null, 2));

  if (entities.length === 0) {
    throw new Error('No supported entities found in DXF file');
  }

  // 4. Extract unique layers
  const layers = [...new Set(entities.map(e => e.layer))];

  // 5. Calculate bounds for camera setup
  const bounds = calculateBounds(entities);

  return { entities, layers, bounds };
}

/**
 * Parse a single DXF entity to internal format
 */
function parseEntity(entity: any, index: number): DxfEntity | null {
  const vertices = extractVertices(entity);

  if (vertices.length === 0) {
    return null; // Skip unsupported entities
  }

  const entityType = normalizeEntityType(entity.type);
  if (!entityType) {
    return null;
  }

  const metadata = calculateMetadata(entityType, vertices);

  // Store original geometry data for CIRCLE and ARC (needed for accurate reload in editor)
  if (entityType === 'CIRCLE' && entity.center && entity.radius) {
    metadata.center = { x: entity.center.x, y: entity.center.y };
    metadata.radius = entity.radius;
  } else if (entityType === 'ARC' && entity.center && entity.radius) {
    metadata.center = { x: entity.center.x, y: entity.center.y };
    metadata.radius = entity.radius;
    metadata.startAngle = entity.startAngle;
    metadata.endAngle = entity.endAngle;
  }

  // Use entity handle from DXF file if available, otherwise generate stable ID
  // This ensures entity IDs remain consistent across parse/save cycles
  const entityId = entity.handle
    ? `handle-${entity.handle}`
    : `entity-${index}-${entityType}`;

  // Store lineType for annotation detection during validation
  if (entity.lineType) {
    metadata.lineType = entity.lineType;
  }

  // Override closed flag from DXF entity's shape property (LWPOLYLINE/POLYLINE closed flag)
  // dxf-parser stores this as entity.shape = true for closed polylines
  // The vertex-based check may fail because closed polylines don't repeat the first vertex
  if (entity.shape === true || entity.closed === true) {
    metadata.closed = true;
  }

  return {
    id: entityId,
    type: entityType,
    layer: entity.layer || 'CUTTING',
    vertices,
    color: entity.color || 0xffffff,
    selected: false,
    metadata,
  };
}

/**
 * Normalize entity type to our supported types
 */
function normalizeEntityType(type: string): DxfEntity['type'] | null {
  const upperType = type.toUpperCase();

  switch (upperType) {
    case 'LINE':
      return 'LINE';
    case 'ARC':
      return 'ARC';
    case 'CIRCLE':
      return 'CIRCLE';
    case 'POLYLINE':
    case 'LWPOLYLINE':
      return 'POLYLINE';
    case 'SPLINE':
      return 'SPLINE';
    case 'ELLIPSE':
      return 'POLYLINE'; // Tessellate ellipse to polyline
    default:
      console.warn(`Unsupported entity type: ${type}`);
      return null;
  }
}

/**
 * Extract vertices from DXF entity
 */
function extractVertices(entity: any): DxfVertex[] {
  const type = entity.type.toUpperCase();

  switch (type) {
    case 'LINE':
      return extractLineVertices(entity);

    case 'POLYLINE':
    case 'LWPOLYLINE':
      return extractPolylineVertices(entity);

    case 'ARC':
      return extractArcVertices(entity);

    case 'CIRCLE':
      return extractCircleVertices(entity);

    case 'SPLINE':
      return extractSplineVertices(entity);

    case 'ELLIPSE':
      return extractEllipseVertices(entity);

    default:
      return [];
  }
}

/**
 * Extract vertices from LINE entity
 */
function extractLineVertices(entity: any): DxfVertex[] {
  if (!entity.vertices || entity.vertices.length < 2) {
    return [];
  }

  return [
    { x: entity.vertices[0].x, y: entity.vertices[0].y },
    { x: entity.vertices[1].x, y: entity.vertices[1].y },
  ];
}

/**
 * Extract vertices from POLYLINE/LWPOLYLINE entity
 */
function extractPolylineVertices(entity: any): DxfVertex[] {
  if (!entity.vertices || entity.vertices.length === 0) {
    return [];
  }

  return entity.vertices.map((v: any) => ({
    x: v.x,
    y: v.y,
  }));
}

/**
 * Extract vertices from ARC entity (sample to polyline)
 */
function extractArcVertices(entity: any): DxfVertex[] {
  if (!entity.center || !entity.radius) {
    return [];
  }

  const center = entity.center;
  const radius = entity.radius;
  const startAngle = entity.startAngle || 0;
  const endAngle = entity.endAngle || Math.PI * 2;

  return sampleArc(center, radius, startAngle, endAngle);
}

/**
 * Extract vertices from CIRCLE entity (sample to polyline)
 */
function extractCircleVertices(entity: any): DxfVertex[] {
  if (!entity.center || !entity.radius) {
    return [];
  }

  return sampleCircle(entity.center, entity.radius);
}

/**
 * Evaluate a B-spline curve using de Boor's algorithm.
 *
 * These DXF splines have no knot vectors stored by dxf-parser, so we generate
 * a uniform (or clamped) knot vector from the control point count and degree.
 *
 * Pattern observed in log data:
 * - degree 3 (cubic) Bezier segments
 * - repeated start/end control points (clamped B-spline convention)
 * - no knots stored → generate uniform clamped knot vector
 */
function evaluateBSpline(
  controlPoints: { x: number; y: number }[],
  degree: number,
  numSamples: number,
  providedKnots?: number[] | null
): DxfVertex[] {
  const n = controlPoints.length;
  if (n < 2) return controlPoints.map(p => ({ x: p.x, y: p.y }));

  const d = Math.min(degree || 3, n - 1);
  const m = n + d + 1; // knot vector length

  // Use provided knot vector if available, otherwise generate clamped uniform
  let knots: number[];
  if (providedKnots && providedKnots.length === m) {
    // Normalize provided knots to [0, 1]
    const kMin = providedKnots[0];
    const kMax = providedKnots[providedKnots.length - 1];
    const kRange = kMax - kMin;
    knots = kRange > 0
      ? providedKnots.map(k => (k - kMin) / kRange)
      : [...providedKnots];
  } else {
    // Generate clamped uniform knot vector
    knots = [];
    for (let i = 0; i < m; i++) {
      if (i <= d) knots.push(0);
      else if (i >= m - d - 1) knots.push(1);
      else knots.push((i - d) / (n - d));
    }
  }

  // de Boor's algorithm: evaluate at parameter t
  function deBoor(t: number): { x: number; y: number } {
    // Clamp t to valid range
    const tClamped = Math.max(0, Math.min(1 - 1e-10, t));

    // Find knot span index k such that knots[k] <= t < knots[k+1]
    let k = d;
    for (let i = d; i < m - d - 1; i++) {
      if (tClamped >= knots[i] && tClamped < knots[i + 1]) {
        k = i;
        break;
      }
    }

    // Copy relevant control points
    const pts: { x: number; y: number }[] = [];
    for (let i = k - d; i <= k; i++) {
      pts.push({ x: controlPoints[i].x, y: controlPoints[i].y });
    }

    // de Boor recursion
    for (let r = 1; r <= d; r++) {
      for (let j = d; j >= r; j--) {
        const i = j + k - d;
        const denom = knots[i + d - r + 1] - knots[i];
        const alpha = denom < 1e-10 ? 0 : (tClamped - knots[i]) / denom;
        pts[j].x = (1 - alpha) * pts[j - 1].x + alpha * pts[j].x;
        pts[j].y = (1 - alpha) * pts[j - 1].y + alpha * pts[j].y;
      }
    }

    return pts[d];
  }

  const result: DxfVertex[] = [];
  for (let i = 0; i <= numSamples; i++) {
    const t = i / numSamples;
    // For t=0 and t=1, use exact control point endpoints to guarantee
    // adjacent spline segments share the same endpoint coordinates.
    // de Boor clamps t < 1, so the last evaluated point is slightly off
    // from the last control point, creating tiny gaps between segments.
    if (i === 0) {
      result.push({ x: controlPoints[0].x, y: controlPoints[0].y });
    } else if (i === numSamples) {
      result.push({ x: controlPoints[n - 1].x, y: controlPoints[n - 1].y });
    } else {
      const pt = deBoor(t);
      result.push({ x: pt.x, y: pt.y });
    }
  }
  return result;
}

/**
 * Extract vertices from SPLINE entity (tessellate to polyline)
 *
 * Uses de Boor's algorithm to evaluate the B-spline curve accurately.
 * fitPoints (if available) are used directly as they lie on the curve.
 * controlPoints are evaluated via B-spline tessellation (NOT used directly).
 */
function extractSplineVertices(entity: any): DxfVertex[] {
  const handle = entity.handle || 'unknown';

  // Prefer fitPoints: these are actual points on the curve
  if (entity.fitPoints && entity.fitPoints.length >= 2) {
    const verts = entity.fitPoints.map((fp: any) => ({ x: fp.x, y: fp.y }));
    const bbox = computeBbox(verts);
    _splineDebugInfo.push({
      handle,
      usedFitPoints: true,
      fitPointsCount: entity.fitPoints.length,
      controlPointsCount: entity.controlPoints?.length ?? 0,
      degree: entity.degreeOfSplineCurve || entity.degree || 3,
      hasKnots: !!(entity.knotValues || entity.knots),
      outputVertexCount: verts.length,
      bbox,
      isDegenerate: bbox !== null && bbox.w < 0.01 && bbox.h < 0.01,
      usedFallback: false,
    });
    return verts;
  }

  // Use de Boor B-spline evaluation on controlPoints
  if (!entity.controlPoints || entity.controlPoints.length === 0) {
    return [];
  }

  // Use correct property names from dxf-parser
  const degree = entity.degreeOfSplineCurve || entity.degree || 3;
  const knotValues = entity.knotValues || entity.knots || null;
  const n = entity.controlPoints.length;
  const numSamples = Math.max(16, n * 4);

  const evaluated = evaluateBSpline(entity.controlPoints, degree, numSamples, knotValues);

  // Validate: if evaluation produced NaN/Infinity, fall back to control points
  const hasInvalidValues = evaluated.some(v => !isFinite(v.x) || !isFinite(v.y));
  if (hasInvalidValues || evaluated.length === 0) {
    const fallbackVerts = entity.controlPoints.map((cp: any) => ({ x: cp.x, y: cp.y }));
    const bbox = computeBbox(fallbackVerts);
    _splineDebugInfo.push({
      handle,
      usedFitPoints: false,
      fitPointsCount: entity.fitPoints?.length ?? 0,
      controlPointsCount: n,
      degree,
      hasKnots: !!knotValues,
      outputVertexCount: fallbackVerts.length,
      bbox,
      isDegenerate: bbox !== null && bbox.w < 0.01 && bbox.h < 0.01,
      usedFallback: true,
    });
    return fallbackVerts;
  }

  const bbox = computeBbox(evaluated);
  _splineDebugInfo.push({
    handle,
    usedFitPoints: false,
    fitPointsCount: entity.fitPoints?.length ?? 0,
    controlPointsCount: n,
    degree,
    hasKnots: !!knotValues,
    outputVertexCount: evaluated.length,
    bbox,
    isDegenerate: bbox !== null && bbox.w < 0.01 && bbox.h < 0.01,
    usedFallback: false,
  });

  return evaluated;
}

/**
 * Compute bounding box of a vertex array
 */
function computeBbox(verts: DxfVertex[]): { minX: number; maxX: number; minY: number; maxY: number; w: number; h: number } | null {
  if (verts.length === 0) return null;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const v of verts) {
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
  }
  return { minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY };
}

/**
 * Extract vertices from ELLIPSE entity (tessellate to polyline)
 *
 * DXF ELLIPSE properties (dxf-parser):
 *   center: { x, y, z }
 *   majorAxisEndPoint: { x, y, z }  — major axis vector relative to center
 *   axisRatio: number               — minor/major ratio (0..1)
 *   startAngle: number              — radians (default 0)
 *   endAngle: number                — radians (default 2π)
 */
function extractEllipseVertices(entity: any): DxfVertex[] {
  if (!entity.center || !entity.majorAxisEndPoint) {
    return [];
  }

  const cx = entity.center.x;
  const cy = entity.center.y;
  const mx = entity.majorAxisEndPoint.x;
  const my = entity.majorAxisEndPoint.y;
  const axisRatio = entity.axisRatio ?? 1;

  const a = Math.sqrt(mx * mx + my * my); // major radius
  const b = a * axisRatio;                // minor radius
  const rotation = Math.atan2(my, mx);    // ellipse rotation angle

  const startAngle = entity.startAngle ?? 0;
  let endAngle = entity.endAngle ?? Math.PI * 2;
  if (endAngle <= startAngle) {
    endAngle += Math.PI * 2;
  }

  const segments = 64;
  const step = (endAngle - startAngle) / segments;
  const vertices: DxfVertex[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = startAngle + step * i;
    const cosT = Math.cos(t);
    const sinT = Math.sin(t);
    const cosR = Math.cos(rotation);
    const sinR = Math.sin(rotation);
    vertices.push({
      x: cx + a * cosT * cosR - b * sinT * sinR,
      y: cy + a * cosT * sinR + b * sinT * cosR,
    });
  }

  return vertices;
}

/**
 * Sample arc to polyline vertices
 * @param center - Arc center point
 * @param radius - Arc radius
 * @param startAngle - Start angle in radians
 * @param endAngle - End angle in radians
 * @param segments - Number of line segments (default: 32)
 */
function sampleArc(
  center: { x: number; y: number },
  radius: number,
  startAngle: number,
  endAngle: number,
  segments: number = 32
): DxfVertex[] {
  const vertices: DxfVertex[] = [];

  // Normalize angles
  let start = startAngle;
  let end = endAngle;

  // Handle wrap-around
  if (end < start) {
    end += Math.PI * 2;
  }

  const angleRange = end - start;
  const step = angleRange / segments;

  for (let i = 0; i <= segments; i++) {
    const angle = start + step * i;
    vertices.push({
      x: center.x + radius * Math.cos(angle),
      y: center.y + radius * Math.sin(angle),
    });
  }

  return vertices;
}

/**
 * Sample circle to polyline vertices
 * @param center - Circle center point
 * @param radius - Circle radius
 * @param segments - Number of line segments (default: 64)
 */
function sampleCircle(
  center: { x: number; y: number },
  radius: number,
  segments: number = 64
): DxfVertex[] {
  const vertices: DxfVertex[] = [];
  const step = (Math.PI * 2) / segments;

  for (let i = 0; i <= segments; i++) {
    const angle = step * i;
    vertices.push({
      x: center.x + radius * Math.cos(angle),
      y: center.y + radius * Math.sin(angle),
    });
  }

  return vertices;
}

/**
 * Calculate entity metadata (closed, length, area)
 */
function calculateMetadata(
  type: DxfEntity['type'],
  vertices: DxfVertex[]
): DxfEntity['metadata'] {
  const closed = isClosedContour(type, vertices);
  const length = calculateLength(vertices);
  const area = closed ? calculateArea(vertices) : undefined;

  return { closed, length, area };
}

/**
 * Check if contour is closed
 */
function isClosedContour(type: DxfEntity['type'], vertices: DxfVertex[]): boolean {
  // Circles are always closed
  if (type === 'CIRCLE') {
    return true;
  }

  // Need at least 3 vertices to form a closed contour
  if (vertices.length < 3) {
    return false;
  }

  // Check if first and last vertex are the same (within tolerance)
  const first = vertices[0];
  const last = vertices[vertices.length - 1];

  const distance = Math.sqrt(
    Math.pow(last.x - first.x, 2) +
    Math.pow(last.y - first.y, 2)
  );

  return distance < 0.001; // 1 micron tolerance
}

/**
 * Calculate total length of polyline
 */
function calculateLength(vertices: DxfVertex[]): number {
  if (vertices.length < 2) {
    return 0;
  }

  let totalLength = 0;

  for (let i = 0; i < vertices.length - 1; i++) {
    const v1 = vertices[i];
    const v2 = vertices[i + 1];

    const segmentLength = Math.sqrt(
      Math.pow(v2.x - v1.x, 2) +
      Math.pow(v2.y - v1.y, 2)
    );

    totalLength += segmentLength;
  }

  return totalLength;
}

/**
 * Calculate area of closed polygon using Shoelace formula
 */
function calculateArea(vertices: DxfVertex[]): number {
  if (vertices.length < 3) {
    return 0;
  }

  let area = 0;

  for (let i = 0; i < vertices.length - 1; i++) {
    const v1 = vertices[i];
    const v2 = vertices[i + 1];

    area += v1.x * v2.y - v2.x * v1.y;
  }

  // Close the polygon
  const first = vertices[0];
  const last = vertices[vertices.length - 1];
  area += last.x * first.y - first.x * last.y;

  return Math.abs(area) / 2;
}

/**
 * Calculate bounding box for all entities
 */
function calculateBounds(entities: DxfEntity[]): ParsedDxf['bounds'] {
  if (entities.length === 0) {
    return { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const entity of entities) {
    for (const vertex of entity.vertices) {
      if (vertex.x < minX) minX = vertex.x;
      if (vertex.y < minY) minY = vertex.y;
      if (vertex.x > maxX) maxX = vertex.x;
      if (vertex.y > maxY) maxY = vertex.y;
    }
  }

  // Add 10% padding
  const paddingX = (maxX - minX) * 0.1;
  const paddingY = (maxY - minY) * 0.1;

  return {
    minX: minX - paddingX,
    minY: minY - paddingY,
    maxX: maxX + paddingX,
    maxY: maxY + paddingY,
  };
}

// generateId removed - now using entity.handle from DXF file for stable IDs
