/**
 * Pure CNC Open-Contour & Geometry Repair Engine for MiniCAD
 *
 * Detects and safely auto-fixes open cut contours without duplicating entities,
 * respecting locked layers and excluding non-cutting annotations / bend / etch lines.
 */

import {
  isAnnotationLineType,
  isNonCuttingSheetMetalLayer,
} from '@smart-cut/core/lib/dxf-converter/lineClassifier';
import type {
  ArcEntity,
  CADEntity,
  LineEntity,
  Point2D,
  PolylineEntity,
} from '../../lib/dxf-editor/types';
import {
  asAnyCadEntity,
  type BlockDefinition,
  type CncIntent,
} from './cadEntities';
import { partitionCncCutInventory } from './xlineRayGeometry';

export const CONTOUR_REPAIR_MIN_TOLERANCE = 1e-4; // mm
export const CONTOUR_REPAIR_MAX_TOLERANCE = 10; // mm

export const CONTOUR_REPAIR_PRESETS: ReadonlyArray<{ label: string; value: number }> = [
  { label: '0.05 mm', value: 0.05 },
  { label: '0.2 mm', value: 0.2 },
  { label: '0.5 mm', value: 0.5 },
  { label: '1.0 mm', value: 1.0 },
  { label: '2.0 mm', value: 2.0 },
];

export type ContourRepairIssueKind = 'gap' | 'open-polyline' | 'micro' | 'dangling';

export interface ContourRepairIssue {
  id: string;
  kind: ContourRepairIssueKind;
  entityIds: string[];
  location: Point2D;
  endpoint2?: Point2D;
  gapMm?: number;
  autoFixable: boolean;
  description: string;
}

export interface ContourRepairOptions {
  /** Maximum endpoint gap distance (mm) eligible for auto-close / snap. */
  tolerance: number;
}

export interface ContourRepairAuditResult {
  tolerance: number;
  issues: ContourRepairIssue[];
  fixedCount: number;
  manualCount: number;
  gapFixedCount: number;
  openPolylineFixedCount: number;
  microRemovedCount: number;
  danglingCount: number;
  skippedLockedCount: number;
  beforeCount: number;
  afterCount: number;
  afterEntities: CADEntity[];
  highlightEntityIds: string[];
}

const MICRO_LEN_EPS = 1e-3; // mm
const CONNECTED_EPS = 1e-3; // mm
const ARC_CONNECTED_EPS = 1e-2; // mm (accommodates DXF degree rounding on arcs)

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function arcPoint(arc: ArcEntity, angleRad: number): Point2D {
  return {
    x: arc.center.x + arc.radius * Math.cos(angleRad),
    y: arc.center.y + arc.radius * Math.sin(angleRad),
  };
}

function polylineLength(poly: PolylineEntity): number {
  if (poly.vertices.length < 2) return 0;
  let total = 0;
  const count = poly.closed ? poly.vertices.length : poly.vertices.length - 1;
  for (let i = 0; i < count; i++) {
    total += dist(poly.vertices[i], poly.vertices[(i + 1) % poly.vertices.length]);
  }
  return total;
}

function isNonCutLineOrLayer(entity: CADEntity): boolean {
  const styled = entity as CADEntity & { lineType?: string };
  if (isAnnotationLineType(styled.lineType)) return true;
  if (isNonCuttingSheetMetalLayer(entity.layer)) return true;
  return false;
}

interface OpenEndpoint {
  entityId: string;
  entityType: 'LINE' | 'ARC' | 'POLYLINE';
  end: 'start' | 'end';
  point: Point2D;
  isArc: boolean;
}

function endpointsOf(entity: CADEntity): OpenEndpoint[] {
  if (entity.type === 'LINE') {
    return [
      { entityId: entity.id, entityType: 'LINE', end: 'start', point: { ...entity.start }, isArc: false },
      { entityId: entity.id, entityType: 'LINE', end: 'end', point: { ...entity.end }, isArc: false },
    ];
  }
  if (entity.type === 'ARC') {
    return [
      { entityId: entity.id, entityType: 'ARC', end: 'start', point: arcPoint(entity, entity.startAngle), isArc: true },
      { entityId: entity.id, entityType: 'ARC', end: 'end', point: arcPoint(entity, entity.endAngle), isArc: true },
    ];
  }
  if (entity.type === 'POLYLINE' && !entity.closed && entity.vertices.length >= 2) {
    return [
      {
        entityId: entity.id,
        entityType: 'POLYLINE',
        end: 'start',
        point: { x: entity.vertices[0].x, y: entity.vertices[0].y },
        isArc: false,
      },
      {
        entityId: entity.id,
        entityType: 'POLYLINE',
        end: 'end',
        point: {
          x: entity.vertices[entity.vertices.length - 1].x,
          y: entity.vertices[entity.vertices.length - 1].y,
        },
        isArc: false,
      },
    ];
  }
  return [];
}

function updateEndpointOnEntity(entity: CADEntity, end: 'start' | 'end', nextPoint: Point2D): CADEntity {
  if (entity.type === 'LINE') {
    return end === 'start'
      ? { ...entity, start: { x: nextPoint.x, y: nextPoint.y } }
      : { ...entity, end: { x: nextPoint.x, y: nextPoint.y } };
  }
  if (entity.type === 'POLYLINE') {
    const verts = entity.vertices.map(v => ({ ...v }));
    if (end === 'start') {
      verts[0] = { ...verts[0], x: nextPoint.x, y: nextPoint.y };
    } else {
      verts[verts.length - 1] = { ...verts[verts.length - 1], x: nextPoint.x, y: nextPoint.y };
    }
    return { ...entity, vertices: verts };
  }
  return entity;
}

export function auditContourRepair(
  entities: CADEntity[],
  options: ContourRepairOptions,
  isEditable?: (entity: CADEntity) => boolean,
  cncIntents?: ReadonlyMap<string, CncIntent>,
  blocks?: ReadonlyMap<string, BlockDefinition>,
): ContourRepairAuditResult {
  const tol = options.tolerance;
  if (
    !Number.isFinite(tol) ||
    tol < CONTOUR_REPAIR_MIN_TOLERANCE ||
    tol > CONTOUR_REPAIR_MAX_TOLERANCE
  ) {
    throw new Error(
      `Dung sai kiểm tra biên hở phải nằm trong khoảng [${CONTOUR_REPAIR_MIN_TOLERANCE}, ${CONTOUR_REPAIR_MAX_TOLERANCE}] mm.`,
    );
  }

  const inv = partitionCncCutInventory(
    entities.map(asAnyCadEntity),
    cncIntents ?? new Map<string, CncIntent>(),
    blocks ?? new Map<string, BlockDefinition>(),
  );
  const cutIdSet = new Set(inv.cutEntities.map(e => e.id));

  const editableCutIds = new Set<string>();
  let skippedLockedCount = 0;

  for (const e of entities) {
    if (!cutIdSet.has(e.id)) continue;
    if (!e.visible) continue;
    if (isNonCutLineOrLayer(e)) continue;
    if (!['LINE', 'ARC', 'POLYLINE', 'CIRCLE'].includes(e.type)) continue;
    const canEdit = isEditable ? isEditable(e) : !e.locked;
    if (!canEdit) {
      skippedLockedCount++;
      continue;
    }
    editableCutIds.add(e.id);
  }

  const workingMap = new Map<string, CADEntity>();
  const orderedIds: string[] = [];
  for (const e of entities) {
    workingMap.set(e.id, structuredClone(e));
    orderedIds.push(e.id);
  }

  const issues: ContourRepairIssue[] = [];
  const removedIds = new Set<string>();
  const addedEntities: CADEntity[] = [];
  const closedPolyIds = new Set<string>();
  let issueSeq = 1;
  let bridgeSeq = 1;
  let microRemovedCount = 0;
  let openPolylineFixedCount = 0;
  let gapFixedCount = 0;

  // Stage A: Detect & remove micro / degenerate cutting entities
  for (const id of orderedIds) {
    if (!editableCutIds.has(id)) continue;
    const e = workingMap.get(id)!;
    if (e.type === 'LINE' && dist(e.start, e.end) <= MICRO_LEN_EPS) {
      removedIds.add(id);
      microRemovedCount++;
      issues.push({
        id: `repair-issue-${issueSeq++}`,
        kind: 'micro',
        entityIds: [id],
        location: { ...e.start },
        gapMm: dist(e.start, e.end),
        autoFixable: true,
        description: `Đoạn thẳng siêu ngắn (${dist(e.start, e.end).toFixed(4)} mm) — sẽ xóa`,
      });
    } else if (e.type === 'POLYLINE' && (e.vertices.length < 2 || polylineLength(e) <= MICRO_LEN_EPS)) {
      removedIds.add(id);
      microRemovedCount++;
      issues.push({
        id: `repair-issue-${issueSeq++}`,
        kind: 'micro',
        entityIds: [id],
        location: e.vertices[0] ? { x: e.vertices[0].x, y: e.vertices[0].y } : { x: 0, y: 0 },
        autoFixable: true,
        description: 'Polyline suy biến (chiều dài ~0 mm) — sẽ xóa',
      });
    }
  }

  // Stage B: Detect & auto-close unclosed POLYLINEs whose start/end gap is within tolerance
  for (const id of orderedIds) {
    if (!editableCutIds.has(id) || removedIds.has(id)) continue;
    const e = workingMap.get(id)!;
    if (e.type !== 'POLYLINE' || e.closed || e.vertices.length < 3) continue;
    const first = e.vertices[0];
    const last = e.vertices[e.vertices.length - 1];
    const gap = dist(first, last);
    if (gap <= tol) {
      const nextVerts = e.vertices.map(v => ({ ...v }));
      if (gap <= 1e-4 && nextVerts.length >= 4) {
        nextVerts.pop();
      }
      workingMap.set(id, { ...e, vertices: nextVerts, closed: true });
      closedPolyIds.add(id);
      openPolylineFixedCount++;
      issues.push({
        id: `repair-issue-${issueSeq++}`,
        kind: 'open-polyline',
        entityIds: [id],
        location: { x: last.x, y: last.y },
        endpoint2: { x: first.x, y: first.y },
        gapMm: gap,
        autoFixable: true,
        description:
          gap <= 1e-4
            ? 'Polyline trùng điểm đầu/cuối nhưng chưa bật cờ Closed — sẽ đóng kín'
            : `Polyline hở ${gap.toFixed(3)} mm (≤ ${tol} mm) — sẽ đóng kín`,
      });
    }
  }

  // Stage C: Endpoint connectivity graph for remaining open cut entities (LINE, ARC, open POLYLINE)
  const openEndpoints: OpenEndpoint[] = [];
  for (const id of orderedIds) {
    if (!editableCutIds.has(id) || removedIds.has(id) || closedPolyIds.has(id)) continue;
    const e = workingMap.get(id)!;
    if (e.type === 'CIRCLE') continue;
    if (e.type === 'POLYLINE' && e.closed) continue;
    openEndpoints.push(...endpointsOf(e));
  }

  // Identify degree-1 (unconnected) endpoints
  const connected = new Array<boolean>(openEndpoints.length).fill(false);
  for (let i = 0; i < openEndpoints.length; i++) {
    for (let j = i + 1; j < openEndpoints.length; j++) {
      if (openEndpoints[i].entityId === openEndpoints[j].entityId) continue;
      const eps = openEndpoints[i].isArc || openEndpoints[j].isArc ? ARC_CONNECTED_EPS : CONNECTED_EPS;
      if (dist(openEndpoints[i].point, openEndpoints[j].point) <= eps) {
        connected[i] = true;
        connected[j] = true;
      }
    }
  }

  const degree1Indices: number[] = [];
  for (let i = 0; i < openEndpoints.length; i++) {
    if (!connected[i]) degree1Indices.push(i);
  }

  // Greedily pair closest unconnected endpoints within tolerance
  type GapPair = { i: number; j: number; d: number };
  const candidatePairs: GapPair[] = [];
  for (let a = 0; a < degree1Indices.length; a++) {
    for (let b = a + 1; b < degree1Indices.length; b++) {
      const idxA = degree1Indices[a];
      const idxB = degree1Indices[b];
      const epA = openEndpoints[idxA];
      const epB = openEndpoints[idxB];
      // Same LINE cannot snap to itself
      if (epA.entityId === epB.entityId && epA.entityType !== 'POLYLINE') continue;
      const d = dist(epA.point, epB.point);
      if (d <= tol) {
        candidatePairs.push({ i: idxA, j: idxB, d });
      }
    }
  }
  candidatePairs.sort((a, b) => a.d - b.d);

  const paired = new Set<number>();
  const existingIds = new Set(workingMap.keys());

  for (const pair of candidatePairs) {
    if (paired.has(pair.i) || paired.has(pair.j)) continue;
    const epA = openEndpoints[pair.i];
    const epB = openEndpoints[pair.j];
    paired.add(pair.i);
    paired.add(pair.j);

    const entityA = workingMap.get(epA.entityId)!;
    const entityB = workingMap.get(epB.entityId)!;

    if (!epA.isArc && !epB.isArc) {
      const mid: Point2D = {
        x: (epA.point.x + epB.point.x) / 2,
        y: (epA.point.y + epB.point.y) / 2,
      };
      workingMap.set(epA.entityId, updateEndpointOnEntity(entityA, epA.end, mid));
      workingMap.set(epB.entityId, updateEndpointOnEntity(workingMap.get(epB.entityId)!, epB.end, mid));
    } else if (epA.isArc && !epB.isArc) {
      // Preserve exact ARC geometry; snap the LINE/POLYLINE endpoint to ARC endpoint
      workingMap.set(epB.entityId, updateEndpointOnEntity(entityB, epB.end, epA.point));
    } else if (!epA.isArc && epB.isArc) {
      workingMap.set(epA.entityId, updateEndpointOnEntity(entityA, epA.end, epB.point));
    } else {
      // Two ARCs within tolerance: bridge with a short LINE instead of deforming either arc
      if (pair.d > MICRO_LEN_EPS) {
        let bridgeId = `repair-bridge-${bridgeSeq++}`;
        while (existingIds.has(bridgeId)) bridgeId = `repair-bridge-${bridgeSeq++}`;
        existingIds.add(bridgeId);
        const bridge: LineEntity = {
          id: bridgeId,
          type: 'LINE',
          layer: entityA.layer,
          color: entityA.color,
          visible: true,
          locked: false,
          start: { ...epA.point },
          end: { ...epB.point },
        };
        addedEntities.push(bridge);
      }
    }

    gapFixedCount++;
    issues.push({
      id: `repair-issue-${issueSeq++}`,
      kind: 'gap',
      entityIds: epA.entityId === epB.entityId ? [epA.entityId] : [epA.entityId, epB.entityId],
      location: { ...epA.point },
      endpoint2: { ...epB.point },
      gapMm: pair.d,
      autoFixable: true,
      description: `Khe hở ${pair.d.toFixed(3)} mm (≤ ${tol} mm) — sẽ tự động khép kín`,
    });
  }

  // Remaining unmatched degree-1 endpoints → manual-fix dangling/open-polyline issues
  const unmatchedByPoly = new Map<string, OpenEndpoint[]>();
  const manualEndpoints: OpenEndpoint[] = [];
  for (const idx of degree1Indices) {
    if (paired.has(idx)) continue;
    const ep = openEndpoints[idx];
    if (ep.entityType === 'POLYLINE') {
      const list = unmatchedByPoly.get(ep.entityId) ?? [];
      list.push(ep);
      unmatchedByPoly.set(ep.entityId, list);
    } else {
      manualEndpoints.push(ep);
    }
  }

  let danglingCount = 0;

  for (const [polyId, eps] of unmatchedByPoly.entries()) {
    if (eps.length === 2) {
      const gap = dist(eps[0].point, eps[1].point);
      danglingCount++;
      issues.push({
        id: `repair-issue-${issueSeq++}`,
        kind: 'open-polyline',
        entityIds: [polyId],
        location: { ...eps[1].point },
        endpoint2: { ...eps[0].point },
        gapMm: gap,
        autoFixable: false,
        description: `Polyline hở lớn (${gap.toFixed(2)} mm > ${tol} mm) — cần sửa thủ công hoặc tăng dung sai`,
      });
    } else {
      for (const ep of eps) manualEndpoints.push(ep);
    }
  }

  for (const ep of manualEndpoints) {
    danglingCount++;
    issues.push({
      id: `repair-issue-${issueSeq++}`,
      kind: 'dangling',
      entityIds: [ep.entityId],
      location: { ...ep.point },
      autoFixable: false,
      description: `Đầu hở chưa nối tại (${ep.point.x.toFixed(2)}, ${ep.point.y.toFixed(2)}) — cần nối/xóa thủ công`,
    });
  }

  const afterEntities: CADEntity[] = [];
  for (const id of orderedIds) {
    if (removedIds.has(id)) continue;
    afterEntities.push(workingMap.get(id)!);
  }
  afterEntities.push(...addedEntities);

  const highlightSet = new Set<string>();
  for (const issue of issues) {
    for (const eid of issue.entityIds) highlightSet.add(eid);
  }

  const fixedCount = gapFixedCount + openPolylineFixedCount + microRemovedCount;
  const manualCount = issues.length - fixedCount;

  return {
    tolerance: tol,
    issues,
    fixedCount,
    manualCount,
    gapFixedCount,
    openPolylineFixedCount,
    microRemovedCount,
    danglingCount,
    skippedLockedCount,
    beforeCount: entities.length,
    afterCount: afterEntities.length,
    afterEntities,
    highlightEntityIds: [...highlightSet],
  };
}
