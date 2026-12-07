/**
 * Crossing-Window Stretch & Bulge-Preserving Join / Pedit / Explode Solvers
 * (Clean-Room TypeScript)
 *
 * Contracts:
 * - F-STRETCH-CROSSING (STRETCH / S)
 * - F-POLYLINE-JOIN-EXPLODE (JOIN / J, PEDIT Close/Open, EXPLODE / X)
 *
 * Explicit tolerances:
 * - EPS = 1e-7 mm
 * - BULGE_EPS = 1e-9
 * - DEFAULT_JOIN_TOLERANCE = 1e-4 mm
 * - COORD_LIMIT = 1e6 mm
 */

import type {
  ArcEntity,
  CADEntity,
  LineEntity,
  Point2D,
  PolylineEntity,
  PolylineVertex,
} from '../../lib/dxf-editor/types';
import {
  ANG_TOL,
  BULGE_EPS,
  GEOM_EPS,
  arcToBulge,
  bulgeToArc,
} from './bulgeGeometry';
import { arcPoint, arcSweep, solveCurve } from './curveGeometry';
import type { StyledEntity } from './layerDocument';

export const STRETCH_EPS = GEOM_EPS; // 1e-7 mm
export const STRETCH_COORD_LIMIT = 1e6; // ±1,000,000 mm
export const DEFAULT_JOIN_TOLERANCE = 1e-4; // mm
const BOX_TOL = 1e-9;

export interface CrossingBox {
  min: Point2D;
  max: Point2D;
}

export interface StretchCrossingResult {
  entities: CADEntity[];
  movedIds: string[];
  stretchedIds: string[];
  skippedIds: string[];
  noOp: boolean;
}

export interface JoinEntitiesResult {
  entities: CADEntity[];
  joinedEntities: CADEntity[];
  consumedIds: string[];
  joinGroupCount: number;
}

// ============================================
// SHARED GEOMETRY & STYLE HELPERS
// ============================================

function isValidPoint(p: Point2D | null | undefined): p is Point2D {
  return (
    !!p &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    Math.abs(p.x) <= STRETCH_COORD_LIMIT &&
    Math.abs(p.y) <= STRETCH_COORD_LIMIT
  );
}

function checkedPoint(p: Point2D): Point2D {
  if (!isValidPoint(p)) {
    throw new Error('Kết quả vượt giới hạn tọa độ ±1.000.000 mm; đã hủy toàn bộ thao tác.');
  }
  return { x: p.x, y: p.y };
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function add(a: Point2D, b: Point2D): Point2D {
  return { x: a.x + b.x, y: a.y + b.y };
}

function cloneVertex(v: PolylineVertex): PolylineVertex {
  const out: PolylineVertex = { x: v.x, y: v.y };
  if (v.bulge !== undefined && Number.isFinite(v.bulge) && Math.abs(v.bulge) > BULGE_EPS) {
    out.bulge = v.bulge;
  }
  return out;
}

function copyInheritedStyle(entity: CADEntity): {
  layer: string;
  color: string;
  visible: boolean;
  locked: boolean;
  lineType?: string;
  lineWeight?: string;
} {
  const styled = entity as StyledEntity;
  return {
    layer: entity.layer,
    color: entity.color,
    visible: entity.visible,
    locked: false,
    ...(styled.lineType !== undefined ? { lineType: styled.lineType } : {}),
    ...(styled.lineWeight !== undefined ? { lineWeight: styled.lineWeight } : {}),
  };
}

// ============================================
// 1. CROSSING-WINDOW STRETCH (F-STRETCH-CROSSING)
// ============================================

export function stretchEntitiesByCrossing(
  entities: readonly CADEntity[],
  box: CrossingBox,
  delta: Point2D,
  isEditable?: (e: CADEntity) => boolean
): StretchCrossingResult {
  if (
    !box ||
    !box.min ||
    !box.max ||
    !Number.isFinite(box.min.x) ||
    !Number.isFinite(box.min.y) ||
    !Number.isFinite(box.max.x) ||
    !Number.isFinite(box.max.y)
  ) {
    throw new Error('Cửa sổ Crossing Stretch không hợp lệ.');
  }
  if (!delta || !Number.isFinite(delta.x) || !Number.isFinite(delta.y)) {
    throw new Error('Vector dịch chuyển Stretch không hợp lệ.');
  }

  const minX = Math.min(box.min.x, box.max.x);
  const maxX = Math.max(box.min.x, box.max.x);
  const minY = Math.min(box.min.y, box.max.y);
  const maxY = Math.max(box.min.y, box.max.y);

  const inBox = (p: Point2D): boolean =>
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    p.x >= minX - BOX_TOL &&
    p.x <= maxX + BOX_TOL &&
    p.y >= minY - BOX_TOL &&
    p.y <= maxY + BOX_TOL;

  if (Math.hypot(delta.x, delta.y) <= STRETCH_EPS) {
    return {
      entities: [...entities],
      movedIds: [],
      stretchedIds: [],
      skippedIds: entities.map((e) => e.id),
      noOp: true,
    };
  }

  const nextEntities: CADEntity[] = [];
  const movedIds: string[] = [];
  const stretchedIds: string[] = [];
  const skippedIds: string[] = [];

  for (const entity of entities) {
    if (!entity.visible || entity.locked || (isEditable && !isEditable(entity))) {
      nextEntities.push(entity);
      skippedIds.push(entity.id);
      continue;
    }

    if (entity.type === 'CIRCLE') {
      if (!inBox(entity.center)) {
        // Circle rim crossed while center is outside box -> untouched
        nextEntities.push(entity);
        skippedIds.push(entity.id);
        continue;
      }
      const nextCenter = checkedPoint(add(entity.center, delta));
      if (
        !Number.isFinite(entity.radius) ||
        entity.radius <= STRETCH_EPS ||
        entity.radius > STRETCH_COORD_LIMIT
      ) {
        throw new Error('Đường tròn (CIRCLE) có bán kính suy biến hoặc vượt giới hạn.');
      }
      nextEntities.push({
        ...entity,
        center: nextCenter,
      });
      movedIds.push(entity.id);
      continue;
    }

    if (entity.type === 'LINE') {
      const startIn = inBox(entity.start);
      const endIn = inBox(entity.end);
      if (!startIn && !endIn) {
        nextEntities.push(entity);
        skippedIds.push(entity.id);
        continue;
      }
      const nextStart = startIn ? checkedPoint(add(entity.start, delta)) : { ...entity.start };
      const nextEnd = endIn ? checkedPoint(add(entity.end, delta)) : { ...entity.end };
      if (dist(nextStart, nextEnd) <= STRETCH_EPS) {
        throw new Error('Stretch làm suy biến đoạn thẳng (chiều dài ≤ 1e-7 mm); đã hủy toàn bộ thao tác.');
      }
      nextEntities.push({
        ...entity,
        start: nextStart,
        end: nextEnd,
      });
      if (startIn && endIn) {
        movedIds.push(entity.id);
      } else {
        stretchedIds.push(entity.id);
      }
      continue;
    }

    if (entity.type === 'POLYLINE') {
      const verts = entity.vertices;
      const n = verts.length;
      if (n < 2) {
        nextEntities.push(entity);
        skippedIds.push(entity.id);
        continue;
      }
      const flags = verts.map((v) => inBox(v));
      let insideCount = 0;
      for (const f of flags) {
        if (f) insideCount++;
      }

      if (insideCount === 0) {
        nextEntities.push(entity);
        skippedIds.push(entity.id);
        continue;
      }

      const nextVerts: PolylineVertex[] = verts.map((v, idx) => {
        const pt = flags[idx] ? checkedPoint(add(v, delta)) : { x: v.x, y: v.y };
        const out: PolylineVertex = { x: pt.x, y: pt.y };
        if (v.bulge !== undefined && Number.isFinite(v.bulge) && Math.abs(v.bulge) > BULGE_EPS) {
          out.bulge = v.bulge;
        }
        return out;
      });

      // Validate every resulting segment for collapse or degenerate bulge
      const segCount = entity.closed ? n : n - 1;
      for (let i = 0; i < segCount; i++) {
        const p1 = nextVerts[i];
        const p2 = nextVerts[(i + 1) % n];
        if (dist(p1, p2) <= STRETCH_EPS) {
          throw new Error('Stretch làm suy biến cạnh Polyline (chiều dài ≤ 1e-7 mm); đã hủy toàn bộ thao tác.');
        }
        if (p1.bulge !== undefined && Math.abs(p1.bulge) > BULGE_EPS) {
          const arc = bulgeToArc(p1, p2, p1.bulge);
          if (!arc || !isValidPoint(arc.center) || arc.radius > STRETCH_COORD_LIMIT) {
            throw new Error('Stretch làm cung bulge của Polyline suy biến hoặc vượt giới hạn; đã hủy toàn bộ thao tác.');
          }
        }
      }

      nextEntities.push({
        ...entity,
        vertices: nextVerts,
      });
      if (insideCount === n) {
        movedIds.push(entity.id);
      } else {
        stretchedIds.push(entity.id);
      }
      continue;
    }

    if (entity.type === 'ARC') {
      const startPt = arcPoint(entity, entity.startAngle);
      const endPt = arcPoint(entity, entity.endAngle);
      const startIn = inBox(startPt);
      const endIn = inBox(endPt);

      if (!startIn && !endIn) {
        nextEntities.push(entity);
        skippedIds.push(entity.id);
        continue;
      }

      if (startIn && endIn) {
        const nextCenter = checkedPoint(add(entity.center, delta));
        const movedArc: ArcEntity = {
          ...entity,
          center: nextCenter,
        };
        checkedPoint(arcPoint(movedArc, movedArc.startAngle));
        checkedPoint(arcPoint(movedArc, movedArc.endAngle));
        nextEntities.push(movedArc);
        movedIds.push(entity.id);
        continue;
      }

      // Partially crossed ARC: recompute 3-point arc through (start', fixedMidpoint, end')
      const sweep = arcSweep(entity);
      const midPt = arcPoint(entity, entity.startAngle + sweep / 2);
      const nextStart = startIn ? checkedPoint(add(startPt, delta)) : startPt;
      const nextEnd = endIn ? checkedPoint(add(endPt, delta)) : endPt;

      if (
        dist(nextStart, nextEnd) <= STRETCH_EPS ||
        dist(nextStart, midPt) <= STRETCH_EPS ||
        dist(midPt, nextEnd) <= STRETCH_EPS
      ) {
        throw new Error('Stretch làm suy biến cung tròn (ARC) về độ dài ≤ 1e-7 mm; đã hủy toàn bộ thao tác.');
      }

      const solved = solveCurve('arc3p', [nextStart, midPt, nextEnd]);
      if (!solved || solved.geometry.type !== 'ARC') {
        throw new Error('Stretch cung tròn (ARC) tạo 3 điểm thẳng hàng hoặc vượt giới hạn ±1.000.000 mm; đã hủy toàn bộ thao tác.');
      }

      const newSweep = arcSweep(solved.geometry);
      if (newSweep <= ANG_TOL || solved.geometry.radius * newSweep <= STRETCH_EPS) {
        throw new Error('Stretch làm cung tròn (ARC) suy biến; đã hủy toàn bộ thao tác.');
      }

      nextEntities.push({
        ...entity,
        center: { ...solved.geometry.center },
        radius: solved.geometry.radius,
        startAngle: solved.geometry.startAngle,
        endAngle: solved.geometry.endAngle,
      });
      stretchedIds.push(entity.id);
      continue;
    }

    const fallback = entity as CADEntity;
    nextEntities.push(fallback);
    skippedIds.push(fallback.id);
  }

  return {
    entities: nextEntities,
    movedIds,
    stretchedIds,
    skippedIds,
    noOp: false,
  };
}

// ============================================
// 2. JOIN ENTITIES (F-POLYLINE-JOIN-EXPLODE)
// ============================================

interface ChainPiece {
  sourceEntity: CADEntity;
  originalIds: string[];
  vertices: PolylineVertex[];
  /** True when this piece came from a single LINE or collinear merge of LINEs. */
  isSingleStraightLine: boolean;
}

function getPieceEndpoints(entity: CADEntity): [Point2D, Point2D] | null {
  if (entity.type === 'LINE') {
    if (dist(entity.start, entity.end) <= STRETCH_EPS) return null;
    return [entity.start, entity.end];
  }
  if (entity.type === 'ARC') {
    const sweep = arcSweep(entity);
    if (sweep <= ANG_TOL || entity.radius * sweep <= STRETCH_EPS) return null;
    return [arcPoint(entity, entity.startAngle), arcPoint(entity, entity.endAngle)];
  }
  if (entity.type === 'POLYLINE' && !entity.closed && entity.vertices.length >= 2) {
    return [entity.vertices[0], entity.vertices[entity.vertices.length - 1]];
  }
  return null;
}

function entityToChainPiece(entity: CADEntity, originalIds?: string[]): ChainPiece | null {
  if (entity.type === 'LINE') {
    if (dist(entity.start, entity.end) <= STRETCH_EPS) return null;
    return {
      sourceEntity: entity,
      originalIds: originalIds ?? [entity.id],
      vertices: [
        { x: entity.start.x, y: entity.start.y },
        { x: entity.end.x, y: entity.end.y },
      ],
      isSingleStraightLine: true,
    };
  }
  if (entity.type === 'ARC') {
    const sweep = arcSweep(entity);
    if (sweep <= ANG_TOL || sweep >= 2 * Math.PI - ANG_TOL || entity.radius * sweep <= STRETCH_EPS) {
      return null;
    }
    const pStart = arcPoint(entity, entity.startAngle);
    const pEnd = arcPoint(entity, entity.endAngle);
    const bulge = arcToBulge(sweep);
    return {
      sourceEntity: entity,
      originalIds: originalIds ?? [entity.id],
      vertices: [
        { x: pStart.x, y: pStart.y, ...(Math.abs(bulge) > BULGE_EPS ? { bulge } : {}) },
        { x: pEnd.x, y: pEnd.y },
      ],
      isSingleStraightLine: false,
    };
  }
  if (entity.type === 'POLYLINE' && !entity.closed && entity.vertices.length >= 2) {
    const verts = entity.vertices.map(cloneVertex);
    // Open polyline last vertex never carries a trailing segment bulge
    delete verts[verts.length - 1].bulge;
    return {
      sourceEntity: entity,
      originalIds: originalIds ?? [entity.id],
      vertices: verts,
      isSingleStraightLine: false,
    };
  }
  return null;
}

function reverseVertices(vertices: readonly PolylineVertex[]): PolylineVertex[] {
  const m = vertices.length;
  const out: PolylineVertex[] = new Array(m);
  for (let i = 0; i < m; i++) {
    const src = vertices[m - 1 - i];
    const v: PolylineVertex = { x: src.x, y: src.y };
    if (i < m - 1) {
      const prevBulge = vertices[m - 2 - i].bulge;
      if (prevBulge !== undefined && Number.isFinite(prevBulge) && Math.abs(prevBulge) > BULGE_EPS) {
        v.bulge = -prevBulge;
      }
    }
    out[i] = v;
  }
  return out;
}

function concatVertices(a: readonly PolylineVertex[], b: readonly PolylineVertex[]): PolylineVertex[] {
  const out = a.map(cloneVertex);
  // Replace a's tail vertex with b[0]'s bulge while keeping a's tail coordinates
  const last = out[out.length - 1];
  const b0 = b[0];
  if (b0.bulge !== undefined && Number.isFinite(b0.bulge) && Math.abs(b0.bulge) > BULGE_EPS) {
    last.bulge = b0.bulge;
  } else {
    delete last.bulge;
  }
  for (let i = 1; i < b.length; i++) {
    out.push(cloneVertex(b[i]));
  }
  return out;
}

function linesAreCollinear(a: LineEntity, b: LineEntity, tolerance: number): boolean {
  const da = { x: a.end.x - a.start.x, y: a.end.y - a.start.y };
  const db = { x: b.end.x - b.start.x, y: b.end.y - b.start.y };
  const la = Math.hypot(da.x, da.y);
  const lb = Math.hypot(db.x, db.y);
  if (la <= STRETCH_EPS || lb <= STRETCH_EPS) return false;

  const ua = { x: da.x / la, y: da.y / la };
  const ub = { x: db.x / lb, y: db.y / lb };
  const crossDir = Math.abs(ua.x * ub.y - ua.y * ub.x);
  if (crossDir > 1e-6) return false;

  const perpTol = Math.max(STRETCH_EPS, tolerance);
  const perpDist = (pt: Point2D, origin: Point2D, unit: Point2D) =>
    Math.abs((pt.x - origin.x) * unit.y - (pt.y - origin.y) * unit.x);

  return (
    perpDist(b.start, a.start, ua) <= perpTol &&
    perpDist(b.end, a.start, ua) <= perpTol &&
    perpDist(a.start, b.start, ub) <= perpTol &&
    perpDist(a.end, b.start, ub) <= perpTol
  );
}

/**
 * Check if a point `pt` touches any other non-collinear joinable entity endpoint within `tolerance`.
 */
function endpointTouchesOtherNonCollinear(
  pt: Point2D,
  ownerIds: ReadonlySet<string>,
  allJoinable: readonly CADEntity[],
  collinearGroupIds: ReadonlySet<string>,
  tolerance: number
): boolean {
  for (const other of allJoinable) {
    if (ownerIds.has(other.id) || collinearGroupIds.has(other.id)) continue;
    const eps = getPieceEndpoints(other);
    if (!eps) continue;
    if (dist(pt, eps[0]) <= tolerance || dist(pt, eps[1]) <= tolerance) {
      return true;
    }
  }
  return false;
}

/**
 * Phase A: Merge collinear unlocked LINEs (touching, overlapping, or separated by a free collinear gap).
 */
function mergeCollinearLines(
  joinable: readonly CADEntity[],
  tolerance: number
): { pieces: ChainPiece[]; mergedGroups: number } {
  const lineEntries: Array<{ idx: number; line: LineEntity }> = [];
  for (let i = 0; i < joinable.length; i++) {
    const e = joinable[i];
    if (e.type === 'LINE' && dist(e.start, e.end) > STRETCH_EPS) {
      lineEntries.push({ idx: i, line: e });
    }
  }

  // Group collinear LINEs via simple connected components
  const visited = new Set<number>();
  const consumedIdx = new Set<number>();
  const pieces: ChainPiece[] = [];
  let mergedGroups = 0;

  for (let i = 0; i < lineEntries.length; i++) {
    if (visited.has(i)) continue;
    visited.add(i);
    const comp = [lineEntries[i]];
    const queue = [lineEntries[i]];

    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (let j = 0; j < lineEntries.length; j++) {
        if (visited.has(j)) continue;
        if (linesAreCollinear(cur.line, lineEntries[j].line, tolerance)) {
          visited.add(j);
          comp.push(lineEntries[j]);
          queue.push(lineEntries[j]);
        }
      }
    }

    if (comp.length < 2) continue;

    // Project all lines in this collinear family onto the first line's unit axis
    const base = comp[0].line;
    const lenBase = dist(base.start, base.end);
    const axis = {
      x: (base.end.x - base.start.x) / lenBase,
      y: (base.end.y - base.start.y) / lenBase,
    };
    const proj = (p: Point2D) => (p.x - base.start.x) * axis.x + (p.y - base.start.y) * axis.y;

    const compIdSet = new Set(comp.map((c) => c.line.id));
    const intervals = comp
      .map((entry) => {
        const s0 = proj(entry.line.start);
        const s1 = proj(entry.line.end);
        const lo = s0 <= s1 ? s0 : s1;
        const hi = s0 <= s1 ? s1 : s0;
        const loPt = s0 <= s1 ? entry.line.start : entry.line.end;
        const hiPt = s0 <= s1 ? entry.line.end : entry.line.start;
        return { entry, lo, hi, loPt, hiPt };
      })
      .sort((a, b) => a.lo - b.lo);

    // Split into mergeable runs:
    // Merge adjacent intervals if they touch/overlap (gap <= tolerance AND no T-junction at touch)
    // OR if they have a gap > tolerance AND both facing endpoints are free (not chained to other non-collinear curves).
    const runs: Array<typeof intervals> = [[intervals[0]]];
    for (let k = 1; k < intervals.length; k++) {
      const prevRun = runs[runs.length - 1];
      const prevMaxItem = prevRun.reduce((best, cur) => (cur.hi > best.hi ? cur : best), prevRun[0]);
      const cur = intervals[k];
      const gap = cur.lo - prevMaxItem.hi;

      const ownerSet = new Set([prevMaxItem.entry.line.id, cur.entry.line.id]);
      const prevBlocked = endpointTouchesOtherNonCollinear(
        prevMaxItem.hiPt,
        ownerSet,
        joinable,
        compIdSet,
        tolerance
      );
      const curBlocked = endpointTouchesOtherNonCollinear(
        cur.loPt,
        ownerSet,
        joinable,
        compIdSet,
        tolerance
      );

      const canMerge =
        gap <= tolerance
          ? !prevBlocked && !curBlocked
          : !prevBlocked && !curBlocked;

      if (canMerge) {
        prevRun.push(cur);
      } else {
        runs.push([cur]);
      }
    }

    for (const run of runs) {
      if (run.length < 2) continue;
      // Preserve earliest original entity in input order as primary source
      const sortedByOrder = [...run].sort((a, b) => a.entry.idx - b.entry.idx);
      const primary = sortedByOrder[0].entry.line;

      let minItem = run[0];
      let maxItem = run[0];
      for (const item of run) {
        if (item.lo < minItem.lo) minItem = item;
        if (item.hi > maxItem.hi) maxItem = item;
      }

      const startPt = checkedPoint(minItem.loPt);
      const endPt = checkedPoint(maxItem.hiPt);
      const mergedLine: LineEntity = {
        ...copyInheritedStyle(primary),
        id: primary.id,
        type: 'LINE',
        start: startPt,
        end: endPt,
      };

      const originalIds = sortedByOrder.map((r) => r.entry.line.id);
      for (const r of run) {
        consumedIdx.add(r.entry.idx);
      }
      const piece = entityToChainPiece(mergedLine, originalIds);
      if (piece) {
        pieces.push(piece);
        mergedGroups++;
      }
    }
  }

  // Add all unconsumed joinable entities in original order
  const orderedPieces: ChainPiece[] = [];
  const mergedByPrimaryId = new Map<string, ChainPiece>();
  for (const p of pieces) {
    mergedByPrimaryId.set(p.sourceEntity.id, p);
  }

  for (let i = 0; i < joinable.length; i++) {
    const e = joinable[i];
    if (consumedIdx.has(i)) {
      const merged = mergedByPrimaryId.get(e.id);
      if (merged) {
        orderedPieces.push(merged);
      }
      continue;
    }
    const piece = entityToChainPiece(e);
    if (piece) {
      orderedPieces.push(piece);
    }
  }

  return { pieces: orderedPieces, mergedGroups };
}

export function joinEntities(
  entities: readonly CADEntity[],
  tolerance = DEFAULT_JOIN_TOLERANCE
): JoinEntitiesResult {
  if (!Number.isFinite(tolerance) || tolerance < 0 || tolerance > 10) {
    throw new Error('Dung sai JOIN phải hữu hạn trong [0, 10] mm.');
  }

  const preserved: CADEntity[] = [];
  const joinable: CADEntity[] = [];

  for (const e of entities) {
    if (
      !e.visible ||
      e.locked ||
      e.type === 'CIRCLE' ||
      (e.type === 'POLYLINE' && (e.closed || e.vertices.length < 2))
    ) {
      preserved.push(e);
    } else if (getPieceEndpoints(e) !== null) {
      joinable.push(e);
    } else {
      preserved.push(e);
    }
  }

  if (joinable.length === 0) {
    return {
      entities: [...entities],
      joinedEntities: [],
      consumedIds: [],
      joinGroupCount: 0,
    };
  }

  // Phase A: Merge collinear unlocked LINEs
  const { pieces } = mergeCollinearLines(joinable, tolerance);

  // Phase B: Chain contiguous pieces (LINE + ARC + open POLYLINE) into POLYLINEs
  const used = new Array<boolean>(pieces.length).fill(false);
  const resultEntities: CADEntity[] = [...preserved];
  const joinedEntities: CADEntity[] = [];
  const consumedIds: string[] = [];
  let joinGroupCount = 0;

  const canCloseLoop = (verts: readonly PolylineVertex[]): boolean => {
    if (verts.length < 3) return false;
    if (dist(verts[0], verts[verts.length - 1]) > tolerance) return false;
    const closedCount = verts.length - 1;
    if (closedCount >= 3) return true;
    // 2-vertex closed polyline is valid iff at least one segment is bulged (e.g., 2 semicircles)
    return verts.slice(0, closedCount).some((v) => v.bulge !== undefined && Math.abs(v.bulge) > BULGE_EPS);
  };

  for (let i = 0; i < pieces.length; i++) {
    if (used[i]) continue;
    used[i] = true;

    const seed = pieces[i];
    let chainVerts = seed.vertices.map(cloneVertex);
    const chainOriginalIds = [...seed.originalIds];
    let chainedCount = 1;

    // Extend head and tail greedily until loop closes or no matching endpoints remain
    let extended = true;
    while (extended) {
      extended = false;
      if (canCloseLoop(chainVerts)) break;

      const tail = chainVerts[chainVerts.length - 1];
      let bestIdx = -1;
      let bestReverse = false;
      let bestDist = tolerance;

      // Try extending tail first
      for (let j = 0; j < pieces.length; j++) {
        if (used[j]) continue;
        const candVerts = pieces[j].vertices;
        const dStart = dist(tail, candVerts[0]);
        const dEnd = dist(tail, candVerts[candVerts.length - 1]);
        if (dStart <= bestDist) {
          bestDist = dStart;
          bestIdx = j;
          bestReverse = false;
        }
        if (dEnd < bestDist || (dEnd <= bestDist && bestIdx === -1)) {
          bestDist = dEnd;
          bestIdx = j;
          bestReverse = true;
        }
      }

      if (bestIdx !== -1) {
        used[bestIdx] = true;
        const addVerts = bestReverse
          ? reverseVertices(pieces[bestIdx].vertices)
          : pieces[bestIdx].vertices;
        chainVerts = concatVertices(chainVerts, addVerts);
        chainOriginalIds.push(...pieces[bestIdx].originalIds);
        chainedCount++;
        extended = true;
        continue;
      }

      // Otherwise try prepending to head
      const head = chainVerts[0];
      bestDist = tolerance;
      for (let j = 0; j < pieces.length; j++) {
        if (used[j]) continue;
        const candVerts = pieces[j].vertices;
        const dEnd = dist(head, candVerts[candVerts.length - 1]);
        const dStart = dist(head, candVerts[0]);
        if (dEnd <= bestDist) {
          bestDist = dEnd;
          bestIdx = j;
          bestReverse = false;
        }
        if (dStart < bestDist || (dStart <= bestDist && bestIdx === -1)) {
          bestDist = dStart;
          bestIdx = j;
          bestReverse = true;
        }
      }

      if (bestIdx !== -1) {
        used[bestIdx] = true;
        const preVerts = bestReverse
          ? reverseVertices(pieces[bestIdx].vertices)
          : pieces[bestIdx].vertices;
        chainVerts = concatVertices(preVerts, chainVerts);
        chainOriginalIds.push(...pieces[bestIdx].originalIds);
        chainedCount++;
        extended = true;
      }
    }

    const wasCollinearMerged = seed.originalIds.length > 1;

    if (chainedCount === 1 && !wasCollinearMerged) {
      // Single isolated entity that didn't join with anything: keep untouched
      resultEntities.push(seed.sourceEntity);
      continue;
    }

    if (chainedCount === 1 && wasCollinearMerged && seed.isSingleStraightLine) {
      // Pure collinear LINE merge (2+ collinear lines -> 1 LINE)
      const mergedLine = seed.sourceEntity as LineEntity;
      resultEntities.push(mergedLine);
      joinedEntities.push(mergedLine);
      consumedIds.push(...chainOriginalIds);
      joinGroupCount++;
      continue;
    }

    // Build resulting POLYLINE (closed if endpoints meet within tolerance)
    let closed = false;
    if (canCloseLoop(chainVerts)) {
      closed = true;
      // Drop duplicated start vertex; closing segment's bulge stays on chainVerts[chainVerts.length - 2]
      chainVerts = chainVerts.slice(0, chainVerts.length - 1);
    } else {
      delete chainVerts[chainVerts.length - 1].bulge;
    }

    const joinedPoly: PolylineEntity = {
      ...copyInheritedStyle(seed.sourceEntity),
      id: seed.sourceEntity.id,
      type: 'POLYLINE',
      vertices: chainVerts,
      closed,
    };

    resultEntities.push(joinedPoly);
    joinedEntities.push(joinedPoly);
    consumedIds.push(...chainOriginalIds);
    joinGroupCount++;
  }

  return {
    entities: resultEntities,
    joinedEntities,
    consumedIds,
    joinGroupCount,
  };
}

// ============================================
// 3. PEDIT CLOSE / OPEN
// ============================================

export function peditPolylineCloseOpen(
  poly: PolylineEntity,
  closed: boolean
): PolylineEntity {
  if (!poly.visible || poly.locked) {
    throw new Error('Polyline bị ẩn hoặc đang khóa, không thể PEDIT Close/Open.');
  }
  if (poly.vertices.length < 2) {
    throw new Error('Polyline cần ít nhất 2 đỉnh để PEDIT Close/Open.');
  }

  const verts = poly.vertices.map(cloneVertex);

  if (closed) {
    // Drop duplicate closing vertex if start and end already coincide
    if (verts.length >= 3 && dist(verts[0], verts[verts.length - 1]) <= STRETCH_EPS) {
      verts.pop();
    }
    const hasBulge = verts.some((v) => v.bulge !== undefined && Math.abs(v.bulge) > BULGE_EPS);
    if (verts.length < 3 && !hasBulge) {
      throw new Error('Cần ít nhất 3 đỉnh (hoặc đoạn cung bulge) để đóng kín Polyline.');
    }
    return {
      ...poly,
      vertices: verts,
      closed: true,
    };
  }

  // Open: clear any closing-segment bulge on the last vertex
  delete verts[verts.length - 1].bulge;
  return {
    ...poly,
    vertices: verts,
    closed: false,
  };
}

// ============================================
// 4. EXPLODE POLYLINE (F-POLYLINE-JOIN-EXPLODE)
// ============================================

export function explodePolyline(poly: PolylineEntity): Array<LineEntity | ArcEntity> {
  if (!poly.visible || poly.locked) {
    throw new Error('Polyline bị ẩn hoặc đang khóa, không thể Explode.');
  }
  const n = poly.vertices.length;
  if (n < 2) {
    throw new Error('Polyline cần ít nhất 2 đỉnh để Explode.');
  }

  const style = copyInheritedStyle(poly);
  const segCount = poly.closed ? n : n - 1;
  const out: Array<LineEntity | ArcEntity> = [];

  for (let i = 0; i < segCount; i++) {
    const p1 = poly.vertices[i];
    const p2 = poly.vertices[(i + 1) % n];
    if (!isValidPoint(p1) || !isValidPoint(p2)) {
      throw new Error('Polyline chứa đỉnh vượt giới hạn tọa độ ±1.000.000 mm.');
    }
    if (dist(p1, p2) <= STRETCH_EPS) {
      continue;
    }

    const b = p1.bulge;
    if (b !== undefined && Number.isFinite(b) && Math.abs(b) > BULGE_EPS) {
      const arc = bulgeToArc(p1, p2, b);
      if (arc && isValidPoint(arc.center) && arc.radius <= STRETCH_COORD_LIMIT) {
        // ArcEntity always sweeps CCW from startAngle to endAngle
        const startAngle = arc.ccw ? arc.startAngle : arc.endAngle;
        const endAngle = arc.ccw ? arc.endAngle : arc.startAngle;
        const arcEntity: ArcEntity = {
          ...style,
          id: crypto.randomUUID(),
          type: 'ARC',
          center: { x: arc.center.x, y: arc.center.y },
          radius: arc.radius,
          startAngle,
          endAngle,
        };
        out.push(arcEntity);
        continue;
      }
    }

    const lineEntity: LineEntity = {
      ...style,
      id: crypto.randomUUID(),
      type: 'LINE',
      start: { x: p1.x, y: p1.y },
      end: { x: p2.x, y: p2.y },
    };
    out.push(lineEntity);
  }

  if (out.length === 0) {
    throw new Error('Polyline suy biến, không có đoạn hợp lệ nào để Explode.');
  }

  return out;
}
