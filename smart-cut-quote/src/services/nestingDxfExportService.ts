/**
 * True-Geometry Nesting DXF Exporter & MiniCAD Bridge (Package B)
 *
 * Exports nested sheet layouts as strict AC1021 mm ($INSUNITS = 4) DXF files
 * organized into 4 CAM-ready layers:
 *   - SHEET_BORDER : Sheet / remnant outline (non-cut, orange Continuous)
 *   - REMNANT_CUT  : Straight guillotine offcut line when usableRemnantWidth >= 300mm (green Dashed)
 *   - CUT_OUTER    : Outer part contours (cyan Continuous)
 *   - CUT_INNER    : Interior cutouts/holes & Part-in-Hole nested children (yellow Continuous)
 *
 * Preserves true CNC primitives (LINE, CIRCLE, ARC, LWPOLYLINE) with exact rigid
 * transformation (subtract centroid if !extTransform -> reflect Y -> rotate -> translate),
 * reversing ARC CCW start/end angles when reflected so circular arcs never invert.
 */

import DxfParser from 'dxf-parser';
import { getAppPlatform, isWebPlatform } from '../platform';
import type { CADEntity, Point2D } from '../lib/dxf-editor/types';
import type {
  DxfFile,
  NestingItemSource,
  NestingResult,
  Placement,
} from '../types/quote';
import { computePolygonAreaCentroid, transformPoint } from '../lib/svgHoleInjector';
import { inspectDxf, writeDxfCopy, type DxfDocument } from '../components/mini-cad/dxfDocument';
import type { CadLayer, LayerDocument } from '../components/mini-cad/layerDocument';
import { sha256, type DxfSource } from '../components/mini-cad/dxfFileSession';
import { queueCadExternalOpen } from '../components/mini-cad/workspaceSession';
import { useQuoteStore } from '../stores/quoteStore';
import { ensureMultipleStepQuotasAuthorized } from './stepUnfoldService';
import { isWebGuestRestricted, openWebAuthModal } from './webGuestMode';

export const NESTING_CAM_LAYERS = {
  SHEET_BORDER: 'SHEET_BORDER',
  REMNANT_CUT: 'REMNANT_CUT',
  CUT_OUTER: 'CUT_OUTER',
  CUT_INNER: 'CUT_INNER',
  CUT_COMMON: 'CUT_COMMON',
} as const;

export type NestingCamLayerId =
  (typeof NESTING_CAM_LAYERS)[keyof typeof NESTING_CAM_LAYERS];

export type CommonLineExportMode = 'off' | 'deduplicated' | 'cypcut_raw';

export interface CommonLineDeduplicationStats {
  sharedSegmentsCount: number;
  sharedLengthMm: number;
  removedDuplicateLengthMm: number;
}

const TWO_PI = Math.PI * 2;
const EPS = 1e-6;
const MAX_LWPOLYLINE_VERTICES = 990;
const MIN_USABLE_REMNANT_MM = 300;

const IGNORED_LAYER_PATTERNS = [
  /^dim/i,
  /^text/i,
  /^note/i,
  /^anno/i,
  /^defpoints$/i,
  /^center/i,
  /^hatch/i,
  /^title/i,
  /^border/i,
  /^(?:bend(?:_up|_down|_note|_line|_lines|_mark)?|iv_bend(?:_down)?|countersink_mark|forming_mark)$/i,
];

const IGNORED_LINETYPE_PATTERNS = [
  /center/i,
  /hidden/i,
  /phantom/i,
  /dash/i,
  /dot/i,
];

export type RawPartContourRole = 'outer' | 'inner';

type RawPartGeometry =
  | {
      type: 'LINE';
      start: Point2D;
      end: Point2D;
    }
  | {
      type: 'CIRCLE';
      center: Point2D;
      radius: number;
    }
  | {
      type: 'ARC';
      center: Point2D;
      radius: number;
      /** CCW start angle in radians [0, 2π) */
      startAngle: number;
      /** CCW end angle in radians [0, 2π) */
      endAngle: number;
    }
  | {
      type: 'POLYLINE';
      vertices: Point2D[];
      closed: boolean;
    };

export type RawPartEntity = RawPartGeometry & {
  role: RawPartContourRole;
};

export interface NestingSheetDxfSpec {
  sheetName: string;
  sheetWidth: number;
  sheetHeight: number;
  widthUsed: number;
  usableRemnantWidth?: number;
  placements: Placement[];
  /** Optional Phase 3 common-line CAM mode (default 'off') */
  commonLineMode?: CommonLineExportMode;
  /** Optional kerf gap (mm) used when deduplicating common-line edges (default 0) */
  commonLineKerfMm?: number;
}

export interface BuiltNestingDxf {
  sheetName: string;
  content: string;
  entities: CADEntity[];
  layerDoc: LayerDocument;
  document: DxfDocument;
  countsByLayer: Record<string, number>;
  deduplicationStats?: CommonLineDeduplicationStats;
}

/**
 * Normalize angle in radians strictly into [0, 2π).
 */
export function normalizeAngleRad(rad: number): number {
  const m = rad % TWO_PI;
  const positive = m < 0 ? m + TWO_PI : m;
  return Math.abs(positive - TWO_PI) < 1e-12 ? 0 : positive;
}

/**
 * Build the 4-layer CAM LayerDocument compatible with both CypCut/AutoCAD and MiniCAD.
 * Pass `includeCommonLineLayer = true` to include the 5th red `CUT_COMMON` layer for
 * deduplicated common-line cutting exports.
 */
export function createNestingCamLayerDocument(includeCommonLineLayer: boolean = false): LayerDocument {
  const layers = new Map<string, CadLayer>();

  layers.set('0', {
    id: '0',
    name: '0',
    color: '#ffffff',
    lineType: 'Continuous',
    lineWeight: '0.25',
    on: true,
    frozen: false,
    locked: false,
    external: false,
    reserved: true,
  });

  layers.set(NESTING_CAM_LAYERS.SHEET_BORDER, {
    id: NESTING_CAM_LAYERS.SHEET_BORDER,
    name: NESTING_CAM_LAYERS.SHEET_BORDER,
    color: '#ff9900',
    lineType: 'Continuous',
    lineWeight: '0.25',
    on: true,
    frozen: false,
    locked: false,
    external: false,
    reserved: false,
  });

  layers.set(NESTING_CAM_LAYERS.REMNANT_CUT, {
    id: NESTING_CAM_LAYERS.REMNANT_CUT,
    name: NESTING_CAM_LAYERS.REMNANT_CUT,
    color: '#00ff00',
    lineType: 'Dashed',
    lineWeight: '0.25',
    on: true,
    frozen: false,
    locked: false,
    external: false,
    reserved: false,
  });

  layers.set(NESTING_CAM_LAYERS.CUT_OUTER, {
    id: NESTING_CAM_LAYERS.CUT_OUTER,
    name: NESTING_CAM_LAYERS.CUT_OUTER,
    color: '#00ffff',
    lineType: 'Continuous',
    lineWeight: '0.25',
    on: true,
    frozen: false,
    locked: false,
    external: false,
    reserved: false,
  });

  layers.set(NESTING_CAM_LAYERS.CUT_INNER, {
    id: NESTING_CAM_LAYERS.CUT_INNER,
    name: NESTING_CAM_LAYERS.CUT_INNER,
    color: '#ffff00',
    lineType: 'Continuous',
    lineWeight: '0.25',
    on: true,
    frozen: false,
    locked: false,
    external: false,
    reserved: false,
  });

  if (includeCommonLineLayer) {
    layers.set(NESTING_CAM_LAYERS.CUT_COMMON, {
      id: NESTING_CAM_LAYERS.CUT_COMMON,
      name: NESTING_CAM_LAYERS.CUT_COMMON,
      color: '#ff0000',
      lineType: 'Continuous',
      lineWeight: '0.25',
      on: true,
      frozen: false,
      locked: false,
      external: false,
      reserved: false,
    });
  }

  return {
    layers,
    current: NESTING_CAM_LAYERS.CUT_OUTER,
    defaults: {
      color: 'ByLayer',
      lineType: 'ByLayer',
      lineWeight: 'ByLayer',
    },
    revision: 1,
  };
}

// ============================================================================
// Geometry Helpers
// ============================================================================

interface EntityBbox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function emptyBbox(): EntityBbox {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

function expandBbox(bbox: EntityBbox, x: number, y: number): void {
  if (x < bbox.minX) bbox.minX = x;
  if (y < bbox.minY) bbox.minY = y;
  if (x > bbox.maxX) bbox.maxX = x;
  if (y > bbox.maxY) bbox.maxY = y;
}

function mergeBbox(target: EntityBbox, src: EntityBbox): void {
  if (src.minX < target.minX) target.minX = src.minX;
  if (src.minY < target.minY) target.minY = src.minY;
  if (src.maxX > target.maxX) target.maxX = src.maxX;
  if (src.maxY > target.maxY) target.maxY = src.maxY;
}

function computeRawEntityBbox(e: RawPartGeometry): EntityBbox {
  const b = emptyBbox();
  if (e.type === 'LINE') {
    expandBbox(b, e.start.x, e.start.y);
    expandBbox(b, e.end.x, e.end.y);
  } else if (e.type === 'CIRCLE') {
    expandBbox(b, e.center.x - e.radius, e.center.y - e.radius);
    expandBbox(b, e.center.x + e.radius, e.center.y + e.radius);
  } else if (e.type === 'ARC') {
    const start = normalizeAngleRad(e.startAngle);
    const end = normalizeAngleRad(e.endAngle);
    const sweep = end > start ? end - start : end + TWO_PI - start;
    const samples = Math.max(8, Math.ceil((sweep / TWO_PI) * 32));
    for (let i = 0; i <= samples; i++) {
      const a = start + (sweep * i) / samples;
      expandBbox(b, e.center.x + e.radius * Math.cos(a), e.center.y + e.radius * Math.sin(a));
    }
  } else if (e.type === 'POLYLINE') {
    for (const v of e.vertices) {
      expandBbox(b, v.x, v.y);
    }
  }
  return b;
}

function getRawEntityEndpoints(e: RawPartGeometry): Point2D[] {
  if (e.type === 'LINE') return [e.start, e.end];
  if (e.type === 'ARC') {
    return [
      {
        x: e.center.x + e.radius * Math.cos(e.startAngle),
        y: e.center.y + e.radius * Math.sin(e.startAngle),
      },
      {
        x: e.center.x + e.radius * Math.cos(e.endAngle),
        y: e.center.y + e.radius * Math.sin(e.endAngle),
      },
    ];
  }
  if (e.type === 'POLYLINE' && !e.closed && e.vertices.length >= 2) {
    return [e.vertices[0], e.vertices[e.vertices.length - 1]];
  }
  return [];
}

/**
 * Clean consecutive duplicate vertices (and closing duplicate if closed=true)
 * so LWPOLYLINE strictly satisfies MiniCAD's validateStraightPath().
 */
export function sanitizePolylineVertices(vertices: Point2D[], closed: boolean): Point2D[] {
  const cleaned: Point2D[] = [];
  for (const pt of vertices) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    const prev = cleaned[cleaned.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 1e-5) {
      cleaned.push({ x: pt.x, y: pt.y });
    }
  }
  if (
    closed &&
    cleaned.length > 2 &&
    Math.hypot(
      cleaned[0].x - cleaned[cleaned.length - 1].x,
      cleaned[0].y - cleaned[cleaned.length - 1].y
    ) <= 1e-5
  ) {
    cleaned.pop();
  }
  return cleaned;
}

/**
 * Convert a DXF bulge segment from p1 -> p2 into a true CCW ARC primitive.
 * bulge = tan(includedAngle / 4); positive = CCW, negative = CW.
 */
function bulgeSegmentToArc(
  p1: Point2D,
  p2: Point2D,
  bulge: number
): Extract<RawPartGeometry, { type: 'ARC' }> | null {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord <= 1e-6 || !Number.isFinite(bulge) || Math.abs(bulge) <= 1e-7) return null;

  const theta = 4 * Math.atan(bulge); // signed sweep in (-2π, 2π)
  const sinHalf = Math.sin(Math.abs(theta) / 2);
  if (sinHalf <= 1e-7) return null;
  const radius = chord / (2 * sinHalf);
  if (!Number.isFinite(radius) || radius <= 1e-6 || radius > 1e6) return null;

  // Signed distance from chord midpoint to arc center along left normal (-dy/chord, dx/chord)
  const cotHalf = Math.cos(theta / 2) / Math.sin(theta / 2);
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const cx = mx - (dy / 2) * cotHalf;
  const cy = my + (dx / 2) * cotHalf;

  const a1 = normalizeAngleRad(Math.atan2(p1.y - cy, p1.x - cx));
  const a2 = normalizeAngleRad(Math.atan2(p2.y - cy, p2.x - cx));
  if (Math.abs(a1 - a2) <= 1e-9) return null;

  // DXF ARC is ALWAYS CCW: positive bulge goes CCW (a1 -> a2), negative bulge goes CW (so CCW is a2 -> a1)
  return {
    type: 'ARC',
    center: { x: cx, y: cy },
    radius,
    startAngle: bulge > 0 ? a1 : a2,
    endAngle: bulge > 0 ? a2 : a1,
  };
}

/**
 * Classify raw entities into connected loops (Union-Find on endpoints within tolerance)
 * and tag the outermost loop(s) as 'outer' and interior hole loops as 'inner'.
 */
function classifyOuterAndInnerEntities(
  rawEntities: RawPartGeometry[]
): RawPartEntity[] {
  if (rawEntities.length === 0) return [];
  if (rawEntities.length === 1) {
    return [{ ...rawEntities[0], role: 'outer' } as RawPartEntity];
  }

  const n = rawEntities.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r];
    while (parent[i] !== r) {
      const next = parent[i];
      parent[i] = r;
      i = next;
    }
    return r;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  const endpointsList = rawEntities.map(getRawEntityEndpoints);
  const CONNECT_TOL = 0.5;

  for (let i = 0; i < n; i++) {
    const epsI = endpointsList[i];
    if (epsI.length === 0) continue;
    for (let j = i + 1; j < n; j++) {
      const epsJ = endpointsList[j];
      if (epsJ.length === 0) continue;
      let connected = false;
      for (const a of epsI) {
        for (const b of epsJ) {
          if (Math.hypot(a.x - b.x, a.y - b.y) <= CONNECT_TOL) {
            connected = true;
            break;
          }
        }
        if (connected) break;
      }
      if (connected) union(i, j);
    }
  }

  // Group into connected components and compute component bounding boxes
  const compMap = new Map<number, { indices: number[]; bbox: EntityBbox; area: number }>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    let comp = compMap.get(root);
    if (!comp) {
      comp = { indices: [], bbox: emptyBbox(), area: 0 };
      compMap.set(root, comp);
    }
    comp.indices.push(i);
    mergeBbox(comp.bbox, computeRawEntityBbox(rawEntities[i]));
  }

  let largestRoot = -1;
  let largestArea = -1;
  for (const [root, comp] of compMap.entries()) {
    const w = Math.max(0, comp.bbox.maxX - comp.bbox.minX);
    const h = Math.max(0, comp.bbox.maxY - comp.bbox.minY);
    comp.area = w * h;
    if (comp.area > largestArea) {
      largestArea = comp.area;
      largestRoot = root;
    }
  }

  const outerComp = compMap.get(largestRoot);
  const outerBbox = outerComp?.bbox;
  const INSIDE_TOL = 0.25;

  const compRole = new Map<number, RawPartContourRole>();
  for (const [root, comp] of compMap.entries()) {
    if (root === largestRoot || !outerBbox) {
      compRole.set(root, 'outer');
      continue;
    }
    const strictlyInside =
      comp.bbox.minX >= outerBbox.minX - INSIDE_TOL &&
      comp.bbox.maxX <= outerBbox.maxX + INSIDE_TOL &&
      comp.bbox.minY >= outerBbox.minY - INSIDE_TOL &&
      comp.bbox.maxY <= outerBbox.maxY + INSIDE_TOL &&
      comp.area < largestArea * 0.99;
    compRole.set(root, strictlyInside ? 'inner' : 'outer');
  }

  return rawEntities.map((e, i) => ({
    ...e,
    role: compRole.get(find(i)) || 'outer',
  })) as RawPartEntity[];
}

/**
 * Parse raw DXF file content into true-geometry RawPartEntity records (LINE, CIRCLE, ARC, POLYLINE).
 * Preserves exact circles and arcs, expands bulged LWPOLYLINEs into exact ARCs, and filters out annotations.
 */
export function extractRawPartEntitiesFromDxfContent(
  dxfContent: string,
  allowedEntityIds?: string[]
): RawPartEntity[] {
  const parser = new DxfParser();
  const parsed = parser.parseSync(dxfContent);
  if (!parsed || !Array.isArray(parsed.entities) || parsed.entities.length === 0) {
    return [];
  }

  const allowedHandleSet =
    allowedEntityIds && allowedEntityIds.length > 0
      ? new Set(
          allowedEntityIds.map((id) =>
            id
              .replace(/^handle-/i, '')
              .replace(/^dxf:/i, '')
              .toUpperCase()
          )
        )
      : null;

  const rawEntities: RawPartGeometry[] = [];

  for (const entity of parsed.entities as any[]) {
    if (!entity || !entity.type) continue;
    const type = String(entity.type).toUpperCase();

    if (allowedHandleSet && entity.handle) {
      const normHandle = String(entity.handle).toUpperCase();
      if (!allowedHandleSet.has(normHandle)) continue;
    }

    // Skip non-cut annotation entities/layers/linetypes
    const layerName = String(entity.layer || '0');
    if (IGNORED_LAYER_PATTERNS.some((re) => re.test(layerName))) continue;
    const lineType = String(entity.lineType || '');
    if (lineType && IGNORED_LINETYPE_PATTERNS.some((re) => re.test(lineType))) continue;

    if (type === 'LINE' && Array.isArray(entity.vertices) && entity.vertices.length >= 2) {
      const s = { x: Number(entity.vertices[0].x), y: Number(entity.vertices[0].y) };
      const e = { x: Number(entity.vertices[1].x), y: Number(entity.vertices[1].y) };
      if (
        Number.isFinite(s.x) &&
        Number.isFinite(s.y) &&
        Number.isFinite(e.x) &&
        Number.isFinite(e.y) &&
        Math.hypot(e.x - s.x, e.y - s.y) > EPS
      ) {
        rawEntities.push({ type: 'LINE', start: s, end: e });
      }
    } else if (type === 'CIRCLE' && entity.center && Number(entity.radius) > EPS) {
      const cx = Number(entity.center.x);
      const cy = Number(entity.center.y);
      const r = Number(entity.radius);
      if (Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(r) && r > EPS) {
        rawEntities.push({ type: 'CIRCLE', center: { x: cx, y: cy }, radius: r });
      }
    } else if (type === 'ARC' && entity.center && Number(entity.radius) > EPS) {
      const cx = Number(entity.center.x);
      const cy = Number(entity.center.y);
      const r = Number(entity.radius);
      // dxf-parser returns ARC startAngle/endAngle in RADIANS
      const sa = normalizeAngleRad(Number(entity.startAngle ?? 0));
      const ea = normalizeAngleRad(Number(entity.endAngle ?? 0));
      if (Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(r) && r > EPS) {
        if (Math.abs(sa - ea) <= 1e-9) {
          rawEntities.push({ type: 'CIRCLE', center: { x: cx, y: cy }, radius: r });
        } else {
          rawEntities.push({
            type: 'ARC',
            center: { x: cx, y: cy },
            radius: r,
            startAngle: sa,
            endAngle: ea,
          });
        }
      }
    } else if (
      (type === 'LWPOLYLINE' || type === 'POLYLINE') &&
      Array.isArray(entity.vertices) &&
      entity.vertices.length >= 2
    ) {
      const closed = Boolean(entity.shape || entity.closed);
      const verts: Array<{ x: number; y: number; bulge?: number }> = entity.vertices.map(
        (v: any) => ({
          x: Number(v.x),
          y: Number(v.y),
          bulge: Number(v.bulge || 0),
        })
      );
      const hasBulge = verts.some((v) => v.bulge && Math.abs(v.bulge) > 1e-6);

      if (hasBulge) {
        // Expand bulged polyline into exact LINE + ARC segments (true CNC arcs!)
        const segCount = closed ? verts.length : verts.length - 1;
        for (let i = 0; i < segCount; i++) {
          const p1 = verts[i];
          const p2 = verts[(i + 1) % verts.length];
          if (Math.hypot(p2.x - p1.x, p2.y - p1.y) <= EPS) continue;
          if (p1.bulge && Math.abs(p1.bulge) > 1e-6) {
            const arc = bulgeSegmentToArc(p1, p2, p1.bulge);
            if (arc) {
              rawEntities.push(arc);
              continue;
            }
          }
          rawEntities.push({
            type: 'LINE',
            start: { x: p1.x, y: p1.y },
            end: { x: p2.x, y: p2.y },
          });
        }
      } else {
        const cleaned = sanitizePolylineVertices(
          verts.map((v) => ({ x: v.x, y: v.y })),
          closed
        );
        if (cleaned.length >= (closed ? 3 : 2)) {
          rawEntities.push({ type: 'POLYLINE', vertices: cleaned, closed });
        }
      }
    } else if (type === 'ELLIPSE' && entity.center && entity.majorAxisEndPoint) {
      const cx = Number(entity.center.x);
      const cy = Number(entity.center.y);
      const mx = Number(entity.majorAxisEndPoint.x);
      const my = Number(entity.majorAxisEndPoint.y);
      const majorLen = Math.hypot(mx, my);
      const ratio = Number(entity.axisRatio ?? 1);
      const startParam = Number(entity.startAngle ?? 0);
      const endParam = Number(entity.endAngle ?? TWO_PI);
      if (majorLen > EPS && ratio > EPS) {
        const rot = Math.atan2(my, mx);
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);
        const minorLen = majorLen * ratio;
        const full = Math.abs(endParam - startParam) >= TWO_PI - 1e-4;
        const sweep = full
          ? TWO_PI
          : endParam > startParam
          ? endParam - startParam
          : endParam + TWO_PI - startParam;
        const steps = 64;
        const pts: Point2D[] = [];
        for (let i = 0; i < (full ? steps : steps + 1); i++) {
          const t = startParam + (sweep * i) / steps;
          const lx = majorLen * Math.cos(t);
          const ly = minorLen * Math.sin(t);
          pts.push({
            x: cx + lx * cosR - ly * sinR,
            y: cy + lx * sinR + ly * cosR,
          });
        }
        const cleaned = sanitizePolylineVertices(pts, full);
        if (cleaned.length >= (full ? 3 : 2)) {
          rawEntities.push({ type: 'POLYLINE', vertices: cleaned, closed: full });
        }
      }
    } else if (type === 'SPLINE' && Array.isArray(entity.controlPoints) && entity.controlPoints.length >= 2) {
      const pts: Point2D[] = (entity.fitPoints?.length >= 2 ? entity.fitPoints : entity.controlPoints).map(
        (p: any) => ({ x: Number(p.x), y: Number(p.y) })
      );
      const closed = Boolean(entity.closed);
      const cleaned = sanitizePolylineVertices(pts, closed);
      if (cleaned.length >= (closed ? 3 : 2)) {
        rawEntities.push({ type: 'POLYLINE', vertices: cleaned, closed });
      }
    }
  }

  return classifyOuterAndInnerEntities(rawEntities);
}

/**
 * Fallback geometry extractor from stored DxfFile.partPolygon (exterior + holes).
 */
export function extractPartEntitiesFromPolygon(
  partPolygon: NonNullable<DxfFile['partPolygon']>
): RawPartEntity[] {
  const result: RawPartEntity[] = [];

  if (partPolygon.exterior && partPolygon.exterior.length >= 3) {
    const extVerts = sanitizePolylineVertices(
      partPolygon.exterior.map(([x, y]) => ({ x, y })),
      true
    );
    if (extVerts.length >= 3) {
      result.push({ type: 'POLYLINE', vertices: extVerts, closed: true, role: 'outer' });
    }
  }

  for (const hole of partPolygon.holes || []) {
    if (!hole || hole.length < 3) continue;
    const holeVerts = sanitizePolylineVertices(
      hole.map(([x, y]) => ({ x, y })),
      true
    );
    if (holeVerts.length >= 3) {
      result.push({ type: 'POLYLINE', vertices: holeVerts, closed: true, role: 'inner' });
    }
  }

  return result;
}

/**
 * Transform a single RawPartEntity according to a nesting Placement and emit
 * one or more MiniCAD/AC1021-compatible CADEntity records.
 */
export function transformRawPartEntity(
  entity: RawPartEntity,
  placement: Placement,
  centroid: { cx: number; cy: number },
  layer: NestingCamLayerId,
  allocateId: () => string,
  offsetX: number = 0,
  offsetY: number = 0
): CADEntity[] {
  const useDirectExt = placement.extTransform === true;
  const cx = useDirectExt ? 0 : centroid.cx;
  const cy = useDirectExt ? 0 : centroid.cy;
  const rotDeg = placement.rotation || 0;
  const rotRad = (rotDeg * Math.PI) / 180;
  const reflected = Boolean(placement.reflected);
  const tx = placement.x + offsetX;
  const ty = placement.y + offsetY;

  const xformPt = (p: Point2D): Point2D => {
    const [nx, ny] = transformPoint(p.x - cx, p.y - cy, rotDeg, tx, ty, reflected);
    return { x: nx, y: ny };
  };

  const baseStyle = {
    layer,
    color: 'ByLayer',
    visible: true,
    locked: false,
  } as const;

  if (entity.type === 'LINE') {
    const start = xformPt(entity.start);
    const end = xformPt(entity.end);
    if (Math.hypot(end.x - start.x, end.y - start.y) <= EPS) return [];
    return [{ id: allocateId(), type: 'LINE', start, end, ...baseStyle }];
  }

  if (entity.type === 'CIRCLE') {
    if (entity.radius <= EPS) return [];
    const center = xformPt(entity.center);
    return [{ id: allocateId(), type: 'CIRCLE', center, radius: entity.radius, ...baseStyle }];
  }

  if (entity.type === 'ARC') {
    if (entity.radius <= EPS) return [];
    const center = xformPt(entity.center);
    // CRITICAL CNC/CAD MATH:
    // Reflection across X-axis negates angles (CCW -> CW), so CCW arc swaps start & end!
    const startAngle = reflected
      ? normalizeAngleRad(rotRad - entity.endAngle)
      : normalizeAngleRad(entity.startAngle + rotRad);
    const endAngle = reflected
      ? normalizeAngleRad(rotRad - entity.startAngle)
      : normalizeAngleRad(entity.endAngle + rotRad);

    if (Math.abs(startAngle - endAngle) <= 1e-10) {
      return [{ id: allocateId(), type: 'CIRCLE', center, radius: entity.radius, ...baseStyle }];
    }
    return [
      {
        id: allocateId(),
        type: 'ARC',
        center,
        radius: entity.radius,
        startAngle,
        endAngle,
        ...baseStyle,
      },
    ];
  }

  // POLYLINE
  const transformedVerts = sanitizePolylineVertices(
    entity.vertices.map(xformPt),
    entity.closed
  );
  if (transformedVerts.length < (entity.closed ? 3 : 2)) return [];

  // MiniCAD strict AC1021 profile enforces <= 1000 vertices per LWPOLYLINE.
  // If a dense polyline exceeds MAX_LWPOLYLINE_VERTICES, split cleanly into open chunks.
  if (transformedVerts.length <= MAX_LWPOLYLINE_VERTICES) {
    return [
      {
        id: allocateId(),
        type: 'POLYLINE',
        vertices: transformedVerts,
        closed: entity.closed,
        ...baseStyle,
      },
    ];
  }

  const closedLoop = entity.closed
    ? [...transformedVerts, transformedVerts[0]]
    : transformedVerts;
  const out: CADEntity[] = [];
  let startIdx = 0;
  while (startIdx < closedLoop.length - 1) {
    const endIdx = Math.min(startIdx + MAX_LWPOLYLINE_VERTICES, closedLoop.length);
    const slice = closedLoop.slice(startIdx, endIdx);
    if (slice.length >= 2) {
      out.push({
        id: allocateId(),
        type: 'POLYLINE',
        vertices: slice,
        closed: false,
        ...baseStyle,
      });
    }
    startIdx = endIdx - 1;
  }
  return out;
}

// ============================================================================
// Phase 3: Geometry-Safe CAM Common-Line Straight-Segment Deduplicator
// ============================================================================

// Any collinear shared straight edge >= 0.5mm (e.g. 8mm U-bracket shoulders or 3-5mm
// touching flange edges) MUST be deduplicated in CAM DXF so the laser never double-cuts!
const MIN_COMMON_LINE_OVERLAP_MM = 0.5;
const MIN_REMAINING_STUB_MM = 0.05;
const PARALLEL_CROSS_TOL = 0.00262; // sin(0.15°)

interface TrackedOuterEntity {
  partInstanceIdx: number;
  entity: CADEntity;
}

interface ExtractedStraightSegment {
  recordIdx: number;
  partInstanceIdx: number;
  p1: Point2D;
  p2: Point2D;
  /** Canonical half-plane unit direction vector (`ux > 0`, or `ux == 0 && uy > 0`) */
  ux: number;
  uy: number;
  /** Normal vector `(-uy, ux)` */
  nx: number;
  ny: number;
  /** Length in mm */
  len: number;
  /** Projection along `(ux, uy)` of `p1` and `p2` */
  tP1: number;
  tP2: number;
  tMin: number;
  tMax: number;
  /** Intervals `[a, b]` (in `t` along `(ux, uy)`) subtracted because they moved to `CUT_COMMON` */
  subtracted: Array<[number, number]>;
}

interface CommonCandidate {
  p1: Point2D;
  p2: Point2D;
  ux: number;
  uy: number;
  nx: number;
  ny: number;
  tMin: number;
  tMax: number;
}

function dist2D(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function canonicalDir(dx: number, dy: number, len: number): { ux: number; uy: number } {
  let ux = dx / len;
  let uy = dy / len;
  if (ux < -1e-9 || (Math.abs(ux) <= 1e-9 && uy < 0)) {
    ux = -ux;
    uy = -uy;
  }
  return { ux, uy };
}

function pointToLinePerpDist(pt: Point2D, linePt: Point2D, nx: number, ny: number): number {
  return Math.abs((pt.x - linePt.x) * nx + (pt.y - linePt.y) * ny);
}

function merge1DIntervals(
  intervals: Array<[number, number]>,
  mergeGap: number = 0.05
): Array<[number, number]> {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out: Array<[number, number]> = [[sorted[0][0], sorted[0][1]]];
  for (let i = 1; i < sorted.length; i++) {
    const cur = out[out.length - 1];
    const [s, e] = sorted[i];
    if (s <= cur[1] + mergeGap) {
      if (e > cur[1]) cur[1] = e;
    } else {
      out.push([s, e]);
    }
  }
  return out;
}

function subtractIntervals(
  baseMin: number,
  baseMax: number,
  cuts: Array<[number, number]>
): Array<[number, number]> {
  if (cuts.length === 0) return [[baseMin, baseMax]];
  const merged = merge1DIntervals(cuts, 0.02);
  const kept: Array<[number, number]> = [];
  let cursor = baseMin;
  for (const [cs, ce] of merged) {
    const s = Math.max(baseMin, cs);
    const e = Math.min(baseMax, ce);
    if (e <= s) continue;
    if (s - cursor >= MIN_REMAINING_STUB_MM) {
      kept.push([cursor, s]);
    }
    cursor = Math.max(cursor, e);
  }
  if (baseMax - cursor >= MIN_REMAINING_STUB_MM) {
    kept.push([cursor, baseMax]);
  }
  return kept;
}

function pointAlongSegmentAtT(seg: ExtractedStraightSegment, t: number): Point2D {
  const denom = seg.tP2 - seg.tP1;
  if (Math.abs(denom) <= 1e-12) return { x: seg.p1.x, y: seg.p1.y };
  const alpha = Math.max(0, Math.min(1, (t - seg.tP1) / denom));
  return {
    x: seg.p1.x + (seg.p2.x - seg.p1.x) * alpha,
    y: seg.p1.y + (seg.p2.y - seg.p1.y) * alpha,
  };
}

function rechainSegmentsToOuterEntities(
  orientedPieces: Array<[Point2D, Point2D]>,
  allocateId: () => string
): CADEntity[] {
  if (orientedPieces.length === 0) return [];

  const chains: Point2D[][] = [];
  for (const [p1, p2] of orientedPieces) {
    if (dist2D(p1, p2) < MIN_REMAINING_STUB_MM) continue;
    const lastChain = chains[chains.length - 1];
    if (lastChain && dist2D(lastChain[lastChain.length - 1], p1) <= 1e-3) {
      lastChain.push(p2);
    } else {
      chains.push([p1, p2]);
    }
  }

  // Wrap-around merge for closed contours that lost an interior edge (e.g. square -> 1 U-polyline)
  if (
    chains.length >= 2 &&
    dist2D(chains[chains.length - 1][chains[chains.length - 1].length - 1], chains[0][0]) <= 1e-3
  ) {
    const tail = chains.pop()!;
    chains[0] = [...tail, ...chains[0].slice(1)];
  }

  const baseStyle = {
    layer: NESTING_CAM_LAYERS.CUT_OUTER,
    color: 'ByLayer',
    visible: true,
    locked: false,
  } as const;

  const out: CADEntity[] = [];
  for (const chain of chains) {
    if (chain.length < 2) continue;
    if (chain.length === 2) {
      out.push({
        id: allocateId(),
        type: 'LINE',
        start: chain[0],
        end: chain[1],
        ...baseStyle,
      });
    } else if (chain.length <= MAX_LWPOLYLINE_VERTICES) {
      const isClosedLoop =
        chain.length >= 4 && dist2D(chain[0], chain[chain.length - 1]) <= 1e-3;
      out.push({
        id: allocateId(),
        type: 'POLYLINE',
        vertices: isClosedLoop ? chain.slice(0, -1) : chain,
        closed: isClosedLoop,
        ...baseStyle,
      });
    } else {
      let idx = 0;
      while (idx < chain.length - 1) {
        const endIdx = Math.min(idx + MAX_LWPOLYLINE_VERTICES, chain.length);
        const slice = chain.slice(idx, endIdx);
        if (slice.length >= 2) {
          out.push({
            id: allocateId(),
            type: 'POLYLINE',
            vertices: slice,
            closed: false,
            ...baseStyle,
          });
        }
        idx = endIdx - 1;
      }
    }
  }
  return out;
}

/**
 * Pure CAM Common-Line Straight-Segment Deduplicator.
 *
 * Operates STRICTLY on `CUT_OUTER` straight edges (`LINE` and `POLYLINE` straight edges)
 * belonging to DIFFERENT part instances on the same sheet:
 * - Never touches `CUT_INNER`, `SHEET_BORDER`, `REMNANT_CUT`, `CIRCLE`, or `ARC`.
 * - Leaves non-participating parts intact as closed `LWPOLYLINE`s.
 * - Emits exactly ONE canonical `LINE` on `CUT_COMMON` per merged shared interval.
 * - Trims overlapping intervals out of both source `CUT_OUTER` segments and re-chains
 *   remaining outer edges into continuous open polylines / lines.
 */
export function deduplicateCommonLineOuterEntities(
  outerRecords: readonly TrackedOuterEntity[],
  commonLineKerfMm: number,
  allocateId: () => string,
  minOverlapMm: number = MIN_COMMON_LINE_OVERLAP_MM
): {
  outerEntities: CADEntity[];
  commonLineEntities: CADEntity[];
  stats: CommonLineDeduplicationStats;
} {
  const maxPerpDist = Math.max(0.05, Math.max(0, commonLineKerfMm) + 0.05);
  const segsByRecord: ExtractedStraightSegment[][] = outerRecords.map(() => []);
  const allSegs: ExtractedStraightSegment[] = [];
  let totalOriginalStraightLen = 0;

  const pushStraight = (
    recordIdx: number,
    partInstanceIdx: number,
    p1: Point2D,
    p2: Point2D
  ) => {
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return;
    const { ux, uy } = canonicalDir(dx, dy, len);
    const nx = -uy;
    const ny = ux;
    const tP1 = p1.x * ux + p1.y * uy;
    const tP2 = p2.x * ux + p2.y * uy;
    const seg: ExtractedStraightSegment = {
      recordIdx,
      partInstanceIdx,
      p1,
      p2,
      ux,
      uy,
      nx,
      ny,
      len,
      tP1,
      tP2,
      tMin: Math.min(tP1, tP2),
      tMax: Math.max(tP1, tP2),
      subtracted: [],
    };
    segsByRecord[recordIdx].push(seg);
    allSegs.push(seg);
    totalOriginalStraightLen += len;
  };

  for (let rIdx = 0; rIdx < outerRecords.length; rIdx++) {
    const { partInstanceIdx, entity } = outerRecords[rIdx];
    if (entity.type === 'LINE') {
      pushStraight(rIdx, partInstanceIdx, entity.start, entity.end);
    } else if (entity.type === 'POLYLINE' && entity.vertices.length >= 2) {
      const verts = entity.vertices;
      const edgeCount = entity.closed ? verts.length : verts.length - 1;
      for (let i = 0; i < edgeCount; i++) {
        pushStraight(rIdx, partInstanceIdx, verts[i], verts[(i + 1) % verts.length]);
      }
    }
  }

  // Bucket segments by quantized angle (1° bins, checking bin + neighbor bins for boundary safety)
  // so common-line matching runs in ~O(N) even on 310-part industrial sheets!
  const angleBins = new Map<number, ExtractedStraightSegment[]>();
  const NUM_ANGLE_BINS = 180;
  for (const s of allSegs) {
    if (s.len < minOverlapMm - 1e-4) continue;
    const deg = (Math.atan2(s.uy, s.ux) * 180) / Math.PI;
    const bin = ((Math.round(deg) % NUM_ANGLE_BINS) + NUM_ANGLE_BINS) % NUM_ANGLE_BINS;
    const list = angleBins.get(bin);
    if (list) list.push(s);
    else angleBins.set(bin, [s]);
  }

  const commonCandidates: CommonCandidate[] = [];
  const checkPair = (a: ExtractedStraightSegment, b: ExtractedStraightSegment) => {
    if (a.partInstanceIdx === b.partInstanceIdx) return;
    const cross = Math.abs(a.ux * b.uy - a.uy * b.ux);
    if (cross > PARALLEL_CROSS_TOL) return;

    // Shared reference unit axis
    let ax = a.ux + b.ux;
    let ay = a.uy + b.uy;
    const alen = Math.hypot(ax, ay);
    if (alen <= 1e-9) return;
    ax /= alen;
    ay /= alen;
    const { ux, uy } = canonicalDir(ax, ay, 1);
    const nx = -uy;
    const ny = ux;

    const a0 = Math.min(a.p1.x * ux + a.p1.y * uy, a.p2.x * ux + a.p2.y * uy);
    const a1 = Math.max(a.p1.x * ux + a.p1.y * uy, a.p2.x * ux + a.p2.y * uy);
    const b0 = Math.min(b.p1.x * ux + b.p1.y * uy, b.p2.x * ux + b.p2.y * uy);
    const b1 = Math.max(b.p1.x * ux + b.p1.y * uy, b.p2.x * ux + b.p2.y * uy);

    const ovStart = Math.max(a0, b0);
    const ovEnd = Math.min(a1, b1);
    if (ovEnd - ovStart < minOverlapMm - 1e-4) return;

    // Evaluate perpendicular distance AT the overlap midpoint (translation-invariant across 3000mm sheet!)
    const tMid = 0.5 * (ovStart + ovEnd);
    const aDist = a.p1.x * nx + a.p1.y * ny;
    const bDist = b.p1.x * nx + b.p1.y * ny;
    const pMidA: Point2D = { x: ux * tMid + nx * aDist, y: uy * tMid + ny * aDist };
    const pMidB: Point2D = { x: ux * tMid + nx * bDist, y: uy * tMid + ny * bDist };
    const perpDist = Math.max(
      pointToLinePerpDist(pMidA, b.p1, b.nx, b.ny),
      pointToLinePerpDist(pMidB, a.p1, a.nx, a.ny)
    );
    if (perpDist > maxPerpDist) return;

    // Project exact overlap endpoints back onto A and B
    const pStartA: Point2D = { x: ux * ovStart + nx * aDist, y: uy * ovStart + ny * aDist };
    const pEndA: Point2D = { x: ux * ovEnd + nx * aDist, y: uy * ovEnd + ny * aDist };
    const pStartB: Point2D = { x: ux * ovStart + nx * bDist, y: uy * ovStart + ny * bDist };
    const pEndB: Point2D = { x: ux * ovEnd + nx * bDist, y: uy * ovEnd + ny * bDist };

    const aCut0 = Math.min(
      pStartA.x * a.ux + pStartA.y * a.uy,
      pEndA.x * a.ux + pEndA.y * a.uy
    );
    const aCut1 = Math.max(
      pStartA.x * a.ux + pStartA.y * a.uy,
      pEndA.x * a.ux + pEndA.y * a.uy
    );
    const bCut0 = Math.min(
      pStartB.x * b.ux + pStartB.y * b.uy,
      pEndB.x * b.ux + pEndB.y * b.uy
    );
    const bCut1 = Math.max(
      pStartB.x * b.ux + pStartB.y * b.uy,
      pEndB.x * b.ux + pEndB.y * b.uy
    );
    a.subtracted.push([aCut0, aCut1]);
    b.subtracted.push([bCut0, bCut1]);

    const midStart: Point2D = {
      x: 0.5 * (pStartA.x + pStartB.x),
      y: 0.5 * (pStartA.y + pStartB.y),
    };
    const midEnd: Point2D = {
      x: 0.5 * (pEndA.x + pEndB.x),
      y: 0.5 * (pEndA.y + pEndB.y),
    };
    commonCandidates.push({
      p1: midStart,
      p2: midEnd,
      ux,
      uy,
      nx,
      ny,
      tMin: ovStart,
      tMax: ovEnd,
    });
  };

  for (const [bin, list] of angleBins.entries()) {
    // Within same bin
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        checkPair(list[i], list[j]);
      }
    }
    // Against next adjacent bin (with wrap 179 -> 0) to never miss boundary angles
    const nextBin = (bin + 1) % NUM_ANGLE_BINS;
    const nextList = angleBins.get(nextBin);
    if (nextList) {
      for (let i = 0; i < list.length; i++) {
        for (let j = 0; j < nextList.length; j++) {
          checkPair(list[i], nextList[j]);
        }
      }
    }
  }

  if (commonCandidates.length === 0) {
    return {
      outerEntities: outerRecords.map((r) => r.entity),
      commonLineEntities: [],
      stats: {
        sharedSegmentsCount: 0,
        sharedLengthMm: 0,
        removedDuplicateLengthMm: 0,
      },
    };
  }

  // Merge collinear common-line candidates into strictly non-overlapping canonical LINEs on CUT_COMMON
  interface CommonLineGroup {
    ux: number;
    uy: number;
    nx: number;
    ny: number;
    anchor: Point2D;
    dSum: number;
    count: number;
    intervals: Array<[number, number]>;
  }
  const groups: CommonLineGroup[] = [];
  for (const c of commonCandidates) {
    const mid: Point2D = { x: 0.5 * (c.p1.x + c.p2.x), y: 0.5 * (c.p1.y + c.p2.y) };
    let matched: CommonLineGroup | undefined;
    for (const g of groups) {
      if (Math.abs(g.ux * c.uy - g.uy * c.ux) > PARALLEL_CROSS_TOL) continue;
      if (pointToLinePerpDist(mid, g.anchor, g.nx, g.ny) <= maxPerpDist) {
        matched = g;
        break;
      }
    }
    if (matched) {
      const t0 = Math.min(c.p1.x * matched.ux + c.p1.y * matched.uy, c.p2.x * matched.ux + c.p2.y * matched.uy);
      const t1 = Math.max(c.p1.x * matched.ux + c.p1.y * matched.uy, c.p2.x * matched.ux + c.p2.y * matched.uy);
      matched.dSum += mid.x * matched.nx + mid.y * matched.ny;
      matched.count += 1;
      matched.intervals.push([t0, t1]);
    } else {
      const d = mid.x * c.nx + mid.y * c.ny;
      groups.push({
        ux: c.ux,
        uy: c.uy,
        nx: c.nx,
        ny: c.ny,
        anchor: mid,
        dSum: d,
        count: 1,
        intervals: [[c.tMin, c.tMax]],
      });
    }
  }

  const commonLineEntities: CADEntity[] = [];
  let sharedLengthMm = 0;
  for (const g of groups) {
    const avgD = g.dSum / g.count;
    const merged = merge1DIntervals(g.intervals, 0.05);
    for (const [s, e] of merged) {
      if (e - s < MIN_REMAINING_STUB_MM) continue;
      const start: Point2D = { x: g.ux * s + g.nx * avgD, y: g.uy * s + g.ny * avgD };
      const end: Point2D = { x: g.ux * e + g.nx * avgD, y: g.uy * e + g.ny * avgD };
      sharedLengthMm += dist2D(start, end);
      commonLineEntities.push({
        id: allocateId(),
        type: 'LINE',
        start,
        end,
        layer: NESTING_CAM_LAYERS.CUT_COMMON,
        color: 'ByLayer',
        visible: true,
        locked: false,
      });
    }
  }

  // Rebuild CUT_OUTER: keep non-participating entities (and all CIRCLE/ARC) untouched;
  // trim & re-chain participating LINE/POLYLINE entities cleanly.
  const outerEntities: CADEntity[] = [];
  let remainingOuterStraightLen = 0;

  for (let rIdx = 0; rIdx < outerRecords.length; rIdx++) {
    const { entity } = outerRecords[rIdx];
    const segs = segsByRecord[rIdx];
    const hasSubtraction = segs.some((s) => s.subtracted.length > 0);
    if (!hasSubtraction) {
      outerEntities.push(entity);
      for (const s of segs) remainingOuterStraightLen += s.len;
      continue;
    }

    const pieces: Array<[Point2D, Point2D]> = [];
    for (const seg of segs) {
      const kept = subtractIntervals(seg.tMin, seg.tMax, seg.subtracted);
      const forward = seg.tP2 >= seg.tP1;
      const ordered = forward ? kept : [...kept].reverse();
      for (const [ks, ke] of ordered) {
        const pStart = pointAlongSegmentAtT(seg, forward ? ks : ke);
        const pEnd = pointAlongSegmentAtT(seg, forward ? ke : ks);
        const l = dist2D(pStart, pEnd);
        if (l >= MIN_REMAINING_STUB_MM) {
          pieces.push([pStart, pEnd]);
          remainingOuterStraightLen += l;
        }
      }
    }
    outerEntities.push(...rechainSegmentsToOuterEntities(pieces, allocateId));
  }

  const removedDuplicateLengthMm = Math.max(
    0,
    totalOriginalStraightLen - (remainingOuterStraightLen + sharedLengthMm)
  );

  return {
    outerEntities,
    commonLineEntities,
    stats: {
      sharedSegmentsCount: commonLineEntities.length,
      sharedLengthMm,
      removedDuplicateLengthMm,
    },
  };
}

function appendSheetEntities(
  spec: NestingSheetDxfSpec,
  partGeometryByItemId: ReadonlyMap<number, RawPartEntity[]>,
  centroidsByItemId: Readonly<Record<number, { cx: number; cy: number }>>,
  entities: CADEntity[],
  allocateId: () => string,
  offsetX: number = 0,
  offsetY: number = 0
): CommonLineDeduplicationStats | undefined {
  const w = spec.sheetWidth;
  const h = spec.sheetHeight;

  // 1. SHEET_BORDER rectangle
  if (w > EPS && h > EPS) {
    entities.push({
      id: allocateId(),
      type: 'POLYLINE',
      vertices: [
        { x: offsetX, y: offsetY },
        { x: offsetX + w, y: offsetY },
        { x: offsetX + w, y: offsetY + h },
        { x: offsetX, y: offsetY + h },
      ],
      closed: true,
      layer: NESTING_CAM_LAYERS.SHEET_BORDER,
      color: 'ByLayer',
      visible: true,
      locked: false,
    });
  }

  // 2. REMNANT_CUT vertical guillotine offcut line (only when usableRemnantWidth >= 300mm)
  const remnantW = spec.usableRemnantWidth ?? Math.max(0, w - spec.widthUsed);
  if (
    remnantW >= MIN_USABLE_REMNANT_MM &&
    spec.widthUsed > 1 &&
    spec.widthUsed < w - 1 &&
    h > EPS
  ) {
    entities.push({
      id: allocateId(),
      type: 'LINE',
      start: { x: offsetX + spec.widthUsed, y: offsetY },
      end: { x: offsetX + spec.widthUsed, y: offsetY + h },
      layer: NESTING_CAM_LAYERS.REMNANT_CUT,
      color: 'ByLayer',
      visible: true,
      locked: false,
    });
  }

  // 3. Part cut entities (CUT_INNER first for CAM cut-order cleanliness, then CUT_OUTER)
  const innerEntities: CADEntity[] = [];
  const outerRecords: TrackedOuterEntity[] = [];

  for (let pIdx = 0; pIdx < spec.placements.length; pIdx++) {
    const placement = spec.placements[pIdx];
    const rawEntities = partGeometryByItemId.get(placement.itemId);
    if (!rawEntities || rawEntities.length === 0) continue;

    const centroid = centroidsByItemId[placement.itemId] ?? { cx: 0, cy: 0 };
    const isNestedChild = placement.nestedInHoleOf !== undefined;

    for (const raw of rawEntities) {
      const targetLayer: NestingCamLayerId =
        isNestedChild || raw.role === 'inner'
          ? NESTING_CAM_LAYERS.CUT_INNER
          : NESTING_CAM_LAYERS.CUT_OUTER;
      const converted = transformRawPartEntity(
        raw,
        placement,
        centroid,
        targetLayer,
        allocateId,
        offsetX,
        offsetY
      );
      if (targetLayer === NESTING_CAM_LAYERS.CUT_INNER) {
        innerEntities.push(...converted);
      } else {
        for (const ent of converted) {
          outerRecords.push({ partInstanceIdx: pIdx, entity: ent });
        }
      }
    }
  }

  if (spec.commonLineMode === 'deduplicated') {
    const dedup = deduplicateCommonLineOuterEntities(
      outerRecords,
      spec.commonLineKerfMm ?? 0,
      allocateId
    );
    entities.push(...innerEntities, ...dedup.outerEntities, ...dedup.commonLineEntities);
    return dedup.stats;
  }

  entities.push(...innerEntities, ...outerRecords.map((r) => r.entity));
  return undefined;
}

function finalizeBuiltDxf(
  sheetName: string,
  entities: CADEntity[],
  layerDoc: LayerDocument,
  deduplicationStats?: CommonLineDeduplicationStats
): BuiltNestingDxf {
  const content = writeDxfCopy(null, entities, layerDoc);
  const inspected = inspectDxf(content);
  if (!inspected.document) {
    throw new Error(
      `DXF verification failed (${sheetName}): ${inspected.issues.join('; ')}`
    );
  }

  const countsByLayer: Record<string, number> = {};
  for (const e of entities) {
    countsByLayer[e.layer] = (countsByLayer[e.layer] || 0) + 1;
  }

  return {
    sheetName,
    content,
    entities,
    layerDoc,
    document: inspected.document,
    countsByLayer,
    ...(deduplicationStats ? { deduplicationStats } : {}),
  };
}

/**
 * Pure builder: generate a verified 4-layer (or 5-layer with CUT_COMMON) CAM DXF for a single sheet.
 */
export function buildNestingSheetDxf(
  spec: NestingSheetDxfSpec,
  partGeometryByItemId: ReadonlyMap<number, RawPartEntity[]>,
  centroidsByItemId: Readonly<Record<number, { cx: number; cy: number }>> = {}
): BuiltNestingDxf {
  const entities: CADEntity[] = [];
  let seq = 1;
  const allocateId = () => `nest-${seq++}`;

  const dedupStats = appendSheetEntities(
    spec,
    partGeometryByItemId,
    centroidsByItemId,
    entities,
    allocateId,
    0,
    0
  );
  const hasCommonLine = (dedupStats?.sharedSegmentsCount ?? 0) > 0;
  const layerDoc = createNestingCamLayerDocument(hasCommonLine);
  return finalizeBuiltDxf(spec.sheetName, entities, layerDoc, dedupStats);
}

/**
 * Pure builder: generate a single verified CAM DXF containing multiple sheets laid out side by side.
 */
export function buildCompositeNestingDxf(
  sheets: NestingSheetDxfSpec[],
  partGeometryByItemId: ReadonlyMap<number, RawPartEntity[]>,
  centroidsByItemId: Readonly<Record<number, { cx: number; cy: number }>> = {},
  gapMm: number = 100,
  compositeName: string = 'Nesting_All_Sheets'
): BuiltNestingDxf {
  const entities: CADEntity[] = [];
  let seq = 1;
  const allocateId = () => `nest-${seq++}`;

  let cursorX = 0;
  let aggStats: CommonLineDeduplicationStats | undefined;
  for (const sheet of sheets) {
    const sStats = appendSheetEntities(
      sheet,
      partGeometryByItemId,
      centroidsByItemId,
      entities,
      allocateId,
      cursorX,
      0
    );
    if (sStats) {
      aggStats = aggStats
        ? {
            sharedSegmentsCount: aggStats.sharedSegmentsCount + sStats.sharedSegmentsCount,
            sharedLengthMm: aggStats.sharedLengthMm + sStats.sharedLengthMm,
            removedDuplicateLengthMm:
              aggStats.removedDuplicateLengthMm + sStats.removedDuplicateLengthMm,
          }
        : { ...sStats };
    }
    cursorX += Math.max(sheet.sheetWidth, sheet.widthUsed) + gapMm;
  }

  const hasCommonLine = (aggStats?.sharedSegmentsCount ?? 0) > 0;
  const layerDoc = createNestingCamLayerDocument(hasCommonLine);
  return finalizeBuiltDxf(compositeName, entities, layerDoc, aggStats);
}

// ============================================================================
// Runtime Orchestration (Tauri File I/O + MiniCAD Handoff)
// ============================================================================

function sanitizeFilenameSegment(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'Sheet';
}

/**
 * Derive NestingItemSource list even for legacy saved quotes that didn't store itemSources.
 */
export function resolveItemSources(
  nestingResult: NestingResult,
  fallbackBatchFiles: DxfFile[]
): NestingItemSource[] {
  if (nestingResult.itemSources && nestingResult.itemSources.length > 0) {
    return nestingResult.itemSources;
  }
  const splitParts = fallbackBatchFiles.filter((f) => f.partPolygon?.exterior?.length);
  const regularFiles = fallbackBatchFiles.filter((f) => !f.partPolygon?.exterior?.length);
  const ordered = [...splitParts, ...regularFiles];
  return ordered.map((file, idx) => {
    const preferredCleanCutPath =
      (file.editVersion ?? 1) <= 1 && file.sheetMetalMeta?.cleanCutDxfPath
        ? file.sheetMetalMeta.cleanCutDxfPath
        : undefined;
    return {
      itemId: idx,
      fileId: file.id,
      name: file.name,
      path: file.path,
      ...(preferredCleanCutPath ? { cleanCutDxfPath: preferredCleanCutPath } : {}),
      originalFilePath: file.originalFilePath,
      isFromMultiPart: file.isFromMultiPart,
      originalEntityIds: file.originalEntityIds,
      partPolygon: file.partPolygon,
    };
  });
}

/**
 * Load true-geometry entities for every itemId in the nesting batch (reads each source DXF once).
 */
export async function loadNestingPartGeometryCache(
  itemSources: NestingItemSource[],
  readFileContent: (path: string) => Promise<string> = (path) =>
    getAppPlatform().files.readTextFile(path)
): Promise<{
  geometryMap: Map<number, RawPartEntity[]>;
  fallbackCentroids: Record<number, { cx: number; cy: number }>;
}> {
  const fileContentCache = new Map<string, string | null>();
  const geometryMap = new Map<number, RawPartEntity[]>();
  const fallbackCentroids: Record<number, { cx: number; cy: number }> = {};

  for (const src of itemSources) {
    if (src.partPolygon?.exterior?.length) {
      fallbackCentroids[src.itemId] = computePolygonAreaCentroid(src.partPolygon.exterior);
    }

    const diskPath =
      src.isFromMultiPart && src.originalFilePath
        ? src.originalFilePath
        : src.cleanCutDxfPath || src.path;
    let extracted: RawPartEntity[] = [];

    if (diskPath) {
      let content = fileContentCache.get(diskPath);
      if (content === undefined) {
        try {
          content = await readFileContent(diskPath);
        } catch (err) {
          console.warn(`Nesting DXF export: could not read ${diskPath}, falling back to polygon:`, err);
          content = null;
        }
        fileContentCache.set(diskPath, content);
      }

      if (content) {
        try {
          extracted = extractRawPartEntitiesFromDxfContent(
            content,
            src.isFromMultiPart ? src.originalEntityIds : undefined
          );
        } catch (err) {
          console.warn(`Nesting DXF export: could not parse ${diskPath}, falling back to polygon:`, err);
          extracted = [];
        }
      }
    }

    if (extracted.length === 0 && src.partPolygon?.exterior?.length) {
      extracted = extractPartEntitiesFromPolygon(src.partPolygon);
    }

    if (extracted.length > 0) {
      geometryMap.set(src.itemId, extracted);
    }
  }

  return { geometryMap, fallbackCentroids };
}

/**
 * Build NestingSheetDxfSpec(s) from current NestingResult + selectedBin index.
 */
export function buildSheetSpecsFromNestingResult(
  nestingResult: NestingResult,
  materialPrefix: string = 'Nesting',
  commonLineOptions?: {
    commonLineMode?: CommonLineExportMode;
    commonLineKerfMm?: number;
  }
): {
  fullStripSpec: NestingSheetDxfSpec;
  binSpecs: NestingSheetDxfSpec[];
} {
  const safePrefix = sanitizeFilenameSegment(materialPrefix);
  const resolvedMode: CommonLineExportMode =
    commonLineOptions?.commonLineMode ??
    (nestingResult.commonLineEnabled ? 'deduplicated' : 'off');
  const resolvedKerf =
    commonLineOptions?.commonLineKerfMm ?? nestingResult.commonLineKerfMm ?? 0;

  const fullStripSpec: NestingSheetDxfSpec = {
    sheetName: `${safePrefix}_FullStrip_${Math.round(nestingResult.stripWidth)}x${Math.round(nestingResult.stripHeight)}`,
    sheetWidth: nestingResult.stripWidth,
    sheetHeight: nestingResult.stripHeight,
    widthUsed: nestingResult.stripWidth,
    usableRemnantWidth: 0,
    placements: nestingResult.placements || [],
    commonLineMode: resolvedMode,
    commonLineKerfMm: resolvedKerf,
  };

  const bins = nestingResult.multiBinResult?.bins || [];
  const binSpecs: NestingSheetDxfSpec[] = bins.map((bin, idx) => {
    const tag = bin.isRemnant ? '_Remnant' : '';
    const dims = `${Math.round(bin.maxWidth)}x${Math.round(bin.height)}`;
    return {
      sheetName: `${safePrefix}_Sheet${idx + 1}${tag}_${dims}`,
      sheetWidth: bin.maxWidth,
      sheetHeight: bin.height,
      widthUsed: bin.widthUsed,
      usableRemnantWidth:
        bin.usableRemnantWidth ?? Math.max(0, bin.maxWidth - bin.widthUsed),
      placements: bin.placedItems || [],
      commonLineMode: resolvedMode,
      commonLineKerfMm: resolvedKerf,
    };
  });

  return { fullStripSpec, binSpecs };
}

function collectStepShasForNestingBatch(
  nestingResult: NestingResult,
  batchFiles: readonly DxfFile[],
): string[] {
  const shas = new Set<string>();
  for (const f of batchFiles) {
    const sha = f.sheetMetalMeta?.sourceStepSha256?.trim();
    if (sha) shas.add(sha);
  }
  if (nestingResult.itemSources && nestingResult.itemSources.length > 0) {
    const storeFiles = useQuoteStore.getState().files;
    const byId = new Map(storeFiles.map((f) => [f.id, f]));
    for (const src of nestingResult.itemSources) {
      const matched = byId.get(src.fileId);
      const sha = matched?.sheetMetalMeta?.sourceStepSha256?.trim();
      if (sha) shas.add(sha);
    }
  }
  return Array.from(shas);
}

async function ensureNestingStepQuotasAuthorized(
  nestingResult: NestingResult,
  batchFiles: readonly DxfFile[],
): Promise<string[]> {
  const stepShas = collectStepShasForNestingBatch(nestingResult, batchFiles);
  if (isWebPlatform() && !isWebGuestRestricted() && stepShas.length > 0) {
    await ensureMultipleStepQuotasAuthorized(stepShas);
  }
  return stepShas;
}

/**
 * Export active sheet (or full strip) via Tauri Save dialog.
 */
export async function exportActiveNestingSheetToDxf(params: {
  nestingResult: NestingResult;
  selectedBin: number;
  batchFiles: DxfFile[];
  materialPrefix?: string;
  commonLineMode?: CommonLineExportMode;
  commonLineKerfMm?: number;
}): Promise<{ cancelled: boolean; path?: string; deduplicationStats?: CommonLineDeduplicationStats }> {
  if (isWebGuestRestricted()) {
    openWebAuthModal({ initialTab: 'register', reason: 'export_dxf' });
    return { cancelled: true };
  }
  const {
    nestingResult,
    selectedBin,
    batchFiles,
    materialPrefix = 'Nesting',
    commonLineMode,
    commonLineKerfMm,
  } = params;
  await ensureNestingStepQuotasAuthorized(nestingResult, batchFiles);
  const { fullStripSpec, binSpecs } = buildSheetSpecsFromNestingResult(
    nestingResult,
    materialPrefix,
    { commonLineMode, commonLineKerfMm }
  );
  const activeSpec =
    selectedBin > 0 && binSpecs[selectedBin - 1]
      ? binSpecs[selectedBin - 1]
      : binSpecs.length === 1
      ? binSpecs[0]
      : fullStripSpec;

  if (isWebPlatform()) {
    const sources = resolveItemSources(nestingResult, batchFiles);
    const { geometryMap, fallbackCentroids } = await loadNestingPartGeometryCache(sources);
    const centroids = { ...fallbackCentroids, ...(nestingResult.itemCentroids || {}) };
    const built = buildNestingSheetDxf(activeSpec, geometryMap, centroids);
    const saved = await getAppPlatform().dialogs.saveTextOutput({
      defaultFileName: `${activeSpec.sheetName}.dxf`,
      content: built.content,
      filters: [{ name: 'DXF Drawing', extensions: ['dxf'] }],
    });
    return saved
      ? { cancelled: false, path: saved, deduplicationStats: built.deduplicationStats }
      : { cancelled: true };
  }

  const targetPath = await getAppPlatform().dialogs.pickSaveTargetPath({
    defaultPath: `${activeSpec.sheetName}.dxf`,
    filters: [{ name: 'DXF Drawing', extensions: ['dxf'] }],
  });
  if (!targetPath) return { cancelled: true };

  const sources = resolveItemSources(nestingResult, batchFiles);
  const { geometryMap, fallbackCentroids } = await loadNestingPartGeometryCache(sources);
  const centroids = { ...fallbackCentroids, ...(nestingResult.itemCentroids || {}) };
  const built = buildNestingSheetDxf(activeSpec, geometryMap, centroids);

  await getAppPlatform().files.writeTextFile(targetPath, built.content);
  return { cancelled: false, path: targetPath, deduplicationStats: built.deduplicationStats };
}

/**
 * Export ALL sheets individually into a user-chosen folder (or sequential browser downloads on Web).
 */
export async function exportAllNestingSheetsToFolder(params: {
  nestingResult: NestingResult;
  batchFiles: DxfFile[];
  materialPrefix?: string;
  commonLineMode?: CommonLineExportMode;
  commonLineKerfMm?: number;
}): Promise<{ cancelled: boolean; folder?: string; count: number }> {
  if (isWebGuestRestricted()) {
    openWebAuthModal({ initialTab: 'register', reason: 'export_dxf' });
    return { cancelled: true, count: 0 };
  }
  const {
    nestingResult,
    batchFiles,
    materialPrefix = 'Nesting',
    commonLineMode,
    commonLineKerfMm,
  } = params;
  await ensureNestingStepQuotasAuthorized(nestingResult, batchFiles);

  const { fullStripSpec, binSpecs } = buildSheetSpecsFromNestingResult(
    nestingResult,
    materialPrefix,
    { commonLineMode, commonLineKerfMm }
  );
  const specsToExport = binSpecs.length > 0 ? binSpecs : [fullStripSpec];

  if (isWebPlatform()) {
    const sources = resolveItemSources(nestingResult, batchFiles);
    const { geometryMap, fallbackCentroids } = await loadNestingPartGeometryCache(sources);
    const centroids = { ...fallbackCentroids, ...(nestingResult.itemCentroids || {}) };
    for (const spec of specsToExport) {
      const built = buildNestingSheetDxf(spec, geometryMap, centroids);
      await getAppPlatform().dialogs.saveTextOutput({
        defaultFileName: `${spec.sheetName}.dxf`,
        content: built.content,
        filters: [{ name: 'DXF Drawing', extensions: ['dxf'] }],
      });
    }
    return { cancelled: false, folder: 'Downloads', count: specsToExport.length };
  }

  const folderArr = await getAppPlatform().dialogs.openFiles({ directory: true, multiple: false });
  const folder = folderArr?.[0];
  if (!folder || typeof folder !== 'string') {
    return { cancelled: true, count: 0 };
  }

  const sources = resolveItemSources(nestingResult, batchFiles);
  const { geometryMap, fallbackCentroids } = await loadNestingPartGeometryCache(sources);
  const centroids = { ...fallbackCentroids, ...(nestingResult.itemCentroids || {}) };

  const sep = folder.includes('\\') ? '\\' : '/';
  const normalizedFolder = folder.endsWith(sep) ? folder.slice(0, -1) : folder;

  for (const spec of specsToExport) {
    const built = buildNestingSheetDxf(spec, geometryMap, centroids);
    const outPath = `${normalizedFolder}${sep}${spec.sheetName}.dxf`;
    await getAppPlatform().files.writeTextFile(outPath, built.content);
  }

  return { cancelled: false, folder: normalizedFolder, count: specsToExport.length };
}

/**
 * Export ALL sheets combined horizontally into 1 DXF file via Save dialog.
 */
export async function exportCompositeNestingToDxf(params: {
  nestingResult: NestingResult;
  batchFiles: DxfFile[];
  materialPrefix?: string;
  commonLineMode?: CommonLineExportMode;
  commonLineKerfMm?: number;
}): Promise<{ cancelled: boolean; path?: string; deduplicationStats?: CommonLineDeduplicationStats }> {
  if (isWebGuestRestricted()) {
    openWebAuthModal({ initialTab: 'register', reason: 'export_dxf' });
    return { cancelled: true };
  }
  const {
    nestingResult,
    batchFiles,
    materialPrefix = 'Nesting',
    commonLineMode,
    commonLineKerfMm,
  } = params;
  await ensureNestingStepQuotasAuthorized(nestingResult, batchFiles);
  const safePrefix = sanitizeFilenameSegment(materialPrefix);
  const defaultFile = `${safePrefix}_All_Sheets.dxf`;

  const { fullStripSpec, binSpecs } = buildSheetSpecsFromNestingResult(
    nestingResult,
    materialPrefix,
    { commonLineMode, commonLineKerfMm }
  );
  const specs = binSpecs.length > 0 ? binSpecs : [fullStripSpec];

  if (isWebPlatform()) {
    const sources = resolveItemSources(nestingResult, batchFiles);
    const { geometryMap, fallbackCentroids } = await loadNestingPartGeometryCache(sources);
    const centroids = { ...fallbackCentroids, ...(nestingResult.itemCentroids || {}) };
    const built = buildCompositeNestingDxf(specs, geometryMap, centroids, 100, `${safePrefix}_All_Sheets`);
    const saved = await getAppPlatform().dialogs.saveTextOutput({
      defaultFileName: defaultFile,
      content: built.content,
      filters: [{ name: 'DXF Drawing', extensions: ['dxf'] }],
    });
    return saved
      ? { cancelled: false, path: saved, deduplicationStats: built.deduplicationStats }
      : { cancelled: true };
  }

  const targetPath = await getAppPlatform().dialogs.pickSaveTargetPath({
    defaultPath: defaultFile,
    filters: [{ name: 'DXF Drawing', extensions: ['dxf'] }],
  });
  if (!targetPath) return { cancelled: true };

  const sources = resolveItemSources(nestingResult, batchFiles);
  const { geometryMap, fallbackCentroids } = await loadNestingPartGeometryCache(sources);
  const centroids = { ...fallbackCentroids, ...(nestingResult.itemCentroids || {}) };
  const built = buildCompositeNestingDxf(specs, geometryMap, centroids, 100, `${safePrefix}_All_Sheets`);

  await getAppPlatform().files.writeTextFile(targetPath, built.content);
  return { cancelled: false, path: targetPath, deduplicationStats: built.deduplicationStats };
}

/**
 * Build a verified CAM DXF for the currently viewed sheet (or composite)
 * and queue it to open in a fresh MiniCAD tab without touching original quote parts.
 */
export async function prepareNestingSheetForMiniCad(params: {
  nestingResult: NestingResult;
  selectedBin: number;
  batchFiles: DxfFile[];
  materialPrefix?: string;
  commonLineMode?: CommonLineExportMode;
  commonLineKerfMm?: number;
}): Promise<{ handoffId: string; sheetName: string }> {
  const {
    nestingResult,
    selectedBin,
    batchFiles,
    materialPrefix = 'Nesting',
    commonLineMode,
    commonLineKerfMm,
  } = params;
  const stepShas = await ensureNestingStepQuotasAuthorized(nestingResult, batchFiles);
  const { fullStripSpec, binSpecs } = buildSheetSpecsFromNestingResult(
    nestingResult,
    materialPrefix,
    { commonLineMode, commonLineKerfMm }
  );

  const sources = resolveItemSources(nestingResult, batchFiles);
  const { geometryMap, fallbackCentroids } = await loadNestingPartGeometryCache(sources);
  const centroids = { ...fallbackCentroids, ...(nestingResult.itemCentroids || {}) };

  let built: BuiltNestingDxf;
  if (selectedBin > 0 && binSpecs[selectedBin - 1]) {
    built = buildNestingSheetDxf(binSpecs[selectedBin - 1], geometryMap, centroids);
  } else if (binSpecs.length > 1) {
    built = buildCompositeNestingDxf(binSpecs, geometryMap, centroids, 100, `${sanitizeFilenameSegment(materialPrefix)}_All_Sheets`);
  } else if (binSpecs.length === 1) {
    built = buildNestingSheetDxf(binSpecs[0], geometryMap, centroids);
  } else {
    built = buildNestingSheetDxf(fullStripSpec, geometryMap, centroids);
  }

  const digest = await sha256(built.content);
  const dxfSource: DxfSource = {
    path: `${built.sheetName}.dxf`,
    sha256: digest,
    document: built.document,
    managed: false,
    ...(stepShas.length > 0 ? { stepShas } : {}),
  };

  const handoffId = crypto.randomUUID();
  const hasCommonLayer = (built.countsByLayer[NESTING_CAM_LAYERS.CUT_COMMON] || 0) > 0;
  queueCadExternalOpen({
    handoffId,
    source: dxfSource,
    originRoute: '/nesting',
    notice: hasCommonLayer
      ? `Đã mở sơ đồ nesting (${built.sheetName}) gồm 5 lớp CAM (SHEET_BORDER, REMNANT_CUT, CUT_OUTER, CUT_INNER, CUT_COMMON — đã khử trùng đường cắt chung). Dùng Save As / Export copy để lưu file DXF đã chỉnh sửa.`
      : `Đã mở sơ đồ nesting (${built.sheetName}) gồm 4 lớp CAM (SHEET_BORDER, REMNANT_CUT, CUT_OUTER, CUT_INNER). Dùng Save As / Export copy để lưu file DXF đã chỉnh sửa.`,
  });

  return { handoffId, sheetName: built.sheetName };
}
