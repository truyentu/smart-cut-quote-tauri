/**
 * CNC Overkill Duplicate, Micro-Entity & Collinear Overlap Cleanup Engine
 * Contract #13: F-CNC-OVERKILL-CLEANUP (CAD-MODIFY-CLEANUP-B01)
 *
 * Non-mutating dry-run audit producing exact before/after counts, redundant IDs
 * for magenta preview highlighting, and clean `afterEntities` for 1-transaction Apply.
 */

import type {
  ArcEntity,
  CADEntity,
  CircleEntity,
  LineEntity,
  Point2D,
  PolylineEntity,
  PolylineVertex,
} from '../../lib/dxf-editor/types';
import {
  BULGE_EPS,
  bulgeMidpoint,
  bulgedPolygonSignedAreaAndPerimeter,
} from './bulgeGeometry';
import { arcPoint, arcSweep } from './curveGeometry';
import { rawStyle, type StyledEntity } from './layerDocument';

export const OVERKILL_MIN_TOLERANCE = 1e-7; // mm
export const OVERKILL_MAX_TOLERANCE = 10; // mm

export const OVERKILL_PRESETS = [
  { label: '0.0001 mm Exact CAD', value: 0.0001 },
  { label: '0.01 mm CNC Import', value: 0.01 },
] as const;

export interface OverkillOptions {
  tolerance: number;
  ignoreLayer?: boolean;
  ignoreColor?: boolean;
  ignoreLineType?: boolean;
  ignoreLineWeight?: boolean;
}

export interface OverkillAuditResult {
  beforeCount: number;
  afterCount: number;
  removedCount: number;
  duplicateCount: number;
  collinearMergedCount: number;
  microRemovedCount: number;
  polylineVerticesCleaned: number;
  skippedLockedCount: number;
  redundantEntityIds: string[];
  afterEntities: CADEntity[];
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function cloneEntity<T extends CADEntity>(e: T): T {
  if (e.type === 'LINE') {
    return { ...e, start: { x: e.start.x, y: e.start.y }, end: { x: e.end.x, y: e.end.y } };
  }
  if (e.type === 'CIRCLE' || e.type === 'ARC') {
    return { ...e, center: { x: e.center.x, y: e.center.y } };
  }
  return {
    ...e,
    vertices: e.vertices.map(v => ({
      x: v.x,
      y: v.y,
      ...(v.bulge !== undefined ? { bulge: v.bulge } : {}),
    })),
  };
}

function propertySignature(entity: CADEntity, options: OverkillOptions): string {
  const style = rawStyle(entity as StyledEntity);
  return [
    options.ignoreLayer ? '*' : entity.layer,
    options.ignoreColor ? '*' : style.color.toLowerCase(),
    options.ignoreLineType ? '*' : style.lineType.toLowerCase(),
    options.ignoreLineWeight ? '*' : style.lineWeight.toLowerCase(),
  ].join('\0');
}

// ---------------------------------------------------------------------------
// Stage 1: Polyline consecutive duplicate vertex cleanup
// ---------------------------------------------------------------------------

function cleanPolylineVertices(
  poly: PolylineEntity,
  tol: number
): { entity: PolylineEntity; removedVertices: number } {
  const src = poly.vertices;
  if (src.length <= 1) {
    return { entity: cloneEntity(poly), removedVertices: 0 };
  }

  const kept: PolylineVertex[] = [
    {
      x: src[0].x,
      y: src[0].y,
      ...(src[0].bulge !== undefined ? { bulge: src[0].bulge } : {}),
    },
  ];
  let removedVertices = 0;

  for (let i = 1; i < src.length; i++) {
    const curr = src[i];
    const prev = kept[kept.length - 1];
    const prevHasBulge = prev.bulge !== undefined && Math.abs(prev.bulge) > BULGE_EPS;

    if (dist(prev, curr) <= tol && !prevHasBulge) {
      removedVertices++;
      // Preserve outgoing bulge from the deduplicated vertex
      if (curr.bulge !== undefined && Math.abs(curr.bulge) > BULGE_EPS) {
        prev.bulge = curr.bulge;
      } else {
        delete prev.bulge;
      }
    } else {
      kept.push({
        x: curr.x,
        y: curr.y,
        ...(curr.bulge !== undefined ? { bulge: curr.bulge } : {}),
      });
    }
  }

  // For closed polylines, drop trailing vertex coinciding with vertex[0]
  if (poly.closed && kept.length > 1) {
    const last = kept[kept.length - 1];
    const lastHasBulge = last.bulge !== undefined && Math.abs(last.bulge) > BULGE_EPS;
    if (dist(last, kept[0]) <= tol && !lastHasBulge) {
      kept.pop();
      removedVertices++;
    }
  }

  return {
    entity: { ...poly, vertices: kept },
    removedVertices,
  };
}

// ---------------------------------------------------------------------------
// Stage 2: Micro-entity detection
// ---------------------------------------------------------------------------

function isMicroEntity(entity: CADEntity, tol: number): boolean {
  if (entity.type === 'LINE') {
    return dist(entity.start, entity.end) <= tol;
  }
  if (entity.type === 'CIRCLE') {
    return !Number.isFinite(entity.radius) || entity.radius <= tol;
  }
  if (entity.type === 'ARC') {
    if (!Number.isFinite(entity.radius) || entity.radius <= tol) return true;
    return entity.radius * arcSweep(entity) <= tol;
  }
  if (entity.vertices.length < 2) return true;
  const metrics = bulgedPolygonSignedAreaAndPerimeter(entity.vertices, entity.closed);
  return !Number.isFinite(metrics.perimeter) || metrics.perimeter <= tol;
}

// ---------------------------------------------------------------------------
// Stage 3: Exact geometric duplicate predicates within tolerance
// ---------------------------------------------------------------------------

function linesDuplicate(a: LineEntity, b: LineEntity, tol: number): boolean {
  const forward = dist(a.start, b.start) <= tol && dist(a.end, b.end) <= tol;
  if (forward) return true;
  return dist(a.start, b.end) <= tol && dist(a.end, b.start) <= tol;
}

function circlesDuplicate(a: CircleEntity, b: CircleEntity, tol: number): boolean {
  return dist(a.center, b.center) <= tol && Math.abs(a.radius - b.radius) <= tol;
}

function arcsDuplicate(a: ArcEntity, b: ArcEntity, tol: number): boolean {
  if (dist(a.center, b.center) > tol || Math.abs(a.radius - b.radius) > tol) return false;
  const aStart = arcPoint(a, a.startAngle);
  const aEnd = arcPoint(a, a.endAngle);
  const bStart = arcPoint(b, b.startAngle);
  const bEnd = arcPoint(b, b.endAngle);
  if (dist(aStart, bStart) > tol || dist(aEnd, bEnd) > tol) return false;
  const aMid = arcPoint(a, a.startAngle + arcSweep(a) / 2);
  const bMid = arcPoint(b, b.startAngle + arcSweep(b) / 2);
  return dist(aMid, bMid) <= tol;
}

function polylinesDuplicate(a: PolylineEntity, b: PolylineEntity, tol: number): boolean {
  if (a.closed !== b.closed) return false;
  const n = a.vertices.length;
  if (n !== b.vertices.length || n < 2) return false;

  const segCount = a.closed ? n : n - 1;
  const shifts = a.closed ? n : 1;

  // Forward match (with cyclic rotation for closed polylines)
  for (let shift = 0; shift < shifts; shift++) {
    let ok = true;
    for (let i = 0; i < n; i++) {
      if (dist(a.vertices[i], b.vertices[(i + shift) % n]) > tol) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;

    for (let i = 0; i < segCount; i++) {
      const a1 = a.vertices[i];
      const a2 = a.vertices[(i + 1) % n];
      const bi = (i + shift) % n;
      const b1 = b.vertices[bi];
      const b2 = b.vertices[(bi + 1) % n];
      const midA = bulgeMidpoint(a1, a2, a1.bulge);
      const midB = bulgeMidpoint(b1, b2, b1.bulge);
      if (dist(midA, midB) > tol) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }

  // Reversed match (negated bulges)
  for (let shift = 0; shift < shifts; shift++) {
    let ok = true;
    for (let i = 0; i < n; i++) {
      const bi = a.closed ? (shift - i + n) % n : n - 1 - i;
      if (dist(a.vertices[i], b.vertices[bi]) > tol) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;

    for (let i = 0; i < segCount; i++) {
      const a1 = a.vertices[i];
      const a2 = a.vertices[(i + 1) % n];
      const biStart = a.closed ? (shift - i + n) % n : n - 1 - i;
      const biEnd = a.closed ? (biStart - 1 + n) % n : biStart - 1;
      const bEdgeFrom = b.vertices[biEnd];
      const bEdgeTo = b.vertices[biStart];
      const midA = bulgeMidpoint(a1, a2, a1.bulge);
      const midB = bulgeMidpoint(bEdgeFrom, bEdgeTo, bEdgeFrom.bulge);
      if (dist(midA, midB) > tol) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }

  return false;
}

function entitiesDuplicate(a: CADEntity, b: CADEntity, tol: number): boolean {
  if (a.type !== b.type) return false;
  if (a.type === 'LINE') return linesDuplicate(a, b as LineEntity, tol);
  if (a.type === 'CIRCLE') return circlesDuplicate(a, b as CircleEntity, tol);
  if (a.type === 'ARC') return arcsDuplicate(a, b as ArcEntity, tol);
  return polylinesDuplicate(a, b as PolylineEntity, tol);
}

// ---------------------------------------------------------------------------
// Stage 4: Collinear overlapping / end-to-end LINE merging
// ---------------------------------------------------------------------------

function tryMergeCollinearLines(a: LineEntity, b: LineEntity, tol: number): LineEntity | null {
  const lenA = dist(a.start, a.end);
  const lenB = dist(b.start, b.end);
  if (lenA <= 1e-12 || lenB <= 1e-12) return null;

  // Use the longer line as the reference axis for perpendicular deviation checks.
  const ref = lenA >= lenB ? a : b;
  const other = lenA >= lenB ? b : a;
  const refLen = Math.max(lenA, lenB);
  const ux = (ref.end.x - ref.start.x) / refLen;
  const uy = (ref.end.y - ref.start.y) / refLen;
  const nx = -uy;
  const ny = ux;

  // Check perpendicular distance of both endpoints of `other` from `ref`'s infinite line.
  const perp1 = Math.abs((other.start.x - ref.start.x) * nx + (other.start.y - ref.start.y) * ny);
  const perp2 = Math.abs((other.end.x - ref.start.x) * nx + (other.end.y - ref.start.y) * ny);
  if (perp1 > tol || perp2 > tol) return null;

  // Also ensure the angular divergence across the combined span stays within tol.
  const oLen = Math.min(lenA, lenB);
  const oux = (other.end.x - other.start.x) / oLen;
  const ouy = (other.end.y - other.start.y) / oLen;
  const sinAngle = Math.abs(ux * ouy - uy * oux);
  if (sinAngle * oLen > tol * 2 + 1e-9) return null;

  // Project all 4 endpoints onto reference axis.
  const proj = (p: Point2D) => (p.x - ref.start.x) * ux + (p.y - ref.start.y) * uy;
  const a1 = proj(a.start);
  const a2 = proj(a.end);
  const b1 = proj(b.start);
  const b2 = proj(b.end);

  const aMin = Math.min(a1, a2);
  const aMax = Math.max(a1, a2);
  const bMin = Math.min(b1, b2);
  const bMax = Math.max(b1, b2);

  // Must overlap or meet end-to-end within tolerance.
  if (Math.max(aMin, bMin) > Math.min(aMax, bMax) + tol) {
    return null;
  }

  // Pick the two extreme original endpoints along the axis.
  const allPts: Array<{ p: Point2D; s: number }> = [
    { p: a.start, s: a1 },
    { p: a.end, s: a2 },
    { p: b.start, s: b1 },
    { p: b.end, s: b2 },
  ];
  allPts.sort((p, q) => p.s - q.s);
  const extremeStart = allPts[0].p;
  const extremeEnd = allPts[allPts.length - 1].p;

  // Verify all 4 original endpoints stay within tol of the newly formed combined line.
  const mergedLen = dist(extremeStart, extremeEnd);
  if (mergedLen <= tol) return null;
  const mux = (extremeEnd.x - extremeStart.x) / mergedLen;
  const muy = (extremeEnd.y - extremeStart.y) / mergedLen;
  for (const item of allPts) {
    const perp = Math.abs(
      (item.p.x - extremeStart.x) * -muy + (item.p.y - extremeStart.y) * mux
    );
    if (perp > tol) return null;
  }

  return {
    ...a,
    start: { x: extremeStart.x, y: extremeStart.y },
    end: { x: extremeEnd.x, y: extremeEnd.y },
  };
}

// ---------------------------------------------------------------------------
// Main auditOverkill entry point
// ---------------------------------------------------------------------------

export function auditOverkill(
  entities: CADEntity[],
  options: OverkillOptions,
  isEditable?: (e: CADEntity) => boolean
): OverkillAuditResult {
  const tol = options.tolerance;
  if (
    !Number.isFinite(tol) ||
    tol < OVERKILL_MIN_TOLERANCE ||
    tol > OVERKILL_MAX_TOLERANCE
  ) {
    throw new Error(
      `Dung sai OVERKILL phải nằm trong khoảng [${OVERKILL_MIN_TOLERANCE}, ${OVERKILL_MAX_TOLERANCE}] mm.`
    );
  }

  const editableCheck = isEditable ?? ((e: CADEntity) => e.visible && !e.locked);

  interface Slot {
    index: number;
    editable: boolean;
    entity: CADEntity;
    sig: string;
    removed: boolean;
  }

  let skippedLockedCount = 0;
  let polylineVerticesCleaned = 0;
  let microRemovedCount = 0;
  let duplicateCount = 0;
  let collinearMergedCount = 0;
  const redundantEntityIds: string[] = [];

  const slots: Slot[] = entities.map((raw, index) => {
    const editable = editableCheck(raw);
    if (!editable) {
      if (raw.locked || (isEditable !== undefined && raw.visible)) {
        skippedLockedCount++;
      }
      return {
        index,
        editable: false,
        entity: raw,
        sig: '',
        removed: false,
      };
    }

    // Stage 1: Polyline consecutive duplicate vertex cleanup
    let working: CADEntity;
    if (raw.type === 'POLYLINE') {
      const cleaned = cleanPolylineVertices(raw, tol);
      polylineVerticesCleaned += cleaned.removedVertices;
      working = cleaned.entity;
    } else {
      working = cloneEntity(raw);
    }

    return {
      index,
      editable: true,
      entity: working,
      sig: propertySignature(working, options),
      removed: false,
    };
  });

  // Stage 2: Remove degenerate micro-entities
  for (const slot of slots) {
    if (!slot.editable) continue;
    if (isMicroEntity(slot.entity, tol)) {
      slot.removed = true;
      microRemovedCount++;
      redundantEntityIds.push(slot.entity.id);
    }
  }

  // Stage 3: Remove exact duplicates within tolerance (matching non-ignored properties)
  const keptEditable: Slot[] = [];
  for (const slot of slots) {
    if (!slot.editable || slot.removed) continue;
    const isDup = keptEditable.some(
      prev => prev.sig === slot.sig && entitiesDuplicate(prev.entity, slot.entity, tol)
    );
    if (isDup) {
      slot.removed = true;
      duplicateCount++;
      redundantEntityIds.push(slot.entity.id);
    } else {
      keptEditable.push(slot);
    }
  }

  // Stage 4: Merge collinear overlapping or end-to-end LINE segments (fixed-point per property group)
  const lineGroups = new Map<string, Slot[]>();
  for (const slot of keptEditable) {
    if (slot.entity.type !== 'LINE') continue;
    const group = lineGroups.get(slot.sig);
    if (group) group.push(slot);
    else lineGroups.set(slot.sig, [slot]);
  }

  for (const group of lineGroups.values()) {
    let mergedAny = true;
    while (mergedAny) {
      mergedAny = false;
      for (let i = 0; i < group.length; i++) {
        const a = group[i];
        if (a.removed) continue;
        for (let j = i + 1; j < group.length; j++) {
          const b = group[j];
          if (b.removed) continue;
          const combined = tryMergeCollinearLines(
            a.entity as LineEntity,
            b.entity as LineEntity,
            tol
          );
          if (combined) {
            a.entity = combined;
            b.removed = true;
            collinearMergedCount++;
            redundantEntityIds.push(b.entity.id);
            mergedAny = true;
          }
        }
      }
    }
  }

  const afterEntities = slots.filter(s => !s.removed).map(s => s.entity);
  const beforeCount = entities.length;
  const afterCount = afterEntities.length;
  const removedCount = beforeCount - afterCount;

  return {
    beforeCount,
    afterCount,
    removedCount,
    duplicateCount,
    collinearMergedCount,
    microRemovedCount,
    polylineVerticesCleaned,
    skippedLockedCount,
    redundantEntityIds,
    afterEntities,
  };
}
