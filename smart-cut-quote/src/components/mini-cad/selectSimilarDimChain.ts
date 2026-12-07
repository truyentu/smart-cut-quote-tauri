/**
 * Selection Queries (SELECTSIMILAR / QSELECT), ISO Centermarks & Centerlines
 * (CENTERMARK / CENTERLINE), and Chained/Baseline Dimensions (DIMCONTINUE / DIMBASELINE)
 *
 * Contract (`CAD-WORKFLOW-COMPLETION-B01`):
 * - #34 F-SELECTSIMILAR-CENTER-DIMCHAIN
 *
 * Explicit tolerances:
 * - GEOM_EPS = 1e-7 mm
 * - COORD_LIMIT = 1e6 mm (±1,000,000 mm)
 * - QSELECT_NUMERIC_TOL = 1e-4 mm
 */

import type {
  ArcEntity,
  CADEntity,
  CircleEntity,
  LineEntity,
  Point2D,
} from '../../lib/dxf-editor/types';
import { createDimension2D } from './annotationEngine';
import { ANG_TOL, GEOM_EPS, normalizeAngle } from './bulgeGeometry';
import type {
  AnyCadEntity,
  AnyCadEntityType,
  CenterLineCadEntity,
  CenterMarkCadEntity,
  DimensionCadEntity,
} from './cadEntities';
import { isFullEllipse } from './ellipseSplineGeometry';
import type { LayerDocument, StyledEntity } from './layerDocument';

export const SELECT_DIM_EPS = GEOM_EPS; // 1e-7 mm
export const SELECT_DIM_COORD_LIMIT = 1e6;
export const QSELECT_NUMERIC_TOL = 1e-4;
export const DEFAULT_CENTER_EXTENSION_MM = 2.5;
export const DEFAULT_BASELINE_SPACING_MM = 8;

const EPS = SELECT_DIM_EPS;
const COORD_LIMIT = SELECT_DIM_COORD_LIMIT;

type EntityCollection =
  | ReadonlyMap<string, CADEntity | AnyCadEntity>
  | readonly (CADEntity | AnyCadEntity)[];

type IdCollection = ReadonlySet<string> | readonly string[];

export interface SelectSimilarCriteria {
  matchType?: boolean;
  matchLayer?: boolean;
  matchColor?: boolean;
  matchLineType?: boolean;
}

export type QuickSelectProperty =
  | 'layer'
  | 'color'
  | 'lineType'
  | 'radius'
  | 'diameter'
  | 'closed';

export type QuickSelectOperator = '=' | '!=' | '<' | '>' | 'selectAll';

export interface QuickSelectQuery {
  entityType: AnyCadEntityType | 'ALL';
  property: QuickSelectProperty;
  operator: QuickSelectOperator;
  value: string;
  selectionMode: 'replace' | 'append';
  currentSelectionIds?: IdCollection;
  tolerance?: number;
}

export interface QuickSelectResult {
  matchedIds: string[];
  nextSelectedIds: string[];
  matchedCount: number;
}

export interface CreateCenterMarkOptions {
  id?: string;
  extension?: number;
  crossSize?: number;
  layer?: string;
  color?: string;
  lineType?: string;
  lineWeight?: string;
}

export interface CreateCenterLineOptions {
  id?: string;
  extension?: number;
  layer?: string;
  color?: string;
  lineType?: string;
  lineWeight?: string;
}

export interface ChainDimensionOptions {
  id?: string;
  layer?: string;
  color?: string;
  style?: string;
  textOverride?: string;
}

// ============================================================================
// Internal Helpers
// ============================================================================

function cleanZero(v: number): number {
  return Math.abs(v) < 1e-12 ? 0 : v;
}

function isValidCoord(v: number): boolean {
  return Number.isFinite(v) && Math.abs(v) <= COORD_LIMIT;
}

function isValidPoint(p: Point2D | null | undefined): p is Point2D {
  return !!p && isValidCoord(p.x) && isValidCoord(p.y);
}

function assertPoint(p: Point2D | null | undefined, label: string): Point2D {
  if (!isValidPoint(p)) {
    throw new Error(`${label} phải có tọa độ hữu hạn trong ±1.000.000 mm.`);
  }
  return { x: cleanZero(p.x), y: cleanZero(p.y) };
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function toEntityArray(entities: EntityCollection): AnyCadEntity[] {
  if (
    entities instanceof Map ||
    typeof (entities as ReadonlyMap<string, AnyCadEntity>).values === 'function'
  ) {
    return Array.from((entities as ReadonlyMap<string, AnyCadEntity>).values());
  }
  return Array.from(entities as readonly AnyCadEntity[]);
}

function toIdArray(ids?: IdCollection): string[] {
  if (!ids) return [];
  return Array.from(ids);
}

function isEntitySelectable(entity: AnyCadEntity, layerDoc: LayerDocument): boolean {
  const layer = layerDoc.layers.get(entity.layer);
  const visible = layer ? entity.visible && layer.on && !layer.frozen : entity.visible;
  const locked = layer ? entity.locked || layer.locked || layer.external : entity.locked;
  return visible && !locked;
}

function resolveLayerKey(entity: AnyCadEntity, layerDoc: LayerDocument): string {
  const layer = layerDoc.layers.get(entity.layer);
  return (layer?.name ?? entity.layer).trim().toLowerCase();
}

function resolveEffectiveColor(entity: AnyCadEntity, layerDoc: LayerDocument): string {
  const raw = (entity.color ?? 'ByLayer').trim();
  if (raw.toLowerCase() === 'bylayer') {
    const layer = layerDoc.layers.get(entity.layer);
    return (layer?.color ?? 'ByLayer').trim().toLowerCase();
  }
  return raw.toLowerCase();
}

function resolveEffectiveLineType(entity: AnyCadEntity, layerDoc: LayerDocument): string {
  const raw = ((entity as StyledEntity).lineType ?? 'ByLayer').trim();
  if (raw.toLowerCase() === 'bylayer') {
    const layer = layerDoc.layers.get(entity.layer);
    return (layer?.lineType ?? 'Continuous').trim().toLowerCase();
  }
  return raw.toLowerCase();
}

function getEntityClosedState(entity: AnyCadEntity): boolean | null {
  switch (entity.type) {
    case 'POLYLINE':
    case 'SPLINE':
      return entity.closed;
    case 'CIRCLE':
    case 'HATCH':
      return true;
    case 'ELLIPSE':
      return isFullEllipse(entity);
    case 'LINE':
    case 'ARC':
    case 'XLINE':
    case 'RAY':
    case 'CENTERLINE':
      return false;
    default:
      return null;
  }
}

function inferLinearDimRotation(p1: Point2D, p2: Point2D, textPosition: Point2D): number {
  const dx = Math.abs(p2.x - p1.x);
  const dy = Math.abs(p2.y - p1.y);
  if (dx <= EPS && dy > EPS) return Math.PI / 2;
  if (dy <= EPS && dx > EPS) return 0;

  const minX = Math.min(p1.x, p2.x);
  const maxX = Math.max(p1.x, p2.x);
  const minY = Math.min(p1.y, p2.y);
  const maxY = Math.max(p1.y, p2.y);

  const outY =
    textPosition.y > maxY ? textPosition.y - maxY : textPosition.y < minY ? minY - textPosition.y : 0;
  const outX =
    textPosition.x > maxX ? textPosition.x - maxX : textPosition.x < minX ? minX - textPosition.x : 0;
  if (outY > outX + EPS) return 0;
  if (outX > outY + EPS) return Math.PI / 2;

  const midX = (p1.x + p2.x) / 2;
  const midY = (p1.y + p2.y) / 2;
  return Math.abs(textPosition.y - midY) >= Math.abs(textPosition.x - midX) ? 0 : Math.PI / 2;
}

// ============================================================================
// 1. SELECTSIMILAR & QSELECT (Strictly Read-Only Selection Queries)
// ============================================================================

/**
 * Selects all visible, unlocked entities matching the seed entities on `(type, layer)`
 * plus optional `color` and `lineType`. Strictly read-only (`CLEAN` & `Redo` untouched).
 */
export function selectSimilarEntities(
  allEntities: EntityCollection,
  seedIds: IdCollection,
  layerDoc: LayerDocument,
  criteria?: SelectSimilarCriteria
): string[] {
  const seedIdSet = new Set(toIdArray(seedIds));
  if (seedIdSet.size === 0) return [];

  const matchType = criteria?.matchType ?? true;
  const matchLayer = criteria?.matchLayer ?? true;
  const matchColor = criteria?.matchColor ?? false;
  const matchLineType = criteria?.matchLineType ?? false;

  const list = toEntityArray(allEntities);
  const seeds = list.filter((e) => seedIdSet.has(e.id));
  if (seeds.length === 0) return [];

  const seedSignatures = seeds.map((seed) => ({
    type: seed.type,
    layer: resolveLayerKey(seed, layerDoc),
    color: resolveEffectiveColor(seed, layerDoc),
    lineType: resolveEffectiveLineType(seed, layerDoc),
  }));

  const matched: string[] = [];
  for (const candidate of list) {
    if (!isEntitySelectable(candidate, layerDoc)) continue;

    const candLayer = resolveLayerKey(candidate, layerDoc);
    const candColor = resolveEffectiveColor(candidate, layerDoc);
    const candLineType = resolveEffectiveLineType(candidate, layerDoc);

    const isMatch = seedSignatures.some(
      (sig) =>
        (!matchType || candidate.type === sig.type) &&
        (!matchLayer || candLayer === sig.layer) &&
        (!matchColor || candColor === sig.color) &&
        (!matchLineType || candLineType === sig.lineType)
    );

    if (isMatch) {
      matched.push(candidate.id);
    }
  }

  return matched;
}

/**
 * Filters visible, unlocked entities by Entity Kind, Layer, Color, Linetype,
 * Closed state, or numeric Radius/Diameter (`1e-4 mm` default tolerance).
 * Strictly read-only (`CLEAN` & `Redo` untouched).
 */
export function quickSelectEntities(
  allEntities: EntityCollection,
  layerDoc: LayerDocument,
  query: QuickSelectQuery
): QuickSelectResult {
  const list = toEntityArray(allEntities);
  const tol =
    query.tolerance !== undefined && Number.isFinite(query.tolerance) && query.tolerance >= 0
      ? query.tolerance
      : QSELECT_NUMERIC_TOL;
  const rawVal = (query.value ?? '').trim();
  const valLower = rawVal.toLowerCase();

  const matchedIds: string[] = [];

  for (const entity of list) {
    if (!isEntitySelectable(entity, layerDoc)) continue;
    if (query.entityType !== 'ALL' && entity.type !== query.entityType) continue;

    if (query.operator === 'selectAll') {
      matchedIds.push(entity.id);
      continue;
    }

    let ok = false;

    switch (query.property) {
      case 'layer': {
        if (query.operator !== '=' && query.operator !== '!=') break;
        const resolvedName = resolveLayerKey(entity, layerDoc);
        const rawId = entity.layer.trim().toLowerCase();
        const equals = resolvedName === valLower || rawId === valLower;
        ok = query.operator === '=' ? equals : !equals;
        break;
      }

      case 'color': {
        if (query.operator !== '=' && query.operator !== '!=') break;
        const rawColor = (entity.color ?? 'ByLayer').trim().toLowerCase();
        const effective = resolveEffectiveColor(entity, layerDoc);
        const equals =
          valLower === 'bylayer' || valLower === 'byblock'
            ? rawColor === valLower
            : effective === valLower || rawColor === valLower;
        ok = query.operator === '=' ? equals : !equals;
        break;
      }

      case 'lineType': {
        if (query.operator !== '=' && query.operator !== '!=') break;
        const rawLt = ((entity as StyledEntity).lineType ?? 'ByLayer').trim().toLowerCase();
        const effectiveLt = resolveEffectiveLineType(entity, layerDoc);
        const equals =
          valLower === 'bylayer' || valLower === 'byblock'
            ? rawLt === valLower
            : effectiveLt === valLower || rawLt === valLower;
        ok = query.operator === '=' ? equals : !equals;
        break;
      }

      case 'radius':
      case 'diameter': {
        if (entity.type !== 'CIRCLE' && entity.type !== 'ARC') break;
        if (!rawVal) break;
        const target = Number(rawVal);
        if (!Number.isFinite(target)) break;
        const metric = query.property === 'radius' ? entity.radius : entity.radius * 2;
        if (query.operator === '=') ok = Math.abs(metric - target) <= tol;
        else if (query.operator === '!=') ok = Math.abs(metric - target) > tol;
        else if (query.operator === '<') ok = metric < target - tol;
        else if (query.operator === '>') ok = metric > target + tol;
        break;
      }

      case 'closed': {
        if (query.operator !== '=' && query.operator !== '!=') break;
        const state = getEntityClosedState(entity);
        if (state === null) break;
        let expected: boolean | null = null;
        if (['true', 'yes', '1', 'closed'].includes(valLower)) expected = true;
        else if (['false', 'no', '0', 'open'].includes(valLower)) expected = false;
        if (expected === null) break;
        ok = query.operator === '=' ? state === expected : state !== expected;
        break;
      }
    }

    if (ok) {
      matchedIds.push(entity.id);
    }
  }

  let nextSelectedIds: string[];
  if (query.selectionMode === 'append') {
    const merged = new Set<string>(toIdArray(query.currentSelectionIds));
    for (const id of matchedIds) {
      merged.add(id);
    }
    nextSelectedIds = Array.from(merged);
  } else {
    nextSelectedIds = [...matchedIds];
  }

  return {
    matchedIds,
    nextSelectedIds,
    matchedCount: matchedIds.length,
  };
}

// ============================================================================
// 2. [NON-CUT] CENTERMARK (CM) & CENTERLINE (CL)
// ============================================================================

/**
 * Places an ISO `[NON-CUT]` crosshair centermark with configurable overshoot
 * (`default 2.5 mm`) on a validated `CIRCLE` or `ARC`.
 */
export function createCenterMark(
  entity: CircleEntity | ArcEntity,
  options?: CreateCenterMarkOptions
): CenterMarkCadEntity {
  if (!entity || (entity.type !== 'CIRCLE' && entity.type !== 'ARC')) {
    throw new Error('CENTERMARK chỉ hỗ trợ đối tượng CIRCLE hoặc ARC.');
  }

  const center = assertPoint(entity.center, 'Tâm của CENTERMARK');
  if (!Number.isFinite(entity.radius) || entity.radius <= EPS || entity.radius > COORD_LIMIT) {
    throw new Error('Bán kính CIRCLE/ARC cho CENTERMARK phải hữu hạn và > 1e-7 mm.');
  }

  const extension = options?.extension ?? DEFAULT_CENTER_EXTENSION_MM;
  if (!Number.isFinite(extension) || extension < 0 || extension > 1e5) {
    throw new Error('Độ vượt biên (extension) của CENTERMARK phải hữu hạn và >= 0 mm.');
  }

  const crossSize = options?.crossSize ?? Math.max(2, entity.radius * 0.2);
  if (!Number.isFinite(crossSize) || crossSize <= EPS || crossSize > 1e5) {
    throw new Error('Kích thước dấu cộng (crossSize) của CENTERMARK phải > 1e-7 mm.');
  }

  const layer = options?.layer?.trim() || 'DIM';

  const result: CenterMarkCadEntity = {
    id: options?.id?.trim() || crypto.randomUUID(),
    type: 'CENTERMARK',
    center,
    radius: entity.radius,
    extension,
    crossSize,
    sourceEntityId: entity.id,
    layer,
    color: options?.color ?? 'ByLayer',
    lineType: options?.lineType ?? 'CENTER',
    ...(options?.lineWeight !== undefined ? { lineWeight: options.lineWeight } : {}),
    visible: true,
    locked: false,
    cncIntent: 'non-cut',
  };

  return result;
}

/**
 * Computes ISO crosshair & 4 radial overshoot line segments for rendering a `CenterMarkCadEntity`.
 */
export function computeCenterMarkSegments(
  mark: CenterMarkCadEntity
): Array<[Point2D, Point2D]> {
  const { x: cx, y: cy } = mark.center;
  const r = Math.max(EPS, mark.radius);
  const ext = mark.extension ?? DEFAULT_CENTER_EXTENSION_MM;
  const halfCross = Math.max(EPS, (mark.crossSize ?? Math.max(2, r * 0.2)) * 0.5);
  const outer = r + ext;

  const segments: Array<[Point2D, Point2D]> = [];
  const gap = Math.min(r * 0.15, halfCross * 0.6);

  if (halfCross + gap < outer - EPS) {
    // Center cross
    segments.push(
      [
        { x: cx - halfCross, y: cy },
        { x: cx + halfCross, y: cy },
      ],
      [
        { x: cx, y: cy - halfCross },
        { x: cx, y: cy + halfCross },
      ]
    );
    // Four radial overshoot arms
    const armStart = halfCross + gap;
    segments.push(
      [
        { x: cx + armStart, y: cy },
        { x: cx + outer, y: cy },
      ],
      [
        { x: cx - armStart, y: cy },
        { x: cx - outer, y: cy },
      ],
      [
        { x: cx, y: cy + armStart },
        { x: cx, y: cy + outer },
      ],
      [
        { x: cx, y: cy - armStart },
        { x: cx, y: cy - outer },
      ]
    );
  } else {
    // Small hole: single continuous horizontal + vertical crosshair extending to radius + extension
    segments.push(
      [
        { x: cx - outer, y: cy },
        { x: cx + outer, y: cy },
      ],
      [
        { x: cx, y: cy - outer },
        { x: cx, y: cy + outer },
      ]
    );
  }

  return segments;
}

/**
 * Computes an exact `[NON-CUT]` mid-line (for parallel `LINE`s) or angle-bisector
 * centerline (for non-parallel `LINE`s) across their overlap span with configurable
 * extension (`default 2.5 mm`). Rejects degenerate or collinear zero-gap lines cleanly.
 */
export function createCenterLine(
  line1: LineEntity,
  line2: LineEntity,
  options?: CreateCenterLineOptions
): CenterLineCadEntity {
  if (!line1 || line1.type !== 'LINE' || !line2 || line2.type !== 'LINE') {
    throw new Error('CENTERLINE yêu cầu hai đối tượng LINE hợp lệ.');
  }

  const a1 = assertPoint(line1.start, 'Điểm đầu LINE 1 của CENTERLINE');
  const a2 = assertPoint(line1.end, 'Điểm cuối LINE 1 của CENTERLINE');
  const b1 = assertPoint(line2.start, 'Điểm đầu LINE 2 của CENTERLINE');
  const b2 = assertPoint(line2.end, 'Điểm cuối LINE 2 của CENTERLINE');

  const len1 = dist(a1, a2);
  const len2 = dist(b1, b2);
  if (len1 <= EPS || len2 <= EPS) {
    throw new Error('Không thể tạo CENTERLINE từ đoạn LINE suy biến (độ dài <= 1e-7 mm).');
  }

  const extension = options?.extension ?? DEFAULT_CENTER_EXTENSION_MM;
  if (!Number.isFinite(extension) || extension < 0 || extension > 1e5) {
    throw new Error('Độ vượt biên (extension) của CENTERLINE phải hữu hạn và >= 0 mm.');
  }

  const u1x = (a2.x - a1.x) / len1;
  const u1y = (a2.y - a1.y) / len1;
  let u2x = (b2.x - b1.x) / len2;
  let u2y = (b2.y - b1.y) / len2;

  if (u1x * u2x + u1y * u2y < 0) {
    u2x = -u2x;
    u2y = -u2y;
  }

  const cross = u1x * u2y - u1y * u2x;

  let anchor: Point2D;
  let axisX: number;
  let axisY: number;

  if (Math.abs(cross) <= EPS) {
    // Parallel lines: compute exact mid-line and reject collinear zero-gap lines.
    const nx = -u1y;
    const ny = u1x;
    const signedOffset = (b1.x - a1.x) * nx + (b1.y - a1.y) * ny;
    if (Math.abs(signedOffset) <= EPS) {
      throw new Error(
        'Hai đoạn LINE đồng tuyến (khoảng cách bằng 0) — không thể tạo CENTERLINE.'
      );
    }

    anchor = {
      x: a1.x + 0.5 * signedOffset * nx,
      y: a1.y + 0.5 * signedOffset * ny,
    };
    axisX = u1x;
    axisY = u1y;
  } else {
    // Non-parallel lines: find infinite-line intersection V and bisect the rays toward segment midpoints.
    const rx = b1.x - a1.x;
    const ry = b1.y - a1.y;
    const tInt = (rx * u2y - ry * u2x) / cross;
    const vertex: Point2D = {
      x: a1.x + tInt * u1x,
      y: a1.y + tInt * u1y,
    };
    if (!Number.isFinite(vertex.x) || !Number.isFinite(vertex.y)) {
      throw new Error('Không thể tính giao điểm cho đường phân giác CENTERLINE.');
    }

    const mid1 = { x: (a1.x + a2.x) * 0.5, y: (a1.y + a2.y) * 0.5 };
    const mid2 = { x: (b1.x + b2.x) * 0.5, y: (b1.y + b2.y) * 0.5 };

    const rayFromVertex = (mid: Point2D, fallbackU: Point2D): Point2D => {
      const vx = mid.x - vertex.x;
      const vy = mid.y - vertex.y;
      const l = Math.hypot(vx, vy);
      if (l > EPS) {
        return { x: vx / l, y: vy / l };
      }
      return fallbackU;
    };

    const r1 = rayFromVertex(mid1, { x: u1x, y: u1y });
    let r2 = rayFromVertex(mid2, { x: u2x, y: u2y });

    let bx = r1.x + r2.x;
    let by = r1.y + r2.y;
    let bLen = Math.hypot(bx, by);
    if (bLen <= EPS) {
      r2 = { x: -r2.x, y: -r2.y };
      bx = r1.x + r2.x;
      by = r1.y + r2.y;
      bLen = Math.hypot(bx, by);
    }
    if (bLen <= EPS) {
      throw new Error('Không thể xác định vector phân giác hợp lệ cho CENTERLINE.');
    }

    anchor = vertex;
    axisX = bx / bLen;
    axisY = by / bLen;
  }

  // Project all 4 endpoints onto the centerline axis to compute overlap span (falling back to union span).
  const proj = (p: Point2D) => (p.x - anchor.x) * axisX + (p.y - anchor.y) * axisY;
  const t1a = proj(a1);
  const t1b = proj(a2);
  const t2a = proj(b1);
  const t2b = proj(b2);

  const t1Min = Math.min(t1a, t1b);
  const t1Max = Math.max(t1a, t1b);
  const t2Min = Math.min(t2a, t2b);
  const t2Max = Math.max(t2a, t2b);

  const overlapMin = Math.max(t1Min, t2Min);
  const overlapMax = Math.min(t1Max, t2Max);

  const spanMin = overlapMax - overlapMin > EPS ? overlapMin : Math.min(t1Min, t2Min);
  const spanMax = overlapMax - overlapMin > EPS ? overlapMax : Math.max(t1Max, t2Max);

  const start = assertPoint(
    {
      x: anchor.x + (spanMin - extension) * axisX,
      y: anchor.y + (spanMin - extension) * axisY,
    },
    'Điểm đầu CENTERLINE'
  );
  const end = assertPoint(
    {
      x: anchor.x + (spanMax + extension) * axisX,
      y: anchor.y + (spanMax + extension) * axisY,
    },
    'Điểm cuối CENTERLINE'
  );

  if (dist(start, end) <= EPS) {
    throw new Error('Đoạn CENTERLINE tạo thành có độ dài bằng 0.');
  }

  const layer = options?.layer?.trim() || 'DIM';

  return {
    id: options?.id?.trim() || crypto.randomUUID(),
    type: 'CENTERLINE',
    start,
    end,
    extension,
    sourceEntityIds: [line1.id, line2.id],
    layer,
    color: options?.color ?? 'ByLayer',
    lineType: options?.lineType ?? 'CENTER',
    ...(options?.lineWeight !== undefined ? { lineWeight: options.lineWeight } : {}),
    visible: true,
    locked: false,
    cncIntent: 'non-cut',
  };
}

// ============================================================================
// 3. Chained & Baseline Dimensions (DIMCONTINUE / DCO & DIMBASELINE / DBA)
// ============================================================================

/**
 * Creates a sequential chained dimension (`DIMCONTINUE` / `DCO`) from `baseDim.defPoint2`
 * to `nextPoint` along the exact same dimension line / offset (or continuing an angular sweep).
 */
export function createContinuedDimension(
  baseDim: DimensionCadEntity,
  nextPoint: Point2D,
  options?: ChainDimensionOptions
): DimensionCadEntity {
  const target = assertPoint(nextPoint, 'Điểm tiếp theo của DIMCONTINUE');
  const layer = options?.layer?.trim() || baseDim.layer || 'DIM';
  const color = options?.color ?? baseDim.color ?? 'ByLayer';
  const style = options?.style ?? baseDim.style ?? 'ISO-25';

  if (baseDim.kind === 'linear') {
    const prevDef2 = assertPoint(baseDim.defPoint2, 'Điểm gốc 2 của kích thước nền');
    const rot =
      baseDim.rotation !== undefined && Number.isFinite(baseDim.rotation)
        ? baseDim.rotation
        : inferLinearDimRotation(baseDim.defPoint1, prevDef2, baseDim.textPosition);
    const ux = Math.cos(rot);
    const uy = Math.sin(rot);
    const nx = -uy;
    const ny = ux;

    const lineN = baseDim.textPosition.x * nx + baseDim.textPosition.y * ny;
    const midU =
      0.5 * ((prevDef2.x * ux + prevDef2.y * uy) + (target.x * ux + target.y * uy));

    const textPosition: Point2D = {
      x: cleanZero(midU * ux + lineN * nx),
      y: cleanZero(midU * uy + lineN * ny),
    };

    return createDimension2D({
      id: options?.id,
      kind: 'linear',
      defPoint1: prevDef2,
      defPoint2: target,
      textPosition,
      rotation: rot,
      layer,
      color,
      style,
      textOverride: options?.textOverride,
    });
  }

  if (baseDim.kind === 'aligned') {
    const p1 = assertPoint(baseDim.defPoint1, 'Điểm gốc 1 của kích thước nền');
    const prevDef2 = assertPoint(baseDim.defPoint2, 'Điểm gốc 2 của kích thước nền');
    const baseAngle = Math.atan2(prevDef2.y - p1.y, prevDef2.x - p1.x);
    const baseNx = -Math.sin(baseAngle);
    const baseNy = Math.cos(baseAngle);
    const signedOffset =
      (baseDim.textPosition.x - p1.x) * baseNx + (baseDim.textPosition.y - p1.y) * baseNy;

    const segLen = dist(prevDef2, target);
    if (segLen <= EPS) {
      throw new Error('Điểm tiếp theo của DIMCONTINUE trùng với điểm gốc trước đó.');
    }

    const newAngle = Math.atan2(target.y - prevDef2.y, target.x - prevDef2.x);
    const newNx = -Math.sin(newAngle);
    const newNy = Math.cos(newAngle);
    const mid: Point2D = {
      x: (prevDef2.x + target.x) * 0.5,
      y: (prevDef2.y + target.y) * 0.5,
    };

    const textPosition: Point2D = {
      x: cleanZero(mid.x + signedOffset * newNx),
      y: cleanZero(mid.y + signedOffset * newNy),
    };

    return createDimension2D({
      id: options?.id,
      kind: 'aligned',
      defPoint1: prevDef2,
      defPoint2: target,
      textPosition,
      layer,
      color,
      style,
      textOverride: options?.textOverride,
    });
  }

  if (baseDim.kind === 'angular') {
    const vertex = assertPoint(baseDim.defPoint1, 'Đỉnh góc kích thước nền');
    const prevRay2 = assertPoint(baseDim.defPoint3, 'Tia thứ 2 của kích thước góc nền');
    if (dist(vertex, target) <= EPS) {
      throw new Error('Điểm tia mới của DIMCONTINUE không được trùng đỉnh góc.');
    }

    const arcRadius = Math.max(5, dist(vertex, baseDim.textPosition));
    const ang1 = normalizeAngle(Math.atan2(prevRay2.y - vertex.y, prevRay2.x - vertex.x));
    const ang2 = normalizeAngle(Math.atan2(target.y - vertex.y, target.x - vertex.x));
    const ccw = normalizeAngle(ang2 - ang1);
    const cw = normalizeAngle(ang1 - ang2);
    if (ccw <= ANG_TOL || cw <= ANG_TOL) {
      throw new Error('Tia mới của DIMCONTINUE trùng với tia cuối của kích thước nền.');
    }
    const midAng = ccw <= cw ? ang1 + ccw * 0.5 : ang2 + cw * 0.5;
    const textPosition: Point2D = {
      x: cleanZero(vertex.x + arcRadius * Math.cos(midAng)),
      y: cleanZero(vertex.y + arcRadius * Math.sin(midAng)),
    };

    return createDimension2D({
      id: options?.id,
      kind: 'angular',
      defPoint1: vertex,
      defPoint2: prevRay2,
      defPoint3: target,
      textPosition,
      layer,
      color,
      style,
      textOverride: options?.textOverride,
    });
  }

  throw new Error(
    `DIMCONTINUE chỉ hỗ trợ kích thước linear, aligned hoặc angular (không hỗ trợ ${baseDim.kind}).`
  );
}

/**
 * Creates a datum-stacked baseline dimension (`DIMBASELINE` / `DBA`) measuring from
 * `baseDim.defPoint1` to `nextPoint` and offsetting the dimension line outward by
 * `stackIndex * spacingMm` (`default 8 mm`) so stacked baseline dimensions never overlap.
 */
export function createBaselineDimension(
  baseDim: DimensionCadEntity,
  nextPoint: Point2D,
  stackIndex = 1,
  spacingMm = DEFAULT_BASELINE_SPACING_MM,
  options?: ChainDimensionOptions
): DimensionCadEntity {
  const target = assertPoint(nextPoint, 'Điểm đo của DIMBASELINE');
  if (!Number.isFinite(stackIndex) || stackIndex < 1) {
    throw new Error('Chỉ số tầng xếp chồng (stackIndex) của DIMBASELINE phải >= 1.');
  }
  if (!Number.isFinite(spacingMm) || spacingMm <= EPS || spacingMm > 1e5) {
    throw new Error('Khoảng cách xếp chồng (spacingMm) của DIMBASELINE phải > 0 mm.');
  }

  const layer = options?.layer?.trim() || baseDim.layer || 'DIM';
  const color = options?.color ?? baseDim.color ?? 'ByLayer';
  const style = options?.style ?? baseDim.style ?? 'ISO-25';
  const stackOffset = stackIndex * spacingMm;

  if (baseDim.kind === 'linear') {
    const datum = assertPoint(baseDim.defPoint1, 'Điểm chuẩn Datum của kích thước nền');
    const prevDef2 = assertPoint(baseDim.defPoint2, 'Điểm gốc 2 của kích thước nền');
    const rot =
      baseDim.rotation !== undefined && Number.isFinite(baseDim.rotation)
        ? baseDim.rotation
        : inferLinearDimRotation(datum, prevDef2, baseDim.textPosition);
    const ux = Math.cos(rot);
    const uy = Math.sin(rot);
    const nx = -uy;
    const ny = ux;

    const baseLineN = baseDim.textPosition.x * nx + baseDim.textPosition.y * ny;
    const datumN = datum.x * nx + datum.y * ny;
    const outwardSign = baseLineN - datumN >= -EPS ? 1 : -1;
    const stackedLineN = baseLineN + outwardSign * stackOffset;

    const midU = 0.5 * ((datum.x * ux + datum.y * uy) + (target.x * ux + target.y * uy));
    const textPosition: Point2D = {
      x: cleanZero(midU * ux + stackedLineN * nx),
      y: cleanZero(midU * uy + stackedLineN * ny),
    };

    return createDimension2D({
      id: options?.id,
      kind: 'linear',
      defPoint1: datum,
      defPoint2: target,
      textPosition,
      rotation: rot,
      layer,
      color,
      style,
      textOverride: options?.textOverride,
    });
  }

  if (baseDim.kind === 'aligned') {
    const datum = assertPoint(baseDim.defPoint1, 'Điểm chuẩn Datum của kích thước nền');
    const prevDef2 = assertPoint(baseDim.defPoint2, 'Điểm gốc 2 của kích thước nền');
    const baseAngle = Math.atan2(prevDef2.y - datum.y, prevDef2.x - datum.x);
    const baseNx = -Math.sin(baseAngle);
    const baseNy = Math.cos(baseAngle);
    const baseSignedOffset =
      (baseDim.textPosition.x - datum.x) * baseNx +
      (baseDim.textPosition.y - datum.y) * baseNy;
    const outwardSign = baseSignedOffset >= -EPS ? 1 : -1;
    const stackedOffset = baseSignedOffset + outwardSign * stackOffset;

    if (dist(datum, target) <= EPS) {
      throw new Error('Điểm đo của DIMBASELINE không được trùng điểm gốc Datum.');
    }

    const newAngle = Math.atan2(target.y - datum.y, target.x - datum.x);
    const newNx = -Math.sin(newAngle);
    const newNy = Math.cos(newAngle);
    const mid: Point2D = {
      x: (datum.x + target.x) * 0.5,
      y: (datum.y + target.y) * 0.5,
    };
    const textPosition: Point2D = {
      x: cleanZero(mid.x + stackedOffset * newNx),
      y: cleanZero(mid.y + stackedOffset * newNy),
    };

    return createDimension2D({
      id: options?.id,
      kind: 'aligned',
      defPoint1: datum,
      defPoint2: target,
      textPosition,
      layer,
      color,
      style,
      textOverride: options?.textOverride,
    });
  }

  if (baseDim.kind === 'angular') {
    const vertex = assertPoint(baseDim.defPoint1, 'Đỉnh góc kích thước nền');
    const datumRay = assertPoint(baseDim.defPoint2, 'Tia chuẩn Datum của kích thước góc nền');
    if (dist(vertex, target) <= EPS) {
      throw new Error('Điểm tia mới của DIMBASELINE không được trùng đỉnh góc.');
    }

    const stackedRadius = Math.max(5, dist(vertex, baseDim.textPosition)) + stackOffset;
    const ang1 = normalizeAngle(Math.atan2(datumRay.y - vertex.y, datumRay.x - vertex.x));
    const ang2 = normalizeAngle(Math.atan2(target.y - vertex.y, target.x - vertex.x));
    const ccw = normalizeAngle(ang2 - ang1);
    const cw = normalizeAngle(ang1 - ang2);
    if (ccw <= ANG_TOL || cw <= ANG_TOL) {
      throw new Error('Tia mới của DIMBASELINE trùng với tia chuẩn Datum.');
    }
    const midAng = ccw <= cw ? ang1 + ccw * 0.5 : ang2 + cw * 0.5;
    const textPosition: Point2D = {
      x: cleanZero(vertex.x + stackedRadius * Math.cos(midAng)),
      y: cleanZero(vertex.y + stackedRadius * Math.sin(midAng)),
    };

    return createDimension2D({
      id: options?.id,
      kind: 'angular',
      defPoint1: vertex,
      defPoint2: datumRay,
      defPoint3: target,
      textPosition,
      layer,
      color,
      style,
      textOverride: options?.textOverride,
    });
  }

  throw new Error(
    `DIMBASELINE chỉ hỗ trợ kích thước linear, aligned hoặc angular (không hỗ trợ ${baseDim.kind}).`
  );
}
